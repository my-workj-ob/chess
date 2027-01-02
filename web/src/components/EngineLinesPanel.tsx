"use client";

import React from "react";
import { Cpu, Pause, Play } from "lucide-react";
import { formatScore } from "@/lib/api";
import { DICTIONARY } from "@/lib/i18n";
import type { AnalysisFrame, Language } from "@/lib/types";

interface EngineLinesPanelProps {
  frame: AnalysisFrame | null;
  analyzing: boolean;
  connected: boolean;
  latencyMs: number | null;
  enabled: boolean;
  engineName: string;
  lang: Language;
  onToggle: () => void;
  onPlaySequence: (uciMoves: string[]) => void;
}

export function EngineLinesPanel({
  frame,
  analyzing,
  connected,
  latencyMs,
  enabled,
  engineName,
  lang,
  onToggle,
  onPlaySequence,
}: EngineLinesPanelProps) {
  const t = DICTIONARY[lang];
  const tbLabel = frame?.tablebase?.available
    ? t.tbVerdicts[frame.tablebase.whiteCategory] || frame.tablebase.category
    : null;

  const title = lang === "uz" ? "Tavsiya etilgan yurishlar" : "Suggested Moves";
  const statusText = !enabled
    ? (lang === "uz" ? "Pauza" : "Paused")
    : !connected
      ? t.reconnecting
      : analyzing
        ? (lang === "uz" ? "Hisoblanmoqda" : "Analyzing")
        : tbLabel || (lang === "uz" ? "Tayyor" : "Ready");
  const toggleLabel = enabled
    ? (lang === "uz" ? "Dvijokni to‘xtatish" : "Pause engine")
    : (lang === "uz" ? "Dvijokni yoqish" : "Start engine");

  return (
    <section className="analysis-panel" aria-label={title}>
      <div className="analysis-engine-header">
        <span className="play-icon"><Cpu aria-hidden="true" /></span>
        <div>
          <h2>{title}</h2>
          <p>
            {engineName}
            {enabled && connected && frame?.depth ? ` · ${lang === "uz" ? "Chuqurlik" : "Depth"} ${frame.depth}` : ""}
            {enabled && connected && latencyMs !== null ? ` · ${latencyMs} ms` : ""}
          </p>
        </div>
        <button type="button" className="analysis-button analysis-engine-toggle"
          onClick={onToggle} aria-label={toggleLabel} title={toggleLabel}>
          {enabled ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        </button>
      </div>
      <div className="analysis-engine-status" data-online={enabled && connected} role="status">{statusText}</div>
      <div className="divide-y divide-[#262c40]">
        {enabled && frame && frame.lines.length > 0 ? (
          frame.lines.map((line) => {
            const scoreStr = formatScore(line.score, frame.outcome);
            const isPositive =
              frame.outcome === "checkmate"
                ? frame.winner === "w"
                : line.score.value >= 0;
            const sanList = (line.pvSan && line.pvSan.length > 0 ? line.pvSan : line.pvUci) ?? [];
            const uciList = line.pvUci ?? [];

            return (
              <div
                key={line.rank}
                className="analysis-engine-line"
              >
                <button
                  type="button"
                  disabled={!uciList[0]}
                  aria-label={uciList[0] ? (lang === "uz" ? `Variantni boshlash · ${sanList[0]}, ${scoreStr}` : `Start line · ${sanList[0]}, ${scoreStr}`) : undefined}
                  onClick={() => {
                    if (uciList[0]) {
                      onPlaySequence([uciList[0]]);
                    }
                  }}
                  className={`font-mono text-xs font-semibold px-1.5 py-0.5 rounded min-w-[54px] text-center shrink-0 cursor-pointer disabled:cursor-default ${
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
                              ? "text-[#F8FAFC] font-semibold hover:text-[#D7C5FF] cursor-pointer"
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
          <div className="analysis-engine-empty">
            {!enabled ? (lang === "uz" ? "Variantlarni ko‘rish uchun dvijokni yoqing." : "Start the engine to see suggested lines.")
              : !connected ? (lang === "uz" ? "Jonli hisoblash uchun ulanish kutilmoqda." : "Waiting for a connection to analyze the position.")
              : (lang === "uz" ? "Pozitsiya hisoblanmoqda." : "Analyzing the current position.")}
          </div>
        )}
      </div>
    </section>
  );
}
