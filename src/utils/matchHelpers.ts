export function mapLineupAbilityName(name: string): string {
  const clean = name.trim();
  const ALIASES: Record<string, string> = {
    "Hunter's Fury": "Hunters Fury",
    "Viper's Pit": "Vipers Pit",
    "FRAG/ment": "Frag_Ment",
    "FLASH/drive": "Flash_Drive",
    "ZERO/point": "Zero_Point",
    "Nebula / Dissipate": "Nebula_Dissipate",
  };
  if (ALIASES[clean]) return ALIASES[clean];
  return clean.replace(/\s*\/\s*/g, "_").replace(/'/g, "");
}

/**
 * lineupsvalorant.com cross-tags shared-trajectory projectiles in a colon-separated
 * `abilities` string (e.g. `"Slow Orb:Snake Bite"`). The entry order is NOT
 * reliable: that Sage-first row is actually a Viper molly (title/images), and
 * `"Slow Orb:Razorvine"` is not a Sage throw either. The only rows we can
 * trust to belong to the requested agent are single-ability rows, so keep
 * only those whose one ability is in the requested set. Non-string / empty
 * values (setups) pass through.
 */
export function matchesPrimaryLineupAbility(
  rawAbilities: unknown,
  allowedAbilities: string[]
): boolean {
  if (allowedAbilities.length === 0) return true;
  if (typeof rawAbilities !== "string" || !rawAbilities.trim()) return true;
  const entries = [...new Set(rawAbilities.split(":").map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (entries.length !== 1) return false;
  return allowedAbilities.some((a) => a.trim().toLowerCase() === entries[0]);
}

/**
 * Latest-only: the dataset carries no patch/version field in list results,
 * and ids are auto-increment upload order (id 6000 ≈ Jul 2025, 7000 ≈
 * Oct 2025, 8500 ≈ Oct 2026). Drop lineups older than id 6000 and sort
 * newest first. Setup ids are a separate small sequence with no reliable
 * date mapping, so setups are only sorted newest first.
 */
export function keepLatestLineups<T extends { id?: number }>(
  rows: T[],
  resultType: "lineup" | "setup"
): T[] {
  const kept = resultType === "lineup" ? rows.filter((r) => (r.id ?? 0) >= 6000) : [...rows];
  return kept.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
}

export function formatQueueName(queueId?: string | null): string {
  const q = (queueId || "").trim().toLowerCase();
  const MAP: Record<string, string> = {
    competitive: "Competitive",
    unrated: "Unrated",
    swiftplay: "Swiftplay",
    spikerush: "Spike Rush",
    deathmatch: "Deathmatch",
    ggteam: "Escalation",
    hurm: "Team Deathmatch",
    premier: "Premier",
    onefa: "Replication",
    snowball: "Snowball Fight",
    custom: "Custom Game",
    customgame: "Custom Game",
    "": "Custom Game",
  };
  if (MAP[q]) return MAP[q];
  return q.charAt(0).toUpperCase() + q.slice(1);
}

export interface ResolvedAgent {
  name: string;
  iconUrl: string | null;
}

export interface ResolvedMapAsset {
  name: string;
  splashUrl: string | null;
  minimapUrl: string | null;
  listViewUrl: string | null;
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
}

export interface ResolvedWeapon {
  name: string;
  iconUrl: string | null;
}

const agentCache = new Map<string, ResolvedAgent>();
let mapsCache: Map<string, string> | null = null;
let mapsLoading: Promise<void> | null = null;
let mapAssetsCache: Map<string, ResolvedMapAsset> | null = null;
let mapAssetsLoading: Promise<void> | null = null;
let weaponsCache: Map<string, ResolvedWeapon> | null = null;
let weaponsLoading: Promise<void> | null = null;

export async function resolveAgent(agentUuid?: string): Promise<ResolvedAgent> {
  if (!agentUuid) return { name: "Agent", iconUrl: null };
  const cached = agentCache.get(agentUuid);
  if (cached) return cached;

  try {
    const resp = await fetch(`https://valorant-api.com/v1/agents/${agentUuid}`);
    if (resp.ok) {
      const json = await resp.json();
      const d = json.data;
      const agent: ResolvedAgent = {
        name: d?.displayName ?? "Agent",
        iconUrl: d?.displayIcon ?? null,
      };
      agentCache.set(agentUuid, agent);
      return agent;
    }
  } catch {
    // ignore
  }
  return { name: "Agent", iconUrl: null };
}

export async function resolveMapName(mapUrl: string): Promise<string> {
  if (!mapUrl) return "Unknown";
  // Share one in-flight fetch: callers resolve maps in parallel
  // (Promise.all over match cards), and marking the cache ready before
  // the fetch lands made every parallel caller miss and fall back.
  if (!mapsCache) {
    mapsLoading ??= (async () => {
      const cache = new Map<string, string>();
      try {
        const resp = await fetch("https://valorant-api.com/v1/maps");
        if (resp.ok) {
          const json = await resp.json();
          for (const m of json.data ?? []) {
            if (m.mapUrl && m.displayName) {
              cache.set(m.mapUrl.toLowerCase(), m.displayName);
            }
          }
        }
      } catch {
        // ignore
      }
      mapsCache = cache;
    })();
    await mapsLoading;
  }

  const found = mapsCache?.get(mapUrl.toLowerCase());
  if (found) return found;

  // Fallback: map Riot internal codenames to official names
  const parts = mapUrl.split("/").filter(Boolean);
  const raw = (parts[parts.length - 1] ?? "Unknown").toLowerCase();
  const CODENAMES: Record<string, string> = {
    jam: "Lotus",
    plummet: "Abyss",
    infinity: "Abyss",
    pitt: "Pearl",
    canyon: "Fracture",
    foxtrot: "Breeze",
    port: "Icebox",
    juliett: "Sunset",
    triad: "Haven",
    duality: "Bind",
    bonsai: "Split",
    ascent: "Ascent",
    rook: "Corrode",
  };
  return CODENAMES[raw] ?? parts[parts.length - 1] ?? "Unknown";
}

export async function resolveMapAsset(mapUrl: string): Promise<ResolvedMapAsset> {
  if (!mapAssetsCache) {
    mapAssetsLoading ??= (async () => {
      const cache = new Map<string, ResolvedMapAsset>();
      try {
        const resp = await fetch("https://valorant-api.com/v1/maps");
        if (resp.ok) {
          const json = await resp.json();
          for (const m of json.data ?? []) {
            if (m.mapUrl && m.displayName) {
              const asset = {
                name: m.displayName,
                splashUrl: m.splash || m.listViewIcon || null,
                minimapUrl: m.displayIcon || null,
                listViewUrl: m.listViewIcon || m.splash || null,
                xMultiplier: m.xMultiplier ?? 0,
                yMultiplier: m.yMultiplier ?? 0,
                xScalarToAdd: m.xScalarToAdd ?? 0,
                yScalarToAdd: m.yScalarToAdd ?? 0,
              };
              cache.set(m.mapUrl.toLowerCase(), asset);
              if (m.uuid) cache.set(String(m.uuid).toLowerCase(), asset);
              cache.set(m.displayName.toLowerCase(), asset);
            }
          }
        }
      } catch {
        // ignore
      }
      mapAssetsCache = cache;
    })();
    await mapAssetsLoading;
  }
  const found = mapUrl ? mapAssetsCache?.get(mapUrl.toLowerCase()) : undefined;
  if (found) return found;
  const fallbackName = await resolveMapName(mapUrl);
  const byName = mapAssetsCache?.get(fallbackName.toLowerCase());
  if (byName) return byName;
  return {
    name: fallbackName,
    splashUrl: null,
    minimapUrl: null,
    listViewUrl: null,
    xMultiplier: 0,
    yMultiplier: 0,
    xScalarToAdd: 0,
    yScalarToAdd: 0,
  };
}

export async function resolveWeaponsMap(): Promise<Record<string, ResolvedWeapon>> {
  if (!weaponsCache) {
    weaponsLoading ??= (async () => {
      const cache = new Map<string, ResolvedWeapon>();
      try {
        const resp = await fetch("https://valorant-api.com/v1/weapons");
        if (resp.ok) {
          const json = await resp.json();
          for (const w of json.data ?? []) {
            if (w.uuid && w.displayName) {
              cache.set(w.uuid.toLowerCase(), {
                name: w.displayName,
                iconUrl: w.killStreamIcon || w.displayIcon || null,
              });
            }
          }
        }
      } catch {
        // ignore
      }
      weaponsCache = cache;
    })();
    await weaponsLoading;
  }
  return Object.fromEntries((weaponsCache ?? new Map()).entries());
}

export function clearMatchHelpersCache(): void {
  agentCache.clear();
  mapsCache = null;
  mapsLoading = null;
  mapAssetsCache = null;
  mapAssetsLoading = null;
  weaponsCache = null;
  weaponsLoading = null;
}
