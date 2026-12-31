"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import { CATEGORY_TEXT_CLASS } from "@/lib/styles";
import type { Language, MoveNode, ReviewedPly } from "@/lib/types";

interface MoveHistoryPanelProps {
  moves: MoveNode[];
  currentPly: number;
  inVariation: boolean;
  reviewedPlies?: ReviewedPly[];
  lang: Language;
  onSelectPly: (ply: number) => void;
  onStepBack: () => void;
  onStepForward: () => void;
}

export function MoveHistoryPanel({
  moves,
  currentPly,
  inVariation,
  reviewedPlies,
  lang,
  onSelectPly,
  onStepBack,
  onStepForward,
}: MoveHistoryPanelProps) {
  const t = DICTIONARY[lang];
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (activeBtnRef.current) {
      activeBtnRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [currentPly, moves.length]);

  const reviewByPly = useMemo(() => {
    const map = new Map<number, ReviewedPly>();
    if (reviewedPlies) {
      for (const item of reviewedPlies) {
        map.set(item.ply, item);
      }
    }
    return map;
  }, [reviewedPlies]);

  const rows = useMemo(() => {
    const pairs: Array<{ moveNum: number; white?: MoveNode; black?: MoveNode }> = [];
    for (let i = 0; i < moves.length; i += 1) {
      const m = moves[i];
      if (m.side === "w") {
        pairs.push({ moveNum: m.moveNum, white: m });
      } else {
        const last = pairs[pairs.length - 1];
        if (last && !last.black && last.moveNum === m.moveNum) {
          last.black = m;
        } else {
          pairs.push({ moveNum: m.moveNum, black: m });
        }
      }
    }
    return pairs;
  }, [moves]);

  const renderMoveCell = (node?: MoveNode) => {
    if (!node) {
      return <span />;
    }
    const active = !inVariation && node.ply === currentPly;
    const rev = reviewByPly.get(node.ply);
    const symbol =
      rev && rev.classification.symbol && rev.classification.symbol !== "book"
        ? rev.classification.symbol
        : "";

    return (
      <button
        ref={active ? activeBtnRef : null}
        type="button"
        onClick={() => onSelectPly(node.ply)}
        className={`flex items-center justify-between px-2 py-1.5 sm:py-1 rounded text-left font-mono text-xs transition-colors cursor-pointer ${
          active
            ? "bg-[#10B981]/20 text-[#F8FAFC] font-semibold"
            : "text-[#CBD5E1] hover:bg-[#1B2230]"
        }`}
      >
        <span>{node.san}</span>
        {symbol && (
          <span className={`text-[11px] font-bold ${CATEGORY_TEXT_CLASS[rev!.classification.category]}`}>
            {symbol}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col">
      <div className="overflow-y-auto px-2 py-2 min-h-[150px] max-h-[240px]">
        {rows.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6">
            <p className="text-xs font-medium text-[#CBD5E1]">{t.noMovesYet}</p>
            <p className="text-xs text-[#94A3B8] mt-1">{t.playOrImportHint}</p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {rows.map((row) => (
              <div
                key={`${row.moveNum}-${row.white?.ply ?? "x"}-${row.black?.ply ?? "x"}`}
                className="grid grid-cols-[36px_1fr_1fr] items-center gap-1"
              >
                <span className="font-mono text-[11px] text-[#94A3B8] text-right pr-1.5">
                  {row.moveNum}.
                </span>
                {renderMoveCell(row.white)}
                {renderMoveCell(row.black)}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-4 gap-1.5 p-2 border-t border-[#1E2532] bg-[#141923]">
        <button
          type="button"
          onClick={() => onSelectPly(0)}
          disabled={!inVariation && currentPly === 0}
          className="flex items-center justify-center min-h-[40px] sm:min-h-[32px] rounded bg-[#1A212E] hover:bg-[#232C3D] disabled:opacity-35 text-[#CBD5E1] cursor-pointer"
          aria-label={t.firstMove}
        >
          <ChevronFirst className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onStepBack}
          disabled={!inVariation && currentPly === 0}
          className="flex items-center justify-center min-h-[40px] sm:min-h-[32px] rounded bg-[#1A212E] hover:bg-[#232C3D] disabled:opacity-35 text-[#CBD5E1] cursor-pointer"
          aria-label={t.prevMove}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onStepForward}
          disabled={!inVariation && currentPly >= moves.length}
          className="flex items-center justify-center min-h-[40px] sm:min-h-[32px] rounded bg-[#1A212E] hover:bg-[#232C3D] disabled:opacity-35 text-[#CBD5E1] cursor-pointer"
          aria-label={t.nextMove}
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onSelectPly(moves.length)}
          disabled={!inVariation && currentPly >= moves.length}
          className="flex items-center justify-center min-h-[40px] sm:min-h-[32px] rounded bg-[#1A212E] hover:bg-[#232C3D] disabled:opacity-35 text-[#CBD5E1] cursor-pointer"
          aria-label={t.lastMove}
        >
          <ChevronLast className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
