package analysis

import (
	"fmt"
	"math"
	"strings"

	"chessuz/backend/internal/chess"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/tablebase"
)

type MoveCategory string

const (
	CategoryBook       MoveCategory = "book"
	CategoryForced     MoveCategory = "forced"
	CategoryBrilliant  MoveCategory = "brilliant"
	CategoryGreat      MoveCategory = "great"
	CategoryBest       MoveCategory = "best"
	CategoryExcellent  MoveCategory = "excellent"
	CategoryGood       MoveCategory = "good"
	CategoryInaccuracy MoveCategory = "inaccuracy"
	CategoryMistake    MoveCategory = "mistake"
	CategoryBlunder    MoveCategory = "blunder"
)

type MoveClassification struct {
	Category         MoveCategory `json:"category"`
	Symbol           string       `json:"symbol"`
	WinPercentBefore float64      `json:"winPercentBefore"`
	WinPercentAfter  float64      `json:"winPercentAfter"`
	WinPercentLoss   float64      `json:"winPercentLoss"`
	EvalDeltaCP      int          `json:"evalDeltaCp"`
	CentipawnLoss    int          `json:"centipawnLoss"`
	MoveAccuracy     float64      `json:"moveAccuracy"`
	BestMoveUCI      string       `json:"bestMoveUci,omitempty"`
	BestMoveSAN      string       `json:"bestMoveSan,omitempty"`
}

type Explanation struct {
	HeadlineEN string   `json:"headlineEn"`
	HeadlineUZ string   `json:"headlineUz"`
	SummaryEN  string   `json:"summaryEn"`
	SummaryUZ  string   `json:"summaryUz"`
	PointsEN   []string `json:"pointsEn"`
	PointsUZ   []string `json:"pointsUz"`
}

func ScoreToWhiteWinPercent(score engine.Score, wdl *engine.WDL, outcome chess.TerminalOutcome, winner string) float64 {
	if outcome == chess.OutcomeCheckmate {
		if winner == "w" {
			return 100.0
		}
		if winner == "b" {
			return 0.0
		}
	}
	if outcome == chess.OutcomeStalemate || outcome == chess.OutcomeDraw {
		return 50.0
	}
	if wdl != nil && (wdl.WhiteWin+wdl.Draw+wdl.BlackWin) > 0 {
		total := float64(wdl.WhiteWin + wdl.Draw + wdl.BlackWin)
		return ((float64(wdl.WhiteWin) + 0.5*float64(wdl.Draw)) / total) * 100.0
	}
	if score.Kind == engine.ScoreMate {
		if score.Value > 0 {
			return 100.0
		}
		if score.Value < 0 {
			return 0.0
		}
		return 50.0
	}
	clamped := math.Max(-1500, math.Min(1500, float64(score.Value)))
	winProb := 50.0 + 50.0*(2.0/(1.0+math.Exp(-0.00368208*clamped))-1.0)
	return clampFloat(winProb, 0.0, 100.0)
}

func EffectiveCP(score engine.Score, outcome chess.TerminalOutcome, winner string) int {
	if outcome == chess.OutcomeCheckmate {
		if winner == "w" {
			return 10000
		}
		if winner == "b" {
			return -10000
		}
	}
	if outcome == chess.OutcomeStalemate || outcome == chess.OutcomeDraw {
		return 0
	}
	if score.Kind == engine.ScoreMate {
		if score.Value > 0 {
			return 10000 - score.Value*10
		}
		if score.Value < 0 {
			return -10000 - score.Value*10
		}
		return 0
	}
	return score.Value
}

func ComputeMoveAccuracy(winPercentLoss float64) float64 {
	if winPercentLoss <= 0 {
		return 100.0
	}
	raw := 103.1668*math.Exp(-0.04354*winPercentLoss) - 3.1669
	return math.Round(clampFloat(raw, 0.0, 100.0)*10.0) / 10.0
}

func ClassifyMove(
	moverSide string,
	playedUCI string,
	legalMoveCountBefore int,
	beforeFrame engine.SearchFrame,
	afterFrame engine.SearchFrame,
	afterOutcome chess.TerminalOutcome,
	afterWinner string,
	motifs []chess.TacticalMotif,
	isBook bool,
) MoveClassification {
	beforeScore := engine.Score{Kind: engine.ScoreCP, Value: 0}
	var beforeWDL *engine.WDL
	bestUCI := ""
	bestSAN := ""
	secondBestGap := 0.0
	hasSecondLine := false

	if len(beforeFrame.Lines) > 0 {
		beforeScore = beforeFrame.Lines[0].Score
		beforeWDL = beforeFrame.Lines[0].WDL
		if len(beforeFrame.Lines[0].PVUCI) > 0 {
			bestUCI = beforeFrame.Lines[0].PVUCI[0]
		}
		if len(beforeFrame.Lines[0].PVSAN) > 0 {
			bestSAN = beforeFrame.Lines[0].PVSAN[0]
		}
		if len(beforeFrame.Lines) > 1 {
			hasSecondLine = true
			w1 := sideWinPercent(moverSide, beforeFrame.Lines[0].Score, beforeFrame.Lines[0].WDL, chess.OutcomeOngoing, "")
			w2 := sideWinPercent(moverSide, beforeFrame.Lines[1].Score, beforeFrame.Lines[1].WDL, chess.OutcomeOngoing, "")
			secondBestGap = w1 - w2
		}
	}

	afterScore := beforeScore
	var afterWDL *engine.WDL
	if len(afterFrame.Lines) > 0 {
		afterScore = afterFrame.Lines[0].Score
		afterWDL = afterFrame.Lines[0].WDL
	}

	winBefore := sideWinPercent(moverSide, beforeScore, beforeWDL, chess.OutcomeOngoing, "")
	winAfter := sideWinPercent(moverSide, afterScore, afterWDL, afterOutcome, afterWinner)
	loss := math.Max(0, winBefore-winAfter)

	beforeCP := EffectiveCP(beforeScore, chess.OutcomeOngoing, "")
	afterCP := EffectiveCP(afterScore, afterOutcome, afterWinner)
	deltaCP := afterCP - beforeCP
	if moverSide == "b" {
		deltaCP = -deltaCP
	}

	isTopMove := bestUCI != "" && strings.EqualFold(playedUCI, bestUCI)
	if isTopMove {
		loss = 0
		if deltaCP < 0 {
			deltaCP = 0
		}
	}

	cpLoss := 0
	if deltaCP < 0 {
		cpLoss = -deltaCP
		if cpLoss > 1000 {
			cpLoss = 1000
		}
	}

	if isBook {
		return MoveClassification{
			Category:         CategoryBook,
			Symbol:           "book",
			WinPercentBefore: round1(winBefore),
			WinPercentAfter:  round1(winAfter),
			WinPercentLoss:   0,
			EvalDeltaCP:      deltaCP,
			CentipawnLoss:    0,
			MoveAccuracy:     100.0,
			BestMoveUCI:      bestUCI,
			BestMoveSAN:      bestSAN,
		}
	}

	if legalMoveCountBefore == 1 {
		return MoveClassification{
			Category:         CategoryForced,
			Symbol:           "",
			WinPercentBefore: round1(winBefore),
			WinPercentAfter:  round1(winAfter),
			WinPercentLoss:   0,
			EvalDeltaCP:      0,
			CentipawnLoss:    0,
			MoveAccuracy:     100.0,
			BestMoveUCI:      bestUCI,
			BestMoveSAN:      bestSAN,
		}
	}

	if afterOutcome == chess.OutcomeCheckmate && afterWinner == moverSide {
		return MoveClassification{
			Category:         CategoryBest,
			Symbol:           "#",
			WinPercentBefore: round1(winBefore),
			WinPercentAfter:  100.0,
			WinPercentLoss:   0,
			EvalDeltaCP:      deltaCP,
			CentipawnLoss:    0,
			MoveAccuracy:     100.0,
			BestMoveUCI:      bestUCI,
			BestMoveSAN:      bestSAN,
		}
	}

	hasSacrifice := hasMotif(motifs, chess.MotifSacrifice)
	meaningfulGap := !hasSecondLine || secondBestGap >= 8.0

	effectiveLoss := loss
	if !isTopMove {
		if hasSacrifice && winAfter < 35.0 && cpLoss >= 50 && effectiveLoss < 30.0 {
			effectiveLoss = 30.0
		} else if cpLoss >= 250 && effectiveLoss < 28.0 {
			effectiveLoss = 28.0
		} else if cpLoss >= 140 && effectiveLoss < 18.0 {
			effectiveLoss = 18.0
		} else if cpLoss >= 80 && effectiveLoss < 10.5 {
			effectiveLoss = 10.5
		}
	}

	category := CategoryGood
	symbol := ""

	switch {
	case (isTopMove || (effectiveLoss <= 1.5 && cpLoss <= 25)) && hasSacrifice && winBefore < 92.0 && winAfter >= 45.0 && meaningfulGap:
		category = CategoryBrilliant
		symbol = "!!"
	case (isTopMove || (effectiveLoss <= 1.5 && cpLoss <= 25)) && hasSecondLine && secondBestGap >= 15.0 && winAfter >= 30.0:
		category = CategoryGreat
		symbol = "!"
	case isTopMove || (effectiveLoss <= 2.0 && cpLoss <= 25):
		category = CategoryBest
		symbol = "★"
	case effectiveLoss <= 5.0 && cpLoss < 80:
		category = CategoryExcellent
		symbol = ""
	case effectiveLoss <= 9.5 && cpLoss < 100:
		category = CategoryGood
		symbol = ""
	case effectiveLoss <= 16.5 && cpLoss < 140:
		category = CategoryInaccuracy
		symbol = "?!"
	case effectiveLoss <= 26.5 && cpLoss < 250:
		category = CategoryMistake
		symbol = "?"
	default:
		category = CategoryBlunder
		symbol = "??"
	}

	moverHadForcedMate := beforeScore.Kind == engine.ScoreMate &&
		((moverSide == "w" && beforeScore.Value > 0) || (moverSide == "b" && beforeScore.Value < 0))
	moverStillHasForcedMate := afterScore.Kind == engine.ScoreMate &&
		((moverSide == "w" && afterScore.Value > 0) || (moverSide == "b" && afterScore.Value < 0))
	walkedIntoForcedMate := afterScore.Kind == engine.ScoreMate &&
		((moverSide == "w" && afterScore.Value < 0) || (moverSide == "b" && afterScore.Value > 0))
	wasAlreadyGettingMated := beforeScore.Kind == engine.ScoreMate &&
		((moverSide == "w" && beforeScore.Value < 0) || (moverSide == "b" && beforeScore.Value > 0))

	if moverHadForcedMate && !moverStillHasForcedMate && afterOutcome != chess.OutcomeCheckmate {
		sideAfterCP := afterCP
		if moverSide == "b" {
			sideAfterCP = -afterCP
		}
		if sideAfterCP < 300 {
			category = CategoryBlunder
			symbol = "??"
		} else if sideAfterCP < 700 {
			category = CategoryMistake
			symbol = "?"
		} else if category == CategoryBest || category == CategoryExcellent || category == CategoryGood {
			category = CategoryInaccuracy
			symbol = "?!"
		}
	}

	if walkedIntoForcedMate && !wasAlreadyGettingMated {
		category = CategoryBlunder
		symbol = "??"
	}

	return MoveClassification{
		Category:         category,
		Symbol:           symbol,
		WinPercentBefore: round1(winBefore),
		WinPercentAfter:  round1(winAfter),
		WinPercentLoss:   round1(effectiveLoss),
		EvalDeltaCP:      deltaCP,
		CentipawnLoss:    cpLoss,
		MoveAccuracy:     ComputeMoveAccuracy(effectiveLoss),
		BestMoveUCI:      bestUCI,
		BestMoveSAN:      bestSAN,
	}
}

func FilterMotifsForCategory(cat MoveCategory, motifs []chess.TacticalMotif) []chess.TacticalMotif {
	if cat != CategoryBlunder && cat != CategoryMistake && cat != CategoryInaccuracy {
		return motifs
	}
	filtered := make([]chess.TacticalMotif, 0, len(motifs))
	for _, m := range motifs {
		if m.Type == chess.MotifSacrifice || m.Type == chess.MotifFork || m.Type == chess.MotifDiscoveredAtk {
			continue
		}
		filtered = append(filtered, m)
	}
	return filtered
}

func BuildMoveExplanation(
	playedSAN string,
	moverSide string,
	cls MoveClassification,
	beforeFrame engine.SearchFrame,
	afterFrame engine.SearchFrame,
	afterOutcome chess.TerminalOutcome,
	motifs []chess.TacticalMotif,
	tb *tablebase.Result,
) Explanation {
	if afterOutcome == chess.OutcomeCheckmate {
		return Explanation{
			HeadlineEN: fmt.Sprintf("Checkmate with %s!", playedSAN),
			HeadlineUZ: fmt.Sprintf("Ajoyib mot — %s!", playedSAN),
			SummaryEN:  "A clean checkmate that finishes the game right away.",
			SummaryUZ:  "Chiroyli mot bilan o'yin shu zahoti yakunlandi.",
			PointsEN:   []string{"Checkmate"},
			PointsUZ:   []string{"Mot"},
		}
	}

	cleanMotifs := FilterMotifsForCategory(cls.Category, motifs)
	pointsEN := make([]string, 0, 5)
	pointsUZ := make([]string, 0, 5)

	headEN, headUZ := categoryHeadline(cls.Category, playedSAN)
	summaryEN, summaryUZ := buildRichSummary(playedSAN, moverSide, cls, beforeFrame, afterFrame, cleanMotifs)

	for _, m := range cleanMotifs {
		pointsEN = append(pointsEN, m.LabelEN)
		pointsUZ = append(pointsUZ, m.LabelUZ)
	}

	if cls.BestMoveSAN != "" && cls.BestMoveSAN != playedSAN &&
		(cls.Category == CategoryInaccuracy || cls.Category == CategoryMistake || cls.Category == CategoryBlunder) {
		pointsEN = append(pointsEN, fmt.Sprintf("Better option here: %s", cls.BestMoveSAN))
		pointsUZ = append(pointsUZ, fmt.Sprintf("Bu yerda %s yurishi ancha yaxshiroq edi", cls.BestMoveSAN))
	}

	if len(afterFrame.Lines) > 0 && len(afterFrame.Lines[0].PVSAN) > 0 {
		refutation := joinPrefix(afterFrame.Lines[0].PVSAN, 4)
		if cls.Category == CategoryBlunder || cls.Category == CategoryMistake {
			pointsEN = append(pointsEN, fmt.Sprintf("Opponent can punish with: %s", refutation))
			pointsUZ = append(pointsUZ, fmt.Sprintf("Raqibning eng xavfli javobi: %s", refutation))
		} else {
			pointsEN = append(pointsEN, fmt.Sprintf("Likely continuation: %s", refutation))
			pointsUZ = append(pointsUZ, fmt.Sprintf("O'yinning mantiqiy davomi: %s", refutation))
		}
	}

	if tb != nil && tb.Available {
		pointsEN = append(pointsEN, fmt.Sprintf("Endgame outcome: %s", formatTBVerdictEN(tb.WhiteCategory)))
		pointsUZ = append(pointsUZ, fmt.Sprintf("Yakuniy natija: %s", formatTBVerdictUZ(tb.WhiteCategory)))
	}

	return Explanation{
		HeadlineEN: headEN,
		HeadlineUZ: headUZ,
		SummaryEN:  summaryEN,
		SummaryUZ:  summaryUZ,
		PointsEN:   pointsEN,
		PointsUZ:   pointsUZ,
	}
}

func BuildPositionExplanation(
	pos chess.PositionInfo,
	frame engine.SearchFrame,
	opening *chess.OpeningMatch,
	motifs []chess.TacticalMotif,
	tb *tablebase.Result,
) Explanation {
	pointsEN := make([]string, 0, 5)
	pointsUZ := make([]string, 0, 5)

	if pos.Outcome == chess.OutcomeCheckmate {
		winnerEN := "Black"
		winnerUZ := "Qoralar"
		if pos.Winner == "w" {
			winnerEN = "White"
			winnerUZ = "Oqlar"
		}
		return Explanation{
			HeadlineEN: fmt.Sprintf("Checkmate — %s wins", winnerEN),
			HeadlineUZ: fmt.Sprintf("Mot — %s g'alaba qozondi", winnerUZ),
			SummaryEN:  "The game has ended in checkmate.",
			SummaryUZ:  "Partiya mot bilan yakunlandi.",
		}
	}
	if pos.Outcome == chess.OutcomeStalemate || pos.Outcome == chess.OutcomeDraw {
		return Explanation{
			HeadlineEN: "Drawn Position",
			HeadlineUZ: "Durang pozitsiya",
			SummaryEN:  "The position is a confirmed draw under FIDE rules.",
			SummaryUZ:  "Pozitsiya FIDE qoidalari bo'yicha durang bilan yakunlandi.",
		}
	}

	if len(frame.Lines) == 0 {
		return Explanation{
			HeadlineEN: "Looking at the position",
			HeadlineUZ: "Vaziyat ko'rib chiqilmoqda",
			SummaryEN:  "Checking the strongest ideas on the board.",
			SummaryUZ:  "Doskadagi eng foydali g'oyalar tekshirilmoqda.",
		}
	}

	top := frame.Lines[0]
	bestSAN := ""
	if len(top.PVSAN) > 0 {
		bestSAN = top.PVSAN[0]
	}

	headEN, headUZ := describeBalance(top.Score)
	if tb != nil && tb.Available {
		headEN, headUZ = describeTBHeadline(tb.WhiteCategory)
	}

	summaryEN, summaryUZ := buildFriendlyPositionSummary(top.Score, bestSAN)

	if tb != nil && tb.Available && tb.WhiteCategory == "draw" {
		summaryEN = fmt.Sprintf("With accurate play this endgame is a draw. Try %s to keep control.", bestSAN)
		summaryUZ = fmt.Sprintf("To'g'ri o'ynalsa, bu yakuniy holat durang bilan tugaydi. Eng qulay yurish — %s.", bestSAN)
	} else if top.Score.Kind == engine.ScoreMate && top.Score.Value != 0 {
		steps := absInt(top.Score.Value)
		if top.Score.Value > 0 {
			summaryEN = fmt.Sprintf("White can force checkmate in %d moves — start with %s.", steps, bestSAN)
			summaryUZ = fmt.Sprintf("Oqlar %s yurishi bilan %d yurishda chiroyli mot qila oladi.", bestSAN, steps)
		} else {
			summaryEN = fmt.Sprintf("Black can force checkmate in %d moves — start with %s.", steps, bestSAN)
			summaryUZ = fmt.Sprintf("Qoralar %s yurishi bilan %d yurishda chiroyli mot qila oladi.", bestSAN, steps)
		}
	}

	if opening != nil {
		pointsEN = append(pointsEN, fmt.Sprintf("Opening: %s", opening.Name))
		pointsUZ = append(pointsUZ, fmt.Sprintf("Ochilish: %s", opening.NameUZ))
	}

	if pos.ClaimableDraw {
		pointsEN = append(pointsEN, "Either side can claim a draw here.")
		pointsUZ = append(pointsUZ, "Bu holatda qoida bo'yicha durang e'lon qilish mumkin.")
	}

	if len(frame.Lines) > 1 && len(frame.Lines[1].PVSAN) > 0 {
		gap := math.Abs(
			ScoreToWhiteWinPercent(top.Score, top.WDL, chess.OutcomeOngoing, "") -
				ScoreToWhiteWinPercent(frame.Lines[1].Score, frame.Lines[1].WDL, chess.OutcomeOngoing, ""),
		)
		if gap >= 12.0 {
			pointsEN = append(pointsEN, fmt.Sprintf("%s is the key move here — other choices like %s make things much harder.", bestSAN, frame.Lines[1].PVSAN[0]))
			pointsUZ = append(pointsUZ, fmt.Sprintf("Hozir %s juda muhim yagona yurish — %s kabi boshqa yurishlar vaziyatni qiyinlashtiradi.", bestSAN, frame.Lines[1].PVSAN[0]))
		}
	}

	for _, m := range motifs {
		pointsEN = append(pointsEN, m.LabelEN)
		pointsUZ = append(pointsUZ, m.LabelUZ)
	}

	if tb != nil && tb.Available {
		pointsEN = append(pointsEN, fmt.Sprintf("Endgame outcome: %s", formatTBVerdictEN(tb.WhiteCategory)))
		pointsUZ = append(pointsUZ, fmt.Sprintf("Yakuniy natija: %s", formatTBVerdictUZ(tb.WhiteCategory)))
	}

	return Explanation{
		HeadlineEN: headEN,
		HeadlineUZ: headUZ,
		SummaryEN:  summaryEN,
		SummaryUZ:  summaryUZ,
		PointsEN:   pointsEN,
		PointsUZ:   pointsUZ,
	}
}

func FormatScore(score engine.Score) string {
	if score.Kind == engine.ScoreMate {
		if score.Value == 0 {
			return "#"
		}
		if score.Value > 0 {
			return fmt.Sprintf("+M%d", score.Value)
		}
		return fmt.Sprintf("-M%d", absInt(score.Value))
	}
	pawns := float64(score.Value) / 100.0
	if pawns > 0 {
		return fmt.Sprintf("+%.2f", pawns)
	}
	return fmt.Sprintf("%.2f", pawns)
}

func sideWinPercent(side string, score engine.Score, wdl *engine.WDL, outcome chess.TerminalOutcome, winner string) float64 {
	whitePct := ScoreToWhiteWinPercent(score, wdl, outcome, winner)
	if side == "b" {
		return 100.0 - whitePct
	}
	return whitePct
}

func buildFriendlyPositionSummary(score engine.Score, bestSAN string) (string, string) {
	if bestSAN == "" {
		return "The position is active and full of possibilities.",
			"Doskada qiziqarli kurash davom etmoqda."
	}
	v := score.Value
	switch {
	case v >= 250:
		return fmt.Sprintf("White is in full control here. Playing %s keeps the winning attack going.", bestSAN),
			fmt.Sprintf("Oqlar o'yinni to'liq nazorat qilmoqda. %s yurishi ustunlikni yanada mustahkamlaydi.", bestSAN)
	case v >= 90:
		return fmt.Sprintf("White has a clear edge. %s is the strongest way to keep up the pressure.", bestSAN),
			fmt.Sprintf("Oqlarda sezilarli ustunlik bor. Bosimni saqlash uchun %s eng yaxshi yurish.", bestSAN)
	case v >= 35:
		return fmt.Sprintf("White is slightly more comfortable. %s helps build the initiative.", bestSAN),
			fmt.Sprintf("Oqlarning holati biroz qulayroq. %s yurishi tashabbusni ushlab turadi.", bestSAN)
	case v <= -250:
		return fmt.Sprintf("Black is in full control here. Playing %s keeps the winning attack going.", bestSAN),
			fmt.Sprintf("Qoralar o'yinni to'liq nazorat qilmoqda. %s yurishi ustunlikni yanada mustahkamlaydi.", bestSAN)
	case v <= -90:
		return fmt.Sprintf("Black has a clear edge. %s is the strongest way to keep up the pressure.", bestSAN),
			fmt.Sprintf("Qoralarda sezilarli ustunlik bor. Bosimni saqlash uchun %s eng yaxshi yurish.", bestSAN)
	case v <= -35:
		return fmt.Sprintf("Black is slightly more comfortable. %s helps build the initiative.", bestSAN),
			fmt.Sprintf("Qoralarning holati biroz qulayroq. %s yurishi tashabbusni ushlab turadi.", bestSAN)
	default:
		return fmt.Sprintf("Both sides have equal chances right now. Try %s to stay active.", bestSAN),
			fmt.Sprintf("Hozir ikki tomonning ham imkoniyati teng. Faol o'ynash uchun %s eng yaxshi tanlov.", bestSAN)
	}
}

func categoryHeadline(cat MoveCategory, san string) (string, string) {
	switch cat {
	case CategoryBook:
		return fmt.Sprintf("%s — classic opening move", san), fmt.Sprintf("%s — klassik ochilish yurishi", san)
	case CategoryForced:
		return fmt.Sprintf("%s — only move", san), fmt.Sprintf("%s — yagona majburiy yurish", san)
	case CategoryBrilliant:
		return fmt.Sprintf("Brilliant! %s", san), fmt.Sprintf("Ajoyib yurish — %s!", san)
	case CategoryGreat:
		return fmt.Sprintf("Great find: %s", san), fmt.Sprintf("Zo'r topilma — %s!", san)
	case CategoryBest:
		return fmt.Sprintf("%s — best move!", san), fmt.Sprintf("%s — eng to'g'ri yurish!", san)
	case CategoryExcellent:
		return fmt.Sprintf("%s — very strong move", san), fmt.Sprintf("%s — juda yaxshi yurish", san)
	case CategoryGood:
		return fmt.Sprintf("%s — solid choice", san), fmt.Sprintf("%s — ishonchli yurish", san)
	case CategoryInaccuracy:
		return fmt.Sprintf("%s — slight slip", san), fmt.Sprintf("%s — kichik noaniqlik", san)
	case CategoryMistake:
		return fmt.Sprintf("%s — mistake", san), fmt.Sprintf("%s — xato yurish", san)
	default:
		return fmt.Sprintf("%s — costly mistake", san), fmt.Sprintf("%s — katta xato ketib qoldi", san)
	}
}

func describeBalance(score engine.Score) (string, string) {
	if score.Kind == engine.ScoreMate {
		if score.Value > 0 {
			return "White is winning (forced mate)", "Oqlar yutmoqda (majburiy mot)"
		}
		if score.Value < 0 {
			return "Black is winning (forced mate)", "Qoralar yutmoqda (majburiy mot)"
		}
		return "Checkmate", "Mot holati"
	}
	v := score.Value
	switch {
	case v >= 250:
		return "Decisive advantage for White", "Oqlarda hal qiluvchi ustunlik"
	case v >= 90:
		return "Clear advantage for White", "Oqlarda aniq ustunlik"
	case v >= 35:
		return "Slight edge for White", "Oqlarda kichik ustunlik"
	case v <= -250:
		return "Decisive advantage for Black", "Qoralarda hal qiluvchi ustunlik"
	case v <= -90:
		return "Clear advantage for Black", "Qoralarda aniq ustunlik"
	case v <= -35:
		return "Slight edge for Black", "Qoralarda kichik ustunlik"
	default:
		return "Balanced position", "Teng pozitsiya"
	}
}

func describeTBHeadline(whiteCat string) (string, string) {
	switch whiteCat {
	case "white_win":
		return "Winning endgame for White", "Oqlar yutuqqa erishadi"
	case "black_win":
		return "Winning endgame for Black", "Qoralar yutuqqa erishadi"
	default:
		return "Drawn endgame", "Durang yakuniy holat"
	}
}

func formatTBVerdictEN(whiteCat string) string {
	switch whiteCat {
	case "white_win":
		return "White wins"
	case "black_win":
		return "Black wins"
	case "draw":
		return "Draw"
	default:
		return whiteCat
	}
}

func formatTBVerdictUZ(whiteCat string) string {
	switch whiteCat {
	case "white_win":
		return "Oqlar yutuqi"
	case "black_win":
		return "Qoralar yutuqi"
	case "draw":
		return "Durang"
	default:
		return whiteCat
	}
}

func hasMotif(motifs []chess.TacticalMotif, target chess.MotifType) bool {
	for _, m := range motifs {
		if m.Type == target {
			return true
		}
	}
	return false
}

func joinPrefix(items []string, limit int) string {
	if len(items) > limit {
		items = items[:limit]
	}
	return strings.Join(items, " ")
}

func clampFloat(val, minVal, maxVal float64) float64 {
	if val < minVal {
		return minVal
	}
	if val > maxVal {
		return maxVal
	}
	return val
}

func round1(v float64) float64 {
	return math.Round(v*10.0) / 10.0
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}
