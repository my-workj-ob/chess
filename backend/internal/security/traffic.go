package security

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

type TrafficClass string

const (
	TrafficVerifiedCrawler TrafficClass = "verified_crawler"
	TrafficMonitoring      TrafficClass = "monitoring"
	TrafficSuspectedBot    TrafficClass = "suspected_bot"
	TrafficLikelyHuman     TrafficClass = "likely_human"
	TrafficVerifiedHuman   TrafficClass = "verified_human"
)

type ClientMeta struct {
	DeviceType   string
	Browser      string
	OS           string
	Country      string
	TrafficClass TrafficClass
}

func ClassifyRequest(r *http.Request) ClientMeta {
	ua := strings.TrimSpace(r.Header.Get("User-Agent"))
	lowerUA := strings.ToLower(ua)
	country := strings.TrimSpace(r.Header.Get("CF-IPCountry"))
	if country == "" || strings.EqualFold(country, "XX") {
		country = strings.TrimSpace(r.Header.Get("X-Vercel-IP-Country"))
	}

	meta := ClientMeta{
		DeviceType:   detectDevice(lowerUA),
		Browser:      detectBrowser(lowerUA),
		OS:           detectOS(lowerUA),
		Country:      strings.ToUpper(country),
		TrafficClass: TrafficLikelyHuman,
	}

	if isMonitoringUA(lowerUA) {
		meta.TrafficClass = TrafficMonitoring
		return meta
	}
	if isVerifiedCrawlerUA(lowerUA) {
		meta.TrafficClass = TrafficVerifiedCrawler
		return meta
	}
	if isSuspectedBotUA(lowerUA, r) {
		meta.TrafficClass = TrafficSuspectedBot
		return meta
	}
	return meta
}

func detectDevice(lowerUA string) string {
	switch {
	case strings.Contains(lowerUA, "ipad") || strings.Contains(lowerUA, "tablet"):
		return "tablet"
	case strings.Contains(lowerUA, "mobile") || strings.Contains(lowerUA, "android") || strings.Contains(lowerUA, "iphone"):
		return "mobile"
	default:
		return "desktop"
	}
}

func detectBrowser(lowerUA string) string {
	switch {
	case strings.Contains(lowerUA, "telegram"):
		return "Telegram"
	case strings.Contains(lowerUA, "edg/"):
		return "Edge"
	case strings.Contains(lowerUA, "opr/") || strings.Contains(lowerUA, "opera"):
		return "Opera"
	case strings.Contains(lowerUA, "chrome/") || strings.Contains(lowerUA, "crios"):
		return "Chrome"
	case strings.Contains(lowerUA, "firefox/") || strings.Contains(lowerUA, "fxios"):
		return "Firefox"
	case strings.Contains(lowerUA, "safari/"):
		return "Safari"
	default:
		return "Other"
	}
}

func detectOS(lowerUA string) string {
	switch {
	case strings.Contains(lowerUA, "android"):
		return "Android"
	case strings.Contains(lowerUA, "iphone") || strings.Contains(lowerUA, "ipad") || strings.Contains(lowerUA, "ios"):
		return "iOS"
	case strings.Contains(lowerUA, "windows"):
		return "Windows"
	case strings.Contains(lowerUA, "mac os") || strings.Contains(lowerUA, "macintosh"):
		return "macOS"
	case strings.Contains(lowerUA, "linux"):
		return "Linux"
	default:
		return "Other"
	}
}

func isMonitoringUA(lowerUA string) bool {
	markers := []string{"uptimerobot", "mirachess-keepalive", "chessuz-keepalive", "render-health", "pingdom", "statuscake", "betterstack"}
	for _, m := range markers {
		if strings.Contains(lowerUA, m) {
			return true
		}
	}
	return false
}

func isVerifiedCrawlerUA(lowerUA string) bool {
	markers := []string{"googlebot", "bingbot", "yandexbot", "duckduckbot", "applebot", "telegrambot", "twitterbot", "facebookexternalhit"}
	for _, m := range markers {
		if strings.Contains(lowerUA, m) {
			return true
		}
	}
	return false
}

func isSuspectedBotUA(lowerUA string, r *http.Request) bool {
	if lowerUA == "" || len(lowerUA) < 12 {
		return true
	}
	badMarkers := []string{"curl/", "wget/", "python-requests", "scrapy", "httpclient", "go-http-client", "headlesschrome", "phantomjs", "selenium", "playwright"}
	for _, m := range badMarkers {
		if strings.Contains(lowerUA, m) {
			return true
		}
	}
	if r.Header.Get("Accept-Language") == "" && !strings.Contains(lowerUA, "telegram") {
		return true
	}
	return false
}

type TurnstileVerifier struct {
	secret     string
	endpoint   string
	client     *http.Client
	mu         sync.Mutex
	usedTokens map[string]time.Time
}

func NewTurnstileVerifier(secret string) *TurnstileVerifier {
	return &TurnstileVerifier{
		secret:     strings.TrimSpace(secret),
		endpoint:   "https://challenges.cloudflare.com/turnstile/v0/siteverify",
		client:     &http.Client{Timeout: 6 * time.Second},
		usedTokens: make(map[string]time.Time),
	}
}

func (v *TurnstileVerifier) Configured() bool {
	return v != nil && v.secret != ""
}

func (v *TurnstileVerifier) Verify(ctx context.Context, token, remoteIP string) (bool, error) {
	clean := strings.TrimSpace(token)
	if clean == "" {
		return false, errors.New("missing verification token")
	}
	if !v.Configured() {
		return false, errors.New("turnstile not configured")
	}

	now := time.Now()
	v.mu.Lock()
	for k, exp := range v.usedTokens {
		if now.After(exp) {
			delete(v.usedTokens, k)
		}
	}
	if _, replayed := v.usedTokens[clean]; replayed {
		v.mu.Unlock()
		return false, errors.New("verification token already used")
	}
	v.mu.Unlock()

	form := url.Values{}
	form.Set("secret", v.secret)
	form.Set("response", clean)
	if strings.TrimSpace(remoteIP) != "" {
		form.Set("remoteip", strings.TrimSpace(remoteIP))
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, v.endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return false, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := v.client.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()

	var payload struct {
		Success    bool     `json:"success"`
		ErrorCodes []string `json:"error-codes"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return false, err
	}
	if !payload.Success {
		return false, fmt.Errorf("verification failed: %s", strings.Join(payload.ErrorCodes, ","))
	}

	v.mu.Lock()
	v.usedTokens[clean] = now.Add(10 * time.Minute)
	v.mu.Unlock()
	return true, nil
}

func VerifyTOTP(secretBase32, code string, now time.Time) bool {
	cleanSecret := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(secretBase32), " ", ""))
	cleanCode := strings.TrimSpace(code)
	if cleanSecret == "" || len(cleanCode) != 6 {
		return false
	}
	key, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.TrimRight(cleanSecret, "="))
	if err != nil || len(key) == 0 {
		return false
	}
	step := now.Unix() / 30
	for _, offset := range []int64{-1, 0, 1} {
		if generateTOTPCode(key, step+offset) == cleanCode {
			return true
		}
	}
	return false
}

func generateTOTPCode(key []byte, counter int64) string {
	var buf [8]byte
	binary.BigEndian.PutUint64(buf[:], uint64(counter))
	mac := hmac.New(sha1.New, key)
	mac.Write(buf[:])
	sum := mac.Sum(nil)
	off := sum[len(sum)-1] & 0x0f
	binCode := (int(sum[off]&0x7f) << 24) |
		(int(sum[off+1]&0xff) << 16) |
		(int(sum[off+2]&0xff) << 8) |
		int(sum[off+3]&0xff)
	return fmt.Sprintf("%06d", binCode%1000000)
}
