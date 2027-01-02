"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Download,
  Eye,
  Lightbulb,
  Loader2,
  RotateCcw,
  Square as StopIcon,
  Target,
  TrendingUp,
} from "lucide-react";
import { fetchExternalGamesPage, requestFullReview } from "@/lib/api";
import { CustomSelect } from "./CustomSelect";
import {
  fetchCoachDNA,
  type CoachDNAReport,
  type PersonalPuzzle,
} from "@/lib/guestAnalyticsApi";
import {
  LibraryDuplicateError,
  saveGameAnalysisToLibrary,
  saveLibraryGame,
  type SaveGamePayload,
} from "@/lib/libraryApi";
import {
  computeGameFingerprint,
  getMainlineNodes,
  importPGNToTree,
} from "@/lib/moveTree";
import type { Language } from "@/lib/types";
import type { Preferences } from "@/lib/preferences";
import { BoardViewport, type BoardArrow } from "./BoardViewport";

interface CoachDNAViewProps {
  preferences: Preferences;
  lang: Language;
  userId?: string;
  isGuest?: boolean;
  onRequireAuth?: (reason: "dna_batch" | "library" | "rated_play") => void;
  onGoImport: () => void;
  onGoAnalyze: () => void;
}

type CoachTab = "dna" | "trainer" | "import";
type PuzzleState = "solving" | "wrong" | "solved" | "revealed";

const SOLVED_STORAGE_KEY = "mirachess_solved_puzzles_v1";

function loadSolvedIds(): Set<string> {
  if (typeof window === "undefined") {
    return new Set();
  }
  try {
    const raw = window.localStorage.getItem(SOLVED_STORAGE_KEY);
    if (!raw) {
      return new Set();
    }
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveSolvedIds(ids: Set<string>): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(SOLVED_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-200)));
  } catch {}
}

function phaseName(phase: string, lang: Language): string {
  if (phase === "opening") {
    return lang === "uz" ? "Debyut" : "Opening";
  }
  if (phase === "endgame") {
    return lang === "uz" ? "Endshpil" : "Endgame";
  }
  return lang === "uz" ? "O'rta o'yin" : "Middlegame";
}

function buildLocalCoachDNAReport(
  items: Array<{ gameId: string; title: string; side?: "w" | "b"; review: import("@/lib/types").ReviewResponse }>
): CoachDNAReport {
  const phaseMap: Record<
    string,
    { moves: number; accSum: number; blunders: number; mistakes: number; inaccuracy: number }
  > = {
    opening: { moves: 0, accSum: 0, blunders: 0, mistakes: 0, inaccuracy: 0 },
    middlegame: { moves: 0, accSum: 0, blunders: 0, mistakes: 0, inaccuracy: 0 },
    endgame: { moves: 0, accSum: 0, blunders: 0, mistakes: 0, inaccuracy: 0 },
  };
  const openingMap = new Map<
    string,
    { eco: string; name: string; games: number; accSum: number; blunders: number }
  >();
  const trend: CoachDNAReport["trend"] = [];
  const puzzles: PersonalPuzzle[] = [];

  let totalMoves = 0;
  let totalBrilliants = 0;
  let totalBest = 0;
  let totalMistakes = 0;
  let totalBlunders = 0;
  let gameAccSum = 0;

  items.forEach((item, idx) => {
    const rev = item.review;
    const accuracy = item.side === "w" ? rev.white.accuracy : item.side === "b" ? rev.black.accuracy : (rev.white.accuracy + rev.black.accuracy) / 2;
    const avgGameAcc = Math.round(accuracy * 10) / 10;
    gameAccSum += avgGameAcc;
    let gameBlunders = 0;

    for (const p of rev.plies) {
      if (item.side && item.side !== p.side) continue;
      totalMoves++;
      const ph = p.phase === "opening" || p.phase === "endgame" ? p.phase : "middlegame";
      const pa = phaseMap[ph];
      pa.moves++;
      pa.accSum += p.classification.moveAccuracy;

      const cat = p.classification.category;
      if (cat === "brilliant") totalBrilliants++;
      else if (cat === "best") totalBest++;
      else if (cat === "inaccuracy") pa.inaccuracy++;
      else if (cat === "mistake") {
        pa.mistakes++;
        totalMistakes++;
      } else if (cat === "blunder") {
        pa.blunders++;
        totalBlunders++;
        gameBlunders++;
      }

      if (
        (cat === "blunder" || cat === "mistake") &&
        p.classification.winPercentLoss >= 8.0 &&
        p.beforeFen &&
        p.bestMoveUci &&
        p.bestMoveUci.length >= 4 &&
        p.bestMoveUci !== p.uci
      ) {
        puzzles.push({
          id: `${item.gameId}:${p.ply}:${p.uci}`,
          gameId: item.gameId,
          gameTitle: item.title,
          ply: p.ply,
          moveNum: p.moveNum,
          side: p.side,
          beforeFen: p.beforeFen,
          playedUci: p.uci,
          playedSan: p.san,
          bestMoveUci: p.bestMoveUci,
          bestMoveSan: p.bestMoveSan || p.bestMoveUci,
          bestLineSan: p.bestLineSan,
          swingPct: Math.round(p.classification.winPercentLoss * 10) / 10,
          category: cat,
          phase: ph,
          openingName: rev.opening?.name,
          summaryUz: p.explanation.summaryUz,
          summaryEn: p.explanation.summaryEn,
        });
      }
    }

    trend.push({
      gameId: item.gameId,
      title: item.title,
      accuracy: avgGameAcc,
      blunders: gameBlunders,
      createdAt: Date.now() - (items.length - idx) * 1000,
    });

    const opName = rev.opening?.name || "";
    const eco = rev.opening?.eco || "";
    if (opName) {
      const key = `${eco}|${opName}`;
      const existing = openingMap.get(key) || { eco, name: opName, games: 0, accSum: 0, blunders: 0 };
      existing.games++;
      existing.accSum += avgGameAcc;
      existing.blunders += gameBlunders;
      openingMap.set(key, existing);
    }
  });

  const phaseOrder = ["opening", "middlegame", "endgame"];
  let weakest = "";
  let weakestAcc = 101;
  let strongest = "";
  let strongestAcc = -1;
  const phases = phaseOrder.map((ph) => {
    const pa = phaseMap[ph];
    const acc = pa.moves > 0 ? Math.round((pa.accSum / pa.moves) * 10) / 10 : 0;
    if (pa.moves > 0) {
      if (acc < weakestAcc) {
        weakestAcc = acc;
        weakest = ph;
      }
      if (acc > strongestAcc) {
        strongestAcc = acc;
        strongest = ph;
      }
    }
    return {
      phase: ph,
      moves: pa.moves,
      accuracy: acc,
      blunders: pa.blunders,
      mistakes: pa.mistakes,
      inaccuracy: pa.inaccuracy,
    };
  });

  puzzles.sort((a, b) => b.swingPct - a.swingPct);
  const topPuzzles = puzzles.slice(0, 30);
  const openings = Array.from(openingMap.values())
    .map((o) => ({
      eco: o.eco,
      name: o.name,
      games: o.games,
      accuracy: Math.round((o.accSum / o.games) * 10) / 10,
      blunders: o.blunders,
    }))
    .sort((a, b) => b.games - a.games || b.accuracy - a.accuracy)
    .slice(0, 8);

  const weakestLabelUz =
    weakest === "opening" ? "debyutda" : weakest === "endgame" ? "endshpilda" : "o'rta o'yinda";
  const weakestLabelEn =
    weakest === "opening" ? "the opening" : weakest === "endgame" ? "the endgame" : "the middlegame";

  return {
    gamesAnalyzed: items.length,
    totalMoves,
    avgAccuracy: items.length > 0 ? Math.round((gameAccSum / items.length) * 10) / 10 : 0,
    totalBrilliants,
    totalBest,
    totalMistakes,
    totalBlunders,
    weakestPhase: weakest,
    strongestPhase: strongest,
    insightUz:
      topPuzzles.length > 0
        ? `Asosiy o'sish nuqtangiz ${weakestLabelUz} — real o'yinlaringizdan ${topPuzzles.length} ta shaxsiy xato mashqi tayyorlandi. Ularni qayta yechib eng ko'p takrorlanadigan xatolaringizni yo'qoting.`
        : "Ajoyib barqarorlik! O'yinlaringizda o'rtacha aniqlik yuqori.",
    insightEn:
      topPuzzles.length > 0
        ? `Your biggest growth area is ${weakestLabelEn} — we extracted ${topPuzzles.length} personalized puzzles from your real games.`
        : "Great consistency! Your average accuracy is strong.",
    phases,
    openings,
    trend,
    puzzles: topPuzzles,
  };
}

function tryPuzzleMove(chess: Chess, from: Square, to: Square, promotion?: "q" | "r" | "b" | "n") {
  try {
    return chess.move({ from, to, promotion });
  } catch {
    return null;
  }
}

export function CoachDNAView({
  preferences,
  lang,
  userId,
  isGuest,
  onRequireAuth,
  onGoImport,
  onGoAnalyze,
}: CoachDNAViewProps) {
  const [tab, setTab] = useState<CoachTab>("dna");
  const scrollRef = useRef<HTMLElement>(null);
  useEffect(() => { scrollRef.current?.scrollTo(0, 0); }, [tab]);
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<CoachDNAReport | null>(null);
  const [solvedIds, setSolvedIds] = useState<Set<string>>(() => new Set());
  const [activeIdx, setActiveIdx] = useState(0);
  const [puzzleState, setPuzzleState] = useState<PuzzleState>("solving");
  const [showHint, setShowHint] = useState(false);
  const [boardFen, setBoardFen] = useState("");
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | undefined>(undefined);

  const [batchSource, setBatchSource] = useState<"chesscom" | "lichess">("chesscom");
  const [batchUsername, setBatchUsername] = useState("");
  const [batchCount, setBatchCount] = useState(5);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchDone, setBatchDone] = useState(0);
  const [batchTotal, setBatchTotal] = useState(0);
  const [batchCurrentLabel, setBatchCurrentLabel] = useState("");
  const [batchError, setBatchError] = useState<string | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
  }, []);
  const [batchMessage, setBatchMessage] = useState("");
  const [reportError, setReportError] = useState(false);
  const puzzleResetTimer = useRef<number | null>(null);

  const loadReport = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setReportError(false);
    try {
      const data = await fetchCoachDNA();
      if (!data) throw new Error("Report unavailable");
      setReport(data);
    } catch {
      setReportError(true);
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  const handleBatchAnalyze = useCallback(async () => {
    const cleanUser = batchUsername.trim();
    if (!cleanUser || batchAbortRef.current) {
      return;
    }
    if (isGuest && batchCount > 5 && onRequireAuth) {
      onRequireAuth("dna_batch");
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    batchAbortRef.current = controller;
    setBatchMessage("");
    setBatchRunning(true);
    setBatchError(null);
    setBatchDone(0);
    setBatchTotal(0);
    setBatchCurrentLabel(
      lang === "uz"
        ? `${batchSource === "chesscom" ? "Chess.com" : "Lichess"} o'yinlari yuklanmoqda...`
        : `Fetching ${batchSource === "chesscom" ? "Chess.com" : "Lichess"} games...`
    );

    const collectedReviews: Array<{
      gameId: string;
      title: string;
      side?: "w" | "b";
      review: import("@/lib/types").ReviewResponse;
    }> = [];

    try {
      const page = await fetchExternalGamesPage(batchSource, cleanUser, batchCount, "", signal);
      const games = page.games.filter((g) => g.pgn && g.pgn.trim().length > 10);
      if (games.length === 0) {
        setBatchError(
          lang === "uz"
            ? "Ushbu foydalanuvchida tahlil qilinadigan o'yinlar topilmadi."
            : "No games found for this username."
        );
        return;
      }

      setBatchTotal(games.length);
      let completed = 0;

      for (const g of games) {
        if (signal.aborted) {
          break;
        }
        const title = `${g.white || "White"} — ${g.black || "Black"}`;
        setBatchCurrentLabel(title);

        try {
          const rev = await requestFullReview({ pgn: g.pgn, depth: 12, multiPv: 2 }, signal);
          if (signal.aborted) break;
          let targetGameId = `batch_${completed}_${Date.now()}`;

          try {
            const parsed = importPGNToTree(g.pgn);
            if (parsed.ok && parsed.tree) {
              const headers = parsed.headers || {};
              const mainline = getMainlineNodes(parsed.tree);
              if (mainline.length >= 2) {
                const lastNode = mainline[mainline.length - 1];
                const payload: SaveGamePayload = {
                  title,
                  whitePlayer: g.white || headers.White || "",
                  blackPlayer: g.black || headers.Black || "",
                  whiteRating: g.whiteRating,
                  blackRating: g.blackRating,
                  result: g.result || headers.Result || "*",
                  gameDate: g.date || headers.Date || "",
                  timeControl: g.timeControl || headers.TimeControl || "",
                  tournament: headers.Event || "",
                  openingName: g.opening || rev.opening?.name || "",
                  ecoCode: headers.ECO || rev.opening?.eco || "",
                  source: batchSource,
                  status: "completed",
                  initialFen: parsed.tree.startFen,
                  currentFen: lastNode.fen,
                  previewFen: lastNode.fen,
                  plyCount: mainline.length,
                  isFavorite: false,
                  userNotes: "",
                  lastViewedNodeId: lastNode.id,
                  boardOrientation: g.black?.toLowerCase() === cleanUser.toLowerCase() ? "b" : "w",
                  tree: parsed.tree,
                  contentFingerprint: computeGameFingerprint(
                    parsed.tree,
                    {
                      White: g.white || headers.White || "",
                      Black: g.black || headers.Black || "",
                      Date: g.date || headers.Date || "",
                    },
                    batchSource
                  ),
                  allowDuplicate: false,
                };
                try {
                  const saved = await saveLibraryGame(payload);
                  targetGameId = saved.id;
                } catch (saveErr) {
                  if (saveErr instanceof LibraryDuplicateError && saveErr.existingId) {
                    targetGameId = saveErr.existingId;
                  }
                }
                if (targetGameId && !targetGameId.startsWith("batch_")) {
                  await saveGameAnalysisToLibrary(targetGameId, rev, rev.plies.length).catch(() => {});
                }
              }
            }
          } catch {}

          const handle = cleanUser.toLowerCase();
          const side = g.black?.toLowerCase() === handle ? "b" : g.white?.toLowerCase() === handle ? "w" : undefined;
          collectedReviews.push({ gameId: targetGameId, title, side, review: rev });

        } catch {}

        completed++;
        setBatchDone(completed);
      }

      if (!signal.aborted && collectedReviews.length === 0) {
        setBatchError(
          lang === "uz"
            ? "O'yinlarni tahlil qilib bo'lmadi. Birozdan keyin qayta urinib ko'ring."
            : "Could not analyze these games right now. Please try again shortly."
        );
      }
    } catch {
      if (!signal.aborted) setBatchError(lang === "uz" ? "Partiyalarni yuklab bo‘lmadi. Nomni tekshiring yoki qayta urinib ko‘ring." : "Could not fetch games. Check the username or try again.");
    } finally {
      try {
        if (batchAbortRef.current !== controller) return;
        if (collectedReviews.length) {
          setReport(buildLocalCoachDNAReport(collectedReviews));
          setActiveIdx(0);
          setTab("dna");
        }
        if (signal.aborted) setBatchMessage(lang === "uz" ? "Tahlil to‘xtatildi." : "Analysis stopped.");
      } finally {
        if (batchAbortRef.current === controller) {
          batchAbortRef.current = null;
          setBatchRunning(false);
          setBatchCurrentLabel("");
        }
      }
    }
  }, [batchUsername, batchSource, batchCount, batchRunning, isGuest, onRequireAuth, lang]);

  useEffect(() => {
    setSolvedIds(loadSolvedIds());
  }, []);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    void loadReport();
  }, [userId, loadReport]);

  const puzzles = report?.puzzles ?? [];
  const activePuzzle: PersonalPuzzle | null = puzzles[activeIdx] ?? null;

  useEffect(() => {
    if (!activePuzzle) {
      return;
    }
    setBoardFen(activePuzzle.beforeFen);
    setLastMove(undefined);
    setShowHint(false);
    setPuzzleState("solving");
    return () => {
      if (puzzleResetTimer.current !== null) window.clearTimeout(puzzleResetTimer.current);
      puzzleResetTimer.current = null;
    };
  }, [activePuzzle?.id, activePuzzle?.beforeFen]);

  const chessForBoard = useMemo(() => {
    const c = new Chess();
    if (boardFen) {
      try {
        c.load(boardFen);
      } catch {}
    }
    return c;
  }, [boardFen]);

  const trainerArrows: BoardArrow[] = useMemo(() => {
    if (!activePuzzle) {
      return [];
    }
    const bestFrom = activePuzzle.bestMoveUci.slice(0, 2) as Square;
    const bestTo = activePuzzle.bestMoveUci.slice(2, 4) as Square;
    if (puzzleState === "solved" || puzzleState === "revealed") {
      return [{ from: bestFrom, to: bestTo, color: "#10B981", opacity: 0.9 }];
    }
    if (showHint) {
      return [{ from: bestFrom, to: bestTo, color: "#F59E0B", opacity: 0.72 }];
    }
    return [];
  }, [activePuzzle, puzzleState, showHint]);

  const handleTrainerMove = useCallback(
    (from: Square, to: Square, promotion?: "q" | "r" | "b" | "n"): boolean => {
      if (!activePuzzle || puzzleState === "solved" || puzzleState === "revealed" || puzzleResetTimer.current !== null) {
        return false;
      }
      const c = new Chess();
      try {
        c.load(activePuzzle.beforeFen);
      } catch {
        return false;
      }
      const mv = tryPuzzleMove(c, from, to, promotion);
      if (!mv) return false;
      const uci = `${from}${to}${mv.promotion || ""}`;
      const expected = activePuzzle.bestMoveUci.toLowerCase();
      setBoardFen(c.fen());
      setLastMove({ from, to });

      if (uci.toLowerCase() === expected) {
        setPuzzleState("solved");
        setSolvedIds((prev) => {
          const next = new Set(prev);
          next.add(activePuzzle.id);
          saveSolvedIds(next);
          return next;
        });
      } else {
        setPuzzleState("wrong");
        puzzleResetTimer.current = window.setTimeout(() => {
          puzzleResetTimer.current = null;
          setBoardFen(activePuzzle.beforeFen);
          setLastMove(undefined);
        }, 500);
      }
      return true;
    },
    [activePuzzle, puzzleState]
  );

  const solvedCount = useMemo(
    () => puzzles.filter((p) => solvedIds.has(p.id)).length,
    [puzzles, solvedIds]
  );

  const startTrainer = () => {
    const next = puzzles.findIndex((puzzle) => !solvedIds.has(puzzle.id));
    if (tab !== "trainer" && next !== -1) setActiveIdx(next);
    setTab("trainer");
  };

  const resetPuzzle = () => {
    if (!activePuzzle) return;
    if (puzzleResetTimer.current !== null) window.clearTimeout(puzzleResetTimer.current);
    puzzleResetTimer.current = null;
    setBoardFen(activePuzzle.beforeFen);
    setLastMove(undefined);
    setShowHint(false);
    setPuzzleState("solving");
  };

  const revealPuzzle = () => {
    resetPuzzle();
    setPuzzleState("revealed");
  };

  const goToNextPuzzle = () => {
    if (puzzles.length === 0) {
      return;
    }
    const nextUnsolved = puzzles.findIndex((p, i) => i > activeIdx && !solvedIds.has(p.id));
    if (nextUnsolved !== -1) {
      setActiveIdx(nextUnsolved);
      return;
    }
    setActiveIdx((activeIdx + 1) % puzzles.length);
  };

  const uz = lang === "uz";
  const tr = (a: string, b: string) => uz ? a : b;
  const hasReport = Boolean(report?.gamesAnalyzed);
  const needsAccount = isGuest && batchCount > 5;

  const importCard = (
    <section className="coach-panel coach-import" aria-labelledby="coach-import-title">
      <h2 id="coach-import-title">{tr("Partiyalarni tahlil qilish", "Analyze recent games")}</h2>
      <form className="coach-form" onSubmit={(event) => { event.preventDefault(); void handleBatchAnalyze(); }}>
        <fieldset className="coach-platform">
          <legend>{tr("Platforma", "Platform")}</legend>
          {(["chesscom", "lichess"] as const).map((source) => (
            <label key={source}>
              <input type="radio" name="coach-platform" value={source} checked={batchSource === source}
                disabled={batchRunning} onChange={() => setBatchSource(source)} />
              <span>{source === "chesscom" ? "Chess.com" : "Lichess"}</span>
            </label>
          ))}
        </fieldset>
        <div className="coach-fields">
          <label>{tr("Foydalanuvchi nomi", "Username")}
            <input className="play-input" value={batchUsername} onChange={(event) => setBatchUsername(event.target.value)}
              disabled={batchRunning} required maxLength={64} autoCapitalize="none" autoComplete="off" spellCheck={false} />
          </label>
          <div className="coach-field">
            <span className="coach-field-label">{tr("Partiyalar soni", "Games")}</span>
            <CustomSelect<number>
              ariaLabel={tr("Partiyalar soni", "Games")}
              value={batchCount}
              onChange={(next) => setBatchCount(next)}
              disabled={batchRunning}
              align="right"
              options={[5, 10, 20].map((count) => ({ value: count, label: String(count) }))}
            />
          </div>
        </div>
        {needsAccount && <p className="coach-muted">{tr("Mehmon sifatida 5 tagacha partiyani tahlil qilishingiz mumkin.", "Guests can analyze up to 5 games.")}</p>}
        {batchRunning
          ? <button type="button" className="analysis-button" onClick={() => batchAbortRef.current?.abort()}>
              <StopIcon aria-hidden="true" />{tr("To‘xtatish", "Stop")}
            </button>
          : <button type="submit" className="play-action">
              {needsAccount ? tr("Hisobga kirib tahlil qilish", "Sign in to analyze") : tr("Tahlilni boshlash", "Start analysis")}
              <ArrowRight aria-hidden="true" />
            </button>}
      </form>

      {batchRunning && <div className="coach-progress" role="status">
        <span><Loader2 aria-hidden="true" className="animate-spin" />{batchCurrentLabel}</span>
        {batchTotal > 0 && <progress value={batchDone} max={batchTotal} aria-label={tr("Tahlil jarayoni", "Analysis progress")} />}
      </div>}
      {batchError && <p className="play-error" role="alert">{batchError}</p>}
    </section>
  );

  return (
    <main ref={scrollRef} className="analysis-scroll">
      <div className="coach-workspace" data-training={tab === "trainer"}>
        <header className="coach-banner">
          <h1>{tr("Shaxmat murabbiyi", "Chess coach")}</h1>
          <p>{tr("O‘z partiyalaringizni tahlil qiling va muhim xatolardan mashq qiling.", "Analyze your own games and practice the positions that mattered.")}</p>
        </header>

        {(hasReport || tab === "trainer") && (
          <nav className="coach-tabs" aria-label={tr("Murabbiy bo‘limlari", "Coach sections")}>
            <button type="button" aria-pressed={tab === "dna"} disabled={batchRunning} onClick={() => setTab("dna")}>{tr("Hisobot", "Report")}</button>
            <button type="button" aria-pressed={tab === "trainer"} disabled={batchRunning} onClick={startTrainer}>
              {tr("Mashqlar", "Practice")} {puzzles.length > 0 && <span>{solvedCount}/{puzzles.length}</span>}
            </button>
            <button type="button" aria-pressed={tab === "import"} onClick={() => setTab("import")}>{tr("Yangi tahlil", "New analysis")}</button>
          </nav>
        )}

        {reportError && <div className="coach-panel coach-inline-alert">
          <p role="alert">{tr("Hisobotni yuklab bo‘lmadi.", "Could not load your report.")}</p>
          <button type="button" className="analysis-button" onClick={() => void loadReport()}>{tr("Qayta urinish", "Retry")}</button>
        </div>}
        {batchMessage && !batchRunning && <p className="coach-muted" role="status">{batchMessage}</p>}
        {loading && <p className="coach-progress" role="status"><Loader2 aria-hidden="true" className="animate-spin" />{tr("Hisobot yuklanmoqda…", "Loading your report…")}</p>}

        {(tab === "import" || (!hasReport && tab !== "trainer")) ? (
          <div className="coach-entry">
            {importCard}
            <section className="coach-panel coach-alternatives">
              <h2>{tr("Bitta pozitsiyani o‘rganish", "Study one position")}</h2>
              <button type="button" className="analysis-button" onClick={onGoImport}><Download aria-hidden="true" />{tr("PGN yoki FEN yuklash", "Import PGN or FEN")}</button>
              <button type="button" className="analysis-button" onClick={onGoAnalyze}><Target aria-hidden="true" />{tr("Tahlil doskasini ochish", "Open analysis board")}</button>
            </section>
          </div>
        ) : tab === "dna" && report && hasReport ? (
          <div className="coach-report">
            <section className="coach-panel coach-focus">
              <div><h2>{tr("Mashq uchun tavsiya", "Training focus")}</h2><p>{uz ? report.insightUz : report.insightEn}</p></div>
              {puzzles.length > 0 && <button type="button" className="play-action" onClick={startTrainer}>{tr("Mashqni boshlash", "Start practice")}<ArrowRight aria-hidden="true" /></button>}
            </section>
            <div className="coach-stats">
              <div className="coach-panel">
                <div className="text-[11px] text-[#94A3B8]">
                  {lang === "uz" ? "O'rtacha aniqlik" : "Average Accuracy"}
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-[#F8FAFC]">
                  {report.avgAccuracy.toFixed(1)}%
                </div>
                <div className="mt-1 text-[11px] text-[#64748B]">
                  {report.totalBest} {lang === "uz" ? "eng yaxshi" : "best"} • {report.totalBrilliants} !!
                </div>
              </div>

              <div className="coach-panel">
                <div className="text-[11px] text-[#94A3B8]">
                  {lang === "uz" ? "Tahlil qilingan o'yinlar" : "Analyzed Games"}
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-[#F8FAFC]">
                  {report.gamesAnalyzed}
                </div>
                <div className="mt-1 text-[11px] text-[#64748B]">
                  {report.totalMoves} {lang === "uz" ? "yurish baholangan" : "moves evaluated"}
                </div>
              </div>

              <div className="coach-panel">
                <div className="text-[11px] text-[#94A3B8]">
                  {lang === "uz" ? "Shaxsiy mashqlar" : "Personal Puzzles"}
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-[#34D399]">
                  {puzzles.length}
                </div>
                <div className="mt-1 text-[11px] text-[#64748B]">
                  {solvedCount} {lang === "uz" ? "yechildi" : "solved"}
                </div>
              </div>

              <div className="coach-panel">
                <div className="text-[11px] text-[#94A3B8]">
                  {lang === "uz" ? "Eng zaif bosqich" : "Focus Area"}
                </div>
                <div className="mt-1 text-xl font-bold text-[#F59E0B]">
                  {report.weakestPhase ? phaseName(report.weakestPhase, lang) : "—"}
                </div>
                <div className="mt-1 text-[11px] text-[#64748B]">
                  {report.totalBlunders} {lang === "uz" ? "qo'pol xato" : "blunders"} • {report.totalMistakes}{" "}
                  {lang === "uz" ? "xato" : "mistakes"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="coach-panel space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[#CBD5E1]">
                    {lang === "uz" ? "O'yin bosqichlari bo'yicha aniqlik" : "Accuracy by Game Phase"}
                  </h2>
                  <Award className="w-4 h-4 text-[#10B981]" />
                </div>

                <div className="space-y-3">
                  {report.phases.map((ph) => {
                    const isWeakest = ph.phase === report.weakestPhase && ph.moves > 0;
                    const barColor =
                      ph.accuracy >= 80
                        ? "bg-[#10B981]"
                        : ph.accuracy >= 65
                          ? "bg-[#38BDF8]"
                          : "bg-[#F59E0B]";
                    return (
                      <div key={ph.phase} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#F1F5F9] inline-flex items-center gap-2">
                            <span>{phaseName(ph.phase, lang)}</span>
                            {isWeakest && (
                              <span className="px-1.5 py-0.5 rounded bg-[#F59E0B]/15 text-[10px] font-semibold text-[#F59E0B]">
                                {lang === "uz" ? "E'tibor bering" : "Focus"}
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[#E2E8F0]">
                            {ph.moves > 0 ? `${ph.accuracy.toFixed(1)}%` : "—"}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#1B2230] overflow-hidden">
                          <div
                            className={`h-full ${barColor} transition-all duration-300`}
                            style={{ width: `${Math.min(100, Math.max(2, ph.accuracy))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                          <span>
                            {ph.moves} {lang === "uz" ? "yurish" : "moves"}
                          </span>
                          <span className="font-mono">
                            {ph.blunders} ?? • {ph.mistakes} ? • {ph.inaccuracy} ?!
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="coach-panel space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[#CBD5E1]">
                    {lang === "uz" ? "Aniqlik dinamikasi" : "Accuracy Trend"}
                  </h2>
                  <TrendingUp className="w-4 h-4 text-[#10B981]" />
                </div>

                {report.trend.length >= 2 ? (
                  <div className="space-y-2">
                    <svg
                      viewBox="0 0 360 120"
                      className="w-full h-[132px] block"
                      role="img"
                      aria-label="Accuracy trend chart"
                    >
                      <line x1={0} y1={24} x2={360} y2={24} stroke="#1E2532" strokeWidth={1} />
                      <line x1={0} y1={60} x2={360} y2={60} stroke="#1E2532" strokeWidth={1} strokeDasharray="3 3" />
                      <line x1={0} y1={96} x2={360} y2={96} stroke="#1E2532" strokeWidth={1} />
                      <polyline
                        fill="none"
                        stroke="#10B981"
                        strokeWidth={2}
                        points={report.trend
                          .map((pt, idx) => {
                            const x = (idx / (report.trend.length - 1)) * 340 + 10;
                            const y = 110 - (Math.max(10, Math.min(100, pt.accuracy)) / 100) * 100;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(" ")}
                      />
                      {report.trend.map((pt, idx) => {
                        const x = (idx / (report.trend.length - 1)) * 340 + 10;
                        const y = 110 - (Math.max(10, Math.min(100, pt.accuracy)) / 100) * 100;
                        return (
                          <circle
                            key={pt.gameId}
                            cx={x}
                            cy={y}
                            r={3.5}
                            fill="#10B981"
                          >
                            <title>{`${pt.title}: ${pt.accuracy.toFixed(1)}%`}</title>
                          </circle>
                        );
                      })}
                    </svg>
                    <div className="flex items-center justify-between text-[11px] text-[#64748B] font-mono">
                      <span>{lang === "uz" ? "Oldingi o'yinlar" : "Earlier games"}</span>
                      <span>
                        {lang === "uz" ? "Oxirgisi" : "Latest"}:{" "}
                        <strong className="text-[#F1F5F9]">
                          {report.trend[report.trend.length - 1].accuracy.toFixed(1)}%
                        </strong>
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="h-[132px] rounded-lg border border-dashed border-[#232B38] bg-[#0F131A] flex items-center justify-center text-xs text-[#64748B] px-4 text-center">
                    {lang === "uz"
                      ? "Dinamika grafigi kamida 2 ta tahlil qilingan o'yindan keyin shakllanadi."
                      : "Trend chart appears after at least 2 analyzed games."}
                  </div>
                )}
              </div>
            </div>

            {report.openings.length > 0 && (
              <div className="coach-panel overflow-hidden">
                <div className="px-4 py-3 border-b border-[#1E2532] flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[#CBD5E1]">
                    {lang === "uz" ? "Debyutlar bo'yicha ko'rsatkichlar" : "Opening Performance"}
                  </h2>
                </div>
                <div className="divide-y divide-[#1D2431]">
                  {report.openings.map((op) => (
                    <div
                      key={`${op.eco}-${op.name}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        {op.eco && (
                          <span className="px-1.5 py-0.5 rounded bg-[#1A2230] font-mono text-[10px] text-[#CBD5E1]">
                            {op.eco}
                          </span>
                        )}
                        <span className="text-[#F1F5F9] font-medium truncate">{op.name}</span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 font-mono text-[11px]">
                        <span className="text-[#94A3B8]">
                          {op.games} {lang === "uz" ? "o'yin" : "g"}
                        </span>
                        <span className="text-[#F87171]">{op.blunders} ??</span>
                        <span className="font-semibold text-[#34D399] w-12 text-right">
                          {op.accuracy.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : activePuzzle ? (
          <section className="coach-training" aria-label={tr("Shaxsiy mashq", "Personal exercise")}>
            <header className="coach-exercise-title">
              <span>{tr("Mashq", "Exercise")} {activeIdx + 1}/{puzzles.length}</span>
              <h2>{activePuzzle.side === "w" ? tr("Oqlar yuradi", "White to move") : tr("Qoralar yuradi", "Black to move")}</h2>
            </header>
            <div className="coach-board">
              <BoardViewport preferences={preferences} fen={boardFen || activePuzzle.beforeFen}
                chess={chessForBoard} flipped={activePuzzle.side === "b"} lastMove={lastMove}
                arrows={trainerArrows} showArrows onMove={handleTrainerMove}
                interactive={puzzleState === "solving" || (puzzleState === "wrong" && puzzleResetTimer.current === null)} lang={lang} />
            </div>
            <div className="coach-panel coach-exercise">
              <div className="coach-exercise-actions">
                {puzzleState === "solved" || puzzleState === "revealed" ? <>
                  <button type="button" className="play-action" onClick={puzzles.length > 1 ? goToNextPuzzle : () => setTab("dna")}>
                    {puzzles.length > 1 ? tr("Keyingi mashq", "Next exercise") : tr("Hisobotga qaytish", "Back to report")}<ArrowRight aria-hidden="true" />
                  </button>
                  <button type="button" className="analysis-button" onClick={resetPuzzle}>
                    <RotateCcw aria-hidden="true" />{tr("Qayta yechish", "Retry")}
                  </button>
                </> : <>
                  <button type="button" className="analysis-button" aria-pressed={showHint} onClick={() => setShowHint(!showHint)}>
                    <Lightbulb aria-hidden="true" />{tr("Ishora", "Hint")}
                  </button>
                  <button type="button" className="analysis-button" onClick={revealPuzzle}>
                    <Eye aria-hidden="true" />{tr("Yechimni ko‘rish", "Show solution")}
                  </button>
                </>}
              </div>

              <div className="coach-feedback" role="status" data-outcome={puzzleState}>
                {puzzleState === "solved" || puzzleState === "revealed" ? <>
                  <strong>{puzzleState === "solved" ? tr("To‘g‘ri yurish", "Correct move") : tr("Eng kuchli yurish", "Best move")} · {activePuzzle.bestMoveSan}</strong>
                  <p>{uz ? activePuzzle.summaryUz : activePuzzle.summaryEn}</p>
                  {activePuzzle.bestLineSan?.length ? <p className="font-mono">{activePuzzle.bestLineSan.join(" ")}</p> : null}
                </> : <p>{puzzleState === "wrong" ? tr("Kuchliroq yurish bor. Yana urinib ko‘ring.", "There is a stronger move. Try again.")
                  : tr("Eng kuchli yurishni doskada o‘ynang.", "Play the strongest move on the board.")}</p>}
              </div>

              <details className="coach-disclosure">
                <summary>{tr("Asl partiya va xato", "Original game and mistake")}</summary>
                <p>{activePuzzle.gameTitle} · {activePuzzle.moveNum}. {activePuzzle.playedSan} · {phaseName(activePuzzle.phase, lang)}</p>
              </details>
              <details className="coach-disclosure">
                <summary>{tr("Mashqlar ro‘yxati", "Exercise list")} · {solvedCount}/{puzzles.length}</summary>
                <div className="coach-queue">
                  {puzzles.map((puzzle, idx) => (
                    <button key={puzzle.id} type="button" className="analysis-button" aria-current={idx === activeIdx ? "step" : undefined}
                      aria-label={tr(`Mashq ${idx + 1}${solvedIds.has(puzzle.id) ? ", yechilgan" : ""}`, `Exercise ${idx + 1}${solvedIds.has(puzzle.id) ? ", solved" : ""}`)}
                      onClick={() => setActiveIdx(idx)}>{idx + 1}{solvedIds.has(puzzle.id) && <CheckCircle2 aria-hidden="true" />}</button>
                  ))}
                </div>
              </details>
            </div>
          </section>
        ) : (
          <section className="coach-panel">
            <h2>{tr("Hozircha shaxsiy mashq yo‘q", "No personal exercises yet")}</h2>
            <p className="coach-muted">{tr("Mashqlar tahlilda aniqlangan muhim xatolardan tuziladi.", "Exercises are built from significant mistakes in your analyzed games.")}</p>
            <button type="button" className="play-action" onClick={() => setTab("import")}>{tr("Partiya qo‘shish", "Add games")}</button>
          </section>
        )}
      </div>
    </main>
  );
}
