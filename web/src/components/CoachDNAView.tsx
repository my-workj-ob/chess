"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Chess, type Square } from "chess.js";
import {
  ArrowRight,
  Award,
  Brain,
  CheckCircle2,
  Download,
  Eye,
  Flame,
  Lightbulb,
  Loader2,
  RotateCcw,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { playChessSound } from "@/lib/chessSounds";
import {
  fetchCoachDNA,
  type CoachDNAReport,
  type PersonalPuzzle,
} from "@/lib/guestAnalyticsApi";
import type { Language } from "@/lib/types";
import { BoardViewport, type BoardArrow } from "./BoardViewport";
import { MoveBadgeIcon } from "./MoveBadgeIcon";

interface CoachDNAViewProps {
  lang: Language;
  userId?: string;
  onGoImport: () => void;
  onGoAnalyze: () => void;
}

type CoachTab = "dna" | "trainer";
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

export function CoachDNAView({
  lang,
  userId,
  onGoImport,
  onGoAnalyze,
}: CoachDNAViewProps) {
  const [tab, setTab] = useState<CoachTab>("dna");
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<CoachDNAReport | null>(null);
  const [solvedIds, setSolvedIds] = useState<Set<string>>(() => new Set());
  const [activeIdx, setActiveIdx] = useState(0);
  const [puzzleState, setPuzzleState] = useState<PuzzleState>("solving");
  const [showHint, setShowHint] = useState(false);
  const [streak, setStreak] = useState(0);
  const [boardFen, setBoardFen] = useState("");
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | undefined>(undefined);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchCoachDNA();
      setReport(data);
    } finally {
      setLoading(false);
    }
  }, []);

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
    setPuzzleState(solvedIds.has(activePuzzle.id) ? "solved" : "solving");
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
      if (!activePuzzle || puzzleState === "solved" || puzzleState === "revealed") {
        return false;
      }
      const c = new Chess();
      try {
        c.load(activePuzzle.beforeFen);
      } catch {
        return false;
      }
      const mv = c.move({ from, to, promotion: promotion || "q" });
      if (!mv) {
        return false;
      }
      const uci = `${from}${to}${mv.promotion || ""}`;
      const expected = activePuzzle.bestMoveUci.toLowerCase();
      setBoardFen(c.fen());
      setLastMove({ from, to });
      playChessSound(mv.captured ? "capture" : "move");

      if (uci.toLowerCase() === expected || uci.slice(0, 4).toLowerCase() === expected.slice(0, 4)) {
        setPuzzleState("solved");
        setStreak((s) => s + 1);
        setSolvedIds((prev) => {
          const next = new Set(prev);
          next.add(activePuzzle.id);
          saveSolvedIds(next);
          return next;
        });
      } else {
        setPuzzleState("wrong");
        setStreak(0);
        window.setTimeout(() => {
          setBoardFen(activePuzzle.beforeFen);
          setLastMove(undefined);
        }, 550);
      }
      return true;
    },
    [activePuzzle, puzzleState]
  );

  const solvedCount = useMemo(
    () => puzzles.filter((p) => solvedIds.has(p.id)).length,
    [puzzles, solvedIds]
  );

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

  if (loading) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-xs text-[#94A3B8]">
          <Loader2 className="w-4 h-4 text-[#10B981] animate-spin" />
          <span>{lang === "uz" ? "Shaxsiy Shaxmat DNK hisoblanmoqda..." : "Building your Chess DNA..."}</span>
        </div>
      </div>
    );
  }

  if (!report || report.gamesAnalyzed === 0) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[760px] mx-auto w-full px-3 sm:px-6 py-8 sm:py-12">
          <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-lg bg-[#10B981]/14 border border-[#10B981]/30 flex items-center justify-center shrink-0">
                <Brain className="w-5 h-5 text-[#10B981]" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg sm:text-xl font-semibold text-[#F8FAFC]">
                  {lang === "uz" ? "Shaxsiy Shaxmat DNK & Xatolar Murabbiyi" : "Personal Chess DNA & Blunder Trainer"}
                </h1>
                <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed max-w-xl">
                  {lang === "uz"
                    ? "MiraChess sizning real o'yinlaringizni tahlil qilib qaysi bosqichda eng ko'p xato qilayotganingizni aniqlaydi va aynan o'z xatolaringizdan shaxsiy mashqlar yaratadi."
                    : "MiraChess analyzes your real games to pinpoint where you lose points and turns your own blunders into personalized interactive puzzles."}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-3.5 space-y-1">
                <div className="text-xs font-semibold text-[#F1F5F9]">
                  {lang === "uz" ? "1. O'yinlarni yuklang" : "1. Import games"}
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  {lang === "uz"
                    ? "Chess.com, Lichess yoki MiraChess jonli o'yinlaringizni tahlil qiling."
                    : "Analyze games from Chess.com, Lichess, or live MiraChess matches."}
                </p>
              </div>
              <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-3.5 space-y-1">
                <div className="text-xs font-semibold text-[#F1F5F9]">
                  {lang === "uz" ? "2. Zaiflik radari" : "2. Weakness radar"}
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  {lang === "uz"
                    ? "Debyut, o'rta o'yin va endshpildagi haqiqiy aniqlik foizingizni ko'ring."
                    : "See your real accuracy across opening, middlegame, and endgame."}
                </p>
              </div>
              <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-3.5 space-y-1">
                <div className="text-xs font-semibold text-[#F1F5F9]">
                  {lang === "uz" ? "3. Xatoni qayta yeching" : "3. Replay your blunders"}
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  {lang === "uz"
                    ? "Tasodifiy jumboqlar emas — aynan o'z xatolaringizni qayta o'ynab mustahkamlang."
                    : "Skip random puzzles — train directly on the critical mistakes you actually made."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onGoImport}
                className="h-10 px-4 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>{lang === "uz" ? "Chess.com / Lichess dan yuklash" : "Import from Chess.com / Lichess"}</span>
              </button>
              <button
                type="button"
                onClick={onGoAnalyze}
                className="h-10 px-4 rounded-lg border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#E2E8F0] text-xs font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Target className="w-4 h-4 text-[#10B981]" />
                <span>{lang === "uz" ? "Tahlil doskasini ochish" : "Open analysis board"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-[1140px] mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Brain className="w-5 h-5 text-[#10B981]" />
              <h1 className="text-base sm:text-lg font-semibold text-[#F8FAFC]">
                {lang === "uz" ? "Shaxsiy Shaxmat Murabbiyi" : "Personal Chess Coach"}
              </h1>
            </div>
            <p className="text-xs text-[#94A3B8]">
              {lang === "uz"
                ? `${report.gamesAnalyzed} ta tahlil qilingan o'yin va ${report.totalMoves} ta yurish asosida`
                : `Computed from ${report.gamesAnalyzed} analyzed games and ${report.totalMoves} moves`}
            </p>
          </div>

          <div className="inline-flex items-center p-0.5 rounded-lg border border-[#232B38] bg-[#0F131A] self-start">
            <button
              type="button"
              onClick={() => setTab("dna")}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                tab === "dna"
                  ? "bg-[#10B981]/18 text-[#34D399]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              {lang === "uz" ? "Shaxmat DNK" : "Chess DNA"}
            </button>
            <button
              type="button"
              onClick={() => setTab("trainer")}
              className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                tab === "trainer"
                  ? "bg-[#10B981]/18 text-[#34D399]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              <span>{lang === "uz" ? "Xatolarni mashq qilish" : "Blunder Trainer"}</span>
              <span className="px-1.5 py-0.5 rounded bg-[#1E2736] font-mono text-[10px] text-[#E2E8F0]">
                {solvedCount}/{puzzles.length}
              </span>
            </button>
          </div>
        </div>

        {tab === "dna" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#232B38] border-l-4 border-l-[#10B981] bg-[#12161E] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#34D399]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{lang === "uz" ? "Murabbiy tashxisi" : "Coach Diagnosis"}</span>
                </div>
                <p className="text-xs sm:text-sm text-[#E2E8F0] leading-relaxed max-w-2xl">
                  {lang === "uz" ? report.insightUz : report.insightEn}
                </p>
              </div>
              {puzzles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTab("trainer")}
                  className="h-10 px-4 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <span>
                    {lang === "uz"
                      ? `Mashqlarni boshlash (${puzzles.length})`
                      : `Start Training (${puzzles.length})`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4">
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

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4">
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

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4">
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

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4">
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
              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4 space-y-3.5">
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

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4 space-y-3.5">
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
              <div className="rounded-xl border border-[#232B38] bg-[#12161E] overflow-hidden">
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
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)] gap-5 items-start">
            <div className="w-full max-w-[540px] mx-auto">
              <BoardViewport
                fen={boardFen || activePuzzle.beforeFen}
                chess={chessForBoard}
                flipped={activePuzzle.side === "b"}
                lastMove={lastMove}
                arrows={trainerArrows}
                showArrows={true}
                onMove={handleTrainerMove}
                interactive={puzzleState === "solving" || puzzleState === "wrong"}
                lang={lang}
              />
            </div>

            <div className="space-y-3.5">
              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <MoveBadgeIcon
                      category={activePuzzle.category === "blunder" ? "blunder" : "mistake"}
                      size={22}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                        {activePuzzle.gameTitle || (lang === "uz" ? "Shaxsiy partiya" : "Your Game")}
                      </div>
                      <div className="text-[11px] text-[#94A3B8]">
                        {activePuzzle.moveNum}-{lang === "uz" ? "yurish" : "move"} •{" "}
                        {phaseName(activePuzzle.phase, lang)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-mono text-[#F59E0B] shrink-0">
                    <Flame className="w-3.5 h-3.5" />
                    <span>{streak}</span>
                  </div>
                </div>

                <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-3 text-xs text-[#CBD5E1] leading-relaxed">
                  {lang === "uz" ? (
                    <>
                      Bu partiyada siz{" "}
                      <span className="font-mono font-semibold text-[#F87171]">
                        {activePuzzle.playedSan}
                      </span>{" "}
                      yurdingiz va{" "}
                      <span className="font-mono font-semibold text-[#F59E0B]">
                        -{activePuzzle.swingPct.toFixed(1)}%
                      </span>{" "}
                      ustunlikni boy berdingiz.{" "}
                      <strong className="text-[#F8FAFC]">
                        {activePuzzle.side === "w" ? "Oqlar" : "Qoralar"} uchun eng kuchli yurishni toping!
                      </strong>
                    </>
                  ) : (
                    <>
                      In this game you played{" "}
                      <span className="font-mono font-semibold text-[#F87171]">
                        {activePuzzle.playedSan}
                      </span>{" "}
                      losing{" "}
                      <span className="font-mono font-semibold text-[#F59E0B]">
                        -{activePuzzle.swingPct.toFixed(1)}%
                      </span>{" "}
                      winning chance.{" "}
                      <strong className="text-[#F8FAFC]">
                        Find the strongest move for {activePuzzle.side === "w" ? "White" : "Black"}!
                      </strong>
                    </>
                  )}
                </div>

                {puzzleState === "solved" && (
                  <div className="rounded-lg border border-[#10B981]/40 bg-[#10B981]/12 p-3 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#34D399]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {lang === "uz"
                          ? `Barakalla! ${activePuzzle.bestMoveSan} — eng kuchli yurish!`
                          : `Well done! ${activePuzzle.bestMoveSan} is the best move!`}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] leading-relaxed">
                      {lang === "uz" ? activePuzzle.summaryUz : activePuzzle.summaryEn}
                    </p>
                    {activePuzzle.bestLineSan && activePuzzle.bestLineSan.length > 0 && (
                      <div className="text-[11px] font-mono text-[#94A3B8]">
                        {activePuzzle.bestLineSan.join(" ")}
                      </div>
                    )}
                  </div>
                )}

                {puzzleState === "wrong" && (
                  <div className="rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-2.5 text-xs text-[#FCD34D]">
                    {lang === "uz"
                      ? "Bu eng kuchli yurish emas — yana urinib ko'ring yoki ishora oling."
                      : "Not the strongest move — try again or use a hint."}
                  </div>
                )}

                {puzzleState === "revealed" && (
                  <div className="rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 p-3 space-y-1">
                    <div className="text-xs font-semibold text-[#7DD3FC]">
                      {lang === "uz" ? "Eng kuchli yurish:" : "Best move:"}{" "}
                      <span className="font-mono text-[#F8FAFC]">{activePuzzle.bestMoveSan}</span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1]">
                      {lang === "uz" ? activePuzzle.summaryUz : activePuzzle.summaryEn}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {puzzleState !== "solved" && puzzleState !== "revealed" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowHint(true)}
                        className="h-9 px-3 rounded-lg border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs font-medium text-[#FCD34D] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>{lang === "uz" ? "Ishora" : "Hint"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPuzzleState("revealed")}
                        className="h-9 px-3 rounded-lg border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{lang === "uz" ? "Yechimni ko'rish" : "Show answer"}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={goToNextPuzzle}
                        className="h-9 px-4 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{lang === "uz" ? "Keyingi mashq" : "Next Puzzle"}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBoardFen(activePuzzle.beforeFen);
                          setLastMove(undefined);
                          setShowHint(false);
                          setPuzzleState("solving");
                        }}
                        className="h-9 px-3 rounded-lg border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs font-medium text-[#CBD5E1] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{lang === "uz" ? "Qayta yechish" : "Retry"}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  <span>{lang === "uz" ? "Mashqlar ro'yxati" : "Your Blunder Queue"}</span>
                  <span className="font-mono text-[#E2E8F0]">
                    {activeIdx + 1} / {puzzles.length}
                  </span>
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-6 gap-1.5 max-h-[140px] overflow-y-auto">
                  {puzzles.map((p, idx) => {
                    const isSolved = solvedIds.has(p.id);
                    const isCurrent = idx === activeIdx;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setActiveIdx(idx)}
                        className={`h-8 rounded-md font-mono text-xs font-semibold border transition-colors cursor-pointer ${
                          isCurrent
                            ? "border-[#10B981] bg-[#10B981]/20 text-[#34D399]"
                            : isSolved
                              ? "border-[#10B981]/30 bg-[#10B981]/10 text-[#34D399]"
                              : "border-[#232B38] bg-[#151B25] text-[#94A3B8] hover:text-[#F1F5F9]"
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-8 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-[#10B981] mx-auto" />
            <div className="text-sm font-semibold text-[#F8FAFC]">
              {lang === "uz"
                ? "Hozircha jiddiy xato mashqlari topilmadi!"
                : "No major blunder puzzles found yet!"}
            </div>
            <p className="text-xs text-[#94A3B8]">
              {lang === "uz"
                ? "Yangi o'yinlaringizni tahlil qilganingiz sari bu yerda shaxsiy mashqlar paydo bo'ladi."
                : "Analyze more games and your critical mistakes will appear here automatically."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
