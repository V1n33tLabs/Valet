import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  Loader2,
  AlertCircle,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Trophy,
  Users,
} from "lucide-react";
import type {
  Account,
  MatchDetailPlayer,
  MatchDetailsData,
  MatchHistoryEntry,
} from "../types/account";
import { PageHero } from "../components/PageHero";
import {
  resolveAgent,
  resolveMapAsset,
  type ResolvedAgent,
  type ResolvedMapAsset,
} from "../utils/matchHelpers";

interface PlayerSearchViewProps {
  accounts: Account[];
  activeAccount: Account | null;
}

interface PlayerLookupResult {
  puuid: string;
  gameName: string;
  tagLine: string;
}

interface PlayerSeasonRank {
  seasonId: string;
  seasonName: string;
  rankTier: number;
  tierName: string;
  rr: number;
  wins: number;
  games: number;
  isPeak: boolean;
}

interface PlayerRankProfile {
  currentTier: number;
  currentTierName: string;
  currentRr: number;
  peakTier: number;
  peakTierName: string;
  peakRr: number;
  peakSeasonName: string;
  seasons: PlayerSeasonRank[];
}

const QUEUE_FILTERS = [
  "All",
  "Competitive",
  "Unrated",
  "Swiftplay",
  "Deathmatch",
  "Team DM",
] as const;

function getTierIconUrl(tier: number): string {
  return `https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${tier}/smallicon.png`;
}

function formatTierName(tier: number): string {
  if (!tier || tier <= 2) return "Unranked";
  const names = [
    "Iron 1", "Iron 2", "Iron 3",
    "Bronze 1", "Bronze 2", "Bronze 3",
    "Silver 1", "Silver 2", "Silver 3",
    "Gold 1", "Gold 2", "Gold 3",
    "Platinum 1", "Platinum 2", "Platinum 3",
    "Diamond 1", "Diamond 2", "Diamond 3",
    "Ascendant 1", "Ascendant 2", "Ascendant 3",
    "Immortal 1", "Immortal 2", "Immortal 3",
    "Radiant",
  ];
  return names[tier - 3] ?? "Unranked";
}

function formatMatchDate(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function normalizeQueueLabel(q: string): string {
  const low = q.toLowerCase();
  if (low.includes("comp")) return "Competitive";
  if (low.includes("swift")) return "Swiftplay";
  if (low.includes("death")) return "Deathmatch";
  if (low.includes("hurm") || low.includes("team")) return "Team DM";
  if (low.includes("unrated")) return "Unrated";
  return q || "Unrated";
}

export function PlayerSearchView({ accounts, activeAccount }: PlayerSearchViewProps) {
  const acc = activeAccount ?? accounts[0] ?? null;

  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("valet_recent_player_searches") || "[]");
    } catch {
      return [];
    }
  });

  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PlayerLookupResult | null>(null);
  const [rankProfile, setRankProfile] = useState<PlayerRankProfile | null>(null);
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [resolvedAgents, setResolvedAgents] = useState<Record<string, ResolvedAgent>>({});
  const [resolvedMaps, setResolvedMaps] = useState<Record<string, ResolvedMapAsset>>({});
  const [queueFilter, setQueueFilter] = useState<(typeof QUEUE_FILTERS)[number]>("All");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const [matchDetailsCache, setMatchDetailsCache] = useState<Record<string, MatchDetailsData>>({});
  const [loadingMatchId, setLoadingMatchId] = useState<string | null>(null);

  const copyText = (val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedId(val);
    setTimeout(() => setCopiedId((cur) => (cur === val ? null : cur)), 1500);
  };

  const runSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;
    if (!trimmed.includes("#")) {
      setError("Enter a full Riot ID in Name#Tag format.");
      return;
    }
    if (!acc?.profileId) {
      setError("Sign in with an account first to search players.");
      return;
    }

    const idx = trimmed.lastIndexOf("#");
    const gameName = trimmed.slice(0, idx).trim();
    const tagLine = trimmed.slice(idx + 1).trim();
    if (!gameName || !tagLine) {
      setError("Enter a valid Riot ID in Name#Tag format.");
      return;
    }

    setQuery(trimmed);
    const nextRecent = [trimmed, ...recent.filter((r) => r.toLowerCase() !== trimmed.toLowerCase())].slice(0, 6);
    setRecent(nextRecent);
    localStorage.setItem("valet_recent_player_searches", JSON.stringify(nextRecent));

    setSearching(true);
    setError(null);
    setExpandedMatchId(null);

    try {
      const lookup = await invoke<PlayerLookupResult>("lookup_player_by_riot_id", {
        profileId: acc.profileId,
        fallbackRegion: acc.region ?? null,
        gameName,
        tagLine,
      });
      setProfile(lookup);

      const [rankRes, matchRes] = await Promise.allSettled([
        invoke<PlayerRankProfile>("fetch_player_rank_history", {
          profileId: acc.profileId,
          fallbackRegion: acc.region ?? null,
          targetPuuid: lookup.puuid,
        }),
        invoke<MatchHistoryEntry[]>("fetch_player_scout", {
          profileId: acc.profileId,
          fallbackRegion: acc.region ?? null,
          targetPuuid: lookup.puuid,
        }),
      ]);

      if (rankRes.status === "fulfilled") {
        setRankProfile(rankRes.value);
      } else {
        setRankProfile(null);
      }

      const fetchedMatches = matchRes.status === "fulfilled" ? matchRes.value : [];
      setMatches(fetchedMatches);

      const agentIds = Array.from(
        new Set(fetchedMatches.map((m) => m.agentId).filter((id): id is string => Boolean(id)))
      );
      const mapIds = Array.from(
        new Set(fetchedMatches.map((m) => m.mapId).filter((id): id is string => Boolean(id)))
      );

      const [agentEntries, mapEntries] = await Promise.all([
        Promise.all(agentIds.map(async (id) => [id, await resolveAgent(id)] as const)),
        Promise.all(mapIds.map(async (id) => [id, await resolveMapAsset(id)] as const)),
      ]);

      setResolvedAgents((prev) => ({ ...prev, ...Object.fromEntries(agentEntries) }));
      setResolvedMaps((prev) => ({ ...prev, ...Object.fromEntries(mapEntries) }));
    } catch (err) {
      setError(String(err));
      setProfile(null);
      setRankProfile(null);
      setMatches([]);
    } finally {
      setSearching(false);
    }
  };

  const toggleExpandMatch = async (matchId: string) => {
    if (expandedMatchId === matchId) {
      setExpandedMatchId(null);
      return;
    }
    setExpandedMatchId(matchId);
    if (matchDetailsCache[matchId] || !acc?.profileId) return;

    setLoadingMatchId(matchId);
    try {
      const det = await invoke<MatchDetailsData>("fetch_match_details", {
        profileId: acc.profileId,
        matchId,
        fallbackRegion: acc.region ?? null,
      });
      setMatchDetailsCache((prev) => ({ ...prev, [matchId]: det }));

      const missingAgents = Array.from(
        new Set(
          det.players
            .map((p) => p.agentId)
            .filter((id): id is string => Boolean(id) && !resolvedAgents[id])
        )
      );
      if (missingAgents.length > 0) {
        const entries = await Promise.all(
          missingAgents.map(async (id) => [id, await resolveAgent(id)] as const)
        );
        setResolvedAgents((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
      }
    } catch {
      // keep expanded with fallback message
    } finally {
      setLoadingMatchId(null);
    }
  };

  const filteredMatches = matches.filter((m) => {
    if (queueFilter === "All") return true;
    return normalizeQueueLabel(m.queue) === queueFilter;
  });

  const wins = matches.filter((m) => m.won).length;
  const winRate = matches.length > 0 ? Math.round((wins / matches.length) * 100) : 0;
  const totalKills = matches.reduce((s, m) => s + m.kills, 0);
  const totalDeaths = matches.reduce((s, m) => s + m.deaths, 0);
  const totalAssists = matches.reduce((s, m) => s + m.assists, 0);
  const kdaRatio =
    totalDeaths > 0
      ? ((totalKills + totalAssists * 0.5) / totalDeaths).toFixed(2)
      : totalKills.toFixed(2);
  const kdRatio = totalDeaths > 0 ? (totalKills / totalDeaths).toFixed(2) : totalKills.toFixed(2);

  const agentStats = (() => {
    const map = new Map<string, { id: string; games: number; wins: number; k: number; d: number }>();
    for (const m of matches) {
      if (!m.agentId) continue;
      const cur = map.get(m.agentId) || { id: m.agentId, games: 0, wins: 0, k: 0, d: 0 };
      cur.games += 1;
      if (m.won) cur.wins += 1;
      cur.k += m.kills;
      cur.d += m.deaths;
      map.set(m.agentId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.games - a.games);
  })();

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <PageHero
        badge="PLAYER DOSSIER"
        title="Player search."
        subtitle="A closer look at the people you play with."
      />

      {/* Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch(query);
        }}
        className="flex gap-2.5"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name#Tag"
            className="w-full bg-[#0d0e14] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white focus:outline-none focus:border-[#ff4655]/50"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="px-5 py-2.5 rounded-xl bg-[#ff4655] hover:bg-[#e63e4c] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 transition-all"
        >
          {searching ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Search className="w-3.5 h-3.5" />
          )}
          {searching ? "Searching..." : "Search"}
        </button>
      </form>

      {/* Recent Searches */}
      {recent.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
            Recent:
          </span>
          {recent.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => runSearch(r)}
              className="px-2.5 py-1 rounded-lg bg-[#0d0e14] border border-white/[0.07] hover:border-white/20 text-xs text-gray-300 hover:text-white transition-colors"
            >
              {r}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {searching && (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-12 flex flex-col items-center justify-center gap-3 text-xs text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin text-[#ff4655]" />
          <span>Fetching player profile, rank history, and recent matches...</span>
        </div>
      )}

      {/* Empty State before search */}
      {!searching && !profile && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-6 flex flex-col justify-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
              RIOT ID
            </div>
            <div className="text-3xl font-black text-white mt-1">
              {query.includes("#") ? query.split("#")[0] : query || "Player"}
              <span className="text-[#ff4655]">
                #{query.includes("#") ? query.split("#")[1] : "TAG"}
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-1">A name, a tag. Their game.</p>
            <div className="text-[10px] font-mono uppercase tracking-wider text-gray-500 mt-6 pt-3 border-t border-white/[0.06]">
              RANK / AGENTS / RECENT MATCHES
            </div>
          </div>

          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-6 space-y-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff4655]">
              GET TO KNOW THEIR GAME
            </div>
            <h3 className="text-base font-black text-white">More than a name.</h3>
            <p className="text-xs text-gray-400">
              Enter a full Riot ID (Name#Tag) and press Search to view their rank history, top agents, and expandable match scoreboards.
            </p>
          </div>
        </div>
      )}

      {/* Full-Screen Player Profile */}
      {!searching && profile && (
        <div className="space-y-5">
          {/* Player Identity + Rank + Performance Summary */}
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-xl bg-[#ff4655]/15 border border-[#ff4655]/30 flex items-center justify-center text-lg font-black text-[#ff4655] shrink-0">
                  {profile.gameName.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-2xl font-black text-white tracking-tight">
                      {profile.gameName}
                      <span className="text-[#ff4655]">#{profile.tagLine}</span>
                    </h2>
                    <button
                      onClick={() => copyText(`${profile.gameName}#${profile.tagLine}`)}
                      title="Copy Riot ID"
                      className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-gray-400 hover:text-white transition-colors"
                    >
                      {copiedId === `${profile.gameName}#${profile.tagLine}` ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-gray-400 mt-0.5">
                    <span>{matches.length} recent matches analyzed</span>
                    <span>&bull;</span>
                    <span className="text-emerald-400 font-semibold">{winRate}% Win Rate</span>
                    <span>&bull;</span>
                    <span className="font-mono text-white">{kdRatio} K/D</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="px-4 py-2.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center gap-3">
                  <img
                    src={getTierIconUrl(rankProfile?.currentTier ?? 0)}
                    alt=""
                    className="w-9 h-9 object-contain shrink-0"
                  />
                  <div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                      Current Rank
                    </div>
                    <div className="text-sm font-black text-white">
                      {rankProfile?.currentTierName || "Unranked"}
                    </div>
                    <div className="text-[10px] font-mono text-gray-400">
                      {rankProfile && rankProfile.currentTier > 0
                        ? `${rankProfile.currentRr} RR`
                        : "Placement"}
                    </div>
                  </div>
                </div>

                <div className="px-4 py-2.5 rounded-xl bg-[#090a0f] border border-amber-400/25 flex items-center gap-3">
                  <img
                    src={getTierIconUrl(rankProfile?.peakTier ?? 0)}
                    alt=""
                    className="w-9 h-9 object-contain shrink-0"
                  />
                  <div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                      Career Peak
                    </div>
                    <div className="text-sm font-black text-amber-300">
                      {rankProfile?.peakTierName || "Unranked"}
                    </div>
                    <div className="text-[10px] font-mono text-gray-400">
                      {rankProfile && rankProfile.peakTier > 0
                        ? `${rankProfile.peakRr} RR • ${rankProfile.peakSeasonName}`
                        : "No ranked peak"}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/[0.06] text-xs">
              <div className="flex items-center gap-2 text-emerald-400 font-bold uppercase tracking-wider text-[10px]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                PERFORMANCE / MATCH - {matches.length} SCORED
              </div>
              <div className="flex items-center gap-5 font-mono text-gray-300">
                <span>{kdaRatio} KDA</span>
                <span>{wins}W / {matches.length - wins}L</span>
                <span>{totalKills}K / {totalDeaths}D / {totalAssists}A</span>
              </div>
            </div>
          </div>

          {/* Rank History */}
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-black text-white">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Rank History</span>
            </div>

            {rankProfile && rankProfile.seasons.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {rankProfile.seasons.map((s) => (
                  <div
                    key={s.seasonId}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      s.isPeak
                        ? "bg-amber-500/[0.06] border-amber-400/35"
                        : "bg-[#090a0f] border-white/[0.06]"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={getTierIconUrl(s.rankTier)}
                        alt={s.tierName}
                        className="w-8 h-8 object-contain shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">
                            {s.tierName}
                          </span>
                          {s.isPeak && (
                            <span className="text-[8px] font-black uppercase px-1.5 py-0.2 rounded bg-amber-400/20 text-amber-300">
                              PEAK
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-500 truncate">{s.seasonName}</div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono font-bold text-amber-300">{s.rr} RR</div>
                      <div className="text-[10px] text-gray-500 font-mono">
                        {s.wins}W / {s.games} games
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-500">
                No competitive rank history recorded.
              </div>
            )}
          </div>

          {/* Top Agents */}
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-black text-white">
              <Users className="w-4 h-4 text-sky-400" />
              <span>Top Agents</span>
            </div>

            {agentStats.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {agentStats.map((agItem) => {
                  const agInfo = resolvedAgents[agItem.id];
                  const agWr = Math.round((agItem.wins / agItem.games) * 100);
                  const agKd =
                    agItem.d > 0 ? (agItem.k / agItem.d).toFixed(2) : agItem.k.toFixed(2);
                  return (
                    <div
                      key={agItem.id}
                      className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {agInfo?.iconUrl ? (
                            <img
                              src={agInfo.iconUrl}
                              alt={agInfo.name}
                              className="w-8 h-8 rounded-lg object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-white/5 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {agInfo?.name || "Agent"}
                            </div>
                            <div className="text-[10px] font-mono text-gray-400">
                              {agKd} K/D &bull; {agWr}% WR
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-gray-400 shrink-0">
                          {agItem.games} {agItem.games === 1 ? "game" : "games"}
                        </span>
                      </div>
                      <div className="w-full h-1 rounded-full bg-white/[0.07] overflow-hidden">
                        <div
                          className="h-full bg-sky-400 rounded-full"
                          style={{ width: `${agWr}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-500">
                No agent data available.
              </div>
            )}
          </div>

          {/* Recent Matches */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-black text-white">Recent Matches</h3>
                <span className="px-2 py-0.5 rounded bg-white/[0.06] text-[10px] font-mono font-bold text-gray-300">
                  {filteredMatches.length} - CLICK TO EXPAND
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {QUEUE_FILTERS.map((qf) => (
                  <button
                    key={qf}
                    onClick={() => setQueueFilter(qf)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      queueFilter === qf
                        ? "bg-white/[0.12] border-white/25 text-white"
                        : "bg-[#0d0e14] border-white/[0.06] text-gray-400 hover:text-white"
                    }`}
                  >
                    {qf}
                  </button>
                ))}
              </div>
            </div>

            {filteredMatches.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#0d0e14] border border-white/[0.06] text-center text-xs text-gray-400">
                No recent matches found for this filter.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredMatches.map((m) => {
                  const ag = m.agentId ? resolvedAgents[m.agentId] : undefined;
                  const mapAsset = resolvedMaps[m.mapId];
                  const mName = mapAsset?.name || m.mapId;
                  const isExpanded = expandedMatchId === m.matchId;
                  const det = matchDetailsCache[m.matchId];
                  const isLoadingDet = loadingMatchId === m.matchId;
                  const selfDet = det?.players.find((p) => p.puuid === profile.puuid);
                  const allyTeamId = selfDet?.teamId || "Blue";
                  const allyPlayers =
                    det?.players.filter((p) => p.teamId === allyTeamId) ?? [];
                  const enemyPlayers =
                    det?.players.filter((p) => p.teamId !== allyTeamId) ?? [];

                  return (
                    <div
                      key={m.matchId}
                      className={`rounded-2xl border overflow-hidden transition-all ${
                        m.won
                          ? "border-emerald-500/30 bg-[#0d1412]"
                          : "border-[#ff4655]/30 bg-[#140d10]"
                      }`}
                    >
                      <div className="relative p-4 flex flex-wrap items-center justify-between gap-4">
                        {mapAsset?.splashUrl && (
                          <div
                            className="absolute inset-0 opacity-20 bg-cover bg-center pointer-events-none"
                            style={{ backgroundImage: `url(${mapAsset.splashUrl})` }}
                          />
                        )}
                        <div className="relative z-10 flex items-center gap-3.5">
                          {ag?.iconUrl ? (
                            <img
                              src={ag.iconUrl}
                              alt={ag.name}
                              className="w-11 h-11 rounded-xl object-cover border border-white/10 shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-white/5 shrink-0" />
                          )}
                          <div>
                            <div className="flex items-center gap-2 text-[11px]">
                              <span
                                className={`font-black uppercase px-1.5 py-0.5 rounded ${
                                  m.won
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-[#ff4655]/20 text-rose-300"
                                }`}
                              >
                                {m.won ? "VICTORY" : "DEFEAT"}
                              </span>
                              <span className="font-semibold text-gray-300">
                                {normalizeQueueLabel(m.queue)}
                              </span>
                              <span className="text-gray-400">
                                {formatMatchDate(m.startTimeMs)}
                              </span>
                            </div>
                            <div className="text-base font-black text-white mt-0.5">
                              {mName}
                            </div>
                            <div className="text-[11px] text-gray-400">
                              {ag?.name || "Agent"}
                            </div>
                          </div>
                        </div>

                        <div className="relative z-10 flex items-center gap-6 text-right">
                          <div>
                            <div className="text-[9px] font-bold uppercase text-gray-400">
                              SCORE
                            </div>
                            <div className="text-base font-black font-mono text-white">
                              {m.teamScore}-{m.enemyScore}
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] font-bold uppercase text-gray-400">
                              KDA
                            </div>
                            <div className="text-base font-black font-mono text-white">
                              {m.kills}/{m.deaths}/{m.assists}
                            </div>
                          </div>
                          {m.isRanked && m.rrChange !== 0 && (
                            <div>
                              <div className="text-[9px] font-bold uppercase text-gray-400">
                                RR
                              </div>
                              <div
                                className={`text-base font-black font-mono ${
                                  m.rrChange > 0 ? "text-emerald-400" : "text-[#ff4655]"
                                }`}
                              >
                                {m.rrChange > 0 ? `+${m.rrChange}` : m.rrChange}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Expand Toggle */}
                      <button
                        onClick={() => toggleExpandMatch(m.matchId)}
                        className="w-full py-1.5 bg-black/30 hover:bg-black/50 border-t border-white/[0.06] flex items-center justify-center gap-1.5 text-[11px] font-semibold text-gray-300 hover:text-white transition-colors"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            Hide Details
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            View Teams
                          </>
                        )}
                      </button>

                      {/* Expanded Scoreboard */}
                      {isExpanded && (
                        <div className="p-4 bg-[#090a0f]/95 border-t border-white/[0.06] space-y-4">
                          {isLoadingDet ? (
                            <div className="py-6 flex items-center justify-center gap-2 text-xs text-gray-400">
                              <Loader2 className="w-4 h-4 animate-spin text-[#ff4655]" />
                              Loading match scoreboard...
                            </div>
                          ) : det ? (
                            <>
                              {selfDet && (
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-3 rounded-xl bg-[#0d0e14] border border-white/[0.06] text-xs">
                                  <div>
                                    <div className="text-[9px] uppercase text-gray-500">K/D/A</div>
                                    <div className="font-mono font-black text-white">
                                      {selfDet.kills}/{selfDet.deaths}/{selfDet.assists}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[9px] uppercase text-gray-500">ACS</div>
                                    <div className="font-mono font-black text-amber-300">
                                      {selfDet.acs}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[9px] uppercase text-gray-500">ADR</div>
                                    <div className="font-mono font-black text-white">
                                      {selfDet.adr.toFixed(1)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[9px] uppercase text-gray-500">SCORE</div>
                                    <div className="font-mono font-black text-white">
                                      {selfDet.score}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[9px] uppercase text-gray-500">RANK</div>
                                    <div className="font-bold text-white">
                                      {formatTierName(selfDet.rankTier)}
                                    </div>
                                  </div>
                                </div>
                              )}

                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                {[
                                  { label: "ALLY TEAM", list: allyPlayers, color: "text-emerald-400" },
                                  { label: "ENEMY TEAM", list: enemyPlayers, color: "text-[#ff4655]" },
                                ].map((team) => (
                                  <div key={team.label} className="space-y-1.5">
                                    <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider px-1">
                                      <span className={team.color}>{team.label}</span>
                                      <span className="text-gray-500">{team.list.length} players</span>
                                    </div>
                                    {team.list.map((p: MatchDetailPlayer) => {
                                      const pAg = p.agentId ? resolvedAgents[p.agentId] : undefined;
                                      const isTarget = p.puuid === profile.puuid;
                                      const pKd =
                                        p.deaths > 0
                                          ? (p.kills / p.deaths).toFixed(2)
                                          : p.kills.toFixed(2);
                                      return (
                                        <div
                                          key={p.puuid}
                                          className={`flex items-center justify-between gap-2 p-2 rounded-xl border text-xs ${
                                            isTarget
                                              ? "bg-[#1a1116] border-[#ff4655]/40"
                                              : "bg-[#0d0e14] border-white/[0.05]"
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            {pAg?.iconUrl ? (
                                              <img
                                                src={pAg.iconUrl}
                                                alt={pAg.name}
                                                className="w-7 h-7 rounded-lg object-cover shrink-0"
                                              />
                                            ) : (
                                              <div className="w-7 h-7 rounded-lg bg-white/5 shrink-0" />
                                            )}
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1.5">
                                                <button
                                                  onClick={() => runSearch(p.riotId)}
                                                  className="font-bold text-white hover:text-[#ff4655] truncate text-left transition-colors"
                                                >
                                                  {p.riotId}
                                                </button>
                                                <button
                                                  onClick={() => copyText(p.riotId)}
                                                  title="Copy Riot ID"
                                                  className="text-gray-500 hover:text-white shrink-0"
                                                >
                                                  {copiedId === p.riotId ? (
                                                    <Check className="w-3 h-3 text-emerald-400" />
                                                  ) : (
                                                    <Copy className="w-3 h-3" />
                                                  )}
                                                </button>
                                              </div>
                                              <div className="text-[10px] text-gray-500">
                                                {pAg?.name || "Agent"}
                                              </div>
                                            </div>
                                          </div>

                                          <div className="flex items-center gap-3 shrink-0 font-mono text-right">
                                            <div>
                                              <div className="font-bold text-white">
                                                {p.kills}/{p.deaths}/{p.assists}
                                              </div>
                                              <div className="text-[9px] text-gray-400">{pKd} K/D</div>
                                            </div>
                                            <div className="w-10">
                                              <div className="font-bold text-amber-300">{p.acs}</div>
                                              <div className="text-[9px] text-gray-500">ACS</div>
                                            </div>
                                            <img
                                              src={getTierIconUrl(p.rankTier)}
                                              alt={formatTierName(p.rankTier)}
                                              title={formatTierName(p.rankTier)}
                                              className="w-5 h-5 object-contain shrink-0"
                                            />
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ))}
                              </div>
                            </>
                          ) : (
                            <div className="text-xs text-gray-400">
                              Match scoreboard unavailable.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
