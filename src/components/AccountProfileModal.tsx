import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, CheckCircle2, Zap, Star, Coins, ShoppingBag, Sparkles, Clock, Loader2, Gift, Award, Swords, Radio, RefreshCw } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { Account, FetchedStoreData, LiveMatchData, MatchHistoryEntry } from "../types/account";
import { getRankLabel, getRankIconUrl, getUniqueAccountCard } from "../utils/rankHelpers";
import { resolveSkinLevel, resolveAccessory, formatCountdown, type ResolvedStoreItem } from "../utils/storeHelpers";
import { resolveAgent, resolveMapName, type ResolvedAgent } from "../utils/matchHelpers";

interface AccountProfileModalProps {
  account: Account | null;
  isActive: boolean;
  onClose: () => void;
  onLaunch: () => void;
  launching: boolean;
}

export function AccountProfileModal({
  account,
  isActive,
  onClose,
  onLaunch,
  launching,
}: AccountProfileModalProps) {
  const [storeData, setStoreData] = useState<FetchedStoreData | null>(null);
  const [resolvedSkins, setResolvedSkins] = useState<Record<string, ResolvedStoreItem>>({});
  const [resolvedAccessories, setResolvedAccessories] = useState<Record<string, ResolvedStoreItem>>({});
  const [matchesData, setMatchesData] = useState<MatchHistoryEntry[] | null>(null);
  const [liveMatch, setLiveMatch] = useState<LiveMatchData | null>(null);
  const [liveMapName, setLiveMapName] = useState<string>("");
  const [liveLoading, setLiveLoading] = useState(false);
  const [resolvedAgents, setResolvedAgents] = useState<Record<string, ResolvedAgent>>({});
  const [resolvedMaps, setResolvedMaps] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [previewItem, setPreviewItem] = useState<{
    name: string;
    imageUrl: string | null;
    typeLabel: string;
    priceText: string;
    discountBadge?: string;
  } | null>(null);

  const handleRefreshLiveMatch = async () => {
    if (!account?.profileId || liveLoading) return;
    setLiveLoading(true);
    try {
      const lm = await invoke<LiveMatchData>("fetch_live_match", {
        profileId: account.profileId,
        fallbackRegion: account.region ?? null,
      });
      setLiveMatch(lm);
      if (lm.inMatch) {
        if (lm.mapId) setLiveMapName(await resolveMapName(lm.mapId));
        const agentIds = Array.from(new Set(lm.players.map((p) => p.agentId).filter(Boolean) as string[]));
        const agentEntries = await Promise.all(
          agentIds.map(async (id) => [id, await resolveAgent(id)] as const)
        );
        setResolvedAgents((prev) => ({ ...prev, ...Object.fromEntries(agentEntries) }));
      }
    } catch {
      // ignore
    } finally {
      setLiveLoading(false);
    }
  };

  const handleOpenRedeem = async () => {
    if (!account?.profileId) return;
    try {
      await invoke("open_redeem_window", {
        profileId: account.profileId,
        accountName: account.riotId || account.displayName,
      });
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!account?.profileId) {
      setStoreData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      invoke<FetchedStoreData>("fetch_account_store", {
        profileId: account.profileId,
        fallbackRegion: account.region ?? null,
      }).catch(() => null),
      invoke<MatchHistoryEntry[]>("fetch_match_history", {
        profileId: account.profileId,
        fallbackRegion: account.region ?? null,
      }).catch(() => null),
    ])
      .then(async ([data, matches]) => {
        if (cancelled) return;
        if (data) {
          setStoreData(data);
          const skinIds = [
            ...data.dailyOffers.map((o) => o.uuid),
            ...(data.nightMarket?.offers.map((o) => o.uuid) ?? []),
          ];
          const skinEntries = await Promise.all(
            skinIds.map(async (id) => [id, await resolveSkinLevel(id)] as const)
          );
          if (!cancelled) setResolvedSkins(Object.fromEntries(skinEntries));

          if (data.accessories?.offers) {
            const accEntries = await Promise.all(
              data.accessories.offers.map(
                async (o) => [o.uuid, await resolveAccessory(o.uuid, o.itemTypeId)] as const
              )
            );
            if (!cancelled) setResolvedAccessories(Object.fromEntries(accEntries));
          }
        }
        if (matches) {
          setMatchesData(matches);
          const agentIds = Array.from(new Set(matches.map((m) => m.agentId).filter(Boolean) as string[]));
          const mapIds = Array.from(new Set(matches.map((m) => m.mapId).filter(Boolean)));
          const [agentEntries, mapEntries] = await Promise.all([
            Promise.all(agentIds.map(async (id) => [id, await resolveAgent(id)] as const)),
            Promise.all(mapIds.map(async (id) => [id, await resolveMapName(id)] as const)),
          ]);
          if (!cancelled) {
            setResolvedAgents(Object.fromEntries(agentEntries));
            setResolvedMaps(Object.fromEntries(mapEntries));
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [account?.id, account?.profileId, account?.region]);

  if (!account) return null;

  const overview = account.overview;
  const rank = overview?.rank;
  const rankTier = rank?.tier ?? "Unranked";
  const rankDivision = rank?.division ?? 0;
  const accent = "#ff4655";
  const riotIdStr = account.riotId || account.displayName;
  const [gameName, tagLine] = riotIdStr.includes("#")
    ? riotIdStr.split("#")
    : [account.displayName, ""];
  const cardUrl = overview?.playerCardUrl || getUniqueAccountCard(account.puuid || account.id || gameName);
  const wideUrl = cardUrl ? cardUrl.replace("smallart.png", "wideart.png") : null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 12 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-4xl max-h-[90vh] rounded-2xl bg-[#11121a] border border-white/15 overflow-hidden flex flex-col shadow-2xl"
        >
          {/* Top Banner */}
          <div className="relative h-36 shrink-0 bg-[#181924] overflow-hidden">
            {wideUrl && (
              <img
                src={wideUrl}
                alt=""
                className="w-full h-full object-cover object-center opacity-50"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#11121a] via-[#11121a]/60 to-transparent" />
            <button
              onClick={onClose}
              className="absolute top-3.5 right-3.5 p-2 rounded-xl bg-black/50 hover:bg-black/80 text-gray-300 hover:text-white transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {/* Profile Header */}
          <div className="px-6 -mt-12 relative z-10 flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-white/10">
            <div className="flex items-end gap-4">
              <div
                className="w-20 h-20 rounded-2xl overflow-hidden bg-[#191924] border-2 shadow-xl shrink-0"
                style={{ borderColor: accent }}
              >
                {cardUrl && (
                  <img src={cardUrl} alt={gameName} className="w-full h-full object-cover" />
                )}
              </div>
              <div className="pb-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-2xl font-black text-white tracking-tight">{gameName}</h2>
                  {tagLine && (
                    <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-white/10 text-gray-300">
                      #{tagLine}
                    </span>
                  )}
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white/10 text-gray-300">
                    {account.region ?? "AP"}
                  </span>
                </div>
                {account.displayName !== gameName && (
                  <p className="text-xs font-bold mt-1" style={{ color: accent }}>
                    {account.displayName}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleOpenRedeem}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white/[0.07] hover:bg-white/15 text-gray-200 border border-white/10 transition-all cursor-pointer"
                title="Open Riot Code Redemption inside Valet"
              >
                <Gift size={13} className="text-[#ffd700]" />
                <span>Redeem Code</span>
              </button>
              <button
                onClick={onLaunch}
                disabled={launching}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-white transition-all cursor-pointer uppercase tracking-wider"
                style={{ background: accent, boxShadow: `0 4px 18px ${accent}55` }}
              >
                <CheckCircle2 size={14} />
                <span>{launching ? "Starting…" : isActive ? "Launch" : "Switch & Launch"}</span>
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
            {/* Rank, Peak Rank, Level & Wallet */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="col-span-2 sm:col-span-2 p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center gap-3">
                <img
                  src={getRankIconUrl(rankTier, rankDivision)}
                  alt={rankTier}
                  className="w-11 h-11 object-contain"
                />
                <div>
                  <p className="text-xs font-black text-white">{getRankLabel(rankTier, rankDivision)}</p>
                  <p className="text-[11px] text-gray-400 font-mono">{rank?.rr ?? 0} RR • Level {overview?.level ?? 1}</p>
                  {rank?.peakTier && (
                    <p className="text-[10px] text-amber-300 font-semibold flex items-center gap-1 mt-0.5">
                      <Award size={10} />
                      Peak: {getRankLabel(rank.peakTier, rank.peakDivision ?? 1)}
                    </p>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col items-center justify-center">
                <div className="flex items-center gap-1 text-[#ffd700]">
                  <Zap size={14} className="fill-[#ffd700]" />
                  <span className="text-sm font-black font-mono">{(overview?.vpBalance ?? 0).toLocaleString()}</span>
                </div>
                <span className="text-[10px] text-gray-400 uppercase font-bold mt-1">VP</span>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col items-center justify-center">
                <div className="flex items-center gap-1 text-[#00f0d6]">
                  <Star size={14} className="fill-[#00f0d6]" />
                  <span className="text-sm font-black font-mono">{(overview?.radianiteBalance ?? 0).toLocaleString()}</span>
                </div>
                <span className="text-[10px] text-gray-400 uppercase font-bold mt-1">Radianite</span>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col items-center justify-center">
                <div className="flex items-center gap-1 text-[#ff7885]">
                  <Coins size={14} className="fill-[#ff7885]" />
                  <span className="text-sm font-black font-mono">{(overview?.kingdomCredits ?? 0).toLocaleString()}</span>
                </div>
                <span className="text-[10px] text-gray-400 uppercase font-bold mt-1">Kingdom</span>
              </div>
            </div>

            {loading && (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-gray-400">
                <Loader2 size={15} className="animate-spin text-[#ff4655]" />
                <span>Loading Daily Store &amp; Accessories…</span>
              </div>
            )}

            {/* Live Match */}
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radio size={14} className={liveMatch?.inMatch ? "text-[#00f0d6] animate-pulse" : "text-gray-400"} />
                  <span className="text-xs font-bold uppercase tracking-wider text-white">
                    Live Match
                  </span>
                  {liveMatch?.inMatch && (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#00f0d6]/15 text-[#00f0d6] border border-[#00f0d6]/30 capitalize">
                      {liveMatch.phase === "pregame" ? "Agent Select" : "In Game"} • {liveMapName || "Match"} • {
                        ({
                          competitive: "Competitive",
                          unrated: "Unrated",
                          swiftplay: "Swiftplay",
                          spikerush: "Spike Rush",
                          deathmatch: "Deathmatch",
                          hurm: "Team Deathmatch",
                          premier: "Premier",
                        } as Record<string, string>)[liveMatch.queueId.toLowerCase()] ?? liveMatch.queueId
                      }
                    </span>
                  )}
                </div>
                <button
                  onClick={handleRefreshLiveMatch}
                  disabled={liveLoading}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/[0.06] hover:bg-white/10 border border-white/10 text-gray-200 transition-all cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={11} className={liveLoading ? "animate-spin" : ""} />
                  <span>{liveLoading ? "Checking…" : "Check Live Match"}</span>
                </button>
              </div>

              {liveMatch && !liveMatch.inMatch && (
                <p className="text-xs text-gray-400">
                  Not currently in an active match or agent select.
                </p>
              )}

              {liveMatch?.inMatch && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {liveMatch.players.map((p) => {
                    const agent = p.agentId ? resolvedAgents[p.agentId] : undefined;
                    const isBlue = p.teamId === "Blue";
                    // Always show the resolved Riot ID, even for incognito
                    // (streamer-mode) players — the backend resolves every
                    // PUUID via name-service regardless of the Incognito flag.
                    const displayName = p.riotId;
                    return (
                      <div
                        key={p.puuid}
                        className={`px-3 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                          isBlue
                            ? "bg-sky-500/[0.06] border-sky-500/20"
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
                              {displayName}
                            </p>
                            <p className="text-[10px] font-mono text-gray-400">
                              {p.level > 0 ? `Lvl ${p.level}` : "Lvl Hidden"}
                              {p.incognito ? " • Hidden in-game" : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <img
                            src={getRankIconUrl(p.rankTier, p.rankDivision)}
                            alt={p.rankTier}
                            className="w-6 h-6 object-contain"
                          />
                          <div className="text-right">
                            <p className="text-[11px] font-bold text-gray-200 leading-tight">
                              {getRankLabel(p.rankTier, p.rankDivision)}
                            </p>
                            <p className="text-[10px] font-mono text-gray-400 leading-tight">
                              {p.peakTier ? `Peak: ${getRankLabel(p.peakTier, p.peakDivision ?? 1)}` : `${p.rr} RR`}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Daily Store */}
            {storeData && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-gray-300 uppercase tracking-wider">
                  <span className="flex items-center gap-1.5">
                    <ShoppingBag size={13} className="text-[#ff4655]" />
                    Daily Store
                  </span>
                  <span className="flex items-center gap-1 font-mono text-gray-400">
                    <Clock size={12} />
                    {formatCountdown(storeData.dailyRemainingSeconds)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
                        className="p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-white/25 flex flex-col justify-between gap-2 transition-all cursor-pointer text-left"
                      >
                        <div className="h-16 flex items-center justify-center">
                          {meta?.iconUrl && <img src={meta.iconUrl} alt={meta.name} className="max-h-full max-w-full object-contain" />}
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-white truncate">{meta?.name ?? "Skin"}</p>
                          <p className="text-[11px] font-mono font-bold text-[#ffd700]">{offer.cost > 0 ? `${offer.cost} VP` : ""}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Accessories */}
            {storeData?.accessories && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-gray-300 uppercase tracking-wider">
                  <span>Accessories</span>
                  <span className="flex items-center gap-1 font-mono text-gray-400">
                    <Clock size={12} />
                    {formatCountdown(storeData.accessories.remainingSeconds)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
                        className="p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-white/25 flex items-center gap-2.5 transition-all cursor-pointer text-left"
                      >
                        <div className="w-10 h-10 rounded-lg bg-black/40 flex items-center justify-center shrink-0 overflow-hidden">
                          {meta?.iconUrl ? (
                            <img src={meta.iconUrl} alt={meta.name} className="w-full h-full object-contain" />
                          ) : (
                            <Coins size={14} className="text-[#ff7885]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{meta?.name ?? "Accessory"}</p>
                          <p className="text-[11px] font-mono font-bold text-[#ff7885]">{offer.cost.toLocaleString()} KC</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Night Market */}
            {storeData?.nightMarket && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-amber-300 uppercase tracking-wider">
                  <span className="flex items-center gap-1.5">
                    <Sparkles size={13} />
                    Night Market
                  </span>
                  <span className="flex items-center gap-1 font-mono">
                    <Clock size={12} />
                    {formatCountdown(storeData.nightMarket.remainingSeconds)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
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
                        className="p-3 rounded-xl bg-amber-500/[0.06] hover:bg-amber-500/[0.12] border border-amber-500/25 hover:border-amber-400/40 flex flex-col gap-2 transition-all cursor-pointer text-left"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                            -{offer.discountPercent}%
                          </span>
                          <span className="text-xs font-mono font-bold text-[#ffd700]">{offer.discountCost} VP</span>
                        </div>
                        <div className="h-12 flex items-center justify-center">
                          {meta?.iconUrl && <img src={meta.iconUrl} alt={meta.name} className="max-h-full max-w-full object-contain" />}
                        </div>
                        <p className="text-xs font-semibold text-white truncate">{meta?.name ?? "Skin"}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Recent Competitive Matches */}
            {matchesData && matchesData.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-[#00f0d6] uppercase tracking-wider">
                  <span className="flex items-center gap-1.5">
                    <Swords size={13} />
                    Recent Matches
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {matchesData.map((m) => {
                    const agent = m.agentId ? resolvedAgents[m.agentId] : undefined;
                    const mapName = resolvedMaps[m.mapId] ?? "Competitive";
                    const rrSign = m.rrChange >= 0 ? "+" : "";
                    return (
                      <div
                        key={m.matchId}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                          m.won
                            ? "bg-emerald-500/[0.06] border-emerald-500/20"
                            : "bg-red-500/[0.06] border-red-500/20"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-black/40 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                            {agent?.iconUrl ? (
                              <img src={agent.iconUrl} alt={agent.name} className="w-full h-full object-cover" />
                            ) : (
                              <Swords size={14} className="text-gray-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {mapName} <span className="text-[10px] font-medium text-gray-400">• {m.queue}</span>
                            </p>
                            <p className="text-[11px] font-mono text-gray-400">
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
              </div>
            )}
          </div>
        </motion.div>

        {/* Tap-to-Expand Item Preview Modal */}
        <AnimatePresence>
          {previewItem && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                setPreviewItem(null);
              }}
              className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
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
                    <img src={previewItem.imageUrl} alt={previewItem.name} className="max-h-full max-w-full object-contain drop-shadow-lg" />
                  ) : (
                    <ShoppingBag size={36} className="text-gray-500" />
                  )}
                </div>
                <div className="w-full flex items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-white leading-snug">{previewItem.name}</h3>
                  {previewItem.priceText && (
                    <span className="text-xs font-mono font-black text-[#ffd700] shrink-0">{previewItem.priceText}</span>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
