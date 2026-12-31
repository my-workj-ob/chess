"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  Ban,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  FileText,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Radio,
  RefreshCw,
  Search,
  Shield,
  Swords,
  Trophy,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  closeAdminRoom,
  fetchAdminAnalytics,
  fetchAdminAuditLogs,
  fetchAdminGames,
  fetchAdminOverview,
  fetchAdminRooms,
  fetchAdminUsers,
  getStoredAdminKey,
  revokeAllUserSessions,
  setStoredAdminKey,
  setStoredAdminTotp,
  updateAdminUser,
  type AdminAnalyticsReport,
  type AdminAuditLogRow,
  type AdminGameRow,
  type AdminOverviewResponse,
  type AdminRoomRow,
  type AdminUserRow,
} from "@/lib/adminApi";

type AdminSection = "overview" | "rooms" | "players" | "games" | "analytics" | "audit" | "system";

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function StatusPill({
  tone,
  label,
}: {
  tone: "lime" | "amber" | "rose" | "slate" | "sky";
  label: string;
}) {
  const styles = {
    lime: "bg-[#A3E635]/12 text-[#A3E635] border-[#A3E635]/25",
    amber: "bg-[#F59E0B]/12 text-[#FBBF24] border-[#F59E0B]/25",
    rose: "bg-[#EF4444]/12 text-[#F87171] border-[#EF4444]/25",
    slate: "bg-[#272A32] text-[#A1A6B3] border-[#343844]",
    sky: "bg-[#38BDF8]/12 text-[#7DD3FC] border-[#38BDF8]/25",
  }[tone];

  const Icon =
    tone === "lime"
      ? CheckCircle2
      : tone === "amber"
        ? Clock
        : tone === "rose"
          ? XCircle
          : Radio;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap ${styles}`}
    >
      <Icon className="w-3 h-3" />
      <span>{label}</span>
    </span>
  );
}

export default function AdminDashboardPage() {
  const [section, setSection] = useState<AdminSection>("overview");
  const [authorized, setAuthorized] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);
  const [keyInput, setKeyInput] = useState<string>("");
  const [totpInput, setTotpInput] = useState<string>("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [rooms, setRooms] = useState<AdminRoomRow[]>([]);
  const [roomFilter, setRoomFilter] = useState<string>("all");

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersTotal, setUsersTotal] = useState<number>(0);
  const [userFilter, setUserFilter] = useState<string>("all");
  const [userSearch, setUserSearch] = useState<string>("");
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [editingEloId, setEditingEloId] = useState<string | null>(null);
  const [editingEloVal, setEditingEloVal] = useState<string>("");

  const [games, setGames] = useState<AdminGameRow[]>([]);
  const [gamesTotal, setGamesTotal] = useState<number>(0);
  const [gameFilter, setGameFilter] = useState<string>("all");
  const [gameSearch, setGameSearch] = useState<string>("");
  const [analytics, setAnalytics] = useState<AdminAnalyticsReport | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRow[]>([]);

  const [refreshing, setRefreshing] = useState<boolean>(false);

  const loadAll = useCallback(
    async (explicitKey?: string) => {
      setRefreshing(true);
      try {
        const [ov, rm, us, gm, an, aud] = await Promise.all([
          fetchAdminOverview(explicitKey),
          fetchAdminRooms(roomFilter, explicitKey),
          fetchAdminUsers({ q: userSearch, filter: userFilter, limit: 50 }, explicitKey),
          fetchAdminGames({ q: gameSearch, filter: gameFilter, limit: 50 }, explicitKey),
          fetchAdminAnalytics(explicitKey).catch(() => null),
          fetchAdminAuditLogs(explicitKey).catch(() => []),
        ]);
        setOverview(ov);
        setRooms(rm.items);
        setUsers(us.items);
        setUsersTotal(us.totalCount);
        setGames(gm.items);
        setGamesTotal(gm.totalCount);
        setAnalytics(an);
        setAuditLogs(aud);
        setAuthorized(true);
        setAuthError(null);
      } catch (err) {
        if (err instanceof Error && err.message === "UNAUTHORIZED") {
          setAuthorized(false);
          if (explicitKey) {
            setAuthError("Admin kaliti noto'g'ri yoki ruxsat yo'q.");
          }
        }
      } finally {
        setCheckingAuth(false);
        setRefreshing(false);
      }
    },
    [roomFilter, userFilter, userSearch, gameFilter, gameSearch]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!authorized) {
      return;
    }
    const id = window.setInterval(() => {
      void loadAll();
    }, 10000);
    return () => window.clearInterval(id);
  }, [authorized, loadAll]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = keyInput.trim();
    if (!clean) {
      return;
    }
    setStoredAdminKey(clean);
    setStoredAdminTotp(totpInput.trim());
    await loadAll(clean);
  };

  const handleAdminLogout = () => {
    setStoredAdminKey("");
    setStoredAdminTotp("");
    setKeyInput("");
    setTotpInput("");
    setAuthorized(false);
  };

  const handleSaveElo = async (userId: string) => {
    const parsed = Number(editingEloVal);
    if (!Number.isFinite(parsed) || parsed < 100 || parsed > 3500) {
      setEditingEloId(null);
      return;
    }
    try {
      await updateAdminUser(userId, { elo: Math.round(parsed) });
      setEditingEloId(null);
      await loadAll();
    } catch {}
  };

  const handleCyclePlan = async (u: AdminUserRow) => {
    const next = u.planTier === "free" ? "pro" : u.planTier === "pro" ? "premium" : "free";
    try {
      await updateAdminUser(u.id, { planTier: next });
      await loadAll();
    } catch {}
  };

  const handleToggleBan = async (u: AdminUserRow) => {
    try {
      await updateAdminUser(u.id, { isBanned: !u.isBanned });
      await loadAll();
    } catch {}
  };

  const handleCloseRoom = async (code: string) => {
    try {
      await closeAdminRoom(code);
      await loadAll();
    } catch {}
  };

  const toggleUserCheck = (id: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#121316] text-[#E4E6EB] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#8F94A2]">
          <Loader2 className="w-4 h-4 text-[#A3E635] animate-spin" />
          <span>Admin panel yuklanmoqda...</span>
        </div>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="min-h-screen bg-[#121316] text-[#E4E6EB] flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl border border-[#24262C] bg-[#17181C] p-6 space-y-5 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#A3E635]/15 border border-[#A3E635]/30 flex items-center justify-center">
              <Shield className="w-5 h-5 text-[#A3E635]" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-[#F4F5F7]">MiraChess Admin</h1>
              <p className="text-xs text-[#8F94A2]">Boshqaruv paneliga kirish</p>
            </div>
          </div>

          <form onSubmit={handleLoginSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#A1A6B3]">Admin kaliti</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#6B707F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="CHESSUZ_ADMIN_KEY"
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#2A2D35] bg-[#121316] text-xs text-[#F4F5F7] placeholder:text-[#5B606E] focus:outline-none focus:border-[#A3E635]"
                  autoFocus
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#A1A6B3]">MFA kod (ixtiyoriy)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpInput}
                onChange={(e) => setTotpInput(e.target.value.replace(/\D/g, ""))}
                placeholder="6 xonali Authenticator kodi"
                className="w-full h-10 px-3 rounded-lg border border-[#2A2D35] bg-[#121316] text-xs font-mono text-[#F4F5F7] placeholder:text-[#5B606E] focus:outline-none focus:border-[#A3E635]"
              />
            </div>

            {authError && (
              <div className="px-3 py-2 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 text-xs text-[#FCA5A5]">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={refreshing}
              className="w-full h-10 rounded-lg bg-[#A3E635] hover:bg-[#8ED422] disabled:opacity-50 text-[#11150A] text-xs font-semibold cursor-pointer transition-colors"
            >
              {refreshing ? "Tekshirilmoqda..." : "Kirish"}
            </button>
          </form>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-[#8F94A2] hover:text-[#F4F5F7]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>MiraChess platformasiga qaytish</span>
          </Link>
        </div>
      </div>
    );
  }

  const navItems: Array<{ key: AdminSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: "overview", label: "Umumiy", icon: LayoutDashboard },
    { key: "rooms", label: "Jonli xonalar", icon: Swords },
    { key: "players", label: "O'yinchilar", icon: Users },
    { key: "games", label: "O'yinlar", icon: BookOpen },
    { key: "analytics", label: "Analitika", icon: BarChart3 },
    { key: "audit", label: "Audit log", icon: FileText },
    { key: "system", label: "Tizim", icon: Activity },
  ];

  const stats = overview?.users;
  const rmStats = overview?.rooms;
  const sys = overview?.system;

  return (
    <div className="min-h-screen bg-[#121316] text-[#E4E6EB] flex">
      <aside className="hidden md:flex w-[64px] shrink-0 border-r border-[#22242A] bg-[#141519] flex-col items-center py-4 justify-between">
        <div className="flex flex-col items-center gap-6">
          <Link
            href="/"
            className="w-9 h-9 rounded-lg overflow-hidden border border-[#2A2D35] flex items-center justify-center"
            title="MiraChess"
          >
            <img src="/logo.jpg" alt="MiraChess" width={36} height={36} className="w-full h-full object-cover" />
          </Link>
          <nav className="flex flex-col items-center gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  title={item.label}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    active
                      ? "bg-[#A3E635]/14 text-[#A3E635] border border-[#A3E635]/25"
                      : "text-[#7A7F8D] hover:text-[#E4E6EB] hover:bg-[#1C1E24]"
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" />
                </button>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={handleAdminLogout}
          title="Chiqish"
          className="w-10 h-10 rounded-xl flex items-center justify-center text-[#7A7F8D] hover:text-[#F87171] hover:bg-[#1C1E24] cursor-pointer"
        >
          <LogOut className="w-[18px] h-[18px]" />
        </button>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 border-b border-[#22242A] bg-[#141519]/90 px-4 sm:px-7 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <span className="text-sm font-semibold text-[#F4F5F7] tracking-tight whitespace-nowrap">
              MiraChess platform
            </span>
            <nav className="hidden lg:flex items-center gap-5 text-xs">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  className={`cursor-pointer transition-colors ${
                    section === item.key
                      ? "text-[#F4F5F7] font-medium"
                      : "text-[#7A7F8D] hover:text-[#D1D5DF]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#262830] bg-[#1A1B20] hover:bg-[#22242B] text-xs text-[#C8CCD6] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#A3E635]" : ""}`} />
              <span className="hidden sm:inline">Yangilash</span>
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#262830] bg-[#1A1B20] hover:bg-[#22242B] text-xs text-[#C8CCD6]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Saytga</span>
            </Link>
          </div>
        </header>

        <div className="md:hidden flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[#22242A] bg-[#141519] px-3 py-2">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setSection(item.key)}
              className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                section === item.key
                  ? "bg-[#24262E] text-[#F4F5F7]"
                  : "text-[#7A7F8D]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 overflow-y-auto px-4 sm:px-7 py-5 sm:py-7 max-w-[1320px] w-full space-y-6">
          {section === "overview" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F5F7] tracking-tight">
                    Overview
                  </h1>
                  <p className="text-xs text-[#7A7F8D] mt-0.5">
                    Platforma holati, jonli o‘yinlar va ro‘yxatdan o‘tgan shaxmatchilar statistikasi
                  </p>
                </div>
                {sys && (
                  <StatusPill
                    tone="lime"
                    label={`${sys.engine} • ${sys.storage.toUpperCase()} • ${sys.wsConnections}/${sys.wsLimit} WS`}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#8F94A2]">
                    <span>Ro‘yxatdan o‘tganlar</span>
                    <Users className="w-4 h-4 text-[#A3E635]" />
                  </div>
                  <div className="text-2xl font-semibold font-mono text-[#F4F5F7]">
                    {stats?.registeredUsers ?? 0}
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Jami: {stats?.totalUsers ?? 0} • Telegram: {stats?.telegramUsers ?? 0} • +{stats?.usersLast24h ?? 0} (24s)
                  </div>
                </div>

                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#8F94A2]">
                    <span>Ochiq & Jonli xonalar</span>
                    <Swords className="w-4 h-4 text-[#FBBF24]" />
                  </div>
                  <div className="text-2xl font-semibold font-mono text-[#F4F5F7]">
                    {(rmStats?.waiting ?? 0) + (rmStats?.playing ?? 0)}
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Ochiq: {rmStats?.waiting ?? 0} • O‘ynalmoqda: {rmStats?.playing ?? 0} • Tugagan: {rmStats?.finished ?? 0}
                  </div>
                </div>

                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#8F94A2]">
                    <span>O‘rtacha / Top Elo</span>
                    <Trophy className="w-4 h-4 text-[#38BDF8]" />
                  </div>
                  <div className="text-2xl font-semibold font-mono text-[#F4F5F7]">
                    {stats?.averageElo ? Math.round(stats.averageElo) : 300}
                    <span className="text-xs font-normal text-[#7A7F8D] ml-2">
                      top {stats?.topElo || 300}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Boshlang‘ich reyting: 300 Elo (faqat ro‘yxatdan o‘tganlar)
                  </div>
                </div>

                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#8F94A2]">
                    <span>Saqlangan o‘yinlar</span>
                    <Database className="w-4 h-4 text-[#A3E635]" />
                  </div>
                  <div className="text-2xl font-semibold font-mono text-[#F4F5F7]">
                    {stats?.totalGames ?? 0}
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Tahlil qilingan: {stats?.analyzedGames ?? 0} • Kesh: {stats?.cachedPositions ?? 0} poz.
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#24262C] bg-[#17181C] overflow-hidden">
                <div className="px-4 py-3.5 border-b border-[#22242A] flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F4F5F7]">Oxirgi faol xonalar</h2>
                  <button
                    type="button"
                    onClick={() => setSection("rooms")}
                    className="text-xs text-[#A3E635] hover:underline cursor-pointer"
                  >
                    Barchasini ko‘rish
                  </button>
                </div>
                {rooms.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#7A7F8D]">
                    Hozircha faol xonalar yo‘q
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#22242A] text-[#7A7F8D] font-medium">
                          <th className="py-3 px-4">Kod</th>
                          <th className="py-3 px-4">Oqlar vs Qoralar</th>
                          <th className="py-3 px-4">Vaqt</th>
                          <th className="py-3 px-4">Holat</th>
                          <th className="py-3 px-4">Yurish</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1F2127]">
                        {rooms.slice(0, 6).map((rm) => (
                          <tr key={rm.code} className="hover:bg-[#1B1D23] transition-colors">
                            <td className="py-3 px-4 font-mono text-[#A1A6B3]">#{rm.code}</td>
                            <td className="py-3 px-4 text-[#F4F5F7] font-medium">
                              {rm.whiteName || "Kutilmoqda"}
                              {rm.whiteElo ? ` (${rm.whiteElo})` : ""} — {rm.blackName || "Kutilmoqda"}
                              {rm.blackElo ? ` (${rm.blackElo})` : ""}
                            </td>
                            <td className="py-3 px-4 font-mono text-[#A1A6B3]">{rm.timeLabel}</td>
                            <td className="py-3 px-4">
                              <StatusPill
                                tone={
                                  rm.status === "playing"
                                    ? "lime"
                                    : rm.status === "waiting"
                                      ? "amber"
                                      : "slate"
                                }
                                label={
                                  rm.status === "playing"
                                    ? "O'ynalmoqda"
                                    : rm.status === "waiting"
                                      ? "Ochiq"
                                      : rm.result
                                }
                              />
                            </td>
                            <td className="py-3 px-4 font-mono text-[#A1A6B3]">{rm.moves}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {section === "rooms" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F5F7] tracking-tight">
                  Live Rooms
                </h1>
                <span className="font-mono text-xs text-[#7A7F8D]">{rooms.length} ta xona</span>
              </div>

              <div className="inline-flex items-center p-1 rounded-xl border border-[#24262C] bg-[#17181C] gap-1">
                {(
                  [
                    ["all", "All"],
                    ["waiting", "Ochiq"],
                    ["playing", "O'ynalmoqda"],
                    ["finished", "Tugagan"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setRoomFilter(k)}
                    className={`h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      roomFilter === k
                        ? "bg-[#25272F] text-[#F4F5F7]"
                        : "text-[#8F94A2] hover:text-[#E4E6EB]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-[#24262C] bg-[#17181C] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#22242A] text-[#7A7F8D] font-medium">
                        <th className="py-3 px-4">Room ID</th>
                        <th className="py-3 px-4">O‘yinchilar</th>
                        <th className="py-3 px-4">Vaqt</th>
                        <th className="py-3 px-4">Holat</th>
                        <th className="py-3 px-4">Yurishlar</th>
                        <th className="py-3 px-4 text-right">Amal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2127]">
                      {rooms.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-[#7A7F8D]">
                            Bu filtr bo‘yicha xona topilmadi
                          </td>
                        </tr>
                      ) : (
                        rooms.map((rm) => (
                          <tr key={rm.code} className="hover:bg-[#1B1D23] transition-colors">
                            <td className="py-3.5 px-4 font-mono text-[#A1A6B3]">RM-{rm.code}</td>
                            <td className="py-3.5 px-4 text-[#F4F5F7] font-medium">
                              {rm.whiteName || "Kutilmoqda"}
                              {rm.whiteElo ? ` (${rm.whiteElo})` : ""} vs{" "}
                              {rm.blackName || "Kutilmoqda"}
                              {rm.blackElo ? ` (${rm.blackElo})` : ""}
                            </td>
                            <td className="py-3.5 px-4 font-mono text-[#A1A6B3]">{rm.timeLabel}</td>
                            <td className="py-3.5 px-4">
                              <StatusPill
                                tone={
                                  rm.status === "playing"
                                    ? "lime"
                                    : rm.status === "waiting"
                                      ? "amber"
                                      : "slate"
                                }
                                label={
                                  rm.status === "playing"
                                    ? "Active"
                                    : rm.status === "waiting"
                                      ? "Waiting"
                                      : rm.result
                                }
                              />
                            </td>
                            <td className="py-3.5 px-4 font-mono text-[#A1A6B3]">{rm.moves}</td>
                            <td className="py-3.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => void handleCloseRoom(rm.code)}
                                className="h-7 px-2.5 rounded-md border border-[#EF4444]/30 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 text-[#FCA5A5] text-[11px] font-medium cursor-pointer"
                              >
                                Yopish
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {section === "players" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F5F7] tracking-tight">
                  Players
                  <span className="ml-2 text-sm font-mono font-normal text-[#7A7F8D]">
                    ({usersTotal})
                  </span>
                </h1>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#6B707F] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Ism yoki login qidirish..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#24262C] bg-[#17181C] text-xs text-[#F4F5F7] placeholder:text-[#6B707F] focus:outline-none focus:border-[#A3E635]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl border border-[#24262C] bg-[#17181C] w-fit">
                {(
                  [
                    ["all", "All"],
                    ["registered", "Registered (Elo)"],
                    ["telegram", "Telegram"],
                    ["guests", "Guests"],
                    ["banned", "Banned"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setUserFilter(k)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      userFilter === k
                        ? "bg-[#25272F] text-[#F4F5F7]"
                        : "text-[#8F94A2] hover:text-[#E4E6EB]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-[#24262C] bg-[#17181C] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#22242A] text-[#7A7F8D] font-medium">
                        <th className="py-3 px-4 w-10"></th>
                        <th className="py-3 px-4">O‘yinchi</th>
                        <th className="py-3 px-4">Turi</th>
                        <th className="py-3 px-4">Elo</th>
                        <th className="py-3 px-4">Tarif</th>
                        <th className="py-3 px-4">Holat</th>
                        <th className="py-3 px-4">O‘yinlar</th>
                        <th className="py-3 px-4 text-right">Amal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2127]">
                      {users.map((u) => {
                        const checked = selectedUserIds.has(u.id);
                        return (
                          <tr key={u.id} className="hover:bg-[#1B1D23] transition-colors">
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                onClick={() => toggleUserCheck(u.id)}
                                className={`w-4 h-4 rounded flex items-center justify-center border cursor-pointer transition-colors ${
                                  checked
                                    ? "bg-[#A3E635] border-[#A3E635] text-[#11150A]"
                                    : "border-[#343844] bg-transparent"
                                }`}
                                aria-label="Select player"
                              >
                                {checked && <Check className="w-3 h-3 stroke-[3]" />}
                              </button>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-[#F4F5F7]">{u.displayName}</div>
                              <div className="font-mono text-[10px] text-[#7A7F8D]">
                                {u.username ? `@${u.username}` : u.id}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 capitalize text-[#A1A6B3]">{u.authProvider}</td>
                            <td className="py-3.5 px-4">
                              {editingEloId === u.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <input
                                    type="number"
                                    value={editingEloVal}
                                    onChange={(e) => setEditingEloVal(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") void handleSaveElo(u.id);
                                      if (e.key === "Escape") setEditingEloId(null);
                                    }}
                                    className="w-16 h-7 px-2 rounded border border-[#A3E635] bg-[#121316] font-mono text-xs text-[#F4F5F7]"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveElo(u.id)}
                                    className="h-7 w-7 rounded bg-[#A3E635] text-[#11150A] flex items-center justify-center cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingEloId(null)}
                                    className="h-7 w-7 rounded bg-[#25272F] text-[#A1A6B3] flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingEloId(u.id);
                                    setEditingEloVal(String(u.elo ?? 300));
                                  }}
                                  className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#F4F5F7] hover:text-[#A3E635] cursor-pointer"
                                  title="Elo o'zgartirish"
                                >
                                  <span>{typeof u.elo === "number" ? u.elo : "—"}</span>
                                  <Pencil className="w-3 h-3 text-[#6B707F]" />
                                </button>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                onClick={() => void handleCyclePlan(u)}
                                className="px-2 py-0.5 rounded-md border border-[#2A2D36] bg-[#1E2027] hover:border-[#A3E635]/40 font-mono text-[10px] uppercase text-[#C8CCD6] cursor-pointer"
                                title="Tarifni almashtirish"
                              >
                                {u.planTier}
                              </button>
                            </td>
                            <td className="py-3.5 px-4">
                              {u.isBanned ? (
                                <StatusPill tone="rose" label="Banned" />
                              ) : u.authProvider === "guest" ? (
                                <StatusPill tone="slate" label="Guest" />
                              ) : (
                                <StatusPill tone="lime" label="Active" />
                              )}
                            </td>
                            <td className="py-3.5 px-4 font-mono text-[#A1A6B3]">
                              {u.savedGames} • {u.wins ?? 0}G/{u.losses ?? 0}M
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void revokeAllUserSessions(u.id).then(() => loadAll())}
                                  title="Barcha sessiyalarni tugatish"
                                  className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-[#2A2D36] bg-[#1E2027] hover:border-[#FBBF24]/40 text-[#C8CCD6] text-[11px] cursor-pointer"
                                >
                                  <KeyRound className="w-3 h-3 text-[#FBBF24]" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleBan(u)}
                                  className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer ${
                                    u.isBanned
                                      ? "border-[#A3E635]/30 bg-[#A3E635]/10 text-[#A3E635]"
                                      : "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#FCA5A5]"
                                  }`}
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>{u.isBanned ? "Ochish" : "Ban"}</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {section === "games" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F5F7] tracking-tight">
                  Saved Games
                  <span className="ml-2 text-sm font-mono font-normal text-[#7A7F8D]">
                    ({gamesTotal})
                  </span>
                </h1>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#6B707F] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={gameSearch}
                    onChange={(e) => setGameSearch(e.target.value)}
                    placeholder="O'yin yoki egasi..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#24262C] bg-[#17181C] text-xs text-[#F4F5F7] placeholder:text-[#6B707F] focus:outline-none focus:border-[#A3E635]"
                  />
                </div>
              </div>

              <div className="inline-flex items-center p-1 rounded-xl border border-[#24262C] bg-[#17181C] gap-1">
                {(
                  [
                    ["all", "All"],
                    ["analyzed", "Reviewed"],
                    ["live", "Live"],
                    ["imported", "Imported"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setGameFilter(k)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                      gameFilter === k
                        ? "bg-[#25272F] text-[#F4F5F7]"
                        : "text-[#8F94A2] hover:text-[#E4E6EB]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-[#24262C] bg-[#17181C] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#22242A] text-[#7A7F8D] font-medium">
                        <th className="py-3 px-4">O‘yin</th>
                        <th className="py-3 px-4">Egasi</th>
                        <th className="py-3 px-4">Manba</th>
                        <th className="py-3 px-4">Natija</th>
                        <th className="py-3 px-4">Tahlil</th>
                        <th className="py-3 px-4">Yurish</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2127]">
                      {games.map((g) => (
                        <tr key={g.id} className="hover:bg-[#1B1D23] transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-[#F4F5F7] truncate max-w-[240px]">
                              {g.title}
                            </div>
                            <div className="text-[11px] text-[#7A7F8D] truncate max-w-[240px]">
                              {g.openingName || g.gameDate}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-[#A1A6B3]">{g.ownerName}</td>
                          <td className="py-3.5 px-4 capitalize text-[#A1A6B3]">{g.source}</td>
                          <td className="py-3.5 px-4 font-mono text-[#F4F5F7]">{g.result}</td>
                          <td className="py-3.5 px-4">
                            {g.analysisStatus === "complete" ? (
                              <StatusPill
                                tone="lime"
                                label={
                                  g.whiteAccuracy !== undefined
                                    ? `${g.whiteAccuracy.toFixed(0)}% / ${(g.blackAccuracy ?? 0).toFixed(0)}%`
                                    : "Reviewed"
                                }
                              />
                            ) : g.analysisStatus === "partial" ? (
                              <StatusPill tone="amber" label="Partial" />
                            ) : (
                              <StatusPill tone="slate" label="Pending" />
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-[#A1A6B3]">{g.plyCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {section === "analytics" && analytics && (
            <div className="space-y-4">
              <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F5F7] tracking-tight">
                Visitor Analytics & Conversion Funnel
              </h1>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-1">
                  <div className="text-xs text-[#8F94A2]">Unique Sessions</div>
                  <div className="text-2xl font-mono font-semibold text-[#F4F5F7]">
                    {analytics.uniqueSessions}
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Web: {analytics.websiteSessions} • TG: {analytics.telegramSessions}
                  </div>
                </div>
                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-1">
                  <div className="text-xs text-[#8F94A2]">Likely Human / Verified</div>
                  <div className="text-2xl font-mono font-semibold text-[#A3E635]">
                    {analytics.likelyHuman + analytics.verifiedSessions}
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Verified: {analytics.verifiedSessions}
                  </div>
                </div>
                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-1">
                  <div className="text-xs text-[#8F94A2]">Suspected Bots / Crawlers</div>
                  <div className="text-2xl font-mono font-semibold text-[#FBBF24]">
                    {analytics.suspectedBots}
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Crawlers: {analytics.verifiedCrawlers}
                  </div>
                </div>
                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-1">
                  <div className="text-xs text-[#8F94A2]">Device Split</div>
                  <div className="text-lg font-mono font-semibold text-[#F4F5F7]">
                    M:{analytics.mobileSessions} / D:{analytics.desktopSessions}
                  </div>
                  <div className="text-[11px] text-[#7A7F8D]">
                    Tablet: {analytics.tabletSessions}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#24262C] bg-[#17181C] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#22242A] text-sm font-semibold text-[#F4F5F7]">
                  Conversion Funnel
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#22242A] text-[#7A7F8D] font-medium">
                        <th className="py-3 px-4">Bosqich</th>
                        <th className="py-3 px-4">Unique Sessions</th>
                        <th className="py-3 px-4">Conversion %</th>
                        <th className="py-3 px-4">Drop-off %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2127]">
                      {analytics.funnel.map((step) => (
                        <tr key={step.eventName} className="hover:bg-[#1B1D23]">
                          <td className="py-3 px-4 font-mono text-[#F4F5F7]">{step.eventName}</td>
                          <td className="py-3 px-4 font-mono text-[#A3E635] font-semibold">
                            {step.uniqueSessions}
                          </td>
                          <td className="py-3 px-4 font-mono text-[#C8CCD6]">{step.conversionPct}%</td>
                          <td className="py-3 px-4 font-mono text-[#F87171]">{step.dropOffPct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {section === "audit" && (
            <div className="space-y-4">
              <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F5F7] tracking-tight">
                Admin Audit Logs
              </h1>
              <div className="rounded-xl border border-[#24262C] bg-[#17181C] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#22242A] text-[#7A7F8D] font-medium">
                        <th className="py-3 px-4">Amal</th>
                        <th className="py-3 px-4">Admin</th>
                        <th className="py-3 px-4">Nishon</th>
                        <th className="py-3 px-4">Sabab</th>
                        <th className="py-3 px-4">Natija</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2127]">
                      {auditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-[#7A7F8D]">
                            Hali audit yozuvlari yo‘q
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((logItem) => (
                          <tr key={logItem.id} className="hover:bg-[#1B1D23]">
                            <td className="py-3 px-4 font-mono text-[#F4F5F7]">{logItem.action}</td>
                            <td className="py-3 px-4 font-mono text-[#A1A6B3]">{logItem.actorId}</td>
                            <td className="py-3 px-4 font-mono text-[#A1A6B3]">{logItem.targetUserId || "—"}</td>
                            <td className="py-3 px-4 text-[#C8CCD6]">{logItem.reason || "—"}</td>
                            <td className="py-3 px-4">
                              <StatusPill tone="lime" label={logItem.outcome} />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {section === "system" && sys && (
            <div className="space-y-4">
              <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F5F7] tracking-tight">
                System & Engine Health
              </h1>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-[#8F94A2]">
                    <Cpu className="w-4 h-4 text-[#A3E635]" />
                    <span>Chess Engine</span>
                  </div>
                  <div className="text-base font-semibold text-[#F4F5F7]">{sys.engine}</div>
                  <div className="text-xs text-[#7A7F8D]">
                    Workers: {sys.poolHealthy}/{sys.poolSize} sog‘lom • Band: {sys.poolBusy}
                  </div>
                </div>

                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-[#8F94A2]">
                    <Database className="w-4 h-4 text-[#38BDF8]" />
                    <span>Database & Cache</span>
                  </div>
                  <div className="text-base font-semibold uppercase text-[#F4F5F7]">{sys.storage}</div>
                  <div className="text-xs text-[#7A7F8D]">
                    Cache hit: {(sys.cacheHitRate * 100).toFixed(1)}% • Jami so‘rovlar: {sys.requestsTotal}
                  </div>
                </div>

                <div className="rounded-xl border border-[#24262C] bg-[#17181C] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-[#8F94A2]">
                    <Activity className="w-4 h-4 text-[#FBBF24]" />
                    <span>Runtime Resources</span>
                  </div>
                  <div className="text-base font-semibold font-mono text-[#F4F5F7]">
                    {sys.memoryMB.toFixed(1)} MB • {sys.goroutines} goroutine
                  </div>
                  <div className="text-xs text-[#7A7F8D]">
                    Uptime: {formatUptime(sys.uptimeSeconds)} • WS: {sys.wsConnections}/{sys.wsLimit}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
