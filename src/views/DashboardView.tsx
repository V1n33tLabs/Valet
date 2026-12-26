import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import {
  Play,
  ShoppingBag,
  Search,
  ChevronRight,
  Clock,
  Users,
  Sparkles,
  Loader2,
  X,
  MessageSquare,
} from "lucide-react";
import type { RiotFriend } from "./FriendsView";
import { resolveMapName } from "../utils/matchHelpers";
import type { Account, FetchedStoreData } from "../types/account";
import type { AppView } from "../components/Sidebar";
import { getRankColor, getRankIconUrl, getRankLabel, getUniqueAccountCard } from "../utils/rankHelpers";
import { resolveSkinLevel, formatCountdown, type ResolvedStoreItem } from "../utils/storeHelpers";

interface DashboardViewProps {
  accounts: Account[];
  activeAccount: Account | null;
  onLaunch: (acc: Account) => void;
  launchingId: string | null;
  onNavigate: (view: AppView) => void;
}

export function DashboardView({
  accounts,
  activeAccount,
  onLaunch,
  launchingId,
  onNavigate,
}: DashboardViewProps) {
  const [storeData, setStoreData] = useState<FetchedStoreData | null>(null);
  const [bundleMeta, setBundleMeta] = useState<{ name: string; icon: string | null } | null>(null);
  const [revealedNm, setRevealedNm] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("valet_revealed_nm") || "[]");
    } catch {
      return [];
    }
  });
  const revealNightMarket = (uuid: string) => {
    setRevealedNm((prev) => {
      if (prev.includes(uuid)) return prev;
      const next = [...prev, uuid];
      localStorage.setItem("valet_revealed_nm", JSON.stringify(next));
      return next;
    });
  };
  const [resolvedSkins, setResolvedSkins] = useState<Record<string, ResolvedStoreItem>>({});
  const [storeLoading, setStoreLoading] = useState(false);
  const [previewSkin, setPreviewSkin] = useState<{
    name: string;
    imageUrl: string | null;
    cost: number;
  } | null>(null);
  const [friends, setFriends] = useState<RiotFriend[]>([]);
  const [friendMaps, setFriendMaps] = useState<Record<string, string>>({});
  const [friendQuery, setFriendQuery] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    invoke<RiotFriend[]>("fetch_riot_friends")
      .then(async (list) => {
        setFriends(list);
        const mapIds = Array.from(
          new Set(list.map((f) => f.matchMap).filter((m): m is string => Boolean(m)))
        );
        if (mapIds.length > 0) {
          const entries = await Promise.all(
            mapIds.map(async (id) => [id, await resolveMapName(id)] as const)
          );
          setFriendMaps(Object.fromEntries(entries));
        }
      })
      .catch(() => setFriends([]));
  }, [activeAccount?.id]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activeAccount?.profileId) {
      setStoreData(null);
      return;
    }
    let cancelled = false;
    setStoreLoading(true);
    invoke<FetchedStoreData>("fetch_account_store", {
      profileId: activeAccount.profileId,
      fallbackRegion: activeAccount.region ?? null,
    })
      .then(async (data) => {
        if (cancelled) return;
        setStoreData(data);
        if (data.featuredBundle?.bundleId) {
          fetch(`https://valorant-api.com/v1/bundles/${data.featuredBundle.bundleId}`)
            .then((r) => r.json())
            .then((j) => {
              if (!cancelled && j.data) {
                setBundleMeta({
                  name: j.data.displayName || "Featured Bundle",
                  icon: j.data.displayIcon || j.data.displayIcon2 || null,
                });
              }
            })
            .catch(() => {});
        } else {
          setBundleMeta(null);
        }
        const allIds = [
          ...data.dailyOffers.map((o) => o.uuid),
          ...(data.nightMarket?.offers?.map((o) => o.uuid) ?? []),
          ...(data.featuredBundle?.items?.map((i) => i.uuid) ?? []),
        ];
        const entries = await Promise.all(
          Array.from(new Set(allIds)).map(async (id) => [id, await resolveSkinLevel(id)] as const)
        );
        if (!cancelled) setResolvedSkins(Object.fromEntries(entries));
      })
      .catch(() => {
        if (!cancelled) setStoreData(null);
      })
      .finally(() => {
        if (!cancelled) setStoreLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeAccount?.id]);

  const riotId = activeAccount?.riotId || activeAccount?.displayName || "Not Signed In";
  const [gameName, tagLine] = riotId.includes("#") ? riotId.split("#") : [riotId, ""];
  const rankTier = activeAccount?.overview?.rank?.tier ?? "Unranked";
  const rankDiv = activeAccount?.overview?.rank?.division ?? 0;
  const rr = activeAccount?.overview?.rank?.rr ?? 0;
  const peakTier = activeAccount?.overview?.rank?.peakTier ?? rankTier;
  const peakDiv = activeAccount?.overview?.rank?.peakDivision ?? rankDiv;
  const level = activeAccount?.overview?.level ?? 0;

  const cardUrl = activeAccount
    ? activeAccount.overview?.playerCardUrl ||
      getUniqueAccountCard(activeAccount.puuid || activeAccount.id || gameName)
    : null;

  const filteredFriends = friends.filter((f) =>
    `${f.gameName}#${f.gameTag}`.toLowerCase().includes(friendQuery.trim().toLowerCase())
  );

  return (
    <div className="h-full overflow-y-auto lg:overflow-hidden p-3.5 flex flex-col gap-3">
      {/* Top Player Identity Hero Card */}
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0d0e14] p-3.5 space-y-2.5 shrink-0 shadow-[0_12px_40px_rgba(0,0,0,0.45)]">
        <div className="absolute top-0 left-0 right-0 h-[2px] shimmer-line" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            {cardUrl ? (
              <img
                src={cardUrl}
                alt={gameName}
                className="w-14 h-14 rounded-xl object-cover border border-white/10 flex-shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center flex-shrink-0">
                <Users className="w-5 h-5 text-gray-500" />
              </div>
            )}
            <div>
              <div className="text-[11px] font-medium text-gray-400">
                {now.getHours() < 12
                  ? "Good morning"
                  : now.getHours() < 18
                  ? "Good afternoon"
                  : "Good evening"}{" "}
                <span className="mx-1 text-gray-600">•</span>{" "}
                {now.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                })}
              </div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white mt-0.5">
                {gameName}
                {tagLine && <span className="text-[#ff4655]">#{tagLine}</span>}
              </h1>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
                  YOUR OVERVIEW
                </span>
                <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[10px] font-bold text-gray-300">
                  {activeAccount?.region ?? "AP"}
                </span>
              </div>
            </div>
          </div>

          {activeAccount ? (
            <button
              onClick={() => onLaunch(activeAccount)}
              disabled={launchingId === activeAccount.id}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] disabled:opacity-50 text-white text-xs font-bold shadow-lg shadow-[#ff4655]/20 transition-all"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {launchingId === activeAccount.id ? "Launching..." : "Launch VALORANT"}
            </button>
          ) : (
            <button
              onClick={() => onNavigate("accounts")}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] text-white text-xs font-bold transition-all"
            >
              Add Account
            </button>
          )}
        </div>

        {/* 4-Column Segmented Stat Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 rounded-xl bg-[#090a0f] border border-white/[0.06] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
          <div className="p-2.5 flex items-center gap-2.5">
            {rankTier !== "Unranked" && (
              <img
                src={getRankIconUrl(rankTier, rankDiv)}
                alt={rankTier}
                className="w-8 h-8 object-contain flex-shrink-0"
              />
            )}
            <div>
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                CURRENT RANK
              </div>
              <div
                className="text-sm font-black mt-0.5"
                style={{ color: getRankColor(rankTier) }}
              >
                {getRankLabel(rankTier, rankDiv)}
              </div>
              {rankTier !== "Unranked" && (
                <div className="text-[10px] font-mono text-gray-400">{rr} RR</div>
              )}
            </div>
          </div>

          <div className="p-3.5 flex items-center gap-3">
            {peakTier !== "Unranked" && (
              <img
                src={getRankIconUrl(peakTier, peakDiv)}
                alt={peakTier}
                className="w-8 h-8 object-contain flex-shrink-0"
              />
            )}
            <div>
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                CAREER PEAK
              </div>
              <div
                className="text-sm font-black mt-0.5"
                style={{ color: getRankColor(peakTier) }}
              >
                {getRankLabel(peakTier, peakDiv)}
              </div>
            </div>
          </div>

          <div className="p-2.5">
            <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
              ACCOUNT LEVEL
            </div>
            <div className="text-lg font-black text-white mt-0.5 font-mono">{level}</div>
          </div>

          <div className="p-2.5">
            <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
              VP / RP
            </div>
            <div className="text-lg font-black text-white mt-0.5 font-mono">
              {(activeAccount?.overview?.vpBalance ?? 0).toLocaleString()}{" "}
              <span className="text-xs text-gray-500">
                / {(activeAccount?.overview?.radianiteBalance ?? 0).toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Session Status Bar */}
        <div className="flex items-center justify-between text-[11px] pt-0.5">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
              YOUR SESSION
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-white">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  activeAccount ? "bg-emerald-400" : "bg-gray-500"
                }`}
              />
              {activeAccount ? "Ready to Launch" : "No Account Selected"}
            </span>
          </div>
          <span className="text-emerald-400 font-semibold">Live data connected</span>
        </div>
      </div>

      {/* Main 2-Column Content (Today's Shop + Missions on Left, Friends + Clock on Right) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-[1fr_auto] gap-3 items-stretch">
        {/* Today's Shop (Row 1, Left 8 cols) */}
        <div className="lg:col-span-8 lg:col-start-1 lg:row-start-1 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-3.5 flex flex-col gap-2 min-h-0 overflow-hidden">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#ff4655]" />
                <h2 className="text-sm font-black text-white">Today&apos;s shop</h2>
              </div>
              <div className="flex items-center gap-3">
                {storeData && (
                  <span className="text-[11px] font-mono text-gray-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatCountdown(storeData.dailyRemainingSeconds)}
                  </span>
                )}
                <button
                  onClick={() => onNavigate("shop")}
                  className="text-[11px] font-semibold text-gray-400 hover:text-white flex items-center gap-0.5"
                >
                  Open shop <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {storeLoading ? (
              <div className="h-44 flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-[#ff4655] animate-spin" />
              </div>
            ) : storeData ? (
              <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto pr-1">
                {/* Night Market (synced with Shop) */}
                {storeData.nightMarket && storeData.nightMarket.offers.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold uppercase tracking-wider text-gray-400">
                        NIGHT MARKET
                      </span>
                      <span className="font-mono text-gray-500">
                        {formatCountdown(storeData.nightMarket.remainingSeconds)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {storeData.nightMarket.offers.map((offer, idx) => {
                        const isRevealed = revealedNm.includes(offer.uuid);
                        const meta = resolvedSkins[offer.uuid];
                        return (
                          <div
                            key={offer.uuid}
                            onClick={() => {
                              if (!isRevealed) {
                                revealNightMarket(offer.uuid);
                              } else {
                                onNavigate("shop");
                              }
                            }}
                            style={{ perspective: 1000 }}
                            className="cursor-pointer h-[74px]"
                          >
                            <motion.div
                              animate={{ rotateY: isRevealed ? 180 : 0 }}
                              transition={{ duration: 0.55, type: "spring", stiffness: 180, damping: 20 }}
                              style={{ transformStyle: "preserve-3d" }}
                              className="relative w-full h-full"
                            >
                              {/* Front (Unrevealed) */}
                              <div
                                style={{ backfaceVisibility: "hidden" }}
                                className="absolute inset-0 rounded-xl bg-gradient-to-br from-[#121020] via-[#090a0f] to-[#1a0f18] border border-purple-500/25 hover:border-purple-400/50 p-2 flex flex-col justify-between transition-colors"
                              >
                                <div className="flex items-center justify-between text-[8px] font-black uppercase tracking-wider text-purple-300/80">
                                  <span>NIGHT MARKET</span>
                                  <span className="font-mono text-gray-500">
                                    {String(idx + 1).padStart(2, "0")}
                                  </span>
                                </div>
                                <div className="flex items-center justify-center gap-2">
                                  <div className="w-5 h-5 rounded-full bg-purple-500/15 border border-purple-400/30 flex items-center justify-center shrink-0">
                                    <Sparkles className="w-3 h-3 text-purple-300" />
                                  </div>
                                  <div className="text-[10px] font-black text-white leading-tight">
                                    Reveal offer
                                  </div>
                                </div>
                                <div />
                              </div>

                              {/* Back (Revealed) */}
                              <div
                                style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
                                className="absolute inset-0 rounded-xl bg-[#090a0f] border border-purple-500/30 hover:border-purple-400/60 p-2 flex flex-col justify-between"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-[9px] font-black text-white truncate">
                                    {meta?.name ?? "Skin"}
                                  </span>
                                  <span className="text-[9px] font-black px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                                    -{offer.discountPercent}%
                                  </span>
                                </div>
                                <div className="h-7 flex items-center justify-center">
                                  {meta?.iconUrl && (
                                    <img
                                      src={meta.iconUrl}
                                      alt={meta.name}
                                      className="max-h-full max-w-full object-contain"
                                    />
                                  )}
                                </div>
                                <div className="text-[10px] font-mono font-bold text-amber-300">
                                  {offer.discountCost.toLocaleString()} VP
                                </div>
                              </div>
                            </motion.div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {storeData.featuredBundle && (
                  <button
                    onClick={() => onNavigate("shop")}
                    className="w-full flex-1 min-h-[96px] text-left relative rounded-xl overflow-hidden border border-white/[0.08] bg-[#090a0f] flex flex-col justify-between p-2.5 group"
                  >
                    {bundleMeta?.icon && (
                      <img
                        src={bundleMeta.icon}
                        alt={bundleMeta.name}
                        className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:scale-105 transition-transform duration-300"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#090a0f] via-[#090a0f]/55 to-transparent" />
                    <div className="relative z-10 w-full flex items-start justify-between">
                      <div>
                        <div className="text-[9px] font-bold uppercase tracking-wider text-gray-300">
                          FEATURED BUNDLE
                        </div>
                        <div className="text-base font-black text-white">
                          {bundleMeta?.name ?? "Featured Bundle"}
                        </div>
                      </div>
                      <div className="text-[10px] font-mono text-gray-300 bg-black/50 px-2 py-0.5 rounded">
                        {formatCountdown(storeData.featuredBundle.remainingSeconds)}
                      </div>
                    </div>

                    <div className="relative z-10 w-full flex items-end justify-between gap-2 pt-3">
                      <div className="flex items-center gap-1.5 overflow-hidden">
                        {(storeData.featuredBundle.items ?? []).slice(0, 5).map((it) => {
                          const im = resolvedSkins[it.uuid];
                          if (!im?.iconUrl) return null;
                          return (
                            <div
                              key={it.uuid}
                              className="w-11 h-7 rounded bg-black/60 border border-white/10 p-1 flex items-center justify-center shrink-0"
                            >
                              <img src={im.iconUrl} alt={im.name} className="max-h-full max-w-full object-contain" />
                            </div>
                          );
                        })}
                        {(storeData.featuredBundle.items?.length ?? 0) > 5 && (
                          <span className="px-1.5 py-0.5 rounded bg-black/60 border border-white/10 text-[9px] font-bold text-gray-300">
                            +{(storeData.featuredBundle.items?.length ?? 0) - 5}
                          </span>
                        )}
                      </div>
                      {storeData.featuredBundle.cost > 0 && (
                        <div className="text-sm font-black text-white font-mono shrink-0">
                          {storeData.featuredBundle.cost.toLocaleString()} VP
                        </div>
                      )}
                    </div>
                  </button>
                )}

                <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 sm:grid-rows-2 gap-2">
                {storeData.dailyOffers.map((offer) => {
                  const meta = resolvedSkins[offer.uuid];
                  return (
                    <button
                      key={offer.uuid}
                      onClick={() =>
                        setPreviewSkin({
                          name: meta?.name ?? "Weapon Skin",
                          imageUrl: meta?.largeUrl ?? meta?.iconUrl ?? null,
                          cost: offer.cost,
                        })
                      }
                      className="h-full min-h-[76px] text-left rounded-xl bg-[#090a0f] hover:bg-[#12131c] border border-white/[0.06] hover:border-white/20 p-2.5 flex flex-col gap-1 transition-all"
                    >
                      <div className="flex-1 min-h-0 w-full flex items-center justify-center">
                        {meta?.iconUrl && (
                          <img
                            src={meta.iconUrl}
                            alt={meta.name}
                            className="max-h-full max-w-full object-contain"
                          />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-gray-200 truncate">
                          {meta?.name ?? "Weapon Skin"}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-gray-300 flex-shrink-0">
                          {offer.cost.toLocaleString()} VP
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              </div>
            ) : (
              <div className="h-36 rounded-xl bg-[#090a0f] border border-white/[0.05] flex items-center justify-center text-xs text-gray-500">
                Sign in with an account to load today&apos;s shop offers.
              </div>
            )}
          </div>

          {/* Missions & Battlepass Summary (Row 2, Left 8 cols) */}
          <div className="lg:col-span-8 lg:col-start-1 lg:row-start-2 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#ff4655]" />
                <h2 className="text-sm font-black text-white">Missions &amp; Battlepass</h2>
              </div>
              <button
                onClick={() => onNavigate("progression")}
                className="text-[11px] font-semibold text-gray-400 hover:text-white flex items-center gap-0.5"
              >
                Explore progression <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-xl bg-[#090a0f] border border-white/[0.05] space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase text-gray-500">
                  <span>Battlepass</span>
                  <span className="text-white">Pro Unlocked</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div className="h-full bg-[#ff4655] w-3/4" />
                </div>
                <div className="text-[11px] text-gray-400">
                  Track weekly XP &amp; tier pace in Progression
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-[#090a0f] border border-white/[0.05] space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase text-gray-500">
                  <span>Account Level</span>
                  <span className="text-white font-mono">Lvl {level}</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full bg-emerald-400"
                    style={{
                      width: `${Math.round((activeAccount?.overview?.xpProgress ?? 0) * 100)}%`,
                    }}
                  />
                </div>
                <div className="text-[11px] text-gray-400">
                  {Math.round((activeAccount?.overview?.xpProgress ?? 0) * 100)}% to next level
                </div>
              </div>
            </div>
          </div>

        {/* Live Riot Friends List (Row 1, Right 4 cols — locked to Today's Shop height) */}
        <div className="lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:h-0 lg:min-h-full rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-3.5 min-h-0 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[9px] font-bold uppercase tracking-[0.14em] text-gray-500">
                  YOUR PEOPLE
                </div>
                <h2 className="text-base font-black text-white leading-tight">Friends</h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-bold text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {friends.filter((f) => f.state !== "offline").length} online
                </span>
                <button
                  onClick={() => onNavigate("friends")}
                  className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] flex items-center justify-center text-gray-400 hover:text-white text-xs"
                  title="Open Friends & Chat"
                >
                  ↗
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={friendQuery}
                onChange={(e) => setFriendQuery(e.target.value)}
                placeholder="Search friends..."
                className="w-full bg-[#090a0f] border border-white/[0.07] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-[#ff4655]/40"
              />
            </div>

            <div className="space-y-3 flex-1 min-h-0 overflow-y-auto pr-0.5">
              {(() => {
                const onlineList = filteredFriends.filter((f) => f.state !== "offline");
                const offlineList = filteredFriends.filter((f) => f.state === "offline");
                const renderFriend = (f: RiotFriend) => {
                  const isOnline = f.state !== "offline";
                  const dot =
                    f.state === "online" || f.state === "chat"
                      ? "bg-emerald-400"
                      : f.state === "dnd"
                      ? "bg-[#ff4655]"
                      : f.state === "away"
                      ? "bg-amber-400"
                      : "bg-gray-600";
                  const mapName = f.matchMap ? friendMaps[f.matchMap] || "" : "";
                  const queueName = f.queue
                    ? f.queue.charAt(0).toUpperCase() + f.queue.slice(1)
                    : "";
                  const hasScore =
                    f.allyScore != null && f.enemyScore != null;
                  const cardImg = f.playerCardId
                    ? `https://media.valorant-api.com/playercards/${f.playerCardId}/smallart.png`
                    : null;

                  return (
                    <button
                      key={f.puuid}
                      onClick={() => onNavigate("friends")}
                      className={`w-full text-left flex items-center justify-between gap-2.5 p-2.5 rounded-xl transition-all ${
                        isOnline
                          ? "bg-white/[0.03] border border-white/[0.08] hover:border-white/20"
                          : "hover:bg-white/[0.04] border border-transparent"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative flex-shrink-0">
                          {cardImg ? (
                            <img
                              src={cardImg}
                              alt={f.gameName}
                              className="w-8 h-8 rounded-full object-cover border border-white/10"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/10 flex items-center justify-center text-[11px] font-bold text-gray-400">
                              {f.gameName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0d0e14] ${dot}`}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-bold truncate ${
                                isOnline ? "text-white" : "text-gray-400"
                              }`}
                            >
                              {f.gameName}
                            </span>
                            {f.gameTag && (
                              <span className="text-[10px] text-gray-500 font-normal shrink-0">
                                #{f.gameTag}
                              </span>
                            )}
                            {f.accountLevel ? (
                              <span className="text-[10px] text-gray-500">
                                Lv {f.accountLevel}
                              </span>
                            ) : null}
                            {f.partySize && f.partySize > 1 ? (
                              <span className="text-[10px] text-gray-400">
                                • {f.partySize}
                              </span>
                            ) : null}
                          </div>

                          <div className="text-[10px] truncate mt-0.5">
                            {f.sessionState === "INGAME" && mapName ? (
                              <span className="text-[#ff7885] font-semibold">
                                {mapName}
                                {queueName ? ` • ${queueName}` : ""}
                                {hasScore ? (
                                  <span className="ml-1.5 px-1.5 py-0.2 rounded bg-white/[0.07] text-white font-mono">
                                    {f.allyScore} - {f.enemyScore}
                                  </span>
                                ) : null}
                              </span>
                            ) : isOnline ? (
                              <span className="text-emerald-400">
                                {f.sessionState === "PREGAME"
                                  ? "Agent Select"
                                  : f.sessionState === "MENUS"
                                  ? "In Lobby"
                                  : "Online"}
                              </span>
                            ) : (
                              <span className="text-gray-600">Offline</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="w-7 h-7 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-gray-400 shrink-0">
                        <MessageSquare className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                };

                return (
                  <>
                    {onlineList.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 px-1">
                          ONLINE — {onlineList.length}
                        </div>
                        {onlineList.map(renderFriend)}
                      </div>
                    )}
                    {offlineList.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 px-1">
                          OFFLINE — {offlineList.length}
                        </div>
                        {offlineList.map(renderFriend)}
                      </div>
                    )}
                  </>
                );
              })()}
              {filteredFriends.length === 0 && (
                <div className="text-center py-6 text-xs text-gray-500 space-y-2">
                  <p>
                    {friends.length === 0
                      ? "Open Riot Client to see your live friends."
                      : "No friends match your search."}
                  </p>
                  <button
                    onClick={() => onNavigate("accounts")}
                    className="text-[11px] font-semibold text-[#ff4655] hover:underline"
                  >
                    Switch Accounts ({accounts.length}) →
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Local Time Widget (Row 2, Right 4 cols — aligned with Missions & Battlepass) */}
          <div className="lg:col-span-4 lg:col-start-9 lg:row-start-2 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-3 flex flex-col justify-center">
            <div className="text-[9px] font-bold uppercase tracking-[0.14em] text-gray-500">
              Local Time
            </div>
            <div className="text-xl font-black text-white font-mono mt-0.5">
              {now.toLocaleTimeString()}
            </div>
            <div className="text-[11px] text-gray-400 mt-0.5">
              {now.toLocaleDateString(undefined, {
                weekday: "long",
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </div>
          </div>
      </div>
      {previewSkin && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewSkin(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#0d0e14] border border-white/10 p-6 space-y-4 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setPreviewSkin(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
              Daily Store Offer
            </div>
            <h3 className="text-lg font-black text-white">{previewSkin.name}</h3>

            <div className="h-52 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-center p-6">
              {previewSkin.imageUrl ? (
                <img
                  src={previewSkin.imageUrl}
                  alt={previewSkin.name}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <ShoppingBag className="w-10 h-10 text-gray-600" />
              )}
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm font-black text-[#ff4655] font-mono">
                {previewSkin.cost.toLocaleString()} VP
              </span>
              <button
                onClick={() => {
                  setPreviewSkin(null);
                  onNavigate("shop");
                }}
                className="text-xs font-semibold text-gray-300 hover:text-white"
              >
                Open full shop →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
