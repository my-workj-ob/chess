"use client";

import React, { useId } from "react";
import type { MoveCategory } from "@/lib/types";

interface MoveBadgeIconProps {
  category: MoveCategory;
  size?: number;
  className?: string;
}

const BADGE_PALETTE: Record<
  MoveCategory,
  { top: string; bottom: string; rim: string; glow: string }
> = {
  brilliant: { top: "#22D3EE", bottom: "#0891B2", rim: "#A5F3FC", glow: "rgba(34,211,238,0.45)" },
  great: { top: "#38BDF8", bottom: "#0284C7", rim: "#BAE6FD", glow: "rgba(56,189,248,0.42)" },
  best: { top: "#4ADE80", bottom: "#16A34A", rim: "#BBF7D0", glow: "rgba(34,197,94,0.45)" },
  excellent: { top: "#34D399", bottom: "#059669", rim: "#A7F3D0", glow: "rgba(16,185,129,0.4)" },
  good: { top: "#84CC16", bottom: "#4D7C0F", rim: "#D9F99D", glow: "rgba(132,204,22,0.35)" },
  book: { top: "#D97706", bottom: "#92400E", rim: "#FDE68A", glow: "rgba(217,119,6,0.38)" },
  forced: { top: "#60A5FA", bottom: "#2563EB", rim: "#BFDBFE", glow: "rgba(59,130,246,0.4)" },
  inaccuracy: { top: "#FBBF24", bottom: "#D97706", rim: "#FEF3C7", glow: "rgba(245,158,11,0.42)" },
  mistake: { top: "#FB923C", bottom: "#EA580C", rim: "#FED7AA", glow: "rgba(249,115,22,0.45)" },
  blunder: { top: "#F87171", bottom: "#DC2626", rim: "#FECACA", glow: "rgba(239,68,68,0.5)" },
};

export function MoveBadgeIcon({ category, size = 24, className = "" }: MoveBadgeIconProps) {
  const uid = useId().replace(/:/g, "");
  const palette = BADGE_PALETTE[category];
  const gradId = `mb-bg-${uid}`;
  const glossId = `mb-gl-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ filter: `drop-shadow(0 2px 5px rgba(0,0,0,0.55)) drop-shadow(0 0 4px ${palette.glow})` }}
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="16" y1="2" x2="16" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.top} />
          <stop offset="100%" stopColor={palette.bottom} />
        </linearGradient>
        <linearGradient id={glossId} x1="16" y1="3" x2="16" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      <circle cx="16" cy="16" r="14.5" fill={`url(#${gradId})`} stroke="#FFFFFF" strokeWidth="1.6" />
      <circle cx="16" cy="16" r="13.1" stroke={palette.rim} strokeOpacity="0.45" strokeWidth="0.9" />
      <ellipse cx="16" cy="9.2" rx="9.5" ry="5.2" fill={`url(#${glossId})`} />

      {category === "best" && (
        <path
          d="M16 6.8L18.72 12.48L24.95 13.3L20.38 17.64L21.52 23.82L16 20.82L10.48 23.82L11.62 17.64L7.05 13.3L13.28 12.48L16 6.8Z"
          fill="#FFFFFF"
          stroke="#15803D"
          strokeWidth="0.55"
          strokeLinejoin="round"
        />
      )}

      {category === "brilliant" && (
        <g fill="#FFFFFF">
          <rect x="9.6" y="7.8" width="4.1" height="10.8" rx="2" />
          <circle cx="11.65" cy="22.6" r="2.25" />
          <rect x="18.3" y="7.8" width="4.1" height="10.8" rx="2" />
          <circle cx="20.35" cy="22.6" r="2.25" />
          <path d="M24.8 6.5L25.4 8.2L27.1 8.8L25.4 9.4L24.8 11.1L24.2 9.4L22.5 8.8L24.2 8.2L24.8 6.5Z" fill="#ECFEFF" />
        </g>
      )}

      {category === "great" && (
        <g fill="#FFFFFF">
          <rect x="13.7" y="7.4" width="4.6" height="11.4" rx="2.2" />
          <circle cx="16" cy="22.8" r="2.45" />
        </g>
      )}

      {(category === "excellent" || category === "good") && (
        <path
          d="M9.6 16.5L14 20.9L22.8 11.5"
          stroke="#FFFFFF"
          strokeWidth="3.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {category === "book" && (
        <g fill="#FFFFFF">
          <path d="M8.2 10.6C10.9 9.7 13.7 10.1 15.6 11.6V22.5C13.7 21.1 10.9 20.7 8.2 21.5V10.6Z" />
          <path d="M23.8 10.6C21.1 9.7 18.3 10.1 16.4 11.6V22.5C18.3 21.1 21.1 20.7 23.8 21.5V10.6Z" fillOpacity="0.9" />
        </g>
      )}

      {category === "forced" && (
        <path
          d="M9.2 16H22.4M22.4 16L17 10.6M22.4 16L17 21.4"
          stroke="#FFFFFF"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {category === "inaccuracy" && (
        <g fill="#1F2937">
          <path d="M8.2 12.6C8.2 10.1 10 8.5 12.6 8.5C15.1 8.5 16.8 10 16.8 12.1C16.8 13.8 15.8 14.8 14.4 15.6C13.6 16.1 13.2 16.6 13.2 17.5V18H10.7V17.2C10.7 15.5 11.4 14.6 12.7 13.9C13.7 13.3 14.1 12.9 14.1 12.1C14.1 11.3 13.5 10.7 12.5 10.7C11.4 10.7 10.8 11.4 10.8 12.6H8.2Z" />
          <circle cx="12" cy="22.1" r="1.7" />
          <rect x="19.5" y="8.7" width="3.3" height="9.6" rx="1.6" />
          <circle cx="21.15" cy="22.1" r="1.75" />
        </g>
      )}

      {category === "mistake" && (
        <g fill="#FFFFFF">
          <path d="M11.3 12.8C11.3 9.9 13.5 8 16.5 8C19.5 8 21.5 9.7 21.5 12.2C21.5 14.1 20.4 15.2 18.7 16.2C17.8 16.7 17.4 17.3 17.4 18.3V18.8H14.5V18C14.5 16.1 15.3 15.1 16.8 14.2C17.8 13.6 18.3 13.1 18.3 12.2C18.3 11.2 17.6 10.5 16.4 10.5C15.2 10.5 14.4 11.3 14.4 12.8H11.3Z" />
          <circle cx="15.9" cy="22.9" r="2.05" />
        </g>
      )}

      {category === "blunder" && (
        <g fill="#FFFFFF">
          <path d="M6.9 12.6C6.9 10.3 8.6 8.7 11.1 8.7C13.5 8.7 15.1 10.1 15.1 12.1C15.1 13.7 14.2 14.7 12.8 15.4C12.1 15.8 11.7 16.3 11.7 17.2V17.6H9.3V16.9C9.3 15.4 10 14.5 11.2 13.8C12.1 13.2 12.4 12.8 12.4 12.1C12.4 11.3 11.9 10.8 11 10.8C10 10.8 9.4 11.5 9.4 12.6H6.9Z" />
          <circle cx="10.5" cy="22" r="1.7" />
          <path d="M17.1 12.6C17.1 10.3 18.8 8.7 21.3 8.7C23.7 8.7 25.3 10.1 25.3 12.1C25.3 13.7 24.4 14.7 23 15.4C22.3 15.8 21.9 16.3 21.9 17.2V17.6H19.5V16.9C19.5 15.4 20.2 14.5 21.4 13.8C22.3 13.2 22.6 12.8 22.6 12.1C22.6 11.3 22.1 10.8 21.2 10.8C20.2 10.8 19.6 11.5 19.6 12.6H17.1Z" />
          <circle cx="20.7" cy="22" r="1.7" />
        </g>
      )}
    </svg>
  );
}
