"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createGuestSession,
  fetchCurrentUser,
  LibraryConflictError,
  LibraryDuplicateError,
  loginAccount,
  logoutAccount,
  registerAccount,
  saveLibraryGame,
  type AuthUser,
  type PlanLimits,
  type SavedGameRecord,
  type SaveGamePayload,
} from "@/lib/libraryApi";
import { getTelegramDisplayName } from "@/components/TelegramBridge";
import { authenticateTelegram } from "@/lib/api";
import { startAccountWithGuestPreferences } from "@/hooks/usePreferences";
import { setStoredSessionToken } from "@/lib/libraryApi";

export type SaveSyncStatus =
  | "idle"
  | "saving"
  | "saved"
  | "offline"
  | "syncing"
  | "failed"
  | "conflict";

export interface OfflineDraftEntry {
  localKey: string;
  serverId?: string;
  expectedVersion?: number;
  payload: SaveGamePayload;
  updatedAt: number;
  dirty: boolean;
}

function draftsStorageKey(userId: string): string {
  return `chessuz_offline_drafts_v1_${userId}`;
}

function activeDraftKey(userId: string): string {
  return `chessuz_active_draft_v1_${userId}`;
}

function loadOfflineDrafts(userId: string): Record<string, OfflineDraftEntry> {
  if (typeof window === "undefined" || !userId) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(draftsStorageKey(userId));
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveOfflineDrafts(userId: string, map: Record<string, OfflineDraftEntry>): void {
  if (typeof window === "undefined" || !userId) {
    return;
  }
  try {
    window.localStorage.setItem(draftsStorageKey(userId), JSON.stringify(map));
  } catch {}
}

export function saveActiveLocalDraft(userId: string, entry: OfflineDraftEntry | null): void {
  if (typeof window === "undefined" || !userId) {
    return;
  }
  try {
    if (!entry) {
      window.localStorage.removeItem(activeDraftKey(userId));
      return;
    }
    window.localStorage.setItem(activeDraftKey(userId), JSON.stringify(entry));
  } catch {}
}

export function loadActiveLocalDraft(userId: string): OfflineDraftEntry | null {
  if (typeof window === "undefined" || !userId) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(activeDraftKey(userId));
    return raw ? (JSON.parse(raw) as OfflineDraftEntry) : null;
  } catch {
    return null;
  }
}

export function useGameSync() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [limits, setLimits] = useState<PlanLimits | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [syncStatus, setSyncStatus] = useState<SaveSyncStatus>("idle");
  const [conflictServerGame, setConflictServerGame] = useState<SavedGameRecord | null>(null);
  const [pendingCount, setPendingCount] = useState(0);

  const debounceRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryDelayRef = useRef<number>(2000);
  const latestPayloadRef = useRef<{
    localKey: string;
    payload: SaveGamePayload;
    onSaved?: (rec: SavedGameRecord) => void;
  } | null>(null);
  const userRef = useRef<AuthUser | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    setIsOnline(navigator.onLine);
    const handleOnline = () => {
      setIsOnline(true);
      void flushPendingDrafts();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus("offline");
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const bootstrapAuth = async () => {
      try {
        const waInit =
          typeof window !== "undefined" ? window.Telegram?.WebApp?.initData || "" : "";
        if (waInit) {
          const tgResp = await authenticateTelegram(waInit).catch(() => null);
          if (!cancelled && tgResp?.token && tgResp.account) {
            setStoredSessionToken(tgResp.token);
            setUser(tgResp.account);
            if (tgResp.limits) {
              setLimits(tgResp.limits);
            }
            setAuthReady(true);
            return;
          }
        }

        const existing = await fetchCurrentUser();
        if (cancelled) return;
        if (!cancelled && existing?.user) {
          setUser(existing.user);
          setLimits(existing.limits);
          setAuthReady(true);
          return;
        }

        const guest = await createGuestSession(getTelegramDisplayName());
        if (!cancelled) {
          setUser(guest.user);
          setLimits(guest.limits);
        }
      } catch {
      } finally {
        if (!cancelled) {
          setAuthReady(true);
        }
      }
    };
    void bootstrapAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshPendingCount = useCallback((uid: string) => {
    const map = loadOfflineDrafts(uid);
    const count = Object.values(map).filter((e) => e.dirty).length;
    setPendingCount(count);
  }, []);

  const flushPendingDrafts = useCallback(async () => {
    const curUser = userRef.current;
    if (!curUser || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return;
    }
    const drafts = loadOfflineDrafts(curUser.id);
    const dirtyEntries = Object.values(drafts).filter((e) => e.dirty);
    if (dirtyEntries.length === 0) {
      setPendingCount(0);
      return;
    }
    setSyncStatus("syncing");
    let anyFailed = false;
    for (const entry of dirtyEntries) {
      if (!entry.payload || (entry.payload.plyCount ?? 0) === 0) {
        drafts[entry.localKey] = { ...entry, dirty: false };
        continue;
      }
      try {
        const saved = await saveLibraryGame(entry.payload);
        drafts[entry.localKey] = {
          ...entry,
          serverId: saved.id,
          expectedVersion: saved.version,
          payload: { ...entry.payload, id: saved.id, expectedVersion: saved.version },
          dirty: false,
        };
      } catch (err) {
        if (err instanceof LibraryConflictError) {
          setConflictServerGame(err.serverGame || null);
          setSyncStatus("conflict");
          return;
        }
        if (err instanceof LibraryDuplicateError) {
          drafts[entry.localKey] = { ...entry, dirty: false };
          continue;
        }
        anyFailed = true;
      }
    }
    saveOfflineDrafts(curUser.id, drafts);
    refreshPendingCount(curUser.id);
    if (anyFailed) {
      setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "syncing");
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      const nextDelay = Math.min(20000, retryDelayRef.current);
      retryDelayRef.current = Math.min(20000, retryDelayRef.current * 2);
      retryTimerRef.current = window.setTimeout(() => {
        void flushPendingDrafts();
      }, nextDelay);
    } else {
      retryDelayRef.current = 2000;
      setSyncStatus("saved");
    }
  }, [refreshPendingCount]);

  useEffect(() => {
    if (user?.id) {
      refreshPendingCount(user.id);
      if (isOnline) {
        void flushPendingDrafts();
      }
    }
  }, [user?.id, isOnline, refreshPendingCount, flushPendingDrafts]);

  const executeRemoteSave = useCallback(
    async (
      localKey: string,
      payload: SaveGamePayload,
      opts?: { keepalive?: boolean; onSaved?: (rec: SavedGameRecord) => void }
    ): Promise<SavedGameRecord | null> => {
      const curUser = userRef.current;
      if (!curUser) {
        return null;
      }
      const drafts = loadOfflineDrafts(curUser.id);
      const entry: OfflineDraftEntry = {
        localKey,
        serverId: payload.id,
        expectedVersion: payload.expectedVersion,
        payload,
        updatedAt: Date.now(),
        dirty: true,
      };
      drafts[localKey] = entry;
      saveOfflineDrafts(curUser.id, drafts);
      saveActiveLocalDraft(curUser.id, entry);
      refreshPendingCount(curUser.id);

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        return null;
      }

      setSyncStatus("saving");
      try {
        const saved = await saveLibraryGame(payload, { keepalive: opts?.keepalive });
        const updatedDraft: OfflineDraftEntry = {
          localKey,
          serverId: saved.id,
          expectedVersion: saved.version,
          payload: { ...payload, id: saved.id, expectedVersion: saved.version },
          updatedAt: Date.now(),
          dirty: false,
        };
        const latestMap = loadOfflineDrafts(curUser.id);
        latestMap[localKey] = updatedDraft;
        saveOfflineDrafts(curUser.id, latestMap);
        saveActiveLocalDraft(curUser.id, updatedDraft);
        refreshPendingCount(curUser.id);
        setConflictServerGame(null);
        retryDelayRef.current = 2000;
        setSyncStatus("saved");
        opts?.onSaved?.(saved);
        return saved;
      } catch (err) {
        if (err instanceof LibraryConflictError) {
          setConflictServerGame(err.serverGame || null);
          setSyncStatus("conflict");
          return null;
        }
        if (err instanceof LibraryDuplicateError && err.game) {
          setSyncStatus("saved");
          return null;
        }
        setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "syncing");
        if (retryTimerRef.current !== null) {
          window.clearTimeout(retryTimerRef.current);
        }
        const delay = retryDelayRef.current;
        retryDelayRef.current = Math.min(20000, retryDelayRef.current * 2);
        retryTimerRef.current = window.setTimeout(() => {
          void flushPendingDrafts();
        }, delay);
        return null;
      }
    },
    [refreshPendingCount, flushPendingDrafts]
  );

  const scheduleAutoSave = useCallback(
    (localKey: string, payload: SaveGamePayload, onSaved?: (rec: SavedGameRecord) => void) => {
      const curUser = userRef.current;
      if (!curUser) {
        return;
      }
      const entry: OfflineDraftEntry = {
        localKey,
        serverId: payload.id,
        expectedVersion: payload.expectedVersion,
        payload,
        updatedAt: Date.now(),
        dirty: true,
      };
      const drafts = loadOfflineDrafts(curUser.id);
      drafts[localKey] = entry;
      saveOfflineDrafts(curUser.id, drafts);
      saveActiveLocalDraft(curUser.id, entry);
      latestPayloadRef.current = { localKey, payload, onSaved };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSyncStatus("offline");
        refreshPendingCount(curUser.id);
        return;
      }

      setSyncStatus("saving");
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        const latest = latestPayloadRef.current;
        if (latest) {
          latestPayloadRef.current = null;
          void executeRemoteSave(latest.localKey, latest.payload, { onSaved: latest.onSaved });
        }
      }, 1200);
    },
    [executeRemoteSave, refreshPendingCount]
  );

  const saveImmediately = useCallback(
    async (
      localKey: string,
      payload: SaveGamePayload,
      onSaved?: (rec: SavedGameRecord) => void
    ): Promise<SavedGameRecord | null> => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      latestPayloadRef.current = null;
      return executeRemoteSave(localKey, payload, { onSaved });
    },
    [executeRemoteSave]
  );

  useEffect(() => {
    const flushOnHide = () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const latest = latestPayloadRef.current;
      if (latest) {
        latestPayloadRef.current = null;
        void executeRemoteSave(latest.localKey, latest.payload, { keepalive: true });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushOnHide();
      }
    };
    window.addEventListener("pagehide", flushOnHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flushOnHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [executeRemoteSave]);

  const handleRegister = useCallback(
    async (username: string, password: string, displayName?: string) => {
      const resp = await registerAccount({ username, password, displayName });
      startAccountWithGuestPreferences(resp.user.id);
      setUser(resp.user);
      setLimits(resp.limits);
      setSyncStatus("idle");
      return resp;
    },
    []
  );

  const handleLogin = useCallback(async (username: string, password: string) => {
    const resp = await loginAccount({ username, password });
    setUser(resp.user);
    setLimits(resp.limits);
    setConflictServerGame(null);
    setSyncStatus("idle");
    return resp;
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutAccount();
    setUser(null);
    setLimits(null);
    const guest = await createGuestSession("").catch(() => null);
    if (guest) {
      setUser(guest.user);
      setLimits(guest.limits);
    }
    setConflictServerGame(null);
    setSyncStatus("idle");
  }, []);

  return {
    user,
    limits,
    authReady,
    isOnline,
    syncStatus,
    setSyncStatus,
    pendingCount,
    conflictServerGame,
    clearConflict: () => {
      setConflictServerGame(null);
      setSyncStatus("idle");
    },
    scheduleAutoSave,
    saveImmediately,
    flushPendingDrafts,
    handleRegister,
    handleLogin,
    handleLogout,
  };
}
