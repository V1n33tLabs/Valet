import { useState } from "react";
import {
  LayoutGrid,
  Users,
  Radio,
  Sparkles,
  TrendingUp,
  Briefcase,
  Search,
  History,
  FileText,
  ShoppingBag,
  MessageSquare,
  Trophy,
  Settings,
  UserCheck,
  RefreshCw,
  Shield,
  Check,
  ChevronUp,
  Map as MapIcon,
  Flame,
} from "lucide-react";
import type { Account } from "../types/account";
import { getRankColor, getRankIconUrl, getRankLabel, getUniqueAccountCard } from "../utils/rankHelpers";

export type AppView =
  | "dashboard"
  | "friends"
  | "live"
  | "ai-analysis"
  | "progression"
  | "loadout"
  | "player-search"
  | "matches"
  | "mmr"
  | "memo"
  | "activity"
  | "shop"
  | "discord"
  | "leaderboard"
  | "settings"
  | "accounts"
  | "tactical-board"
  | "warmup";

interface SidebarProps {
  view: AppView;
  onViewChange: (view: AppView) => void;
  accounts: Account[];
  accountCount: number;
  activeAccount: Account | null;
  onSelectAccount: (id: string) => void;
}

interface NavItem {
  id: AppView;
  label: string;
  icon: typeof LayoutGrid;
  badge?: string | number;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

export function Sidebar({
  view,
  onViewChange,
  accounts,
  accountCount,
  activeAccount,
  onSelectAccount,
}: SidebarProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const sections: NavSection[] = [
    {
      title: "🎮 Play",
      items: [
        { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
        { id: "friends", label: "Friends", icon: Users },
        { id: "live", label: "Live Match", icon: Radio },
        { id: "ai-analysis", label: "AI Overview", icon: Sparkles },
        { id: "tactical-board", label: "Tactical Board", icon: MapIcon },
        { id: "warmup", label: "Warmup", icon: Flame },
      ],
    },
    {
      title: "📈 Track",
      items: [
        { id: "progression", label: "Progression", icon: TrendingUp },
        { id: "loadout", label: "Loadout", icon: Briefcase },
        { id: "player-search", label: "Player Search", icon: Search },
        { id: "matches", label: "Match History", icon: History },
        { id: "memo", label: "Memo", icon: FileText },
      ],
    },
    {
      title: "🔭 Discover",
      items: [
        { id: "shop", label: "Shop", icon: ShoppingBag },
        { id: "discord", label: "Discord", icon: MessageSquare },
        { id: "leaderboard", label: "Leaderboard", icon: Trophy },
      ],
    },
    {
      title: "⚙️ App",
      items: [
        { id: "settings", label: "Settings", icon: Settings },
        {
          id: "accounts",
          label: "Account",
          icon: UserCheck,
          badge: accountCount > 0 ? accountCount : undefined,
        },
      ],
    },
  ];

  const rankTier = activeAccount?.overview?.rank?.tier ?? "Unranked";
  const rankDivision = activeAccount?.overview?.rank?.division ?? 0;
  const activeRankColor = getRankColor(rankTier);
  const activeRankLabel = getRankLabel(rankTier, rankDivision);
  const displayName =
    activeAccount?.riotId?.split("#")[0] || activeAccount?.displayName || "Account";
  const activeCardUrl = activeAccount
    ? activeAccount.overview?.playerCardUrl ||
      getUniqueAccountCard(activeAccount.puuid || activeAccount.id || displayName)
    : null;

  return (
    <aside className="w-60 flex-shrink-0 bg-[#09090d] border-r border-white/[0.06] flex flex-col justify-between py-3.5 px-3 select-none h-full">
      {/* Brand Header */}
      <div className="flex items-center gap-2.5 px-2.5 pb-3.5 border-b border-white/[0.06] shrink-0">
        <img
          src="/valet-icon.png"
          alt="Valet"
          className="w-8 h-8 rounded-lg object-contain floaty drop-shadow-[0_0_10px_rgba(255,70,85,0.45)]"
        />
        <span className="text-base font-black tracking-wider uppercase text-gradient-riot">
          VALET
        </span>
        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[#ff4655]/15 text-[#ff8a94] border border-[#ff4655]/30 uppercase tracking-wider">
          for Riot
        </span>
      </div>

      {/* Navigation Sections — evenly spaced across full height */}
      <div className="flex-1 min-h-0 flex flex-col justify-evenly py-2 overflow-y-auto pr-0.5 gap-2">
        {sections.map((section) => (
          <div key={section.title} className="space-y-1">
            <div className="px-3 text-[11px] font-bold uppercase tracking-wider text-gray-500">
              {section.title}
            </div>
            <div className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = view === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onViewChange(item.id)}
                    className={`relative w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13.5px] font-semibold transition-all duration-200 ${
                      isActive
                        ? "bg-gradient-to-r from-[#ff4655]/20 via-[#1a1116] to-transparent text-white border border-[#ff4655]/40 shadow-[0_0_20px_rgba(255,70,85,0.18)]"
                        : "text-gray-400 hover:text-gray-100 hover:bg-white/[0.05] hover:translate-x-0.5 border border-transparent"
                    }`}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-[#ff4655] shadow-[0_0_8px_rgba(255,70,85,0.8)]" />
                    )}
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-4 h-4 flex-shrink-0 ${
                          isActive ? "text-[#ff4655]" : "text-gray-500"
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge !== undefined && (
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          isActive
                            ? "bg-[#ff4655] text-white"
                            : "bg-white/[0.07] text-gray-300"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Bottom Active Account Profile Pill + Quick Switcher */}
      <div className="pt-2.5 border-t border-white/[0.06] relative">
        {switcherOpen && accounts.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 mb-2 rounded-xl bg-[#12131c] border border-white/15 shadow-2xl p-1.5 z-50 max-h-64 overflow-y-auto space-y-0.5">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-500 flex items-center justify-between">
              <span>Switch App Account</span>
              <button
                onClick={() => {
                  setSwitcherOpen(false);
                  onViewChange("accounts");
                }}
                className="text-[#ff4655] hover:underline"
              >
                Manage
              </button>
            </div>
            {accounts.map((acc) => {
              const isSelected = acc.id === activeAccount?.id;
              const name = acc.riotId || acc.displayName;
              const rTier = acc.overview?.rank?.tier ?? "Unranked";
              const rDiv = acc.overview?.rank?.division ?? 0;
              return (
                <button
                  key={acc.id}
                  onClick={() => {
                    onSelectAccount(acc.id);
                    setSwitcherOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-all ${
                    isSelected
                      ? "bg-[#ff4655]/15 text-white"
                      : "hover:bg-white/[0.06] text-gray-300"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold truncate">{name}</div>
                    <div className="text-[10px] text-gray-400">
                      {acc.region ?? "AP"} • {getRankLabel(rTier, rDiv)}
                    </div>
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#ff4655] flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        )}

        {activeAccount ? (
          <button
            onClick={() => setSwitcherOpen((v) => !v)}
            title="Change active account in app"
            className="w-full flex items-center justify-between gap-2 p-2 rounded-xl bg-[#0e0f15] hover:bg-[#14151e] border border-white/[0.07] transition-all text-left group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {activeCardUrl ? (
                <img
                  src={activeCardUrl}
                  alt={displayName}
                  className="w-9 h-9 rounded-lg object-cover border border-white/10 flex-shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-white/5 flex items-center justify-center flex-shrink-0">
                  <Shield className="w-4 h-4 text-gray-500" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate uppercase tracking-wide">
                  {displayName}
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  {rankTier !== "Unranked" && (
                    <img
                      src={getRankIconUrl(rankTier, rankDivision)}
                      alt={activeRankLabel}
                      className="w-3.5 h-3.5 object-contain flex-shrink-0"
                    />
                  )}
                  <span
                    className="text-[11px] font-semibold truncate"
                    style={{ color: activeRankColor }}
                  >
                    {activeRankLabel}
                  </span>
                </div>
              </div>
            </div>
            {switcherOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-white flex-shrink-0" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-gray-500 group-hover:text-white flex-shrink-0 transition-colors" />
            )}
          </button>
        ) : (
          <button
            onClick={() => onViewChange("accounts")}
            className="w-full p-2.5 rounded-xl bg-[#ff4655]/10 hover:bg-[#ff4655]/20 border border-[#ff4655]/25 text-[11px] font-bold text-[#ff4655] text-center transition-all"
          >
            + Add Account
          </button>
        )}
      </div>
    </aside>
  );
}
