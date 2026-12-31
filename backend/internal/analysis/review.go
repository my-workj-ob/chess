package analysis

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"sync"
	"time"

	"chessuz/backend/internal/chess"
	"chessuz/backend/internal/engine"
)

type ReviewRequest struct {
	PGN            string `json:"pgn"`
	Depth          int    `json:"depth,omitempty"`
	MultiPV        int    `json:"multiPv,omitempty"`
	GameID         string `json:"gameId,omitempty"`
	NotifyTelegram bool   `json:"notifyTelegram,omitempty"`
}

type ReviewStreamEvent struct {
	Type           string              `json:"type"`
	Headers        map[string]string   `json:"headers,omitempty"`
	StartFEN       string              `json:"startFen,omitempty"`
	Opening        *chess.OpeningMatch `json:"opening,omitempty"`
	TotalPlies     int                 `json:"totalPlies,omitempty"`
	CompletedPlies int                 `json:"completedPlies,omitempty"`
	Ply            *ReviewedPly        `json:"ply,omitempty"`
	Moment         *CriticalMoment     `json:"moment,omitempty"`
	White          *SideSummary        `json:"white,omitempty"`
	Black          *SideSummary        `json:"black,omitempty"`
	Review         *ReviewResponse     `json:"review,omitempty"`
}

type CategoryCounts struct {
	Book       int `json:"book"`
	Forced     int `json:"forced"`
	Brilliant  int `json:"brilliant"`
	Great      int `json:"great"`
	Best       int `json:"best"`
	Excellent  int `json:"excellent"`
	Good       int `json:"good"`
	Inaccuracy int `json:"inaccuracy"`
	Mistake    int `json:"mistake"`
	Blunder    int `json:"blunder"`
}

type SideSummary struct {
	Accuracy float64        `json:"accuracy"`
	ACPL     float64        `json:"acpl"`
	Counts   CategoryCounts `json:"counts"`
}

type ReviewedPly struct {
	Ply            int                   `json:"ply"`
	MoveNum        int                   `json:"moveNum"`
	Side           string                `json:"side"`
	UCI            string                `json:"uci"`
	SAN            string                `json:"san"`
	BeforeFEN      string                `json:"beforeFen"`
	AfterFEN       string                `json:"afterFen"`
	Phase          chess.Phase           `json:"phase"`
	Outcome        chess.TerminalOutcome `json:"outcome"`
	Score          engine.Score          `json:"score"`
	WhiteWinPct    float64               `json:"whiteWinPct"`
	BestMoveUCI    string                `json:"bestMoveUci,omitempty"`
	BestMoveSAN    string                `json:"bestMoveSan,omitempty"`
	BestLineSAN    []string              `json:"bestLineSan,omitempty"`
	ReplyMoveUCI   string                `json:"replyMoveUci,omitempty"`
	ReplyMoveSAN   string                `json:"replyMoveSan,omitempty"`
	Classification MoveClassification    `json:"classification"`
	Motifs         []chess.TacticalMotif `json:"motifs,omitempty"`
	Explanation    Explanation           `json:"explanation"`
}

type CriticalMoment struct {
	Ply        int          `json:"ply"`
	MoveNum    int          `json:"moveNum"`
	Side       string       `json:"side"`
	SAN        string       `json:"san"`
	Category   MoveCategory `json:"category"`
	IsPositive bool         `json:"isPositive"`
	SwingPct   float64      `json:"swingPct"`
	BestMove   string       `json:"bestMove"`
	SummaryEN  string       `json:"summaryEn"`
	SummaryUZ  string       `json:"summaryUz"`
}

type ReviewResponse struct {
	Headers         map[string]string   `json:"headers"`
	StartFEN        string              `json:"startFen"`
	Opening         *chess.OpeningMatch `json:"opening,omitempty"`
	White           SideSummary         `json:"white"`
	Black           SideSummary         `json:"black"`
	Plies           []ReviewedPly       `json:"plies"`
	CriticalMoments []CriticalMoment    `json:"criticalMoments"`
	TotalTimeMs     int64               `json:"totalTimeMs"`
	Depth           int                 `json:"depth"`
}

func (s *Service) ReviewGame(ctx context.Context, req ReviewRequest) (*ReviewResponse, error) {
	return s.ReviewGameStream(ctx, req, nil)
}

func (s *Service) ReviewGameStream(ctx context.Context, req ReviewRequest, onEvent func(ReviewStreamEvent)) (*ReviewResponse, error) {
	select {
	case s.reviewQueue <- struct{}{}:
		defer func() { <-s.reviewQueue }()
	case <-ctx.Done():
		return nil, ctx.Err()
	default:
		return nil, errors.New("server is busy processing other game reviews; retry shortly")
	}

	waitTimeout := s.cfg.ReviewQueueTimeout
	if waitTimeout <= 0 {
		waitTimeout = 45 * time.Second
	}
	waitTimer := time.NewTimer(waitTimeout)
	select {
	case s.reviewSem <- struct{}{}:
		waitTimer.Stop()
		defer func() { <-s.reviewSem }()
	case <-ctx.Done():
		waitTimer.Stop()
		return nil, ctx.Err()
	case <-waitTimer.C:
		return nil, errors.New("server is busy processing other game reviews; retry shortly")
	}

	started := time.Now()
	parsed, err := chess.ParsePGN(req.PGN, s.cfg.MaxReviewPlies)
	if err != nil {
		return nil, err
	}

	depth := req.Depth
	if depth <= 0 {
		depth = s.cfg.ReviewDepth
	}
	if depth > 18 {
		depth = 18
	}

	multiPV := req.MultiPV
	if multiPV <= 0 {
		multiPV = s.cfg.ReviewMultiPV
	}
	if multiPV > 3 {
		multiPV = 3
	}

	type plySpec struct {
		idx            int
		fen            string
		movesPrefix    []string
		legalMoveCount int
		outcome        chess.TerminalOutcome
		winner         string
	}

	allUCI := make([]string, len(parsed.Moves))
	for i, mv := range parsed.Moves {
		allUCI[i] = mv.UCI
	}

	specs := make([]plySpec, len(parsed.Moves)+1)
	_, startInfo, _ := chess.ParseFEN(parsed.StartFEN)
	specs[0] = plySpec{
		idx:            0,
		fen:            parsed.StartFEN,
		legalMoveCount: startInfo.LegalMoveCount,
		outcome:        startInfo.Outcome,
		winner:         startInfo.Winner,
	}
	for i, mv := range parsed.Moves {
		_, info, _ := chess.ParseFEN(mv.AfterFEN)
		prefix := append([]string(nil), allUCI[:i+1]...)
		specs[i+1] = plySpec{
			idx:            i + 1,
			fen:            mv.AfterFEN,
			movesPrefix:    prefix,
			legalMoveCount: info.LegalMoveCount,
			outcome:        info.Outcome,
			winner:         info.Winner,
		}
	}

	if s.posStore != nil {
		configHash := s.provider.Identity().ConfigHash
		keys := make([]string, 0, len(specs))
		keyToNorm := make(map[string]string, len(specs))
		for _, sp := range specs {
			if sp.outcome != chess.OutcomeOngoing {
				continue
			}
			norm := chess.NormalizeFENKey(sp.fen)
			if _, hit := s.cache.Get(configHash, norm, depth, multiPV); hit {
				continue
			}
			dbKey := fmt.Sprintf("%s|%s|mpv=%d", configHash, norm, multiPV)
			if _, exists := keyToNorm[dbKey]; !exists {
				keyToNorm[dbKey] = norm
				keys = append(keys, dbKey)
			}
		}
		if len(keys) > 0 {
			batchCtx, batchCancel := context.WithTimeout(ctx, 2500*time.Millisecond)
			cachedMap := s.posStore.GetPositionCacheBatch(batchCtx, keys, depth)
			batchCancel()
			for dbKey, rawBytes := range cachedMap {
				var persistedFrame engine.SearchFrame
				if uErr := json.Unmarshal(rawBytes, &persistedFrame); uErr == nil && len(persistedFrame.Lines) > 0 {
					persistedFrame.Final = true
					s.cache.Put(configHash, keyToNorm[dbKey], multiPV, multiPV, persistedFrame)
				}
			}
		}
	}

	frames := make([]Frame, len(specs))
	ready := make([]bool, len(specs))
	poolSize, _, _ := s.PoolStats()
	activeReviews := len(s.reviewSem)
	if activeReviews < 1 {
		activeReviews = 1
	}
	concurrency := poolSize / activeReviews
	if concurrency < 1 {
		concurrency = 1
	}
	if concurrency > 4 {
		concurrency = 4
	}

	bookDepth := 0
	if parsed.Opening != nil {
		bookDepth = parsed.Opening.PlyDepth
	}

	if onEvent != nil {
		onEvent(ReviewStreamEvent{
			Type:       "start",
			Headers:    parsed.Headers,
			StartFEN:   parsed.StartFEN,
			Opening:    parsed.Opening,
			TotalPlies: len(parsed.Moves),
		})
	}

	reviewedPlies := make([]ReviewedPly, 0, len(parsed.Moves))
	var whiteAccWeighted, whiteWeightSum float64
	var blackAccWeighted, blackWeightSum float64
	var whiteCPLSum, blackCPLSum int
	var whiteCPLCount, blackCPLCount int
	var whiteCounts, blackCounts CategoryCounts
	nextEmitIdx := 0

	buildSideSummary := func(weighted, weightSum float64, cplSum, cplCount int, counts CategoryCounts) SideSummary {
		acc := 100.0
		if weightSum > 0 {
			acc = math.Round((weighted/weightSum)*10.0) / 10.0
		}
		acpl := 0.0
		if cplCount > 0 {
			acpl = math.Round((float64(cplSum)/float64(cplCount))*10.0) / 10.0
		}
		return SideSummary{
			Accuracy: acc,
			ACPL:     acpl,
			Counts:   counts,
		}
	}

	classifyAndAppend := func(i int) (ReviewedPly, *CriticalMoment) {
		mv := parsed.Moves[i]
		beforeF := frames[i]
		afterF := frames[i+1]
		beforeSpec := specs[i]
		afterSpec := specs[i+1]

		beforeSearch := engine.SearchFrame{FEN: beforeF.FEN, Depth: beforeF.Depth, Lines: beforeF.Lines, Final: true}
		afterSearch := engine.SearchFrame{FEN: afterF.FEN, Depth: afterF.Depth, Lines: afterF.Lines, Final: true}

		motifs := chess.DetectMoveMotifs(mv.BeforeFEN, mv.UCI)
		isBook := mv.Ply <= bookDepth
		cls := ClassifyMove(
			mv.Side,
			mv.UCI,
			beforeSpec.legalMoveCount,
			beforeSearch,
			afterSearch,
			afterSpec.outcome,
			afterSpec.winner,
			motifs,
			isBook,
		)
		cleanMotifs := FilterMotifsForCategory(cls.Category, motifs)
		expl := BuildMoveExplanation(mv.SAN, mv.Side, cls, beforeSearch, afterSearch, afterSpec.outcome, cleanMotifs, afterF.Tablebase)

		score := engine.Score{Kind: engine.ScoreCP, Value: 0}
		if len(afterF.Lines) > 0 {
			score = afterF.Lines[0].Score
		}

		var bestLineSAN []string
		if len(beforeF.Lines) > 0 && len(beforeF.Lines[0].PVSAN) > 0 {
			limit := len(beforeF.Lines[0].PVSAN)
			if limit > 5 {
				limit = 5
			}
			bestLineSAN = beforeF.Lines[0].PVSAN[:limit]
		}

		replyUCI := ""
		replySAN := ""
		if len(afterF.Lines) > 0 {
			if len(afterF.Lines[0].PVUCI) > 0 {
				replyUCI = afterF.Lines[0].PVUCI[0]
			}
			if len(afterF.Lines[0].PVSAN) > 0 {
				replySAN = afterF.Lines[0].PVSAN[0]
			}
		}

		rp := ReviewedPly{
			Ply:            mv.Ply,
			MoveNum:        mv.MoveNum,
			Side:           mv.Side,
			UCI:            mv.UCI,
			SAN:            mv.SAN,
			BeforeFEN:      mv.BeforeFEN,
			AfterFEN:       mv.AfterFEN,
			Phase:          afterF.Phase,
			Outcome:        afterSpec.outcome,
			Score:          score,
			WhiteWinPct:    afterF.WhiteWinPct,
			BestMoveUCI:    cls.BestMoveUCI,
			BestMoveSAN:    cls.BestMoveSAN,
			BestLineSAN:    bestLineSAN,
			ReplyMoveUCI:   replyUCI,
			ReplyMoveSAN:   replySAN,
			Classification: cls,
			Motifs:         cleanMotifs,
			Explanation:    expl,
		}
		reviewedPlies = append(reviewedPlies, rp)

		weight := positionWeight(cls.WinPercentBefore, cls.WinPercentLoss)
		excludeFromAcc := cls.Category == CategoryBook || cls.Category == CategoryForced
		if mv.Side == "w" {
			incrementCounts(&whiteCounts, cls.Category)
			if !excludeFromAcc {
				whiteAccWeighted += cls.MoveAccuracy * weight
				whiteWeightSum += weight
				whiteCPLSum += cls.CentipawnLoss
				whiteCPLCount++
			}
		} else {
			incrementCounts(&blackCounts, cls.Category)
			if !excludeFromAcc {
				blackAccWeighted += cls.MoveAccuracy * weight
				blackWeightSum += weight
				blackCPLSum += cls.CentipawnLoss
				blackCPLCount++
			}
		}

		var moment *CriticalMoment
		if (cls.Category == CategoryBlunder || cls.Category == CategoryMistake) && cls.WinPercentLoss >= 8.0 {
			moment = &CriticalMoment{
				Ply:        rp.Ply,
				MoveNum:    rp.MoveNum,
				Side:       rp.Side,
				SAN:        rp.SAN,
				Category:   cls.Category,
				IsPositive: false,
				SwingPct:   cls.WinPercentLoss,
				BestMove:   rp.BestMoveSAN,
				SummaryEN:  rp.Explanation.SummaryEN,
				SummaryUZ:  rp.Explanation.SummaryUZ,
			}
		} else if cls.Category == CategoryBrilliant || cls.Category == CategoryGreat {
			moment = &CriticalMoment{
				Ply:        rp.Ply,
				MoveNum:    rp.MoveNum,
				Side:       rp.Side,
				SAN:        rp.SAN,
				Category:   cls.Category,
				IsPositive: true,
				SwingPct:   0,
				BestMove:   rp.SAN,
				SummaryEN:  rp.Explanation.SummaryEN,
				SummaryUZ:  rp.Explanation.SummaryUZ,
			}
		}
		return rp, moment
	}

	reviewCtx, cancelReview := context.WithCancel(ctx)
	defer cancelReview()

	gameKey := fmt.Sprintf("review-%d", started.UnixNano())
	jobs := make(chan plySpec, len(specs))
	for _, sp := range specs {
		jobs <- sp
	}
	close(jobs)

	var wg sync.WaitGroup
	var firstErr error
	var errMu sync.Mutex
	var emitMu sync.Mutex

	for w := 0; w < concurrency; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for item := range jobs {
				if reviewCtx.Err() != nil {
					return
				}
				fr, analyzeErr := s.AnalyzeStream(reviewCtx, Request{
					FEN:         item.fen,
					StartFEN:    parsed.StartFEN,
					GameKey:     gameKey,
					Depth:       depth,
					MultiPV:     multiPV,
					MoveTimeMs:  int(s.cfg.ReviewMoveTime.Milliseconds()),
					SkipMoveCls: true,
					SkipL2Read:  true,
				}, nil)
				if analyzeErr != nil {
					errMu.Lock()
					if firstErr == nil {
						firstErr = analyzeErr
						cancelReview()
					}
					errMu.Unlock()
					return
				}
				emitMu.Lock()
				frames[item.idx] = fr
				ready[item.idx] = true
				for nextEmitIdx < len(parsed.Moves) && ready[nextEmitIdx] && ready[nextEmitIdx+1] {
					rp, moment := classifyAndAppend(nextEmitIdx)
					nextEmitIdx++
					if onEvent != nil {
						wSum := buildSideSummary(whiteAccWeighted, whiteWeightSum, whiteCPLSum, whiteCPLCount, whiteCounts)
						bSum := buildSideSummary(blackAccWeighted, blackWeightSum, blackCPLSum, blackCPLCount, blackCounts)
						rpCopy := rp
						onEvent(ReviewStreamEvent{
							Type:           "ply",
							CompletedPlies: nextEmitIdx,
							TotalPlies:     len(parsed.Moves),
							Ply:            &rpCopy,
							Moment:         moment,
							White:          &wSum,
							Black:          &bSum,
						})
					}
				}
				emitMu.Unlock()
			}
		}()
	}
	wg.Wait()

	if firstErr != nil {
		return nil, firstErr
	}

	whiteSummary := buildSideSummary(whiteAccWeighted, whiteWeightSum, whiteCPLSum, whiteCPLCount, whiteCounts)
	blackSummary := buildSideSummary(blackAccWeighted, blackWeightSum, blackCPLSum, blackCPLCount, blackCounts)
	critical := extractCriticalMoments(reviewedPlies)

	resp := &ReviewResponse{
		Headers:         parsed.Headers,
		StartFEN:        parsed.StartFEN,
		Opening:         parsed.Opening,
		White:           whiteSummary,
		Black:           blackSummary,
		Plies:           reviewedPlies,
		CriticalMoments: critical,
		TotalTimeMs:     time.Since(started).Milliseconds(),
		Depth:           depth,
	}
	if onEvent != nil {
		onEvent(ReviewStreamEvent{
			Type:           "complete",
			CompletedPlies: len(parsed.Moves),
			TotalPlies:     len(parsed.Moves),
			Review:         resp,
		})
	}
	return resp, nil
}

func positionWeight(winBefore, loss float64) float64 {
	closeness := 1.0 - math.Abs(winBefore-50.0)/50.0
	base := 0.5 + closeness
	if loss >= 15.0 {
		base += 0.75
	}
	return base
}

func incrementCounts(c *CategoryCounts, cat MoveCategory) {
	switch cat {
	case CategoryBook:
		c.Book++
	case CategoryForced:
		c.Forced++
	case CategoryBrilliant:
		c.Brilliant++
	case CategoryGreat:
		c.Great++
	case CategoryBest:
		c.Best++
	case CategoryExcellent:
		c.Excellent++
	case CategoryGood:
		c.Good++
	case CategoryInaccuracy:
		c.Inaccuracy++
	case CategoryMistake:
		c.Mistake++
	case CategoryBlunder:
		c.Blunder++
	}
}

func extractCriticalMoments(plies []ReviewedPly) []CriticalMoment {
	negatives := make([]CriticalMoment, 0)
	positives := make([]CriticalMoment, 0)

	for _, p := range plies {
		cat := p.Classification.Category
		if (cat == CategoryBlunder || cat == CategoryMistake) && p.Classification.WinPercentLoss >= 8.0 {
			negatives = append(negatives, CriticalMoment{
				Ply:        p.Ply,
				MoveNum:    p.MoveNum,
				Side:       p.Side,
				SAN:        p.SAN,
				Category:   cat,
				IsPositive: false,
				SwingPct:   p.Classification.WinPercentLoss,
				BestMove:   p.BestMoveSAN,
				SummaryEN:  p.Explanation.SummaryEN,
				SummaryUZ:  p.Explanation.SummaryUZ,
			})
		} else if cat == CategoryBrilliant {
			positives = append(positives, CriticalMoment{
				Ply:        p.Ply,
				MoveNum:    p.MoveNum,
				Side:       p.Side,
				SAN:        p.SAN,
				Category:   cat,
				IsPositive: true,
				SwingPct:   0,
				BestMove:   p.SAN,
				SummaryEN:  p.Explanation.SummaryEN,
				SummaryUZ:  p.Explanation.SummaryUZ,
			})
		}
	}

	sort.Slice(negatives, func(i, j int) bool {
		return negatives[i].SwingPct > negatives[j].SwingPct
	})

	combined := make([]CriticalMoment, 0, 6)
	if len(positives) > 2 {
		positives = positives[:2]
	}
	combined = append(combined, positives...)
	for _, n := range negatives {
		if len(combined) >= 6 {
			break
		}
		combined = append(combined, n)
	}
	return combined
}
