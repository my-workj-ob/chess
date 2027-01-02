"use client";

import React, { useEffect } from "react";
import {
  BarChart3,
  BookMarked,
  Brain,
  Compass,
  Crown,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Swords,
  User as UserIcon,
  X,
} from "lucide-react";
import type { Language } from "@/lib/types";

export type WorkbenchMode = "play" | "analyze" | "library" | "coach" | "import" | "pricing" | "settings";

interface AppSidebarProps {
  mode: WorkbenchMode;
  lang: Language;
  collapsed: boolean;
  mobileOpen: boolean;
  userName?: string;
  userElo?: number;
  onSelectMode: (mode: WorkbenchMode) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onOpenImport: () => void;
  onOpenPricing: () => void;
  onOpenAccount: () => void;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
}

export function AppSidebar({
  mode,
  lang,
  collapsed,
  mobileOpen,
  userName,
  userElo,
  onSelectMode,
  onToggleCollapse,
  onCloseMobile,
  onOpenImport,
  onOpenPricing,
  onOpenAccount,
  onOpenSettings,
  onOpenOnboarding,
}: AppSidebarProps) {
  useEffect(() => {
    if (!mobileOpen) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseMobile();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen, onCloseMobile]);

  const primaryItems: Array<{
    key: WorkbenchMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: "play", label: lang === "uz" ? "O'ynash" : "Play", icon: Swords },
    { key: "analyze", label: lang === "uz" ? "Tahlil" : "Analyze", icon: BarChart3 },
    { key: "coach", label: lang === "uz" ? "Shaxmat murabbiyi" : "Chess Coach", icon: Brain },
    { key: "library", label: lang === "uz" ? "O'yinlarim" : "My Games", icon: BookMarked },
  ];

  const utilityItems: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
  }> = [
    {
      key: "import",
      label: lang === "uz" ? "O'yin yuklash" : "Import Game",
      icon: Download,
      onClick: onOpenImport,
    },
    {
      key: "pricing",
      label: lang === "uz" ? "Tariflar" : "Pricing",
      icon: Crown,
      onClick: onOpenPricing,
    },
    {
      key: "settings",
      label: lang === "uz" ? "Sozlamalar" : "Settings",
      icon: SlidersHorizontal,
      onClick: onOpenSettings,
    },
    {
      key: "guide",
      label: lang === "uz" ? "Tanishuv" : "Overview",
      icon: Compass,
      onClick: onOpenOnboarding,
    },
  ];

  const renderNav = (isExpanded: boolean, closeAfterClick: boolean) => (
    <div className="flex flex-col h-full justify-between py-4 px-3 select-none">
      <div className="space-y-4">
        <div className="space-y-1">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            const active = mode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={!isExpanded ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  onSelectMode(item.key);
                  if (closeAfterClick) {
                    onCloseMobile();
                  }
                }}
                className={`w-full h-11 rounded-lg flex items-center gap-3 px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  isExpanded ? "justify-start" : "justify-center"
                } ${
                  active
                    ? "bg-[#10B981]/14 text-[#34D399] border border-[#10B981]/25"
                    : "text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171D28] border border-transparent"
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {isExpanded && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>

        <div className="border-t border-[#1D2431] pt-3 space-y-1">
          {utilityItems.map((item) => {
            const Icon = item.icon;
            const active =
              (item.key === "import" && mode === "import") ||
              (item.key === "pricing" && mode === "pricing") ||
              (item.key === "settings" && mode === "settings");
            const isPricing = item.key === "pricing";
            return (
              <button
                key={item.key}
                type="button"
                title={!isExpanded ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  item.onClick();
                  if (closeAfterClick) {
                    onCloseMobile();
                  }
                }}
                className={`w-full h-9 rounded-lg flex items-center gap-3 px-2.5 text-xs transition-colors cursor-pointer ${
                  isExpanded ? "justify-start" : "justify-center"
                } ${
                  active && isPricing
                    ? "bg-[#F59E0B]/14 text-[#FBBF24] border border-[#F59E0B]/30 font-medium"
                    : active
                      ? "bg-[#10B981]/14 text-[#34D399] border border-[#10B981]/25 font-medium"
                      : isPricing
                        ? "text-[#FBBF24] hover:bg-[#F59E0B]/10 border border-[#F59E0B]/20 font-medium"
                        : "text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171D28] border border-transparent"
                }`}
              >
                <Icon className={`w-[17px] h-[17px] shrink-0 ${isPricing ? "text-[#F59E0B]" : ""}`} />
                {isExpanded && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-[#1D2431] pt-2.5 space-y-1">
        <button
          type="button"
          title={!isExpanded ? userName || (lang === "uz" ? "Hisob" : "Account") : undefined}
          onClick={() => {
            onOpenAccount();
            if (closeAfterClick) {
              onCloseMobile();
            }
          }}
          className={`w-full h-10 rounded-lg flex items-center gap-2.5 px-2.5 text-xs text-[#CBD5E1] hover:bg-[#171D28] transition-colors cursor-pointer ${
            isExpanded ? "justify-start" : "justify-center"
          }`}
        >
          <UserIcon className="w-[17px] h-[17px] text-[#10B981] shrink-0" />
          {isExpanded && (
            <div className="min-w-0 flex-1 text-left">
              <div className="truncate font-medium text-[#F1F5F9]">{userName || (lang === "uz" ? "Mehmon" : "Guest")}</div>
              {typeof userElo === "number" && (
                <div className="font-mono text-[10px] text-[#34D399]">{userElo} Elo</div>
              )}
            </div>
          )}
        </button>

        {!closeAfterClick && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? (lang === "uz" ? "Menyuni ochish" : "Expand sidebar") : (lang === "uz" ? "Menyuni yig‘ish" : "Collapse sidebar")}
            title={
              collapsed
                ? lang === "uz"
                  ? "Menyuni ochish"
                  : "Expand sidebar"
                : lang === "uz"
                  ? "Menyuni yig'ish"
                  : "Collapse sidebar"
            }
            className={`w-full h-9 rounded-lg flex items-center gap-3 px-2.5 text-xs text-[#64748B] hover:text-[#CBD5E1] hover:bg-[#171D28] transition-colors cursor-pointer ${
              isExpanded ? "justify-start" : "justify-center"
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-[17px] h-[17px] shrink-0" />
            ) : (
              <PanelLeftClose className="w-[17px] h-[17px] shrink-0" />
            )}
            {isExpanded && (
              <span className="truncate">{lang === "uz" ? "Yig'ish" : "Collapse"}</span>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        aria-label={lang === "uz" ? "Asosiy menyu" : "Main navigation"}
        className={`workspace-sidebar hidden md:flex shrink-0 flex-col border-r transition-[width] duration-200 ease-out motion-reduce:transition-none ${
          collapsed ? "w-[60px]" : "w-[208px]"
        }`}
      >
        {renderNav(!collapsed, false)}
      </aside>

      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === "uz" ? "Menyu" : "Navigation menu"}
          onClick={onCloseMobile}
          className="md:hidden fixed inset-0 z-50 bg-[#07090D]/75 flex"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="workspace-sidebar w-[248px] max-w-[80vw] h-full border-r border-[#232B38] flex flex-col shadow-2xl"
          >
            <div className="h-12 px-3.5 border-b border-[#1D2431] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img
                  src="/logo.jpg"
                  alt="MiraChess"
                  width={24}
                  height={24}
                  className="w-6 h-6 rounded-md object-cover"
                />
                <span className="text-sm font-semibold text-[#F8FAFC]">MiraChess</span>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                className="w-8 h-8 rounded-md flex items-center justify-center text-[#94A3B8] hover:bg-[#171D28] cursor-pointer"
                aria-label={lang === "uz" ? "Menyuni yopish" : "Close navigation"}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">{renderNav(true, true)}</div>
          </div>
        </div>
      )}
    </>
  );
}
