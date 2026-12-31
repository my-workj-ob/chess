"use client";

import React, { useEffect } from "react";
import { SlidersHorizontal, Sparkles, X } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import type { HealthResponse, Language } from "@/lib/types";

interface TelemetryDrawerProps {
  open: boolean;
  lang: Language;
  health: HealthResponse | null;
  depth: number;
  multiPv: number;
  showArrows: boolean;
  soundOn: boolean;
  onChangeDepth: (d: number) => void;
  onChangeMultiPv: (m: number) => void;
  onToggleArrows: () => void;
  onToggleSound: () => void;
  onClose: () => void;
}

const PRECISION_LEVELS = [
  { depth: 14, labelUz: "Tez", labelEn: "Fast" },
  { depth: 18, labelUz: "Muvozanatli", labelEn: "Balanced" },
  { depth: 22, labelUz: "Chuqur", labelEn: "Deep" },
];

export function TelemetryDrawer({
  open,
  lang,
  depth,
  multiPv,
  showArrows,
  soundOn,
  onChangeDepth,
  onChangeMultiPv,
  onToggleArrows,
  onToggleSound,
  onClose,
}: TelemetryDrawerProps) {
  const t = DICTIONARY[lang];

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-drawer-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#07090D]/70 flex justify-end"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-[#12161E] border-l border-[#232C3B] h-full flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1E2532]">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#10B981]" />
            <h3 id="settings-drawer-title" className="text-sm font-semibold text-[#F1F5F9]">
              {t.settingsTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-md hover:bg-[#1E2532] text-[#CBD5E1] cursor-pointer"
            aria-label={t.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-5 overflow-y-auto flex-1">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#CBD5E1]">{t.targetDepth}</div>
            <div className="grid grid-cols-3 gap-2">
              {PRECISION_LEVELS.map((lvl) => {
                const active =
                  (lvl.depth === 14 && depth <= 15) ||
                  (lvl.depth === 18 && depth > 15 && depth <= 20) ||
                  (lvl.depth === 22 && depth > 20);
                return (
                  <button
                    key={lvl.depth}
                    type="button"
                    onClick={() => onChangeDepth(lvl.depth)}
                    className={`h-10 rounded-md border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? "border-[#10B981] bg-[#10B981]/18 text-[#34D399]"
                        : "border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#CBD5E1]"
                    }`}
                  >
                    {lang === "uz" ? lvl.labelUz : lvl.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#CBD5E1]">{t.multiPvCount}</span>
              <span className="font-mono font-semibold text-[#10B981]">{multiPv}</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => onChangeMultiPv(count)}
                  className={`h-9 rounded-md border font-mono text-xs font-semibold cursor-pointer transition-colors ${
                    multiPv === count
                      ? "border-[#10B981] bg-[#10B981]/18 text-[#34D399]"
                      : "border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-[#CBD5E1]"
                  }`}
                >
                  {count}
                </button>
              ))}
            </div>
          </div>

          <label
            htmlFor="arrows-checkbox"
            className="flex items-center justify-between min-h-[44px] px-3 rounded-lg border border-[#222B39] bg-[#151B25] text-xs text-[#E2E8F0] cursor-pointer"
          >
            <span>{t.showArrows}</span>
            <input
              id="arrows-checkbox"
              type="checkbox"
              checked={showArrows}
              onChange={onToggleArrows}
              className="w-5 h-5 accent-[#10B981]"
            />
          </label>

          <label
            htmlFor="sound-checkbox"
            className="flex items-center justify-between min-h-[44px] px-3 rounded-lg border border-[#222B39] bg-[#151B25] text-xs text-[#E2E8F0] cursor-pointer"
          >
            <span>{lang === "uz" ? "Yurish tovushlari" : "Move sound effects"}</span>
            <input
              id="sound-checkbox"
              type="checkbox"
              checked={soundOn}
              onChange={onToggleSound}
              className="w-5 h-5 accent-[#10B981]"
            />
          </label>

          <div className="rounded-lg border border-[#222B39] bg-[#151B25] p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F1F5F9]">
              <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
              <span>{t.telemetryTitle}</span>
            </div>
            <p className="text-xs leading-relaxed text-[#94A3B8]">
              {lang === "uz"
                ? "Murabbiy har bir yurishingizni chuqur tekshirib, eng yaxshi g'oyalar va xatolarni sodda tilda ko'rsatib beradi."
                : "Your coach checks every move carefully and explains the best ideas and mistakes in plain language."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
