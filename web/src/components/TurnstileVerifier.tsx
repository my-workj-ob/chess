"use client";

import { useEffect, useRef } from "react";
import { verifyTurnstileToken } from "@/lib/guestAnalyticsApi";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          theme?: "dark" | "light" | "auto";
          size?: "normal" | "compact" | "invisible";
          callback?: (token: string) => void;
          "error-callback"?: () => void;
        }
      ) => string;
      remove?: (widgetId: string) => void;
    };
  }
}

const VERIFIED_KEY = "mirachess_turnstile_verified_v1";

export function TurnstileVerifier() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    const siteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
    if (!siteKey || typeof window === "undefined") {
      return;
    }
    try {
      if (window.sessionStorage.getItem(VERIFIED_KEY) === "1") {
        return;
      }
    } catch {}

    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile || widgetIdRef.current) {
        return;
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: "dark",
        size: "invisible",
        callback: (token: string) => {
          void verifyTurnstileToken(token).then((ok) => {
            if (ok) {
              try {
                window.sessionStorage.setItem(VERIFIED_KEY, "1");
              } catch {}
            }
          });
        },
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      if (existing) {
        existing.addEventListener("load", mountWidget, { once: true });
      } else {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.addEventListener("load", mountWidget, { once: true });
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile?.remove) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, []);

  if (!(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim()) {
    return null;
  }

  return <div ref={containerRef} className="hidden" aria-hidden="true" />;
}
