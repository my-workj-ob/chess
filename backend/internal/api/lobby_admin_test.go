package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/api"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/storage"
)

func TestElo300RegisteredOnlyOpenLobbyAndAdminPanel(t *testing.T) {
	cfg := config.Load()
	cfg.AppEnv = "management"
	cfg.AdminEnabled = true
	cfg.AdminKey = "test-secret-admin-key"
	cfg.EnableRemoteTablebase = false

	store, err := storage.Open(filepath.Join(t.TempDir(), "admin_lobby.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer store.Close()

	collector := metrics.NewCollector()
	svc := analysis.NewService(cfg, &mockEngine{}, analysis.NewCache(128, time.Minute), nil, collector)
	defer svc.Close()

	srv := api.NewServer(cfg, svc, collector)
	srv.SetStore(store)
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	guestResp, err := http.Post(ts.URL+"/api/v1/auth/guest", "application/json", strings.NewReader(`{"displayName":"GuestOne"}`))
	if err != nil || guestResp.StatusCode != http.StatusCreated {
		t.Fatalf("guest auth failed: %v", err)
	}
	var guestData struct {
		Token string       `json:"token"`
		User  storage.User `json:"user"`
	}
	_ = json.NewDecoder(guestResp.Body).Decode(&guestData)
	guestResp.Body.Close()
	if guestData.User.Elo != nil {
		t.Fatalf("expected nil Elo for guest, got %d", *guestData.User.Elo)
	}

	regBody := `{"username":"baxtiyor_pro","password":"password123","displayName":"Baxtiyor"}`
	regResp, err := http.Post(ts.URL+"/api/v1/auth/register", "application/json", strings.NewReader(regBody))
	if err != nil || regResp.StatusCode != http.StatusCreated {
		t.Fatalf("register failed: %v", err)
	}
	var regData struct {
		Token string       `json:"token"`
		User  storage.User `json:"user"`
	}
	_ = json.NewDecoder(regResp.Body).Decode(&regData)
	regResp.Body.Close()
	if regData.User.Elo == nil || *regData.User.Elo != 300 {
		t.Fatalf("expected 300 Elo for registered user, got %v", regData.User.Elo)
	}

	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "/ws/lobby"
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	lobbyConn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
		HTTPHeader: http.Header{"Origin": []string{"http://localhost:3000"}},
	})
	if err != nil {
		t.Fatalf("lobby ws dial failed: %v", err)
	}
	defer lobbyConn.CloseNow()

	_, snapBytes, err := lobbyConn.Read(ctx)
	if err != nil {
		t.Fatalf("lobby snapshot read failed: %v", err)
	}
	if !strings.Contains(string(snapBytes), `"type":"snapshot"`) {
		t.Fatalf("expected snapshot event, got %s", string(snapBytes))
	}

	createReq, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/v1/games", strings.NewReader(`{"initialMs":180000,"incrementMs":2000,"color":"white"}`))
	createReq.Header.Set("Content-Type", "application/json")
	createReq.Header.Set("Authorization", "Bearer "+regData.Token)
	createResp, err := http.DefaultClient.Do(createReq)
	if err != nil || createResp.StatusCode != http.StatusCreated {
		t.Fatalf("create room failed: %v", err)
	}
	var created struct {
		Code string `json:"code"`
	}
	_ = json.NewDecoder(createResp.Body).Decode(&created)
	createResp.Body.Close()

	_, openEvtBytes, err := lobbyConn.Read(ctx)
	if err != nil {
		t.Fatalf("lobby open read failed: %v", err)
	}
	if !strings.Contains(string(openEvtBytes), `"type":"open"`) || !strings.Contains(string(openEvtBytes), `"creatorElo":300`) {
		t.Fatalf("expected open event with creatorElo 300, got %s", string(openEvtBytes))
	}

	joinResp, err := http.Post(ts.URL+"/api/v1/games/"+created.Code+"/join", "application/json", strings.NewReader(`{"playerName":"Opponent"}`))
	if err != nil || joinResp.StatusCode != http.StatusOK {
		t.Fatalf("join room failed: %v", err)
	}
	joinResp.Body.Close()

	_, closedEvtBytes, err := lobbyConn.Read(ctx)
	if err != nil {
		t.Fatalf("lobby closed read failed: %v", err)
	}
	if !strings.Contains(string(closedEvtBytes), `"type":"closed"`) || !strings.Contains(string(closedEvtBytes), created.Code) {
		t.Fatalf("expected closed event for %s, got %s", created.Code, string(closedEvtBytes))
	}

	openListResp, err := http.Get(ts.URL + "/api/v1/games/open")
	if err != nil || openListResp.StatusCode != http.StatusOK {
		t.Fatalf("list open games failed: %v", err)
	}
	var openList struct {
		Rooms []any `json:"rooms"`
	}
	_ = json.NewDecoder(openListResp.Body).Decode(&openList)
	openListResp.Body.Close()
	if len(openList.Rooms) != 0 {
		t.Fatalf("expected 0 open rooms after join, got %d", len(openList.Rooms))
	}

	unauthResp, _ := http.Get(ts.URL + "/api/v1/admin/overview")
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated admin call, got %d", unauthResp.StatusCode)
	}
	unauthResp.Body.Close()

	adminReq, _ := http.NewRequest(http.MethodGet, ts.URL+"/api/v1/admin/overview", nil)
	adminReq.Header.Set("X-Admin-Key", cfg.AdminKey)
	adminResp, err := http.DefaultClient.Do(adminReq)
	if err != nil || adminResp.StatusCode != http.StatusOK {
		t.Fatalf("admin overview failed: %v", err)
	}
	adminResp.Body.Close()

	patchBody := bytes.NewBufferString(`{"elo":1250,"planTier":"pro"}`)
	patchReq, _ := http.NewRequest(http.MethodPatch, ts.URL+"/api/v1/admin/users/"+regData.User.ID, patchBody)
	patchReq.Header.Set("Content-Type", "application/json")
	patchReq.Header.Set("X-Admin-Key", cfg.AdminKey)
	patchResp, err := http.DefaultClient.Do(patchReq)
	if err != nil || patchResp.StatusCode != http.StatusOK {
		t.Fatalf("admin update user failed: %v", err)
	}
	var patched storage.User
	_ = json.NewDecoder(patchResp.Body).Decode(&patched)
	patchResp.Body.Close()
	if patched.Elo == nil || *patched.Elo != 1250 || patched.PlanTier != "pro" {
		t.Fatalf("expected updated elo 1250 and pro tier, got %+v", patched)
	}
}
