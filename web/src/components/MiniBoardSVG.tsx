"use client";

import { useMemo } from "react";
import type { PieceSymbol } from "chess.js";
import { ChessPieceSVG } from "./ChessPieceSVG";

interface MiniBoardSVGProps {
  fen: string;
  size?: number;
  flipped?: boolean;
}

function parseBoard(fen: string): Array<{ r: number; c: number; ch: string }> {
  const placement = (fen || "").trim().split(/\s+/)[0] || "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
  const rows = placement.split("/");
  const pieces: Array<{ r: number; c: number; ch: string }> = [];
  for (let r = 0; r < Math.min(8, rows.length); r += 1) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") {
        c += Number(ch);
      } else if (/^[kqrbnp]$/i.test(ch) && c < 8) {
        pieces.push({ r, c, ch });
        c += 1;
      }
    }
  }
  return pieces;
}

export function MiniBoardSVG({ fen, size = 64, flipped = false }: MiniBoardSVGProps) {
  const pieces = useMemo(() => parseBoard(fen), [fen]);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      className="rounded border border-[#263042] shrink-0 bg-[#12161E]"
      aria-hidden="true"
    >
      {Array.from({ length: 64 }).map((_, idx) => {
        const r = Math.floor(idx / 8);
        const c = idx % 8;
        const light = (r + c) % 2 === 0;
        return (
          <rect
            key={idx}
            x={c * 10}
            y={r * 10}
            width={10}
            height={10}
            fill={light ? "#E5DEEF" : "#8877A8"}
          />
        );
      })}
      {pieces.map(({ r, c, ch }) => (
        <ChessPieceSVG
          key={`${r}:${c}`}
          color={ch === ch.toUpperCase() ? "w" : "b"}
          type={ch.toLowerCase() as PieceSymbol}
          x={(flipped ? 7 - c : c) * 10}
          y={(flipped ? 7 - r : r) * 10}
          size={10}
        />
      ))}
    </svg>
  );
}
