"use client";

import { useEffect, useRef, useState } from "react";
import { fetchPreferences, getStoredSessionToken, savePreferences } from "@/lib/libraryApi";
import { readDeviceSoundPreference } from "@/lib/chessSounds";
import { DEFAULT_PREFERENCES, type Preferences } from "@/lib/preferences";

type Changes = Partial<Preferences>;
type Cache = { values: Changes; pending: Changes };
type Status = "local" | "loading" | "saving" | "saved" | "offline";

function cacheKey(userId: string) {
  return `mirachess_preferences_v1_${userId || "guest"}`;
}

function readCache(userId: string): Cache {
  try {
    const raw = localStorage.getItem(cacheKey(userId));
    if (raw) return JSON.parse(raw) as Cache;
    if (!userId) {
      return { values: {
        sound: readDeviceSoundPreference(),
        sidebarCollapsed: localStorage.getItem("chessuz_sidebar_collapsed_v1") === "1",
      }, pending: {} };
    }
  } catch {}
  return { values: {}, pending: {} };
}

function writeCache(userId: string, cache: Cache) {
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(cache));
  } catch {}
}

export function startAccountWithGuestPreferences(userId: string) {
  const guest = readCache("");
  writeCache(userId, { values: guest.values, pending: guest.values });
}

export function usePreferences(userId: string) {
  const [values, setValues] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [status, setStatus] = useState<Status>("local");
  const scope = useRef("");
  const cache = useRef<Cache>({ values: {}, pending: {} });
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const controller = new AbortController();
    const token = getStoredSessionToken();
    const { signal } = controller;
    let loaded = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    scope.current = userId;
    cache.current = readCache(userId);
    setValues({ ...DEFAULT_PREFERENCES, ...cache.current.values });

    function publish() {
      writeCache(userId, cache.current);
      setValues({ ...DEFAULT_PREFERENCES, ...cache.current.values });
    }

    function schedule(delay: number) {
      clearTimeout(timer);
      if (!signal.aborted && userId) {
        timer = setTimeout(() => void sync(), delay);
      }
    }

    async function sync() {
      if (busy || signal.aborted || getStoredSessionToken() !== token) return;
      if (!navigator.onLine) {
        setStatus("offline");
        return;
      }

      busy = true;
      let failed = false;
      try {
        if (!loaded) {
          const remote = await fetchPreferences(token, signal);
          if (signal.aborted) return;
          loaded = true;
          cache.current.values = { ...remote, ...cache.current.pending };
          publish();
        }

        const batch = { ...cache.current.pending };
        if (Object.keys(batch).length) {
          setStatus("saving");
          await savePreferences(batch, token, signal);
          if (signal.aborted) return;
          for (const key of Object.keys(batch) as (keyof Preferences)[]) {
            if (cache.current.pending[key] === batch[key]) delete cache.current.pending[key];
          }
          publish();
        }
        setStatus("saved");
      } catch {
        failed = true;
        if (!signal.aborted) setStatus("offline");
      } finally {
        busy = false;
        if (!signal.aborted && (failed || Object.keys(cache.current.pending).length)) {
          schedule(failed ? 6000 : 300);
        }
      }
    }

    function onOnline() { schedule(0); }
    function onVisibility() {
      if (document.visibilityState === "hidden" && userId && Object.keys(cache.current.pending).length) {
        clearTimeout(timer);
        void sync();
      }
    }
    kick.current = () => {
      if (!userId) return;
      setStatus(navigator.onLine ? "saving" : "offline");
      schedule(300);
    };

    setStatus(userId ? "loading" : "local");
    if (userId) void sync();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      kick.current = () => {};
    };
  }, [userId]);

  function update(changes: Changes) {
    const current = cache.current;
    current.values = { ...current.values, ...changes };
    if (scope.current) current.pending = { ...current.pending, ...changes };
    writeCache(scope.current, current);
    setValues({ ...DEFAULT_PREFERENCES, ...current.values });
    kick.current();
  }

  return { values, status, update };
}
