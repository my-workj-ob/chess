import type { Preferences } from "./preferences";
import type { MoveTreeData } from "./moveTree";
import type { ReviewResponse } from "./types";

const TOKEN_STORAGE_KEY = "chessuz_session_token_v1";

export interface AuthUser {
  id: string;
  authProvider: "telegram" | "local" | "guest";
  externalId?: string;
  username?: string;
  displayName: string;
  planTier: string;
  elo?: number;
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
  draws?: number;
  role?: string;
  isBanned?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PlanLimits {
  tier: string;
  maxSavedGames: number;
  maxStorageBytes: number;
  maxAnalysisDepth: number;
  maxMonthlyAnalyses: number;
  maxPgnImportBytes: number;
  advancedStatsEnabled: boolean;
  aiAnalysisEnabled: boolean;
}

export interface AuthSessionResponse {
  token?: string;
  user: AuthUser;
  limits: PlanLimits;
  expiresAt?: number;
}

export interface GameSummaryItem {
  id: string;
  ownerId: string;
  version: number;
  title: string;
  whitePlayer: string;
  blackPlayer: string;
  whiteRating?: number;
  blackRating?: number;
  result: string;
  gameDate: string;
  timeControl: string;
  tournament: string;
  openingName: string;
  ecoCode: string;
  source: string;
  status: string;
  previewFen: string;
  plyCount: number;
  lastViewedNodeId: string;
  boardOrientation: "w" | "b";
  isFavorite: boolean;
  analysisStatus: "none" | "partial" | "complete";
  analyzedPlies: number;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  deletedAt?: number;
}

export interface SavedAnalysisRecord {
  id: string;
  gameId: string;
  ownerId: string;
  engineName: string;
  engineVersion: string;
  configHash: string;
  targetDepth: number;
  status: "partial" | "complete";
  analyzedPlies: number;
  totalPlies: number;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  review: ReviewResponse;
  createdAt: number;
  updatedAt: number;
}

export interface SavedGameRecord extends GameSummaryItem {
  initialFen: string;
  currentFen: string;
  userNotes: string;
  contentFingerprint: string;
  tree: MoveTreeData;
  latestAnalysis?: SavedAnalysisRecord;
}

export interface ListLibraryResponse {
  items: GameSummaryItem[];
  nextCursor?: string;
  hasMore: boolean;
  totalCount: number;
}

export interface SaveGamePayload {
  id?: string;
  expectedVersion?: number;
  forceOverwrite?: boolean;
  allowDuplicate?: boolean;
  idempotencyKey?: string;
  title: string;
  whitePlayer: string;
  blackPlayer: string;
  whiteRating?: number;
  blackRating?: number;
  result: string;
  gameDate: string;
  timeControl: string;
  tournament: string;
  openingName: string;
  ecoCode: string;
  source: string;
  status: string;
  initialFen: string;
  currentFen: string;
  previewFen: string;
  plyCount: number;
  lastViewedNodeId: string;
  boardOrientation: "w" | "b";
  isFavorite: boolean;
  userNotes: string;
  contentFingerprint: string;
  tree: MoveTreeData;
}

export class LibraryConflictError extends Error {
  currentVersion: number;
  serverGame?: SavedGameRecord;
  constructor(currentVersion: number, serverGame?: SavedGameRecord) {
    super("conflict");
    this.currentVersion = currentVersion;
    this.serverGame = serverGame;
  }
}

export class LibraryDuplicateError extends Error {
  existingId: string;
  game?: GameSummaryItem;
  constructor(existingId: string, game?: GameSummaryItem) {
    super("duplicate");
    this.existingId = existingId;
    this.game = game;
  }
}

function getApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE;
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    const { hostname, port } = window.location;
    if ((hostname === "localhost" || hostname === "127.0.0.1") && port === "3000") {
      return "http://127.0.0.1:8080";
    }
    return "";
  }
  return "http://127.0.0.1:8080";
}

export function getStoredSessionToken(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredSessionToken(token: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {}
}

function buildAuthHeaders(extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(extra || {}),
  };
  const tok = getStoredSessionToken();
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
  }
  return headers;
}

export async function fetchCurrentUser(): Promise<AuthSessionResponse | null> {
  const res = await fetch(`${getApiBase()}/api/v1/auth/me`, {
    headers: buildAuthHeaders(),
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 401) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Auth check failed: ${res.status}`);
  }
  return res.json();
}

export async function createGuestSession(displayName?: string): Promise<AuthSessionResponse> {
  const res = await fetch(`${getApiBase()}/api/v1/auth/guest`, {
    method: "POST",
    headers: buildAuthHeaders(),
    credentials: "include",
    body: JSON.stringify({ displayName: displayName || "" }),
  });
  if (!res.ok) {
    throw new Error(`Guest session failed: ${res.status}`);
  }
  const data: AuthSessionResponse = await res.json();
  if (data.token) {
    setStoredSessionToken(data.token);
  }
  return data;
}

export class AuthRequestError extends Error {
  constructor(public readonly status: number) {
    super("Account request failed");
  }
}

export async function registerAccount(payload: {
  username: string;
  password: string;
  displayName?: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch(`${getApiBase()}/api/v1/auth/register`, {
    method: "POST",
    headers: buildAuthHeaders(),
    credentials: "include",
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AuthRequestError(res.status);
  }
  if (!body.user || !body.token) throw new Error("Invalid account response");
  setStoredSessionToken(body.token);
  return body;
}

export async function loginAccount(payload: {
  username: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch(`${getApiBase()}/api/v1/auth/login`, {
    method: "POST",
    headers: buildAuthHeaders(),
    credentials: "include",
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AuthRequestError(res.status);
  }
  if (!body.user || !body.token) throw new Error("Invalid account response");
  setStoredSessionToken(body.token);
  return body;
}

export async function logoutAccount(): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/v1/auth/logout`, {
    method: "POST",
    headers: buildAuthHeaders(),
    credentials: "include",
  });
  if (!res.ok) throw new AuthRequestError(res.status);
  setStoredSessionToken("");
}

export async function listLibraryGames(params: {
  search?: string;
  filter?: string;
  sort?: string;
  limit?: number;
  cursor?: string;
}, signal?: AbortSignal): Promise<ListLibraryResponse> {
  const qs = new URLSearchParams();
  if (params.search) qs.set("search", params.search);
  if (params.filter) qs.set("filter", params.filter);
  if (params.sort) qs.set("sort", params.sort);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.cursor) qs.set("cursor", params.cursor);

  const res = await fetch(`${getApiBase()}/api/v1/library/games?${qs.toString()}`, {
    headers: buildAuthHeaders(),
    credentials: "include",
    cache: "no-store",
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `List games failed: ${res.status}`);
  }
  return res.json();
}

export async function fetchLibraryGame(id: string, signal?: AbortSignal): Promise<SavedGameRecord> {
  const res = await fetch(`${getApiBase()}/api/v1/library/games/${encodeURIComponent(id)}`, {
    headers: buildAuthHeaders(),
    credentials: "include",
    cache: "no-store",
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Load game failed: ${res.status}`);
  }
  return res.json();
}

export async function saveLibraryGame(
  payload: SaveGamePayload,
  opts?: { keepalive?: boolean }
): Promise<SavedGameRecord> {
  const isUpdate = Boolean(payload.id);
  const url = isUpdate
    ? `${getApiBase()}/api/v1/library/games/${encodeURIComponent(payload.id!)}`
    : `${getApiBase()}/api/v1/library/games`;

  const extra: Record<string, string> = {};
  if (payload.idempotencyKey) {
    extra["Idempotency-Key"] = payload.idempotencyKey;
  }

  const res = await fetch(url, {
    method: isUpdate ? "PUT" : "POST",
    headers: buildAuthHeaders(extra),
    credentials: "include",
    keepalive: Boolean(opts?.keepalive),
    body: JSON.stringify(payload),
  });

  const body = await res.json().catch(() => ({}));
  if (res.status === 409) {
    if (body.error === "conflict") {
      throw new LibraryConflictError(body.currentVersion, body.serverGame);
    }
    if (body.error === "duplicate") {
      throw new LibraryDuplicateError(body.existingId, body.game);
    }
  }
  if (!res.ok) {
    throw new Error(body.error || `Save game failed: ${res.status}`);
  }
  return body;
}

export async function patchLibraryGame(
  id: string,
  patch: {
    expectedVersion?: number;
    title?: string;
    isFavorite?: boolean;
    userNotes?: string;
    lastViewedNodeId?: string;
    boardOrientation?: "w" | "b";
  }
): Promise<GameSummaryItem> {
  const res = await fetch(`${getApiBase()}/api/v1/library/games/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: buildAuthHeaders(),
    credentials: "include",
    body: JSON.stringify(patch),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Update failed: ${res.status}`);
  }
  return body;
}

export async function deleteLibraryGame(id: string): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/v1/library/games/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: buildAuthHeaders(),
    credentials: "include",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Delete failed: ${res.status}`);
  }
}

export async function restoreLibraryGame(id: string): Promise<GameSummaryItem> {
  const res = await fetch(`${getApiBase()}/api/v1/library/games/${encodeURIComponent(id)}/restore`, {
    method: "POST",
    headers: buildAuthHeaders(),
    credentials: "include",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Restore failed: ${res.status}`);
  }
  return body;
}

export async function saveGameAnalysisToLibrary(
  gameId: string,
  review: ReviewResponse,
  totalPlies: number
): Promise<SavedAnalysisRecord> {
  const analyzedPlies = review.plies.length;
  const status = totalPlies > 0 && analyzedPlies >= totalPlies ? "complete" : "partial";
  const res = await fetch(`${getApiBase()}/api/v1/library/games/${encodeURIComponent(gameId)}/analysis`, {
    method: "POST",
    headers: buildAuthHeaders(),
    credentials: "include",
    body: JSON.stringify({
      targetDepth: review.depth,
      status,
      analyzedPlies,
      totalPlies,
      whiteAccuracy: review.white.accuracy,
      blackAccuracy: review.black.accuracy,
      review,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Save analysis failed: ${res.status}`);
  }
  return body;
}

export async function requestPersistedReview(
  gameId: string,
  pgn: string,
  opts?: { depth?: number; multiPv?: number; force?: boolean }
): Promise<{
  review: ReviewResponse;
  analysis: SavedAnalysisRecord;
  fromCache: boolean;
}> {
  const res = await fetch(`${getApiBase()}/api/v1/library/games/${encodeURIComponent(gameId)}/review`, {
    method: "POST",
    headers: buildAuthHeaders(),
    credentials: "include",
    body: JSON.stringify({
      pgn,
      depth: opts?.depth || 14,
      multiPv: opts?.multiPv || 2,
      force: Boolean(opts?.force),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Review failed: ${res.status}`);
  }
  return body;
}

export async function fetchPreferences(token: string, signal: AbortSignal): Promise<Partial<Preferences>> {
  const res = await fetch(`${getApiBase()}/api/v1/preferences`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: "include",
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw new Error("Could not load preferences");
  return res.json();
}

export async function savePreferences(changes: Partial<Preferences>, token: string, signal: AbortSignal): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/v1/preferences`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: "include",
    body: JSON.stringify(changes),
    keepalive: true,
    signal,
  });
  if (!res.ok) throw new Error("Could not save preferences");
}
