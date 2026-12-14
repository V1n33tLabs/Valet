import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Trash2, RefreshCw, CheckCircle2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Zap, Star, Coins, AlertTriangle, LogIn, ShoppingBag, Sparkles, Clock, Loader2, X, Pencil, Check, Swords, Award } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { Account, FetchedStoreData, MatchHistoryEntry } from "../types/account";
import { getRankLabel, getRankIconUrl, getInitials, getUniqueAccountCard } from "../utils/rankHelpers";
import { resolveSkinLevel, resolveAccessory, formatCountdown, type ResolvedStoreItem } from "../utils/storeHelpers";
import { resolveAgent, resolveMapName, type ResolvedAgent } from "../utils/matchHelpers";

interface AccountCardProps {
  account: Account;
  isActive: boolean;
  onSelect: () => void;
  onLaunch: () => void;
  onRemove: () => void;
  onRefresh: () => void;
  launching: boolean;
  canMovePrev?: boolean;
  canMoveNext?: boolean;
  onMovePrev?: () => void;
  onMoveNext?: () => void;
  onRelogin?: () => void;
  onUpdate?: (updates: Partial<Account>) => void;
  onOpenProfile?: () => void;
  isDragTarget?: boolean;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDragLeave?: () => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
}

export function AccountCard({
  account,
  isActive,
  onSelect,
  onLaunch,
  onRemove,
  onRefresh,
  launching,
  canMovePrev,
  canMoveNext,
  onMovePrev,
  onMoveNext,
  onRelogin,
  onUpdate,
  onOpenProfile,
  isDragTarget,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: AccountCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<"wallet" | "store" | "accessories" | "nightmarket" | "matches">("wallet");
  const [storeData, setStoreData] = useState<FetchedStoreData | null>(null);
  const [resolvedSkins, setResolvedSkins] = useState<Record<string, ResolvedStoreItem>>({});
  const [resolvedAccessories, setResolvedAccessories] = useState<Record<string, ResolvedStoreItem>>({});
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [matchesData, setMatchesData] = useState<MatchHistoryEntry[] | null>(null);
  const [resolvedAgents, setResolvedAgents] = useState<Record<string, ResolvedAgent>>({});
  const [resolvedMaps, setResolvedMaps] = useState<Record<string, string>>({});
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<{
    name: string;
    imageUrl: string | null;
    typeLabel: string;
    priceText: string;
    discountBadge?: string;
  } | null>(null);

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(account.displayName);
  const accent = "#ff4655";

  const handleSaveEdit = () => {
    onUpdate?.({
      displayName: editName.trim() || gameName,
    });
    setEditing(false);
  };

  const loadStoreIfNeeded = async () => {
    if (storeData || storeLoading) return;
    if (!account.profileId) {
      setStoreError("No saved session. Sign in again to view store.");
      return;
    }
    setStoreLoading(true);
    setStoreError(null);
    try {
      const data = await invoke<FetchedStoreData>("fetch_account_store", {
        profileId: account.profileId,
        fallbackRegion: account.region ?? null,
      });
      setStoreData(data);

      // Resolve daily + night market skins
      const skinIds = [
        ...data.dailyOffers.map((o) => o.uuid),
        ...(data.nightMarket?.offers.map((o) => o.uuid) ?? []),
      ];
      const skinEntries = await Promise.all(
        skinIds.map(async (id) => [id, await resolveSkinLevel(id)] as const)
      );
      setResolvedSkins(Object.fromEntries(skinEntries));

      // Resolve accessories
      if (data.accessories?.offers) {
        const accEntries = await Promise.all(
          data.accessories.offers.map(
            async (o) => [o.uuid, await resolveAccessory(o.uuid, o.itemTypeId)] as const
          )
        );
        setResolvedAccessories(Object.fromEntries(accEntries));
      }
    } catch (err) {
      setStoreError(typeof err === "string" ? err : "Failed to load store.");
    } finally {
      setStoreLoading(false);
    }
  };

  const loadMatchesIfNeeded = async () => {
    if (matchesData || matchesLoading) return;
    if (!account.profileId) {
      setMatchesError("No saved session. Sign in again to view matches.");
      return;
    }
    setMatchesLoading(true);
    setMatchesError(null);
    try {
      const data = await invoke<MatchHistoryEntry[]>("fetch_match_history", {
        profileId: account.profileId,
        fallbackRegion: account.region ?? null,
      });
      setMatchesData(data);

      const agentIds = Array.from(new Set(data.map((m) => m.agentId).filter(Boolean) as string[]));
      const mapIds = Array.from(new Set(data.map((m) => m.mapId).filter(Boolean)));

      const [agentEntries, mapEntries] = await Promise.all([
        Promise.all(agentIds.map(async (id) => [id, await resolveAgent(id)] as const)),
        Promise.all(mapIds.map(async (id) => [id, await resolveMapName(id)] as const)),
      ]);
      setResolvedAgents(Object.fromEntries(agentEntries));
      setResolvedMaps(Object.fromEntries(mapEntries));
    } catch (err) {
      setMatchesError(typeof err === "string" ? err : "Failed to load matches.");
    } finally {
      setMatchesLoading(false);
    }
  };

  const handleTabClick = (tab: "wallet" | "store" | "accessories" | "nightmarket" | "matches") => {
    setActiveTab(tab);
    if (tab === "matches") {
      loadMatchesIfNeeded();
    } else if (tab !== "wallet") {
      loadStoreIfNeeded();
    }
  };
  const overview = account.overview;
  const rank = overview?.rank;

  // Split Riot ID into name and tag for clean display
  const riotIdStr = account.riotId || account.displayName;
  const [gameName, tagLine] = riotIdStr.includes("#")
    ? riotIdStr.split("#")
    : [account.displayName, ""];

  const rankTier = rank?.tier ?? "Unranked";
  const rankDivision = rank?.division ?? 0;
  const rankIconUrl = getRankIconUrl(rankTier, rankDivision);

  // Player card: Use the account's playerCardUrl if returned, or assign a distinct Valorant Agent Card based on puuid/ID
  const cardUrl = overview?.playerCardUrl || getUniqueAccountCard(account.puuid || account.id || gameName);
  // Wide banner artwork from valorant-api
  const wideBannerUrl = cardUrl ? cardUrl.replace("smallart.png", "wideart.png") : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.16 }}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className="group relative rounded-2xl overflow-hidden transition-all duration-300 border cursor-grab active:cursor-grabbing"
      style={{
        background: isActive 
          ? "linear-gradient(145deg, #181622 0%, #101017 100%)" 
          : "linear-gradient(145deg, #13131c 0%, #0d0d14 100%)",
        borderColor: isDragTarget
          ? "#00f0d6"
          : isActive
          ? "rgba(255, 70, 85, 0.75)"
          : "rgba(255, 255, 255, 0.08)",
        boxShadow: isDragTarget
          ? "0 0 24px rgba(0, 240, 214, 0.25)"
          : isActive
          ? "0 14px 34px -5px rgba(255, 70, 85, 0.3), 0 0 0 1px rgba(255, 70, 85, 0.25) inset"
          : "0 4px 20px -2px rgba(0, 0, 0, 0.5)",
      }}
    >
      {/* Background Player Card Wide Art Glow Overlay */}
      {wideBannerUrl && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
          <img
            src={wideBannerUrl}
            alt=""
            className="w-full h-32 object-cover object-top opacity-15 filter blur-[1px] group-hover:opacity-25 transition-opacity duration-300"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#101017]/90 to-[#101017]" />
        </div>
      )}

      {/* Ambient glow accent along the top edge for active account */}
      {isActive && (
        <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-gradient-to-r from-transparent via-[#ff4655] to-transparent shadow-[0_0_16px_#ff4655] z-10" />
      )}

      {/* Top Banner / Card Content Area */}
      <div className="p-4 sm:p-5 relative z-10">
        {/* Row 1: Profile Player Card + Full Riot ID (tap to open full profile) */}
        <div
          onClick={onOpenProfile}
          title="Click to view full profile"
          className="flex items-center gap-3.5 min-w-0 cursor-pointer"
        >
          {/* Player Card Avatar */}
          <div className="relative w-14 h-14 rounded-2xl overflow-hidden shrink-0 bg-[#191924] border border-white/10 flex items-center justify-center shadow-lg group-hover:border-white/20 transition-all">
            {cardUrl ? (
              <img
                src={cardUrl}
                alt={gameName}
                className="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-300"
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = "none";
                }}
              />
            ) : (
              <span className="font-extrabold text-sm tracking-wider text-gray-300">
                {getInitials(gameName)}
              </span>
            )}
            {isActive && (
              <div className="absolute bottom-1 right-1 w-3 h-3 rounded-full bg-[#00f0d6] border-2 border-[#12131b] shadow-[0_0_10px_#00f0d6]" />
            )}
          </div>

          {/* Full Game Name & Tag */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-black text-[17px] text-white tracking-tight group-hover:text-red-100 transition-colors">
                {gameName}
              </span>
              {tagLine && (
                <span className="text-xs text-gray-300 font-mono font-medium shrink-0 bg-white/[0.08] px-1.5 py-0.5 rounded-md border border-white/10">
                  #{tagLine}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {account.displayName !== gameName && (
                <span
                  className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/5"
                  style={{ color: accent }}
                >
                  {account.displayName}
                </span>
              )}
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/[0.08] text-gray-300 border border-white/5">
                {account.region ?? "AP"}
              </span>
              {account.sessionExpired && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                  <AlertTriangle size={10} />
                  Expired
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Row 1.5: Action Buttons Bar (below name so full Riot ID is always visible) */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div>
            {isActive ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onLaunch();
                }}
                disabled={launching}
                className="flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-black text-white transition-all cursor-pointer active:scale-95 disabled:opacity-50 tracking-wider uppercase"
                style={{
                  background: accent,
                  boxShadow: `0 4px 18px ${accent}66`,
                }}
                title="Active Account - Click to Launch VALORANT"
              >
                <CheckCircle2 size={13} className="text-white" />
                <span>{launching ? "Launching…" : "Launch"}</span>
              </button>
            ) : (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect();
                  onLaunch();
                }}
                disabled={launching}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-white/[0.07] hover:bg-[#ff4655] text-gray-200 hover:text-white border border-white/10 hover:border-transparent transition-all shadow-sm cursor-pointer disabled:opacity-50 active:scale-95 tracking-wide"
              >
                {launching ? "Starting…" : "Switch"}
              </button>
            )}
          </div>

          {/* Quick Actions (Move / Edit / Refresh / Delete) */}
          <div className="flex items-center gap-0.5">
            {canMovePrev && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onMovePrev?.();
                }}
                title="Move earlier"
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
              >
                <ChevronLeft size={13} />
              </button>
            )}
            {canMoveNext && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveNext?.();
                }}
                title="Move later"
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
              >
                <ChevronRight size={13} />
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                setEditName(account.displayName);
                setEditing(!editing);
              }}
              title="Edit nickname"
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                editing ? "text-white bg-white/15" : "text-gray-400 hover:text-white hover:bg-white/10"
              }`}
            >
              <Pencil size={12} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRefresh();
              }}
              title="Refresh stats"
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
            >
              <RefreshCw size={13} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              title="Remove account"
              className="p-1.5 rounded-lg text-gray-400 hover:text-[#ff4655] hover:bg-[#ff4655]/15 transition-all cursor-pointer"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        {/* Inline Edit Nickname & Card Color */}
        <AnimatePresence>
          {editing && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-3 p-3 rounded-xl bg-black/40 border border-white/10 flex flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveEdit();
                      if (e.key === "Escape") setEditing(false);
                    }}
                    placeholder="Nickname (e.g. Main, Smurf)"
                    className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-white/[0.06] border border-white/10 text-white outline-none focus:border-[#ff4655]"
                  />
                  <button
                    onClick={handleSaveEdit}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#ff4655] hover:bg-[#ff5e6c] text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Check size={12} />
                    <span>Save</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Persistent Session Expired Banner */}
        {account.sessionExpired && (
          <div className="mt-3.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-200 font-medium">
              <AlertTriangle size={14} className="text-amber-400 shrink-0" />
              <span>Session expired. Sign in again to refresh.</span>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRelogin?.();
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500 hover:bg-amber-400 text-black transition-all cursor-pointer shrink-0"
            >
              <LogIn size={11} />
              <span>Sign In</span>
            </button>
          </div>
        )}

        {/* Row 2: Rank Icon + Division + RR / Level & XP Bar */}
        <div className="mt-4 pt-3.5 border-t border-white/[0.06] flex items-center justify-between gap-4">
          {/* Rank Section */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 shrink-0 flex items-center justify-center p-1 bg-black/50 rounded-xl border border-white/10 shadow-inner">
              <img
                src={rankIconUrl}
                alt={rankTier}
                className="max-w-full max-h-full object-contain drop-shadow"
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = "none";
                }}
              />
            </div>
            <div>
              <p className="font-black text-xs tracking-wider text-white">
                {getRankLabel(rankTier, rankDivision)}
              </p>
              <p className="text-[11px] text-gray-400 font-mono font-bold">
                {rank?.rr ?? 0} <span className="text-gray-500 text-[10px]">RR</span>
              </p>
              {rank?.peakTier && (
                <p className="text-[10px] text-amber-300/90 font-semibold flex items-center gap-1 mt-0.5">
                  <Award size={10} />
                  Peak: {getRankLabel(rank.peakTier, rank.peakDivision ?? 1)}
                </p>
              )}
            </div>
          </div>

          {/* Level & XP Progress Section */}
          <div className="flex flex-col items-end min-w-[100px]">
            <span className="text-xs font-bold text-gray-200">
              Level {overview?.level ?? 1}
            </span>
            <div className="w-24 h-2 rounded-full bg-white/10 overflow-hidden mt-1.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#ff4655] via-[#ff6b78] to-[#ff9aa2] transition-all duration-300 shadow-[0_0_10px_#ff4655]"
                style={{
                  width: `${Math.round((overview?.xpProgress ?? 0) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Expand/Collapse Toggle Pill */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full py-2 px-4 bg-black/40 hover:bg-black/60 border-t border-white/[0.06] flex items-center justify-center gap-1.5 text-[11px] font-semibold text-gray-400 hover:text-white transition-all cursor-pointer relative z-10"
      >
        <span>{expanded ? "Collapse details" : "Account Overview"}</span>
        {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>

      {/* Expandable Section: Wallet, Daily Store, Accessories, Night Market */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden bg-black/60 border-t border-white/[0.06] relative z-10"
          >
            {/* Sub-navigation Tabs */}
            <div className="flex items-center gap-1 px-3.5 pt-3 pb-1 border-b border-white/[0.05]">
              <button
                onClick={() => handleTabClick("wallet")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  activeTab === "wallet"
                    ? "bg-white/10 text-white"
                    : "text-gray-400 hover:text-gray-200"
                }`}
              >
                Wallet
              </button>
              <button
                onClick={() => handleTabClick("store")}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  activeTab === "store"
                    ? "bg-[#ff4655]/20 text-[#ff4655] border border-[#ff4655]/30"
                    : "text-gray-400 hover:text-gray-200"
                }`}
              >
                <ShoppingBag size={11} />
                <span>Daily Store</span>
              </button>
              <button
                onClick={() => handleTabClick("accessories")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  activeTab === "accessories"
                    ? "bg-white/10 text-white"
                    : "text-gray-400 hover:text-gray-200"
                }`}
              >
                Accessories
              </button>
              {storeData?.nightMarket && (
                <button
                  onClick={() => handleTabClick("nightmarket")}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    activeTab === "nightmarket"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                      : "text-amber-400/80 hover:text-amber-300"
                  }`}
                >
                  <Sparkles size={11} />
                  <span>Night Market</span>
                </button>
              )}
            </div>

            {activeTab === "wallet" && (
              <div className="p-3.5 grid grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/5 flex flex-col items-center justify-center text-center hover:border-yellow-500/30 transition-colors">
                  <div className="flex items-center gap-1 text-[#ffd700] mb-0.5">
                    <Zap size={14} className="fill-[#ffd700]" />
                    <span className="text-xs font-black font-mono">
                      {(overview?.vpBalance ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <span className="text-[10px] text-gray-400 uppercase tracking-widest font-bold">
                    VP
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/5 flex flex-col items-center justify-center text-center hover:border-teal-500/30 transition-colors">
                  <div className="flex items-center gap-1 text-[#00f0d6] mb-0.5">
                    <Star size={14} className="fill-[#00f0d6]" />
                    <span className="text-xs font-black font-mono">
                      {(overview?.radianiteBalance ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <span className="text-[10px] text-gray-400 uppercase tracking-widest font-bold">
                    Radianite
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/5 flex flex-col items-center justify-center text-center hover:border-red-400/30 transition-colors">
                  <div className="flex items-center gap-1 text-[#ff7885] mb-0.5">
                    <Coins size={14} className="fill-[#ff7885]" />
                    <span className="text-xs font-black font-mono">
                      {(overview?.kingdomCredits ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <span className="text-[10px] text-gray-400 uppercase tracking-widest font-bold">
                    Kingdom
                  </span>
                </div>
              </div>
            )}

            {activeTab !== "wallet" && activeTab !== "matches" && (
              <div className="p-3.5">
                {storeLoading && (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-gray-400">
                    <Loader2 size={14} className="animate-spin text-[#ff4655]" />
                    <span>Loading store from Riot…</span>
                  </div>
                )}

                {!storeLoading && storeError && (
                  <div className="py-4 text-center text-xs text-amber-300">
                    {storeError}
                  </div>
                )}

                {!storeLoading && !storeError && storeData && activeTab === "store" && (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between text-[10px] text-gray-400 uppercase tracking-wider font-semibold">
                      <span>Daily Rotation (4 Skins)</span>
                      <span className="flex items-center gap-1 font-mono text-gray-300">
                        <Clock size={10} />
                        {formatCountdown(storeData.dailyRemainingSeconds)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {storeData.dailyOffers.map((offer) => {
                        const meta = resolvedSkins[offer.uuid];
                        return (
                          <button
                            type="button"
                            key={offer.uuid}
                            onClick={() =>
                              setPreviewItem({
                                name: meta?.name ?? "Weapon Skin",
                                imageUrl: meta?.largeUrl ?? meta?.iconUrl ?? null,
                                typeLabel: meta?.typeLabel ?? "Weapon Skin",
                                priceText: offer.cost > 0 ? `${offer.cost.toLocaleString()} VP` : "",
                              })
                            }
                            className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/5 hover:border-white/20 flex flex-col justify-between gap-2 transition-all cursor-pointer text-left"
                          >
                            <div className="h-12 flex items-center justify-center">
                              {meta?.iconUrl ? (
                                <img
                                  src={meta.iconUrl}
                                  alt={meta.name}
                                  className="max-h-full max-w-full object-contain drop-shadow"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded bg-white/5" />
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-semibold text-gray-200 truncate">
                                {meta?.name ?? "Loading…"}
                              </span>
                              <span className="text-[10px] font-mono font-bold text-[#ffd700] shrink-0">
                                {offer.cost > 0 ? `${offer.cost} VP` : ""}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!storeLoading && !storeError && storeData && activeTab === "accessories" && (
                  <div className="flex flex-col gap-2.5">
                    {storeData.accessories ? (
                      <>
                        <div className="flex items-center justify-between text-[10px] text-gray-400 uppercase tracking-wider font-semibold">
                          <span>Accessory Store</span>
                          <span className="flex items-center gap-1 font-mono text-gray-300">
                            <Clock size={10} />
                            {formatCountdown(storeData.accessories.remainingSeconds)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {storeData.accessories.offers.map((offer) => {
                            const meta = resolvedAccessories[offer.uuid];
                            return (
                              <button
                                type="button"
                                key={offer.uuid}
                                onClick={() =>
                                  setPreviewItem({
                                    name: meta?.name ?? "Accessory",
                                    imageUrl: meta?.largeUrl ?? meta?.iconUrl ?? null,
                                    typeLabel: meta?.typeLabel ?? "Accessory",
                                    priceText: `${offer.cost.toLocaleString()} KC`,
                                  })
                                }
                                className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/5 hover:border-white/20 flex items-center gap-2.5 transition-all cursor-pointer text-left"
                              >
                                <div className="w-9 h-9 rounded-lg bg-black/40 border border-white/5 flex items-center justify-center shrink-0 overflow-hidden">
                                  {meta?.iconUrl ? (
                                    <img
                                      src={meta.iconUrl}
                                      alt={meta.name}
                                      className="w-full h-full object-contain"
                                    />
                                  ) : (
                                    <Coins size={13} className="text-[#ff7885]" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11px] font-semibold text-gray-200 truncate">
                                    {meta?.name ?? "Accessory"}
                                  </p>
                                  <p className="text-[10px] font-mono font-bold text-[#ff7885]">
                                    {offer.cost.toLocaleString()} KC
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <p className="py-4 text-center text-xs text-gray-400">
                        No accessory offers available.
                      </p>
                    )}
                  </div>
                )}

                {!storeLoading && !storeError && storeData?.nightMarket && activeTab === "nightmarket" && (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between text-[10px] text-amber-300 uppercase tracking-wider font-semibold">
                      <span>Night Market ({storeData.nightMarket.offers.length} Offers)</span>
                      <span className="flex items-center gap-1 font-mono">
                        <Clock size={10} />
                        {formatCountdown(storeData.nightMarket.remainingSeconds)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {storeData.nightMarket.offers.map((offer) => {
                        const meta = resolvedSkins[offer.uuid];
                        return (
                          <button
                            type="button"
                            key={offer.uuid}
                            onClick={() =>
                              setPreviewItem({
                                name: meta?.name ?? "Weapon Skin",
                                imageUrl: meta?.largeUrl ?? meta?.iconUrl ?? null,
                                typeLabel: "Night Market",
                                priceText: `${offer.discountCost.toLocaleString()} VP`,
                                discountBadge: `-${offer.discountPercent}%`,
                              })
                            }
                            className="p-2.5 rounded-xl bg-amber-500/[0.06] hover:bg-amber-500/[0.12] border border-amber-500/20 hover:border-amber-400/40 flex flex-col justify-between gap-1.5 transition-all cursor-pointer text-left"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                -{offer.discountPercent}%
                              </span>
                              <span className="text-[10px] font-mono font-bold text-[#ffd700]">
                                {offer.discountCost} VP
                              </span>
                            </div>
                            <div className="h-10 flex items-center justify-center">
                              {meta?.iconUrl && (
                                <img
                                  src={meta.iconUrl}
                                  alt={meta.name}
                                  className="max-h-full max-w-full object-contain"
                                />
                              )}
                            </div>
                            <p className="text-[11px] font-semibold text-gray-200 truncate">
                              {meta?.name ?? "Skin"}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "matches" && (
              <div className="p-3.5">
                {matchesLoading && (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-gray-400">
                    <Loader2 size={14} className="animate-spin text-[#00f0d6]" />
                    <span>Loading recent matches…</span>
                  </div>
                )}

                {!matchesLoading && matchesError && (
                  <div className="py-4 text-center text-xs text-amber-300">
                    {matchesError}
                  </div>
                )}

                {!matchesLoading && !matchesError && matchesData && (
                  matchesData.length === 0 ? (
                    <p className="py-4 text-center text-xs text-gray-400">
                      No recent matches found.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {matchesData.map((m) => {
                        const agent = m.agentId ? resolvedAgents[m.agentId] : undefined;
                        const mapName = resolvedMaps[m.mapId] ?? "Competitive";
                        const rrSign = m.rrChange >= 0 ? "+" : "";
                        return (
                          <div
                            key={m.matchId}
                            className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-3 ${
                              m.won
                                ? "bg-emerald-500/[0.06] border-emerald-500/20"
                                : "bg-red-500/[0.06] border-red-500/20"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-black/40 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                                {agent?.iconUrl ? (
                                  <img src={agent.iconUrl} alt={agent.name} className="w-full h-full object-cover" />
                                ) : (
                                  <Swords size={13} className="text-gray-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">
                                  {mapName} <span className="text-[10px] font-medium text-gray-400">• {m.queue}</span>
                                </p>
                                <p className="text-[10px] font-mono text-gray-400">
                                  {m.kills}/{m.deaths}/{m.assists} KDA
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <span className="text-xs font-mono font-bold text-gray-200">
                                {m.teamScore} - {m.enemyScore}
                              </span>
                              {m.isRanked ? (
                                <span
                                  className={`text-xs font-mono font-black px-2 py-0.5 rounded-md ${
                                    m.rrChange >= 0
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : "bg-red-500/20 text-red-300"
                                  }`}
                                >
                                  {rrSign}{m.rrChange} RR
                                </span>
                              ) : (
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                    m.won ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"
                                  }`}
                                >
                                  {m.won ? "WIN" : "LOSS"}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tap-to-Expand Item Preview Modal */}
      <AnimatePresence>
        {previewItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewItem(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-sm rounded-2xl bg-[#14151f] border border-white/15 p-5 shadow-2xl flex flex-col items-center gap-4"
            >
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="absolute top-3 right-3 p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>

              <div className="flex items-center gap-2 self-start">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/10 text-gray-300">
                  {previewItem.typeLabel}
                </span>
                {previewItem.discountBadge && (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                    {previewItem.discountBadge}
                  </span>
                )}
              </div>

              <div className="w-full h-56 rounded-xl bg-black/40 border border-white/5 flex items-center justify-center p-4 overflow-hidden">
                {previewItem.imageUrl ? (
                  <img
                    src={previewItem.imageUrl}
                    alt={previewItem.name}
                    className="max-h-full max-w-full object-contain drop-shadow-lg"
                  />
                ) : (
                  <ShoppingBag size={36} className="text-gray-500" />
                )}
              </div>

              <div className="w-full flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-white leading-snug">
                  {previewItem.name}
                </h3>
                {previewItem.priceText && (
                  <span className="text-xs font-mono font-black text-[#ffd700] shrink-0">
                    {previewItem.priceText}
                  </span>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
