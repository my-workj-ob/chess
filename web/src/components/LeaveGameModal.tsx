"use client";

import React, { useEffect } from "react";
import { LogOut, X } from "lucide-react";
import type { Language } from "@/lib/types";

interface LeaveGameModalProps {
  open: boolean;
  lang: Language;
  isGuest: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function LeaveGameModal({
  open,
  lang,
  isGuest,
  onCancel,
  onConfirm,
}: LeaveGameModalProps) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
      className="fixed inset-0 z-50 bg-[#07090D]/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-[#252E3E] bg-[#12161E] p-4 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#EF4444]/12 border border-[#EF4444]/30 flex items-center justify-center shrink-0">
              <LogOut className="w-4 h-4 text-[#F87171]" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                {lang === "uz" ? "O'yindan chiqasizmi?" : "Leave this game?"}
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                {isGuest
                  ? lang === "uz"
                    ? "Vaqtinchalik o'yiningiz serverdan darhol o'chiriladi."
                    : "Your temporary game will be deleted."
                  : lang === "uz"
                    ? "Doska tozalanib, yangi o'yin boshlanadi."
                    : "The board will be cleared to start a fresh game."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#94A3B8] hover:bg-[#1C2432] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-3.5 rounded-md border border-[#252E3E] bg-[#151B25] hover:bg-[#1C2432] text-xs font-medium text-[#CBD5E1] cursor-pointer"
          >
            {lang === "uz" ? "Bekor qilish" : "Cancel"}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-9 px-3.5 rounded-md bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
          >
            {lang === "uz" ? "O'yindan chiqish" : "Leave Game"}
          </button>
        </div>
      </div>
    </div>
  );
}
