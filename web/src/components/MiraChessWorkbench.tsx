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
  Ellipsis,
  FlipVertical2,
  Loader2,
  Menu,
  SlidersHorizontal,
  Swords,
  Trash2,
  User as UserIcon,
  Volume2,
  VolumeX,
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
import { ImportView, type ImportTab } from "@/components/ImportView";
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
import { usePreferences } from "@/hooks/usePreferences";
import { useChessGame } from "@/hooks/useChessGame";
import {
  loadActiveLocalDraft,
  saveActiveLocalDraft,
  useGameSync,
} from "@/hooks/useGameSync";
import { fetchHealth, streamFullReview } from "@/lib/api";
import { setSoundEnabled } from "@/lib/chessSounds";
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
import type { HealthResponse, LiveReviewProgress, ReviewResponse } from "@/lib/types";

export function MiraChessWorkbench({
  initialMode = "play",
}: {
  initialMode?: WorkbenchMode;
}) {
  const [mode, setMode] = useState<WorkbenchMode>(initialMode);
  const [importTab, setImportTab] = useState<ImportTab>("external");
  const [initialGameCode, setInitialGameCode] = useState<string>("");
  const [initialGameToken, setInitialGameToken] = useState<string>("");
  const [flippedOverride, setFlippedOverride] = useState<boolean | null>(null);
  const [mobileBoardToolsOpen, setMobileBoardToolsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [authGateReason, setAuthGateReason] = useState<AuthGateReason | null>(null);
  const [rightTab, setRightTab] = useState<"moves" | "review">("moves");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [review, setReview] = useState<ReviewResponse | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [liveReviewProgress, setLiveReviewProgress] = useState<LiveReviewProgress | null>(null);
  const [reviewInBackground, setReviewInBackground] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"fen" | "pgn" | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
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

  const restoredUserRef = useRef<string>("");
  const skipNextAutoSaveRef = useRef<boolean>(false);
  const autoReviewedLocalKeyRef = useRef<string>("");
  const handleFullReviewRef = useRef<
    (meta?: { headline?: string; result?: string; reason?: string }) => Promise<void>
  >(async () => {});

  const game = useChessGame();
  const sync = useGameSync();
  const settingsUserId = sync.user && sync.user.authProvider !== "guest" ? sync.user.id : "";
  const { values: preferences, status: preferencesStatus, update: updatePreferences } = usePreferences(settingsUserId);
  const { lang, sound: soundOn, showArrows, depth, multiPv, engineEnabled, notifyTelegram, sidebarCollapsed, autoReview } = preferences;
  const flipped = flippedOverride ?? (preferences.orientation === "black");
  const t = DICTIONARY[lang];
  const toggleLanguage = () => updatePreferences({ lang: lang === "uz" ? "en" : "uz" });

  useEffect(() => { setSoundEnabled(soundOn, false); }, [soundOn]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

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
    (nextMode: WorkbenchMode, opts?: { keepGameParam?: boolean; replace?: boolean; importTab?: ImportTab }) => {
      if (nextMode === "play" && !opts?.keepGameParam) {
        setInitialGameCode("");
        setInitialGameToken("");
      }
      if (nextMode === "import") setImportTab(opts?.importTab ?? "external");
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
    const params = new URLSearchParams(window.location.search);
    const savedParam = params.get("saved");
    if (!savedParam && window.location.pathname !== "/analyze") return;
    restoredUserRef.current = uid;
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
      setFlippedOverride(draft.payload.boardOrientation === "b");
      setLocalDraftKey(draft.localKey);
    }
  }, [sync.authReady, sync.user?.id, game, mode]);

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
        setFlippedOverride(!flipped);
      } else if (e.key === " " && tag !== "BUTTON" && tag !== "A") {
        e.preventDefault();
        updatePreferences({ engineEnabled: !engineEnabled });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [game, accountOpen, mode, flipped, engineEnabled, updatePreferences]);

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
      setFlippedOverride(rec.boardOrientation === "b");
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
      const loaded = game.loadPgn(pgn, true);
      if (!loaded.ok) return loaded;
      const effectiveSource = meta?.source || "live";
      setInitialGameCode("");
      setInitialGameToken("");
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
      await runStreamingReview(pgn, {
        autoSaveNewKey: newKey,
        autoSaveIdem: newIdem,
        autoSaveSource: effectiveSource,
      });
      return loaded;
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
    if (!autoReview || !localIsOver || review || reviewLoading) {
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
  }, [autoReview, localIsOver, review, reviewLoading, localFinishKey, localResult, localReason, t.drawTitle, t.gameOverTitle]);

  const topScore = stream.frame?.lines?.[0]?.score;
  const whiteWinPct = stream.frame?.whiteWinPct ?? 50;
  const gameTitle =
    game.headers.White && game.headers.Black
      ? `${game.headers.White} — ${game.headers.Black}`
      : null;

  return (
    <div className="workspace-shell h-[100dvh] md:min-h-screen md:h-auto overflow-hidden md:overflow-visible overflow-x-hidden flex flex-col bg-[#0B0E13] text-[#E2E8F0] pb-[env(safe-area-inset-bottom)]">
      <header inert={showOnboarding || undefined} className="workspace-header border-b shrink-0" data-mode={mode}>
        <div className="workspace-header-inner w-full flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="md:hidden h-8 w-8 flex items-center justify-center rounded-md border border-[#232B38] bg-[#131822] text-[#CBD5E1] shrink-0 cursor-pointer"
              aria-label={lang === "uz" ? "Menyuni ochish" : "Open menu"}
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigateMode("play")}
              className="workspace-brand hidden sm:flex items-center shrink-0 cursor-pointer"
            >
              <img
                src="/logo.jpg"
                alt=""
                width={26}
                height={26}
                className="w-[26px] h-[26px] rounded-md object-cover"
              />
              <span className="font-semibold text-sm tracking-tight text-[#F8FAFC]">MiraChess</span>
            </button>

            <div className="workspace-quick-nav inline-flex md:hidden items-center p-0.5 rounded-md border border-[#232B38] bg-[#0B0E13] shrink-0">
              <button
                type="button"
                onClick={() => navigateMode("play")}
                aria-current={mode === "play" ? "page" : undefined}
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
                aria-current={mode === "analyze" ? "page" : undefined}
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
                aria-current={mode === "library" ? "page" : undefined}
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
              className="workspace-account inline-flex items-center justify-center gap-1 h-8 px-2 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs text-[#F1F5F9] cursor-pointer"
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
              onClick={() => updatePreferences({ sound: !soundOn })}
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
              onClick={toggleLanguage}
              className="h-8 min-w-[30px] px-1.5 sm:px-2 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] font-mono text-[11px] sm:text-xs font-semibold text-[#F1F5F9] cursor-pointer"
              aria-label={t.toggleLang}
            >
              {lang.toUpperCase()}
            </button>

            {mode === "analyze" && (
              <button
                type="button"
                onClick={() => navigateMode("settings")}
                className="workspace-settings h-8 w-8 flex items-center justify-center rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#F1F5F9] cursor-pointer"
                aria-label={t.settingsTitle}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <div inert={showOnboarding || undefined} className="flex-1 min-h-0 flex overflow-hidden md:overflow-visible">
        <AppSidebar
          mode={mode}
          lang={lang}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileSidebarOpen}
          userName={sync.user?.displayName}
          userElo={sync.user?.elo}
          onSelectMode={(next) => navigateMode(next)}
          onToggleCollapse={() => updatePreferences({ sidebarCollapsed: !sidebarCollapsed })}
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
          key={sync.user?.id ?? "coach"}
          lang={lang}
          preferences={preferences}
          userId={sync.user?.id}
          isGuest={!sync.user || sync.user.authProvider === "guest"}
          onRequireAuth={(reason) => setAuthGateReason(reason)}
          onGoImport={() => navigateMode("import", { importTab: "pgn" })}
          onGoAnalyze={() => navigateMode("analyze")}
        />
      ) : mode === "pricing" ? (
        <PricingView lang={lang} />
      ) : mode === "import" ? (
        <ImportView
          initialTab={importTab}
          lang={lang}
          maxPgnBytes={sync.limits?.maxPgnImportBytes}
          onAnalyzePgn={handleAnalyzeFinishedGame}
          onLoadPgn={(pgn, src) => {
            const result = game.loadPgn(pgn);
            if (!result.ok) return result;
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
            navigateMode("analyze");
            return result;
          }}
          onLoadFen={(fen) => {
            const result = game.loadFen(fen);
            if (!result.ok) return result;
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
            navigateMode("analyze");
            return result;
          }}
        />
      ) : mode === "settings" ? (
        <SettingsView
          values={preferences}
          status={preferencesStatus}
          accountName={settingsUserId ? sync.user?.displayName : undefined}
          onOpenAccount={() => setAccountOpen(true)}
          onChange={(changes) => {
            if (changes.orientation) setFlippedOverride(null);
            updatePreferences(changes);
          }}
          onOpenOnboarding={() => {
            setShowOnboarding(true);
            trackAnalyticsEvent("onboarding_viewed");
          }}
        />
      ) : mode === "library" ? (
        <GameLibraryView
          key={sync.user?.id ?? "library"}
          lang={lang}
          userId={sync.user?.id}
          activeGameId={savedGameId}
          onOpenGame={handleOpenSavedGame}
          onOpenImport={() => navigateMode("import", { importTab: "pgn" })}
          onAnalyzeExternalGame={handleAnalyzeFinishedGame}
          onOpenExternalBoard={(pgn, src) => {
            const result = game.loadPgn(pgn, true);
            if (!result.ok) return result;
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
            return result;
          }}
        />
      ) : mode === "play" ? (
        <PlayArena
          lang={lang}
          preferences={preferences}
          currentUserId={sync.user && sync.user.authProvider !== "guest" ? sync.user.id : undefined}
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
          onToggleNotifyTelegram={() => updatePreferences({ notifyTelegram: !notifyTelegram })}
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
      <main className="analysis-scroll">
        <div className="analysis-workspace">
          <header className="analysis-banner">
            <div>
              <h1>{lang === "uz" ? "Shaxmat tahlili" : "Chess analysis"}</h1>
              <p>
                {gameTitle && <strong>{gameTitle}</strong>}
                {openingMatch
                  ? <span>{openingMatch.eco} · {lang === "uz" ? openingMatch.nameUz : openingMatch.name}</span>
                  : <span>{stream.frame?.phase && game.currentPly > 0
                      ? phaseLabel
                      : (lang === "uz" ? "Doskada yurish qiling yoki partiyani yuklang." : "Make a move or import a game.")}</span>}
              </p>
            </div>
          </header>
          <div className="analysis-layout">
          <section className="analysis-board-panel" aria-label={lang === "uz" ? "Tahlil doskasi" : "Analysis board"}>
            <div className="analysis-eval-horizontal">
              <EvalBar
                score={topScore}
                outcome={stream.frame?.outcome}
                winner={stream.frame?.winner}
                whiteWinPct={whiteWinPct}
                flipped={flipped}
                orientation="horizontal"
              />
            </div>

            <div className="analysis-board-frame">
              <div className="analysis-eval-vertical">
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
                preferences={preferences}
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
                maxWidthClass="analysis-board"
                onMove={(from, to, promo) => {
                  const ok = game.makeMove(from, to, promo);
                  if (ok && preferences.haptics) {
                    triggerHaptic("light");
                  }
                  return ok;
                }}
              />
            </div>

            <div className="analysis-toolbar" data-expanded={mobileBoardToolsOpen}>
              <div className="analysis-navigation" role="group" aria-label={lang === "uz" ? "Doska boshqaruvi" : "Board controls"}>
                <button
                  type="button"
                  onClick={() => game.goToPly(0)}
                  disabled={!game.inVariation && game.currentPly === 0}
                  className="analysis-button analysis-tool-extra"
                  aria-label={t.firstMove}
                >
                  <ChevronFirst className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={game.stepBack}
                  disabled={!game.inVariation && game.currentPly === 0}
                  className="analysis-button"
                  aria-label={t.prevMove}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={game.stepForward}
                  disabled={!game.inVariation && game.currentPly >= game.moves.length}
                  className="analysis-button"
                  aria-label={t.nextMove}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => game.goToPly(game.moves.length)}
                  disabled={!game.inVariation && game.currentPly >= game.moves.length}
                  className="analysis-button analysis-tool-extra"
                  aria-label={t.lastMove}
                >
                  <ChevronLast className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setFlippedOverride(!flipped)}
                  className="analysis-button analysis-tool-extra"
                  title={t.flipBoard}
                  aria-label={t.flipBoard}
                >
                  <FlipVertical2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleClearBoard}
                  className="analysis-button analysis-tool-extra"
                  data-confirming={confirmClear}
                  title={confirmClear ? (lang === "uz" ? "Tozalashni tasdiqlash" : "Confirm clear") : t.resetBoard}
                  aria-label={confirmClear ? (lang === "uz" ? "Tozalashni tasdiqlash" : "Confirm clear") : t.resetBoard}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="analysis-actions">
                <button
                  type="button"
                  onClick={() => handleCopy("fen")}
                  className="analysis-button analysis-tool-extra" data-copied={copiedKey === "fen"}
                  aria-label={lang === "uz" ? "Holatni nusxalash" : "Copy position"}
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
                  className="analysis-button analysis-tool-extra" data-copied={copiedKey === "pgn"}
                  aria-label={lang === "uz" ? "O‘yinni nusxalash" : "Copy game"}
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
                    className="analysis-button analysis-primary"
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
                    className="analysis-button analysis-primary"
                  >
                    <BarChart3 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span className="truncate">{reviewLoading ? t.reviewing : t.reviewGameBtn}</span>
                  </button>
                )}
              </div>
            <button
              type="button"
              className="analysis-button analysis-more-button"
              aria-expanded={mobileBoardToolsOpen}
              aria-label={lang === "uz" ? "Qo‘shimcha doska amallari" : "More board actions"}
              onClick={() => setMobileBoardToolsOpen((open) => !open)}
            >
              <Ellipsis aria-hidden="true" />
            </button>
            </div>
          </section>

          <aside className="analysis-sidebar">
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

            {!validatedReview && (
              <EngineLinesPanel
                frame={stream.frame}
                analyzing={stream.analyzing}
                connected={stream.connected}
                latencyMs={stream.latencyMs}
                enabled={engineEnabled}
                onToggle={() => updatePreferences({ engineEnabled: !engineEnabled })}
                engineName={health?.engine.name || "Stockfish 19"}
                lang={lang}
                onPlaySequence={(uciSeq) => {
                  game.playUciSequence(uciSeq);
                }}
              />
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

            {validatedReview && (
              <EvalGraph
                plies={validatedReview.plies}
                currentPly={game.currentPly}
                lang={lang}
                onSelectPly={game.goToPly}
              />
            )}

            <section className="analysis-panel">
              <div className="analysis-tabs" role="group" aria-label={lang === "uz" ? "Partiya tafsilotlari" : "Game details"}>
                <button
                  type="button"
                  onClick={() => setRightTab("moves")}
                  aria-pressed={rightTab === "moves"}
                >
                  {t.movesTab} ({game.moves.length})
                </button>
                <button
                  type="button"
                  disabled={!validatedReview}
                  onClick={() => setRightTab("review")}
                  aria-pressed={rightTab === "review"}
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
                />
              )}
            </section>

            {validatedReview && (
              <EngineLinesPanel
                frame={stream.frame}
                analyzing={stream.analyzing}
                connected={stream.connected}
                latencyMs={stream.latencyMs}
                enabled={engineEnabled}
                onToggle={() => updatePreferences({ engineEnabled: !engineEnabled })}
                engineName={health?.engine.name || "Stockfish 19"}
                lang={lang}
                onPlaySequence={(uciSeq) => {
                  game.playUciSequence(uciSeq);
                }}
              />
            )}
          </aside>
        </div>
        </div>
      </main>
      )}
        </div>
      </div>

      {showOnboarding && (
        <OnboardingView
          lang={lang}
          onToggleLang={toggleLanguage}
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
        ready={sync.authReady}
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
