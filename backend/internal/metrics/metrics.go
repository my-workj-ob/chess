package metrics

import (
	"runtime"
	"sync"
	"sync/atomic"
	"time"
)

type Snapshot struct {
	UptimeSeconds    int64   `json:"uptimeSeconds"`
	RequestsTotal    int64   `json:"requestsTotal"`
	ActiveAnalyses   int64   `json:"activeAnalyses"`
	CacheHits        int64   `json:"cacheHits"`
	CacheMisses      int64   `json:"cacheMisses"`
	CacheHitRate     float64 `json:"cacheHitRate"`
	DedupHits        int64   `json:"dedupHits"`
	TablebaseHits    int64   `json:"tablebaseHits"`
	AvgFirstFrameMs  int64   `json:"avgFirstFrameMs"`
	AvgCompletionMs  int64   `json:"avgCompletionMs"`
	PeakNPS          int64   `json:"peakNps"`
	PoolSize         int     `json:"poolSize"`
	PoolBusy         int     `json:"poolBusy"`
	PoolHealthy      int     `json:"poolHealthy"`
	EngineRestarts   int64   `json:"engineRestarts"`
	MemoryAllocBytes uint64  `json:"memoryAllocBytes"`
	MemorySysBytes   uint64  `json:"memorySysBytes"`
	Goroutines       int     `json:"goroutines"`
}

type Collector struct {
	startedAt         time.Time
	requestsTotal     atomic.Int64
	activeAnalyses    atomic.Int64
	cacheHits         atomic.Int64
	cacheMisses       atomic.Int64
	dedupHits         atomic.Int64
	tablebaseHits     atomic.Int64
	firstFrameTotalMs atomic.Int64
	firstFrameCount   atomic.Int64
	completionTotalMs atomic.Int64
	completionCount   atomic.Int64
	peakNPS           atomic.Int64
	engineRestarts    atomic.Int64
	memMu             sync.Mutex
	lastMemSample     time.Time
	cachedAlloc       uint64
	cachedSys         uint64
}

func NewCollector() *Collector {
	return &Collector{startedAt: time.Now()}
}

func (c *Collector) IncRequest() {
	c.requestsTotal.Add(1)
}

func (c *Collector) IncActive() {
	c.activeAnalyses.Add(1)
}

func (c *Collector) DecActive() {
	c.activeAnalyses.Add(-1)
}

func (c *Collector) IncCacheHit() {
	c.cacheHits.Add(1)
}

func (c *Collector) IncCacheMiss() {
	c.cacheMisses.Add(1)
}

func (c *Collector) IncDedupHit() {
	c.dedupHits.Add(1)
}

func (c *Collector) IncTablebaseHit() {
	c.tablebaseHits.Add(1)
}

func (c *Collector) IncEngineRestart() {
	c.engineRestarts.Add(1)
}

func (c *Collector) ObserveFirstFrame(d time.Duration) {
	c.firstFrameTotalMs.Add(d.Milliseconds())
	c.firstFrameCount.Add(1)
}

func (c *Collector) ObserveCompletion(d time.Duration) {
	c.completionTotalMs.Add(d.Milliseconds())
	c.completionCount.Add(1)
}

func (c *Collector) ObserveNPS(nps int64) {
	for {
		current := c.peakNPS.Load()
		if nps <= current {
			return
		}
		if c.peakNPS.CompareAndSwap(current, nps) {
			return
		}
	}
}

func (c *Collector) sampleMemory() (uint64, uint64) {
	c.memMu.Lock()
	defer c.memMu.Unlock()
	if time.Since(c.lastMemSample) < 5*time.Second && !c.lastMemSample.IsZero() {
		return c.cachedAlloc, c.cachedSys
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	c.cachedAlloc = mem.Alloc
	c.cachedSys = mem.Sys
	c.lastMemSample = time.Now()
	return c.cachedAlloc, c.cachedSys
}

func (c *Collector) Snapshot(poolSize, poolBusy, poolHealthy int) Snapshot {
	allocBytes, sysBytes := c.sampleMemory()

	hits := c.cacheHits.Load()
	misses := c.cacheMisses.Load()
	hitRate := 0.0
	if hits+misses > 0 {
		hitRate = float64(hits) / float64(hits+misses)
	}

	avgFirst := int64(0)
	if cnt := c.firstFrameCount.Load(); cnt > 0 {
		avgFirst = c.firstFrameTotalMs.Load() / cnt
	}

	avgComp := int64(0)
	if cnt := c.completionCount.Load(); cnt > 0 {
		avgComp = c.completionTotalMs.Load() / cnt
	}

	return Snapshot{
		UptimeSeconds:    int64(time.Since(c.startedAt).Seconds()),
		RequestsTotal:    c.requestsTotal.Load(),
		ActiveAnalyses:   c.activeAnalyses.Load(),
		CacheHits:        hits,
		CacheMisses:      misses,
		CacheHitRate:     hitRate,
		DedupHits:        c.dedupHits.Load(),
		TablebaseHits:    c.tablebaseHits.Load(),
		AvgFirstFrameMs:  avgFirst,
		AvgCompletionMs:  avgComp,
		PeakNPS:          c.peakNPS.Load(),
		PoolSize:         poolSize,
		PoolBusy:         poolBusy,
		PoolHealthy:      poolHealthy,
		EngineRestarts:   c.engineRestarts.Load(),
		MemoryAllocBytes: allocBytes,
		MemorySysBytes:   sysBytes,
		Goroutines:       runtime.NumGoroutine(),
	}
}
