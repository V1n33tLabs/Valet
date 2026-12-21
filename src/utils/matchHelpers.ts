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
let mapAssetsCache: Map<string, ResolvedMapAsset> | null = null;
let weaponsCache: Map<string, ResolvedWeapon> | null = null;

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
  if (!mapsCache) {
    mapsCache = new Map<string, string>();
    try {
      const resp = await fetch("https://valorant-api.com/v1/maps");
      if (resp.ok) {
        const json = await resp.json();
        for (const m of json.data ?? []) {
          if (m.mapUrl && m.displayName) {
            mapsCache.set(m.mapUrl.toLowerCase(), m.displayName);
          }
        }
      }
    } catch {
      // ignore
    }
  }

  const found = mapsCache.get(mapUrl.toLowerCase());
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
    mapAssetsCache = new Map<string, ResolvedMapAsset>();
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
            mapAssetsCache.set(m.mapUrl.toLowerCase(), asset);
            if (m.uuid) mapAssetsCache.set(String(m.uuid).toLowerCase(), asset);
            mapAssetsCache.set(m.displayName.toLowerCase(), asset);
          }
        }
      }
    } catch {
      // ignore
    }
  }
  const found = mapUrl ? mapAssetsCache.get(mapUrl.toLowerCase()) : undefined;
  if (found) return found;
  const fallbackName = await resolveMapName(mapUrl);
  const byName = mapAssetsCache.get(fallbackName.toLowerCase());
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
    weaponsCache = new Map<string, ResolvedWeapon>();
    try {
      const resp = await fetch("https://valorant-api.com/v1/weapons");
      if (resp.ok) {
        const json = await resp.json();
        for (const w of json.data ?? []) {
          if (w.uuid && w.displayName) {
            weaponsCache.set(w.uuid.toLowerCase(), {
              name: w.displayName,
              iconUrl: w.killStreamIcon || w.displayIcon || null,
            });
          }
        }
      }
    } catch {
      // ignore
    }
  }
  return Object.fromEntries(weaponsCache.entries());
}

export function clearMatchHelpersCache(): void {
  agentCache.clear();
  mapsCache = null;
  mapAssetsCache = null;
  weaponsCache = null;
}
