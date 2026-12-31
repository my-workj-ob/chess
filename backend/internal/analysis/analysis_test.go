package analysis_test

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/chess"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/metrics"
)

type stubProvider struct {
	calls atomic.Int64
	delay time.Duration
}

func (s *stubProvider) Identity() engine.Identity {
	return engine.Identity{Name: "StubEngine", Threads: 1, HashMB: 16, ConfigHash: "stub|t=1|h=16"}
}

func (s *stubProvider) PoolStats() (int, int, int) {
	return 2, 0, 2
}

func (s *stubProvider) Close() error {
	return nil
}

func (s *stubProvider) Analyze(ctx context.Context, req engine.SearchRequest, onFrame engine.FrameHandler) (engine.SearchFrame, error) {
	s.calls.Add(1)
	select {
	case <-time.After(s.delay):
	case <-ctx.Done():
		return engine.SearchFrame{}, ctx.Err()
	}

	lines := make([]engine.Line, 0, req.MultiPV)
	for rank := 1; rank <= req.MultiPV; rank++ {
		lines = append(lines, engine.Line{
			Rank:     rank,
			Depth:    req.Depth,
			SelDepth: req.Depth + 2,
			Score:    engine.Score{Kind: engine.ScoreCP, Value: 35 - (rank-1)*10},
			Nodes:    12000,
			NPS:      350000,
			PVUCI:    []string{"e2e4", "e7e5"},
		})
	}

	frame := engine.SearchFrame{
		FEN:      req.FEN,
		Depth:    req.Depth,
		SelDepth: req.Depth + 2,
		Nodes:    12000,
		NPS:      350000,
		TimeMs:   40,
		BestMove: "e2e4",
		Final:    true,
		Lines:    lines,
	}
	if onFrame != nil {
		onFrame(frame)
	}
	return frame, nil
}

func TestCacheAndDeduplication(t *testing.T) {
	provider := &stubProvider{delay: 80 * time.Millisecond}
	cfg := config.Load()
	cfg.EnableRemoteTablebase = false
	collector := metrics.NewCollector()
	cache := analysis.NewCache(128, time.Minute)
	svc := analysis.NewService(cfg, provider, cache, nil, collector)

	startFEN := "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fr, err := svc.AnalyzeStream(context.Background(), analysis.Request{
				FEN:     startFEN,
				Depth:   12,
				MultiPV: 3,
			}, nil)
			if err != nil {
				t.Errorf("unexpected error: %v", err)
			}
			if !fr.Final || fr.BestMoveUCI != "e2e4" {
				t.Errorf("unexpected frame: %+v", fr)
			}
		}()
	}
	wg.Wait()

	if provider.calls.Load() != 1 {
		t.Fatalf("expected 1 deduplicated engine call, got %d", provider.calls.Load())
	}

	fr2, err := svc.AnalyzeStream(context.Background(), analysis.Request{
		FEN:     startFEN,
		Depth:   10,
		MultiPV: 1,
	}, nil)
	if err != nil {
		t.Fatalf("cached superset request failed: %v", err)
	}
	if !fr2.Cached || len(fr2.Lines) != 1 {
		t.Fatalf("expected MultiPV superset cache hit with 1 line, got cached=%v lines=%d", fr2.Cached, len(fr2.Lines))
	}
	if provider.calls.Load() != 1 {
		t.Fatalf("expected cache hit without new engine call, got %d", provider.calls.Load())
	}
}

func TestMoveClassificationAndExplanation(t *testing.T) {
	before := engine.SearchFrame{
		Depth: 16,
		Final: true,
		Lines: []engine.Line{
			{Rank: 1, Score: engine.Score{Kind: engine.ScoreCP, Value: 150}, PVUCI: []string{"d1h5"}, PVSAN: []string{"Qh5"}},
			{Rank: 2, Score: engine.Score{Kind: engine.ScoreCP, Value: 20}, PVUCI: []string{"g1f3"}, PVSAN: []string{"Nf3"}},
		},
	}
	afterBlunder := engine.SearchFrame{
		Depth: 16,
		Final: true,
		Lines: []engine.Line{
			{Rank: 1, Score: engine.Score{Kind: engine.ScoreCP, Value: -250}, PVUCI: []string{"d8h4"}, PVSAN: []string{"Qh4+"}},
		},
	}

	cls := analysis.ClassifyMove("w", "f2f3", 20, before, afterBlunder, chess.OutcomeOngoing, "", nil, false)
	if cls.Category != analysis.CategoryBlunder {
		t.Fatalf("expected blunder category, got %s (loss=%.1f)", cls.Category, cls.WinPercentLoss)
	}

	expl := analysis.BuildMoveExplanation("f3", "w", cls, before, afterBlunder, chess.OutcomeOngoing, nil, nil)
	if expl.HeadlineUZ == "" || expl.SummaryUZ == "" || len(expl.PointsUZ) == 0 {
		t.Fatalf("expected complete Uzbek explanation, got %+v", expl)
	}

	forcedCls := analysis.ClassifyMove("w", "e1d1", 1, before, before, chess.OutcomeOngoing, "", nil, false)
	if forcedCls.Category != analysis.CategoryForced {
		t.Fatalf("expected forced move category when legalMoveCount==1, got %s", forcedCls.Category)
	}
}

func TestTerminalCheckmateFrameHasNonNilPV(t *testing.T) {
	provider := &stubProvider{delay: 10 * time.Millisecond}
	cfg := config.Load()
	cfg.EnableRemoteTablebase = false
	collector := metrics.NewCollector()
	cache := analysis.NewCache(64, time.Minute)
	svc := analysis.NewService(cfg, provider, cache, nil, collector)

	operaMateFEN := "1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17"
	fr, err := svc.AnalyzeStream(context.Background(), analysis.Request{FEN: operaMateFEN}, nil)
	if err != nil {
		t.Fatalf("terminal analyze failed: %v", err)
	}
	if !fr.Final || len(fr.Lines) == 0 {
		t.Fatalf("expected terminal final frame, got %+v", fr)
	}
	if fr.Lines[0].PVUCI == nil {
		t.Fatal("expected non-nil PVUCI slice on terminal checkmate frame")
	}
	if fr.Lines[0].Score.Kind != engine.ScoreMate || fr.Lines[0].Score.Value != 0 || fr.Winner != "w" {
		t.Fatalf("expected terminal checkmate score=0 winner=w, got score=%+v winner=%s", fr.Lines[0].Score, fr.Winner)
	}
}
