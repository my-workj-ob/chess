package game

import (
	"strings"
	"testing"
	"time"
)

func TestFullMultiplayerGameCheckmateAndRematch(t *testing.T) {
	mgr := NewManager()
	defer mgr.Close()

	created, err := mgr.CreateRoom(CreateRoomRequest{
		InitialMs:   180000,
		IncrementMs: 2000,
		Color:       "white",
		PlayerName:  "Ali",
	})
	if err != nil {
		t.Fatalf("create room failed: %v", err)
	}
	if created.Role != "white" || created.State.Status != StatusWaiting {
		t.Fatalf("unexpected create state: role=%s status=%s", created.Role, created.State.Status)
	}

	joined, err := mgr.JoinRoom(created.Code, "", "Vali")
	if err != nil {
		t.Fatalf("join room failed: %v", err)
	}
	if joined.Role != "black" || joined.State.Status != StatusPlaying {
		t.Fatalf("unexpected join state: role=%s status=%s", joined.Role, joined.State.Status)
	}

	room, err := mgr.GetRoom(created.Code)
	if err != nil {
		t.Fatalf("get room failed: %v", err)
	}

	if err := room.MakeMove(joined.PlayerToken, "e7e5"); err == nil {
		t.Fatalf("expected out-of-turn move to fail")
	}

	moves := []struct {
		token string
		uci   string
	}{
		{created.PlayerToken, "f2f3"},
		{joined.PlayerToken, "e7e5"},
		{created.PlayerToken, "g2g4"},
		{joined.PlayerToken, "d8h4"},
	}
	for _, mv := range moves {
		if err := room.MakeMove(mv.token, mv.uci); err != nil {
			t.Fatalf("move %s failed: %v", mv.uci, err)
		}
	}

	snap, err := mgr.GetRoomSnapshot(created.Code)
	if err != nil {
		t.Fatalf("snapshot failed: %v", err)
	}
	if snap.Status != StatusFinished || snap.Result != "0-1" || snap.EndReason != "checkmate" {
		t.Fatalf("expected checkmate 0-1, got status=%s result=%s reason=%s", snap.Status, snap.Result, snap.EndReason)
	}
	if !strings.Contains(snap.PGN, "Qh4#") {
		t.Fatalf("expected PGN to contain Qh4#, got %s", snap.PGN)
	}

	if err := room.RequestRematch(created.PlayerToken); err != nil {
		t.Fatalf("first rematch request failed: %v", err)
	}
	if err := room.RequestRematch(joined.PlayerToken); err != nil {
		t.Fatalf("second rematch request failed: %v", err)
	}

	rematchSnap, _ := mgr.GetRoomSnapshot(created.Code)
	if rematchSnap.Status != StatusPlaying || len(rematchSnap.Moves) != 0 {
		t.Fatalf("expected fresh rematch game, got status=%s moves=%d", rematchSnap.Status, len(rematchSnap.Moves))
	}
	if rematchSnap.White.Name != "Vali" || rematchSnap.Black.Name != "Ali" {
		t.Fatalf("expected swapped colors on rematch, got white=%s black=%s", rematchSnap.White.Name, rematchSnap.Black.Name)
	}
}

func TestDrawOfferResignAndTimeout(t *testing.T) {
	mgr := NewManager()
	defer mgr.Close()

	created, err := mgr.CreateRoom(CreateRoomRequest{
		InitialMs:   600,
		IncrementMs: 0,
		Color:       "white",
		PlayerName:  "PlayerA",
	})
	if err != nil {
		t.Fatalf("create failed: %v", err)
	}
	joined, err := mgr.JoinRoom(created.Code, "", "PlayerB")
	if err != nil {
		t.Fatalf("join failed: %v", err)
	}
	room, _ := mgr.GetRoom(created.Code)

	if err := room.MakeMove(created.PlayerToken, "e2e4"); err != nil {
		t.Fatalf("e2e4 failed: %v", err)
	}
	if err := room.MakeMove(joined.PlayerToken, "e7e5"); err != nil {
		t.Fatalf("e7e5 failed: %v", err)
	}

	time.Sleep(850 * time.Millisecond)

	snap, _ := mgr.GetRoomSnapshot(created.Code)
	if snap.Status != StatusFinished || snap.EndReason != "timeout" || snap.Result != "0-1" {
		t.Fatalf("expected white timeout 0-1, got status=%s reason=%s result=%s", snap.Status, snap.EndReason, snap.Result)
	}

	drawRoom, _ := mgr.CreateRoom(CreateRoomRequest{Color: "white", PlayerName: "A"})
	drawJoin, _ := mgr.JoinRoom(drawRoom.Code, "", "B")
	r2, _ := mgr.GetRoom(drawRoom.Code)
	if err := r2.OfferDraw(drawRoom.PlayerToken); err != nil {
		t.Fatalf("offer draw failed: %v", err)
	}
	if err := r2.AcceptDraw(drawJoin.PlayerToken); err != nil {
		t.Fatalf("accept draw failed: %v", err)
	}
	s2, _ := mgr.GetRoomSnapshot(drawRoom.Code)
	if s2.Status != StatusFinished || s2.Result != "1/2-1/2" || s2.EndReason != "draw_agreement" {
		t.Fatalf("expected draw agreement, got %+v", s2)
	}
}

func TestJoinRoomSameAccountCannotSelfPlay(t *testing.T) {
	mgr := NewManager()
	defer mgr.Close()

	created, err := mgr.CreateRoom(CreateRoomRequest{
		InitialMs:   180000,
		IncrementMs: 2000,
		Color:       "white",
		PlayerName:  "Alice",
		UserID:      "user-abc",
	})
	if err != nil {
		t.Fatalf("create room failed: %v", err)
	}

	open := mgr.ListOpenRooms()
	if len(open) != 1 || open[0].CreatorUserID != "user-abc" {
		t.Fatalf("expected open room with creatorUserId=user-abc, got %+v", open)
	}

	// Second device with same account and no room token must reconnect to own seat, NOT join as opponent
	sameAcc, err := mgr.JoinRoomWithIdentity(created.Code, "", "Alice Phone", "user-abc", nil)
	if err != nil {
		t.Fatalf("same-account join failed: %v", err)
	}
	if sameAcc.Role != "white" || sameAcc.PlayerToken != created.PlayerToken {
		t.Fatalf("expected reconnect to white seat with original token, got role=%s", sameAcc.Role)
	}
	if sameAcc.State.Status != StatusWaiting || sameAcc.State.Black != nil {
		t.Fatalf("expected room to stay waiting with no black player, got status=%s black=%+v", sameAcc.State.Status, sameAcc.State.Black)
	}
	if len(mgr.ListOpenRooms()) != 1 {
		t.Fatal("expected room to remain open in lobby after same-account reconnect")
	}

	// Different account joins normally as opponent
	opp, err := mgr.JoinRoomWithIdentity(created.Code, "", "Bob", "user-xyz", nil)
	if err != nil {
		t.Fatalf("opponent join failed: %v", err)
	}
	if opp.Role != "black" || opp.State.Status != StatusPlaying {
		t.Fatalf("expected opponent black playing, got role=%s status=%s", opp.Role, opp.State.Status)
	}
}
