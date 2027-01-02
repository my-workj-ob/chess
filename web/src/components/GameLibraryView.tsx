"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { CustomSelect } from "./CustomSelect";
import {
  Check,
  Download,
  FolderOpen,
  Pencil,
  ArrowUpRight,
  Ellipsis,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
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
import { ExternalGamesBrowser, type GameActionResult, type ReviewGame } from "./ExternalGamesBrowser";
import { MiniBoardSVG } from "./MiniBoardSVG";

interface GameLibraryViewProps {
  lang: Language;
  userId?: string;
  activeGameId?: string | null;
  onOpenGame: (record: SavedGameRecord) => void;
  onOpenImport: () => void;
  onAnalyzeExternalGame: ReviewGame;
  onOpenExternalBoard: (pgn: string, source: "chesscom" | "lichess") => void | GameActionResult;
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
  const [restored, setRestored] = useState(false);
  const listRequest = useRef<AbortController | null>(null);
  const openRequest = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("opened");

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [lastDeleted, setLastDeleted] = useState<GameSummaryItem | null>(null);

  const queryKey = `mirachess_library_query_${userId ?? "guest"}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(queryKey) || "{}");
      if (typeof saved.search === "string") {
        setSearch(saved.search);
        setDebouncedSearch(saved.search.trim());
      }
      if (["all", "favorites", "analyzed", "unfinished", "imported", "trash"].includes(saved.filter)) setFilter(saved.filter);
      if (["opened", "updated", "created", "accuracy"].includes(saved.sort)) setSort(saved.sort);
      if (["saved", "chesscom", "lichess"].includes(saved.sourceTab)) setSourceTab(saved.sourceTab);
    } catch {}
    setRestored(true);
    return () => {
      openRequest.current?.abort();
      openRequest.current = null;
    };
  }, [queryKey]);

  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(queryKey, JSON.stringify({ search, filter, sort, sourceTab }));
    } catch {}
  }, [queryKey, restored, search, filter, sort, sourceTab]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadPage = useCallback(async (cursor?: string, quiet = false) => {
    if (!userId || sourceTab !== "saved") {
      setLoading(false);
      return;
    }
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    const { signal } = controller;
    setLoading(!cursor && !quiet);
    setLoadingMore(!!cursor);
    setError(null);
    try {
      const result = await listLibraryGames({
        search: debouncedSearch || undefined, filter: filter === "all" ? undefined : filter, sort, limit: 20, cursor,
      }, signal);
      if (signal.aborted) return;
      setItems((previous) => {
        if (!cursor) return result.items;
        const loaded = new Set(previous.map((item) => item.id));
        return [...previous, ...result.items.filter((item) => !loaded.has(item.id))];
      });
      setTotalCount(result.totalCount);
      setNextCursor(result.nextCursor);
      setHasMore(result.hasMore);
    } catch {
      if (!signal.aborted) setError(lang === "uz" ? "Partiyalar ro‘yxati yuklanmadi." : "Could not load your games.");
    } finally {
      if (!signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [userId, sourceTab, debouncedSearch, filter, sort, lang]);

  useEffect(() => {
    if (!restored) return;
    void loadPage();
    return () => listRequest.current?.abort();
  }, [loadPage, restored]);

  const handleOpen = async (id: string) => {
    if (openRequest.current) return;
    const request = new AbortController();
    openRequest.current = request;
    setOpeningId(id);
    setError(null);
    try {
      const full = await fetchLibraryGame(id, request.signal);
      if (!request.signal.aborted) onOpenGame(full);
    } catch {
      if (!request.signal.aborted) setError(lang === "uz" ? "Partiyani tahlilga ochib bo‘lmadi." : "Could not open the game for analysis.");
    } finally {
      if (!request.signal.aborted) {
        openRequest.current = null;
        setOpeningId(null);
      }
    }
  };

  const changeGame = async (id: string, action: () => Promise<unknown>, onSuccess?: () => void) => {
    if (mutation.current) return;
    mutation.current = true;
    setMutatingId(id);
    setError(null);
    try {
      await action();
      onSuccess?.();
      await refreshList.current();
    } catch {
      setError(lang === "uz" ? "O‘zgarishni saqlab bo‘lmadi." : "Could not save the change.");
    } finally {
      mutation.current = false;
      setMutatingId(null);
    }
  };

  const refreshList = useRef(() => loadPage(undefined, true));
  useEffect(() => {
    refreshList.current = () => loadPage(undefined, true);
  }, [loadPage]);

  const handleToggleFavorite = (item: GameSummaryItem) =>
    changeGame(item.id, () => patchLibraryGame(item.id, { isFavorite: !item.isFavorite }));

  const handleSaveRename = (id: string) => {
    const title = renameText.trim();
    if (title) return changeGame(id, () => patchLibraryGame(id, { title }), () => setRenamingId(null));
  };

  const handleDelete = (item: GameSummaryItem) =>
    changeGame(item.id, () => deleteLibraryGame(item.id), () => setLastDeleted(item));

  const handleRestore = (id: string) =>
    changeGame(id, () => restoreLibraryGame(id), () => setLastDeleted(null));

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
    } catch {
      setError(lang === "uz" ? "PGN faylini tayyorlab bo‘lmadi." : "Could not export the PGN.");
    }
  };

  const filters: Array<{ key: FilterKey; uz: string; en: string }> = [
    { key: "all", uz: "Barchasi", en: "All" },
    { key: "favorites", uz: "Sevimlilar", en: "Favorites" },
    { key: "analyzed", uz: "Tahlil qilingan", en: "Reviewed" },
    { key: "unfinished", uz: "Qisman tahlil qilingan", en: "Partially reviewed" },
    { key: "imported", uz: "Yuklangan", en: "Imported" },
    { key: "trash", uz: "Savat", en: "Trash" },
  ];

  const tr = (uz: string, en: string) => lang === "uz" ? uz : en;
  const hasQuery = Boolean(search.trim()) || filter !== "all";
  const resetQuery = () => {
    setSearch("");
    setDebouncedSearch("");
    setFilter("all");
  };

  return (
    <main className="analysis-scroll">
      <div className="library-workspace">
        <header className="library-heading">
          <h1>{tr("O‘yinlarim", "My games")}</h1>
          <button type="button" className="play-action" onClick={onOpenImport}>
            <Upload aria-hidden="true" />{tr("Partiya yuklash", "Import game")}
          </button>
        </header>

        <nav className="library-sources" aria-label={tr("Partiyalar manbasi", "Game sources")}>
          {([["saved", tr("Saqlangan", "Saved")], ["chesscom", "Chess.com"], ["lichess", "Lichess"]] as const)
            .map(([key, label]) => (
              <button key={key} type="button" aria-pressed={sourceTab === key} onClick={() => {
                if (key !== "saved") {
                  openRequest.current?.abort();
                  openRequest.current = null;
                  setOpeningId(null);
                }
                setSourceTab(key);
              }}>{label}</button>
            ))}
        </nav>

        {sourceTab !== "saved" ? (
          <ExternalGamesBrowser key={sourceTab} source={sourceTab} lang={lang}
            onAnalyzeGame={onAnalyzeExternalGame} onOpenBoard={onOpenExternalBoard} />
        ) : (
          <>
            <section className="library-controls" aria-label={tr("Partiyalarni qidirish va saralash", "Find and sort games")}>
              <div className="library-search">
                <Search aria-hidden="true" />
                <input type="search" className="play-input" value={search} maxLength={160}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label={tr("Partiya qidirish", "Search games")}
                  placeholder={tr("Partiya nomi, o‘yinchi yoki ochilish", "Game title, player or opening")} />
                {search && <button type="button" className="analysis-button" onClick={() => { setSearch(""); setDebouncedSearch(""); }}
                  aria-label={tr("Qidiruvni tozalash", "Clear search")}><X aria-hidden="true" /></button>}
              </div>
              <div className="library-select">
                <span>{tr("Filtr", "Filter")}</span>
                <CustomSelect<FilterKey>
                  ariaLabel={tr("Filtr", "Filter")}
                  value={filter}
                  onChange={(next) => setFilter(next)}
                  options={filters.map((item) => ({ value: item.key, label: lang === "uz" ? item.uz : item.en }))}
                />
              </div>
              <div className="library-select">
                <span>{tr("Saralash", "Sort")}</span>
                <CustomSelect<SortKey>
                  ariaLabel={tr("Saralash", "Sort")}
                  value={sort}
                  onChange={(next) => setSort(next)}
                  align="right"
                  options={[
                    { value: "opened", label: tr("Oxirgi ochilgan", "Recently opened") },
                    { value: "updated", label: tr("Oxirgi yangilangan", "Recently updated") },
                    { value: "created", label: tr("Eng yangi", "Newest") },
                    { value: "accuracy", label: tr("Aniqlik bo‘yicha", "By accuracy") },
                  ]}
                />
              </div>
            </section>

            {lastDeleted && filter !== "trash" && (
              <div className="library-notice" role="status">
                <span>{tr(`«${lastDeleted.title}» savatga o‘tkazildi.`, `“${lastDeleted.title}” moved to Trash.`)}</span>
                <button type="button" className="analysis-button" disabled={!!mutatingId} onClick={() => void handleRestore(lastDeleted.id)}>
                  <RotateCcw aria-hidden="true" /> {tr("Qaytarish", "Undo")}
                </button>
              </div>
            )}

            {error && (
              <div className="library-notice play-error" role="alert">
                <span>{error}</span>
                <button type="button" className="analysis-button" onClick={() => void loadPage()}>
                  {tr("Yangilash", "Refresh")}
                </button>
              </div>
            )}

            <p className="library-count" role="status">
              {loading ? tr("Yuklanmoqda…", "Loading…") : !userId ? tr("Saqlangan partiyalar", "Saved games")
                : tr(`${totalCount} ta partiya`, `${totalCount} ${totalCount === 1 ? "game" : "games"}`)}
            </p>

            {loading ? (
              <div className="library-list" aria-hidden="true">
                {[0, 1, 2].map((key) => <div className="library-placeholder" key={key} />)}
              </div>
            ) : items.length === 0 ? (
              <section className="library-empty">
                <FolderOpen aria-hidden="true" />
                <h2>{error ? tr("Partiyalarni yuklab bo‘lmadi", "Could not load games")
                  : search.trim() ? tr("Qidiruv bo‘yicha partiya topilmadi", "No matching games")
                  : filter === "trash" ? tr("Savat bo‘sh", "Trash is empty")
                  : hasQuery ? tr("Bu filtrda partiya yo‘q", "No games in this filter")
                  : tr("Hali saqlangan partiya yo‘q", "No saved games yet")}</h2>
                {!error && (hasQuery
                  ? <button type="button" className="analysis-button" onClick={resetQuery}>{tr("Barcha partiyalarni ko‘rish", "Show all games")}</button>
                  : <button type="button" className="play-action" onClick={onOpenImport}><Upload aria-hidden="true" />{tr("Partiya yuklash", "Import game")}</button>)}
              </section>
            ) : (
              <div className="library-list">
                {items.map((item) => {
                  const inTrash = filter === "trash";
                  const opening = openingId === item.id;
                  const changing = mutatingId === item.id;
                  const date = item.gameDate || new Date(item.updatedAt).toLocaleDateString(lang === "uz" ? "uz-UZ" : "en");
                  const players = [item.whitePlayer, item.blackPlayer].filter(Boolean).join(" — ");
                  const status = item.analysisStatus === "complete" ? tr("Tahlil qilingan", "Reviewed")
                    : item.analysisStatus === "partial" ? tr("Qisman tahlil qilingan", "Partially reviewed")
                    : tr("Tahlil qilinmagan", "Not reviewed");
                  return (
                    <article key={item.id} className="library-game" data-active={activeGameId === item.id}>
                      <div className="library-preview"><MiniBoardSVG fen={item.previewFen} size={76} flipped={item.boardOrientation === "b"} /></div>
                      <div className="library-game-info">
                        {renamingId === item.id ? (
                          <form className="library-rename" onSubmit={(event) => { event.preventDefault(); void handleSaveRename(item.id); }}>
                            <input className="play-input" value={renameText} maxLength={120} autoFocus required
                              aria-label={tr("Partiya nomi", "Game title")} onChange={(event) => setRenameText(event.target.value)}
                              onKeyDown={(event) => { if (event.key === "Escape") setRenamingId(null); }} />
                            <button type="submit" className="analysis-button" disabled={changing}
                              aria-label={tr("Nomni saqlash", "Save title")}><Check aria-hidden="true" /></button>
                          </form>
                        ) : <h2>{item.title}</h2>}
                        {players && players !== item.title && <p className="library-players">{players}</p>}
                        <p className="library-game-meta">
                          {[item.openingName, date, tr(`${Math.ceil(item.plyCount / 2)} yurish`, `${Math.ceil(item.plyCount / 2)} moves`)].filter(Boolean).join(" · ")}
                        </p>
                        <div className="library-badges">
                          {item.result && item.result !== "*" && <span className="library-result">{item.result}</span>}
                          <span data-status={item.analysisStatus}>{status}</span>
                          {item.isFavorite && <Star className="library-star" aria-label={tr("Sevimli", "Favorite")} />}
                        </div>
                      </div>
                      <div className="library-game-actions">
                        {inTrash ? (
                          <button type="button" className="analysis-button" disabled={changing} onClick={() => void handleRestore(item.id)}>
                            <RotateCcw aria-hidden="true" />{tr("Tiklash", "Restore")}
                          </button>
                        ) : (
                          <>
                            <button type="button" className="play-action" disabled={!!openingId || changing}
                              onClick={() => void handleOpen(item.id)}>
                              {opening ? tr("Ochilmoqda…", "Opening…") : tr("Tahlilga ochish", "Open analysis")}
                              <ArrowUpRight aria-hidden="true" />
                            </button>
                            <details className="library-more">
                              <summary className="analysis-button" aria-label={tr(`«${item.title}» amallari`, `Actions for ${item.title}`)}>
                                <Ellipsis aria-hidden="true" />
                              </summary>
                              <div className="library-menu" onClick={(event) => {
                                if ((event.target as Element).closest("button")) event.currentTarget.closest("details")?.removeAttribute("open");
                              }}>
                                <button type="button" disabled={changing} onClick={() => void handleToggleFavorite(item)}>
                                  <Star aria-hidden="true" />{item.isFavorite ? tr("Sevimlilardan olish", "Remove favorite") : tr("Sevimlilarga qo‘shish", "Add favorite")}
                                </button>
                                <button type="button" disabled={changing} onClick={() => { setRenamingId(item.id); setRenameText(item.title); }}>
                                  <Pencil aria-hidden="true" />{tr("Nomini o‘zgartirish", "Rename")}
                                </button>
                                <button type="button" onClick={() => void handleExportPGN(item)}>
                                  <Download aria-hidden="true" />{tr("PGN yuklab olish", "Export PGN")}
                                </button>
                                <button type="button" disabled={changing} onClick={() => void handleDelete(item)}>
                                  <Trash2 aria-hidden="true" />{tr("Savatga o‘tkazish", "Move to Trash")}
                                </button>
                              </div>
                            </details>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {hasMore && nextCursor && !loading && (
              <button type="button" className="analysis-button library-load" disabled={loadingMore}
                onClick={() => void loadPage(nextCursor)}>
                {loadingMore ? tr("Yuklanmoqda…", "Loading…") : tr("Yana yuklash", "Load more")}
              </button>
            )}
          </>
        )}
      </div>
    </main>
  );
}
