package telegram_test

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/chess"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/telegram"
)

func signInitData(values url.Values, botToken string) string {
	keys := []string{"auth_date", "query_id", "user"}
	lines := make([]string, 0, len(keys))
	for _, k := range keys {
		if v := values.Get(k); v != "" {
			lines = append(lines, k+"="+v)
		}
	}
	dataCheck := strings.Join(lines, "\n")

	secretMAC := hmac.New(sha256.New, []byte("WebAppData"))
	secretMAC.Write([]byte(botToken))
	secretKey := secretMAC.Sum(nil)

	checkMAC := hmac.New(sha256.New, secretKey)
	checkMAC.Write([]byte(dataCheck))
	values.Set("hash", hex.EncodeToString(checkMAC.Sum(nil)))
	return values.Encode()
}

func TestValidateInitData(t *testing.T) {
	token := "123456:TEST_TOKEN_SECRET"
	now := fmt.Sprintf("%d", time.Now().Unix())

	vals := url.Values{}
	vals.Set("auth_date", now)
	vals.Set("query_id", "AAHdF6IQAAAAAN0XohDhrOrc")
	vals.Set("user", `{"id":42,"first_name":"Alisher","username":"chessuz_player"}`)
	signed := signInitData(vals, token)

	user, err := telegram.ValidateInitData(signed, token, time.Hour)
	if err != nil {
		t.Fatalf("expected valid initData, got error: %v", err)
	}
	if user.ID != 42 || user.Username != "chessuz_player" {
		t.Fatalf("unexpected user parsed: %+v", user)
	}

	if _, err := telegram.ValidateInitData(signed, "999999:WRONG_TOKEN", time.Hour); err == nil {
		t.Fatal("expected invalid signature with wrong token")
	}

	expiredVals := url.Values{}
	expiredVals.Set("auth_date", fmt.Sprintf("%d", time.Now().Add(-48*time.Hour).Unix()))
	expiredVals.Set("user", `{"id":42,"first_name":"Alisher"}`)
	expiredSigned := signInitData(expiredVals, token)
	if _, err := telegram.ValidateInitData(expiredSigned, token, time.Hour); err == nil {
		t.Fatal("expected expired initData error")
	}
}

func TestFormatFrameAndReviewHTML(t *testing.T) {
	frame := analysis.Frame{
		Depth:       16,
		Outcome:     chess.OutcomeOngoing,
		WhiteWinPct: 62.5,
		Lines: []engine.Line{
			{Rank: 1, Score: engine.Score{Kind: engine.ScoreCP, Value: 95}, PVSAN: []string{"e4", "e5", "Nf3"}},
		},
		Explanation: analysis.Explanation{
			HeadlineUZ: "Oqlarda aniq ustunlik",
			SummaryUZ:  "Pozitsiya bahosi +0.95 (chuqurlik 16).",
		},
	}

	rendered := telegram.FormatFrameHTML(frame)
	if !strings.Contains(rendered, "Stockfish 19") || !strings.Contains(rendered, "+0.95") {
		t.Fatalf("unexpected frame HTML output: %s", rendered)
	}
}
