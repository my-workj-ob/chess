package tablebase

import (
	"container/list"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

type MoveEntry struct {
	UCI      string `json:"uci"`
	SAN      string `json:"san"`
	Category string `json:"category"`
	DTM      *int   `json:"dtm,omitempty"`
	DTZ      *int   `json:"dtz,omitempty"`
}

type Result struct {
	Available     bool        `json:"available"`
	Source        string      `json:"source"`
	Category      string      `json:"category"`
	WhiteCategory string      `json:"whiteCategory"`
	DTM           *int        `json:"dtm,omitempty"`
	DTZ           *int        `json:"dtz,omitempty"`
	Checkmate     bool        `json:"checkmate"`
	Stalemate     bool        `json:"stalemate"`
	BestMoves     []MoveEntry `json:"bestMoves,omitempty"`
}

type lichessResponse struct {
	Category  string `json:"category"`
	DTM       *int   `json:"dtm"`
	DTZ       *int   `json:"dtz"`
	Checkmate bool   `json:"checkmate"`
	Stalemate bool   `json:"stalemate"`
	Moves     []struct {
		UCI      string `json:"uci"`
		SAN      string `json:"san"`
		Category string `json:"category"`
		DTM      *int   `json:"dtm"`
		DTZ      *int   `json:"dtz"`
	} `json:"moves"`
}

type lruEntry struct {
	key       string
	val       *Result
	expiresAt time.Time
}

type inflightCall struct {
	done chan struct{}
	res  *Result
}

type Client struct {
	enabled      bool
	baseURL      string
	timeout      time.Duration
	httpClient   *http.Client
	semaphore    chan struct{}
	mu           sync.Mutex
	cache        map[string]*list.Element
	order        *list.List
	maxEntries   int
	ttl          time.Duration
	inflight     map[string]*inflightCall
	cooldownTill time.Time
}

func NewClient(enabled bool, baseURL string, timeout time.Duration, maxEntries int) *Client {
	if maxEntries < 64 {
		maxEntries = 1024
	}
	if timeout <= 0 {
		timeout = 2500 * time.Millisecond
	}
	return &Client{
		enabled: enabled,
		baseURL: baseURL,
		timeout: timeout,
		httpClient: &http.Client{
			Timeout: timeout,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				return errors.New("redirects disabled for tablebase requests")
			},
		},
		semaphore:  make(chan struct{}, 1),
		cache:      make(map[string]*list.Element, maxEntries),
		order:      list.New(),
		maxEntries: maxEntries,
		ttl:        6 * time.Hour,
		inflight:   make(map[string]*inflightCall),
	}
}

func (c *Client) Probe(ctx context.Context, fen string, pieceCount int) *Result {
	if !c.enabled || pieceCount > 7 || pieceCount < 2 {
		return nil
	}

	c.mu.Lock()
	if elem, ok := c.cache[fen]; ok {
		entry := elem.Value.(*lruEntry)
		if time.Now().Before(entry.expiresAt) {
			c.order.MoveToFront(elem)
			cloned := cloneResult(entry.val)
			c.mu.Unlock()
			return cloned
		}
		c.order.Remove(elem)
		delete(c.cache, fen)
	}
	if time.Now().Before(c.cooldownTill) {
		c.mu.Unlock()
		return nil
	}
	if existing, ok := c.inflight[fen]; ok {
		c.mu.Unlock()
		select {
		case <-existing.done:
			return cloneResult(existing.res)
		case <-ctx.Done():
			return nil
		}
	}
	call := &inflightCall{done: make(chan struct{})}
	c.inflight[fen] = call
	c.mu.Unlock()

	detachedCtx, cancel := context.WithTimeout(context.Background(), c.timeout)
	res := c.fetchRemote(detachedCtx, fen)
	cancel()

	c.mu.Lock()
	call.res = res
	close(call.done)
	delete(c.inflight, fen)
	if res != nil {
		c.putCacheLocked(fen, res)
	}
	c.mu.Unlock()

	return cloneResult(res)
}

func (c *Client) fetchRemote(ctx context.Context, fen string) *Result {
	select {
	case c.semaphore <- struct{}{}:
		defer func() { <-c.semaphore }()
	case <-ctx.Done():
		return nil
	}

	endpoint := fmt.Sprintf("%s?fen=%s", c.baseURL, url.QueryEscape(fen))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "MiraChess-Analysis/1.0")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests {
		c.mu.Lock()
		c.cooldownTill = time.Now().Add(60 * time.Second)
		c.mu.Unlock()
		return nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil
	}

	limited := io.LimitReader(resp.Body, 1<<20)
	var parsed lichessResponse
	if err := json.NewDecoder(limited).Decode(&parsed); err != nil {
		return nil
	}

	limit := len(parsed.Moves)
	if limit > 5 {
		limit = 5
	}
	moves := make([]MoveEntry, 0, limit)
	for i := 0; i < limit; i++ {
		m := parsed.Moves[i]
		moves = append(moves, MoveEntry{
			UCI:      m.UCI,
			SAN:      m.SAN,
			Category: m.Category,
			DTM:      m.DTM,
			DTZ:      m.DTZ,
		})
	}

	return &Result{
		Available:     true,
		Source:        "syzygy-7pc",
		Category:      parsed.Category,
		WhiteCategory: normalizeCategoryToWhite(parsed.Category, fen),
		DTM:           parsed.DTM,
		DTZ:           parsed.DTZ,
		Checkmate:     parsed.Checkmate,
		Stalemate:     parsed.Stalemate,
		BestMoves:     moves,
	}
}

func normalizeCategoryToWhite(category, fen string) string {
	fields := strings.Fields(fen)
	isBlack := len(fields) >= 2 && fields[1] == "b"

	switch category {
	case "win":
		if isBlack {
			return "black_win"
		}
		return "white_win"
	case "loss":
		if isBlack {
			return "white_win"
		}
		return "black_win"
	case "cursed-win", "blessed-loss", "draw":
		return "draw"
	default:
		return category
	}
}

func (c *Client) putCacheLocked(key string, val *Result) {
	now := time.Now()
	if elem, exists := c.cache[key]; exists {
		entry := elem.Value.(*lruEntry)
		entry.val = cloneResult(val)
		entry.expiresAt = now.Add(c.ttl)
		c.order.MoveToFront(elem)
		return
	}
	if c.order.Len() >= c.maxEntries {
		oldest := c.order.Back()
		if oldest != nil {
			oldEntry := oldest.Value.(*lruEntry)
			delete(c.cache, oldEntry.key)
			c.order.Remove(oldest)
		}
	}
	elem := c.order.PushFront(&lruEntry{
		key:       key,
		val:       cloneResult(val),
		expiresAt: now.Add(c.ttl),
	})
	c.cache[key] = elem
}

func cloneResult(src *Result) *Result {
	if src == nil {
		return nil
	}
	dst := *src
	if src.DTM != nil {
		v := *src.DTM
		dst.DTM = &v
	}
	if src.DTZ != nil {
		v := *src.DTZ
		dst.DTZ = &v
	}
	if len(src.BestMoves) > 0 {
		dst.BestMoves = make([]MoveEntry, len(src.BestMoves))
		for i, m := range src.BestMoves {
			mc := m
			if m.DTM != nil {
				v := *m.DTM
				mc.DTM = &v
			}
			if m.DTZ != nil {
				v := *m.DTZ
				mc.DTZ = &v
			}
			dst.BestMoves[i] = mc
		}
	}
	return &dst
}
