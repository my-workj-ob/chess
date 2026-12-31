package engine_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"chessuz/backend/internal/engine"
)

func TestStockfishUCIPoolAndCancellation(t *testing.T) {
	binPath := filepath.Join("..", "..", "..", "engines", "sf19", "stockfish", "stockfish-windows-x86-64-universal.exe")
	if _, err := os.Stat(binPath); err != nil {
		t.Skip("Stockfish 19 binary not present")
	}

	pool, err := engine.NewPool(1, engine.WorkerConfig{
		BinaryPath: binPath,
		Threads:    1,
		HashMB:     32,
	}, nil)
	if err != nil {
		t.Fatalf("failed creating pool: %v", err)
	}
	defer pool.Close()

	ident := pool.Identity()
	if ident.Name == "" {
		t.Fatal("expected non-empty engine identity name")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	frameCount := 0
	frame, err := pool.Analyze(ctx, engine.SearchRequest{
		FEN:        "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1",
		SideToMove: "w",
		Depth:      10,
		MultiPV:    2,
		MoveTime:   2 * time.Second,
	}, func(f engine.SearchFrame) {
		frameCount++
	})
	if err != nil {
		t.Fatalf("analyze failed: %v", err)
	}
	if frameCount == 0 || !frame.Final {
		t.Fatalf("expected streamed final frame, got count=%d final=%v", frameCount, frame.Final)
	}
	if frame.BestMove != "e1e8" {
		t.Fatalf("expected back-rank mate e1e8, got %s", frame.BestMove)
	}
	if len(frame.Lines) == 0 || frame.Lines[0].Score.Kind != engine.ScoreMate || frame.Lines[0].Score.Value != 1 {
		t.Fatalf("expected mate in 1 score, got %+v", frame.Lines)
	}

	cancelCtx, cancelNow := context.WithTimeout(context.Background(), 80*time.Millisecond)
	defer cancelNow()
	_, cancelErr := pool.Analyze(cancelCtx, engine.SearchRequest{
		FEN:        "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		SideToMove: "w",
		Depth:      26,
		MultiPV:    1,
		MoveTime:   10 * time.Second,
	}, nil)
	if cancelErr == nil {
		t.Fatal("expected cancellation/deadline error")
	}
}
