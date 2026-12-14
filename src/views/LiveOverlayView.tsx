import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Radio, RefreshCw, X, WifiOff } from "lucide-react";
import type { Account, LiveMatchData } from "../types/account";
import { resolveAgent, resolveMapAsset, type ResolvedAgent } from "../utils/matchHelpers";
import { getRankColor, getRankIconUrl, getRankLabel } from "../utils/rankHelpers";

export function LiveOverlayView() {
  const [account, setAccount] = useState<Account | null>(() => {
    try {
      const rawAccounts = JSON.parse(localStorage.getItem("valet_accounts_v2") || "[]") as Account[];
      const activeId = localStorage.getItem("valet_active_account_id");
      return rawAccounts.find((a) => a.id === activeId) || rawAccounts[0] || null;
    } catch {
      return null;
    }
  });
  const [liveMatch, setLiveMatch] = useState<LiveMatchData | null>(null);
  const [mapName, setMapName] = useState<string>("Menus");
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
      if (e.key === "valet_active_account_id" || e.key === "valet_accounts_v2") {
        try {
          const rawAccounts = JSON.parse(localStorage.getItem("valet_accounts_v2") || "[]") as Account[];
          const activeId = localStorage.getItem("valet_active_account_id");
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
      const lm = await invoke<LiveMatchData>("fetch_live_match", {
        profileId: account.profileId,
        fallbackRegion: account.region ?? null,
      });
      setLiveMatch(lm);
      if (lm.mapId) {
        const ma = await resolveMapAsset(lm.mapId);
        setMapName(ma.name);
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
        className="px-3.5 py-2.5 bg-[#0d0e14] border-b border-white/[0.08] flex items-center justify-between cursor-move shrink-0"
      >
        <div className="flex items-center gap-2 pointer-events-none">
          <Radio className="w-3.5 h-3.5 text-[#ff4655] animate-pulse" />
          <div>
            <div className="text-xs font-black tracking-wider uppercase leading-tight">
              VALET OVERLAY
            </div>
            {(!account || !liveMatch || liveMatch.phase === "none") && (
              <div className="text-[10px] text-gray-400 leading-tight">
                Waiting for the Riot client
              </div>
            )}
          </div>
          {liveMatch && liveMatch.phase !== "none" && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[9px] font-black uppercase">
              {mapName} • {liveMatch.queueId || liveMatch.phase}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {(!account || !liveMatch || liveMatch.phase === "none") && (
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
        {!account || !liveMatch || liveMatch.phase === "none" ? (
          <div className="p-8 rounded-xl bg-[#0d0e14] border border-white/[0.06] text-center space-y-2">
            <WifiOff className="w-6 h-6 text-gray-400 mx-auto" />
            <div className="text-sm font-bold text-white">Match details unavailable</div>
            <div className="text-xs text-gray-400">
              Check the Riot connection in VALET.
            </div>
          </div>
        ) : (
          [
            { label: "ALLY TEAM", list: allies, color: "text-sky-400" },
            { label: "ENEMY TEAM", list: enemies, color: "text-[#ff4655]" },
          ]
            .filter((grp) => grp.list.length > 0)
            .map((grp) => (
              <div
                key={grp.label}
                className="rounded-xl bg-[#0d0e14] border border-white/[0.07] p-2.5 space-y-1.5"
              >
                <div className={`text-[10px] font-black uppercase tracking-wider px-1 ${grp.color}`}>
                  {grp.label} ({grp.list.length})
                </div>
                {grp.list.map((p) => {
                  const ag = p.agentId ? agents[p.agentId] : undefined;
                  const rLabel = getRankLabel(p.rankTier, p.rankDivision);
                  const rColor = getRankColor(p.rankTier);
                  const pLabel = p.peakTier ? getRankLabel(p.peakTier, p.peakDivision || 0) : null;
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
                          <div className="font-bold text-white truncate">
                            {p.incognito ? `${ag?.name || "Player"} (Hidden)` : p.riotId}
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
            ))
        )}
      </div>
    </div>
  );
}
