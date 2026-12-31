package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"runtime"
	"strings"
	"time"

	"chessuz/backend/internal/engine"
)

type auditPos struct {
	ID       string
	Category string
	FEN      string
	Side     string
	Expected []string
	IsMate   bool
}

type timeControlSummary struct {
	EngineName      string  `json:"engineName"`
	MoveTimeMs      int     `json:"moveTimeMs"`
	Positions       int     `json:"positions"`
	AvgDepth        float64 `json:"avgDepth"`
	AvgNPS          int64   `json:"avgNps"`
	AvgFirstFrameMs float64 `json:"avgFirstFrameMs"`
	TacticalMatched int     `json:"tacticalMatched"`
	TacticalTotal   int     `json:"tacticalTotal"`
	MateSolved      int     `json:"mateSolved"`
	MateTotal       int     `json:"mateTotal"`
	Errors          int     `json:"errors"`
}

func representativeSuite() []auditPos {
	return []auditPos{
		{"OPN-01", "opening", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", "b", []string{"c7c5", "e7e5", "e7e6", "c7c6"}, false},
		{"OPN-02", "opening", "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3", "b", []string{"a7a6", "g8f6"}, false},
		{"MID-01", "middlegame", "r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 8", "w", []string{"d4c5", "f1e1", "d1e2"}, false},
		{"MID-02", "middlegame", "r2q1rk1/1p2bppp/p1n1pn2/2bp4/8/1PN1PN2/PBPPBPPP/R2Q1RK1 w - - 0 10", "w", []string{"c3a4", "d2d4"}, false},
		{"TAC-01", "tactical", "2rr3k/pp3pp1/1nnqbN1p/3pN3/2pP4/2P3Q1/PPB4P/R4RK1 w - - 0 1", "w", []string{"g3g6"}, false},
		{"TAC-02", "tactical", "r1bq2rk/pp3pbp/2p1p1pQ/7P/3P4/2PB1N2/PP3PPR/2KR4 w - - 0 1", "w", []string{"h6h7"}, false},
		{"TAC-03", "tactical", "2br2k1/2q3rn/p2NppQ1/2p1P3/Pp5R/4P3/1P3PPP/3R2K1 w - - 0 1", "w", []string{"h4h7"}, false},
		{"TAC-04", "tactical", "7k/5p1p/p2p1Pr1/1p4pQ/8/P1P5/2pr3P/2R2K2 w - - 0 1", "w", []string{"h5g6"}, false},
		{"END-01", "endgame", "8/1P6/8/8/8/7k/r7/1R4K1 w - - 0 1", "w", []string{"b7b8q"}, false},
		{"END-02", "endgame", "8/5pk1/8/5P2/6K1/8/8/8 w - - 0 1", "w", []string{"g4g5", "g4f4"}, false},
		{"MAT-01", "mate", "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1", "w", []string{"e1e8"}, true},
		{"MAT-02", "mate", "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4", "w", []string{"h5f7"}, true},
		{"DEF-01", "defensive", "r1bq1rk1/ppp2ppp/2n2n2/3p4/1b1P4/2NBPN2/PPP2PPP/R1BQK2R w KQ - 0 7", "w", []string{"e1g1", "a2a3", "c1d2"}, false},
		{"DEF-02", "defensive", "4r1k1/5ppp/8/8/8/5N2/5PPP/3R2K1 w - - 0 1", "w", []string{"d1e1", "g1f1", "h2h3", "g2g3"}, false},
	}
}

func runPass(binPath string, moveTimeMs int) (timeControlSummary, error) {
	w, err := engine.StartUCIWorker(engine.WorkerConfig{
		BinaryPath: binPath,
		Threads:    1,
		HashMB:     64,
	})
	if err != nil {
		return timeControlSummary{}, err
	}
	defer w.Close()

	suite := representativeSuite()
	out := timeControlSummary{
		EngineName: w.Identity().Name,
		MoveTimeMs: moveTimeMs,
		Positions:  len(suite),
	}

	var depthSum int64
	var npsSum int64
	var npsCount int64
	var firstMsSum int64

	for _, pos := range suite {
		if pos.Category == "tactical" {
			out.TacticalTotal++
		}
		if pos.IsMate {
			out.MateTotal++
		}

		ctx, cancel := context.WithTimeout(context.Background(), time.Duration(moveTimeMs+2500)*time.Millisecond)
		started := time.Now()
		gotFirst := false
		var firstMs int64

		fr, anErr := w.Analyze(ctx, engine.SearchRequest{
			FEN:        pos.FEN,
			SideToMove: pos.Side,
			MultiPV:    1,
			MoveTime:   time.Duration(moveTimeMs) * time.Millisecond,
		}, func(f engine.SearchFrame) {
			if !gotFirst {
				gotFirst = true
				firstMs = time.Since(started).Milliseconds()
			}
		})
		cancel()

		if anErr != nil {
			out.Errors++
			continue
		}
		if !gotFirst {
			firstMs = time.Since(started).Milliseconds()
		}
		firstMsSum += firstMs
		depthSum += int64(fr.Depth)
		if fr.NPS > 0 {
			npsSum += fr.NPS
			npsCount++
		}

		matched := false
		for _, exp := range pos.Expected {
			if strings.EqualFold(fr.BestMove, exp) {
				matched = true
				break
			}
		}
		if pos.Category == "tactical" && matched {
			out.TacticalMatched++
		}
		if pos.IsMate && matched && len(fr.Lines) > 0 && fr.Lines[0].Score.Kind == engine.ScoreMate {
			out.MateSolved++
		}
	}

	if out.Positions > 0 {
		out.AvgDepth = float64(depthSum) / float64(out.Positions)
		out.AvgFirstFrameMs = float64(firstMsSum) / float64(out.Positions)
	}
	if npsCount > 0 {
		out.AvgNPS = npsSum / npsCount
	}
	return out, nil
}

func main() {
	enginesFlag := flag.String("engines", "", "comma-separated engine paths")
	flag.Parse()

	paths := strings.Split(*enginesFlag, ",")
	timeControls := []int{100, 500, 1000}
	results := make([]timeControlSummary, 0, len(paths)*len(timeControls))

	for _, raw := range paths {
		p := strings.TrimSpace(raw)
		if p == "" {
			continue
		}
		for _, tc := range timeControls {
			res, err := runPass(p, tc)
			if err != nil {
				fmt.Fprintf(os.Stderr, "bench err %s (%dms): %v\n", p, tc, err)
				continue
			}
			results = append(results, res)
		}
	}

	payload := map[string]any{
		"timestamp": time.Now().UTC().Format(time.RFC3339),
		"cpuCount":  runtime.NumCPU(),
		"results":   results,
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	_ = enc.Encode(payload)
}
