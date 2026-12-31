package keepalive

import (
	"context"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
)

func NormalizeHealthURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	trimmed = strings.TrimRight(trimmed, "/")
	if strings.HasSuffix(trimmed, "/api/v1/health") {
		return trimmed
	}
	return trimmed + "/api/v1/health"
}

func Start(ctx context.Context, rawURL string, interval time.Duration) {
	target := NormalizeHealthURL(rawURL)
	if target == "" {
		return
	}
	if interval < time.Minute {
		interval = 10 * time.Minute
	}

	client := &http.Client{
		Timeout: 10 * time.Second,
	}

	log.Printf("Keep-alive pinger active | url=%s | interval=%s", target, interval)

	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			pingOnce(ctx, client, target)
		}
	}
}

func pingOnce(parent context.Context, client *http.Client, target string) {
	reqCtx, cancel := context.WithTimeout(parent, 10*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, target, nil)
	if err != nil {
		return
	}
	req.Header.Set("User-Agent", "MiraChess-KeepAlive/1.0")

	resp, err := client.Do(req)
	if err != nil {
		log.Printf("keep-alive ping failed: %v", err)
		return
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	_ = resp.Body.Close()
}
