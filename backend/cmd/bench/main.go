package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"runtime"
	"strings"
	"sync"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/metrics"
)

type testPosition struct {
	ID            string
	Category      string
	FEN           string
	SideToMove    string
	ExpectedMoves []string
}

type engineBenchResult struct {
	EngineName      string  `json:"engineName"`
	BinaryPath      string  `json:"binaryPath"`
	Threads         int     `json:"threads"`
	HashMB          int     `json:"hashMb"`
	TargetDepth     int     `json:"targetDepth"`
	PositionsTotal  int     `json:"positionsTotal"`
	TacticalTotal   int     `json:"tacticalTotal"`
	TacticalSolved  int     `json:"tacticalSolved"`
	TacticalRatePct float64 `json:"tacticalRatePct"`
	EndgameTotal    int     `json:"endgameTotal"`
	EndgameSolved   int     `json:"endgameSolved"`
	EndgameRatePct  float64 `json:"endgameRatePct"`
	AvgFirstFrameMs float64 `json:"avgFirstFrameMs"`
	AvgTimeToDepthMs float64 `json:"avgTimeToDepthMs"`
	AvgNPS          int64   `json:"avgNps"`
	PeakNPS         int64   `json:"peakNps"`
	TotalNodes      int64   `json:"totalNodes"`
	TotalElapsedMs  int64   `json:"totalElapsedMs"`
}

type concurrencyBenchResult struct {
	Workers         int     `json:"workers"`
	ConcurrentReqs  int     `json:"concurrentRequests"`
	UniquePositions int     `json:"uniquePositions"`
	TotalElapsedMs  int64   `json:"totalElapsedMs"`
	ThroughputRPS   float64 `json:"throughputRps"`
	CacheHits       int64   `json:"cacheHits"`
	DedupHits       int64   `json:"dedupHits"`
	AvgFirstFrameMs int64   `json:"avgFirstFrameMs"`
	MemoryAllocMB   float64 `json:"memoryAllocMb"`
}

type fullBenchmarkReport struct {
	Timestamp     string                  `json:"timestamp"`
	CPUCount      int                     `json:"cpuCount"`
	Engines       []engineBenchResult     `json:"engines"`
	Concurrency   *concurrencyBenchResult `json:"concurrency,omitempty"`
}

func benchmarkSuite() []testPosition {
	return []testPosition{
		{"WAC-001", "tactical", "2rr3k/pp3pp1/1nnqbN1p/3pN3/2pP4/2P3Q1/PPB4P/R4RK1 w - - 0 1", "w", []string{"g3g6"}},
		{"WAC-002", "tactical", "8/7p/5k2/5p2/p1p2P2/Pr1pPK2/1P1R3P/8 b - - 0 1", "b", []string{"b3b2"}},
		{"WAC-003", "tactical", "5rk1/1ppb3p/p1pb4/6q1/3P1p1r/2P1R2P/PP1BQ1P1/5RKN w - - 0 1", "w", []string{"e3g3"}},
		{"WAC-004", "tactical", "r1bq2rk/pp3pbp/2p1p1pQ/7P/3P4/2PB1N2/PP3PPR/2KR4 w - - 0 1", "w", []string{"h6h7"}},
		{"WAC-005", "tactical", "5k2/6pp/p1qN4/1p1p4/3P4/2PKP2Q/pp3r2/6R1 b - - 0 1", "b", []string{"c6c4"}},
		{"WAC-007", "tactical", "r3k2r/ppp2ppp/2n5/3q4/3P2b1/2P2N2/PP3PPP/R1BQ1RK1 b kq - 0 1", "b", []string{"g4f3"}},
		{"WAC-010", "tactical", "2br2k1/2q3rn/p2NppQ1/2p1P3/Pp5R/4P3/1P3PPP/3R2K1 w - - 0 1", "w", []string{"h4h7"}},
		{"WAC-014", "tactical", "r2qk2r/ppp1b1pp/2n1p3/3pP1n1/3P2b1/2PB1NN1/PP4PP/R1BQK2R w KQkq - 0 1", "w", []string{"f3g5"}},
		{"WAC-015", "tactical", "7k/5p1p/p2p1Pr1/1p4pQ/8/P1P5/2pr3P/2R2K2 w - - 0 1", "w", []string{"h5g6"}},
		{"WAC-018", "tactical", "r1b1r1k1/pp1nqp2/2p1p1pp/8/4N3/P1Q1P3/1P3PPP/1BR2RK1 w - - 0 1", "w", []string{"e4d6", "f1d1"}},
		{"MATE-01", "tactical", "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "w", []string{"e1e8"}},
		{"MATE-02", "tactical", "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4", "w", []string{"h5f7"}},
		{"END-001", "endgame", "8/5pk1/8/5P2/6K1/8/8/8 w - - 0 1", "w", []string{"g4g5", "g4f4"}},
		{"END-002", "endgame", "8/8/8/8/4k3/8/4P3/4K3 w - - 0 1", "w", []string{"e1f2", "e1d2"}},
		{"END-003", "endgame", "8/1P6/8/8/8/7k/r7/1R4K1 w - - 0 1", "w", []string{"b7b8q"}},
		{"END-004", "endgame", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", "w", []string{"b5b6", "b4f4", "e2e3"}},
	}
}

func runSingleEngineBench(binPath string, depth, threads, hashMB int, moveTime time.Duration) (engineBenchResult, error) {
	worker, err := engine.StartUCIWorker(engine.WorkerConfig{
		BinaryPath: binPath,
		Threads:    threads,
		HashMB:     hashMB,
	})
	if err != nil {
		return engineBenchResult{}, err
	}
	defer worker.Close()

	suite := benchmarkSuite()
	res := engineBenchResult{
		EngineName:     worker.Identity().Name,
		BinaryPath:     binPath,
		Threads:        threads,
		HashMB:         hashMB,
		TargetDepth:    depth,
		PositionsTotal: len(suite),
	}

	var totalFirstMs int64
	var totalDurationMs int64
	var totalNPS int64
	var npsSamples int64

	benchStart := time.Now()
	for _, pos := range suite {
		if pos.Category == "tactical" {
			res.TacticalTotal++
		} else if pos.Category == "endgame" {
			res.EndgameTotal++
		}

		ctx, cancel := context.WithTimeout(context.Background(), moveTime+2*time.Second)
		posStart := time.Now()
		firstCaptured := false
		var firstMs int64

		frame, err := worker.Analyze(ctx, engine.SearchRequest{
			FEN:        pos.FEN,
			SideToMove: pos.SideToMove,
			Depth:      depth,
			MultiPV:    1,
			MoveTime:   moveTime,
		}, func(f engine.SearchFrame) {
			if !firstCaptured {
				firstCaptured = true
				firstMs = time.Since(posStart).Milliseconds()
			}
		})
		cancel()
		elapsedMs := time.Since(posStart).Milliseconds()
		if err != nil {
			continue
		}
		if !firstCaptured {
			firstMs = elapsedMs
		}

		totalFirstMs += firstMs
		totalDurationMs += elapsedMs
		res.TotalNodes += frame.Nodes
		if frame.NPS > 0 {
			totalNPS += frame.NPS
			npsSamples++
			if frame.NPS > res.PeakNPS {
				res.PeakNPS = frame.NPS
			}
		}

		matched := false
		for _, exp := range pos.ExpectedMoves {
			if strings.EqualFold(frame.BestMove, exp) {
				matched = true
				break
			}
		}
		if matched {
			if pos.Category == "tactical" {
				res.TacticalSolved++
			} else if pos.Category == "endgame" {
				res.EndgameSolved++
			}
		}
	}

	res.TotalElapsedMs = time.Since(benchStart).Milliseconds()
	if res.PositionsTotal > 0 {
		res.AvgFirstFrameMs = float64(totalFirstMs) / float64(res.PositionsTotal)
		res.AvgTimeToDepthMs = float64(totalDurationMs) / float64(res.PositionsTotal)
	}
	if npsSamples > 0 {
		res.AvgNPS = totalNPS / npsSamples
	}
	if res.TacticalTotal > 0 {
		res.TacticalRatePct = (float64(res.TacticalSolved) / float64(res.TacticalTotal)) * 100.0
	}
	if res.EndgameTotal > 0 {
		res.EndgameRatePct = (float64(res.EndgameSolved) / float64(res.EndgameTotal)) * 100.0
	}

	return res, nil
}

func runConcurrencyBench(binPath string, workers, concurrentReqs, depth int) (*concurrencyBenchResult, error) {
	cfg := config.Load()
	cfg.EngineBinaryPath = binPath
	cfg.EngineWorkers = workers
	cfg.EngineThreads = 1
	cfg.EngineHashMB = 32
	cfg.EnableRemoteTablebase = false

	collector := metrics.NewCollector()
	pool, err := engine.NewPool(workers, engine.WorkerConfig{
		BinaryPath: binPath,
		Threads:    1,
		HashMB:     32,
	}, collector.IncEngineRestart)
	if err != nil {
		return nil, err
	}
	defer pool.Close()

	cache := analysis.NewCache(1024, time.Hour)
	svc := analysis.NewService(cfg, pool, cache, nil, collector)

	suite := benchmarkSuite()[:6]
	started := time.Now()

	var wg sync.WaitGroup
	for i := 0; i < concurrentReqs; i++ {
		pos := suite[i%len(suite)]
		wg.Add(1)
		go func(fen string) {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			_, _ = svc.AnalyzeStream(ctx, analysis.Request{
				FEN:        fen,
				Depth:      depth,
				MultiPV:    2,
				MoveTimeMs: 2500,
			}, nil)
		}(pos.FEN)
	}
	wg.Wait()

	elapsed := time.Since(started)
	snap := collector.Snapshot(workers, 0, workers)
	rps := float64(concurrentReqs) / elapsed.Seconds()

	return &concurrencyBenchResult{
		Workers:         workers,
		ConcurrentReqs:  concurrentReqs,
		UniquePositions: len(suite),
		TotalElapsedMs:  elapsed.Milliseconds(),
		ThroughputRPS:   rps,
		CacheHits:       snap.CacheHits,
		DedupHits:       snap.DedupHits,
		AvgFirstFrameMs: snap.AvgFirstFrameMs,
		MemoryAllocMB:   float64(snap.MemoryAllocBytes) / (1024 * 1024),
	}, nil
}

func main() {
	enginesFlag := flag.String("engines", "", "comma-separated paths to UCI engine binaries")
	depth := flag.Int("depth", 14, "target search depth")
	threads := flag.Int("threads", 1, "threads per engine")
	hashMB := flag.Int("hash", 64, "hash size MB")
	moveTimeMs := flag.Int("movetime", 1500, "max movetime per position in ms")
	concReqs := flag.Int("concurrent", 24, "concurrent analysis requests for stress test")
	flag.Parse()

	var paths []string
	if strings.TrimSpace(*enginesFlag) != "" {
		for _, p := range strings.Split(*enginesFlag, ",") {
			if t := strings.TrimSpace(p); t != "" {
				paths = append(paths, t)
			}
		}
	} else {
		paths = []string{config.Load().EngineBinaryPath}
	}

	report := fullBenchmarkReport{
		Timestamp: time.Now().UTC().Format(time.RFC3339),
		CPUCount:  runtime.NumCPU(),
		Engines:   make([]engineBenchResult, 0, len(paths)),
	}

	for _, p := range paths {
		res, err := runSingleEngineBench(p, *depth, *threads, *hashMB, time.Duration(*moveTimeMs)*time.Millisecond)
		if err != nil {
			fmt.Fprintf(os.Stderr, "benchmark failed for %s: %v\n", p, err)
			continue
		}
		report.Engines = append(report.Engines, res)
	}

	if len(paths) > 0 {
		conc, err := runConcurrencyBench(paths[0], 2, *concReqs, 12)
		if err == nil {
			report.Concurrency = conc
		}
	}

	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	_ = enc.Encode(report)
}
