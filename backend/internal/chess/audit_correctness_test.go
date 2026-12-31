package chess_test

import (
	"strings"
	"testing"

	nc "github.com/notnil/chess"

	"chessuz/backend/internal/chess"
)

func perft(g *nc.Game, depth int) uint64 {
	if depth == 0 {
		return 1
	}
	moves := g.ValidMoves()
	if depth == 1 {
		return uint64(len(moves))
	}
	var nodes uint64
	for _, m := range moves {
		clone := g.Clone()
		if err := clone.Move(m); err != nil {
			continue
		}
		nodes += perft(clone, depth-1)
	}
	return nodes
}

func TestPerftReferenceSuites(t *testing.T) {
	cases := []struct {
		name     string
		fen      string
		depth    int
		expected uint64
	}{
		{"InitialDepth1", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 1, 20},
		{"InitialDepth2", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 2, 400},
		{"InitialDepth3", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 3, 8902},
		{"KiwipeteDepth1", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 1, 48},
		{"KiwipeteDepth2", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 2, 2039},
		{"EnPassantPinDepth1", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 1, 14},
		{"EnPassantPinDepth2", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 2, 191},
		{"EnPassantPinDepth3", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 3, 2812},
		{"PromotionDepth1", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 1, 44},
		{"PromotionDepth2", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 2, 1486},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			g, _, err := chess.ParseFEN(tc.fen)
			if err != nil {
				t.Fatalf("ParseFEN failed: %v", err)
			}
			got := perft(g, tc.depth)
			if got != tc.expected {
				t.Fatalf("perft(%s, d=%d) = %d, expected %d", tc.name, tc.depth, got, tc.expected)
			}
		})
	}
}

func TestSpecialChessRulesAndEdgeCases(t *testing.T) {
	t.Run("UnderpromotionToKnight", func(t *testing.T) {
		afterFEN, san, err := chess.ApplyUCIMove("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1", "b7b8n")
		if err != nil {
			t.Fatalf("underpromotion failed: %v", err)
		}
		if !strings.Contains(san, "=N") {
			t.Fatalf("expected knight promotion SAN, got %s", san)
		}
		if !strings.HasPrefix(afterFEN, "1N2k3/") {
			t.Fatalf("expected knight on b8, got %s", afterFEN)
		}
	})

	t.Run("EnPassantCapture", func(t *testing.T) {
		afterFEN, san, err := chess.ApplyUCIMove("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", "e5d6")
		if err != nil {
			t.Fatalf("en passant failed: %v", err)
		}
		if san != "exd6" {
			t.Fatalf("expected exd6, got %s", san)
		}
		if strings.Contains(afterFEN, "3p") {
			t.Fatalf("captured en passant pawn still present: %s", afterFEN)
		}
	})

	t.Run("CastlingThroughCheckRejected", func(t *testing.T) {
		_, _, err := chess.ApplyUCIMove("4k2r/8/8/8/8/5r2/8/4K2R w K - 0 1", "e1g1")
		if err == nil {
			t.Fatal("expected castling through f1 attack to be rejected")
		}
	})

	t.Run("PinnedPieceMoveRejected", func(t *testing.T) {
		_, _, err := chess.ApplyUCIMove("4k3/4r3/8/8/8/8/4R3/4K3 w - - 0 1", "e2d2")
		if err == nil {
			t.Fatal("expected pinned rook horizontal move to be rejected")
		}
	})

	t.Run("DoubleCheckRequiresKingMove", func(t *testing.T) {
		doubleCheckFEN := "4k3/8/8/1B6/8/8/4R3/4K3 b - - 0 1"
		_, info, err := chess.ParseFEN(doubleCheckFEN)
		if err != nil {
			t.Fatalf("parse failed: %v", err)
		}
		if !info.InCheck {
			t.Fatal("expected black king in double check")
		}
		g, _, _ := chess.ParseFEN(doubleCheckFEN)
		for _, mv := range g.ValidMoves() {
			if mv.S1() != nc.E8 {
				t.Fatalf("in double check only king may move, got %s", mv.String())
			}
		}
	})

	t.Run("StalemateDetection", func(t *testing.T) {
		_, info, err := chess.ParseFEN("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")
		if err != nil {
			t.Fatalf("parse failed: %v", err)
		}
		if info.Outcome != chess.OutcomeStalemate {
			t.Fatalf("expected stalemate, got %s", info.Outcome)
		}
	})

	t.Run("InsufficientMaterialDetection", func(t *testing.T) {
		_, info, err := chess.ParseFEN("4k3/8/8/8/8/8/8/4K2N w - - 0 1")
		if err != nil {
			t.Fatalf("parse failed: %v", err)
		}
		if info.Outcome != chess.OutcomeDraw {
			t.Fatalf("expected insufficient material draw, got %s", info.Outcome)
		}
	})

	t.Run("FiftyMoveVsSeventyFiveMoveAudit", func(t *testing.T) {
		_, info50, err := chess.ParseFEN("4k3/8/8/8/8/8/R7/4K3 w - - 100 60")
		if err != nil {
			t.Fatalf("parse failed: %v", err)
		}
		if info50.Outcome != chess.OutcomeOngoing || !info50.ClaimableDraw {
			t.Fatalf("expected halfmove=100 to be ongoing+claimableDraw, got outcome=%s claimable=%v", info50.Outcome, info50.ClaimableDraw)
		}

		_, info75, err := chess.ParseFEN("4k3/8/8/8/8/8/R7/4K3 w - - 150 85")
		if err != nil {
			t.Fatalf("parse failed: %v", err)
		}
		if info75.Outcome != chess.OutcomeDraw {
			t.Fatalf("expected halfmove=150 to be automatic 75-move draw, got %s", info75.Outcome)
		}
	})

	t.Run("CacheKeyRespectsHalfmoveClockAudit", func(t *testing.T) {
		k0 := chess.NormalizeFENKey("4k3/8/8/8/8/8/R7/4K3 w - - 0 1")
		k99 := chess.NormalizeFENKey("4k3/8/8/8/8/8/R7/4K3 w - - 99 50")
		if k0 == k99 {
			t.Fatalf("expected distinct cache keys for halfmove=0 vs halfmove=99, both were %q", k0)
		}
	})
}
