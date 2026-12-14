import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Radio,
  RefreshCw,
  Loader2,
  Users,
  Shield,
  AlertCircle,
  Crown,
  Check,
  Lock,
  Unlock,
  Send,
  Play,
  Square,
  Eye,
  BarChart2,
  UserPlus,
  X,
} from "lucide-react";
import type {
  Account,
  LiveMatchData,
  LiveMatchPlayer,
  MatchHistoryEntry,
  PartyData,
} from "../types/account";
import { resolveAgent, resolveMapName, type ResolvedAgent } from "../utils/matchHelpers";
import { getRankColor, getRankIconUrl, getRankLabel } from "../utils/rankHelpers";
import { PageHero } from "../components/PageHero";

interface LiveMatchViewProps {
  accounts: Account[];
  activeAccount: Account | null;
}

const QUEUE_MODES = [
  { id: "competitive", label: "Competitive" },
  { id: "unrated", label: "Unrated" },
  { id: "swiftplay", label: "Swiftplay" },
  { id: "spikerush", label: "Spike Rush" },
  { id: "hurm", label: "Team DM" },
  { id: "deathmatch", label: "Deathmatch" },
  { id: "ggteam", label: "Escalation" },
];

export function LiveMatchView({ accounts, activeAccount }: LiveMatchViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    activeAccount?.id || accounts[0]?.id || ""
  );
  const [subTab, setSubTab] = useState<"lobby" | "live">("lobby");
  const [partyData, setPartyData] = useState<PartyData | null>(null);
  const [matchData, setMatchData] = useState<LiveMatchData | null>(null);
  const [resolvedAgents, setResolvedAgents] = useState<Record<string, ResolvedAgent>>({});
  const [resolvedMap, setResolvedMap] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteInput, setInviteInput] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [scoutPlayer, setScoutPlayer] = useState<LiveMatchPlayer | null>(null);
  const [loadoutPlayer, setLoadoutPlayer] = useState<LiveMatchPlayer | null>(null);
  const [showLineups, setShowLineups] = useState(true);
  const [lineupsServiceEnabled, setLineupsServiceEnabled] = useState<boolean>(
    () => localStorage.getItem("valet_show_lineups") !== "0"
  );

  useEffect(() => {
    const sync = () =>
      setLineupsServiceEnabled(localStorage.getItem("valet_show_lineups") !== "0");
    window.addEventListener("valet-lineups-setting-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("valet-lineups-setting-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const [lineupSide, setLineupSide] = useState<"All sides" | "Attack" | "Defense">("All sides");
  const [lineupType, setLineupType] = useState<"lineup" | "setup">("lineup");
  const [agentAbilitiesMap, setAgentAbilitiesMap] = useState<Record<string, string[]>>({});
  const [liveLineups, setLiveLineups] = useState<
    { id: number; type: "lineup" | "setup"; title: string; start?: string; end?: string; position?: string; num_images?: number }[]
  >([]);
  const [liveLineupsTotal, setLiveLineupsTotal] = useState(0);
  const [liveLineupsLoading, setLiveLineupsLoading] = useState(false);
  const [activeLineupModal, setActiveLineupModal] = useState<{
    title: string;
    images: string[];
    description?: string;
    step: number;
  } | null>(null);

  const [scoutMatches, setScoutMatches] = useState<MatchHistoryEntry[]>([]);
  const [scoutLoading, setScoutLoading] = useState(false);
  const [scoutError, setScoutError] = useState(false);
  const [scoutMaps, setScoutMaps] = useState<Record<string, string>>({});
  const [scoutAgents, setScoutAgents] = useState<Record<string, ResolvedAgent>>({});

  const [liveLoadout, setLiveLoadout] = useState<{
    playerCardId?: string | null;
    guns: { gunId: string; skinId: string; chromaId: string }[];
  } | null>(null);
  const [loadoutLoading, setLoadoutLoading] = useState(false);
  const [weaponCatalog, setWeaponCatalog] = useState<
    { uuid: string; displayName: string; defaultIcon: string; skins: Record<string, { name: string; icon: string }> }[]
  >([]);

  useEffect(() => {
    if (!selectedId && (activeAccount?.id || accounts[0]?.id)) {
      setSelectedId(activeAccount?.id || accounts[0]?.id || "");
    }
  }, [activeAccount?.id, accounts, selectedId]);

  const selectedAccount =
    accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0] || null;

  const syncAll = async (acc: Account | null = selectedAccount, silent = false) => {
    if (!acc || !acc.profileId) {
      if (!silent) {
        setError("No saved session for this account. Sign in again to check live stats.");
        setMatchData(null);
        setPartyData(null);
      }
      return;
    }

    if (!silent) setLoading(true);
    setError(null);
    try {
      const [matchRes, partyRes] = await Promise.allSettled([
        invoke<LiveMatchData>("fetch_live_match", {
          profileId: acc.profileId,
          fallbackRegion: acc.region ?? null,
        }),
        invoke<PartyData>("fetch_party_lobby", {
          profileId: acc.profileId,
          fallbackRegion: acc.region ?? null,
        }),
      ]);

      if (partyRes.status === "fulfilled") {
        setPartyData(partyRes.value);
      }

      if (matchRes.status === "fulfilled") {
        const data = matchRes.value;
        setMatchData(data);
        if (data.inMatch) {
          setSubTab("live");
          const mapName = await resolveMapName(data.mapId);
          setResolvedMap(mapName);

          const uniqueAgentIds = Array.from(
            new Set(data.players.map((p) => p.agentId).filter((id): id is string => Boolean(id)))
          );
          const agentEntries = await Promise.all(
            uniqueAgentIds.map(async (id) => [id, await resolveAgent(id)] as const)
          );
          setResolvedAgents(Object.fromEntries(agentEntries));
        } else {
          setResolvedMap("");
          setSubTab("lobby");
        }
      }
    } catch (err) {
      if (!silent) setError(String(err));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedAccount) return;
    syncAll(selectedAccount, false);
    const intervalMs = partyData?.state === "MATCHMAKING" ? 2500 : 5000;
    const timer = setInterval(() => {
      syncAll(selectedAccount, true);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [selectedAccount?.id, partyData?.state]);

  // Load agent abilities & weapon skins catalog once for inline lineups + player loadout inspector
  useEffect(() => {
    fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true")
      .then((r) => r.json())
      .then((json) => {
        const map: Record<string, string[]> = {};
        for (const ag of json.data ?? []) {
          const abs = (ag.abilities ?? [])
            .filter((a: { slot?: string; displayName?: string }) => a.slot !== "Passive" && a.displayName)
            .map((a: { displayName: string }) => a.displayName.replace(/\//g, "_"));
          map[(ag.uuid || "").toLowerCase()] = abs;
        }
        setAgentAbilitiesMap(map);
      })
      .catch(() => {});

    fetch("https://valorant-api.com/v1/weapons")
      .then((r) => r.json())
      .then((json) => {
        const list = (json.data ?? []).map((w: any) => {
          const skins: Record<string, { name: string; icon: string }> = {};
          for (const s of w.skins ?? []) {
            const sIcon = s.displayIcon || s.chromas?.[0]?.displayIcon || w.displayIcon;
            if (s.uuid) skins[s.uuid.toLowerCase()] = { name: s.displayName, icon: sIcon };
            for (const c of s.chromas ?? []) {
              if (c.uuid) skins[c.uuid.toLowerCase()] = { name: s.displayName, icon: c.displayIcon || sIcon };
            }
          }
          return {
            uuid: (w.uuid || "").toLowerCase(),
            displayName: w.displayName,
            defaultIcon: w.displayIcon,
            skins,
          };
        });
        setWeaponCatalog(list);
      })
      .catch(() => {});
  }, []);

  const myLivePlayer = matchData?.players.find((p) => p.puuid === selectedAccount?.puuid);
  const myAgentId = myLivePlayer?.agentId?.trim() || "";

  // Auto-fetch lineups/setups as soon as the user selects/hovers an agent in Live Match
  useEffect(() => {
    if (!lineupsServiceEnabled || !matchData?.inMatch || !resolvedMap || !myAgentId) {
      setLiveLineups([]);
      setLiveLineupsTotal(0);
      return;
    }
    const abilities = agentAbilitiesMap[myAgentId.toLowerCase()] ?? [];
    if (abilities.length === 0) return;

    let cancelled = false;
    setLiveLineupsLoading(true);
    const apiSide = lineupSide === "Defense" ? 1 : lineupSide === "Attack" ? 2 : 0;
    invoke<{ results?: any[]; num_results?: number }>("fetch_lineups_results", {
      map: resolvedMap,
      resultType: lineupType,
      side: apiSide,
      abilities,
      startResults: 0,
      numResults: 5,
    })
      .then((res) => {
        if (cancelled) return;
        const rows = (res.results ?? []).map((r) => ({ ...r, type: (r.type ?? lineupType) as "lineup" | "setup" }));
        setLiveLineups(rows);
        setLiveLineupsTotal(res.num_results ?? rows.length);
      })
      .catch(() => {
        if (!cancelled) {
          setLiveLineups([]);
          setLiveLineupsTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLiveLineupsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lineupsServiceEnabled, matchData?.inMatch, resolvedMap, myAgentId, lineupSide, lineupType, agentAbilitiesMap]);

  const openScout = (player: LiveMatchPlayer) => {
    setScoutPlayer(player);
    setScoutMatches([]);
    setScoutError(false);
    setScoutLoading(true);
    invoke<MatchHistoryEntry[]>("fetch_player_scout", {
      profileId: selectedAccount?.profileId ?? null,
      fallbackRegion: selectedAccount?.region ?? null,
      targetPuuid: player.puuid,
    })
      .then(async (entries) => {
        setScoutMatches(entries);
        const mIds = Array.from(new Set(entries.map((m) => m.mapId).filter(Boolean)));
        const aIds = Array.from(new Set(entries.map((m) => m.agentId).filter((id): id is string => Boolean(id))));
        const [mRes, aRes] = await Promise.all([
          Promise.all(mIds.map(async (id) => [id, await resolveMapName(id)] as const)),
          Promise.all(aIds.map(async (id) => [id, await resolveAgent(id)] as const)),
        ]);
        setScoutMaps(Object.fromEntries(mRes));
        setScoutAgents(Object.fromEntries(aRes));
      })
      .catch(() => setScoutError(true))
      .finally(() => setScoutLoading(false));
  };

  const openPlayerLoadout = (player: LiveMatchPlayer) => {
    setLoadoutPlayer(player);
    setLiveLoadout(null);
    setLoadoutLoading(true);
    invoke<{ playerCardId?: string | null; guns: { gunId: string; skinId: string; chromaId: string }[] }>(
      "fetch_live_player_loadout",
      {
        profileId: selectedAccount?.profileId ?? null,
        fallbackRegion: selectedAccount?.region ?? null,
        targetPuuid: player.puuid,
      }
    )
      .then((res) => setLiveLoadout(res))
      .catch(() => setLiveLoadout(null))
      .finally(() => setLoadoutLoading(false));
  };

  const runPartyAction = async (action: string, value?: string) => {
    if (!selectedAccount?.profileId || actionBusy) return;
    setActionBusy(true);
    setError(null);
    try {
      await invoke("party_action", {
        profileId: selectedAccount.profileId,
        fallbackRegion: selectedAccount.region ?? null,
        action,
        value: value ?? null,
      });
      await syncAll(selectedAccount, true);
    } catch (err) {
      setError(String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const blueTeam = matchData?.players.filter((p) => p.teamId === "Blue") ?? [];
  const redTeam = matchData?.players.filter((p) => p.teamId !== "Blue") ?? [];

  const heroBadge = matchData?.inMatch
    ? `${matchData.phase === "pregame" ? "AGENT SELECT" : "IN GAME"}${
        resolvedMap ? ` • ${resolvedMap.toUpperCase()}` : ""
      }`
    : partyData?.inParty
    ? `${partyData.state === "MATCHMAKING" ? "IN QUEUE" : "MENUS"} • ${(
        partyData.queueId || "LOBBY"
      ).toUpperCase()}`
    : "OFFLINE";

  const renderPlayerRow = (player: LiveMatchPlayer) => {
    const agent = player.agentId ? resolvedAgents[player.agentId] : undefined;
    const isSelf = selectedAccount?.puuid && player.puuid === selectedAccount.puuid;
    const displayName = player.incognito
      ? agent?.name
        ? `${agent.name} (Hidden)`
        : "Streamer Mode"
      : player.riotId;

    const rankLabel = getRankLabel(player.rankTier, player.rankDivision);
    const rankColor = getRankColor(player.rankTier);
    const hasPeak = player.peakTier && player.peakTier !== "Unranked";
    const peakLabel = hasPeak
      ? getRankLabel(player.peakTier!, player.peakDivision ?? 0)
      : null;

    return (
      <div
        key={player.puuid}
        className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-all ${
          isSelf
            ? "bg-[#ff4655]/10 border-[#ff4655]/40"
            : "bg-white/[0.025] border-white/[0.06] hover:border-white/[0.12]"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {agent?.iconUrl ? (
            <img
              src={agent.iconUrl}
              alt={agent.name}
              className="w-10 h-10 rounded-lg object-cover border border-white/10 bg-black/40 flex-shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center flex-shrink-0">
              <Shield className="w-4 h-4 text-gray-500" />
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-white truncate">{displayName}</span>
              {isSelf && (
                <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-[#ff4655] text-white">
                  YOU
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-gray-400 mt-0.5">
              <span>{agent?.name ?? "Selecting..."}</span>
              <span>•</span>
              <span>Lvl {player.level}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="flex items-center gap-1">
            {!isSelf && (
              <>
                <button
                  onClick={() => openScout(player)}
                  className="px-2 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-[10px] font-bold text-gray-300 hover:text-white flex items-center gap-1 transition-colors"
                  title={`Scout ${displayName}`}
                >
                  <BarChart2 className="w-3 h-3" />
                  SCOUT
                </button>
                {!player.incognito && player.riotId.includes("#") && (
                  <button
                    onClick={() => runPartyAction("invite", player.riotId)}
                    className="p-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-gray-300 hover:text-white transition-colors"
                    title={`Invite ${player.riotId} to your party`}
                  >
                    <UserPlus className="w-3 h-3" />
                  </button>
                )}
              </>
            )}
            <button
              onClick={() => openPlayerLoadout(player)}
              className="p-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-gray-300 hover:text-white transition-colors"
              title={`View ${displayName}'s Loadout`}
            >
              <Eye className="w-3 h-3" />
            </button>
          </div>

          {peakLabel && (
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-[9px] uppercase tracking-wider text-gray-500 font-semibold">
                Peak
              </span>
              <span
                className="text-[11px] font-bold"
                style={{ color: getRankColor(player.peakTier!) }}
              >
                {peakLabel}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/[0.06]">
            {player.rankTier !== "Unranked" && (
              <img
                src={getRankIconUrl(player.rankTier, player.rankDivision)}
                alt={rankLabel}
                className="w-5 h-5 object-contain"
              />
            )}
            <div className="text-right">
              <div className="text-xs font-bold leading-tight" style={{ color: rankColor }}>
                {rankLabel}
              </div>
              {player.rankTier !== "Unranked" && (
                <div className="text-[10px] text-gray-500 font-mono">{player.rr} RR</div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const readyCount = partyData?.members.filter((m) => m.isReady).length ?? 0;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-4">
      <PageHero
        badge={heroBadge}
        badgeVariant={matchData?.inMatch || partyData?.inParty ? "live" : "default"}
        title={subTab === "lobby" ? "Lobby" : "Live Match"}
        subtitle="Build your party, choose a mode, and inspect live lobby ranks & hidden players."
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
              onClick={() => syncAll(selectedAccount, false)}
              disabled={loading || !selectedAccount}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] disabled:opacity-50 text-white text-xs font-bold transition-all shadow-lg shadow-[#ff4655]/20"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Sync Live
            </button>
          </>
        }
      />

      {/* Full-Width Segmented Tab Bar */}
      <div className="grid grid-cols-2 p-1 rounded-xl bg-[#0d0e14] border border-white/[0.06]">
        <button
          onClick={() => setSubTab("lobby")}
          className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
            subTab === "lobby"
              ? "bg-white/[0.06] text-white border border-white/[0.08]"
              : "text-gray-500 hover:text-gray-300 border border-transparent"
          }`}
        >
          <Users className={`w-3.5 h-3.5 ${subTab === "lobby" ? "text-[#ff4655]" : ""}`} />
          Lobby &amp; Party
          {partyData?.inParty && (
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-400">
              {partyData.members.length}/5
            </span>
          )}
        </button>
        <button
          onClick={() => {
            if (matchData?.inMatch) setSubTab("live");
          }}
          disabled={!matchData?.inMatch}
          title={
            matchData?.inMatch
              ? "Live Match"
              : "Automatically switches from Lobby & Party when a match is found"
          }
          className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
            !matchData?.inMatch
              ? "text-gray-600 border border-transparent cursor-not-allowed opacity-60"
              : subTab === "live"
              ? "bg-white/[0.06] text-white border border-white/[0.08]"
              : "text-gray-400 hover:text-gray-200 border border-transparent"
          }`}
        >
          <Radio className={`w-3.5 h-3.5 ${subTab === "live" ? "text-[#ff4655]" : ""}`} />
          Live Match
          {matchData?.inMatch ? (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          ) : (
            <Lock className="w-3 h-3 text-gray-600" />
          )}
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {subTab === "live" ? (
        matchData?.inMatch ? (
          <div className="space-y-4">
            {/* Inline Lineups/Setups Widget matching ValoCoach 2.mp4 */}
            <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#ff4655]">
                    {lineupType === "setup" ? "SETUPS" : "LINEUPS"}
                  </span>
                  <span className="text-xs font-bold text-white">
                    {myAgentId && resolvedAgents[myAgentId]
                      ? `${resolvedAgents[myAgentId].name} on ${resolvedMap || "Current Map"}`
                      : `Lineups on ${resolvedMap || "Current Map"}`}
                  </span>
                  {myAgentId && liveLineupsTotal > 0 && (
                    <span className="text-[11px] text-gray-500 font-semibold">
                      {liveLineupsTotal} {lineupType === "setup" ? "setups" : "lineups"}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {(["lineup", "setup"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setLineupType(t)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold ${
                        lineupType === t
                          ? "bg-[#ff4655]/20 text-[#ff4655]"
                          : "text-gray-400 hover:text-white"
                      }`}
                    >
                      {t === "lineup" ? "Lineups" : "Setups"}
                    </button>
                  ))}
                  <span className="text-gray-700">|</span>
                  {(["Attack", "Defense", "All sides"] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setLineupSide(s)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                        lineupSide === s
                          ? "bg-white/[0.12] text-white"
                          : "text-gray-400 hover:text-white"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                  <button
                    onClick={() => setShowLineups((v) => !v)}
                    className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-gray-400 hover:text-white"
                  >
                    {showLineups ? "Hide" : "Show"}
                  </button>
                </div>
              </div>
              {showLineups && (
                !myAgentId ? (
                  <div className="text-xs text-gray-400 bg-[#090a0f] rounded-xl p-3 border border-white/[0.05]">
                    Lock in or hover an agent to automatically load lineups &amp; setups.
                  </div>
                ) : liveLineupsLoading ? (
                  <div className="text-xs text-gray-400 bg-[#090a0f] rounded-xl p-3 border border-white/[0.05]">
                    Loading {resolvedAgents[myAgentId]?.name || "agent"} {lineupType}s on {resolvedMap}...
                  </div>
                ) : liveLineups.length === 0 ? (
                  <div className="text-xs text-gray-400 bg-[#090a0f] rounded-xl p-3 border border-white/[0.05]">
                    No {lineupType}s found for this side — try switching to &quot;All sides&quot;.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {liveLineups.map((lu) => {
                      const thumb =
                        lu.type === "setup"
                          ? `https://lineupsvalorant.b-cdn.net/static/setup_images_thumbnail/${lu.id}/cover.webp`
                          : `https://lineupsvalorant.b-cdn.net/static/lineup_images_thumbnail/${lu.id}/${lu.num_images || 1}.webp`;
                      const sub =
                        lu.type === "setup"
                          ? lu.position || resolvedMap
                          : `from ${lu.start || "Start"} to ${lu.end || "Site"}`;
                      return (
                        <button
                          key={`${lu.type}-${lu.id}`}
                          onClick={async () => {
                            try {
                              const d = await invoke<any>("fetch_lineup_detail", {
                                id: lu.id,
                                resultType: lu.type,
                              });
                              const imgs: string[] = [];
                              const extraVids = [
                                d.video,
                                d.video_url,
                                d.youtube,
                                d.youtube_url,
                                ...(Array.isArray(d.videos) ? d.videos : []),
                              ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
                              for (const v of extraVids) {
                                const trimmed = v.trim();
                                const yt = trimmed.match(
                                  /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{6,})/
                                );
                                if (yt) {
                                  imgs.push(`https://www.youtube.com/embed/${yt[1]}`);
                                } else {
                                  imgs.push(
                                    /^https?:\/\//i.test(trimmed)
                                      ? trimmed
                                      : `https://lineupsvalorant.b-cdn.net${trimmed.startsWith("/") ? "" : "/"}${trimmed}`
                                  );
                                }
                              }
                              if (lu.type === "lineup") {
                                const cnt = d.images || d.num_images || lu.num_images || 1;
                                const lid = d.lineup_id || d.id || lu.id;
                                for (let i = 1; i <= cnt; i++) {
                                  imgs.push(`https://lineupsvalorant.b-cdn.net/static/lineup_images/${lid}/${i}.webp`);
                                }
                              } else {
                                imgs.push(`https://lineupsvalorant.b-cdn.net/static/setup_images/${d.id}/cover.webp`);
                              }
                              setActiveLineupModal({
                                title: (d.title || lu.title).replace(/&#39;/g, "'"),
                                images: imgs,
                                description: (d.description || d.overview || "").replace(/<br\s*\/?>/gi, "\n").replace(/&#39;/g, "'"),
                                step: 0,
                              });
                            } catch {}
                          }}
                          className="w-full text-left flex items-center gap-3 p-2 rounded-xl bg-[#090a0f] hover:bg-white/[0.04] border border-white/[0.05] transition-colors"
                        >
                          <img src={thumb} alt="" className="w-16 h-9 rounded object-cover bg-black/50 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-white truncate">
                              {lu.title.replace(/&#39;/g, "'")}
                            </div>
                            <div className="text-[10px] text-gray-400 truncate">{sub}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#0d0e14] border border-sky-500/20 p-4 space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-black uppercase tracking-wider text-sky-400">
                  Defenders ({blueTeam.length})
                </span>
              </div>
              <div className="space-y-2">{blueTeam.map(renderPlayerRow)}</div>
            </div>

            <div className="rounded-2xl bg-[#0d0e14] border border-[#ff4655]/20 p-4 space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-black uppercase tracking-wider text-[#ff4655]">
                  Attackers ({redTeam.length})
                </span>
              </div>
              <div className="space-y-2">{redTeam.map(renderPlayerRow)}</div>
            </div>
          </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-6 flex items-start gap-4">
            <div className="w-10 h-10 rounded-xl bg-[#14151e] border border-white/[0.07] flex items-center justify-center flex-shrink-0">
              <Radio className="w-4 h-4 text-gray-400" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
                LIVE MATCH
              </div>
              <h2 className="text-base font-bold text-white mt-0.5">
                Not currently in Agent Select or a match.
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Auto-refreshing every 5 seconds — as soon as a match pops, all 10 players&apos; ranks and peak ranks will appear here.
              </p>
            </div>
          </div>
        )
      ) : partyData?.inParty ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left 7 cols: Your Party */}
            <div className="lg:col-span-7 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-black text-white">
                    <Users className="w-4 h-4 text-[#ff4655]" />
                    Your party
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5">
                    {partyData.members.length} of 5 players • {readyCount}/
                    {partyData.members.length} ready
                  </div>
                </div>
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {partyData.state === "MATCHMAKING" ? "In Queue" : "In Lobby"}
                </span>
              </div>

              <div className="space-y-2">
                {partyData.members.map((m) => {
                  const isSelf = m.puuid === partyData.selfPuuid;
                  const [gn, tl] = m.riotId.includes("#")
                    ? m.riotId.split("#")
                    : [m.riotId, ""];
                  const rankLabel = getRankLabel(m.rankTier, m.rankDivision);
                  const cardImg = m.playerCardId
                    ? `https://media.valorant-api.com/playercards/${m.playerCardId}/smallart.png`
                    : null;

                  return (
                    <div
                      key={m.puuid}
                      className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${
                        isSelf
                          ? "bg-[#161116] border-[#ff4655]/35"
                          : "bg-[#090a0f] border-white/[0.06]"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {cardImg ? (
                          <img
                            src={cardImg}
                            alt={gn}
                            className="w-10 h-10 rounded-lg object-cover border border-white/10"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-white/5" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate">{gn}</span>
                            {tl && <span className="text-[11px] text-gray-500">#{tl}</span>}
                            {isSelf && (
                              <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-white/10 text-gray-300">
                                YOU
                              </span>
                            )}
                            {m.isLeader && (
                              <Crown className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[11px]">
                            {m.rankTier !== "Unranked" && (
                              <img
                                src={getRankIconUrl(m.rankTier, m.rankDivision)}
                                alt={rankLabel}
                                className="w-3.5 h-3.5 object-contain"
                              />
                            )}
                            <span style={{ color: getRankColor(m.rankTier) }}>
                              {rankLabel}
                            </span>
                            <span className="text-gray-500">• Lvl {m.level}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 flex-shrink-0">
                        <button
                          disabled={!isSelf || actionBusy}
                          onClick={() => runPartyAction("ready", String(!m.isReady))}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold border transition-all ${
                            m.isReady
                              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                              : "bg-white/[0.04] text-gray-400 border-white/10"
                          } ${isSelf ? "cursor-pointer hover:opacity-80" : "cursor-default"}`}
                        >
                          {m.isReady && <Check className="w-3 h-3" />}
                          {m.isReady ? "Ready" : "Standby"}
                        </button>
                        {m.pingMs !== undefined && (
                          <span className="text-[10px] font-mono text-gray-500">
                            {m.pingMs} ms
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Invite by Riot ID + Join with Invite Code */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-white/[0.06]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (inviteInput.trim()) {
                      runPartyAction("invite", inviteInput.trim());
                      setInviteInput("");
                    }
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={inviteInput}
                    onChange={(e) => setInviteInput(e.target.value)}
                    placeholder="Invite Name#Tag"
                    className="flex-1 bg-[#090a0f] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={actionBusy || !inviteInput.trim()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#ff4655]/20 hover:bg-[#ff4655] text-[#ff4655] hover:text-white transition-all"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (codeInput.trim()) {
                      runPartyAction("join_code", codeInput.trim());
                      setCodeInput("");
                    }
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="Enter Invite Code"
                    className="flex-1 bg-[#090a0f] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-gray-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={actionBusy || !codeInput.trim()}
                    className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-gray-200 transition-all text-xs font-bold"
                  >
                    Join
                  </button>
                </form>
              </div>
            </div>

            {/* Right 5 cols: Choose a Mode */}
            <div className="lg:col-span-5 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-white">Choose a mode</h3>
                    <p className="text-[11px] text-gray-400">
                      Select the queue your party will join.
                    </p>
                  </div>
                  <span className="text-[10px] text-gray-500">
                    {QUEUE_MODES.length} modes
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {QUEUE_MODES.map((q) => {
                    const active = partyData.queueId.toLowerCase() === q.id;
                    return (
                      <button
                        key={q.id}
                        disabled={(!partyData.isLeader && partyData.members.length > 1) || actionBusy}
                        onClick={() => runPartyAction("queue", q.id)}
                        className={`px-3 py-2.5 rounded-xl text-xs font-bold border text-left transition-all ${
                          active
                            ? "bg-[#1a1116] border-[#ff4655]/50 text-white"
                            : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                        } ${!partyData.isLeader && partyData.members.length > 1 ? "opacity-60 cursor-not-allowed" : ""}`}
                      >
                        {q.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-white/[0.06]">
                {partyData.isLeader || partyData.members.length <= 1 ? (
                  partyData.state === "MATCHMAKING" ? (
                    <button
                      onClick={() => runPartyAction("leave_queue")}
                      disabled={actionBusy}
                      className="w-full py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs font-bold flex items-center justify-center gap-2"
                    >
                      <Square className="w-3.5 h-3.5 fill-current text-[#ff4655]" />
                      Leave Queue
                    </button>
                  ) : (
                    <button
                      onClick={() => runPartyAction("start_queue")}
                      disabled={actionBusy}
                      className="w-full py-2.5 rounded-xl bg-[#ff4655] hover:bg-[#e63e4c] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#ff4655]/20"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Start Queue
                    </button>
                  )
                ) : (
                  <div className="text-xs text-gray-400 text-center py-2">
                    Waiting for the party leader to start...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Row: Party Access + Invite Code */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-2.5">
              <div className="text-xs font-bold text-gray-300">Party access</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  disabled={(!partyData.isLeader && partyData.members.length > 1) || actionBusy}
                  onClick={() => runPartyAction("accessibility", "OPEN")}
                  className={`py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-2 ${
                    partyData.accessibility === "OPEN"
                      ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                      : "bg-[#090a0f] border-white/[0.06] text-gray-400"
                  }`}
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Open Party
                </button>
                <button
                  disabled={(!partyData.isLeader && partyData.members.length > 1) || actionBusy}
                  onClick={() => runPartyAction("accessibility", "CLOSED")}
                  className={`py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-2 ${
                    partyData.accessibility !== "OPEN"
                      ? "bg-white/[0.08] border-white/20 text-white"
                      : "bg-[#090a0f] border-white/[0.06] text-gray-400"
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  Closed Party
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-2.5">
              <div className="text-xs font-bold text-gray-300">Invite code</div>
              <div className="flex items-center gap-2">
                <div
                  onClick={() => {
                    if (partyData.inviteCode) {
                      navigator.clipboard?.writeText(partyData.inviteCode).catch(() => {});
                    }
                  }}
                  title={partyData.inviteCode ? "Click to copy invite code" : undefined}
                  className={`flex-1 px-3.5 py-2.5 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs font-mono ${
                    partyData.inviteCode ? "text-white cursor-pointer hover:border-white/20" : "text-gray-400"
                  }`}
                >
                  {partyData.inviteCode || "No active invite code."}
                </div>
                <button
                  disabled={actionBusy}
                  onClick={() => runPartyAction("generate_code")}
                  className="px-3.5 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-xs font-bold text-white shrink-0"
                >
                  Generate
                </button>
                {partyData.inviteCode && (
                  <button
                    disabled={actionBusy}
                    onClick={() => runPartyAction("disable_code")}
                    title="Disable invite code"
                    className="p-2.5 rounded-xl bg-white/[0.05] hover:bg-red-500/20 border border-white/10 text-gray-400 hover:text-red-400 shrink-0 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-6 flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-[#14151e] border border-white/[0.07] flex items-center justify-center flex-shrink-0">
            <Radio className="w-4 h-4 text-gray-400" />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
              LOBBY &amp; PARTY
            </div>
            <h2 className="text-base font-bold text-white mt-0.5">
              Your party starts here.
            </h2>
            <p className="text-xs text-gray-400 mt-1 max-w-xl leading-relaxed">
              Open the Riot Client and VALORANT on{" "}
              <span className="text-white font-semibold">
                {selectedAccount?.riotId || selectedAccount?.displayName || "your account"}
              </span>{" "}
              to see your live party, ready states, queue mode, and match stats automatically.
            </p>
          </div>
        </div>
      )}
      {/* Player Scout Modal */}
      {scoutPlayer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setScoutPlayer(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#0d0e14] border border-white/10 p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff4655]">
                  Player Scout
                </div>
                <div className="text-base font-black text-white">
                  {scoutPlayer.incognito ? "Hidden Player" : scoutPlayer.riotId}
                </div>
                <div className="text-[11px] text-gray-400">
                  {scoutPlayer.agentId ? resolvedAgents[scoutPlayer.agentId]?.name : "Selecting..."} • Level {scoutPlayer.level}
                </div>
              </div>
              <button
                onClick={() => setScoutPlayer(null)}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center gap-3">
                {scoutPlayer.rankTier !== "Unranked" && (
                  <img
                    src={getRankIconUrl(scoutPlayer.rankTier, scoutPlayer.rankDivision)}
                    alt={scoutPlayer.rankTier}
                    className="w-8 h-8 object-contain"
                  />
                )}
                <div>
                  <div className="text-[10px] text-gray-500 uppercase font-bold">Current Rank</div>
                  <div className="text-sm font-black text-white">
                    {getRankLabel(scoutPlayer.rankTier, scoutPlayer.rankDivision)}
                  </div>
                  {scoutPlayer.rankTier !== "Unranked" && (
                    <div className="text-[11px] text-sky-400 font-mono">{scoutPlayer.rr} RR</div>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center gap-3">
                {scoutPlayer.peakTier && scoutPlayer.peakTier !== "Unranked" && (
                  <img
                    src={getRankIconUrl(scoutPlayer.peakTier, scoutPlayer.peakDivision ?? 0)}
                    alt={scoutPlayer.peakTier}
                    className="w-8 h-8 object-contain"
                  />
                )}
                <div>
                  <div className="text-[10px] text-gray-500 uppercase font-bold">Career Peak</div>
                  <div className="text-sm font-black text-white">
                    {scoutPlayer.peakTier && scoutPlayer.peakTier !== "Unranked"
                      ? getRankLabel(scoutPlayer.peakTier, scoutPlayer.peakDivision ?? 0)
                      : "Unranked"}
                  </div>
                </div>
              </div>
            </div>

            {/* Recent Performance & Matches */}
            {scoutLoading ? (
              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-400 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#ff4655]" />
                Fetching recent match history...
              </div>
            ) : scoutError || scoutMatches.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#090a0f] border border-amber-500/25 flex items-center justify-between gap-3">
                <div className="text-xs text-amber-300">
                  Game match history is unavailable. This can rarely happen.
                </div>
                <button
                  onClick={() => openScout(scoutPlayer)}
                  className="px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-[10px] font-black uppercase text-amber-300 shrink-0"
                >
                  Retry Now
                </button>
              </div>
            ) : (
              (() => {
                const wins = scoutMatches.filter((m) => m.won).length;
                const wr = Math.round((wins / scoutMatches.length) * 100);
                const k = scoutMatches.reduce((s, m) => s + m.kills, 0);
                const d = scoutMatches.reduce((s, m) => s + m.deaths, 0);
                const kd = d > 0 ? (k / d).toFixed(2) : k.toFixed(2);
                const avgK = (k / scoutMatches.length).toFixed(1);
                return (
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-white">Recent performance</span>
                        <span className="text-gray-500">{scoutMatches.length} matches</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-black text-emerald-400">{wr}% win rate</span>
                        <span className="text-gray-400">
                          {wins}W - {scoutMatches.length - wins}L
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-red-500/30 overflow-hidden">
                        <div className="h-full bg-emerald-400" style={{ width: `${wr}%` }} />
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                        <div className="p-2 rounded bg-[#0d0e14]">
                          <div className="text-sm font-black text-sky-400">{kd}</div>
                          <div className="text-[9px] text-gray-500 uppercase">K/D Ratio</div>
                        </div>
                        <div className="p-2 rounded bg-[#0d0e14]">
                          <div className="text-sm font-black text-white">{avgK}</div>
                          <div className="text-[9px] text-gray-500 uppercase">Avg Kills</div>
                        </div>
                        <div className="p-2 rounded bg-[#0d0e14]">
                          <div className="text-sm font-black text-white">{k}</div>
                          <div className="text-[9px] text-gray-500 uppercase">Total Kills</div>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                        Recent Matches
                      </div>
                      {scoutMatches.map((m) => {
                        const ag = m.agentId ? scoutAgents[m.agentId] : undefined;
                        const mapName = scoutMaps[m.mapId] || m.mapId;
                        return (
                          <div
                            key={m.matchId}
                            className="p-2.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5">
                              {ag?.iconUrl && (
                                <img src={ag.iconUrl} alt={ag.name} className="w-7 h-7 rounded object-cover" />
                              )}
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${
                                      m.won ? "bg-emerald-500/15 text-emerald-400" : "bg-[#ff4655]/15 text-[#ff4655]"
                                    }`}
                                  >
                                    {m.won ? "Victory" : "Defeat"}
                                  </span>
                                  <span className="text-xs font-bold text-white">{mapName}</span>
                                </div>
                                <div className="text-[10px] text-gray-500">
                                  {m.queue} • {m.teamScore}:{m.enemyScore}
                                </div>
                              </div>
                            </div>
                            <div className="text-xs font-mono font-bold text-white">
                              {m.kills}/{m.deaths}/{m.assists}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* Player Loadout Modal */}
      {loadoutPlayer && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLoadoutPlayer(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-[#0d0e14] border border-white/10 p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#ff4655]">
                  Player Loadout
                </div>
                <div className="text-base font-black text-white">
                  {loadoutPlayer.incognito ? "Hidden Player" : loadoutPlayer.riotId}
                </div>
                <div className="text-[11px] text-gray-400">
                  {loadoutPlayer.agentId ? resolvedAgents[loadoutPlayer.agentId]?.name : "Selecting..."} • Level {loadoutPlayer.level}
                </div>
              </div>
              <button
                onClick={() => setLoadoutPlayer(null)}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {liveLoadout?.playerCardId && (
              <div className="rounded-xl overflow-hidden border border-white/[0.07] h-20 relative bg-[#090a0f]">
                <img
                  src={`https://media.valorant-api.com/playercards/${liveLoadout.playerCardId}/wideart.png`}
                  alt="Player Card"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {loadoutLoading ? (
              <div className="p-6 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#ff4655]" />
                Fetching equipped skins...
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {weaponCatalog.map((w) => {
                  const equipped = liveLoadout?.guns.find((g) => g.gunId.toLowerCase() === w.uuid);
                  const skin =
                    (equipped && (w.skins[equipped.chromaId.toLowerCase()] || w.skins[equipped.skinId.toLowerCase()])) ||
                    null;
                  return (
                    <div key={w.uuid} className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2">
                      <div className="text-[10px] font-bold text-gray-500">{w.displayName}</div>
                      <img
                        src={skin?.icon || w.defaultIcon}
                        alt={skin?.name || w.displayName}
                        className="w-full h-12 object-contain"
                      />
                      <div className="text-[11px] font-bold text-white truncate">
                        {skin?.name || `Standard ${w.displayName}`}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline Lineup Step Viewer Modal */}
      {activeLineupModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveLineupModal(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-[#0d0e14] border border-white/10 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">{activeLineupModal.title}</h3>
              <button
                onClick={() => setActiveLineupModal(null)}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {activeLineupModal.images.length > 0 && (() => {
              const curUrl = activeLineupModal.images[activeLineupModal.step] || "";
              const isVid = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(curUrl);
              const isYt = curUrl.includes("youtube.com/embed/");
              return (
                <div className="rounded-xl overflow-hidden bg-black border border-white/[0.08] aspect-video flex items-center justify-center">
                  {isVid ? (
                    <video
                      key={curUrl}
                      src={curUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-contain"
                    />
                  ) : isYt ? (
                    <iframe
                      key={curUrl}
                      src={curUrl}
                      title={activeLineupModal.title}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="w-full h-full border-0"
                    />
                  ) : (
                    <img
                      src={curUrl}
                      alt={activeLineupModal.title}
                      className="w-full h-full object-contain"
                    />
                  )}
                </div>
              );
            })()}
            <div className="flex items-center justify-between">
              <button
                onClick={() =>
                  setActiveLineupModal((m) => (m ? { ...m, step: Math.max(0, m.step - 1) } : null))
                }
                disabled={activeLineupModal.step === 0}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-bold text-white"
              >
                ← Previous
              </button>
              <span className="text-xs font-mono text-gray-400">
                {activeLineupModal.step + 1} of {activeLineupModal.images.length}
              </span>
              <button
                onClick={() =>
                  setActiveLineupModal((m) =>
                    m ? { ...m, step: Math.min(m.images.length - 1, m.step + 1) } : null
                  )
                }
                disabled={activeLineupModal.step >= activeLineupModal.images.length - 1}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-bold text-white"
              >
                Next →
              </button>
            </div>
            {activeLineupModal.description && (
              <div className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-300 whitespace-pre-line">
                {activeLineupModal.description}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
