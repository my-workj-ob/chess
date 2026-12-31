"use client";

import React from "react";
import { AlertTriangle, Play } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import { CATEGORY_TEXT_CLASS } from "@/lib/styles";
import type { Language, MoveCategory, ReviewResponse } from "@/lib/types";
import { MoveBadgeIcon } from "./MoveBadgeIcon";

interface GameReviewSummaryProps {
  review: ReviewResponse;
  lang: Language;
  onJumpToPly: (ply: number) => void;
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

export function GameReviewSummary({ review, lang, onJumpToPly }: GameReviewSummaryProps) {
  const t = DICTIONARY[lang];

  return (
    <div className="p-3 space-y-3 overflow-y-auto max-h-[290px]">
      {review.plies.length > 0 && (
        <button
          type="button"
          onClick={() => onJumpToPly(1)}
          className="w-full h-9 rounded-md border border-[#10B981]/40 bg-[#10B981]/12 hover:bg-[#10B981]/20 text-[#34D399] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{lang === "uz" ? "1-yurishdan ko'rib chiqish" : "Walk through from Move 1"}</span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-[#252E3E] bg-[#161C27] p-2.5">
          <div className="text-[11px] text-[#94A3B8]">{t.whiteAccuracy}</div>
          <div className="mt-0.5 font-mono text-lg font-bold text-[#F8FAFC]">
            {review.white.accuracy.toFixed(1)}%
          </div>
        </div>
        <div className="rounded-md border border-[#252E3E] bg-[#161C27] p-2.5">
          <div className="text-[11px] text-[#94A3B8]">{t.blackAccuracy}</div>
          <div className="mt-0.5 font-mono text-lg font-bold text-[#F8FAFC]">
            {review.black.accuracy.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="rounded-md border border-[#1F2735] bg-[#141923] divide-y divide-[#1D2431]">
        <div className="grid grid-cols-[1fr_64px_64px] gap-2 items-center px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          <span>{t.categoryCol}</span>
          <span className="text-right">{t.whiteCol}</span>
          <span className="text-right">{t.blackCol}</span>
        </div>
        {SUMMARY_KEYS.map((key) => (
          <div
            key={key}
            className="grid grid-cols-[1fr_56px_56px] gap-2 items-center px-3 py-1.5 text-xs"
          >
            <span className={`inline-flex items-center gap-2 font-medium ${CATEGORY_TEXT_CLASS[key]}`}>
              <MoveBadgeIcon category={key} size={18} />
              <span>{t.categories[key]}</span>
            </span>
            <span className="font-mono text-right text-[#F1F5F9]">{review.white.counts[key]}</span>
            <span className="font-mono text-right text-[#CBD5E1]">{review.black.counts[key]}</span>
          </div>
        ))}
      </div>

      {review.criticalMoments.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>{t.criticalMoments}</span>
          </div>
          <div className="space-y-1">
            {review.criticalMoments.map((cm) => (
              <button
                key={cm.ply}
                type="button"
                onClick={() => onJumpToPly(cm.ply)}
                className="w-full text-left px-2.5 py-2 rounded-md border border-[#222B39] bg-[#151B25] hover:bg-[#1C2432] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#F1F5F9]">
                    <MoveBadgeIcon category={cm.category} size={16} />
                    <span>
                      {cm.moveNum}.{cm.side === "b" ? ".." : ""} {cm.san}
                    </span>
                  </span>
                  {cm.isPositive ? (
                    <span className="text-[11px] font-mono font-semibold text-[#22D3EE]">
                      {t.categories[cm.category]} !!
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono font-semibold text-[#F59E0B]">
                      -{cm.swingPct.toFixed(1)}%
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#94A3B8] mt-0.5 line-clamp-2">
                  {lang === "uz" ? cm.summaryUz : cm.summaryEn}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
