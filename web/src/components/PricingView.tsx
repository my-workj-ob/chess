"use client";

import React, { useState } from "react";
import { Check, CheckCircle2, Clock, Loader2, MessageSquare, Send, Sparkles } from "lucide-react";
import { submitUserFeedback } from "@/lib/guestAnalyticsApi";
import type { Language } from "@/lib/types";

interface PricingViewProps {
  lang: Language;
}

export function PricingView({ lang }: PricingViewProps) {
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plans =
    lang === "uz"
      ? [
          {
            id: "free",
            name: "Bepul",
            price: "0 so'm",
            period: "/ oy",
            desc: "Kundalik shaxmat o'ynash va tezkor tahlil uchun hamma narsa.",
            badge: "Hozir faol",
            highlighted: false,
            features: [
              "Cheksiz jonli o'yinlar va do'stlar bilan xonalar",
              "Stockfish 19 bilan real vaqt tahlili",
              "Chess.com va Lichess o'yinlarini 1 bosishda yuklash",
              "Shaxsiy Shaxmat DNK va xatolar mashqlari",
              "Telegram Mini App va @mirachess_bot integratsiyasi",
            ],
          },
          {
            id: "pro",
            name: "MiraChess Pro",
            price: "Tez kunda",
            period: "",
            desc: "Jiddiy shaxmatchilar uchun chuqur tahlil va cheksiz Shaxmat DNK.",
            badge: "Eng ommabop",
            highlighted: true,
            features: [
              "Bepul tarifdagi barcha imkoniyatlar",
              "Chuqur (Depth 22+) tezkor bulutli tahlil",
              "50–100 ta o'yin bo'yicha to'liq Shaxmat DNK tahlili",
              "Cheksiz shaxsiy xato mashqlari va takrorlash jadvali",
              "Tahlil tayyor bo'lganda Telegramga avtomatik xabar",
            ],
          },
          {
            id: "coach",
            name: "Murabbiy & Maktab",
            price: "Tez kunda",
            period: "",
            desc: "Shaxmat murabbiylari, klublar va maktablar uchun boshqaruv tizimi.",
            badge: "Maktablar uchun",
            highlighted: false,
            features: [
              "30–100 nafar o'quvchi rivojlanishini bitta panelda kuzatish",
              "Har bir o'quvchi uchun avtomatik zaiflik hisoboti",
              "Uyga vazifalar va maktab ichki turnirlarini boshqarish",
              "O'quvchilarning Chess.com/Lichess natijalarini jamlash",
              "Ustuvor texnik qo'llab-quvvatlash",
            ],
          },
        ]
      : [
          {
            id: "free",
            name: "Free",
            price: "$0",
            period: "/ month",
            desc: "Everything you need for daily chess play and fast analysis.",
            badge: "Active now",
            highlighted: false,
            features: [
              "Unlimited live games and friend rooms",
              "Real-time Stockfish 19 position analysis",
              "1-click Chess.com & Lichess game import",
              "Personal Chess DNA & blunder puzzles",
              "Telegram Mini App & @mirachess_bot notifications",
            ],
          },
          {
            id: "pro",
            name: "MiraChess Pro",
            price: "Coming soon",
            period: "",
            desc: "Deep cloud analysis and unlimited Chess DNA for serious players.",
            badge: "Most popular",
            highlighted: true,
            features: [
              "Everything in Free",
              "Deep (Depth 22+) priority cloud analysis",
              "50–100 game deep Personal Chess DNA reports",
              "Unlimited personalized blunder trainer & spaced repetition",
              "Instant Telegram notification when background reviews finish",
            ],
          },
          {
            id: "coach",
            name: "Coach & Academy",
            price: "Coming soon",
            period: "",
            desc: "Complete coaching suite for chess academies, schools, and trainers.",
            badge: "For schools",
            highlighted: false,
            features: [
              "Track 30–100 students from a single coach dashboard",
              "Automated weekly weakness reports per student",
              "Assign custom homework & host academy tournaments",
              "Aggregate students' Chess.com & Lichess progress",
              "Priority onboarding and support",
            ],
          },
        ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 3 || submitting) {
      setError(
        lang === "uz"
          ? "Iltimos, kamida qisqa fikringizni yozing."
          : "Please write a short message first."
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    const res = await submitUserFeedback({
      message: message.trim(),
      contact: contact.trim(),
      page: "pricing",
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || (lang === "uz" ? "Yuborib bo'lmadi." : "Could not send feedback."));
      return;
    }
    setSubmitted(true);
    setMessage("");
    setContact("");
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-[1060px] mx-auto w-full px-3 sm:px-6 py-5 sm:py-8 space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#10B981]/30 bg-[#10B981]/10 text-[11px] font-semibold text-[#34D399]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{lang === "uz" ? "Hozircha barchasi bepul ochiq" : "Currently free during launch"}</span>
          </div>
          <h1 className="text-xl sm:text-3xl font-semibold text-[#F8FAFC] tracking-tight">
            {lang === "uz" ? "MiraChess Tariflari" : "MiraChess Pricing"}
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
            {lang === "uz"
              ? "Hamyonbop, adolatli va o'zbek shaxmatchilari uchun yaratilgan tariflar. Pullik obunalar tez kunda ishga tushadi."
              : "Fair, accessible plans built for everyday chess players and coaches. Paid tiers are launching soon."}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className={`rounded-xl border p-5 flex flex-col justify-between space-y-5 ${
                plan.highlighted
                  ? "border-[#10B981]/50 bg-[#121922]"
                  : "border-[#232B38] bg-[#12161E]"
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#F8FAFC]">{plan.name}</h2>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      plan.highlighted
                        ? "bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/30"
                        : "bg-[#1A2230] text-[#94A3B8]"
                    }`}
                  >
                    {plan.badge}
                  </span>
                </div>

                <div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-mono text-2xl font-bold text-[#F8FAFC]">
                      {plan.price}
                    </span>
                    {plan.period && (
                      <span className="text-xs text-[#64748B]">{plan.period}</span>
                    )}
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1.5 leading-relaxed">{plan.desc}</p>
                </div>

                <ul className="space-y-2.5 pt-2 border-t border-[#1E2532]">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2 text-xs text-[#CBD5E1]">
                      <Check className="w-3.5 h-3.5 text-[#10B981] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  disabled
                  className="w-full h-10 rounded-lg border border-[#252E3E] bg-[#171D28] text-[#64748B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-not-allowed opacity-75"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{lang === "uz" ? "Tez kunda" : "Coming soon"}</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="text-center text-xs text-[#64748B]">
          {lang === "uz"
            ? "Tez kunda — hozircha barcha tahlil va Shaxmat DNK imkoniyatlaridan bepul foydalanishingiz mumkin."
            : "Coming soon — all analysis and Chess DNA features are free to try right now."}
        </div>

        <div className="rounded-xl border border-[#232B38] bg-[#12161E] p-5 sm:p-6 max-w-2xl mx-auto space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#10B981]/14 border border-[#10B981]/30 flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4 text-[#10B981]" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-[#F8FAFC]">
                {lang === "uz" ? "Fikr va takliflaringiz biz uchun juda muhim" : "Share your feedback with us"}
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5 leading-relaxed">
                {lang === "uz"
                  ? "MiraChess’da nima yoqdi, nima yetishmayapti yoki qaysi funksiya uchun pul to'lashga tayyor bo'lardingiz? Yozib qoldiring — har bir xabarni shaxsan o'qiymiz."
                  : "What do you love, what is missing, or what feature would you happily pay for? Every message is read directly by the founders."}
              </p>
            </div>
          </div>

          {submitted ? (
            <div className="rounded-lg border border-[#10B981]/35 bg-[#10B981]/10 p-4 flex items-center gap-2.5 text-xs text-[#34D399]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {lang === "uz"
                  ? "Rahmat! Fikr-mulohazangiz muvaffaqiyatli qabul qilindi."
                  : "Thank you! Your feedback has been received."}
              </span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder={
                  lang === "uz"
                    ? "Fikr-mulohazangiz, taklifingiz yoki qulay narx bo'yicha fikringizni shu yerga yozing..."
                    : "Write your feedback, feature requests, or fair pricing thoughts here..."
                }
                className="w-full rounded-lg border border-[#252E3E] bg-[#0D1017] p-3 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
              />
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  maxLength={120}
                  placeholder={
                    lang === "uz"
                      ? "Telegram @username yoki email (ixtiyoriy)"
                      : "Telegram @username or email (optional)"
                  }
                  className="flex-1 h-10 rounded-lg border border-[#252E3E] bg-[#0D1017] px-3 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
                />
                <button
                  type="submit"
                  disabled={submitting || message.trim().length < 3}
                  className="h-10 px-5 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E16] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{lang === "uz" ? "Fikr yuborish" : "Send Feedback"}</span>
                </button>
              </div>
              {error && (
                <div className="text-xs text-[#FCA5A5]">{error}</div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
