package analysis_test

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/metrics"
)

func sf19Path(t *testing.T) string {
	t.Helper()
	p := filepath.Join("..", "..", "..", "engines", "sf19", "stockfish", "stockfish-windows-x86-64-universal.exe")
	if _, err := os.Stat(p); err != nil {
		t.Skip("Stockfish 19 binary not found")
	}
	return p
}

func TestEvaluationPerspectiveWhiteAndBlack(t *testing.T) {
	bin := sf19Path(t)
	pool, err := engine.NewPool(1, engine.WorkerConfig{
		BinaryPath: bin,
		Threads:    1,
		HashMB:     32,
	}, nil)
	if err != nil {
		t.Fatalf("pool start failed: %v", err)
	}
	defer pool.Close()

	cfg := config.Load()
	cfg.EnableRemoteTablebase = false
	svc := analysis.NewService(cfg, pool, analysis.NewCache(64, time.Minute), nil, metrics.NewCollector())

	cases := []struct {
		name        string
		fen         string
		expectWhite bool
		expectMate  bool
	}{
		{"WhiteUpQueenWhiteToMove", "4k3/pppp1ppp/8/8/8/8/PPPQ1PPP/4K3 w - - 0 1", true, false},
		{"WhiteUpQueenBlackToMove", "4k3/pppp1ppp/8/8/8/8/PPPQ1PPP/4K3 b - - 0 1", true, false},
		{"BlackUpQueenWhiteToMove", "4k3/pppq1ppp/8/8/8/8/PPPP1PPP/4K3 w - - 0 1", false, false},
		{"BlackUpQueenBlackToMove", "4k3/pppq1ppp/8/8/8/8/PPPP1PPP/4K3 b - - 0 1", false, false},
		{"WhiteMateIn1WhiteToMove", "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", true, true},
		{"BlackMateIn1BlackToMove", "4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1", false, true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			fr, err := svc.AnalyzeStream(ctx, analysis.Request{
				FEN:        tc.fen,
				Depth:      12,
				MultiPV:    1,
				MoveTimeMs: 1200,
			}, nil)
			if err != nil {
				t.Fatalf("analyze failed: %v", err)
			}
			if len(fr.Lines) == 0 {
				t.Fatal("no engine lines returned")
			}
			sc := fr.Lines[0].Score
			if tc.expectMate && sc.Kind != engine.ScoreMate {
				t.Fatalf("expected mate score, got %+v", sc)
			}
			if tc.expectWhite && sc.Value <= 0 {
				t.Fatalf("expected positive score for White advantage, got %+v", sc)
			}
			if !tc.expectWhite && sc.Value >= 0 {
				t.Fatalf("expected negative score for Black advantage, got %+v", sc)
			}
			if tc.expectWhite && fr.WhiteWinPct < 80.0 {
				t.Fatalf("expected WhiteWinPct >= 80, got %.1f", fr.WhiteWinPct)
			}
			if !tc.expectWhite && fr.WhiteWinPct > 20.0 {
				t.Fatalf("expected WhiteWinPct <= 20, got %.1f", fr.WhiteWinPct)
			}
			t.Logf("%s => score=%+v whiteWin=%.1f%% best=%s", tc.name, sc, fr.WhiteWinPct, fr.BestMoveSAN)
		})
	}
}

func TestStressRapidCancellationAndMemoryLeak(t *testing.T) {
	bin := sf19Path(t)
	collector := metrics.NewCollector()
	pool, err := engine.NewPool(2, engine.WorkerConfig{
		BinaryPath: bin,
		Threads:    1,
		HashMB:     32,
	}, collector.IncEngineRestart)
	if err != nil {
		t.Fatalf("pool start failed: %v", err)
	}
	defer pool.Close()

	cfg := config.Load()
	cfg.EnableRemoteTablebase = false
	svc := analysis.NewService(cfg, pool, analysis.NewCache(256, time.Minute), nil, collector)

	fens := []string{
		"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
		"rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
		"rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
		"r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
		"r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3",
		"r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4",
		"r1bqkbnr/1ppp1ppp/p1n5/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 1 4",
		"r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 5",
	}

	runtime.GC()
	var memBefore runtime.MemStats
	runtime.ReadMemStats(&memBefore)
	goroutinesBefore := runtime.NumGoroutine()

	started := time.Now()
	staleErrors := 0
	for i := 0; i < 60; i++ {
		fen := fens[i%len(fens)]
		ctx, cancel := context.WithTimeout(context.Background(), 35*time.Millisecond)
		fr, _ := svc.AnalyzeStream(ctx, analysis.Request{
			FEN:        fen,
			Depth:      20,
			MultiPV:    2,
			MoveTimeMs: 3000,
		}, nil)
		cancel()
		if fr.FEN != "" && fr.FEN != fen {
			staleErrors++
		}
	}
	elapsed := time.Since(started)

	verifyCtx, verifyCancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer verifyCancel()
	finalCheck, err := svc.AnalyzeStream(verifyCtx, analysis.Request{
		FEN:        "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1",
		Depth:      10,
		MultiPV:    1,
		MoveTimeMs: 1500,
	}, nil)
	if err != nil {
		t.Fatalf("post-stress health analysis failed: %v", err)
	}
	if finalCheck.BestMoveUCI != "e1e8" {
		t.Fatalf("post-stress engine gave wrong move %s", finalCheck.BestMoveUCI)
	}

	time.Sleep(150 * time.Millisecond)
	runtime.GC()
	var memAfter runtime.MemStats
	runtime.ReadMemStats(&memAfter)
	goroutinesAfter := runtime.NumGoroutine()
	poolSize, poolBusy, poolHealthy := pool.PoolStats()
	snap := collector.Snapshot(poolSize, poolBusy, poolHealthy)

	if staleErrors > 0 {
		t.Fatalf("detected %d stale cross-position frames", staleErrors)
	}
	if poolBusy != 0 {
		t.Fatalf("expected 0 busy workers after stress, got %d", poolBusy)
	}

	t.Logf("60 rapid cancel cycles in %v | restarts=%d | goroutines %d->%d | heap %.2fMB->%.2fMB",
		elapsed, snap.EngineRestarts, goroutinesBefore, goroutinesAfter,
		float64(memBefore.Alloc)/(1024*1024), float64(memAfter.Alloc)/(1024*1024))
}

func TestConcurrentIsolationDifferentPositions(t *testing.T) {
	bin := sf19Path(t)
	pool, err := engine.NewPool(2, engine.WorkerConfig{
		BinaryPath: bin,
		Threads:    1,
		HashMB:     32,
	}, nil)
	if err != nil {
		t.Fatalf("pool start failed: %v", err)
	}
	defer pool.Close()

	cfg := config.Load()
	cfg.EnableRemoteTablebase = false
	svc := analysis.NewService(cfg, pool, analysis.NewCache(128, time.Minute), nil, metrics.NewCollector())

	posA := "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1"
	posB := "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"

	var wg sync.WaitGroup
	errs := make(chan string, 16)

	for i := 0; i < 12; i++ {
		wg.Add(1)
		targetFEN := posA
		expectedMove := "e1e8"
		if i%2 == 1 {
			targetFEN = posB
			expectedMove = "h5f7"
		}
		go func(fen, exp string) {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
			defer cancel()
			fr, err := svc.AnalyzeStream(ctx, analysis.Request{
				FEN:        fen,
				Depth:      10,
				MultiPV:    1,
				MoveTimeMs: 2000,
			}, nil)
			if err != nil {
				errs <- err.Error()
				return
			}
			if fr.FEN != fen || fr.BestMoveUCI != exp {
				errs <- "cross-client isolation violation: got " + fr.BestMoveUCI + " expected " + exp
			}
		}(targetFEN, expectedMove)
	}

	wg.Wait()
	close(errs)
	for e := range errs {
		t.Fatal(e)
	}
}
