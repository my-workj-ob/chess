package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

const GuestGameTTL = 10 * time.Minute

type GuestGameRecord struct {
	ID             string          `json:"id"`
	OwnerID        string          `json:"ownerId"`
	GameJSON       json.RawMessage `json:"game"`
	AnalysisJSON   json.RawMessage `json:"analysis,omitempty"`
	LastActivityAt int64           `json:"lastActivityAt"`
	ExpiresAt      int64           `json:"expiresAt"`
	RemainingSec   int64           `json:"remainingSec"`
	CreatedAt      int64           `json:"createdAt"`
	UpdatedAt      int64           `json:"updatedAt"`
}

func (s *Store) SaveGuestGame(ctx context.Context, ownerID string, gameJSON, analysisJSON []byte) (*GuestGameRecord, error) {
	if strings.TrimSpace(ownerID) == "" {
		return nil, ErrForbidden
	}
	if len(gameJSON) == 0 {
		return nil, errors.New("game payload is required")
	}
	if len(gameJSON) > 2*1024*1024 {
		return nil, errors.New("guest game payload exceeds limit")
	}

	compGame, err := compressBytes(gameJSON)
	if err != nil {
		return nil, err
	}
	var compAnalysis []byte
	if len(analysisJSON) > 0 && len(analysisJSON) <= 4*1024*1024 {
		compAnalysis, err = compressBytes(analysisJSON)
		if err != nil {
			return nil, err
		}
	}

	now := s.now()
	nowMs := now.UnixMilli()
	expiresAt := now.Add(GuestGameTTL).UnixMilli()
	id := "gg_" + randomHex(10)

	_, err = s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO guest_games(id, owner_id, game_json, analysis_json, last_activity_at, expires_at, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(owner_id) DO UPDATE SET
			game_json = excluded.game_json,
			analysis_json = COALESCE(excluded.analysis_json, guest_games.analysis_json),
			last_activity_at = excluded.last_activity_at,
			expires_at = excluded.expires_at,
			updated_at = excluded.updated_at`),
		id, ownerID, compGame, compAnalysis, nowMs, expiresAt, nowMs, nowMs,
	)
	if err != nil {
		return nil, err
	}

	return s.GetGuestGame(ctx, ownerID)
}

func (s *Store) GetGuestGame(ctx context.Context, ownerID string) (*GuestGameRecord, error) {
	if strings.TrimSpace(ownerID) == "" {
		return nil, ErrForbidden
	}
	var rec GuestGameRecord
	var gameBlob, analysisBlob []byte
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, owner_id, game_json, analysis_json, last_activity_at, expires_at, created_at, updated_at
		 FROM guest_games WHERE owner_id = ?`),
		ownerID,
	).Scan(&rec.ID, &rec.OwnerID, &gameBlob, &analysisBlob, &rec.LastActivityAt, &rec.ExpiresAt, &rec.CreatedAt, &rec.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}

	nowMs := s.now().UnixMilli()
	if nowMs >= rec.ExpiresAt {
		_, _ = s.db.ExecContext(ctx, s.rebind(`DELETE FROM guest_games WHERE owner_id = ?`), ownerID)
		return nil, ErrNotFound
	}

	rawGame, err := decompressBytes(gameBlob)
	if err != nil {
		return nil, err
	}
	rec.GameJSON = json.RawMessage(rawGame)
	if len(analysisBlob) > 0 {
		if rawAnalysis, aErr := decompressBytes(analysisBlob); aErr == nil {
			rec.AnalysisJSON = json.RawMessage(rawAnalysis)
		}
	}
	rem := (rec.ExpiresAt - nowMs) / 1000
	if rem < 0 {
		rem = 0
	}
	rec.RemainingSec = rem
	return &rec, nil
}

func (s *Store) DeleteGuestGame(ctx context.Context, ownerID string) (bool, error) {
	if strings.TrimSpace(ownerID) == "" {
		return false, ErrForbidden
	}
	res, err := s.db.ExecContext(ctx, s.rebind(`DELETE FROM guest_games WHERE owner_id = ?`), ownerID)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) CleanupExpiredGuestGames(ctx context.Context) (int64, error) {
	nowMs := s.now().UnixMilli()
	res, err := s.db.ExecContext(ctx, s.rebind(`DELETE FROM guest_games WHERE expires_at <= ?`), nowMs)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

func (s *Store) TransferGuestGameToLibrary(ctx context.Context, guestOwnerID, targetOwnerID string) (*GameRecord, error) {
	if strings.TrimSpace(guestOwnerID) == "" || strings.TrimSpace(targetOwnerID) == "" {
		return nil, nil
	}
	gg, err := s.GetGuestGame(ctx, guestOwnerID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}

	var payload SaveGameInput
	if err := json.Unmarshal(gg.GameJSON, &payload); err != nil {
		_, _ = s.DeleteGuestGame(ctx, guestOwnerID)
		return nil, nil
	}
	if len(payload.TreeJSON) == 0 {
		_, _ = s.DeleteGuestGame(ctx, guestOwnerID)
		return nil, nil
	}
	payload.ID = ""
	payload.ExpectedVersion = nil
	payload.AllowDuplicate = false
	payload.IdempotencyKey = "guest_transfer_" + gg.ID

	saved, _, saveErr := s.SaveGame(ctx, targetOwnerID, payload)
	if saveErr != nil {
		var dup *DuplicateError
		if errors.As(saveErr, &dup) && dup.ExistingID != "" {
			_, _ = s.DeleteGuestGame(ctx, guestOwnerID)
			return s.GetGame(ctx, targetOwnerID, dup.ExistingID, false)
		}
		return nil, saveErr
	}

	if len(gg.AnalysisJSON) > 0 && saved != nil {
		var revMeta struct {
			Depth int `json:"depth"`
			Plies []any `json:"plies"`
			White struct {
				Accuracy float64 `json:"accuracy"`
			} `json:"white"`
			Black struct {
				Accuracy float64 `json:"accuracy"`
			} `json:"black"`
		}
		if json.Unmarshal(gg.AnalysisJSON, &revMeta) == nil && len(revMeta.Plies) > 0 {
			wAcc := revMeta.White.Accuracy
			bAcc := revMeta.Black.Accuracy
			_, _ = s.SaveGameAnalysis(ctx, SaveAnalysisInput{
				GameID:        saved.ID,
				OwnerID:       targetOwnerID,
				EngineName:    "Stockfish",
				EngineVersion: "transfer",
				ConfigHash:    "guest-transfer",
				TargetDepth:   maxInt(10, revMeta.Depth),
				Status:        "complete",
				AnalyzedPlies: len(revMeta.Plies),
				TotalPlies:    len(revMeta.Plies),
				WhiteAccuracy: &wAcc,
				BlackAccuracy: &bAcc,
				ReviewJSON:    gg.AnalysisJSON,
			})
		}
	}

	_, _ = s.DeleteGuestGame(ctx, guestOwnerID)
	return saved, nil
}
