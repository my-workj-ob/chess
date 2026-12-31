"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Chess, Color, PieceSymbol, Square } from "chess.js";
import { DICTIONARY } from "@/lib/i18n";
import type { Language, MoveCategory } from "@/lib/types";
import { ChessPieceSVG } from "./ChessPieceSVG";
import { MoveBadgeIcon } from "./MoveBadgeIcon";

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  opacity?: number;
}

export interface BoardMoveBadge {
  square: string;
  category: MoveCategory;
  symbol: string;
}

interface BoardViewportProps {
  chess: Chess;
  fen: string;
  lang: Language;
  flipped: boolean;
  lastMove?: { from: string; to: string } | null;
  moveBadge?: BoardMoveBadge | null;
  arrows: BoardArrow[];
  showArrows: boolean;
  interactive?: boolean;
  allowedColor?: Color | null;
  maxWidthClass?: string;
  onMove: (from: Square, to: Square, promotion?: "q" | "r" | "b" | "n") => boolean;
}

interface DragState {
  pointerId: number;
  pointerType: string;
  from: Square;
  piece: { color: Color; type: PieceSymbol };
  startX: number;
  startY: number;
  x: number;
  y: number;
  boardWidth: number;
  boardHeight: number;
  dragging: boolean;
  hoverSq: Square | null;
  wasAlreadySelected: boolean;
}

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"] as const;

function squareToPercent(sq: string, flipped: boolean): { x: number; y: number } {
  const fileIdx = FILES.indexOf(sq[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(sq[1] as (typeof RANKS)[number]);
  const col = flipped ? 7 - fileIdx : fileIdx;
  const row = flipped ? 7 - rankIdx : rankIdx;
  return { x: col * 12.5 + 6.25, y: row * 12.5 + 6.25 };
}

function pointToSquare(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  flipped: boolean
): Square | null {
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  const relX = clientX - rect.left;
  const relY = clientY - rect.top;
  if (relX < 0 || relY < 0 || relX >= rect.width || relY >= rect.height) {
    return null;
  }
  const visualCol = Math.min(7, Math.max(0, Math.floor((relX / rect.width) * 8)));
  const visualRow = Math.min(7, Math.max(0, Math.floor((relY / rect.height) * 8)));
  const fileIdx = flipped ? 7 - visualCol : visualCol;
  const rankIdx = flipped ? 7 - visualRow : visualRow;
  return `${FILES[fileIdx]}${RANKS[rankIdx]}` as Square;
}

export function BoardViewport({
  chess,
  fen,
  lang,
  flipped,
  lastMove,
  moveBadge,
  arrows,
  showArrows,
  interactive = true,
  allowedColor = null,
  maxWidthClass = "max-w-[580px] xl:max-w-[600px]",
  onMove,
}: BoardViewportProps) {
  const t = DICTIONARY[lang];
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{
    from: Square;
    to: Square;
    color: Color;
  } | null>(null);

  useEffect(() => {
    setSelectedSq(null);
    setDragState(null);
    setPendingPromo(null);
  }, [fen]);

  useEffect(() => {
    const el = boardRef.current;
    if (!el) {
      return;
    }
    const blockTouchScroll = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    el.addEventListener("touchmove", blockTouchScroll, { passive: false });
    return () => {
      el.removeEventListener("touchmove", blockTouchScroll);
    };
  }, []);

  useEffect(() => {
    if (!pendingPromo) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPendingPromo(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingPromo]);

  const boardMatrix = chess.board();
  const turn = chess.turn();
  const inCheck = chess.inCheck();
  const canInteractNow = interactive && (!allowedColor || allowedColor === turn);

  const kingInCheckSq = useMemo(() => {
    if (!inCheck) {
      return null;
    }
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const p = boardMatrix[r][c];
        if (p && p.type === "k" && p.color === turn) {
          return `${FILES[c]}${RANKS[r]}`;
        }
      }
    }
    return null;
  }, [boardMatrix, inCheck, turn]);

  const activeSourceSq = dragState?.from || selectedSq;

  const legalTargets = useMemo(() => {
    if (!activeSourceSq || !canInteractNow) {
      return new Map<string, boolean>();
    }
    const map = new Map<string, boolean>();
    const moves = chess.moves({ square: activeSourceSq, verbose: true });
    for (const mv of moves) {
      map.set(mv.to, Boolean(mv.captured));
    }
    return map;
  }, [chess, activeSourceSq, canInteractNow]);

  const tryExecuteMove = (from: Square, to: Square): boolean => {
    if (!canInteractNow) {
      return false;
    }
    const moves = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (moves.length === 0) {
      return false;
    }
    const isPromotion = moves.some((m) => Boolean(m.promotion));
    if (isPromotion) {
      setPendingPromo({ from, to, color: turn });
      setSelectedSq(null);
      return true;
    }
    const ok = onMove(from, to);
    if (ok) {
      setSelectedSq(null);
    }
    return ok;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pendingPromo || !canInteractNow) {
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) {
      return;
    }
    const boardEl = boardRef.current;
    if (!boardEl) {
      return;
    }
    const rect = boardEl.getBoundingClientRect();
    const sq = pointToSquare(e.clientX, e.clientY, rect, flipped);
    if (!sq) {
      return;
    }

    if (selectedSq && selectedSq !== sq && legalTargets.has(sq)) {
      e.preventDefault();
      tryExecuteMove(selectedSq, sq);
      return;
    }

    const piece = chess.get(sq);
    if (piece && piece.color === turn) {
      e.preventDefault();
      const wasAlreadySelected = selectedSq === sq;
      setSelectedSq(sq);
      try {
        boardEl.setPointerCapture(e.pointerId);
      } catch {}
      setDragState({
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        from: sq,
        piece: { color: piece.color, type: piece.type },
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        boardWidth: rect.width,
        boardHeight: rect.height,
        dragging: false,
        hoverSq: sq,
        wasAlreadySelected,
      });
      return;
    }

    setSelectedSq(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || dragState.pointerId !== e.pointerId) {
      return;
    }
    const boardEl = boardRef.current;
    if (!boardEl) {
      return;
    }
    e.preventDefault();
    const rect = boardEl.getBoundingClientRect();
    const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    const dragging = dragState.dragging || dist >= 5;
    const hoverSq = pointToSquare(e.clientX, e.clientY, rect, flipped);
    setDragState((prev) =>
      prev && prev.pointerId === e.pointerId
        ? {
            ...prev,
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            boardWidth: rect.width,
            boardHeight: rect.height,
            dragging,
            hoverSq,
          }
        : prev
    );
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!dragState || dragState.pointerId !== e.pointerId) {
      return;
    }
    const boardEl = boardRef.current;
    if (boardEl) {
      try {
        if (boardEl.hasPointerCapture(e.pointerId)) {
          boardEl.releasePointerCapture(e.pointerId);
        }
      } catch {}
    }

    const current = dragState;
    setDragState(null);

    if (cancelled) {
      return;
    }

    if (current.dragging) {
      const rect = boardEl?.getBoundingClientRect();
      const dropSq = rect ? pointToSquare(e.clientX, e.clientY, rect, flipped) : current.hoverSq;
      if (dropSq && dropSq !== current.from) {
        const moved = tryExecuteMove(current.from, dropSq);
        if (!moved) {
          setSelectedSq(null);
        }
      } else {
        setSelectedSq(current.from);
      }
      return;
    }

    if (current.wasAlreadySelected) {
      setSelectedSq(null);
    } else {
      setSelectedSq(current.from);
    }
  };

  const displayedRows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const displayedCols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const squareSizePx = dragState ? dragState.boardWidth / 8 : 0;

  return (
    <div
      ref={boardRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onContextMenu={(e) => e.preventDefault()}
      className={`board-surface relative aspect-square w-full ${maxWidthClass} rounded-md overflow-hidden border border-[#262E3D] select-none bg-[#12161E] touch-none`}
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayedRows.map((r, visualRow) =>
          displayedCols.map((c, visualCol) => {
            const sq = `${FILES[c]}${RANKS[r]}` as Square;
            const piece = boardMatrix[r][c];
            const isLight = (r + c) % 2 === 0;
            const isSelected = selectedSq === sq;
            const isLastFrom = lastMove?.from === sq;
            const isLastTo = lastMove?.to === sq;
            const isCheckSq = kingInCheckSq === sq;
            const isTarget = legalTargets.has(sq);
            const isCapture = legalTargets.get(sq) === true;
            const isDragOrigin = Boolean(dragState?.dragging && dragState.from === sq);
            const isHoverTarget = Boolean(dragState?.dragging && dragState.hoverSq === sq);
            const showBadgeHere = Boolean(moveBadge && moveBadge.square === sq);

            let bgClass = isLight ? "bg-[#CFD8E0]" : "bg-[#6D8296]";
            if (isLastFrom || isLastTo) {
              bgClass = isLight ? "bg-[#DCE3A6]" : "bg-[#A9B568]";
            }
            if (isSelected) {
              bgClass = isLight ? "bg-[#A8D5C2]" : "bg-[#5B9A82]";
            }
            if (isCheckSq) {
              bgClass = "bg-[#DC4C4C]";
            }

            return (
              <div
                key={sq}
                data-square={sq}
                className={`relative flex items-center justify-center transition-colors duration-75 ${
                  canInteractNow ? "cursor-pointer" : "cursor-default"
                } ${bgClass}`}
              >
                {visualCol === 0 && (
                  <span
                    className={`absolute top-[1px] left-[2px] font-mono text-[8.5px] sm:text-[10px] font-semibold leading-none pointer-events-none ${
                      isLight ? "text-[#3B4B5B]" : "text-[#E2E8F0]"
                    }`}
                  >
                    {RANKS[r]}
                  </span>
                )}
                {visualRow === 7 && (
                  <span
                    className={`absolute bottom-[1px] right-[2px] font-mono text-[8.5px] sm:text-[10px] font-semibold leading-none pointer-events-none ${
                      isLight ? "text-[#3B4B5B]" : "text-[#E2E8F0]"
                    }`}
                  >
                    {FILES[c]}
                  </span>
                )}

                {piece && (
                  <div
                    className={`w-[80%] h-[80%] sm:w-[85%] sm:h-[85%] z-10 pointer-events-none transition-opacity duration-75 ${
                      isDragOrigin ? "opacity-25" : "opacity-100"
                    }`}
                  >
                    <ChessPieceSVG color={piece.color} type={piece.type} />
                  </div>
                )}

                {isTarget && !isCapture && (
                  <span className="w-3 h-3 rounded-full bg-[#0F172A]/28 pointer-events-none z-20" />
                )}
                {isTarget && isCapture && (
                  <span className="absolute inset-1 rounded-full border-[3.5px] border-[#0F172A]/32 pointer-events-none z-20" />
                )}

                {isHoverTarget && (
                  <span className="absolute inset-0 border-2 border-[#10B981] bg-[#10B981]/15 pointer-events-none z-20" />
                )}

                {showBadgeHere && moveBadge && (
                  <div
                    key={`${moveBadge.square}-${moveBadge.category}`}
                    className="badge-pop absolute -top-[2px] -right-[2px] sm:top-0.5 sm:right-0.5 pointer-events-none z-30"
                  >
                    <MoveBadgeIcon
                      category={moveBadge.category}
                      size={22}
                      className="sm:w-[27px] sm:h-[27px]"
                    />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {dragState?.dragging && squareSizePx > 0 && (
        <div
          className="absolute top-0 left-0 pointer-events-none z-40 will-change-transform"
          style={{
            width: `${squareSizePx * 1.08}px`,
            height: `${squareSizePx * 1.08}px`,
            transform: `translate3d(${dragState.x - squareSizePx * 0.54}px, ${
              dragState.y -
              squareSizePx * 0.54 -
              (dragState.pointerType === "touch" ? squareSizePx * 0.42 : 0)
            }px, 0)`,
          }}
        >
          <ChessPieceSVG color={dragState.piece.color} type={dragState.piece.type} />
        </div>
      )}

      {showArrows && arrows.length > 0 && (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none z-20">
          <defs>
            {arrows.map((a, idx) => (
              <marker
                key={`arrow-head-${idx}`}
                id={`arrowhead-${idx}`}
                markerWidth="4"
                markerHeight="4"
                refX="2.5"
                refY="2"
                orient="auto"
              >
                <polygon points="0 0, 4 2, 0 4" fill={a.color} fillOpacity={a.opacity ?? 0.85} />
              </marker>
            ))}
          </defs>
          {arrows.map((a, idx) => {
            if (a.from.length !== 2 || a.to.length !== 2) {
              return null;
            }
            const p1 = squareToPercent(a.from, flipped);
            const p2 = squareToPercent(a.to, flipped);
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;
            const startX = p1.x + ux * 2.2;
            const startY = p1.y + uy * 2.2;
            const endX = p2.x - ux * 3.0;
            const endY = p2.y - uy * 3.0;

            return (
              <line
                key={`${a.from}-${a.to}-${idx}`}
                x1={startX}
                y1={startY}
                x2={endX}
                y2={endY}
                stroke={a.color}
                strokeOpacity={a.opacity ?? 0.85}
                strokeWidth={idx === 0 ? 1.85 : 1.35}
                strokeLinecap="round"
                markerEnd={`url(#arrowhead-${idx})`}
              />
            );
          })}
        </svg>
      )}

      {pendingPromo && (
        <div
          role="dialog"
          aria-modal="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-50 bg-[#0B0E13]/75 flex items-center justify-center p-4"
        >
          <div className="bg-[#141923] border border-[#2A3447] rounded-lg p-3 shadow-xl space-y-2.5">
            <div className="flex items-center justify-center gap-2">
              {(["q", "r", "b", "n"] as const).map((promoPiece) => (
                <button
                  key={promoPiece}
                  type="button"
                  onClick={() => {
                    onMove(pendingPromo.from, pendingPromo.to, promoPiece);
                    setPendingPromo(null);
                  }}
                  className="w-13 h-13 p-1.5 rounded-md bg-[#1C2331] hover:bg-[#273144] border border-[#2E394E] cursor-pointer transition-colors"
                >
                  <ChessPieceSVG color={pendingPromo.color} type={promoPiece} />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPendingPromo(null)}
              className="w-full h-8 rounded-md border border-[#2A3447] bg-[#0F131A] hover:bg-[#1A212E] text-xs text-[#94A3B8] cursor-pointer"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
