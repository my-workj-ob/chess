"use client";

import React, { useEffect } from "react";
import { BarChart3, RotateCcw, Trophy, X } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import type { Language } from "@/lib/types";

interface GameFinishedModalProps {
  open: boolean;
  lang: Language;
  result: string;
  headline: string;
  reason: string;
  moveCount: number;
  canAnalyze: boolean;
  canRematch?: boolean;
  rematchLabel?: string;
  rematchDisabled?: boolean;
  onAnalyze: () => void;
  onRematch?: () => void;
  onClose: () => void;
}

export function GameFinishedModal({
  open,
  lang,
  result,
  headline,
  reason,
  moveCount,
  canAnalyze,
  canRematch = false,
  rematchLabel,
  rematchDisabled = false,
  onAnalyze,
  onRematch,
  onClose,
}: GameFinishedModalProps) {
  const t = DICTIONARY[lang];

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const fullMoves = Math.ceil(moveCount / 2);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#0B0E13]/80 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[340px] rounded-xl border border-[#263042] bg-[#12161E] p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 w-8 h-8 rounded-md flex items-center justify-center text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C2432] cursor-pointer"
          aria-label={t.close}
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center space-y-2 pt-1">
          <div className="w-11 h-11 rounded-full bg-[#10B981]/15 border border-[#10B981]/35 flex items-center justify-center">
            <Trophy className="w-5 h-5 text-[#10B981]" />
          </div>

          <h2 className="text-base font-semibold text-[#F8FAFC]">{headline}</h2>

          <div className="flex items-center justify-center gap-2 text-xs">
            <span className="px-2 py-0.5 rounded bg-[#1A2230] border border-[#2A3548] font-mono font-bold text-[#F8FAFC]">
              {result}
            </span>
            <span className="text-[#CBD5E1] font-medium">{reason}</span>
            {fullMoves > 0 && (
              <span className="text-[#64748B] font-mono">• {fullMoves} {t.movesShort}</span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#1F2735] bg-[#0F131A] p-3 text-center">
          <p className="text-xs leading-relaxed text-[#CBD5E1]">{t.analyzePromptQuestion}</p>
        </div>

        <div className="space-y-2">
          {canAnalyze && (
            <button
              type="button"
              onClick={onAnalyze}
              className="w-full h-11 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <BarChart3 className="w-4 h-4" />
              <span>{t.analyzeConfirmBtn}</span>
            </button>
          )}

          <div className={`grid ${canRematch && onRematch ? "grid-cols-2" : "grid-cols-1"} gap-2`}>
            {canRematch && onRematch && (
              <button
                type="button"
                disabled={rematchDisabled}
                onClick={onRematch}
                className="h-10 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/12 hover:bg-[#38BDF8]/20 disabled:opacity-50 text-[#7DD3FC] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{rematchLabel || t.rematchBtn}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#CBD5E1] text-xs font-medium cursor-pointer"
            >
              {t.viewBoardBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
