import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Radio,
  RefreshCw,
  Loader2,
  Users,
  Shield,
  AlertCircle,
  Copy,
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
import {
  mapLineupAbilityName,
  matchesPrimaryLineupAbility,
  resolveAgent,
  resolveMapAsset,
  resolveMapName,
  type ResolvedAgent,
  type ResolvedMapAsset,
} from "../utils/matchHelpers";
import { getRankColor, getRankIconUrl, getRankLabel } from "../utils/rankHelpers";
import { PageHero } from "../components/PageHero";


type ScoutCacheEntry = {
  matches: MatchHistoryEntry[];
  rankProfile: any;
  maps: Record<string, string>;
  mapAssets: Record<string, ResolvedMapAsset>;
  agents: Record<string, ResolvedAgent>;
  fetchedAt: number;
};

const SCOUT_CACHE_KEY = "valet-scout-cache-v1";
const SCOUT_CACHE_TTL_MS = 30 * 60 * 1000;

const scoutCacheStore: Record<string, ScoutCacheEntry> = (() => {
  try {
    const raw = localStorage.getItem(SCOUT_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ScoutCacheEntry>;
    const now = Date.now();
    for (const key of Object.keys(parsed)) {
      if (now - (parsed[key]?.fetchedAt ?? 0) > SCOUT_CACHE_TTL_MS) {
        delete parsed[key];
      }
    }
    return parsed;
  } catch {
    return {};
  }
})();

function persistScoutCache() {
  try {
    localStorage.setItem(SCOUT_CACHE_KEY, JSON.stringify(scoutCacheStore));
  } catch {
    // Storage full/unavailable: in-memory cache still applies.
  }
}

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
  const rankCacheRef = useRef<
    Record<
      string,
      {
        rankTier: LiveMatchPlayer["rankTier"];
        rankDivision: number;
        rr: number;
        peakTier?: LiveMatchPlayer["peakTier"];
        peakDivision?: number;
      }
    >
  >({});
  const [quickSkinsMap, setQuickSkinsMap] = useState<
    Record<string, { vandal?: { name: string; icon: string }; phantom?: { name: string; icon: string } }>
  >({});
  const [quickStatsMap, setQuickStatsMap] = useState<
    Record<string, { kd: string; ps: number; hsPct: number; wrPct: number; games: number }>
  >({});
  const [inviteInput, setInviteInput] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [scoutPlayer, setScoutPlayer] = useState<LiveMatchPlayer | null>(null);
  const [loadoutPlayer, setLoadoutPlayer] = useState<LiveMatchPlayer | null>(null);
  const [showLineups, setShowLineups] = useState(true);
  const [agentRoleMap, setAgentRoleMap] = useState<Record<string, string>>({});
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
  const [scoutRankProfile, setScoutRankProfile] = useState<{
    currentTier: number;
    currentTierName: string;
    currentRr: number;
    peakTier: number;
    peakTierName: string;
    peakRr: number;
    peakSeasonName: string;
    seasons: {
      seasonId: string;
      seasonName: string;
      rankTier: number;
      tierName: string;
      rr: number;
      wins: number;
      games: number;
      isPeak: boolean;
    }[];
  } | null>(null);
  const [scoutLoading, setScoutLoading] = useState(false);
  const [scoutError, setScoutError] = useState(false);
  const [scoutMaps, setScoutMaps] = useState<Record<string, string>>({});
  const [scoutMapAssets, setScoutMapAssets] = useState<Record<string, ResolvedMapAsset>>({});
  const [scoutAgents, setScoutAgents] = useState<Record<string, ResolvedAgent>>({});
  const [scoutVisibleCount, setScoutVisibleCount] = useState<number>(5);

  const [liveLoadout, setLiveLoadout] = useState<{
    playerCardId?: string | null;
    guns: { gunId: string; skinId: string; chromaId: string }[];
    sprays?: string[];
    flexes?: string[];
  } | null>(null);
  const [loadoutLoading, setLoadoutLoading] = useState(false);
  const [weaponCatalog, setWeaponCatalog] = useState<
    { uuid: string; displayName: string; defaultIcon: string; skins: Record<string, { name: string; icon: string }> }[]
  >([]);
  const [sprayCatalog, setSprayCatalog] = useState<Record<string, { name: string; icon: string }>>({});
  const [flexCatalog, setFlexCatalog] = useState<Record<string, { name: string; icon: string }>>({});

  useEffect(() => {
    if (!selectedId && (activeAccount?.id || accounts[0]?.id)) {
      setSelectedId(activeAccount?.id || accounts[0]?.id || "");
    }
  }, [activeAccount?.id, accounts, selectedId]);

  const selectedAccount =
    accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0] || null;

  // Prevent overlapping polls: fetch_live_match can take longer than the poll
  // interval, and a slow older response resolving after a newer one would
  // briefly revert the roster (e.g. hide the enemy team again right after
  // core-game provisions at the end of agent select).
  const syncInFlightRef = useRef(false);

  const syncAll = async (acc: Account | null = selectedAccount, silent = false) => {
    if (silent && syncInFlightRef.current) return;
    if (!acc || !acc.profileId) {
      if (!silent) {
        setError("No saved session for this account. Sign in again to check live stats.");
        setMatchData(null);
        setPartyData(null);
      }
      return;
    }

    syncInFlightRef.current = true;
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
        // Preserve already-resolved ranks if a silent poll returns Unranked due to rate-limiting
        const mergedPlayers = data.players.map((p) => {
          if (p.rankTier !== "Unranked" || p.peakTier) {
            rankCacheRef.current[p.puuid] = {
              rankTier: p.rankTier,
              rankDivision: p.rankDivision,
              rr: p.rr,
              peakTier: p.peakTier,
              peakDivision: p.peakDivision,
            };
            return p;
          }
          const cached = rankCacheRef.current[p.puuid];
          return cached ? { ...p, ...cached } : p;
        });
        setMatchData({ ...data, players: mergedPlayers });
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
      syncInFlightRef.current = false;
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedAccount) return;
    syncAll(selectedAccount, false);
    // Poll fast while queueing / in agent select so the full enemy roster
    // appears as soon as core-game provisions (the backend checks core-game
    // before pregame on every call), instead of up to 5s later.
    const intervalMs =
      partyData?.state === "MATCHMAKING" || matchData?.phase === "pregame" ? 1000 : 5000;
    const timer = setInterval(() => {
      syncAll(selectedAccount, true);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [selectedAccount?.id, partyData?.state, matchData?.phase]);

  // Load agent abilities & weapon skins catalog once for inline lineups + player loadout inspector
  useEffect(() => {
    fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true")
      .then((r) => r.json())
      .then((json) => {
        const map: Record<string, string[]> = {};
        const roleMap: Record<string, string> = {};
        for (const ag of json.data ?? []) {
          const abs = (ag.abilities ?? [])
            .filter((a: { slot?: string; displayName?: string }) => a.slot !== "Passive" && a.displayName)
            .map((a: { displayName: string }) => a.displayName.replace(/\//g, "_"));
          const uid = (ag.uuid || "").toLowerCase();
          map[uid] = abs;
          if (ag.role?.displayName) roleMap[uid] = ag.role.displayName;
        }
        setAgentAbilitiesMap(map);
        setAgentRoleMap(roleMap);
      })
      .catch(() => {});

    fetch("https://valorant-api.com/v1/weapons")
      .then((r) => r.json())
      .then((json) => {
        const list = (json.data ?? []).map((w: any) => {
          const skins: Record<string, { name: string; icon: string }> = {};
          for (const s of w.skins ?? []) {
            const isStandard =
              (s.displayName || "").toLowerCase().startsWith("standard") ||
              s.themeUuid === "5a629df4-4765-0214-bd40-fbb96542941f" ||
              s.themeUuid === "0d7a5bfb-4850-098e-1add-6416480e26f3";
            const sIcon = isStandard
              ? w.displayIcon || s.displayIcon || ""
              : s.displayIcon ||
                s.chromas?.[0]?.displayIcon ||
                s.levels?.[0]?.displayIcon ||
                w.displayIcon ||
                "";
            if (s.uuid) skins[s.uuid.toLowerCase()] = { name: s.displayName, icon: sIcon };
            for (const c of s.chromas ?? []) {
              if (c.uuid) {
                skins[c.uuid.toLowerCase()] = {
                  name: s.displayName,
                  icon: isStandard ? w.displayIcon || sIcon : c.displayIcon || sIcon,
                };
              }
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

    fetch("https://valorant-api.com/v1/sprays")
      .then((r) => r.json())
      .then((json) => {
        const map: Record<string, { name: string; icon: string }> = {};
        for (const s of json.data ?? []) {
          if (s.uuid) {
            map[s.uuid.toLowerCase()] = {
              name: s.displayName || "Spray",
              icon: s.fullTransparentIcon || s.displayIcon || s.animationPng || "",
            };
          }
        }
        setSprayCatalog(map);
      })
      .catch(() => {});

    fetch("https://valorant-api.com/v1/flex")
      .then((r) => r.json())
      .then((json) => {
        const map: Record<string, { name: string; icon: string }> = {};
        for (const f of json.data ?? []) {
          if (f.uuid) {
            map[f.uuid.toLowerCase()] = {
              name: f.displayName || "Flex",
              icon: f.displayIcon || f.displayIcon2 || "",
            };
          }
        }
        setFlexCatalog(map);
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
    const rawAbilities = agentAbilitiesMap[myAgentId.toLowerCase()] ?? [];
    if (rawAbilities.length === 0) return;
    const abilities = rawAbilities.map(mapLineupAbilityName);

    let cancelled = false;
    setLiveLineupsLoading(true);
    const apiSide = lineupSide === "Defense" ? 1 : lineupSide === "Attack" ? 2 : 0;
    invoke<{ results?: any[]; num_results?: number }>("fetch_lineups_results", {
      map: resolvedMap,
      resultType: lineupType,
      side: apiSide,
      abilities,
      startResults: 0,
      numResults: lineupType === "lineup" ? 50 : 15,
    })
      .then((res) => {
        if (cancelled) return;
        const mapped = (res.results ?? []).map((r) => ({ ...r, type: (r.type ?? lineupType) as "lineup" | "setup" }));
        const filtered =
          lineupType === "lineup"
            ? mapped.filter((r) => matchesPrimaryLineupAbility(r.abilities, abilities))
            : mapped;
        const rows = filtered.slice(0, 15);
        setLiveLineups(rows);
        setLiveLineupsTotal(
          lineupType === "lineup" ? filtered.length : (res.num_results ?? rows.length)
        );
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

  const formatRelativeAgo = (ms: number) => {
    if (!ms) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return "just now";
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  };

  const openScout = (player: LiveMatchPlayer, forceRefresh = false) => {
    setScoutPlayer(player);
    setScoutVisibleCount(5);
    setScoutError(false);

    const cached = scoutCacheStore[player.puuid];
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < SCOUT_CACHE_TTL_MS) {
      setScoutMatches(cached.matches);
      setScoutRankProfile(cached.rankProfile);
      setScoutMaps(cached.maps);
      setScoutMapAssets(cached.mapAssets);
      setScoutAgents(cached.agents);
      setScoutLoading(false);
      return;
    }

    setScoutMatches([]);
    setScoutRankProfile(null);
    setScoutLoading(true);
    Promise.allSettled([
      invoke<MatchHistoryEntry[]>("fetch_player_scout", {
        profileId: selectedAccount?.profileId ?? null,
        fallbackRegion: selectedAccount?.region ?? null,
        targetPuuid: player.puuid,
      }),
      invoke<any>("fetch_player_rank_history", {
        profileId: selectedAccount?.profileId ?? null,
        fallbackRegion: selectedAccount?.region ?? null,
        targetPuuid: player.puuid,
      }),
    ])
      .then(async ([matchRes, rankRes]) => {
        const nextRank = rankRes.status === "fulfilled" ? rankRes.value : null;
        if (nextRank) {
          setScoutRankProfile(nextRank);
        }
        if (matchRes.status === "fulfilled") {
          const entries = matchRes.value;
          setScoutMatches(entries);
          const mIds = Array.from(new Set(entries.map((m) => m.mapId).filter(Boolean)));
          const aIds = Array.from(new Set(entries.map((m) => m.agentId).filter((id): id is string => Boolean(id))));
          const [mRes, aRes] = await Promise.all([
            Promise.all(mIds.map(async (id) => [id, await resolveMapAsset(id)] as const)),
            Promise.all(aIds.map(async (id) => [id, await resolveAgent(id)] as const)),
          ]);
          const nextMapAssets = Object.fromEntries(mRes);
          const nextMaps = Object.fromEntries(mRes.map(([id, asset]) => [id, asset.name]));
          const nextAgents = Object.fromEntries(aRes);
          setScoutMapAssets(nextMapAssets);
          setScoutMaps(nextMaps);
          setScoutAgents(nextAgents);

          if (entries.length > 0 || nextRank) {
            scoutCacheStore[player.puuid] = {
              matches: entries,
              rankProfile: nextRank,
              maps: nextMaps,
              mapAssets: nextMapAssets,
              agents: nextAgents,
              fetchedAt: Date.now(),
            };
            persistScoutCache();
          }
        } else {
          setScoutError(true);
        }
      })
      .catch(() => setScoutError(true))
      .finally(() => setScoutLoading(false));
  };

  const openPlayerLoadout = (player: LiveMatchPlayer) => {
    setLoadoutPlayer(player);
    setLiveLoadout(null);
    setLoadoutLoading(true);
    invoke<{
      playerCardId?: string | null;
      guns: { gunId: string; skinId: string; chromaId: string }[];
      sprays?: string[];
      flexes?: string[];
    }>(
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

  // Lazily fetch Vandal & Phantom quick skins for each player in the live match
  useEffect(() => {
    if (!matchData?.inMatch || !selectedAccount?.profileId || weaponCatalog.length === 0) return;
    const VANDAL_UUID = "9c82e19d-4575-0200-1a81-3eacf00cf872";
    const PHANTOM_UUID = "ee8e8d15-496b-07ac-e5f6-8fae5d4c7b1a";
    const vandalMeta = weaponCatalog.find((w) => w.uuid.toLowerCase() === VANDAL_UUID);
    const phantomMeta = weaponCatalog.find((w) => w.uuid.toLowerCase() === PHANTOM_UUID);
    if (!vandalMeta && !phantomMeta) return;

    let cancelled = false;
    const missing = matchData.players.filter((p) => !quickSkinsMap[p.puuid]);
    if (missing.length === 0) return;

    (async () => {
      for (const p of missing.slice(0, 10)) {
        if (cancelled) break;
        try {
          const res = await invoke<{ guns: { gunId: string; skinId: string; chromaId: string }[] }>(
            "fetch_live_player_loadout",
            {
              profileId: selectedAccount.profileId,
              fallbackRegion: selectedAccount.region ?? null,
              targetPuuid: p.puuid,
            }
          );
          if (cancelled) break;
          const vGun = res.guns.find((g) => g.gunId.toLowerCase() === VANDAL_UUID);
          const pGun = res.guns.find((g) => g.gunId.toLowerCase() === PHANTOM_UUID);
          const vSkin =
            vGun && vandalMeta
              ? vandalMeta.skins[vGun.chromaId.toLowerCase()] ||
                vandalMeta.skins[vGun.skinId.toLowerCase()]
              : undefined;
          const pSkin =
            pGun && phantomMeta
              ? phantomMeta.skins[pGun.chromaId.toLowerCase()] ||
                phantomMeta.skins[pGun.skinId.toLowerCase()]
              : undefined;
          setQuickSkinsMap((prev) => ({
            ...prev,
            [p.puuid]: { vandal: vSkin, phantom: pSkin },
          }));
        } catch {
          // ignore individual loadout errors
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchData?.inMatch, matchData?.players.length, selectedAccount?.profileId, weaponCatalog.length]);

  // Lazily fetch KD, PS, HS%, WR% (last 5 matches) for players in the live match
  useEffect(() => {
    if (!matchData?.inMatch || !selectedAccount?.profileId) return;
    const missing = matchData.players.filter((p) => !quickStatsMap[p.puuid]);
    if (missing.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const p of missing.slice(0, 10)) {
        if (cancelled) break;
        try {
          const st = await invoke<{
            kd: string;
            ps: number;
            hsPct: number;
            wrPct: number;
            games: number;
          }>("fetch_live_player_summary", {
            profileId: selectedAccount.profileId,
            fallbackRegion: selectedAccount.region ?? null,
            targetPuuid: p.puuid,
          });
          if (!cancelled && st.games > 0) {
            setQuickStatsMap((prev) => ({ ...prev, [p.puuid]: st }));
          }
        } catch {
          // ignore
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchData?.inMatch, matchData?.players.length, selectedAccount?.profileId]);

  const myTeamId =
    matchData?.players.find((p) => p.puuid === selectedAccount?.puuid)?.teamId || "Blue";
  const allyTeam = matchData?.players.filter((p) => p.teamId === myTeamId) ?? [];
  const enemyTeam = matchData?.players.filter((p) => p.teamId !== myTeamId) ?? [];

  const heroBadge = matchData?.inMatch
    ? `${matchData.phase === "pregame" ? "AGENT SELECT" : "IN GAME"}${
        resolvedMap ? ` • ${resolvedMap.toUpperCase()}` : ""
      }`
    : partyData?.inParty
    ? `${partyData.state === "MATCHMAKING" ? "IN QUEUE" : "MENUS"} • ${(
        partyData.queueId || "LOBBY"
      ).toUpperCase()}`
    : "OFFLINE";

  const [scoutDrawerTab, setScoutDrawerTab] = useState<"rank" | "agents">("rank");
  const [copiedRiotId, setCopiedRiotId] = useState<string | null>(null);
  const copyRiotId = (riotId: string) => {
    navigator.clipboard?.writeText(riotId).catch(() => {});
    setCopiedRiotId(riotId);
    window.setTimeout(() => setCopiedRiotId((cur) => (cur === riotId ? null : cur)), 1500);
  };

  const renderPlayerRow = (player: LiveMatchPlayer, partyColor?: string) => {
    const agent = player.agentId ? resolvedAgents[player.agentId] : undefined;
    const isSelf = selectedAccount?.puuid && player.puuid === selectedAccount.puuid;
    const displayName = player.riotId;
    const [pName, pTag] = displayName.includes("#")
      ? displayName.split("#")
      : [displayName, ""];

    const rankLabel = getRankLabel(player.rankTier, player.rankDivision);
    const rankColor = getRankColor(player.rankTier);
    const hasPeak = player.peakTier && player.peakTier !== "Unranked";
    const peakLabel = hasPeak
      ? getRankLabel(player.peakTier!, player.peakDivision ?? 0)
      : null;

    return (
      <div
        key={player.puuid}
        title={partyColor ? "In a party together" : undefined}
        style={partyColor ? { borderLeftWidth: "3px", borderLeftColor: partyColor } : undefined}
        className={`relative flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition-all ${
          isSelf
            ? "bg-[#ff4655]/10 border-[#ff4655]/40"
            : "bg-[#090a0f] border-white/[0.06] hover:border-white/[0.14]"
        }`}
      >
        {player.playerCardId && (
          <div className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none">
            <div
              className="w-full h-full opacity-20 bg-cover bg-center"
              style={{
                backgroundImage: `url(https://media.valorant-api.com/playercards/${player.playerCardId}/wideart.png)`,
                maskImage:
                  "linear-gradient(to right, rgba(0,0,0,0.35), rgba(0,0,0,0.9), rgba(0,0,0,0.35))",
                WebkitMaskImage:
                  "linear-gradient(to right, rgba(0,0,0,0.35), rgba(0,0,0,0.9), rgba(0,0,0,0.35))",
              }}
            />
          </div>
        )}
        {/* Left: Agent Avatar + Name/Level + Current & Peak Rank */}
        <div className="relative z-10 flex items-center gap-3 min-w-0 flex-1">
          {agent?.iconUrl ? (
            <img
              src={agent.iconUrl}
              alt={agent.name}
              className="w-11 h-11 rounded-xl object-cover border border-white/10 bg-black/40 flex-shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center flex-shrink-0">
              <Shield className="w-4 h-4 text-gray-500" />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-black text-white truncate">{pName}</span>
              {pTag && <span className="text-[11px] text-gray-500 shrink-0">#{pTag}</span>}
              <button
                onClick={() => copyRiotId(displayName)}
                className="p-1 rounded-md text-gray-500 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
                title={`Copy ${displayName}`}
              >
                {copiedRiotId === displayName ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>
              {isSelf && (
                <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-[#ff4655] text-white shrink-0">
                  YOU
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[10px] text-gray-400">
              <span className="text-emerald-400 font-semibold">{agent?.name ?? "Selecting..."}</span>
              {player.level > 0 && (
                <>
                  <span>•</span>
                  <span>Lv {player.level}</span>
                </>
              )}
            </div>

            {/* Current & Peak Ranks directly beneath */}
            <div className="flex items-center gap-4 pt-0.5">
              <div className="relative group/rank flex items-center gap-1.5 cursor-default">
                {player.rankTier !== "Unranked" && (
                  <img
                    src={getRankIconUrl(player.rankTier, player.rankDivision)}
                    alt={rankLabel}
                    className="w-4 h-4 object-contain shrink-0"
                  />
                )}
                <div className="leading-tight">
                  <div className="text-[11px] font-bold" style={{ color: rankColor }}>
                    {rankLabel}
                  </div>
                  <div className="text-[9px] text-gray-500 font-mono">
                    {player.rankTier !== "Unranked" ? `Current • ${player.rr} RR` : "Current"}
                  </div>
                </div>
                <div className="pointer-events-none opacity-0 group-hover/rank:opacity-100 transition-opacity duration-150 absolute left-0 bottom-full mb-2 z-40 w-56 rounded-xl bg-[#151722] border border-white/15 p-3 shadow-2xl text-[11px] space-y-1">
                  <div className="font-bold text-white">
                    Current rank: {rankLabel}
                  </div>
                  <div className="text-gray-400">
                    {player.rankTier !== "Unranked"
                      ? `${player.rr} RR in the current competitive act.`
                      : "No competitive rank recorded this act."}
                  </div>
                </div>
              </div>

              {peakLabel && (
                <div className="relative group/peak flex items-center gap-1.5 cursor-default">
                  <img
                    src={getRankIconUrl(player.peakTier!, player.peakDivision ?? 0)}
                    alt={peakLabel}
                    className="w-4 h-4 object-contain shrink-0"
                  />
                  <div className="leading-tight">
                    <div
                      className="text-[11px] font-bold"
                      style={{ color: getRankColor(player.peakTier!) }}
                    >
                      {peakLabel}
                    </div>
                    <div className="text-[9px] text-gray-500">Peak</div>
                  </div>
                  <div className="pointer-events-none opacity-0 group-hover/peak:opacity-100 transition-opacity duration-150 absolute left-0 bottom-full mb-2 z-40 w-60 rounded-xl bg-[#151722] border border-white/15 p-3 shadow-2xl text-[11px] space-y-1">
                    <div className="font-bold text-white">
                      Career best: {peakLabel} &mdash; their highest rank.
                    </div>
                    <div className="text-gray-400">
                      Current rank is shown separately to the left.
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Actions on top + Quick Vandal/Phantom Skins below */}
        <div className="relative z-10 flex flex-col items-end justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-1">
            {!isSelf && (
              <>
                <button
                  onClick={() => openScout(player)}
                  className="px-2 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[10px] font-bold text-gray-200 hover:text-white flex items-center gap-1 transition-colors"
                  title={`Scout ${displayName}`}
                >
                  <BarChart2 className="w-3 h-3" />
                  SCOUT
                </button>
                {player.riotId.includes("#") && (
                  <button
                    onClick={() => runPartyAction("invite", player.riotId)}
                    className="p-1.5 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-gray-300 hover:text-white transition-colors"
                    title={`Invite ${player.riotId} to your party`}
                  >
                    <UserPlus className="w-3 h-3" />
                  </button>
                )}
              </>
            )}
            <button
              onClick={() => openPlayerLoadout(player)}
              className="p-1.5 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-gray-300 hover:text-white transition-colors"
              title={`View ${displayName}'s Loadout`}
            >
              <Eye className="w-3 h-3" />
            </button>
          </div>

          {quickSkinsMap[player.puuid] && (
            <div className="flex items-center gap-2">
              {quickSkinsMap[player.puuid].vandal?.icon && (
                <img
                  src={quickSkinsMap[player.puuid].vandal!.icon}
                  alt={quickSkinsMap[player.puuid].vandal!.name}
                  title={`Vandal: ${quickSkinsMap[player.puuid].vandal!.name}`}
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                  className="h-5 w-14 object-contain opacity-85 hover:opacity-100 transition-opacity"
                />
              )}
              {quickSkinsMap[player.puuid].phantom?.icon && (
                <img
                  src={quickSkinsMap[player.puuid].phantom!.icon}
                  alt={quickSkinsMap[player.puuid].phantom!.name}
                  title={`Phantom: ${quickSkinsMap[player.puuid].phantom!.name}`}
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                  className="h-5 w-14 object-contain opacity-85 hover:opacity-100 transition-opacity"
                />
              )}
            </div>
            )}

          {quickStatsMap[player.puuid] && (
            <div className="flex items-center gap-3 text-center pt-0.5">
              <div>
                <div className="text-[11px] font-black font-mono text-white leading-tight">
                  {quickStatsMap[player.puuid].kd}
                </div>
                <div className="text-[8px] font-bold uppercase text-gray-500">KD</div>
              </div>
              <div>
                <div className="text-[11px] font-black font-mono text-white leading-tight">
                  {quickStatsMap[player.puuid].ps}
                </div>
                <div className="text-[8px] font-bold uppercase text-gray-500">PS</div>
              </div>
              <div>
                <div className="text-[11px] font-black font-mono text-white leading-tight">
                  {quickStatsMap[player.puuid].hsPct}%
                </div>
                <div className="text-[8px] font-bold uppercase text-gray-500">HS</div>
              </div>
              <div>
                <div className="text-[11px] font-black font-mono text-white leading-tight">
                  {quickStatsMap[player.puuid].wrPct}%
                </div>
                <div className="text-[8px] font-bold uppercase text-gray-500">WR</div>
              </div>
            </div>
          )}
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
        title={subTab === "lobby" ? "Lobby" : resolvedMap || "Live Match"}
        subtitle={
          subTab === "lobby"
            ? "Build your party, choose a mode, and start matchmaking."
            : "Inspect live lobby ranks, party stacks, and player loadouts."
        }
        artUrl={
          subTab === "lobby" && myLivePlayer?.playerCardId
            ? `https://media.valorant-api.com/playercards/${myLivePlayer.playerCardId}/wideart.png`
            : undefined
        }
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
            {/* Inline Lineups/Setups Widget (hidden in DM, Team DM, Skirmish, Escalation, Snowball) */}
            {!/(deathmatch|hurm|tdm|teamdm|skirmish|ggteam|escalation|snowball)/i.test(matchData.queueId) && (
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
            )}

            {matchData.phase === "ingame" &&
              matchData.allyScore !== undefined &&
              matchData.enemyScore !== undefined && (
                <div className="flex items-center justify-center">
                  <div className="inline-flex items-center rounded-xl bg-[#0d0e14] border border-white/[0.08] overflow-hidden shadow-lg">
                    <div className="px-4 py-1.5 text-center bg-emerald-500/10 border-r border-white/[0.06]">
                      <div className="text-[8px] font-bold uppercase tracking-wider text-emerald-400">
                        ALLY
                      </div>
                      <div className="text-lg font-black font-mono text-white leading-tight">
                        {matchData.allyScore}
                      </div>
                    </div>
                    <div className="px-4 py-1.5 text-[9px] font-black uppercase tracking-widest text-gray-400">
                      FIRST TO 13
                    </div>
                    <div className="px-4 py-1.5 text-center bg-[#ff4655]/10 border-l border-white/[0.06]">
                      <div className="text-[8px] font-bold uppercase tracking-wider text-[#ff4655]">
                        ENEMY
                      </div>
                      <div className="text-lg font-black font-mono text-white leading-tight">
                        {matchData.enemyScore}
                      </div>
                    </div>
                  </div>
                </div>
              )}

            {matchData.queueId.toLowerCase() === "deathmatch" ? (
              <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-black text-white">Deathmatch Lobby</div>
                    <div className="text-[11px] text-gray-400">Free-for-all roster</div>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/[0.08] text-gray-300 font-mono">
                    {matchData.players.length} PLAYERS
                  </span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {matchData.players
                    .slice()
                    .sort((a, b) => {
                      const aSelf = a.puuid === selectedAccount?.puuid ? 0 : 1;
                      const bSelf = b.puuid === selectedAccount?.puuid ? 0 : 1;
                      return aSelf - bSelf;
                    })
                    .map((p) => renderPlayerRow(p))}
                </div>
              </div>
            ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              {
                title: "Ally Team",
                list: allyTeam,
                accent: "text-emerald-400",
                border: "border-emerald-500/20",
                palette: ["#38bdf8", "#a78bfa"],
              },
              {
                title: "Enemy Team",
                list: enemyTeam,
                accent: "text-[#ff4655]",
                border: "border-[#ff4655]/20",
                palette: ["#fb7185", "#fb923c"],
              },
            ].map((team) => {
              const TIER_ORDER = ["Unranked", "Iron", "Bronze", "Silver", "Gold", "Platinum", "Diamond", "Ascendant", "Immortal", "Radiant"];
              const ranked = team.list.filter((p) => p.rankTier !== "Unranked");
              const scoreOf = (p: LiveMatchPlayer) => {
                const base = Math.max(0, TIER_ORDER.indexOf(p.rankTier));
                return base === 0 ? 0 : base * 3 + (p.rankDivision || 1);
              };
              const highest = ranked.slice().sort((a, b) => scoreOf(b) - scoreOf(a))[0];
              const avgScore = ranked.length > 0 ? Math.round(ranked.reduce((s, p) => s + scoreOf(p), 0) / ranked.length) : 0;
              const avgTier = avgScore > 0 ? TIER_ORDER[Math.min(TIER_ORDER.length - 1, Math.floor(avgScore / 3))] : "Unranked";

              const partyCounts = new Map<string, number>();
              for (const p of team.list) {
                if (p.partyId) partyCounts.set(p.partyId, (partyCounts.get(p.partyId) ?? 0) + 1);
              }
              const groupIds = Array.from(partyCounts.entries())
                .filter(([, cnt]) => cnt >= 2)
                .map(([pid]) => pid);
              const groupColorMap = new Map<string, string>();
              groupIds.forEach((pid, idx) => {
                groupColorMap.set(pid, team.palette[idx % team.palette.length]);
              });
              const groupLabel =
                groupIds.length === 0
                  ? "No groups"
                  : groupIds
                      .map((pid) => {
                        const c = partyCounts.get(pid) ?? 0;
                        return c === 2 ? "Duo" : c === 3 ? "Trio" : `${c}-stack`;
                      })
                      .join(" + ");

              return (
                <div key={team.title} className={`rounded-2xl bg-[#0d0e14] border ${team.border} p-3.5 space-y-2.5`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className={`text-xs font-black uppercase tracking-wider ${team.accent}`}>
                      {team.title} &bull; {team.list.length} players
                    </span>
                    <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-gray-300">
                      {(
                        [
                          { role: "Duelist", color: "#ff4655" },
                          { role: "Initiator", color: "#38bdf8" },
                          { role: "Controller", color: "#a78bfa" },
                          { role: "Sentinel", color: "#34d399" },
                        ] as const
                      )
                        .map(({ role, color }) => ({
                          role,
                          color,
                          count: team.list.filter(
                            (p) => p.agentId && agentRoleMap[p.agentId.toLowerCase()] === role
                          ).length,
                        }))
                        .filter((r) => r.count > 0)
                        .map((r) => (
                          <span key={r.role} className="inline-flex items-center gap-1 font-medium">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: r.color }}
                            />
                            {r.count} {r.role}
                          </span>
                        ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-[#090a0f] border border-white/[0.05] text-[11px]">
                    <div>
                      <div className="text-[9px] text-gray-500 uppercase">Average rank</div>
                      <div className="font-bold text-white">{avgTier}</div>
                      <div className="text-[9px] text-gray-500">{ranked.length} of {team.list.length} ranked</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-gray-500 uppercase">Highest rank</div>
                      <div className="font-bold text-white">
                        {highest ? getRankLabel(highest.rankTier, highest.rankDivision) : "Unranked"}
                      </div>
                      <div className="text-[9px] text-gray-500 truncate">
                        {highest ? highest.riotId.split("#")[0] : "No ranked players"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-gray-500 uppercase">Party groups</div>
                      <div className="font-bold text-white">{groupLabel}</div>
                      <div className="text-[9px] text-gray-500">
                        {groupIds.length > 0 ? `${groupIds.length} group detected` : "Detected so far"}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {team.list.map((p) =>
                      renderPlayerRow(p, p.partyId ? groupColorMap.get(p.partyId) : undefined)
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          )}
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
      {/* Player Scout Right-Side Drawer (Valo Coach style) */}
      {scoutPlayer && (() => {
        const currentTier = scoutRankProfile?.currentTier ?? 0;
        const isCurrentRanked = scoutRankProfile
          ? currentTier >= 3
          : scoutPlayer.rankTier !== "Unranked";
        const currentLabel = scoutRankProfile
          ? scoutRankProfile.currentTierName
          : getRankLabel(scoutPlayer.rankTier, scoutPlayer.rankDivision);
        const currentRr = scoutRankProfile ? scoutRankProfile.currentRr : scoutPlayer.rr;

        const peakTier = scoutRankProfile?.peakTier ?? 0;
        const hasPeak = scoutRankProfile
          ? peakTier >= 3
          : Boolean(scoutPlayer.peakTier && scoutPlayer.peakTier !== "Unranked");
        const peakLabel = scoutRankProfile
          ? scoutRankProfile.peakTierName
          : scoutPlayer.peakTier && scoutPlayer.peakTier !== "Unranked"
          ? getRankLabel(scoutPlayer.peakTier, scoutPlayer.peakDivision ?? 0)
          : "Unranked";

        const [scoutName, scoutTag] = scoutPlayer.riotId.split("#");
        const latestAgentName = scoutMatches[0]?.agentId
          ? (scoutAgents[scoutMatches[0].agentId]?.name ?? resolvedAgents[scoutMatches[0].agentId]?.name)
          : undefined;
        const quickStats = quickStatsMap[scoutPlayer.puuid];

        const topAgentsList = (() => {
          const aMap = new Map<string, { id: string; games: number; wins: number; k: number; d: number }>();
          for (const sm of scoutMatches) {
            if (!sm.agentId) continue;
            const cur = aMap.get(sm.agentId) || { id: sm.agentId, games: 0, wins: 0, k: 0, d: 0 };
            cur.games += 1;
            if (sm.won) cur.wins += 1;
            cur.k += sm.kills;
            cur.d += sm.deaths;
            aMap.set(sm.agentId, cur);
          }
          return Array.from(aMap.values()).sort((a, b) => b.games - a.games);
        })();

        const wins = scoutMatches.filter((m) => m.won).length;
        const losses = scoutMatches.length - wins;
        const wr = scoutMatches.length > 0 ? Math.round((wins / scoutMatches.length) * 100) : 0;
        const totalK = scoutMatches.reduce((s, m) => s + m.kills, 0);
        const totalD = scoutMatches.reduce((s, m) => s + m.deaths, 0);
        const kdRatio = totalD > 0 ? (totalK / totalD).toFixed(2) : totalK.toFixed(2);
        const avgK = scoutMatches.length > 0 ? (totalK / scoutMatches.length).toFixed(1) : "0.0";
        const visibleMatches = scoutMatches.slice(0, scoutVisibleCount);

        return (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex justify-end"
          onClick={() => setScoutPlayer(null)}
        >
          <div
            className="w-full max-w-[560px] h-full bg-[#0b0c12] border-l border-white/10 p-5 space-y-4 shadow-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 pb-1">
              <div className="flex items-center gap-3 min-w-0">
                {scoutPlayer.agentId && resolvedAgents[scoutPlayer.agentId]?.iconUrl ? (
                  <img
                    src={resolvedAgents[scoutPlayer.agentId].iconUrl!}
                    alt=""
                    className="w-11 h-11 rounded-xl object-cover border border-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-white/5 border border-white/10 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1.5 truncate">
                    <span className="text-base font-black text-white truncate">{scoutName}</span>
                    {scoutTag && <span className="text-xs font-semibold text-gray-500">#{scoutTag}</span>}
                    <button
                      onClick={() => copyRiotId(scoutPlayer.riotId)}
                      className="p-1 rounded-md text-gray-500 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0 self-center"
                      title={`Copy ${scoutPlayer.riotId}`}
                    >
                      {copiedRiotId === scoutPlayer.riotId ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <div className="text-[11px] text-gray-400">
                    Player scout &bull; {latestAgentName ? `Recent: ${latestAgentName}` : scoutPlayer.agentId ? resolvedAgents[scoutPlayer.agentId]?.name : `Lv ${scoutPlayer.level}`}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => openScout(scoutPlayer, true)}
                  disabled={scoutLoading}
                  title="Refresh scout data"
                  className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.07] text-gray-400 hover:text-white transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${scoutLoading ? "animate-spin" : ""}`} />
                </button>
                <button
                  onClick={() => setScoutPlayer(null)}
                  className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.07] text-gray-400 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Current Rank & Career Peak */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center gap-3">
                {scoutRankProfile && currentTier >= 3 ? (
                  <img
                    src={`https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${currentTier}/smallicon.png`}
                    alt={currentLabel}
                    className="w-9 h-9 object-contain shrink-0"
                  />
                ) : isCurrentRanked ? (
                  <img
                    src={getRankIconUrl(scoutPlayer.rankTier, scoutPlayer.rankDivision)}
                    alt={scoutPlayer.rankTier}
                    className="w-9 h-9 object-contain shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-xs font-black text-gray-500 shrink-0">
                    U
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[10px] text-gray-500 font-semibold">Current Rank</div>
                  <div className="text-sm font-black text-white truncate">{currentLabel}</div>
                  <div className="text-[11px] text-gray-400 font-mono truncate">
                    {isCurrentRanked ? `${currentRr} RR` : "Unranked / Placement"}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center gap-3">
                {scoutRankProfile && peakTier >= 3 ? (
                  <img
                    src={`https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${peakTier}/smallicon.png`}
                    alt={peakLabel}
                    className="w-9 h-9 object-contain shrink-0"
                  />
                ) : hasPeak && scoutPlayer.peakTier ? (
                  <img
                    src={getRankIconUrl(scoutPlayer.peakTier, scoutPlayer.peakDivision ?? 0)}
                    alt={scoutPlayer.peakTier}
                    className="w-9 h-9 object-contain shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-xs font-black text-gray-500 shrink-0">
                    U
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[10px] text-gray-500 font-semibold">Career peak</div>
                  <div className="text-sm font-black text-white truncate">{peakLabel}</div>
                  <div className="text-[11px] text-gray-400 truncate">
                    {scoutRankProfile?.peakSeasonName || (hasPeak ? "All-time best" : "No competitive peak")}
                  </div>
                </div>
              </div>
            </div>

            {/* Recent Performance (above Rank history | Top agents like Valo Coach) */}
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
                  onClick={() => openScout(scoutPlayer, true)}
                  className="px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-[10px] font-black uppercase text-amber-300 shrink-0"
                >
                  Retry Now
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-white">Recent performance</span>
                  <span className="text-[11px] text-gray-500 font-mono">{scoutMatches.length} matches</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-black text-emerald-400">
                    {wr}% <span className="font-medium text-gray-400">win rate</span>
                  </span>
                  <span className="text-[11px] text-gray-400 font-mono">
                    {wins}W - {losses}L
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#ff4655]/35 overflow-hidden">
                  <div className="h-full bg-emerald-400 transition-all" style={{ width: `${wr}%` }} />
                </div>
                <div className="grid grid-cols-4 gap-2.5 pt-1">
                  <div className="p-2.5 rounded-lg bg-[#0d0e14] border border-white/[0.04]">
                    <div className="text-base font-black text-emerald-400 font-mono">{kdRatio}</div>
                    <div className="text-[10px] text-gray-500">K/D Ratio</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0d0e14] border border-white/[0.04]">
                    <div className="text-base font-black text-white font-mono">
                      {quickStats && quickStats.ps > 0 ? quickStats.ps : "—"}
                    </div>
                    <div className="text-[10px] text-gray-500">Avg PS</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0d0e14] border border-white/[0.04]">
                    <div className="text-base font-black text-amber-300 font-mono">
                      {quickStats && quickStats.games > 0 ? `${quickStats.hsPct}%` : "—"}
                    </div>
                    <div className="text-[10px] text-gray-500">Headshot %</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0d0e14] border border-white/[0.04]">
                    <div className="text-base font-black text-sky-400 font-mono">{avgK}</div>
                    <div className="text-[10px] text-gray-500">Avg Kills</div>
                  </div>
                </div>
              </div>
            )}

            {/* Rank History & Top Agents Tabs */}
            {scoutRankProfile && (
              <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-3">
                <div className="flex items-center gap-4 border-b border-white/[0.06] pb-2">
                  <button
                    onClick={() => setScoutDrawerTab("rank")}
                    className={`flex items-center gap-1.5 text-xs font-bold pb-1 -mb-2 border-b-2 transition-colors ${
                      scoutDrawerTab === "rank"
                        ? "border-white text-white"
                        : "border-transparent text-gray-500 hover:text-gray-300"
                    }`}
                  >
                    <span>Rank history</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.07] text-gray-300 font-mono">
                      {scoutRankProfile.seasons.length}
                    </span>
                  </button>
                  <button
                    onClick={() => setScoutDrawerTab("agents")}
                    className={`flex items-center gap-1.5 text-xs font-bold pb-1 -mb-2 border-b-2 transition-colors ${
                      scoutDrawerTab === "agents"
                        ? "border-white text-white"
                        : "border-transparent text-gray-500 hover:text-gray-300"
                    }`}
                  >
                    <span>Top agents</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.07] text-gray-300 font-mono">
                      {topAgentsList.length}
                    </span>
                  </button>
                </div>

                {scoutDrawerTab === "rank" ? (
                  scoutRankProfile.seasons.length > 0 ? (
                    <div className="grid grid-cols-2 gap-2.5 max-h-40 overflow-y-auto pr-0.5">
                      {scoutRankProfile.seasons.map((s) => (
                        <div
                          key={s.seasonId}
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                            s.isPeak
                              ? "bg-amber-500/[0.05] border-amber-400/35"
                              : "bg-[#0d0e14] border-white/[0.06]"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={`https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${s.rankTier}/smallicon.png`}
                              alt={s.tierName}
                              className="w-6 h-6 object-contain shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-white truncate text-xs">{s.tierName}</span>
                                {s.isPeak && (
                                  <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/30">
                                    PEAK
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-gray-500 truncate">{s.seasonName}</div>
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono">
                            <div className="text-[10px] text-gray-400">{s.wins}W / {s.games} games</div>
                            {s.rr > 0 && <div className="text-[9px] text-amber-300">{s.rr} RR</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-[#0d0e14] border border-white/[0.06] text-xs text-gray-500">
                      No competitive rank history recorded.
                    </div>
                  )
                ) : topAgentsList.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {topAgentsList.map((agItem) => {
                      const info = scoutAgents[agItem.id] || resolvedAgents[agItem.id];
                      const agKd = agItem.d > 0 ? (agItem.k / agItem.d).toFixed(2) : agItem.k.toFixed(2);
                      const agWr = Math.round((agItem.wins / agItem.games) * 100);
                      return (
                        <div
                          key={agItem.id}
                          className="p-2.5 rounded-xl bg-[#0d0e14] border border-white/[0.06] flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {info?.iconUrl && (
                              <img src={info.iconUrl} alt="" className="w-7 h-7 rounded-lg object-cover shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="font-bold text-white truncate text-xs">{info?.name || "Agent"}</div>
                              <div className="text-[10px] text-gray-500">{agItem.games} matches</div>
                            </div>
                          </div>
                          <div className="text-right font-mono shrink-0">
                            <div className="text-[11px] font-bold text-emerald-400">{agWr}% WR</div>
                            <div className="text-[10px] text-gray-400">{agKd} K/D</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-[#0d0e14] border border-white/[0.06] text-xs text-gray-500">
                    No agent stats available.
                  </div>
                )}
              </div>
            )}

            {/* Recent Matches */}
            {!scoutLoading && !scoutError && scoutMatches.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Recent Matches</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/[0.06] text-gray-400 font-mono">
                    {visibleMatches.length}/{scoutMatches.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {visibleMatches.map((m) => {
                    const ag = m.agentId ? scoutAgents[m.agentId] : undefined;
                    const mapAsset = scoutMapAssets[m.mapId];
                    const mapName = mapAsset?.name || scoutMaps[m.mapId] || m.mapId;
                    const splash = mapAsset?.splashUrl || mapAsset?.listViewUrl || null;
                    const ago = formatRelativeAgo(m.startTimeMs);
                    return (
                      <div
                        key={m.matchId}
                        className="relative overflow-hidden p-3 rounded-xl bg-[#090a0f] border border-white/[0.07] flex items-center justify-between gap-3"
                      >
                        {splash && (
                          <img
                            src={splash}
                            alt=""
                            className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-20"
                          />
                        )}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090a0f]/95 via-[#090a0f]/75 to-[#090a0f]/90" />

                        <div className="relative z-10 flex items-center gap-3 min-w-0">
                          {ag?.iconUrl ? (
                            <img src={ag.iconUrl} alt={ag.name} className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                                  m.won ? "bg-emerald-500/20 text-emerald-400" : "bg-[#ff4655]/20 text-[#ff4655]"
                                }`}
                              >
                                {m.won ? "Victory" : "Defeat"}
                              </span>
                              <span className="text-xs font-bold text-white truncate">{mapName}</span>
                            </div>
                            <div className="text-[11px] text-gray-400 mt-0.5 truncate">
                              {m.queue}{ago ? ` • ${ago}` : ""}
                            </div>
                          </div>
                        </div>

                        <div className="relative z-10 text-right shrink-0">
                          <div className="text-sm font-black font-mono text-white">
                            {m.kills}/{m.deaths}/{m.assists}
                          </div>
                          <div className="text-[10px] font-mono text-gray-400">
                            {m.teamScore}:{m.enemyScore}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {scoutVisibleCount < scoutMatches.length && (
                  <button
                    onClick={() => setScoutVisibleCount((c) => c + 5)}
                    className="w-full py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-bold text-gray-200 transition-colors"
                  >
                    Load 5 more
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        );
      })()}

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
                  {loadoutPlayer.riotId}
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
              <div className="space-y-4">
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

                {(() => {
                  const sfItems: { id: string; kind: "SPRAY" | "FLEX"; name: string; icon: string }[] = [];
                  const seenSf = new Set<string>();
                  for (const sid of liveLoadout?.sprays ?? []) {
                    const key = sid.toLowerCase();
                    if (seenSf.has(key)) continue;
                    seenSf.add(key);
                    const info = sprayCatalog[key];
                    if (info) sfItems.push({ id: key, kind: "SPRAY", name: info.name, icon: info.icon });
                  }
                  for (const fid of liveLoadout?.flexes ?? []) {
                    const key = fid.toLowerCase();
                    if (seenSf.has(key)) continue;
                    seenSf.add(key);
                    const fInfo = flexCatalog[key];
                    if (fInfo) {
                      sfItems.push({ id: key, kind: "FLEX", name: fInfo.name, icon: fInfo.icon });
                    } else if (sprayCatalog[key]) {
                      sfItems.push({ id: key, kind: "SPRAY", name: sprayCatalog[key].name, icon: sprayCatalog[key].icon });
                    }
                  }
                  if (sfItems.length === 0) return null;
                  return (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-500">
                        <span>SPRAYS &amp; FLEXES</span>
                        <span className="font-mono text-gray-400">{sfItems.length}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {sfItems.map((item) => (
                          <div
                            key={`${item.kind}-${item.id}`}
                            className="p-3 rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center gap-3"
                          >
                            {item.icon ? (
                              <img src={item.icon} alt={item.name} className="w-10 h-10 object-contain shrink-0 rounded" />
                            ) : (
                              <div className="w-10 h-10 rounded bg-white/5 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                                {item.kind}
                              </div>
                              <div className="text-xs font-bold text-white truncate">{item.name}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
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
                â† Previous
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
                Next â†’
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
