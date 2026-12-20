import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Radio, RefreshCw, X, WifiOff } from "lucide-react";
import type { Account, LiveMatchData, PartyData } from "../types/account";
import { resolveAgent, resolveMapAsset, type ResolvedAgent } from "../utils/matchHelpers";
import { getRankColor, getRankIconUrl, getRankLabel } from "../utils/rankHelpers";

function formatQueueMode(q?: string): string {
  if (!q) return "Unrated";
  const low = q.toLowerCase();
  if (low.includes("comp")) return "Competitive";
  if (low.includes("swift")) return "Swiftplay";
  if (low.includes("spikerush")) return "Spike Rush";
  if (low.includes("hurm") || low.includes("tdm")) return "Team DM";
  if (low.includes("deathmatch")) return "Deathmatch";
  if (low.includes("ggteam")) return "Escalation";
  if (low.includes("custom")) return "Custom Game";
  if (low.includes("unrated")) return "Unrated";
  return q.charAt(0).toUpperCase() + q.slice(1);
}

export function LiveOverlayView() {
  const [account, setAccount] = useState<Account | null>(() => {
    try {
      const rawAccounts = JSON.parse(localStorage.getItem("assist_lite_accounts") || "[]") as Account[];
      const activeId = localStorage.getItem("assist_lite_active_account");
      return rawAccounts.find((a) => a.id === activeId) || rawAccounts[0] || null;
    } catch {
      return null;
    }
  });
  const [liveMatch, setLiveMatch] = useState<LiveMatchData | null>(null);
  const [partyData, setPartyData] = useState<PartyData | null>(null);
  const [mapName, setMapName] = useState<string>("Menus");
  const [mapSplash, setMapSplash] = useState<string | null>(null);
  const [agents, setAgents] = useState<Record<string, ResolvedAgent>>({});
  const [loading, setLoading] = useState(false);
  const [opacity, setOpacity] = useState<number>(() => {
    const v = Number(localStorage.getItem("valet_overlay_opacity") || "92");
    return Number.isFinite(v) ? Math.min(100, Math.max(50, v)) : 92;
  });

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === "valet_overlay_opacity" && e.newValue) {
        const v = Number(e.newValue);
        if (Number.isFinite(v)) setOpacity(Math.min(100, Math.max(50, v)));
      }
      if (e.key === "assist_lite_active_account" || e.key === "assist_lite_accounts") {
        try {
          const rawAccounts = JSON.parse(localStorage.getItem("assist_lite_accounts") || "[]") as Account[];
          const activeId = localStorage.getItem("assist_lite_active_account");
          setAccount(rawAccounts.find((a) => a.id === activeId) || rawAccounts[0] || null);
        } catch {}
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const refreshLive = async () => {
    if (!account?.profileId) return;
    setLoading(true);
    try {
      const [matchRes, partyRes] = await Promise.allSettled([
        invoke<LiveMatchData>("fetch_live_match", {
          profileId: account.profileId,
          fallbackRegion: account.region ?? null,
        }),
        invoke<PartyData>("fetch_party_lobby", {
          profileId: account.profileId,
          fallbackRegion: account.region ?? null,
        }),
      ]);

      if (partyRes.status === "fulfilled") {
        setPartyData(partyRes.value);
      }

      if (matchRes.status === "fulfilled") {
        const lm = matchRes.value;
        setLiveMatch(lm);
        if (lm.mapId) {
          const ma = await resolveMapAsset(lm.mapId);
          setMapName(ma.name);
          setMapSplash(ma.splashUrl ?? null);
        } else {
          setMapSplash(null);
        }
        const aIds = Array.from(
          new Set(lm.players.map((p) => p.agentId).filter((id): id is string => Boolean(id)))
        );
        if (aIds.length > 0) {
          const entries = await Promise.all(
            aIds.map(async (id) => [id, await resolveAgent(id)] as const)
          );
          setAgents((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
        }
      }
    } catch {
      setLiveMatch(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshLive();
    const id = setInterval(refreshLive, 8000);
    return () => clearInterval(id);
  }, [account?.profileId]);

  const selfPlayer = liveMatch?.players.find((p) => p.puuid === account?.puuid);
  const myTeamId = selfPlayer?.teamId || "Blue";
  const allies = (liveMatch?.players ?? []).filter((p) => p.teamId === myTeamId);
  const enemies = (liveMatch?.players ?? []).filter((p) => p.teamId !== myTeamId);

  return (
    <div
      style={{ opacity: opacity / 100 }}
      className="h-screen w-screen bg-[#08090f]/95 border border-white/15 rounded-2xl flex flex-col overflow-hidden text-white select-none shadow-2xl"
    >
      {/* Draggable Header */}
      <div
        data-tauri-drag-region
        className="relative overflow-hidden px-3.5 py-2.5 bg-[#0d0e14] border-b border-white/[0.08] flex items-center justify-between cursor-move shrink-0"
      >
        {liveMatch && liveMatch.phase !== "none" && mapSplash && (
          <div
            className="absolute inset-y-0 right-0 w-1/2 opacity-25 bg-cover bg-center pointer-events-none"
            style={{
              backgroundImage: `url(${mapSplash})`,
              maskImage: "linear-gradient(to left, black, transparent)",
              WebkitMaskImage: "linear-gradient(to left, black, transparent)",
            }}
          />
        )}
        <div className="relative z-10 flex items-center gap-2 pointer-events-none">
          <Radio className="w-3.5 h-3.5 text-[#ff4655] animate-pulse shrink-0" />
          <div>
            {liveMatch && liveMatch.phase !== "none" ? (
              <>
                <div className="text-sm font-black tracking-tight text-white leading-tight">
                  {mapName}
                </div>
                <div className="text-[10px] text-gray-400 leading-tight">
                  {formatQueueMode(liveMatch.queueId || partyData?.queueId)}
                </div>
              </>
            ) : partyData?.inParty ? (
              <>
                <div className="text-xs font-black tracking-wider uppercase leading-tight">
                  VALET OVERLAY
                </div>
                <div className="text-[10px] text-gray-400 leading-tight">
                  {formatQueueMode(partyData.queueId)}
                </div>
              </>
            ) : (
              <>
                <div className="text-xs font-black tracking-wider uppercase leading-tight">
                  VALET OVERLAY
                </div>
                <div className="text-[10px] text-gray-400 leading-tight">
                  Waiting for the Riot client
                </div>
              </>
            )}
          </div>
        </div>
        <div className="relative z-10 flex items-center gap-2">
          {liveMatch && liveMatch.phase !== "none" ? (
            <>
              {liveMatch.phase === "ingame" &&
                liveMatch.allyScore !== undefined &&
                liveMatch.enemyScore !== undefined && (
                  <span className="text-sm font-black font-mono tracking-tight">
                    <span className="text-emerald-400">{liveMatch.allyScore}</span>
                    <span className="text-gray-500 mx-1">:</span>
                    <span className="text-[#ff4655]">{liveMatch.enemyScore}</span>
                  </span>
                )}
              <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 mr-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {liveMatch.phase === "pregame" ? "Agent select" : "In game"}
              </span>
            </>
          ) : partyData?.inParty ? (
            <span className="flex items-center gap-1 text-[10px] font-semibold text-gray-300 mr-1">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  partyData.state === "MATCHMAKING"
                    ? "bg-emerald-400 animate-pulse"
                    : "bg-gray-400"
                }`}
              />
              {partyData.state === "MATCHMAKING" ? "In queue" : "In lobby"}
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[10px] font-semibold text-gray-400 mr-1">
              <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
              Offline
            </span>
          )}
          <button
            onClick={refreshLive}
            title="Refresh live match"
            className="p-1 rounded-md hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#ff4655]" : ""}`} />
          </button>
          <button
            onClick={() => invoke("close_live_overlay").catch(() => window.close())}
            title="Close overlay"
            className="p-1 rounded-md hover:bg-[#ff4655]/20 text-gray-400 hover:text-[#ff4655] transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {!account || (!partyData?.inParty && (!liveMatch || liveMatch.phase === "none")) ? (
          <div className="p-8 rounded-xl bg-[#0d0e14] border border-white/[0.06] text-center space-y-2">
            <WifiOff className="w-6 h-6 text-gray-400 mx-auto" />
            <div className="text-sm font-bold text-white">Match details unavailable</div>
            <div className="text-xs text-gray-400">
              Check the Riot connection in VALET.
            </div>
          </div>
        ) : !liveMatch || liveMatch.phase === "none" ? (
          <div className="p-8 rounded-xl bg-[#0d0e14] border border-white/[0.06] text-center space-y-2">
            <WifiOff className="w-6 h-6 text-gray-400 mx-auto" />
            <div className="text-sm font-bold text-white">Waiting for your match</div>
            <div className="text-xs text-gray-400">
              Your roster appears here when a match starts.
            </div>
          </div>
        ) : (
          [
            { label: "ALLY TEAM", list: allies, color: "text-sky-400", palette: ["#38bdf8", "#a78bfa"] },
            { label: "ENEMY TEAM", list: enemies, color: "text-[#ff4655]", palette: ["#fb7185", "#fb923c"] },
          ]
            .filter((grp) => grp.list.length > 0)
            .map((grp) => {
              const pCounts = new Map<string, number>();
              for (const pl of grp.list) {
                if (pl.partyId) pCounts.set(pl.partyId, (pCounts.get(pl.partyId) ?? 0) + 1);
              }
              const activeGroups = Array.from(pCounts.entries()).filter(([, c]) => c >= 2);
              const gColors = new Map<string, string>();
              activeGroups.forEach(([pid], idx) => {
                gColors.set(pid, grp.palette[idx % grp.palette.length]);
              });
              return (
              <div
                key={grp.label}
                className="rounded-xl bg-[#0d0e14] border border-white/[0.07] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between px-1">
                  <span className={`text-[10px] font-black uppercase tracking-wider ${grp.color}`}>
                    {grp.label} ({grp.list.length})
                  </span>
                  {activeGroups.length > 0 && (
                    <span className="text-[9px] text-gray-400 font-semibold">
                      {activeGroups.length} {activeGroups.length === 1 ? "group" : "groups"}
                    </span>
                  )}
                </div>
                {grp.list.map((p) => {
                  const ag = p.agentId ? agents[p.agentId] : undefined;
                  const rLabel = getRankLabel(p.rankTier, p.rankDivision);
                  const rColor = getRankColor(p.rankTier);
                  const pLabel = p.peakTier ? getRankLabel(p.peakTier, p.peakDivision || 0) : null;
                  const dotColor = p.partyId ? gColors.get(p.partyId) : undefined;
                  return (
                    <div
                      key={p.puuid}
                      className="px-2.5 py-1.5 rounded-lg bg-[#090a0f] border border-white/[0.04] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {ag?.iconUrl ? (
                          <img src={ag.iconUrl} alt="" className="w-6 h-6 rounded object-cover shrink-0" />
                        ) : (
                          <div className="w-6 h-6 rounded bg-white/5 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-bold text-white truncate">
                            {dotColor && (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: dotColor }}
                              />
                            )}
                            <span className="truncate">
                              {!p.riotId || p.riotId === "Player" ? ag?.name || "Player" : p.riotId}
                            </span>
                          </div>
                          <div className="text-[10px] text-gray-500">
                            {ag?.name || "Selecting"} • Lvl {p.level}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-right">
                        <div>
                          <div className="text-[11px] font-bold" style={{ color: rColor }}>
                            {rLabel}
                          </div>
                          {pLabel && (
                            <div className="text-[9px] text-gray-500">Peak: {pLabel}</div>
                          )}
                        </div>
                        <img
                          src={getRankIconUrl(p.rankTier, p.rankDivision)}
                          alt={rLabel}
                          className="w-5 h-5 object-contain"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              );
            })
        )}
      </div>
    </div>
  );
}
