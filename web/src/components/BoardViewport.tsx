"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Chess, Color, PieceSymbol, Square } from "chess.js";
import { playChessSound, type ChessSoundKind } from "@/lib/chessSounds";
import { BOARD_THEMES, type Preferences } from "@/lib/preferences";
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
  preferences?: Pick<Preferences, "theme" | "coordinates" | "legalMoves" | "animations">;
  awaitMoveConfirmation?: boolean;
  maxWidthClass?: string;
  onMove: (from: Square, to: Square, promotion?: "q" | "r" | "b" | "n") => boolean;
}

interface PieceInfo {
  color: Color;
  type: PieceSymbol;
}

interface DragState {
  pointerId: number;
  from: Square;
  piece: PieceInfo;
  startX: number;
  startY: number;
  rect: DOMRect;
  centerX: number;
  centerY: number;
  dragging: boolean;
  hoverSq: Square | null;
  wasAlreadySelected: boolean;
}

interface GlidingPiece {
  id: string;
  from: Square;
  to: Square;
  piece: PieceInfo;
}

interface FadingCapture {
  id: string;
  square: Square;
  piece: PieceInfo;
}

interface MoveAnimation {
  seq: number;
  glides: GlidingPiece[];
  captures: FadingCapture[];
}

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"] as const;
const ANIMATION_MS = 175;
const MOVE_CONFIRMATION_MS = 700;

function squareToCoords(sq: string, flipped: boolean): { col: number; row: number } {
  const fileIdx = FILES.indexOf(sq[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(sq[1] as (typeof RANKS)[number]);
  return {
    col: flipped ? 7 - fileIdx : fileIdx,
    row: flipped ? 7 - rankIdx : rankIdx,
  };
}

function squareToPercent(sq: string, flipped: boolean): { x: number; y: number } {
  const { col, row } = squareToCoords(sq, flipped);
  return { x: col * 12.5 + 6.25, y: row * 12.5 + 6.25 };
}

function parseFenPlacement(fen: string): Map<Square, PieceInfo> {
  const map = new Map<Square, PieceInfo>();
  const placement = fen.split(" ")[0] || "";
  const rows = placement.split("/");
  if (rows.length !== 8) {
    return map;
  }
  for (let r = 0; r < 8; r += 1) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= "1" && ch <= "8") {
        c += Number(ch);
      } else if (c < 8) {
        const lower = ch.toLowerCase() as PieceSymbol;
        if (lower === "p" || lower === "n" || lower === "b" || lower === "r" || lower === "q" || lower === "k") {
          const color: Color = ch === ch.toUpperCase() ? "w" : "b";
          const sq = `${FILES[c]}${RANKS[r]}` as Square;
          map.set(sq, { color, type: lower });
        }
        c += 1;
      }
    }
  }
  return map;
}

function samePiece(a?: PieceInfo, b?: PieceInfo): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return a.color === b.color && a.type === b.type;
}

function diffBoardTransition(
  prevMap: Map<Square, PieceInfo>,
  nextMap: Map<Square, PieceInfo>,
  lastMove: { from: string; to: string } | null | undefined,
  seq: number
): {
  glides: GlidingPiece[];
  captures: FadingCapture[];
  isCastle: boolean;
  isPromotion: boolean;
} {
  const vacated: Array<{ sq: Square; piece: PieceInfo }> = [];
  const arrived: Array<{ sq: Square; piece: PieceInfo; prevPiece?: PieceInfo }> = [];

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const sq = `${FILES[c]}${RANKS[r]}` as Square;
      const before = prevMap.get(sq);
      const after = nextMap.get(sq);
      if (samePiece(before, after)) {
        continue;
      }
      if (before && !after) {
        vacated.push({ sq, piece: before });
      } else if (after) {
        if (before) {
          vacated.push({ sq, piece: before });
        }
        arrived.push({ sq, piece: after, prevPiece: before });
      }
    }
  }

  if (vacated.length === 0 || arrived.length === 0 || vacated.length > 3 || arrived.length > 3) {
    return { glides: [], captures: [], isCastle: false, isPromotion: false };
  }

  const glides: GlidingPiece[] = [];
  const captures: FadingCapture[] = [];
  const usedVacated = new Set<Square>();
  const usedArrived = new Set<Square>();
  let isPromotion = false;

  if (lastMove && lastMove.from.length === 2 && lastMove.to.length === 2) {
    const lmFrom = lastMove.from as Square;
    const lmTo = lastMove.to as Square;
    const vacItem = vacated.find((v) => v.sq === lmFrom);
    const arrItem = arrived.find((a) => a.sq === lmTo);
    if (vacItem && arrItem && vacItem.piece.color === arrItem.piece.color) {
      usedVacated.add(vacItem.sq);
      usedArrived.add(arrItem.sq);
      if (vacItem.piece.type === "p" && arrItem.piece.type !== "p") {
        isPromotion = true;
      }
      glides.push({
        id: `${seq}-${vacItem.sq}-${arrItem.sq}`,
        from: vacItem.sq,
        to: arrItem.sq,
        piece: arrItem.piece,
      });
      if (arrItem.prevPiece && arrItem.prevPiece.color !== arrItem.piece.color) {
        captures.push({
          id: `${seq}-cap-${arrItem.sq}`,
          square: arrItem.sq,
          piece: arrItem.prevPiece,
        });
      }
    }
  }

  for (const arr of arrived) {
    if (usedArrived.has(arr.sq)) {
      continue;
    }
    const exactVac = vacated.find(
      (v) => !usedVacated.has(v.sq) && v.piece.color === arr.piece.color && v.piece.type === arr.piece.type
    );
    const promoVac =
      exactVac ||
      vacated.find(
        (v) =>
          !usedVacated.has(v.sq) &&
          v.piece.color === arr.piece.color &&
          ((v.piece.type === "p" && arr.piece.type !== "p") || (v.piece.type !== "p" && arr.piece.type === "p"))
      );
    if (promoVac) {
      usedVacated.add(promoVac.sq);
      usedArrived.add(arr.sq);
      if (promoVac.piece.type === "p" && arr.piece.type !== "p") {
        isPromotion = true;
      }
      glides.push({
        id: `${seq}-${promoVac.sq}-${arr.sq}`,
        from: promoVac.sq,
        to: arr.sq,
        piece: arr.piece,
      });
      if (arr.prevPiece && arr.prevPiece.color !== arr.piece.color) {
        captures.push({
          id: `${seq}-cap-${arr.sq}`,
          square: arr.sq,
          piece: arr.prevPiece,
        });
      }
    }
  }

  for (const vac of vacated) {
    if (
      !usedVacated.has(vac.sq) &&
      !nextMap.has(vac.sq) &&
      !captures.some((c) => c.square === vac.sq) &&
      glides.length > 0 &&
      vac.piece.type === "p"
    ) {
      captures.push({
        id: `${seq}-ep-${vac.sq}`,
        square: vac.sq,
        piece: vac.piece,
      });
    }
  }

  const isCastle =
    glides.length === 2 &&
    glides.some((g) => g.piece.type === "k") &&
    glides.some((g) => g.piece.type === "r");

  return { glides, captures, isCastle, isPromotion };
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
  preferences,
  awaitMoveConfirmation = false,
  maxWidthClass = "max-w-[580px] xl:max-w-[600px]",
  onMove,
}: BoardViewportProps) {
  const t = DICTIONARY[lang];
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragPreviewRef = useRef<HTMLDivElement | null>(null);
  const dragTransformRef = useRef("");
  const [pendingPromo, setPendingPromo] = useState<{
    from: Square;
    to: Square;
    color: Color;
  } | null>(null);
  const [pendingDrop, setPendingDrop] = useState<{ from: Square; to: Square; piece: PieceInfo } | null>(null);
  const [moveAnim, setMoveAnim] = useState<MoveAnimation | null>(null);

  const prevFenRef = useRef<string>(fen);
  const prevBoardMapRef = useRef<Map<Square, PieceInfo>>(parseFenPlacement(fen));
  const animSeqRef = useRef<number>(0);
  const animTimerRef = useRef<number | null>(null);
  const justDraggedRef = useRef<{ from: Square; to: Square; at: number } | null>(null);

  useLayoutEffect(() => {
    const prevFen = prevFenRef.current;
    if (prevFen === fen) {
      return;
    }
    const prevMap = prevBoardMapRef.current;
    const nextMap = parseFenPlacement(fen);
    prevFenRef.current = fen;
    prevBoardMapRef.current = nextMap;

    setSelectedSq(null);
    dragRef.current = null;
    setDragState(null);
    setPendingPromo(null);
    setPendingDrop(null);

    const seq = animSeqRef.current + 1;
    animSeqRef.current = seq;

    if (animTimerRef.current !== null) {
      window.clearTimeout(animTimerRef.current);
      animTimerRef.current = null;
    }

    const dragged = justDraggedRef.current;
    justDraggedRef.current = null;
    const diff = diffBoardTransition(prevMap, nextMap, lastMove, seq);
    if (diff.glides.length === 0) {
      setMoveAnim(null);
      return;
    }

    const skipDraggedPiece =
      dragged && Date.now() - dragged.at < MOVE_CONFIRMATION_MS
        ? (g: GlidingPiece) => g.from === dragged.from && g.to === dragged.to
        : null;

    const visibleGlides = skipDraggedPiece ? diff.glides.filter((g) => !skipDraggedPiece(g)) : diff.glides;

    let soundKind: ChessSoundKind = "move";
    if (chess.isGameOver()) {
      soundKind = "gameEnd";
    } else if (chess.inCheck()) {
      soundKind = "check";
    } else if (diff.isCastle) {
      soundKind = "castle";
    } else if (diff.isPromotion) {
      soundKind = "promote";
    } else if (diff.captures.length > 0) {
      soundKind = "capture";
    }
    playChessSound(soundKind);

    if (preferences?.animations === false || (visibleGlides.length === 0 && diff.captures.length === 0)) {
      setMoveAnim(null);
      return;
    }

    setMoveAnim({
      seq,
      glides: visibleGlides,
      captures: diff.captures,
    });

    animTimerRef.current = window.setTimeout(() => {
      setMoveAnim((cur) => (cur && cur.seq === seq ? null : cur));
      animTimerRef.current = null;
    }, ANIMATION_MS + 25);
  }, [fen, lastMove, chess, preferences?.animations]);

  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
      }
    };
  }, []);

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

  useEffect(() => {
    if (!pendingDrop) return;
    const timer = window.setTimeout(() => setPendingDrop(null), MOVE_CONFIRMATION_MS);
    return () => window.clearTimeout(timer);
  }, [pendingDrop]);

  const boardMatrix = chess.board();
  const turn = chess.turn();
  const inCheck = chess.inCheck();
  const canInteractNow = interactive && !pendingDrop && (!allowedColor || allowedColor === turn);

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
  }, [chess, fen, activeSourceSq, canInteractNow]);

  const hiddenByGlide = useMemo(() => {
    const set = new Set<string>();
    if (moveAnim) {
      for (const g of moveAnim.glides) {
        set.add(g.to);
      }
    }
    return set;
  }, [moveAnim]);

  const tryExecuteMove = (from: Square, to: Square, viaDrag = false): boolean => {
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
    if (viaDrag) {
      justDraggedRef.current = { from, to, at: Date.now() };
    }
    const ok = onMove(from, to);
    if (ok) {
      setSelectedSq(null);
    } else if (viaDrag) {
      justDraggedRef.current = null;
    }
    return ok;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pendingPromo || !canInteractNow || dragRef.current) {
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
      tryExecuteMove(selectedSq, sq, false);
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
      const { col, row } = squareToCoords(sq, flipped);
      const drag = {
        pointerId: e.pointerId,
        from: sq,
        piece: { color: piece.color, type: piece.type },
        startX: e.clientX,
        startY: e.clientY,
        rect,
        centerX: (col + .5) * boardEl.clientWidth / 8,
        centerY: (row + .5) * boardEl.clientHeight / 8,
        dragging: false,
        hoverSq: sq,
        wasAlreadySelected,
      };
      dragRef.current = drag;
      setDragState(drag);
      return;
    }

    setSelectedSq(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.dragging && Math.hypot(dx, dy) < 5) {
      return;
    }

    const transform = `translate3d(${drag.centerX + dx}px, ${drag.centerY + dy}px, 0) translate(-50%, -50%)`;
    dragTransformRef.current = transform;
    if (dragPreviewRef.current) {
      dragPreviewRef.current.style.transform = transform;
    }

    const hoverSq = pointToSquare(e.clientX, e.clientY, drag.rect, flipped);
    if (!drag.dragging || hoverSq !== drag.hoverSq) {
      const next = { ...drag, dragging: true, hoverSq };
      dragRef.current = next;
      setDragState(next);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== e.pointerId) {
      return;
    }
    dragRef.current = null;
    setDragState(null);

    const boardEl = boardRef.current;
    if (boardEl) {
      try {
        if (boardEl.hasPointerCapture(e.pointerId)) {
          boardEl.releasePointerCapture(e.pointerId);
        }
      } catch {}
    }

    if (cancelled) {
      return;
    }

    if (current.dragging) {
      const rect = boardEl?.getBoundingClientRect();
      const dropSq = rect ? pointToSquare(e.clientX, e.clientY, rect, flipped) : current.hoverSq;
      if (dropSq && dropSq !== current.from) {
        const moved = tryExecuteMove(current.from, dropSq, true);
        const needsPromotion = current.piece.type === "p" && (dropSq[1] === "1" || dropSq[1] === "8");
        if (moved && awaitMoveConfirmation && !needsPromotion) {
          setPendingDrop({ from: current.from, to: dropSq, piece: current.piece });
        } else if (!moved) {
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

  return (
    <div
      ref={boardRef}
      style={preferences ? {
        "--board-light": BOARD_THEMES[preferences.theme][0],
        "--board-dark": BOARD_THEMES[preferences.theme][1],
      } as React.CSSProperties : undefined}
      data-animations={preferences?.animations}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onLostPointerCapture={(e) => finishPointer(e, true)}
      onContextMenu={(e) => e.preventDefault()}
      className={`board-surface relative aspect-square w-full ${maxWidthClass} rounded-md overflow-hidden border border-[#262E3D] select-none bg-[#12161E] touch-none shadow-[0_8px_28px_rgba(0,0,0,0.45)]`}
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayedRows.map((r, visualRow) =>
          displayedCols.map((c, visualCol) => {
            const sq = `${FILES[c]}${RANKS[r]}` as Square;
            const piece = pendingDrop?.to === sq ? pendingDrop.piece : boardMatrix[r][c];
            const isLight = (r + c) % 2 === 0;
            const isSelected = selectedSq === sq;
            const isLastFrom = lastMove?.from === sq;
            const isLastTo = lastMove?.to === sq;
            const isCheckSq = kingInCheckSq === sq;
            const isTarget = preferences?.legalMoves !== false && legalTargets.has(sq);
            const isCapture = legalTargets.get(sq) === true;
            const isDragOrigin = Boolean(dragState?.dragging && dragState.from === sq);
            const isHoverTarget = Boolean(dragState?.dragging && dragState.hoverSq === sq);
            const isHiddenByGlide = hiddenByGlide.has(sq);
            const showBadgeHere = Boolean(moveBadge && moveBadge.square === sq);

            let bgClass = isLight ? "bg-[var(--board-light,#CFD8E0)]" : "bg-[var(--board-dark,#6D8296)]";
            if (isLastFrom || isLastTo) {
              bgClass = isLight ? "bg-[#DCE3A6]" : "bg-[#A9B568]";
            }
            if (isSelected) {
              bgClass = isLight ? "bg-[#A8D5C2]" : "bg-[#5B9A82]";
            }

            return (
              <div
                key={sq}
                data-square={sq}
                className={`relative flex items-center justify-center transition-colors duration-100 ${
                  canInteractNow ? "cursor-pointer" : "cursor-default"
                } ${bgClass}`}
              >
                {isCheckSq && (
                  <span className="check-square-glow absolute inset-0 pointer-events-none z-0" />
                )}

                {preferences?.coordinates !== false && visualCol === 0 && (
                  <span
                    className={`absolute top-[1px] left-[2px] font-mono text-[8.5px] sm:text-[10px] font-semibold leading-none pointer-events-none z-10 ${
                      isCheckSq
                        ? "text-white"
                        : isLight
                          ? "text-[#3B4B5B]"
                          : "text-[#E2E8F0]"
                    }`}
                  >
                    {RANKS[r]}
                  </span>
                )}
                {preferences?.coordinates !== false && visualRow === 7 && (
                  <span
                    className={`absolute bottom-[1px] right-[2px] font-mono text-[8.5px] sm:text-[10px] font-semibold leading-none pointer-events-none z-10 ${
                      isCheckSq
                        ? "text-white"
                        : isLight
                          ? "text-[#3B4B5B]"
                          : "text-[#E2E8F0]"
                    }`}
                  >
                    {FILES[c]}
                  </span>
                )}

                {piece && pendingDrop?.from !== sq && (
                  <div
                    className={`piece-shadow w-[82%] h-[82%] sm:w-[86%] sm:h-[86%] z-10 pointer-events-none ${
                      isHiddenByGlide || isDragOrigin ? "invisible" : ""
                    }`}
                  >
                    <ChessPieceSVG color={piece.color} type={piece.type} />
                  </div>
                )}

                {isTarget && !isCapture && (
                  <span
                    className={`legal-dot-in w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full pointer-events-none z-20 transition-transform duration-100 ${
                      isHoverTarget
                        ? "bg-[#10B981]/65 scale-125"
                        : "bg-[#0F172A]/28"
                    }`}
                  />
                )}
                {isTarget && isCapture && (
                  <span
                    className={`legal-dot-in absolute inset-1 rounded-full border-[3.5px] pointer-events-none z-20 transition-colors duration-100 ${
                      isHoverTarget ? "border-[#10B981]/80" : "border-[#0F172A]/32"
                    }`}
                  />
                )}

                {isHoverTarget && (
                  <span className="absolute inset-0 border-2 border-[#10B981] bg-[#10B981]/14 pointer-events-none z-20" />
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

      {moveAnim && (
        <div className="absolute inset-0 pointer-events-none z-25">
          {moveAnim.captures.map((cap) => {
            const pos = squareToCoords(cap.square, flipped);
            return (
              <div
                key={cap.id}
                className="absolute flex items-center justify-center"
                style={{
                  left: `${pos.col * 12.5}%`,
                  top: `${pos.row * 12.5}%`,
                  width: "12.5%",
                  height: "12.5%",
                }}
              >
                <div className="capture-fade piece-shadow w-[82%] h-[82%] sm:w-[86%] sm:h-[86%]">
                  <ChessPieceSVG color={cap.piece.color} type={cap.piece.type} />
                </div>
              </div>
            );
          })}

          {moveAnim.glides.map((glide) => {
            const fromPos = squareToCoords(glide.from, flipped);
            const toPos = squareToCoords(glide.to, flipped);
            const fromX = `${(fromPos.col - toPos.col) * 100}%`;
            const fromY = `${(fromPos.row - toPos.row) * 100}%`;
            return (
              <div
                key={glide.id}
                className="piece-glide absolute flex items-center justify-center"
                style={
                  {
                    left: `${toPos.col * 12.5}%`,
                    top: `${toPos.row * 12.5}%`,
                    width: "12.5%",
                    height: "12.5%",
                    "--from-x": fromX,
                    "--from-y": fromY,
                  } as React.CSSProperties
                }
              >
                <div className="piece-shadow w-[82%] h-[82%] sm:w-[86%] sm:h-[86%]">
                  <ChessPieceSVG color={glide.piece.color} type={glide.piece.type} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {dragState?.dragging && (
        <div
          ref={(element) => {
            dragPreviewRef.current = element;
            if (element) element.style.transform = dragTransformRef.current;
          }}
          className="piece-shadow absolute top-0 left-0 w-[10.25%] h-[10.25%] sm:w-[10.75%] sm:h-[10.75%] pointer-events-none z-40 will-change-transform"
        >
          <ChessPieceSVG color={dragState.piece.color} type={dragState.piece.type} />
        </div>
      )}

      {showArrows && arrows.length > 0 && (
        <svg viewBox="0 0 100 100" className="arrow-reveal absolute inset-0 w-full h-full pointer-events-none z-20">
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
          className="absolute inset-0 z-50 bg-[#0B0E13]/75 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="badge-pop bg-[#141923] border border-[#2A3447] rounded-xl p-3.5 shadow-2xl space-y-2.5">
            <div className="flex items-center justify-center gap-2">
              {(["q", "r", "b", "n"] as const).map((promoPiece) => (
                <button
                  key={promoPiece}
                  type="button"
                  onClick={() => {
                    onMove(pendingPromo.from, pendingPromo.to, promoPiece);
                    setPendingPromo(null);
                  }}
                  className="w-14 h-14 p-1.5 rounded-lg bg-[#1C2331] hover:bg-[#273144] hover:scale-105 active:scale-95 border border-[#2E394E] cursor-pointer transition-all"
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
