"use client";

import React from "react";
import { AlertTriangle, ChevronRight, Loader2, Play, RotateCcw, Trophy } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import { CATEGORY_TEXT_CLASS } from "@/lib/styles";
import type { Language, MoveCategory, ReviewResponse } from "@/lib/types";
import { EvalGraph } from "./EvalGraph";
import { MoveBadgeIcon } from "./MoveBadgeIcon";

interface GameOverviewScreenProps {
  lang: Language;
  loading: boolean;
  error: string | null;
  review: ReviewResponse | null;
  headline: string;
  result: string;
  reason: string;
  whiteName: string;
  blackName: string;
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
  error,
  review,
  headline,
  result,
  reason,
  whiteName,
  blackName,
  onStartMoveReview,
  onRetryReview,
  onBackToPlay,
}: GameOverviewScreenProps) {
  const t = DICTIONARY[lang];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0E13]">
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="max-w-[560px] w-full mx-auto px-3 sm:px-5 py-3.5 sm:py-6 space-y-3.5">
          <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4 flex items-center justify-between gap-3">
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

            {onBackToPlay && (
              <button
                type="button"
                onClick={onBackToPlay}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs text-[#CBD5E1] shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === "uz" ? "Yangi o'yin" : "New game"}</span>
              </button>
            )}
          </div>

          {loading ? (
            <div className="rounded-xl border border-[#232B38] bg-[#12161E] py-12 px-5 flex flex-col items-center text-center space-y-3">
              <Loader2 className="w-8 h-8 text-[#10B981] animate-spin" />
              <div className="text-sm font-semibold text-[#F8FAFC]">
                {lang === "uz" ? "O'yiningiz baholanmoqda..." : "Reviewing your game..."}
              </div>
              <p className="text-xs text-[#94A3B8] max-w-xs">
                {lang === "uz"
                  ? "Har bir yurishingiz tekshirilib, aniqlik va eng muhim lahzalar tayyorlanmoqda."
                  : "Checking every move to calculate accuracy and highlight key moments."}
              </p>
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
            <>
              <div className="grid grid-cols-2 gap-2.5">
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

              <div className="rounded-xl border border-[#232B38] bg-[#12161E] divide-y divide-[#1D2431] overflow-hidden">
                <div className="grid grid-cols-[1fr_56px_56px] gap-2 items-center px-3.5 py-2 bg-[#151A24] text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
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
                      className="grid grid-cols-[1fr_56px_56px] gap-2 items-center px-3.5 py-2 text-xs"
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
            </>
          ) : null}
        </div>
      </div>

      {review && !loading && (
        <div className="shrink-0 border-t border-[#1E2532] bg-[#0F131A] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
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
