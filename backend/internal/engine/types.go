package engine

import (
	"context"
	"time"
)

type ScoreKind string

const (
	ScoreCP   ScoreKind = "cp"
	ScoreMate ScoreKind = "mate"
)

type Score struct {
	Kind  ScoreKind `json:"kind"`
	Value int       `json:"value"`
}

type WDL struct {
	WhiteWin int `json:"whiteWin"`
	Draw     int `json:"draw"`
	BlackWin int `json:"blackWin"`
}

type Line struct {
	Rank     int      `json:"rank"`
	Depth    int      `json:"depth"`
	SelDepth int      `json:"selDepth"`
	Score    Score    `json:"score"`
	WDL      *WDL     `json:"wdl,omitempty"`
	Nodes    int64    `json:"nodes"`
	NPS      int64    `json:"nps"`
	TimeMs   int64    `json:"timeMs"`
	TBHits   int64    `json:"tbHits"`
	PVUCI    []string `json:"pvUci"`
	PVSAN    []string `json:"pvSan,omitempty"`
}

type SearchFrame struct {
	FEN      string `json:"fen"`
	Depth    int    `json:"depth"`
	SelDepth int    `json:"selDepth"`
	Nodes    int64  `json:"nodes"`
	NPS      int64  `json:"nps"`
	TimeMs   int64  `json:"timeMs"`
	HashFull int    `json:"hashFull"`
	TBHits   int64  `json:"tbHits"`
	BestMove string `json:"bestMove,omitempty"`
	Lines    []Line `json:"lines"`
	Final    bool   `json:"final"`
}

type SearchRequest struct {
	FEN        string
	StartFEN   string
	MovesUCI   []string
	GameKey    string
	SideToMove string
	Depth      int
	Nodes      int64
	MultiPV    int
	MoveTime   time.Duration
}

type Identity struct {
	Name       string `json:"name"`
	Author     string `json:"author"`
	BinaryPath string `json:"-"`
	Threads    int    `json:"threads"`
	HashMB     int    `json:"hashMb"`
	SyzygyPath string `json:"-"`
	ConfigHash string `json:"-"`
}

type FrameHandler func(frame SearchFrame)

type Provider interface {
	Identity() Identity
	Analyze(ctx context.Context, req SearchRequest, onFrame FrameHandler) (SearchFrame, error)
	PoolStats() (size int, busy int, healthy int)
	Close() error
}
