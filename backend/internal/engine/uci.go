package engine

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os/exec"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type WorkerConfig struct {
	BinaryPath string
	Threads    int
	HashMB     int
	SyzygyPath string
}

type boundedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
	max int
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.buf.Len()+len(p) > b.max {
		b.buf.Reset()
	}
	if len(p) > b.max {
		p = p[len(p)-b.max:]
	}
	return b.buf.Write(p)
}

func (b *boundedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return strings.TrimSpace(b.buf.String())
}

type UCIWorker struct {
	cfg         WorkerConfig
	cmd         *exec.Cmd
	stdin       io.WriteCloser
	stderr      *boundedBuffer
	lines       chan string
	done        chan struct{}
	pumpDone    chan struct{}
	identity    Identity
	supportsWDL bool
	mu          sync.Mutex
	closed      bool
	lastMPV     int
	lastGameKey string
}

func StartUCIWorker(cfg WorkerConfig) (*UCIWorker, error) {
	cmd := exec.Command(cfg.BinaryPath)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, fmt.Errorf("stdin pipe failed: %w", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("stdout pipe failed: %w", err)
	}
	stderrBuf := &boundedBuffer{max: 2048}
	cmd.Stderr = stderrBuf

	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start engine binary: %w", err)
	}

	w := &UCIWorker{
		cfg:      cfg,
		cmd:      cmd,
		stdin:    stdin,
		stderr:   stderrBuf,
		lines:    make(chan string, 1024),
		done:     make(chan struct{}),
		pumpDone: make(chan struct{}),
		identity: Identity{
			BinaryPath: cfg.BinaryPath,
			Threads:    cfg.Threads,
			HashMB:     cfg.HashMB,
			SyzygyPath: cfg.SyzygyPath,
		},
		lastMPV: 1,
	}

	go w.pumpStdout(stdout)

	if err := w.initialize(); err != nil {
		_ = w.Close()
		return nil, err
	}

	w.identity.ConfigHash = fmt.Sprintf("%s|t=%d|h=%d|syz=%v",
		w.identity.Name, cfg.Threads, cfg.HashMB, strings.TrimSpace(cfg.SyzygyPath) != "")

	return w, nil
}

func (w *UCIWorker) pumpStdout(r io.Reader) {
	defer close(w.pumpDone)
	defer close(w.lines)

	scanner := bufio.NewScanner(r)
	buf := make([]byte, 0, 64*1024)
	scanner.Buffer(buf, 1024*1024)
	for scanner.Scan() {
		text := scanner.Text()
		select {
		case w.lines <- text:
		case <-w.done:
			return
		}
	}
	if err := scanner.Err(); err != nil {
		select {
		case <-w.done:
		default:
			log.Printf("engine stdout scanner error: %v", err)
		}
	}
}

func (w *UCIWorker) initialize() error {
	if err := w.send("uci"); err != nil {
		return err
	}
	timeout := time.NewTimer(10 * time.Second)
	defer timeout.Stop()

	for {
		select {
		case line, ok := <-w.lines:
			if !ok {
				return fmt.Errorf("engine terminated during uci handshake: %s", w.stderr.String())
			}
			if strings.HasPrefix(line, "id name ") {
				w.identity.Name = strings.TrimSpace(strings.TrimPrefix(line, "id name "))
			} else if strings.HasPrefix(line, "id author ") {
				w.identity.Author = strings.TrimSpace(strings.TrimPrefix(line, "id author "))
			} else if strings.Contains(line, "option name UCI_ShowWDL") {
				w.supportsWDL = true
			} else if line == "uciok" {
				goto configured
			}
		case <-timeout.C:
			return errors.New("timeout waiting for uciok")
		}
	}

configured:
	if err := w.send(fmt.Sprintf("setoption name Threads value %d", w.cfg.Threads)); err != nil {
		return err
	}
	if err := w.send(fmt.Sprintf("setoption name Hash value %d", w.cfg.HashMB)); err != nil {
		return err
	}
	if w.supportsWDL {
		if err := w.send("setoption name UCI_ShowWDL value true"); err != nil {
			return err
		}
	}
	if strings.TrimSpace(w.cfg.SyzygyPath) != "" {
		if err := w.send(fmt.Sprintf("setoption name SyzygyPath value %s", w.cfg.SyzygyPath)); err != nil {
			return err
		}
	}
	return w.waitReady(10 * time.Second)
}

func (w *UCIWorker) Identity() Identity {
	return w.identity
}

func (w *UCIWorker) Healthy() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.closed {
		return false
	}
	return w.waitReady(2 * time.Second) == nil
}

func (w *UCIWorker) Analyze(ctx context.Context, req SearchRequest, onFrame FrameHandler) (SearchFrame, error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	if w.closed {
		return SearchFrame{}, errors.New("worker closed")
	}

	w.drainPendingLines()

	if req.GameKey != "" && req.GameKey != w.lastGameKey {
		if err := w.send("ucinewgame"); err != nil {
			return SearchFrame{}, err
		}
		if err := w.waitReady(5 * time.Second); err != nil {
			return SearchFrame{}, err
		}
		w.lastGameKey = req.GameKey
	}

	multiPV := req.MultiPV
	if multiPV < 1 {
		multiPV = 1
	}
	if multiPV != w.lastMPV {
		if err := w.send(fmt.Sprintf("setoption name MultiPV value %d", multiPV)); err != nil {
			return SearchFrame{}, err
		}
		if err := w.waitReady(5 * time.Second); err != nil {
			return SearchFrame{}, err
		}
		w.lastMPV = multiPV
	}

	posCmd, err := buildPositionCommand(req)
	if err != nil {
		return SearchFrame{}, err
	}
	if err := w.send(posCmd); err != nil {
		return SearchFrame{}, err
	}

	goCmd := buildGoCommand(req)
	if err := w.send(goCmd); err != nil {
		return SearchFrame{}, err
	}

	lineMap := make(map[int]Line, multiPV)
	latestFrame := SearchFrame{FEN: req.FEN}
	lastEmit := time.Time{}
	lastEmitDepth := 0
	lastHashFull := 0
	stopped := false
	isBlackTurn := req.SideToMove == "b"

	for {
		select {
		case <-ctx.Done():
			if !stopped {
				stopped = true
				_ = w.send("stop")
			}
			finalFrame, drainErr := w.drainUntilBestMove(latestFrame, lineMap, multiPV, lastHashFull, isBlackTurn, 1500*time.Millisecond)
			if drainErr != nil {
				return finalFrame, drainErr
			}
			return finalFrame, ctx.Err()

		case raw, ok := <-w.lines:
			if !ok {
				if errText := w.stderr.String(); errText != "" {
					log.Printf("engine stderr on exit: %s", errText)
				}
				return latestFrame, errors.New("engine process exited unexpectedly")
			}
			if strings.HasPrefix(raw, "info ") {
				parsed, hashFull, ok := parseInfoLine(raw, isBlackTurn)
				if !ok || parsed.Rank > multiPV {
					continue
				}
				if hashFull > 0 {
					lastHashFull = hashFull
				}
				lineMap[parsed.Rank] = parsed
				latestFrame = assembleFrame(req.FEN, lineMap, lastHashFull, false)

				shouldEmit := false
				if len(lineMap) >= multiPV && latestFrame.Depth > lastEmitDepth {
					if parsed.Rank == multiPV || time.Since(lastEmit) >= 35*time.Millisecond || latestFrame.Depth <= 6 {
						shouldEmit = true
					}
				} else if len(lineMap) > 0 && time.Since(lastEmit) >= 85*time.Millisecond {
					shouldEmit = true
				}

				if shouldEmit && onFrame != nil {
					lastEmit = time.Now()
					lastEmitDepth = latestFrame.Depth
					onFrame(latestFrame)
				}
			} else if strings.HasPrefix(raw, "bestmove ") {
				parts := strings.Fields(raw)
				bestMove := ""
				if len(parts) >= 2 && parts[1] != "(none)" {
					bestMove = parts[1]
				}
				latestFrame = assembleFrame(req.FEN, lineMap, lastHashFull, true)
				if bestMove != "" {
					latestFrame.BestMove = bestMove
				}
				if onFrame != nil {
					onFrame(latestFrame)
				}
				return latestFrame, nil
			}
		}
	}
}

func (w *UCIWorker) drainPendingLines() {
	for {
		select {
		case _, ok := <-w.lines:
			if !ok {
				return
			}
		default:
			return
		}
	}
}

func (w *UCIWorker) drainUntilBestMove(current SearchFrame, lineMap map[int]Line, multiPV, lastHashFull int, isBlackTurn bool, timeout time.Duration) (SearchFrame, error) {
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	for {
		select {
		case raw, ok := <-w.lines:
			if !ok {
				return current, errors.New("engine closed while stopping")
			}
			if strings.HasPrefix(raw, "info ") {
				if parsed, hashFull, ok := parseInfoLine(raw, isBlackTurn); ok && parsed.Rank <= multiPV {
					if hashFull > 0 {
						lastHashFull = hashFull
					}
					lineMap[parsed.Rank] = parsed
					current = assembleFrame(current.FEN, lineMap, lastHashFull, false)
				}
			} else if strings.HasPrefix(raw, "bestmove ") {
				parts := strings.Fields(raw)
				if len(parts) >= 2 && parts[1] != "(none)" {
					current.BestMove = parts[1]
				}
				return current, nil
			}
		case <-timer.C:
			return current, errors.New("engine did not acknowledge stop in time")
		}
	}
}

func (w *UCIWorker) waitReady(timeout time.Duration) error {
	if err := w.send("isready"); err != nil {
		return err
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	for {
		select {
		case line, ok := <-w.lines:
			if !ok {
				return errors.New("engine closed during isready")
			}
			if line == "readyok" {
				return nil
			}
		case <-timer.C:
			return errors.New("timeout waiting for readyok")
		}
	}
}

func (w *UCIWorker) send(cmd string) error {
	if strings.ContainsAny(cmd, "\r\n") {
		return errors.New("illegal control characters in UCI command")
	}
	_, err := io.WriteString(w.stdin, cmd+"\n")
	return err
}

func (w *UCIWorker) Close() error {
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		return nil
	}
	w.closed = true
	_ = w.send("quit")
	_ = w.stdin.Close()
	close(w.done)
	w.mu.Unlock()

	select {
	case <-w.pumpDone:
	case <-time.After(1200 * time.Millisecond):
		if w.cmd.Process != nil {
			_ = w.cmd.Process.Kill()
		}
		<-w.pumpDone
	}

	_ = w.cmd.Wait()
	return nil
}

func buildPositionCommand(req SearchRequest) (string, error) {
	if strings.ContainsAny(req.FEN, "\r\n") || strings.ContainsAny(req.StartFEN, "\r\n") {
		return "", errors.New("invalid FEN characters")
	}
	if req.StartFEN != "" && len(req.MovesUCI) > 0 {
		for _, mv := range req.MovesUCI {
			if len(mv) < 4 || len(mv) > 5 || strings.ContainsAny(mv, " \t\r\n") {
				return "", errors.New("invalid UCI move in history")
			}
		}
		return "position fen " + req.StartFEN + " moves " + strings.Join(req.MovesUCI, " "), nil
	}
	return "position fen " + req.FEN, nil
}

func buildGoCommand(req SearchRequest) string {
	var parts []string
	parts = append(parts, "go")
	if req.Depth > 0 {
		parts = append(parts, "depth", strconv.Itoa(req.Depth))
	}
	if req.Nodes > 0 {
		parts = append(parts, "nodes", strconv.FormatInt(req.Nodes, 10))
	}
	if req.MoveTime > 0 {
		parts = append(parts, "movetime", strconv.FormatInt(req.MoveTime.Milliseconds(), 10))
	}
	if len(parts) == 1 {
		parts = append(parts, "depth", "16")
	}
	return strings.Join(parts, " ")
}

func parseInfoLine(raw string, isBlackTurn bool) (Line, int, bool) {
	tokens := strings.Fields(raw)
	if len(tokens) < 4 {
		return Line{}, 0, false
	}

	line := Line{Rank: 1}
	hasScore := false
	hasPV := false
	hashFull := 0

	for i := 1; i < len(tokens); i++ {
		switch tokens[i] {
		case "depth":
			if i+1 < len(tokens) {
				line.Depth, _ = strconv.Atoi(tokens[i+1])
				i++
			}
		case "seldepth":
			if i+1 < len(tokens) {
				line.SelDepth, _ = strconv.Atoi(tokens[i+1])
				i++
			}
		case "multipv":
			if i+1 < len(tokens) {
				line.Rank, _ = strconv.Atoi(tokens[i+1])
				i++
			}
		case "score":
			if i+2 < len(tokens) {
				kind := tokens[i+1]
				val, err := strconv.Atoi(tokens[i+2])
				if err == nil {
					if isBlackTurn {
						val = -val
					}
					if kind == "cp" {
						line.Score = Score{Kind: ScoreCP, Value: val}
						hasScore = true
					} else if kind == "mate" {
						line.Score = Score{Kind: ScoreMate, Value: val}
						hasScore = true
					}
				}
				i += 2
			}
		case "wdl":
			if i+3 < len(tokens) {
				win, err1 := strconv.Atoi(tokens[i+1])
				draw, err2 := strconv.Atoi(tokens[i+2])
				loss, err3 := strconv.Atoi(tokens[i+3])
				if err1 == nil && err2 == nil && err3 == nil {
					if isBlackTurn {
						line.WDL = &WDL{WhiteWin: loss, Draw: draw, BlackWin: win}
					} else {
						line.WDL = &WDL{WhiteWin: win, Draw: draw, BlackWin: loss}
					}
				}
				i += 3
			}
		case "nodes":
			if i+1 < len(tokens) {
				line.Nodes, _ = strconv.ParseInt(tokens[i+1], 10, 64)
				i++
			}
		case "nps":
			if i+1 < len(tokens) {
				line.NPS, _ = strconv.ParseInt(tokens[i+1], 10, 64)
				i++
			}
		case "hashfull":
			if i+1 < len(tokens) {
				hashFull, _ = strconv.Atoi(tokens[i+1])
				i++
			}
		case "tbhits":
			if i+1 < len(tokens) {
				line.TBHits, _ = strconv.ParseInt(tokens[i+1], 10, 64)
				i++
			}
		case "time":
			if i+1 < len(tokens) {
				line.TimeMs, _ = strconv.ParseInt(tokens[i+1], 10, 64)
				i++
			}
		case "pv":
			if i+1 < len(tokens) {
				line.PVUCI = append([]string(nil), tokens[i+1:]...)
				hasPV = len(line.PVUCI) > 0
			}
			i = len(tokens)
		case "upperbound", "lowerbound":
			return Line{}, 0, false
		}
	}

	if !hasScore || !hasPV {
		return Line{}, 0, false
	}
	return line, hashFull, true
}

func assembleFrame(fen string, lineMap map[int]Line, hashFull int, final bool) SearchFrame {
	lines := make([]Line, 0, len(lineMap))
	for _, l := range lineMap {
		lines = append(lines, l)
	}
	sort.Slice(lines, func(i, j int) bool {
		return lines[i].Rank < lines[j].Rank
	})

	frame := SearchFrame{
		FEN:      fen,
		HashFull: hashFull,
		Lines:    lines,
		Final:    final,
	}

	minDepth := 0
	for i, l := range lines {
		if i == 0 || l.Depth < minDepth {
			minDepth = l.Depth
		}
		if l.SelDepth > frame.SelDepth {
			frame.SelDepth = l.SelDepth
		}
		if l.Nodes > frame.Nodes {
			frame.Nodes = l.Nodes
		}
		if l.NPS > frame.NPS {
			frame.NPS = l.NPS
		}
		if l.TimeMs > frame.TimeMs {
			frame.TimeMs = l.TimeMs
		}
		if l.TBHits > frame.TBHits {
			frame.TBHits = l.TBHits
		}
	}
	frame.Depth = minDepth

	if len(lines) > 0 && len(lines[0].PVUCI) > 0 {
		frame.BestMove = lines[0].PVUCI[0]
	}

	return frame
}
