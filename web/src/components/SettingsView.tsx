"use client";

import React from "react";
import { Compass, Globe, SlidersHorizontal, Sparkles } from "lucide-react";
import { DICTIONARY } from "@/lib/i18n";
import type { Language } from "@/lib/types";

interface SettingsViewProps {
  lang: Language;
  depth: number;
  multiPv: number;
  showArrows: boolean;
  soundOn: boolean;
  onChangeDepth: (d: number) => void;
  onChangeMultiPv: (m: number) => void;
  onToggleArrows: () => void;
  onToggleSound: () => void;
  onToggleLang: () => void;
  onOpenOnboarding: () => void;
}

const PRECISION_LEVELS = [
  { depth: 14, labelUz: "Tez", labelEn: "Fast" },
  { depth: 18, labelUz: "Muvozanatli", labelEn: "Balanced" },
  { depth: 22, labelUz: "Chuqur", labelEn: "Deep" },
];

export function SettingsView({
  lang,
  depth,
  multiPv,
  showArrows,
  soundOn,
  onChangeDepth,
  onChangeMultiPv,
  onToggleArrows,
  onToggleSound,
  onToggleLang,
  onOpenOnboarding,
}: SettingsViewProps) {
  const t = DICTIONARY[lang];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-[640px] mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 space-y-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[#10B981]" />
          <h1 className="text-base sm:text-lg font-semibold text-[#F8FAFC]">
            {t.settingsTitle}
          </h1>
        </div>

        <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-4 sm:p-5 space-y-5">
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
                    className={`h-10 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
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
                  className={`h-9 rounded-lg border font-mono text-xs font-semibold cursor-pointer transition-colors ${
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

          <div className="space-y-2">
            <label
              htmlFor="settings-arrows-checkbox"
              className="flex items-center justify-between min-h-[44px] px-3.5 rounded-lg border border-[#222B39] bg-[#151B25] text-xs text-[#E2E8F0] cursor-pointer"
            >
              <span>{t.showArrows}</span>
              <input
                id="settings-arrows-checkbox"
                type="checkbox"
                checked={showArrows}
                onChange={onToggleArrows}
                className="w-5 h-5 accent-[#10B981]"
              />
            </label>

            <label
              htmlFor="settings-sound-checkbox"
              className="flex items-center justify-between min-h-[44px] px-3.5 rounded-lg border border-[#222B39] bg-[#151B25] text-xs text-[#E2E8F0] cursor-pointer"
            >
              <span>{lang === "uz" ? "Yurish tovushlari" : "Move sound effects"}</span>
              <input
                id="settings-sound-checkbox"
                type="checkbox"
                checked={soundOn}
                onChange={onToggleSound}
                className="w-5 h-5 accent-[#10B981]"
              />
            </label>

            <button
              type="button"
              onClick={onToggleLang}
              className="w-full flex items-center justify-between min-h-[44px] px-3.5 rounded-lg border border-[#222B39] bg-[#151B25] hover:bg-[#1C2432] text-xs text-[#E2E8F0] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#94A3B8]" />
                <span>{lang === "uz" ? "Interfeys tili" : "Interface language"}</span>
              </span>
              <span className="font-mono font-semibold text-[#10B981]">
                {lang === "uz" ? "O'zbekcha (UZ)" : "English (EN)"}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenOnboarding}
              className="w-full flex items-center justify-between min-h-[44px] px-3.5 rounded-lg border border-[#222B39] bg-[#151B25] hover:bg-[#1C2432] text-xs text-[#E2E8F0] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#94A3B8]" />
                <span>{lang === "uz" ? "Tanishuv ekranini qayta ko'rish" : "View welcome guide"}</span>
              </span>
              <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
