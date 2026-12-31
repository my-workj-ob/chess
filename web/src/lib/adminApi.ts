import { getStoredSessionToken, type AuthUser, type GameSummaryItem } from "./libraryApi";

const ADMIN_KEY_STORAGE = "chessuz_admin_key_v1";
const ADMIN_TOTP_STORAGE = "chessuz_admin_totp_v1";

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

export function getStoredAdminKey(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.sessionStorage.getItem(ADMIN_KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setStoredAdminKey(key: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (key.trim()) {
      window.sessionStorage.setItem(ADMIN_KEY_STORAGE, key.trim());
    } else {
      window.sessionStorage.removeItem(ADMIN_KEY_STORAGE);
    }
  } catch {}
}

export function getStoredAdminTotp(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.sessionStorage.getItem(ADMIN_TOTP_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setStoredAdminTotp(code: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (code.trim()) {
      window.sessionStorage.setItem(ADMIN_TOTP_STORAGE, code.trim());
    } else {
      window.sessionStorage.removeItem(ADMIN_TOTP_STORAGE);
    }
  } catch {}
}

function buildAdminHeaders(adminKey?: string, totpCode?: string): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const key = (adminKey ?? getStoredAdminKey()).trim();
  if (key) {
    headers["X-Admin-Key"] = key;
  }
  const totp = (totpCode ?? getStoredAdminTotp()).trim();
  if (totp) {
    headers["X-Admin-TOTP"] = totp;
  }
  const tok = getStoredSessionToken();
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
  }
  return headers;
}

export interface AdminOverviewResponse {
  users: {
    totalUsers: number;
    registeredUsers: number;
    telegramUsers: number;
    guestUsers: number;
    bannedUsers: number;
    averageElo: number;
    topElo: number;
    totalGames: number;
    analyzedGames: number;
    cachedPositions: number;
    usersLast24h: number;
    gamesLast24h: number;
  };
  rooms: {
    total: number;
    waiting: number;
    playing: number;
    finished: number;
  };
  system: {
    engine: string;
    storage: string;
    poolSize: number;
    poolBusy: number;
    poolHealthy: number;
    wsConnections: number;
    wsLimit: number;
    uptimeSeconds: number;
    requestsTotal: number;
    cacheHitRate: number;
    peakNps: number;
    memoryMB: number;
    goroutines: number;
    serverTimeMs: number;
  };
}

export interface AdminRoomRow {
  code: string;
  status: "waiting" | "playing" | "finished";
  whiteName: string;
  whiteElo?: number;
  blackName: string;
  blackElo?: number;
  timeLabel: string;
  moves: number;
  result: string;
  endReason?: string;
  spectators: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminUserRow extends AuthUser {
  savedGames: number;
}

export interface AdminGameRow extends GameSummaryItem {
  ownerName: string;
}

export interface AdminAuditLogRow {
  id: string;
  actorId: string;
  action: string;
  targetUserId?: string;
  reason?: string;
  outcome: string;
  createdAt: number;
}

export interface AdminFunnelStep {
  eventName: string;
  uniqueSessions: number;
  conversionPct: number;
  dropOffPct: number;
}

export interface AdminAnalyticsReport {
  totalEvents: number;
  uniqueSessions: number;
  verifiedSessions: number;
  likelyHuman: number;
  suspectedBots: number;
  verifiedCrawlers: number;
  telegramSessions: number;
  websiteSessions: number;
  mobileSessions: number;
  desktopSessions: number;
  tabletSessions: number;
  funnel: AdminFunnelStep[];
}

export async function revokeAllUserSessions(userId: string, adminKey?: string): Promise<number> {
  const res = await fetch(
    `${getApiBase()}/api/v1/admin/users/${encodeURIComponent(userId)}/revoke-sessions`,
    {
      method: "POST",
      headers: buildAdminHeaders(adminKey),
      credentials: "include",
    }
  );
  if (!res.ok) {
    throw new Error(`Revoke failed: ${res.status}`);
  }
  const data = await res.json().catch(() => ({}));
  return Number(data.revoked || 0);
}

export async function fetchAdminAnalytics(adminKey?: string): Promise<AdminAnalyticsReport> {
  const res = await fetch(`${getApiBase()}/api/v1/admin/analytics`, {
    headers: buildAdminHeaders(adminKey),
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new Error(`Analytics failed: ${res.status}`);
  }
  return res.json();
}

export async function fetchAdminAuditLogs(adminKey?: string): Promise<AdminAuditLogRow[]> {
  const res = await fetch(`${getApiBase()}/api/v1/admin/audit-logs?limit=40`, {
    headers: buildAdminHeaders(adminKey),
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new Error(`Audit logs failed: ${res.status}`);
  }
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.items) ? data.items : [];
}

export async function fetchAdminOverview(adminKey?: string): Promise<AdminOverviewResponse> {
  const res = await fetch(`${getApiBase()}/api/v1/admin/overview`, {
    headers: buildAdminHeaders(adminKey),
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error("UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new Error(`Overview failed: ${res.status}`);
  }
  return res.json();
}

export async function fetchAdminRooms(
  status = "all",
  adminKey?: string
): Promise<{ items: AdminRoomRow[]; totalCount: number }> {
  const res = await fetch(
    `${getApiBase()}/api/v1/admin/rooms?status=${encodeURIComponent(status)}`,
    {
      headers: buildAdminHeaders(adminKey),
      credentials: "include",
      cache: "no-store",
    }
  );
  if (res.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new Error(`Rooms failed: ${res.status}`);
  }
  return res.json();
}

export async function closeAdminRoom(code: string, adminKey?: string): Promise<void> {
  const res = await fetch(
    `${getApiBase()}/api/v1/admin/rooms/${encodeURIComponent(code)}`,
    {
      method: "DELETE",
      headers: buildAdminHeaders(adminKey),
      credentials: "include",
    }
  );
  if (!res.ok) {
    throw new Error(`Close room failed: ${res.status}`);
  }
}

export async function fetchAdminUsers(
  params: { q?: string; filter?: string; limit?: number; offset?: number },
  adminKey?: string
): Promise<{ items: AdminUserRow[]; totalCount: number }> {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.filter && params.filter !== "all") sp.set("filter", params.filter);
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset) sp.set("offset", String(params.offset));
  const res = await fetch(`${getApiBase()}/api/v1/admin/users?${sp.toString()}`, {
    headers: buildAdminHeaders(adminKey),
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new Error(`Users failed: ${res.status}`);
  }
  return res.json();
}

export async function updateAdminUser(
  id: string,
  patch: { elo?: number; planTier?: string; role?: string; isBanned?: boolean },
  adminKey?: string
): Promise<AuthUser> {
  const res = await fetch(`${getApiBase()}/api/v1/admin/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: buildAdminHeaders(adminKey),
    credentials: "include",
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    throw new Error(`Update user failed: ${res.status}`);
  }
  return res.json();
}

export async function fetchAdminGames(
  params: { q?: string; filter?: string; limit?: number; offset?: number },
  adminKey?: string
): Promise<{ items: AdminGameRow[]; totalCount: number }> {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.filter && params.filter !== "all") sp.set("filter", params.filter);
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.offset) sp.set("offset", String(params.offset));
  const res = await fetch(`${getApiBase()}/api/v1/admin/games?${sp.toString()}`, {
    headers: buildAdminHeaders(adminKey),
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new Error(`Games failed: ${res.status}`);
  }
  return res.json();
}
