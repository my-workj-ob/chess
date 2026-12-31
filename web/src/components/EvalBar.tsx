"use client";

import React from "react";
import { formatCompactEval, formatScore } from "@/lib/api";
import type { EngineScore } from "@/lib/types";

interface EvalBarProps {
  score?: EngineScore;
  outcome?: string;
  winner?: "w" | "b";
  whiteWinPct: number;
  flipped: boolean;
  orientation?: "vertical" | "horizontal";
}

export function EvalBar({
  score,
  outcome,
  winner,
  whiteWinPct,
  flipped,
  orientation = "vertical",
}: EvalBarProps) {
  const clampedWhite = Math.max(5, Math.min(95, whiteWinPct));
  const label = formatCompactEval(score, outcome);
  const fullLabel = formatScore(score, outcome);
  const whiteAdvantage =
    outcome === "checkmate"
      ? winner === "w"
      : score
        ? score.value >= 0
        : true;

  if (orientation === "horizontal") {
    const leftIsWhite = !flipped;
    const leftWidth = leftIsWhite ? clampedWhite : 100 - clampedWhite;

    return (
      <div
        className="relative flex w-full h-5 rounded-md overflow-hidden border border-[#262E3D] bg-[#1A202B] select-none"
        aria-label={`Evaluation ${fullLabel}`}
        title={fullLabel}
      >
        <div
          className={`h-full transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            leftIsWhite ? "bg-[#E7ECF3]" : "bg-[#1A202B]"
          }`}
          style={{ width: `${leftWidth}%` }}
        />
        <div
          className={`h-full flex-1 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            leftIsWhite ? "bg-[#1A202B]" : "bg-[#E7ECF3]"
          }`}
        />
        <div className="absolute inset-y-0 left-1/2 w-px bg-[#94A3B8]/45 pointer-events-none" />
        <span
          className={`absolute top-1/2 -translate-y-1/2 font-mono text-[10px] font-bold leading-none pointer-events-none ${
            whiteAdvantage
              ? flipped
                ? "right-2 text-[#0F172A]"
                : "left-2 text-[#0F172A]"
              : flipped
                ? "left-2 text-[#F1F5F9]"
                : "right-2 text-[#F1F5F9]"
          }`}
        >
          {fullLabel}
        </span>
      </div>
    );
  }

  const topIsWhite = flipped;
  const topHeight = topIsWhite ? clampedWhite : 100 - clampedWhite;

  return (
    <div
      className="relative flex flex-col w-9 sm:w-10 rounded-md overflow-hidden border border-[#262E3D] bg-[#1D232E] select-none shrink-0"
      aria-label={`Evaluation ${fullLabel}`}
      title={fullLabel}
    >
      <div
        className={`w-full transition-[height] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          topIsWhite ? "bg-[#E7ECF3]" : "bg-[#1A202B]"
        }`}
        style={{ height: `${topHeight}%` }}
      />
      <div
        className={`w-full flex-1 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          topIsWhite ? "bg-[#1A202B]" : "bg-[#E7ECF3]"
        }`}
      />
      <div className="absolute inset-x-0 top-1/2 h-px bg-[#94A3B8]/40 pointer-events-none" />
      <span
        className={`absolute inset-x-0 text-center font-mono text-[10px] font-semibold tracking-tight leading-none px-0.5 pointer-events-none ${
          whiteAdvantage
            ? flipped
              ? "top-1.5 text-[#0F172A]"
              : "bottom-1.5 text-[#0F172A]"
            : flipped
              ? "bottom-1.5 text-[#E2E8F0]"
              : "top-1.5 text-[#E2E8F0]"
        }`}
      >
        {label}
      </span>
    </div>
  );
}
