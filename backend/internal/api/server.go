package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/game"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/security"
	"chessuz/backend/internal/storage"
	"chessuz/backend/internal/telegram"
)

type Server struct {
	cfg              config.Config
	service          *analysis.Service
	store            *storage.Store
	rooms            *game.Manager
	metrics          *metrics.Collector
	limiter          *RateLimiter
	authLimiter      *RateLimiter
	adminLimiter     *RateLimiter
	turnstile        *security.TurnstileVerifier
	importer         *ExternalImporter
	mux              *http.ServeMux
	frontendProxy    *httputil.ReverseProxy
	telegramStatus   func() string
	telegramNotifier func(ctx context.Context, chatID int64, whiteName, blackName string, whiteAcc, blackAcc float64, blunders, brilliants int, gameID string)
	cleanupStop      chan struct{}
	cleanupOnce      sync.Once
	wsMu             sync.Mutex
	wsTotal          int
	wsPerIP          map[string]int
}

type wsInboundMessage struct {
	Type         string   `json:"type"`
	RequestID    string   `json:"requestId,omitempty"`
	FEN          string   `json:"fen,omitempty"`
	StartFEN     string   `json:"startFen,omitempty"`
	MovesUCI     []string `json:"movesUci,omitempty"`
	GameKey      string   `json:"gameKey,omitempty"`
	PreviousFEN  string   `json:"previousFen,omitempty"`
	LastMoveUCI  string   `json:"lastMoveUci,omitempty"`
	Depth        int      `json:"depth,omitempty"`
	MultiPV      int      `json:"multiPv,omitempty"`
	MoveTimeMs   int      `json:"moveTimeMs,omitempty"`
	ClientTimeMs int64    `json:"clientTimeMs,omitempty"`
}

type wsOutboundMessage struct {
	Type         string          `json:"type"`
	RequestID    string          `json:"requestId,omitempty"`
	Frame        *analysis.Frame `json:"frame,omitempty"`
	Error        string          `json:"error,omitempty"`
	ClientTimeMs int64           `json:"clientTimeMs,omitempty"`
	ServerTimeMs int64           `json:"serverTimeMs,omitempty"`
}

func NewServer(cfg config.Config, service *analysis.Service, collector *metrics.Collector) *Server {
	var proxy *httputil.ReverseProxy
	if upstream, err := url.Parse(strings.TrimSpace(cfg.FrontendUpstreamURL)); err == nil && upstream.Host != "" {
		proxy = httputil.NewSingleHostReverseProxy(upstream)
		proxy.Transport = &http.Transport{
			MaxIdleConns:          256,
			MaxIdleConnsPerHost:   128,
			MaxConnsPerHost:       256,
			IdleConnTimeout:       90 * time.Second,
			ResponseHeaderTimeout: 30 * time.Second,
		}
	}

	s := &Server{
		cfg:           cfg,
		service:       service,
		rooms:         game.NewManager(),
		metrics:       collector,
		limiter:       NewRateLimiter(cfg.RateLimitPerMinute, cfg.RateLimitMaxBuckets, cfg.TrustedProxies),
		authLimiter:   NewRateLimiter(20, 2000, cfg.TrustedProxies),
		adminLimiter:  NewRateLimiter(60, 1000, cfg.TrustedProxies),
		turnstile:     security.NewTurnstileVerifier(cfg.TurnstileSecret),
		importer:      NewExternalImporter(),
		mux:           http.NewServeMux(),
		frontendProxy: proxy,
		cleanupStop:   make(chan struct{}),
		wsPerIP:       make(map[string]int),
	}
	s.registerRoutes()
	return s
}

func (s *Server) Close() {
	s.cleanupOnce.Do(func() {
		close(s.cleanupStop)
	})
	if s.rooms != nil {
		s.rooms.Close()
	}
}

func (s *Server) Rooms() *game.Manager {
	return s.rooms
}

func (s *Server) SetStore(store *storage.Store) {
	s.store = store
	if store != nil && s.rooms != nil {
		s.rooms.SetOnGameFinished(func(whiteUserID, blackUserID, result string) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_, _, _ = store.ApplyRatedMatchResult(ctx, whiteUserID, blackUserID, result)
		})
	}
	if store != nil {
		go func() {
			ticker := time.NewTicker(60 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-s.cleanupStop:
					return
				case <-ticker.C:
					ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
					_, _ = store.CleanupExpiredGuestGames(ctx)
					cancel()
				}
			}
		}()
	}
}

func (s *Server) SetTelegramStatusProvider(fn func() string) {
	s.telegramStatus = fn
}

func (s *Server) SetTelegramReviewNotifier(fn func(ctx context.Context, chatID int64, whiteName, blackName string, whiteAcc, blackAcc float64, blunders, brilliants int, gameID string)) {
	s.telegramNotifier = fn
}

func (s *Server) Importer() *ExternalImporter {
	return s.importer
}

func (s *Server) Handler() http.Handler {
	return s.withMiddleware(s.mux)
}

func (s *Server) registerRoutes() {
	s.mux.HandleFunc("GET /api/v1/health", s.handleHealth)
	if s.cfg.AppEnv == "development" || s.cfg.AppEnv == "management" {
		s.mux.HandleFunc("GET /api/v1/metrics", s.handleMetrics)
	}
	s.mux.HandleFunc("POST /api/v1/analyze", s.handleAnalyze)
	s.mux.HandleFunc("POST /api/v1/review", s.handleReview)
	s.mux.HandleFunc("POST /api/v1/review/stream", s.handleReviewStream)
	s.mux.HandleFunc("POST /api/v1/telegram/auth", s.handleTelegramAuth)
	s.mux.HandleFunc("GET /api/v1/auth/me", s.handleAuthMe)
	s.mux.HandleFunc("GET /api/v1/preferences", s.handlePreferences)
	s.mux.HandleFunc("PATCH /api/v1/preferences", s.handlePreferences)
	s.mux.HandleFunc("POST /api/v1/auth/guest", s.handleAuthGuest)
	s.mux.HandleFunc("POST /api/v1/auth/register", s.handleAuthRegister)
	s.mux.HandleFunc("POST /api/v1/auth/login", s.handleAuthLogin)
	s.mux.HandleFunc("POST /api/v1/auth/logout", s.handleAuthLogout)
	s.mux.HandleFunc("GET /api/v1/library/games", s.handleListLibraryGames)
	s.mux.HandleFunc("GET /api/v1/coach/dna", s.handleCoachDNA)
	s.mux.HandleFunc("POST /api/v1/library/games", s.handleCreateLibraryGame)
	s.mux.HandleFunc("GET /api/v1/library/games/{id}", s.handleGetLibraryGame)
	s.mux.HandleFunc("PUT /api/v1/library/games/{id}", s.handleUpdateLibraryGame)
	s.mux.HandleFunc("PATCH /api/v1/library/games/{id}", s.handlePatchLibraryGame)
	s.mux.HandleFunc("DELETE /api/v1/library/games/{id}", s.handleDeleteLibraryGame)
	s.mux.HandleFunc("POST /api/v1/library/games/{id}/restore", s.handleRestoreLibraryGame)
	s.mux.HandleFunc("POST /api/v1/library/games/{id}/analysis", s.handleSaveLibraryGameAnalysis)
	s.mux.HandleFunc("POST /api/v1/library/games/{id}/review", s.handleResumeLibraryGameReview)
	s.mux.HandleFunc("GET /api/v1/import/lichess", s.handleImportLichess)
	s.mux.HandleFunc("GET /api/v1/import/chesscom", s.handleImportChessCom)
	s.mux.HandleFunc("GET /api/v1/games/open", s.handleListOpenGames)
	s.mux.HandleFunc("POST /api/v1/games", s.handleCreateGame)
	s.mux.HandleFunc("GET /api/v1/games/{code}", s.handleGetGame)
	s.mux.HandleFunc("POST /api/v1/games/{code}/join", s.handleJoinGame)
	s.mux.HandleFunc("POST /api/v1/games/{code}/cancel", s.handleCancelGame)
	s.mux.HandleFunc("GET /api/v1/guest/game", s.handleGetGuestGame)
	s.mux.HandleFunc("PUT /api/v1/guest/game", s.handleSaveGuestGame)
	s.mux.HandleFunc("DELETE /api/v1/guest/game", s.handleDeleteGuestGame)
	s.mux.HandleFunc("POST /api/v1/verify/turnstile", s.handleVerifyTurnstile)
	s.mux.HandleFunc("POST /api/v1/analytics/event", s.handleRecordAnalyticsEvent)
	s.mux.HandleFunc("POST /api/v1/feedback", s.handleSubmitFeedback)
	if s.cfg.AdminEnabled && (s.cfg.AppEnv == "development" || s.cfg.AppEnv == "management") {
		s.mux.HandleFunc("GET /api/v1/admin/overview", s.handleAdminOverview)
		s.mux.HandleFunc("GET /api/v1/admin/rooms", s.handleAdminRooms)
		s.mux.HandleFunc("DELETE /api/v1/admin/rooms/{code}", s.handleAdminCloseRoom)
		s.mux.HandleFunc("GET /api/v1/admin/users", s.handleAdminUsers)
		s.mux.HandleFunc("PATCH /api/v1/admin/users/{id}", s.handleAdminUpdateUser)
		s.mux.HandleFunc("GET /api/v1/admin/users/{id}/sessions", s.handleAdminUserSessions)
		s.mux.HandleFunc("POST /api/v1/admin/users/{id}/revoke-sessions", s.handleAdminRevokeUserSessions)
		s.mux.HandleFunc("DELETE /api/v1/admin/users/{id}/sessions/{prefix}", s.handleAdminRevokeSingleSession)
		s.mux.HandleFunc("GET /api/v1/admin/audit-logs", s.handleAdminAuditLogs)
		s.mux.HandleFunc("GET /api/v1/admin/analytics", s.handleAdminAnalytics)
		s.mux.HandleFunc("GET /api/v1/admin/feedback", s.handleAdminFeedback)
		s.mux.HandleFunc("GET /api/v1/admin/games", s.handleAdminGames)
	}
	s.mux.HandleFunc("GET /ws/analyze", s.handleWebSocket)
	s.mux.HandleFunc("GET /ws/game/{code}", s.handleGameWebSocket)
	s.mux.HandleFunc("GET /ws/lobby", s.handleLobbyWebSocket)
	s.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	})
	if s.frontendProxy != nil {
		s.mux.Handle("/", s.frontendProxy)
	} else {
		s.mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/" {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
				return
			}
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				w.Header().Set("Allow", "GET, HEAD")
				writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"service":      "MiraChess API",
				"status":       "ok",
				"serverTimeMs": time.Now().UnixMilli(),
			})
		})
	}
}

func (s *Server) withMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		isAPI := strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/ws/")

		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

		if isAPI {
			w.Header().Set("X-Frame-Options", "DENY")
			w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		} else {
			w.Header().Set("Content-Security-Policy", "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org")
		}

		origin := r.Header.Get("Origin")
		if origin != "" && s.isOriginAllowed(origin, r.Host) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, Idempotency-Key, X-Admin-Key, X-Admin-TOTP")
		}

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		if isAPI && !strings.HasPrefix(r.URL.Path, "/api/v1/health") {
			ip := s.limiter.ExtractClientIP(r)
			if !s.limiter.Allow(ip) {
				writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "rate limit exceeded"})
				return
			}
		}

		next.ServeHTTP(w, r)
	})
}

func (s *Server) isOriginAllowed(origin, reqHost string) bool {
	parsed, err := url.Parse(origin)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return false
	}
	if reqHost != "" && strings.EqualFold(parsed.Host, reqHost) {
		return true
	}
	normalized := strings.ToLower(parsed.Scheme + "://" + parsed.Host)
	for _, allowed := range s.cfg.AllowedOrigins {
		allowedParsed, aErr := url.Parse(strings.TrimSpace(allowed))
		if aErr != nil || allowedParsed.Host == "" {
			continue
		}
		if strings.ToLower(allowedParsed.Scheme+"://"+allowedParsed.Host) == normalized {
			return true
		}
	}
	if s.cfg.TelegramWebAppURL != "" {
		if waURL, waErr := url.Parse(strings.TrimSpace(s.cfg.TelegramWebAppURL)); waErr == nil && waURL.Host != "" {
			if strings.ToLower(waURL.Scheme+"://"+waURL.Host) == normalized {
				return true
			}
		}
	}
	return false
}

func (s *Server) allowedOriginPatterns(reqHost string) []string {
	patterns := make([]string, 0, len(s.cfg.AllowedOrigins)+2)
	if reqHost != "" {
		patterns = append(patterns, reqHost)
	}
	for _, raw := range s.cfg.AllowedOrigins {
		u, err := url.Parse(strings.TrimSpace(raw))
		if err != nil || u.Host == "" {
			continue
		}
		patterns = append(patterns, u.Host)
	}
	if s.cfg.TelegramWebAppURL != "" {
		if u, err := url.Parse(strings.TrimSpace(s.cfg.TelegramWebAppURL)); err == nil && u.Host != "" {
			patterns = append(patterns, u.Host)
		}
	}
	if len(patterns) == 0 {
		return []string{"localhost:3000", "127.0.0.1:3000"}
	}
	return patterns
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	poolSize, poolBusy, poolHealthy := s.service.PoolStats()
	statusCode := http.StatusOK
	statusLabel := "ok"
	if poolHealthy == 0 {
		statusCode = http.StatusServiceUnavailable
		statusLabel = "degraded"
	}
	botUsername := ""
	if s.telegramStatus != nil {
		botUsername = s.telegramStatus()
	}
	s.wsMu.Lock()
	wsActive := s.wsTotal
	s.wsMu.Unlock()
	activeRooms := 0
	if s.rooms != nil {
		activeRooms = s.rooms.ActiveRoomCount()
	}
	storageDriver := "none"
	if s.store != nil {
		storageDriver = s.store.Driver()
	}
	writeJSON(w, statusCode, map[string]any{
		"status":          statusLabel,
		"engine":          s.service.Identity(),
		"storage":         storageDriver,
		"poolSize":        poolSize,
		"poolBusy":        poolBusy,
		"poolHealthy":     poolHealthy,
		"wsConnections":   wsActive,
		"wsLimit":         s.cfg.MaxWSConnections,
		"activeRooms":     activeRooms,
		"remoteTablebase": s.cfg.EnableRemoteTablebase,
		"telegramBot":     botUsername,
		"serverTimeMs":    time.Now().UnixMilli(),
	})
}

func (s *Server) handleTelegramAuth(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Now().Add(5 * time.Second))
	r.Body = http.MaxBytesReader(w, r.Body, 16384)

	var payload struct {
		InitData string `json:"initData"`
	}
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON request body"})
		return
	}

	tgUser, err := telegram.ValidateInitData(payload.InitData, s.cfg.TelegramBotToken, 24*time.Hour)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": err.Error()})
		return
	}

	resp := map[string]any{
		"authenticated": true,
		"user":          tgUser,
	}
	if s.store != nil && tgUser != nil && tgUser.ID > 0 {
		display := strings.TrimSpace(tgUser.FirstName + " " + tgUser.LastName)
		sess, sErr := s.store.UpsertTelegramSession(r.Context(), tgUser.ID, display, tgUser.Username)
		if errors.Is(sErr, storage.ErrForbidden) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "account is restricted or banned"})
			return
		}
		if sErr == nil {
			s.setSessionCookie(w, r, sess.Token, sess.ExpiresAt)
			resp["token"] = sess.Token
			resp["account"] = sess.User
			resp["limits"] = storage.ResolvePlanLimits(sess.User.PlanTier)
			resp["expiresAt"] = sess.ExpiresAt
		}
	}

	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMetrics(w http.ResponseWriter, r *http.Request) {
	poolSize, poolBusy, poolHealthy := s.service.PoolStats()
	writeJSON(w, http.StatusOK, s.metrics.Snapshot(poolSize, poolBusy, poolHealthy))
}

func (s *Server) handleAnalyze(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Now().Add(5 * time.Second))

	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxBodyBytes)
	var req analysis.Request
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON request body"})
		return
	}
	if len(req.MovesUCI) > s.cfg.MaxReviewPlies {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "move history exceeds limit"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), s.cfg.MaxMoveTime+4*time.Second)
	defer cancel()

	frame, err := s.service.AnalyzeStream(ctx, req, nil)
	if err != nil {
		status, clientMsg := classifyClientError(err)
		writeJSON(w, status, map[string]string{"error": clientMsg})
		return
	}

	writeJSON(w, http.StatusOK, frame)
}

func (s *Server) handleReview(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Now().Add(5 * time.Second))

	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxBodyBytes)
	var req analysis.ReviewRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON request body"})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 120*time.Second)
	defer cancel()

	review, err := s.service.ReviewGame(ctx, req)
	if err != nil {
		status, clientMsg := classifyClientError(err)
		writeJSON(w, status, map[string]string{"error": clientMsg})
		return
	}

	writeJSON(w, http.StatusOK, review)
}

func (s *Server) handleReviewStream(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Now().Add(5 * time.Second))

	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxBodyBytes)
	var req analysis.ReviewRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON request body"})
		return
	}

	user, _ := s.resolveRequestUser(r)
	var telegramChatID int64
	if req.NotifyTelegram && user != nil && user.AuthProvider == "telegram" && user.ExternalID != "" {
		if cid, parseErr := strconv.ParseInt(user.ExternalID, 10, 64); parseErr == nil && cid > 0 {
			telegramChatID = cid
		}
	}

	w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	flusher, _ := w.(http.Flusher)
	if flusher != nil {
		flusher.Flush()
	}

	baseCtx := r.Context()
	if telegramChatID > 0 {
		baseCtx = context.Background()
	}
	ctx, cancel := context.WithTimeout(baseCtx, 120*time.Second)
	defer cancel()

	var writeMu sync.Mutex
	clientDisconnected := false
	writeEvent := func(ev any) {
		writeMu.Lock()
		defer writeMu.Unlock()
		if clientDisconnected {
			return
		}
		if r.Context().Err() != nil {
			clientDisconnected = true
			return
		}
		raw, err := json.Marshal(ev)
		if err != nil {
			return
		}
		if _, err := w.Write(append(raw, '\n')); err != nil {
			clientDisconnected = true
			return
		}
		if flusher != nil {
			flusher.Flush()
		}
	}

	review, err := s.service.ReviewGameStream(ctx, req, func(ev analysis.ReviewStreamEvent) {
		writeEvent(ev)
	})
	if err != nil {
		_, clientMsg := classifyClientError(err)
		writeEvent(map[string]any{"type": "error", "error": clientMsg})
		return
	}

	if review != nil && user != nil && s.store != nil && strings.TrimSpace(req.GameID) != "" {
		if reviewJSON, mErr := json.Marshal(review); mErr == nil {
			ident := s.service.Identity()
			wAcc := review.White.Accuracy
			bAcc := review.Black.Accuracy
			saveCtx, saveCancel := context.WithTimeout(context.Background(), 5*time.Second)
			_, _ = s.store.SaveGameAnalysis(saveCtx, storage.SaveAnalysisInput{
				GameID:        strings.TrimSpace(req.GameID),
				OwnerID:       user.ID,
				EngineName:    ident.Name,
				EngineVersion: ident.Name,
				ConfigHash:    ident.ConfigHash,
				TargetDepth:   review.Depth,
				Status:        "complete",
				AnalyzedPlies: len(review.Plies),
				TotalPlies:    len(review.Plies),
				WhiteAccuracy: &wAcc,
				BlackAccuracy: &bAcc,
				ReviewJSON:    reviewJSON,
			})
			saveCancel()
		}
	}

	if review != nil && telegramChatID > 0 && s.telegramNotifier != nil {
		notifyCtx, notifyCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer notifyCancel()
		blunders := review.White.Counts.Blunder + review.Black.Counts.Blunder
		brilliants := review.White.Counts.Brilliant + review.Black.Counts.Brilliant
		s.telegramNotifier(
			notifyCtx,
			telegramChatID,
			review.Headers["White"],
			review.Headers["Black"],
			review.White.Accuracy,
			review.Black.Accuracy,
			blunders,
			brilliants,
			strings.TrimSpace(req.GameID),
		)
	}
}

func (s *Server) handleImportLichess(w http.ResponseWriter, r *http.Request) {
	username := strings.TrimSpace(r.URL.Query().Get("username"))
	maxGames, _ := strconv.Atoi(r.URL.Query().Get("max"))
	cursor := strings.TrimSpace(r.URL.Query().Get("cursor"))
	page, err := s.importer.FetchLichessPage(r.Context(), username, maxGames, cursor)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": sanitizeImportError(err)})
		return
	}
	writeJSON(w, http.StatusOK, page)
}

func (s *Server) handleImportChessCom(w http.ResponseWriter, r *http.Request) {
	username := strings.TrimSpace(r.URL.Query().Get("username"))
	maxGames, _ := strconv.Atoi(r.URL.Query().Get("max"))
	cursor := strings.TrimSpace(r.URL.Query().Get("cursor"))
	page, err := s.importer.FetchChessComPage(r.Context(), username, maxGames, cursor)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": sanitizeImportError(err)})
		return
	}
	writeJSON(w, http.StatusOK, page)
}

func (s *Server) acquireWSSlot(ip string) bool {
	s.wsMu.Lock()
	defer s.wsMu.Unlock()
	if s.wsTotal >= s.cfg.MaxWSConnections {
		return false
	}
	if s.wsPerIP[ip] >= s.cfg.MaxWSPerIP {
		return false
	}
	s.wsTotal++
	s.wsPerIP[ip]++
	return true
}

func (s *Server) releaseWSSlot(ip string) {
	s.wsMu.Lock()
	defer s.wsMu.Unlock()
	if s.wsTotal > 0 {
		s.wsTotal--
	}
	if s.wsPerIP[ip] > 1 {
		s.wsPerIP[ip]--
	} else {
		delete(s.wsPerIP, ip)
	}
}

func (s *Server) handleWebSocket(w http.ResponseWriter, r *http.Request) {
	if origin := r.Header.Get("Origin"); origin != "" && !s.isOriginAllowed(origin, r.Host) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "origin not allowed"})
		return
	}

	clientIP := s.limiter.ExtractClientIP(r)
	if !s.acquireWSSlot(clientIP) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many concurrent websocket connections"})
		return
	}
	defer s.releaseWSSlot(clientIP)

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: s.allowedOriginPatterns(r.Host),
	})
	if err != nil {
		return
	}
	defer conn.CloseNow()

	conn.SetReadLimit(32768)

	connCtx, cancelConn := context.WithCancel(r.Context())
	defer cancelConn()

	var writeMu sync.Mutex
	var currentGen atomic.Int64

	sendJSON := func(expectedGen int64, msg wsOutboundMessage) bool {
		payload, marshalErr := json.Marshal(msg)
		if marshalErr != nil {
			return false
		}
		writeMu.Lock()
		defer writeMu.Unlock()
		if expectedGen > 0 && currentGen.Load() != expectedGen {
			return false
		}
		writeCtx, cancel := context.WithTimeout(connCtx, 4*time.Second)
		defer cancel()
		if err := conn.Write(writeCtx, websocket.MessageText, payload); err != nil {
			cancelConn()
			return false
		}
		return true
	}

	var activeCancel context.CancelFunc
	var cancelMu sync.Mutex
	cancelActive := func() {
		cancelMu.Lock()
		if activeCancel != nil {
			activeCancel()
			activeCancel = nil
		}
		cancelMu.Unlock()
	}
	defer cancelActive()

	msgLimiter := NewRateLimiter(180, 4, nil)

	for {
		_, data, readErr := conn.Read(connCtx)
		if readErr != nil {
			return
		}

		var msg wsInboundMessage
		if err := json.Unmarshal(data, &msg); err != nil {
			sendJSON(0, wsOutboundMessage{Type: "error", Error: "invalid message JSON"})
			continue
		}

		switch msg.Type {
		case "ping":
			sendJSON(0, wsOutboundMessage{
				Type:         "pong",
				ClientTimeMs: msg.ClientTimeMs,
				ServerTimeMs: time.Now().UnixMilli(),
			})

		case "stop":
			currentGen.Add(1)
			cancelActive()

		case "analyze":
			if !msgLimiter.Allow(clientIP) {
				sendJSON(0, wsOutboundMessage{Type: "error", Error: "analysis message rate limit exceeded"})
				continue
			}
			if len(msg.MovesUCI) > s.cfg.MaxReviewPlies {
				sendJSON(0, wsOutboundMessage{Type: "error", Error: "move history exceeds limit"})
				continue
			}

			reqID := strings.TrimSpace(msg.RequestID)
			if len(reqID) > 64 {
				reqID = reqID[:64]
			}

			gen := currentGen.Add(1)
			cancelActive()
			reqCtx, cancel := context.WithCancel(connCtx)
			cancelMu.Lock()
			activeCancel = cancel
			cancelMu.Unlock()

			req := analysis.Request{
				FEN:         msg.FEN,
				StartFEN:    msg.StartFEN,
				MovesUCI:    msg.MovesUCI,
				GameKey:     msg.GameKey,
				PreviousFEN: msg.PreviousFEN,
				LastMoveUCI: msg.LastMoveUCI,
				Depth:       msg.Depth,
				MultiPV:     msg.MultiPV,
				MoveTimeMs:  msg.MoveTimeMs,
			}

			go func(myGen int64, myReqID string, myReq analysis.Request) {
				defer cancel()
				_, err := s.service.AnalyzeStream(reqCtx, myReq, func(frame analysis.Frame) {
					if reqCtx.Err() != nil || currentGen.Load() != myGen {
						return
					}
					frameCopy := frame
					sendJSON(myGen, wsOutboundMessage{
						Type:      "frame",
						RequestID: myReqID,
						Frame:     &frameCopy,
					})
				})
				if err != nil && !errors.Is(err, context.Canceled) && reqCtx.Err() == nil {
					_, clientMsg := classifyClientError(err)
					sendJSON(myGen, wsOutboundMessage{
						Type:      "error",
						RequestID: myReqID,
						Error:     clientMsg,
					})
				}
			}(gen, reqID, req)
		}
	}
}

func classifyClientError(err error) (int, string) {
	msg := err.Error()
	if strings.Contains(msg, "invalid FEN") ||
		strings.Contains(msg, "invalid PGN") ||
		strings.Contains(msg, "empty PGN") ||
		strings.Contains(msg, "PGN payload exceeds") ||
		strings.Contains(msg, "illegal UCI") {
		return http.StatusBadRequest, msg
	}
	if strings.Contains(msg, "server is busy") {
		return http.StatusTooManyRequests, msg
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return http.StatusGatewayTimeout, "analysis timed out"
	}
	log.Printf("internal analysis error: %v", err)
	return http.StatusInternalServerError, "analysis service temporarily unavailable"
}

func sanitizeImportError(err error) string {
	msg := err.Error()
	if strings.Contains(msg, "not found") ||
		strings.Contains(msg, "invalid username") ||
		strings.Contains(msg, "returned status") ||
		strings.Contains(msg, "unable to reach") {
		return msg
	}
	log.Printf("external import error: %v", err)
	return "unable to import external games"
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
