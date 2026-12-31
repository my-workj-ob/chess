package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/api"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/metrics"
)

func TestAuditWebSocketSingleFinalFrameAndNoDeadlock(t *testing.T) {
	bin := filepath.Join("..", "..", "..", "engines", "sf19", "stockfish", "stockfish-windows-x86-64-universal.exe")
	if _, err := os.Stat(bin); err != nil {
		t.Skip("Stockfish 19 binary not found")
	}

	pool, err := engine.NewPool(1, engine.WorkerConfig{
		BinaryPath: bin,
		Threads:    1,
		HashMB:     32,
	}, nil)
	if err != nil {
		t.Fatalf("pool failed: %v", err)
	}
	defer pool.Close()

	cfg := config.Load()
	cfg.EngineWorkers = 1
	cfg.EnableRemoteTablebase = false
	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, pool, analysis.NewCache(64, time.Minute), nil, collector)
	srv := api.NewServer(cfg, svc, collector)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/analyze"
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()

	conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
		HTTPHeader: http.Header{"Origin": []string{"http://localhost:3000"}},
	})
	if err != nil {
		t.Fatalf("ws dial failed: %v", err)
	}
	defer conn.CloseNow()

	payload, _ := json.Marshal(map[string]any{
		"type":        "analyze",
		"requestId":   "single-final-check",
		"fen":         "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
		"previousFen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		"lastMoveUci": "e2e4",
		"depth":       8,
		"multiPv":     1,
		"moveTimeMs":  500,
	})
	if err := conn.Write(ctx, websocket.MessageText, payload); err != nil {
		t.Fatalf("ws write failed: %v", err)
	}

	finalCount := 0
	for {
		readCtx, readCancel := context.WithTimeout(ctx, 400*time.Millisecond)
		_, data, readErr := conn.Read(readCtx)
		readCancel()
		if readErr != nil {
			if finalCount > 0 {
				break
			}
			t.Fatalf("did not receive final frame: %v", readErr)
		}
		var msg struct {
			Type  string `json:"type"`
			Frame *struct {
				Final bool `json:"final"`
			} `json:"frame"`
		}
		_ = json.Unmarshal(data, &msg)
		if msg.Type == "frame" && msg.Frame != nil && msg.Frame.Final {
			finalCount++
		}
	}

	if finalCount != 1 {
		t.Fatalf("expected exactly 1 final frame per analyze request, got %d", finalCount)
	}
}

func TestAuditSecurityHardening(t *testing.T) {
	cfg := config.Load()
	cfg.RateLimitPerMinute = 10
	cfg.EnableRemoteTablebase = false
	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, &mockEngine{}, analysis.NewCache(64, time.Minute), nil, collector)
	srv := api.NewServer(cfg, svc, collector)
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	t.Run("HealthHidesBinaryPath", func(t *testing.T) {
		resp, err := http.Get(ts.URL + "/api/v1/health")
		if err != nil {
			t.Fatalf("health failed: %v", err)
		}
		defer resp.Body.Close()
		var body map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&body)
		eng, _ := body["engine"].(map[string]any)
		if _, leaked := eng["binaryPath"]; leaked {
			t.Fatalf("binaryPath must not be exposed in /health: %+v", eng)
		}
		if _, leaked := eng["syzygyPath"]; leaked {
			t.Fatalf("syzygyPath must not be exposed in /health: %+v", eng)
		}
	})

	t.Run("WebSocketRejectsCrossOriginEvilHost", func(t *testing.T) {
		wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/analyze"
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
			HTTPHeader: http.Header{"Origin": []string{"https://evil-attacker.example"}},
		})
		if err == nil {
			conn.CloseNow()
			t.Fatal("expected CSWSH evil origin to be rejected")
		}
	})

	t.Run("RateLimitBlocksSpoofedXForwardedFor", func(t *testing.T) {
		blocked := 0
		for i := 0; i < 15; i++ {
			req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/metrics", nil)
			req.Header.Set("X-Forwarded-For", "10.0.0."+string(rune('1'+i%9)))
			resp, err := http.DefaultClient.Do(req)
			if err == nil {
				if resp.StatusCode == http.StatusTooManyRequests {
					blocked++
				}
				resp.Body.Close()
			}
		}
		if blocked == 0 {
			t.Fatal("expected spoofed X-Forwarded-For requests to be rate-limited")
		}
	})
}
