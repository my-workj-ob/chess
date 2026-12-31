"use client";

import React, { useState } from "react";
import { BarChart3, Download, Globe, Loader2 } from "lucide-react";
import { fetchExternalGamesPage } from "@/lib/api";
import { DICTIONARY, PRESET_ITEMS } from "@/lib/i18n";
import type { ImportedGame, Language } from "@/lib/types";

interface ImportViewProps {
  lang: Language;
  onLoadPgn: (pgn: string, source?: string) => { ok: boolean; error?: string };
  onLoadFen: (fen: string) => { ok: boolean; error?: string };
  onAnalyzePgn?: (
    pgn: string,
    meta: { headline?: string; result?: string; reason?: string; source?: string }
  ) => void;
}

type ImportTab = "external" | "pgn" | "fen" | "presets";

export function ImportView({
  lang,
  onLoadPgn,
  onLoadFen,
  onAnalyzePgn,
}: ImportViewProps) {
  const t = DICTIONARY[lang];
  const [tab, setTab] = useState<ImportTab>("external");
  const [pgnText, setPgnText] = useState("");
  const [fenText, setFenText] = useState("");
  const [source, setSource] = useState<"chesscom" | "lichess">("chesscom");
  const [username, setUsername] = useState("");
  const [loadingExt, setLoadingExt] = useState(false);
  const [loadingMoreExt, setLoadingMoreExt] = useState(false);
  const [externalGames, setExternalGames] = useState<ImportedGame[]>([]);
  const [hasMoreExt, setHasMoreExt] = useState(false);
  const [nextCursorExt, setNextCursorExt] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const localizeErr = (code?: string): string => {
    if (code === "invalidFen") {
      return t.invalidFenErr;
    }
    if (code === "invalidPgn") {
      return t.invalidPgnErr;
    }
    return code || t.invalidPgnErr;
  };

  const handleFetchExternal = async (cursor = "", append = false) => {
    if (!username.trim()) {
      return;
    }
    if (append) {
      setLoadingMoreExt(true);
    } else {
      setLoadingExt(true);
    }
    setErrorMsg(null);
    try {
      const page = await fetchExternalGamesPage(source, username.trim(), 50, cursor);
      setExternalGames((prev) => (append ? [...prev, ...page.games] : page.games));
      setHasMoreExt(page.hasMore);
      setNextCursorExt(page.nextCursor || "");
      if (!append && page.games.length === 0) {
        setErrorMsg(t.noGamesFound);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.noGamesFound);
    } finally {
      setLoadingExt(false);
      setLoadingMoreExt(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-[780px] mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 space-y-4">
        <div className="space-y-1">
          <h1 className="text-base sm:text-lg font-semibold text-[#F8FAFC]">
            {t.importModalTitle}
          </h1>
          <p className="text-xs text-[#94A3B8]">
            {lang === "uz"
              ? "Chess.com, Lichess, PGN matni, FEN holati yoki mashhur partiyalardan birini yuklang."
              : "Import games from Chess.com, Lichess, PGN text, FEN position, or classic master games."}
          </p>
        </div>

        <div className="rounded-xl border border-[#232B38] bg-[#12161E] overflow-hidden">
          <div
            role="tablist"
            className="grid grid-cols-2 sm:grid-cols-4 border-b border-[#1E2532] bg-[#141923] text-xs"
          >
            {(
              [
                ["external", t.externalTab],
                ["pgn", t.pgnTab],
                ["fen", t.fenTab],
                ["presets", t.presetsTab],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                type="button"
                onClick={() => {
                  setTab(key);
                  setErrorMsg(null);
                }}
                className={`whitespace-nowrap min-h-[44px] px-3 font-medium transition-colors cursor-pointer ${
                  tab === key
                    ? "text-[#10B981] border-b-2 border-[#10B981] bg-[#12161E]"
                    : "text-[#94A3B8] hover:text-[#F1F5F9]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-4 sm:p-5 space-y-4 min-h-[320px]">
            {errorMsg && (
              <div
                role="alert"
                className="px-3 py-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]"
              >
                {errorMsg}
              </div>
            )}

            {tab === "external" && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    aria-label="Platform"
                    value={source}
                    onChange={(e) => {
                      setSource(e.target.value as "chesscom" | "lichess");
                      setExternalGames([]);
                      setHasMoreExt(false);
                      setNextCursorExt("");
                    }}
                    className="min-h-[42px] rounded-lg border border-[#252E3E] bg-[#0D1017] px-3 py-2 text-xs text-[#F1F5F9]"
                  >
                    <option value="chesscom">Chess.com</option>
                    <option value="lichess">Lichess</option>
                  </select>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        void handleFetchExternal("", false);
                      }
                    }}
                    placeholder={t.usernamePlaceholder}
                    className="flex-1 min-h-[42px] rounded-lg border border-[#252E3E] bg-[#0D1017] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
                  />
                  <button
                    type="button"
                    disabled={loadingExt || !username.trim()}
                    onClick={() => void handleFetchExternal("", false)}
                    className="min-h-[42px] px-4 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E16] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {loadingExt ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Globe className="w-3.5 h-3.5" />
                    )}
                    <span>{t.fetchGames}</span>
                  </button>
                </div>

                {externalGames.length > 0 ? (
                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                    {externalGames.map((g, idx) => (
                      <div
                        key={`${g.id}-${idx}`}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#232C3B] bg-[#161C27]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F1F5F9] truncate">
                            {g.white} {g.whiteRating ? `(${g.whiteRating})` : ""} — {g.black}{" "}
                            {g.blackRating ? `(${g.blackRating})` : ""}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] flex items-center gap-2 mt-0.5">
                            <span className="font-mono text-[#E2E8F0]">{g.result}</span>
                            {g.timeControl && <span>• {g.timeControl}</span>}
                            {g.date && <span>• {g.date}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const res = onLoadPgn(g.pgn, source);
                              if (!res.ok) {
                                setErrorMsg(localizeErr(res.error));
                              }
                            }}
                            className="h-8 px-2.5 rounded-md border border-[#2A3548] bg-[#12161E] hover:bg-[#1B2230] text-[11px] font-medium text-[#CBD5E1] cursor-pointer"
                          >
                            {lang === "uz" ? "Doskada ochish" : "Open Board"}
                          </button>
                          {onAnalyzePgn && (
                            <button
                              type="button"
                              onClick={() =>
                                onAnalyzePgn(g.pgn, {
                                  headline: `${g.white} — ${g.black}`,
                                  result: g.result,
                                  source,
                                })
                              }
                              className="h-8 px-2.5 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <BarChart3 className="w-3 h-3" />
                              <span>{lang === "uz" ? "Tahlil" : "Review"}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {hasMoreExt && (
                      <button
                        type="button"
                        disabled={loadingMoreExt}
                        onClick={() => void handleFetchExternal(nextCursorExt, true)}
                        className="w-full h-9 rounded-lg border border-[#252E3E] bg-[#141923] hover:bg-[#1B2230] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                      >
                        {loadingMoreExt
                          ? lang === "uz"
                            ? "Yuklanmoqda..."
                            : "Loading..."
                          : lang === "uz"
                            ? "Yana o'yinlarni yuklash"
                            : "Load more games"}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-[#232B38] bg-[#0F131A] p-8 text-center text-xs text-[#64748B]">
                    {lang === "uz"
                      ? "Chess.com yoki Lichess foydalanuvchi nomingizni kiriting va barcha o'yinlaringizni yuklang."
                      : "Enter your Chess.com or Lichess username to load your games."}
                  </div>
                )}
              </div>
            )}

            {tab === "pgn" && (
              <div className="space-y-3">
                <textarea
                  value={pgnText}
                  onChange={(e) => setPgnText(e.target.value)}
                  rows={9}
                  placeholder={t.pgnPlaceholder}
                  className="w-full rounded-lg border border-[#252E3E] bg-[#0D1017] p-3 font-mono text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const res = onLoadPgn(pgnText, "pgn_import");
                      if (!res.ok) {
                        setErrorMsg(localizeErr(res.error));
                      }
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.loadGame}</span>
                  </button>
                  {onAnalyzePgn && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!pgnText.trim()) {
                          setErrorMsg(t.invalidPgnErr);
                          return;
                        }
                        onAnalyzePgn(pgnText, { source: "pgn_import" });
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-[#10B981]/40 bg-[#10B981]/12 hover:bg-[#10B981]/20 text-[#34D399] text-xs font-semibold cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>{lang === "uz" ? "Darhol tahlil qilish" : "Analyze immediately"}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {tab === "fen" && (
              <div className="space-y-3">
                <input
                  type="text"
                  value={fenText}
                  onChange={(e) => setFenText(e.target.value)}
                  placeholder={t.fenPlaceholder}
                  className="w-full rounded-lg border border-[#252E3E] bg-[#0D1017] px-3 py-3 font-mono text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const res = onLoadFen(fenText);
                    if (!res.ok) {
                      setErrorMsg(localizeErr(res.error));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.loadPosition}</span>
                </button>
              </div>
            )}

            {tab === "presets" && (
              <div className="space-y-2">
                {PRESET_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      const res = item.pgn ? onLoadPgn(item.pgn, "preset") : onLoadFen(item.fen || "");
                      if (!res.ok) {
                        setErrorMsg(localizeErr(res.error));
                      }
                    }}
                    className="w-full min-h-[48px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-[#232C3B] bg-[#161C27] hover:border-[#10B981]/50 text-left transition-colors cursor-pointer"
                  >
                    <span className="text-xs font-medium text-[#F1F5F9]">
                      {lang === "uz" ? item.titleUz : item.titleEn}
                    </span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#1E2736] text-[#CBD5E1] whitespace-nowrap shrink-0">
                      {lang === "uz" ? item.tagUz : item.tagEn}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
