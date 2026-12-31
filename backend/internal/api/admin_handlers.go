package api

import (
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"chessuz/backend/internal/security"
	"chessuz/backend/internal/storage"
)

func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request) (string, bool) {
	if !s.cfg.AdminEnabled || (s.cfg.AppEnv != "development" && s.cfg.AppEnv != "management") {
		http.NotFound(w, r)
		return "", false
	}

	clientIP := s.limiter.ExtractClientIP(r)
	if s.adminLimiter != nil && !s.adminLimiter.Allow(clientIP) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many admin requests"})
		return "", false
	}

	if s.cfg.AdminTOTPSecret != "" {
		totpCode := strings.TrimSpace(r.Header.Get("X-Admin-TOTP"))
		if !security.VerifyTOTP(s.cfg.AdminTOTPSecret, totpCode, time.Now()) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "mfa verification required"})
			return "", false
		}
	}

	adminKey := strings.TrimSpace(r.Header.Get("X-Admin-Key"))
	if adminKey != "" && s.cfg.AdminKey != "" {
		if subtle.ConstantTimeCompare([]byte(adminKey), []byte(s.cfg.AdminKey)) == 1 {
			return "admin_key", true
		}
	}
	if user, err := s.resolveRequestUser(r); err == nil && user != nil && user.Role == "admin" && !user.IsBanned {
		return user.ID, true
	}
	writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "admin authorization required"})
	return "", false
}

func (s *Server) handleAdminOverview(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}

	var dbStats *storage.AdminOverviewStats
	if s.store != nil {
		if st, err := s.store.GetAdminOverview(r.Context()); err == nil {
			dbStats = st
		}
	}
	if dbStats == nil {
		dbStats = &storage.AdminOverviewStats{}
	}

	poolSize, poolBusy, poolHealthy := s.service.PoolStats()
	snap := s.metrics.Snapshot(poolSize, poolBusy, poolHealthy)

	s.wsMu.Lock()
	wsActive := s.wsTotal
	s.wsMu.Unlock()

	allRooms := s.rooms.ListAllRoomsForAdmin("all")
	waitingRooms := 0
	playingRooms := 0
	finishedRooms := 0
	for _, rm := range allRooms {
		switch rm.Status {
		case "waiting":
			waitingRooms++
		case "playing":
			playingRooms++
		case "finished":
			finishedRooms++
		}
	}

	storageDriver := "none"
	if s.store != nil {
		storageDriver = s.store.Driver()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"users":         dbStats,
		"rooms": map[string]int{
			"total":    len(allRooms),
			"waiting":  waitingRooms,
			"playing":  playingRooms,
			"finished": finishedRooms,
		},
		"system": map[string]any{
			"engine":        s.service.Identity().Name,
			"storage":       storageDriver,
			"poolSize":      poolSize,
			"poolBusy":      poolBusy,
			"poolHealthy":   poolHealthy,
			"wsConnections": wsActive,
			"wsLimit":       s.cfg.MaxWSConnections,
			"uptimeSeconds": snap.UptimeSeconds,
			"requestsTotal": snap.RequestsTotal,
			"cacheHitRate":  snap.CacheHitRate,
			"peakNps":       snap.PeakNPS,
			"memoryMB":      float64(snap.MemoryAllocBytes) / (1024 * 1024),
			"goroutines":    snap.Goroutines,
			"serverTimeMs":  time.Now().UnixMilli(),
		},
	})
}

func (s *Server) handleAdminRooms(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	status := r.URL.Query().Get("status")
	rows := s.rooms.ListAllRoomsForAdmin(status)
	writeJSON(w, http.StatusOK, map[string]any{
		"items":      rows,
		"totalCount": len(rows),
	})
}

func (s *Server) handleAdminCloseRoom(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	code := r.PathValue("code")
	closed := s.rooms.ForceCloseRoom(code)
	if !closed {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "room not found"})
		return
	}
	if s.store != nil {
		s.store.RecordAdminAudit(r.Context(), actor, "room_force_closed", strings.ToUpper(code), "admin force close", "ok")
	}
	writeJSON(w, http.StatusOK, map[string]any{"closed": true, "code": strings.ToUpper(code)})
}

func (s *Server) handleAdminUsers(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	q := r.URL.Query().Get("q")
	filter := r.URL.Query().Get("filter")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))

	res, err := s.store.AdminListUsers(r.Context(), q, filter, limit, offset)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load users"})
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleAdminUpdateUser(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	id := r.PathValue("id")
	var payload storage.AdminUpdateUserInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	updated, err := s.store.AdminUpdateUser(r.Context(), id, payload)
	if err != nil {
		if err == storage.ErrNotFound {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "user not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update user"})
		return
	}
	s.store.RecordAdminAudit(r.Context(), actor, "user_updated", id, payload.Reason, "ok")
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleAdminUserSessions(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	id := r.PathValue("id")
	items, err := s.store.ListUserSessions(r.Context(), id)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load sessions"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleAdminRevokeUserSessions(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	id := r.PathValue("id")
	count, err := s.store.RevokeAllUserSessions(r.Context(), id)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to revoke sessions"})
		return
	}
	s.store.RecordAdminAudit(r.Context(), actor, "sessions_revoked_all", id, "emergency revoke", "ok")
	writeJSON(w, http.StatusOK, map[string]any{"revoked": count})
}

func (s *Server) handleAdminRevokeSingleSession(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	id := r.PathValue("id")
	prefix := r.PathValue("prefix")
	revoked, err := s.store.RevokeSingleSession(r.Context(), id, prefix)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	s.store.RecordAdminAudit(r.Context(), actor, "session_revoked_single", id, prefix, "ok")
	writeJSON(w, http.StatusOK, map[string]bool{"revoked": revoked})
}

func (s *Server) handleAdminAuditLogs(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.store.ListAdminAuditLogs(r.Context(), limit)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load audit logs"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleAdminAnalytics(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	report, err := s.store.GetAdminAnalytics(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load analytics"})
		return
	}
	writeJSON(w, http.StatusOK, report)
}

func (s *Server) handleAdminGames(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	q := r.URL.Query().Get("q")
	filter := r.URL.Query().Get("filter")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))

	res, err := s.store.AdminListGames(r.Context(), q, filter, limit, offset)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load games"})
		return
	}
	writeJSON(w, http.StatusOK, res)
}
