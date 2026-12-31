package analysis

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"time"

	"chessuz/backend/internal/chess"
	"chessuz/backend/internal/config"
	"chessuz/backend/internal/engine"
	"chessuz/backend/internal/metrics"
	"chessuz/backend/internal/tablebase"
)

type Request struct {
	FEN         string   `json:"fen"`
	StartFEN    string   `json:"startFen,omitempty"`
	MovesUCI    []string `json:"movesUci,omitempty"`
	GameKey     string   `json:"gameKey,omitempty"`
	PreviousFEN string   `json:"previousFen,omitempty"`
	LastMoveUCI string   `json:"lastMoveUci,omitempty"`
	Depth       int      `json:"depth,omitempty"`
	MultiPV     int      `json:"multiPv,omitempty"`
	MoveTimeMs  int      `json:"moveTimeMs,omitempty"`
	SkipMoveCls bool     `json:"-"`
	SkipL2Read  bool     `json:"-"`
}

type Frame struct {
	FEN            string                `json:"fen"`
	SideToMove     string                `json:"sideToMove"`
	Phase          chess.Phase           `json:"phase"`
	Outcome        chess.TerminalOutcome `json:"outcome"`
	Winner         string                `json:"winner,omitempty"`
	ClaimableDraw  bool                  `json:"claimableDraw,omitempty"`
	DrawReason     string                `json:"drawReason,omitempty"`
	PieceCount     int                   `json:"pieceCount"`
	MaterialDiffCP int                   `json:"materialDiffCp"`
	Depth          int                   `json:"depth"`
	SelDepth       int                   `json:"selDepth"`
	Nodes          int64                 `json:"nodes"`
	NPS            int64                 `json:"nps"`
	TimeMs         int64                 `json:"timeMs"`
	HashFull       int                   `json:"hashFull"`
	TBHits         int64                 `json:"tbHits"`
	BestMoveUCI    string                `json:"bestMoveUci,omitempty"`
	BestMoveSAN    string                `json:"bestMoveSan,omitempty"`
	WhiteWinPct    float64               `json:"whiteWinPct"`
	Lines          []engine.Line         `json:"lines"`
	Opening        *chess.OpeningMatch   `json:"opening,omitempty"`
	Tablebase      *tablebase.Result     `json:"tablebase,omitempty"`
	Motifs         []chess.TacticalMotif `json:"motifs,omitempty"`
	Classification *MoveClassification   `json:"classification,omitempty"`
	Explanation    Explanation           `json:"explanation"`
	Cached         bool                  `json:"cached"`
	Deduplicated   bool                  `json:"deduplicated"`
	Final          bool                  `json:"final"`
}

type subscriber struct {
	ch chan engine.SearchFrame
}

type inflightJob struct {
	mu          sync.Mutex
	key         string
	cancel      context.CancelFunc
	subscribers map[*subscriber]struct{}
	latest      *engine.SearchFrame
	done        bool
	err         error
}

type PersistentPositionStore interface {
	GetPositionCache(ctx context.Context, cacheKey string, minDepth int) ([]byte, int, bool)
	GetPositionCacheBatch(ctx context.Context, cacheKeys []string, minDepth int) map[string][]byte
	PutPositionCacheRaw(ctx context.Context, cacheKey, normalizedFEN, engineName, engineVersion string, depth, multiPV int, frameJSON []byte) error
}

type posCacheWriteItem struct {
	cacheKey      string
	normalizedFEN string
	engineName    string
	engineVersion string
	depth         int
	multiPV       int
	frameJSON     []byte
}

type Service struct {
	cfg           config.Config
	provider      engine.Provider
	cache         *Cache
	posStore      PersistentPositionStore
	tablebase     *tablebase.Client
	metrics       *metrics.Collector
	reviewSem     chan struct{}
	reviewQueue   chan struct{}
	cacheWriteCh  chan posCacheWriteItem
	cacheStopOnce sync.Once
	cacheStopCh   chan struct{}
	cacheWg       sync.WaitGroup
	inflightMu    sync.Mutex
	inflight      map[string]*inflightJob
}

func (s *Service) SetPositionStore(store PersistentPositionStore) {
	s.posStore = store
	if store == nil {
		return
	}
	s.cacheWg.Add(1)
	go s.runCacheWriter()
}

func (s *Service) Close() {
	s.cacheStopOnce.Do(func() {
		close(s.cacheStopCh)
	})
	s.cacheWg.Wait()
}

func (s *Service) runCacheWriter() {
	defer s.cacheWg.Done()
	for {
		select {
		case <-s.cacheStopCh:
			for {
				select {
				case item := <-s.cacheWriteCh:
					if s.posStore != nil {
						writeCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
						_ = s.posStore.PutPositionCacheRaw(writeCtx, item.cacheKey, item.normalizedFEN, item.engineName, item.engineVersion, item.depth, item.multiPV, item.frameJSON)
						cancel()
					}
				default:
					return
				}
			}
		case item := <-s.cacheWriteCh:
			if s.posStore != nil {
				writeCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
				_ = s.posStore.PutPositionCacheRaw(writeCtx, item.cacheKey, item.normalizedFEN, item.engineName, item.engineVersion, item.depth, item.multiPV, item.frameJSON)
				cancel()
			}
		}
	}
}

func NewService(
	cfg config.Config,
	provider engine.Provider,
	cache *Cache,
	tb *tablebase.Client,
	collector *metrics.Collector,
) *Service {
	maxReviews := cfg.MaxConcurrentReviews
	if maxReviews < 1 {
		maxReviews = 2
	}
	maxQueue := cfg.MaxReviewQueue
	if maxQueue < maxReviews {
		maxQueue = 64
	}
	return &Service{
		cfg:          cfg,
		provider:     provider,
		cache:        cache,
		tablebase:    tb,
		metrics:      collector,
		reviewSem:    make(chan struct{}, maxReviews),
		reviewQueue:  make(chan struct{}, maxQueue),
		cacheWriteCh: make(chan posCacheWriteItem, 1024),
		cacheStopCh:  make(chan struct{}),
		inflight:     make(map[string]*inflightJob),
	}
}

func (s *Service) Identity() engine.Identity {
	return s.provider.Identity()
}

func (s *Service) PoolStats() (int, int, int) {
	return s.provider.PoolStats()
}

func (s *Service) AnalyzeStream(ctx context.Context, req Request, onFrame func(Frame)) (Frame, error) {
	started := time.Now()
	s.metrics.IncRequest()
	s.metrics.IncActive()
	defer s.metrics.DecActive()

	_, posInfo, err := chess.ParseFEN(req.FEN)
	if err != nil {
		return Frame{}, err
	}

	depth := s.resolveDepth(req.Depth, posInfo)
	multiPV := s.resolveMultiPV(req.MultiPV, posInfo)
	moveTime := s.resolveMoveTime(req.MoveTimeMs)
	configHash := s.provider.Identity().ConfigHash

	opening := chess.MatchOpeningByFEN(posInfo.FEN)
	motifs := chess.DetectPositionMotifs(posInfo.FEN)
	validPrevMove := false
	playedSAN := ""
	if req.PreviousFEN != "" && req.LastMoveUCI != "" {
		if appliedFEN, san, appErr := chess.ApplyUCIMove(req.PreviousFEN, req.LastMoveUCI); appErr == nil {
			if chess.NormalizeFENKey(appliedFEN) == posInfo.NormalizedKey {
				validPrevMove = true
				playedSAN = san
				moveMotifs := chess.DetectMoveMotifs(req.PreviousFEN, req.LastMoveUCI)
				if len(moveMotifs) > 0 {
					motifs = moveMotifs
				}
			}
		}
	}

	if posInfo.Outcome != chess.OutcomeOngoing {
		terminalFrame := s.buildTerminalFrame(posInfo, opening, motifs)
		if validPrevMove && !req.SkipMoveCls {
			s.attachMoveClassification(ctx, req, playedSAN, posInfo, depth, &terminalFrame)
		}
		s.metrics.ObserveFirstFrame(time.Since(started))
		s.metrics.ObserveCompletion(time.Since(started))
		if onFrame != nil {
			onFrame(terminalFrame)
		}
		return terminalFrame, nil
	}

	var tbResult *tablebase.Result
	var tbMu sync.Mutex
	var tbDone chan struct{}
	if posInfo.PieceCount <= 7 && s.tablebase != nil {
		tbDone = make(chan struct{})
		go func() {
			defer close(tbDone)
			res := s.tablebase.Probe(ctx, posInfo.FEN, posInfo.PieceCount)
			if res != nil && res.Available {
				s.metrics.IncTablebaseHit()
				tbMu.Lock()
				tbResult = res
				tbMu.Unlock()
			}
		}()
	}

	getTB := func() *tablebase.Result {
		tbMu.Lock()
		defer tbMu.Unlock()
		return tbResult
	}

	waitTB := func(limit time.Duration) {
		if tbDone == nil {
			return
		}
		select {
		case <-tbDone:
		case <-time.After(limit):
		case <-ctx.Done():
		}
	}

	useCache := len(req.MovesUCI) == 0
	if useCache {
		if cachedFrame, hit := s.cache.Get(configHash, posInfo.NormalizedKey, depth, multiPV); hit {
			s.metrics.IncCacheHit()
			waitTB(150 * time.Millisecond)
			enriched := s.enrichFrame(posInfo, cachedFrame, opening, motifs, getTB(), true, false)
			if validPrevMove && !req.SkipMoveCls {
				s.attachMoveClassification(ctx, req, playedSAN, posInfo, depth, &enriched)
			}
			s.metrics.ObserveFirstFrame(time.Since(started))
			s.metrics.ObserveCompletion(time.Since(started))
			if onFrame != nil {
				onFrame(enriched)
			}
			return enriched, nil
		}
		if !req.SkipL2Read && s.posStore != nil {
			dbKey := fmt.Sprintf("%s|%s|mpv=%d", configHash, posInfo.NormalizedKey, multiPV)
			if rawBytes, _, ok := s.posStore.GetPositionCache(ctx, dbKey, depth); ok {
				var persistedFrame engine.SearchFrame
				if err := json.Unmarshal(rawBytes, &persistedFrame); err == nil && len(persistedFrame.Lines) > 0 {
					persistedFrame.Final = true
					s.cache.Put(configHash, posInfo.NormalizedKey, multiPV, multiPV, persistedFrame)
					s.metrics.IncCacheHit()
					waitTB(150 * time.Millisecond)
					enriched := s.enrichFrame(posInfo, persistedFrame, opening, motifs, getTB(), true, false)
					if validPrevMove && !req.SkipMoveCls {
						s.attachMoveClassification(ctx, req, playedSAN, posInfo, depth, &enriched)
					}
					s.metrics.ObserveFirstFrame(time.Since(started))
					s.metrics.ObserveCompletion(time.Since(started))
					if onFrame != nil {
						onFrame(enriched)
					}
					return enriched, nil
				}
			}
		}
	}
	s.metrics.IncCacheMiss()

	historyTag := ""
	if len(req.MovesUCI) > 0 {
		historyTag = fmt.Sprintf("|m=%d", len(req.MovesUCI))
	}
	jobKey := fmt.Sprintf("%s|%s|d=%d|mpv=%d|t=%d%s",
		configHash, posInfo.NormalizedKey, depth, multiPV, moveTime.Milliseconds(), historyTag)

	sub := &subscriber{ch: make(chan engine.SearchFrame, 32)}
	job, dedup, initialLatest, alreadyDone, doneErr := s.joinOrStartJob(jobKey, sub, engine.SearchRequest{
		FEN:        posInfo.FEN,
		StartFEN:   req.StartFEN,
		MovesUCI:   req.MovesUCI,
		GameKey:    req.GameKey,
		SideToMove: posInfo.SideToMove,
		Depth:      depth,
		MultiPV:    multiPV,
		MoveTime:   moveTime,
	}, configHash, posInfo.NormalizedKey, useCache)
	defer s.unregisterSubscriber(job, sub)

	if dedup {
		s.metrics.IncDedupHit()
	}

	firstSent := false
	var lastEnriched Frame

	emitIntermediate := func(raw engine.SearchFrame) {
		if raw.NPS > 0 {
			s.metrics.ObserveNPS(raw.NPS)
		}
		enriched := s.enrichFrame(posInfo, raw, opening, motifs, getTB(), false, dedup)
		lastEnriched = enriched
		if !firstSent {
			firstSent = true
			s.metrics.ObserveFirstFrame(time.Since(started))
		}
		if onFrame != nil {
			onFrame(enriched)
		}
	}

	finalizeAndEmit := func(raw engine.SearchFrame) Frame {
		waitTB(180 * time.Millisecond)
		if raw.NPS > 0 {
			s.metrics.ObserveNPS(raw.NPS)
		}
		enriched := s.enrichFrame(posInfo, raw, opening, motifs, getTB(), false, dedup)
		if validPrevMove && !req.SkipMoveCls && ctx.Err() == nil {
			s.attachMoveClassification(ctx, req, playedSAN, posInfo, enriched.Depth, &enriched)
		}
		lastEnriched = enriched
		if !firstSent {
			firstSent = true
			s.metrics.ObserveFirstFrame(time.Since(started))
		}
		if onFrame != nil {
			onFrame(enriched)
		}
		s.metrics.ObserveCompletion(time.Since(started))
		return enriched
	}

	if initialLatest != nil {
		if initialLatest.Final {
			return finalizeAndEmit(*initialLatest), nil
		}
		emitIntermediate(*initialLatest)
	}
	if alreadyDone {
		if doneErr != nil {
			return lastEnriched, doneErr
		}
		s.metrics.ObserveCompletion(time.Since(started))
		return lastEnriched, nil
	}

	for {
		select {
		case <-ctx.Done():
			return lastEnriched, ctx.Err()
		case raw, ok := <-sub.ch:
			if !ok {
				job.mu.Lock()
				jErr := job.err
				latest := job.latest
				job.mu.Unlock()
				if jErr != nil && !lastEnriched.Final {
					return lastEnriched, jErr
				}
				if !lastEnriched.Final && latest != nil && latest.Final {
					return finalizeAndEmit(*latest), nil
				}
				s.metrics.ObserveCompletion(time.Since(started))
				return lastEnriched, nil
			}
			if raw.Final {
				return finalizeAndEmit(raw), nil
			}
			emitIntermediate(raw)
		}
	}
}

func (s *Service) attachMoveClassification(
	ctx context.Context,
	req Request,
	playedSAN string,
	afterPos chess.PositionInfo,
	targetDepth int,
	afterFrame *Frame,
) {
	_, beforeInfo, err := chess.ParseFEN(req.PreviousFEN)
	if err != nil {
		return
	}

	if targetDepth <= 0 {
		targetDepth = s.cfg.DefaultDepth
	}
	if targetDepth > s.cfg.MaxDepth {
		targetDepth = s.cfg.MaxDepth
	}

	clsCtx, cancel := context.WithTimeout(ctx, s.cfg.DefaultMoveTime+2*time.Second)
	defer cancel()

	beforeMoves := req.MovesUCI
	if len(beforeMoves) > 0 {
		beforeMoves = beforeMoves[:len(beforeMoves)-1]
	}

	beforeFrame, err := s.AnalyzeStream(clsCtx, Request{
		FEN:         req.PreviousFEN,
		StartFEN:    req.StartFEN,
		MovesUCI:    beforeMoves,
		GameKey:     req.GameKey,
		Depth:       targetDepth,
		MultiPV:     2,
		MoveTimeMs:  int(s.cfg.DefaultMoveTime.Milliseconds()),
		SkipMoveCls: true,
	}, nil)
	if err != nil {
		return
	}

	motifs := chess.DetectMoveMotifs(req.PreviousFEN, req.LastMoveUCI)
	beforeSearch := engine.SearchFrame{FEN: beforeFrame.FEN, Depth: beforeFrame.Depth, Lines: beforeFrame.Lines, Final: true}
	afterSearch := engine.SearchFrame{FEN: afterFrame.FEN, Depth: afterFrame.Depth, Lines: afterFrame.Lines, Final: true}
	isBook := afterFrame.Opening != nil

	cls := ClassifyMove(
		beforeInfo.SideToMove,
		req.LastMoveUCI,
		beforeInfo.LegalMoveCount,
		beforeSearch,
		afterSearch,
		afterPos.Outcome,
		afterPos.Winner,
		motifs,
		isBook,
	)
	filteredMotifs := FilterMotifsForCategory(cls.Category, motifs)
	expl := BuildMoveExplanation(
		playedSAN,
		beforeInfo.SideToMove,
		cls,
		beforeSearch,
		afterSearch,
		afterPos.Outcome,
		filteredMotifs,
		afterFrame.Tablebase,
	)

	afterFrame.Classification = &cls
	afterFrame.Motifs = filteredMotifs
	afterFrame.Explanation = expl
}

func (s *Service) joinOrStartJob(
	key string,
	sub *subscriber,
	searchReq engine.SearchRequest,
	configHash string,
	normalizedKey string,
	useCache bool,
) (*inflightJob, bool, *engine.SearchFrame, bool, error) {
	s.inflightMu.Lock()
	if existing, ok := s.inflight[key]; ok {
		existing.mu.Lock()
		if !existing.done {
			existing.subscribers[sub] = struct{}{}
			var latestCopy *engine.SearchFrame
			if existing.latest != nil {
				c := cloneSearchFrame(*existing.latest)
				latestCopy = &c
			}
			existing.mu.Unlock()
			s.inflightMu.Unlock()
			return existing, true, latestCopy, false, nil
		}
		existing.mu.Unlock()
	}

	jobCtx, cancel := context.WithTimeout(context.Background(), searchReq.MoveTime+5*time.Second)
	job := &inflightJob{
		key:         key,
		cancel:      cancel,
		subscribers: map[*subscriber]struct{}{sub: {}},
	}
	s.inflight[key] = job
	s.inflightMu.Unlock()

	go s.runJob(jobCtx, job, searchReq, configHash, normalizedKey, useCache)
	return job, false, nil, false, nil
}

func (s *Service) runJob(
	ctx context.Context,
	job *inflightJob,
	searchReq engine.SearchRequest,
	configHash string,
	normalizedKey string,
	useCache bool,
) {
	defer job.cancel()

	finalFrame, err := s.provider.Analyze(ctx, searchReq, func(frame engine.SearchFrame) {
		s.broadcast(job, frame)
	})

	if err == nil && finalFrame.Final && useCache {
		s.cache.Put(configHash, normalizedKey, searchReq.MultiPV, searchReq.MultiPV, finalFrame)
		if s.posStore != nil && len(finalFrame.Lines) > 0 {
			if rawBytes, mErr := json.Marshal(finalFrame); mErr == nil {
				ident := s.provider.Identity()
				dbKey := fmt.Sprintf("%s|%s|mpv=%d", configHash, normalizedKey, searchReq.MultiPV)
				select {
				case s.cacheWriteCh <- posCacheWriteItem{
					cacheKey:      dbKey,
					normalizedFEN: normalizedKey,
					engineName:    ident.Name,
					engineVersion: ident.Name,
					depth:         finalFrame.Depth,
					multiPV:       searchReq.MultiPV,
					frameJSON:     rawBytes,
				}:
				default:
				}
			}
		}
	}

	s.inflightMu.Lock()
	if cur, ok := s.inflight[job.key]; ok && cur == job {
		delete(s.inflight, job.key)
	}
	s.inflightMu.Unlock()

	job.mu.Lock()
	job.done = true
	job.err = err
	if err == nil && finalFrame.Final {
		copyFrame := cloneSearchFrame(finalFrame)
		job.latest = &copyFrame
	}
	for sub := range job.subscribers {
		close(sub.ch)
	}
	job.subscribers = nil
	job.mu.Unlock()
}

func (s *Service) broadcast(job *inflightJob, frame engine.SearchFrame) {
	job.mu.Lock()
	defer job.mu.Unlock()

	stored := cloneSearchFrame(frame)
	job.latest = &stored

	for sub := range job.subscribers {
		perSub := cloneSearchFrame(frame)
		select {
		case sub.ch <- perSub:
		default:
			select {
			case <-sub.ch:
			default:
			}
			select {
			case sub.ch <- perSub:
			default:
			}
		}
	}
}

func (s *Service) unregisterSubscriber(job *inflightJob, sub *subscriber) {
	shouldCancel := false
	job.mu.Lock()
	if job.subscribers != nil {
		delete(job.subscribers, sub)
		if len(job.subscribers) == 0 {
			job.done = true
			shouldCancel = true
		}
	}
	job.mu.Unlock()

	if shouldCancel {
		s.inflightMu.Lock()
		if cur, ok := s.inflight[job.key]; ok && cur == job {
			delete(s.inflight, job.key)
		}
		s.inflightMu.Unlock()
		job.cancel()
	}
}

func (s *Service) enrichFrame(
	pos chess.PositionInfo,
	raw engine.SearchFrame,
	opening *chess.OpeningMatch,
	motifs []chess.TacticalMotif,
	tb *tablebase.Result,
	cached bool,
	dedup bool,
) Frame {
	lines := make([]engine.Line, len(raw.Lines))
	for i, l := range raw.Lines {
		lineCopy := l
		if lineCopy.PVUCI == nil {
			lineCopy.PVUCI = []string{}
		}
		if len(lineCopy.PVUCI) > 0 && len(lineCopy.PVSAN) == 0 {
			lineCopy.PVSAN = chess.ConvertPVToSAN(pos.FEN, lineCopy.PVUCI)
		} else if lineCopy.PVSAN == nil {
			lineCopy.PVSAN = []string{}
		}
		lines[i] = lineCopy
	}

	bestUCI := raw.BestMove
	bestSAN := ""
	winPct := 50.0
	if len(lines) > 0 {
		if bestUCI == "" && len(lines[0].PVUCI) > 0 {
			bestUCI = lines[0].PVUCI[0]
		}
		if len(lines[0].PVSAN) > 0 {
			bestSAN = lines[0].PVSAN[0]
		}
		winPct = round1(ScoreToWhiteWinPercent(lines[0].Score, lines[0].WDL, pos.Outcome, pos.Winner))
	}

	if tb != nil && tb.Available {
		switch tb.WhiteCategory {
		case "draw":
			winPct = 50.0
			if len(lines) > 0 && lines[0].Score.Kind == engine.ScoreCP && absInt(lines[0].Score.Value) > 50 {
				lines[0].Score = engine.Score{Kind: engine.ScoreCP, Value: 0}
			}
		case "white_win":
			if winPct < 95.0 {
				winPct = 98.0
			}
		case "black_win":
			if winPct > 5.0 {
				winPct = 2.0
			}
		}
		if len(tb.BestMoves) > 0 && bestUCI == "" {
			bestUCI = tb.BestMoves[0].UCI
			bestSAN = tb.BestMoves[0].SAN
		}
	}

	enrichedRaw := raw
	enrichedRaw.Lines = lines
	explanation := BuildPositionExplanation(pos, enrichedRaw, opening, motifs, tb)

	return Frame{
		FEN:            pos.FEN,
		SideToMove:     pos.SideToMove,
		Phase:          pos.Phase,
		Outcome:        pos.Outcome,
		Winner:         pos.Winner,
		ClaimableDraw:  pos.ClaimableDraw,
		DrawReason:     pos.DrawReason,
		PieceCount:     pos.PieceCount,
		MaterialDiffCP: pos.MaterialDiffCP,
		Depth:          raw.Depth,
		SelDepth:       raw.SelDepth,
		Nodes:          raw.Nodes,
		NPS:            raw.NPS,
		TimeMs:         raw.TimeMs,
		HashFull:       raw.HashFull,
		TBHits:         raw.TBHits,
		BestMoveUCI:    bestUCI,
		BestMoveSAN:    bestSAN,
		WhiteWinPct:    winPct,
		Lines:          lines,
		Opening:        opening,
		Tablebase:      tb,
		Motifs:         motifs,
		Explanation:    explanation,
		Cached:         cached,
		Deduplicated:   dedup,
		Final:          raw.Final,
	}
}

func (s *Service) buildTerminalFrame(pos chess.PositionInfo, opening *chess.OpeningMatch, motifs []chess.TacticalMotif) Frame {
	winPct := 50.0
	score := engine.Score{Kind: engine.ScoreCP, Value: 0}
	if pos.Outcome == chess.OutcomeCheckmate {
		score = engine.Score{Kind: engine.ScoreMate, Value: 0}
		if pos.Winner == "w" {
			winPct = 100.0
		} else {
			winPct = 0.0
		}
	}
	emptySearch := engine.SearchFrame{
		FEN:   pos.FEN,
		Final: true,
		Lines: []engine.Line{{Rank: 1, Score: score, PVUCI: []string{}, PVSAN: []string{}}},
	}
	return Frame{
		FEN:            pos.FEN,
		SideToMove:     pos.SideToMove,
		Phase:          pos.Phase,
		Outcome:        pos.Outcome,
		Winner:         pos.Winner,
		ClaimableDraw:  pos.ClaimableDraw,
		DrawReason:     pos.DrawReason,
		PieceCount:     pos.PieceCount,
		MaterialDiffCP: pos.MaterialDiffCP,
		WhiteWinPct:    winPct,
		Lines:          emptySearch.Lines,
		Opening:        opening,
		Motifs:         motifs,
		Explanation:    BuildPositionExplanation(pos, emptySearch, opening, motifs, nil),
		Final:          true,
	}
}

func (s *Service) resolveDepth(requested int, pos chess.PositionInfo) int {
	depth := requested
	if depth <= 0 {
		depth = s.cfg.DefaultDepth
	}
	if depth > s.cfg.MaxDepth {
		depth = s.cfg.MaxDepth
	}
	if pos.LegalMoveCount == 1 && depth > 10 {
		depth = 10
	}
	return depth
}

func (s *Service) resolveMultiPV(requested int, pos chess.PositionInfo) int {
	mpv := requested
	if mpv <= 0 {
		mpv = s.cfg.DefaultMultiPV
	}
	if mpv > s.cfg.MaxMultiPV {
		mpv = s.cfg.MaxMultiPV
	}
	if pos.LegalMoveCount > 0 && mpv > pos.LegalMoveCount {
		mpv = pos.LegalMoveCount
	}
	if mpv < 1 {
		mpv = 1
	}
	return mpv
}

func (s *Service) resolveMoveTime(requestedMs int) time.Duration {
	if requestedMs <= 0 {
		return s.cfg.DefaultMoveTime
	}
	d := time.Duration(requestedMs) * time.Millisecond
	if d < 100*time.Millisecond {
		return 100 * time.Millisecond
	}
	if d > s.cfg.MaxMoveTime {
		return s.cfg.MaxMoveTime
	}
	return d
}

func NormalizeLang(lang string) string {
	if strings.EqualFold(strings.TrimSpace(lang), "en") {
		return "en"
	}
	return "uz"
}
