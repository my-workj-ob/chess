"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Download,
  FolderOpen,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import {
  deleteLibraryGame,
  fetchLibraryGame,
  listLibraryGames,
  patchLibraryGame,
  restoreLibraryGame,
  type GameSummaryItem,
  type SavedGameRecord,
} from "@/lib/libraryApi";
import { exportTreeToPGN, normalizeTreeData } from "@/lib/moveTree";
import type { Language } from "@/lib/types";
import { ExternalGamesBrowser } from "./ExternalGamesBrowser";
import { MiniBoardSVG } from "./MiniBoardSVG";

interface GameLibraryViewProps {
  lang: Language;
  userId?: string;
  activeGameId?: string | null;
  onOpenGame: (record: SavedGameRecord) => void;
  onOpenImport: () => void;
  onAnalyzeExternalGame: (
    pgn: string,
    meta: { headline?: string; result?: string; reason?: string; source?: string }
  ) => void;
  onOpenExternalBoard: (pgn: string, source: "chesscom" | "lichess") => void;
}

type LibrarySourceTab = "saved" | "chesscom" | "lichess";
type FilterKey = "all" | "favorites" | "analyzed" | "unfinished" | "imported" | "trash";
type SortKey = "opened" | "updated" | "created" | "accuracy";

export function GameLibraryView({
  lang,
  userId,
  activeGameId,
  onOpenGame,
  onOpenImport,
  onAnalyzeExternalGame,
  onOpenExternalBoard,
}: GameLibraryViewProps) {
  const [sourceTab, setSourceTab] = useState<LibrarySourceTab>("saved");
  const [items, setItems] = useState<GameSummaryItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("opened");

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [lastDeleted, setLastDeleted] = useState<GameSummaryItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadPage = useCallback(
    async (cursor?: string, append = false) => {
      if (!userId) {
        return;
      }
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await listLibraryGames({
          search: debouncedSearch || undefined,
          filter: filter === "all" ? undefined : filter,
          sort,
          limit: 20,
          cursor,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotalCount(res.totalCount);
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load games");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [userId, debouncedSearch, filter, sort]
  );

  useEffect(() => {
    void loadPage(undefined, false);
  }, [loadPage]);

  const handleOpen = async (id: string) => {
    setOpeningId(id);
    setError(null);
    try {
      const full = await fetchLibraryGame(id);
      onOpenGame(full);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to open game");
    } finally {
      setOpeningId(null);
    }
  };

  const handleToggleFavorite = async (item: GameSummaryItem) => {
    const nextFav = !item.isFavorite;
    setItems((prev) => prev.map((g) => (g.id === item.id ? { ...g, isFavorite: nextFav } : g)));
    try {
      await patchLibraryGame(item.id, { isFavorite: nextFav });
    } catch {
      setItems((prev) => prev.map((g) => (g.id === item.id ? { ...g, isFavorite: item.isFavorite } : g)));
    }
  };

  const handleSaveRename = async (id: string) => {
    const clean = renameText.trim();
    if (!clean) {
      setRenamingId(null);
      return;
    }
    setItems((prev) => prev.map((g) => (g.id === id ? { ...g, title: clean } : g)));
    setRenamingId(null);
    try {
      await patchLibraryGame(id, { title: clean });
    } catch {}
  };

  const handleDelete = async (item: GameSummaryItem) => {
    setItems((prev) => prev.filter((g) => g.id !== item.id));
    setTotalCount((c) => Math.max(0, c - 1));
    setLastDeleted(item);
    try {
      await deleteLibraryGame(item.id);
    } catch {
      void loadPage(undefined, false);
    }
  };

  const handleRestore = async (id: string) => {
    try {
      await restoreLibraryGame(id);
      setLastDeleted(null);
      void loadPage(undefined, false);
    } catch {}
  };

  const handleExportPGN = async (item: GameSummaryItem) => {
    try {
      const full = await fetchLibraryGame(item.id);
      const tree = normalizeTreeData(full.tree);
      const pgn = exportTreeToPGN(
        tree,
        {
          Event: full.tournament || full.title,
          White: full.whitePlayer || "White",
          Black: full.blackPlayer || "Black",
          Result: full.result || "*",
          Date: full.gameDate || "",
        },
        full.result || "*"
      );
      const blob = new Blob([pgn], { type: "application/x-chess-pgn;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(full.title || "mirachess-game").replace(/[^a-zA-Z0-9_-]+/g, "_")}.pgn`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {}
  };

  const filters: Array<{ key: FilterKey; uz: string; en: string }> = [
    { key: "all", uz: "Barchasi", en: "All" },
    { key: "favorites", uz: "Sevimlilar", en: "Favorites" },
    { key: "analyzed", uz: "Tahlil qilingan", en: "Reviewed" },
    { key: "unfinished", uz: "Tugallanmagan", en: "In Progress" },
    { key: "imported", uz: "Yuklangan", en: "Imported" },
    { key: "trash", uz: "Savat", en: "Trash" },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-[1040px] w-full mx-auto px-3 sm:px-5 py-3 sm:py-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold text-[#F8FAFC]">
              {lang === "uz" ? "O'yinlarim" : "My Games"}
              <span className="ml-2 text-xs font-mono font-normal text-[#94A3B8]">
                ({totalCount})
              </span>
            </h1>
          </div>
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#F1F5F9] text-xs font-medium cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[#10B981]" />
            <span>{lang === "uz" ? "PGN / FEN yuklash" : "Import PGN / FEN"}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg border border-[#232B38] bg-[#0F131A]">
          {(
            [
              ["saved", lang === "uz" ? `Saqlangan (${totalCount})` : `Saved (${totalCount})`],
              ["chesscom", "Chess.com"],
              ["lichess", "Lichess"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSourceTab(key)}
              className={`h-9 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                sourceTab === key
                  ? "bg-[#10B981] text-[#052E16]"
                  : "text-[#CBD5E1] hover:bg-[#18202D] hover:text-[#F8FAFC]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {sourceTab === "chesscom" || sourceTab === "lichess" ? (
          <ExternalGamesBrowser
            source={sourceTab}
            lang={lang}
            onAnalyzeGame={onAnalyzeExternalGame}
            onOpenBoard={onOpenExternalBoard}
          />
        ) : (
        <>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === "uz"
                  ? "Nom, o'yinchi, ochilish yoki izoh bo'yicha qidirish..."
                  : "Search by title, player, opening, or notes..."
              }
              className="w-full h-9 pl-9 pr-3 rounded-md border border-[#232B38] bg-[#12161E] text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
            />
          </div>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="h-9 px-3 rounded-md border border-[#232B38] bg-[#12161E] text-xs text-[#E2E8F0] focus:outline-none focus:border-[#10B981] cursor-pointer"
          >
            <option value="opened">{lang === "uz" ? "Oxirgi ochilgan" : "Recently opened"}</option>
            <option value="updated">{lang === "uz" ? "Oxirgi yangilangan" : "Recently updated"}</option>
            <option value="created">{lang === "uz" ? "Eng yangi" : "Newest"}</option>
            <option value="accuracy">{lang === "uz" ? "Aniqlik bo'yicha" : "By accuracy"}</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`h-8 px-3 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                filter === f.key
                  ? "border-[#10B981]/60 bg-[#10B981]/15 text-[#34D399]"
                  : "border-[#232B38] bg-[#12161E] text-[#94A3B8] hover:text-[#E2E8F0]"
              }`}
            >
              {lang === "uz" ? f.uz : f.en}
            </button>
          ))}
        </div>

        {lastDeleted && filter !== "trash" && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#2A3447] bg-[#151B25] text-xs">
            <span className="text-[#CBD5E1] truncate">
              {lang === "uz" ? `"${lastDeleted.title}" savatga o'tkazildi.` : `"${lastDeleted.title}" moved to Trash.`}
            </span>
            <button
              type="button"
              onClick={() => void handleRestore(lastDeleted.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#10B981]/15 border border-[#10B981]/40 text-[#34D399] font-semibold shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{lang === "uz" ? "Qaytarish" : "Undo"}</span>
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadPage(undefined, false)}
              className="px-2 py-1 rounded border border-[#EF4444]/40 hover:bg-[#EF4444]/20 cursor-pointer"
            >
              {lang === "uz" ? "Qayta urinish" : "Retry"}
            </button>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-[104px] rounded-lg border border-[#1E2532] bg-[#12161E] p-3 animate-pulse flex gap-3"
              >
                <div className="w-16 h-16 rounded bg-[#1A2230] shrink-0" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-3.5 w-2/3 rounded bg-[#1A2230]" />
                  <div className="h-3 w-1/2 rounded bg-[#171E2B]" />
                  <div className="h-3 w-1/3 rounded bg-[#171E2B]" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-[#232B38] bg-[#12161E] py-12 px-4 text-center space-y-2.5">
            <FolderOpen className="w-8 h-8 text-[#475569] mx-auto" />
            <div className="text-sm font-medium text-[#E2E8F0]">
              {filter === "trash"
                ? lang === "uz"
                  ? "Savat bo'sh"
                  : "Trash is empty"
                : lang === "uz"
                  ? "Hali saqlangan o'yinlar yo'q"
                  : "No saved games yet"}
            </div>
            <p className="text-xs text-[#94A3B8] max-w-xs mx-auto leading-relaxed">
              {lang === "uz"
                ? "O'ynagan yoki tahlil qilgan har bir o'yiningiz avtomatik ravishda shu yerda saqlanadi."
                : "Every game you play or review is saved automatically right here."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {items.map((item) => {
              const isSelected = activeGameId === item.id;
              const moveCount = Math.ceil(item.plyCount / 2);
              const dateText =
                item.gameDate || new Date(item.updatedAt).toLocaleDateString();

              return (
                <article
                  key={item.id}
                  className={`rounded-lg border p-3 flex gap-3 transition-colors ${
                    isSelected
                      ? "border-[#10B981]/50 bg-[#141C24]"
                      : "border-[#232B38] bg-[#12161E] hover:border-[#2F3B4E]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => filter !== "trash" && void handleOpen(item.id)}
                    className="cursor-pointer shrink-0 self-center"
                    aria-label={item.title}
                  >
                    <MiniBoardSVG fen={item.previewFen} size={68} />
                  </button>

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                    <div className="flex items-start justify-between gap-1.5">
                      {renamingId === item.id ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                          <input
                            type="text"
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSaveRename(item.id);
                              if (e.key === "Escape") setRenamingId(null);
                            }}
                            className="flex-1 min-w-0 h-7 px-2 rounded border border-[#10B981] bg-[#0B0E13] text-xs text-[#F8FAFC]"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveRename(item.id)}
                            className="h-7 w-7 flex items-center justify-center rounded bg-[#10B981] text-[#052E16] cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => filter !== "trash" && void handleOpen(item.id)}
                          className="text-left text-xs font-semibold text-[#F8FAFC] hover:text-[#34D399] truncate cursor-pointer"
                        >
                          {item.title}
                        </button>
                      )}

                      <span className="px-1.5 py-0.5 rounded bg-[#1A2230] font-mono text-[10px] font-semibold text-[#E2E8F0] shrink-0">
                        {item.result}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#94A3B8]">
                      <span className="truncate">
                        {item.openingName ? `${item.openingName} • ` : ""}
                        {moveCount} {lang === "uz" ? "yurish" : "moves"} • {dateText}
                      </span>
                      {item.analysisStatus === "complete" ? (
                        <span className="px-1.5 py-0.5 rounded bg-[#10B981]/15 border border-[#10B981]/35 text-[10px] font-medium text-[#34D399] whitespace-nowrap">
                          {lang === "uz" ? "Tahlil qilingan" : "Reviewed"}
                          {item.whiteAccuracy !== undefined ? ` • ${item.whiteAccuracy.toFixed(0)}%` : ""}
                        </span>
                      ) : item.analysisStatus === "partial" ? (
                        <span className="px-1.5 py-0.5 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-[10px] font-medium text-[#FBBF24] whitespace-nowrap">
                          {lang === "uz" ? "Qisman" : "Partial"} {item.analyzedPlies}/{item.plyCount}
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-[#1B2230] text-[10px] text-[#94A3B8] whitespace-nowrap">
                          {lang === "uz" ? "Tahlil qilinmagan" : "Not reviewed"}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1 pt-0.5">
                        {filter === "trash" ? (
                          <button
                            type="button"
                            onClick={() => void handleRestore(item.id)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-[#10B981]/40 bg-[#10B981]/15 text-[11px] font-semibold text-[#34D399] cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{lang === "uz" ? "Tiklash" : "Restore"}</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleFavorite(item)}
                              className={`h-7 w-7 flex items-center justify-center rounded border cursor-pointer ${
                                item.isFavorite
                                  ? "border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FBBF24]"
                                  : "border-[#252E3E] bg-[#151B25] text-[#64748B] hover:text-[#CBD5E1]"
                              }`}
                              title={lang === "uz" ? "Sevimlilar" : "Favorite"}
                            >
                              <Star className="w-3.5 h-3.5" fill={item.isFavorite ? "currentColor" : "none"} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(item.id);
                                setRenameText(item.title);
                              }}
                              className="h-7 w-7 flex items-center justify-center rounded border border-[#252E3E] bg-[#151B25] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                              title={lang === "uz" ? "Nomini o'zgartirish" : "Rename"}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleExportPGN(item)}
                              className="h-7 w-7 flex items-center justify-center rounded border border-[#252E3E] bg-[#151B25] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                              title={lang === "uz" ? "PGN yuklab olish" : "Export PGN"}
                            >
                              <Download className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item)}
                              className="h-7 w-7 flex items-center justify-center rounded border border-[#252E3E] bg-[#151B25] text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                              title={lang === "uz" ? "O'chirish" : "Delete"}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={openingId === item.id}
                              onClick={() => void handleOpen(item.id)}
                              className="inline-flex items-center gap-1 h-7 px-2 rounded bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-[11px] font-semibold cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>{lang === "uz" ? "Ochish" : "Open"}</span>
                            </button>
                          </>
                        )}
                    </div>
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
              onClick={() => void loadPage(nextCursor, true)}
              className="h-9 px-5 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs font-medium text-[#E2E8F0] cursor-pointer"
            >
              {loadingMore
                ? lang === "uz"
                  ? "Yuklanmoqda..."
                  : "Loading..."
                : lang === "uz"
                  ? "Yana yuklash"
                  : "Load more"}
            </button>
          </div>
        )}
        </>
        )}
      </div>
    </div>
  );
}
