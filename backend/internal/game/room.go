package game

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	nc "github.com/notnil/chess"
)

const (
	codeAlphabet       = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	codeLength         = 6
	maxRooms           = 20000
	roomIdleTTL        = 2 * time.Hour
	maxPlayerNameChars = 32
)

type Status string

const (
	StatusWaiting  Status = "waiting"
	StatusPlaying  Status = "playing"
	StatusFinished Status = "finished"
)

type Seat struct {
	Token     string `json:"-"`
	Name      string `json:"name"`
	Connected bool   `json:"connected"`
}

type MoveRecord struct {
	Ply  int    `json:"ply"`
	UCI  string `json:"uci"`
	SAN  string `json:"san"`
	From string `json:"from"`
	To   string `json:"to"`
	FEN  string `json:"fen"`
}

type CreateRoomRequest struct {
	InitialMs   int64  `json:"initialMs"`
	IncrementMs int64  `json:"incrementMs"`
	Color       string `json:"color"`
	PlayerName  string `json:"playerName"`
}

type CreateRoomResponse struct {
	Code        string       `json:"code"`
	PlayerToken string       `json:"playerToken"`
	Role        string       `json:"role"`
	State       RoomSnapshot `json:"state"`
}

type JoinRoomResponse struct {
	Code        string       `json:"code"`
	PlayerToken string       `json:"playerToken"`
	Role        string       `json:"role"`
	State       RoomSnapshot `json:"state"`
}

type RoomSnapshot struct {
	Code           string       `json:"code"`
	Status         Status       `json:"status"`
	FEN            string       `json:"fen"`
	PGN            string       `json:"pgn"`
	Turn           string       `json:"turn"`
	Moves          []MoveRecord `json:"moves"`
	InitialMs      int64        `json:"initialMs"`
	IncrementMs    int64        `json:"incrementMs"`
	WhiteTimeMs    int64        `json:"whiteTimeMs"`
	BlackTimeMs    int64        `json:"blackTimeMs"`
	ClockRunning   bool         `json:"clockRunning"`
	White          *Seat        `json:"white,omitempty"`
	Black          *Seat        `json:"black,omitempty"`
	Result         string       `json:"result"`
	Winner         string       `json:"winner,omitempty"`
	EndReason      string       `json:"endReason,omitempty"`
	DrawOfferBy    string       `json:"drawOfferBy,omitempty"`
	RematchBy      string       `json:"rematchBy,omitempty"`
	SpectatorCount int          `json:"spectatorCount"`
	YourRole       string       `json:"yourRole,omitempty"`
	ServerTimeMs   int64        `json:"serverTimeMs"`
}

type Subscriber struct {
	ID   string
	Role string
	Ch   chan RoomSnapshot
}

type Room struct {
	mu              sync.Mutex
	hasRunningClock atomic.Bool
	code            string
	status       Status
	engine       *nc.Game
	moves        []MoveRecord
	initialMs    int64
	incrementMs  int64
	whiteTimeMs  int64
	blackTimeMs  int64
	lastTickAt   time.Time
	clockRunning bool
	white        *Seat
	black        *Seat
	result       string
	winner       string
	endReason    string
	drawOfferBy  string
	rematchBy    string
	createdAt    time.Time
	updatedAt    time.Time
	subs         map[string]*Subscriber
}

type Manager struct {
	mu     sync.RWMutex
	rooms  map[string]*Room
	stopCh chan struct{}
	once   sync.Once
}

func NewManager() *Manager {
	m := &Manager{
		rooms:  make(map[string]*Room),
		stopCh: make(chan struct{}),
	}
	go m.runLoop()
	return m
}

func (m *Manager) Close() {
	m.once.Do(func() {
		close(m.stopCh)
	})
}

func (m *Manager) runLoop() {
	clockTicker := time.NewTicker(250 * time.Millisecond)
	cleanupTicker := time.NewTicker(5 * time.Minute)
	defer clockTicker.Stop()
	defer cleanupTicker.Stop()

	for {
		select {
		case <-m.stopCh:
			return
		case now := <-clockTicker.C:
			m.checkTimeouts(now)
		case now := <-cleanupTicker.C:
			m.cleanupIdle(now)
		}
	}
}

func (m *Manager) ActiveRoomCount() int {
	m.mu.RLock()
	n := len(m.rooms)
	m.mu.RUnlock()
	return n
}

func (m *Manager) checkTimeouts(now time.Time) {
	m.mu.RLock()
	rooms := make([]*Room, 0, len(m.rooms))
	for _, r := range m.rooms {
		if r.hasRunningClock.Load() {
			rooms = append(rooms, r)
		}
	}
	m.mu.RUnlock()

	for _, r := range rooms {
		r.mu.Lock()
		if r.status == StatusPlaying && r.clockRunning && r.initialMs > 0 {
			wMs, bMs := r.computeClocksLocked(now)
			if wMs <= 0 {
				r.whiteTimeMs = 0
				r.finishLocked("0-1", "b", "timeout", now)
				r.broadcastLocked(now)
			} else if bMs <= 0 {
				r.blackTimeMs = 0
				r.finishLocked("1-0", "w", "timeout", now)
				r.broadcastLocked(now)
			}
		}
		r.mu.Unlock()
	}
}

func (m *Manager) cleanupIdle(now time.Time) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for code, r := range m.rooms {
		r.mu.Lock()
		expired := len(r.subs) == 0 && now.Sub(r.updatedAt) > roomIdleTTL
		r.mu.Unlock()
		if expired {
			delete(m.rooms, code)
		}
	}
}

func (m *Manager) CreateRoom(req CreateRoomRequest) (*CreateRoomResponse, error) {
	initialMs := req.InitialMs
	if initialMs < 0 {
		initialMs = 0
	}
	if initialMs > 3*60*60*1000 {
		initialMs = 3 * 60 * 60 * 1000
	}
	incMs := req.IncrementMs
	if incMs < 0 {
		incMs = 0
	}
	if incMs > 180*1000 {
		incMs = 180 * 1000
	}

	role := resolveCreatorRole(req.Color)
	playerName := sanitizePlayerName(req.PlayerName, role)
	token := randomHex(16)
	now := time.Now()

	m.mu.Lock()
	if len(m.rooms) >= maxRooms {
		m.mu.Unlock()
		return nil, errors.New("room capacity reached")
	}
	code := m.uniqueCodeLocked()
	room := &Room{
		code:        code,
		status:      StatusWaiting,
		engine:      nc.NewGame(),
		moves:       make([]MoveRecord, 0, 64),
		initialMs:   initialMs,
		incrementMs: incMs,
		whiteTimeMs: initialMs,
		blackTimeMs: initialMs,
		result:      "*",
		createdAt:   now,
		updatedAt:   now,
		subs:        make(map[string]*Subscriber),
	}
	seat := &Seat{Token: token, Name: playerName}
	if role == "white" {
		room.white = seat
	} else {
		room.black = seat
	}
	m.rooms[code] = room
	m.mu.Unlock()

	room.mu.Lock()
	snap := room.snapshotLocked(role, now)
	room.mu.Unlock()

	return &CreateRoomResponse{
		Code:        code,
		PlayerToken: token,
		Role:        role,
		State:       snap,
	}, nil
}

func (m *Manager) GetRoom(code string) (*Room, error) {
	norm := strings.ToUpper(strings.TrimSpace(code))
	m.mu.RLock()
	r, ok := m.rooms[norm]
	m.mu.RUnlock()
	if !ok {
		return nil, errors.New("room not found")
	}
	return r, nil
}

func (m *Manager) GetRoomSnapshot(code string) (*RoomSnapshot, error) {
	r, err := m.GetRoom(code)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	r.mu.Lock()
	snap := r.snapshotLocked("", now)
	r.mu.Unlock()
	return &snap, nil
}

func (m *Manager) JoinRoom(code, token, playerName string) (*JoinRoomResponse, error) {
	r, err := m.GetRoom(code)
	if err != nil {
		return nil, err
	}
	now := time.Now()

	r.mu.Lock()
	defer r.mu.Unlock()

	if token != "" {
		if r.white != nil && r.white.Token == token {
			if name := strings.TrimSpace(playerName); name != "" {
				r.white.Name = sanitizePlayerName(name, "white")
			}
			return &JoinRoomResponse{
				Code:        r.code,
				PlayerToken: token,
				Role:        "white",
				State:       r.snapshotLocked("white", now),
			}, nil
		}
		if r.black != nil && r.black.Token == token {
			if name := strings.TrimSpace(playerName); name != "" {
				r.black.Name = sanitizePlayerName(name, "black")
			}
			return &JoinRoomResponse{
				Code:        r.code,
				PlayerToken: token,
				Role:        "black",
				State:       r.snapshotLocked("black", now),
			}, nil
		}
	}

	if r.white == nil {
		newToken := randomHex(16)
		r.white = &Seat{Token: newToken, Name: sanitizePlayerName(playerName, "white")}
		if r.black != nil && r.status == StatusWaiting {
			r.status = StatusPlaying
		}
		r.updatedAt = now
		r.broadcastLocked(now)
		return &JoinRoomResponse{
			Code:        r.code,
			PlayerToken: newToken,
			Role:        "white",
			State:       r.snapshotLocked("white", now),
		}, nil
	}

	if r.black == nil {
		newToken := randomHex(16)
		r.black = &Seat{Token: newToken, Name: sanitizePlayerName(playerName, "black")}
		if r.white != nil && r.status == StatusWaiting {
			r.status = StatusPlaying
		}
		r.updatedAt = now
		r.broadcastLocked(now)
		return &JoinRoomResponse{
			Code:        r.code,
			PlayerToken: newToken,
			Role:        "black",
			State:       r.snapshotLocked("black", now),
		}, nil
	}

	return &JoinRoomResponse{
		Code:        r.code,
		PlayerToken: "",
		Role:        "spectator",
		State:       r.snapshotLocked("spectator", now),
	}, nil
}

func (r *Room) Subscribe(token, playerName string) (*Subscriber, RoomSnapshot) {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	role := "spectator"
	if token != "" && r.white != nil && r.white.Token == token {
		role = "white"
		r.white.Connected = true
		if name := strings.TrimSpace(playerName); name != "" {
			r.white.Name = sanitizePlayerName(name, "white")
		}
	} else if token != "" && r.black != nil && r.black.Token == token {
		role = "black"
		r.black.Connected = true
		if name := strings.TrimSpace(playerName); name != "" {
			r.black.Name = sanitizePlayerName(name, "black")
		}
	}

	sub := &Subscriber{
		ID:   randomHex(8),
		Role: role,
		Ch:   make(chan RoomSnapshot, 32),
	}
	r.subs[sub.ID] = sub
	r.updatedAt = now
	r.broadcastLocked(now)
	return sub, r.snapshotLocked(role, now)
}

func (r *Room) Unsubscribe(sub *Subscriber) {
	if sub == nil {
		return
	}
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	delete(r.subs, sub.ID)
	r.syncConnectionFlagsLocked()
	r.updatedAt = now
	r.broadcastLocked(now)
}

func (r *Room) syncConnectionFlagsLocked() {
	whiteOnline := false
	blackOnline := false
	for _, s := range r.subs {
		if s.Role == "white" {
			whiteOnline = true
		} else if s.Role == "black" {
			blackOnline = true
		}
	}
	if r.white != nil {
		r.white.Connected = whiteOnline
	}
	if r.black != nil {
		r.black.Connected = blackOnline
	}
}

func (r *Room) MakeMove(token, uci string) error {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.status != StatusPlaying {
		return errors.New("game is not active")
	}

	role := r.roleForTokenLocked(token)
	turn := r.engine.Position().Turn()
	if (turn == nc.White && role != "white") || (turn == nc.Black && role != "black") {
		return errors.New("not your turn")
	}

	if r.clockRunning && r.initialMs > 0 {
		wMs, bMs := r.computeClocksLocked(now)
		r.whiteTimeMs = wMs
		r.blackTimeMs = bMs
		if turn == nc.White && r.whiteTimeMs <= 0 {
			r.whiteTimeMs = 0
			r.finishLocked("0-1", "b", "timeout", now)
			r.broadcastLocked(now)
			return errors.New("flag fell")
		}
		if turn == nc.Black && r.blackTimeMs <= 0 {
			r.blackTimeMs = 0
			r.finishLocked("1-0", "w", "timeout", now)
			r.broadcastLocked(now)
			return errors.New("flag fell")
		}
	}

	cleanUCI := strings.ToLower(strings.TrimSpace(uci))
	mv, err := nc.UCINotation{}.Decode(r.engine.Position(), cleanUCI)
	if err != nil {
		return errors.New("illegal move")
	}
	san := nc.AlgebraicNotation{}.Encode(r.engine.Position(), mv)
	if err := r.engine.Move(mv); err != nil {
		return errors.New("illegal move")
	}
	if !strings.HasSuffix(san, "#") && !strings.HasSuffix(san, "+") {
		if r.engine.Method() == nc.Checkmate {
			san += "#"
		} else if mv.HasTag(nc.Check) {
			san += "+"
		}
	}

	if r.clockRunning && r.initialMs > 0 {
		if turn == nc.White {
			r.whiteTimeMs += r.incrementMs
		} else {
			r.blackTimeMs += r.incrementMs
		}
		r.lastTickAt = now
	}

	rec := MoveRecord{
		Ply:  len(r.moves) + 1,
		UCI:  cleanUCI,
		SAN:  san,
		From: mv.S1().String(),
		To:   mv.S2().String(),
		FEN:  r.engine.Position().String(),
	}
	r.moves = append(r.moves, rec)
	r.drawOfferBy = ""
	r.updatedAt = now

	if r.initialMs > 0 && !r.clockRunning && len(r.moves) >= 2 {
		r.clockRunning = true
		r.hasRunningClock.Store(true)
		r.lastTickAt = now
	}

	r.evaluateOutcomeLocked(now)
	r.broadcastLocked(now)
	return nil
}

func (r *Room) Resign(token string) error {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.status != StatusPlaying {
		return errors.New("game is not active")
	}
	role := r.roleForTokenLocked(token)
	if role != "white" && role != "black" {
		return errors.New("only players can resign")
	}
	if r.clockRunning && r.initialMs > 0 {
		r.whiteTimeMs, r.blackTimeMs = r.computeClocksLocked(now)
	}
	if role == "white" {
		r.finishLocked("0-1", "b", "resign", now)
	} else {
		r.finishLocked("1-0", "w", "resign", now)
	}
	r.broadcastLocked(now)
	return nil
}

func (r *Room) OfferDraw(token string) error {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.status != StatusPlaying {
		return errors.New("game is not active")
	}
	role := r.roleForTokenLocked(token)
	if role != "white" && role != "black" {
		return errors.New("only players can offer draw")
	}
	if r.drawOfferBy != "" && r.drawOfferBy != role {
		if r.clockRunning && r.initialMs > 0 {
			r.whiteTimeMs, r.blackTimeMs = r.computeClocksLocked(now)
		}
		r.finishLocked("1/2-1/2", "", "draw_agreement", now)
		r.broadcastLocked(now)
		return nil
	}
	r.drawOfferBy = role
	r.updatedAt = now
	r.broadcastLocked(now)
	return nil
}

func (r *Room) AcceptDraw(token string) error {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.status != StatusPlaying {
		return errors.New("game is not active")
	}
	role := r.roleForTokenLocked(token)
	if role != "white" && role != "black" {
		return errors.New("only players can accept draw")
	}
	if r.drawOfferBy == "" || r.drawOfferBy == role {
		return errors.New("no opponent draw offer")
	}
	if r.clockRunning && r.initialMs > 0 {
		r.whiteTimeMs, r.blackTimeMs = r.computeClocksLocked(now)
	}
	r.finishLocked("1/2-1/2", "", "draw_agreement", now)
	r.broadcastLocked(now)
	return nil
}

func (r *Room) DeclineDraw(token string) error {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	role := r.roleForTokenLocked(token)
	if role != "white" && role != "black" {
		return errors.New("only players can decline draw")
	}
	if r.drawOfferBy != "" && r.drawOfferBy != role {
		r.drawOfferBy = ""
		r.updatedAt = now
		r.broadcastLocked(now)
	}
	return nil
}

func (r *Room) RequestRematch(token string) error {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.status != StatusFinished {
		return errors.New("game is not finished")
	}
	role := r.roleForTokenLocked(token)
	if role != "white" && role != "black" {
		return errors.New("only players can request rematch")
	}
	if r.rematchBy != "" && r.rematchBy != role {
		r.white, r.black = r.black, r.white
		for _, sub := range r.subs {
			if sub.Role == "white" {
				sub.Role = "black"
			} else if sub.Role == "black" {
				sub.Role = "white"
			}
		}
		r.engine = nc.NewGame()
		r.moves = make([]MoveRecord, 0, 64)
		r.whiteTimeMs = r.initialMs
		r.blackTimeMs = r.initialMs
		r.clockRunning = false
		r.hasRunningClock.Store(false)
		r.status = StatusPlaying
		r.result = "*"
		r.winner = ""
		r.endReason = ""
		r.drawOfferBy = ""
		r.rematchBy = ""
		r.updatedAt = now
		r.broadcastLocked(now)
		return nil
	}
	r.rematchBy = role
	r.updatedAt = now
	r.broadcastLocked(now)
	return nil
}

func (r *Room) evaluateOutcomeLocked(now time.Time) {
	outcome := r.engine.Outcome()
	if outcome != nc.NoOutcome {
		method := r.engine.Method()
		switch outcome {
		case nc.WhiteWon:
			r.finishLocked("1-0", "w", mapMethod(method), now)
		case nc.BlackWon:
			r.finishLocked("0-1", "b", mapMethod(method), now)
		case nc.Draw:
			r.finishLocked("1/2-1/2", "", mapMethod(method), now)
		}
		return
	}

	if r.isThreefoldRepetitionLocked() {
		r.finishLocked("1/2-1/2", "", "repetition", now)
		return
	}
}

func (r *Room) isThreefoldRepetitionLocked() bool {
	positions := r.engine.Positions()
	if len(positions) < 5 {
		return false
	}
	target := positionKey(positions[len(positions)-1].String())
	count := 0
	for _, pos := range positions {
		if positionKey(pos.String()) == target {
			count++
			if count >= 3 {
				return true
			}
		}
	}
	return false
}

func positionKey(fen string) string {
	parts := strings.Fields(fen)
	if len(parts) < 4 {
		return fen
	}
	return strings.Join(parts[:4], " ")
}

func mapMethod(m nc.Method) string {
	switch m {
	case nc.Checkmate:
		return "checkmate"
	case nc.Stalemate:
		return "stalemate"
	case nc.InsufficientMaterial:
		return "insufficient_material"
	case nc.FivefoldRepetition, nc.ThreefoldRepetition:
		return "repetition"
	case nc.SeventyFiveMoveRule, nc.FiftyMoveRule:
		return "fifty_move"
	default:
		return "draw"
	}
}

func (r *Room) finishLocked(result, winner, reason string, now time.Time) {
	r.status = StatusFinished
	r.clockRunning = false
	r.hasRunningClock.Store(false)
	r.result = result
	r.winner = winner
	r.endReason = reason
	r.drawOfferBy = ""
	r.updatedAt = now
}

func (r *Room) computeClocksLocked(now time.Time) (int64, int64) {
	wMs := r.whiteTimeMs
	bMs := r.blackTimeMs
	if !r.clockRunning || r.initialMs <= 0 || r.status != StatusPlaying {
		return wMs, bMs
	}
	elapsed := now.Sub(r.lastTickAt).Milliseconds()
	if elapsed < 0 {
		elapsed = 0
	}
	if r.engine.Position().Turn() == nc.White {
		wMs -= elapsed
		if wMs < 0 {
			wMs = 0
		}
	} else {
		bMs -= elapsed
		if bMs < 0 {
			bMs = 0
		}
	}
	return wMs, bMs
}

func (r *Room) roleForTokenLocked(token string) string {
	if token == "" {
		return "spectator"
	}
	if r.white != nil && r.white.Token == token {
		return "white"
	}
	if r.black != nil && r.black.Token == token {
		return "black"
	}
	return "spectator"
}

func (r *Room) buildPGNLocked() string {
	whiteName := "White"
	blackName := "Black"
	if r.white != nil && r.white.Name != "" {
		whiteName = r.white.Name
	}
	if r.black != nil && r.black.Name != "" {
		blackName = r.black.Name
	}

	var b strings.Builder
	fmt.Fprintf(&b, "[Event \"ChessUz Live\"]\n")
	fmt.Fprintf(&b, "[Site \"ChessUz\"]\n")
	fmt.Fprintf(&b, "[Date \"%s\"]\n", r.createdAt.UTC().Format("2006.01.02"))
	fmt.Fprintf(&b, "[White \"%s\"]\n", strings.ReplaceAll(whiteName, "\"", ""))
	fmt.Fprintf(&b, "[Black \"%s\"]\n", strings.ReplaceAll(blackName, "\"", ""))
	fmt.Fprintf(&b, "[Result \"%s\"]\n\n", r.result)

	for i, mv := range r.moves {
		if i%2 == 0 {
			fmt.Fprintf(&b, "%d. %s ", i/2+1, mv.SAN)
		} else {
			fmt.Fprintf(&b, "%s ", mv.SAN)
		}
	}
	b.WriteString(r.result)
	return strings.TrimSpace(b.String())
}

func (r *Room) snapshotLocked(role string, now time.Time) RoomSnapshot {
	wMs, bMs := r.computeClocksLocked(now)
	turn := "w"
	if r.engine.Position().Turn() == nc.Black {
		turn = "b"
	}
	spectators := 0
	for _, s := range r.subs {
		if s.Role == "spectator" {
			spectators++
		}
	}
	movesCopy := make([]MoveRecord, len(r.moves))
	copy(movesCopy, r.moves)

	var whiteCopy *Seat
	if r.white != nil {
		cp := *r.white
		whiteCopy = &cp
	}
	var blackCopy *Seat
	if r.black != nil {
		cp := *r.black
		blackCopy = &cp
	}

	pgn := ""
	if r.status == StatusFinished || role == "" {
		pgn = r.buildPGNLocked()
	}

	return RoomSnapshot{
		Code:           r.code,
		Status:         r.status,
		FEN:            r.engine.Position().String(),
		PGN:            pgn,
		Turn:           turn,
		Moves:          movesCopy,
		InitialMs:      r.initialMs,
		IncrementMs:    r.incrementMs,
		WhiteTimeMs:    wMs,
		BlackTimeMs:    bMs,
		ClockRunning:   r.clockRunning,
		White:          whiteCopy,
		Black:          blackCopy,
		Result:         r.result,
		Winner:         r.winner,
		EndReason:      r.endReason,
		DrawOfferBy:    r.drawOfferBy,
		RematchBy:      r.rematchBy,
		SpectatorCount: spectators,
		YourRole:       role,
		ServerTimeMs:   now.UnixMilli(),
	}
}

func (r *Room) broadcastLocked(now time.Time) {
	if len(r.subs) == 0 {
		return
	}
	base := r.snapshotLocked("broadcast", now)
	for _, sub := range r.subs {
		snap := base
		snap.YourRole = sub.Role
		select {
		case sub.Ch <- snap:
		default:
			select {
			case <-sub.Ch:
			default:
			}
			select {
			case sub.Ch <- snap:
			default:
			}
		}
	}
}

func (m *Manager) uniqueCodeLocked() string {
	for attempt := 0; attempt < 32; attempt++ {
		code := randomCode(codeLength)
		if _, exists := m.rooms[code]; !exists {
			return code
		}
	}
	return randomCode(codeLength + 2)
}

func randomCode(n int) string {
	buf := make([]byte, n)
	max := big.NewInt(int64(len(codeAlphabet)))
	for i := 0; i < n; i++ {
		num, err := rand.Int(rand.Reader, max)
		if err != nil {
			buf[i] = codeAlphabet[i%len(codeAlphabet)]
			continue
		}
		buf[i] = codeAlphabet[num.Int64()]
	}
	return string(buf)
}

func randomHex(numBytes int) string {
	b := make([]byte, numBytes)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

func resolveCreatorRole(color string) string {
	switch strings.ToLower(strings.TrimSpace(color)) {
	case "white", "w":
		return "white"
	case "black", "b":
		return "black"
	default:
		n, err := rand.Int(rand.Reader, big.NewInt(2))
		if err == nil && n.Int64() == 1 {
			return "black"
		}
		return "white"
	}
}

func sanitizePlayerName(raw, role string) string {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" {
		if role == "white" {
			return "Oqlar"
		}
		return "Qoralar"
	}
	runes := []rune(cleaned)
	if len(runes) > maxPlayerNameChars {
		cleaned = string(runes[:maxPlayerNameChars])
	}
	return cleaned
}
