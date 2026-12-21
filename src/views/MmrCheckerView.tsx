import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  BarChart3,
  Lightbulb,
  Loader2,
  RefreshCw,
  Swords,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type {
  Account,
  MatchDetailsData,
  MatchHistoryEntry,
  RankTier,
} from "../types/account";
import {
  resolveAgent,
  resolveMapAsset,
  type ResolvedAgent,
  type ResolvedMapAsset,
} from "../utils/matchHelpers";
import { getRankColor, getRankIconUrl, getRankLabel } from "../utils/rankHelpers";

interface MmrCheckerViewProps {
  accounts: Account[];
  activeAccount: Account | null;
}

const TIER_ORDER: RankTier[] = [
  "Iron",
  "Bronze",
  "Silver",
  "Gold",
  "Platinum",
  "Diamond",
  "Ascendant",
  "Immortal",
  "Radiant",
];

function tierId(tier: RankTier, division: number): number {
  const base: Record<RankTier, number> = {
    Unranked: 0,
    Iron: 3,
    Bronze: 6,
    Silver: 9,
    Gold: 12,
    Platinum: 15,
    Diamond: 18,
    Ascendant: 21,
    Immortal: 24,
    Radiant: 27,
  };
  if (tier === "Unranked" || tier === "Radiant") return base[tier];
  return base[tier] + Math.max(0, Math.min(2, (division || 1) - 1));
}

function nextRankLabel(tier: RankTier, division: number): string {
  if (tier === "Radiant") return "Radiant";
  if (tier === "Immortal") return "Radiant";
  if (tier === "Unranked") return "Iron 1";
  if (division >= 3) {
    const next = TIER_ORDER[TIER_ORDER.indexOf(tier) + 1] ?? tier;
    return getRankLabel(next, 1);
  }
  return getRankLabel(tier, division + 1);
}

function isDraw(m: MatchHistoryEntry): boolean {
  return m.teamScore > 0 && m.teamScore === m.enemyScore;
}

function fmtDate(ms: number): string {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function signed(n: number): string {
  return `${n > 0 ? "+" : ""}${Math.round(n)}`;
}


// Module-level cache so revisiting MMR Checker (or switching accounts back
// and forth) is instant instead of refetching history + 10 match details.
type MmrCacheEntry = {
  matches: MatchHistoryEntry[];
  details: Record<string, MatchDetailsData>;
  agents: Record<string, ResolvedAgent>;
  maps: Record<string, ResolvedMapAsset>;
  fetchedAt: number;
};
const mmrCacheStore: Record<string, MmrCacheEntry> = {};
const MMR_CACHE_TTL_MS = 10 * 60 * 1000;

export function MmrCheckerView({ accounts, activeAccount }: MmrCheckerViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    activeAccount?.id || accounts[0]?.id || ""
  );
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [details, setDetails] = useState<Record<string, MatchDetailsData>>({});
  const [agents, setAgents] = useState<Record<string, ResolvedAgent>>({});
  const [maps, setMaps] = useState<Record<string, ResolvedMapAsset>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedAccount =
    accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0] || null;

  const load = useCallback(
    async (acc: Account | null, forceRefresh = false) => {
      if (!acc) return;
      const cached = mmrCacheStore[acc.id];
      if (!forceRefresh && cached && Date.now() - cached.fetchedAt < MMR_CACHE_TTL_MS) {
        setMatches(cached.matches);
        setDetails(cached.details);
        setAgents(cached.agents);
        setMaps(cached.maps);
        setError(null);
        setLoading(false);
        return;
      }
      if (!acc.profileId) {
        setError("No saved session for this account. Sign in again to check MMR.");
        setMatches([]);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const history = await invoke<MatchHistoryEntry[]>("fetch_match_history", {
          profileId: acc.profileId,
          fallbackRegion: acc.region ?? null,
          startIndex: 0,
          count: 25,
        });
        const ranked = history.filter((m) => m.isRanked).slice(0, 10);
        setMatches(ranked);

        const agentIds = Array.from(
          new Set(ranked.map((m) => m.agentId).filter((id): id is string => Boolean(id)))
        );
        const mapIds = Array.from(new Set(ranked.map((m) => m.mapId).filter(Boolean)));
        const [agentEntries, mapEntries, detailResults] = await Promise.all([
          Promise.all(agentIds.map(async (id) => [id, await resolveAgent(id)] as const)),
          Promise.all(mapIds.map(async (id) => [id, await resolveMapAsset(id)] as const)),
          Promise.allSettled(
            ranked.map((m) =>
              invoke<MatchDetailsData>("fetch_match_details", {
                profileId: acc.profileId,
                matchId: m.matchId,
                fallbackRegion: acc.region ?? null,
              })
            )
          ),
        ]);
        const nextAgents = Object.fromEntries(agentEntries);
        const nextMaps = Object.fromEntries(mapEntries);
        setAgents(nextAgents);
        setMaps(nextMaps);
        const detailMap: Record<string, MatchDetailsData> = {};
        detailResults.forEach((r, i) => {
          if (r.status === "fulfilled") detailMap[ranked[i].matchId] = r.value;
        });
        setDetails(detailMap);
        mmrCacheStore[acc.id] = {
          matches: ranked,
          details: detailMap,
          agents: nextAgents,
          maps: nextMaps,
          fetchedAt: Date.now(),
        };
      } catch (err) {
        setError(String(err));
        setMatches([]);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (selectedAccount) load(selectedAccount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccount?.id]);

  const stats = useMemo(() => {
    const wins = matches.filter((m) => m.won && !isDraw(m)).length;
    const draws = matches.filter(isDraw).length;
    const losses = matches.length - wins - draws;
    const gains = matches.filter((m) => m.rrChange > 0).map((m) => m.rrChange);
    const lossRr = matches.filter((m) => m.rrChange < 0).map((m) => m.rrChange);
    const avgGain = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : 0;
    const avgLoss = lossRr.length ? lossRr.reduce((a, b) => a + b, 0) / lossRr.length : 0;
    const netRr = matches.reduce((a, m) => a + m.rrChange, 0);
    const netPerMatch = matches.length ? netRr / matches.length : 0;

    let streak = 0;
    for (const m of matches) {
      if (m.won && !isDraw(m)) streak += 1;
      else break;
    }

    const byMap = new Map<string, { name: string; w: number; l: number; d: number }>();
    for (const m of matches) {
      const name = maps[m.mapId]?.name ?? "Unknown";
      const e = byMap.get(name) ?? { name, w: 0, l: 0, d: 0 };
      if (isDraw(m)) e.d += 1;
      else if (m.won) e.w += 1;
      else e.l += 1;
      byMap.set(name, e);
    }
    const mapRows = [...byMap.values()]
      .filter((e) => e.name !== "Unknown")
      .map((e) => ({
      ...e,
      games: e.w + e.l + e.d,
      winRate: e.w + e.l > 0 ? e.w / (e.w + e.l) : 0,
    }));
    const bestMap = [...mapRows].sort(
      (a, b) => b.winRate - a.winRate || b.games - a.games
    )[0];
    const toughestMap = [...mapRows].sort(
      (a, b) => a.winRate - b.winRate || b.games - a.games
    )[0];

    const byAgent = new Map<
      string,
      { agentId: string; w: number; l: number; d: number; rr: number }
    >();
    for (const m of matches) {
      if (!m.agentId) continue;
      const e = byAgent.get(m.agentId) ?? { agentId: m.agentId, w: 0, l: 0, d: 0, rr: 0 };
      if (isDraw(m)) e.d += 1;
      else if (m.won) e.w += 1;
      else e.l += 1;
      e.rr += m.rrChange;
      byAgent.set(m.agentId, e);
    }
    const agentRows = [...byAgent.values()]
      .map((e) => ({
        ...e,
        games: e.w + e.l + e.d,
        winRate: e.w + e.l > 0 ? e.w / (e.w + e.l) : 0,
      }))
      .sort((a, b) => b.winRate - a.winRate || b.games - a.games);

    // Performance vs lobby, from per-match details.
    let perf: {
      acs: number;
      lobbyAcs: number;
      kd: number;
      hsPct: number;
      adr: number;
      avgPlace: number;
      top3: number;
      games: number;
    } | null = null;
    const selfPuuid = selectedAccount?.puuid;
    const selfRiotId = selectedAccount?.riotId?.toLowerCase();
    const perMatch: { acs: number; lobbyAcs: number; hs: number; adr: number; place: number }[] =
      [];
    let totalKills = 0;
    let totalDeaths = 0;
    for (const m of matches) {
      const d = details[m.matchId];
      if (!d?.players?.length) continue;
      const self =
        d.players.find((p) => selfPuuid && p.puuid === selfPuuid) ??
        d.players.find((p) => selfRiotId && p.riotId?.toLowerCase() === selfRiotId) ??
        // Alt accounts can carry a stale/missing PUUID; the history entry's
        // agent + K/D uniquely identifies the player in most lobbies.
        d.players.find(
          (p) =>
            m.agentId &&
            p.agentId === m.agentId &&
            p.kills === m.kills &&
            p.deaths === m.deaths &&
            (m.kills > 0 || m.deaths > 0)
        );
      if (!self) continue;
      const lobbyAcs =
        d.players.reduce((a, p) => a + (p.acs || 0), 0) / d.players.length;
      const place =
        [...d.players].sort((a, b) => b.score - a.score).findIndex((p) => p === self) + 1;
      perMatch.push({ acs: self.acs, lobbyAcs, hs: self.hsPct, adr: self.adr, place });
      totalKills += self.kills;
      totalDeaths += self.deaths;
    }
    if (perMatch.length) {
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      perf = {
        acs: mean(perMatch.map((p) => p.acs)),
        lobbyAcs: mean(perMatch.map((p) => p.lobbyAcs)),
        kd: totalDeaths > 0 ? totalKills / totalDeaths : totalKills,
        hsPct: mean(perMatch.map((p) => p.hs)),
        adr: mean(perMatch.map((p) => p.adr)),
        avgPlace: mean(perMatch.map((p) => p.place)),
        top3: perMatch.filter((p) => p.place <= 3).length,
        games: perMatch.length,
      };
    }

    return {
      wins,
      losses,
      draws,
      avgGain,
      avgLoss,
      netRr,
      netPerMatch,
      streak,
      bestMap,
      toughestMap,
      agentRows,
      perf,
      winRate: wins + losses > 0 ? wins / (wins + losses) : 0,
      rrDataCount: matches.filter((m) => m.rrChange !== 0).length,
    };
  }, [matches, maps, details, selectedAccount?.puuid, selectedAccount?.riotId]);

  const rank = selectedAccount?.overview?.rank;
  const tier = rank?.tier ?? "Unranked";
  const division = rank?.division ?? 0;
  const rr = rank?.rr ?? 0;
  const elo = Math.max(0, (tierId(tier, division) - 3) * 100 + rr);
  const [namePart, tagPart] = (selectedAccount?.riotId ?? "").split("#");

  const hasRrData = stats.avgGain > 0 || stats.avgLoss < 0;
  const rrEdge = stats.avgGain - Math.abs(stats.avgLoss);
  const carrying =
    !!stats.perf && stats.perf.lobbyAcs > 0 && stats.perf.acs >= stats.perf.lobbyAcs * 1.12;
  // Scored verdict: a hard threshold bucket put almost every normal account
  // in "matches". Combine RR edge, gain level, win rate, net RR pace and
  // lobby performance into one score, then grade it.
  const perfEdge =
    stats.perf && stats.perf.lobbyAcs > 0
      ? Math.max(-6, Math.min(6, (stats.perf.acs / stats.perf.lobbyAcs - 1) * 20))
      : 0;
  const mmrScore =
    rrEdge +
    (stats.avgGain - 20) * 0.5 +
    (stats.winRate - 0.5) * 10 +
    stats.netPerMatch * 0.3 +
    perfEdge;
  const verdict:
    | "much-higher"
    | "higher"
    | "matches"
    | "lower"
    | "much-lower"
    | "unknown" = !hasRrData
    ? carrying && stats.wins > stats.losses
      ? "higher"
      : "unknown"
    : mmrScore >= 18
      ? "much-higher"
      : mmrScore >= 7
        ? "higher"
        : mmrScore > -7
          ? "matches"
          : mmrScore > -18
            ? "lower"
            : "much-lower";
  const verdictStyle = {
    "much-higher": {
      box: "bg-emerald-500/[0.12] border-emerald-400/40",
      title: "text-emerald-300",
      heading: "Your hidden MMR is well above your rank",
      icon: <TrendingUp className="w-4 h-4 text-emerald-300" />,
    },
    higher: {
      box: "bg-emerald-500/[0.08] border-emerald-500/25",
      title: "text-emerald-400",
      heading: "Your hidden MMR looks higher than your rank",
      icon: <TrendingUp className="w-4 h-4 text-emerald-400" />,
    },
    matches: {
      box: "bg-sky-500/[0.08] border-sky-500/25",
      title: "text-sky-400",
      heading: "Your hidden MMR matches your current rank",
      icon: <Activity className="w-4 h-4 text-sky-400" />,
    },
    lower: {
      box: "bg-[#ff4655]/[0.08] border-[#ff4655]/25",
      title: "text-[#ff7885]",
      heading: "Your hidden MMR looks lower than your rank",
      icon: <TrendingDown className="w-4 h-4 text-[#ff7885]" />,
    },
    "much-lower": {
      box: "bg-[#ff4655]/[0.12] border-[#ff4655]/40",
      title: "text-[#ff9aa4]",
      heading: "Your hidden MMR is well below your rank",
      icon: <TrendingDown className="w-4 h-4 text-[#ff9aa4]" />,
    },
    unknown: {
      box: "bg-white/[0.04] border-white/10",
      title: "text-gray-200",
      heading: "Hidden MMR estimate unavailable",
      icon: <Activity className="w-4 h-4 text-gray-400" />,
    },
  }[verdict];

  // Estimated MMR rank + confidence + transparent "why" factors, so the
  // verdict reads as an explanation instead of a label.
  const estElo = Math.max(0, elo + Math.max(-300, Math.min(300, Math.round(mmrScore * 6))));
  const estTierIdx = Math.min(TIER_ORDER.length - 1, Math.floor(estElo / 300));
  const estDivision = Math.floor((estElo % 300) / 100) + 1;
  const estRankLabel =
    tier === "Unranked"
      ? "Unranked"
      : getRankLabel(TIER_ORDER[estTierIdx], estDivision);
  const confidence =
    stats.rrDataCount >= 8 && stats.perf
      ? "High"
      : stats.rrDataCount >= 5
        ? "Medium"
        : "Low";
  const verdictFactors: { label: string; good: boolean }[] = [
    {
      label: `RR edge ${signed(rrEdge)} per game`,
      good: rrEdge >= 0,
    },
    {
      label: `${Math.round(stats.winRate * 100)}% win rate (${stats.wins}W–${stats.losses}L)`,
      good: stats.winRate >= 0.5,
    },
    {
      label: `Net ${signed(stats.netRr)} RR over ${matches.length} matches`,
      good: stats.netRr >= 0,
    },
    ...(stats.perf && stats.perf.lobbyAcs > 0
      ? [
          {
            label: `ACS ${Math.round(stats.perf.acs)} vs lobby ${Math.round(stats.perf.lobbyAcs)}`,
            good: stats.perf.acs >= stats.perf.lobbyAcs,
          },
        ]
      : []),
  ];
  const gaugePct = Math.max(0, Math.min(100, ((mmrScore + 30) / 60) * 100));

  const matchesToRankUp =
    stats.netPerMatch > 0 ? Math.max(1, Math.ceil((100 - rr) / stats.netPerMatch)) : null;

  const perfVerdict = !stats.perf
    ? null
    : stats.perf.acs >= stats.perf.lobbyAcs * 1.15
      ? "You're carrying your lobbies"
      : stats.perf.acs >= stats.perf.lobbyAcs * 1.03
        ? "You're ahead of your lobbies"
        : stats.perf.acs >= stats.perf.lobbyAcs * 0.92
          ? "You're holding your own in your lobbies"
          : "Your lobbies are out-fragging you right now";

  const nextStep =
    verdict === "unknown"
      ? "Riot didn't return RR changes for these matches, so there's no honest estimate yet. Play a ranked game and refresh."
      : verdict === "much-higher" || verdict === "higher"
      ? "Your MMR and your performance both point up. Keep queueing; your rank should catch up soon."
      : verdict === "much-lower" || verdict === "lower"
        ? "RR losses are biting harder than wins pay, and the recent record is dragging MMR down. Focus on consistency and avoid queueing tilted until gains recover."
        : stats.netPerMatch > 0
          ? "Your RR gains and losses are balanced and trending up. A win streak will start pulling your MMR upward."
          : "Gains and losses are roughly balanced, but the recent record is pulling net RR down. A win streak will start pulling your MMR upward.";

  // RR chart geometry (chronological: oldest -> newest)
  const chartMatches = [...matches].reverse();
  const chartMax = Math.max(50, Math.ceil(Math.max(...matches.map((m) => m.rrChange), 0) / 10) * 10);
  const chartMin = Math.min(-10, Math.floor(Math.min(...matches.map((m) => m.rrChange), 0) / 10) * 10);
  const CW = 1200;
  const CH = 210;
  const padL = 36;
  const padR = 8;
  const padT = 16;
  const padB = 26;
  const y = (v: number) =>
    padT + ((chartMax - v) / (chartMax - chartMin)) * (CH - padT - padB);
  const slot = chartMatches.length ? (CW - padL - padR) / chartMatches.length : 0;
  const barW = Math.min(56, slot * 0.55);
  const gridValues: number[] = [];
  for (let v = chartMin; v <= chartMax; v += 10) gridValues.push(v);

  const sectionCard =
    "rounded-2xl border border-white/[0.06] bg-[#0d0e14] p-5";
  const sectionLabel =
    "text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500";

  return (
    <div className="h-full overflow-y-auto">
      <div className="w-full px-6 py-6 space-y-4">
        {/* Header */}
        <div className={sectionCard}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <img
                src={getRankIconUrl(tier, division)}
                alt={getRankLabel(tier, division)}
                className="w-14 h-14 object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="text-lg font-black text-white truncate">
                  {namePart || selectedAccount?.displayName || "Account"}
                  {tagPart && <span className="text-gray-500 font-bold"> #{tagPart}</span>}
                </div>
                <div className="text-xs text-gray-400">
                  <span className="font-bold" style={{ color: getRankColor(tier) }}>
                    {getRankLabel(tier, division)}
                  </span>
                  {"  •  "}ELO {elo}
                  {"  •  "}
                  {rr} RR
                  {matches.length > 0 && (
                    <span className={stats.netRr >= 0 ? "text-emerald-400" : "text-[#ff7885]"}>
                      {"  "}
                      {signed(stats.netRr)} RR
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-gray-500 mt-0.5">
                  Highest Rank:{" "}
                  {rank?.peakTier
                    ? getRankLabel(rank.peakTier, rank.peakDivision ?? 1)
                    : getRankLabel(tier, division)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {accounts.length > 1 && (
                <select
                  value={selectedAccount?.id ?? ""}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="bg-white/[0.05] border border-white/10 rounded-lg text-xs font-semibold text-gray-200 px-2.5 py-2 outline-none"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id} className="bg-[#12131b]">
                      {a.riotId || a.displayName}
                    </option>
                  ))}
                </select>
              )}
              <button
                onClick={() => load(selectedAccount, true)}
                disabled={loading}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#ff4655] hover:bg-[#ff5e6c] text-xs font-bold text-white transition-colors disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Refresh
              </button>
            </div>
          </div>
          <div className="mt-4">
            <div className="flex justify-between text-[11px] text-gray-500 mb-1.5">
              <span>
                Rank Progress to {nextRankLabel(tier, division)}
              </span>
              <span className="text-[#ff7885] font-bold">{rr} RR</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#ff4655] transition-all duration-500"
                style={{ width: `${Math.max(0, Math.min(100, rr))}%` }}
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-[#ff4655]/30 bg-[#ff4655]/[0.07] px-5 py-4 text-sm text-[#ff9aa4]">
            {error}
          </div>
        )}

        {loading && matches.length === 0 ? (
          <div className="space-y-4">
            {[180, 240, 200].map((h) => (
              <div
                key={h}
                className="rounded-2xl border border-white/[0.06] bg-[#0d0e14] animate-pulse"
                style={{ height: h }}
              />
            ))}
          </div>
        ) : matches.length === 0 ? (
          !error && (
            <div className={`${sectionCard} text-center py-14`}>
              <BarChart3 className="w-8 h-8 text-gray-600 mx-auto mb-3" />
              <p className="text-sm font-bold text-gray-300">No ranked matches found</p>
              <p className="text-xs text-gray-500 mt-1">
                Play a competitive match and refresh to see your MMR analysis.
              </p>
            </div>
          )
        ) : (
          <>
            {/* Summary */}
            <div className={sectionCard}>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#ff4655]" />
                <h2 className="text-sm font-black text-white">Match Analysis Summary</h2>
              </div>
              <p className="text-[11px] text-gray-500 mt-0.5 mb-4">
                Based on your last {matches.length} ranked matches
              </p>

              <div className={`rounded-xl border px-4 py-3.5 ${verdictStyle.box}`}>
                <div className="flex items-center gap-2">
                  {verdictStyle.icon}
                  <span className={sectionLabel}>Hidden MMR</span>
                </div>
                <p className={`text-sm font-black mt-1.5 ${verdictStyle.title}`}>
                  {verdictStyle.heading}
                </p>
                <p className="text-[11px] text-gray-400 mt-0.5 font-mono">
                  {signed(stats.avgGain)} RR per win • {signed(stats.avgLoss)} RR per loss •
                  RR data from {stats.rrDataCount} of {matches.length} matches
                </p>
                {verdict !== "unknown" && (
                  <>
                    <div className="relative mt-4 mb-1.5">
                      <div className="h-2 rounded-full bg-gradient-to-r from-[#ff4655] via-sky-500/70 to-emerald-400" />
                      <div
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white border-2 border-black/60 shadow"
                        style={{ left: `${gaugePct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[9px] font-bold uppercase tracking-wider text-gray-500">
                      <span>Well below</span>
                      <span>Matches rank</span>
                      <span>Well above</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-3">
                      <span className="text-[11px] font-bold text-gray-200">
                        Estimated MMR ≈ {estRankLabel}
                      </span>
                      <span className="text-[10px] font-semibold text-gray-500">
                        Confidence: {confidence} • Score {signed(mmrScore)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {verdictFactors.map((f) => (
                        <span
                          key={f.label}
                          className={`text-[10px] font-semibold px-2 py-1 rounded-full border ${
                            f.good
                              ? "text-emerald-300 border-emerald-500/30 bg-emerald-500/[0.07]"
                              : "text-[#ff9aa4] border-[#ff4655]/30 bg-[#ff4655]/[0.07]"
                          }`}
                        >
                          {f.label}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 mt-3">
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-4 py-3.5">
                  <p className={sectionLabel}>Rank Outlook</p>
                  <p className="text-[13px] text-gray-300 mt-1.5 leading-relaxed">
                    {matchesToRankUp ? (
                      <>
                        At this pace (
                        <span className="text-emerald-400 font-bold">
                          {signed(stats.netPerMatch)} RR
                        </span>{" "}
                        per match) you could rank up in about{" "}
                        <span className="text-white font-bold">
                          {matchesToRankUp} {matchesToRankUp === 1 ? "match" : "matches"}
                        </span>
                        .
                      </>
                    ) : (
                      "Net RR is flat or negative right now — a win streak is what moves this."
                    )}
                  </p>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-4 py-3.5">
                  <p className={sectionLabel}>Form</p>
                  <p className="text-sm font-black text-white mt-1.5">
                    {stats.wins}W – {stats.losses}L – {stats.draws}D
                    {stats.streak >= 2 && (
                      <span className="ml-2 text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded-full px-2 py-0.5 align-middle">
                        {stats.streak} wins in a row
                      </span>
                    )}
                  </p>
                  <div className="text-[11px] text-gray-500 mt-1.5 space-y-0.5">
                    {stats.bestMap && (
                      <p>
                        Best map:{" "}
                        <span className="text-gray-300 font-semibold">{stats.bestMap.name}</span>{" "}
                        ({stats.bestMap.w}/{stats.bestMap.games} wins)
                      </p>
                    )}
                    {stats.toughestMap && stats.toughestMap.name !== stats.bestMap?.name && (
                      <p>
                        Toughest map:{" "}
                        <span className="text-gray-300 font-semibold">
                          {stats.toughestMap.name}
                        </span>{" "}
                        ({stats.toughestMap.w}/{stats.toughestMap.games} wins)
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {stats.perf && (
                <>
                  <div className="flex items-center gap-2 mt-5">
                    <Swords className="w-4 h-4 text-[#ff4655]" />
                    <span className={sectionLabel}>Performance vs Lobby</span>
                  </div>
                  <p className="text-sm font-black text-emerald-400 mt-1.5">{perfVerdict}</p>
                  <div className="grid grid-cols-3 xl:grid-cols-6 gap-3 mt-3">
                    {[
                      {
                        label: "ACS",
                        value: `${Math.round(stats.perf.acs)}`,
                        sub: `Lobby avg ${Math.round(stats.perf.lobbyAcs)} • ${
                          stats.perf.lobbyAcs > 0
                            ? signed(((stats.perf.acs - stats.perf.lobbyAcs) / stats.perf.lobbyAcs) * 100)
                            : "0"
                        }%`,
                        subClass:
                          stats.perf.acs >= stats.perf.lobbyAcs
                            ? "text-emerald-400"
                            : "text-[#ff7885]",
                      },
                      { label: "K/D", value: stats.perf.kd.toFixed(2) },
                      { label: "HS%", value: `${stats.perf.hsPct.toFixed(1)}%` },
                      { label: "ADR", value: `${Math.round(stats.perf.adr)}` },
                      {
                        label: "Avg. lobby place",
                        value: `#${stats.perf.avgPlace.toFixed(1)}`,
                      },
                      {
                        label: "Top 3 in lobby",
                        value: `${stats.perf.top3}/${stats.perf.games}`,
                      },
                    ].map((tile) => (
                      <div
                        key={tile.label}
                        className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-4 py-3"
                      >
                        <p className={sectionLabel}>{tile.label}</p>
                        <p className="text-xl font-black text-white mt-1">{tile.value}</p>
                        {tile.sub && (
                          <p className={`text-[10px] font-semibold mt-0.5 ${tile.subClass}`}>
                            {tile.sub}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-4 py-3.5 mt-4">
                <div className="flex items-center gap-2">
                  <Lightbulb className="w-4 h-4 text-amber-300" />
                  <span className={sectionLabel}>What to do next</span>
                </div>
                <p className="text-[13px] text-gray-300 mt-1.5 leading-relaxed">{nextStep}</p>
              </div>
              <p className="text-[10px] text-gray-600 mt-3">
                Riot doesn't publish hidden MMR; this is an estimate based on your RR gains
                and losses.
              </p>
            </div>

            {/* RR chart */}
            <div className={sectionCard}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-white">
                  RR won and lost, last {matches.length} ranked matches
                </h2>
                <div className="flex items-center gap-4 text-[11px] font-semibold">
                  <span className="text-emerald-400">Avg. gain {signed(stats.avgGain)} RR</span>
                  <span className="text-[#ff7885]">Avg. loss {signed(stats.avgLoss)} RR</span>
                </div>
              </div>
              <svg viewBox={`0 0 ${CW} ${CH}`} className="w-full mt-3" role="img">
                {gridValues.map((v) => (
                  <g key={v}>
                    <line
                      x1={padL}
                      x2={CW - padR}
                      y1={y(v)}
                      y2={y(v)}
                      stroke={v === 0 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.06)"}
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 6}
                      y={y(v) + 3}
                      textAnchor="end"
                      fontSize="9"
                      fill="#6b7280"
                    >
                      {v > 0 ? `+${v}` : v}
                    </text>
                  </g>
                ))}
                {stats.avgGain > 0 && (
                  <line
                    x1={padL}
                    x2={CW - padR}
                    y1={y(stats.avgGain)}
                    y2={y(stats.avgGain)}
                    stroke="#34d399"
                    strokeWidth="1"
                    strokeDasharray="5 4"
                    opacity="0.7"
                  />
                )}
                {stats.avgLoss < 0 && (
                  <line
                    x1={padL}
                    x2={CW - padR}
                    y1={y(stats.avgLoss)}
                    y2={y(stats.avgLoss)}
                    stroke="#ff4655"
                    strokeWidth="1"
                    strokeDasharray="5 4"
                    opacity="0.7"
                  />
                )}
                {chartMatches.map((m, i) => {
                  const cx = padL + slot * i + slot / 2;
                  const draw = isDraw(m) || m.rrChange === 0;
                  const top = y(Math.max(m.rrChange, 0));
                  const height = Math.max(3, Math.abs(y(m.rrChange) - y(0)));
                  const color = draw ? "#4b5563" : m.rrChange > 0 ? "#22c55e" : "#ff4655";
                  return (
                    <g key={m.matchId}>
                      <rect
                        x={cx - barW / 2}
                        y={m.rrChange >= 0 ? top : y(0)}
                        width={barW}
                        height={height}
                        rx="3"
                        fill={color}
                      />
                      <text
                        x={cx}
                        y={m.rrChange >= 0 ? top - 5 : y(m.rrChange) + 12}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="700"
                        fill={color}
                      >
                        {signed(m.rrChange)}
                      </text>
                      <text
                        x={cx}
                        y={CH - 8}
                        textAnchor="middle"
                        fontSize="9"
                        fill="#6b7280"
                      >
                        {maps[m.mapId]?.name ?? ""}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Match cards */}
            <div className={sectionCard}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-white">
                  Last {matches.length} Ranked Matches Analysis
                </h2>
                <span className="text-[11px] text-gray-500">
                  Recent matches:{" "}
                  <span className="text-emerald-400 font-bold">
                    ({Math.round(stats.winRate * 100)}% win rate)
                  </span>
                </span>
              </div>
              <div className="grid grid-cols-5 min-[1500px]:grid-cols-10 gap-2.5 mt-4">
                {matches.map((m) => {
                  const draw = isDraw(m);
                  const agent = m.agentId ? agents[m.agentId] : undefined;
                  const map = maps[m.mapId];
                  return (
                    <div
                      key={m.matchId}
                      className={`group relative rounded-xl border overflow-hidden ${
                        draw
                          ? "border-white/[0.07]"
                          : m.won
                            ? "border-emerald-500/25"
                            : "border-[#ff4655]/25"
                      }`}
                    >
                      {map?.splashUrl || map?.listViewUrl ? (
                        <img
                          src={map.splashUrl || map.listViewUrl || ""}
                          alt={map.name}
                          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="absolute inset-0 bg-white/[0.05]" />
                      )}
                      <div
                        className={`absolute inset-0 bg-gradient-to-t ${
                          draw
                            ? "from-black/90 via-black/60 to-black/25"
                            : m.won
                              ? "from-black/90 via-emerald-950/55 to-black/20"
                              : "from-black/90 via-[#2a0a10]/60 to-black/20"
                        }`}
                      />
                      <div className="relative px-2.5 py-2.5 text-center">
                        <p className="text-[11px] font-black text-white text-left drop-shadow">
                          {map?.name ?? "Unknown"}
                        </p>
                        {agent?.iconUrl ? (
                          <img
                            src={agent.iconUrl}
                            alt={agent.name}
                            className="w-8 h-8 rounded-lg object-cover mx-auto border border-white/10"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-white/[0.06] mx-auto" />
                        )}
                        <p className="text-[11px] font-semibold text-gray-100 mt-1.5">
                          {agent?.name ?? "Agent"}
                        </p>
                        <p
                          className={`text-[10px] font-black tracking-wider mt-1 ${
                            draw
                              ? "text-gray-400"
                              : m.won
                                ? "text-emerald-400"
                                : "text-[#ff7885]"
                          }`}
                        >
                          {draw ? "DRAW" : m.won ? "WIN" : "LOSS"}
                        </p>
                        <p className="text-[11px] text-gray-200 mt-0.5">
                          {m.teamScore}–{m.enemyScore}
                        </p>
                        <p
                          className={`text-xs font-black mt-0.5 ${
                            m.rrChange > 0
                              ? "text-emerald-400"
                              : m.rrChange < 0
                                ? "text-[#ff7885]"
                                : "text-gray-500"
                          }`}
                        >
                          {signed(m.rrChange)} RR
                        </p>
                        <p className="text-[10px] text-gray-400 mt-0.5">
                          {fmtDate(m.startTimeMs)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Agent performance */}
            <div className={sectionCard}>
              <h2 className="text-sm font-black text-white">Agent Performance (Win Rate)</h2>
              <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5 mt-4">
                {stats.agentRows.map((row) => {
                  const agent = agents[row.agentId];
                  const pct = Math.round(row.winRate * 100);
                  return (
                    <div
                      key={row.agentId}
                      className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.05] px-3.5 py-2.5"
                    >
                      {agent?.iconUrl ? (
                        <img
                          src={agent.iconUrl}
                          alt={agent.name}
                          className="w-9 h-9 rounded-lg object-cover border border-white/10 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-white/[0.06] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[13px] font-bold text-white truncate">
                            {agent?.name ?? "Agent"}
                          </span>
                          <span className="text-[11px] text-gray-500 shrink-0">
                            {row.w}W – {row.l}L{row.d > 0 ? ` – ${row.d}D` : ""}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1.5">
                          <div className="h-1 flex-1 rounded-full bg-white/[0.07] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                pct >= 50 ? "bg-emerald-400" : "bg-[#ff4655]"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span
                            className={`text-[11px] font-black ${
                              pct >= 50 ? "text-emerald-400" : "text-[#ff7885]"
                            }`}
                          >
                            {pct}%
                          </span>
                        </div>
                        <p className="text-[10px] text-gray-600 mt-1">
                          {row.games} {row.games === 1 ? "game" : "games"} played •{" "}
                          {signed(row.rr)} RR
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="text-[10px] text-gray-600 mt-3">
                Agents are sorted by win rate. Focus on your best performers.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
