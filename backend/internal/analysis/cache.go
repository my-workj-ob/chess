package analysis

import (
	"container/list"
	"fmt"
	"sync"
	"time"

	"chessuz/backend/internal/engine"
)

type cacheEntry struct {
	key       string
	frame     engine.SearchFrame
	multiPV   int
	expiresAt time.Time
}

type Cache struct {
	mu       sync.Mutex
	capacity int
	ttl      time.Duration
	items    map[string]*list.Element
	order    *list.List
}

func NewCache(capacity int, ttl time.Duration) *Cache {
	if capacity < 64 {
		capacity = 64
	}
	if ttl <= 0 {
		ttl = time.Hour
	}
	return &Cache{
		capacity: capacity,
		ttl:      ttl,
		items:    make(map[string]*list.Element, capacity),
		order:    list.New(),
	}
}

func cacheKey(configHash, normalizedFEN string, multiPV int) string {
	return fmt.Sprintf("%s|%s|mpv=%d", configHash, normalizedFEN, multiPV)
}

func (c *Cache) Get(configHash, normalizedFEN string, minDepth, multiPV int) (engine.SearchFrame, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	now := time.Now()
	for candidateMPV := multiPV; candidateMPV <= 5; candidateMPV++ {
		key := cacheKey(configHash, normalizedFEN, candidateMPV)
		elem, ok := c.items[key]
		if !ok {
			continue
		}
		entry := elem.Value.(*cacheEntry)
		if now.After(entry.expiresAt) {
			c.order.Remove(elem)
			delete(c.items, key)
			continue
		}
		if entry.frame.Depth < minDepth && !isShortMateFrame(entry.frame) {
			continue
		}
		c.order.MoveToFront(elem)
		cloned := cloneSearchFrame(entry.frame)
		if len(cloned.Lines) > multiPV {
			cloned.Lines = cloned.Lines[:multiPV]
		}
		return cloned, true
	}

	return engine.SearchFrame{}, false
}

func (c *Cache) Put(configHash, normalizedFEN string, multiPV, expectedLines int, frame engine.SearchFrame) {
	if !frame.Final || len(frame.Lines) == 0 {
		return
	}
	if expectedLines > 0 && len(frame.Lines) < expectedLines {
		return
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	key := cacheKey(configHash, normalizedFEN, multiPV)
	now := time.Now()
	if elem, ok := c.items[key]; ok {
		existing := elem.Value.(*cacheEntry)
		if now.Before(existing.expiresAt) {
			if existing.frame.Depth > frame.Depth {
				c.order.MoveToFront(elem)
				return
			}
			if existing.frame.Depth == frame.Depth && existing.frame.Nodes >= frame.Nodes {
				c.order.MoveToFront(elem)
				return
			}
		}
		existing.frame = cloneSearchFrame(frame)
		existing.expiresAt = now.Add(c.ttl)
		c.order.MoveToFront(elem)
		return
	}

	if c.order.Len() >= c.capacity {
		oldest := c.order.Back()
		if oldest != nil {
			oldEntry := oldest.Value.(*cacheEntry)
			delete(c.items, oldEntry.key)
			c.order.Remove(oldest)
		}
	}

	entry := &cacheEntry{
		key:       key,
		frame:     cloneSearchFrame(frame),
		multiPV:   multiPV,
		expiresAt: now.Add(c.ttl),
	}
	elem := c.order.PushFront(entry)
	c.items[key] = elem
}

func isShortMateFrame(frame engine.SearchFrame) bool {
	if len(frame.Lines) == 0 {
		return false
	}
	sc := frame.Lines[0].Score
	if sc.Kind != engine.ScoreMate {
		return false
	}
	v := sc.Value
	if v < 0 {
		v = -v
	}
	return v > 0 && v <= 2
}

func cloneSearchFrame(src engine.SearchFrame) engine.SearchFrame {
	dst := src
	if len(src.Lines) > 0 {
		dst.Lines = make([]engine.Line, len(src.Lines))
		for i, l := range src.Lines {
			lineCopy := l
			if l.WDL != nil {
				wdlCopy := *l.WDL
				lineCopy.WDL = &wdlCopy
			}
			if len(l.PVUCI) > 0 {
				lineCopy.PVUCI = append([]string(nil), l.PVUCI...)
			} else {
				lineCopy.PVUCI = []string{}
			}
			if len(l.PVSAN) > 0 {
				lineCopy.PVSAN = append([]string(nil), l.PVSAN...)
			} else {
				lineCopy.PVSAN = []string{}
			}
			dst.Lines[i] = lineCopy
		}
	}
	return dst
}
