import { memo, useId } from "react";
import type { PieceSymbol } from "chess.js";

interface PieceProps {
  color: "w" | "b";
  type: PieceSymbol;
  className?: string;
  x?: number;
  y?: number;
  size?: number;
}

const SHAPES: Record<PieceSymbol, { body: string; details: string; eye?: boolean }> = {
  p: {
    body: "M24 8a6 6 0 0 1 4.2 10.3l-.7.6 3.6 2.3v3.3h-2.5c.7 3.2 3 5.6 5.8 8.1V36H13.6v-3.4c2.8-2.5 5.1-4.9 5.8-8.1h-2.5v-3.3l3.6-2.3-.7-.6A6 6 0 0 1 24 8Z",
    details: "M20 24.5h8M18 33.5h12",
  },
  n: {
    body: "M13 36v-3.5l4-3c3.4-2.5 5.7-5.9 6-10.1l-6.1 5.1-4.3 1.1-4.8-4.2 7.3-12 4.4-2.7 1.6-4.1 5.6 4.6c7.8.7 12.9 7.1 12.4 15.7-.2 4.7-2.3 8.3-4 13.1Z",
    details: "M27 11c6.2 1.8 8.7 6.7 8 12.5-.5 3-1.7 5.8-3 8M13 20l1.6 1.4",
    eye: true,
  },
  b: {
    body: "M24 3.5a2.6 2.6 0 0 1 1.8 4.5l-.4.4 5.6 5.5c6 6 4.9 11.9-1 14.8l.8 3.1 3.9 1.8V36H13.3v-2.4l3.9-1.8.8-3.1c-5.9-2.9-7-8.8-1-14.8l5.6-5.5-.4-.4A2.6 2.6 0 0 1 24 3.5Z",
    details: "m28.7 14.5-7 8.6M18 28.8h12M17.2 32h13.6",
  },
  r: {
    body: "M10 8h7v5h4.5V8h5v5H31V8h7v11l-5.5 4.5 1 7.3 3.2 3V36H11.3v-2.2l3.2-3 1-7.3L10 19Z",
    details: "M11 19h26M16 23.5h16M16 31h16",
  },
  q: {
    body: "M11 23 7 13a2.5 2.5 0 1 1 3.3-2.3l6.2 7L16 9.8a2.5 2.5 0 1 1 3.6-1.9l4.4 9.3 4.4-9.3A2.5 2.5 0 1 1 32 9.8l-.5 7.9 6.2-7A2.5 2.5 0 1 1 41 13l-4 10-3.4 6.4 1 3 2.1 1.6v2H11.3v-2l2.1-1.6 1-3Z",
    details: "M12 23q12-4 24 0M15 29.5h18M14 33h20",
  },
  k: {
    body: "M21.5 3.5h5V7H30v4.5h-3.5v3.8a9 9 0 0 1 9.7-2.5c7.3 2.7 6.6 10.4 1.5 14.2l-3.6 2.5.5 2.8 2.1 1.7v2H11.3v-2l2.1-1.7.5-2.8L10.3 27c-5.1-3.8-5.8-11.5 1.5-14.2a9 9 0 0 1 9.7 2.5v-3.8H18V7h3.5Z",
    details: "M24 16v9M14 29.5q10-3.4 20 0M14 33q10-2.5 20 0",
  },
};

export const ChessPieceSVG = memo(function ChessPieceSVG({ color, type, className, x, y, size }: PieceProps) {
  const shadeId = useId();
  const isWhite = color === "w";
  const { body, details, eye } = SHAPES[type];

  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className ?? (size === undefined ? "w-full h-full" : undefined)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={shadeId} x1="0" x2="1" y1="0" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor={isWhite ? "#FFF9E9" : "#45496B"} />
          <stop offset="1" stopColor={isWhite ? "#DCD0BA" : "#141726"} />
        </linearGradient>
      </defs>
      <g stroke={isWhite ? "#29243D" : "#E7DDF4"} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d={body} fill={`url(#${shadeId})`} />
        <path d="M12.8 36h22.4l3.1 3.4v3.5H9.7v-3.5Z" fill={`url(#${shadeId})`} />
      </g>
      <g fill="none" stroke={isWhite ? "#76664F" : "#A7ACCF"} strokeWidth="1.4" strokeLinecap="round">
        <path d={details} />
        <path d="M13 39.5h22" />
      </g>
      {eye && <circle cx="18.3" cy="13.4" r="1.55" fill={isWhite ? "#29243D" : "#F1E8F9"} />}
    </svg>
  );
});
