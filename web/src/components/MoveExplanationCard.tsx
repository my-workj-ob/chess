"use client";

import React from "react";
import { BarChart3, ChevronRight, RotateCcw, Sparkles, Swords, Target } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import { CATEGORY_BADGE_CLASS } from "@/lib/styles";
import type { AnalysisFrame, Language, MoveCategory, ReviewedPly, ReviewResponse } from "@/lib/types";
import { MoveBadgeIcon } from "./MoveBadgeIcon";

interface MoveExplanationCardProps {
  frame: AnalysisFrame | null;
  reviewedPly?: ReviewedPly | null;
  review?: ReviewResponse | null;
  currentPly: number;
  inVariation: boolean;
  lang: Language;
  onPreviewBestMove: (uci: string) => void;
  onPlayReply?: (uci: string) => void;
  onRetryMove?: () => void;
  onNextMove?: () => void;
  onOpenSummary?: () => void;
}

const ACCENT_BORDER: Record<MoveCategory, string> = {
  book: "border-l-[#B45309]",
  forced: "border-l-[#38BDF8]",
  brilliant: "border-l-[#06B6D4]",
  great: "border-l-[#0EA5E9]",
  best: "border-l-[#22C55E]",
  excellent: "border-l-[#10B981]",
  good: "border-l-[#65A30D]",
  inaccuracy: "border-l-[#F59E0B]",
  mistake: "border-l-[#F97316]",
  blunder: "border-l-[#EF4444]",
};

export function MoveExplanationCard({
  frame,
  reviewedPly,
  review,
  currentPly,
  inVariation,
  lang,
  onPreviewBestMove,
  onPlayReply,
  onRetryMove,
  onNextMove,
  onOpenSummary,
}: MoveExplanationCardProps) {
  const t = DICTIONARY[lang];

  if (review && !inVariation && currentPly === 0) {
    return (
      <section className="rounded-lg border border-[#232B38] border-l-[3px] border-l-[#10B981] bg-[#12161E] p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <MoveBadgeIcon category="best" size={30} className="mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#F8FAFC] leading-snug">
                {lang === "uz" ? "O'yin tahlili tayyor!" : "Your Game Review is Ready!"}
              </h2>
              <p className="text-xs text-[#CBD5E1] mt-0.5 leading-relaxed">
                {lang === "uz"
                  ? `Oqlar aniqligi: ${review.white.accuracy.toFixed(0)}% • Qoralar aniqligi: ${review.black.accuracy.toFixed(0)}%. Endi har bir yurishni bitta-bitta ko'rib chiqamiz.`
                  : `White accuracy: ${review.white.accuracy.toFixed(0)}% • Black accuracy: ${review.black.accuracy.toFixed(0)}%. Step through each move to see what happened.`}
              </p>
            </div>
          </div>
          {onOpenSummary && (
            <button
              type="button"
              onClick={onOpenSummary}
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[11px] font-medium text-[#CBD5E1] shrink-0 cursor-pointer"
            >
              <BarChart3 className="w-3 h-3 text-[#10B981]" />
              <span>{lang === "uz" ? "Baholar" : "Summary"}</span>
            </button>
          )}
        </div>

        {onNextMove && review.plies.length > 0 && (
          <button
            type="button"
            onClick={onNextMove}
            className="w-full h-9 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>{lang === "uz" ? "1-yurishdan boshlash" : "Start from Move 1"}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </section>
    );
  }

  const useLiveOverReview =
    inVariation ||
    !reviewedPly ||
    Boolean(frame?.classification && frame.final && frame.depth >= 14);

  const explanation = useLiveOverReview ? frame?.explanation : reviewedPly?.explanation;
  const classification = useLiveOverReview ? frame?.classification : reviewedPly?.classification;
  const motifs = useLiveOverReview
    ? frame?.motifs
    : reviewedPly?.motifs?.length
      ? reviewedPly.motifs
      : frame?.motifs;
  const topWDL = frame?.lines?.[0]?.wdl;

  const movePrefix =
    !inVariation && reviewedPly
      ? `${reviewedPly.moveNum}.${reviewedPly.side === "b" ? ".." : ""} `
      : "";

  const headline = explanation
    ? lang === "uz"
      ? explanation.headlineUz
      : explanation.headlineEn
    : t.engineRunning;

  const summary = explanation
    ? lang === "uz"
      ? explanation.summaryUz
      : explanation.summaryEn
    : "";

  const points = explanation
    ? (lang === "uz" ? explanation.pointsUz : explanation.pointsEn) || []
    : [];

  const isSuboptimal =
    classification &&
    (classification.category === "inaccuracy" ||
      classification.category === "mistake" ||
      classification.category === "blunder");

  const replyUci = !inVariation ? reviewedPly?.replyMoveUci : undefined;
  const replySan = !inVariation ? reviewedPly?.replyMoveSan : undefined;

  const accentBorderClass = classification
    ? `border-l-[3px] ${ACCENT_BORDER[classification.category]}`
    : "";

  return (
    <section
      className={`rounded-lg border border-[#232B38] bg-[#12161E] p-3 space-y-2.5 ${accentBorderClass}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          {classification ? (
            <MoveBadgeIcon category={classification.category} size={30} className="mt-0.5" />
          ) : (
            <Sparkles className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#F8FAFC] leading-snug break-words">
              {movePrefix && <span className="font-mono text-[#94A3B8] mr-1">{movePrefix}</span>}
              {headline}
            </h2>
            {classification && (
              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#94A3B8]">
                <span
                  className={`inline-flex items-center px-1.5 py-0.2 rounded border text-[10px] font-semibold ${
                    CATEGORY_BADGE_CLASS[classification.category]
                  }`}
                >
                  {t.categories[classification.category]}
                </span>
                <span>{classification.moveAccuracy.toFixed(0)}%</span>
              </div>
            )}
          </div>
        </div>
        {review && onOpenSummary && (
          <button
            type="button"
            onClick={onOpenSummary}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[11px] font-medium text-[#CBD5E1] shrink-0 cursor-pointer"
          >
            <BarChart3 className="w-3 h-3 text-[#10B981]" />
            <span>{lang === "uz" ? "Baholar" : "Summary"}</span>
          </button>
        )}
      </div>

      {summary && <p className="text-xs leading-relaxed text-[#E2E8F0]">{summary}</p>}

      {!inVariation && isSuboptimal && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {classification?.bestMoveUci && classification.bestMoveSan && (
            <button
              type="button"
              onClick={() => onPreviewBestMove(classification.bestMoveUci!)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-[#10B981]/45 bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#34D399] text-xs font-semibold cursor-pointer"
            >
              <span>{t.bestMove}:</span>
              <span className="font-mono">{classification.bestMoveSan}</span>
            </button>
          )}
          {replyUci && replySan && onPlayReply && (
            <button
              type="button"
              onClick={() => onPlayReply(replyUci)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/12 hover:bg-[#EF4444]/20 text-[#FCA5A5] text-xs font-medium cursor-pointer"
            >
              <Swords className="w-3.5 h-3.5" />
              <span>
                {lang === "uz" ? "Raqib javobi:" : "Threat:"} <span className="font-mono">{replySan}</span>
              </span>
            </button>
          )}
          {onRetryMove && (
            <button
              type="button"
              onClick={onRetryMove}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-[#2A3447] bg-[#161C27] hover:bg-[#1E2635] text-[#CBD5E1] text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>{t.retryMoveBtn}</span>
            </button>
          )}
        </div>
      )}

      {topWDL && !review && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono text-[#94A3B8]">
            <span>
              {t.wShort} {(topWDL.whiteWin / 10).toFixed(1)}%
            </span>
            <span>
              {t.dShort} {(topWDL.draw / 10).toFixed(1)}%
            </span>
            <span>
              {t.bShort} {(topWDL.blackWin / 10).toFixed(1)}%
            </span>
          </div>
          <div className="flex h-1.5 rounded-full overflow-hidden bg-[#1E2532]">
            <div className="bg-[#E2E8F0]" style={{ width: `${topWDL.whiteWin / 10}%` }} />
            <div className="bg-[#64748B]" style={{ width: `${topWDL.draw / 10}%` }} />
            <div className="bg-[#262F3F]" style={{ width: `${topWDL.blackWin / 10}%` }} />
          </div>
        </div>
      )}

      {motifs && motifs.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {motifs.map((m, idx) => (
            <span
              key={`${m.type}-${idx}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1A212E] border border-[#283244] text-[11px] text-[#CBD5E1]"
            >
              <Target className="w-3 h-3 text-[#38BDF8]" />
              {lang === "uz" ? m.labelUz : m.labelEn}
            </span>
          ))}
        </div>
      )}

      {points.length > 0 && (
        <ul className="space-y-1 border-t border-[#1E2532] pt-2">
          {points.map((pt, idx) => (
            <li key={idx} className="text-xs text-[#94A3B8] flex items-start gap-2">
              <span className="w-1 h-1 rounded-full bg-[#94A3B8] mt-1.5 shrink-0" />
              <span>{pt}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
