"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BarChart3, Loader2, Search } from "lucide-react";
import { fetchExternalGamesPage } from "@/lib/api";
import type { ImportedGame, Language } from "@/lib/types";
import { CustomSelect } from "./CustomSelect";

export type GameActionResult = { ok: boolean; error?: string };
export type ReviewGame = (
  pgn: string,
  meta: { headline?: string; result?: string; reason?: string; source?: string }
) => void | GameActionResult | Promise<void | GameActionResult>;

interface ExternalGamesBrowserProps {
  source: "chesscom" | "lichess";
  lang: Language;
  onAnalyzeGame?: ReviewGame;
  onOpenBoard: (pgn: string, source: "chesscom" | "lichess") => void | GameActionResult;
}

type Outcome = "win" | "loss" | "draw" | "neutral";
type OutcomeFilter = "all" | "win" | "loss" | "draw";

const recentImports = new Map<ExternalGamesBrowserProps["source"], { username: string; games: ImportedGame[]; cursor: string; expiresAt: number }>();
const IMPORT_CACHE_MS = 5 * 60_000;

function getOutcome(game: ImportedGame, username: string): Outcome {
  const white = game.white.toLowerCase() === username.toLowerCase();
  const black = game.black.toLowerCase() === username.toLowerCase();
  if (!white && !black) return "neutral";
  if (game.result === "1/2-1/2") return "draw";
  if (game.result !== "1-0" && game.result !== "0-1") return "neutral";
  return (white && game.result === "1-0") || (black && game.result === "0-1") ? "win" : "loss";
}

export function ExternalGamesBrowser({ source, lang, onAnalyzeGame, onOpenBoard }: ExternalGamesBrowserProps) {
  const tr = (uz: string, en: string) => lang === "uz" ? uz : en;
  const platform = source === "chesscom" ? "Chess.com" : "Lichess";
  const rememberKey = `chessuz_ext_username_${source}_v1`;
  const [username, setUsername] = useState("");
  const [activeUser, setActiveUser] = useState("");
  const [games, setGames] = useState<ImportedGame[]>([]);
  const [cursor, setCursor] = useState("");
  const [loading, setLoading] = useState<"initial" | "more" | null>(null);
  const [error, setError] = useState("");
  const [gameError, setGameError] = useState<{ id: string; text: string } | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const previous = recentImports.get(source);
    if (previous && previous.expiresAt > Date.now()) {
      setUsername(previous.username);
      setActiveUser(previous.username);
      setGames(previous.games);
      setCursor(previous.cursor);
    } else {
      recentImports.delete(source);
      try { setUsername(localStorage.getItem(rememberKey) || ""); } catch {}
    }
    return () => pending.current?.abort();
  }, [rememberKey, source]);

  async function load(target: string, pageCursor = "") {
    const clean = target.trim();
    if (!clean || pending.current) return;
    if (!/^[A-Za-z0-9_-]{2,40}$/.test(clean)) {
      setError(tr("Foydalanuvchi nomini tekshiring. Profil havolasi o‘rniga nomini kiriting.", "Enter a valid username instead of the full profile link."));
      return;
    }

    const request = new AbortController();
    pending.current = request;
    setLoading(pageCursor ? "more" : "initial");
    setError("");
    setGameError(null);
    if (!pageCursor) {
      recentImports.delete(source);
      setGames([]);
      setActiveUser("");
      setCursor("");
      setSearch("");
      setOutcomeFilter("all");
    }
    try {
      const page = await fetchExternalGamesPage(source, clean, 25, pageCursor, request.signal);
      if (request.signal.aborted) return;
      setActiveUser(clean);
      const previous = pageCursor ? games : [];
      const merged = [...new Map([...previous, ...page.games].map((game) => [game.id, game])).values()];
      const next = page.hasMore && page.nextCursor !== pageCursor ? (page.nextCursor ?? "") : "";
      setGames(merged);
      setCursor(next);
      recentImports.set(source, { username: clean, games: merged, cursor: next, expiresAt: Date.now() + IMPORT_CACHE_MS });
      try { localStorage.setItem(rememberKey, clean); } catch {}
    } catch (caught) {
      if (request.signal.aborted) return;
      const message = caught instanceof Error ? caught.message.toLowerCase() : "";
      if (message.includes("not found") || message.includes("status 404")) {
        setError(tr(`${platform} profili topilmadi. Nomni tekshirib qayta urinib ko‘ring.`, `${platform} profile not found. Check the username and try again.`));
      } else if (message.includes("429")) {
        setError(tr(`${platform} vaqtincha so‘rovlarni chekladi. Birozdan keyin urinib ko‘ring.`, `${platform} is limiting requests. Try again shortly.`));
      } else {
        setError(tr(`${platform} partiyalarini yuklab bo‘lmadi. Qayta urinib ko‘ring.`, `Could not load ${platform} games. Try again.`));
      }
    } finally {
      if (pending.current === request) {
        pending.current = null;
        if (!request.signal.aborted) setLoading(null);
      }
    }
  }

  async function openGame(game: ImportedGame, review: boolean) {
    if (reviewing) return;
    setGameError(null);
    if (review) setReviewing(game.id);
    try {
      const result = review && onAnalyzeGame
        ? await onAnalyzeGame(game.pgn, {
            headline: `${game.white} — ${game.black}`, result: game.result,
            reason: game.opening || platform, source,
          })
        : onOpenBoard(game.pgn, source);
      if (result && !result.ok) throw new Error("invalid PGN");
    } catch {
      setGameError({ id: game.id, text: tr("Bu partiya ochilmadi. Boshqa partiyani tanlang yoki qayta urinib ko‘ring.", "Could not open this game. Try again or choose another one.") });
    } finally {
      if (review) setReviewing(null);
    }
  }

  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibleGames = games.filter((game) => {
    const text = [game.white, game.black, game.opening, game.timeControl, game.date].join(" ").toLowerCase();
    return (outcomeFilter === "all" || getOutcome(game, activeUser) === outcomeFilter) && terms.every((term) => text.includes(term));
  });

  return (
    <div className="external-workspace">
      <form className="import-panel external-search" onSubmit={(event) => { event.preventDefault(); void load(username); }}>
        <label className="import-label">
          {tr(`${platform} foydalanuvchi nomi`, `${platform} username`)}
          <input className="play-input" value={username} onChange={(event) => setUsername(event.target.value)}
            required maxLength={40} spellCheck={false} autoCapitalize="none" autoComplete="off"
            disabled={loading === "initial"} />
        </label>
        <button className="play-action" type="submit" disabled={!username.trim() || !!loading}>
          {loading === "initial" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
          {loading === "initial" ? tr("Yuklanmoqda…", "Loading…") : tr("Partiyalarni topish", "Find games")}
        </button>
      </form>

      {error && <p role="alert" className="play-error">{error}</p>}
      {loading === "initial" && <p className="import-muted" role="status">{tr(`${platform} partiyalari qidirilmoqda…`, `Finding games on ${platform}…`)}</p>}
      {activeUser && !loading && games.length === 0 &&
        <p className="import-muted" role="status">{tr("Bu profilda yuklanadigan partiya topilmadi.", "No importable games were found for this profile.")}</p>}

      {games.length > 0 && (
        <>
          <div className="external-filters">
            <input className="play-input" type="search" aria-label={tr("Yuklangan partiyalardan qidirish", "Search loaded games")}
              placeholder={tr("Raqib yoki ochilish", "Opponent or opening")} value={search} onChange={(event) => setSearch(event.target.value)} />
            <CustomSelect<OutcomeFilter>
              ariaLabel={tr("Natija", "Result")}
              value={outcomeFilter}
              onChange={(next) => setOutcomeFilter(next)}
              align="right"
              options={[
                { value: "all", label: tr("Barcha natijalar", "All results") },
                { value: "win", label: tr("G‘alaba", "Wins") },
                { value: "loss", label: tr("Mag‘lubiyat", "Losses") },
                { value: "draw", label: tr("Durang", "Draws") },
              ]}
            />
          </div>
          <p className="import-muted" role="status">{tr(`${visibleGames.length} ta partiya · @${activeUser}`, `${visibleGames.length} games · @${activeUser}`)}</p>
          {visibleGames.length === 0 ? (
            <div className="import-panel external-empty">
              <p>{tr("Bu qidiruvga mos partiya yo‘q.", "No games match these filters.")}</p>
              <button type="button" className="analysis-button" onClick={() => { setSearch(""); setOutcomeFilter("all"); }}>
                {tr("Filtrlarni tozalash", "Clear filters")}
              </button>
            </div>
          ) : <div className="library-list">{visibleGames.map((game) => {
            const outcome = getOutcome(game, activeUser);
            return <article className="library-game external-game" key={game.id}>
              <div className="library-game-info">
                <h2>{game.white} — {game.black}</h2>
                <p className="library-game-meta">{[game.opening, game.timeControl, game.date].filter(Boolean).join(" · ")}</p>
                <div className="library-badges">
                  {game.result && game.result !== "*" && <span className="library-result">{game.result}</span>}
                  {outcome !== "neutral" && <span data-outcome={outcome}>
                    {{ win: tr("G‘alaba", "Win"), loss: tr("Mag‘lubiyat", "Loss"), draw: tr("Durang", "Draw") }[outcome]}
                  </span>}
                </div>
                {gameError?.id === game.id && <p className="play-error" role="alert">{gameError.text}</p>}
              </div>
              <div className="external-game-actions">
                <button type="button" className={onAnalyzeGame ? "analysis-button" : "play-action"} disabled={!!reviewing}
                  onClick={() => void openGame(game, false)}>
                  {tr("Doskada ochish", "Open board")}<ArrowUpRight aria-hidden="true" />
                </button>
                {onAnalyzeGame && <button type="button" className="play-action" disabled={!!reviewing}
                  onClick={() => void openGame(game, true)}>
                  <BarChart3 aria-hidden="true" />{tr("To‘liq tahlil", "Full review")}
                </button>}
              </div>
            </article>;
          })}</div>}
        </>
      )}

      {cursor && <button className="analysis-button library-load" type="button" disabled={!!loading}
        onClick={() => void load(activeUser, cursor)}>{loading === "more" ? tr("Yuklanmoqda…", "Loading…") : tr("Yana yuklash", "Load more")}</button>}
    </div>
  );
}
