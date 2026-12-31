package analysis

import (
	"fmt"
	"strings"

	nc "github.com/notnil/chess"

	"chessuz/backend/internal/chess"
	"chessuz/backend/internal/engine"
)

type moveContext struct {
	movedPiece      nc.PieceType
	fromSq          string
	toSq            string
	capturedPiece   nc.PieceType
	isCastle        bool
	isCheck         bool
	isPromotion     bool
	replyUCI        string
	replySAN        string
	replyCaptPiece  nc.PieceType
	replyTargetSq   string
	bestCaptPiece   nc.PieceType
	bestTargetSq    string
}

func inspectMoveContext(
	playedSAN string,
	beforeFEN string,
	afterFEN string,
	bestMoveUCI string,
	replyUCI string,
	replySAN string,
) moveContext {
	ctx := moveContext{
		replyUCI: replyUCI,
		replySAN: replySAN,
		isCheck:  strings.Contains(playedSAN, "+") || strings.Contains(playedSAN, "#"),
		isCastle: strings.HasPrefix(playedSAN, "O-O"),
	}

	if beforeFEN != "" {
		if beforeGame, _, err := chess.ParseFEN(beforeFEN); err == nil {
			pos := beforeGame.Position()
			board := pos.Board()
			if playedMV, decErr := decodeSANOrDiff(pos, playedSAN, afterFEN); decErr == nil && playedMV != nil {
				ctx.fromSq = playedMV.S1().String()
				ctx.toSq = playedMV.S2().String()
				ctx.movedPiece = board.Piece(playedMV.S1()).Type()
				ctx.capturedPiece = board.Piece(playedMV.S2()).Type()
				if playedMV.Promo() != nc.NoPieceType {
					ctx.isPromotion = true
				}
			}
			if bestMoveUCI != "" {
				if bestMV, bErr := (nc.UCINotation{}).Decode(pos, strings.ToLower(bestMoveUCI)); bErr == nil {
					ctx.bestCaptPiece = board.Piece(bestMV.S2()).Type()
					ctx.bestTargetSq = bestMV.S2().String()
				}
			}
		}
	}

	if afterFEN != "" && replyUCI != "" {
		if afterGame, _, err := chess.ParseFEN(afterFEN); err == nil {
			pos := afterGame.Position()
			board := pos.Board()
			if repMV, rErr := (nc.UCINotation{}).Decode(pos, strings.ToLower(replyUCI)); rErr == nil {
				ctx.replyCaptPiece = board.Piece(repMV.S2()).Type()
				ctx.replyTargetSq = repMV.S2().String()
			}
		}
	}

	return ctx
}

func decodeSANOrDiff(pos *nc.Position, san string, afterFEN string) (*nc.Move, error) {
	if mv, err := (nc.AlgebraicNotation{}).Decode(pos, san); err == nil {
		return mv, nil
	}
	if afterFEN != "" {
		targetBoard := strings.Fields(afterFEN)
		if len(targetBoard) > 0 {
			for _, candidate := range pos.ValidMoves() {
				nextPos := pos.Update(candidate)
				parts := strings.Fields(nextPos.String())
				if len(parts) > 0 && parts[0] == targetBoard[0] {
					mvCopy := candidate
					return mvCopy, nil
				}
			}
		}
	}
	return nil, fmt.Errorf("move not resolved")
}

func buildRichSummary(
	playedSAN string,
	moverSide string,
	cls MoveClassification,
	beforeFrame engine.SearchFrame,
	afterFrame engine.SearchFrame,
	motifs []chess.TacticalMotif,
) (string, string) {
	replyUCI := ""
	replySAN := ""
	if len(afterFrame.Lines) > 0 {
		if len(afterFrame.Lines[0].PVUCI) > 0 {
			replyUCI = afterFrame.Lines[0].PVUCI[0]
		}
		if len(afterFrame.Lines[0].PVSAN) > 0 {
			replySAN = afterFrame.Lines[0].PVSAN[0]
		}
	}

	mc := inspectMoveContext(playedSAN, beforeFrame.FEN, afterFrame.FEN, cls.BestMoveUCI, replyUCI, replySAN)

	switch cls.Category {
	case CategoryBook:
		if mc.isCastle {
			return "Classic opening move — castling tucks your king safely away and brings the rook into action.",
				"Klassik ochilish yurishi — rokirovka bilan shohingizni xavfsiz joyga olib, ruxni o'yinga qo'shdingiz."
		}
		if mc.movedPiece != nc.NoPieceType && mc.movedPiece != nc.Pawn && mc.toSq != "" {
			return fmt.Sprintf("Well-known opening idea — bringing your %s to %s develops smoothly.", pieceNameEN(mc.movedPiece), mc.toSq),
				fmt.Sprintf("Sinalgan ochilish yurishi — %s donangizni %s katagiga chiqarib, pozitsiyani yaxshi rivojlantirdingiz.", pieceNameUZ(mc.movedPiece), mc.toSq)
		}
		return "Well-known opening move that fights for the center and develops smoothly.",
			"Sinalgan ochilish yurishi — markaz uchun kurashib, donalarni to'g'ri o'yinga olib chiqadi."

	case CategoryForced:
		return "This was your only legal move on the board, so you played the right response.",
			"Bu vaziyatda boshqa ruxsat etilgan yurish yo'q edi — yagona to'g'ri javob."

	case CategoryBrilliant:
		return "A fearless, creative sacrifice! Even giving up material here leads to a winning attack.",
			"Jasur va chiroyli taktik qurbonlik! Donalar hisobida tavakkal qilib, raqibni qiyin ahvolga solib qo'ydingiz."

	case CategoryGreat:
		if mc.capturedPiece != nc.NoPieceType {
			return fmt.Sprintf("Sharp find! Taking the %s on %s was the only move that keeps your advantage.", pieceNameEN(mc.capturedPiece), mc.toSq),
				fmt.Sprintf("Zo'r topilma! %s katagidagi %s donasini urib olish ustunlikni saqlaydigan yagona yurish edi.", mc.toSq, pieceNameUZ(mc.capturedPiece))
		}
		return "Nice catch! This was the only strong move that holds your position together.",
			"Qoyil! Aynan shu yagona kuchli yurish pozitsiyangizni ishonchli saqlab qoldi."

	case CategoryBest, CategoryExcellent:
		if cls.WinPercentAfter < 25.0 {
			return "Best defensive try in a difficult position — you keep fighting.",
				"Qiyin vaziyatda eng munosib qarshilik yurishini topdingiz."
		}
		if mc.isCastle {
			return "Great timing to castle — your king is safe now and your rook joins the fight.",
				"Ayni vaqtida rokirovka! Shohingiz xavfsiz joyga o'tdi va ruxingiz o'yinga qo'shildi."
		}
		if mc.isPromotion {
			return "Excellent! Promoting your pawn gives you huge firepower on the board.",
				"Ajoyib! Piyodangizni kuchli donaga aylantirib, katta ustunlikka chiqdingiz."
		}
		if hasMotif(motifs, chess.MotifFork) {
			return "Strong double attack! You threaten two targets at once and force your opponent to lose material.",
				"Kuchli zarba — ikki nishonga bir vaqtda hujum qilib, raqibni og'ir ahvolga soldingiz!"
		}
		if mc.capturedPiece != nc.NoPieceType && mc.toSq != "" {
			return fmt.Sprintf("Well spotted! Winning the %s on %s strengthens your position.", pieceNameEN(mc.capturedPiece), mc.toSq),
				fmt.Sprintf("Barakalla! %s katagidagi %s donasini olib, ustunligingizni oshirdingiz.", mc.toSq, pieceNameUZ(mc.capturedPiece))
		}
		if mc.isCheck {
			return "Active check! You keep the initiative and put immediate pressure on the enemy king.",
				"Faol shoh! Tashabbusni qo'lda ushlab, raqib shohiga bosim o'tkazdingiz."
		}
		if mc.movedPiece != nc.NoPieceType && mc.movedPiece != nc.Pawn && mc.toSq != "" {
			return fmt.Sprintf("Well played! Placing your %s on %s keeps maximum pressure.", pieceNameEN(mc.movedPiece), mc.toSq),
				fmt.Sprintf("Barakalla! %s donangizni %s katagiga qo'yib, eng to'g'ri bosimni yaratdingiz.", pieceNameUZ(mc.movedPiece), mc.toSq)
		}
		return "Well played! You found one of the strongest ideas in this position.",
			"Barakalla! Bu holatdagi eng kuchli va to'g'ri yurishlardan birini topdingiz."

	case CategoryGood:
		if cls.BestMoveSAN != "" && cls.BestMoveSAN != playedSAN {
			return fmt.Sprintf("A solid move, though %s would have put even more pressure on your opponent.", cls.BestMoveSAN),
				fmt.Sprintf("Ishonchli yurish, lekin %s yurishi raqibga yanada kuchliroq bosim qilgan bo'lardi.", cls.BestMoveSAN)
		}
		return "Solid and safe choice that keeps your position healthy.",
			"Ishonchli va xavfsiz yurish — pozitsiyangizni tartibli saqlab turadi."

	default:
		return buildMistakeCoaching(playedSAN, moverSide, cls, beforeFrame, afterFrame, mc)
	}
}

func buildMistakeCoaching(
	playedSAN string,
	moverSide string,
	cls MoveClassification,
	beforeFrame engine.SearchFrame,
	afterFrame engine.SearchFrame,
	mc moveContext,
) (string, string) {
	if len(afterFrame.Lines) > 0 && afterFrame.Lines[0].Score.Kind == engine.ScoreMate {
		v := afterFrame.Lines[0].Score.Value
		oppHasMate := (moverSide == "w" && v < 0) || (moverSide == "b" && v > 0)
		if oppHasMate && v != 0 {
			steps := absInt(v)
			if mc.replySAN != "" {
				return fmt.Sprintf("Watch out! This walks into a forced checkmate in %d starting with %s.", steps, mc.replySAN),
					fmt.Sprintf("Diqqat! Bu yurish shohingizni %d yurishda mot xavfi ostiga qo'ydi — raqib %s bilan hal qiluvchi hujumni boshlaydi.", steps, mc.replySAN)
			}
			return fmt.Sprintf("Watch out! This allows your opponent a forced checkmate in %d moves.", steps),
				fmt.Sprintf("Diqqat! Bu yurish raqibga %d yurishda mot qilish imkonini berib qo'ydi.", steps)
		}
	}

	if len(beforeFrame.Lines) > 0 && beforeFrame.Lines[0].Score.Kind == engine.ScoreMate {
		v := beforeFrame.Lines[0].Score.Value
		hadMate := (moverSide == "w" && v > 0) || (moverSide == "b" && v < 0)
		if hadMate && cls.BestMoveSAN != "" && v != 0 {
			steps := absInt(v)
			return fmt.Sprintf("You missed a forced checkmate in %d! Playing %s would have finished the game.", steps, cls.BestMoveSAN),
				fmt.Sprintf("Afsus! Bu yerda %s yurishi bilan %d yurishda mot qilish imkoniyati bor edi.", cls.BestMoveSAN, steps)
		}
	}

	if mc.replyCaptPiece != nc.NoPieceType && mc.replySAN != "" && mc.replyTargetSq != "" {
		movedSelfIntoCapture := mc.toSq != "" && mc.replyTargetSq == mc.toSq
		if movedSelfIntoCapture {
			if cls.BestMoveSAN != "" && cls.BestMoveSAN != playedSAN {
				return fmt.Sprintf("Your %s on %s is left unprotected — your opponent wins it with %s! %s was much safer.", pieceNameEN(mc.replyCaptPiece), mc.replyTargetSq, mc.replySAN, cls.BestMoveSAN),
					fmt.Sprintf("Bu yurishda %s (%s) himoyasiz qoldi — raqib %s bilan uni urib oladi! O'rniga %s ancha xavfsizroq edi.", piecePossessiveUZ(mc.replyCaptPiece), mc.replyTargetSq, mc.replySAN, cls.BestMoveSAN)
			}
			return fmt.Sprintf("Your %s on %s is left unprotected — your opponent wins it with %s!", pieceNameEN(mc.replyCaptPiece), mc.replyTargetSq, mc.replySAN),
				fmt.Sprintf("Bu yurishda %s (%s) himoyasiz qoldi — raqib %s bilan uni urib oladi!", piecePossessiveUZ(mc.replyCaptPiece), mc.replyTargetSq, mc.replySAN)
		}
		if cls.BestMoveSAN != "" && cls.BestMoveSAN != playedSAN {
			return fmt.Sprintf("This leaves your %s on %s vulnerable to %s. Playing %s instead kept everything protected.", pieceNameEN(mc.replyCaptPiece), mc.replyTargetSq, mc.replySAN, cls.BestMoveSAN),
				fmt.Sprintf("Bu yurishdan keyin %s katagidagi %s himoyasiz qoldi — raqib %s bilan uni yutib oladi. O'rniga %s o'ynash kerak edi.", mc.replyTargetSq, piecePossessiveUZ(mc.replyCaptPiece), mc.replySAN, cls.BestMoveSAN)
		}
		return fmt.Sprintf("This leaves your %s on %s vulnerable to %s.", pieceNameEN(mc.replyCaptPiece), mc.replyTargetSq, mc.replySAN),
			fmt.Sprintf("Bu yurishdan keyin %s katagidagi %s himoyasiz qoldi — raqib %s bilan uni yutib oladi.", mc.replyTargetSq, piecePossessiveUZ(mc.replyCaptPiece), mc.replySAN)
	}

	if mc.bestCaptPiece != nc.NoPieceType && cls.BestMoveSAN != "" && cls.BestMoveSAN != playedSAN && mc.bestTargetSq != "" {
		return fmt.Sprintf("You missed a strong capture! %s won the opponent's %s on %s and took control.", cls.BestMoveSAN, pieceNameEN(mc.bestCaptPiece), mc.bestTargetSq),
			fmt.Sprintf("Ajoyib imkoniyat qo'ldan chiqdi! %s yurishi bilan raqibning %s katagidagi %s donasini urib olish mumkin edi.", cls.BestMoveSAN, mc.bestTargetSq, pieceNameUZ(mc.bestCaptPiece))
	}

	if cls.Category == CategoryInaccuracy {
		if cls.BestMoveSAN != "" && cls.BestMoveSAN != playedSAN {
			return fmt.Sprintf("Slightly imprecise — %s was cleaner and kept tighter control of the board.", cls.BestMoveSAN),
				fmt.Sprintf("Biroz noaniq chiqdi — bu yerda %s yurishi doskani yanada ishonchli nazorat qilardi.", cls.BestMoveSAN)
		}
		return "Slightly imprecise — there was a more active way to place your pieces.",
			"Biroz noaniq chiqdi — donalarni faolroq joylashtirish imkoni bor edi."
	}

	if cls.BestMoveSAN != "" && cls.BestMoveSAN != playedSAN {
		if mc.replySAN != "" {
			return fmt.Sprintf("This lets your opponent strike back with %s. Playing %s instead would have kept you much safer.", mc.replySAN, cls.BestMoveSAN),
				fmt.Sprintf("Bu yurish raqibga %s bilan kuchli qarshi hujum imkonini berdi. O'rniga %s o'ynaganingizda vaziyat ancha yaxshi qolardi.", mc.replySAN, cls.BestMoveSAN)
		}
		return fmt.Sprintf("This gives your opponent a big opening. Playing %s instead kept your position strong.", cls.BestMoveSAN),
			fmt.Sprintf("Bu yurish raqibga katta ustunlik berib yubordi. O'rniga %s o'ynaganingizda pozitsiyangiz kuchli qolardi.", cls.BestMoveSAN)
	}

	return "A costly slip that lets your opponent take control of the game.",
		"Jiddiy xato — o'yin nazorati raqib tomoniga o'tib ketdi."
}

func pieceNameEN(pt nc.PieceType) string {
	switch pt {
	case nc.Pawn:
		return "pawn"
	case nc.Knight:
		return "knight"
	case nc.Bishop:
		return "bishop"
	case nc.Rook:
		return "rook"
	case nc.Queen:
		return "queen"
	case nc.King:
		return "king"
	default:
		return "piece"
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

func piecePossessiveUZ(pt nc.PieceType) string {
	switch pt {
	case nc.Pawn:
		return "piyodangiz"
	case nc.Knight:
		return "otingiz"
	case nc.Bishop:
		return "filingiz"
	case nc.Rook:
		return "ruxingiz"
	case nc.Queen:
		return "farziningiz"
	case nc.King:
		return "shohingiz"
	default:
		return "donangiz"
	}
}
