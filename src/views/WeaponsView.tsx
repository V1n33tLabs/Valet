import { useEffect, useState } from "react";
import { Search, Loader2, X, ChevronRight } from "lucide-react";
import { PageHero } from "../components/PageHero";

interface WeaponChroma {
  uuid: string;
  displayName: string;
  displayIcon?: string | null;
  fullRender?: string | null;
  swatch?: string | null;
}

interface WeaponSkin {
  uuid: string;
  displayName: string;
  displayIcon?: string | null;
  chromas: WeaponChroma[];
}

interface WeaponItem {
  uuid: string;
  displayName: string;
  category: string;
  displayIcon: string;
  skins: WeaponSkin[];
}

const CATEGORIES = [
  { id: "ALL", label: "ALL" },
  { id: "EEquippableCategory::Rifle", label: "RIFLES" },
  { id: "EEquippableCategory::Sidearm", label: "SIDEARMS" },
  { id: "EEquippableCategory::SMG", label: "SMGS" },
  { id: "EEquippableCategory::Shotgun", label: "SHOTGUNS" },
  { id: "EEquippableCategory::Sniper", label: "SNIPERS" },
  { id: "EEquippableCategory::Heavy", label: "HEAVY" },
  { id: "EEquippableCategory::Melee", label: "MELEE" },
];

export function WeaponsView() {
  const [weapons, setWeapons] = useState<WeaponItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [selectedWeapon, setSelectedWeapon] = useState<WeaponItem | null>(null);
  const [selectedSkin, setSelectedSkin] = useState<WeaponSkin | null>(null);
  const [selectedChromaIdx, setSelectedChromaIdx] = useState(0);
  const [skinSearch, setSkinSearch] = useState("");

  useEffect(() => {
    let active = true;
    fetch("https://valorant-api.com/v1/weapons")
      .then((r) => r.json())
      .then((json) => {
        if (active) {
          setWeapons(json.data ?? []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const totalSkins = weapons.reduce((acc, w) => acc + w.skins.length, 0);

  const filteredWeapons = weapons.filter((w) => {
    const matchesCat = category === "ALL" || w.category === category;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      w.displayName.toLowerCase().includes(q) ||
      w.skins.some((s) => s.displayName.toLowerCase().includes(q));
    return matchesCat && matchesSearch;
  });

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <PageHero
        badge="YOUR COLLECTION"
        title="Arsenal."
        subtitle="Every skin. Every variation. All yours."
        rightSlot={
          weapons.length > 0 ? (
            <div className="hidden sm:flex items-center gap-5 px-4 py-2 rounded-xl bg-[#090a0f]/80 border border-white/[0.07]">
              <div>
                <div className="text-lg font-black text-white font-mono">{totalSkins}</div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                  Total Skins
                </div>
              </div>
              <div className="h-6 w-px bg-white/10" />
              <div>
                <div className="text-lg font-black text-white font-mono">{weapons.length}</div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                  Weapons
                </div>
              </div>
            </div>
          ) : null
        }
      />

      {/* Search + Category Pills with Counts */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              selectedWeapon
                ? `Search ${selectedWeapon.displayName} skins...`
                : "Search weapons or skins..."
            }
            className="w-full bg-[#0d0e14] border border-white/[0.07] rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-[#ff4655]/50"
          />
        </div>

        {!selectedWeapon && (
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => {
              const count =
                cat.id === "ALL"
                  ? weapons.length
                  : weapons.filter((w) => w.category === cat.id).length;
              return (
                <button
                  key={cat.id}
                  onClick={() => setCategory(cat.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                    category === cat.id
                      ? "bg-[#ff4655] text-white"
                      : "bg-[#0d0e14] text-gray-400 hover:text-white border border-white/[0.06]"
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className="opacity-70 font-mono">{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {loading ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-[#ff4655] animate-spin" />
          <span className="text-xs text-gray-400">Loading weapons catalog...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredWeapons.map((weapon) => (
            <button
              key={weapon.uuid}
              onClick={() => {
                setSelectedWeapon(weapon);
                setSelectedSkin(weapon.skins[0] ?? null);
                setSelectedChromaIdx(0);
                setSkinSearch("");
              }}
              className="group text-left rounded-xl bg-[#0d0e14] hover:bg-[#13141d] border border-white/[0.06] hover:border-white/20 p-4 transition-all flex flex-col justify-between gap-3"
            >
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">
                {weapon.category.replace("EEquippableCategory::", "")}
              </div>
              <div className="h-24 flex items-center justify-center rounded-lg bg-[#090a0f] p-3">
                <img
                  src={weapon.displayIcon}
                  alt={weapon.displayName}
                  className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform"
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-black text-white">{weapon.displayName}</div>
                  <div className="text-[11px] text-gray-400">{weapon.skins.length} skins</div>
                </div>
                <span className="flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 group-hover:text-white">
                  Open <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* 2-Column Weapon Skin Inspector Modal */}
      {selectedWeapon && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedWeapon(null)}
        >
          <div
            className="w-full max-w-4xl h-[80vh] rounded-2xl bg-[#0d0e14] border border-white/10 overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img
                  src={selectedWeapon.displayIcon}
                  alt={selectedWeapon.displayName}
                  className="h-7 object-contain"
                />
                <div>
                  <div className="text-sm font-black text-white">
                    {selectedWeapon.displayName}
                  </div>
                  <div className="text-[10px] text-gray-400">
                    {selectedWeapon.skins.length} skins
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedWeapon(null)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-4 border-r border-white/[0.06] p-3 flex flex-col gap-2.5 min-h-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={skinSearch}
                    onChange={(e) => setSkinSearch(e.target.value)}
                    placeholder="Search skins..."
                    className="w-full bg-[#090a0f] border border-white/[0.08] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
                  {selectedWeapon.skins
                    .filter((s) =>
                      s.displayName.toLowerCase().includes(skinSearch.trim().toLowerCase())
                    )
                    .map((skin) => {
                      const active = selectedSkin?.uuid === skin.uuid;
                      const icon =
                        skin.chromas[0]?.fullRender ||
                        skin.displayIcon ||
                        selectedWeapon.displayIcon;
                      return (
                        <button
                          key={skin.uuid}
                          onClick={() => {
                            setSelectedSkin(skin);
                            setSelectedChromaIdx(0);
                          }}
                          className={`w-full text-left flex items-center gap-2.5 p-2 rounded-lg border transition-all ${
                            active
                              ? "bg-[#1a1116] border-[#ff4655]/40 text-white"
                              : "bg-transparent border-transparent hover:bg-white/[0.04] text-gray-300"
                          }`}
                        >
                          <img
                            src={icon}
                            alt=""
                            className="w-10 h-6 object-contain flex-shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{skin.displayName}</div>
                            {skin.chromas.length > 1 && (
                              <div className="text-[10px] text-gray-500">
                                {skin.chromas.length} variants
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="md:col-span-8 p-5 overflow-y-auto space-y-4">
                {selectedSkin && (
                  <>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                        SELECTED SKIN
                      </div>
                      <h3 className="text-xl font-black text-white">
                        {selectedSkin.displayName}
                      </h3>
                    </div>

                    <div className="h-56 rounded-xl bg-[#07080c] border border-white/[0.06] flex items-center justify-center p-6">
                      <img
                        src={
                          selectedSkin.chromas[selectedChromaIdx]?.fullRender ||
                          selectedSkin.chromas[selectedChromaIdx]?.displayIcon ||
                          selectedSkin.displayIcon ||
                          selectedWeapon.displayIcon
                        }
                        alt={selectedSkin.displayName}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>

                    {selectedSkin.chromas.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mr-1">
                          VARIANTS
                        </span>
                        {selectedSkin.chromas.map((ch, idx) => (
                          <button
                            key={ch.uuid}
                            onClick={() => setSelectedChromaIdx(idx)}
                            className={`w-7 h-7 rounded-full border-2 overflow-hidden ${
                              idx === selectedChromaIdx
                                ? "border-[#ff4655] scale-110"
                                : "border-white/15 opacity-70"
                            }`}
                          >
                            {ch.swatch ? (
                              <img
                                src={ch.swatch}
                                alt=""
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full bg-white/10" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="rounded-xl bg-[#090a0f] border border-white/[0.06] p-4 space-y-2 text-xs">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                        UPGRADE COSTS
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-gray-300">
                        <div>Level 2 • Sound Effects — 10 RP</div>
                        <div>Level 3 • Animation — 10 RP</div>
                        <div>Level 4 • Finisher — 10 RP</div>
                        <div>Colour variant — 15 RP</div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
