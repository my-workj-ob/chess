"use client";

import React from "react";
import { DICTIONARY } from "@/lib/i18n";
import type { Language, ReviewedPly } from "@/lib/types";

interface EvalGraphProps {
  plies: ReviewedPly[];
  currentPly: number;
  lang: Language;
  onSelectPly: (ply: number) => void;
}

export function EvalGraph({ plies, currentPly, lang, onSelectPly }: EvalGraphProps) {
  if (plies.length === 0) {
    return null;
  }

  const t = DICTIONARY[lang];
  const width = 320;
  const height = 72;
  const points = [{ ply: 0, pct: 50 }, ...plies.map((p) => ({ ply: p.ply, pct: p.whiteWinPct }))];

  const xFor = (idx: number) => (points.length <= 1 ? 0 : (idx / (points.length - 1)) * width);
  const yFor = (pct: number) => height - (Math.max(4, Math.min(96, pct)) / 100) * height;

  const polyline = points.map((pt, idx) => `${xFor(idx).toFixed(1)},${yFor(pt.pct).toFixed(1)}`).join(" ");
  const areaPath = `M 0,${height} L ${polyline} L ${width},${height} Z`;

  const activeIdx = Math.max(0, Math.min(points.length - 1, currentPly));
  const activeX = xFor(activeIdx);
  const activeY = yFor(points[activeIdx].pct);

  return (
    <div className="rounded-lg border border-[#232B38] bg-[#12161E] px-2.5 py-2">
      <div className="flex items-stretch gap-2">
        <div className="flex flex-col justify-between text-[9px] font-mono text-[#94A3B8] select-none py-0.5 shrink-0">
          <span>+5</span>
          <span>0</span>
          <span>-5</span>
        </div>
        <div className="flex-1 min-w-0">
          <svg
            role="img"
            aria-label={t.evalGraphAria}
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            className="w-full h-[72px] block cursor-pointer"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              const target = Math.round(ratio * (points.length - 1));
              onSelectPly(target);
            }}
          >
            <line x1={0} y1={height / 2} x2={width} y2={height / 2} stroke="#475569" strokeDasharray="3 3" strokeWidth={1} />
            <path d={areaPath} fill="#E2E8F0" fillOpacity={0.1} />
            <polyline fill="none" stroke="#CBD5E1" strokeWidth={1.6} points={polyline} />
            {plies.map((p, i) => {
              if (p.classification.category !== "blunder" && p.classification.category !== "brilliant") {
                return null;
              }
              const cx = xFor(i + 1);
              const cy = yFor(p.whiteWinPct);
              const fill = p.classification.category === "blunder" ? "#EF4444" : "#22D3EE";
              return <circle key={p.ply} cx={cx} cy={cy} r={2.8} fill={fill} />;
            })}
            <line x1={activeX} y1={0} x2={activeX} y2={height} stroke="#10B981" strokeWidth={1.3} />
            <circle cx={activeX} cy={activeY} r={3.5} fill="#10B981" />
          </svg>
        </div>
      </div>
    </div>
  );
}
