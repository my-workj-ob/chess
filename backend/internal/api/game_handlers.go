package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"

	"chessuz/backend/internal/game"
)

type wsGameInbound struct {
	Type         string `json:"type"`
	UCI          string `json:"uci,omitempty"`
	ClientTimeMs int64  `json:"clientTimeMs,omitempty"`
}

type wsGameOutbound struct {
	Type         string             `json:"type"`
	State        *game.RoomSnapshot `json:"state,omitempty"`
	Error        string             `json:"error,omitempty"`
	ClientTimeMs int64              `json:"clientTimeMs,omitempty"`
	ServerTimeMs int64              `json:"serverTimeMs,omitempty"`
}

type joinGamePayload struct {
	PlayerToken string `json:"playerToken,omitempty"`
	PlayerName  string `json:"playerName,omitempty"`
}

func (s *Server) handleCreateGame(w http.ResponseWriter, r *http.Request) {
	var req game.CreateRoomRequest
	if r.Body != nil {
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16*1024))
		if err := dec.Decode(&req); err != nil && err.Error() != "EOF" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid game payload"})
			return
		}
	}

	if user, err := s.resolveRequestUser(r); err == nil && user != nil {
		req.UserID = user.ID
		req.PlayerElo = user.Elo
		if strings.TrimSpace(req.PlayerName) == "" {
			req.PlayerName = user.DisplayName
		}
	}

	resp, err := s.rooms.CreateRoom(req)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleListOpenGames(w http.ResponseWriter, r *http.Request) {
	rooms := s.rooms.ListOpenRooms()
	writeJSON(w, http.StatusOK, map[string]any{
		"rooms":        rooms,
		"serverTimeMs": time.Now().UnixMilli(),
	})
}

func (s *Server) handleCancelGame(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	var payload struct {
		PlayerToken string `json:"playerToken"`
	}
	if r.Body != nil {
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&payload)
	}
	ok := s.rooms.CancelWaitingRoom(code, strings.TrimSpace(payload.PlayerToken))
	writeJSON(w, http.StatusOK, map[string]bool{"cancelled": ok})
}

func (s *Server) handleLobbyWebSocket(w http.ResponseWriter, r *http.Request) {
	ip := s.limiter.ExtractClientIP(r)
	if !s.acquireWSSlot(ip) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many websocket connections"})
		return
	}
	defer s.releaseWSSlot(ip)

	origin := r.Header.Get("Origin")
	if origin != "" && !s.isOriginAllowed(origin, r.Host) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "origin not allowed"})
		return
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: s.allowedOriginPatterns(r.Host),
	})
	if err != nil {
		return
	}
	defer conn.Close(websocket.StatusNormalClosure, "closed")
	conn.SetReadLimit(4096)

	subID, ch := s.rooms.SubscribeLobby()
	defer s.rooms.UnsubscribeLobby(subID)

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	var writeMu sync.Mutex
	sendJSON := func(payload any) error {
		raw, mErr := json.Marshal(payload)
		if mErr != nil {
			return mErr
		}
		writeMu.Lock()
		defer writeMu.Unlock()
		wCtx, wCancel := context.WithTimeout(ctx, 4*time.Second)
		defer wCancel()
		return conn.Write(wCtx, websocket.MessageText, raw)
	}

	_ = sendJSON(map[string]any{
		"type":  "snapshot",
		"rooms": s.rooms.ListOpenRooms(),
	})

	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case ev := <-ch:
				if err := sendJSON(ev); err != nil {
					cancel()
					return
				}
			}
		}
	}()

	for {
		if _, _, readErr := conn.Read(ctx); readErr != nil {
			return
		}
	}
}

func (s *Server) handleGetGame(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	snap, err := s.rooms.GetRoomSnapshot(code)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, snap)
}

func (s *Server) handleJoinGame(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	var payload joinGamePayload
	if r.Body != nil {
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16*1024))
		_ = dec.Decode(&payload)
	}
	userID := ""
	var elo *int
	playerName := payload.PlayerName
	if user, err := s.resolveRequestUser(r); err == nil && user != nil {
		userID = user.ID
		elo = user.Elo
		if strings.TrimSpace(playerName) == "" {
			playerName = user.DisplayName
		}
	}
	resp, err := s.rooms.JoinRoomWithIdentity(code, strings.TrimSpace(payload.PlayerToken), playerName, userID, elo)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleGameWebSocket(w http.ResponseWriter, r *http.Request) {
	ip := s.limiter.ExtractClientIP(r)
	if !s.acquireWSSlot(ip) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many websocket connections"})
		return
	}
	defer s.releaseWSSlot(ip)

	code := r.PathValue("code")
	room, err := s.rooms.GetRoom(code)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "room not found"})
		return
	}

	origin := r.Header.Get("Origin")
	if origin != "" && !s.isOriginAllowed(origin, r.Host) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "origin not allowed"})
		return
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: s.allowedOriginPatterns(r.Host),
	})
	if err != nil {
		return
	}
	defer conn.Close(websocket.StatusNormalClosure, "closed")
	conn.SetReadLimit(16 * 1024)

	token := strings.TrimSpace(r.URL.Query().Get("token"))
	playerName := strings.TrimSpace(r.URL.Query().Get("name"))
	sub, initial := room.Subscribe(token, playerName)
	defer room.Unsubscribe(sub)

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	var writeMu sync.Mutex
	sendJSON := func(msg wsGameOutbound) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		payload, marshalErr := json.Marshal(msg)
		if marshalErr != nil {
			return marshalErr
		}
		writeCtx, wCancel := context.WithTimeout(ctx, 5*time.Second)
		defer wCancel()
		return conn.Write(writeCtx, websocket.MessageText, payload)
	}

	_ = sendJSON(wsGameOutbound{
		Type:         "state",
		State:        &initial,
		ServerTimeMs: time.Now().UnixMilli(),
	})

	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case snap := <-sub.Ch:
				snapCopy := snap
				if err := sendJSON(wsGameOutbound{
					Type:         "state",
					State:        &snapCopy,
					ServerTimeMs: time.Now().UnixMilli(),
				}); err != nil {
					cancel()
					return
				}
			}
		}
	}()

	for {
		_, data, readErr := conn.Read(ctx)
		if readErr != nil {
			return
		}
		var in wsGameInbound
		if err := json.Unmarshal(data, &in); err != nil {
			_ = sendJSON(wsGameOutbound{Type: "error", Error: "invalid message"})
			continue
		}

		switch in.Type {
		case "ping":
			_ = sendJSON(wsGameOutbound{
				Type:         "pong",
				ClientTimeMs: in.ClientTimeMs,
				ServerTimeMs: time.Now().UnixMilli(),
			})
		case "move":
			if err := room.MakeMove(token, in.UCI); err != nil {
				_ = sendJSON(wsGameOutbound{Type: "error", Error: err.Error()})
			}
		case "resign":
			if err := room.Resign(token); err != nil {
				_ = sendJSON(wsGameOutbound{Type: "error", Error: err.Error()})
			}
		case "offer_draw":
			if err := room.OfferDraw(token); err != nil {
				_ = sendJSON(wsGameOutbound{Type: "error", Error: err.Error()})
			}
		case "accept_draw":
			if err := room.AcceptDraw(token); err != nil {
				_ = sendJSON(wsGameOutbound{Type: "error", Error: err.Error()})
			}
		case "decline_draw":
			if err := room.DeclineDraw(token); err != nil {
				_ = sendJSON(wsGameOutbound{Type: "error", Error: err.Error()})
			}
		case "rematch":
			if err := room.RequestRematch(token); err != nil {
				_ = sendJSON(wsGameOutbound{Type: "error", Error: err.Error()})
			}
		default:
			_ = sendJSON(wsGameOutbound{Type: "error", Error: "unknown command"})
		}
	}
}
