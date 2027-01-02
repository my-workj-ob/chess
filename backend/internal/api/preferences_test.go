package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"chessuz/backend/internal/config"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/storage"
)

func TestAccountPreferencesIsolationAndPersistence(t *testing.T) {
	store, err := storage.Open(filepath.Join(t.TempDir(), "preferences.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	cfg := config.Load()
	cfg.RateLimitPerMinute = 1000
	srv := NewServer(cfg, nil, metrics.NewCollector())
	srv.SetStore(store)
	defer srv.Close()
	handler := srv.Handler()

	request := func(method, path, token, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != status {
			t.Fatalf("%s %s: got %d, want %d: %s", method, path, rec.Code, status, rec.Body.String())
		}
		return rec
	}
	readSession := func(rec *httptest.ResponseRecorder) authResponse {
		t.Helper()
		var response authResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil || response.Token == "" {
			t.Fatal("invalid session response")
		}
		return response
	}

	const preferences = "/api/v1/preferences"
	request(http.MethodGet, preferences, "", "", http.StatusUnauthorized)
	guest := readSession(request(http.MethodPost, "/api/v1/auth/guest", "", "{}", http.StatusCreated))
	request(http.MethodPatch, preferences, guest.Token, `{"sound":false}`, http.StatusForbidden)
	const aliceLogin = `{"username":"preferences_alice","password":"test-only-passphrase"}`
	alice := readSession(request(http.MethodPost, "/api/v1/auth/register", guest.Token, aliceLogin, http.StatusCreated))
	if alice.User.ID != guest.User.ID {
		t.Fatal("registration lost the guest account")
	}
	request(http.MethodGet, "/api/v1/auth/me", guest.Token, "", http.StatusUnauthorized)
	request(http.MethodPatch, preferences, alice.Token, `{"theme":"walnut","sound":false}`, http.StatusNoContent)
	request(http.MethodPatch, preferences, alice.Token, `{"coordinates":false}`, http.StatusNoContent)
	request(http.MethodPatch, preferences, alice.Token, `{"theme":"slate","multiPv":99}`, http.StatusBadRequest)
	request(http.MethodPost, "/api/v1/auth/logout", alice.Token, "", http.StatusOK)
	request(http.MethodGet, preferences, alice.Token, "", http.StatusUnauthorized)

	alice = readSession(request(http.MethodPost, "/api/v1/auth/login", "", aliceLogin, http.StatusOK))
	got := request(http.MethodGet, preferences, alice.Token, "", http.StatusOK)
	var values map[string]any
	if err := json.Unmarshal(got.Body.Bytes(), &values); err != nil || values["theme"] != "walnut" ||
		values["sound"] != false || values["coordinates"] != false {
		t.Fatalf("settings were not restored after login: %s", got.Body.String())
	}

	bob := readSession(request(http.MethodPost, "/api/v1/auth/register", "", `{"username":"preferences_bob","password":"test-only-passphrase"}`, http.StatusCreated))
	if got := request(http.MethodGet, preferences, bob.Token, "", http.StatusOK).Body.String(); strings.TrimSpace(got) != "{}" {
		t.Fatalf("another account's settings leaked: %s", got)
	}
}
