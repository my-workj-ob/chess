"use client";

import { useId, useRef, useState } from "react";
import { validateFen } from "chess.js";
import { ArrowRight, BarChart3, Download, Eraser, Upload } from "lucide-react";
import { DICTIONARY, PRESET_ITEMS } from "@/lib/i18n";
import type { Language } from "@/lib/types";
import { CustomSelect } from "./CustomSelect";
import { ExternalGamesBrowser, type GameActionResult, type ReviewGame } from "./ExternalGamesBrowser";
import { MiniBoardSVG } from "./MiniBoardSVG";

interface ImportViewProps {
  initialTab?: ImportTab;
  lang: Language;
  maxPgnBytes?: number;
  onLoadPgn: (pgn: string, source?: string) => GameActionResult;
  onLoadFen: (fen: string) => GameActionResult;
  onAnalyzePgn?: ReviewGame;
}

export type ImportTab = "external" | "pgn" | "fen" | "presets";
type ImportSource = "chesscom" | "lichess" | "pgn" | "fen" | "presets";
const sources = ["chesscom", "lichess", "pgn", "fen"] as const;

function pgnGames(text: string): string[] {
  const parts: string[] = [];
  let lines: string[] = [];
  let hasMoves = false;
  let insideComment = false;
  for (const line of text.trim().split(/\r?\n/)) {
    const clean = line.trim();
    if (!insideComment && clean.startsWith("%")) continue;
    const isHeader = !insideComment && /^\[[A-Za-z0-9_]+\s+"/.test(clean);
    if (isHeader && hasMoves) {
      parts.push(lines.join("\n").trim());
      lines = [];
      hasMoves = false;
    }
    lines.push(line);
    if (isHeader) continue;
    if (clean && !clean.startsWith(";") && !insideComment) hasMoves = true;
    for (const char of line) {
      if (!insideComment && char === ";") break;
      if (char === "{") insideComment = true;
      if (char === "}") insideComment = false;
    }
  }
  const last = lines.join("\n").trim();
  if (last) parts.push(last);
  return parts;
}

function pgnTitle(pgn: string, index: number) {
  const white = pgn.match(/^\[White\s+"([^"]+)"\]/m)?.[1];
  const black = pgn.match(/^\[Black\s+"([^"]+)"\]/m)?.[1];
  return [`#${index + 1}`, [white, black].filter(Boolean).join(" — ")].filter(Boolean).join(" · ");
}

export function ImportView({
  initialTab = "external", lang, maxPgnBytes = 256 * 1024, onLoadPgn, onLoadFen, onAnalyzePgn,
}: ImportViewProps) {
  const id = useId();
  const t = DICTIONARY[lang];
  const tr = (uz: string, en: string) => lang === "uz" ? uz : en;
  const [tab, setTab] = useState<ImportSource>(initialTab === "external" ? "chesscom" : initialTab);
  const [pgn, setPgn] = useState("");
  const [fen, setFen] = useState("");
  const [fileName, setFileName] = useState("");
  const [archive, setArchive] = useState<string[]>([]);
  const [archiveIndex, setArchiveIndex] = useState(0);
  const [reading, setReading] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState("");
  const readSequence = useRef(0);
  const fenValue = fen.trim();
  const validFen = Boolean(fenValue) && validateFen(fenValue).ok;
  const isExternal = tab === "chesscom" || tab === "lichess";
  const limit = Math.round(maxPgnBytes / 1024);
  const tooLarge = tr(`PGN hajmi ${limit} KB dan oshmasin.`, `PGN must be ${limit} KB or smaller.`);

  function selectTab(next: ImportSource) {
    setTab(next);
    setError("");
  }

  function handleResult(result: GameActionResult) {
    if (!result.ok) setError(result.error === "invalidFen" ? t.invalidFenErr : t.invalidPgnErr);
  }

  function setArchiveParts(parts: string[]) {
    setArchive(parts.length > 1 ? parts : []);
    setArchiveIndex(0);
    setPgn(parts[0] ?? "");
  }

  async function loadFile(file: File) {
    const sequence = ++readSequence.current;
    setError("");
    if (file.size > maxPgnBytes) {
      setReading(false);
      setError(tooLarge);
      return;
    }
    setReading(true);
    try {
      const parts = pgnGames(await file.text());
      if (sequence !== readSequence.current) return;
      if (!parts.length) {
        setError(t.invalidPgnErr);
        return;
      }
      setFileName(file.name);
      setArchiveParts(parts);
    } catch {
      if (sequence === readSequence.current) setError(tr("Fayl o‘qilmadi.", "Could not read the file."));
    } finally {
      if (sequence === readSequence.current) setReading(false);
    }
  }

  async function openPgn(review: boolean) {
    if (reviewing || reading) return;
    setError("");
    if (new TextEncoder().encode(pgn).length > maxPgnBytes) {
      setError(tooLarge);
      return;
    }
    const parts = pgnGames(pgn);
    if (!parts.length) {
      setError(t.invalidPgnErr);
      return;
    }
    if (parts.length > 1) {
      setArchiveParts(parts);
      setError(tr("Bir nechta partiya topildi. Ro‘yxatdan bittasini tanlang.", "Multiple games found. Choose one from the list."));
      return;
    }
    if (!review || !onAnalyzePgn) {
      handleResult(onLoadPgn(parts[0], "pgn_import"));
      return;
    }
    setReviewing(true);
    try {
      const result = await onAnalyzePgn(parts[0], { source: "pgn_import" });
      if (result) handleResult(result);
    } catch {
      setError(tr("Tahlilni boshlashda xatolik yuz berdi.", "Could not start the review."));
    } finally {
      setReviewing(false);
    }
  }

  return (
    <main className="analysis-scroll">
      <div className="import-workspace">
        <header className="library-heading">
          <h1>{tr("Partiya yuklash", "Import a game")}</h1>
        </header>

        <div className="import-sources" role="tablist" aria-label={tr("Yuklash manbasi", "Import source")}>
          {sources.map((source, index) => (
            <button key={source} id={`${id}-${source}`} type="button" role="tab" aria-selected={tab === source}
              aria-controls={`${id}-panel`} tabIndex={tab === source || (tab === "presets" && index === 0) ? 0 : -1}
              onClick={() => selectTab(source)} onKeyDown={(event) => {
                const nextIndex = event.key === "ArrowRight" ? (index + 1) % sources.length
                  : event.key === "ArrowLeft" ? (index + sources.length - 1) % sources.length
                  : event.key === "Home" ? 0 : event.key === "End" ? sources.length - 1 : -1;
                if (nextIndex === -1) return;
                event.preventDefault();
                selectTab(sources[nextIndex]);
                document.getElementById(`${id}-${sources[nextIndex]}`)?.focus();
              }}>
              {{ chesscom: "Chess.com", lichess: "Lichess", pgn: "PGN", fen: "FEN" }[source]}
            </button>
          ))}
        </div>

        {error && <p className="play-error" role="alert">{error}</p>}

        <div id={`${id}-panel`} role={tab === "presets" ? undefined : "tabpanel"}
          aria-labelledby={tab === "presets" ? undefined : `${id}-${tab}`}>
          {isExternal && <ExternalGamesBrowser key={tab} source={tab} lang={lang}
            onAnalyzeGame={onAnalyzePgn} onOpenBoard={onLoadPgn} />}

          {tab === "pgn" && (
            <section className="import-panel" aria-labelledby={`${id}-pgn-title`}>
              <div className="import-panel-heading">
                <h2 id={`${id}-pgn-title`}>{tr("PGN fayl yoki matn", "PGN file or text")}</h2>
                <label className="analysis-button import-file">
                  <Upload aria-hidden="true" />{reading ? tr("O‘qilmoqda…", "Reading…") : tr("Fayl tanlash", "Choose file")}
                  <input type="file" accept=".pgn,.txt,application/x-chess-pgn,text/plain"
                    aria-label={tr("PGN fayl tanlash", "Choose PGN file")}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      if (file) void loadFile(file);
                      event.currentTarget.value = "";
                    }} />
                </label>
              </div>
              {fileName && <small className="import-muted">{fileName}</small>}
              {archive.length > 1 && <div className="import-label">
                <span>{tr(`${archive.length} ta partiyadan birini tanlang`, `Choose one of ${archive.length} games`)}</span>
                <CustomSelect<number>
                  ariaLabel={tr(`${archive.length} ta partiyadan birini tanlang`, `Choose one of ${archive.length} games`)}
                  value={archiveIndex}
                  onChange={(index) => {
                    setArchiveIndex(index);
                    setPgn(archive[index]);
                    setError("");
                  }}
                  options={archive.map((game, index) => ({ value: index, label: pgnTitle(game, index) }))}
                />
              </div>}
              <label className="import-label">{tr("PGN matni", "PGN text")}
                <textarea className="import-editor" spellCheck={false} rows={8} value={pgn}
                  disabled={reading} onChange={(event) => { setPgn(event.target.value); setError(""); }}
                  placeholder="1. e4 e5 2. Nf3 Nc6" />
              </label>
              <div className="import-actions">
                <button type="button" className="analysis-button" disabled={!pgn.trim() || reading || reviewing} onClick={() => void openPgn(false)}>
                  {tr("Doskada ochish", "Open board")}
                </button>
                {onAnalyzePgn && <button type="button" className="play-action" disabled={!pgn.trim() || reading || reviewing}
                  onClick={() => void openPgn(true)}><BarChart3 aria-hidden="true" />{tr("To‘liq tahlil", "Full review")}</button>}
              </div>
            </section>
          )}

          {tab === "fen" && (
            <section className="import-panel import-position" aria-labelledby={`${id}-fen-title`}>
              <form onSubmit={(event) => { event.preventDefault(); handleResult(onLoadFen(fenValue)); }}>
                <h2 id={`${id}-fen-title`}>{tr("FEN orqali doska holati", "Board position from FEN")}</h2>
                <label className="import-label">{tr("FEN kodi", "FEN code")}
                  <textarea className="import-editor import-fen-editor" spellCheck={false} autoCapitalize="none"
                    rows={3} value={fen} onChange={(event) => { setFen(event.target.value); setError(""); }}
                    placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" />
                </label>
                <div className="import-actions">
                  {fen && <button type="button" className="analysis-button" onClick={() => { setFen(""); setError(""); }}>
                    <Eraser aria-hidden="true" />{tr("Tozalash", "Clear")}
                  </button>}
                  <button type="submit" className="play-action" disabled={!fenValue}>{tr("Tahlil doskasini ochish", "Open analysis board")}
                    <ArrowRight aria-hidden="true" />
                  </button>
                </div>
              </form>
              {validFen && <figure className="import-fen-preview"><MiniBoardSVG fen={fenValue} size={170} />
                <figcaption>{tr("Doska ko‘rinishi", "Board preview")}</figcaption></figure>}
            </section>
          )}

          {tab === "presets" && <section className="import-panel">
            <h2>{tr("Namunaviy partiyalar va holatlar", "Example games and positions")}</h2>
            <div className="import-examples">
              {PRESET_ITEMS.map((item) => <button key={item.id} type="button" className="analysis-button"
                onClick={() => handleResult(item.pgn ? onLoadPgn(item.pgn, "preset") : onLoadFen(item.fen || ""))}>
                <span>{lang === "uz" ? item.titleUz : item.titleEn}</span>
                <small>{lang === "uz" ? item.tagUz : item.tagEn}</small><ArrowRight aria-hidden="true" />
              </button>)}
            </div>
          </section>}
        </div>

        {tab !== "presets" && <button type="button" className="analysis-button import-samples" onClick={() => selectTab("presets")}>
          <Download aria-hidden="true" />{tr("Namunaviy partiyalar", "Example games")}
        </button>}
      </div>
    </main>
  );
}
