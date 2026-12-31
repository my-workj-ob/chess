"use client";

import React from "react";
import { AlertTriangle, Bell, ChevronRight, Minimize2, Play, RotateCcw, Sparkles, Trophy } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import { CATEGORY_TEXT_CLASS } from "@/lib/styles";
import type { Language, LiveReviewProgress, MoveCategory, ReviewResponse } from "@/lib/types";
import { EvalGraph } from "./EvalGraph";
import { MiniBoardSVG } from "./MiniBoardSVG";
import { MoveBadgeIcon } from "./MoveBadgeIcon";

interface GameOverviewScreenProps {
  lang: Language;
  loading: boolean;
  liveProgress: LiveReviewProgress | null;
  error: string | null;
  review: ReviewResponse | null;
  headline: string;
  result: string;
  reason: string;
  whiteName: string;
  blackName: string;
  canNotifyTelegram?: boolean;
  notifyTelegram?: boolean;
  onToggleNotifyTelegram?: () => void;
  onRunInBackground?: () => void;
  onStartMoveReview: (startPly?: number) => void;
  onRetryReview: () => void;
  onBackToPlay?: () => void;
}

const SUMMARY_KEYS: MoveCategory[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "blunder",
];

export function GameOverviewScreen({
  lang,
  loading,
  liveProgress,
  error,
  review,
  headline,
  result,
  reason,
  whiteName,
  blackName,
  canNotifyTelegram,
  notifyTelegram,
  onToggleNotifyTelegram,
  onRunInBackground,
  onStartMoveReview,
  onRetryReview,
  onBackToPlay,
}: GameOverviewScreenProps) {
  const t = DICTIONARY[lang];
  const progressPct =
    liveProgress && liveProgress.totalPlies > 0
      ? Math.min(100, Math.round((liveProgress.completedPlies / liveProgress.totalPlies) * 100))
      : 0;
  const latestPly = liveProgress?.latestPly ?? null;
  const replayFen =
    latestPly?.afterFen ||
    liveProgress?.startFen ||
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0E13]">
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="max-w-[1060px] w-full mx-auto px-3 sm:px-6 py-3.5 sm:py-5 space-y-4">
          <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-3.5 sm:p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#10B981]/15 border border-[#10B981]/35 flex items-center justify-center shrink-0">
                <Trophy className="w-5 h-5 text-[#10B981]" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-semibold text-[#F8FAFC] truncate">
                  {headline || (lang === "uz" ? "Umumiy baholar" : "Game Summary")}
                </h1>
                <div className="flex items-center gap-1.5 mt-0.5 text-xs text-[#94A3B8]">
                  <span className="px-1.5 py-0.5 rounded bg-[#1A2230] font-mono text-[11px] font-bold text-[#F8FAFC]">
                    {result}
                  </span>
                  {reason && <span className="truncate">{reason}</span>}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {review && !loading && (
                <button
                  type="button"
                  onClick={() => onStartMoveReview(review.plies.length > 0 ? 1 : 0)}
                  className="hidden lg:inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {lang === "uz"
                      ? "Yurishlarni tahlil qilish"
                      : "Review Moves"}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}

              {onBackToPlay && (
                <button
                  type="button"
                  onClick={onBackToPlay}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs text-[#CBD5E1] shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{lang === "uz" ? "Yangi o'yin" : "New game"}</span>
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse shrink-0" />
                      <span>
                        {lang === "uz" ? "Shaxsiy tahlil hisoboti tuzilmoqda" : "Building your chess report"}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5 font-mono">
                      {liveProgress && liveProgress.totalPlies > 0
                        ? `${liveProgress.completedPlies} / ${liveProgress.totalPlies} ${lang === "uz" ? "yurish" : "plies"} • ${progressPct}%`
                        : lang === "uz"
                          ? "Pozitsiyalar tayyorlanmoqda..."
                          : "Preparing positions..."}
                    </div>
                  </div>
                  {onRunInBackground && (
                    <button
                      type="button"
                      onClick={onRunInBackground}
                      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[11px] font-medium text-[#CBD5E1] shrink-0 cursor-pointer"
                    >
                      <Minimize2 className="w-3.5 h-3.5 text-[#10B981]" />
                      <span>{lang === "uz" ? "Fonda davom" : "Background"}</span>
                    </button>
                  )}
                </div>

                <div className="h-1.5 rounded-full bg-[#1C2330] overflow-hidden">
                  <div
                    className="h-full bg-[#10B981] transition-all duration-150"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>

                {canNotifyTelegram && onToggleNotifyTelegram && (
                  <button
                    type="button"
                    onClick={onToggleNotifyTelegram}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                      notifyTelegram
                        ? "border-[#10B981]/35 bg-[#10B981]/10 text-[#34D399]"
                        : "border-[#232B38] bg-[#0F131A] text-[#94A3B8]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5" />
                      <span>
                        {lang === "uz"
                          ? "Tayyor bo'lganda Telegramga xabar yuborish"
                          : "Notify me on Telegram when ready"}
                      </span>
                    </span>
                    <span className="font-mono font-semibold">
                      {notifyTelegram ? "ON" : "OFF"}
                    </span>
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-3.5 grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)] gap-3.5 items-center">
                <div className="flex flex-col items-center">
                  <MiniBoardSVG fen={replayFen} size={196} />
                </div>

                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      {lang === "uz" ? "Jonli takrorlash" : "Live Game Replay"}
                    </span>
                    {liveProgress?.opening && (
                      <span className="text-[10px] font-mono text-[#94A3B8] truncate">
                        {liveProgress.opening.eco}
                      </span>
                    )}
                  </div>

                  {latestPly ? (
                    <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#F8FAFC]">
                          <MoveBadgeIcon category={latestPly.classification.category} size={18} />
                          <span>
                            {latestPly.moveNum}.{latestPly.side === "b" ? ".." : ""} {latestPly.san}
                          </span>
                        </span>
                        <span className={`text-[11px] font-semibold ${CATEGORY_TEXT_CLASS[latestPly.classification.category]}`}>
                          {t.categories[latestPly.classification.category]}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#94A3B8] leading-relaxed line-clamp-2">
                        {lang === "uz" ? latestPly.explanation.summaryUz : latestPly.explanation.summaryEn}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-2.5 text-[11px] text-[#94A3B8]">
                      {lang === "uz"
                        ? "Birinchi yurishlar baholanmoqda..."
                        : "Evaluating opening moves..."}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] px-2.5 py-2">
                      <div className="text-[10px] text-[#94A3B8] truncate">{whiteName || t.whiteCol}</div>
                      <div className="font-mono text-lg font-bold text-[#F8FAFC]">
                        {liveProgress?.white ? `${liveProgress.white.accuracy.toFixed(1)}%` : "—"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] px-2.5 py-2">
                      <div className="text-[10px] text-[#94A3B8] truncate">{blackName || t.blackCol}</div>
                      <div className="font-mono text-lg font-bold text-[#F8FAFC]">
                        {liveProgress?.black ? `${liveProgress.black.accuracy.toFixed(1)}%` : "—"}
                      </div>
                    </div>
                  </div>

                  {liveProgress?.white && liveProgress?.black && (
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                      <span className="px-2 py-0.5 rounded bg-[#22D3EE]/12 text-[#22D3EE]">
                        !! {liveProgress.white.counts.brilliant + liveProgress.black.counts.brilliant}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#10B981]/12 text-[#34D399]">
                        ★ {liveProgress.white.counts.best + liveProgress.black.counts.best}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#F59E0B]/12 text-[#F59E0B]">
                        ? {liveProgress.white.counts.mistake + liveProgress.black.counts.mistake}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#EF4444]/12 text-[#F87171]">
                        ?? {liveProgress.white.counts.blunder + liveProgress.black.counts.blunder}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {liveProgress && liveProgress.plies.length > 0 && (
                <EvalGraph
                  plies={liveProgress.plies}
                  currentPly={liveProgress.plies.length}
                  lang={lang}
                  onSelectPly={() => {}}
                />
              )}

              {liveProgress && liveProgress.moments.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1] px-0.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
                    <span>{lang === "uz" ? "Topilgan qiziqarli lahzalar" : "Interesting Moments Found"}</span>
                  </div>
                  <div className="space-y-1.5">
                    {liveProgress.moments.slice(-4).reverse().map((cm) => (
                      <div
                        key={cm.ply}
                        className="px-3 py-2 rounded-lg border border-[#232B38] bg-[#12161E]"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#F8FAFC]">
                            <MoveBadgeIcon category={cm.category} size={16} />
                            <span>
                              {cm.moveNum}.{cm.side === "b" ? ".." : ""} {cm.san}
                            </span>
                          </span>
                          <span className={`text-[11px] font-semibold ${CATEGORY_TEXT_CLASS[cm.category]}`}>
                            {t.categories[cm.category]}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#94A3B8] mt-0.5 line-clamp-1">
                          {lang === "uz" ? cm.summaryUz : cm.summaryEn}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-center space-y-3">
              <p className="text-xs text-[#FCA5A5]">{error}</p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onRetryReview}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#10B981] text-[#052E16] text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{lang === "uz" ? "Qayta urinish" : "Try again"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartMoveReview(0)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-[#252E3E] bg-[#151B25] text-[#CBD5E1] text-xs font-medium cursor-pointer"
                >
                  <span>{lang === "uz" ? "Doskaga o'tish" : "Open board"}</span>
                </button>
              </div>
            </div>
          ) : review ? (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] gap-4 items-start">
              <div className="space-y-3.5 min-w-0">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#252E3E] bg-[#12161E] p-3.5 text-center space-y-1">
                    <div className="text-[11px] font-medium text-[#94A3B8] truncate">
                      {whiteName || t.whiteCol}
                    </div>
                    <div className="font-mono text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
                      {review.white.accuracy.toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-[#64748B]">{t.whiteAccuracy}</div>
                  </div>

                  <div className="rounded-xl border border-[#252E3E] bg-[#12161E] p-3.5 text-center space-y-1">
                    <div className="text-[11px] font-medium text-[#94A3B8] truncate">
                      {blackName || t.blackCol}
                    </div>
                    <div className="font-mono text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
                      {review.black.accuracy.toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-[#64748B]">{t.blackAccuracy}</div>
                  </div>
                </div>

                <EvalGraph
                  plies={review.plies}
                  currentPly={0}
                  lang={lang}
                  onSelectPly={(ply) => onStartMoveReview(ply)}
                />

                {review.criticalMoments.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1] px-0.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B]" />
                      <span>{t.criticalMoments}</span>
                    </div>
                    <div className="space-y-1.5">
                      {review.criticalMoments.slice(0, 4).map((cm) => (
                        <button
                          key={cm.ply}
                          type="button"
                          onClick={() => onStartMoveReview(cm.ply)}
                          className="w-full text-left px-3 py-2.5 rounded-lg border border-[#232B38] bg-[#12161E] hover:border-[#2F3C50] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-2 font-mono font-semibold text-[#F8FAFC]">
                              <MoveBadgeIcon category={cm.category} size={18} />
                              <span>
                                {cm.moveNum}.{cm.side === "b" ? ".." : ""} {cm.san}
                              </span>
                            </span>
                            <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
                          </div>
                          <p className="text-[11px] text-[#94A3B8] mt-1 leading-relaxed line-clamp-2">
                            {lang === "uz" ? cm.summaryUz : cm.summaryEn}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] divide-y divide-[#1D2431] overflow-hidden">
                <div className="grid grid-cols-[1fr_56px_56px] gap-2 items-center px-4 py-2.5 bg-[#151A24] text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  <span>{t.categoryCol}</span>
                  <span className="text-right">{t.whiteCol}</span>
                  <span className="text-right">{t.blackCol}</span>
                </div>
                {SUMMARY_KEYS.map((key) => {
                  const wCount = review.white.counts[key];
                  const bCount = review.black.counts[key];
                  return (
                    <div
                      key={key}
                      className="grid grid-cols-[1fr_56px_56px] gap-2 items-center px-4 py-2.5 text-xs"
                    >
                      <span className={`inline-flex items-center gap-2 font-medium ${CATEGORY_TEXT_CLASS[key]}`}>
                        <MoveBadgeIcon category={key} size={20} />
                        <span>{t.categories[key]}</span>
                      </span>
                      <span className="font-mono font-semibold text-right text-[#F1F5F9]">
                        {wCount}
                      </span>
                      <span className="font-mono font-semibold text-right text-[#CBD5E1]">
                        {bCount}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {review && !loading && (
        <div className="lg:hidden shrink-0 border-t border-[#1E2532] bg-[#0F131A] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
          <div className="max-w-[560px] mx-auto">
            <button
              type="button"
              onClick={() => onStartMoveReview(review.plies.length > 0 ? 1 : 0)}
              className="w-full h-11 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {lang === "uz"
                  ? "Yurishlarni tahlil qilish"
                  : "Review Moves Step by Step"}
              </span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
