package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"chessuz/backend/internal/security"
	"chessuz/backend/internal/storage"
)

const sessionCookieName = "chessuz_session"

type registerPayload struct {
	Username    string `json:"username"`
	Password    string `json:"password"`
	DisplayName string `json:"displayName,omitempty"`
}

type loginPayload struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type guestPayload struct {
	DisplayName string `json:"displayName,omitempty"`
}

type authResponse struct {
	Token     string             `json:"token,omitempty"`
	User      storage.User       `json:"user"`
	Limits    storage.PlanLimits `json:"limits"`
	ExpiresAt int64              `json:"expiresAt,omitempty"`
}

func (s *Server) extractSessionToken(r *http.Request) string {
	if auth := strings.TrimSpace(r.Header.Get("Authorization")); auth != "" {
		if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
			return strings.TrimSpace(auth[7:])
		}
	}
	if c, err := r.Cookie(sessionCookieName); err == nil && strings.TrimSpace(c.Value) != "" {
		return strings.TrimSpace(c.Value)
	}
	return ""
}

func (s *Server) resolveRequestUser(r *http.Request) (*storage.User, error) {
	if s.store == nil {
		return nil, storage.ErrNotFound
	}
	tok := s.extractSessionToken(r)
	if tok == "" {
		return nil, storage.ErrNotFound
	}
	return s.store.ResolveSession(r.Context(), tok)
}

func (s *Server) requireUser(w http.ResponseWriter, r *http.Request) (*storage.User, bool) {
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return nil, false
	}
	user, err := s.resolveRequestUser(r)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "authentication required"})
		return nil, false
	}
	return user, true
}

func (s *Server) setSessionCookie(w http.ResponseWriter, r *http.Request, token string, expiresAtMs int64) {
	isSecure := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	sameSite := http.SameSiteLaxMode
	if isSecure && r.Header.Get("Origin") != "" {
		sameSite = http.SameSiteNoneMode
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    token,
		Path:     "/",
		Expires:  time.UnixMilli(expiresAtMs),
		HttpOnly: true,
		Secure:   isSecure,
		SameSite: sameSite,
	})
}

func (s *Server) clearSessionCookie(w http.ResponseWriter, r *http.Request) {
	isSecure := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	sameSite := http.SameSiteLaxMode
	if isSecure && r.Header.Get("Origin") != "" {
		sameSite = http.SameSiteNoneMode
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   isSecure,
		SameSite: sameSite,
	})
}

func (s *Server) handleAuthMe(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, authResponse{
		User:   *user,
		Limits: storage.ResolvePlanLimits(user.PlanTier),
	})
}

func (s *Server) handleAuthGuest(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	if existing, err := s.resolveRequestUser(r); err == nil && existing != nil {
		writeJSON(w, http.StatusOK, authResponse{
			Token:  s.extractSessionToken(r),
			User:   *existing,
			Limits: storage.ResolvePlanLimits(existing.PlanTier),
		})
		return
	}

	var payload guestPayload
	if r.Body != nil {
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&payload)
	}
	sess, err := s.store.CreateGuestSession(r.Context(), payload.DisplayName)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create session"})
		return
	}
	meta := security.ClassifyRequest(r)
	s.store.AttachSessionMetadata(r.Context(), sess.Token, meta.DeviceType, meta.Browser, meta.OS, meta.Country)
	_, _ = s.store.RecordAnalyticsEvent(r.Context(), storage.AnalyticsEventInput{
		SessionID:    sess.User.ID,
		UserID:       sess.User.ID,
		EventName:    "guest_session_created",
		Source:       "website",
		DeviceType:   meta.DeviceType,
		TrafficClass: string(meta.TrafficClass),
	})
	s.setSessionCookie(w, r, sess.Token, sess.ExpiresAt)
	writeJSON(w, http.StatusCreated, authResponse{
		Token:     sess.Token,
		User:      sess.User,
		Limits:    storage.ResolvePlanLimits(sess.User.PlanTier),
		ExpiresAt: sess.ExpiresAt,
	})
}

func (s *Server) handleAuthRegister(w http.ResponseWriter, r *http.Request) {
	if s.authLimiter != nil && !s.authLimiter.Allow(s.limiter.ExtractClientIP(r)) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many authentication attempts"})
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	var payload registerPayload
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	upgradeGuestID := ""
	if cur, err := s.resolveRequestUser(r); err == nil && cur != nil && cur.AuthProvider == "guest" {
		upgradeGuestID = cur.ID
	}

	sess, err := s.store.RegisterLocalUser(r.Context(), payload.Username, payload.Password, payload.DisplayName, upgradeGuestID)
	if err != nil {
		if errors.Is(err, storage.ErrForbidden) {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "guest session already converted"})
			return
		}
		if errors.Is(err, storage.ErrUsernameTaken) {
			writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if upgradeGuestID != "" {
		_, _ = s.store.TransferGuestGameToLibrary(r.Context(), upgradeGuestID, sess.User.ID)
	}
	meta := security.ClassifyRequest(r)
	s.store.AttachSessionMetadata(r.Context(), sess.Token, meta.DeviceType, meta.Browser, meta.OS, meta.Country)
	_, _ = s.store.RecordAnalyticsEvent(r.Context(), storage.AnalyticsEventInput{
		SessionID:    sess.User.ID,
		UserID:       sess.User.ID,
		EventName:    "registration_completed",
		Source:       "website",
		DeviceType:   meta.DeviceType,
		TrafficClass: string(meta.TrafficClass),
	})
	s.setSessionCookie(w, r, sess.Token, sess.ExpiresAt)
	writeJSON(w, http.StatusCreated, authResponse{
		Token:     sess.Token,
		User:      sess.User,
		Limits:    storage.ResolvePlanLimits(sess.User.PlanTier),
		ExpiresAt: sess.ExpiresAt,
	})
}

func (s *Server) handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	if s.authLimiter != nil && !s.authLimiter.Allow(s.limiter.ExtractClientIP(r)) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many authentication attempts"})
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	var payload loginPayload
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payload"})
		return
	}
	guestID := ""
	if cur, err := s.resolveRequestUser(r); err == nil && cur != nil && cur.AuthProvider == "guest" {
		guestID = cur.ID
	}
	sess, err := s.store.LoginLocalUser(r.Context(), payload.Username, payload.Password)
	if err != nil {
		if errors.Is(err, storage.ErrForbidden) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "account is restricted or banned"})
			return
		}
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid username or password"})
		return
	}
	if guestID != "" && guestID != sess.User.ID {
		_, _ = s.store.TransferGuestGameToLibrary(r.Context(), guestID, sess.User.ID)
	}
	meta := security.ClassifyRequest(r)
	s.store.AttachSessionMetadata(r.Context(), sess.Token, meta.DeviceType, meta.Browser, meta.OS, meta.Country)
	s.setSessionCookie(w, r, sess.Token, sess.ExpiresAt)
	writeJSON(w, http.StatusOK, authResponse{
		Token:     sess.Token,
		User:      sess.User,
		Limits:    storage.ResolvePlanLimits(sess.User.PlanTier),
		ExpiresAt: sess.ExpiresAt,
	})
}

func (s *Server) handleAuthLogout(w http.ResponseWriter, r *http.Request) {
	if s.store != nil {
		if tok := s.extractSessionToken(r); tok != "" {
			if err := s.store.DeleteSession(r.Context(), tok); err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to end session"})
				return
			}
		}
	}
	s.clearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
