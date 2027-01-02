package api

import (
	"encoding/json"
	"io"
	"mime"
	"net/http"
)

func (s *Server) handlePreferences(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	if user.AuthProvider == "guest" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "account required"})
		return
	}

	if r.Method == http.MethodGet {
		values, err := s.store.ReadPreferences(r.Context(), user.ID)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "could not load preferences"})
			return
		}
		writeJSON(w, http.StatusOK, values)
		return
	}

	if origin := r.Header.Get("Origin"); origin != "" && !s.isOriginAllowed(origin, r.Host) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "origin not allowed"})
		return
	}
	contentType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if contentType != "application/json" {
		writeJSON(w, http.StatusUnsupportedMediaType, map[string]string{"error": "JSON required"})
		return
	}

	var changes map[string]json.RawMessage
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	if decoder.Decode(&changes) != nil || decoder.Decode(new(any)) != io.EOF || len(changes) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid preferences"})
		return
	}
	for key, value := range changes {
		if !validPreference(key, value) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid preference", "field": key})
			return
		}
	}
	if err := s.store.WritePreferences(r.Context(), user.ID, changes); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "could not save preferences"})
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func validPreference(key string, value json.RawMessage) bool {
	var decoded any
	if json.Unmarshal(value, &decoded) != nil {
		return false
	}
	switch key {
	case "sound", "haptics", "coordinates", "legalMoves", "animations", "showArrows", "engineEnabled", "autoReview", "notifyTelegram", "sidebarCollapsed":
		_, ok := decoded.(bool)
		return ok
	case "lang":
		return decoded == "uz" || decoded == "en"
	case "theme":
		return decoded == "mira" || decoded == "slate" || decoded == "walnut"
	case "orientation":
		return decoded == "white" || decoded == "black"
	case "playSide":
		return decoded == "white" || decoded == "black" || decoded == "random"
	case "timeControl":
		return decoded == "1+0" || decoded == "3+0" || decoded == "3+2" || decoded == "5+0" || decoded == "10+0" || decoded == "0+0"
	case "depth":
		return decoded == float64(14) || decoded == float64(15) || decoded == float64(18) || decoded == float64(22)
	case "multiPv":
		n, ok := decoded.(float64)
		return ok && n >= 1 && n <= 5 && n == float64(int(n))
	default:
		return false
	}
}
