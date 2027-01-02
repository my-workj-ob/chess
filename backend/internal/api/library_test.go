package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"chessuz/backend/internal/config"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/storage"
)

func TestLibraryHTTPAuthIsolationDuplicateConflictAndRestore(t *testing.T) {
	cfg := config.Load()
	cfg.RateLimitPerMinute = 1000
	store, err := storage.Open(filepath.Join(t.TempDir(), "api_test.db"))
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	defer store.Close()

	srv := NewServer(cfg, nil, metrics.NewCollector())
	srv.SetStore(store)
	defer srv.Close()
	handler := srv.Handler()

	doReq := func(method, path, token string, body any, headers map[string]string) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			_ = json.NewEncoder(&buf).Encode(body)
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}

	unauth := doReq("GET", "/api/v1/library/games", "", nil, nil)
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", unauth.Code)
	}

	regA := doReq("POST", "/api/v1/auth/register", "", map[string]string{
		"username":    "alice_chess",
		"password":    "password123",
		"displayName": "Alice",
	}, nil)
	if regA.Code != http.StatusCreated {
		t.Fatalf("register A failed: %d %s", regA.Code, regA.Body.String())
	}
	var authA struct {
		Token string       `json:"token"`
		User  storage.User `json:"user"`
	}
	_ = json.Unmarshal(regA.Body.Bytes(), &authA)

	regB := doReq("POST", "/api/v1/auth/register", "", map[string]string{
		"username":    "bob_chess",
		"password":    "password123",
		"displayName": "Bob",
	}, nil)
	var authB struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(regB.Body.Bytes(), &authB)

	tree := json.RawMessage(`{"startFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","rootId":"root","nodes":{"root":{"id":"root","parentId":null,"children":["n1"],"ply":0,"moveNum":1,"side":"b","san":"","uci":"","from":"","to":"","fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"},"n1":{"id":"n1","parentId":"root","children":[],"ply":1,"moveNum":1,"side":"w","san":"e4","uci":"e2e4","from":"e2","to":"e4","fen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"}}}`)

	createRes := doReq("POST", "/api/v1/library/games", authA.Token, map[string]any{
		"title":              "Alice Opening Study",
		"whitePlayer":        "Alice",
		"blackPlayer":        "Opponent",
		"result":             "1-0",
		"plyCount":           1,
		"contentFingerprint": "fp-alice-1",
		"tree":               tree,
	}, map[string]string{"Idempotency-Key": "req-save-1"})
	if createRes.Code != http.StatusCreated {
		t.Fatalf("create game failed: %d %s", createRes.Code, createRes.Body.String())
	}
	var created storage.GameRecord
	_ = json.Unmarshal(createRes.Body.Bytes(), &created)

	for _, search := range []struct {
		query string
		want  int
	}{
		{"opponent+alice", 1},
		{"opponent+missing", 0},
		{"%25", 0},
		{"_", 0},
	} {
		t.Run("search "+search.query, func(t *testing.T) {
			rec := doReq("GET", "/api/v1/library/games?search="+search.query, authA.Token, nil, nil)
			var list storage.ListGamesResult
			if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil || rec.Code != http.StatusOK || list.TotalCount != search.want {
				t.Fatalf("search returned %d games, want %d (status %d): %s", list.TotalCount, search.want, rec.Code, rec.Body.String())
			}
		})
	}

	repeatRes := doReq("POST", "/api/v1/library/games", authA.Token, map[string]any{
		"title":              "Alice Opening Study",
		"contentFingerprint": "fp-alice-1",
		"tree":               tree,
	}, map[string]string{"Idempotency-Key": "req-save-1"})
	if repeatRes.Code != http.StatusOK {
		t.Fatalf("expected idempotent replay 200, got %d", repeatRes.Code)
	}

	bobRead := doReq("GET", "/api/v1/library/games/"+created.ID, authB.Token, nil, nil)
	if bobRead.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when Bob reads Alice game, got %d", bobRead.Code)
	}

	updRes := doReq("PUT", "/api/v1/library/games/"+created.ID, authA.Token, map[string]any{
		"expectedVersion": 1,
		"title":           "Alice Updated Study",
		"tree":            tree,
	}, nil)
	if updRes.Code != http.StatusOK {
		t.Fatalf("update failed: %d %s", updRes.Code, updRes.Body.String())
	}

	staleRes := doReq("PUT", "/api/v1/library/games/"+created.ID, authA.Token, map[string]any{
		"expectedVersion": 1,
		"title":           "Stale Device Title",
		"tree":            tree,
	}, nil)
	if staleRes.Code != http.StatusConflict {
		t.Fatalf("expected 409 conflict on stale version, got %d", staleRes.Code)
	}

	delRes := doReq("DELETE", "/api/v1/library/games/"+created.ID, authA.Token, nil, nil)
	if delRes.Code != http.StatusOK {
		t.Fatalf("delete failed: %d", delRes.Code)
	}

	restRes := doReq("POST", "/api/v1/library/games/"+created.ID+"/restore", authA.Token, nil, nil)
	if restRes.Code != http.StatusOK {
		t.Fatalf("restore failed: %d", restRes.Code)
	}
}
