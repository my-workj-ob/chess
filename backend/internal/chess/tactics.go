package chess

import (
	"fmt"

	nc "github.com/notnil/chess"
)

type MotifType string

const (
	MotifCheckmate     MotifType = "checkmate"
	MotifCheck         MotifType = "check"
	MotifFork          MotifType = "fork"
	MotifPin           MotifType = "pin"
	MotifSkewer        MotifType = "skewer"
	MotifHangingPiece  MotifType = "hanging_piece"
	MotifSacrifice     MotifType = "sacrifice"
	MotifPromotion     MotifType = "promotion"
	MotifPassedPawn    MotifType = "passed_pawn"
	MotifCastling      MotifType = "castling"
	MotifDiscoveredAtk MotifType = "discovered_attack"
)

type TacticalMotif struct {
	Type    MotifType `json:"type"`
	LabelEN string    `json:"labelEn"`
	LabelUZ string    `json:"labelUz"`
	Squares []string  `json:"squares,omitempty"`
}

var (
	knightSteps = [][2]int{{1, 2}, {2, 1}, {-1, 2}, {-2, 1}, {1, -2}, {2, -1}, {-1, -2}, {-2, -1}}
	orthoSteps  = [][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}}
	diagSteps   = [][2]int{{1, 1}, {1, -1}, {-1, 1}, {-1, -1}}
	allSteps    = [][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}, {1, 1}, {1, -1}, {-1, 1}, {-1, -1}}
)

func DetectMoveMotifs(beforeFEN, uciMove string) []TacticalMotif {
	beforeGame, _, err := ParseFEN(beforeFEN)
	if err != nil {
		return nil
	}
	beforePos := beforeGame.Position()
	uciNotation := nc.UCINotation{}
	move, err := uciNotation.Decode(beforePos, uciMove)
	if err != nil {
		return nil
	}

	moverColor := beforePos.Turn()
	enemyColor := moverColor.Other()
	movingPiece := beforePos.Board().Piece(move.S1())
	capturedPiece := beforePos.Board().Piece(move.S2())

	afterGame, _, err := ParseFEN(beforeFEN)
	if err != nil {
		return nil
	}
	if err := afterGame.Move(move); err != nil {
		return nil
	}
	afterPos := afterGame.Position()
	afterBoard := afterPos.Board()

	motifs := make([]TacticalMotif, 0, 5)

	if move.HasTag(nc.KingSideCastle) || move.HasTag(nc.QueenSideCastle) {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifCastling,
			LabelEN: "King Safety (Castling)",
			LabelUZ: "Shoh xavfsizligi (Rokirovka)",
			Squares: []string{move.S2().String()},
		})
	}

	if move.Promo() != nc.NoPieceType {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifPromotion,
			LabelEN: "Pawn Promotion",
			LabelUZ: "Piyoda chiqishi",
			Squares: []string{move.S2().String()},
		})
	}

	if afterGame.Method() == nc.Checkmate {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifCheckmate,
			LabelEN: "Checkmate",
			LabelUZ: "Mot",
			Squares: []string{move.S2().String()},
		})
		return motifs
	}

	if IsSideInCheck(afterPos, enemyColor) {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifCheck,
			LabelEN: "Check",
			LabelUZ: "Shoh",
			Squares: []string{move.S2().String()},
		})
	}

	if sliderSq, targetSq, ok := detectDiscoveredAttack(beforePos.Board(), afterBoard, move.S1(), move.S2(), moverColor); ok {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifDiscoveredAtk,
			LabelEN: "Discovered Attack",
			LabelUZ: "Ochilgan hujum",
			Squares: []string{sliderSq.String(), targetSq.String()},
		})
	}

	if !isImmediatelyLostForFree(afterGame, move.S2(), moverColor) {
		attackedTargets := attackedEnemyPiecesFromSquare(afterBoard, move.S2(), moverColor)
		valuableTargets := make([]nc.Square, 0)
		movedVal := PieceValueCP(afterBoard.Piece(move.S2()).Type())
		for _, sq := range attackedTargets {
			target := afterBoard.Piece(sq)
			targetVal := PieceValueCP(target.Type())
			defended := isSquareAttackedBy(afterBoard, sq, enemyColor)
			if target.Type() == nc.King || targetVal > movedVal || (!defended && targetVal >= 300) {
				valuableTargets = append(valuableTargets, sq)
			}
		}
		if len(valuableTargets) >= 2 {
			squares := []string{move.S2().String()}
			for _, sq := range valuableTargets {
				squares = append(squares, sq.String())
			}
			motifs = append(motifs, TacticalMotif{
				Type:    MotifFork,
				LabelEN: "Tactical Fork",
				LabelUZ: "Vilkali hujum (Ikki tomonlama zarba)",
				Squares: squares,
			})
		}
	}

	pinsAndSkewers := detectSliderPinsAndSkewers(afterBoard, move.S2(), moverColor)
	motifs = append(motifs, pinsAndSkewers...)

	if isGenuineMaterialOffer(afterGame, movingPiece.Type(), capturedPiece.Type(), move) {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifSacrifice,
			LabelEN: "Material Sacrifice",
			LabelUZ: "Dona qurbonligi",
			Squares: []string{move.S2().String()},
		})
	}

	if movingPiece.Type() == nc.Pawn && move.Promo() == nc.NoPieceType && isPassedPawn(afterBoard, move.S2(), moverColor) {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifPassedPawn,
			LabelEN: "Passed Pawn Push",
			LabelUZ: "O'tuvchi piyoda yurishi",
			Squares: []string{move.S2().String()},
		})
	}

	return motifs
}

func DetectPositionMotifs(fen string) []TacticalMotif {
	game, _, err := ParseFEN(fen)
	if err != nil {
		return nil
	}
	pos := game.Position()
	board := pos.Board()
	side := pos.Turn()
	enemy := side.Other()

	motifs := make([]TacticalMotif, 0, 4)

	if IsSideInCheck(pos, side) {
		motifs = append(motifs, TacticalMotif{
			Type:    MotifCheck,
			LabelEN: "King in Check",
			LabelUZ: "Shoh tahdid ostida",
		})
	}

	hangingFound := 0
	for sq := nc.A1; sq <= nc.H8 && hangingFound < 2; sq++ {
		p := board.Piece(sq)
		if p == nc.NoPiece || p.Color() != enemy || p.Type() == nc.King || p.Type() == nc.Pawn {
			continue
		}
		if hasLegalCaptureToSquare(game, sq) && !isSquareAttackedBy(board, sq, enemy) {
			motifs = append(motifs, TacticalMotif{
				Type:    MotifHangingPiece,
				LabelEN: fmt.Sprintf("Undefended %s on %s", pieceNameEN(p.Type()), sq.String()),
				LabelUZ: fmt.Sprintf("%s katakdagi himoyasiz %s", sq.String(), pieceNameUZ(p.Type())),
				Squares: []string{sq.String()},
			})
			hangingFound++
		}
	}

	return motifs
}

func IsSideInCheck(pos *nc.Position, color nc.Color) bool {
	board := pos.Board()
	kingSq := findKingSquare(board, color)
	if kingSq == nc.NoSquare {
		return false
	}
	return isSquareAttackedBy(board, kingSq, color.Other())
}

func isGenuineMaterialOffer(afterGame *nc.Game, preMovePiece, capturedType nc.PieceType, move *nc.Move) bool {
	if move.Promo() != nc.NoPieceType {
		return false
	}
	movingVal := PieceValueCP(preMovePiece)
	if movingVal < 300 {
		return false
	}
	capVal := PieceValueCP(capturedType)
	if move.HasTag(nc.EnPassant) {
		capVal = 100
	}
	if movingVal <= capVal+100 {
		return false
	}

	afterBoard := afterGame.Position().Board()
	moverColor := afterGame.Position().Turn().Other()
	defendedByUs := isSquareAttackedBy(afterBoard, move.S2(), moverColor)

	lowestRecaptureVal := 10000
	foundLegalCapture := false
	for _, reply := range afterGame.ValidMoves() {
		if reply.S2() != move.S2() {
			continue
		}
		foundLegalCapture = true
		attacker := afterBoard.Piece(reply.S1())
		val := PieceValueCP(attacker.Type())
		if attacker.Type() == nc.King {
			val = 100
		}
		if val < lowestRecaptureVal {
			lowestRecaptureVal = val
		}
	}

	if !foundLegalCapture {
		return false
	}
	if !defendedByUs {
		return true
	}
	return lowestRecaptureVal+150 < movingVal
}

func isImmediatelyLostForFree(afterGame *nc.Game, sq nc.Square, moverColor nc.Color) bool {
	afterBoard := afterGame.Position().Board()
	if isSquareAttackedBy(afterBoard, sq, moverColor) {
		return false
	}
	return hasLegalCaptureToSquare(afterGame, sq)
}

func hasLegalCaptureToSquare(game *nc.Game, target nc.Square) bool {
	for _, mv := range game.ValidMoves() {
		if mv.S2() == target {
			return true
		}
	}
	return false
}

func detectDiscoveredAttack(beforeBoard, afterBoard *nc.Board, fromSq, toSq nc.Square, moverColor nc.Color) (nc.Square, nc.Square, bool) {
	enemy := moverColor.Other()
	ff, fr := int(fromSq.File()), int(fromSq.Rank())

	for _, d := range allSteps {
		var behindSlider nc.Square
		var sliderType nc.PieceType
		foundSlider := false
		for step := 1; step < 8; step++ {
			f, r := ff-d[0]*step, fr-d[1]*step
			if !onBoard(f, r) {
				break
			}
			sq := sqFromFR(f, r)
			p := afterBoard.Piece(sq)
			if p == nc.NoPiece {
				continue
			}
			if p.Color() == moverColor && sliderMatchesDirection(p.Type(), d) {
				behindSlider = sq
				sliderType = p.Type()
				foundSlider = true
			}
			break
		}
		if !foundSlider {
			continue
		}
		_ = sliderType

		for step := 1; step < 8; step++ {
			f, r := ff+d[0]*step, fr+d[1]*step
			if !onBoard(f, r) {
				break
			}
			sq := sqFromFR(f, r)
			if sq == toSq {
				break
			}
			p := afterBoard.Piece(sq)
			if p == nc.NoPiece {
				continue
			}
			if p.Color() == enemy && (p.Type() == nc.King || PieceValueCP(p.Type()) >= 300) {
				if beforeBoard.Piece(fromSq) != nc.NoPiece {
					return behindSlider, sq, true
				}
			}
			break
		}
	}
	return nc.NoSquare, nc.NoSquare, false
}

func detectSliderPinsAndSkewers(board *nc.Board, from nc.Square, moverColor nc.Color) []TacticalMotif {
	p := board.Piece(from)
	if p.Type() != nc.Bishop && p.Type() != nc.Rook && p.Type() != nc.Queen {
		return nil
	}
	enemy := moverColor.Other()
	sf, sr := int(from.File()), int(from.Rank())
	var results []TacticalMotif
	emittedPin := false
	emittedSkewer := false

	for _, d := range sliderDirs(p.Type()) {
		var first, second nc.Square
		firstFound := false
		secondFound := false
		for step := 1; step < 8; step++ {
			f, r := sf+d[0]*step, sr+d[1]*step
			if !onBoard(f, r) {
				break
			}
			sq := sqFromFR(f, r)
			occ := board.Piece(sq)
			if occ == nc.NoPiece {
				continue
			}
			if !firstFound {
				if occ.Color() != enemy {
					break
				}
				first = sq
				firstFound = true
			} else {
				if occ.Color() == enemy {
					second = sq
					secondFound = true
				}
				break
			}
		}
		if !secondFound {
			continue
		}

		frontPiece := board.Piece(first)
		backPiece := board.Piece(second)
		frontVal := PieceValueCP(frontPiece.Type())
		backVal := PieceValueCP(backPiece.Type())

		if frontPiece.Type() == nc.King && backVal >= 300 {
			if !emittedSkewer {
				results = append(results, TacticalMotif{
					Type:    MotifSkewer,
					LabelEN: "Royal Skewer",
					LabelUZ: "Shoh orqali chiziqli zarba (Skewer)",
					Squares: []string{from.String(), first.String(), second.String()},
				})
				emittedSkewer = true
			}
			continue
		}

		if backPiece.Type() == nc.King {
			if !emittedPin {
				results = append(results, TacticalMotif{
					Type:    MotifPin,
					LabelEN: "Absolute Pin",
					LabelUZ: "Mutlaq bog'lash (Svyazka)",
					Squares: []string{from.String(), first.String(), second.String()},
				})
				emittedPin = true
			}
			continue
		}

		if frontPiece.Type() != nc.Pawn && backVal > frontVal && backVal >= 500 && !sliderMatchesDirection(frontPiece.Type(), d) {
			if !emittedPin {
				results = append(results, TacticalMotif{
					Type:    MotifPin,
					LabelEN: "Pin",
					LabelUZ: "Bog'lash (Svyazka)",
					Squares: []string{from.String(), first.String(), second.String()},
				})
				emittedPin = true
			}
		} else if frontVal > backVal && backVal >= 300 && !sliderMatchesDirection(frontPiece.Type(), d) {
			if !emittedSkewer {
				results = append(results, TacticalMotif{
					Type:    MotifSkewer,
					LabelEN: "Skewer",
					LabelUZ: "Chiziqli zarba (Skewer)",
					Squares: []string{from.String(), first.String(), second.String()},
				})
				emittedSkewer = true
			}
		}
	}

	return results
}

func sliderMatchesDirection(pt nc.PieceType, d [2]int) bool {
	isDiag := d[0] != 0 && d[1] != 0
	if pt == nc.Queen {
		return true
	}
	if pt == nc.Bishop && isDiag {
		return true
	}
	if pt == nc.Rook && !isDiag {
		return true
	}
	return false
}

func findKingSquare(board *nc.Board, color nc.Color) nc.Square {
	target := nc.WhiteKing
	if color == nc.Black {
		target = nc.BlackKing
	}
	for sq := nc.A1; sq <= nc.H8; sq++ {
		if board.Piece(sq) == target {
			return sq
		}
	}
	return nc.NoSquare
}

func isSquareAttackedBy(board *nc.Board, target nc.Square, attacker nc.Color) bool {
	tf := int(target.File())
	tr := int(target.Rank())

	pawnDir := -1
	if attacker == nc.Black {
		pawnDir = 1
	}
	for _, df := range []int{-1, 1} {
		f, r := tf+df, tr+pawnDir
		if onBoard(f, r) {
			p := board.Piece(sqFromFR(f, r))
			if p.Color() == attacker && p.Type() == nc.Pawn {
				return true
			}
		}
	}

	for _, o := range knightSteps {
		f, r := tf+o[0], tr+o[1]
		if onBoard(f, r) {
			p := board.Piece(sqFromFR(f, r))
			if p.Color() == attacker && p.Type() == nc.Knight {
				return true
			}
		}
	}

	for _, d := range allSteps {
		f, r := tf+d[0], tr+d[1]
		if onBoard(f, r) {
			p := board.Piece(sqFromFR(f, r))
			if p.Color() == attacker && p.Type() == nc.King {
				return true
			}
		}
	}

	for _, d := range orthoSteps {
		for step := 1; step < 8; step++ {
			f, r := tf+d[0]*step, tr+d[1]*step
			if !onBoard(f, r) {
				break
			}
			p := board.Piece(sqFromFR(f, r))
			if p != nc.NoPiece {
				if p.Color() == attacker && (p.Type() == nc.Rook || p.Type() == nc.Queen) {
					return true
				}
				break
			}
		}
	}

	for _, d := range diagSteps {
		for step := 1; step < 8; step++ {
			f, r := tf+d[0]*step, tr+d[1]*step
			if !onBoard(f, r) {
				break
			}
			p := board.Piece(sqFromFR(f, r))
			if p != nc.NoPiece {
				if p.Color() == attacker && (p.Type() == nc.Bishop || p.Type() == nc.Queen) {
					return true
				}
				break
			}
		}
	}

	return false
}

func attackedEnemyPiecesFromSquare(board *nc.Board, from nc.Square, moverColor nc.Color) []nc.Square {
	p := board.Piece(from)
	if p == nc.NoPiece || p.Color() != moverColor {
		return nil
	}
	enemy := moverColor.Other()
	sf, sr := int(from.File()), int(from.Rank())
	targets := make([]nc.Square, 0, 4)

	switch p.Type() {
	case nc.Pawn:
		dir := 1
		if moverColor == nc.Black {
			dir = -1
		}
		for _, df := range []int{-1, 1} {
			f, r := sf+df, sr+dir
			if onBoard(f, r) {
				sq := sqFromFR(f, r)
				if board.Piece(sq).Color() == enemy {
					targets = append(targets, sq)
				}
			}
		}
	case nc.Knight:
		for _, o := range knightSteps {
			f, r := sf+o[0], sr+o[1]
			if onBoard(f, r) {
				sq := sqFromFR(f, r)
				if board.Piece(sq).Color() == enemy {
					targets = append(targets, sq)
				}
			}
		}
	case nc.King:
		for _, d := range allSteps {
			f, r := sf+d[0], sr+d[1]
			if onBoard(f, r) {
				sq := sqFromFR(f, r)
				if board.Piece(sq).Color() == enemy {
					targets = append(targets, sq)
				}
			}
		}
	case nc.Bishop, nc.Rook, nc.Queen:
		for _, d := range sliderDirs(p.Type()) {
			for step := 1; step < 8; step++ {
				f, r := sf+d[0]*step, sr+d[1]*step
				if !onBoard(f, r) {
					break
				}
				sq := sqFromFR(f, r)
				occ := board.Piece(sq)
				if occ != nc.NoPiece {
					if occ.Color() == enemy {
						targets = append(targets, sq)
					}
					break
				}
			}
		}
	}
	return targets
}

func isPassedPawn(board *nc.Board, sq nc.Square, color nc.Color) bool {
	enemy := color.Other()
	sf, sr := int(sq.File()), int(sq.Rank())
	dir := 1
	if color == nc.Black {
		dir = -1
	}
	for r := sr + dir; r >= 0 && r < 8; r += dir {
		for df := -1; df <= 1; df++ {
			f := sf + df
			if onBoard(f, r) {
				p := board.Piece(sqFromFR(f, r))
				if p.Type() == nc.Pawn && (p.Color() == enemy || (df == 0 && p.Color() == color)) {
					return false
				}
			}
		}
	}
	return true
}

func sliderDirs(pt nc.PieceType) [][2]int {
	switch pt {
	case nc.Bishop:
		return diagSteps
	case nc.Rook:
		return orthoSteps
	default:
		return allSteps
	}
}

func onBoard(file, rank int) bool {
	return file >= 0 && file < 8 && rank >= 0 && rank < 8
}

func sqFromFR(file, rank int) nc.Square {
	return nc.Square(rank*8 + file)
}

func pieceNameEN(pt nc.PieceType) string {
	switch pt {
	case nc.Pawn:
		return "Pawn"
	case nc.Knight:
		return "Knight"
	case nc.Bishop:
		return "Bishop"
	case nc.Rook:
		return "Rook"
	case nc.Queen:
		return "Queen"
	case nc.King:
		return "King"
	default:
		return "Piece"
	}
}

func pieceNameUZ(pt nc.PieceType) string {
	switch pt {
	case nc.Pawn:
		return "piyoda"
	case nc.Knight:
		return "ot"
	case nc.Bishop:
		return "fil"
	case nc.Rook:
		return "rux"
	case nc.Queen:
		return "farzin"
	case nc.King:
		return "shoh"
	default:
		return "dona"
	}
}
