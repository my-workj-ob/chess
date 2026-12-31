package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/api"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/storage"
)

func TestScaleCloudflareRealIPAnd200ConcurrentWS(t *testing.T) {
	cfg := config.Load()
	cfg.TrustedProxies = []string{"127.0.0.1", "::1"}
	cfg.MaxWSConnections = 4096
	cfg.MaxWSPerIP = 16
	cfg.RateLimitPerMinute = 120
	cfg.EnableRemoteTablebase = false

	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, &mockEngine{}, analysis.NewCache(1024, time.Minute), nil, collector)
	defer svc.Close()
	srv := api.NewServer(cfg, svc, collector)
	defer srv.Close()
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	var okHTTP atomic.Int64
	var wg sync.WaitGroup
	for i := 0; i < 200; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/metrics", nil)
			req.Header.Set("CF-Connecting-IP", fmt.Sprintf("198.51.100.%d", (idx%250)+1))
			resp, err := http.DefaultClient.Do(req)
			if err == nil {
				if resp.StatusCode == http.StatusOK {
					okHTTP.Add(1)
				}
				resp.Body.Close()
			}
		}(i)
	}
	wg.Wait()
	if okHTTP.Load() != 200 {
		t.Fatalf("expected 200/200 requests via CF-Connecting-IP, got %d", okHTTP.Load())
	}

	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/analyze"
	var connsMu sync.Mutex
	conns := make([]*websocket.Conn, 0, 120)
	var opened atomic.Int64

	for i := 0; i < 120; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
				HTTPHeader: http.Header{
					"Origin":           []string{"http://localhost:3000"},
					"CF-Connecting-IP": []string{fmt.Sprintf("203.0.113.%d", (idx%200)+1)},
				},
			})
			if err == nil {
				opened.Add(1)
				connsMu.Lock()
				conns = append(conns, conn)
				connsMu.Unlock()
			}
		}(i)
	}
	wg.Wait()
	for _, c := range conns {
		_ = c.CloseNow()
	}

	if opened.Load() != 120 {
		t.Fatalf("expected 120/120 concurrent WS connections, got %d", opened.Load())
	}
}

func TestScaleFIFOReviewQueueAndSQLiteParallelReads(t *testing.T) {
	cfg := config.Load()
	cfg.MaxConcurrentReviews = 2
	cfg.MaxReviewQueue = 32
	cfg.ReviewQueueTimeout = 15 * time.Second
	cfg.EnableRemoteTablebase = false

	dbPath := filepath.Join(t.TempDir(), "scale.db")
	store, err := storage.Open(dbPath)
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer store.Close()

	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, &mockEngine{}, analysis.NewCache(1024, time.Minute), nil, collector)
	svc.SetPositionStore(store)
	defer svc.Close()

	srv := api.NewServer(cfg, svc, collector)
	srv.SetStore(store)
	defer srv.Close()
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	pgnBody, _ := json.Marshal(map[string]any{
		"pgn":     "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6",
		"depth":   10,
		"multiPv": 2,
	})

	var reviewOK atomic.Int64
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			resp, reqErr := http.Post(ts.URL+"/api/v1/review", "application/json", bytes.NewReader(pgnBody))
			if reqErr == nil {
				if resp.StatusCode == http.StatusOK {
					reviewOK.Add(1)
				}
				resp.Body.Close()
			}
		}()
	}
	wg.Wait()
	if reviewOK.Load() != 8 {
		t.Fatalf("expected 8/8 queued reviews to succeed, got %d", reviewOK.Load())
	}

	sess, err := store.CreateGuestSession(context.Background(), "ScaleTester")
	if err != nil {
		t.Fatalf("create guest: %v", err)
	}

	var authOK atomic.Int64
	for i := 0; i < 100; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/library/games", nil)
			req.Header.Set("Authorization", "Bearer "+sess.Token)
			resp, reqErr := http.DefaultClient.Do(req)
			if reqErr == nil {
				if resp.StatusCode == http.StatusOK {
					authOK.Add(1)
				}
				resp.Body.Close()
			}
		}()
	}
	wg.Wait()
	if authOK.Load() != 100 {
		t.Fatalf("expected 100/100 concurrent authenticated library reads, got %d", authOK.Load())
	}
}
