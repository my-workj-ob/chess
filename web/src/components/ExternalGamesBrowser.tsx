"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Clock, Globe, Loader2, Play, RefreshCw, Search } from "lucide-react";
import { fetchExternalGamesPage } from "@/lib/api";
import type { ImportedGame, Language } from "@/lib/types";

interface ExternalGamesBrowserProps {
  source: "chesscom" | "lichess";
  lang: Language;
  onAnalyzeGame: (
    pgn: string,
    meta: { headline?: string; result?: string; reason?: string; source?: string }
  ) => void;
  onOpenBoard: (pgn: string, source: "chesscom" | "lichess") => void;
}

type OutcomeFilter = "all" | "win" | "loss" | "draw";

function storageKey(source: "chesscom" | "lichess"): string {
  return `chessuz_ext_username_${source}_v1`;
}

function getOutcomeForUser(game: ImportedGame, username: string): "win" | "loss" | "draw" | "neutral" {
  if (game.result === "1/2-1/2") {
    return "draw";
  }
  const lower = username.trim().toLowerCase();
  if (!lower) {
    return "neutral";
  }
  const isWhite = game.white.toLowerCase() === lower;
  const isBlack = game.black.toLowerCase() === lower;
  if (!isWhite && !isBlack) {
    return "neutral";
  }
  if ((isWhite && game.result === "1-0") || (isBlack && game.result === "0-1")) {
    return "win";
  }
  return "loss";
}

export function ExternalGamesBrowser({
  source,
  lang,
  onAnalyzeGame,
  onOpenBoard,
}: ExternalGamesBrowserProps) {
  const [username, setUsername] = useState("");
  const [activeUser, setActiveUser] = useState("");
  const [games, setGames] = useState<ImportedGame[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const autoLoadedSourceRef = useRef<string>("");

  const fetchPage = useCallback(
    async (targetUser: string, cursor = "", append = false) => {
      const clean = targetUser.trim();
      if (!clean) {
        return;
      }
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const page = await fetchExternalGamesPage(source, clean, 50, cursor);
        setActiveUser(clean);
        try {
          window.localStorage.setItem(storageKey(source), clean);
        } catch {}
        setGames((prev) => {
          if (!append) {
            return page.games;
          }
          const seen = new Set(prev.map((g) => g.id));
          const merged = [...prev];
          for (const g of page.games) {
            if (!seen.has(g.id)) {
              seen.add(g.id);
              merged.push(g);
            }
          }
          return merged;
        });
        setHasMore(page.hasMore);
        setNextCursor(page.nextCursor || "");
        if (!append && page.games.length === 0) {
          setError(
            lang === "uz"
              ? "Bu foydalanuvchida o'yinlar topilmadi."
              : "No games found for this username."
          );
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : lang === "uz"
              ? "O'yinlarni yuklab bo'lmadi."
              : "Failed to load games."
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [source, lang]
  );

  useEffect(() => {
    setGames([]);
    setHasMore(false);
    setNextCursor("");
    setError(null);
    setSearch("");
    setOutcomeFilter("all");
    let saved = "";
    try {
      saved = window.localStorage.getItem(storageKey(source)) || "";
    } catch {}
    setUsername(saved);
    setActiveUser(saved);
    if (saved && autoLoadedSourceRef.current !== `${source}:${saved}`) {
      autoLoadedSourceRef.current = `${source}:${saved}`;
      void fetchPage(saved, "", false);
    }
  }, [source, fetchPage]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (outcomeFilter !== "all") {
        const oc = getOutcomeForUser(g, activeUser);
        if (oc !== outcomeFilter) {
          return false;
        }
      }
      if (q) {
        const hay = `${g.white} ${g.black} ${g.opening || ""} ${g.timeControl || ""} ${g.date || ""}`.toLowerCase();
        if (!hay.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [games, search, outcomeFilter, activeUser]);

  const brandName = source === "chesscom" ? "Chess.com" : "Lichess";

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-[#10B981] shrink-0" />
            <span className="text-xs sm:text-sm font-semibold text-[#F8FAFC] truncate">
              {lang === "uz"
                ? `${brandName} o'yinlaringiz`
                : `Your ${brandName} Games`}
            </span>
          </div>
          {games.length > 0 && (
            <span className="font-mono text-[11px] text-[#94A3B8] shrink-0">
              {games.length} {lang === "uz" ? "ta yuklandi" : "loaded"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && username.trim()) {
                void fetchPage(username, "", false);
              }
            }}
            placeholder={
              lang === "uz"
                ? `${brandName} foydalanuvchi nomi`
                : `${brandName} username`
            }
            className="flex-1 min-w-0 h-10 px-3 rounded-md border border-[#252E3E] bg-[#0B0E13] text-xs sm:text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
          />
          <button
            type="button"
            disabled={loading || !username.trim()}
            onClick={() => void fetchPage(username, "", false)}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-md bg-[#10B981] hover:bg-[#059669] disabled:opacity-45 text-[#052E16] text-xs font-semibold shrink-0 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{loading ? (lang === "uz" ? "Yuklanmoqda..." : "Loading...") : lang === "uz" ? "Yuklash" : "Load"}</span>
          </button>
        </div>
      </div>

      {games.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === "uz"
                  ? "Raqib yoki debyut bo'yicha qidirish..."
                  : "Filter by opponent or opening..."
              }
              className="w-full h-9 pl-9 pr-3 rounded-md border border-[#232B38] bg-[#12161E] text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                ["all", lang === "uz" ? "Barchasi" : "All"],
                ["win", lang === "uz" ? "G'alaba" : "Wins"],
                ["loss", lang === "uz" ? "Mag'lubiyat" : "Losses"],
                ["draw", lang === "uz" ? "Durang" : "Draws"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setOutcomeFilter(key)}
                className={`h-9 px-2.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                  outcomeFilter === key
                    ? "border-[#10B981]/60 bg-[#10B981]/15 text-[#34D399]"
                    : "border-[#232B38] bg-[#12161E] text-[#94A3B8] hover:text-[#E2E8F0]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="px-3 py-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]"
        >
          {error}
        </div>
      )}

      {loading && games.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-[96px] rounded-lg border border-[#1E2532] bg-[#12161E] p-3 animate-pulse space-y-2"
            >
              <div className="h-3.5 w-3/4 rounded bg-[#1A2230]" />
              <div className="h-3 w-1/2 rounded bg-[#171E2B]" />
              <div className="h-7 w-full rounded bg-[#171E2B]" />
            </div>
          ))}
        </div>
      ) : games.length === 0 && !error ? (
        <div className="rounded-xl border border-[#232B38] bg-[#12161E] py-10 px-4 text-center space-y-2">
          <Globe className="w-8 h-8 text-[#475569] mx-auto" />
          <div className="text-sm font-medium text-[#E2E8F0]">
            {lang === "uz"
              ? `${brandName} profilingizni ulang`
              : `Connect your ${brandName} profile`}
          </div>
          <p className="text-xs text-[#94A3B8] max-w-sm mx-auto leading-relaxed">
            {lang === "uz"
              ? `Username kiriting — barcha o'ynagan o'yinlaringiz darhol chiqadi va istalganini 1 bosishda to'liq tahlil qilasiz.`
              : `Enter your username to list all your recent games and review any of them in one click.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredGames.map((g) => {
            const outcome = getOutcomeForUser(g, activeUser);
            const borderAccent =
              outcome === "win"
                ? "border-l-[#10B981]"
                : outcome === "loss"
                  ? "border-l-[#EF4444]"
                  : outcome === "draw"
                    ? "border-l-[#64748B]"
                    : "border-l-[#38BDF8]";
            const outcomeLabel =
              outcome === "win"
                ? lang === "uz"
                  ? "G'alaba"
                  : "Win"
                : outcome === "loss"
                  ? lang === "uz"
                    ? "Mag'lubiyat"
                    : "Loss"
                  : outcome === "draw"
                    ? lang === "uz"
                      ? "Durang"
                      : "Draw"
                    : "";
            const outcomeBadgeClass =
              outcome === "win"
                ? "bg-[#10B981]/15 text-[#34D399] border-[#10B981]/35"
                : outcome === "loss"
                  ? "bg-[#EF4444]/15 text-[#FCA5A5] border-[#EF4444]/35"
                  : "bg-[#1E2532] text-[#CBD5E1] border-[#2C3648]";

            return (
              <article
                key={g.id}
                className={`rounded-lg border border-[#232B38] border-l-[3px] ${borderAccent} bg-[#12161E] hover:border-[#2F3B4E] p-3 space-y-2 transition-colors`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                      <span>{g.white}</span>
                      {g.whiteRating ? (
                        <span className="font-mono font-normal text-[#94A3B8] ml-1">({g.whiteRating})</span>
                      ) : null}
                      <span className="text-[#64748B] mx-1.5">vs</span>
                      <span>{g.black}</span>
                      {g.blackRating ? (
                        <span className="font-mono font-normal text-[#94A3B8] ml-1">({g.blackRating})</span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#94A3B8]">
                      {g.timeControl && (
                        <span className="inline-flex items-center gap-1 capitalize">
                          <Clock className="w-3 h-3 text-[#64748B]" />
                          {g.timeControl}
                        </span>
                      )}
                      {g.date && <span>• {g.date}</span>}
                      {g.opening && <span className="truncate max-w-[190px]">• {g.opening}</span>}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="px-1.5 py-0.5 rounded bg-[#1A2230] font-mono text-[10px] font-bold text-[#F1F5F9]">
                      {g.result}
                    </span>
                    {outcomeLabel && (
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${outcomeBadgeClass}`}>
                        {outcomeLabel}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onOpenBoard(g.pgn, source)}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#CBD5E1] text-[11px] font-medium cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>{lang === "uz" ? "Doskada ochish" : "Open board"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAnalyzeGame(g.pgn, {
                        headline: `${g.white} — ${g.black}`,
                        result: g.result,
                        reason: g.opening || brandName,
                        source,
                      })
                    }
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-[11px] font-semibold cursor-pointer"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>{lang === "uz" ? "Tahlil qilish" : "Review"}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void fetchPage(activeUser, nextCursor, true)}
            className="inline-flex items-center gap-1.5 h-9 px-5 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] disabled:opacity-50 text-xs font-medium text-[#E2E8F0] cursor-pointer"
          >
            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {loadingMore
                ? lang === "uz"
                  ? "Yuklanmoqda..."
                  : "Loading..."
                : lang === "uz"
                  ? "Yana 50 ta o'yin yuklash"
                  : "Load 50 more games"}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
