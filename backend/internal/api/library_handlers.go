package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/storage"
)

type saveAnalysisPayload struct {
	EngineName    string          `json:"engineName,omitempty"`
	EngineVersion string          `json:"engineVersion,omitempty"`
	ConfigHash    string          `json:"configHash,omitempty"`
	TargetDepth   int             `json:"targetDepth"`
	Status        string          `json:"status"`
	AnalyzedPlies int             `json:"analyzedPlies"`
	TotalPlies    int             `json:"totalPlies"`
	WhiteAccuracy *float64        `json:"whiteAccuracy,omitempty"`
	BlackAccuracy *float64        `json:"blackAccuracy,omitempty"`
	Review        json.RawMessage `json:"review"`
}

type resumeReviewPayload struct {
	PGN     string `json:"pgn"`
	Depth   int    `json:"depth,omitempty"`
	MultiPV int    `json:"multiPv,omitempty"`
	Force   bool   `json:"force,omitempty"`
}

func (s *Server) handleListLibraryGames(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	res, err := s.store.ListGames(r.Context(), storage.ListGamesQuery{
		OwnerID:        user.ID,
		Search:         q.Get("search"),
		Filter:         q.Get("filter"),
		Sort:           q.Get("sort"),
		Limit:          limit,
		Cursor:         q.Get("cursor"),
		IncludeDeleted: q.Get("filter") == "trash" || q.Get("deleted") == "1",
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to list games"})
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCreateLibraryGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	limits := storage.ResolvePlanLimits(user.PlanTier)
	var input storage.SaveGameInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxInt64(limits.MaxPGNImportBytes*4, 2*1024*1024))).Decode(&input); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid game payload"})
		return
	}
	input.ID = ""
	if idem := strings.TrimSpace(r.Header.Get("Idempotency-Key")); idem != "" && input.IdempotencyKey == "" {
		input.IdempotencyKey = idem
	}

	rec, created, err := s.store.SaveGame(r.Context(), user.ID, input)
	if err != nil {
		s.writeLibraryError(w, err)
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSON(w, status, rec)
}

func (s *Server) handleGetLibraryGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	gameID := strings.TrimSpace(r.PathValue("id"))
	rec, err := s.store.GetGame(r.Context(), user.ID, gameID, true)
	if err != nil {
		s.writeLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (s *Server) handleUpdateLibraryGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	gameID := strings.TrimSpace(r.PathValue("id"))
	var input storage.SaveGameInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2*1024*1024)).Decode(&input); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid game payload"})
		return
	}
	input.ID = gameID
	rec, _, err := s.store.SaveGame(r.Context(), user.ID, input)
	if err != nil {
		s.writeLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (s *Server) handlePatchLibraryGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	gameID := strings.TrimSpace(r.PathValue("id"))
	var patch storage.PatchGameInput
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64*1024)).Decode(&patch); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid patch payload"})
		return
	}
	summary, err := s.store.PatchGame(r.Context(), user.ID, gameID, patch)
	if err != nil {
		s.writeLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

func (s *Server) handleDeleteLibraryGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	gameID := strings.TrimSpace(r.PathValue("id"))
	if err := s.store.SoftDeleteGame(r.Context(), user.ID, gameID); err != nil {
		s.writeLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "id": gameID})
}

func (s *Server) handleRestoreLibraryGame(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	gameID := strings.TrimSpace(r.PathValue("id"))
	summary, err := s.store.RestoreGame(r.Context(), user.ID, gameID)
	if err != nil {
		s.writeLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

func (s *Server) handleSaveLibraryGameAnalysis(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	gameID := strings.TrimSpace(r.PathValue("id"))
	var payload saveAnalysisPayload
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4*1024*1024)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid analysis payload"})
		return
	}
	ident := s.service.Identity()
	engineName := strings.TrimSpace(payload.EngineName)
	if engineName == "" {
		engineName = ident.Name
	}
	engineVer := strings.TrimSpace(payload.EngineVersion)
	if engineVer == "" {
		engineVer = ident.Name
	}
	cfgHash := strings.TrimSpace(payload.ConfigHash)
	if cfgHash == "" {
		cfgHash = fmt.Sprintf("d%d", payload.TargetDepth)
	}
	rec, err := s.store.SaveGameAnalysis(r.Context(), storage.SaveAnalysisInput{
		GameID:        gameID,
		OwnerID:       user.ID,
		EngineName:    engineName,
		EngineVersion: engineVer,
		ConfigHash:    cfgHash,
		TargetDepth:   payload.TargetDepth,
		Status:        payload.Status,
		AnalyzedPlies: payload.AnalyzedPlies,
		TotalPlies:    payload.TotalPlies,
		WhiteAccuracy: payload.WhiteAccuracy,
		BlackAccuracy: payload.BlackAccuracy,
		ReviewJSON:    payload.Review,
	})
	if err != nil {
		s.writeLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (s *Server) handleResumeLibraryGameReview(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	gameID := strings.TrimSpace(r.PathValue("id"))
	if _, err := s.store.GetGame(r.Context(), user.ID, gameID, false); err != nil {
		s.writeLibraryError(w, err)
		return
	}

	var payload resumeReviewPayload
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, s.cfg.MaxBodyBytes)).Decode(&payload); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid review payload"})
		return
	}

	depth := payload.Depth
	if depth <= 0 {
		depth = s.cfg.ReviewDepth
	}
	multiPV := payload.MultiPV
	if multiPV <= 0 {
		multiPV = s.cfg.ReviewMultiPV
	}
	ident := s.service.Identity()
	cfgHash := fmt.Sprintf("d%d-m%d", depth, multiPV)

	if !payload.Force {
		if existing, err := s.store.GetLatestGameAnalysis(r.Context(), user.ID, gameID); err == nil &&
			existing != nil &&
			existing.Status == "complete" &&
			existing.TargetDepth >= depth &&
			existing.EngineName == ident.Name {
			var cachedReview analysis.ReviewResponse
			if unmErr := json.Unmarshal(existing.ReviewJSON, &cachedReview); unmErr == nil && len(cachedReview.Plies) > 0 {
				writeJSON(w, http.StatusOK, map[string]any{
					"review":        cachedReview,
					"analysis":      existing,
					"fromCache":     true,
					"reusedPlies":   len(cachedReview.Plies),
					"computedPlies": 0,
				})
				return
			}
		}
	}

	rev, err := s.service.ReviewGame(r.Context(), analysis.ReviewRequest{
		PGN:     payload.PGN,
		Depth:   depth,
		MultiPV: multiPV,
	})
	if err != nil {
		code, msg := classifyClientError(err)
		writeJSON(w, code, map[string]string{"error": msg})
		return
	}

	rawReview, err := json.Marshal(rev)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to encode review"})
		return
	}
	wAcc := rev.White.Accuracy
	bAcc := rev.Black.Accuracy
	saved, saveErr := s.store.SaveGameAnalysis(r.Context(), storage.SaveAnalysisInput{
		GameID:        gameID,
		OwnerID:       user.ID,
		EngineName:    ident.Name,
		EngineVersion: ident.Name,
		ConfigHash:    cfgHash,
		TargetDepth:   rev.Depth,
		Status:        "complete",
		AnalyzedPlies: len(rev.Plies),
		TotalPlies:    len(rev.Plies),
		WhiteAccuracy: &wAcc,
		BlackAccuracy: &bAcc,
		ReviewJSON:    rawReview,
	})
	if saveErr != nil {
		s.writeLibraryError(w, saveErr)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"review":        rev,
		"analysis":      saved,
		"fromCache":     false,
		"reusedPlies":   0,
		"computedPlies": len(rev.Plies),
	})
}

func (s *Server) writeLibraryError(w http.ResponseWriter, err error) {
	var ce *storage.ConflictError
	if errors.As(err, &ce) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":          "conflict",
			"currentVersion": ce.CurrentVersion,
			"serverGame":     ce.ServerGame,
		})
		return
	}
	var de *storage.DuplicateError
	if errors.As(err, &de) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":      "duplicate",
			"existingId": de.ExistingID,
			"game":       de.Game,
		})
		return
	}
	if errors.Is(err, storage.ErrForbidden) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "access denied"})
		return
	}
	if errors.Is(err, storage.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "game not found"})
		return
	}
	writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}
