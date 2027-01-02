package storage

import (
	"context"
	"encoding/json"
	"math"
	"sort"
	"strings"
)

type PhaseDNA struct {
	Phase      string  `json:"phase"`
	Moves      int     `json:"moves"`
	Accuracy   float64 `json:"accuracy"`
	Blunders   int     `json:"blunders"`
	Mistakes   int     `json:"mistakes"`
	Inaccuracy int     `json:"inaccuracy"`
}

type OpeningDNA struct {
	ECO      string  `json:"eco"`
	Name     string  `json:"name"`
	Games    int     `json:"games"`
	Accuracy float64 `json:"accuracy"`
	Blunders int     `json:"blunders"`
}

type AccuracyPoint struct {
	GameID    string  `json:"gameId"`
	Title     string  `json:"title"`
	Accuracy  float64 `json:"accuracy"`
	Blunders  int     `json:"blunders"`
	CreatedAt int64   `json:"createdAt"`
}

type PersonalPuzzle struct {
	ID          string   `json:"id"`
	GameID      string   `json:"gameId"`
	GameTitle   string   `json:"gameTitle"`
	Ply         int      `json:"ply"`
	MoveNum     int      `json:"moveNum"`
	Side        string   `json:"side"`
	BeforeFEN   string   `json:"beforeFen"`
	PlayedUCI   string   `json:"playedUci"`
	PlayedSAN   string   `json:"playedSan"`
	BestMoveUCI string   `json:"bestMoveUci"`
	BestMoveSAN string   `json:"bestMoveSan"`
	BestLineSAN []string `json:"bestLineSan,omitempty"`
	SwingPct    float64  `json:"swingPct"`
	Category    string   `json:"category"`
	Phase       string   `json:"phase"`
	OpeningName string   `json:"openingName,omitempty"`
	SummaryUZ   string   `json:"summaryUz"`
	SummaryEN   string   `json:"summaryEn"`
}

type CoachDNAReport struct {
	GamesAnalyzed   int              `json:"gamesAnalyzed"`
	TotalMoves      int              `json:"totalMoves"`
	AvgAccuracy     float64          `json:"avgAccuracy"`
	TotalBrilliants int              `json:"totalBrilliants"`
	TotalBest       int              `json:"totalBest"`
	TotalMistakes   int              `json:"totalMistakes"`
	TotalBlunders   int              `json:"totalBlunders"`
	WeakestPhase    string           `json:"weakestPhase"`
	StrongestPhase  string           `json:"strongestPhase"`
	InsightUZ       string           `json:"insightUz"`
	InsightEN       string           `json:"insightEn"`
	Phases          []PhaseDNA       `json:"phases"`
	Openings        []OpeningDNA     `json:"openings"`
	Trend           []AccuracyPoint  `json:"trend"`
	Puzzles         []PersonalPuzzle `json:"puzzles"`
}

type storedReviewBlob struct {
	Opening *struct {
		ECO    string `json:"eco"`
		Name   string `json:"name"`
		NameUZ string `json:"nameUz"`
	} `json:"opening,omitempty"`
	White struct {
		Accuracy float64 `json:"accuracy"`
	} `json:"white"`
	Black struct {
		Accuracy float64 `json:"accuracy"`
	} `json:"black"`
	Plies []struct {
		Ply            int      `json:"ply"`
		MoveNum        int      `json:"moveNum"`
		Side           string   `json:"side"`
		UCI            string   `json:"uci"`
		SAN            string   `json:"san"`
		BeforeFEN      string   `json:"beforeFen"`
		Phase          string   `json:"phase"`
		BestMoveUCI    string   `json:"bestMoveUci"`
		BestMoveSAN    string   `json:"bestMoveSan"`
		BestLineSAN    []string `json:"bestLineSan"`
		Classification struct {
			Category       string  `json:"category"`
			MoveAccuracy   float64 `json:"moveAccuracy"`
			WinPercentLoss float64 `json:"winPercentLoss"`
		} `json:"classification"`
		Explanation struct {
			SummaryUZ string `json:"summaryUz"`
			SummaryEN string `json:"summaryEn"`
		} `json:"explanation"`
	} `json:"plies"`
}

func (s *Store) GetUserCoachDNA(ctx context.Context, ownerID string) (*CoachDNAReport, error) {
	rows, err := s.readDB.QueryContext(ctx, s.rebind(`
		SELECT g.id, g.title, g.eco_code, g.opening_name, g.created_at, a.review_json
		FROM game_analyses a
		INNER JOIN games g ON g.id = a.game_id
		WHERE g.owner_id = ? AND g.deleted_at IS NULL AND a.review_json IS NOT NULL
		ORDER BY a.created_at DESC
		LIMIT 60
	`), ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	report := &CoachDNAReport{
		Phases:   make([]PhaseDNA, 0, 3),
		Openings: make([]OpeningDNA, 0),
		Trend:    make([]AccuracyPoint, 0),
		Puzzles:  make([]PersonalPuzzle, 0),
	}

	type phaseAgg struct {
		moves      int
		accSum     float64
		blunders   int
		mistakes   int
		inaccuracy int
	}
	phaseMap := map[string]*phaseAgg{
		"opening":    {},
		"middlegame": {},
		"endgame":    {},
	}

	type openingAgg struct {
		eco      string
		name     string
		games    int
		accSum   float64
		blunders int
	}
	openingMap := make(map[string]*openingAgg)

	seenGames := make(map[string]bool)
	var gameAccSum float64
	puzzles := make([]PersonalPuzzle, 0, 64)

	for rows.Next() {
		var gameID, title, ecoCode, openingName string
		var createdAt int64
		var rawBytes []byte
		if scanErr := rows.Scan(&gameID, &title, &ecoCode, &openingName, &createdAt, &rawBytes); scanErr != nil {
			continue
		}
		if seenGames[gameID] {
			continue
		}
		seenGames[gameID] = true

		jsonPayload, decErr := decompressBytes(rawBytes)
		if decErr != nil || len(jsonPayload) == 0 {
			continue
		}
		var rev storedReviewBlob
		if uErr := json.Unmarshal(jsonPayload, &rev); uErr != nil || len(rev.Plies) == 0 {
			continue
		}

		report.GamesAnalyzed++
		avgGameAcc := math.Round(((rev.White.Accuracy+rev.Black.Accuracy)/2.0)*10.0) / 10.0
		gameAccSum += avgGameAcc

		if openingName == "" && rev.Opening != nil {
			openingName = rev.Opening.Name
			if ecoCode == "" {
				ecoCode = rev.Opening.ECO
			}
		}

		gameBlunders := 0
		for _, p := range rev.Plies {
			report.TotalMoves++
			ph := strings.ToLower(strings.TrimSpace(p.Phase))
			if ph != "opening" && ph != "endgame" {
				ph = "middlegame"
			}
			pa := phaseMap[ph]
			pa.moves++
			pa.accSum += p.Classification.MoveAccuracy

			cat := strings.ToLower(strings.TrimSpace(p.Classification.Category))
			switch cat {
			case "brilliant":
				report.TotalBrilliants++
			case "best":
				report.TotalBest++
			case "inaccuracy":
				pa.inaccuracy++
			case "mistake":
				pa.mistakes++
				report.TotalMistakes++
			case "blunder":
				pa.blunders++
				report.TotalBlunders++
				gameBlunders++
			}

			if (cat == "blunder" || cat == "mistake") &&
				p.Classification.WinPercentLoss >= 8.0 &&
				strings.TrimSpace(p.BeforeFEN) != "" &&
				len(strings.TrimSpace(p.BestMoveUCI)) >= 4 &&
				strings.TrimSpace(p.BestMoveUCI) != strings.TrimSpace(p.UCI) {
				puzzles = append(puzzles, PersonalPuzzle{
					ID:          gameID + ":" + p.UCI + ":" + p.Side + ":" + string(rune('0'+(p.Ply%10))) + "_" + itoa(p.Ply),
					GameID:      gameID,
					GameTitle:   title,
					Ply:         p.Ply,
					MoveNum:     p.MoveNum,
					Side:        p.Side,
					BeforeFEN:   p.BeforeFEN,
					PlayedUCI:   p.UCI,
					PlayedSAN:   p.SAN,
					BestMoveUCI: p.BestMoveUCI,
					BestMoveSAN: p.BestMoveSAN,
					BestLineSAN: p.BestLineSAN,
					SwingPct:    math.Round(p.Classification.WinPercentLoss*10.0) / 10.0,
					Category:    cat,
					Phase:       ph,
					OpeningName: openingName,
					SummaryUZ:   p.Explanation.SummaryUZ,
					SummaryEN:   p.Explanation.SummaryEN,
				})
			}
		}

		report.Trend = append(report.Trend, AccuracyPoint{
			GameID:    gameID,
			Title:     title,
			Accuracy:  avgGameAcc,
			Blunders:  gameBlunders,
			CreatedAt: createdAt,
		})

		opKey := strings.TrimSpace(ecoCode + "|" + openingName)
		if openingName != "" {
			oa, ok := openingMap[opKey]
			if !ok {
				oa = &openingAgg{eco: ecoCode, name: openingName}
				openingMap[opKey] = oa
			}
			oa.games++
			oa.accSum += avgGameAcc
			oa.blunders += gameBlunders
		}
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}

	if report.GamesAnalyzed > 0 {
		report.AvgAccuracy = math.Round((gameAccSum/float64(report.GamesAnalyzed))*10.0) / 10.0
	}

	for i, j := 0, len(report.Trend)-1; i < j; i, j = i+1, j-1 {
		report.Trend[i], report.Trend[j] = report.Trend[j], report.Trend[i]
	}
	if len(report.Trend) > 15 {
		report.Trend = report.Trend[len(report.Trend)-15:]
	}

	phaseOrder := []string{"opening", "middlegame", "endgame"}
	weakest := ""
	weakestAcc := 101.0
	strongest := ""
	strongestAcc := -1.0
	for _, ph := range phaseOrder {
		pa := phaseMap[ph]
		acc := 0.0
		if pa.moves > 0 {
			acc = math.Round((pa.accSum/float64(pa.moves))*10.0) / 10.0
			if acc < weakestAcc {
				weakestAcc = acc
				weakest = ph
			}
			if acc > strongestAcc {
				strongestAcc = acc
				strongest = ph
			}
		}
		report.Phases = append(report.Phases, PhaseDNA{
			Phase:      ph,
			Moves:      pa.moves,
			Accuracy:   acc,
			Blunders:   pa.blunders,
			Mistakes:   pa.mistakes,
			Inaccuracy: pa.inaccuracy,
		})
	}
	report.WeakestPhase = weakest
	report.StrongestPhase = strongest

	openings := make([]OpeningDNA, 0, len(openingMap))
	for _, oa := range openingMap {
		openings = append(openings, OpeningDNA{
			ECO:      oa.eco,
			Name:     oa.name,
			Games:    oa.games,
			Accuracy: math.Round((oa.accSum/float64(oa.games))*10.0) / 10.0,
			Blunders: oa.blunders,
		})
	}
	sort.Slice(openings, func(i, j int) bool {
		if openings[i].Games != openings[j].Games {
			return openings[i].Games > openings[j].Games
		}
		return openings[i].Accuracy > openings[j].Accuracy
	})
	if len(openings) > 8 {
		openings = openings[:8]
	}
	report.Openings = openings

	sort.Slice(puzzles, func(i, j int) bool {
		return puzzles[i].SwingPct > puzzles[j].SwingPct
	})
	if len(puzzles) > 30 {
		puzzles = puzzles[:30]
	}
	report.Puzzles = puzzles

	report.InsightUZ, report.InsightEN = buildCoachDNAInsight(report)
	return report, nil
}

func buildCoachDNAInsight(r *CoachDNAReport) (string, string) {
	if r.GamesAnalyzed == 0 {
		return "Shaxsiy Shaxmat murabbiyi hisoboti va mashqlaringizni yaratish uchun kamida 1 ta o'yiningizni tahlil qiling.", "Analyze at least 1 game to generate your Personal Chess Coach report and custom blunder puzzles."
	}
	phaseLabelUZ := map[string]string{
		"opening":    "debyutda",
		"middlegame": "o'rta o'yinda",
		"endgame":    "endshpilda",
	}
	phaseLabelEN := map[string]string{
		"opening":    "the opening",
		"middlegame": "the middlegame",
		"endgame":    "the endgame",
	}
	wUZ := phaseLabelUZ[r.WeakestPhase]
	if wUZ == "" {
		wUZ = "o'rta o'yinda"
	}
	wEN := phaseLabelEN[r.WeakestPhase]
	if wEN == "" {
		wEN = "the middlegame"
	}

	if len(r.Puzzles) > 0 {
		return "Asosiy o'sish nuqtangiz " + wUZ + " — real o'yinlaringizdan " + itoa(len(r.Puzzles)) + " ta shaxsiy xato mashqi tayyorlandi. Ularni qayta yechib eng ko'p takrorlanadigan xatolaringizni yo'qoting.",
			"Your biggest growth area is " + wEN + " — we extracted " + itoa(len(r.Puzzles)) + " personalized puzzles from your real games. Replay them to eliminate recurring mistakes."
	}
	return "Ajoyib barqarorlik! O'yinlaringizda o'rtacha aniqlik yuqori. Yangi o'yinlar tahlil qilganingiz sari murabbiy hisobotingiz yanada aniqlashadi.",
		"Great consistency! Your average accuracy is strong. Analyze more games to deepen your Personal Chess Coach report."
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}
