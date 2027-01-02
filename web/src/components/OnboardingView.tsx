"use client";

import { useEffect, useRef } from "react";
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

  const continueButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    continueButton.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section className="welcome-screen" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <header className="welcome-header">
        <div className="workspace-brand flex items-center">
          <img src="/logo.jpg" alt="" width={32} height={32} />
          <span className="text-[#F8FAFC]">MiraChess</span>
        </div>
        <button type="button" onClick={onToggleLang} className="welcome-language"
          aria-label={lang === "uz" ? "Tilni almashtirish" : "Change language"}>
          {lang.toUpperCase()}
        </button>
      </header>

      <div className="welcome-layout">
        <div>
          <h1 className="welcome-title" id="welcome-title">
            {lang === "uz" ? "Har bir yurishni" : "Understand"}
            <span>{lang === "uz" ? "tushuning." : "every move."}</span>
          </h1>
          <p className="welcome-description">
            {lang === "uz"
              ? "Kuchliroq yurishlarni toping va xatolaringiz sababini shaxmat tahlili orqali tushuning."
              : "Find stronger moves and understand your mistakes with chess analysis."}
          </p>

          <ul className="welcome-features">
            {features.map(({ icon: Icon, title, desc }) => (
              <li key={title}>
                <span className="play-icon"><Icon aria-hidden="true" /></span>
                <div><strong>{title}</strong><p>{desc}</p></div>
              </li>
            ))}
          </ul>

          <div className="welcome-actions">
            <button ref={continueButton} type="button" onClick={onContinue} className="play-action">
              {lang === "uz" ? "Davom etish" : "Continue"}
              <ArrowRight aria-hidden="true" />
            </button>
            <small>{lang === "uz" ? "Ro‘yxatdan o‘tish ixtiyoriy" : "No account required"}</small>
          </div>
        </div>

        <div className="welcome-visual">
          <div className="welcome-preview">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono text-[#C4CBE5]">C60 · Ruy Lopez</span>
              <span className="rounded-md bg-[#10B981]/15 px-2 py-1 font-mono font-semibold text-[#86EFBE]">+0.34</span>
            </div>
            <div className="overflow-hidden rounded-md">
              <MiniBoardSVG fen={PREVIEW_FEN} size={249} />
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
              <MoveBadgeIcon category="best" size={23} />
              {lang === "uz" ? "3. Bb5 · Eng kuchli yurish" : "3. Bb5 · Best move"}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
