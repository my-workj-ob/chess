"use client";

import React, { useEffect } from "react";
import { Check, Lock, ShieldCheck, X } from "lucide-react";
import type { Language } from "@/lib/types";

export type AuthGateReason = "dna_batch" | "library" | "rated_play";

interface AuthPromptModalProps {
  open: boolean;
  reason: AuthGateReason | null;
  lang: Language;
  onClose: () => void;
  onOpenAuth: () => void;
}

export function AuthPromptModal({
  open,
  reason,
  lang,
  onClose,
  onOpenAuth,
}: AuthPromptModalProps) {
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

  if (!open || !reason) {
    return null;
  }

  const copy = {
    dna_batch: {
      titleUz: "10–20 ta o'yinni murabbiy tahlilidan o'tkazish",
      titleEn: "Analyze 10–20 Games with Chess Coach",
      descUz:
        "Mehmon sifatida 5 tagacha o'yinni sinab ko'rishingiz mumkin. 10–20 ta o'yinni tahlil qilish va Shaxmat murabbiyi natijangizni doimiy saqlash uchun 10 soniyada bepul hisob oching.",
      descEn:
        "Guests can try up to 5 games. Create a free account in 10 seconds to analyze 10–20 games and keep your Chess Coach report permanently.",
    },
    library: {
      titleUz: "Shaxsiy o'yinlar kutubxonasi",
      titleEn: "Personal Game Library",
      descUz:
        "Mehmon o'yinlari faqat 10 daqiqa vaqtinchalik saqlanadi. Barcha o'yinlaringiz, variantlaringiz va tahlillaringizni doimiy saqlash uchun bepul ro'yxatdan o'ting.",
      descEn:
        "Guest games are kept temporarily for 10 minutes. Sign up for free to save your games, variations, and full reviews permanently.",
    },
    rated_play: {
      titleUz: "300 Elo reytingli o'yinlar",
      titleEn: "Rated Games with 300 Elo",
      descUz:
        "Ro'yxatdan o'tgan o'yinchilar 300 Elo boshlang'ich reyting oladi va barcha g'alaba/mag'lubiyat tarixi profilida saqlanadi.",
      descEn:
        "Registered players start with 300 Elo and keep their full rated match history on their profile.",
    },
  }[reason];

  const perks =
    lang === "uz"
      ? [
          "300 Elo boshlang'ich reyting va jonli xonalar",
          "Cheksiz Shaxmat murabbiyi va xatolar mashqlari",
          "O'yinlar va tahlillarni bulutda doimiy saqlash",
        ]
      : [
          "300 Elo starting rating and rated live rooms",
          "Full Personal Chess Coach & custom blunder puzzles",
          "Permanent cloud sync for games and analyses",
        ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#07090D]/80 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-[#262F3F] bg-[#12161E] p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#10B981]/14 border border-[#10B981]/30 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 text-[#10B981]" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                {lang === "uz" ? copy.titleUz : copy.titleEn}
              </h2>
              <p className="text-[11px] text-[#34D399]">
                {lang === "uz" ? "Bepul hisob talab qilinadi" : "Free account required"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-md hover:bg-[#1E2532] flex items-center justify-center text-[#94A3B8] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#CBD5E1] leading-relaxed">
          {lang === "uz" ? copy.descUz : copy.descEn}
        </p>

        <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-3 space-y-2">
          {perks.map((perk) => (
            <div key={perk} className="flex items-center gap-2 text-xs text-[#E2E8F0]">
              <Check className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
              <span>{perk}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs font-medium text-[#CBD5E1] cursor-pointer"
          >
            {lang === "uz" ? "Keyinroq" : "Later"}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAuth();
            }}
            className="h-9 px-4 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{lang === "uz" ? "Ro'yxatdan o'tish / Kirish" : "Sign up / Sign in"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
