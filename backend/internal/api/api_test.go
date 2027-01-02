package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/api"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/metrics"
)

type mockEngine struct{}

func (m *mockEngine) Identity() engine.Identity {
	return engine.Identity{Name: "MockFish 19", Threads: 1, HashMB: 32, ConfigHash: "mock|1|32"}
}

func (m *mockEngine) PoolStats() (int, int, int) {
	return 2, 0, 2
}

func (m *mockEngine) Close() error {
	return nil
}

func (m *mockEngine) Analyze(ctx context.Context, req engine.SearchRequest, onFrame engine.FrameHandler) (engine.SearchFrame, error) {
	frame := engine.SearchFrame{
		FEN:      req.FEN,
		Depth:    req.Depth,
		SelDepth: req.Depth + 2,
		Nodes:    5000,
		NPS:      250000,
		TimeMs:   15,
		BestMove: "e2e4",
		Final:    true,
		Lines: []engine.Line{
			{
				Rank:     1,
				Depth:    req.Depth,
				SelDepth: req.Depth + 2,
				Score:    engine.Score{Kind: engine.ScoreCP, Value: 28},
				Nodes:    5000,
				NPS:      250000,
				PVUCI:    []string{"e2e4", "e7e5"},
			},
		},
	}
	if onFrame != nil {
		onFrame(frame)
	}
	return frame, nil
}

func TestHTTPHealthAnalyzeAndSecurityHeaders(t *testing.T) {
	cfg := config.Load()
	cfg.EnableRemoteTablebase = false
	collector := metrics.NewCollector()
	cache := analysis.NewCache(128, time.Minute)
	svc := analysis.NewService(cfg, &mockEngine{}, cache, nil, collector)
	srv := api.NewServer(cfg, svc, collector)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	resp, err := http.Get(ts.URL + "/api/v1/health")
	if err != nil {
		t.Fatalf("health request failed: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	if resp.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal("missing security header X-Content-Type-Options")
	}

	body, _ := json.Marshal(map[string]any{
		"fen":     "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		"depth":   12,
		"multiPv": 1,
	})
	anResp, err := http.Post(ts.URL+"/api/v1/analyze", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatalf("analyze request failed: %v", err)
	}
	defer anResp.Body.Close()
	if anResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from analyze, got %d", anResp.StatusCode)
	}

	badBody, _ := json.Marshal(map[string]any{"fen": "invalid-fen"})
	badResp, err := http.Post(ts.URL+"/api/v1/analyze", "application/json", bytes.NewReader(badBody))
	if err != nil {
		t.Fatalf("bad analyze request failed: %v", err)
	}
	defer badResp.Body.Close()
	if badResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid FEN, got %d", badResp.StatusCode)
	}
}

func TestNewServerWithoutFrontendProxy(t *testing.T) {
	cfg := config.Load()
	cfg.FrontendUpstreamURL = ""
	cfg.EnableRemoteTablebase = false
	collector := metrics.NewCollector()
	cache := analysis.NewCache(128, time.Minute)
	svc := analysis.NewService(cfg, &mockEngine{}, cache, nil, collector)
	srv := api.NewServer(cfg, svc, collector)
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	resp, err := http.Get(ts.URL + "/")
	if err != nil {
		t.Fatalf("GET / failed: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for GET /, got %d", resp.StatusCode)
	}

	postResp, err := http.Post(ts.URL+"/", "application/json", nil)
	if err != nil {
		t.Fatalf("POST / failed: %v", err)
	}
	postResp.Body.Close()
	if postResp.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 for POST /, got %d", postResp.StatusCode)
	}

	apiMissing, err := http.Get(ts.URL + "/api/does-not-exist")
	if err != nil {
		t.Fatalf("GET /api/does-not-exist failed: %v", err)
	}
	apiMissing.Body.Close()
	if apiMissing.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for GET /api/does-not-exist, got %d", apiMissing.StatusCode)
	}

	missing, err := http.Get(ts.URL + "/does-not-exist")
	if err != nil {
		t.Fatalf("GET /does-not-exist failed: %v", err)
	}
	missing.Body.Close()
	if missing.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for GET /does-not-exist, got %d", missing.StatusCode)
	}
}
