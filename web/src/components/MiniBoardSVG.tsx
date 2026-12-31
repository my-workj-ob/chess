"use client";

import React, { useMemo } from "react";

interface MiniBoardSVGProps {
  fen: string;
  size?: number;
}

const PIECE_GLYPH: Record<string, string> = {
  K: "♔",
  Q: "♕",
  R: "♖",
  B: "♗",
  N: "♘",
  P: "♙",
  k: "♚",
  q: "♛",
  r: "♜",
  b: "♝",
  n: "♞",
  p: "♟",
};

function parseBoard(fen: string): Array<{ r: number; c: number; ch: string }> {
  const placement = (fen || "").trim().split(/\s+/)[0] || "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
  const rows = placement.split("/");
  const pieces: Array<{ r: number; c: number; ch: string }> = [];
  for (let r = 0; r < Math.min(8, rows.length); r += 1) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") {
        c += Number(ch);
      } else if (PIECE_GLYPH[ch] && c < 8) {
        pieces.push({ r, c, ch });
        c += 1;
      }
    }
  }
  return pieces;
}

export function MiniBoardSVG({ fen, size = 64 }: MiniBoardSVGProps) {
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
            fill={light ? "#CFD8E0" : "#6D8296"}
          />
        );
      })}
      {pieces.map((p, idx) => {
        const isWhite = p.ch === p.ch.toUpperCase();
        return (
          <text
            key={idx}
            x={p.c * 10 + 5}
            y={p.r * 10 + 8.3}
            textAnchor="middle"
            fontSize="8.8"
            fill={isWhite ? "#FFFFFF" : "#0F172A"}
            stroke={isWhite ? "#0F172A" : "none"}
            strokeWidth={isWhite ? "0.35" : "0"}
          >
            {PIECE_GLYPH[p.ch]}
          </text>
        );
      })}
    </svg>
  );
}
