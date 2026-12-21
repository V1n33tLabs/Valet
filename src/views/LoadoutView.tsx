import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Briefcase, RefreshCw, Loader2, AlertCircle, Bookmark, Trash2, Shuffle, X, Search, Play, Square } from "lucide-react";
import type { Account, FetchedLoadoutData } from "../types/account";

interface WeaponApiChroma {
  uuid: string;
  displayName: string;
  displayIcon?: string | null;
  fullRender?: string | null;
  swatch?: string | null;
  streamedVideo?: string | null;
}

interface WeaponApiLevel {
  uuid: string;
  displayName: string;
  levelItem?: string | null;
  displayIcon?: string | null;
  streamedVideo?: string | null;
}

interface WeaponApiSkin {
  uuid: string;
  displayName: string;
  displayIcon?: string | null;
  chromas: WeaponApiChroma[];
  levels?: WeaponApiLevel[];
}

interface WeaponApiItem {
  uuid: string;
  displayName: string;
  category: string;
  displayIcon: string;
  skins: WeaponApiSkin[];
}

interface BuddyApiItem {
  uuid: string;
  displayName: string;
  displayIcon?: string | null;
}

let cachedWeapons: WeaponApiItem[] | null = null;
let cachedBuddies: BuddyApiItem[] | null = null;

export function clearLoadoutCatalogCache(): void {
  cachedWeapons = null;
  cachedBuddies = null;
}

async function fetchAllWeapons(): Promise<WeaponApiItem[]> {
  if (cachedWeapons) return cachedWeapons;
  const res = await fetch("https://valorant-api.com/v1/weapons");
  if (!res.ok) throw new Error("Failed to fetch Valorant weapons catalog");
  const json = await res.json();
  cachedWeapons = json.data ?? [];
  return cachedWeapons!;
}

async function fetchAllBuddies(): Promise<BuddyApiItem[]> {
  if (cachedBuddies) return cachedBuddies;
  try {
    const res = await fetch("https://valorant-api.com/v1/buddies");
    if (!res.ok) return [];
    const json = await res.json();
    cachedBuddies = json.data ?? [];
    return cachedBuddies!;
  } catch {
    return [];
  }
}

interface LoadoutViewProps {
  accounts: Account[];
  activeAccount: Account | null;
}

export function LoadoutView({ accounts, activeAccount }: LoadoutViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    activeAccount?.id || accounts[0]?.id || ""
  );
  const [loadout, setLoadout] = useState<FetchedLoadoutData | null>(null);
  const [weapons, setWeapons] = useState<WeaponApiItem[]>([]);
  const [buddies, setBuddies] = useState<BuddyApiItem[]>([]);
  const [inspectWeaponName, setInspectWeaponName] = useState<string | null>(null);
  const [inspectSkinUuid, setInspectSkinUuid] = useState<string | null>(null);
  const [inspectLevelIdx, setInspectLevelIdx] = useState<number>(0);
  const [inspectChromaIdx, setInspectChromaIdx] = useState<number>(0);
  const [inspectSearch, setInspectSearch] = useState<string>("");
  const [inspectPlayingVideo, setInspectPlayingVideo] = useState<boolean>(false);
  const [cardWideUrl, setCardWideUrl] = useState<string | null>(null);
  const [cardName, setCardName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presets, setPresets] = useState<{ id: string; name: string; count: number }[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("valet_loadout_presets") || "[]");
    } catch {
      return [];
    }
  });

  const saveCurrentPreset = () => {
    if (!loadout || presets.length >= 10) return;
    const next = [
      ...presets,
      {
        id: String(Date.now()),
        name: `${selectedAccount?.riotId?.split("#")[0] || "Preset"} #${presets.length + 1}`,
        count: loadout.guns.length,
      },
    ];
    setPresets(next);
    localStorage.setItem("valet_loadout_presets", JSON.stringify(next));
  };

  const deletePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    localStorage.setItem("valet_loadout_presets", JSON.stringify(next));
  };

  useEffect(() => {
    if (!selectedId && (activeAccount?.id || accounts[0]?.id)) {
      setSelectedId(activeAccount?.id || accounts[0]?.id || "");
    }
  }, [activeAccount?.id, accounts, selectedId]);

  const selectedAccount =
    accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0] || null;

  const loadLoadout = async (acc: Account | null = selectedAccount) => {
    if (!acc) return;
    if (!acc.profileId) {
      setError("No saved session for this account. Sign in again to view loadout.");
      setLoadout(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [data, weaponCatalog, buddyCatalog] = await Promise.all([
        invoke<FetchedLoadoutData>("fetch_account_loadout", {
          profileId: acc.profileId,
          fallbackRegion: acc.region ?? null,
        }),
        fetchAllWeapons(),
        fetchAllBuddies(),
      ]);
      setLoadout(data);
      setWeapons(weaponCatalog);
      setBuddies(buddyCatalog);

      if (data.playerCardId) {
        try {
          const cardRes = await fetch(
            `https://valorant-api.com/v1/playercards/${data.playerCardId}`
          );
          if (cardRes.ok) {
            const cardJson = await cardRes.json();
            setCardWideUrl(cardJson.data?.wideArt || cardJson.data?.largeArt || null);
            setCardName(cardJson.data?.displayName || null);
          }
        } catch {
          setCardWideUrl(null);
        }
      } else {
        setCardWideUrl(null);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedAccount) {
      loadLoadout(selectedAccount);
    }
  }, [selectedAccount?.id]);

  const weaponMap = new Map(weapons.map((w) => [w.uuid.toLowerCase(), w]));
  const buddyMap = new Map(buddies.map((b) => [b.uuid.toLowerCase(), b]));
  const ownedLevelSet = new Set(
    (loadout?.ownedSkinLevelIds ?? []).map((id) => id.toLowerCase())
  );
  const ownedChromaSet = new Set(
    (loadout?.ownedChromaIds ?? []).map((id) => id.toLowerCase())
  );
  const gunByName = new Map(
    (loadout?.guns ?? []).map((g) => [
      weaponMap.get(g.gunId.toLowerCase())?.displayName ?? "",
      g,
    ])
  );

  const isSkinOwned = (sk: WeaponApiSkin, equippedSkinId?: string) => {
    if (sk.displayName.toLowerCase().includes("random")) return false;
    if (equippedSkinId && sk.uuid.toLowerCase() === equippedSkinId) return true;
    if (sk.displayName.toLowerCase().startsWith("standard ")) return true;
    if (ownedLevelSet.size === 0 && ownedChromaSet.size === 0) return false;
    return (
      Boolean(sk.levels?.some((lv) => ownedLevelSet.has(lv.uuid.toLowerCase()))) ||
      Boolean(sk.chromas?.some((ch) => ownedChromaSet.has(ch.uuid.toLowerCase())))
    );
  };

  const openInspect = (weaponName: string) => {
    const gun = gunByName.get(weaponName);
    const weapon = weapons.find((w) => w.displayName === weaponName);
    if (!weapon) return;
    const eqId = gun?.skinId?.toLowerCase();
    const ownedList = weapon.skins.filter((s) => isSkinOwned(s, eqId));
    const eqSkin = eqId
      ? ownedList.find((s) => s.uuid.toLowerCase() === eqId)
      : undefined;
    const defaultSkin = eqSkin || ownedList[0] || weapon.skins[0];
    const eqChromaIdx =
      gun && defaultSkin
        ? Math.max(
            0,
            defaultSkin.chromas.findIndex((c) => c.uuid.toLowerCase() === gun.chromaId.toLowerCase())
          )
        : 0;
    setInspectWeaponName(weaponName);
    setInspectSkinUuid(defaultSkin?.uuid ?? null);
    setInspectChromaIdx(eqChromaIdx);
    setInspectLevelIdx(Math.max(0, (defaultSkin?.levels?.length ?? 1) - 1));
    setInspectSearch("");
    setInspectPlayingVideo(false);
  };

  const renderGunTile = (name: string) => {
    const gun = gunByName.get(name);
    const weapon = weapons.find((w) => w.displayName === name);
    const skin = gun
      ? weapon?.skins.find((s) => s.uuid.toLowerCase() === gun.skinId.toLowerCase())
      : undefined;
    const chroma = gun
      ? skin?.chromas.find((c) => c.uuid.toLowerCase() === gun.chromaId.toLowerCase())
      : undefined;
    const buddy = gun?.buddyId ? buddyMap.get(gun.buddyId.toLowerCase()) : undefined;
    const isRandomFav =
      skin?.displayName?.toLowerCase().includes("random") ||
      gun?.skinId === "00000000-0000-0000-0000-000000000000";
    const icon =
      chroma?.fullRender ||
      chroma?.displayIcon ||
      skin?.displayIcon ||
      weapon?.displayIcon;

    return (
      <div
        key={name}
        onClick={() => openInspect(name)}
        title={`Inspect ${name} skins & variants`}
        className="flex-1 min-h-0 flex flex-col justify-between rounded-xl bg-[#0d0e14] border border-white/[0.06] hover:border-[#ff4655]/45 cursor-pointer transition-all p-2.5 gap-1.5"
      >
        <div className="text-[11px] font-bold text-white leading-tight shrink-0">{name}</div>
        <div className="relative flex-1 min-h-0 flex items-center justify-center rounded-lg bg-[#090a0f] px-2 py-1 overflow-hidden">
          {isRandomFav ? (
            <Shuffle className="w-4 h-4 text-white/85" />
          ) : icon ? (
            <img
              src={icon}
              alt={skin?.displayName || name}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <Briefcase className="w-4 h-4 text-gray-600" />
          )}
        </div>
        <div className="flex items-center justify-between gap-1.5">
          <div className="text-[10px] text-gray-300 font-medium truncate">
            {isRandomFav ? "Random Favorite Skin" : skin?.displayName ?? `Standard ${name}`}
          </div>
          {buddy?.displayIcon ? (
            <div
              title={buddy.displayName}
              className="w-6 h-6 rounded-full bg-[#12131c] border border-white/15 flex items-center justify-center p-0.5 shrink-0"
            >
              <img src={buddy.displayIcon} alt={buddy.displayName} className="w-full h-full object-contain" />
            </div>
          ) : (
            <div className="w-6 h-6 rounded-full bg-[#090a0f] border border-white/[0.06] shrink-0 opacity-40" />
          )}
        </div>
      </div>
    );
  };

  const renderGroup = (title: string, names: string[], grow = false) => (
    <div className={`flex flex-col gap-1.5 min-h-0 ${grow ? "flex-1" : ""}`}>
      <div className="flex items-center justify-between px-1 shrink-0">
        <span className="text-[10px] font-bold text-gray-400">{title}</span>
        <span className="text-[9px] font-mono text-gray-500">{names.length}</span>
      </div>
      <div className="flex-1 min-h-0 flex flex-col gap-1.5">{names.map(renderGunTile)}</div>
    </div>
  );

  return (
    <div className="h-full flex flex-col p-4 gap-2.5 overflow-hidden">
      {/* Compact Top Header */}
      <div className="relative shrink-0 rounded-xl overflow-hidden border border-white/[0.07] bg-[#0d0e14] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {cardWideUrl && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            <img
              src={cardWideUrl}
              alt=""
              className="w-full h-full object-cover object-center opacity-25"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0d0e14]/90 via-[#0d0e14]/65 to-[#0d0e14]/90" />
          </div>
        )}
        <div className="relative z-10 flex items-center gap-3.5">
          {cardWideUrl && (
            <img
              src={cardWideUrl}
              alt={cardName || "Player Card"}
              className="h-12 w-40 rounded-lg object-cover border border-white/15 shadow shrink-0 hidden sm:block"
            />
          )}
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-black tracking-tight text-gradient-riot">🎒 Current loadout</h1>
              <span
                className={`px-2 py-0.5 rounded text-[9px] font-black uppercase border ${
                  loadout
                    ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                    : "bg-white/[0.06] text-gray-400 border-white/10"
                }`}
              >
                {loadout ? "CONNECTED" : "INVENTORY"}
              </span>
            </div>
            <div className="text-[11px] text-gray-400">
              Equipped in VALORANT{cardName ? ` • Card: ${cardName}` : ""}
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2">
          {accounts.length > 0 && (
            <select
              value={selectedAccount?.id ?? ""}
              onChange={(e) => setSelectedId(e.target.value)}
              className="bg-[#090a0f] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-200 focus:outline-none focus:border-[#ff4655]/50"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.riotId || acc.displayName}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={saveCurrentPreset}
            disabled={!loadout || presets.length >= 10}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-bold text-white"
          >
            <Bookmark className="w-3.5 h-3.5 text-[#ff4655]" />
            Save ({presets.length}/10)
          </button>
          <button
            onClick={() => loadLoadout(selectedAccount)}
            disabled={loading || !selectedAccount}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-white transition-all disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Sync
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !loadout ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-[#ff4655] animate-spin" />
          <span className="text-xs text-gray-400">Loading equipped loadout...</span>
        </div>
      ) : !loadout ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-10 text-center">
          <Briefcase className="w-9 h-9 text-gray-600 mx-auto mb-3" />
          <h2 className="text-sm font-bold text-white">No Loadout Loaded</h2>
          <p className="text-xs text-gray-400 mt-1">
            Select a saved account with a valid session to view its equipped skins.
          </p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          {presets.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-1 shrink-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                Saved presets:
              </span>
              {presets.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#0d0e14] border border-white/10 text-[11px] font-semibold text-white"
                >
                  {p.name}
                  <button
                    onClick={() => deletePreset(p.id)}
                    className="text-gray-500 hover:text-[#ff4655]"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-stretch">
            <div className="lg:col-span-2 flex flex-col min-h-0">
              {renderGroup("Sidearms", ["Classic", "Shorty", "Frenzy", "Ghost", "Bandit", "Sheriff"], true)}
            </div>
            <div className="lg:col-span-3 flex flex-col gap-2.5 min-h-0">
              {renderGroup("SMGs", ["Stinger", "Spectre"], true)}
              {renderGroup("Shotguns", ["Bucky", "Judge"], true)}
              {renderGroup("Melee", ["Melee"], true)}
            </div>
            <div className="lg:col-span-4 flex flex-col min-h-0">
              {renderGroup("Rifles", ["Bulldog", "Guardian", "Warden", "Phantom", "Vandal"], true)}
            </div>
            <div className="lg:col-span-3 flex flex-col gap-2.5 min-h-0">
              {renderGroup("Sniper rifles", ["Marshal", "Outlaw", "Operator"], true)}
              {renderGroup("Machine guns", ["Ares", "Odin"], true)}
            </div>
          </div>
        </div>
      )}

      {/* Skin & Variant Inspector Modal */}
      {inspectWeaponName && (() => {
        const w = weapons.find((x) => x.displayName === inspectWeaponName);
        if (!w) return null;
        const gun = gunByName.get(inspectWeaponName);
        const equippedSkinId = gun?.skinId?.toLowerCase();
        const visibleSkins = w.skins.filter(
          (s) =>
            isSkinOwned(s, equippedSkinId) &&
            (!inspectSearch.trim() ||
              s.displayName.toLowerCase().includes(inspectSearch.toLowerCase()))
        );
        const activeSkin =
          w.skins.find((s) => s.uuid === inspectSkinUuid) || visibleSkins[0] || w.skins[0];
        const chromas = activeSkin?.chromas ?? [];
        const levels = activeSkin?.levels ?? [];
        const activeChroma = chromas[inspectChromaIdx] || chromas[0];
        const activeLevel = levels[inspectLevelIdx] || levels[levels.length - 1];
        const videoUrl = activeChroma?.streamedVideo || activeLevel?.streamedVideo || null;
        const previewImg =
          activeChroma?.fullRender ||
          activeChroma?.displayIcon ||
          activeLevel?.displayIcon ||
          activeSkin?.displayIcon ||
          w.displayIcon;
        const isEquipped =
          Boolean(equippedSkinId) && activeSkin?.uuid.toLowerCase() === equippedSkinId;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
            onClick={() => setInspectWeaponName(null)}
          >
            <div
              className="w-full max-w-4xl rounded-2xl bg-[#0d0e14] border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between bg-[#090a0f]">
                <div className="flex items-center gap-3">
                  <img src={w.displayIcon} alt={w.displayName} className="h-6 object-contain opacity-90" />
                  <div>
                    <div className="text-base font-black text-white">{w.displayName}</div>
                    <div className="text-[10px] text-gray-500">
                      {visibleSkins.length} skins • {chromas.length} variants
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setInspectWeaponName(null)}
                  className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0 overflow-hidden">
                {/* Left Skin List */}
                <div className="md:col-span-4 border-r border-white/[0.06] flex flex-col min-h-0 bg-[#090a0f]">
                  <div className="p-3 border-b border-white/[0.05]">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={inspectSearch}
                        onChange={(e) => setInspectSearch(e.target.value)}
                        placeholder="Search skins..."
                        className="w-full bg-[#0d0e14] border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#ff4655]/50"
                      />
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2 space-y-1">
                    {visibleSkins.map((sk) => {
                      const isSel = sk.uuid === activeSkin?.uuid;
                      const isEq = sk.uuid.toLowerCase() === equippedSkinId;
                      const skImg =
                        sk.chromas[0]?.displayIcon || sk.displayIcon || w.displayIcon;
                      return (
                        <button
                          key={sk.uuid}
                          onClick={() => {
                            setInspectSkinUuid(sk.uuid);
                            setInspectChromaIdx(0);
                            setInspectLevelIdx(Math.max(0, (sk.levels?.length ?? 1) - 1));
                            setInspectPlayingVideo(false);
                          }}
                          className={`w-full text-left p-2.5 rounded-xl border flex items-center gap-2.5 transition-all ${
                            isSel
                              ? "bg-[#1a1116] border-[#ff4655]/50 text-white"
                              : "bg-[#0d0e14] border-white/[0.04] hover:border-white/[0.12] text-gray-300"
                          }`}
                        >
                          <img src={skImg} alt="" loading="lazy" decoding="async" className="w-14 h-8 object-contain shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold truncate">{sk.displayName}</div>
                            <div className="flex items-center gap-1.5 text-[10px] text-gray-500">
                              <span>{sk.chromas.length} variants</span>
                              {isEq && (
                                <span className="text-[9px] font-black text-emerald-400">• EQUIPPED</span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right Preview & Levels/Variants */}
                <div className="md:col-span-8 p-5 overflow-y-auto space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                          {isEquipped ? "EQUIPPED SKIN" : "SKIN PREVIEW"}
                        </span>
                      </div>
                      <h3 className="text-xl font-black text-white mt-0.5">
                        {activeSkin?.displayName}
                      </h3>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-[10px] font-bold text-gray-300">
                      {chromas.length} VARIANTS
                    </span>
                  </div>

                  {/* Preview Box */}
                  <div className="h-56 rounded-2xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-center p-4 overflow-hidden">
                    {inspectPlayingVideo && videoUrl ? (
                      <video
                        key={videoUrl}
                        src={videoUrl}
                        autoPlay
                        controls
                        loop
                        className="w-full h-full object-contain rounded-lg"
                      />
                    ) : (
                      <img
                        src={previewImg}
                        alt={activeSkin?.displayName}
                        className="max-h-full max-w-full object-contain drop-shadow-[0_10px_25px_rgba(0,0,0,0.7)]"
                      />
                    )}
                  </div>

                  {/* Levels & Variants Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-4 p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06]">
                    {levels.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                          LEVELS
                        </div>
                        <div className="flex items-center gap-1.5">
                          {levels.map((lv, idx) => (
                            <button
                              key={lv.uuid}
                              onClick={() => {
                                setInspectLevelIdx(idx);
                                if (lv.streamedVideo) setInspectPlayingVideo(true);
                              }}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors ${
                                inspectLevelIdx === idx
                                  ? "bg-[#1a1116] border-[#ff4655] text-white"
                                  : "bg-[#0d0e14] border-white/10 text-gray-400 hover:text-white"
                              }`}
                            >
                              {idx === 0 ? "Base" : idx + 1}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {chromas.length > 1 && (
                      <div className="space-y-1.5">
                        <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                          VARIANTS
                        </div>
                        <div className="flex items-center gap-2">
                          {chromas.map((ch, idx) => (
                            <button
                              key={ch.uuid}
                              onClick={() => {
                                setInspectChromaIdx(idx);
                                setInspectPlayingVideo(false);
                              }}
                              title={ch.displayName}
                              className={`w-6 h-6 rounded-full border-2 overflow-hidden transition-transform ${
                                inspectChromaIdx === idx
                                  ? "border-[#ff4655] scale-110"
                                  : "border-white/20 hover:border-white/50"
                              }`}
                            >
                              {ch.swatch ? (
                                <img src={ch.swatch} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <span className="block w-full h-full bg-gray-600" />
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {videoUrl && (
                      <button
                        onClick={() => setInspectPlayingVideo((v) => !v)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ff4655] hover:bg-[#ff4655]/90 text-xs font-bold text-white transition-colors"
                      >
                        {inspectPlayingVideo ? (
                          <>
                            <Square className="w-3 h-3 fill-current" /> Stop
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" /> Preview
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Upgrade Costs */}
                  {levels.length > 1 && (
                    <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                        UPGRADE COSTS
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {levels.slice(1).map((lv, i) => {
                          const tag = lv.levelItem
                            ? lv.levelItem.replace("EEquippableSkinLevelItem::", "")
                            : "Upgrade";
                          return (
                            <div key={lv.uuid} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0d0e14]">
                              <span className="text-gray-300">
                                Level {i + 2} • <strong className="text-white">{tag}</strong>
                              </span>
                              <span className="font-mono font-bold text-emerald-400">10 RP</span>
                            </div>
                          );
                        })}
                        {chromas.length > 1 && (
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0d0e14]">
                            <span className="text-gray-300">Color Variant</span>
                            <span className="font-mono font-bold text-emerald-400">15 RP</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
