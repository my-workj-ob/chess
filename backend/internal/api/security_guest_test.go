package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/api"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/storage"
)

func TestProductionAdminIsolationReturns404ForEveryone(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "production"
	cfg.AdminEnabled = false
	cfg.AdminKey = "super-secret-prod-key"
	cfg.EnableRemoteTablebase = false

	store, err := storage.Open(filepath.Join(t.TempDir(), "prod_iso.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer store.Close()

	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, &mockEngine{}, analysis.NewCache(64, time.Minute), nil, collector)
	defer svc.Close()

	srv := api.NewServer(cfg, svc, collector)
	srv.SetStore(store)
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	paths := []string{
		"/api/v1/admin/overview",
		"/api/v1/admin/users",
		"/api/v1/admin/rooms",
		"/api/v1/admin/games",
		"/api/v1/admin/analytics",
		"/api/v1/admin/audit-logs",
	}

	for _, p := range paths {
		req, _ := http.NewRequest(http.MethodGet, ts.URL+p, nil)
		req.Header.Set("X-Admin-Key", cfg.AdminKey)
		resp, reqErr := http.DefaultClient.Do(req)
		if reqErr != nil {
			t.Fatalf("request %s failed: %v", p, reqErr)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusNotFound {
			t.Fatalf("expected HTTP 404 in production for %s even with admin key, got %d", p, resp.StatusCode)
		}
	}
}

func TestGuest10MinuteExpirationExitAndConversion(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "management"
	cfg.AdminEnabled = true
	cfg.AdminKey = "mgmt-secret"
	cfg.EnableRemoteTablebase = false

	store, err := storage.Open(filepath.Join(t.TempDir(), "guest_ttl.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer store.Close()

	now := time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC)
	store.SetClock(func() time.Time { return now })

	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, &mockEngine{}, analysis.NewCache(64, time.Minute), nil, collector)
	defer svc.Close()

	srv := api.NewServer(cfg, svc, collector)
	srv.SetStore(store)
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	gResp, err := http.Post(ts.URL+"/api/v1/auth/guest", "application/json", strings.NewReader(`{"displayName":"GuestTTL"}`))
	if err != nil || gResp.StatusCode != http.StatusCreated {
		t.Fatalf("guest session failed: %v", err)
	}
	var guest struct {
		Token string       `json:"token"`
		User  storage.User `json:"user"`
	}
	_ = json.NewDecoder(gResp.Body).Decode(&guest)
	gResp.Body.Close()

	sampleGame := `{"game":{"title":"Guest Test","whitePlayer":"Oqlar","blackPlayer":"Qoralar","result":"*","source":"manual","status":"in_progress","plyCount":1,"initialFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","currentFen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1","previewFen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1","lastViewedNodeId":"n1","boardOrientation":"w","tree":{"version":1,"initialFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","rootId":"root","nodes":{"root":{"id":"root","parentId":null,"ply":0,"moveNum":0,"side":"b","uci":"","san":"","from":"","to":"","beforeFen":"","afterFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","comment":"","children":["n1"]},"n1":{"id":"n1","parentId":"root","ply":1,"moveNum":1,"side":"w","uci":"e2e4","san":"e4","from":"e2","to":"e4","beforeFen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1","afterFen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1","comment":"","children":[]}}}}}`

	putReq, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/v1/guest/game", strings.NewReader(sampleGame))
	putReq.Header.Set("Content-Type", "application/json")
	putReq.Header.Set("Authorization", "Bearer "+guest.Token)
	putResp, err := http.DefaultClient.Do(putReq)
	if err != nil || putResp.StatusCode != http.StatusOK {
		t.Fatalf("save guest game failed: %v", err)
	}
	putResp.Body.Close()

	now = now.Add(599 * time.Second)
	getReq, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/guest/game", nil)
	getReq.Header.Set("Authorization", "Bearer "+guest.Token)
	getResp, err := http.DefaultClient.Do(getReq)
	if err != nil || getResp.StatusCode != http.StatusOK {
		t.Fatalf("expected guest game alive at 599s, got status %d", getResp.StatusCode)
	}
	getResp.Body.Close()

	now = now.Add(2 * time.Second)
	getReq2, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/guest/game", nil)
	getReq2.Header.Set("Authorization", "Bearer "+guest.Token)
	getResp2, err := http.DefaultClient.Do(getReq2)
	if err != nil || getResp2.StatusCode != http.StatusNotFound {
		t.Fatalf("expected guest game expired at 601s (404), got %d", getResp2.StatusCode)
	}
	getResp2.Body.Close()

	putReq2, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/v1/guest/game", strings.NewReader(sampleGame))
	putReq2.Header.Set("Content-Type", "application/json")
	putReq2.Header.Set("Authorization", "Bearer "+guest.Token)
	putResp2, _ := http.DefaultClient.Do(putReq2)
	putResp2.Body.Close()

	delReq, _ := http.NewRequest(http.MethodDelete, ts.URL+"/api/v1/guest/game", nil)
	delReq.Header.Set("Authorization", "Bearer "+guest.Token)
	delResp, _ := http.DefaultClient.Do(delReq)
	delResp.Body.Close()
	if delResp.StatusCode != http.StatusOK {
		t.Fatalf("explicit exit failed: %d", delResp.StatusCode)
	}

	getReq3, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/guest/game", nil)
	getReq3.Header.Set("Authorization", "Bearer "+guest.Token)
	getResp3, _ := http.DefaultClient.Do(getReq3)
	getResp3.Body.Close()
	if getResp3.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 after explicit exit, got %d", getResp3.StatusCode)
	}

	putReq3, _ := http.NewRequest(http.MethodPut, ts.URL+"/api/v1/guest/game", strings.NewReader(sampleGame))
	putReq3.Header.Set("Content-Type", "application/json")
	putReq3.Header.Set("Authorization", "Bearer "+guest.Token)
	putResp3, _ := http.DefaultClient.Do(putReq3)
	putResp3.Body.Close()

	regReq, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/auth/register", strings.NewReader(`{"username":"converted_user","password":"password123","displayName":"Converted"}`))
	regReq.Header.Set("Content-Type", "application/json")
	regReq.Header.Set("Authorization", "Bearer "+guest.Token)
	regResp, err := http.DefaultClient.Do(regReq)
	if err != nil || regResp.StatusCode != http.StatusCreated {
		t.Fatalf("guest register conversion failed: %v", err)
	}
	var regOut struct {
		Token string       `json:"token"`
		User  storage.User `json:"user"`
	}
	_ = json.NewDecoder(regResp.Body).Decode(&regOut)
	regResp.Body.Close()

	libReq, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/library/games", nil)
	libReq.Header.Set("Authorization", "Bearer "+regOut.Token)
	libResp, err := http.DefaultClient.Do(libReq)
	if err != nil || libResp.StatusCode != http.StatusOK {
		t.Fatalf("library list after conversion failed: %v", err)
	}
	var libOut struct {
		TotalCount int `json:"totalCount"`
	}
	_ = json.NewDecoder(libResp.Body).Decode(&libOut)
	libResp.Body.Close()
	if libOut.TotalCount < 1 {
		t.Fatalf("expected converted guest game in permanent library, got %d", libOut.TotalCount)
	}

	banReq, _ := http.NewRequest(http.MethodPatch, ts.URL+"/api/v1/admin/users/"+regOut.User.ID, bytes.NewBufferString(`{"accountStatus":"banned","reason":"policy violation"}`))
	banReq.Header.Set("Content-Type", "application/json")
	banReq.Header.Set("X-Admin-Key", cfg.AdminKey)
	banResp, err := http.DefaultClient.Do(banReq)
	if err != nil || banResp.StatusCode != http.StatusOK {
		t.Fatalf("ban user failed: %v", err)
	}
	banResp.Body.Close()

	meReq, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/auth/me", nil)
	meReq.Header.Set("Authorization", "Bearer "+regOut.Token)
	meResp, _ := http.DefaultClient.Do(meReq)
	meResp.Body.Close()
	if meResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected banned/revoked user session to be rejected with 401, got %d", meResp.StatusCode)
	}

	ev1, _ := http.Post(ts.URL+"/api/v1/analytics/event", "application/json", strings.NewReader(`{"sessionId":"sess_dedup_1","eventName":"onboarding_viewed","source":"website"}`))
	var evOut1 struct {
		Recorded bool `json:"recorded"`
	}
	_ = json.NewDecoder(ev1.Body).Decode(&evOut1)
	ev1.Body.Close()
	if !evOut1.Recorded {
		t.Fatal("expected first analytics event to be recorded")
	}

	ev2, _ := http.Post(ts.URL+"/api/v1/analytics/event", "application/json", strings.NewReader(`{"sessionId":"sess_dedup_1","eventName":"onboarding_viewed","source":"website"}`))
	var evOut2 struct {
		Recorded bool `json:"recorded"`
	}
	_ = json.NewDecoder(ev2.Body).Decode(&evOut2)
	ev2.Body.Close()
	if evOut2.Recorded {
		t.Fatal("expected duplicate analytics event to be deduplicated")
	}

	verResp, _ := http.Post(ts.URL+"/api/v1/verify/turnstile", "application/json", strings.NewReader(`{"token":"invalid-fake-token"}`))
	verResp.Body.Close()
	if verResp.StatusCode == http.StatusOK {
		t.Fatal("expected invalid/unconfigured turnstile verification to be rejected")
	}
}

func TestReviewStreamEmitsProgressiveEventsAndCompletes(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "production"
	cfg.AdminEnabled = false
	cfg.ReviewDepth = 8
	cfg.ReviewMultiPV = 1
	cfg.ReviewMoveTime = 200 * time.Millisecond
	cfg.MaxReviewPlies = 80
	cfg.ReviewQueueTimeout = 5 * time.Second
	cfg.RateLimitPerMinute = 500
	cfg.MaxBodyBytes = 256 * 1024

	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, &mockEngine{}, analysis.NewCache(64, time.Minute), nil, collector)
	defer svc.Close()
	srv := api.NewServer(cfg, svc, collector)
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	metricsResp, err := http.Get(ts.URL + "/api/v1/metrics")
	if err != nil {
		t.Fatalf("metrics request failed: %v", err)
	}
	metricsResp.Body.Close()
	if metricsResp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected /api/v1/metrics to return 404 in production, got %d", metricsResp.StatusCode)
	}

	resp, err := http.Post(ts.URL+"/api/v1/review/stream", "application/json", strings.NewReader(`{"pgn":"1. e4 e5 2. Nf3 Nc6"}`))
	if err != nil {
		t.Fatalf("review stream failed: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from review stream, got %d", resp.StatusCode)
	}

	dec := json.NewDecoder(resp.Body)
	seenStart := false
	plyCount := 0
	seenComplete := false
	for dec.More() {
		var ev analysis.ReviewStreamEvent
		if dErr := dec.Decode(&ev); dErr != nil {
			t.Fatalf("decode stream event: %v", dErr)
		}
		switch ev.Type {
		case "start":
			seenStart = true
		case "ply":
			plyCount++
		case "complete":
			seenComplete = true
			if ev.Review == nil || len(ev.Review.Plies) != 4 {
				t.Fatalf("expected 4 reviewed plies in complete event")
			}
		}
	}
	if !seenStart || plyCount != 4 || !seenComplete {
		t.Fatalf("expected start + 4 ply + complete events, got start=%v plies=%d complete=%v", seenStart, plyCount, seenComplete)
	}
}
