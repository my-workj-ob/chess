import { Chess, type Square } from "chess.js";

export const DEFAULT_START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export interface NodeArrow {
  from: string;
  to: string;
  color: string;
}

export interface MoveTreeNode {
  id: string;
  parentId: string | null;
  children: string[];
  ply: number;
  moveNum: number;
  side: "w" | "b";
  san: string;
  uci: string;
  from: string;
  to: string;
  fen: string;
  comment?: string;
  arrows?: NodeArrow[];
  highlights?: string[];
}

export interface MoveTreeData {
  startFen: string;
  rootId: string;
  nodes: Record<string, MoveTreeNode>;
}

function parseFenMeta(fen: string): { fullMove: number; turn: "w" | "b" } {
  const parts = fen.trim().split(/\s+/);
  const turn = parts[1] === "b" ? "b" : "w";
  const parsed = Number.parseInt(parts[5] || "1", 10);
  return { fullMove: Number.isFinite(parsed) && parsed > 0 ? parsed : 1, turn };
}

function generateNodeId(parentId: string, uci: string, existing: Record<string, MoveTreeNode>): string {
  const base = `${parentId === "root" ? "m" : parentId}_${uci}`;
  if (!existing[base]) {
    return base;
  }
  let idx = 2;
  while (existing[`${base}_${idx}`]) {
    idx += 1;
  }
  return `${base}_${idx}`;
}

export function createEmptyTree(startFen = DEFAULT_START_FEN): MoveTreeData {
  const cleanFen = startFen.trim() || DEFAULT_START_FEN;
  const meta = parseFenMeta(cleanFen);
  return {
    startFen: cleanFen,
    rootId: "root",
    nodes: {
      root: {
        id: "root",
        parentId: null,
        children: [],
        ply: 0,
        moveNum: meta.fullMove,
        side: meta.turn === "w" ? "b" : "w",
        san: "",
        uci: "",
        from: "",
        to: "",
        fen: cleanFen,
      },
    },
  };
}

export function normalizeTreeData(raw: unknown): MoveTreeData {
  if (!raw || typeof raw !== "object") {
    return createEmptyTree();
  }
  const candidate = raw as Partial<MoveTreeData>;
  if (!candidate.nodes || typeof candidate.nodes !== "object" || !candidate.nodes.root) {
    return createEmptyTree(typeof candidate.startFen === "string" ? candidate.startFen : DEFAULT_START_FEN);
  }
  return {
    startFen: candidate.startFen || candidate.nodes.root.fen || DEFAULT_START_FEN,
    rootId: candidate.rootId || "root",
    nodes: candidate.nodes,
  };
}

export function addOrFollowMove(
  tree: MoveTreeData,
  parentId: string,
  from: Square,
  to: Square,
  promotion: "q" | "r" | "b" | "n" = "q"
): { tree: MoveTreeData; nodeId: string } | null {
  const parent = tree.nodes[parentId];
  if (!parent) {
    return null;
  }
  const board = new Chess();
  try {
    board.load(parent.fen);
  } catch {
    return null;
  }
  let moveRes;
  try {
    moveRes = board.move({ from, to, promotion });
  } catch {
    return null;
  }
  if (!moveRes) {
    return null;
  }
  const uci = `${moveRes.from}${moveRes.to}${moveRes.promotion || ""}`;

  for (const childId of parent.children) {
    const child = tree.nodes[childId];
    if (child && child.uci === uci) {
      return { tree, nodeId: childId };
    }
  }

  const nextPly = parent.ply + 1;
  const moveNum =
    parent.id === tree.rootId
      ? parseFenMeta(tree.startFen).fullMove
      : parent.side === "b"
        ? parent.moveNum + 1
        : parent.moveNum;

  const newId = generateNodeId(parentId, uci, tree.nodes);
  const newNode: MoveTreeNode = {
    id: newId,
    parentId,
    children: [],
    ply: nextPly,
    moveNum,
    side: moveRes.color,
    san: moveRes.san,
    uci,
    from: moveRes.from,
    to: moveRes.to,
    fen: board.fen(),
  };

  return {
    tree: {
      ...tree,
      nodes: {
        ...tree.nodes,
        [parentId]: {
          ...parent,
          children: [...parent.children, newId],
        },
        [newId]: newNode,
      },
    },
    nodeId: newId,
  };
}

export function promoteVariationToMainline(tree: MoveTreeData, nodeId: string): MoveTreeData {
  if (!tree.nodes[nodeId] || nodeId === tree.rootId) {
    return tree;
  }
  const nextNodes = { ...tree.nodes };
  let curId: string | null = nodeId;
  while (curId && curId !== tree.rootId) {
    const cur: MoveTreeNode | undefined = nextNodes[curId];
    if (!cur || !cur.parentId) {
      break;
    }
    const parent: MoveTreeNode | undefined = nextNodes[cur.parentId];
    if (!parent) {
      break;
    }
    const idx = parent.children.indexOf(curId);
    if (idx > 0) {
      const reordered = [curId, ...parent.children.filter((id) => id !== curId)];
      nextNodes[cur.parentId] = { ...parent, children: reordered };
    }
    curId = cur.parentId;
  }
  return { ...tree, nodes: nextNodes };
}

export function deleteVariationBranch(
  tree: MoveTreeData,
  nodeId: string
): { tree: MoveTreeData; fallbackNodeId: string } {
  const target = tree.nodes[nodeId];
  if (!target || !target.parentId || nodeId === tree.rootId) {
    return { tree, fallbackNodeId: tree.rootId };
  }
  const parent = tree.nodes[target.parentId];
  if (!parent) {
    return { tree, fallbackNodeId: tree.rootId };
  }

  const nextNodes = { ...tree.nodes };
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const n = nextNodes[id];
    if (!n) {
      continue;
    }
    for (const c of n.children) {
      stack.push(c);
    }
    delete nextNodes[id];
  }
  nextNodes[parent.id] = {
    ...parent,
    children: parent.children.filter((id) => id !== nodeId),
  };
  return { tree: { ...tree, nodes: nextNodes }, fallbackNodeId: parent.id };
}

export function setNodeComment(tree: MoveTreeData, nodeId: string, comment: string): MoveTreeData {
  const node = tree.nodes[nodeId];
  if (!node) {
    return tree;
  }
  const cleaned = comment.trim().slice(0, 1000);
  return {
    ...tree,
    nodes: {
      ...tree.nodes,
      [nodeId]: {
        ...node,
        comment: cleaned || undefined,
      },
    },
  };
}

export function getMainlineNodes(tree: MoveTreeData): MoveTreeNode[] {
  const list: MoveTreeNode[] = [];
  let cur = tree.nodes[tree.rootId];
  const visited = new Set<string>();
  while (cur && cur.children.length > 0) {
    const nextId = cur.children[0];
    if (visited.has(nextId)) {
      break;
    }
    visited.add(nextId);
    const next = tree.nodes[nextId];
    if (!next) {
      break;
    }
    list.push(next);
    cur = next;
  }
  return list;
}

export function getPathToNode(tree: MoveTreeData, nodeId: string): MoveTreeNode[] {
  const path: MoveTreeNode[] = [];
  let cur: MoveTreeNode | undefined = tree.nodes[nodeId];
  const visited = new Set<string>();
  while (cur && cur.id !== tree.rootId && !visited.has(cur.id)) {
    visited.add(cur.id);
    path.push(cur);
    cur = cur.parentId ? tree.nodes[cur.parentId] : undefined;
  }
  return path.reverse();
}

export function isNodeOnMainline(tree: MoveTreeData, nodeId: string): boolean {
  if (nodeId === tree.rootId) {
    return true;
  }
  let cur: MoveTreeNode | undefined = tree.nodes[nodeId];
  const visited = new Set<string>();
  while (cur && cur.id !== tree.rootId && !visited.has(cur.id)) {
    visited.add(cur.id);
    const parent: MoveTreeNode | undefined = cur.parentId ? tree.nodes[cur.parentId] : undefined;
    if (!parent || parent.children[0] !== cur.id) {
      return false;
    }
    cur = parent;
  }
  return true;
}

export function countTotalVariations(tree: MoveTreeData): number {
  let count = 0;
  for (const node of Object.values(tree.nodes)) {
    if (node.children.length > 1) {
      count += node.children.length - 1;
    }
  }
  return count;
}

function serializeLinePGN(tree: MoveTreeData, startNodeId: string, forceMoveNum: boolean): string {
  const tokens: string[] = [];
  let cur: MoveTreeNode | undefined = tree.nodes[startNodeId];
  let needNum = forceMoveNum;

  while (cur) {
    if (cur.side === "w") {
      tokens.push(`${cur.moveNum}. ${cur.san}`);
      needNum = false;
    } else if (needNum) {
      tokens.push(`${cur.moveNum}... ${cur.san}`);
      needNum = false;
    } else {
      tokens.push(cur.san);
    }

    if (cur.comment) {
      const safe = cur.comment.replace(/[{}]/g, "");
      if (safe) {
        tokens.push(`{${safe}}`);
        needNum = cur.side === "w";
      }
    }

    const parent = cur.parentId ? tree.nodes[cur.parentId] : undefined;
    if (parent && parent.children[0] === cur.id && parent.children.length > 1) {
      for (let i = 1; i < parent.children.length; i += 1) {
        const varStr = serializeLinePGN(tree, parent.children[i], true);
        if (varStr) {
          tokens.push(`(${varStr})`);
          needNum = true;
        }
      }
    }

    if (cur.children.length === 0) {
      break;
    }
    cur = tree.nodes[cur.children[0]];
  }

  return tokens.join(" ");
}

export function exportTreeToPGN(
  tree: MoveTreeData,
  headers: Record<string, string>,
  fallbackResult = "*"
): string {
  const mergedHeaders: Record<string, string> = {
    Event: headers.Event || "MiraChess Study",
    Site: headers.Site || "MiraChess",
    Date: headers.Date || new Date().toISOString().slice(0, 10).replace(/-/g, "."),
    White: headers.White || "White",
    Black: headers.Black || "Black",
    Result: headers.Result || fallbackResult,
  };
  if (tree.startFen !== DEFAULT_START_FEN) {
    mergedHeaders.SetUp = "1";
    mergedHeaders.FEN = tree.startFen;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (v && !mergedHeaders[k]) {
      mergedHeaders[k] = v;
    }
  }

  const headerLines = Object.entries(mergedHeaders).map(
    ([k, v]) => `[${k} "${String(v).replace(/"/g, "")}"]`
  );

  const root = tree.nodes[tree.rootId];
  let movesText = "";
  if (root && root.children.length > 0) {
    movesText = serializeLinePGN(tree, root.children[0], true);
  }
  const result = mergedHeaders.Result || "*";
  const body = movesText ? `${movesText} ${result}` : result;
  return `${headerLines.join("\n")}\n\n${body}`;
}

export function importPGNToTree(pgn: string): {
  ok: boolean;
  tree?: MoveTreeData;
  headers?: Record<string, string>;
  error?: string;
} {
  const trimmed = pgn.trim();
  if (!trimmed) {
    return { ok: false, error: "empty" };
  }

  const headers: Record<string, string> = {};
  const headerRegex = /^\s*\[([A-Za-z0-9_]+)\s+"([^"]*)"\]\s*$/gm;
  let match: RegExpExecArray | null;
  let bodyStart = 0;
  while ((match = headerRegex.exec(trimmed)) !== null) {
    headers[match[1]] = match[2];
    bodyStart = Math.max(bodyStart, match.index + match[0].length);
  }

  const startFen = headers.FEN ? headers.FEN.trim() : DEFAULT_START_FEN;
  const validator = new Chess();
  try {
    validator.load(startFen);
  } catch {
    return { ok: false, error: "invalidFen" };
  }

  let tree = createEmptyTree(validator.fen());
  const movetext = trimmed.slice(bodyStart).replace(/;[^\n]*/g, " ");

  type Token = { type: "lparen" | "rparen" | "comment" | "word"; value: string };
  const tokens: Token[] = [];
  let i = 0;
  while (i < movetext.length) {
    const ch = movetext[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen", value: "(" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", value: ")" });
      i += 1;
      continue;
    }
    if (ch === "{") {
      const end = movetext.indexOf("}", i + 1);
      if (end === -1) {
        tokens.push({ type: "comment", value: movetext.slice(i + 1).trim() });
        break;
      }
      tokens.push({ type: "comment", value: movetext.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === "}") return { ok: false, error: "invalidPgn" };
    let j = i;
    while (j < movetext.length && !/[\s(){}]/.test(movetext[j])) {
      j += 1;
    }
    tokens.push({ type: "word", value: movetext.slice(i, j) });
    i = j;
  }

  const stack: Array<{ parentId: string; prevNodeId: string }> = [];
  let currentId = tree.rootId;
  let prevParentId = tree.rootId;
  let parsedAny = false;

  for (const tok of tokens) {
    if (tok.type === "lparen") {
      stack.push({ parentId: prevParentId, prevNodeId: currentId });
      currentId = prevParentId;
      continue;
    }
    if (tok.type === "rparen") {
      const restored = stack.pop();
      if (restored) {
        currentId = restored.prevNodeId;
        prevParentId = tree.nodes[currentId]?.parentId || tree.rootId;
      }
      continue;
    }
    if (tok.type === "comment") {
      if (tok.value) {
        tree = setNodeComment(tree, currentId, tok.value);
      }
      continue;
    }

    const word = tok.value;
    if (
      word === "*" ||
      word === "1-0" ||
      word === "0-1" ||
      word === "1/2-1/2" ||
      word.startsWith("$") ||
      /^\d+\.+$/.test(word)
    ) {
      if ((word === "1-0" || word === "0-1" || word === "1/2-1/2") && !headers.Result) {
        headers.Result = word;
      }
      continue;
    }

    const cleanSan = word.replace(/^\d+\.+/, "").replace(/[!?]+$/, "");
    if (!cleanSan) {
      continue;
    }

    const parentNode = tree.nodes[currentId];
    if (!parentNode) {
      continue;
    }
    const board = new Chess();
    try {
      board.load(parentNode.fen);
      const mv = board.move(cleanSan);
      if (!mv) {
        return { ok: false, error: "invalidPgn" };
      }
      const promo =
        mv.promotion === "r" || mv.promotion === "b" || mv.promotion === "n" ? mv.promotion : "q";
      const added = addOrFollowMove(tree, currentId, mv.from as Square, mv.to as Square, promo);
      if (!added) {
        return { ok: false, error: "invalidPgn" };
      }
      prevParentId = currentId;
      tree = added.tree;
      currentId = added.nodeId;
      parsedAny = true;
    } catch {
      return { ok: false, error: "invalidPgn" };
    }
  }

  if (!parsedAny && Object.keys(headers).length === 0) {
    return { ok: false, error: "invalidPgn" };
  }

  return { ok: true, tree, headers };
}

export function computeGameFingerprint(
  tree: MoveTreeData,
  headers: Record<string, string>,
  source: string
): string {
  const mainline = getMainlineNodes(tree);
  const movesKey = mainline.map((n) => n.uci).join(" ");
  const datePart = (headers.Date || "").trim();
  const whitePart = (headers.White || "").trim().toLowerCase();
  const blackPart = (headers.Black || "").trim().toLowerCase();
  const raw = `${tree.startFen}|${movesKey}|${whitePart}|${blackPart}|${datePart}|${source}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fp_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}_${mainline.length}`;
}
