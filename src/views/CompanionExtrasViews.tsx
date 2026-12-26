import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Sparkles,
  Award,
  Search,
  Activity,
  MessageSquare,
  Loader2,
  X,
  Flag,
  Calendar,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { Account, MatchDetailsData, MatchHistoryEntry } from "../types/account";
import { PageHero } from "../components/PageHero";
import { resolveAgent, resolveMapName, type ResolvedAgent } from "../utils/matchHelpers";
import { getRankColor, getRankIconUrl, getRankLabel, getUniqueAccountCard } from "../utils/rankHelpers";

interface AccountAwareProps {
  accounts: Account[];
  activeAccount: Account | null;
}

export function AiAnalysisView({
  accounts,
  activeAccount,
  onCheckMmr,
}: AccountAwareProps & { onCheckMmr?: () => void }) {
  const [selectedId, setSelectedId] = useState(activeAccount?.id || accounts[0]?.id || "");
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [agents, setAgents] = useState<Record<string, ResolvedAgent>>({});
  const [maps, setMaps] = useState<Record<string, string>>({});
  const [mapSplashes, setMapSplashes] = useState<Record<string, string>>({});
  const [agentIconsByName, setAgentIconsByName] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [analyzed, setAnalyzed] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, MatchDetailsData>>({});

  const selected = accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0];

  useEffect(() => {
    fetch("https://valorant-api.com/v1/maps")
      .then((r) => r.json())
      .then((json) => {
        const sp: Record<string, string> = {};
        for (const m of json.data ?? []) {
          if (m.displayName && m.splash) sp[m.displayName] = m.splash;
        }
        setMapSplashes(sp);
      })
      .catch(() => {});
    fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true")
      .then((r) => r.json())
      .then((json) => {
        const ag: Record<string, string> = {};
        for (const a of json.data ?? []) {
          if (a.displayName && a.displayIcon) ag[a.displayName.toLowerCase()] = a.displayIcon;
        }
        setAgentIconsByName(ag);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selected?.profileId) return;
    setLoading(true);
    setAnalyzed(false);
    invoke<MatchHistoryEntry[]>("fetch_match_history", {
      profileId: selected.profileId,
      fallbackRegion: selected.region ?? null,
      startIndex: 0,
      count: 20,
    })
      .then(async (raw) => {
        const data = raw.filter(
          (m) =>
            m.queue.toLowerCase() === "competitive" ||
            m.queue.toLowerCase() === "unrated"
        );
        setMatches(data);
        const aIds = Array.from(
          new Set(data.map((m) => m.agentId).filter((id): id is string => Boolean(id)))
        );
        const mIds = Array.from(new Set(data.map((m) => m.mapId).filter(Boolean)));
        const [aEntries, mEntries] = await Promise.all([
          Promise.all(aIds.map(async (id) => [id, await resolveAgent(id)] as const)),
          Promise.all(mIds.map(async (id) => [id, await resolveMapName(id)] as const)),
        ]);
        setAgents(Object.fromEntries(aEntries));
        setMaps(Object.fromEntries(mEntries));
        // Per-match details power the deep analysis (ACS/ADR/HS/KAST/FK-FD).
        if (selected?.profileId) {
          const results = await Promise.allSettled(
            data.slice(0, 14).map((m) =>
              invoke<MatchDetailsData>("fetch_match_details", {
                profileId: selected.profileId as string,
                matchId: m.matchId,
                fallbackRegion: selected.region ?? null,
              })
            )
          );
          const dm: Record<string, MatchDetailsData> = {};
          results.forEach((r, i) => {
            if (r.status === "fulfilled") dm[data[i].matchId] = r.value;
          });
          setDetails(dm);
        }
      })
      .catch(() => setMatches([]))
      .finally(() => setLoading(false));
  }, [selected?.id]);

  const wins = matches.filter((m) => m.won).length;
  const kills = matches.reduce((s, m) => s + m.kills, 0);
  const deaths = matches.reduce((s, m) => s + m.deaths, 0);
  const assists = matches.reduce((s, m) => s + m.assists, 0);
  const kd = deaths > 0 ? kills / deaths : kills;
  const winPct = matches.length > 0 ? Math.round((wins / matches.length) * 100) : 0;

  // Top agent
  const agentCounts: Record<string, number> = {};
  for (const m of matches) {
    if (m.agentId) agentCounts[m.agentId] = (agentCounts[m.agentId] || 0) + 1;
  }
  const topAgentId = Object.entries(agentCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topAgent = topAgentId ? agents[topAgentId] : undefined;

  // Best & Worst map
  const mapStats: Record<string, { wins: number; total: number }> = {};
  for (const m of matches) {
    const name = maps[m.mapId] || m.mapId;
    if (!mapStats[name]) mapStats[name] = { wins: 0, total: 0 };
    mapStats[name].total += 1;
    if (m.won) mapStats[name].wins += 1;
  }
  const sortedMaps = Object.entries(mapStats).sort((a, b) => {
    const wrDiff = b[1].wins / b[1].total - a[1].wins / a[1].total;
    if (Math.abs(wrDiff) > 0.001) return wrDiff;
    return b[1].total - a[1].total;
  });
  const bestMapEntry = sortedMaps.find(([, s]) => s.total >= 2) || sortedMaps[0];
  const worstMapEntry =
    sortedMaps.length > 1
      ? [...sortedMaps].reverse().find(([name, s]) => name !== bestMapEntry?.[0] && s.total >= 2) ||
        sortedMaps[sortedMaps.length - 1]
      : undefined;
  const bestMap = bestMapEntry?.[0];
  const worstMap = worstMapEntry?.[0];

  const riotId = selected?.riotId || selected?.displayName || "Player";
  const [gn, tl] = riotId.includes("#") ? riotId.split("#") : [riotId, ""];
  const rankTier = selected?.overview?.rank?.tier ?? "Unranked";
  const rankDiv = selected?.overview?.rank?.division ?? 0;
  const peakTier = selected?.overview?.rank?.peakTier ?? rankTier;
  const peakDiv = selected?.overview?.rank?.peakDivision ?? rankDiv;
  const cardUrl = selected
    ? selected.overview?.playerCardUrl ||
      getUniqueAccountCard(selected.puuid || selected.id || gn)
    : null;

  const mistakes: string[] = [];
  const improvements: string[] = [];
  if (matches.length > 0) {
    if (kd < 1.0) {
      mistakes.push(
        `Low duel conversion (${kd.toFixed(2)} K/D) — taking too many unfavorable 50/50 or dry peeks.`
      );
      improvements.push(
        "Wait for teammate utility (flash/recon/smoke) before swinging angles, and play off-angles on defense."
      );
    } else {
      mistakes.push(
        `Strong fragging (${kd.toFixed(2)} K/D), but ${matches.length - wins} losses suggest mid-round conversion drops.`
      );
      improvements.push(
        "After getting an opening pick, call a fast regroup or site hit instead of over-extending solo."
      );
    }
    if (assists / Math.max(1, matches.length) < 5) {
      mistakes.push("Low team utility/assist volume across recent games.");
      improvements.push(
        "Communicate utility timing with your duelist to stack assists and trade kills reliably."
      );
    }
    if (worstMap && worstMap !== bestMap) {
      improvements.push(
        `Practice ${worstMap} defaults and post-plant lineups — it's currently your lowest win-rate map.`
      );
    }
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff4655]">
            PRO UNLOCKED • AI OVERVIEW
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            STATISTICS &amp; <span className="text-[#ff4655]">AI OVERVIEW</span>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {onCheckMmr && (
            <button
              onClick={onCheckMmr}
              className="px-3 py-2 rounded-lg bg-[#ff4655]/10 hover:bg-[#ff4655]/20 border border-[#ff4655]/30 text-xs font-bold text-[#ff4655] transition-colors"
              title="Open MMR Checker"
            >
              Check MMR
            </button>
          )}
          {accounts.length > 0 && (
            <select
              value={selected?.id ?? ""}
              onChange={(e) => setSelectedId(e.target.value)}
              className="bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs font-semibold text-gray-200"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.riotId || acc.displayName}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-12 flex justify-center">
          <Loader2 className="w-6 h-6 text-[#ff4655] animate-spin" />
        </div>
      ) : (
        <>
          {/* Player Metrics + Top Agent */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 flex flex-col sm:flex-row gap-5">
              {cardUrl && (
                <img
                  src={cardUrl}
                  alt={gn}
                  className="w-24 h-28 rounded-xl object-cover border border-white/10 flex-shrink-0"
                />
              )}
              <div className="flex-1 space-y-3">
                <div className="text-xl font-black text-white">
                  {gn}
                  {tl && <span className="text-gray-500 font-semibold"> #{tl}</span>}
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {[
                    { label: "K/D", val: kd.toFixed(2) },
                    { label: "WIN %", val: `${winPct}%` },
                    { label: "MATCHES", val: String(matches.length) },
                    {
                      label: "AVG KILLS",
                      val: matches.length ? (kills / matches.length).toFixed(1) : "0",
                    },
                    {
                      label: "KDA",
                      val: deaths > 0 ? ((kills + assists) / deaths).toFixed(2) : "0",
                    },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="p-2.5 rounded-lg bg-[#090a0f] border border-white/[0.06] text-center"
                    >
                      <div className="text-sm font-black text-white font-mono">{s.val}</div>
                      <div className="text-[9px] font-bold text-gray-500 mt-0.5">{s.label}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-lg bg-[#090a0f] border border-white/[0.06] flex items-center gap-2.5">
                    {rankTier !== "Unranked" && (
                      <img
                        src={getRankIconUrl(rankTier, rankDiv)}
                        alt={rankTier}
                        className="w-7 h-7 object-contain"
                      />
                    )}
                    <div>
                      <div className="text-[9px] uppercase font-bold text-gray-500">
                        Current Rank
                      </div>
                      <div
                        className="text-xs font-black"
                        style={{ color: getRankColor(rankTier) }}
                      >
                        {getRankLabel(rankTier, rankDiv)}
                      </div>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#090a0f] border border-white/[0.06] flex items-center gap-2.5">
                    {peakTier !== "Unranked" && (
                      <img
                        src={getRankIconUrl(peakTier, peakDiv)}
                        alt={peakTier}
                        className="w-7 h-7 object-contain"
                      />
                    )}
                    <div>
                      <div className="text-[9px] uppercase font-bold text-gray-500">
                        Peak Rank
                      </div>
                      <div
                        className="text-xs font-black"
                        style={{ color: getRankColor(peakTier) }}
                      >
                        {getRankLabel(peakTier, peakDiv)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-4 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 flex flex-col items-center justify-between text-center relative overflow-hidden group hover:border-[#ff4655]/30 transition-all">
              <div className="absolute inset-0 bg-gradient-to-b from-[#ff4655]/10 via-transparent to-purple-500/10 opacity-70 pointer-events-none" />
              <div className="relative z-10 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                TOP AGENT{" "}
                {topAgent && <span className="text-[#ff4655]">({topAgent.name.toUpperCase()})</span>}
              </div>
              {topAgentId ? (
                <div className="relative z-10 mt-2 w-full h-36 flex items-center justify-center overflow-hidden rounded-xl bg-[#090a0f]/80 border border-white/[0.06]">
                  <img
                    src={`https://media.valorant-api.com/agents/${topAgentId}/fullportrait.png`}
                    onError={(e) => {
                      if (topAgent?.iconUrl) e.currentTarget.src = topAgent.iconUrl;
                    }}
                    alt={topAgent?.name || "Agent"}
                    className="h-44 object-contain group-hover:scale-105 transition-transform duration-300 drop-shadow-[0_0_20px_rgba(255,70,85,0.25)]"
                  />
                </div>
              ) : (
                <Sparkles className="w-10 h-10 text-gray-600 mt-3 relative z-10" />
              )}
              {topAgentId && (() => {
                const agMatches = matches.filter((m) => m.agentId === topAgentId);
                const agWins = agMatches.filter((m) => m.won).length;
                const agK = agMatches.reduce((sum, m) => sum + m.kills, 0);
                const agD = agMatches.reduce((sum, m) => sum + m.deaths, 0);
                return (
                  <div className="relative z-10 grid grid-cols-3 gap-2 w-full mt-3">
                    {[
                      { label: "GAMES", val: String(agMatches.length) },
                      {
                        label: "WIN %",
                        val: agMatches.length
                          ? `${Math.round((agWins / agMatches.length) * 100)}%`
                          : "0%",
                      },
                      { label: "K/D", val: agD > 0 ? (agK / agD).toFixed(2) : "0" },
                    ].map((t) => (
                      <div
                        key={t.label}
                        className="p-2 rounded-lg bg-[#090a0f] border border-white/[0.06] text-center"
                      >
                        <div className="text-xs font-black text-white font-mono">{t.val}</div>
                        <div className="text-[8px] font-bold text-gray-500 mt-0.5">{t.label}</div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Performance Maps */}
          {(bestMap || worstMap) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {bestMap && (
                <div className="relative h-32 rounded-xl bg-[#0d0e14] border border-emerald-500/30 overflow-hidden group hover:border-emerald-400/60 transition-all">
                  {mapSplashes[bestMap] && (
                    <img
                      src={mapSplashes[bestMap]}
                      alt={bestMap}
                      className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:scale-105 transition-transform duration-300"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
                  <span className="absolute top-3 right-3 text-[9px] font-black uppercase px-2 py-0.5 rounded bg-emerald-500 text-black shadow">
                    BEST MAP
                  </span>
                  <div className="absolute bottom-3 left-4">
                    <div className="text-lg font-black text-white uppercase tracking-wide">
                      {bestMap}
                    </div>
                    {bestMapEntry && (
                      <div className="text-[11px] font-bold text-emerald-300">
                        {bestMapEntry[1].wins}W–{bestMapEntry[1].total - bestMapEntry[1].wins}L •{" "}
                        {Math.round((bestMapEntry[1].wins / bestMapEntry[1].total) * 100)}% win rate
                      </div>
                    )}
                  </div>
                </div>
              )}
              {worstMap && (
                <div className="relative h-32 rounded-xl bg-[#0d0e14] border border-[#ff4655]/30 overflow-hidden group hover:border-[#ff4655]/60 transition-all">
                  {mapSplashes[worstMap] && (
                    <img
                      src={mapSplashes[worstMap]}
                      alt={worstMap}
                      className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:scale-105 transition-transform duration-300"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
                  <span className="absolute top-3 right-3 text-[9px] font-black uppercase px-2 py-0.5 rounded bg-[#ff4655] text-white shadow">
                    WORST MAP
                  </span>
                  <div className="absolute bottom-3 left-4">
                    <div className="text-lg font-black text-white uppercase tracking-wide">
                      {worstMap}
                    </div>
                    {worstMapEntry && (
                      <div className="text-[11px] font-bold text-[#ff9aa4]">
                        {worstMapEntry[1].wins}W–{worstMapEntry[1].total - worstMapEntry[1].wins}L •{" "}
                        {Math.round((worstMapEntry[1].wins / worstMapEntry[1].total) * 100)}% win rate
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Recent Matches Compact List */}
          {matches.length > 0 && (
            <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-2">
              <div className="text-xs font-black uppercase tracking-wider text-gray-400 px-1">
                RECENT <span className="text-[#ff4655]">MATCHES</span>
              </div>
              {matches.slice(0, 5).map((m) => {
                const ag = m.agentId ? agents[m.agentId] : undefined;
                const mName = maps[m.mapId] || m.mapId;
                const mKd =
                  m.deaths > 0 ? (m.kills / m.deaths).toFixed(2) : m.kills.toFixed(2);
                const draw = m.teamScore > 0 && m.teamScore === m.enemyScore;
                return (
                  <div
                    key={m.matchId}
                    className={`grid grid-cols-[1fr_auto_auto_auto] items-center gap-4 px-3.5 py-2.5 rounded-xl border ${
                      draw
                        ? "bg-white/[0.03] border-white/10"
                        : m.won
                          ? "bg-emerald-500/[0.04] border-emerald-500/20"
                          : "bg-[#ff4655]/[0.04] border-[#ff4655]/20"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {ag?.iconUrl && (
                        <img
                          src={ag.iconUrl}
                          alt={ag.name}
                          className="w-9 h-9 rounded-lg object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {mName}
                          <span className="text-gray-500 font-semibold">
                            {" "}
                            • {ag?.name ?? "Agent"} • {m.queue}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] font-mono font-bold ${
                            draw
                              ? "text-gray-400"
                              : m.won
                                ? "text-emerald-400"
                                : "text-[#ff4655]"
                          }`}
                        >
                          {draw ? "DRAW" : m.won ? "WIN" : "LOSS"} {m.teamScore} : {m.enemyScore}
                          {m.startTimeMs > 0 &&
                            ` • ${new Date(m.startTimeMs).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                            })}`}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`text-xs font-mono font-black w-16 text-right ${
                        m.rrChange > 0
                          ? "text-emerald-400"
                          : m.rrChange < 0
                            ? "text-[#ff7885]"
                            : "text-gray-600"
                      }`}
                    >
                      {m.isRanked && m.rrChange !== 0
                        ? `${m.rrChange > 0 ? "+" : ""}${m.rrChange} RR`
                        : "—"}
                    </div>
                    <div className="text-xs font-mono font-bold text-gray-200 w-20 text-right">
                      {mKd} K/D
                    </div>
                    <div className="text-xs font-mono text-gray-300 w-24 text-right">
                      {m.kills} / {m.deaths} / {m.assists}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* AI Coach Analysis Section */}
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-6 text-center space-y-4">
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-1 rounded bg-[#ff4655]/15 border border-[#ff4655]/30 text-[10px] font-black text-[#ff4655]">
                MATCHES ANALYZED: {matches.length}
              </span>
              <span className="text-xs font-black uppercase tracking-wider text-white">
                AI <span className="text-[#ff4655]">COACH</span> ANALYSIS
              </span>
              <span className="text-[10px] text-amber-300 font-bold">PRO UNLOCKED</span>
            </div>

            {!analyzed ? (
              <div className="py-4 space-y-3">
                <div className="w-11 h-11 rounded-full bg-[#ff4655]/15 border border-[#ff4655]/30 flex items-center justify-center mx-auto">
                  <Sparkles className="w-5 h-5 text-[#ff4655]" />
                </div>
                <div className="text-sm font-black text-white">READY FOR AI ANALYSIS</div>
                <p className="text-xs text-gray-400 max-w-md mx-auto">
                  Get a personalized breakdown of your gameplay, mistakes to fix, and actionable tips to improve your rank.
                </p>
                <button
                  onClick={() => setAnalyzed(true)}
                  disabled={matches.length === 0}
                  className="px-5 py-2.5 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] disabled:opacity-40 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-[#ff4655]/25"
                >
                  Analyze Gameplay
                </button>
              </div>
            ) : (
              <div className="space-y-4 text-left pt-2">
                {(() => {
                  // Deep per-match performance from match details (ACS/ADR/HS/
                  // KAST/first bloods/lobby placement), self identified by
                  // PUUID, Riot ID, or agent+K/D fallback for alt accounts.
                  const perfRows: {
                    acs: number; lobbyAcs: number; adr: number; hs: number;
                    kast: number; fk: number; fd: number; place: number;
                  }[] = [];
                  for (const m of matches) {
                    const d = details[m.matchId];
                    if (!d?.players?.length) continue;
                    const self =
                      d.players.find((pl) => selected?.puuid && pl.puuid === selected.puuid) ??
                      d.players.find(
                        (pl) => pl.riotId?.toLowerCase() === riotId.toLowerCase()
                      ) ??
                      d.players.find(
                        (pl) =>
                          m.agentId &&
                          pl.agentId === m.agentId &&
                          pl.kills === m.kills &&
                          pl.deaths === m.deaths &&
                          (m.kills > 0 || m.deaths > 0)
                      );
                    if (!self) continue;
                    perfRows.push({
                      acs: self.acs,
                      lobbyAcs:
                        d.players.reduce((sum, pl) => sum + (pl.acs || 0), 0) /
                        d.players.length,
                      adr: self.adr,
                      hs: self.hsPct,
                      kast: self.kastPct,
                      fk: self.fk,
                      fd: self.fd,
                      place:
                        [...d.players]
                          .sort((a, b) => b.score - a.score)
                          .findIndex((pl) => pl === self) + 1,
                    });
                  }
                  const mean = (xs: number[]) =>
                    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
                  const perf = perfRows.length
                    ? {
                        games: perfRows.length,
                        acs: mean(perfRows.map((r) => r.acs)),
                        lobbyAcs: mean(perfRows.map((r) => r.lobbyAcs)),
                        adr: mean(perfRows.map((r) => r.adr)),
                        hs: mean(perfRows.map((r) => r.hs)),
                        kast: mean(perfRows.map((r) => r.kast)),
                        fk: perfRows.reduce((sum, r) => sum + r.fk, 0),
                        fd: perfRows.reduce((sum, r) => sum + r.fd, 0),
                        avgPlace: mean(perfRows.map((r) => r.place)),
                        top3: perfRows.filter((r) => r.place <= 3).length,
                      }
                    : null;
                  const killSpread =
                    matches.length > 1
                      ? Math.sqrt(
                          mean(matches.map((m) => (m.kills - kills / matches.length) ** 2))
                        )
                      : 0;
                  const consistencyScore = Math.max(
                    15,
                    Math.min(100, Math.round(100 - killSpread * 7))
                  );

                  // Honest grade: winning matters most, then fragging, then
                  // lobby-relative performance. 33% WR can no longer be a B.
                  const perfBonus = perf && perf.lobbyAcs > 0
                    ? Math.max(-8, Math.min(10, (perf.acs / perf.lobbyAcs - 1) * 18))
                    : 0;
                  const score =
                    winPct * 0.45 + (Math.min(kd, 1.6) / 1.6) * 35 + perfBonus + 8;
                  const grade =
                    score >= 78
                      ? "S"
                      : score >= 66
                        ? "A"
                        : score >= 54
                          ? "B"
                          : score >= 42
                            ? "C"
                            : "D";
                  const gradeColor =
                    grade === "S"
                      ? "text-amber-300"
                      : grade === "A"
                      ? "text-emerald-400"
                      : grade === "B"
                      ? "text-sky-400"
                      : grade === "C"
                      ? "text-amber-300"
                      : "text-[#ff4655]";

                  const agentBreakdown = Object.entries(agentCounts)
                    .map(([id, count]) => {
                      const agMatches = matches.filter((m) => m.agentId === id);
                      const agWins = agMatches.filter((m) => m.won).length;
                      const agK = agMatches.reduce((s, m) => s + m.kills, 0);
                      const agD = agMatches.reduce((s, m) => s + m.deaths, 0);
                      return {
                        name: agents[id]?.name ?? "Agent",
                        icon: agents[id]?.iconUrl,
                        count,
                        wr: Math.round((agWins / count) * 100),
                        kd: agD > 0 ? (agK / agD).toFixed(2) : agK.toFixed(2),
                      };
                    })
                    .sort((a, b) => b.count - a.count || b.wr - a.wr)
                    .slice(0, 5);

                  const avgKills = kills / Math.max(1, matches.length);
                  const avgDeaths = deaths / Math.max(1, matches.length);
                  const avgAssists = assists / Math.max(1, matches.length);
                  const closeLosses = matches.filter(
                    (m) => !m.won && m.enemyScore - m.teamScore <= 3
                  );
                  const highDeathGames = matches.filter((m) => m.deaths >= 18);

                  const combatScore = Math.min(100, Math.round(kd * 52));
                  const survivalScore = Math.min(100, Math.max(25, Math.round(100 - avgDeaths * 3.2)));
                  const utilityScore = Math.min(100, Math.round(avgAssists * 11));
                  const conversionScore = Math.min(100, Math.round(winPct * 0.9 + 10));

                  const archetype =
                    avgKills >= 18 && kd >= 1.1
                      ? "High-Impact Fragger"
                      : avgAssists >= 7
                      ? "Utility & Trade Enabler"
                      : kd >= 1.0
                      ? "Balanced Flex"
                      : "Developing Anchor";

                  const bestMatch = [...matches].sort((a, b) => b.kills - a.kills)[0];
                  const worstMatch = [...matches].sort((a, b) => a.kills - b.kills)[0];
                  const bestMapName = bestMap || "your best map";
                  const worstMapName = worstMap || "your weakest map";
                  const peakMapName = bestMatch
                    ? maps[bestMatch.mapId] || bestMapName
                    : bestMapName;
                  const troughMapName = worstMatch
                    ? maps[worstMatch.mapId] || worstMapName
                    : worstMapName;
                  const plural = (n: number, word: string, pluralWord?: string) =>
                    `${n} ${n === 1 ? word : (pluralWord ?? `${word}s`)}`;

                  // Vary headline quote based on the account's actual performance profile
                  const headlineQuote =
                    kd >= 1.25 && winPct < 50
                      ? `"${kd.toFixed(2)} K/D with ${bestMatch?.kills ?? 20}+ kill peaks on ${bestMapName}, yet only ${winPct.toFixed(0)}% wins — you're winning your duels, now convert those picks into round wins."`
                      : bestMatch && worstMatch && bestMatch.kills - worstMatch.kills >= 12
                      ? `"Your crosshair has two settings: ${bestMatch.kills}-kill blockbuster on ${bestMapName} and ${worstMatch.kills}-kill horror film on ${worstMapName}. Bring the ${bestMapName} energy to every map."`
                      : winPct >= 55 && kd >= 1.1
                      ? `"${winPct.toFixed(0)}% win rate and ${kd.toFixed(2)} K/D across ${matches.length} games — you're setting the pace in ${rankTier}. Keep stacking ${bestMapName} and tightening ${worstMapName}."`
                      : avgAssists >= 6.5
                      ? `"${assists} assists across ${matches.length} matches proves you're enabling your team — pair that utility with cleaner ${kd < 1 ? "first-contact" : "post-plant"} discipline to climb."`
                      : `"${kills} kills across ${matches.length} matches (${kd.toFixed(2)} K/D) — ${
                          closeLosses.length > 0
                            ? `${closeLosses.length} close losses show you're right on the edge of a big RR streak.`
                            : `lock in your ${worstMapName} defaults to turn ${winPct.toFixed(0)}% WR into a climb.`
                        }"`;

                  const recommendedAgent =
                    kd >= 1.25 && avgAssists < 5
                      ? "Jett / Reyna (Duelist)"
                      : avgAssists >= 6
                      ? "Sova / Fade (Initiator)"
                      : agentBreakdown[0]?.name && agentBreakdown[0].wr >= 50
                      ? `${agentBreakdown[0].name} (Comfort Pick)`
                      : "Cypher / Killjoy (Sentinel)";

                  const recAgentNames = recommendedAgent
                    .split("(")[0]
                    .split("/")
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean);
                  const recAgentIcons = recAgentNames
                    .map((n) => agentIconsByName[n])
                    .filter((u): u is string => Boolean(u));

                  const tip1 =
                    kd >= 1.2
                      ? {
                          num: "TIP #1",
                          title: "CONVERT OPENING PICKS",
                          body: `With ${kd.toFixed(2)} K/D (${avgKills.toFixed(1)} K/game), your aim isn't the bottleneck. After getting first blood, call a fast site hit or regroup instead of taking a second solo 50/50.`,
                        }
                      : {
                          num: "TIP #1",
                          title: "WIN THE FIRST BULLET",
                          body: `At ${kd.toFixed(2)} K/D, tightening crosshair placement at head height and running a 10-min Deathmatch burst drill before queuing will immediately lift your duel win rate.`,
                        };

                  const tip2 = {
                    num: "TIP #2",
                    title: `STAY ALIVE ON ${worstMapName.toUpperCase()}`,
                    body: `Plan your first contact behind utility on ${worstMapName} and trade with a teammate. ${
                      highDeathGames.length > 0
                        ? `With ${plural(highDeathGames.length, "high-death game")} (18+ deaths), repositioning after first contact will cut free deaths.`
                        : `Your ${avgDeaths.toFixed(1)} deaths/game is solid — avoid dry-peeking Operator angles.`
                    }`,
                  };

                  const tip3 =
                    closeLosses.length > 0
                      ? {
                          num: "TIP #3",
                          title: "CLOSE OUT TIGHT GAMES",
                          body: `${plural(closeLosses.length, "loss", "losses")} came within 3 rounds (e.g. ${
                            maps[closeLosses[0].mapId] || closeLosses[0].mapId
                          } ${closeLosses[0].teamScore}-${closeLosses[0].enemyScore}). Tightening anti-eco spacing and post-plant crossfires flips those to wins.`,
                        }
                      : {
                          num: "TIP #3",
                          title: "LET UTILITY START FIGHTS",
                          body: `Use ${topAgent?.name || "your agent"}'s utility to clear angles and protect flanks before swinging. Playing numbers advantage after first blood will push your ${winPct.toFixed(0)}% WR higher.`,
                        };

                  // ---- Round Lab: side split, economy, detectors, swings ----
                  // Heuristic round win-probability from alive counts (inspired
                  // by winprob models; no ML, transparent formula).
                  const winProb = (aliveUs: number, aliveThem: number) =>
                    1 / (1 + Math.exp(-(aliveUs - aliveThem) * 0.95));
                  const sideStats = {
                    attack: { won: 0, total: 0 },
                    defense: { won: 0, total: 0 },
                    pistol: { won: 0, total: 0 },
                  };
                  const econBuckets: Record<string, { won: number; total: number }> = {
                    Eco: { won: 0, total: 0 },
                    Force: { won: 0, total: 0 },
                    "Full buy": { won: 0, total: 0 },
                    "Anti-eco": { won: 0, total: 0 },
                  };
                  const detectors = {
                    threwAdvantage: 0,
                    diedToEco: 0,
                    chasedAfterKill: 0,
                    untradedDeaths: 0,
                    tradeKills: 0,
                    multiKillRounds: 0,
                    clutchWins: 0,
                    exitFrags: 0,
                    deaths: 0,
                    kills: 0,
                  };
                  const swingState: {
                    kill: { map: string; round: number; swing: number } | null;
                    death: { map: string; round: number; swing: number } | null;
                  } = { kill: null, death: null };
                  for (const m of matches) {
                    const d = details[m.matchId];
                    if (!d?.players?.length || !d.rounds?.length) continue;
                    const self =
                      d.players.find((pl) => selected?.puuid && pl.puuid === selected.puuid) ??
                      d.players.find((pl) => pl.riotId?.toLowerCase() === riotId.toLowerCase()) ??
                      d.players.find(
                        (pl) => m.agentId && pl.agentId === m.agentId && pl.kills === m.kills && pl.deaths === m.deaths
                      );
                    if (!self) continue;
                    const teamOf = new Map(d.players.map((pl) => [pl.puuid, pl.teamId]));
                    const mapName = maps[m.mapId] || "Match";
                    for (const r of d.rounds) {
                      const wonRound = r.winningTeam === self.teamId;
                      const firstHalf = r.roundNum <= 12;
                      const attackingFirst = self.teamId === "Red";
                      const attacking = r.roundNum <= 24 ? (firstHalf ? attackingFirst : !attackingFirst) : null;
                      if (attacking !== null) {
                        const st = attacking ? sideStats.attack : sideStats.defense;
                        st.total++; if (wonRound) st.won++;
                      }
                      if (r.roundNum === 1 || r.roundNum === 13) {
                        sideStats.pistol.total++; if (wonRound) sideStats.pistol.won++;
                      } else {
                        const myEcon = r.economies.find((e) => e.puuid === self.puuid);
                        const loadout = myEcon?.loadoutValue ?? 0;
                        const bucket = loadout < 2000 ? "Eco" : loadout < 3900 ? "Force" : "Full buy";
                        econBuckets[bucket].total++; if (wonRound) econBuckets[bucket].won++;
                        const enemyEcon = r.economies.filter((e) => teamOf.get(e.puuid) !== self.teamId);
                        const enemyAvg = enemyEcon.length
                          ? enemyEcon.reduce((sum, e) => sum + e.loadoutValue, 0) / enemyEcon.length
                          : 0;
                        if (loadout >= 3900 && enemyAvg > 0 && enemyAvg < 2000) {
                          econBuckets["Anti-eco"].total++; if (wonRound) econBuckets["Anti-eco"].won++;
                        }
                      }
                      // Kill-sequence detectors + swing moments
                      const kills = [...(r.kills ?? [])].sort((a, b) => a.timeMs - b.timeMs);
                      const alive = new Map(d.players.map((pl) => [pl.puuid, true]));
                      const aliveCount = (team: string) =>
                        d.players.filter((pl) => pl.teamId === team && alive.get(pl.puuid)).length;
                      const enemyTeam = self.teamId === "Blue" ? "Red" : "Blue";
                      let myKillsThisRound = 0;
                      let lastMyKillMs = -Infinity;
                      let clutchSituation = false;
                      kills.forEach((k, idx) => {
                        const beforeUs = aliveCount(self.teamId);
                        const beforeThem = aliveCount(enemyTeam);
                        if (k.killerPuuid === self.puuid) {
                          detectors.kills++; myKillsThisRound++; lastMyKillMs = k.timeMs;
                          const swing = winProb(beforeUs, beforeThem - 1) - winProb(beforeUs, beforeThem);
                          if (!swingState.kill || swing > swingState.kill.swing)
                            swingState.kill = { map: mapName, round: r.roundNum, swing };
                          if (!wonRound && beforeUs <= 2 && beforeThem >= 4) detectors.exitFrags++;
                          const tradedMate = kills.some(
                            (o) => o.victimPuuid !== self.puuid && teamOf.get(o.victimPuuid) === self.teamId &&
                              o.killerPuuid === k.victimPuuid && k.timeMs - o.timeMs >= 0 && k.timeMs - o.timeMs <= 4000
                          );
                          if (tradedMate) detectors.tradeKills++;
                        }
                        if (k.victimPuuid === self.puuid) {
                          detectors.deaths++;
                          if (beforeUs >= beforeThem + 2) detectors.threwAdvantage++;
                          if (k.timeMs - lastMyKillMs <= 5000) detectors.chasedAfterKill++;
                          const killerEcon = r.economies.find((e) => e.puuid === k.killerPuuid)?.loadoutValue ?? 0;
                          const myLoadout = r.economies.find((e) => e.puuid === self.puuid)?.loadoutValue ?? 0;
                          if (killerEcon > 0 && killerEcon < 2000 && myLoadout >= 2900) detectors.diedToEco++;
                          const avenged = kills.slice(idx + 1).some(
                            (o) => o.victimPuuid === k.killerPuuid && teamOf.get(o.killerPuuid) === self.teamId &&
                              o.timeMs - k.timeMs <= 4000
                          );
                          if (!avenged) detectors.untradedDeaths++;
                          const drop = winProb(beforeUs, beforeThem) - winProb(beforeUs - 1, beforeThem);
                          if (!wonRound && (!swingState.death || drop > swingState.death.swing))
                            swingState.death = { map: mapName, round: r.roundNum, swing: drop };
                        }
                        alive.set(k.victimPuuid, false);
                        if (alive.get(self.puuid) && aliveCount(self.teamId) === 1 && aliveCount(enemyTeam) >= 2)
                          clutchSituation = true;
                      });
                      if (myKillsThisRound >= 3) detectors.multiKillRounds++;
                      if (clutchSituation && wonRound && alive.get(self.puuid)) detectors.clutchWins++;
                    }
                  }
                  const hasRoundLab = sideStats.attack.total + sideStats.defense.total > 0;

                  const strengths: string[] = [];
                  const leaks: string[] = [];
                  if (kd >= 1.15) strengths.push(`Duel conversion is a weapon: ${kd.toFixed(2)} K/D across ${matches.length} matches.`);
                  if (kd < 0.95) leaks.push(`Duel conversion is costing rounds: ${kd.toFixed(2)} K/D means most first contacts go the other way.`);
                  if (perf && perf.lobbyAcs > 0 && perf.acs >= perf.lobbyAcs * 1.1)
                    strengths.push(`Lobby impact is real: ${Math.round(perf.acs)} ACS vs ${Math.round(perf.lobbyAcs)} lobby average, top-3 in ${perf.top3}/${perf.games}.`);
                  if (perf && perf.lobbyAcs > 0 && perf.acs < perf.lobbyAcs * 0.9)
                    leaks.push(`Lobby impact is below par: ${Math.round(perf.acs)} ACS vs ${Math.round(perf.lobbyAcs)} lobby average (avg place #${perf.avgPlace.toFixed(1)}).`);
                  if (perf && perf.fk > perf.fd)
                    strengths.push(`Opening duels lean your way: ${perf.fk} first bloods vs ${perf.fd} first deaths.`);
                  if (perf && perf.fd > perf.fk)
                    leaks.push(`Opening duels leak rounds: ${perf.fd} first deaths vs ${perf.fk} first bloods — you're giving 4v5s away early.`);
                  if (perf && perf.kast >= 70)
                    strengths.push(`Round involvement is strong: ${Math.round(perf.kast)}% KAST means you're rarely a spectator.`);
                  if (perf && perf.kast < 65)
                    leaks.push(`Round involvement is thin: ${Math.round(perf.kast)}% KAST — too many rounds end without your impact.`);
                  if (perf && perf.hs >= 25)
                    strengths.push(`Headshot discipline: ${perf.hs.toFixed(1)}% HS with ${Math.round(perf.adr)} ADR.`);
                  if (perf && perf.hs < 18)
                    leaks.push(`Aim placement: ${perf.hs.toFixed(1)}% HS is low — crosshair height drills will pay off fast.`);
                  if (winPct >= 55) strengths.push(`Results back it up: ${winPct}% win rate over this stretch.`);
                  if (winPct < 45) leaks.push(`Results aren't converting: ${winPct}% win rate despite the stat line — mid/late-round decisions are the gap.`);
                  if (highDeathGames.length >= 2)
                    leaks.push(`${plural(highDeathGames.length, "high-death game")} (18+ deaths) — survival in lost rounds is bleeding economy and ult charge.`);
                  if (closeLosses.length >= 2)
                    leaks.push(`${plural(closeLosses.length, "close loss", "close losses")} within 3 rounds — anti-eco and post-plant rounds are the cheapest wins available.`);
                  if (consistencyScore < 55)
                    leaks.push(`Consistency is swingy (${consistencyScore}/100): ${bestMatch?.kills ?? 0}K peak vs ${worstMatch?.kills ?? 0}K trough.`);
                  if (consistencyScore >= 75)
                    strengths.push(`Consistency is a strength (${consistencyScore}/100) — your floor games still contribute.`);
                  const bestAgentRow = [...agentBreakdown].filter((a) => a.count >= 2).sort((a, b) => b.wr - a.wr)[0];
                  if (bestAgentRow && bestAgentRow.wr >= 60)
                    strengths.push(`${bestAgentRow.name} is a genuine comfort pick: ${bestAgentRow.wr}% WR, ${bestAgentRow.kd} K/D over ${plural(bestAgentRow.count, "game")}.`);
                  if (strengths.length === 0) strengths.push("Sample is still building — a few more matches will sharpen the read.");
                  if (leaks.length === 0) leaks.push("No glaring leaks in this sample — keep the same agent/map pool and stack games.");

                  return (
                    <>
                      {/* Crimson Headline Roast / Summary Banner */}
                      <div className="p-5 rounded-2xl bg-gradient-to-r from-[#ff4655] via-[#e83347] to-[#8f1d2c] text-white shadow-[0_16px_40px_rgba(255,70,85,0.28)] border border-white/15 flex items-center gap-3.5">
                        <div className="w-9 h-9 rounded-full bg-black/25 border border-white/20 flex items-center justify-center shrink-0 text-sm font-black">
                          “
                        </div>
                        <p className="text-sm sm:text-base font-extrabold leading-relaxed tracking-tight">
                          {headlineQuote}
                        </p>
                      </div>

                      <div className="text-center text-[11px] text-gray-500">
                        Personalized performance breakdown and improvement strategy.
                      </div>

                      {/* 2-Column Rich Breakdown: Performance Overview & Deep Dive Analysis */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                        {/* Left: Performance Overview */}
                        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] overflow-hidden">
                          <div className="px-4 py-3 border-b border-white/[0.05] flex items-center justify-between">
                            <span className="text-xs font-black text-white">Performance Overview</span>
                            <span className={`text-xs font-black px-2 py-0.5 rounded bg-white/[0.05] ${gradeColor}`}>
                              Grade {grade}
                            </span>
                          </div>
                          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="p-3 rounded-xl bg-gradient-to-b from-sky-500/[0.10] to-white/[0.02] border border-sky-400/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] space-y-1.5">
                              <div className="text-[10px] font-black uppercase tracking-wider text-sky-400">
                                AI RATING
                              </div>
                              <p className="text-xs text-gray-200 leading-relaxed">
                                {archetype} ({grade}) across {matches.length} matches with {wins} wins ({winPct.toFixed(1)}% WR) and {kd.toFixed(2)} K/D.{" "}
                                {highDeathGames.length > 0
                                  ? `${plural(highDeathGames.length, "high-death game")} (18+ deaths) kept your carry games from becoming wins.`
                                  : "Your survival discipline is keeping you competitive in most lobbies."}
                              </p>
                            </div>
                            <div className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] space-y-1.5">
                              <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200">
                                AGENT CONTEXT
                              </div>
                              <p className="text-xs text-gray-200 leading-relaxed">
                                Across {matches.length} games you averaged {avgKills.toFixed(1)} kills, {avgDeaths.toFixed(1)} deaths, and {avgAssists.toFixed(1)} assists.{" "}
                                {topAgent
                                  ? agentBreakdown[0] && agentBreakdown[0].wr >= 50
                                    ? `Your top pick ${topAgent.name} anchors your pool (${agentBreakdown[0].wr}% WR over ${plural(agentBreakdown[0].count, "game")}).`
                                    : `Your most-played agent is ${topAgent.name}, but at ${agentBreakdown[0]?.wr ?? 0}% WR over ${plural(agentBreakdown[0]?.count ?? 0, "game")} the comfort pick isn't converting — check the agent pool below for what actually wins.`
                                  : "Diversify into 1–2 comfort agents per map."}
                              </p>
                            </div>
                            <div className="p-3 rounded-xl bg-gradient-to-b from-sky-500/[0.10] to-white/[0.02] border border-sky-400/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] space-y-1.5">
                              <div className="text-[10px] font-black uppercase tracking-wider text-sky-400">
                                Recommended Agent
                              </div>
                              <p className="text-xs text-gray-200 leading-relaxed">
                                {recommendedAgent} — fits your {avgKills.toFixed(1)} K/game pace. Use utility to gather solo info so you can fight less blindly and cut deaths.
                              </p>
                            </div>
                            <div className="p-3 rounded-xl bg-white/[0.035] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] space-y-1.5">
                              <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200">
                                COMBAT CONSISTENCY
                              </div>
                              <p className="text-xs text-gray-200 leading-relaxed">
                                {bestMatch && worstMatch
                                  ? `Your fragging swings from ${bestMatch.kills}K on ${peakMapName} to ${worstMatch.kills}K on ${troughMapName} (consistency ${consistencyScore}/100).`
                                  : "Your combat output fluctuates between maps."}{" "}
                                {closeLosses.length > 0
                                  ? `${plural(closeLosses.length, "close loss", "close losses")} (within 3 rounds) show${closeLosses.length === 1 ? "s" : ""} you are one disciplined anti-eco away from climbing.`
                                  : "Lock in a consistent pre-round plan on weak maps."}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Right: Deep Dive Analysis */}
                        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] overflow-hidden">
                          <div className="px-4 py-3 border-b border-white/[0.05] flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider text-white">
                              DEEP DIVE ANALYSIS
                            </span>
                            <span className="text-[10px] font-mono text-gray-500">
                              Combat {combatScore} • Survival {survivalScore} • Util {utilityScore} • Conv {conversionScore}
                            </span>
                          </div>
                          <div className="p-4 space-y-3">
                            <div className="p-3.5 rounded-xl bg-white/[0.035] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] space-y-1.5">
                              <div className="text-[10px] font-black uppercase tracking-wider text-[#ff4655]">
                                COMBAT PROFICIENCY
                              </div>
                              <p className="text-xs text-gray-200 leading-relaxed">
                                You finished with {kills} kills, {deaths} deaths, and {assists} assists ({kd.toFixed(2)} K/D, {avgKills.toFixed(1)} K / {avgDeaths.toFixed(1)} D per game).{" "}
                                {bestMatch
                                  ? `Your peak came on ${peakMapName} (${bestMatch.kills}/${bestMatch.deaths}/${bestMatch.assists}, ${bestMatch.teamScore}-${bestMatch.enemyScore}), while your quietest game was ${troughMapName} (${worstMatch?.kills ?? 0}/${worstMatch?.deaths ?? 0}/${worstMatch?.assists ?? 0}).`
                                  : ""}{" "}
                                {mistakes[0] || "Focus on first-bullet accuracy and crosshair placement at head height before committing to sprays."}
                              </p>
                            </div>
                            <div className="p-3.5 rounded-xl bg-white/[0.035] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] space-y-1.5">
                              <div className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                                TACTICAL &amp; ECONOMIC
                              </div>
                              <p className="text-xs text-gray-200 leading-relaxed">
                                Your {assists} assists ({avgAssists.toFixed(1)}/game) and {winPct.toFixed(1)}% win rate across {matches.length} games highlight{" "}
                                {bestMap ? bestMap : "your comfort maps"} as your strongest RR generator.{" "}
                                {closeLosses.length > 0
                                  ? `${plural(closeLosses.length, "close loss", "close losses")} (within 3 rounds) show${closeLosses.length === 1 ? "s" : ""} that disciplined anti-eco spacing and post-plant crossfires would immediately flip your win rate.`
                                  : improvements[0] || "Play numbers advantage after first blood and avoid dry-peeking Operator angles."}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Deep dive: score bars, perf tiles, strengths/leaks, pools */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4 space-y-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200">
                            Skill Scores
                          </div>
                          {[
                            { label: "Combat", val: combatScore },
                            { label: "Survival", val: survivalScore },
                            { label: "Utility", val: utilityScore },
                            { label: "Conversion", val: conversionScore },
                            { label: "Consistency", val: consistencyScore },
                          ].map((row) => (
                            <div key={row.label} className="flex items-center gap-3">
                              <span className="w-24 text-[11px] font-bold text-gray-400">
                                {row.label}
                              </span>
                              <div className="h-2.5 flex-1 rounded-full bg-white/[0.06] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    row.val >= 65
                                      ? "bg-gradient-to-r from-emerald-500 to-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.45)]"
                                      : row.val >= 45
                                        ? "bg-gradient-to-r from-amber-500 to-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.4)]"
                                        : "bg-gradient-to-r from-[#d92c3c] to-[#ff6b78] shadow-[0_0_10px_rgba(255,70,85,0.4)]"
                                  }`}
                                  style={{ width: `${row.val}%` }}
                                />
                              </div>
                              <span className="w-8 text-right text-[11px] font-mono font-bold text-gray-200">
                                {row.val}
                              </span>
                            </div>
                          ))}
                          {perf ? (
                            <div className="grid grid-cols-3 gap-2 pt-1">
                              {[
                                { label: "ACS", val: `${Math.round(perf.acs)}`, sub: `lobby ${Math.round(perf.lobbyAcs)}` },
                                { label: "ADR", val: `${Math.round(perf.adr)}`, sub: "dmg / round" },
                                { label: "HS%", val: `${perf.hs.toFixed(1)}%`, sub: "headshots" },
                                { label: "KAST", val: `${Math.round(perf.kast)}%`, sub: "round impact" },
                                { label: "FIRST BLOODS", val: `${perf.fk}–${perf.fd}`, sub: "FK vs FD" },
                                { label: "LOBBY PLACE", val: `#${perf.avgPlace.toFixed(1)}`, sub: `top 3 in ${perf.top3}/${perf.games}` },
                              ].map((t) => (
                                <div
                                  key={t.label}
                                  className="p-3.5 rounded-xl bg-white/[0.035] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] text-center"
                                >
                                  <div className="text-xl font-black text-white font-mono tracking-tight">{t.val}</div>
                                  <div className="text-[8px] font-bold text-gray-500 mt-0.5">{t.label}</div>
                                  <div className="text-[9px] text-gray-600">{t.sub}</div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-gray-500">
                              Match-detail stats (ACS/ADR/HS/KAST) unavailable for this
                              account right now — analysis is based on scoreboard data.
                            </p>
                          )}
                        </div>

                        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-400 mb-2">
                              What's Working
                            </div>
                            <ul className="space-y-2">
                              {strengths.slice(0, 4).map((t) => (
                                <li key={t} className="text-xs text-gray-200 leading-relaxed flex gap-2">
                                  <span className="text-emerald-400 font-black">+</span>
                                  <span>{t}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="text-[10px] font-black uppercase tracking-wider text-[#ff7885] mb-2">
                              What's Leaking
                            </div>
                            <ul className="space-y-2">
                              {leaks.slice(0, 4).map((t) => (
                                <li key={t} className="text-xs text-gray-200 leading-relaxed flex gap-2">
                                  <span className="text-[#ff4655] font-black">−</span>
                                  <span>{t}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
                          <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200 mb-3">
                            Agent Pool
                          </div>
                          <div className="space-y-2">
                            {agentBreakdown.map((a) => (
                              <div key={a.name} className="flex items-center gap-3">
                                {a.icon && (
                                  <img src={a.icon} alt={a.name} className="w-9 h-9 rounded-lg object-cover border border-white/15 shadow" />
                                )}
                                <span className="w-24 text-xs font-extrabold text-white truncate">{a.name}</span>
                                <div className="h-2.5 flex-1 rounded-full bg-white/[0.06] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${a.wr >= 50 ? "bg-gradient-to-r from-emerald-500 to-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.45)]" : "bg-gradient-to-r from-[#d92c3c] to-[#ff6b78] shadow-[0_0_10px_rgba(255,70,85,0.4)]"}`}
                                    style={{ width: `${a.wr}%` }}
                                  />
                                </div>
                                <span className="text-[11px] font-mono text-gray-300 w-36 text-right whitespace-nowrap">
                                  {a.wr}% WR • {a.kd} K/D • {a.count}g
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
                          <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200 mb-3">
                            Map Pool
                          </div>
                          <div className="space-y-2">
                            {sortedMaps.slice(0, 5).map(([name, st]) => {
                              const wr = Math.round((st.wins / st.total) * 100);
                              return (
                                <div key={name} className="flex items-center gap-3">
                                  <span className="w-24 text-xs font-extrabold text-white truncate">{name}</span>
                                  <div className="h-2.5 flex-1 rounded-full bg-white/[0.06] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)] overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${wr >= 50 ? "bg-gradient-to-r from-emerald-500 to-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.45)]" : "bg-gradient-to-r from-[#d92c3c] to-[#ff6b78] shadow-[0_0_10px_rgba(255,70,85,0.4)]"}`}
                                      style={{ width: `${wr}%` }}
                                    />
                                  </div>
                                  <span className="text-[11px] font-mono text-gray-300 w-36 text-right whitespace-nowrap">
                                    {wr}% WR • {st.wins}W–{st.total - st.wins}L
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Round Lab: side/economy/detectors/swings + benchmark radar */}
                      {hasRoundLab && (
                        <>
                        <div className="flex items-baseline gap-3 pt-2">
                          <h3 className="text-lg font-black tracking-tight text-white">Round Lab</h3>
                          <span className="text-[11px] text-gray-500">
                            Side split, economy, habits, swing moments &amp; benchmark radar from your recent matches
                          </span>
                        </div>
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                          <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
                            <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200 mb-3">
                              Side Split & Economy
                            </div>
                            <div className="space-y-2.5">
                              {[
                                { label: "Attack", ...sideStats.attack },
                                { label: "Defense", ...sideStats.defense },
                                { label: "Pistol rounds", ...sideStats.pistol },
                                ...Object.entries(econBuckets).map(([label, v]) => ({ label, ...v })),
                              ]
                                .filter((row) => row.total > 0)
                                .map((row) => {
                                  const wr = Math.round((row.won / row.total) * 100);
                                  return (
                                    <div key={row.label} className="flex items-center gap-3">
                                      <span className="w-24 text-[11px] font-bold text-white">{row.label}</span>
                                      <div className="h-2.5 flex-1 rounded-full bg-white/[0.06] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)] overflow-hidden">
                                        <div
                                          className={`h-full rounded-full ${wr >= 50 ? "bg-gradient-to-r from-emerald-500 to-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.45)]" : "bg-gradient-to-r from-[#d92c3c] to-[#ff6b78] shadow-[0_0_10px_rgba(255,70,85,0.4)]"}`}
                                          style={{ width: `${wr}%` }}
                                        />
                                      </div>
                                      <span className="text-[11px] font-mono text-gray-400 w-24 text-right">
                                        {wr}% • {row.won}/{row.total}
                                      </span>
                                    </div>
                                  );
                                })}
                            </div>
                            <div className="flex items-center gap-1.5 mt-4">
                              <span className="text-[10px] font-bold text-gray-500 mr-1">FORM</span>
                              {matches.slice(0, 10).map((m) => (
                                <span
                                  key={m.matchId}
                                  title={`${maps[m.mapId] ?? ""} ${m.teamScore}-${m.enemyScore}`}
                                  className={`w-5 h-5 rounded-md text-[9px] font-black flex items-center justify-center ${
                                    m.teamScore === m.enemyScore
                                      ? "bg-white/10 text-gray-300"
                                      : m.won
                                        ? "bg-emerald-500/20 text-emerald-300"
                                        : "bg-[#ff4655]/20 text-[#ff9aa4]"
                                  }`}
                                >
                                  {m.teamScore === m.enemyScore ? "D" : m.won ? "W" : "L"}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
                            <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200 mb-3">
                              Habit Detectors
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              {[
                                { label: "Threw advantage", val: detectors.threwAdvantage, bad: true, hint: "died up 2+" },
                                { label: "Died to eco", val: detectors.diedToEco, bad: true, hint: "full buy vs eco" },
                                { label: "Chased after kill", val: detectors.chasedAfterKill, bad: true, hint: "died <5s after frag" },
                                { label: "Untraded deaths", val: detectors.untradedDeaths, bad: true, hint: detectors.deaths ? `${Math.round((detectors.untradedDeaths / detectors.deaths) * 100)}% of deaths` : "" },
                                { label: "Trade kills", val: detectors.tradeKills, bad: false, hint: "avenged a teammate" },
                                { label: "3K+ rounds", val: detectors.multiKillRounds, bad: false, hint: "multi-kill rounds" },
                                { label: "Clutch wins", val: detectors.clutchWins, bad: false, hint: "last alive vs 2+" },
                                { label: "Exit frags", val: detectors.exitFrags, bad: true, hint: "low-impact kills" },
                              ].map((t) => (
                                <div key={t.label} className={`p-3.5 rounded-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] ${t.bad ? "bg-gradient-to-b from-[#ff4655]/[0.09] to-white/[0.02] border-[#ff4655]/20" : "bg-gradient-to-b from-emerald-400/[0.09] to-white/[0.02] border-emerald-400/20"}`}>
                                  <div className={`text-2xl font-black font-mono tracking-tight ${t.val === 0 ? "text-gray-500" : t.bad ? "text-[#ff9aa4]" : "text-emerald-300"}`}>
                                    {t.val}
                                  </div>
                                  <div className="text-[10px] font-extrabold text-gray-200 uppercase tracking-wider mt-0.5">{t.label}</div>
                                  <div className="text-[10px] text-gray-500">{t.hint}</div>
                                </div>
                              ))}
                            </div>
                            {(swingState.kill || swingState.death) && (
                              <div className="mt-3 space-y-1.5 text-[11px] leading-relaxed">
                                {swingState.kill && (
                                  <p className="text-gray-300">
                                    <span className="text-emerald-300 font-bold">Biggest swing kill:</span>{" "}
                                    {swingState.kill.map} round {swingState.kill.round} — swung round win chance by{" "}
                                    {Math.round(swingState.kill.swing * 100)}%.
                                  </p>
                                )}
                                {swingState.death && (
                                  <p className="text-gray-300">
                                    <span className="text-[#ff9aa4] font-bold">Costliest death:</span>{" "}
                                    {swingState.death.map} round {swingState.death.round} — win chance dropped{" "}
                                    {Math.round(swingState.death.swing * 100)}% and the round was lost.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
                            <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200 mb-1">
                              Benchmark Radar
                            </div>
                            <p className="text-[10px] text-gray-600 mb-2">You vs solid-rank benchmark</p>
                            {(() => {
                              const axes = [
                                { label: "ACS", you: perf ? perf.acs / 260 : 0, bench: 200 / 260 },
                                { label: "ADR", you: perf ? perf.adr / 160 : 0, bench: 130 / 160 },
                                { label: "HS%", you: perf ? perf.hs / 38 : 0, bench: 25 / 38 },
                                { label: "KAST", you: perf ? perf.kast / 100 : 0, bench: 0.72 },
                                { label: "K/D", you: kd / 1.7, bench: 1.05 / 1.7 },
                                { label: "Util", you: avgAssists / 8, bench: 4.5 / 8 },
                              ];
                              const cx = 110, cy = 96, R = 72;
                              const pt = (i: number, v: number) => {
                                const a = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
                                const r = R * Math.max(0.04, Math.min(1, v));
                                return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
                              };
                              return (
                                <svg viewBox="0 0 220 192" className="w-full max-w-[330px] mx-auto">
                                  {[0.33, 0.66, 1].map((ring) => (
                                    <polygon
                                      key={ring}
                                      points={axes.map((_, i) => pt(i, ring)).join(" ")}
                                      fill="none"
                                      stroke="rgba(255,255,255,0.08)"
                                    />
                                  ))}
                                  <polygon
                                    points={axes.map((a, i) => pt(i, a.bench)).join(" ")}
                                    fill="rgba(56,189,248,0.12)"
                                    stroke="#38bdf8"
                                    strokeWidth="1.5"
                                  />
                                  <polygon
                                    points={axes.map((a, i) => pt(i, a.you)).join(" ")}
                                    fill="rgba(255,70,85,0.25)"
                                    stroke="#ff4655"
                                    strokeWidth="2"
                                  />
                                  {axes.map((a, i) => {
                                    const ang = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
                                    return (
                                      <text
                                        key={a.label}
                                        x={cx + (R + 16) * Math.cos(ang)}
                                        y={cy + (R + 16) * Math.sin(ang) + 3}
                                        textAnchor="middle"
                                        fontSize="9"
                                        fontWeight="700"
                                        fill="#9ca0af"
                                      >
                                        {a.label}
                                      </text>
                                    );
                                  })}
                                </svg>
                              );
                            })()}
                            <div className="flex justify-center gap-4 text-[10px] font-bold">
                              <span className="text-[#ff7885]">■ You</span>
                              <span className="text-sky-400">■ Benchmark</span>
                            </div>
                          </div>
                        </div>
                        </>
                      )}

                      {/* Bottom Row: Shareable Card Preview + Actionable Tips */}
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                        {/* Left: Shareable Card Preview */}
                        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4 flex flex-col justify-between gap-3">
                          <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200">
                            SHAREABLE CARD PREVIEW
                          </div>
                          <div className="rounded-xl overflow-hidden border border-[#ff4655]/40 bg-[#111722] shadow-xl">
                            {/* Crimson Header */}
                            <div className="bg-[#ff4655] px-3.5 py-2.5 flex items-center justify-between text-white">
                              <div>
                                <div className="text-[8px] font-bold uppercase tracking-wider opacity-90">
                                  Get your Analysis At
                                </div>
                                <div className="text-sm font-black italic tracking-tight leading-none">
                                  VALET AI
                                </div>
                                <div className="text-[8px] font-bold opacity-85 mt-0.5">
                                  Matches Analyzed: {matches.length}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] font-black uppercase">{riotId}</div>
                                <div className="text-[8px] opacity-85">{rankTier}{rankDiv ? ` ${rankDiv}` : ""}</div>
                              </div>
                            </div>

                            <div className="p-3 space-y-2.5">
                              {/* Quote Box */}
                              <div className="p-2.5 rounded-lg bg-[#b84a56]/75 border border-white/75 text-[9px] italic font-semibold text-white text-center leading-relaxed">
                                {headlineQuote}
                              </div>

                              {/* Rank + Top Agent */}
                              <div className="grid grid-cols-3 gap-1.5 p-2.5 rounded-lg bg-[#0b0f17] border border-[#ff4655]/30 text-center">
                                <div className="flex flex-col items-center gap-1">
                                  <div className="text-[7px] font-black text-[#ff4655] uppercase">CURRENT RANK</div>
                                  <div className="text-[9px] font-bold text-white">{rankTier} {rankDiv || ""}</div>
                                  {getRankIconUrl(rankTier, rankDiv) && (
                                    <img src={getRankIconUrl(rankTier, rankDiv)!} alt={rankTier} className="w-8 h-8 object-contain" />
                                  )}
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                  <div className="text-[7px] font-black text-[#ff4655] uppercase">PEAK RANK</div>
                                  <div className="text-[9px] font-bold text-white">{peakTier} {peakDiv || ""}</div>
                                  {getRankIconUrl(peakTier, peakDiv) && (
                                    <img src={getRankIconUrl(peakTier, peakDiv)!} alt={peakTier} className="w-8 h-8 object-contain" />
                                  )}
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                  <div className="text-[7px] font-black text-[#ff4655] uppercase">TOP AGENT</div>
                                  <div className="text-[9px] font-bold text-white truncate">{topAgent?.name || "Flex"}</div>
                                  {topAgent?.iconUrl && (
                                    <img
                                      src={topAgent.iconUrl}
                                      alt={topAgent.name}
                                      className="w-8 h-8 rounded object-cover border border-white/20"
                                    />
                                  )}
                                </div>
                              </div>

                              {/* 3x2 Stat Grid */}
                              <div className="grid grid-cols-3 gap-1.5 text-center">
                                <div className="p-1.5 rounded bg-[#0b0f17] border border-[#ff4655]/30">
                                  <div className="text-[7px] font-black text-[#ff4655]">K/D RATIO</div>
                                  <div className="text-[10px] font-black text-white">{kd.toFixed(2)}</div>
                                </div>
                                <div className="p-1.5 rounded bg-[#0b0f17] border border-[#ff4655]/30">
                                  <div className="text-[7px] font-black text-[#ff4655]">MATCHES</div>
                                  <div className="text-[10px] font-black text-white">{matches.length}</div>
                                </div>
                                <div className="p-1.5 rounded bg-[#0b0f17] border border-[#ff4655]/30">
                                  <div className="text-[7px] font-black text-[#ff4655]">AVG KILLS</div>
                                  <div className="text-[10px] font-black text-white">{avgKills.toFixed(1)}</div>
                                </div>
                                <div className="p-1.5 rounded bg-[#0b0f17] border border-[#ff4655]/30">
                                  <div className="text-[7px] font-black text-[#ff4655]">WIN RATE</div>
                                  <div className="text-[10px] font-black text-white">{winPct.toFixed(1)}%</div>
                                </div>
                                <div className="relative overflow-hidden p-1.5 rounded bg-[#0b0f17] border border-emerald-500/40">
                                  {mapSplashes[bestMapName] && (
                                    <div
                                      className="absolute inset-0 bg-cover bg-center opacity-35 pointer-events-none"
                                      style={{ backgroundImage: `url(${mapSplashes[bestMapName]})` }}
                                    />
                                  )}
                                  <div className="relative z-10">
                                    <div className="text-[7px] font-black text-emerald-400">BEST MAP</div>
                                    <div className="text-[10px] font-black text-white truncate">{bestMapName}</div>
                                  </div>
                                </div>
                                <div className="relative overflow-hidden p-1.5 rounded bg-[#0b0f17] border border-[#ff4655]/40">
                                  {mapSplashes[worstMapName] && (
                                    <div
                                      className="absolute inset-0 bg-cover bg-center opacity-35 pointer-events-none"
                                      style={{ backgroundImage: `url(${mapSplashes[worstMapName]})` }}
                                    />
                                  )}
                                  <div className="relative z-10">
                                    <div className="text-[7px] font-black text-[#ff4655]">WORST MAP</div>
                                    <div className="text-[10px] font-black text-white truncate">{worstMapName}</div>
                                  </div>
                                </div>
                              </div>

                              {/* Recommended Agent */}
                              <div className="p-2 rounded-lg bg-[#0b0f17] border border-[#ff4655]/30 text-center">
                                <div className="text-[7px] font-black text-[#ff4655] uppercase">RECOMMENDED AGENT &amp; ROLE</div>
                                <div className="mt-1 flex items-center justify-center gap-1.5">
                                  {recAgentIcons.map((u, idx) => (
                                    <img
                                      key={idx}
                                      src={u}
                                      alt=""
                                      className="w-5 h-5 rounded object-cover border border-white/15 shrink-0"
                                    />
                                  ))}
                                  <span className="text-[9px] font-bold text-white">{recommendedAgent}</span>
                                </div>
                              </div>

                              {/* 3 Key Insights */}
                              <div className="pt-1">
                                <div className="text-[8px] font-black text-[#ff4655] text-center uppercase mb-1.5">
                                  3 KEY INSIGHTS
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
                                  {[tip1, tip2, tip3].map((t, idx) => (
                                    <div key={t.num} className="p-1.5 rounded bg-[#0b0f17] border border-[#ff4655]/30 flex items-center gap-1">
                                      <span className="w-3.5 h-3.5 rounded-full bg-[#ff4655] text-white text-[7px] font-black flex items-center justify-center shrink-0">
                                        {idx + 1}
                                      </span>
                                      <span className="text-[7px] font-bold text-white leading-tight line-clamp-2">
                                        {t.title}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>

                          <button
                            onClick={async () => {
                              const canvas = document.createElement("canvas");
                              canvas.width = 800;
                              canvas.height = 950;
                              const ctx = canvas.getContext("2d");
                              if (!ctx) return;

                              const loadImg = async (url?: string | null) => {
                                if (!url) return null;
                                try {
                                  const dataUrl = await invoke<string>("fetch_image_data_url", { url });
                                  return await new Promise<HTMLImageElement | null>((resolve) => {
                                    const img = new Image();
                                    img.onload = () => resolve(img);
                                    img.onerror = () => resolve(null);
                                    img.src = dataUrl;
                                  });
                                } catch {
                                  return null;
                                }
                              };

                              const [agentImg, curRankImg, peakRankImg, bestMapImg, worstMapImg, ...recImgs] = await Promise.all([
                                loadImg(topAgent?.iconUrl),
                                loadImg(getRankIconUrl(rankTier, rankDiv)),
                                loadImg(getRankIconUrl(peakTier, peakDiv)),
                                loadImg(mapSplashes[bestMapName]),
                                loadImg(mapSplashes[worstMapName]),
                                ...recAgentIcons.map((u) => loadImg(u)),
                              ]);

                              // Background
                              ctx.fillStyle = "#111722";
                              ctx.fillRect(0, 0, 800, 950);

                              // Crimson Header
                              ctx.fillStyle = "#ff4655";
                              ctx.fillRect(0, 0, 800, 110);
                              ctx.fillStyle = "#ffffff";
                              ctx.font = "bold 16px sans-serif";
                              ctx.fillText("Get your Analysis At", 32, 34);
                              ctx.font = "900 italic 34px sans-serif";
                              ctx.fillText("VALET AI", 32, 72);
                              ctx.font = "bold 15px sans-serif";
                              ctx.fillText(`Matches Analyzed: ${matches.length}`, 32, 96);

                              ctx.textAlign = "right";
                              ctx.font = "900 22px sans-serif";
                              ctx.fillText(riotId, 768, 52);
                              ctx.font = "bold 15px sans-serif";
                              ctx.fillText(`${rankTier}${rankDiv ? ` ${rankDiv}` : ""} • Grade ${grade}`, 768, 78);
                              ctx.textAlign = "left";

                              // Quote box
                              ctx.fillStyle = "rgba(184, 74, 86, 0.78)";
                              ctx.strokeStyle = "rgba(255,255,255,0.85)";
                              ctx.lineWidth = 2;
                              ctx.beginPath();
                              ctx.roundRect(32, 136, 736, 120, 14);
                              ctx.fill();
                              ctx.stroke();

                              ctx.fillStyle = "#ffffff";
                              ctx.font = "italic bold 17px sans-serif";
                              const words = headlineQuote.split(" ");
                              let line = "";
                              let y = 176;
                              for (const w of words) {
                                const test = line + w + " ";
                                if (ctx.measureText(test).width > 690) {
                                  ctx.fillText(line.trim(), 56, y);
                                  line = w + " ";
                                  y += 26;
                                } else {
                                  line = test;
                                }
                              }
                              if (line.trim()) ctx.fillText(line.trim(), 56, y);

                              // Rank & Top Agent Box
                              ctx.fillStyle = "#0b0f17";
                              ctx.strokeStyle = "rgba(255,70,85,0.45)";
                              ctx.beginPath();
                              ctx.roundRect(32, 280, 736, 145, 14);
                              ctx.fill();
                              ctx.stroke();

                              const cols = [
                                { label: "CURRENT RANK", val: `${rankTier} ${rankDiv || ""}`, img: curRankImg },
                                { label: "PEAK RANK", val: `${peakTier} ${peakDiv || ""}`, img: peakRankImg },
                                { label: "TOP AGENT", val: topAgent?.name || "Flex", img: agentImg },
                              ];
                              cols.forEach((c, i) => {
                                const cx = 154 + i * 245;
                                ctx.textAlign = "center";
                                ctx.fillStyle = "#ff4655";
                                ctx.font = "900 14px sans-serif";
                                ctx.fillText(c.label, cx, 308);
                                ctx.fillStyle = "#ffffff";
                                ctx.font = "bold 20px sans-serif";
                                ctx.fillText(c.val, cx, 336);
                                if (c.img) {
                                  ctx.drawImage(c.img, cx - 32, 348, 64, 64);
                                }
                              });

                              // 3x2 Stat Grid
                              const statsGrid = [
                                { label: "K/D RATIO", val: kd.toFixed(2), border: "rgba(255,70,85,0.45)", color: "#ff4655", bgImg: null },
                                { label: "MATCHES", val: `${matches.length}`, border: "rgba(255,70,85,0.45)", color: "#ff4655", bgImg: null },
                                { label: "AVG KILLS", val: avgKills.toFixed(1), border: "rgba(255,70,85,0.45)", color: "#ff4655", bgImg: null },
                                { label: "WIN RATE", val: `${winPct.toFixed(1)}%`, border: "rgba(255,70,85,0.45)", color: "#ff4655", bgImg: null },
                                { label: "BEST MAP", val: bestMapName, border: "rgba(16,185,129,0.55)", color: "#34d399", bgImg: bestMapImg },
                                { label: "WORST MAP", val: worstMapName, border: "rgba(255,70,85,0.55)", color: "#ff4655", bgImg: worstMapImg },
                              ];
                              statsGrid.forEach((s, i) => {
                                const col = i % 3;
                                const row = Math.floor(i / 3);
                                const sx = 32 + col * 252;
                                const sy = 445 + row * 102;
                                ctx.fillStyle = "#0b0f17";
                                ctx.strokeStyle = s.border;
                                ctx.beginPath();
                                ctx.roundRect(sx, sy, 232, 88, 12);
                                ctx.fill();
                                if (s.bgImg) {
                                  ctx.save();
                                  ctx.beginPath();
                                  ctx.roundRect(sx, sy, 232, 88, 12);
                                  ctx.clip();
                                  ctx.globalAlpha = 0.35;
                                  ctx.drawImage(s.bgImg, sx, sy, 232, 88);
                                  ctx.restore();
                                }
                                ctx.stroke();
                                ctx.textAlign = "center";
                                ctx.fillStyle = s.color;
                                ctx.font = "900 13px sans-serif";
                                ctx.fillText(s.label, sx + 116, sy + 32);
                                ctx.fillStyle = "#ffffff";
                                ctx.font = "900 24px sans-serif";
                                ctx.fillText(s.val, sx + 116, sy + 66);
                              });

                              // Recommended Agent
                              ctx.fillStyle = "#0b0f17";
                              ctx.strokeStyle = "rgba(255,70,85,0.45)";
                              ctx.beginPath();
                              ctx.roundRect(32, 645, 736, 95, 14);
                              ctx.fill();
                              ctx.stroke();
                              ctx.textAlign = "center";
                              ctx.fillStyle = "#ff4655";
                              ctx.font = "900 14px sans-serif";
                              ctx.fillText("RECOMMENDED AGENT & ROLE", 400, 676);
                              ctx.font = "bold 20px sans-serif";
                              const validRecImgs = recImgs.filter((im): im is HTMLImageElement => Boolean(im));
                              const textW = ctx.measureText(recommendedAgent).width;
                              const iconsW = validRecImgs.length * 38;
                              const startX = 400 - (textW + iconsW) / 2;
                              validRecImgs.forEach((im, idx) => {
                                ctx.drawImage(im, startX + idx * 38, 692, 30, 30);
                              });
                              ctx.textAlign = "left";
                              ctx.fillStyle = "#ffffff";
                              ctx.fillText(recommendedAgent, startX + iconsW + (validRecImgs.length > 0 ? 6 : 0), 714);
                              ctx.textAlign = "center";

                              // 3 Key Insights
                              ctx.fillStyle = "#ff4655";
                              ctx.font = "900 16px sans-serif";
                              ctx.fillText("3 KEY INSIGHTS", 400, 778);
                              ctx.strokeStyle = "rgba(255,70,85,0.45)";
                              ctx.lineWidth = 1.5;
                              ctx.beginPath();
                              ctx.moveTo(32, 792);
                              ctx.lineTo(768, 792);
                              ctx.stroke();
                              [tip1, tip2, tip3].forEach((t, i) => {
                                const tx = 32 + i * 252;
                                ctx.fillStyle = "#0b0f17";
                                ctx.strokeStyle = "rgba(255,70,85,0.45)";
                                ctx.lineWidth = 2;
                                ctx.beginPath();
                                ctx.roundRect(tx, 810, 232, 92, 12);
                                ctx.fill();
                                ctx.stroke();
                                ctx.fillStyle = "#ff4655";
                                ctx.beginPath();
                                ctx.arc(tx + 28, 842, 13, 0, Math.PI * 2);
                                ctx.fill();
                                ctx.fillStyle = "#ffffff";
                                ctx.textAlign = "center";
                                ctx.font = "900 13px sans-serif";
                                ctx.fillText(`${i + 1}`, tx + 28, 847);
                                ctx.textAlign = "left";
                                ctx.font = "bold 13px sans-serif";
                                const tWords = t.title.split(" ");
                                let tLine = "";
                                let ty = 846;
                                for (const w of tWords) {
                                  const test = tLine + w + " ";
                                  if (ctx.measureText(test).width > 165 && tLine) {
                                    ctx.fillText(tLine.trim(), tx + 48, ty);
                                    tLine = w + " ";
                                    ty += 18;
                                  } else {
                                    tLine = test;
                                  }
                                }
                                if (tLine.trim()) ctx.fillText(tLine.trim(), tx + 48, ty);
                              });

                              const safeName = (gn || "player").replace(/[^a-zA-Z0-9_-]/g, "_");
                              const filename = `${safeName}_ai_coach_card.png`;
                              const dataUrl = canvas.toDataURL("image/png");
                              invoke<string>("save_card_png", { filename, base64Data: dataUrl })
                                .then((savedPath) => {
                                  if (savedPath && savedPath !== "Cancelled") {
                                    setSavedNotice(`Saved to ${savedPath}`);
                                    setTimeout(() => setSavedNotice(null), 4000);
                                  }
                                })
                                .catch(() => {
                                  const link = document.createElement("a");
                                  link.download = filename;
                                  link.href = dataUrl;
                                  link.click();
                                });
                            }}
                            className="w-full py-2 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] text-white text-[11px] font-black uppercase tracking-wider transition-colors"
                          >
                            {savedNotice ? savedNotice : "Download Card (.PNG)"}
                          </button>
                        </div>

                        {/* Right: Actionable Tips (3 side-by-side cards filling height) */}
                        <div className="lg:col-span-2 rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-5 flex flex-col gap-4">
                          <div className="flex items-center justify-between">
                            <div className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-2">
                              <span>⚡</span> ACTIONABLE TIPS
                            </div>
                            <span className="text-[11px] text-gray-500 font-semibold">
                              Tailored to your last {matches.length} matches
                            </span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                            {[
                              { ...tip1, icon: "🎯" },
                              { ...tip2, icon: "🛡️" },
                              { ...tip3, icon: "⚡" },
                            ].map((tip) => (
                              <div
                                key={tip.num}
                                className="p-4 rounded-xl bg-[#0d0e14] border border-white/[0.06] hover:border-amber-400/40 hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between gap-3 shadow-lg"
                              >
                                <div className="space-y-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="px-2.5 py-0.5 rounded bg-amber-400 text-black text-[10px] font-black uppercase tracking-wider">
                                      {tip.num}
                                    </span>
                                    <span className="text-base">{tip.icon}</span>
                                  </div>
                                  <div className="text-sm font-black text-white uppercase tracking-wide leading-snug">
                                    {tip.title}
                                  </div>
                                  <p className="text-xs text-gray-300 leading-relaxed">
                                    {tip.body}
                                  </p>
                                </div>
                                <div className="pt-2 border-t border-white/[0.05] text-[10px] font-semibold text-amber-400/80 uppercase tracking-wider">
                                  Focus Next Queue →
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function AiBattlepassView() {
  const [currentTier, setCurrentTier] = useState(25);
  const [daysLeft, setDaysLeft] = useState(30);
  const targetTier = 50;
  const remainingTiers = Math.max(0, targetTier - currentTier);
  const xpNeeded = remainingTiers * 18000;
  const dailyXp = Math.ceil(xpNeeded / Math.max(1, daysLeft));
  const gamesPerDay = (dailyXp / 4200).toFixed(1);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <PageHero
        badge="PRO UNLOCKED • BATTLEPASS"
        badgeVariant="pro"
        title="Battlepass."
        subtitle="AI Battlepass planner — exact daily XP and match pace to finish Tier 50."
      />
      <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5">
            <span className="text-xs font-bold text-gray-300">
              Current Tier ({currentTier} / 50)
            </span>
            <input
              type="range"
              min={1}
              max={50}
              value={currentTier}
              onChange={(e) => setCurrentTier(Number(e.target.value))}
              className="w-full accent-[#ff4655]"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-bold text-gray-300">Days Remaining ({daysLeft}d)</span>
            <input
              type="range"
              min={1}
              max={60}
              value={daysLeft}
              onChange={(e) => setDaysLeft(Number(e.target.value))}
              className="w-full accent-[#ff4655]"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2">
          <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.05]">
            <div className="text-[10px] uppercase font-bold text-gray-500">Est. XP Needed</div>
            <div className="text-xl font-black text-white mt-1">{xpNeeded.toLocaleString()} XP</div>
          </div>
          <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.05]">
            <div className="text-[10px] uppercase font-bold text-gray-500">Daily XP Pace</div>
            <div className="text-xl font-black text-amber-300 mt-1">{dailyXp.toLocaleString()} XP/day</div>
          </div>
          <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.05]">
            <div className="text-[10px] uppercase font-bold text-gray-500">Games Per Day</div>
            <div className="text-xl font-black text-emerald-400 mt-1 flex items-center gap-1.5">
              <Award className="w-4 h-4" />
              {gamesPerDay} games/day
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProgressionView({ activeAccount }: AccountAwareProps) {
  const [tab, setTab] = useState<"bp" | "missions" | "account">("bp");
  const [chapter, setChapter] = useState(10);
  const [selectedTier, setSelectedTier] = useState<number | null>(null);
  const [bpTier, setBpTier] = useState(49);
  const [bpXp, setBpXp] = useState(12300);
  const [bpXpNeeded, setBpXpNeeded] = useState(38000);
  const [bpName, setBpName] = useState("Season 2026 // Act VI");
  const [chapters, setChapters] = useState<
    { name: string; type: string; uuid: string; xp: number; icon: string | null }[][]
  >([]);
  const [recentXpMatches, setRecentXpMatches] = useState<MatchHistoryEntry[]>([]);
  const [expandedWeekSet, setExpandedWeekSet] = useState<number>(0);

  const level = activeAccount?.overview?.level ?? 0;
  const xpPct = Math.round((activeAccount?.overview?.xpProgress ?? 0) * 100);
  const rankTier = activeAccount?.overview?.rank?.tier ?? "Unranked";
  const rankDiv = activeAccount?.overview?.rank?.division ?? 0;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let contractId = "";
        if (activeAccount?.profileId) {
          const prog = await invoke<{
            contractId: string;
            tier: number;
            xpTowardsNext: number;
          }>("fetch_battlepass", {
            profileId: activeAccount.profileId,
            fallbackRegion: activeAccount.region ?? null,
          });
          if (!cancelled && prog.tier > 0) {
            setBpTier(prog.tier);
            setBpXp(prog.xpTowardsNext);
            contractId = prog.contractId;
            setChapter(Math.min(10, Math.max(1, Math.ceil((prog.tier + 1) / 5))));
          }
        }

        const cRes = await fetch("https://valorant-api.com/v1/contracts");
        const cJson = await cRes.json();
        const allContracts: any[] = cJson.data ?? [];
        const bpContract =
          allContracts.find((c) => c.uuid === contractId) ||
          allContracts.filter((c) => c.content?.relationType === "Season").pop();

        if (!cancelled && bpContract?.content?.chapters) {
          setBpName(bpContract.displayName || "Battlepass");
          const rawChapters: any[] = bpContract.content.chapters.slice(0, 11);
          const resolvedChapters = await Promise.all(
            rawChapters.map(async (ch: any) => {
              const levels: any[] = ch.levels ?? [];
              return Promise.all(
                levels.map(async (lv: any) => {
                  const r = lv.reward ?? {};
                  const rType = r.type ?? "";
                  const rUuid = r.uuid ?? "";
                  let name = rType;
                  let icon: string | null = null;
                  try {
                    if (rType === "EquippableSkinLevel") {
                      const d = await fetch(
                        `https://valorant-api.com/v1/weapons/skinlevels/${rUuid}`
                      ).then((x) => x.json());
                      name = d.data?.displayName || "Weapon Skin";
                      icon = d.data?.displayIcon || null;
                    } else if (rType === "Spray") {
                      const d = await fetch(
                        `https://valorant-api.com/v1/sprays/${rUuid}`
                      ).then((x) => x.json());
                      name = d.data?.displayName || "Spray";
                      icon = d.data?.fullTransparentIcon || d.data?.displayIcon || null;
                    } else if (rType === "EquippableCharmLevel") {
                      const d = await fetch(
                        `https://valorant-api.com/v1/buddies/levels/${rUuid}`
                      ).then((x) => x.json());
                      name = d.data?.displayName || "Gun Buddy";
                      icon = d.data?.displayIcon || null;
                    } else if (rType === "PlayerCard") {
                      const d = await fetch(
                        `https://valorant-api.com/v1/playercards/${rUuid}`
                      ).then((x) => x.json());
                      name = d.data?.displayName || "Player Card";
                      icon = d.data?.smallArt || d.data?.displayIcon || null;
                    } else if (rType === "Currency") {
                      name = `${r.amount ?? 10} Radianite Points`;
                      icon =
                        "https://media.valorant-api.com/currencies/e59aa87c-4cbf-517a-5983-6e81511be9b7/displayicon.png";
                    } else if (rType === "Totem") {
                      const d = await fetch(
                        `https://valorant-api.com/v1/flex/${rUuid}`
                      ).then((x) => x.json());
                      name = d.data?.displayName || "Flex";
                      icon = d.data?.displayIcon || null;
                    } else if (rType === "Title") {
                      name = "Player Title";
                    }
                  } catch {}
                  return {
                    name,
                    type: rType,
                    uuid: rUuid,
                    xp: lv.xp ?? 20000,
                    icon,
                  };
                })
              );
            })
          );
          if (!cancelled) {
            setChapters(resolvedChapters);
            const flat = resolvedChapters.flat();
            if (flat[bpTier]?.xp) setBpXpNeeded(flat[bpTier].xp);
          }
        }
      } catch {}
    })();
    if (activeAccount?.profileId) {
      invoke<MatchHistoryEntry[]>("fetch_match_history", {
        profileId: activeAccount.profileId,
        fallbackRegion: activeAccount.region ?? null,
        startIndex: 0,
        count: 10,
      })
        .then((res) => {
          if (!cancelled) setRecentXpMatches(res);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [activeAccount?.id]);

  const currentChapterItems = chapters[chapter - 1] ?? [];
  const flatItems = chapters.flat();
  const previewTierNum = selectedTier ?? bpTier + 1;
  const nextReward =
    flatItems[previewTierNum - 1] ?? currentChapterItems[currentChapterItems.length - 1];
  const bpPct = Math.min(100, Math.round((bpXp / Math.max(1, bpXpNeeded)) * 100));

  return (
    <div className="h-full overflow-y-auto p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Progression<span className="text-[#ff4655]">.</span>
          </h1>
          <p className="text-xs text-gray-400">Your progress. Your next reward.</p>
        </div>
        <div className="text-right">
          <div className="text-xs font-bold text-white">{bpName}</div>
          <div className="text-[11px] text-gray-500">Battlepass &amp; Account XP</div>
        </div>
      </div>

      {/* 3-Tab Bar */}
      <div className="grid grid-cols-3 p-1 rounded-xl bg-[#0d0e14] border border-white/[0.06] shrink-0">
        {(
          [
            { id: "bp", label: "Battle pass" },
            { id: "missions", label: "Missions" },
            { id: "account", label: "Account" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`py-2 rounded-lg text-xs font-semibold transition-all ${
              tab === t.id
                ? "bg-[#161116] text-white border border-[#ff4655]/30"
                : "text-gray-500 hover:text-gray-300 border border-transparent"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "bp" && (
        <div className="flex-1 min-h-0 flex flex-col gap-4">
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center shrink-0">
            <div className="md:col-span-5 space-y-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff4655]">
                THIS SEASON
              </div>
              <div className="text-base font-black text-white">{bpName}</div>
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-black text-white font-mono">{bpTier}</span>
                <span className="text-xs text-gray-500 font-bold uppercase">OF 55 TIERS</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                <div className="h-full bg-[#ff4655]" style={{ width: `${bpPct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] font-mono text-gray-400">
                <span>
                  {bpXp.toLocaleString()} / {bpXpNeeded.toLocaleString()} XP
                </span>
                <span>{bpPct}%</span>
              </div>
            </div>

            <div className="md:col-span-7 rounded-xl bg-[#090a0f] border border-white/[0.06] p-5 flex items-center justify-between gap-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                  {previewTierNum === bpTier + 1 ? `NEXT • TIER ${previewTierNum}` : `TIER ${previewTierNum}`}
                </div>
                <div className="text-lg font-black text-white mt-1">
                  {nextReward?.name ?? "Next Tier Reward"}
                </div>
                <div className="text-xs text-gray-400">
                  {previewTierNum <= bpTier
                    ? "Unlocked"
                    : previewTierNum === bpTier + 1
                    ? `${Math.max(0, bpXpNeeded - bpXp).toLocaleString()} XP to go`
                    : `${(nextReward?.xp ?? 20000).toLocaleString()} XP tier`}
                </div>
              </div>
              {nextReward?.icon ? (
                <img
                  src={nextReward.icon}
                  alt={nextReward.name}
                  className="h-28 max-w-[200px] object-contain"
                />
              ) : (
                <Award className="w-12 h-12 text-[#ff4655] opacity-80" />
              )}
            </div>
          </div>

          {/* Chapter Reward Track */}
          <div className="flex-1 min-h-0 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                  YOUR REWARD TRACK
                </div>
                <div className="text-sm font-black text-white">
                  {chapter === 11 ? "The Epilogue" : `Chapter ${String(chapter).padStart(2, "0")}`}
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((c) => (
                  <button
                    key={c}
                    onClick={() => setChapter(c)}
                    className={`w-7 h-7 rounded-md text-[11px] font-mono font-bold border ${
                      chapter === c
                        ? "bg-[#1a1116] border-[#ff4655] text-white"
                        : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                    }`}
                  >
                    {String(c).padStart(2, "0")}
                  </button>
                ))}
                {chapters.length >= 11 && (
                  <button
                    onClick={() => setChapter(11)}
                    title="The Epilogue (Tiers 51-55)"
                    className={`px-2 h-7 rounded-md text-[10px] font-mono font-bold border ${
                      chapter === 11
                        ? "bg-[#1a1116] border-[#ff4655] text-white"
                        : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                    }`}
                  >
                    EP
                  </button>
                )}
                <button
                  onClick={() => {
                    setChapter(Math.min(chapters.length || 11, Math.max(1, Math.ceil((bpTier + 1) / 5))));
                    setSelectedTier(bpTier + 1);
                  }}
                  className="ml-2 px-2.5 h-7 rounded-md bg-[#090a0f] border border-white/[0.08] text-[10px] font-bold text-gray-300 hover:text-white"
                >
                  Jump to next
                </button>
                <button
                  onClick={() => setChapter((c) => Math.max(1, c - 1))}
                  className="w-7 h-7 rounded-md bg-[#090a0f] border border-white/[0.08] text-xs font-bold text-gray-300 hover:text-white"
                >
                  &lt;
                </button>
                <button
                  onClick={() => setChapter((c) => Math.min(chapters.length || 11, c + 1))}
                  className="w-7 h-7 rounded-md bg-[#090a0f] border border-white/[0.08] text-xs font-bold text-gray-300 hover:text-white"
                >
                  &gt;
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(currentChapterItems.length > 0
                ? currentChapterItems
                : Array.from({ length: 5 }, (_, i) => ({
                    name: `Tier ${(chapter - 1) * 5 + i + 1}`,
                    type: "Reward",
                    uuid: String(i),
                    xp: 0,
                    icon: null,
                  }))
              ).map((item, idx) => {
                const tier = (chapter - 1) * 5 + idx + 1;
                const isNext = tier === bpTier + 1;
                const isSelected = previewTierNum === tier;
                const isUnlocked = tier <= bpTier;
                return (
                  <button
                    key={tier}
                    onClick={() => setSelectedTier(tier)}
                    className={`text-left p-3.5 rounded-xl border space-y-2 flex flex-col justify-between transition-all ${
                      isSelected
                        ? "bg-[#1a1116] border-[#ff4655]"
                        : isNext
                        ? "bg-[#141017] border-[#ff4655]/50"
                        : "bg-[#090a0f] border-white/[0.06] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono w-full">
                      <span className="text-gray-500">TIER {tier}</span>
                      {isNext ? (
                        <span className="text-[#ff4655] font-bold">NEXT</span>
                      ) : isUnlocked ? (
                        <span className="text-emerald-400">✓</span>
                      ) : null}
                    </div>
                    <div className="flex-1 min-h-[110px] max-h-[190px] flex items-center justify-center w-full py-2">
                      {item.icon ? (
                        <img
                          src={item.icon}
                          alt={item.name}
                          className="max-h-full max-w-full object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
                        />
                      ) : (
                        <Award className="w-9 h-9 text-gray-600" />
                      )}
                    </div>
                    <div className="text-xs font-bold text-white truncate w-full">{item.name}</div>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-white/[0.05] flex items-center justify-between text-[11px] text-gray-500">
              <span>Chapter bonus • Free track • Tier {chapter * 5}</span>
              <span>Click any reward to preview</span>
            </div>
          </div>
        </div>
      )}

      {tab === "missions" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-11 h-11 rounded-xl bg-[#ff4655]/10 border border-[#ff4655]/30 flex items-center justify-center shrink-0">
                <Flag className="w-5 h-5 text-[#ff4655]" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff4655]">
                  THE NEXT OBJECTIVE
                </div>
                <div className="text-xl font-black text-white mt-0.5">Make every match count.</div>
                <div className="text-xs text-gray-400">Follow your objectives and see what&apos;s coming next.</div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-black text-white font-mono">63,300</div>
              <div className="text-[10px] text-gray-500 uppercase font-bold">XP From Active Missions</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                      A LITTLE, EVERY DAY
                    </div>
                    <div className="text-sm font-black text-white">Daily checkpoints</div>
                  </div>
                  <span className="text-[11px] text-gray-400">4,000 XP daily</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { cp: 1, done: true, charges: 4 },
                    { cp: 2, done: true, charges: 4 },
                    { cp: 3, done: false, charges: 1 },
                    { cp: 4, done: false, charges: 0 },
                  ].map((item) => (
                    <div
                      key={item.cp}
                      className={`p-3 rounded-xl border text-center space-y-2 transition-colors ${
                        item.done
                          ? "bg-[#140e12] border-[#ff4655]/30"
                          : "bg-[#090a0f] border-white/[0.06]"
                      }`}
                    >
                      <div
                        className={`w-7 h-7 mx-auto rounded-lg flex items-center justify-center text-xs font-mono font-black border ${
                          item.done
                            ? "bg-[#ff4655]/15 border-[#ff4655]/40 text-[#ff4655]"
                            : "bg-white/[0.03] border-white/[0.08] text-gray-400"
                        }`}
                      >
                        {item.done ? "✓" : String(item.cp).padStart(2, "0")}
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((seg) => (
                          <div
                            key={seg}
                            className={`h-1 rounded-full ${
                              seg <= item.charges ? "bg-[#ff4655]" : "bg-white/[0.08]"
                            }`}
                          />
                        ))}
                      </div>
                      <div className="text-[10px] text-gray-400">
                        {item.done ? "Complete" : `${item.charges} / 4 charges`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                      THIS WEEK
                    </div>
                    <div className="text-sm font-black text-white">Weekly missions</div>
                  </div>
                  <span className="text-[11px] text-gray-400">3 active</span>
                </div>
                {[
                  { name: "Play A Match", progress: "8 / 10", xp: "+21,100 XP", pct: 80 },
                  { name: "Deal Damage", progress: "11,700 / 18,000", xp: "+21,100 XP", pct: 65 },
                  { name: "Use Your Abilities", progress: "100 / 200", xp: "+21,100 XP", pct: 50 },
                ].map((m) => (
                  <div
                    key={m.name}
                    className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.05] hover:border-white/[0.12] transition-colors space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-[#ff4655]/10 border border-[#ff4655]/25 flex items-center justify-center shrink-0">
                          <Flag className="w-3.5 h-3.5 text-[#ff4655]" />
                        </div>
                        <div>
                          <div className="text-white font-bold">{m.name}</div>
                          <div className="text-[10px] text-gray-500 font-mono">{m.progress}</div>
                        </div>
                      </div>
                      <span className="text-[#ff4655] font-mono font-bold">{m.xp}</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                      <div className="h-full bg-[#ff4655] rounded-full transition-all duration-500" style={{ width: `${m.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-5 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                    ON THE HORIZON
                  </div>
                  <div className="text-sm font-black text-white">Upcoming weeklies</div>
                </div>
                <Calendar className="w-4 h-4 text-gray-500" />
              </div>
              <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06]">
                <div className="text-2xl font-black text-white font-mono">
                  +237,600 <span className="text-xs text-gray-400 font-bold">XP</span>
                </div>
                <div className="text-[11px] text-gray-500 mt-0.5">9 scheduled missions • 3 weeks</div>
              </div>
              <div className="space-y-2">
                {[
                  {
                    tag: "NEXT SET",
                    date: "Next Week",
                    xp: "+79,200 XP",
                    missions: [
                      { name: "Deal Damage", req: "18,000 required", xp: "+26,400 XP" },
                      { name: "Play A Match", req: "10 required", xp: "+26,400 XP" },
                      { name: "Play Rounds Or Stages", req: "100 required", xp: "+26,400 XP" },
                    ],
                  },
                  {
                    tag: "SET #2",
                    date: "Week +2",
                    xp: "+79,200 XP",
                    missions: [
                      { name: "Get Headshots", req: "50 required", xp: "+26,400 XP" },
                      { name: "Ability Kills", req: "30 required", xp: "+26,400 XP" },
                      { name: "Purchase Items", req: "120 required", xp: "+26,400 XP" },
                    ],
                  },
                  {
                    tag: "SET #3",
                    date: "Week +3",
                    xp: "+79,200 XP",
                    missions: [
                      { name: "Use Your Ultimate", req: "15 required", xp: "+26,400 XP" },
                      { name: "Plant or Defuse Spikes", req: "20 required", xp: "+26,400 XP" },
                      { name: "Win Matches", req: "5 required", xp: "+26,400 XP" },
                    ],
                  },
                ].map((set, idx) => {
                  const isOpen = expandedWeekSet === idx;
                  return (
                    <div key={set.tag} className="rounded-xl bg-[#090a0f] border border-white/[0.06] overflow-hidden">
                      <button
                        onClick={() => setExpandedWeekSet(isOpen ? -1 : idx)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-white/[0.02] transition-colors"
                      >
                        <div>
                          <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                            {set.tag}
                          </div>
                          <div className="text-xs font-black text-white">{set.date}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-[#ff4655]">{set.xp}</span>
                          {isOpen ? (
                            <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                          )}
                        </div>
                      </button>
                      {isOpen && (
                        <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-white/[0.04]">
                          {set.missions.map((ms) => (
                            <div
                              key={ms.name}
                              className="px-3 py-2 rounded-lg bg-[#0d0e14] border border-white/[0.05] flex items-center justify-between text-xs"
                            >
                              <div>
                                <div className="font-bold text-white">{ms.name}</div>
                                <div className="text-[10px] text-gray-500">{ms.req}</div>
                              </div>
                              <span className="text-[11px] font-mono font-bold text-gray-300">{ms.xp}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="text-[10px] text-gray-500 pt-1">
                Scheduled dates may vary by region. Your account&apos;s reset timer is shown with active missions.
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "account" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-5 flex items-center justify-between gap-4">
              <div className="flex-1 space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff4655]">
                  YOUR ACCOUNT
                </div>
                <div className="text-xl font-black text-white">Keep moving forward.</div>
                <div className="text-xs text-gray-400">Every match adds to your story.</div>
                <div className="pt-2 space-y-1.5">
                  <div className="flex justify-between text-[11px] text-gray-400">
                    <span>Level {level}</span>
                    <span>Level {level + 1}</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-white/[0.06] overflow-hidden">
                    <div className="h-full bg-[#ff4655]" style={{ width: `${xpPct}%` }} />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-gray-500">
                    <span>{Math.round((xpPct / 100) * 5000).toLocaleString()} / 5,000 AP</span>
                    <span>{Math.max(0, 5000 - Math.round((xpPct / 100) * 5000)).toLocaleString()} AP to go</span>
                  </div>
                </div>
              </div>
              <div className="px-5 py-4 rounded-xl bg-gradient-to-br from-[#140e12] to-[#090a0f] border border-[#ff4655]/25 text-center shrink-0 shadow-[0_0_24px_rgba(255,70,85,0.08)]">
                <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                  ACCOUNT LEVEL
                </div>
                <div className="text-3xl font-black text-white font-mono mt-1">{level}</div>
                <div className="mt-2 flex items-center justify-center gap-1.5">
                  {rankTier !== "Unranked" && (
                    <img src={getRankIconUrl(rankTier, rankDiv)} alt={rankTier} className="w-4 h-4 object-contain" />
                  )}
                  <span className="text-[10px] font-bold" style={{ color: getRankColor(rankTier) }}>
                    {getRankLabel(rankTier, rankDiv)}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-5 flex flex-col justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                  FIRST WIN BONUS
                </div>
                <div className="text-lg font-black text-white mt-0.5">Yours for the taking.</div>
              </div>
              <div className="pt-4">
                <div className="text-base font-black text-[#ff4655]">Ready now</div>
                <div className="text-xs text-gray-400 mt-0.5">
                  Win a match to claim your daily Account XP bonus.
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                  XP HISTORY
                </div>
                <div className="text-lg font-black text-white">Every match, accounted for.</div>
              </div>
              <div className="flex items-center gap-4">
                {recentXpMatches.length > 0 && (
                  <div className="flex items-end gap-1 h-8 px-2 py-1 rounded-lg bg-[#090a0f] border border-white/[0.05]">
                    {recentXpMatches
                      .slice()
                      .reverse()
                      .map((m) => (
                        <div
                          key={m.matchId}
                          title={`+${m.won ? 395 : 106} AP`}
                          className={`w-1.5 rounded-sm transition-all ${
                            m.won ? "bg-emerald-400 h-6" : "bg-[#ff4655]/80 h-3"
                          }`}
                        />
                      ))}
                  </div>
                )}
                <div className="text-right">
                  <div className="text-xl font-black text-white font-mono">
                    +
                    {recentXpMatches
                      .reduce((s, m) => s + (m.won ? 395 : 106), 0)
                      .toLocaleString()}{" "}
                    AP
                  </div>
                  <div className="text-[10px] text-gray-500">Last {recentXpMatches.length} matches</div>
                </div>
              </div>
            </div>

            {recentXpMatches.length > 0 && (
              <div className="space-y-1.5">
                {recentXpMatches.map((m) => (
                  <div
                    key={m.matchId}
                    className="px-3.5 py-2.5 rounded-xl bg-[#090a0f] border border-white/[0.05] flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-white">
                        {m.won ? "Match win" : "Match played"} • {m.queue}
                      </div>
                      <div className="text-[10px] text-gray-500">
                        {m.teamScore}:{m.enemyScore} • {m.kills}/{m.deaths}/{m.assists}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-[#ff4655]">
                      +{m.won ? 395 : 106} AP
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export { PlayerSearchView } from "./PlayerSearchView";

export { MemoView } from "./MemoView";

export function ActivityView(_props: AccountAwareProps) {
  const [filter, setFilter] = useState<"ALL" | "REMOVAL" | "ADDED" | "NAME">("ALL");
  const [search, setSearch] = useState("");
  const [scanning, setScanning] = useState(false);
  const [events, setEvents] = useState<
    { id: string; type: "REMOVAL" | "ADDED" | "NAME"; name: string; detail: string; time: string }[]
  >(() => {
    try {
      return JSON.parse(localStorage.getItem("valet_friend_activity_log") || "[]");
    } catch {
      return [];
    }
  });

  const scanChanges = async () => {
    setScanning(true);
    try {
      const current = await invoke<
        { puuid: string; gameName: string; gameTag: string }[]
      >("fetch_riot_friends");
      const prevRaw = localStorage.getItem("valet_friends_snapshot");
      const prev: Record<string, string> = prevRaw ? JSON.parse(prevRaw) : {};
      const nextMap: Record<string, string> = {};
      const nowStr = new Date().toLocaleString();
      const newEvents: typeof events = [];

      for (const f of current) {
        const full = f.gameTag ? `${f.gameName}#${f.gameTag}` : f.gameName;
        nextMap[f.puuid] = full;
        if (prevRaw) {
          if (!prev[f.puuid]) {
            newEvents.push({
              id: `${f.puuid}-${Date.now()}`,
              type: "ADDED",
              name: full,
              detail: "Added to friends list",
              time: nowStr,
            });
          } else if (prev[f.puuid] !== full) {
            newEvents.push({
              id: `${f.puuid}-${Date.now()}`,
              type: "NAME",
              name: full,
              detail: `Changed name from ${prev[f.puuid]}`,
              time: nowStr,
            });
          }
        }
      }

      if (prevRaw) {
        for (const [puuid, oldName] of Object.entries(prev)) {
          if (!nextMap[puuid]) {
            newEvents.push({
              id: `${puuid}-${Date.now()}`,
              type: "REMOVAL",
              name: oldName,
              detail: "Removed from friends list",
              time: nowStr,
            });
          }
        }
      }

      localStorage.setItem("valet_friends_snapshot", JSON.stringify(nextMap));
      if (newEvents.length > 0) {
        const merged = [...newEvents, ...events].slice(0, 100);
        setEvents(merged);
        localStorage.setItem("valet_friend_activity_log", JSON.stringify(merged));
      }
    } catch {
      // Riot Client not running
    } finally {
      setScanning(false);
    }
  };

  const filtered = events.filter(
    (e) =>
      (filter === "ALL" || e.type === filter) &&
      e.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <PageHero
        badge="YOUR SOCIAL TIMELINE"
        title="Friend activity."
        subtitle="New connections and familiar names, all in one place."
        rightSlot={
          <button
            onClick={scanChanges}
            disabled={scanning}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-white transition-all disabled:opacity-50"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Activity className="w-3.5 h-3.5 text-[#ff4655]" />
            )}
            Scan Changes
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-[#0d0e14] p-1 rounded-xl border border-white/[0.06]">
          {(
            [
              { id: "ALL", label: "All", count: events.length },
              {
                id: "REMOVAL",
                label: "Removals",
                count: events.filter((e) => e.type === "REMOVAL").length,
              },
              {
                id: "ADDED",
                label: "Added",
                count: events.filter((e) => e.type === "ADDED").length,
              },
              {
                id: "NAME",
                label: "Name Changes",
                count: events.filter((e) => e.type === "NAME").length,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                filter === t.id
                  ? "bg-white/[0.08] text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <span>{t.label}</span>
              <span className="text-[10px] font-mono opacity-70">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="relative w-56">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name..."
            className="w-full bg-[#0d0e14] border border-white/[0.07] rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-12 text-center space-y-2">
          <Activity className="w-8 h-8 text-gray-600 mx-auto" />
          <div className="text-sm font-bold text-white">No friend activity recorded yet</div>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Valet tracks friend removals, additions, and name changes when you click Scan Changes while Riot Client is open.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((ev) => (
            <div
              key={ev.id}
              className="rounded-xl bg-[#0d0e14] border border-white/[0.06] p-3.5 flex items-center justify-between"
            >
              <div>
                <div className="text-xs font-bold text-white">{ev.name}</div>
                <div className="text-[11px] text-gray-400">{ev.detail}</div>
              </div>
              <span className="text-[10px] font-mono text-gray-500">{ev.time}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function LeaderboardView({ activeAccount }: AccountAwareProps) {
  const [region, setRegion] = useState(activeAccount?.region ?? "AP");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{
    totalPlayers: number;
    radiantThreshold: number;
    players: {
      rank: number;
      gameName: string;
      tagLine: string;
      rr: number;
      wins: number;
      anonymized: boolean;
    }[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const PAGE_SIZE = 100;
  const TIER_BASE = "https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04";

  useEffect(() => {
    setLoading(true);
    setLbError(null);
    invoke<typeof data>("fetch_leaderboard", {
      profileId: activeAccount?.profileId ?? null,
      region,
      startIndex: page * PAGE_SIZE,
      size: PAGE_SIZE,
    })
      .then(setData)
      .catch((err) => {
        setData(null);
        setLbError(String(err));
      })
      .finally(() => setLoading(false));
  }, [region, page, activeAccount?.profileId]);

  const radiantCutoff = data?.radiantThreshold ?? 300;
  const totalPlayers = data?.totalPlayers ?? 15000;
  const totalPages = Math.max(1, Math.ceil(Math.min(totalPlayers, 510) / PAGE_SIZE));

  const tiers = [
    { tier: "Immortal 1", cutoff: "0", icon: `${TIER_BASE}/24/smallicon.png` },
    { tier: "Immortal 2", cutoff: "100", icon: `${TIER_BASE}/25/smallicon.png` },
    { tier: "Immortal 3", cutoff: "200", icon: `${TIER_BASE}/26/smallicon.png` },
    { tier: "Radiant", cutoff: String(radiantCutoff), icon: `${TIER_BASE}/27/smallicon.png` },
  ];

  const getPlayerTierIcon = (rank: number, rr: number) => {
    if (rank <= 500 && rr >= radiantCutoff) return `${TIER_BASE}/27/smallicon.png`;
    if (rr >= 200) return `${TIER_BASE}/26/smallicon.png`;
    if (rr >= 100) return `${TIER_BASE}/25/smallicon.png`;
    return `${TIER_BASE}/24/smallicon.png`;
  };

  const copyPlayerTag = (name: string, tag: string) => {
    if (!tag) return;
    const full = `${name}#${tag}`;
    navigator.clipboard.writeText(full);
    setCopiedId(full);
    setTimeout(() => setCopiedId((prev) => (prev === full ? null : prev)), 1500);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <PageHero
        badge="COMPETITIVE / REGIONAL RANKINGS"
        title="Leaderboard."
        subtitle="The climb, from Immortal to Radiant."
        rightSlot={
          <div className="flex gap-1 bg-[#090a0f] p-1 rounded-lg border border-white/10">
            {["AP", "NA", "EU", "KR", "BR", "LATAM"].map((r) => (
              <button
                key={r}
                onClick={() => {
                  setRegion(r as typeof region);
                  setPage(0);
                }}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors ${
                  region === r ? "bg-[#ff4655] text-white" : "text-gray-400 hover:text-white"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        }
      />

      {/* Top 3 Stat Cards */}
      <div className="grid grid-cols-3 rounded-2xl bg-[#0d0e14] border border-white/[0.06] divide-x divide-white/[0.06]">
        <div className="p-4">
          <div className="text-[10px] text-gray-500 font-bold uppercase">Ranked Players</div>
          <div className="text-xl font-black text-white mt-1 font-mono">
            {totalPlayers.toLocaleString()}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[10px] text-gray-500 font-bold uppercase">Radiant Threshold</div>
          <div className="text-xl font-black text-amber-300 mt-1 font-mono">
            {radiantCutoff} <span className="text-xs text-gray-500 font-bold">RR</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-[10px] text-gray-500 font-bold uppercase">Ranks In View</div>
          <div className="text-xl font-black text-white mt-1 font-mono">
            {page * PAGE_SIZE + 1} – {(page + 1) * PAGE_SIZE}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-9 rounded-2xl bg-[#0d0e14] border border-white/[0.06] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-white/[0.06] grid grid-cols-12 text-[10px] font-bold uppercase tracking-wider text-gray-500">
            <div className="col-span-2">Rank</div>
            <div className="col-span-6">Player</div>
            <div className="col-span-2 text-right">RR</div>
            <div className="col-span-2 text-right">Wins</div>
          </div>

          {loading ? (
            <div className="p-12 flex justify-center">
              <Loader2 className="w-6 h-6 text-[#ff4655] animate-spin" />
            </div>
          ) : !data || data.players.length === 0 ? (
            <div className="p-10 text-center text-xs text-gray-400 space-y-1">
              <div>
                {activeAccount
                  ? "No leaderboard entries returned for this region yet."
                  : "Sign in with an account to load live regional leaderboard rankings."}
              </div>
              {lbError && <div className="text-[11px] text-red-400 font-mono">{lbError}</div>}
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04] max-h-[460px] overflow-y-auto">
              {data.players.map((p) => {
                const fullId = p.tagLine ? `${p.gameName}#${p.tagLine}` : p.gameName;
                const isCopied = copiedId === fullId;
                return (
                  <div
                    key={p.rank}
                    onClick={() => copyPlayerTag(p.gameName, p.tagLine)}
                    title={p.tagLine ? "Click to copy Riot ID" : undefined}
                    className={`px-4 py-2.5 grid grid-cols-12 items-center text-xs transition-colors ${
                      p.tagLine ? "cursor-pointer hover:bg-white/[0.04]" : "hover:bg-white/[0.02]"
                    }`}
                  >
                    <div className="col-span-2 font-mono font-bold text-gray-400">#{p.rank}</div>
                    <div className="col-span-6 flex items-center gap-2.5 min-w-0">
                      <img
                        src={getPlayerTierIcon(p.rank, p.rr)}
                        alt=""
                        className="w-5 h-5 object-contain shrink-0"
                      />
                      <span className="font-bold text-white truncate">
                        {p.gameName}
                        {p.tagLine && (
                          <span className="text-gray-500 font-normal">#{p.tagLine}</span>
                        )}
                      </span>
                      {isCopied && (
                        <span className="text-[10px] font-bold text-emerald-400 shrink-0">Copied</span>
                      )}
                    </div>
                    <div className="col-span-2 text-right font-mono font-black text-white">
                      {p.rr.toLocaleString()}
                    </div>
                    <div className="col-span-2 text-right font-mono text-gray-400">{p.wins}</div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="px-4 py-2.5 border-t border-white/[0.06] flex items-center justify-between text-xs">
            <span className="text-[11px] text-gray-500 font-mono">
              RANKS {page * PAGE_SIZE + 1}-{page * PAGE_SIZE + (data?.players.length || PAGE_SIZE)} OF{" "}
              {totalPlayers.toLocaleString()}
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={page === 0 || loading}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-3 py-1 rounded bg-[#090a0f] border border-white/10 text-gray-300 disabled:opacity-40 hover:border-white/25 transition-colors"
              >
                ‹ Prev
              </button>
              <span className="text-[11px] font-mono text-gray-400">
                {page + 1} / {totalPages}
              </span>
              <button
                disabled={loading || !data || data.players.length < PAGE_SIZE}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded bg-[#090a0f] border border-white/10 text-gray-300 disabled:opacity-40 hover:border-white/25 transition-colors"
              >
                Next ›
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-3 rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-4 space-y-3">
          <div>
            <div className="text-sm font-black text-white">RR thresholds</div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
              RR FLOORS PER TIER THIS ACT
            </div>
          </div>
          <div className="space-y-2">
            {tiers.map((t) => (
              <div
                key={t.tier}
                className="flex items-center justify-between p-2.5 rounded-lg bg-[#090a0f] border border-white/[0.05] text-xs"
              >
                <span className="font-bold text-white flex items-center gap-2">
                  <img src={t.icon} alt={t.tier} className="w-5 h-5 object-contain" />
                  {t.tier}
                </span>
                <span className="font-mono font-bold text-gray-200">{t.cutoff}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-white/[0.06] space-y-1.5 text-[10px]">
            <div className="flex items-center justify-between">
              <span className="text-gray-500 font-bold uppercase">RR Needed For Radiant</span>
              <span className="font-mono font-bold text-white">{radiantCutoff}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500 font-bold uppercase">Ranked Players This Act</span>
              <span className="font-mono font-bold text-white">{totalPlayers.toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500 font-bold uppercase">First Immortal Slot</span>
              <span className="font-mono font-bold text-white">#501</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface DiscordRpcSettings {
  enabled: boolean;
  gameMode: boolean;
  mapImage: boolean;
  agent: boolean;
  agentMain: boolean;
  rank: boolean;
  peakRank: boolean;
  accountLevel: boolean;
  partySize: boolean;
  roundScore: boolean;
  elapsedTime: boolean;
  showInLobby: boolean;
}

const DEFAULT_DISCORD_RPC: DiscordRpcSettings = {
  enabled: true,
  gameMode: true,
  mapImage: true,
  agent: true,
  agentMain: false,
  rank: true,
  peakRank: false,
  accountLevel: false,
  partySize: true,
  roundScore: true,
  elapsedTime: true,
  showInLobby: true,
};

export function loadDiscordRpcSettings(): DiscordRpcSettings {
  try {
    const raw = localStorage.getItem("valet_discord_rpc_v1");
    if (!raw) return DEFAULT_DISCORD_RPC;
    return { ...DEFAULT_DISCORD_RPC, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_DISCORD_RPC;
  }
}

export function saveDiscordRpcSettings(next: DiscordRpcSettings) {
  localStorage.setItem("valet_discord_rpc_v1", JSON.stringify(next));
  window.dispatchEvent(new Event("valet-discord-settings-changed"));
}

const SCENARIO_ASSETS: Record<
  "Competitive" | "Deathmatch" | "Team DM" | "Agent Select" | "Lobby" | "In Queue",
  { mapName: string; mapImg: string; agentName: string; agentImg: string; score: string }
> = {
  Competitive: {
    mapName: "Ascent",
    mapImg: "https://media.valorant-api.com/maps/7eaecc1b-4337-bbf6-6ab9-04b8f06b3319/listviewicon.png",
    agentName: "Jett",
    agentImg: "https://media.valorant-api.com/agents/add6443a-41bd-e414-f6ad-e58d267f4e95/displayicon.png",
    score: "11 - 6",
  },
  Deathmatch: {
    mapName: "Breeze",
    mapImg: "https://media.valorant-api.com/maps/2fb9a4fd-47b8-4e7d-a969-74b4046ebd53/listviewicon.png",
    agentName: "Reyna",
    agentImg: "https://media.valorant-api.com/agents/a3bfb853-43b2-7238-a4f1-ad90e9e46bcc/displayicon.png",
    score: "",
  },
  "Team DM": {
    mapName: "Piazza",
    mapImg: "https://media.valorant-api.com/maps/de28aa9b-4cbe-1003-320e-6cb3ec309557/listviewicon.png",
    agentName: "Clove",
    agentImg: "https://media.valorant-api.com/agents/1dbf2edd-4729-0984-3115-daa5eed44993/displayicon.png",
    score: "68 - 54",
  },
  "Agent Select": {
    mapName: "Split",
    mapImg: "https://media.valorant-api.com/maps/d960549e-485c-e861-8d71-aa9d1aed12a2/listviewicon.png",
    agentName: "Omen",
    agentImg: "https://media.valorant-api.com/agents/8e253930-4c05-31dd-1b6c-968525494517/displayicon.png",
    score: "",
  },
  Lobby: {
    mapName: "Menus",
    mapImg: "/valet-icon.png",
    agentName: "Brimstone",
    agentImg: "https://media.valorant-api.com/agents/9f0d8ba9-4140-b941-57d3-a7ad57c6b417/displayicon.png",
    score: "",
  },
  "In Queue": {
    mapName: "Queue",
    mapImg: "/valet-icon.png",
    agentName: "Brimstone",
    agentImg: "https://media.valorant-api.com/agents/9f0d8ba9-4140-b941-57d3-a7ad57c6b417/displayicon.png",
    score: "",
  },
};

function ToggleSwitch({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 ${
        checked ? "bg-[#ff4655] border-[#ff4655]" : "bg-white/[0.08] border-white/10"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function DiscordView({ activeAccount }: { activeAccount?: Account | null }) {
  const [settings, setSettings] = useState<DiscordRpcSettings>(() => loadDiscordRpcSettings());
  const [scenario, setScenario] = useState<
    "Competitive" | "Deathmatch" | "Team DM" | "Agent Select" | "Lobby" | "In Queue"
  >("Competitive");
  const [ipcConnected, setIpcConnected] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(167);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    const check = () => {
      invoke<boolean>("check_discord_ipc")
        .then(setIpcConnected)
        .catch(() => setIpcConnected(false));
    };
    check();
    const id = setInterval(check, 4000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const updateSetting = <K extends keyof DiscordRpcSettings>(key: K, val: DiscordRpcSettings[K]) => {
    const next = { ...settings, [key]: val };
    setSettings(next);
    saveDiscordRpcSettings(next);
  };

  const items: { key: keyof Omit<DiscordRpcSettings, "enabled">; label: string; desc: string }[] = [
    { key: "gameMode", label: "Game Mode", desc: "Show current mode (Competitive, Swiftplay...)." },
    { key: "mapImage", label: "Map Image", desc: "Show map as large image on Discord." },
    { key: "agent", label: "Agent", desc: "Show the agent you're playing." },
    { key: "agentMain", label: "Agent as main image", desc: "Show agent as big image instead of the map." },
    { key: "rank", label: "Rank", desc: "Tier small icon when the image slot is free." },
    { key: "peakRank", label: "Peak rank", desc: "Adds your peak rank beside current." },
    { key: "accountLevel", label: "Account level", desc: "Show your account level." },
    { key: "partySize", label: "Party size", desc: "Your stack size, or 'Solo'." },
    { key: "roundScore", label: "Score", desc: "Live score in team modes." },
    { key: "elapsedTime", label: "Elapsed time", desc: "Timer counting up from match start." },
    { key: "showInLobby", label: "Show in lobby", desc: "Keep presence active between matches." },
  ];

  const scData = SCENARIO_ASSETS[scenario];
  const rankTier = activeAccount?.overview?.rank?.tier ?? "Radiant";
  const rankDiv = activeAccount?.overview?.rank?.division ?? 0;
  const peakTier = activeAccount?.overview?.rank?.peakTier ?? rankTier;
  const level = activeAccount?.overview?.level ?? 143;
  const rankLabel = getRankLabel(rankTier, rankDiv);
  const rankIconUrl = getRankIconUrl(rankTier, rankDiv);

  const line1 =
    scenario === "Lobby"
      ? settings.showInLobby
        ? "In Lobby"
        : "Presence hidden in lobby"
      : scenario === "In Queue"
      ? `In Queue${settings.gameMode ? " • Competitive" : ""}`
      : scenario === "Agent Select"
      ? `Agent Select • ${scData.mapName}`
      : `${settings.gameMode ? scenario : "In Match"}${
          settings.roundScore && scData.score ? ` (${scData.score})` : ""
        } • ${scData.mapName}`;

  const line2 = [
    settings.rank ? rankLabel : null,
    settings.peakRank ? `Peak: ${peakTier}` : null,
    settings.accountLevel ? `Lvl ${level}` : null,
    settings.partySize ? "Party (2/5)" : null,
  ]
    .filter(Boolean)
    .join(" • ");

  const isInMatch = scenario !== "Lobby" && scenario !== "In Queue";
  const largeImgUrl =
    isInMatch && settings.agent && settings.agentMain
      ? scData.agentImg
      : isInMatch && settings.mapImage
      ? scData.mapImg
      : "/valet-icon.png";

  const smallImgUrl =
    isInMatch && settings.agent && !settings.agentMain
      ? scData.agentImg
      : settings.rank && rankTier !== "Unranked"
      ? rankIconUrl
      : null;

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const ss = String(elapsedSec % 60).padStart(2, "0");

  const pushPreviewToDiscord = async () => {
    try {
      const ok = await invoke<boolean>("set_discord_presence", {
        enabled: settings.enabled,
        details: line1,
        state: line2 || "Playing VALORANT",
        largeImage: largeImgUrl.startsWith("http") ? largeImgUrl : null,
        largeText: isInMatch ? scData.mapName : "Valet",
        smallImage: smallImgUrl && smallImgUrl.startsWith("http") ? smallImgUrl : null,
        smallText: isInMatch && settings.agent ? scData.agentName : rankLabel,
        startTimestamp: settings.elapsedTime ? Math.floor(Date.now() / 1000) - elapsedSec : null,
      });
      setIpcConnected(ok);
      setSyncNotice(ok ? "Synced to Discord!" : "Discord desktop not running");
    } catch {
      setSyncNotice("Failed to reach Discord IPC");
    }
    setTimeout(() => setSyncNotice(null), 2500);
  };

  const clearDiscordBroadcast = async () => {
    try {
      await invoke<boolean>("set_discord_presence", {
        enabled: false,
        details: "",
        state: "",
      });
      setSyncNotice("Broadcast stopped");
    } catch {
      setSyncNotice("Failed to stop broadcast");
    }
    setTimeout(() => setSyncNotice(null), 2500);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <PageHero
        badge="ON YOUR PROFILE"
        title="Discord presence."
        subtitle="Your session, on display. You choose the details."
        rightSlot={
          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#090a0f] border border-white/10">
            <span
              className={`w-2 h-2 rounded-full ${
                ipcConnected ? "bg-emerald-400 animate-pulse" : "bg-amber-400 animate-pulse"
              }`}
            />
            <span className="text-xs font-bold text-gray-200">
              {ipcConnected ? "Connected to Discord" : "Waiting for Discord to start"}
            </span>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-black text-white">Enable Rich Presence</div>
              <div className="text-[11px] text-gray-400 mt-0.5">
                Show your current match on your Discord profile while you play. Discord desktop needs to be running on this PC.
              </div>
            </div>
            <ToggleSwitch
              checked={settings.enabled}
              onChange={() => updateSetting("enabled", !settings.enabled)}
            />
          </div>

          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                  MATCH DETAILS
                </div>
                <div className="text-sm font-black text-white">Presence details</div>
              </div>
              <span className="text-[10px] font-mono text-gray-500">
                {Object.values(settings).filter(Boolean).length - (settings.enabled ? 1 : 0)} / 11 active
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {items.map((it) => (
                <div
                  key={it.key}
                  onClick={() => updateSetting(it.key, !settings[it.key])}
                  className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-[#090a0f] border border-white/[0.05] hover:border-white/[0.14] cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{it.label}</div>
                    <div className="text-[10px] text-gray-500 truncate">{it.desc}</div>
                  </div>
                  <ToggleSwitch
                    checked={settings[it.key]}
                    onChange={() => updateSetting(it.key, !settings[it.key])}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-black text-white">Profile preview</div>
            {syncNotice && (
              <span className="text-[11px] font-bold text-emerald-400">{syncNotice}</span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                "Competitive",
                "Deathmatch",
                "Team DM",
                "Agent Select",
                "Lobby",
                "In Queue",
              ] as const
            ).map((sc) => (
              <button
                key={sc}
                onClick={() => setScenario(sc)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                  scenario === sc
                    ? "bg-[#1a1116] text-white border border-[#ff4655]/50"
                    : "text-gray-400 hover:text-white bg-[#090a0f] border border-white/[0.05]"
                }`}
              >
                {sc}
              </button>
            ))}
          </div>

          {/* Discord Rich Presence Card Preview */}
          <div className="rounded-xl bg-[#111218] border border-white/[0.08] p-4 space-y-3 shadow-inner">
            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
              PLAYING A GAME
            </div>
            <div className="flex items-center gap-3.5">
              <div className="relative w-16 h-16 shrink-0">
                <img
                  src={largeImgUrl}
                  alt={scData.mapName}
                  className="w-16 h-16 rounded-xl object-cover border border-white/10 bg-[#090a0f]"
                />
                {smallImgUrl && (
                  <img
                    src={smallImgUrl}
                    alt=""
                    className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full object-cover bg-[#111218] border-2 border-[#111218] shadow"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-sm font-black text-white tracking-tight">VALET</div>
                <div className="text-xs text-gray-200 font-medium truncate">{line1}</div>
                {line2 && <div className="text-[11px] text-gray-400 truncate">{line2}</div>}
                {settings.elapsedTime && (
                  <div className="text-[11px] text-emerald-400 font-mono font-bold">
                    {mm}:{ss} elapsed
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="text-[10px] text-gray-500">
            Sample scenario. Your live VALORANT session automatically updates Discord while playing.
          </div>

          <div className="flex gap-2">
            <button
              onClick={pushPreviewToDiscord}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-bold transition-all"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Test on Discord
            </button>
            <button
              onClick={clearDiscordBroadcast}
              className="px-3.5 py-2 rounded-xl bg-[#090a0f] border border-white/10 hover:border-[#ff4655]/50 text-gray-300 hover:text-[#ff4655] text-xs font-bold transition-all"
              title="Stop / Clear Discord broadcast"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
