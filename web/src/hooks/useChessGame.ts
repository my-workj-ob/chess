"use client";

import { useCallback, useMemo, useState } from "react";
import { Chess, type Square } from "chess.js";
import {
  addOrFollowMove,
  computeGameFingerprint,
  countTotalVariations,
  createEmptyTree,
  DEFAULT_START_FEN,
  deleteVariationBranch,
  exportTreeToPGN,
  getMainlineNodes,
  getPathToNode,
  importPGNToTree,
  isNodeOnMainline,
  normalizeTreeData,
  promoteVariationToMainline,
  setNodeComment as updateTreeNodeComment,
  type MoveTreeData,
  type MoveTreeNode,
} from "@/lib/moveTree";
import type { MoveNode } from "@/lib/types";

function toMoveNode(node: MoveTreeNode, parentFen: string): MoveNode {
  return {
    ply: node.ply,
    moveNum: node.moveNum,
    side: node.side,
    san: node.san,
    uci: node.uci,
    from: node.from,
    to: node.to,
    beforeFen: parentFen,
    afterFen: node.fen,
  };
}

export function useChessGame() {
  const [tree, setTree] = useState<MoveTreeData>(() => createEmptyTree(DEFAULT_START_FEN));
  const [activeNodeId, setActiveNodeId] = useState<string>("root");
  const [headers, setHeaders] = useState<Record<string, string>>({});
  const [gameKey, setGameKey] = useState<string>("game-0");
  const [revision, setRevision] = useState<number>(0);

  const mainlineTreeNodes = useMemo(() => getMainlineNodes(tree), [tree]);

  const moves = useMemo<MoveNode[]>(() => {
    return mainlineTreeNodes.map((node, idx) => {
      const parentFen = idx === 0 ? tree.startFen : mainlineTreeNodes[idx - 1].fen;
      return toMoveNode(node, parentFen);
    });
  }, [mainlineTreeNodes, tree.startFen]);

  const activeNode = tree.nodes[activeNodeId] || tree.nodes[tree.rootId];
  const activePath = useMemo(() => getPathToNode(tree, activeNode.id), [tree, activeNode.id]);
  const onMainline = useMemo(() => isNodeOnMainline(tree, activeNode.id), [tree, activeNode.id]);
  const inVariation = !onMainline;

  const currentPly = useMemo(() => {
    if (onMainline) {
      return activeNode.ply;
    }
    let lastMainPly = 0;
    for (const n of activePath) {
      if (isNodeOnMainline(tree, n.id)) {
        lastMainPly = n.ply;
      } else {
        break;
      }
    }
    return lastMainPly;
  }, [onMainline, activeNode.ply, activePath, tree]);

  const variationMoves = useMemo<MoveNode[]>(() => {
    if (onMainline) {
      return [];
    }
    const result: MoveNode[] = [];
    for (let i = 0; i < activePath.length; i += 1) {
      const node = activePath[i];
      if (!isNodeOnMainline(tree, node.id)) {
        const parentFen = i === 0 ? tree.startFen : activePath[i - 1].fen;
        result.push(toMoveNode(node, parentFen));
      }
    }
    return result;
  }, [onMainline, activePath, tree]);

  const currentFen = activeNode.fen;

  const currentMoveNode = useMemo<MoveNode | null>(() => {
    if (activePath.length === 0) {
      return null;
    }
    const last = activePath[activePath.length - 1];
    const parentFen = activePath.length === 1 ? tree.startFen : activePath[activePath.length - 2].fen;
    return toMoveNode(last, parentFen);
  }, [activePath, tree.startFen]);

  const movesUciPrefix = useMemo(() => activePath.map((n) => n.uci), [activePath]);

  const chessInstance = useMemo(() => {
    const instance = new Chess();
    try {
      instance.load(currentFen);
    } catch {
      instance.reset();
    }
    return instance;
  }, [currentFen]);

  const variationCount = useMemo(() => countTotalVariations(tree), [tree]);

  const siblingVariations = useMemo<MoveTreeNode[]>(() => {
    const parentId = activeNode.parentId;
    if (!parentId) {
      return [];
    }
    const parent = tree.nodes[parentId];
    if (!parent || parent.children.length <= 1) {
      return [];
    }
    return parent.children
      .map((id) => tree.nodes[id])
      .filter((n): n is MoveTreeNode => Boolean(n));
  }, [activeNode.parentId, tree.nodes]);

  const childVariations = useMemo<MoveTreeNode[]>(() => {
    return activeNode.children
      .map((id) => tree.nodes[id])
      .filter((n): n is MoveTreeNode => Boolean(n));
  }, [activeNode.children, tree.nodes]);

  const makeMove = useCallback(
    (from: Square, to: Square, promotion: "q" | "r" | "b" | "n" = "q"): boolean => {
      const result = addOrFollowMove(tree, activeNode.id, from, to, promotion);
      if (!result) {
        return false;
      }
      const changedTree = result.tree !== tree;
      setTree(result.tree);
      setActiveNodeId(result.nodeId);
      if (changedTree) {
        setRevision((r) => r + 1);
      }
      return true;
    },
    [tree, activeNode.id]
  );

  const playUciMove = useCallback(
    (uci: string): boolean => {
      const clean = uci.trim().toLowerCase();
      if (clean.length < 4) {
        return false;
      }
      const from = clean.slice(0, 2) as Square;
      const to = clean.slice(2, 4) as Square;
      const promoChar = clean[4];
      const promo: "q" | "r" | "b" | "n" =
        promoChar === "r" || promoChar === "b" || promoChar === "n" ? promoChar : "q";
      return makeMove(from, to, promo);
    },
    [makeMove]
  );

  const playUciSequence = useCallback(
    (uciMoves: string[]): number => {
      if (uciMoves.length === 0) {
        return 0;
      }
      let nextTree = tree;
      let curId = activeNode.id;
      let applied = 0;
      for (const raw of uciMoves) {
        const clean = raw.trim().toLowerCase();
        if (clean.length < 4) {
          break;
        }
        const from = clean.slice(0, 2) as Square;
        const to = clean.slice(2, 4) as Square;
        const promoChar = clean[4];
        const promo: "q" | "r" | "b" | "n" =
          promoChar === "r" || promoChar === "b" || promoChar === "n" ? promoChar : "q";
        const res = addOrFollowMove(nextTree, curId, from, to, promo);
        if (!res) {
          break;
        }
        nextTree = res.tree;
        curId = res.nodeId;
        applied += 1;
      }
      if (applied > 0) {
        setTree(nextTree);
        setActiveNodeId(curId);
        if (nextTree !== tree) {
          setRevision((r) => r + 1);
        }
      }
      return applied;
    },
    [tree, activeNode.id]
  );

  const previewAlternativeAtPreviousPly = useCallback(
    (uci: string): boolean => {
      const parentId = activeNode.parentId;
      if (!parentId) {
        return false;
      }
      const clean = uci.trim().toLowerCase();
      if (clean.length < 4) {
        return false;
      }
      const from = clean.slice(0, 2) as Square;
      const to = clean.slice(2, 4) as Square;
      const promoChar = clean[4];
      const promo: "q" | "r" | "b" | "n" =
        promoChar === "r" || promoChar === "b" || promoChar === "n" ? promoChar : "q";
      const res = addOrFollowMove(tree, parentId, from, to, promo);
      if (!res) {
        return false;
      }
      setTree(res.tree);
      setActiveNodeId(res.nodeId);
      if (res.tree !== tree) {
        setRevision((r) => r + 1);
      }
      return true;
    },
    [tree, activeNode.parentId]
  );

  const selectNode = useCallback(
    (nodeId: string) => {
      if (tree.nodes[nodeId]) {
        setActiveNodeId(nodeId);
      }
    },
    [tree.nodes]
  );

  const goToPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(ply, mainlineTreeNodes.length));
      if (clamped === 0) {
        setActiveNodeId(tree.rootId);
        return;
      }
      setActiveNodeId(mainlineTreeNodes[clamped - 1].id);
    },
    [mainlineTreeNodes, tree.rootId]
  );

  const stepBack = useCallback(() => {
    if (activeNode.parentId && tree.nodes[activeNode.parentId]) {
      setActiveNodeId(activeNode.parentId);
    }
  }, [activeNode.parentId, tree.nodes]);

  const stepForward = useCallback(() => {
    if (activeNode.children.length > 0 && tree.nodes[activeNode.children[0]]) {
      setActiveNodeId(activeNode.children[0]);
    }
  }, [activeNode.children, tree.nodes]);

  const returnToMainline = useCallback(() => {
    const targetPly = Math.min(mainlineTreeNodes.length, currentPly + 1);
    if (targetPly <= 0) {
      setActiveNodeId(tree.rootId);
    } else {
      setActiveNodeId(mainlineTreeNodes[targetPly - 1].id);
    }
  }, [mainlineTreeNodes, currentPly, tree.rootId]);

  const promoteCurrentVariation = useCallback(
    (nodeId?: string) => {
      const target = nodeId || activeNode.id;
      const updated = promoteVariationToMainline(tree, target);
      if (updated !== tree) {
        setTree(updated);
        setRevision((r) => r + 1);
      }
    },
    [tree, activeNode.id]
  );

  const deleteCurrentVariation = useCallback(
    (nodeId?: string) => {
      const target = nodeId || activeNode.id;
      const res = deleteVariationBranch(tree, target);
      if (res.tree !== tree) {
        setTree(res.tree);
        setActiveNodeId(res.fallbackNodeId);
        setRevision((r) => r + 1);
      }
    },
    [tree, activeNode.id]
  );

  const setMoveComment = useCallback(
    (comment: string, nodeId?: string) => {
      const target = nodeId || activeNode.id;
      const updated = updateTreeNodeComment(tree, target, comment);
      setTree(updated);
      setRevision((r) => r + 1);
    },
    [tree, activeNode.id]
  );

  const loadFen = useCallback((fen: string): { ok: boolean; error?: string } => {
    const cleaned = fen.trim();
    const validator = new Chess();
    try {
      validator.load(cleaned);
    } catch {
      return { ok: false, error: "invalidFen" };
    }
    setTree(createEmptyTree(validator.fen()));
    setActiveNodeId("root");
    setHeaders({});
    setGameKey(`fen-${Date.now()}`);
    setRevision((r) => r + 1);
    return { ok: true };
  }, []);

  const loadPgn = useCallback(
    (pgn: string, startAtBeginning = false): { ok: boolean; error?: string } => {
      const parsed = importPGNToTree(pgn);
      if (!parsed.ok || !parsed.tree) {
        return { ok: false, error: parsed.error || "invalidPgn" };
      }
      const ml = getMainlineNodes(parsed.tree);
      setTree(parsed.tree);
      setActiveNodeId(startAtBeginning || ml.length === 0 ? parsed.tree.rootId : ml[ml.length - 1].id);
      setHeaders(parsed.headers || {});
      setGameKey(`pgn-${Date.now()}`);
      setRevision((r) => r + 1);
      return { ok: true };
    },
    []
  );

  const loadSavedTree = useCallback(
    (savedTree: MoveTreeData, lastNodeId: string, savedHeaders: Record<string, string>, key: string) => {
      const normalized = normalizeTreeData(savedTree);
      setTree(normalized);
      setActiveNodeId(normalized.nodes[lastNodeId] ? lastNodeId : normalized.rootId);
      setHeaders(savedHeaders);
      setGameKey(key);
    },
    []
  );

  const resetBoard = useCallback(() => {
    setTree(createEmptyTree(DEFAULT_START_FEN));
    setActiveNodeId("root");
    setHeaders({});
    setGameKey(`game-${Date.now()}`);
    setRevision(0);
  }, []);

  const exportPgn = useCallback(() => {
    return exportTreeToPGN(tree, headers);
  }, [tree, headers]);

  const computeFingerprint = useCallback(
    (source: string) => computeGameFingerprint(tree, headers, source),
    [tree, headers]
  );

  return {
    tree,
    activeNodeId: activeNode.id,
    activeNode,
    activeComment: activeNode.comment || "",
    siblingVariations,
    childVariations,
    variationCount,
    revision,
    startFen: tree.startFen,
    moves,
    currentPly,
    currentFen,
    currentMoveNode,
    movesUciPrefix,
    inVariation,
    variationMoves,
    headers,
    gameKey,
    chessInstance,
    makeMove,
    playUciMove,
    playUciSequence,
    previewAlternativeAtPreviousPly,
    selectNode,
    goToPly,
    stepBack,
    stepForward,
    returnToMainline,
    promoteCurrentVariation,
    deleteCurrentVariation,
    setMoveComment,
    loadFen,
    loadPgn,
    loadSavedTree,
    resetBoard,
    exportPgn,
    computeFingerprint,
  };
}
