export interface ResolvedStoreItem {
  uuid: string;
  name: string;
  iconUrl: string | null;
  largeUrl?: string | null;
  typeLabel?: string;
}

const skinCache = new Map<string, ResolvedStoreItem>();
const accessoryCache = new Map<string, ResolvedStoreItem>();

const ITEM_TYPE_ENDPOINT: Record<string, { path: string; label: string }> = {
  "3f296c07-64c3-494c-923b-fe692a4fa1bd": { path: "playercards", label: "Player Card" },
  "dd3bf334-87f3-40bd-b043-682a57a8dc3a": { path: "buddies/levels", label: "Gun Buddy" },
  "d5f120f8-ff8c-4aac-92ea-f2b5acbe9475": { path: "sprays", label: "Spray" },
  "de7caa6b-adf7-4588-bbd1-143831e786c6": { path: "playertitles", label: "Title" },
};

export async function resolveSkinLevel(uuid: string): Promise<ResolvedStoreItem> {
  const cached = skinCache.get(uuid);
  if (cached) return cached;

  try {
    const resp = await fetch(`https://valorant-api.com/v1/weapons/skinlevels/${uuid}`);
    if (resp.ok) {
      const json = await resp.json();
      const d = json.data;
      const item: ResolvedStoreItem = {
        uuid,
        name: d?.displayName ?? "Unknown Skin",
        iconUrl: d?.displayIcon ?? null,
        largeUrl: d?.displayIcon ?? null,
        typeLabel: "Weapon Skin",
      };
      skinCache.set(uuid, item);
      return item;
    }
  } catch {
    // ignore
  }
  return { uuid, name: "Weapon Skin", iconUrl: null };
}

export async function resolveAccessory(uuid: string, itemTypeId: string): Promise<ResolvedStoreItem> {
  const cached = accessoryCache.get(uuid);
  if (cached) return cached;

  const meta = ITEM_TYPE_ENDPOINT[itemTypeId];
  if (!meta) {
    return { uuid, name: "Accessory", iconUrl: null, typeLabel: "Item" };
  }

  try {
    const resp = await fetch(`https://valorant-api.com/v1/${meta.path}/${uuid}`);
    if (resp.ok) {
      const json = await resp.json();
      const d = json.data;
      const item: ResolvedStoreItem = {
        uuid,
        name: d?.displayName ?? d?.titleText ?? meta.label,
        iconUrl: d?.smallArt ?? d?.displayIcon ?? null,
        largeUrl: d?.largeArt ?? d?.fullTransparentIcon ?? d?.fullIcon ?? d?.displayIcon ?? null,
        typeLabel: meta.label,
      };
      accessoryCache.set(uuid, item);
      return item;
    }
  } catch {
    // ignore
  }
  return { uuid, name: meta.label, iconUrl: null, typeLabel: meta.label };
}

export function formatCountdown(seconds: number): string {
  if (seconds <= 0) return "Resetting";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  return `${h}h ${m}m`;
}

export function clearStoreCatalogCache(): void {
  skinCache.clear();
  accessoryCache.clear();
}
