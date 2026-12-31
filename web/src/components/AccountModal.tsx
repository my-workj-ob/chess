"use client";

import React, { useEffect, useState } from "react";
import { LogOut, ShieldCheck, User as UserIcon, X } from "lucide-react";
import type { AuthUser } from "@/lib/libraryApi";
import type { Language } from "@/lib/types";

interface AccountModalProps {
  open: boolean;
  lang: Language;
  user: AuthUser | null;
  onClose: () => void;
  onRegister: (username: string, password: string, displayName?: string) => Promise<unknown>;
  onLogin: (username: string, password: string) => Promise<unknown>;
  onLogout: () => Promise<void>;
}

export function AccountModal({
  open,
  lang,
  user,
  onClose,
  onRegister,
  onLogin,
  onLogout,
}: AccountModalProps) {
  const [tab, setTab] = useState<"login" | "register">("register");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (tab === "register") {
        await onRegister(username.trim(), password, displayName.trim() || undefined);
      } else {
        await onLogin(username.trim(), password);
      }
      setUsername("");
      setPassword("");
      setDisplayName("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : lang === "uz" ? "Xatolik yuz berdi" : "Action failed");
    } finally {
      setBusy(false);
    }
  };

  const isGuest = !user || user.authProvider === "guest";

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#07090D]/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-[#252E3E] bg-[#12161E] p-4 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserIcon className="w-4 h-4 text-[#10B981]" />
            <h2 className="text-sm font-semibold text-[#F8FAFC]">
              {lang === "uz" ? "Shaxsiy hisob" : "Account"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#94A3B8] hover:bg-[#1C2432] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user && (
          <div className="rounded-lg border border-[#1F2735] bg-[#0F131A] p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="text-xs font-semibold text-[#F8FAFC] truncate">{user.displayName}</div>
                {typeof user.elo === "number" && (
                  <span className="px-1.5 py-0.2 rounded bg-[#10B981]/15 border border-[#10B981]/30 font-mono text-[10px] font-semibold text-[#34D399] shrink-0">
                    {user.elo} Elo
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#94A3B8] flex items-center gap-1.5 mt-0.5">
                <ShieldCheck className="w-3 h-3 text-[#10B981] shrink-0" />
                <span>
                  {user.authProvider === "telegram"
                    ? "Telegram"
                    : user.authProvider === "local"
                      ? `@${user.username}`
                      : lang === "uz"
                        ? "Vaqtinchalik mehmon"
                        : "Guest session"}
                </span>
                {typeof user.elo === "number" && (
                  <span className="font-mono text-[10px] text-[#64748B]">
                    • {user.wins ?? 0}G / {user.draws ?? 0}D / {user.losses ?? 0}M
                  </span>
                )}
              </div>
            </div>
            {!isGuest && (
              <button
                type="button"
                onClick={async () => {
                  setBusy(true);
                  await onLogout();
                  setBusy(false);
                  onClose();
                }}
                disabled={busy}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-[#2A3447] bg-[#151B25] hover:bg-[#1E2736] text-xs text-[#CBD5E1] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{lang === "uz" ? "Chiqish" : "Sign out"}</span>
              </button>
            )}
          </div>
        )}

        <div className="space-y-3">
          {isGuest && (
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              {lang === "uz"
                ? "Ro'yxatdan o'tsangiz darhol 300 Elo boshlang'ich reyting beriladi va barcha o'yinlaringiz hisobingizda saqlanadi."
                : "Sign up to receive a 300 Elo starting rating and keep all your saved games synced across devices."}
            </p>
          )}

          <div className="grid grid-cols-2 p-0.5 rounded-md border border-[#232B38] bg-[#0B0E13] text-xs">
            <button
              type="button"
              onClick={() => {
                setTab("register");
                setError(null);
              }}
              className={`h-8 rounded font-medium cursor-pointer ${
                tab === "register" ? "bg-[#1A2332] text-[#F8FAFC]" : "text-[#94A3B8]"
              }`}
            >
              {lang === "uz" ? "Ro'yxatdan o'tish" : "Sign up"}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("login");
                setError(null);
              }}
              className={`h-8 rounded font-medium cursor-pointer ${
                tab === "login" ? "bg-[#1A2332] text-[#F8FAFC]" : "text-[#94A3B8]"
              }`}
            >
              {lang === "uz" ? "Kirish" : "Sign in"}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-2.5">
            {tab === "register" && (
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={lang === "uz" ? "Ismingiz" : "Display name"}
                className="w-full h-10 px-3 rounded-md border border-[#252E3E] bg-[#0B0E13] text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
              />
            )}
            <input
              type="text"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={lang === "uz" ? "Login (kamida 3 belgi)" : "Username (min 3 chars)"}
              className="w-full h-10 px-3 rounded-md border border-[#252E3E] bg-[#0B0E13] text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
            />
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={lang === "uz" ? "Parol (kamida 6 belgi)" : "Password (min 6 chars)"}
              className="w-full h-10 px-3 rounded-md border border-[#252E3E] bg-[#0B0E13] text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
            />

            {error && (
              <div className="px-2.5 py-1.5 rounded border border-[#EF4444]/40 bg-[#EF4444]/10 text-xs text-[#FCA5A5]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full h-10 rounded-md bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E16] text-xs font-semibold cursor-pointer"
            >
              {busy
                ? lang === "uz"
                  ? "Bajarilmoqda..."
                  : "Please wait..."
                : tab === "register"
                  ? lang === "uz"
                    ? "Hisob ochish"
                    : "Create account"
                  : lang === "uz"
                    ? "Kirish"
                    : "Sign in"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
