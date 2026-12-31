package chess_test

import (
	"testing"

	"chessuz/backend/internal/chess"
)

func TestParseFENAndValidation(t *testing.T) {
	_, info, err := chess.ParseFEN("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")
	if err != nil {
		t.Fatalf("expected valid starting FEN, got error: %v", err)
	}
	if info.PieceCount != 32 {
		t.Fatalf("expected 32 pieces, got %d", info.PieceCount)
	}
	if info.LegalMoveCount != 20 {
		t.Fatalf("expected 20 legal moves, got %d", info.LegalMoveCount)
	}
	if info.Phase != chess.PhaseOpening {
		t.Fatalf("expected opening phase, got %s", info.Phase)
	}

	illegalFENs := []string{
		"not-a-valid-fen",
		"4k3/pppp1ppp/8/8/8/8/PPPPQPPP/4K3 w - - 0 1",
		"4k3/ppppqppp/8/8/8/8/PPPP1PPP/4K3 b - - 0 1",
		"4k3/8/8/8/8/8/8/4k3 w - - 0 1",
		"4k3/8/8/8/8/8/8/4KP2 w - - 0 1",
	}
	for _, bad := range illegalFENs {
		if _, _, err := chess.ParseFEN(bad); err == nil {
			t.Fatalf("expected illegal FEN to be rejected: %s", bad)
		}
	}
}

func TestOpeningRecognition(t *testing.T) {
	pgn := "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6"
	parsed, err := chess.ParsePGN(pgn, 100)
	if err != nil {
		t.Fatalf("parse PGN failed: %v", err)
	}
	if parsed.Opening == nil {
		t.Fatal("expected Sicilian Najdorf opening match")
	}
	if parsed.Opening.ECO != "B90" {
		t.Fatalf("expected ECO B90, got %s", parsed.Opening.ECO)
	}

	e4Match := chess.MatchOpeningByFEN("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1")
	if e4Match == nil || e4Match.ECO != "B00" {
		t.Fatalf("expected B00 match for 1. e4 with '-' en-passant, got %+v", e4Match)
	}
}

func TestTacticalMotifDetection(t *testing.T) {
	checkmateFEN := "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4"
	motifs := chess.DetectMoveMotifs(checkmateFEN, "h5f7")
	foundMate := false
	for _, m := range motifs {
		if m.Type == chess.MotifCheckmate {
			foundMate = true
		}
	}
	if !foundMate {
		t.Fatalf("expected checkmate motif for Scholar's Mate, got %+v", motifs)
	}

	royalForkFEN := "r3k3/8/4N3/8/8/8/8/4K3 w - - 0 1"
	royalMotifs := chess.DetectMoveMotifs(royalForkFEN, "e6c7")
	foundFork := false
	for _, m := range royalMotifs {
		if m.Type == chess.MotifFork {
			foundFork = true
		}
	}
	if !foundFork {
		t.Fatalf("expected fork motif on e6c7 attacking king e8 and rook a8, got %+v", royalMotifs)
	}

	royalSkewerFEN := "4k2q/8/8/8/8/8/8/R3K3 w - - 0 1"
	skewerMotifs := chess.DetectMoveMotifs(royalSkewerFEN, "a1a8")
	foundSkewer := false
	foundWrongPin := false
	for _, m := range skewerMotifs {
		if m.Type == chess.MotifSkewer {
			foundSkewer = true
		}
		if m.Type == chess.MotifPin {
			foundWrongPin = true
		}
	}
	if !foundSkewer || foundWrongPin {
		t.Fatalf("expected Royal Skewer (not Pin) on a1a8, got %+v", skewerMotifs)
	}

	promoCaptureFEN := "3rk3/4P3/8/8/8/8/8/4K3 w - - 0 1"
	promoMotifs := chess.DetectMoveMotifs(promoCaptureFEN, "e7d8q")
	for _, m := range promoMotifs {
		if m.Type == chess.MotifSacrifice {
			t.Fatalf("pawn promotion capturing rook must never be flagged as sacrifice: %+v", promoMotifs)
		}
	}

	discoveredFEN := "4k3/8/8/8/4N3/8/4R3/4K3 w - - 0 1"
	discMotifs := chess.DetectMoveMotifs(discoveredFEN, "e4f6")
	foundDisc := false
	for _, m := range discMotifs {
		if m.Type == chess.MotifDiscoveredAtk {
			foundDisc = true
		}
	}
	if !foundDisc {
		t.Fatalf("expected discovered attack on e4f6 uncovering e2 rook to e8 king, got %+v", discMotifs)
	}
}

func TestPhaseDetectionEndgame(t *testing.T) {
	_, info, err := chess.ParseFEN("8/5pk1/8/5P2/6K1/8/8/8 w - - 0 42")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if info.Phase != chess.PhaseEndgame {
		t.Fatalf("expected endgame phase, got %s", info.Phase)
	}
}
