package chess

import (
	"errors"
	"fmt"
	"strconv"
	"strings"

	nc "github.com/notnil/chess"
)

type Phase string

const (
	PhaseOpening    Phase = "opening"
	PhaseMiddlegame Phase = "middlegame"
	PhaseEndgame    Phase = "endgame"
)

type TerminalOutcome string

const (
	OutcomeOngoing   TerminalOutcome = "ongoing"
	OutcomeCheckmate TerminalOutcome = "checkmate"
	OutcomeStalemate TerminalOutcome = "stalemate"
	OutcomeDraw      TerminalOutcome = "draw"
)

type PositionInfo struct {
	FEN            string          `json:"fen"`
	NormalizedKey  string          `json:"normalizedKey"`
	SideToMove     string          `json:"sideToMove"`
	PieceCount     int             `json:"pieceCount"`
	LegalMoveCount int             `json:"legalMoveCount"`
	OnlyLegalMove  string          `json:"onlyLegalMove,omitempty"`
	InCheck        bool            `json:"inCheck"`
	HalfmoveClock  int             `json:"halfmoveClock"`
	FullmoveNumber int             `json:"fullmoveNumber"`
	ClaimableDraw  bool            `json:"claimableDraw,omitempty"`
	DrawReason     string          `json:"drawReason,omitempty"`
	Winner         string          `json:"winner,omitempty"`
	Phase          Phase           `json:"phase"`
	Outcome        TerminalOutcome `json:"outcome"`
	MaterialDiffCP int             `json:"materialDiffCp"`
}

type ParsedMove struct {
	Ply       int    `json:"ply"`
	MoveNum   int    `json:"moveNum"`
	Side      string `json:"side"`
	UCI       string `json:"uci"`
	SAN       string `json:"san"`
	BeforeFEN string `json:"beforeFen"`
	AfterFEN  string `json:"afterFen"`
}

type ParsedGame struct {
	Headers  map[string]string `json:"headers"`
	StartFEN string            `json:"startFen"`
	Moves    []ParsedMove      `json:"moves"`
	Opening  *OpeningMatch     `json:"opening,omitempty"`
}

func ParseFEN(raw string) (*nc.Game, PositionInfo, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > 128 || strings.ContainsAny(trimmed, "\r\n") {
		return nil, PositionInfo{}, errors.New("invalid FEN length or control characters")
	}

	fenOpt, err := nc.FEN(trimmed)
	if err != nil {
		return nil, PositionInfo{}, fmt.Errorf("invalid FEN syntax: %w", err)
	}

	game := nc.NewGame(fenOpt)
	pos := game.Position()
	if pos == nil {
		return nil, PositionInfo{}, errors.New("unable to initialize position")
	}

	if err := validateBoardLegality(pos); err != nil {
		return nil, PositionInfo{}, err
	}

	info := InspectPosition(game)
	return game, info, nil
}

func validateBoardLegality(pos *nc.Position) error {
	board := pos.Board()
	whiteKings := 0
	blackKings := 0

	for sq := nc.A1; sq <= nc.H8; sq++ {
		p := board.Piece(sq)
		if p == nc.NoPiece {
			continue
		}
		if p == nc.WhiteKing {
			whiteKings++
		} else if p == nc.BlackKing {
			blackKings++
		}
		if p.Type() == nc.Pawn && (sq.Rank() == nc.Rank1 || sq.Rank() == nc.Rank8) {
			return errors.New("invalid FEN: pawn on first or eighth rank")
		}
	}

	if whiteKings != 1 || blackKings != 1 {
		return errors.New("invalid FEN: each side must have exactly one king")
	}

	if IsSideInCheck(pos, pos.Turn().Other()) {
		return errors.New("invalid FEN: opponent king is already in check")
	}

	return nil
}

func NormalizeFENKey(fen string) string {
	fields := strings.Fields(strings.TrimSpace(fen))
	if len(fields) < 4 {
		return strings.TrimSpace(fen)
	}
	halfmoveBucket := "0"
	if len(fields) >= 5 {
		if hm, err := strconv.Atoi(fields[4]); err == nil && hm >= 50 {
			halfmoveBucket = strconv.Itoa(hm)
		}
	}
	return strings.Join([]string{fields[0], fields[1], fields[2], fields[3], halfmoveBucket}, " ")
}

func InspectPosition(game *nc.Game) PositionInfo {
	pos := game.Position()
	board := pos.Board()
	validMoves := game.ValidMoves()

	pieceCount := 0
	materialDiff := 0
	whiteNonPawn := 0
	blackNonPawn := 0
	queens := 0

	for sq := nc.A1; sq <= nc.H8; sq++ {
		p := board.Piece(sq)
		if p == nc.NoPiece {
			continue
		}
		pieceCount++
		val := PieceValueCP(p.Type())
		if p.Color() == nc.White {
			materialDiff += val
			if p.Type() != nc.Pawn && p.Type() != nc.King {
				whiteNonPawn += val
			}
		} else {
			materialDiff -= val
			if p.Type() != nc.Pawn && p.Type() != nc.King {
				blackNonPawn += val
			}
		}
		if p.Type() == nc.Queen {
			queens++
		}
	}

	fen := pos.String()
	fields := strings.Fields(fen)
	halfMove := 0
	fullMove := 1
	if len(fields) >= 5 {
		halfMove, _ = strconv.Atoi(fields[4])
	}
	if len(fields) >= 6 {
		if parsed, err := strconv.Atoi(fields[5]); err == nil && parsed > 0 {
			fullMove = parsed
		}
	}

	phase := DetectPhase(fullMove, pieceCount, queens, whiteNonPawn, blackNonPawn)
	outcome := OutcomeOngoing
	drawReason := ""
	claimableDraw := false
	winner := ""

	switch game.Method() {
	case nc.Checkmate:
		outcome = OutcomeCheckmate
		if pos.Turn() == nc.White {
			winner = "b"
		} else {
			winner = "w"
		}
	case nc.Stalemate:
		outcome = OutcomeStalemate
		drawReason = "stalemate"
	case nc.InsufficientMaterial:
		outcome = OutcomeDraw
		drawReason = "insufficient_material"
	case nc.SeventyFiveMoveRule:
		outcome = OutcomeDraw
		drawReason = "75_move_rule"
	case nc.FivefoldRepetition:
		outcome = OutcomeDraw
		drawReason = "fivefold_repetition"
	case nc.FiftyMoveRule:
		outcome = OutcomeDraw
		drawReason = "50_move_rule"
	case nc.ThreefoldRepetition:
		outcome = OutcomeDraw
		drawReason = "threefold_repetition"
	}

	if outcome == OutcomeOngoing && halfMove >= 150 {
		outcome = OutcomeDraw
		drawReason = "75_move_rule"
	} else if outcome == OutcomeOngoing && halfMove >= 100 {
		claimableDraw = true
		drawReason = "50_move_rule"
	}

	if outcome == OutcomeOngoing {
		for _, eligible := range game.EligibleDraws() {
			if eligible == nc.ThreefoldRepetition {
				claimableDraw = true
				drawReason = "threefold_repetition"
			} else if eligible == nc.FiftyMoveRule && drawReason == "" {
				claimableDraw = true
				drawReason = "50_move_rule"
			}
		}
	}

	onlyMove := ""
	if len(validMoves) == 1 {
		onlyMove = validMoves[0].String()
	}

	side := "w"
	if pos.Turn() == nc.Black {
		side = "b"
	}

	return PositionInfo{
		FEN:            fen,
		NormalizedKey:  NormalizeFENKey(fen),
		SideToMove:     side,
		PieceCount:     pieceCount,
		LegalMoveCount: len(validMoves),
		OnlyLegalMove:  onlyMove,
		InCheck:        IsSideInCheck(pos, pos.Turn()),
		HalfmoveClock:  halfMove,
		FullmoveNumber: fullMove,
		ClaimableDraw:  claimableDraw,
		DrawReason:     drawReason,
		Winner:         winner,
		Phase:          phase,
		Outcome:        outcome,
		MaterialDiffCP: materialDiff,
	}
}

func DetectPhase(fullMove, pieceCount, queens, whiteNonPawn, blackNonPawn int) Phase {
	if pieceCount <= 12 || (queens == 0 && whiteNonPawn <= 1300 && blackNonPawn <= 1300) || (whiteNonPawn+blackNonPawn <= 2400) {
		return PhaseEndgame
	}
	if fullMove <= 12 && pieceCount >= 26 {
		return PhaseOpening
	}
	return PhaseMiddlegame
}

func PieceValueCP(pt nc.PieceType) int {
	switch pt {
	case nc.Pawn:
		return 100
	case nc.Knight:
		return 320
	case nc.Bishop:
		return 330
	case nc.Rook:
		return 500
	case nc.Queen:
		return 900
	default:
		return 0
	}
}

func ConvertPVToSAN(fen string, uciMoves []string) []string {
	game, _, err := ParseFEN(fen)
	if err != nil {
		return uciMoves
	}

	uciNotation := nc.UCINotation{}
	sanNotation := nc.AlgebraicNotation{}
	out := make([]string, 0, len(uciMoves))

	for _, rawMove := range uciMoves {
		pos := game.Position()
		move, decErr := uciNotation.Decode(pos, rawMove)
		if decErr != nil {
			break
		}
		san := sanNotation.Encode(pos, move)
		if moveErr := game.Move(move); moveErr != nil {
			break
		}
		out = append(out, san)
	}
	return out
}

func ApplyUCIMove(fen, uciMove string) (string, string, error) {
	game, _, err := ParseFEN(fen)
	if err != nil {
		return "", "", err
	}
	uciNotation := nc.UCINotation{}
	sanNotation := nc.AlgebraicNotation{}
	pos := game.Position()
	move, decErr := uciNotation.Decode(pos, strings.ToLower(strings.TrimSpace(uciMove)))
	if decErr != nil {
		return "", "", fmt.Errorf("illegal UCI move %s: %w", uciMove, decErr)
	}
	san := sanNotation.Encode(pos, move)
	if moveErr := game.Move(move); moveErr != nil {
		return "", "", moveErr
	}
	return game.Position().String(), san, nil
}

func ParsePGN(rawPGN string, maxPlies int) (*ParsedGame, error) {
	cleaned := strings.TrimSpace(rawPGN)
	if cleaned == "" {
		return nil, errors.New("empty PGN input")
	}
	if len(cleaned) > 65536 {
		return nil, errors.New("PGN payload exceeds maximum size limit")
	}

	pgnReader, err := nc.PGN(strings.NewReader(cleaned))
	if err != nil {
		return nil, fmt.Errorf("invalid PGN: %w", err)
	}

	parsed := nc.NewGame(pgnReader)
	headers := make(map[string]string)
	for i, tag := range parsed.TagPairs() {
		if i >= 24 {
			break
		}
		headers[tag.Key] = tag.Value
	}

	startFEN := nc.StartingPosition().String()
	if customFEN, ok := headers["FEN"]; ok && strings.TrimSpace(customFEN) != "" {
		trimmedCustom := strings.TrimSpace(customFEN)
		if _, _, fenErr := ParseFEN(trimmedCustom); fenErr != nil {
			return nil, fmt.Errorf("invalid PGN FEN header: %w", fenErr)
		}
		startFEN = trimmedCustom
	}

	replay, startInfo, err := ParseFEN(startFEN)
	if err != nil {
		return nil, err
	}
	sanNotation := nc.AlgebraicNotation{}

	allMoves := parsed.Moves()
	if maxPlies > 0 && len(allMoves) > maxPlies {
		allMoves = allMoves[:maxPlies]
	}

	resultMoves := make([]ParsedMove, 0, len(allMoves))
	sanSequence := make([]string, 0, len(allMoves))
	moveNum := startInfo.FullmoveNumber

	for i, mv := range allMoves {
		beforePos := replay.Position()
		beforeFEN := beforePos.String()
		san := sanNotation.Encode(beforePos, mv)
		side := "w"
		if beforePos.Turn() == nc.Black {
			side = "b"
		}
		if err := replay.Move(mv); err != nil {
			return nil, fmt.Errorf("failed replaying move %d (%s): %w", i+1, mv.String(), err)
		}
		resultMoves = append(resultMoves, ParsedMove{
			Ply:       i + 1,
			MoveNum:   moveNum,
			Side:      side,
			UCI:       mv.String(),
			SAN:       san,
			BeforeFEN: beforeFEN,
			AfterFEN:  replay.Position().String(),
		})
		if side == "b" {
			moveNum++
		}
		sanSequence = append(sanSequence, san)
	}

	opening := MatchOpeningByMoves(sanSequence)
	if opening == nil {
		for i := len(resultMoves) - 1; i >= 0; i-- {
			if matched := MatchOpeningByFEN(resultMoves[i].AfterFEN); matched != nil {
				opening = matched
				opening.PlyDepth = resultMoves[i].Ply
				break
			}
		}
	}

	return &ParsedGame{
		Headers:  headers,
		StartFEN: startFEN,
		Moves:    resultMoves,
		Opening:  opening,
	}, nil
}
