package config

import (
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	ListenAddr            string
	AllowedOrigins        []string
	TrustedProxies        []string
	EngineBinaryPath      string
	EngineWorkers         int
	EngineThreads         int
	EngineHashMB          int
	SyzygyPath            string
	EnableRemoteTablebase bool
	TablebaseBaseURL      string
	TablebaseTimeout      time.Duration
	DefaultDepth          int
	MaxDepth              int
	DefaultMultiPV        int
	MaxMultiPV            int
	DefaultMoveTime       time.Duration
	MaxMoveTime           time.Duration
	ReviewDepth           int
	ReviewMultiPV         int
	ReviewMoveTime        time.Duration
	MaxConcurrentReviews  int
	MaxReviewQueue        int
	ReviewQueueTimeout    time.Duration
	CacheCapacity         int
	CacheTTL              time.Duration
	RateLimitPerMinute    int
	RateLimitMaxBuckets   int
	MaxWSConnections      int
	MaxWSPerIP            int
	MaxReviewPlies        int
	MaxBodyBytes          int64
	FrontendUpstreamURL   string
	DatabaseURL           string
	DatabasePath          string
	TelegramBotToken      string
	TelegramWebAppURL     string
	TelegramPollTimeout   time.Duration
	KeepAliveURL          string
	KeepAliveInterval     time.Duration
	AppEnv                string
	AdminEnabled          bool
	AdminKey              string
	AdminTOTPSecret       string
	TurnstileSecret       string
}

func Load() Config {
	loadDotEnvFiles()

	cpuCount := runtime.NumCPU()
	defaultWorkers := cpuCount / 2
	if defaultWorkers < 2 {
		defaultWorkers = 2
	}
	if defaultWorkers > 4 {
		defaultWorkers = 4
	}

	defaultListen := "127.0.0.1:8080"
	defaultFrontend := "http://127.0.0.1:3000"
	defaultEnv := "development"
	if port := strings.TrimSpace(os.Getenv("PORT")); port != "" {
		defaultListen = "0.0.0.0:" + port
		defaultFrontend = ""
		defaultEnv = "production"
	}
	if strings.TrimSpace(os.Getenv("RENDER")) != "" {
		defaultEnv = "production"
	}
	appEnv := strings.ToLower(envString("CHESSUZ_ENV", defaultEnv))
	adminEnabled := false
	if appEnv == "development" || appEnv == "management" {
		adminEnabled = envBool("CHESSUZ_ADMIN_ENABLED", true)
	}
	frontendURL := envString("CHESSUZ_FRONTEND_URL", defaultFrontend)
	if strings.EqualFold(frontendURL, "none") {
		frontendURL = ""
	}

	return Config{
		ListenAddr:            envString("CHESSUZ_LISTEN_ADDR", defaultListen),
		AllowedOrigins:        envList("CHESSUZ_ALLOWED_ORIGINS", []string{"http://localhost:3000", "http://127.0.0.1:3000", "https://mirachess.online", "https://www.mirachess.online"}),
		TrustedProxies:        envList("CHESSUZ_TRUSTED_PROXIES", nil),
		EngineBinaryPath:      envString("CHESSUZ_ENGINE_PATH", detectDefaultEnginePath()),
		EngineWorkers:         envInt("CHESSUZ_ENGINE_WORKERS", defaultWorkers, 1, 32),
		EngineThreads:         envInt("CHESSUZ_ENGINE_THREADS", 1, 1, cpuCount),
		EngineHashMB:          envInt("CHESSUZ_ENGINE_HASH_MB", 64, 16, 4096),
		SyzygyPath:            envString("CHESSUZ_SYZYGY_PATH", ""),
		EnableRemoteTablebase: envBool("CHESSUZ_REMOTE_TABLEBASE", true),
		TablebaseBaseURL:      envString("CHESSUZ_TABLEBASE_URL", "https://tablebase.lichess.ovh/standard"),
		TablebaseTimeout:      time.Duration(envInt("CHESSUZ_TABLEBASE_TIMEOUT_MS", 2500, 300, 15000)) * time.Millisecond,
		DefaultDepth:          envInt("CHESSUZ_DEFAULT_DEPTH", 18, 4, 30),
		MaxDepth:              envInt("CHESSUZ_MAX_DEPTH", 26, 6, 36),
		DefaultMultiPV:        envInt("CHESSUZ_DEFAULT_MULTIPV", 3, 1, 5),
		MaxMultiPV:            envInt("CHESSUZ_MAX_MULTIPV", 5, 1, 8),
		DefaultMoveTime:       time.Duration(envInt("CHESSUZ_DEFAULT_MOVETIME_MS", 3500, 200, 30000)) * time.Millisecond,
		MaxMoveTime:           time.Duration(envInt("CHESSUZ_MAX_MOVETIME_MS", 15000, 500, 60000)) * time.Millisecond,
		ReviewDepth:           envInt("CHESSUZ_REVIEW_DEPTH", 12, 8, 22),
		ReviewMultiPV:         envInt("CHESSUZ_REVIEW_MULTIPV", 2, 1, 3),
		ReviewMoveTime:        time.Duration(envInt("CHESSUZ_REVIEW_MOVETIME_MS", 280, 100, 10000)) * time.Millisecond,
		MaxConcurrentReviews:  envInt("CHESSUZ_MAX_CONCURRENT_REVIEWS", 2, 1, 16),
		MaxReviewQueue:        envInt("CHESSUZ_MAX_REVIEW_QUEUE", 64, 1, 512),
		ReviewQueueTimeout:    time.Duration(envInt("CHESSUZ_REVIEW_QUEUE_TIMEOUT_MS", 45000, 2000, 180000)) * time.Millisecond,
		CacheCapacity:         envInt("CHESSUZ_CACHE_CAPACITY", 65536, 128, 1000000),
		CacheTTL:              time.Duration(envInt("CHESSUZ_CACHE_TTL_SEC", 3600, 60, 86400)) * time.Second,
		RateLimitPerMinute:    envInt("CHESSUZ_RATE_LIMIT_PER_MIN", 600, 10, 60000),
		RateLimitMaxBuckets:   envInt("CHESSUZ_RATE_LIMIT_MAX_BUCKETS", 50000, 128, 500000),
		MaxWSConnections:      envInt("CHESSUZ_MAX_WS_CONNS", 4096, 1, 100000),
		MaxWSPerIP:            envInt("CHESSUZ_MAX_WS_PER_IP", 32, 1, 2048),
		MaxReviewPlies:        envInt("CHESSUZ_MAX_REVIEW_PLIES", 240, 20, 600),
		MaxBodyBytes:          int64(envInt("CHESSUZ_MAX_BODY_BYTES", 131072, 4096, 1048576)),
		FrontendUpstreamURL:   frontendURL,
		DatabaseURL:           envString("DATABASE_URL", envString("CHESSUZ_DATABASE_URL", "")),
		DatabasePath:          envString("CHESSUZ_DB_PATH", detectDefaultDBPath()),
		TelegramBotToken:      envString("TELEGRAM_BOT_TOKEN", ""),
		TelegramWebAppURL:     envString("TELEGRAM_WEBAPP_URL", ""),
		TelegramPollTimeout:   time.Duration(envInt("TELEGRAM_POLL_TIMEOUT_SEC", 25, 5, 50)) * time.Second,
		KeepAliveURL:          envString("CHESSUZ_KEEPALIVE_URL", envString("RENDER_EXTERNAL_URL", "")),
		KeepAliveInterval:     time.Duration(envInt("CHESSUZ_KEEPALIVE_INTERVAL_SEC", 600, 60, 1800)) * time.Second,
		AppEnv:                appEnv,
		AdminEnabled:          adminEnabled,
		AdminKey:              envString("CHESSUZ_ADMIN_KEY", ""),
		AdminTOTPSecret:       envString("CHESSUZ_ADMIN_TOTP_SECRET", ""),
		TurnstileSecret:       envString("CLOUDFLARE_TURNSTILE_SECRET", ""),
	}
}

func detectDefaultDBPath() string {
	return filepath.Join("data", "chessuz.db")
}

func detectDefaultEnginePath() string {
	candidates := []string{
		filepath.Join("..", "engines", "sf19", "stockfish", "stockfish-windows-x86-64-universal.exe"),
		filepath.Join("engines", "sf19", "stockfish", "stockfish-windows-x86-64-universal.exe"),
		filepath.Join("..", "engines", "sf17", "stockfish", "stockfish-windows-x86-64-sse41-popcnt.exe"),
		filepath.Join("engines", "sf17", "stockfish", "stockfish-windows-x86-64-sse41-popcnt.exe"),
		"/usr/local/bin/stockfish",
		"/usr/games/stockfish",
		"/usr/bin/stockfish",
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			if abs, absErr := filepath.Abs(candidate); absErr == nil {
				return abs
			}
			return candidate
		}
	}
	return "stockfish"
}

func envString(key, fallback string) string {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	return value
}

func envInt(key string, fallback, minVal, maxVal int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	if parsed < minVal {
		return minVal
	}
	if parsed > maxVal {
		return maxVal
	}
	return parsed
}

func envBool(key string, fallback bool) bool {
	raw := strings.TrimSpace(strings.ToLower(os.Getenv(key)))
	if raw == "" {
		return fallback
	}
	return raw == "true" || raw == "1" || raw == "yes"
}

func envList(key string, fallback []string) []string {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}
	parts := strings.Split(raw, ",")
	result := make([]string, 0, len(parts))
	for _, p := range parts {
		trimmed := strings.TrimSpace(p)
		if trimmed != "" {
			result = append(result, trimmed)
		}
	}
	if len(result) == 0 {
		return fallback
	}
	return result
}
