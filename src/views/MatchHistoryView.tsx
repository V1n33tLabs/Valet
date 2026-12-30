import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  History,
  RefreshCw,
  Loader2,
  AlertCircle,
  Trophy,
  Search,
  ChevronDown,
  ChevronUp,
  X,
  Copy,
  Check,
  ArrowLeft,
  Crosshair,
  Coins,
  BarChart2,
} from "lucide-react";
import type { Account, MatchDetailsData, MatchHistoryEntry, PlayerRankProfile } from "../types/account";
import {
  resolveAgent,
  resolveMapAsset,
  resolveMapName,
  resolveWeaponsMap,
  type ResolvedAgent,
  type ResolvedMapAsset,
  type ResolvedWeapon,
} from "../utils/matchHelpers";
import { PageHero } from "../components/PageHero";

function getTierIconUrl(tierNum?: number): string {
  const safe = tierNum && tierNum > 0 ? tierNum : 0;
  return `https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${safe}/smallicon.png`;
}

const PARTY_COLORS = ["#38bdf8", "#f472b6", "#facc15", "#34d399", "#a78bfa", "#fb923c"];

function buildPartyColorMap(players: { partyId?: string }[]): Map<string, { color: string; size: number }> {
  const counts = new Map<string, number>();
  for (const p of players) {
    if (p.partyId) counts.set(p.partyId, (counts.get(p.partyId) || 0) + 1);
  }
  const map = new Map<string, { color: string; size: number }>();
  let idx = 0;
  for (const [pid, size] of counts.entries()) {
    if (size >= 2) {
      map.set(pid, { color: PARTY_COLORS[idx % PARTY_COLORS.length], size });
      idx++;
    }
  }
  return map;
}

function formatDurationMs(ms: number): string {
  if (!ms || ms <= 0) return "";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
}

interface MatchHistoryViewProps {
  accounts: Account[];
  activeAccount: Account | null;
}

const SCOUT_SESSION_CACHE = new Map<
  string,
  { matches: MatchHistoryEntry[]; rankProfile: PlayerRankProfile | null }
>();

export function MatchHistoryView({ accounts, activeAccount }: MatchHistoryViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    activeAccount?.id || accounts[0]?.id || ""
  );
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [resolvedAgents, setResolvedAgents] = useState<Record<string, ResolvedAgent>>({});
  const [resolvedMaps, setResolvedMaps] = useState<Record<string, string>>({});
  const [resolvedMapAssets, setResolvedMapAssets] = useState<Record<string, ResolvedMapAsset>>({});
  const [weaponsMap, setWeaponsMap] = useState<Record<string, ResolvedWeapon>>({});
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("ALL");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest" | "best" | "worst">("newest");
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const [matchDetails, setMatchDetails] = useState<Record<string, MatchDetailsData>>({});
  const [detailsLoadingId, setDetailsLoadingId] = useState<string | null>(null);
  const [advancedMatchId, setAdvancedMatchId] = useState<string | null>(null);
  const [advTab, setAdvTab] = useState<"overview" | "timeline" | "economy">("overview");
  const [selectedRoundNum, setSelectedRoundNum] = useState<number>(1);
  const [hoveredKillIdx, setHoveredKillIdx] = useState<number | null>(null);
  const [scoutPlayer, setScoutPlayer] = useState<{ puuid: string; riotId: string; agentId?: string } | null>(null);
  const [scoutMatches, setScoutMatches] = useState<MatchHistoryEntry[]>([]);
  const [scoutRankProfile, setScoutRankProfile] = useState<PlayerRankProfile | null>(null);
  const [scoutLoading, setScoutLoading] = useState(false);
  const [scoutTab, setScoutTab] = useState<"rank" | "agents">("rank");
  const [scoutVisibleCount, setScoutVisibleCount] = useState(5);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    resolveWeaponsMap().then(setWeaponsMap).catch(() => {});
  }, []);

  const copyTag = (tag: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!tag) return;
    navigator.clipboard.writeText(tag);
    setCopiedTag(tag);
    setTimeout(() => setCopiedTag((prev) => (prev === tag ? null : prev)), 1500);
  };

  const openScoutPlayer = (puuid: string, riotId: string, agentId?: string) => {
    setScoutPlayer({ puuid, riotId, agentId });
    setScoutVisibleCount(5);

    const cached = SCOUT_SESSION_CACHE.get(puuid);
    if (cached) {
      setScoutMatches(cached.matches);
      setScoutRankProfile(cached.rankProfile);
      setScoutLoading(false);
      return;
    }

    setScoutMatches([]);
    setScoutRankProfile(null);
    setScoutLoading(true);
    Promise.all([
      invoke<MatchHistoryEntry[]>("fetch_player_scout", {
        profileId: selectedAccount?.profileId ?? null,
        fallbackRegion: selectedAccount?.region ?? null,
        targetPuuid: puuid,
      }),
      invoke<PlayerRankProfile>("fetch_player_rank_history", {
        profileId: selectedAccount?.profileId ?? null,
        fallbackRegion: selectedAccount?.region ?? null,
        targetPuuid: puuid,
      }).catch(() => null),
    ])
      .then(async ([entries, rankProf]) => {
        setScoutMatches(entries);
        setScoutRankProfile(rankProf);
        if (entries.length > 0 || rankProf) {
          SCOUT_SESSION_CACHE.set(puuid, { matches: entries, rankProfile: rankProf });
        }
        const mIds = Array.from(new Set(entries.map((m) => m.mapId).filter(Boolean)));
        const aIds = Array.from(new Set(entries.map((m) => m.agentId).filter((id): id is string => Boolean(id))));
        const [mRes, maRes, aRes] = await Promise.all([
          Promise.all(mIds.map(async (id) => [id, await resolveMapName(id)] as const)),
          Promise.all(mIds.map(async (id) => [id, await resolveMapAsset(id)] as const)),
          Promise.all(aIds.map(async (id) => [id, await resolveAgent(id)] as const)),
        ]);
        setResolvedMaps((prev) => ({ ...prev, ...Object.fromEntries(mRes) }));
        setResolvedMapAssets((prev) => ({ ...prev, ...Object.fromEntries(maRes) }));
        setResolvedAgents((prev) => ({ ...prev, ...Object.fromEntries(aRes) }));
      })
      .catch(() => setScoutMatches([]))
      .finally(() => setScoutLoading(false));
  };

  useEffect(() => {
    if (!selectedId && (activeAccount?.id || accounts[0]?.id)) {
      setSelectedId(activeAccount?.id || accounts[0]?.id || "");
    }
  }, [activeAccount?.id, accounts, selectedId]);

  const selectedAccount =
    accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0] || null;

  const PAGE_SIZE = 8;

  const loadMatches = async (acc: Account | null = selectedAccount, append = false) => {
    if (!acc) return;
    if (!acc.profileId) {
      setError("No saved session for this account. Sign in again to view match history.");
      setMatches([]);
      return;
    }

    const startIndex = append ? matches.length : 0;
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setHasMore(true);
    }
    setError(null);
    try {
      const data = await invoke<MatchHistoryEntry[]>("fetch_match_history", {
        profileId: acc.profileId,
        fallbackRegion: acc.region ?? null,
        startIndex,
        count: PAGE_SIZE,
      });
      setMatches((prev) => {
        if (!append) return data;
        const existing = new Set(prev.map((m) => m.matchId));
        return [...prev, ...data.filter((m) => !existing.has(m.matchId))];
      });
      if (data.length < PAGE_SIZE) {
        setHasMore(false);
      }

      const agentIds = Array.from(
        new Set(data.map((m) => m.agentId).filter((id): id is string => Boolean(id)))
      );
      const mapIds = Array.from(new Set(data.map((m) => m.mapId).filter(Boolean)));

      const [agentEntries, mapEntries, mapAssetEntries] = await Promise.all([
        Promise.all(agentIds.map(async (id) => [id, await resolveAgent(id)] as const)),
        Promise.all(mapIds.map(async (id) => [id, await resolveMapName(id)] as const)),
        Promise.all(mapIds.map(async (id) => [id, await resolveMapAsset(id)] as const)),
      ]);

      setResolvedAgents((prev) => ({ ...prev, ...Object.fromEntries(agentEntries) }));
      setResolvedMaps((prev) => ({ ...prev, ...Object.fromEntries(mapEntries) }));
      setResolvedMapAssets((prev) => ({ ...prev, ...Object.fromEntries(mapAssetEntries) }));
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (selectedAccount) {
      loadMatches(selectedAccount, false);
    }
  }, [selectedAccount?.id]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMatches(selectedAccount, true);
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, matches.length, selectedAccount?.id]);

  const filtered = matches
    .filter((m) => {
      const mapName = (resolvedMaps[m.mapId] || m.mapId).toLowerCase();
      const agentName = (m.agentId ? resolvedAgents[m.agentId]?.name : "")?.toLowerCase() ?? "";
      const queue = (m.queue || (m.isRanked ? "Competitive" : "Unrated")).toLowerCase();
      const res = m.won ? "victory win" : "defeat loss";
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q || mapName.includes(q) || agentName.includes(q) || res.includes(q) || queue.includes(q);
      const matchesMode =
        modeFilter === "ALL" ||
        (modeFilter === "RANKED" && m.isRanked) ||
        (modeFilter === "UNRANKED" && !m.isRanked);
      return matchesSearch && matchesMode;
    })
    .sort((a, b) => {
      if (sortOrder === "oldest") return a.startTimeMs - b.startTimeMs;
      if (sortOrder === "best") {
        const kdA = a.deaths > 0 ? a.kills / a.deaths : a.kills;
        const kdB = b.deaths > 0 ? b.kills / b.deaths : b.kills;
        return kdB - kdA;
      }
      if (sortOrder === "worst") {
        const kdA = a.deaths > 0 ? a.kills / a.deaths : a.kills;
        const kdB = b.deaths > 0 ? b.kills / b.deaths : b.kills;
        return kdA - kdB;
      }
      return b.startTimeMs - a.startTimeMs;
    });

  const viewWins = filtered.filter((m) => m.won).length;
  const viewWinPct = filtered.length > 0 ? Math.round((viewWins / filtered.length) * 100) : 0;
  const viewK = filtered.reduce((s, m) => s + m.kills, 0);
  const viewD = filtered.reduce((s, m) => s + m.deaths, 0);
  const viewKd = viewD > 0 ? (viewK / viewD).toFixed(2) : viewK.toFixed(2);

  const advEntry = advancedMatchId ? matches.find((m) => m.matchId === advancedMatchId) ?? null : null;
  const advDetails = advancedMatchId ? matchDetails[advancedMatchId] ?? null : null;

  if (advEntry && advDetails) {
    const advMapAsset = resolvedMapAssets[advEntry.mapId];
    const advMapName = resolvedMaps[advEntry.mapId] || advMapAsset?.name || advEntry.mapId;
    const playerByPuuid = new Map(advDetails.players.map((p) => [p.puuid, p]));
    const rounds = advDetails.rounds ?? [];
    const activeRound = rounds.find((r) => r.roundNum === selectedRoundNum) || rounds[0];

    return (
      <div className="h-full overflow-y-auto p-6 space-y-5 animate-[fadeIn_0.2s_ease-out]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setAdvancedMatchId(null)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0d0e14] border border-white/10 hover:border-white/25 text-xs font-bold text-gray-200 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <div>
              <h1 className="text-xl font-black text-white tracking-tight">Advanced Match Data</h1>
              <div className="text-[11px] text-gray-400 font-mono">
                Match ID: {advEntry.matchId} • Map: {advMapName}
                {advDetails.gameLengthMillis > 0 ? ` • ${formatDurationMs(advDetails.gameLengthMillis)}` : ""}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-[#0d0e14] border border-white/[0.08] p-1 rounded-xl">
            {[
              { id: "overview" as const, label: "Overview", icon: BarChart2 },
              { id: "timeline" as const, label: "Timeline", icon: Crosshair },
              { id: "economy" as const, label: "Economy", icon: Coins },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setAdvTab(t.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    advTab === t.id
                      ? "bg-[#1a1116] text-white border border-[#ff4655]/50 shadow-[0_0_12px_rgba(255,70,85,0.18)]"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {advTab === "overview" && (
          <div className="space-y-4">
            {(() => {
              const partyMap = buildPartyColorMap(advDetails.players);
              const matchMvpPuuid = advDetails.players.reduce(
                (best, p) => (p.acs > best.acs ? p : best),
                advDetails.players[0]
              )?.puuid;

              return (["Blue", "Red"] as const).map((teamKey) => {
                const teamPlayers = advDetails.players.filter((p) => p.teamId === teamKey);
                const teamMvpPuuid = teamPlayers.reduce(
                  (best, p) => (p.acs > best.acs ? p : best),
                  teamPlayers[0]
                )?.puuid;
                const isBlue = teamKey === "Blue";
                return (
                  <div
                    key={teamKey}
                    className="rounded-2xl bg-[#0d0e14] border border-white/[0.08] overflow-hidden"
                  >
                    <div
                      className={`px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between bg-gradient-to-r ${
                        isBlue ? "from-sky-500/15 via-[#0d0e14] to-[#0d0e14]" : "from-[#ff4655]/15 via-[#0d0e14] to-[#0d0e14]"
                      }`}
                    >
                      <span className={`text-base font-black ${isBlue ? "text-sky-400" : "text-[#ff4655]"}`}>
                        {isBlue ? "Blue Team (Defenders)" : "Red Team (Attackers)"}
                      </span>
                      <span className="text-xl font-black font-mono text-white">
                        {isBlue ? advEntry.teamScore : advEntry.enemyScore}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-white/[0.05]">
                            <th className="py-3 px-4">Player</th>
                            <th className="py-3 px-3">Performance</th>
                            <th className="py-3 px-3">K/D/A</th>
                            <th className="py-3 px-3">K/D</th>
                            <th className="py-3 px-3">ADR</th>
                            <th className="py-3 px-3">KAST</th>
                            <th className="py-3 px-3">FK / FD</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04]">
                          {teamPlayers.map((p) => {
                            const pAg = resolvedAgents[p.agentId];
                            const pTier = getTierIconUrl(p.rankTier);
                            const pKd = p.deaths > 0 ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
                            const isMatchMvp = p.puuid === matchMvpPuuid;
                            const isTeamMvp = !isMatchMvp && p.puuid === teamMvpPuuid;
                            const party = p.partyId ? partyMap.get(p.partyId) : undefined;
                            return (
                              <tr
                                key={p.puuid}
                                onClick={() => openScoutPlayer(p.puuid, p.riotId, p.agentId)}
                                className={`cursor-pointer transition-colors ${
                                  isMatchMvp
                                    ? "bg-amber-500/[0.06] hover:bg-amber-500/[0.1]"
                                    : "hover:bg-white/[0.03]"
                                }`}
                              >
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-3">
                                    {party && (
                                      <span
                                        title={`Party of ${party.size}`}
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: party.color }}
                                      />
                                    )}
                                    {pAg?.iconUrl && (
                                      <img src={pAg.iconUrl} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" />
                                    )}
                                    <div>
                                      <div className="text-[13px] font-bold text-white flex items-center gap-1.5">
                                        <span>{p.riotId}</span>
                                        <img src={pTier} alt="" className="w-4 h-4 object-contain" />
                                        {isMatchMvp && (
                                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/30">
                                            ★ Match MVP
                                          </span>
                                        )}
                                        {isTeamMvp && (
                                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-sky-400/15 text-sky-300 border border-sky-400/30">
                                            ★ Team MVP
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-gray-500">{pAg?.name || "Agent"}</div>
                                    </div>
                                  </div>
                                </td>
                                <td className={`py-3 px-3 font-mono text-sm font-black ${isMatchMvp ? "text-amber-300" : "text-white"}`}>
                                  {p.acs}
                                </td>
                                <td className="py-3 px-3 font-mono text-[13px] font-bold text-gray-200">
                                  {p.kills} <span className="text-gray-500">/</span>{" "}
                                  <span className="text-[#ff4655]">{p.deaths}</span>{" "}
                                  <span className="text-gray-500">/</span> {p.assists}
                                </td>
                                <td className={`py-3 px-3 font-mono text-[13px] font-black ${Number(pKd) >= 1 ? "text-emerald-400" : "text-[#ff4655]"}`}>
                                  {pKd}
                                </td>
                                <td className={`py-3 px-3 font-mono text-[13px] font-bold ${p.adr >= 140 ? "text-emerald-400" : "text-gray-200"}`}>
                                  {Math.round(p.adr)}
                                </td>
                                <td className={`py-3 px-3 font-mono text-[13px] font-bold ${p.kastPct >= 70 ? "text-emerald-400" : "text-gray-300"}`}>
                                  {p.kastPct}%
                                </td>
                                <td className="py-3 px-3 font-mono text-[13px] font-bold">
                                  <span className="text-emerald-400">{p.fk}</span>
                                  <span className="text-gray-500 mx-1">:</span>
                                  <span className="text-[#ff4655]">{p.fd}</span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        )}

        {advTab === "timeline" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 space-y-3">
              {rounds.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[#0d0e14] border border-white/[0.06] text-xs text-gray-400">
                  Round-by-round timeline is unavailable for this match.
                </div>
              ) : (
                rounds.map((r) => {
                  const isSel = activeRound?.roundNum === r.roundNum;
                  const isBlueWin = r.winningTeam === "Blue";
                  return (
                    <div
                      key={r.roundNum}
                      onClick={() => {
                        setSelectedRoundNum(r.roundNum);
                        setHoveredKillIdx(null);
                      }}
                      className={`rounded-2xl border p-4 space-y-3 cursor-pointer transition-all ${
                        isSel
                          ? "bg-[#121018] border-[#ff4655]/50 shadow-[0_0_18px_rgba(255,70,85,0.1)]"
                          : "bg-[#0d0e14] border-white/[0.06] hover:border-white/[0.15]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-black text-white">Round {r.roundNum}</span>
                        <span
                          className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${
                            isBlueWin ? "bg-sky-500/15 text-sky-400" : "bg-[#ff4655]/15 text-[#ff4655]"
                          }`}
                        >
                          {r.roundResult} • {isBlueWin ? "BLUE WIN" : "RED WIN"}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-4 gap-y-1.5">
                        {r.kills.map((k, idx) => {
                          const killer = playerByPuuid.get(k.killerPuuid);
                          const victim = playerByPuuid.get(k.victimPuuid);
                          const killerAg = killer?.agentId ? resolvedAgents[killer.agentId] : undefined;
                          const victimAg = victim?.agentId ? resolvedAgents[victim.agentId] : undefined;
                          const weapon = weaponsMap[k.weaponId.toLowerCase()];
                          const sec = Math.floor(k.timeMs / 1000);
                          const ts = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
                          const isHovered = isSel && hoveredKillIdx === idx;
                          return (
                            <div
                              key={idx}
                              onMouseEnter={() => {
                                setSelectedRoundNum(r.roundNum);
                                setHoveredKillIdx(idx);
                              }}
                              onMouseLeave={() => setHoveredKillIdx(null)}
                              className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-[11px] gap-1.5 transition-colors ${
                                isHovered
                                  ? "bg-white/[0.07] border-white/20"
                                  : "bg-[#090a0f] border-white/[0.04] hover:border-white/[0.12]"
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span className="text-[10px] font-mono text-gray-500 w-7 shrink-0">{ts}</span>
                                <span
                                  className={`font-bold truncate text-right flex-1 ${
                                    killer?.teamId === "Blue" ? "text-sky-400" : "text-[#ff4655]"
                                  }`}
                                >
                                  {killer?.riotId?.split("#")[0] || "Player"}
                                </span>
                                {killerAg?.iconUrl && (
                                  <img src={killerAg.iconUrl} alt="" className="w-5 h-5 rounded-full object-cover shrink-0 border border-white/10" />
                                )}
                              </div>

                              <div className="flex items-center justify-center px-1 shrink-0">
                                {weapon?.iconUrl ? (
                                  <img src={weapon.iconUrl} alt={weapon.name} className="h-3.5 max-w-[36px] object-contain opacity-85" />
                                ) : (
                                  <span className="text-[10px] text-gray-500">✕</span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                {victimAg?.iconUrl && (
                                  <img src={victimAg.iconUrl} alt="" className="w-5 h-5 rounded-full object-cover shrink-0 border border-white/10" />
                                )}
                                <span
                                  className={`font-bold truncate flex-1 ${
                                    victim?.teamId === "Blue" ? "text-sky-400" : "text-[#ff4655]"
                                  }`}
                                >
                                  {victim?.riotId?.split("#")[0] || "Player"}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="lg:col-span-4">
              <div className="sticky top-4 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-3">
                <div>
                  <div className="text-sm font-black text-white">Minimap</div>
                  <div className="text-[11px] text-gray-500">
                    Showing locations for Round {activeRound?.roundNum ?? 1}
                    {hoveredKillIdx !== null ? " • Hovering kill" : ""}
                  </div>
                </div>
                <div className="relative aspect-square rounded-xl bg-[#090a0f] border border-white/[0.06] overflow-hidden flex items-center justify-center">
                  {advMapAsset?.minimapUrl ? (
                    <>
                      <img
                        src={advMapAsset.minimapUrl}
                        alt={advMapName}
                        className="w-full h-full object-contain opacity-85"
                      />
                      {advMapAsset.xMultiplier !== 0 && advMapAsset.yMultiplier !== 0 && (
                        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100">
                          {activeRound?.kills.map((k, idx) => {
                            if (hoveredKillIdx !== null && hoveredKillIdx !== idx) return null;
                            if (!k.killerX && !k.killerY) return null;
                            const kx = (k.killerY * advMapAsset.xMultiplier + advMapAsset.xScalarToAdd) * 100;
                            const ky = (k.killerX * advMapAsset.yMultiplier + advMapAsset.yScalarToAdd) * 100;
                            const vx = (k.victimY * advMapAsset.xMultiplier + advMapAsset.xScalarToAdd) * 100;
                            const vy = (k.victimX * advMapAsset.yMultiplier + advMapAsset.yScalarToAdd) * 100;
                            const killer = playerByPuuid.get(k.killerPuuid);
                            return (
                              <line
                                key={idx}
                                x1={kx}
                                y1={ky}
                                x2={vx}
                                y2={vy}
                                stroke={killer?.teamId === "Blue" ? "#38bdf8" : "#ff4655"}
                                strokeWidth={hoveredKillIdx === idx ? "0.9" : "0.45"}
                                strokeDasharray="1.5 1"
                                opacity={hoveredKillIdx === idx ? 0.95 : 0.45}
                              />
                            );
                          })}
                        </svg>
                      )}
                      {activeRound?.kills.map((k, idx) => {
                        if (!advMapAsset.xMultiplier || !advMapAsset.yMultiplier) return null;
                        if (hoveredKillIdx !== null && hoveredKillIdx !== idx) return null;
                        const vx = (k.victimY * advMapAsset.xMultiplier + advMapAsset.xScalarToAdd) * 100;
                        const vy = (k.victimX * advMapAsset.yMultiplier + advMapAsset.yScalarToAdd) * 100;
                        const kx = (k.killerY * advMapAsset.xMultiplier + advMapAsset.xScalarToAdd) * 100;
                        const ky = (k.killerX * advMapAsset.yMultiplier + advMapAsset.yScalarToAdd) * 100;
                        const killer = playerByPuuid.get(k.killerPuuid);
                        const victim = playerByPuuid.get(k.victimPuuid);
                        const killerAg = killer?.agentId ? resolvedAgents[killer.agentId] : undefined;
                        const victimAg = victim?.agentId ? resolvedAgents[victim.agentId] : undefined;
                        const isBlue = killer?.teamId === "Blue";
                        const isHov = hoveredKillIdx === idx;
                        return (
                          <div key={idx}>
                            {isHov && (k.killerX !== 0 || k.killerY !== 0) && killerAg?.iconUrl && (
                              <img
                                src={killerAg.iconUrl}
                                alt=""
                                style={{ left: `${kx}%`, top: `${ky}%` }}
                                className={`absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 shadow-lg ${
                                  isBlue ? "border-sky-400" : "border-[#ff4655]"
                                }`}
                              />
                            )}
                            {isHov && victimAg?.iconUrl ? (
                              <img
                                src={victimAg.iconUrl}
                                alt=""
                                style={{ left: `${vx}%`, top: `${vy}%` }}
                                className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 border-white/70 opacity-75 grayscale shadow-lg"
                              />
                            ) : (
                              <div
                                title={`${killer?.riotId || "Kill"} -> ${victim?.riotId || ""}`}
                                style={{ left: `${vx}%`, top: `${vy}%` }}
                                className={`absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border border-white shadow ${
                                  isBlue ? "bg-sky-400" : "bg-[#ff4655]"
                                }`}
                              />
                            )}
                          </div>
                        );
                      })}
                      {hoveredKillIdx !== null && activeRound?.kills[hoveredKillIdx] && (() => {
                        const hk = activeRound.kills[hoveredKillIdx];
                        const killer = playerByPuuid.get(hk.killerPuuid);
                        const victim = playerByPuuid.get(hk.victimPuuid);
                        const killerAg = killer?.agentId ? resolvedAgents[killer.agentId] : undefined;
                        const victimAg = victim?.agentId ? resolvedAgents[victim.agentId] : undefined;
                        return (
                          <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#0d0e14]/95 border border-white/15 flex items-center gap-1.5 text-[11px] font-bold text-white shadow-xl whitespace-nowrap">
                            <span className={killer?.teamId === "Blue" ? "text-sky-400" : "text-[#ff4655]"}>
                              {killerAg?.name || killer?.riotId?.split("#")[0]}
                            </span>
                            <span className="text-gray-500">✕</span>
                            <span className={victim?.teamId === "Blue" ? "text-sky-400" : "text-[#ff4655]"}>
                              {victimAg?.name || victim?.riotId?.split("#")[0]}
                            </span>
                          </div>
                        );
                      })()}
                    </>
                  ) : (
                    <span className="text-xs text-gray-500">Minimap unavailable</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {advTab === "economy" && (
          <div className="space-y-3">
            {rounds.map((r) => {
              const isBlueWin = r.winningTeam === "Blue";
              const blueEcon = r.economies.filter((e) => playerByPuuid.get(e.puuid)?.teamId === "Blue");
              const redEcon = r.economies.filter((e) => playerByPuuid.get(e.puuid)?.teamId === "Red");
              return (
                <div
                  key={r.roundNum}
                  className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-black text-white">Round {r.roundNum}</span>
                    <span
                      className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${
                        isBlueWin ? "bg-sky-500/15 text-sky-400" : "bg-[#ff4655]/15 text-[#ff4655]"
                      }`}
                    >
                      {r.roundResult} • {isBlueWin ? "BLUE WIN" : "RED WIN"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {[
                      { label: "BLUE TEAM", list: blueEcon, color: "text-sky-400" },
                      { label: "RED TEAM", list: redEcon, color: "text-[#ff4655]" },
                    ].map((grp) => (
                      <div key={grp.label} className="rounded-xl bg-[#090a0f] border border-white/[0.05] p-3 space-y-1.5">
                        <div className={`text-[10px] font-black uppercase tracking-wider ${grp.color}`}>
                          {grp.label}
                        </div>
                        {grp.list.map((ec) => {
                          const pl = playerByPuuid.get(ec.puuid);
                          const plAg = pl?.agentId ? resolvedAgents[pl.agentId] : undefined;
                          const wpn = weaponsMap[ec.weaponId.toLowerCase()];
                          return (
                            <div
                              key={ec.puuid}
                              className="flex items-center justify-between text-xs py-1.5 border-b border-white/[0.03] last:border-0"
                            >
                              <div className="flex items-center gap-2 w-44 min-w-0">
                                {plAg?.iconUrl && (
                                  <img src={plAg.iconUrl} alt="" className="w-5 h-5 rounded object-cover shrink-0" />
                                )}
                                <span className="font-bold text-white truncate">{pl?.riotId || "Player"}</span>
                              </div>
                              <div className="flex items-center gap-1.5 text-gray-300">
                                {wpn?.iconUrl && (
                                  <img src={wpn.iconUrl} alt="" className="h-3.5 object-contain opacity-80" />
                                )}
                                <span className="text-[11px]">{wpn?.name || "Classic"}</span>
                              </div>
                              <div className="font-mono text-[11px] flex items-center gap-3">
                                <span className="text-gray-300">${ec.loadoutValue.toLocaleString()}</span>
                                <span className="text-emerald-400 w-12 text-right">${ec.remaining.toLocaleString()}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-4">
      <PageHero
        badge="TRACK"
        title="Match history."
        subtitle="Every match has something to tell you."
        rightSlot={
          <>
            {accounts.length > 0 && (
              <select
                value={selectedAccount?.id ?? ""}
                onChange={(e) => setSelectedId(e.target.value)}
                className="bg-[#090a0f] border border-white/10 rounded-lg px-3 py-2 text-xs font-semibold text-gray-200 focus:outline-none focus:border-[#ff4655]/50"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.riotId || acc.displayName}
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={() => loadMatches(selectedAccount)}
              disabled={loading || !selectedAccount}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-white transition-all disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Refresh
            </button>
          </>
        }
      />

      {/* Search + Mode Filter Bar like ValoCoach */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search map, agent, result..."
            className="w-full bg-[#0d0e14] border border-white/[0.07] rounded-xl pl-10 pr-4 py-2 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-[#ff4655]/50"
          />
        </div>
        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          className="bg-[#0d0e14] border border-white/[0.07] rounded-xl px-3 py-2 text-xs font-semibold text-gray-200 focus:outline-none"
        >
          <option value="ALL">All Modes</option>
          <option value="RANKED">Competitive</option>
          <option value="UNRANKED">Other Modes</option>
        </select>
        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as any)}
          className="bg-[#0d0e14] border border-white/[0.07] rounded-xl px-3 py-2 text-xs font-semibold text-gray-200 focus:outline-none"
        >
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="best">Best performance</option>
          <option value="worst">Worst performance</option>
        </select>
      </div>

      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-gray-400">
          <div className="flex items-center gap-3">
            <span className="font-bold text-white">{filtered.length} MATCHES</span>
            <span>
              <span className="text-emerald-400 font-bold">{viewWins}W</span>{" "}
              <span className="text-[#ff4655] font-bold">{filtered.length - viewWins}L</span>
            </span>
            <span>Avg K/D: <strong className="text-white font-mono">{viewKd}</strong></span>
          </div>
          <div>
            Win Rate: <strong className="text-emerald-400 font-mono">{viewWinPct}%</strong>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && matches.length === 0 ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-[#ff4655] animate-spin" />
          <span className="text-xs text-gray-400">Loading recent matches...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-10 text-center">
          <History className="w-9 h-9 text-gray-600 mx-auto mb-3" />
          <h2 className="text-sm font-bold text-white">No Recent Matches Found</h2>
          <p className="text-xs text-gray-400 mt-1">
            Play a match or select another saved account to inspect its match history.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((m) => {
            const agent = m.agentId ? resolvedAgents[m.agentId] : undefined;
            const mapName = resolvedMaps[m.mapId] || m.mapId;
            const dateStr = m.startTimeMs
              ? new Date(m.startTimeMs).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : "";
            const isExpanded = expandedMatchId === m.matchId;
            const kd = m.deaths > 0 ? (m.kills / m.deaths).toFixed(2) : m.kills.toFixed(2);

            const mapAsset = resolvedMapAssets[m.mapId];
            const splashUrl = mapAsset?.splashUrl || mapAsset?.listViewUrl;

            return (
              <div
                key={m.matchId}
                className="rounded-xl bg-[#0d0e14] border border-white/[0.07] hover:border-white/[0.18] transition-all duration-300 overflow-hidden"
              >
                <div className="relative p-4 flex flex-wrap items-center justify-between gap-4 overflow-hidden">
                  {splashUrl && (
                    <div
                      className="absolute inset-y-0 left-0 w-2/3 pointer-events-none opacity-25 bg-cover bg-center transition-transform duration-500"
                      style={{
                        backgroundImage: `url(${splashUrl})`,
                        maskImage: "linear-gradient(to right, black 20%, transparent 95%)",
                        WebkitMaskImage: "linear-gradient(to right, black 20%, transparent 95%)",
                      }}
                    />
                  )}
                  <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                    {agent?.iconUrl ? (
                      <img
                        src={agent.iconUrl}
                        alt={agent.name}
                        className="w-11 h-11 rounded-xl object-cover border border-white/10 bg-black/40"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center">
                        <Trophy className="w-4 h-4 text-gray-500" />
                      </div>
                    )}

                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ${
                            m.won
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-[#ff4655]/15 text-[#ff4655]"
                          }`}
                        >
                          {m.won ? "VICTORY" : "DEFEAT"}
                        </span>
                        <span className="text-[11px] font-semibold text-gray-300">
                          {m.queue || (m.isRanked ? "Competitive" : "Unrated")}
                        </span>
                        {dateStr && (
                          <span className="text-[11px] text-gray-500">{dateStr}</span>
                        )}
                      </div>
                      <div className="text-base font-black text-white mt-0.5">{mapName}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    <div className="text-center">
                      <div className="text-base font-black text-white font-mono">
                        {m.teamScore}-{m.enemyScore}
                      </div>
                      <div className="text-[10px] text-gray-500 uppercase">Score</div>
                    </div>

                    <div className="text-center">
                      <div className="text-sm font-bold text-gray-200 font-mono">
                        {m.kills} / {m.deaths} / {m.assists}
                      </div>
                      <div className="text-[10px] text-gray-500 uppercase">K/D/A</div>
                    </div>

                    <div
                      className={`min-w-[54px] text-right font-black text-xs ${
                        m.won ? "text-emerald-400" : "text-[#ff4655]"
                      }`}
                    >
                      {m.isRanked
                        ? `${m.rrChange >= 0 ? "+" : ""}${m.rrChange}`
                        : m.won
                        ? "WIN"
                        : "LOSS"}
                    </div>
                  </div>
                </div>

                <button
                  onClick={async () => {
                    const next = isExpanded ? null : m.matchId;
                    setExpandedMatchId(next);
                    if (next && !matchDetails[next] && selectedAccount?.profileId) {
                      setDetailsLoadingId(next);
                      try {
                        const det = await invoke<MatchDetailsData>("fetch_match_details", {
                          profileId: selectedAccount.profileId,
                          matchId: next,
                          fallbackRegion: selectedAccount.region ?? null,
                        });
                        setMatchDetails((prev) => ({ ...prev, [next]: det }));
                        const aIds = Array.from(
                          new Set(det.players.map((p) => p.agentId).filter(Boolean))
                        );
                        const entries = await Promise.all(
                          aIds.map(async (id) => [id, await resolveAgent(id)] as const)
                        );
                        setResolvedAgents((prev) => ({
                          ...prev,
                          ...Object.fromEntries(entries),
                        }));
                      } catch {}
                      setDetailsLoadingId(null);
                    }
                  }}
                  className="w-full py-1.5 border-t border-white/[0.04] bg-[#0a0b10] hover:bg-white/[0.03] flex items-center justify-center gap-1.5 text-[11px] font-semibold text-gray-400 hover:text-white transition-colors"
                >
                  {isExpanded ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" /> Hide details
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" /> View teams
                    </>
                  )}
                </button>

                {isExpanded && (
                  <div className="border-t border-white/[0.06] bg-[#090a0f] p-4 space-y-3">
                    {detailsLoadingId === m.matchId ? (
                      <div className="py-4 flex justify-center">
                        <Loader2 className="w-5 h-5 text-[#ff4655] animate-spin" />
                      </div>
                    ) : matchDetails[m.matchId]?.players.length ? (
                      <div className="space-y-3">
                        {(() => {
                          const det = matchDetails[m.matchId];
                          const me = det.players.find(
                            (p) => selectedAccount?.puuid && p.puuid === selectedAccount.puuid
                          );
                          return (
                            <div className="rounded-xl bg-[#0d0e14] border border-white/[0.06] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-5 text-xs">
                                <span className="text-[10px] font-black uppercase tracking-wider text-gray-500">
                                  YOUR PERFORMANCE
                                </span>
                                <div>
                                  <div className="font-mono font-bold text-white">
                                    {m.kills}/{m.deaths}/{m.assists}
                                  </div>
                                  <div className="text-[9px] text-gray-500">K/D/A</div>
                                </div>
                                <div>
                                  <div className="font-mono font-bold text-emerald-400">{kd}</div>
                                  <div className="text-[9px] text-gray-500">K/D</div>
                                </div>
                                {me && (
                                  <>
                                    <div>
                                      <div className="font-mono font-bold text-white">{me.acs}</div>
                                      <div className="text-[9px] text-gray-500">ACS</div>
                                    </div>
                                    <div>
                                      <div className="font-mono font-bold text-white">{me.hsPct}%</div>
                                      <div className="text-[9px] text-gray-500">HS%</div>
                                    </div>
                                    <div>
                                      <div className="font-mono font-bold text-white">{me.adr.toFixed(1)}</div>
                                      <div className="text-[9px] text-gray-500">ADR</div>
                                    </div>
                                    <div>
                                      <div className="font-mono font-bold text-white">{me.roundsPlayed}</div>
                                      <div className="text-[9px] text-gray-500">ROUNDS</div>
                                    </div>
                                    <div>
                                      <div className="font-mono font-bold text-white">
                                        {(me.totalDamage / 1000).toFixed(1)}k
                                      </div>
                                      <div className="text-[9px] text-gray-500">DAMAGE</div>
                                    </div>
                                  </>
                                )}
                              </div>
                              <button
                                onClick={() => {
                                  setAdvTab("overview");
                                  setSelectedRoundNum(1);
                                  setAdvancedMatchId(m.matchId);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#1a1116] border border-[#ff4655]/40 hover:border-[#ff4655] text-[11px] font-bold text-white transition-colors"
                              >
                                Advanced details
                              </button>
                            </div>
                          );
                        })()}
                        <div className="flex items-center justify-center gap-3 text-xs py-1">
                          <span className="text-[10px] font-bold uppercase text-sky-400">Ally</span>
                          <span className="text-sm font-black font-mono text-white">{m.teamScore}</span>
                          <span className="text-gray-600 font-black">×</span>
                          <span className="text-sm font-black font-mono text-white">{m.enemyScore}</span>
                          <span className="text-[10px] font-bold uppercase text-[#ff4655]">Enemy</span>
                        </div>
                        {(() => {
                          const partyMap = buildPartyColorMap(matchDetails[m.matchId].players);
                          const matchMvpPuuid = matchDetails[m.matchId].players.reduce(
                            (best, p) => (p.acs > best.acs ? p : best),
                            matchDetails[m.matchId].players[0]
                          )?.puuid;

                          const myTeamKey =
                            matchDetails[m.matchId].players.find(
                              (p) => selectedAccount?.puuid && p.puuid === selectedAccount.puuid
                            )?.teamId ?? "Blue";
                          const orderedTeams: readonly ("Blue" | "Red")[] =
                            myTeamKey === "Red" ? ["Red", "Blue"] : ["Blue", "Red"];
                          return (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                              {orderedTeams.map((teamKey) => {
                                const isAllyTeam = teamKey === myTeamKey;
                                const teamPlayers = matchDetails[m.matchId].players.filter(
                                  (p) => p.teamId === teamKey
                                );
                                return (
                                  <div
                                    key={teamKey}
                                    className="rounded-xl bg-[#0d0e14] border border-white/[0.06] p-3.5 space-y-2"
                                  >
                                    <div className="flex items-center justify-between px-1">
                                      <span
                                        className={`text-[11px] font-black uppercase tracking-wider ${
                                          isAllyTeam ? "text-sky-400" : "text-[#ff4655]"
                                        }`}
                                      >
                                        {isAllyTeam ? "Ally Team" : "Enemy Team"}
                                      </span>
                                      <span className="text-[10px] text-gray-500">{teamPlayers.length} players</span>
                                    </div>
                                    {teamPlayers.map((p) => {
                                      const pAg = resolvedAgents[p.agentId];
                                      const pTier = getTierIconUrl(p.rankTier);
                                      const party = p.partyId ? partyMap.get(p.partyId) : undefined;
                                      const isMe =
                                        selectedAccount?.puuid && p.puuid === selectedAccount.puuid;
                                      const isMvp = p.puuid === matchMvpPuuid;
                                      const pKd =
                                        p.deaths > 0
                                          ? (p.kills / p.deaths).toFixed(2)
                                          : p.kills.toFixed(2);
                                      return (
                                        <button
                                          key={p.puuid}
                                          onClick={() => openScoutPlayer(p.puuid, p.riotId, p.agentId)}
                                          className={`w-full text-left flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition-all ${
                                            isMe
                                              ? "bg-[#ff4655]/10 border border-[#ff4655]/30 hover:bg-[#ff4655]/15"
                                              : "bg-[#090a0f] hover:bg-white/[0.05] border border-white/[0.03]"
                                          }`}
                                        >
                                          <div className="flex items-center gap-2.5 min-w-0 flex-1 pr-2">
                                            {party && (
                                              <span
                                                title={`Party of ${party.size}`}
                                                className="w-2 h-2 rounded-full shrink-0"
                                                style={{ backgroundColor: party.color }}
                                              />
                                            )}
                                            {pAg?.iconUrl && (
                                              <img
                                                src={pAg.iconUrl}
                                                alt=""
                                                className="w-8 h-8 rounded-lg object-cover shrink-0"
                                              />
                                            )}
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1.5">
                                                <span className="text-[13px] font-bold text-white truncate">
                                                  {p.riotId || "Player"}
                                                </span>
                                                {p.riotId && (
                                                  <span
                                                    role="button"
                                                    tabIndex={0}
                                                    title="Copy Riot ID"
                                                    onClick={(e) => copyTag(p.riotId, e)}
                                                    className="p-0.5 rounded hover:bg-white/10 text-gray-500 hover:text-white transition-colors shrink-0"
                                                  >
                                                    {copiedTag === p.riotId ? (
                                                      <Check className="w-3 h-3 text-emerald-400" />
                                                    ) : (
                                                      <Copy className="w-3 h-3" />
                                                    )}
                                                  </span>
                                                )}
                                                {isMvp && (
                                                  <span className="text-[9px] font-black text-amber-300 shrink-0">
                                                    ★
                                                  </span>
                                                )}
                                                {isMe && (
                                                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-[#ff4655] text-white shrink-0">
                                                    YOU
                                                  </span>
                                                )}
                                              </div>
                                              <div className="text-[10px] text-gray-500">
                                                {pAg?.name || "Agent"}
                                                {party ? ` • Party (${party.size})` : ""}
                                              </div>
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-3.5 font-mono flex-shrink-0">
                                            <img src={pTier} alt="" className="w-5 h-5 object-contain" />
                                            <div className="text-right">
                                              <div className="text-[13px] font-bold text-white">
                                                {p.kills}/{p.deaths}/{p.assists}
                                              </div>
                                              <div
                                                className={`text-[10px] font-bold ${
                                                  Number(pKd) >= 1 ? "text-emerald-400" : "text-[#ff4655]"
                                                }`}
                                              >
                                                {pKd} K/D
                                              </div>
                                            </div>
                                            <div className="text-right w-9">
                                              <div className="text-[13px] font-black text-amber-300">{p.acs}</div>
                                              <div className="text-[9px] text-gray-500">ACS</div>
                                            </div>
                                            <div className="text-right w-10">
                                              <div className="text-[13px] font-bold text-gray-200">
                                                {p.adr.toFixed(1)}
                                              </div>
                                              <div className="text-[9px] text-gray-500">ADR</div>
                                            </div>
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <div className="text-[10px] uppercase text-gray-500 font-bold">
                            Agent Played
                          </div>
                          <div className="text-white font-bold mt-0.5">
                            {agent?.name ?? "Unknown"}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-gray-500 font-bold">
                            K/D Ratio
                          </div>
                          <div className="text-white font-bold font-mono mt-0.5">{kd}</div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Infinite Scroll Sentinel */}
          <div ref={sentinelRef} className="py-4 flex items-center justify-center">
            {loadingMore ? (
              <div className="flex items-center gap-2 text-xs text-gray-400">
                <Loader2 className="w-4 h-4 text-[#ff4655] animate-spin" />
                Loading older matches...
              </div>
            ) : hasMore ? (
              <button
                onClick={() => loadMatches(selectedAccount, true)}
                className="px-4 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-gray-300"
              >
                Load more matches
              </button>
            ) : (
              <span className="text-[11px] text-gray-500">All loaded matches shown</span>
            )}
          </div>
        </div>
      )}

      {/* Player Profile Slide-over Drawer */}
      {scoutPlayer && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
          onClick={() => setScoutPlayer(null)}
        >
          <div
            className="w-full max-w-md h-full bg-[#0d0e14] border-l border-white/10 p-5 space-y-4 shadow-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
              <div className="flex items-center gap-3 min-w-0">
                {scoutPlayer.agentId && resolvedAgents[scoutPlayer.agentId]?.iconUrl && (
                  <img
                    src={resolvedAgents[scoutPlayer.agentId]?.iconUrl || undefined}
                    alt=""
                    className="w-11 h-11 rounded-xl object-cover border border-white/10 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <div className="text-base font-black text-white truncate">{scoutPlayer.riotId}</div>
                    <button
                      onClick={() => copyTag(scoutPlayer.riotId)}
                      title="Copy Riot ID"
                      className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-white transition-colors shrink-0"
                    >
                      {copiedTag === scoutPlayer.riotId ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff4655]">
                    Player Profile
                  </div>
                </div>
              </div>
              <button
                onClick={() => setScoutPlayer(null)}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {scoutLoading ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin text-[#ff4655]" />
                Loading profile...
              </div>
            ) : scoutMatches.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-400">
                Match history is unavailable for this player.
              </div>
            ) : (
              (() => {
                const wins = scoutMatches.filter((m) => m.won).length;
                const wr = Math.round((wins / scoutMatches.length) * 100);
                const k = scoutMatches.reduce((s, m) => s + m.kills, 0);
                const d = scoutMatches.reduce((s, m) => s + m.deaths, 0);
                const a = scoutMatches.reduce((s, m) => s + m.assists, 0);
                const kd = d > 0 ? (k / d).toFixed(2) : k.toFixed(2);
                const avgKills = (k / scoutMatches.length).toFixed(1);

                const agentMap = new Map<string, { id: string; games: number; wins: number; k: number; d: number }>();
                for (const sm of scoutMatches) {
                  if (!sm.agentId) continue;
                  const cur = agentMap.get(sm.agentId) || { id: sm.agentId, games: 0, wins: 0, k: 0, d: 0 };
                  cur.games += 1;
                  if (sm.won) cur.wins += 1;
                  cur.k += sm.kills;
                  cur.d += sm.deaths;
                  agentMap.set(sm.agentId, cur);
                }
                const topAgents = Array.from(agentMap.values()).sort((x, y) => y.games - x.games);

                return (
                  <div className="space-y-4">
                    {/* Current Rank & Career Peak */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center gap-2.5">
                        <img
                          src={getTierIconUrl(scoutRankProfile?.currentTier ?? 0)}
                          alt=""
                          className="w-8 h-8 object-contain shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                            Current Rank
                          </div>
                          <div className="text-sm font-black text-white truncate">
                            {scoutRankProfile?.currentTierName || "Unranked"}
                          </div>
                          <div className="text-[10px] text-gray-400">
                            {scoutRankProfile && scoutRankProfile.currentTier > 0
                              ? `${scoutRankProfile.currentRr} RR`
                              : "Unranked / Placement"}
                          </div>
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#090a0f] border border-amber-400/20 flex items-center gap-2.5">
                        <img
                          src={getTierIconUrl(scoutRankProfile?.peakTier ?? 0)}
                          alt=""
                          className="w-8 h-8 object-contain shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                            Career Peak
                          </div>
                          <div className="text-sm font-black text-amber-300 truncate">
                            {scoutRankProfile?.peakTierName || "Unranked"}
                          </div>
                          <div className="text-[10px] text-gray-400 truncate">
                            {scoutRankProfile && scoutRankProfile.peakTier > 0
                              ? `${scoutRankProfile.peakRr} RR • ${scoutRankProfile.peakSeasonName}`
                              : "No ranked peak"}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Recent performance */}
                    <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">Recent performance</span>
                        <span className="text-[10px] text-gray-500">{scoutMatches.length} matches</span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-white">{wr}% win rate</span>
                          <span className="text-gray-400 font-mono">
                            {wins}W • {scoutMatches.length - wins}L
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                          <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${wr}%` }} />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2.5 pt-1">
                        {[
                          { label: "KDA Ratio", value: kd },
                          { label: "Avg Kills", value: avgKills },
                          { label: "Win %", value: `${wr}%` },
                          { label: "Total Kills", value: String(k) },
                          { label: "Assists", value: String(a) },
                          { label: "Deaths", value: String(d) },
                        ].map((st) => (
                          <div key={st.label}>
                            <div className="text-sm font-black font-mono text-white">{st.value}</div>
                            <div className="text-[10px] text-gray-500">{st.label}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Tabs: Rank history | Top agents */}
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2 border-b border-white/[0.06] pb-2">
                        <button
                          onClick={() => setScoutTab("rank")}
                          className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                            scoutTab === "rank"
                              ? "bg-[#1a1116] text-white border border-[#ff4655]/50"
                              : "text-gray-400 hover:text-white"
                          }`}
                        >
                          Rank history ({scoutRankProfile?.seasons.length ?? 0})
                        </button>
                        <button
                          onClick={() => setScoutTab("agents")}
                          className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                            scoutTab === "agents"
                              ? "bg-[#1a1116] text-white border border-[#ff4655]/50"
                              : "text-gray-400 hover:text-white"
                          }`}
                        >
                          Top agents ({topAgents.length})
                        </button>
                      </div>

                      {scoutTab === "rank" ? (
                        scoutRankProfile && scoutRankProfile.seasons.length > 0 ? (
                          <div className="grid grid-cols-2 gap-2">
                            {scoutRankProfile.seasons.map((s) => (
                              <div
                                key={s.seasonId}
                                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                                  s.isPeak
                                    ? "bg-amber-500/[0.06] border-amber-400/40"
                                    : "bg-[#090a0f] border-white/[0.06]"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <img
                                    src={getTierIconUrl(s.rankTier)}
                                    alt={s.tierName}
                                    className="w-6 h-6 object-contain shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1">
                                      <span className="text-xs font-bold text-white truncate">
                                        {s.tierName}
                                      </span>
                                      {s.isPeak && (
                                        <span className="text-[8px] font-black uppercase px-1 py-0.2 rounded bg-amber-400/20 text-amber-300">
                                          PEAK
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[9px] text-gray-500 truncate">{s.seasonName}</div>
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-[11px] font-mono font-bold text-amber-300">
                                    {s.rr} RR
                                  </div>
                                  <div className="text-[9px] text-gray-500 font-mono">
                                    {s.wins}W / {s.games} games
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] text-[11px] text-gray-500">
                            No competitive rank history recorded.
                          </div>
                        )
                      ) : (
                        <div className="space-y-1.5">
                          {topAgents.map((agItem) => {
                            const agInfo = resolvedAgents[agItem.id];
                            const agWr = Math.round((agItem.wins / agItem.games) * 100);
                            const agKd = agItem.d > 0 ? (agItem.k / agItem.d).toFixed(2) : agItem.k.toFixed(2);
                            return (
                              <div
                                key={agItem.id}
                                className="p-2 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-between text-xs"
                              >
                                <div className="flex items-center gap-2">
                                  {agInfo?.iconUrl && (
                                    <img src={agInfo.iconUrl} alt="" className="w-7 h-7 rounded object-cover" />
                                  )}
                                  <div>
                                    <div className="font-bold text-white">{agInfo?.name || "Agent"}</div>
                                    <div className="text-[10px] text-gray-500">{agItem.games} games</div>
                                  </div>
                                </div>
                                <div className="text-right font-mono">
                                  <div className="font-bold text-emerald-400">{agWr}% WR</div>
                                  <div className="text-[10px] text-gray-400">{agKd} K/D</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Recent Matches */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">Recent Matches</span>
                        <span className="text-[10px] font-mono text-gray-500">
                          {Math.min(scoutVisibleCount, scoutMatches.length)}/{scoutMatches.length}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {scoutMatches.slice(0, scoutVisibleCount).map((sm) => {
                          const ag = sm.agentId ? resolvedAgents[sm.agentId] : undefined;
                          const mName = resolvedMaps[sm.mapId] || sm.mapId;
                          const mSplash = resolvedMapAssets[sm.mapId]?.splashUrl;
                          return (
                            <div
                              key={sm.matchId}
                              className="relative overflow-hidden p-2.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-between text-xs"
                            >
                              {mSplash && (
                                <div
                                  className="absolute inset-0 opacity-20 bg-cover bg-center pointer-events-none"
                                  style={{ backgroundImage: `url(${mSplash})` }}
                                />
                              )}
                              <div className="relative z-10 flex items-center gap-2.5">
                                {ag?.iconUrl && (
                                  <img src={ag.iconUrl} alt={ag.name} className="w-7 h-7 rounded object-cover" />
                                )}
                                <div>
                                  <div className="font-bold text-white">
                                    <span className={sm.won ? "text-emerald-400 mr-1.5" : "text-[#ff4655] mr-1.5"}>
                                      {sm.won ? "VICTORY" : "DEFEAT"}
                                    </span>
                                    {mName}
                                  </div>
                                  <div className="text-[10px] text-gray-400">
                                    {sm.queue} • {sm.teamScore}:{sm.enemyScore}
                                  </div>
                                </div>
                              </div>
                              <span className="relative z-10 font-mono font-bold text-white">
                                {sm.kills}/{sm.deaths}/{sm.assists}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      {scoutVisibleCount < scoutMatches.length && (
                        <button
                          onClick={() => setScoutVisibleCount((c) => c + 5)}
                          className="w-full py-2 rounded-xl bg-[#090a0f] border border-white/[0.08] hover:border-white/20 text-xs font-bold text-gray-300 hover:text-white transition-colors"
                        >
                          Load 5 more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
}
