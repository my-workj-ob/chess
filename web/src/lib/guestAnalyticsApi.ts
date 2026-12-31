import { getStoredSessionToken, type SaveGamePayload } from "./libraryApi";
import type { ReviewResponse } from "./types";

const VISITOR_SESSION_KEY = "chessuz_visitor_sid_v1";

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

function authHeaders(): HeadersInit {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const tok = getStoredSessionToken();
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
  }
  return headers;
}

export function getVisitorSessionId(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    let sid = window.sessionStorage.getItem(VISITOR_SESSION_KEY);
    if (!sid) {
      sid = `vs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(VISITOR_SESSION_KEY, sid);
    }
    return sid;
  } catch {
    return "";
  }
}

export interface GuestGameServerRecord {
  id: string;
  ownerId: string;
  game: SaveGamePayload;
  analysis?: ReviewResponse | null;
  lastActivityAt: number;
  expiresAt: number;
  remainingSec: number;
}

export async function fetchGuestGame(): Promise<GuestGameServerRecord | null> {
  const res = await fetch(`${getApiBase()}/api/v1/guest/game`, {
    headers: authHeaders(),
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 404 || res.status === 401) {
    return null;
  }
  if (!res.ok) {
    return null;
  }
  return res.json();
}

export async function saveGuestGame(
  game: SaveGamePayload,
  analysis?: ReviewResponse | null
): Promise<GuestGameServerRecord | null> {
  const res = await fetch(`${getApiBase()}/api/v1/guest/game`, {
    method: "PUT",
    headers: authHeaders(),
    credentials: "include",
    body: JSON.stringify({ game, analysis: analysis || undefined }),
  });
  if (!res.ok) {
    return null;
  }
  return res.json();
}

export async function deleteGuestGame(): Promise<boolean> {
  const res = await fetch(`${getApiBase()}/api/v1/guest/game`, {
    method: "DELETE",
    headers: authHeaders(),
    credentials: "include",
  });
  if (!res.ok) {
    return false;
  }
  const data = await res.json().catch(() => ({}));
  return Boolean(data.deleted);
}

export function trackAnalyticsEvent(eventName: string, source?: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const sid = getVisitorSessionId();
  if (!sid) {
    return;
  }
  const isTelegram = Boolean(window.Telegram?.WebApp?.initData);
  const effectiveSource = source || (isTelegram ? "telegram" : "website");
  fetch(`${getApiBase()}/api/v1/analytics/event`, {
    method: "POST",
    headers: authHeaders(),
    credentials: "include",
    keepalive: true,
    body: JSON.stringify({
      sessionId: sid,
      eventName,
      source: effectiveSource,
    }),
  }).catch(() => {});
}

export async function verifyTurnstileToken(token: string): Promise<boolean> {
  if (!token.trim()) {
    return false;
  }
  try {
    const res = await fetch(`${getApiBase()}/api/v1/verify/turnstile`, {
      method: "POST",
      headers: authHeaders(),
      credentials: "include",
      body: JSON.stringify({
        token: token.trim(),
        sessionId: getVisitorSessionId(),
      }),
    });
    if (!res.ok) {
      return false;
    }
    const data = await res.json().catch(() => ({}));
    return Boolean(data.verified);
  } catch {
    return false;
  }
}

export interface PhaseDNA {
  phase: "opening" | "middlegame" | "endgame" | string;
  moves: number;
  accuracy: number;
  blunders: number;
  mistakes: number;
  inaccuracy: number;
}

export interface OpeningDNA {
  eco: string;
  name: string;
  games: number;
  accuracy: number;
  blunders: number;
}

export interface AccuracyPoint {
  gameId: string;
  title: string;
  accuracy: number;
  blunders: number;
  createdAt: number;
}

export interface PersonalPuzzle {
  id: string;
  gameId: string;
  gameTitle: string;
  ply: number;
  moveNum: number;
  side: "w" | "b" | string;
  beforeFen: string;
  playedUci: string;
  playedSan: string;
  bestMoveUci: string;
  bestMoveSan: string;
  bestLineSan?: string[];
  swingPct: number;
  category: string;
  phase: string;
  openingName?: string;
  summaryUz: string;
  summaryEn: string;
}

export interface CoachDNAReport {
  gamesAnalyzed: number;
  totalMoves: number;
  avgAccuracy: number;
  totalBrilliants: number;
  totalBest: number;
  totalMistakes: number;
  totalBlunders: number;
  weakestPhase: string;
  strongestPhase: string;
  insightUz: string;
  insightEn: string;
  phases: PhaseDNA[];
  openings: OpeningDNA[];
  trend: AccuracyPoint[];
  puzzles: PersonalPuzzle[];
}

export async function fetchCoachDNA(): Promise<CoachDNAReport | null> {
  const res = await fetch(`${getApiBase()}/api/v1/coach/dna`, {
    headers: authHeaders(),
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    return null;
  }
  return res.json();
}

export async function submitUserFeedback(payload: {
  message: string;
  contact?: string;
  page?: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${getApiBase()}/api/v1/feedback`, {
      method: "POST",
      headers: authHeaders(),
      credentials: "include",
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: body.error || "Yuborib bo'lmadi" };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Tarmoq xatoligi" };
  }
}
