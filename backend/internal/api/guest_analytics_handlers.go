package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"chessuz/backend/internal/security"
	"chessuz/backend/internal/storage"
)

func (s *Server) handleGetGuestGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	rec, err := s.store.GetGuestGame(r.Context(), user.ID)
	if err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "no active temporary game"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load temporary game"})
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (s *Server) handleSaveGuestGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	var payload struct {
		Game     json.RawMessage `json:"game"`
		Analysis json.RawMessage `json:"analysis,omitempty"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4*1024*1024)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid guest game payload"})
		return
	}
	rec, err := s.store.SaveGuestGame(r.Context(), user.ID, payload.Game, payload.Analysis)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (s *Server) handleDeleteGuestGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	deleted, err := s.store.DeleteGuestGame(r.Context(), user.ID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to delete temporary game"})
		return
	}
	if deleted {
		meta := security.ClassifyRequest(r)
		_, _ = s.store.RecordAnalyticsEvent(r.Context(), storage.AnalyticsEventInput{
			SessionID:    user.ID,
			UserID:       user.ID,
			EventName:    "game_exited",
			Source:       "website",
			DeviceType:   meta.DeviceType,
			TrafficClass: string(meta.TrafficClass),
		})
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": deleted})
}

func (s *Server) handleVerifyTurnstile(w http.ResponseWriter, r *http.Request) {
	var payload struct {
		Token     string `json:"token"`
		SessionID string `json:"sessionId,omitempty"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid verification payload"})
		return
	}
	meta := security.ClassifyRequest(r)
	clientIP := s.limiter.ExtractClientIP(r)
	sessID := strings.TrimSpace(payload.SessionID)
	if user, err := s.resolveRequestUser(r); err == nil && user != nil && sessID == "" {
		sessID = user.ID
	}

	if !s.turnstile.Configured() {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"verified":   false,
			"configured": false,
			"error":      "turnstile verification is not configured on this server",
		})
		return
	}

	ok, err := s.turnstile.Verify(r.Context(), payload.Token, clientIP)
	if err != nil || !ok {
		if s.store != nil && sessID != "" {
			_, _ = s.store.RecordAnalyticsEvent(r.Context(), storage.AnalyticsEventInput{
				SessionID:    sessID,
				EventName:    "verification_failed",
				Source:       "website",
				DeviceType:   meta.DeviceType,
				TrafficClass: string(meta.TrafficClass),
			})
		}
		writeJSON(w, http.StatusForbidden, map[string]any{
			"verified": false,
			"error":    "verification failed",
		})
		return
	}

	if s.store != nil && sessID != "" {
		_, _ = s.store.RecordAnalyticsEvent(r.Context(), storage.AnalyticsEventInput{
			SessionID:    sessID,
			EventName:    "verification_passed",
			Source:       "website",
			DeviceType:   meta.DeviceType,
			TrafficClass: string(security.TrafficVerifiedHuman),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"verified":   true,
		"configured": true,
	})
}

func (s *Server) handleRecordAnalyticsEvent(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeJSON(w, http.StatusOK, map[string]bool{"recorded": false})
		return
	}
	var payload struct {
		SessionID string `json:"sessionId"`
		EventName string `json:"eventName"`
		Source    string `json:"source,omitempty"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid analytics payload"})
		return
	}
	meta := security.ClassifyRequest(r)
	userID := ""
	if user, err := s.resolveRequestUser(r); err == nil && user != nil {
		userID = user.ID
	}
	recorded, err := s.store.RecordAnalyticsEvent(r.Context(), storage.AnalyticsEventInput{
		SessionID:    payload.SessionID,
		UserID:       userID,
		EventName:    payload.EventName,
		Source:       payload.Source,
		DeviceType:   meta.DeviceType,
		TrafficClass: string(meta.TrafficClass),
	})
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "unable to record event"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"recorded":     recorded,
		"trafficClass": meta.TrafficClass,
	})
}

func (s *Server) handleCoachDNA(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	report, err := s.store.GetUserCoachDNA(r.Context(), user.ID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to build chess dna"})
		return
	}
	writeJSON(w, http.StatusOK, report)
}

func (s *Server) handleSubmitFeedback(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	var payload struct {
		Message string `json:"message"`
		Contact string `json:"contact,omitempty"`
		Page    string `json:"page,omitempty"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid feedback payload"})
		return
	}
	userID := ""
	displayName := "Mehmon"
	if user, err := s.resolveRequestUser(r); err == nil && user != nil {
		userID = user.ID
		if strings.TrimSpace(user.DisplayName) != "" {
			displayName = user.DisplayName
		}
	}
	rec, err := s.store.CreateFeedback(r.Context(), userID, displayName, payload.Contact, payload.Page, payload.Message)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, rec)
}

func (s *Server) handleAdminFeedback(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.store == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "storage unavailable"})
		return
	}
	items, err := s.store.ListFeedback(r.Context(), 100)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load feedback"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}
