package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/api"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/keepalive"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/storage"
	"chessuz/backend/internal/tablebase"
	"chessuz/backend/internal/telegram"
)

type importerAdapter struct {
	importer *api.ExternalImporter
}

func (a importerAdapter) FetchLatest(ctx context.Context, source, username string) (*telegram.ExternalGame, error) {
	var games []api.ImportedGame
	var err error
	if source == "lichess" {
		games, err = a.importer.FetchLichess(ctx, username, 1)
	} else {
		games, err = a.importer.FetchChessCom(ctx, username, 1)
	}
	if err != nil || len(games) == 0 {
		return nil, err
	}
	g := games[0]
	return &telegram.ExternalGame{
		White:  g.White,
		Black:  g.Black,
		Result: g.Result,
		PGN:    g.PGN,
	}, nil
}

func main() {
	cfg := config.Load()
	collector := metrics.NewCollector()

	pool, err := engine.NewPool(cfg.EngineWorkers, engine.WorkerConfig{
		BinaryPath: cfg.EngineBinaryPath,
		Threads:    cfg.EngineThreads,
		HashMB:     cfg.EngineHashMB,
		SyzygyPath: cfg.SyzygyPath,
	}, collector.IncEngineRestart)
	if err != nil {
		log.Fatalf("engine pool startup failed: %v", err)
	}
	defer pool.Close()

	dbTarget := cfg.DatabasePath
	if cfg.DatabaseURL != "" {
		dbTarget = cfg.DatabaseURL
	}
	store, err := storage.Open(dbTarget)
	if err != nil {
		log.Fatalf("database startup failed: %v", err)
	}
	defer store.Close()
	log.Printf("MiraChess Storage ready | driver=%s", store.Driver())

	cache := analysis.NewCache(cfg.CacheCapacity, cfg.CacheTTL)
	tbClient := tablebase.NewClient(cfg.EnableRemoteTablebase, cfg.TablebaseBaseURL, cfg.TablebaseTimeout, 4096)
	service := analysis.NewService(cfg, pool, cache, tbClient, collector)
	service.SetPositionStore(store)
	defer service.Close()
	apiServer := api.NewServer(cfg, service, collector)
	apiServer.SetStore(store)
	defer apiServer.Close()

	appCtx, cancelApp := context.WithCancel(context.Background())
	defer cancelApp()

	if cfg.KeepAliveURL != "" {
		go keepalive.Start(appCtx, cfg.KeepAliveURL, cfg.KeepAliveInterval)
	}

	if cfg.TelegramBotToken != "" {
		bot := telegram.NewBot(telegram.BotConfig{
			Token:       cfg.TelegramBotToken,
			WebAppURL:   cfg.TelegramWebAppURL,
			PollTimeout: cfg.TelegramPollTimeout,
		}, service, importerAdapter{importer: apiServer.Importer()}, collector)
		bot.SetRoomManager(apiServer.Rooms())
		bot.SetOnStartEvent(func(chatID int64, refSource string) {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			_, _ = store.RecordAnalyticsEvent(ctx, storage.AnalyticsEventInput{
				SessionID:    "tg_" + strconv.FormatInt(chatID, 10),
				EventName:    "telegram_start",
				Source:       refSource,
				DeviceType:   "mobile",
				TrafficClass: "likely_human",
			})
		})
		apiServer.SetTelegramStatusProvider(bot.Username)
		apiServer.SetTelegramReviewNotifier(bot.SendReviewReadyNotification)
		go bot.Start(appCtx)
	}

	httpServer := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           apiServer.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	ident := pool.Identity()
	log.Printf("MiraChess Analysis Server listening on %s | engine=%s | workers=%d | threads=%d | hash=%dMB",
		cfg.ListenAddr, ident.Name, cfg.EngineWorkers, cfg.EngineThreads, cfg.EngineHashMB)

	errCh := make(chan error, 1)
	go func() {
		if serveErr := httpServer.ListenAndServe(); serveErr != nil && serveErr != http.ErrServerClosed {
			errCh <- serveErr
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case sig := <-sigCh:
		log.Printf("received signal %s, shutting down gracefully", sig)
	case serveErr := <-errCh:
		log.Printf("http server error: %v", serveErr)
	}

	cancelApp()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		log.Printf("graceful shutdown error: %v", err)
	}
}
