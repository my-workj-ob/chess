"use client";

import React, { useEffect, useState } from "react";
import { Download, Globe, X } from "lucide-react";
import { fetchExternalGames } from "@/lib/api";
import { DICTIONARY, PRESET_ITEMS } from "@/lib/i18n";
import type { ImportedGame, Language } from "@/lib/types";

interface ImportModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onLoadPgn: (pgn: string) => { ok: boolean; error?: string };
  onLoadFen: (fen: string) => { ok: boolean; error?: string };
}

type ModalTab = "presets" | "pgn" | "fen" | "external";

export function ImportModal({ open, lang, onClose, onLoadPgn, onLoadFen }: ImportModalProps) {
  const t = DICTIONARY[lang];
  const [tab, setTab] = useState<ModalTab>("presets");
  const [pgnText, setPgnText] = useState("");
  const [fenText, setFenText] = useState("");
  const [source, setSource] = useState<"lichess" | "chesscom">("lichess");
  const [username, setUsername] = useState("");
  const [loadingExt, setLoadingExt] = useState(false);
  const [externalGames, setExternalGames] = useState<ImportedGame[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const localizeErr = (code?: string): string => {
    if (code === "invalidFen") {
      return t.invalidFenErr;
    }
    if (code === "invalidPgn") {
      return t.invalidPgnErr;
    }
    return code || t.invalidPgnErr;
  };

  const handleFetchExternal = async () => {
    if (!username.trim()) {
      return;
    }
    setLoadingExt(true);
    setErrorMsg(null);
    try {
      const games = await fetchExternalGames(source, username.trim(), 8);
      setExternalGames(games);
      if (games.length === 0) {
        setErrorMsg(t.noGamesFound);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.noGamesFound);
    } finally {
      setLoadingExt(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#07090D]/80 flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl border border-[#262F3F] bg-[#12161E] overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1E2532]">
          <h3 id="import-modal-title" className="text-sm font-semibold text-[#F1F5F9]">
            {t.importModalTitle}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-md hover:bg-[#1E2532] text-[#CBD5E1] cursor-pointer"
            aria-label={t.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          role="tablist"
          className="flex overflow-x-auto no-scrollbar border-b border-[#1E2532] bg-[#141923] text-xs"
        >
          {(
            [
              ["presets", t.presetsTab],
              ["pgn", t.pgnTab],
              ["fen", t.fenTab],
              ["external", t.externalTab],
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
              className={`flex-1 whitespace-nowrap min-h-[42px] px-3 font-medium transition-colors cursor-pointer ${
                tab === key
                  ? "text-[#10B981] border-b-2 border-[#10B981] bg-[#12161E]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-4 space-y-3">
          {errorMsg && (
            <div
              role="alert"
              className="px-3 py-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]"
            >
              {errorMsg}
            </div>
          )}

          {tab === "presets" && (
            <div className="space-y-2">
              {PRESET_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    const res = item.pgn ? onLoadPgn(item.pgn) : onLoadFen(item.fen || "");
                    if (res.ok) {
                      onClose();
                    } else {
                      setErrorMsg(localizeErr(res.error));
                    }
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#232C3B] bg-[#161C27] hover:border-[#10B981]/50 text-left transition-colors cursor-pointer"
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

          {tab === "pgn" && (
            <div className="space-y-3">
              <textarea
                value={pgnText}
                onChange={(e) => setPgnText(e.target.value)}
                rows={7}
                placeholder={t.pgnPlaceholder}
                className="w-full rounded-lg border border-[#252E3E] bg-[#0D1017] p-3 font-mono text-xs text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#10B981]"
              />
              <button
                type="button"
                onClick={() => {
                  const res = onLoadPgn(pgnText);
                  if (res.ok) {
                    onClose();
                  } else {
                    setErrorMsg(localizeErr(res.error));
                  }
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {t.loadGame}
              </button>
            </div>
          )}

          {tab === "fen" && (
            <div className="space-y-3">
              <input
                type="text"
                value={fenText}
                onChange={(e) => setFenText(e.target.value)}
                placeholder={t.fenPlaceholder}
                className="w-full rounded-lg border border-[#252E3E] bg-[#0D1017] px-3 py-2.5 font-mono text-xs text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#10B981]"
              />
              <button
                type="button"
                onClick={() => {
                  const res = onLoadFen(fenText);
                  if (res.ok) {
                    onClose();
                  } else {
                    setErrorMsg(localizeErr(res.error));
                  }
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {t.loadPosition}
              </button>
            </div>
          )}

          {tab === "external" && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  aria-label="Platform"
                  value={source}
                  onChange={(e) => setSource(e.target.value as "lichess" | "chesscom")}
                  className="min-h-[40px] rounded-md border border-[#252E3E] bg-[#0D1017] px-2.5 py-2 text-xs text-[#F1F5F9]"
                >
                  <option value="lichess">Lichess</option>
                  <option value="chesscom">Chess.com</option>
                </select>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      handleFetchExternal();
                    }
                  }}
                  placeholder={t.usernamePlaceholder}
                  className="flex-1 min-h-[40px] rounded-md border border-[#252E3E] bg-[#0D1017] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#10B981]"
                />
                <button
                  type="button"
                  disabled={loadingExt}
                  onClick={handleFetchExternal}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 rounded-md bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E16] text-xs font-semibold cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  {loadingExt ? t.fetching : t.fetchGames}
                </button>
              </div>

              {externalGames.length > 0 && (
                <div className="max-h-56 overflow-y-auto space-y-1.5">
                  {externalGames.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        const res = onLoadPgn(g.pgn);
                        if (res.ok) {
                          onClose();
                        } else {
                          setErrorMsg(localizeErr(res.error));
                        }
                      }}
                      className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-md border border-[#222B39] bg-[#161C27] hover:border-[#10B981]/50 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#F1F5F9] truncate">
                          {g.white} vs {g.black}
                        </div>
                        <div className="text-[11px] font-mono text-[#94A3B8]">
                          {g.date} • {g.timeControl}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#10B981] shrink-0 ml-2">
                        {g.result}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
