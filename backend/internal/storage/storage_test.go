package storage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
)

func openTestStore(t *testing.T) *Store {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test.db")
	st, err := Open(dbPath)
	if err != nil {
		t.Fatalf("open test store: %v", err)
	}
	t.Cleanup(func() {
		_ = st.Close()
	})
	return st
}

func TestAuthIsolationSaveReloadRestoreAndConflicts(t *testing.T) {
	ctx := context.Background()
	st := openTestStore(t)

	guestSess, err := st.CreateGuestSession(ctx, "Baxtiyor")
	if err != nil {
		t.Fatalf("guest session: %v", err)
	}
	userA, err := st.RegisterLocalUser(ctx, "baxtiyor", "secret123", "Baxtiyor", guestSess.User.ID)
	if err != nil {
		t.Fatalf("upgrade guest to local: %v", err)
	}
	if userA.User.ID != guestSess.User.ID {
		t.Fatalf("expected upgraded guest to keep user ID")
	}

	relogged, err := st.LoginLocalUser(ctx, "baxtiyor", "secret123")
	if err != nil || relogged.User.ID != userA.User.ID {
		t.Fatalf("relogin failed: %v", err)
	}

	userB, err := st.RegisterLocalUser(ctx, "otheruser", "password123", "Other", "")
	if err != nil {
		t.Fatalf("register user B: %v", err)
	}

	tree := json.RawMessage(`{"startFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","rootId":"root","nodes":{"root":{"id":"root","parentId":null,"children":["n1"],"ply":0,"moveNum":1,"side":"b","san":"","uci":"","from":"","to":"","fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"},"n1":{"id":"n1","parentId":"root","children":[],"ply":1,"moveNum":1,"side":"w","san":"e4","uci":"e2e4","from":"e2","to":"e4","fen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1","comment":"Strong opening"}}}`)

	created, isNew, err := st.SaveGame(ctx, userA.User.ID, SaveGameInput{
		IdempotencyKey:     "idem-001",
		Title:              "Baxtiyor vs Friend",
		WhitePlayer:        "Baxtiyor",
		BlackPlayer:        "Friend",
		Result:             "1-0",
		GameDate:           "2026.12.31",
		OpeningName:        "Sicilian Defense",
		ECOCode:            "B20",
		Source:             "live",
		Status:             "completed",
		PlyCount:           1,
		LastViewedNodeID:   "n1",
		ContentFingerprint: "fp-match-1",
		TreeJSON:           tree,
	})
	if err != nil || !isNew {
		t.Fatalf("save game failed: err=%v isNew=%v", err, isNew)
	}

	idemReplay, isNew2, err := st.SaveGame(ctx, userA.User.ID, SaveGameInput{
		IdempotencyKey:     "idem-001",
		Title:              "Baxtiyor vs Friend",
		ContentFingerprint: "fp-match-1",
		TreeJSON:           tree,
	})
	if err != nil || isNew2 || idemReplay.ID != created.ID {
		t.Fatalf("idempotent save failed: err=%v isNew=%v id=%s", err, isNew2, idemReplay.ID)
	}

	_, _, dupErr := st.SaveGame(ctx, userA.User.ID, SaveGameInput{
		Title:              "Baxtiyor vs Friend",
		ContentFingerprint: "fp-match-1",
		TreeJSON:           tree,
	})
	var dup *DuplicateError
	if !errors.As(dupErr, &dup) || dup.ExistingID != created.ID {
		t.Fatalf("expected DuplicateError, got %v", dupErr)
	}

	cloned, isNewClone, err := st.SaveGame(ctx, userA.User.ID, SaveGameInput{
		Title:              "Baxtiyor vs Friend (Copy)",
		AllowDuplicate:     true,
		ContentFingerprint: "fp-match-1",
		TreeJSON:           tree,
	})
	if err != nil || !isNewClone || cloned.ID == created.ID {
		t.Fatalf("explicit clone failed: err=%v", err)
	}

	if _, err := st.GetGame(ctx, userB.User.ID, created.ID, false); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden for userB reading userA game, got %v", err)
	}
	if err := st.SoftDeleteGame(ctx, userB.User.ID, created.ID); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden for userB deleting userA game, got %v", err)
	}

	v1 := int64(1)
	updated, _, err := st.SaveGame(ctx, userA.User.ID, SaveGameInput{
		ID:              created.ID,
		ExpectedVersion: &v1,
		Title:           "Updated Title",
		TreeJSON:        tree,
	})
	if err != nil || updated.Version != 2 {
		t.Fatalf("update failed: err=%v", err)
	}

	_, _, conflictErr := st.SaveGame(ctx, userA.User.ID, SaveGameInput{
		ID:              created.ID,
		ExpectedVersion: &v1,
		Title:           "Stale Device Edit",
		TreeJSON:        tree,
	})
	var ce *ConflictError
	if !errors.As(conflictErr, &ce) || ce.CurrentVersion != 2 {
		t.Fatalf("expected ConflictError(version=2), got %v", conflictErr)
	}

	if err := st.SoftDeleteGame(ctx, userA.User.ID, created.ID); err != nil {
		t.Fatalf("soft delete failed: %v", err)
	}
	activeList, err := st.ListGames(ctx, ListGamesQuery{OwnerID: userA.User.ID})
	if err != nil || activeList.TotalCount != 1 {
		t.Fatalf("expected 1 active game after delete, got %d err=%v", activeList.TotalCount, err)
	}
	restored, err := st.RestoreGame(ctx, userA.User.ID, created.ID)
	if err != nil || restored.DeletedAt != nil {
		t.Fatalf("restore failed: err=%v", err)
	}
	afterRestore, _ := st.ListGames(ctx, ListGamesQuery{OwnerID: userA.User.ID})
	if afterRestore.TotalCount != 2 {
		t.Fatalf("expected 2 active games after restore, got %d", afterRestore.TotalCount)
	}
}

func TestPersistentAnalysisPositionCacheAndCursorPagination(t *testing.T) {
	ctx := context.Background()
	st := openTestStore(t)

	sess, err := st.CreateGuestSession(ctx, "Tester")
	if err != nil {
		t.Fatalf("session: %v", err)
	}
	tree := json.RawMessage(`{"startFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","rootId":"root","nodes":{}}`)

	var firstID string
	for i := 0; i < 65; i++ {
		rec, _, err := st.SaveGame(ctx, sess.User.ID, SaveGameInput{
			Title:              fmt.Sprintf("Match %03d", i),
			WhitePlayer:        "Tester",
			BlackPlayer:        fmt.Sprintf("Opponent %d", i),
			Source:             "pgn_import",
			AllowDuplicate:     true,
			ContentFingerprint: fmt.Sprintf("fp-%d", i),
			TreeJSON:           tree,
		})
		if err != nil {
			t.Fatalf("seed game %d: %v", i, err)
		}
		if i == 0 {
			firstID = rec.ID
		}
	}

	seen := make(map[string]bool)
	cursor := ""
	pages := 0
	for {
		res, err := st.ListGames(ctx, ListGamesQuery{
			OwnerID: sess.User.ID,
			Sort:    "updated",
			Limit:   20,
			Cursor:  cursor,
		})
		if err != nil {
			t.Fatalf("list page %d: %v", pages, err)
		}
		pages++
		for _, item := range res.Items {
			if seen[item.ID] {
				t.Fatalf("duplicate item %s across cursor pages", item.ID)
			}
			seen[item.ID] = true
		}
		if !res.HasMore {
			break
		}
		cursor = res.NextCursor
	}
	if len(seen) != 65 || pages != 4 {
		t.Fatalf("expected 65 unique items across 4 pages, got %d items in %d pages", len(seen), pages)
	}

	accW := 82.4
	accB := 79.1
	partial, err := st.SaveGameAnalysis(ctx, SaveAnalysisInput{
		GameID:        firstID,
		OwnerID:       sess.User.ID,
		EngineName:    "Stockfish 19",
		EngineVersion: "19",
		ConfigHash:    "d14-m2",
		TargetDepth:   14,
		Status:        "partial",
		AnalyzedPlies: 53,
		TotalPlies:    80,
		WhiteAccuracy: &accW,
		BlackAccuracy: &accB,
		ReviewJSON:    json.RawMessage(`{"plies":53}`),
	})
	if err != nil || partial.Status != "partial" || partial.AnalyzedPlies != 53 {
		t.Fatalf("save partial analysis failed: %+v err=%v", partial, err)
	}

	complete, err := st.SaveGameAnalysis(ctx, SaveAnalysisInput{
		GameID:        firstID,
		OwnerID:       sess.User.ID,
		EngineName:    "Stockfish 19",
		EngineVersion: "19",
		ConfigHash:    "d14-m2",
		TargetDepth:   14,
		Status:        "complete",
		AnalyzedPlies: 80,
		TotalPlies:    80,
		WhiteAccuracy: &accW,
		BlackAccuracy: &accB,
		ReviewJSON:    json.RawMessage(`{"plies":80}`),
	})
	if err != nil || complete.Status != "complete" || complete.AnalyzedPlies != 80 {
		t.Fatalf("complete analysis failed: %+v err=%v", complete, err)
	}

	if err := st.PutPositionCache(ctx, PositionCacheEntry{
		CacheKey:      "k1",
		NormalizedFEN: "start",
		EngineName:    "Stockfish 19",
		EngineVersion: "19",
		Depth:         18,
		MultiPV:       3,
		FrameJSON:     []byte(`{"depth":18}`),
	}); err != nil {
		t.Fatalf("put cache depth 18: %v", err)
	}
	if err := st.PutPositionCache(ctx, PositionCacheEntry{
		CacheKey:      "k1",
		NormalizedFEN: "start",
		EngineName:    "Stockfish 19",
		EngineVersion: "19",
		Depth:         12,
		MultiPV:       3,
		FrameJSON:     []byte(`{"depth":12}`),
	}); err != nil {
		t.Fatalf("put lower depth: %v", err)
	}
	raw, depth, ok := st.GetPositionCache(ctx, "k1", 12)
	if !ok || depth != 18 || string(raw) != `{"depth":18}` {
		t.Fatalf("higher depth cache was overwritten! ok=%v depth=%d raw=%s", ok, depth, string(raw))
	}
}
