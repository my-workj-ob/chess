"use client";

import { useEffect } from "react";
import { authenticateTelegram } from "@/lib/api";

export interface TelegramUserInfo {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: TelegramUserInfo;
  };
  ready: () => void;
  expand: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
    notificationOccurred?: (type: "error" | "success" | "warning") => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramStartParam(): string {
  if (typeof window === "undefined") {
    return "";
  }
  return window.Telegram?.WebApp?.initDataUnsafe?.start_param?.trim() || "";
}

export function getTelegramDisplayName(): string {
  if (typeof window === "undefined") {
    return "";
  }
  const user = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (!user) {
    return "";
  }
  if (user.first_name) {
    return user.last_name ? `${user.first_name} ${user.last_name}`.trim() : user.first_name;
  }
  return user.username ? `@${user.username}` : "";
}

export function triggerHaptic(style: "light" | "medium" = "light"): void {
  if (typeof window === "undefined") {
    return;
  }
  window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.(style);
}

export function shareViaTelegram(shareUrl: string, text: string): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`;
  const wa = window.Telegram?.WebApp;
  if (wa?.openTelegramLink) {
    wa.openTelegramLink(tgUrl);
    return true;
  }
  window.open(tgUrl, "_blank", "noopener,noreferrer");
  return true;
}

export function TelegramBridge() {
  useEffect(() => {
    const wa = window.Telegram?.WebApp;
    if (!wa) {
      return;
    }
    wa.ready();
    wa.expand();
    wa.disableVerticalSwipes?.();
    wa.setHeaderColor?.("#0F131A");
    wa.setBackgroundColor?.("#0B0E13");
    if (wa.initData) {
      authenticateTelegram(wa.initData).catch(() => {});
    }
  }, []);

  return null;
}
