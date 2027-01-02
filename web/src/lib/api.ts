import type {
  AnalysisFrame,
  CreateGameResponse,
  EngineScore,
  GameRoomSnapshot,
  HealthResponse,
  ImportedGame,
  ImportedGamesPage,
  JoinGameResponse,
  LobbyRoomEntry,
  MetricsSnapshot,
  ReviewResponse,
  ReviewStreamEvent,
} from "./types";
import { getStoredSessionToken } from "./libraryApi";

function getApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE;
  if (configured) {
    return configured.replace(/\/+$/, "").replace(/\/api\/v1$/, "");
  }
  if (typeof window !== "undefined") {
    const { hostname, port } = window.location;
    if ((hostname === "localhost" || hostname === "127.0.0.1") && port === "3000") {
      return "https://chess-jp6q.onrender.com";
    }
    return "";
  }
  return "https://chess-jp6q.onrender.com";
}

export function getWebSocketURL(): string {
  const configuredWs = process.env.NEXT_PUBLIC_WS_BASE;
  if (configuredWs) {
    return `${configuredWs.replace(/\/+$/, "")}/ws/analyze`;
  }
  const apiBase = getApiBase();
  if (apiBase) {
    return `${apiBase.replace(/^http/, "ws")}/ws/analyze`;
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws/analyze`;
  }
  return "ws://127.0.0.1:8080/ws/analyze";
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${getApiBase()}/api/v1/health`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Health check failed: ${res.status}`);
  }
  return res.json();
}

export async function fetchMetrics(): Promise<MetricsSnapshot> {
  const res = await fetch(`${getApiBase()}/api/v1/metrics`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Metrics fetch failed: ${res.status}`);
  }
  return res.json();
}

export async function requestPositionAnalysis(payload: {
  fen: string;
  startFen?: string;
  movesUci?: string[];
  gameKey?: string;
  previousFen?: string;
  lastMoveUci?: string;
  depth?: number;
  multiPv?: number;
}): Promise<AnalysisFrame> {
  const res = await fetch(`${getApiBase()}/api/v1/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Analyze failed: ${res.status}`);
  }
  return res.json();
}

export async function requestFullReview(payload: {
  pgn: string;
  depth?: number;
  multiPv?: number;
}, signal?: AbortSignal): Promise<ReviewResponse> {
  const res = await fetch(`${getApiBase()}/api/v1/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Game review failed: ${res.status}`);
  }
  return res.json();
}

export async function streamFullReview(
  payload: {
    pgn: string;
    depth?: number;
    multiPv?: number;
    gameId?: string;
    notifyTelegram?: boolean;
  },
  onEvent: (event: ReviewStreamEvent) => void,
  signal?: AbortSignal
): Promise<ReviewResponse> {
  const runFallback = async (): Promise<ReviewResponse> => {
    const fallback = await requestFullReview({
      pgn: payload.pgn,
      depth: payload.depth,
      multiPv: payload.multiPv,
    });
    onEvent({
      type: "complete",
      review: fallback,
      completedPlies: fallback.plies.length,
      totalPlies: fallback.plies.length,
    });
    return fallback;
  };

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getStoredSessionToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${getApiBase()}/api/v1/review/stream`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify(payload),
      signal,
    });
  } catch {
    if (signal?.aborted) {
      throw new Error("aborted");
    }
    return runFallback();
  }

  if (res.status === 404 || res.status === 405 || res.status === 502 || res.status === 503) {
    return runFallback();
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Game review failed: ${res.status}`);
  }
  if (!res.body) {
    return runFallback();
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalReview: ReviewResponse | null = null;
  let receivedAnyPly = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (line) {
          const parsed = JSON.parse(line) as ReviewStreamEvent;
          if (parsed.type === "ply") {
            receivedAnyPly = true;
          }
          onEvent(parsed);
          if (parsed.type === "error") {
            throw new Error(parsed.error || "Game review failed");
          }
          if (parsed.type === "complete" && parsed.review) {
            finalReview = parsed.review;
          }
        }
        newlineIdx = buffer.indexOf("\n");
      }
    }

    const tail = buffer.trim();
    if (tail) {
      const parsed = JSON.parse(tail) as ReviewStreamEvent;
      onEvent(parsed);
      if (parsed.type === "error") {
        throw new Error(parsed.error || "Game review failed");
      }
      if (parsed.type === "complete" && parsed.review) {
        finalReview = parsed.review;
      }
    }
  } catch (err) {
    if (!receivedAnyPly && !signal?.aborted) {
      return runFallback();
    }
    throw err;
  }

  if (!finalReview) {
    return runFallback();
  }
  return finalReview;
}

export async function fetchExternalGamesPage(
  source: "lichess" | "chesscom",
  username: string,
  max = 50,
  cursor = "",
  signal?: AbortSignal
): Promise<ImportedGamesPage> {
  const params = new URLSearchParams({
    username: username.trim(),
    max: String(max),
  });
  if (cursor.trim()) {
    params.set("cursor", cursor.trim());
  }
  const res = await fetch(`${getApiBase()}/api/v1/import/${source}?${params.toString()}`, {
    cache: "no-store",
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Import failed: ${res.status}`);
  }
  const data = await res.json();
  return {
    games: Array.isArray(data.games) ? data.games : [],
    hasMore: Boolean(data.hasMore),
    nextCursor: typeof data.nextCursor === "string" ? data.nextCursor : "",
  };
}

export async function fetchExternalGames(
  source: "lichess" | "chesscom",
  username: string,
  max = 50
): Promise<ImportedGame[]> {
  const page = await fetchExternalGamesPage(source, username, max);
  return page.games;
}

export function getGameWebSocketURL(code: string, token?: string, name?: string): string {
  const params = new URLSearchParams();
  if (token) {
    params.set("token", token);
  }
  if (name) {
    params.set("name", name);
  }
  const qs = params.toString() ? `?${params.toString()}` : "";
  const configuredWs = process.env.NEXT_PUBLIC_WS_BASE;
  if (configuredWs) {
    return `${configuredWs.replace(/\/+$/, "")}/ws/game/${encodeURIComponent(code)}${qs}`;
  }
  const apiBase = getApiBase();
  if (apiBase) {
    return `${apiBase.replace(/^http/, "ws")}/ws/game/${encodeURIComponent(code)}${qs}`;
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws/game/${encodeURIComponent(code)}${qs}`;
  }
  return `ws://127.0.0.1:8080/ws/game/${encodeURIComponent(code)}${qs}`;
}

export function getLobbyWebSocketURL(): string {
  const configuredWs = process.env.NEXT_PUBLIC_WS_BASE;
  if (configuredWs) {
    return `${configuredWs.replace(/\/+$/, "")}/ws/lobby`;
  }
  const apiBase = getApiBase();
  if (apiBase) {
    return `${apiBase.replace(/^http/, "ws")}/ws/lobby`;
  }
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws/lobby`;
  }
  return "ws://127.0.0.1:8080/ws/lobby";
}

export async function fetchOpenLiveGames(): Promise<LobbyRoomEntry[]> {
  const res = await fetch(`${getApiBase()}/api/v1/games/open`, { cache: "no-store" });
  if (!res.ok) {
    return [];
  }
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.rooms) ? data.rooms : [];
}

export async function cancelLiveGame(code: string, playerToken: string): Promise<void> {
  if (!code || !playerToken) {
    return;
  }
  await fetch(`${getApiBase()}/api/v1/games/${encodeURIComponent(code.trim().toUpperCase())}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerToken }),
  }).catch(() => {});
}

export async function createLiveGame(payload: {
  initialMs: number;
  incrementMs: number;
  color: "white" | "black" | "random";
  playerName?: string;
}): Promise<CreateGameResponse> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const tok = getStoredSessionToken();
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
  }
  const res = await fetch(`${getApiBase()}/api/v1/games`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Create game failed: ${res.status}`);
  }
  return res.json();
}

export async function joinLiveGame(
  code: string,
  payload: { playerToken?: string; playerName?: string }
): Promise<JoinGameResponse> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const tok = getStoredSessionToken();
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
  }
  const res = await fetch(`${getApiBase()}/api/v1/games/${encodeURIComponent(code.trim().toUpperCase())}/join`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Join game failed: ${res.status}`);
  }
  return res.json();
}

export async function fetchLiveGame(code: string): Promise<GameRoomSnapshot> {
  const res = await fetch(`${getApiBase()}/api/v1/games/${encodeURIComponent(code.trim().toUpperCase())}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Game not found: ${res.status}`);
  }
  return res.json();
}

export async function authenticateTelegram(initData: string): Promise<{
  authenticated: boolean;
  token?: string;
  user?: { id: number; first_name: string; username?: string };
  account?: {
    id: string;
    authProvider: "telegram" | "local" | "guest";
    externalId?: string;
    username?: string;
    displayName: string;
    planTier: string;
    createdAt: number;
    updatedAt: number;
  };
  limits?: {
    tier: string;
    maxSavedGames: number;
    maxStorageBytes: number;
    maxAnalysisDepth: number;
    maxMonthlyAnalyses: number;
    maxPgnImportBytes: number;
    advancedStatsEnabled: boolean;
    aiAnalysisEnabled: boolean;
  };
}> {
  const res = await fetch(`${getApiBase()}/api/v1/telegram/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ initData }),
  });
  if (!res.ok) {
    throw new Error(`Telegram auth failed: ${res.status}`);
  }
  return res.json();
}

export function formatScore(score?: EngineScore, outcome?: string): string {
  if (outcome === "checkmate") {
    return "#";
  }
  if (!score) {
    return "0.00";
  }
  if (score.kind === "mate") {
    if (score.value === 0) {
      return "#";
    }
    return score.value > 0 ? `+M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.005) {
    return "0.00";
  }
  return pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
}

export function formatCompactEval(score?: EngineScore, outcome?: string): string {
  if (outcome === "checkmate") {
    return "#";
  }
  if (!score) {
    return "0.0";
  }
  if (score.kind === "mate") {
    if (score.value === 0) {
      return "#";
    }
    return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  const absVal = Math.abs(pawns);
  if (absVal < 0.05) {
    return "0.0";
  }
  if (absVal >= 10) {
    return `${pawns > 0 ? "+" : "-"}${Math.min(99, absVal).toFixed(0)}`;
  }
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

export function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(0)}k`;
  }
  return String(value);
}
