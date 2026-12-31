"use client";

import React from "react";
import { Compass } from "lucide-react";
import { formatScore } from "@/lib/api";
import { DICTIONARY } from "@/lib/i18n";
import type { AnalysisFrame, Language } from "@/lib/types";

interface EngineLinesPanelProps {
  frame: AnalysisFrame | null;
  analyzing: boolean;
  engineName: string;
  lang: Language;
  onPlaySequence: (uciMoves: string[]) => void;
}

export function EngineLinesPanel({
  frame,
  analyzing,
  lang,
  onPlaySequence,
}: EngineLinesPanelProps) {
  const t = DICTIONARY[lang];
  const tbLabel = frame?.tablebase?.available
    ? t.tbVerdicts[frame.tablebase.whiteCategory] || frame.tablebase.category
    : null;

  const title = lang === "uz" ? "Tavsiya etilgan yurishlar" : "Suggested Moves";
  const statusText = analyzing
    ? lang === "uz"
      ? "O'ylamoqda..."
      : "Thinking..."
    : tbLabel || (lang === "uz" ? "Tayyor" : "Ready");

  return (
    <section className="rounded-lg border border-[#232B38] bg-[#12161E] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#1E2532] bg-[#151A24]">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
          <span className="text-xs font-semibold text-[#F1F5F9] truncate">{title}</span>
          {analyzing && (
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
          )}
        </div>

        <span className="text-[11px] font-medium text-[#94A3B8] shrink-0">{statusText}</span>
      </div>

      <div className="divide-y divide-[#1C222E]">
        {frame && frame.lines.length > 0 ? (
          frame.lines.map((line) => {
            const scoreStr = formatScore(line.score, frame.outcome);
            const isPositive =
              frame.outcome === "checkmate"
                ? frame.winner === "w"
                : line.score.kind === "mate"
                  ? line.score.value >= 0
                  : line.score.value >= 0;
            const sanList = (line.pvSan && line.pvSan.length > 0 ? line.pvSan : line.pvUci) ?? [];
            const uciList = line.pvUci ?? [];

            return (
              <div
                key={line.rank}
                className="flex items-center gap-2.5 px-3 py-2 hover:bg-[#181E29] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (uciList[0]) {
                      onPlaySequence([uciList[0]]);
                    }
                  }}
                  className={`font-mono text-xs font-semibold px-1.5 py-0.5 rounded min-w-[54px] text-center shrink-0 cursor-pointer ${
                    isPositive
                      ? "bg-[#E7ECF3] text-[#0F172A]"
                      : "bg-[#232B38] text-[#F1F5F9]"
                  }`}
                >
                  {scoreStr}
                </button>

                <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap text-xs font-mono text-[#CBD5E1] min-w-0">
                  {sanList.length === 0 ? (
                    <span className="text-[#94A3B8]">—</span>
                  ) : (
                    sanList.slice(0, 7).map((san, idx) =>
                      idx < 6 && uciList.length > idx ? (
                        <button
                          key={`${line.rank}-${idx}`}
                          type="button"
                          onClick={() => onPlaySequence(uciList.slice(0, idx + 1))}
                          className={
                            idx === 0
                              ? "text-[#F8FAFC] font-semibold hover:text-[#10B981] cursor-pointer"
                              : "text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer"
                          }
                        >
                          {san}
                        </button>
                      ) : (
                        <span key={`${line.rank}-${idx}`} className="text-[#94A3B8]">
                          {san}
                        </span>
                      )
                    )
                  )}
                </div>
              </div>
            );
          })
        ) : (
          <div className="px-3 py-3.5 text-xs text-[#94A3B8]">
            {analyzing ? statusText : t.enginePaused}
          </div>
        )}
      </div>
    </section>
  );
}
