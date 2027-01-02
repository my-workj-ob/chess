"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Color, type Square } from "chess.js";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Circle,
  Check,
  Clock,
  Copy,
  Flag,
  FlipVertical2,
  Handshake,
  KeyRound,
  LogOut,
  Radio,
  RotateCcw,
  Send,
  Shuffle,
  Swords,
  Users,
  Wifi,
} from "lucide-react";
import {
  cancelLiveGame,
  createLiveGame,
  fetchOpenLiveGames,
  getGameWebSocketURL,
  getLobbyWebSocketURL,
  joinLiveGame,
} from "@/lib/api";
import type { Preferences } from "@/lib/preferences";
import { DICTIONARY } from "@/lib/i18n";
import type { GameRoomSnapshot, Language, LobbyRoomEntry } from "@/lib/types";
import { BoardViewport } from "./BoardViewport";
import { getTelegramDisplayName, shareViaTelegram, triggerHaptic } from "./TelegramBridge";

interface PlayArenaProps {
  lang: Language;
  preferences: Preferences;
  currentUserId?: string;
  initialGameCode?: string;
  initialToken?: string;
  telegramBotUsername?: string;
  onAnalyzeGame: (pgn: string, meta?: { headline?: string; result?: string; reason?: string }) => void;
}

interface TimePreset {
  id: string;
  label: string;
  initialMs: number;
  incrementMs: number;
}

const TIME_PRESETS: TimePreset[] = [
  { id: "1+0", label: "1+0", initialMs: 60_000, incrementMs: 0 },
  { id: "3+0", label: "3+0", initialMs: 180_000, incrementMs: 0 },
  { id: "3+2", label: "3+2", initialMs: 180_000, incrementMs: 2_000 },
  { id: "5+0", label: "5+0", initialMs: 300_000, incrementMs: 0 },
  { id: "10+0", label: "10+0", initialMs: 600_000, incrementMs: 0 },
  { id: "0+0", label: "∞", initialMs: 0, incrementMs: 0 },
];

function formatClock(ms: number, unlimited: boolean): string {
  if (unlimited) {
    return "∞";
  }
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (safe < 20_000) {
    const tenths = Math.floor((safe % 1000) / 100);
    return `${mins}:${secs.toString().padStart(2, "0")}.${tenths}`;
  }
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function loadStoredToken(code: string): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.sessionStorage.getItem(`chessuz_room_${code.toUpperCase()}`) || "";
  } catch {
    return "";
  }
}

function saveStoredToken(code: string, token: string): void {
  if (typeof window === "undefined" || !token) {
    return;
  }
  try {
    window.sessionStorage.setItem(`chessuz_room_${code.toUpperCase()}`, token);
  } catch {}
}

export function PlayArena({
  lang,
  preferences,
  currentUserId,
  initialGameCode,
  initialToken,
  telegramBotUsername,
  onAnalyzeGame,
}: PlayArenaProps) {
  const t = DICTIONARY[lang];
  const [presetOverride, setSelectedPreset] = useState<string | null>(null);
  const selectedPreset = presetOverride ?? preferences.timeControl;
  const [sideOverride, setPreferredSide] = useState<Preferences["playSide"] | null>(null);
  const preferredSide = sideOverride ?? preferences.playSide;
  const [playerName, setPlayerName] = useState<string>("");
  const [joinInput, setJoinInput] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [roomCode, setRoomCode] = useState<string>("");
  const [playerToken, setPlayerToken] = useState<string>("");
  const [roomState, setRoomState] = useState<GameRoomSnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<boolean>(false);
  const [confirmResign, setConfirmResign] = useState<boolean>(false);
  const [manualFlip, setManualFlip] = useState<boolean>(false);
  const [clockNow, setClockNow] = useState<number>(Date.now());
  const [syncedAt, setSyncedAt] = useState<number>(Date.now());
  const [openRooms, setOpenRooms] = useState<Array<LobbyRoomEntry & { closing?: boolean }>>([]);
  const [lobbyOnline, setLobbyOnline] = useState<boolean>(false);
  const [confirmOwnRoomCode, setConfirmOwnRoomCode] = useState<string | null>(null);

  const isOwnOpenRoom = useCallback(
    (rm: LobbyRoomEntry) =>
      Boolean(
        (currentUserId && rm.creatorUserId && rm.creatorUserId === currentUserId) ||
        loadStoredToken(rm.code)
      ),
    [currentUserId]
  );

  const wsRef = useRef<WebSocket | null>(null);
  const autoJoinedRef = useRef<string>("");
  const autoReviewedRoomRef = useRef<string>("");
  const onAnalyzeGameRef = useRef(onAnalyzeGame);

  useEffect(() => {
    onAnalyzeGameRef.current = onAnalyzeGame;
  }, [onAnalyzeGame]);

  useEffect(() => {
    const tgName = getTelegramDisplayName();
    if (tgName) {
      setPlayerName((prev) => prev || tgName);
    }
  }, []);

  useEffect(() => {
    if (roomState) {
      return;
    }
    let stopped = false;
    let reconnectTimer: number | null = null;
    let ws: WebSocket | null = null;

    fetchOpenLiveGames()
      .then((list) => {
        if (!stopped) {
          setOpenRooms(list);
        }
      })
      .catch(() => {});

    const connectLobby = () => {
      if (stopped) {
        return;
      }
      try {
        ws = new WebSocket(getLobbyWebSocketURL());
      } catch {
        return;
      }
      ws.onopen = () => {
        if (!stopped) {
          setLobbyOnline(true);
        }
      };
      ws.onmessage = (event) => {
        if (stopped) {
          return;
        }
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "snapshot" && Array.isArray(msg.rooms)) {
            setOpenRooms(msg.rooms);
            return;
          }
          if (msg.type === "open" && msg.room) {
            const incoming = msg.room as LobbyRoomEntry;
            setOpenRooms((prev) => {
              const filtered = prev.filter((r) => r.code !== incoming.code);
              return [incoming, ...filtered];
            });
            return;
          }
          if (msg.type === "closed" && typeof msg.code === "string") {
            const closedCode = msg.code;
            setOpenRooms((prev) =>
              prev.map((r) => (r.code === closedCode ? { ...r, closing: true } : r))
            );
            window.setTimeout(() => {
              if (!stopped) {
                setOpenRooms((prev) => prev.filter((r) => r.code !== closedCode));
              }
            }, 280);
          }
        } catch {}
      };
      ws.onclose = () => {
        if (!stopped) {
          setLobbyOnline(false);
          reconnectTimer = window.setTimeout(connectLobby, 2500);
        }
      };
    };

    connectLobby();
    return () => {
      stopped = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      ws?.close();
    };
  }, [roomState]);

  const enterRoom = useCallback(
    async (code: string, explicitToken?: string) => {
      const clean = code.trim().toUpperCase();
      if (!clean) {
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const stored = explicitToken || loadStoredToken(clean);
        const nameToUse = playerName.trim() || getTelegramDisplayName();
        const joined = await joinLiveGame(clean, {
          playerToken: stored || undefined,
          playerName: nameToUse || undefined,
        });
        if (joined.playerToken) {
          saveStoredToken(joined.code, joined.playerToken);
        }
        setRoomCode(joined.code);
        setPlayerToken(joined.playerToken);
        setRoomState(joined.state);
        setSyncedAt(Date.now());
        setManualFlip(false);
        setConfirmResign(false);
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.set("game", joined.code);
          url.searchParams.delete("token");
          window.history.replaceState({}, "", url.toString());
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : t.roomNotFound);
      } finally {
        setBusy(false);
      }
    },
    [playerName, t.roomNotFound]
  );

  useEffect(() => {
    if (!initialGameCode) {
      return;
    }
    const clean = initialGameCode.trim().toUpperCase();
    if (!clean || autoJoinedRef.current === clean) {
      return;
    }
    autoJoinedRef.current = clean;
    void enterRoom(clean, initialToken);
  }, [initialGameCode, initialToken, enterRoom]);

  useEffect(() => {
    if (!roomCode) {
      return;
    }
    let closedByUser = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (closedByUser) {
        return;
      }
      const nameToUse = playerName.trim() || getTelegramDisplayName();
      const ws = new WebSocket(getGameWebSocketURL(roomCode, playerToken, nameToUse));
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: "ping", clientTimeMs: Date.now() }));
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping", clientTimeMs: Date.now() }));
          }
        }, 5000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "pong" && typeof msg.clientTimeMs === "number") {
            setPingMs(Math.max(1, Math.round(Date.now() - msg.clientTimeMs)));
            return;
          }
          if (msg.type === "state" && msg.state) {
            setRoomState(msg.state);
            setSyncedAt(Date.now());
            setError(null);
            return;
          }
          if (msg.type === "error" && msg.error) {
            setError(msg.error);
          }
        } catch {}
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();
    return () => {
      closedByUser = true;
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomCode, playerToken, playerName]);

  useEffect(() => {
    if (!roomState || roomState.status !== "playing" || !roomState.clockRunning || roomState.initialMs <= 0) {
      return;
    }
    const id = window.setInterval(() => setClockNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [roomState]);

  const sendAction = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  const handleCreateRoom = async () => {
    setBusy(true);
    setError(null);
    try {
      const preset = TIME_PRESETS.find((p) => p.id === selectedPreset) || TIME_PRESETS[2];
      const nameToUse = playerName.trim() || getTelegramDisplayName();
      const created = await createLiveGame({
        initialMs: preset.initialMs,
        incrementMs: preset.incrementMs,
        color: preferredSide,
        playerName: nameToUse || undefined,
      });
      saveStoredToken(created.code, created.playerToken);
      setRoomCode(created.code);
      setPlayerToken(created.playerToken);
      setRoomState(created.state);
      setSyncedAt(Date.now());
      setManualFlip(false);
      setConfirmResign(false);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("game", created.code);
        window.history.replaceState({}, "", url.toString());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create room");
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveRoom = () => {
    if (roomState?.status === "waiting" && roomCode && playerToken) {
      void cancelLiveGame(roomCode, playerToken);
    }
    wsRef.current?.close();
    wsRef.current = null;
    setRoomCode("");
    setPlayerToken("");
    setRoomState(null);
    setError(null);
    setConfirmResign(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("game");
      url.searchParams.delete("token");
      window.history.replaceState({}, "", url.toString());
    }
  };

  const chessInstance = useMemo(() => {
    const c = new Chess();
    if (roomState?.fen) {
      try {
        c.load(roomState.fen);
      } catch {}
    }
    return c;
  }, [roomState?.fen]);

  const myRole = roomState?.yourRole || "spectator";
  const myColor: Color | null = myRole === "white" ? "w" : myRole === "black" ? "b" : null;
  const baseFlipped = myColor === "b";
  const flipped = manualFlip ? !baseFlipped : baseFlipped;

  const elapsedMs =
    roomState && roomState.status === "playing" && roomState.clockRunning && roomState.initialMs > 0
      ? Math.max(0, clockNow - syncedAt)
      : 0;

  const liveWhiteMs =
    roomState
      ? Math.max(0, roomState.whiteTimeMs - (roomState.turn === "w" ? elapsedMs : 0))
      : 0;
  const liveBlackMs =
    roomState
      ? Math.max(0, roomState.blackTimeMs - (roomState.turn === "b" ? elapsedMs : 0))
      : 0;

  const topColor: Color = flipped ? "w" : "b";
  const bottomColor: Color = flipped ? "b" : "w";

  const topSeat = topColor === "w" ? roomState?.white : roomState?.black;
  const bottomSeat = bottomColor === "w" ? roomState?.white : roomState?.black;
  const topTimeMs = topColor === "w" ? liveWhiteMs : liveBlackMs;
  const bottomTimeMs = bottomColor === "w" ? liveWhiteMs : liveBlackMs;
  const topActive = roomState?.status === "playing" && roomState.turn === topColor;
  const bottomActive = roomState?.status === "playing" && roomState.turn === bottomColor;

  const directInviteUrl = useMemo(() => {
    if (typeof window === "undefined" || !roomCode) {
      return "";
    }
    return `${window.location.origin}/?game=${roomCode}`;
  }, [roomCode]);

  const telegramInviteUrl = useMemo(() => {
    if (!roomCode) {
      return "";
    }
    if (telegramBotUsername) {
      return `https://t.me/${telegramBotUsername}?start=game_${roomCode}`;
    }
    return directInviteUrl;
  }, [roomCode, telegramBotUsername, directInviteUrl]);

  const handleCopyInvite = async () => {
    const link = telegramInviteUrl || directInviteUrl;
    if (!link) {
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {}
  };

  const handleShareTelegram = () => {
    const link = telegramInviteUrl || directInviteUrl;
    if (!link) {
      return;
    }
    const presetLabel =
      roomState && roomState.initialMs > 0
        ? `${Math.round(roomState.initialMs / 60000)}+${Math.round(roomState.incrementMs / 1000)}`
        : t.unlimitedTime;
    const shareText =
      lang === "uz"
        ? `MiraChess'da ${presetLabel} jonli shaxmat o'ynaymiz! Kod: ${roomCode}`
        : `Play ${presetLabel} live chess with me on MiraChess! Code: ${roomCode}`;
    shareViaTelegram(link, shareText);
  };

  const handleBoardMove = (
    from: Square,
    to: Square,
    promotion?: "q" | "r" | "b" | "n"
  ): boolean => {
    if (!roomState || roomState.status !== "playing" || !myColor || roomState.turn !== myColor) {
      return false;
    }
    const uci = `${from}${to}${promotion || ""}`;
    const sent = sendAction({ type: "move", uci });
    if (sent && preferences.haptics) triggerHaptic("light");
    return sent;
  };

  const opponentRole = myRole === "white" ? "black" : myRole === "black" ? "white" : "";
  const opponentOfferedDraw = Boolean(opponentRole && roomState?.drawOfferBy === opponentRole);
  const iOfferedDraw = Boolean(myRole !== "spectator" && roomState?.drawOfferBy === myRole);
  const opponentWantsRematch = Boolean(opponentRole && roomState?.rematchBy === opponentRole);
  const iWantRematch = Boolean(myRole !== "spectator" && roomState?.rematchBy === myRole);
  const reasonLabel = roomState?.endReason ? t.endReasons[roomState.endReason] || roomState.endReason : "";
  const finishHeadline =
    roomState?.result === "1/2-1/2"
      ? t.drawTitle
      : myColor && roomState?.winner
        ? roomState.winner === myColor
          ? t.youWonTitle
          : t.youLostTitle
        : t.gameOverTitle;

  const finishedRoomKey =
    roomState && roomState.status === "finished" && roomState.moves.length >= 2
      ? `${roomState.code}:${roomState.moves.length}:${roomState.result}`
      : "";
  const finishedRoomPgn = roomState?.status === "finished" ? roomState.pgn : "";
  const finishedRoomResult = roomState?.status === "finished" ? roomState.result : "";

  useEffect(() => {
    if (!preferences.autoReview || !finishedRoomKey || !finishedRoomPgn) {
      return;
    }
    if (autoReviewedRoomRef.current === finishedRoomKey) {
      return;
    }
    const storageKey = `mirachess_reviewed_room_${finishedRoomKey}`;
    try {
      if (window.sessionStorage.getItem(storageKey) === "1") {
        autoReviewedRoomRef.current = finishedRoomKey;
        return;
      }
    } catch {}
    const timer = window.setTimeout(() => {
      if (autoReviewedRoomRef.current === finishedRoomKey) {
        return;
      }
      autoReviewedRoomRef.current = finishedRoomKey;
      try {
        window.sessionStorage.setItem(storageKey, "1");
      } catch {}
      onAnalyzeGameRef.current(finishedRoomPgn, {
        headline: finishHeadline,
        result: finishedRoomResult,
        reason: reasonLabel,
      });
    }, 550);
    return () => window.clearTimeout(timer);
  }, [preferences.autoReview, finishedRoomKey, finishedRoomPgn, finishedRoomResult, finishHeadline, reasonLabel]);

  if (!roomState) {
    return (
      <div className="play-scroll">
        <main className="play-lobby">
          <section className="play-hero" aria-labelledby="play-title">
            <div className="play-hero-copy">
              <span className="play-hero-label"><Swords aria-hidden="true" /> {lang === "uz" ? "Onlayn shaxmat" : "Online chess"}</span>
              <h1 id="play-title">
                {lang === "uz" ? "Shaxmatni" : "Play chess"}
                <span>{lang === "uz" ? "birga o‘ynang." : "together."}</span>
              </h1>
              <p>{lang === "uz"
                ? "Xona yarating, havolani do‘stingizga yuboring va birinchi yurishni boshlang."
                : "Create a room, share the link with a friend, and make your first move."}</p>
            </div>
          </section>

          <div className="play-lobby-grid">
            <section className="play-panel" aria-labelledby="create-room-title">
              <div className="play-panel-heading">
                <span className="play-icon"><Swords aria-hidden="true" /></span>
                <div>
                  <h2 id="create-room-title">{lang === "uz" ? "Yangi o‘yin" : "New game"}</h2>
                  <p>{lang === "uz" ? "Vaqt va donalar rangini tanlang." : "Choose your time control and color."}</p>
                </div>
              </div>

              <form className="play-create-form" onSubmit={(event) => {
                event.preventDefault();
                if (!busy) void handleCreateRoom();
              }}>
                <fieldset>
                  <legend>{t.timeControlLabel}</legend>
                  <div className="play-time-options">
                    {TIME_PRESETS.map((preset) => (
                      <button key={preset.id} type="button" className="play-choice"
                        aria-pressed={selectedPreset === preset.id}
                        onClick={() => setSelectedPreset(preset.id)}>
                        <strong>{preset.label}</strong>
                        <small>{preset.id === "0+0" ? t.unlimitedTime
                          : preset.initialMs === 60_000 ? "Bullet"
                          : preset.initialMs >= 600_000 ? "Rapid" : "Blitz"}</small>
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend>{t.sideLabel}</legend>
                  <div className="play-side-options">
                    {([["white", t.sideWhite, Circle], ["random", t.sideRandom, Shuffle], ["black", t.sideBlack, Circle]] as const)
                      .map(([side, label, Icon]) => (
                        <button key={side} type="button" className="play-choice"
                          data-side={side} aria-pressed={preferredSide === side}
                          onClick={() => setPreferredSide(side)}>
                          <Icon aria-hidden="true" /> {label}
                        </button>
                      ))}
                  </div>
                </fieldset>

                <input type="text" className="play-input" aria-label={t.yourNamePlaceholder}
                  value={playerName} maxLength={32} onChange={(event) => setPlayerName(event.target.value)}
                  placeholder={t.yourNamePlaceholder} />

                <button type="submit" disabled={busy} className="play-action">
                  <span>{busy ? t.creatingRoom : t.createRoomBtn}</span><ArrowRight aria-hidden="true" />
                </button>
              </form>
            </section>

            <div className="play-lobby-secondary">
              <section className="play-panel" aria-labelledby="join-room-title">
                <div className="play-panel-heading">
                  <span className="play-icon"><KeyRound aria-hidden="true" /></span>
                  <div>
                    <h2 id="join-room-title">{lang === "uz" ? "Xonaga qo‘shilish" : "Join a room"}</h2>
                    <p>{lang === "uz" ? "Do‘stingiz yuborgan xona kodini kiriting." : "Enter the room code your friend shared."}</p>
                  </div>
                </div>
                <form className="play-join-form" onSubmit={(event) => {
                  event.preventDefault();
                  if (!busy && joinInput.trim().length >= 4) void enterRoom(joinInput);
                }}>
                  <input type="text" className="play-input play-code font-mono"
                    aria-label={lang === "uz" ? "Xona kodi" : "Room code"} value={joinInput}
                    maxLength={8} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                    onChange={(event) => setJoinInput(event.target.value.toUpperCase())} placeholder="M7K4Q2" />
                  <button type="submit" disabled={busy || joinInput.trim().length < 4} className="play-action play-action-secondary">
                    {t.joinRoomBtn}<ArrowUpRight aria-hidden="true" />
                  </button>
                </form>
              </section>

              <section className="play-panel" aria-labelledby="open-rooms-title">
                <div className="play-panel-heading play-live-heading">
                  <span className="play-icon"><Radio aria-hidden="true" /></span>
                  <div>
                    <h2 id="open-rooms-title">{lang === "uz" ? "Ochiq o‘yinlar" : "Open games"}</h2>
                    <span className="play-room-count">{openRooms.filter((room) => !room.closing).length}</span>
                  </div>
                  <span className="play-connection" data-online={lobbyOnline}>
                    {lobbyOnline ? (lang === "uz" ? "Jonli" : "Live") : (lang === "uz" ? "Ulanmoqda" : "Connecting")}
                  </span>
                </div>

                {openRooms.length === 0 ? (
                  <div className="play-empty">
                    <Users aria-hidden="true" />
                    <strong>{lang === "uz" ? "Hozircha ochiq xona yo‘q" : "No open rooms yet"}</strong>
                    <p>{lang === "uz" ? "Yangi xona oching va raqibingizni kuting." : "Start a room and wait for an opponent."}</p>
                  </div>
                ) : (
                  <div className="play-room-list">
                    {openRooms.map((rm) => {
                      const ownRoom = isOwnOpenRoom(rm);
                      const confirmingOwn = ownRoom && confirmOwnRoomCode === rm.code && !rm.closing;
                      return (
                      <div
                        key={rm.code}
                        className={`overflow-hidden transition-all duration-300 ease-out ${
                          rm.closing
                            ? "max-h-0 opacity-0 -translate-y-1 pointer-events-none"
                            : confirmingOwn
                              ? "max-h-48 opacity-100 translate-y-0"
                              : "max-h-28 opacity-100 translate-y-0"
                        }`}
                      >
                        <div className="play-room-row" data-own={ownRoom ? "true" : undefined}>
                          <div className="play-room-row-main">
                            <div className="min-w-0 flex items-center gap-2.5">
                              <span
                                className={`w-3 h-3 rounded-full border shrink-0 ${
                                  rm.creatorSide === "white"
                                    ? "bg-[#F8FAFC] border-[#94A3B8]"
                                    : "bg-[#11151C] border-[#64748B]"
                                }`}
                                title={rm.creatorSide === "white" ? t.sideWhite : t.sideBlack}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                  <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                                    {rm.creatorName}
                                  </span>
                                  {typeof rm.creatorElo === "number" && (
                                    <span className="px-1.5 py-0.2 rounded bg-[#10B981]/15 border border-[#10B981]/30 font-mono text-[10px] font-semibold text-[#34D399] shrink-0">
                                      {rm.creatorElo}
                                    </span>
                                  )}
                                  {ownRoom && (
                                    <span className="play-own-badge">
                                      {lang === "uz" ? "Siz ochgan xona" : "Your room"}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#94A3B8]">
                                  <span className="inline-flex items-center gap-1 font-mono text-[#CBD5E1]">
                                    <Clock className="w-3 h-3 text-[#64748B]" />
                                    {rm.timeLabel}
                                  </span>
                                  <span className="font-mono text-[10px] text-[#64748B]">#{rm.code}</span>
                                </div>
                              </div>
                            </div>

                            {rm.closing ? (
                              <span className="px-2 py-1 rounded bg-[#1E2736] text-[10px] font-medium text-[#94A3B8] shrink-0">
                                {lang === "uz" ? "Band qilindi" : "Taken"}
                              </span>
                            ) : ownRoom ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmOwnRoomCode(confirmingOwn ? null : rm.code)}
                                className="play-action play-action-secondary play-own-trigger"
                              >
                                {lang === "uz" ? "Xonaga kirish" : "Enter room"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void enterRoom(rm.code)}
                                className="play-action play-action-secondary"
                              >
                                {lang === "uz" ? "Qo'shilish" : "Join"}
                              </button>
                            )}
                          </div>

                          {confirmingOwn && (
                            <div className="play-own-confirm" role="region" aria-label={lang === "uz" ? "Xonaga kirishni tasdiqlash" : "Confirm entering your room"}>
                              <p>
                                {lang === "uz"
                                  ? "Bu siz ochgan xona. Xonangizga kirasizmi?"
                                  : "This is your room. Enter your room?"}
                              </p>
                              <div className="play-own-confirm-actions">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setConfirmOwnRoomCode(null);
                                    void enterRoom(rm.code);
                                  }}
                                  className="play-action"
                                >
                                  {lang === "uz" ? "Ha, kirish" : "Yes, enter"}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmOwnRoomCode(null)}
                                  className="play-action play-action-secondary"
                                >
                                  {lang === "uz" ? "Bekor qilish" : "Cancel"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
          {error && <p className="play-error" role="alert">{error}</p>}
        </main>
      </div>
    );
  }

  const lastMv = roomState.moves.length > 0 ? roomState.moves[roomState.moves.length - 1] : null;
  const unlimited = roomState.initialMs <= 0;

  return (
    <div className="live-room">
      <div className="flex flex-col gap-2 min-h-0 flex-1 md:flex-none justify-center md:justify-start">
        {roomState.status === "waiting" && (
          <div className="rounded-lg border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-2 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] text-[#6EE7B7] font-medium shrink-0">{t.roomCodeLabel}:</span>
              <span className="font-mono text-xs font-bold tracking-wider text-[#F8FAFC]">{roomState.code}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleShareTelegram}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-[11px] font-semibold cursor-pointer"
              >
                <Send className="w-3 h-3" />
                <span>{t.shareTelegramBtn}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1 h-8 px-2 rounded-md border border-[#2A3548] bg-[#151B25] text-[#F1F5F9] text-[11px] font-medium cursor-pointer"
              >
                {copiedInvite ? <Check className="w-3 h-3 text-[#10B981]" /> : <Copy className="w-3 h-3 text-[#94A3B8]" />}
                <span>{copiedInvite ? t.copied : t.copyInviteBtn}</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between px-2.5 py-1.5 live-room-panel shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                topSeat?.connected ? "bg-[#10B981]" : "bg-[#475569]"
              }`}
            />
            <span className="text-xs font-medium text-[#F1F5F9] truncate">
              {topSeat?.name || t.waitingOpponent}
            </span>
            {typeof topSeat?.elo === "number" && (
              <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[#1A2230] text-[#94A3B8] shrink-0">
                {topSeat.elo}
              </span>
            )}
            {topActive && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#34D399] font-medium shrink-0">
                {myColor === topColor ? t.yourTurn : t.opponentTurn}
              </span>
            )}
          </div>
          <div
            className={`px-2.5 py-0.5 rounded font-mono text-sm font-bold tabular-nums ${
              topActive
                ? !unlimited && topTimeMs < 20_000
                  ? "bg-[#EF4444] text-white"
                  : "bg-[#F1F5F9] text-[#0B0E13]"
                : "bg-[#1A212E] text-[#94A3B8]"
            }`}
          >
            {formatClock(topTimeMs, unlimited)}
          </div>
        </div>

        <div className="w-full flex items-center justify-center min-h-0">
          <BoardViewport
            chess={chessInstance}
            preferences={preferences}
            fen={roomState.fen}
            lang={lang}
            flipped={flipped}
            lastMove={lastMv ? { from: lastMv.from, to: lastMv.to } : null}
            arrows={[]}
            showArrows={false}
            interactive={roomState.status === "playing" && myColor !== null}
            allowedColor={myColor}
            awaitMoveConfirmation
            maxWidthClass="max-w-[min(100%,540px,calc(100dvh-16.5rem))] md:max-w-[560px]"
            onMove={handleBoardMove}
          />
        </div>

        <div className="flex items-center justify-between px-2.5 py-1.5 live-room-panel shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                bottomSeat?.connected ? "bg-[#10B981]" : "bg-[#475569]"
              }`}
            />
            <span className="text-xs font-medium text-[#F1F5F9] truncate">
              {bottomSeat?.name || (bottomColor === "w" ? t.sideWhite : t.sideBlack)}
            </span>
            {typeof bottomSeat?.elo === "number" && (
              <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[#1A2230] text-[#94A3B8] shrink-0">
                {bottomSeat.elo}
              </span>
            )}
            {myRole === "spectator" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#1E2736] text-[#94A3B8]">
                {t.spectatorLabel}
              </span>
            )}
            {bottomActive && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#34D399] font-medium shrink-0">
                {myColor === bottomColor ? t.yourTurn : t.opponentTurn}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-[#94A3B8]">
              <Wifi className={`w-3 h-3 ${wsConnected ? "text-[#10B981]" : "text-[#F59E0B]"}`} />
              {pingMs !== null ? `${pingMs}ms` : "..."}
            </span>
            <div
              className={`px-2.5 py-0.5 rounded font-mono text-sm font-bold tabular-nums ${
                bottomActive
                  ? !unlimited && bottomTimeMs < 20_000
                    ? "bg-[#EF4444] text-white"
                    : "bg-[#F1F5F9] text-[#0B0E13]"
                  : "bg-[#1A212E] text-[#94A3B8]"
              }`}
            >
              {formatClock(bottomTimeMs, unlimited)}
            </div>
          </div>
        </div>

        {opponentOfferedDraw && roomState.status === "playing" && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-[#38BDF8]/40 bg-[#38BDF8]/12 shrink-0">
            <span className="text-xs font-medium text-[#7DD3FC]">{t.drawOfferedLabel}</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => sendAction({ type: "accept_draw" })}
                className="h-8 px-2.5 rounded bg-[#10B981] text-[#052E16] text-xs font-semibold cursor-pointer"
              >
                {t.acceptDrawBtn}
              </button>
              <button
                type="button"
                onClick={() => sendAction({ type: "decline_draw" })}
                className="h-8 px-2.5 rounded border border-[#2A3548] bg-[#151B25] text-[#F1F5F9] text-xs cursor-pointer"
              >
                {t.declineDrawBtn}
              </button>
            </div>
          </div>
        )}

        {roomState.status === "finished" ? (
          <div className="rounded-lg border border-[#263042] bg-[#141A24] p-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#1E2736] font-mono text-xs font-bold text-[#F8FAFC]">
                {roomState.result}
              </span>
              <span className="text-xs font-medium text-[#E2E8F0]">{reasonLabel}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {roomState.moves.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onAnalyzeGame(roomState.pgn, {
                      headline: finishHeadline,
                      result: roomState.result,
                      reason: reasonLabel,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>{t.analyzeGameBtn}</span>
                </button>
              )}
              {myRole !== "spectator" && (
                <button
                  type="button"
                  disabled={iWantRematch}
                  onClick={() => sendAction({ type: "rematch" })}
                  className="inline-flex items-center gap-1 h-9 px-2.5 rounded-md border border-[#38BDF8]/40 bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 disabled:opacity-50 text-[#7DD3FC] text-xs font-medium cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {opponentWantsRematch
                      ? t.rematchAccept
                      : iWantRematch
                        ? t.rematchWaiting
                        : t.rematchBtn}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="h-9 w-9 flex items-center justify-center rounded-md border border-[#252E3E] bg-[#151B25] text-[#94A3B8] cursor-pointer"
                aria-label={t.leaveRoomBtn}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-1.5 shrink-0">
            <button
              type="button"
              disabled={roomState.status !== "playing" || myRole === "spectator" || iOfferedDraw}
              onClick={() => sendAction({ type: "offer_draw" })}
              className="inline-flex items-center justify-center gap-1 h-9 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] disabled:opacity-40 text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
            >
              <Handshake className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>{t.offerDrawBtn}</span>
            </button>

            <button
              type="button"
              disabled={roomState.status !== "playing" || myRole === "spectator"}
              onClick={() => {
                if (confirmResign) {
                  sendAction({ type: "resign" });
                  setConfirmResign(false);
                } else {
                  setConfirmResign(true);
                  window.setTimeout(() => setConfirmResign(false), 3000);
                }
              }}
              className={`inline-flex items-center justify-center gap-1 h-9 rounded-md border text-[11px] font-medium disabled:opacity-40 cursor-pointer ${
                confirmResign
                  ? "border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5]"
                  : "border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#E2E8F0]"
              }`}
            >
              <Flag className="w-3.5 h-3.5 text-[#F97316]" />
              <span>{confirmResign ? t.confirmResignBtn : t.resignBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => setManualFlip((v) => !v)}
              className="inline-flex items-center justify-center gap-1 h-9 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
              aria-label={t.flipBoard}
            >
              <FlipVertical2 className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span className="hidden sm:inline">{t.flipBoard.split(" ")[0]}</span>
            </button>

            <button
              type="button"
              onClick={handleLeaveRoom}
              className="inline-flex items-center justify-center gap-1 h-9 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[11px] font-medium text-[#CBD5E1] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span>{t.leaveRoomBtn}</span>
            </button>
          </div>
        )}
      </div>

      <aside className="live-room-panel hidden lg:flex flex-col p-4 space-y-3 h-fit" aria-label={lang === "uz" ? "Yurishlar" : "Moves"}>
        <div className="flex items-center justify-between border-b border-[#1E2532] pb-2.5">
          <div>
            <div className="text-xs font-semibold text-[#F1F5F9]">
              {t.roomCodeLabel}: <span className="font-mono text-[#BDA9FF]">{roomState.code}</span>
            </div>
            <div className="text-[11px] text-[#94A3B8] mt-0.5">
              {wsConnected ? `${t.connected}${pingMs !== null ? ` • ${pingMs}ms` : ""}` : t.reconnecting}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleShareTelegram}
              className="play-action play-action-secondary live-room-share"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t.shareTelegramBtn}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyInvite}
              aria-label={copiedInvite ? t.copied : t.copyInviteBtn}
              className="inline-flex items-center gap-1 h-8 px-2 rounded-md border border-[#252E3E] bg-[#151B25] text-[#F1F5F9] text-xs cursor-pointer"
            >
              {copiedInvite ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />}
            </button>
          </div>
        </div>

        <div className="min-h-[220px] max-h-[380px] overflow-y-auto space-y-1">
          {roomState.moves.length === 0 ? (
            <p className="text-xs text-[#64748B] py-4 text-center">{t.noMovesYet}</p>
          ) : (
            <div className="grid grid-cols-[32px_1fr_1fr] gap-y-1 text-xs font-mono">
              {Array.from({ length: Math.ceil(roomState.moves.length / 2) }).map((_, rowIdx) => {
                const wMv = roomState.moves[rowIdx * 2];
                const bMv = roomState.moves[rowIdx * 2 + 1];
                return (
                  <React.Fragment key={rowIdx}>
                    <span className="text-[#64748B]">{rowIdx + 1}.</span>
                    <span className="text-[#F1F5F9] font-medium">{wMv?.san || ""}</span>
                    <span className="text-[#CBD5E1]">{bMv?.san || ""}</span>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {error && (
          <div className="px-2.5 py-1.5 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]">
            {error}
          </div>
        )}
      </aside>
    </div>
  );
}
