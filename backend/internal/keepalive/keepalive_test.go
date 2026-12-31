package keepalive

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestNormalizeHealthURL(t *testing.T) {
	if got := NormalizeHealthURL("https://chessuz.onrender.com/"); got != "https://chessuz.onrender.com/api/v1/health" {
		t.Fatalf("unexpected url: %s", got)
	}
	if got := NormalizeHealthURL("https://chessuz.onrender.com/api/v1/health"); got != "https://chessuz.onrender.com/api/v1/health" {
		t.Fatalf("unexpected url: %s", got)
	}
	if got := NormalizeHealthURL(""); got != "" {
		t.Fatalf("expected empty url, got: %s", got)
	}
}

func TestPingOnceHitsHealthEndpoint(t *testing.T) {
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/health" {
			hits.Add(1)
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	}))
	defer ts.Close()

	client := &http.Client{Timeout: 2 * time.Second}
	pingOnce(context.Background(), client, NormalizeHealthURL(ts.URL))
	if hits.Load() != 1 {
		t.Fatalf("expected 1 health hit, got %d", hits.Load())
	}
}
