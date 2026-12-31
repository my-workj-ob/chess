"use client";

import React from "react";
import { ArrowRight, BookMarked, Cpu, Target } from "lucide-react";
import type { Language } from "@/lib/types";
import { MiniBoardSVG } from "./MiniBoardSVG";
import { MoveBadgeIcon } from "./MoveBadgeIcon";

interface OnboardingViewProps {
  lang: Language;
  onContinue: () => void;
  onToggleLang: () => void;
}

const PREVIEW_FEN = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";

export function OnboardingView({ lang, onContinue, onToggleLang }: OnboardingViewProps) {
  const features =
    lang === "uz"
      ? [
          {
            icon: Cpu,
            title: "Chuqur pozitsiya tahlili",
            desc: "Har bir holatda eng kuchli yurishlarni ko'ring va variantlarni tekshiring.",
          },
          {
            icon: Target,
            title: "Xatolardan o'rganing",
            desc: "O'yin qayerda o'zgarganini, qaysi yurish xato bo'lganini sodda tilda tushuning.",
          },
          {
            icon: BookMarked,
            title: "Shaxsiy o'yinlar kutubxonasi",
            desc: "O'yinlaringizni saqlang, Chess.com va Lichess partiyalarini 1 bosishda tahlil qiling.",
          },
        ]
      : [
          {
            icon: Cpu,
            title: "Deep Position Analysis",
            desc: "Explore your positions and discover stronger continuations in real time.",
          },
          {
            icon: Target,
            title: "Learn From Your Mistakes",
            desc: "Understand where the game turned and what move would have been stronger.",
          },
          {
            icon: BookMarked,
            title: "Personal Game Library",
            desc: "Save your games, explore variations, and import directly from Chess.com & Lichess.",
          },
        ];

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0E13] text-[#E2E8F0] overflow-y-auto flex flex-col">
      <div className="max-w-[920px] w-full mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <img
            src="/logo.jpg"
            alt="MiraChess"
            width={28}
            height={28}
            className="w-7 h-7 rounded-md object-cover"
          />
          <span className="text-sm font-semibold text-[#F8FAFC] tracking-tight">MiraChess</span>
        </div>
        <button
          type="button"
          onClick={onToggleLang}
          className="h-8 px-2.5 rounded-md border border-[#252E3E] bg-[#12161E] hover:bg-[#1A212E] font-mono text-xs font-semibold text-[#F1F5F9] cursor-pointer"
        >
          {lang.toUpperCase()}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 sm:px-6 py-4">
        <div className="max-w-[920px] w-full grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_320px] gap-6 md:gap-10 items-center">
          <div className="space-y-5">
            <div className="space-y-2.5">
              <h1 className="text-2xl sm:text-4xl font-semibold text-[#F8FAFC] tracking-tight leading-tight">
                {lang === "uz" ? "Har bir yurishni tushuning." : "Understand every move."}
              </h1>
              <p className="text-sm text-[#94A3B8] leading-relaxed max-w-lg">
                {lang === "uz"
                  ? "Kuchliroq yurishlarni toping, xatolaringiz sababini biling va aqlli shaxmat tahlili bilan o'yiningizni yangi darajaga olib chiqing."
                  : "Discover better moves, understand your mistakes, and improve your chess with intelligent game analysis."}
              </p>
            </div>

            <div className="space-y-3">
              {features.map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="flex items-start gap-3 rounded-lg border border-[#1E2532] bg-[#12161E] p-3"
                  >
                    <div className="w-8 h-8 rounded-md bg-[#10B981]/12 border border-[#10B981]/25 flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4 text-[#10B981]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-[#F8FAFC]">{f.title}</div>
                      <p className="text-xs text-[#94A3B8] mt-0.5 leading-relaxed">{f.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onContinue}
                className="h-11 px-6 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <span>{lang === "uz" ? "Davom etish" : "Continue"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-xs text-[#64748B]">
                {lang === "uz"
                  ? "Ro'yxatdan o'tish majburiy emas"
                  : "No account required to start"}
              </span>
            </div>
          </div>

          <div className="hidden md:flex flex-col rounded-xl border border-[#232B38] bg-[#12161E] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-[#94A3B8]">C60 • Ruy Lopez</span>
              <span className="px-2 py-0.5 rounded bg-[#10B981]/15 font-mono text-[11px] font-semibold text-[#34D399]">
                +0.34
              </span>
            </div>

            <div className="flex justify-center">
              <MiniBoardSVG fen={PREVIEW_FEN} size={272} />
            </div>

            <div className="rounded-lg border border-[#1E2532] bg-[#0F131A] p-3 flex items-start gap-2.5">
              <MoveBadgeIcon category="best" size={26} className="mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#F8FAFC]">
                  {lang === "uz" ? "3. Bb5 — Eng kuchli yurish" : "3. Bb5 — Best move"}
                </div>
                <p className="text-[11px] text-[#94A3B8] mt-0.5 leading-relaxed">
                  {lang === "uz"
                    ? "Markazdagi e5 piyodasini himoya qilayotgan otga bosim o'tkazib, tez rivojlanadi."
                    : "Pressures the defender of e5 while preparing swift castling."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
