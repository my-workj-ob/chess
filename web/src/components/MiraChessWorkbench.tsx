"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  BookMarked,
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FlipVertical2,
  Loader2,
  Menu,
  Pause,
  Play,
  SlidersHorizontal,
  Swords,
  Trash2,
  User as UserIcon,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { AccountModal } from "@/components/AccountModal";
import { AppSidebar, type WorkbenchMode } from "@/components/AppSidebar";
import { AuthPromptModal, type AuthGateReason } from "@/components/AuthPromptModal";
import { BoardViewport, type BoardArrow, type BoardMoveBadge } from "@/components/BoardViewport";
import { CoachDNAView } from "@/components/CoachDNAView";
import { EngineLinesPanel } from "@/components/EngineLinesPanel";
import { EvalBar } from "@/components/EvalBar";
import { EvalGraph } from "@/components/EvalGraph";
import { GameLibraryView } from "@/components/GameLibraryView";
import { GameOverviewScreen } from "@/components/GameOverviewScreen";
import { GameReviewSummary } from "@/components/GameReviewSummary";
import { ImportView } from "@/components/ImportView";
import { LeaveGameModal } from "@/components/LeaveGameModal";
import { MoveExplanationCard } from "@/components/MoveExplanationCard";
import { MoveHistoryPanel } from "@/components/MoveHistoryPanel";
import { OnboardingView } from "@/components/OnboardingView";
import { PlayArena } from "@/components/PlayArena";
import { PricingView } from "@/components/PricingView";
import { SettingsView } from "@/components/SettingsView";
import { getTelegramStartParam, triggerHaptic } from "@/components/TelegramBridge";
import { TurnstileVerifier } from "@/components/TurnstileVerifier";
import { VariationCommentBar } from "@/components/VariationCommentBar";
import { useAnalysisStream } from "@/hooks/useAnalysisStream";
import { useChessGame } from "@/hooks/useChessGame";
import {
  loadActiveLocalDraft,
  saveActiveLocalDraft,
  useGameSync,
} from "@/hooks/useGameSync";
import { fetchHealth, streamFullReview } from "@/lib/api";
import { isSoundEnabled, setSoundEnabled } from "@/lib/chessSounds";
import {
  deleteGuestGame,
  fetchGuestGame,
  saveGuestGame,
  trackAnalyticsEvent,
} from "@/lib/guestAnalyticsApi";
import { DICTIONARY } from "@/lib/i18n";
import {
  fetchLibraryGame,
  saveGameAnalysisToLibrary,
  type SavedGameRecord,
  type SaveGamePayload,
} from "@/lib/libraryApi";
import type { HealthResponse, Language, LiveReviewProgress, ReviewResponse } from "@/lib/types";

export function MiraChessWorkbench({
  initialMode = "play",
}: {
  initialMode?: WorkbenchMode;
}) {
  const [mode, setMode] = useState<WorkbenchMode>(initialMode);
  const [initialGameCode, setInitialGameCode] = useState<string>("");
  const [initialGameToken, setInitialGameToken] = useState<string>("");
  const [lang, setLang] = useState<Language>("uz");
  const [flipped, setFlipped] = useState(false);
  const [engineEnabled, setEngineEnabled] = useState(true);
  const [depth, setDepth] = useState(15);
  const [multiPv, setMultiPv] = useState(2);
  const [showArrows, setShowArrows] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);
  const [authGateReason, setAuthGateReason] = useState<AuthGateReason | null>(null);
  const [rightTab, setRightTab] = useState<"moves" | "review">("moves");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [review, setReview] = useState<ReviewResponse | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [liveReviewProgress, setLiveReviewProgress] = useState<LiveReviewProgress | null>(null);
  const [reviewInBackground, setReviewInBackground] = useState(false);
  const [notifyTelegram, setNotifyTelegram] = useState(true);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"fen" | "pgn" | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [reviewStage, setReviewStage] = useState<"summary" | "moves">("moves");
  const [overviewMeta, setOverviewMeta] = useState<{
    headline?: string;
    result?: string;
    reason?: string;
  } | null>(null);

  const [savedGameId, setSavedGameId] = useState<string | null>(null);
  const [savedVersion, setSavedVersion] = useState<number | undefined>(undefined);
  const [gameTitleInput, setGameTitleInput] = useState<string>("");
  const [gameSource, setGameSource] = useState<string>("manual");
  const [gameIsFavorite, setGameIsFavorite] = useState<boolean>(false);
  const [gameUserNotes, setGameUserNotes] = useState<string>("");
  const [localDraftKey, setLocalDraftKey] = useState<string>(() => `draft_${Date.now()}`);
  const [idemKey, setIdemKey] = useState<string>(() => `idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  const asideRef = useRef<HTMLElement | null>(null);
  const restoredUserRef = useRef<string>("");
  const skipNextAutoSaveRef = useRef<boolean>(false);
  const autoReviewedLocalKeyRef = useRef<string>("");
  const handleFullReviewRef = useRef<
    (meta?: { headline?: string; result?: string; reason?: string }) => Promise<void>
  >(async () => {});

  const t = DICTIONARY[lang];
  const game = useChessGame();
  const sync = useGameSync();

  const stream = useAnalysisStream({
    fen: game.currentFen,
    startFen: game.startFen,
    movesUci: game.movesUciPrefix,
    gameKey: game.gameKey,
    previousFen: game.currentMoveNode?.beforeFen,
    lastMoveUci: game.currentMoveNode?.uci,
    depth,
    multiPv,
    enabled: engineEnabled && mode === "analyze" && reviewStage === "moves",
  });

  const navigateMode = useCallback(
    (nextMode: WorkbenchMode, opts?: { keepGameParam?: boolean; replace?: boolean }) => {
      if (nextMode === "play" && !opts?.keepGameParam) {
        setInitialGameCode("");
        setInitialGameToken("");
      }
      setMode(nextMode);
      if (typeof window === "undefined") {
        return;
      }
      const targetPath =
        nextMode === "play"
          ? "/play"
          : nextMode === "analyze"
            ? "/analyze"
            : nextMode === "library"
              ? "/games"
              : nextMode === "coach"
                ? "/coach"
                : nextMode === "import"
                  ? "/import"
                  : nextMode === "pricing"
                    ? "/pricing"
                    : "/settings";
      const currentFull = window.location.pathname + window.location.search;
      if (currentFull !== targetPath) {
        try {
          if (opts?.replace) {
            window.history.replaceState(null, "", targetPath);
          } else {
            window.history.pushState(null, "", targetPath);
          }
        } catch {}
      }
    },
    []
  );

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      if (path.startsWith("/analyze")) {
        setMode("analyze");
      } else if (path.startsWith("/games")) {
        setMode("library");
      } else if (path.startsWith("/coach")) {
        setMode("coach");
      } else if (path.startsWith("/import")) {
        setMode("import");
      } else if (path.startsWith("/pricing")) {
        setMode("pricing");
      } else if (path.startsWith("/settings")) {
        setMode("settings");
      } else {
        setMode("play");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    setSoundOn(isSoundEnabled());
    try {
      const savedCollapsed = window.localStorage.getItem("chessuz_sidebar_collapsed_v1");
      if (savedCollapsed === "1") {
        setSidebarCollapsed(true);
      }
    } catch {}
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const params = new URLSearchParams(window.location.search);
    const hasDeepLink = Boolean(params.get("fen") || params.get("game") || getTelegramStartParam());
    trackAnalyticsEvent("visitor_session_started");
    if (window.Telegram?.WebApp?.initData) {
      trackAnalyticsEvent("telegram_website_opened", "telegram");
    }
    if (!hasDeepLink) {
      try {
        const seenOnboarding = window.localStorage.getItem("chessuz_onboarded_v1");
        if (!seenOnboarding) {
          setShowOnboarding(true);
          trackAnalyticsEvent("onboarding_viewed");
        }
      } catch {}
    }
    const fenParam = params.get("fen");
    if (fenParam) {
      game.loadFen(fenParam);
      setMode("analyze");
    }
    const modeParam = params.get("mode");
    if (modeParam === "analyze") {
      setMode("analyze");
    } else if (modeParam === "library") {
      setMode("library");
    }
    const gameParam = params.get("game");
    const tokenParam = params.get("token") || "";
    const tgStart = getTelegramStartParam();
    if (gameParam) {
      setInitialGameCode(gameParam.toUpperCase());
      setInitialGameToken(tokenParam);
      setMode("play");
    } else if (tgStart.toLowerCase().startsWith("game_")) {
      const code = tgStart.slice(5).trim().toUpperCase();
      if (code) {
        setInitialGameCode(code);
        setMode("play");
      }
    }
    fetchHealth()
      .then(setHealth)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const uid = sync.user?.id;
    if (!sync.authReady || !uid || restoredUserRef.current === uid) {
      return;
    }
    restoredUserRef.current = uid;
    const params = new URLSearchParams(window.location.search);
    const savedParam = params.get("saved");
    if (savedParam) {
      void fetchLibraryGame(savedParam)
        .then((rec) => {
          handleOpenSavedGame(rec);
        })
        .catch(() => {});
      return;
    }
    if (params.get("fen") || params.get("game")) {
      return;
    }

    if (sync.user?.authProvider === "guest") {
      void fetchGuestGame().then((serverGuest) => {
        if (serverGuest?.game && serverGuest.game.plyCount > 0) {
          skipNextAutoSaveRef.current = true;
          setShowOnboarding(false);
          game.loadSavedTree(
            serverGuest.game.tree,
            serverGuest.game.lastViewedNodeId || "root",
            {
              White: serverGuest.game.whitePlayer,
              Black: serverGuest.game.blackPlayer,
              Result: serverGuest.game.result,
              Date: serverGuest.game.gameDate,
              Event: serverGuest.game.tournament,
            },
            `guest-server-${serverGuest.id}`
          );
          if (serverGuest.analysis) {
            setReview(serverGuest.analysis);
          }
          setMode("analyze");
          trackAnalyticsEvent("game_restored");
          return;
        }
      });
      return;
    }

    const draft = loadActiveLocalDraft(uid);
    if (draft && draft.payload && draft.payload.plyCount > 0) {
      skipNextAutoSaveRef.current = true;
      game.loadSavedTree(
        draft.payload.tree,
        draft.payload.lastViewedNodeId || "root",
        {
          White: draft.payload.whitePlayer,
          Black: draft.payload.blackPlayer,
          Result: draft.payload.result,
          Date: draft.payload.gameDate,
          Event: draft.payload.tournament,
        },
        `restored-${draft.localKey}`
      );
      setSavedGameId(draft.serverId || draft.payload.id || null);
      setSavedVersion(draft.expectedVersion ?? draft.payload.expectedVersion);
      setGameTitleInput(draft.payload.title || "");
      setGameSource(draft.payload.source || "manual");
      setGameIsFavorite(Boolean(draft.payload.isFavorite));
      setGameUserNotes(draft.payload.userNotes || "");
      setFlipped(draft.payload.boardOrientation === "b");
      setLocalDraftKey(draft.localKey);
    }
  }, [sync.authReady, sync.user?.id, game]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mode !== "analyze" || accountOpen) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        game.stepBack();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        game.stepForward();
      } else if (e.key === "Home") {
        e.preventDefault();
        game.goToPly(0);
      } else if (e.key === "End") {
        e.preventDefault();
        game.goToPly(game.moves.length);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === " " && tag !== "BUTTON" && tag !== "A") {
        e.preventDefault();
        setEngineEnabled((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [game, accountOpen, mode]);

  useEffect(() => {
    if (review && asideRef.current) {
      asideRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [game.currentPly, review]);

  const validatedReview = useMemo(() => {
    if (!review || review.plies.length === 0 || game.moves.length === 0) {
      return null;
    }
    const checkLen = Math.min(review.plies.length, game.moves.length);
    for (let i = 0; i < checkLen; i += 1) {
      if (review.plies[i].uci !== game.moves[i].uci) {
        return null;
      }
    }
    return review;
  }, [review, game.moves]);

  const activeReviewedPly = useMemo(() => {
    if (!validatedReview || game.inVariation || game.currentPly === 0 || !game.currentMoveNode) {
      return null;
    }
    const found = validatedReview.plies.find((p) => p.ply === game.currentPly) || null;
    if (!found || found.uci !== game.currentMoveNode.uci) {
      return null;
    }
    return found;
  }, [validatedReview, game.inVariation, game.currentPly, game.currentMoveNode]);

  const boardArrows = useMemo<BoardArrow[]>(() => {
    if (
      !game.inVariation &&
      activeReviewedPly &&
      (activeReviewedPly.classification.category === "blunder" ||
        activeReviewedPly.classification.category === "mistake" ||
        activeReviewedPly.classification.category === "inaccuracy") &&
      activeReviewedPly.replyMoveUci &&
      activeReviewedPly.replyMoveUci.length >= 4
    ) {
      return [
        {
          from: activeReviewedPly.replyMoveUci.slice(0, 2),
          to: activeReviewedPly.replyMoveUci.slice(2, 4),
          color: "#EF4444",
          opacity: 0.9,
        },
      ];
    }
    if (!stream.frame || !stream.frame.lines || stream.frame.lines.length === 0) {
      return [];
    }
    const result: BoardArrow[] = [];
    const primary = stream.frame.lines[0]?.pvUci?.[0];
    if (primary && primary.length >= 4) {
      result.push({
        from: primary.slice(0, 2),
        to: primary.slice(2, 4),
        color: "#10B981",
        opacity: 0.88,
      });
    }
    const secondary = stream.frame.lines[1]?.pvUci?.[0];
    if (secondary && secondary.length >= 4 && secondary !== primary) {
      result.push({
        from: secondary.slice(0, 2),
        to: secondary.slice(2, 4),
        color: "#38BDF8",
        opacity: 0.55,
      });
    }
    return result;
  }, [stream.frame, game.inVariation, activeReviewedPly]);

  const boardMoveBadge = useMemo<BoardMoveBadge | null>(() => {
    if (!game.currentMoveNode) {
      return null;
    }
    const useLive =
      game.inVariation ||
      !activeReviewedPly ||
      Boolean(stream.frame?.classification && stream.frame.final && stream.frame.depth >= 14);
    const cls = useLive ? stream.frame?.classification : activeReviewedPly?.classification;
    if (!cls) {
      return null;
    }
    return {
      square: game.currentMoveNode.to,
      category: cls.category,
      symbol: cls.symbol,
    };
  }, [game.currentMoveNode, game.inVariation, activeReviewedPly, stream.frame]);

  const buildSavePayload = useCallback(
    (overrides?: Partial<SaveGamePayload>): SaveGamePayload => {
      const opening = review?.opening || stream.frame?.opening;
      const whiteName = game.headers.White || sync.user?.displayName || "Oqlar";
      const blackName = game.headers.Black || "Qoralar";
      const computedTitle =
        gameTitleInput.trim() ||
        (game.headers.White && game.headers.Black
          ? `${game.headers.White} — ${game.headers.Black}`
          : lang === "uz"
            ? "Shaxmat o'yini"
            : "Chess Game");
      const lastMainFen =
        game.moves.length > 0 ? game.moves[game.moves.length - 1].afterFen : game.currentFen;
      const status =
        game.chessInstance.isGameOver() || (game.headers.Result && game.headers.Result !== "*")
          ? "completed"
          : "in_progress";

      return {
        id: savedGameId || undefined,
        expectedVersion: savedGameId ? savedVersion : undefined,
        idempotencyKey: savedGameId ? undefined : idemKey,
        title: computedTitle,
        whitePlayer: whiteName,
        blackPlayer: blackName,
        result: game.headers.Result || (game.chessInstance.isCheckmate() ? (game.chessInstance.turn() === "w" ? "0-1" : "1-0") : "*"),
        gameDate: game.headers.Date || new Date().toISOString().slice(0, 10).replace(/-/g, "."),
        timeControl: game.headers.TimeControl || "",
        tournament: game.headers.Event || "",
        openingName: opening ? (lang === "uz" ? opening.nameUz : opening.name) : "",
        ecoCode: opening?.eco || "",
        source: gameSource,
        status,
        initialFen: game.startFen,
        currentFen: game.currentFen,
        previewFen: lastMainFen,
        plyCount: game.moves.length,
        lastViewedNodeId: game.activeNodeId,
        boardOrientation: flipped ? "b" : "w",
        isFavorite: gameIsFavorite,
        userNotes: gameUserNotes,
        contentFingerprint: game.computeFingerprint(gameSource),
        tree: game.tree,
        ...overrides,
      };
    },
    [
      review?.opening,
      stream.frame?.opening,
      game,
      sync.user?.displayName,
      gameTitleInput,
      lang,
      savedGameId,
      savedVersion,
      idemKey,
      gameSource,
      flipped,
      gameIsFavorite,
      gameUserNotes,
    ]
  );

  useEffect(() => {
    if (!sync.user?.id || mode !== "analyze") {
      return;
    }
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }
    if (game.moves.length === 0 && !savedGameId) {
      return;
    }
    const payload = buildSavePayload();
    if (sync.user.authProvider === "guest") {
      const timer = window.setTimeout(() => {
        void saveGuestGame(payload, review);
      }, 650);
      return () => window.clearTimeout(timer);
    }
    sync.scheduleAutoSave(localDraftKey, payload, (rec) => {
      setSavedGameId(rec.id);
      setSavedVersion(rec.version);
    });
  }, [
    game.revision,
    game.activeNodeId,
    gameTitleInput,
    gameIsFavorite,
    gameUserNotes,
    flipped,
    mode,
    sync.user?.id,
  ]);

  const handleOpenSavedGame = useCallback(
    (rec: SavedGameRecord) => {
      skipNextAutoSaveRef.current = true;
      game.loadSavedTree(
        rec.tree,
        rec.lastViewedNodeId || "root",
        {
          White: rec.whitePlayer,
          Black: rec.blackPlayer,
          Result: rec.result,
          Date: rec.gameDate,
          Event: rec.tournament,
          TimeControl: rec.timeControl,
        },
        `saved-${rec.id}`
      );
      setSavedGameId(rec.id);
      setSavedVersion(rec.version);
      setGameTitleInput(rec.title);
      setGameSource(rec.source || "manual");
      setGameIsFavorite(rec.isFavorite);
      setGameUserNotes(rec.userNotes || "");
      setFlipped(rec.boardOrientation === "b");
      setLocalDraftKey(`saved_${rec.id}`);
      if (rec.latestAnalysis?.review) {
        setReview(rec.latestAnalysis.review);
        setRightTab("review");
        setOverviewMeta({ headline: rec.title, result: rec.result || "*", reason: "" });
        setReviewStage("summary");
      } else {
        setReview(null);
        setRightTab("moves");
        setOverviewMeta(null);
        setReviewStage("moves");
      }
      setReviewError(null);
      sync.clearConflict();
      navigateMode("analyze");
    },
    [game, sync, navigateMode]
  );

  const runStreamingReview = useCallback(
    async (
      pgn: string,
      opts?: {
        targetGameId?: string | null;
        autoSaveNewKey?: string;
        autoSaveIdem?: string;
        autoSaveSource?: string;
      }
    ) => {
      setReviewLoading(true);
      setReviewError(null);
      setReviewInBackground(false);
      setLiveReviewProgress({
        totalPlies: 0,
        completedPlies: 0,
        startFen: game.startFen,
        plies: [],
        moments: [],
        white: null,
        black: null,
        latestPly: null,
      });

      const isTelegramUser = sync.user?.authProvider === "telegram";
      try {
        const res = await streamFullReview(
          {
            pgn,
            gameId: opts?.targetGameId || undefined,
            notifyTelegram: isTelegramUser && notifyTelegram,
          },
          (ev) => {
            if (ev.type === "start") {
              setLiveReviewProgress({
                totalPlies: ev.totalPlies ?? 0,
                completedPlies: 0,
                startFen: ev.startFen || game.startFen,
                opening: ev.opening,
                plies: [],
                moments: [],
                white: null,
                black: null,
                latestPly: null,
              });
            } else if (ev.type === "ply" && ev.ply) {
              const newPly = ev.ply;
              const newMoment = ev.moment;
              setLiveReviewProgress((prev) => {
                const base = prev ?? {
                  totalPlies: ev.totalPlies ?? 0,
                  completedPlies: 0,
                  startFen: game.startFen,
                  plies: [],
                  moments: [],
                  white: null,
                  black: null,
                  latestPly: null,
                };
                return {
                  ...base,
                  totalPlies: ev.totalPlies ?? base.totalPlies,
                  completedPlies: ev.completedPlies ?? base.completedPlies + 1,
                  plies: [...base.plies, newPly],
                  moments: newMoment ? [...base.moments, newMoment] : base.moments,
                  white: ev.white ?? base.white,
                  black: ev.black ?? base.black,
                  latestPly: newPly,
                };
              });
            }
          }
        );

        setReview(res);
        setRightTab("review");
        game.goToPly(0);

        if (opts?.targetGameId) {
          await saveGameAnalysisToLibrary(opts.targetGameId, res, res.plies.length).catch(() => {});
        } else if (opts?.autoSaveNewKey && sync.user?.id) {
          const payload = buildSavePayload({
            id: undefined,
            expectedVersion: undefined,
            idempotencyKey: opts.autoSaveIdem,
            source: opts.autoSaveSource,
            status: "completed",
            allowDuplicate: true,
          });
          const saved = await sync.saveImmediately(opts.autoSaveNewKey, payload);
          if (saved) {
            setSavedGameId(saved.id);
            setSavedVersion(saved.version);
            await saveGameAnalysisToLibrary(saved.id, res, res.plies.length).catch(() => {});
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        if (msg.includes("empty pgn") || msg.includes("no moves")) {
          setReviewError(
            lang === "uz"
              ? "Bu o'yinda hali yurish qilinmagani uchun tahlil tuzib bo'lmaydi."
              : "No moves were played in this game to review."
          );
        } else {
          setReviewError(
            lang === "uz"
              ? "Tahlil vaqtincha yakunlanmadi. Qayta urinib ko'ring."
              : "Review could not finish right now. Please try again."
          );
        }
      } finally {
        setReviewLoading(false);
      }
    },
    [game, sync, notifyTelegram, buildSavePayload, lang]
  );

  const handleAnalyzeFinishedGame = useCallback(
    async (
      pgn: string,
      meta?: { headline?: string; result?: string; reason?: string; source?: string }
    ) => {
      const effectiveSource = meta?.source || "live";
      setInitialGameCode("");
      setInitialGameToken("");
      setEngineEnabled(true);
      navigateMode("analyze");
      setReviewStage("summary");
      setOverviewMeta(meta ?? null);
      setReview(null);
      setReviewError(null);
      setSavedGameId(null);
      setSavedVersion(undefined);
      setGameSource(effectiveSource);
      setGameTitleInput("");
      const newKey = `${effectiveSource}_${Date.now()}`;
      const newIdem = `idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setLocalDraftKey(newKey);
      setIdemKey(newIdem);
      const resLoad = game.loadPgn(pgn, true);
      if (!resLoad.ok) {
        setReviewStage("moves");
        return;
      }
      await runStreamingReview(pgn, {
        autoSaveNewKey: newKey,
        autoSaveIdem: newIdem,
        autoSaveSource: effectiveSource,
      });
    },
    [game, runStreamingReview, navigateMode]
  );

  const handleFullReview = useCallback(
    async (meta?: { headline?: string; result?: string; reason?: string }) => {
      if (game.moves.length === 0) {
        return;
      }
      setReviewStage("summary");
      if (meta) {
        setOverviewMeta(meta);
      }
      const pgn = game.exportPgn();
      let targetGameId = savedGameId;
      if (!targetGameId && sync.user?.id) {
        const saved = await sync.saveImmediately(localDraftKey, buildSavePayload({ allowDuplicate: true }));
        if (saved) {
          targetGameId = saved.id;
          setSavedGameId(saved.id);
          setSavedVersion(saved.version);
        }
      }
      await runStreamingReview(pgn, { targetGameId });
    },
    [game, savedGameId, sync, localDraftKey, buildSavePayload, runStreamingReview]
  );

  const handleClearBoard = useCallback(() => {
    if (game.moves.length > 0) {
      setLeaveModalOpen(true);
      return;
    }
    setConfirmClear(false);
    setReview(null);
    setReviewStage("moves");
    setOverviewMeta(null);
    autoReviewedLocalKeyRef.current = "";
    game.resetBoard();
  }, [game]);

  const handleConfirmLeaveGame = useCallback(async () => {
    setLeaveModalOpen(false);
    setConfirmClear(false);
    setReview(null);
    setReviewStage("moves");
    setOverviewMeta(null);
    autoReviewedLocalKeyRef.current = "";
    setSavedGameId(null);
    setSavedVersion(undefined);
    setGameTitleInput("");
    setGameSource("manual");
    setGameIsFavorite(false);
    setGameUserNotes("");
    setLocalDraftKey(`draft_${Date.now()}`);
    setIdemKey(`idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    if (sync.user?.authProvider === "guest") {
      await deleteGuestGame();
    }
    if (sync.user?.id) {
      saveActiveLocalDraft(sync.user.id, null);
    }
    sync.setSyncStatus("idle");
    game.resetBoard();
  }, [game, sync]);

  const handleCopy = useCallback(
    async (kind: "fen" | "pgn") => {
      const text = kind === "fen" ? game.currentFen : game.exportPgn();
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(kind);
        setTimeout(() => setCopiedKey(null), 1500);
      } catch {
        setCopiedKey(null);
      }
    },
    [game]
  );

  const openingMatch = review?.opening || stream.frame?.opening;
  const phaseLabel =
    stream.frame?.phase === "opening"
      ? t.opening
      : stream.frame?.phase === "endgame"
        ? t.endgame
        : t.middlegame;

  const localIsOver =
    mode === "analyze" &&
    !game.inVariation &&
    game.moves.length >= 2 &&
    game.currentPly === game.moves.length &&
    game.chessInstance.isGameOver();

  const localFinishKey = `${game.gameKey}:${game.moves.length}`;

  const localResult = game.chessInstance.isCheckmate()
    ? game.chessInstance.turn() === "w"
      ? "0-1"
      : "1-0"
    : "1/2-1/2";

  const localReason = game.chessInstance.isCheckmate()
    ? t.endReasons.checkmate
    : game.chessInstance.isStalemate()
      ? t.endReasons.stalemate
      : game.chessInstance.isThreefoldRepetition()
        ? t.endReasons.repetition
        : game.chessInstance.isInsufficientMaterial()
          ? t.endReasons.insufficient_material
          : t.endReasons.draw;

  useEffect(() => {
    handleFullReviewRef.current = handleFullReview;
  }, [handleFullReview]);

  useEffect(() => {
    if (!localIsOver || review || reviewLoading) {
      return;
    }
    if (autoReviewedLocalKeyRef.current === localFinishKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (autoReviewedLocalKeyRef.current === localFinishKey) {
        return;
      }
      autoReviewedLocalKeyRef.current = localFinishKey;
      void handleFullReviewRef.current({
        headline: localResult === "1/2-1/2" ? t.drawTitle : t.gameOverTitle,
        result: localResult,
        reason: localReason,
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [localIsOver, review, reviewLoading, localFinishKey, localResult, localReason, t.drawTitle, t.gameOverTitle]);

  const topScore = stream.frame?.lines?.[0]?.score;
  const whiteWinPct = stream.frame?.whiteWinPct ?? 50;
  const gameTitle =
    game.headers.White && game.headers.Black
      ? `${game.headers.White} — ${game.headers.Black}`
      : null;

  return (
    <div className="h-[100dvh] md:min-h-screen md:h-auto overflow-hidden md:overflow-visible overflow-x-hidden flex flex-col bg-[#0B0E13] text-[#E2E8F0] pb-[env(safe-area-inset-bottom)]">
      <header className="border-b border-[#1D2431] bg-[#0F131A] shrink-0">
        <div className="w-full px-2.5 md:px-[10px] h-11 sm:h-13 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="md:hidden h-8 w-8 flex items-center justify-center rounded-md border border-[#232B38] bg-[#131822] text-[#CBD5E1] shrink-0 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigateMode("play")}
              className="hidden sm:flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <img
                src="/logo.jpg"
                alt="MiraChess"
                width={26}
                height={26}
                className="w-[26px] h-[26px] rounded-md object-cover"
              />
              <span className="font-semibold text-sm tracking-tight text-[#F8FAFC]">MiraChess</span>
            </button>

            <div className="inline-flex md:hidden items-center p-0.5 rounded-md border border-[#232B38] bg-[#0B0E13] shrink-0">
              <button
                type="button"
                onClick={() => navigateMode("play")}
                className={`inline-flex items-center gap-1 h-7 px-1.5 sm:px-2.5 rounded text-[11px] sm:text-xs font-medium cursor-pointer transition-colors ${
                  mode === "play"
                    ? "bg-[#10B981]/20 text-[#34D399]"
                    : "text-[#94A3B8] hover:text-[#E2E8F0]"
                }`}
              >
                <Swords className="hidden sm:inline w-3 h-3" />
                <span>{t.modePlay}</span>
              </button>
              <button
                type="button"
                onClick={() => navigateMode("analyze")}
                className={`h-7 px-1.5 sm:px-2.5 rounded text-[11px] sm:text-xs font-medium cursor-pointer transition-colors ${
                  mode === "analyze"
                    ? "bg-[#1A2332] text-[#F8FAFC]"
                    : "text-[#94A3B8] hover:text-[#E2E8F0]"
                }`}
              >
                {t.modeAnalyze}
              </button>
              <button
                type="button"
                onClick={() => navigateMode("library")}
                className={`inline-flex items-center gap-1 h-7 px-1.5 sm:px-2.5 rounded text-[11px] sm:text-xs font-medium cursor-pointer transition-colors ${
                  mode === "library"
                    ? "bg-[#1A2332] text-[#F8FAFC]"
                    : "text-[#94A3B8] hover:text-[#E2E8F0]"
                }`}
              >
                <BookMarked className="hidden sm:inline w-3 h-3" />
                <span>{lang === "uz" ? "O'yinlarim" : "My Games"}</span>
              </button>
            </div>

            {mode === "analyze" && (
              <div className="hidden lg:flex items-center gap-2 text-xs text-[#94A3B8] truncate">
                <span className="px-2 py-0.5 rounded bg-[#171D28] border border-[#242D3D] text-[#CBD5E1] text-[11px]">
                  {phaseLabel}
                </span>
                {openingMatch && (
                  <span className="truncate text-[#CBD5E1]">
                    <span className="font-mono text-[#F1F5F9] mr-1">{openingMatch.eco}</span>
                    {lang === "uz" ? openingMatch.nameUz : openingMatch.name}
                  </span>
                )}
                {gameTitle && (
                  <span className="hidden xl:inline text-[#94A3B8] truncate">• {gameTitle}</span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {mode === "analyze" &&
              game.moves.length > 0 &&
              (sync.syncStatus === "saved" ||
                sync.syncStatus === "saving" ||
                sync.syncStatus === "syncing" ||
                sync.syncStatus === "offline") && (
                <div
                  className={`hidden sm:inline-flex items-center gap-1 h-7 px-2 rounded border text-[11px] font-medium ${
                    sync.syncStatus === "saved"
                      ? "border-[#10B981]/30 bg-[#10B981]/10 text-[#34D399]"
                      : sync.syncStatus === "offline"
                        ? "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FBBF24]"
                        : "border-[#252E3E] bg-[#151B25] text-[#CBD5E1]"
                  }`}
                >
                  {sync.syncStatus === "saving" || sync.syncStatus === "syncing" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : sync.syncStatus === "offline" ? (
                    <CloudOff className="w-3 h-3" />
                  ) : (
                    <Cloud className="w-3 h-3" />
                  )}
                  <span>
                    {sync.syncStatus === "saved"
                      ? lang === "uz"
                        ? "Saqlandi"
                        : "Saved"
                      : sync.syncStatus === "offline"
                        ? lang === "uz"
                          ? "Oflayn"
                          : "Offline"
                        : lang === "uz"
                          ? "Sinxronlanmoqda..."
                          : "Syncing..."}
                  </span>
                </div>
              )}

            {mode === "analyze" && (
              <>
                <div className="hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md border border-[#1F2735] bg-[#131822] text-[11px] font-mono">
                  {stream.connected ? (
                    <Wifi className="w-3 h-3 text-[#10B981]" />
                  ) : (
                    <WifiOff className="w-3 h-3 text-[#F59E0B]" />
                  )}
                  <span className="text-[#CBD5E1]">
                    {stream.connected
                      ? stream.latencyMs !== null
                        ? `${stream.latencyMs}ms`
                        : t.connected
                      : t.reconnecting}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => navigateMode("import")}
                  className="inline-flex items-center justify-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs font-medium text-[#F1F5F9] cursor-pointer"
                  title={t.importBtn}
                  aria-label={t.importBtn}
                >
                  <Download className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span className="hidden sm:inline">{t.importBtn}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="inline-flex items-center justify-center gap-1 h-8 px-2 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs text-[#F1F5F9] cursor-pointer"
              title={sync.user?.displayName || (lang === "uz" ? "Hisob" : "Account")}
              aria-label={lang === "uz" ? "Hisob" : "Account"}
            >
              <UserIcon className="w-3.5 h-3.5 text-[#10B981]" />
              <span className="hidden lg:inline max-w-[90px] truncate text-[11px]">
                {sync.user?.displayName || ""}
              </span>
              {typeof sync.user?.elo === "number" && (
                <span className="hidden sm:inline font-mono text-[10px] px-1.5 py-0.2 rounded bg-[#10B981]/15 text-[#34D399] font-semibold">
                  {sync.user.elo}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                setSoundEnabled(next);
              }}
              className="hidden sm:flex h-8 w-8 items-center justify-center rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#CBD5E1] cursor-pointer"
              title={
                soundOn
                  ? lang === "uz"
                    ? "Ovozni o'chirish"
                    : "Mute sound"
                  : lang === "uz"
                    ? "Ovozni yoqish"
                    : "Enable sound"
              }
              aria-label={soundOn ? "Mute sound" : "Enable sound"}
            >
              {soundOn ? (
                <Volume2 className="w-3.5 h-3.5 text-[#10B981]" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-[#64748B]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setLang((prev) => (prev === "uz" ? "en" : "uz"))}
              className="h-8 min-w-[30px] px-1.5 sm:px-2 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] font-mono text-[11px] sm:text-xs font-semibold text-[#F1F5F9] cursor-pointer"
              aria-label={t.toggleLang}
            >
              {lang.toUpperCase()}
            </button>

            {mode === "analyze" && (
              <button
                type="button"
                onClick={() => navigateMode("settings")}
                className="h-8 w-8 flex items-center justify-center rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#F1F5F9] cursor-pointer"
                aria-label={t.settingsTitle}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex overflow-hidden md:overflow-visible">
        <AppSidebar
          mode={mode}
          lang={lang}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileSidebarOpen}
          userName={sync.user?.displayName}
          userElo={sync.user?.elo}
          onSelectMode={(next) => navigateMode(next)}
          onToggleCollapse={() => {
            setSidebarCollapsed((prev) => {
              const next = !prev;
              try {
                window.localStorage.setItem("chessuz_sidebar_collapsed_v1", next ? "1" : "0");
              } catch {}
              return next;
            });
          }}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onOpenImport={() => navigateMode("import")}
          onOpenPricing={() => navigateMode("pricing")}
          onOpenAccount={() => setAccountOpen(true)}
          onOpenSettings={() => navigateMode("settings")}
          onOpenOnboarding={() => {
            setShowOnboarding(true);
            trackAnalyticsEvent("onboarding_viewed");
          }}
        />
        <div className="flex-1 min-w-0 min-h-0 flex flex-col md:px-[10px]">
      {mode === "coach" ? (
        <CoachDNAView
          lang={lang}
          userId={sync.user?.id}
          isGuest={!sync.user || sync.user.authProvider === "guest"}
          onRequireAuth={(reason) => setAuthGateReason(reason)}
          onGoImport={() => navigateMode("import")}
          onGoAnalyze={() => navigateMode("analyze")}
        />
      ) : mode === "pricing" ? (
        <PricingView lang={lang} />
      ) : mode === "import" ? (
        <ImportView
          lang={lang}
          onAnalyzePgn={(pgn, meta) => void handleAnalyzeFinishedGame(pgn, meta)}
          onLoadPgn={(pgn, src) => {
            setReview(null);
            setReviewStage("moves");
            setOverviewMeta(null);
            autoReviewedLocalKeyRef.current = "";
            setSavedGameId(null);
            setSavedVersion(undefined);
            setGameSource(src || "pgn_import");
            setGameTitleInput("");
            setLocalDraftKey(`import_${Date.now()}`);
            setIdemKey(`idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
            const res = game.loadPgn(pgn);
            if (res.ok) {
              navigateMode("analyze");
            }
            return res;
          }}
          onLoadFen={(fen) => {
            setReview(null);
            setReviewStage("moves");
            setOverviewMeta(null);
            autoReviewedLocalKeyRef.current = "";
            setSavedGameId(null);
            setSavedVersion(undefined);
            setGameSource("manual");
            setGameTitleInput("");
            setLocalDraftKey(`fen_${Date.now()}`);
            setIdemKey(`idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
            const res = game.loadFen(fen);
            if (res.ok) {
              navigateMode("analyze");
            }
            return res;
          }}
        />
      ) : mode === "settings" ? (
        <SettingsView
          lang={lang}
          depth={depth}
          multiPv={multiPv}
          showArrows={showArrows}
          soundOn={soundOn}
          onChangeDepth={setDepth}
          onChangeMultiPv={setMultiPv}
          onToggleArrows={() => setShowArrows((v) => !v)}
          onToggleSound={() => {
            const next = !soundOn;
            setSoundOn(next);
            setSoundEnabled(next);
          }}
          onToggleLang={() => setLang((prev) => (prev === "uz" ? "en" : "uz"))}
          onOpenOnboarding={() => {
            setShowOnboarding(true);
            trackAnalyticsEvent("onboarding_viewed");
          }}
        />
      ) : mode === "library" ? (
        <GameLibraryView
          lang={lang}
          userId={sync.user?.id}
          activeGameId={savedGameId}
          onOpenGame={handleOpenSavedGame}
          onOpenImport={() => navigateMode("import")}
          onAnalyzeExternalGame={(pgn, meta) => void handleAnalyzeFinishedGame(pgn, meta)}
          onOpenExternalBoard={(pgn, src) => {
            setReview(null);
            setReviewStage("moves");
            setOverviewMeta(null);
            autoReviewedLocalKeyRef.current = "";
            setSavedGameId(null);
            setSavedVersion(undefined);
            setGameSource(src);
            setGameTitleInput("");
            setLocalDraftKey(`ext_${Date.now()}`);
            setIdemKey(`idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
            navigateMode("analyze");
            game.loadPgn(pgn, true);
          }}
        />
      ) : mode === "play" ? (
        <PlayArena
          lang={lang}
          initialGameCode={initialGameCode}
          initialToken={initialGameToken}
          telegramBotUsername={health?.telegramBot}
          onAnalyzeGame={(pgn, meta) => void handleAnalyzeFinishedGame(pgn, meta)}
        />
      ) : reviewStage === "summary" ? (
        <GameOverviewScreen
          lang={lang}
          loading={reviewLoading}
          liveProgress={liveReviewProgress}
          error={reviewError}
          review={review}
          canNotifyTelegram={sync.user?.authProvider === "telegram"}
          notifyTelegram={notifyTelegram}
          onToggleNotifyTelegram={() => setNotifyTelegram((v) => !v)}
          onRunInBackground={() => {
            setReviewInBackground(true);
            setReviewStage("moves");
          }}
          headline={
            overviewMeta?.headline ||
            (lang === "uz" ? "Umumiy baholar" : "Game Summary")
          }
          result={overviewMeta?.result || game.headers.Result || localResult}
          reason={overviewMeta?.reason || ""}
          whiteName={game.headers.White || t.whiteCol}
          blackName={game.headers.Black || t.blackCol}
          onStartMoveReview={(startPly) => {
            setReviewStage("moves");
            setRightTab("moves");
            const target =
              typeof startPly === "number"
                ? startPly
                : review && review.plies.length > 0
                  ? 1
                  : 0;
            game.goToPly(target);
          }}
          onRetryReview={() => void handleFullReview(overviewMeta ?? undefined)}
          onBackToPlay={() => {
            setReviewStage("moves");
            navigateMode("play");
          }}
        />
      ) : (
      <main className="flex-1 min-h-0 overflow-hidden md:overflow-visible w-full max-w-[1240px] px-2 md:px-0 py-1.5 sm:py-3 flex flex-col md:block">
        <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(0,550px)_minmax(320px,1fr)] xl:grid-cols-[minmax(0,640px)_minmax(360px,1fr)] gap-2 md:gap-4 md:items-start">
          <div className="space-y-1.5 md:space-y-2 shrink-0">
            <div className="md:hidden">
              <EvalBar
                score={topScore}
                outcome={stream.frame?.outcome}
                winner={stream.frame?.winner}
                whiteWinPct={whiteWinPct}
                flipped={flipped}
                orientation="horizontal"
              />
            </div>

            <div className="flex items-stretch justify-center md:justify-start md:gap-2">
              <div className="hidden md:flex">
                <EvalBar
                  score={topScore}
                  outcome={stream.frame?.outcome}
                  winner={stream.frame?.winner}
                  whiteWinPct={whiteWinPct}
                  flipped={flipped}
                  orientation="vertical"
                />
              </div>
              <BoardViewport
                chess={game.chessInstance}
                fen={game.currentFen}
                lang={lang}
                flipped={flipped}
                lastMove={
                  game.currentMoveNode
                    ? { from: game.currentMoveNode.from, to: game.currentMoveNode.to }
                    : null
                }
                moveBadge={boardMoveBadge}
                arrows={boardArrows}
                showArrows={showArrows && engineEnabled}
                maxWidthClass="max-w-[min(100%,48dvh)] md:max-w-[580px] xl:max-w-[600px]"
                onMove={(from, to, promo) => {
                  const ok = game.makeMove(from, to, promo);
                  if (ok) {
                    triggerHaptic("light");
                  }
                  return ok;
                }}
              />
            </div>

            <div className="grid grid-cols-6 gap-1.5 md:hidden">
              <button
                type="button"
                onClick={() => game.goToPly(0)}
                disabled={!game.inVariation && game.currentPly === 0}
                className="flex items-center justify-center h-10 rounded-md border border-[#252E3E] bg-[#151B25] active:bg-[#1E2736] disabled:opacity-35 text-[#F1F5F9] cursor-pointer"
                aria-label={t.firstMove}
              >
                <ChevronFirst className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={game.stepBack}
                disabled={!game.inVariation && game.currentPly === 0}
                className="flex items-center justify-center h-10 rounded-md border border-[#252E3E] bg-[#151B25] active:bg-[#1E2736] disabled:opacity-35 text-[#F1F5F9] cursor-pointer"
                aria-label={t.prevMove}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={game.stepForward}
                disabled={!game.inVariation && game.currentPly >= game.moves.length}
                className="flex items-center justify-center h-10 rounded-md border border-[#252E3E] bg-[#151B25] active:bg-[#1E2736] disabled:opacity-35 text-[#F1F5F9] cursor-pointer"
                aria-label={t.nextMove}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => game.goToPly(game.moves.length)}
                disabled={!game.inVariation && game.currentPly >= game.moves.length}
                className="flex items-center justify-center h-10 rounded-md border border-[#252E3E] bg-[#151B25] active:bg-[#1E2736] disabled:opacity-35 text-[#F1F5F9] cursor-pointer"
                aria-label={t.lastMove}
              >
                <ChevronLast className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setFlipped((v) => !v)}
                className="flex items-center justify-center h-10 rounded-md border border-[#252E3E] bg-[#151B25] active:bg-[#1E2736] text-[#F1F5F9] cursor-pointer"
                title={t.flipBoard}
                aria-label={t.flipBoard}
              >
                <FlipVertical2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleClearBoard}
                className={`flex items-center justify-center h-10 rounded-md border cursor-pointer transition-colors ${
                  confirmClear
                    ? "border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5]"
                    : "border-[#252E3E] bg-[#151B25] active:bg-[#1E2736] text-[#94A3B8]"
                }`}
                title={confirmClear ? (lang === "uz" ? "Tozalashni tasdiqlash" : "Confirm clear") : t.resetBoard}
                aria-label={confirmClear ? (lang === "uz" ? "Tozalashni tasdiqlash" : "Confirm clear") : t.resetBoard}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_minmax(0,1fr)] md:flex md:flex-wrap items-center md:justify-between gap-1.5 md:pl-12">
              <div className="contents md:flex md:items-center md:gap-1.5">
                <button
                  type="button"
                  onClick={() => setEngineEnabled((v) => !v)}
                  className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 h-10 md:h-8 px-1.5 sm:px-2.5 rounded-md border text-[11px] sm:text-xs font-medium whitespace-nowrap min-w-0 cursor-pointer ${
                    engineEnabled
                      ? "border-[#10B981]/35 bg-[#10B981]/12 text-[#34D399]"
                      : "border-[#252E3E] bg-[#151B25] text-[#CBD5E1]"
                  }`}
                >
                  {engineEnabled ? <Pause className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" /> : <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />}
                  <span className="truncate">{engineEnabled ? t.engineRunning : t.enginePaused}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFlipped((v) => !v)}
                  className="hidden md:flex h-8 w-8 items-center justify-center rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#F1F5F9] cursor-pointer"
                  title={t.flipBoard}
                  aria-label={t.flipBoard}
                >
                  <FlipVertical2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleClearBoard}
                  className={`hidden md:flex h-8 px-2 items-center justify-center gap-1 rounded-md border cursor-pointer transition-colors ${
                    confirmClear
                      ? "border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5] text-xs font-medium"
                      : "border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#94A3B8]"
                  }`}
                  title={t.resetBoard}
                  aria-label={t.resetBoard}
                >
                  <Trash2 className="w-4 h-4" />
                  {confirmClear && <span>{lang === "uz" ? "O'chirish?" : "Clear?"}</span>}
                </button>
              </div>

              <div className="contents md:flex md:items-center md:gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopy("fen")}
                  className={`inline-flex items-center justify-center gap-1 h-10 md:h-8 px-2 sm:px-2.5 rounded-md border text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer ${
                    copiedKey === "fen"
                      ? "border-[#10B981]/50 bg-[#10B981]/15 text-[#34D399]"
                      : "border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#F1F5F9]"
                  }`}
                  title={copiedKey === "fen" ? t.copied : lang === "uz" ? "Holatni nusxalash" : "Copy position"}
                >
                  {copiedKey === "fen" ? (
                    <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#10B981] shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#94A3B8] shrink-0" />
                  )}
                  <span>{lang === "uz" ? "Holat" : "Pos"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopy("pgn")}
                  className={`inline-flex items-center justify-center gap-1 h-10 md:h-8 px-2 sm:px-2.5 rounded-md border text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer ${
                    copiedKey === "pgn"
                      ? "border-[#10B981]/50 bg-[#10B981]/15 text-[#34D399]"
                      : "border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#F1F5F9]"
                  }`}
                  title={copiedKey === "pgn" ? t.copied : lang === "uz" ? "O'yinni nusxalash" : "Copy game"}
                >
                  {copiedKey === "pgn" ? (
                    <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#10B981] shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#94A3B8] shrink-0" />
                  )}
                  <span>{lang === "uz" ? "O'yin" : "Game"}</span>
                </button>

                {review && !reviewLoading ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!game.inVariation && game.currentPly < game.moves.length) {
                        game.stepForward();
                      } else {
                        game.goToPly(0);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 h-10 md:h-8 px-2 sm:px-3 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-[11px] sm:text-xs font-semibold whitespace-nowrap min-w-0 cursor-pointer"
                  >
                    <span className="truncate">
                      {!game.inVariation && game.currentPly < game.moves.length
                        ? lang === "uz"
                          ? "Keyingi"
                          : "Next"
                        : lang === "uz"
                          ? "Boshidan"
                          : "Restart"}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={game.moves.length === 0 || reviewLoading}
                    onClick={() => void handleFullReview()}
                    className="inline-flex items-center justify-center gap-1 sm:gap-1.5 h-10 md:h-8 px-1.5 sm:px-3 rounded-md bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#052E16] text-[11px] sm:text-xs font-semibold whitespace-nowrap min-w-0 cursor-pointer"
                  >
                    <BarChart3 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span className="truncate">{reviewLoading ? t.reviewing : t.reviewGameBtn}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <aside
            ref={asideRef}
            className="flex-1 min-h-0 overflow-y-auto md:overflow-visible overscroll-contain space-y-2.5 min-w-0 pb-2 md:pb-0"
          >
            {stream.error && (
              <div
                role="alert"
                className="px-3 py-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]"
              >
                {stream.error}
              </div>
            )}

            {reviewError && (
              <div
                role="alert"
                className="px-3 py-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]"
              >
                {reviewError}
              </div>
            )}

            {sync.syncStatus === "conflict" && (
              <div className="rounded-lg border border-[#F59E0B]/45 bg-[#F59E0B]/10 p-2.5 space-y-2 text-xs">
                <p className="text-[#FDE68A] font-medium">
                  {lang === "uz"
                    ? "Bu o'yin boshqa qurilmada yangilangan. Qaysi versiyani saqlaymiz?"
                    : "This game was updated on another device. Which version should we keep?"}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {sync.conflictServerGame && (
                    <button
                      type="button"
                      onClick={() => handleOpenSavedGame(sync.conflictServerGame!)}
                      className="h-7 px-2.5 rounded bg-[#151B25] border border-[#2A3447] text-[#F1F5F9] cursor-pointer"
                    >
                      {lang === "uz" ? "Server versiyasi" : "Use server"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void sync.saveImmediately(
                        localDraftKey,
                        buildSavePayload({ forceOverwrite: true }),
                        (rec) => {
                          setSavedVersion(rec.version);
                        }
                      );
                    }}
                    className="h-7 px-2.5 rounded bg-[#10B981] text-[#052E16] font-semibold cursor-pointer"
                  >
                    {lang === "uz" ? "Mening versiyam" : "Keep mine"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cloneKey = `clone_${Date.now()}`;
                      setLocalDraftKey(cloneKey);
                      void sync.saveImmediately(
                        cloneKey,
                        buildSavePayload({
                          id: undefined,
                          expectedVersion: undefined,
                          allowDuplicate: true,
                          title: `${gameTitleInput || "O'yin"} (Nusxa)`,
                        }),
                        (rec) => {
                          setSavedGameId(rec.id);
                          setSavedVersion(rec.version);
                        }
                      );
                    }}
                    className="h-7 px-2.5 rounded border border-[#38BDF8]/40 bg-[#38BDF8]/12 text-[#7DD3FC] cursor-pointer"
                  >
                    {lang === "uz" ? "Nusxa yaratish" : "Save as copy"}
                  </button>
                </div>
              </div>
            )}

            <MoveExplanationCard
              frame={stream.frame}
              reviewedPly={activeReviewedPly}
              review={validatedReview}
              currentPly={game.currentPly}
              inVariation={game.inVariation}
              lang={lang}
              onPreviewBestMove={(uci) => {
                game.previewAlternativeAtPreviousPly(uci);
              }}
              onPlayReply={(uci) => {
                game.playUciSequence([uci]);
              }}
              onRetryMove={game.currentPly > 0 ? game.stepBack : undefined}
              onNextMove={game.stepForward}
              onOpenSummary={validatedReview ? () => setReviewStage("summary") : undefined}
            />

            <VariationCommentBar
              lang={lang}
              activeNodeId={game.activeNodeId}
              activeComment={game.activeComment}
              inVariation={game.inVariation}
              siblingVariations={game.siblingVariations}
              childVariations={game.childVariations}
              onSelectNode={game.selectNode}
              onReturnToMainline={game.returnToMainline}
              onPromoteVariation={() => game.promoteCurrentVariation()}
              onDeleteVariation={() => game.deleteCurrentVariation()}
              onSaveComment={(text) => game.setMoveComment(text)}
            />

            {!validatedReview && (
              <EngineLinesPanel
                frame={stream.frame}
                analyzing={stream.analyzing}
                engineName={health?.engine.name || "Stockfish 19"}
                lang={lang}
                onPlaySequence={(uciSeq) => {
                  game.playUciSequence(uciSeq);
                }}
              />
            )}

            {validatedReview && (
              <EvalGraph
                plies={validatedReview.plies}
                currentPly={game.currentPly}
                lang={lang}
                onSelectPly={game.goToPly}
              />
            )}

            <section className="rounded-lg border border-[#232B38] bg-[#12161E] overflow-hidden">
              <div className="grid grid-cols-2 border-b border-[#1E2532] bg-[#151A24] text-xs">
                <button
                  type="button"
                  onClick={() => setRightTab("moves")}
                  className={`min-h-[40px] sm:min-h-[36px] font-medium cursor-pointer ${
                    rightTab === "moves"
                      ? "text-[#F8FAFC] border-b-2 border-[#10B981] bg-[#12161E]"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  {t.movesTab} ({game.moves.length})
                </button>
                <button
                  type="button"
                  disabled={!validatedReview}
                  onClick={() => setRightTab("review")}
                  className={`min-h-[40px] sm:min-h-[36px] font-medium disabled:opacity-40 cursor-pointer ${
                    rightTab === "review"
                      ? "text-[#F8FAFC] border-b-2 border-[#10B981] bg-[#12161E]"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  {t.reviewTab}
                </button>
              </div>

              {rightTab === "review" && validatedReview ? (
                <GameReviewSummary
                  review={validatedReview}
                  lang={lang}
                  onJumpToPly={(ply) => {
                    game.goToPly(ply);
                  }}
                />
              ) : (
                <MoveHistoryPanel
                  moves={game.moves}
                  currentPly={game.currentPly}
                  inVariation={game.inVariation}
                  reviewedPlies={validatedReview?.plies}
                  lang={lang}
                  onSelectPly={game.goToPly}
                  onStepBack={game.stepBack}
                  onStepForward={game.stepForward}
                />
              )}
            </section>

            {validatedReview && (
              <EngineLinesPanel
                frame={stream.frame}
                analyzing={stream.analyzing}
                engineName={health?.engine.name || "Stockfish 19"}
                lang={lang}
                onPlaySequence={(uciSeq) => {
                  game.playUciSequence(uciSeq);
                }}
              />
            )}
          </aside>
        </div>
      </main>
      )}
        </div>
      </div>

      {showOnboarding && (
        <OnboardingView
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === "uz" ? "en" : "uz"))}
          onContinue={() => {
            setShowOnboarding(false);
            try {
              window.localStorage.setItem("chessuz_onboarded_v1", "1");
            } catch {}
            trackAnalyticsEvent("onboarding_completed");
          }}
        />
      )}

      <LeaveGameModal
        open={leaveModalOpen}
        lang={lang}
        isGuest={!sync.user || sync.user.authProvider === "guest"}
        onCancel={() => setLeaveModalOpen(false)}
        onConfirm={() => void handleConfirmLeaveGame()}
      />

      <AuthPromptModal
        open={authGateReason !== null}
        reason={authGateReason}
        lang={lang}
        onClose={() => setAuthGateReason(null)}
        onOpenAuth={() => setAccountOpen(true)}
      />

      <AccountModal
        open={accountOpen}
        lang={lang}
        user={sync.user}
        onClose={() => setAccountOpen(false)}
        onRegister={sync.handleRegister}
        onLogin={async (u, p) => {
          const resp = await sync.handleLogin(u, p);
          setSavedGameId(null);
          setSavedVersion(undefined);
          setReview(null);
          game.resetBoard();
          return resp;
        }}
        onLogout={async () => {
          await sync.handleLogout();
          setSavedGameId(null);
          setSavedVersion(undefined);
          setReview(null);
          game.resetBoard();
        }}
      />

      {reviewInBackground && (reviewLoading || review) && (
        <div className="fixed bottom-4 right-4 z-40">
          <button
            type="button"
            onClick={() => {
              setReviewInBackground(false);
              navigateMode("analyze");
              setReviewStage("summary");
            }}
            className={`h-10 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 shadow-lg cursor-pointer transition-colors ${
              reviewLoading
                ? "border-[#2A3548] bg-[#12161E] hover:bg-[#1A212E] text-[#F1F5F9]"
                : "border-[#10B981]/50 bg-[#10B981] hover:bg-[#059669] text-[#052E16]"
            }`}
          >
            {reviewLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-[#10B981] animate-spin" />
                <span className="font-mono">
                  {liveReviewProgress && liveReviewProgress.totalPlies > 0
                    ? `${lang === "uz" ? "Tahlil" : "Review"}: ${liveReviewProgress.completedPlies}/${liveReviewProgress.totalPlies}`
                    : lang === "uz"
                      ? "Tahlil ketmoqda..."
                      : "Reviewing..."}
                </span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>{lang === "uz" ? "Tahlil tayyor — Ko'rish" : "Review Ready — Open"}</span>
              </>
            )}
          </button>
        </div>
      )}

      <TurnstileVerifier />
    </div>
  );
}
