import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import {
  ShoppingBag,
  RefreshCw,
  Loader2,
  AlertCircle,
  Clock,
  Sparkles,
  X,
  Zap,
  Star,
  Coins,
  ChevronLeft,
  ChevronRight,
  Play,
} from "lucide-react";
import type { Account, FetchedStoreData } from "../types/account";
import {
  resolveSkinLevel,
  resolveAccessory,
  formatCountdown,
  type ResolvedStoreItem,
} from "../utils/storeHelpers";
import { PageHero } from "../components/PageHero";

interface ShopViewProps {
  accounts: Account[];
  activeAccount: Account | null;
}

interface SkinLevelMeta {
  uuid: string;
  displayName: string;
  streamedVideo?: string | null;
}

interface SkinChromaMeta {
  displayName: string;
  fullRender?: string | null;
  displayIcon?: string | null;
  swatch?: string | null;
}

interface ModalItem {
  uuid: string;
  name: string;
  iconUrl: string | null;
  priceText: string;
  badgeText?: string;
}

let cachedAllSkins: any[] | null = null;
async function getAllWeaponSkins(): Promise<any[]> {
  if (cachedAllSkins) return cachedAllSkins;
  const res = await fetch("https://valorant-api.com/v1/weapons/skins");
  const j = await res.json();
  cachedAllSkins = j.data ?? [];
  return cachedAllSkins!;
}

export function ShopView({ accounts, activeAccount }: ShopViewProps) {
  const [selectedId, setSelectedId] = useState<string>(
    activeAccount?.id || accounts[0]?.id || ""
  );
  const [storeData, setStoreData] = useState<FetchedStoreData | null>(null);
  const [bundleMeta, setBundleMeta] = useState<{ name: string; icon: string | null } | null>(null);
  const [resolvedBundleItems, setResolvedBundleItems] = useState<Record<string, ResolvedStoreItem>>({});
  const [resolvedSkins, setResolvedSkins] = useState<Record<string, ResolvedStoreItem>>({});
  const [resolvedAccessories, setResolvedAccessories] = useState<Record<string, ResolvedStoreItem>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Unified Inspector Modal state (works for Daily Offers, Night Market, and Featured Bundle!)
  const [revealedNm, setRevealedNm] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("valet_revealed_nm") || "[]");
    } catch {
      return [];
    }
  });

  const revealNightMarketCard = (uuid: string) => {
    setRevealedNm((prev) => {
      if (prev.includes(uuid)) return prev;
      const next = [...prev, uuid];
      localStorage.setItem("valet_revealed_nm", JSON.stringify(next));
      return next;
    });
  };

  const [modalTitle, setModalTitle] = useState("");
  const [modalItems, setModalItems] = useState<ModalItem[]>([]);
  const [modalIdx, setModalIdx] = useState<number | null>(null);
  const [previewChromaIdx, setPreviewChromaIdx] = useState(0);
  const [previewLevelIdx, setPreviewLevelIdx] = useState(0);
  const [skinDetails, setSkinDetails] = useState<
    Record<string, { chromas: SkinChromaMeta[]; levels: SkinLevelMeta[] }>
  >({});

  useEffect(() => {
    if (!selectedId && (activeAccount?.id || accounts[0]?.id)) {
      setSelectedId(activeAccount?.id || accounts[0]?.id || "");
    }
  }, [activeAccount?.id, accounts, selectedId]);

  const selectedAccount =
    accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0] || null;

  const ensureSkinDetails = async (uuid: string) => {
    if (skinDetails[uuid]) return;
    try {
      const all = await getAllWeaponSkins();
      const match = all.find(
        (s: any) => s.uuid === uuid || s.levels?.some((l: any) => l.uuid === uuid)
      );
      if (match) {
        setSkinDetails((prev) => ({
          ...prev,
          [uuid]: {
            chromas: match.chromas ?? [],
            levels: match.levels ?? [],
          },
        }));
      }
    } catch {}
  };

  const openInspector = (title: string, items: ModalItem[], startIdx: number) => {
    setModalTitle(title);
    setModalItems(items);
    setModalIdx(startIdx);
    setPreviewChromaIdx(0);
    setPreviewLevelIdx(0);
    if (items[startIdx]) {
      ensureSkinDetails(items[startIdx].uuid);
    }
  };

  const loadShop = async (acc: Account | null = selectedAccount) => {
    if (!acc) return;
    if (!acc.profileId) {
      setError("No saved session for this account. Sign in again to view the shop.");
      setStoreData(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await invoke<FetchedStoreData>("fetch_account_store", {
        profileId: acc.profileId,
        fallbackRegion: acc.region ?? null,
      });
      setStoreData(data);

      if (data.featuredBundle?.bundleId) {
        fetch(`https://valorant-api.com/v1/bundles/${data.featuredBundle.bundleId}`)
          .then((r) => r.json())
          .then((j) => {
            if (j.data) {
              setBundleMeta({
                name: j.data.displayName || "Featured Bundle",
                icon: j.data.displayIcon || j.data.displayIcon2 || null,
              });
            }
          })
          .catch(() => {});

        if (data.featuredBundle.items && data.featuredBundle.items.length > 0) {
          const bEntries = await Promise.all(
            data.featuredBundle.items.map(async (it) => {
              const SKIN_TYPE = "e7c63390-eda7-46e0-bb7a-a6abdacd2433";
              const resolved =
                it.itemTypeId === SKIN_TYPE
                  ? await resolveSkinLevel(it.uuid)
                  : await resolveAccessory(it.uuid, it.itemTypeId);
              return [it.uuid, resolved] as const;
            })
          );
          setResolvedBundleItems(Object.fromEntries(bEntries));
        }
      } else {
        setBundleMeta(null);
        setResolvedBundleItems({});
      }

      const skinIds = [
        ...data.dailyOffers.map((o) => o.uuid),
        ...(data.nightMarket?.offers.map((o) => o.uuid) ?? []),
      ];
      const skinResults = await Promise.all(
        skinIds.map(async (id) => [id, await resolveSkinLevel(id)] as const)
      );
      setResolvedSkins(Object.fromEntries(skinResults));

      if (data.accessories?.offers) {
        const accResults = await Promise.all(
          data.accessories.offers.map(
            async (o) => [o.uuid, await resolveAccessory(o.uuid, o.itemTypeId)] as const
          )
        );
        setResolvedAccessories(Object.fromEntries(accResults));
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedAccount) {
      loadShop(selectedAccount);
    }
  }, [selectedAccount?.id]);

  const bundleModalItems: ModalItem[] =
    storeData?.featuredBundle?.items?.map((it) => {
      const m = resolvedBundleItems[it.uuid];
      return {
        uuid: it.uuid,
        name: m?.name ?? "Bundle Item",
        iconUrl: m?.largeUrl ?? m?.iconUrl ?? null,
        priceText: it.cost > 0 ? `${it.cost.toLocaleString()} VP` : "Included",
      };
    }) ?? [];

  const dailyModalItems: ModalItem[] =
    storeData?.dailyOffers.map((o) => {
      const m = resolvedSkins[o.uuid];
      return {
        uuid: o.uuid,
        name: m?.name ?? "Weapon Skin",
        iconUrl: m?.largeUrl ?? m?.iconUrl ?? null,
        priceText: `${o.cost.toLocaleString()} VP`,
      };
    }) ?? [];

  const nightMarketModalItems: ModalItem[] =
    storeData?.nightMarket?.offers.map((o) => {
      const m = resolvedSkins[o.uuid];
      return {
        uuid: o.uuid,
        name: m?.name ?? "Night Market Skin",
        iconUrl: m?.largeUrl ?? m?.iconUrl ?? null,
        priceText: `${o.discountCost.toLocaleString()} VP (was ${o.baseCost.toLocaleString()} VP)`,
        badgeText: `-${o.discountPercent}%`,
      };
    }) ?? [];

  const accessoryModalItems: ModalItem[] =
    storeData?.accessories?.offers.map((o) => {
      const m = resolvedAccessories[o.uuid];
      return {
        uuid: o.uuid,
        name: m?.name ?? "Accessory",
        iconUrl: m?.largeUrl ?? m?.iconUrl ?? null,
        priceText: `${o.cost.toLocaleString()} KC`,
      };
    }) ?? [];

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <PageHero
        badge="THE DAILY ROTATION"
        title="Shop."
        subtitle="Something for your next loadout."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            {selectedAccount?.overview && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#090a0f]/90 border border-white/10 text-xs font-mono">
                <span className="flex items-center gap-1 text-white font-bold">
                  <Zap className="w-3 h-3 text-amber-400" />
                  {selectedAccount.overview.vpBalance.toLocaleString()}
                </span>
                <span className="text-white/15">|</span>
                <span className="flex items-center gap-1 text-cyan-300 font-bold">
                  <Star className="w-3 h-3" />
                  {selectedAccount.overview.radianiteBalance.toLocaleString()}
                </span>
                <span className="text-white/15">|</span>
                <span className="flex items-center gap-1 text-[#ff7885] font-bold">
                  <Coins className="w-3 h-3" />
                  {selectedAccount.overview.kingdomCredits.toLocaleString()}
                </span>
              </div>
            )}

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
              onClick={() => loadShop(selectedAccount)}
              disabled={loading || !selectedAccount}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-white transition-all disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Refresh
            </button>
          </div>
        }
      />

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !storeData ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-12 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 text-[#ff4655] animate-spin" />
          <span className="text-xs text-gray-400">Loading store rotation...</span>
        </div>
      ) : !storeData ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-10 text-center">
          <ShoppingBag className="w-9 h-9 text-gray-600 mx-auto mb-3" />
          <h2 className="text-sm font-bold text-white">No Store Data</h2>
          <p className="text-xs text-gray-400 mt-1">
            Select an account with an active session to inspect its daily store.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Night Market (Top, with Tap-to-Reveal Flip Cards) */}
          {storeData.nightMarket && storeData.nightMarket.offers.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.14em] text-purple-300">
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                  Night Market
                </h2>
                <span className="flex items-center gap-1.5 text-xs font-mono text-gray-400">
                  <Clock className="w-3.5 h-3.5 text-purple-400" />
                  {formatCountdown(storeData.nightMarket.remainingSeconds)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5" style={{ perspective: 1000 }}>
                {storeData.nightMarket.offers.map((offer, idx) => {
                  const item = resolvedSkins[offer.uuid];
                  const isRevealed = revealedNm.includes(offer.uuid);
                  return (
                    <motion.div
                      key={offer.uuid}
                      animate={{ rotateY: isRevealed ? 180 : 0 }}
                      transition={{ duration: 0.55, type: "spring", stiffness: 170, damping: 20 }}
                      style={{ transformStyle: "preserve-3d" }}
                      className="relative min-h-[156px]"
                    >
                      {/* Front (Unrevealed) */}
                      <button
                        onClick={() => revealNightMarketCard(offer.uuid)}
                        style={{ backfaceVisibility: "hidden" }}
                        className="absolute inset-0 w-full h-full group text-center rounded-xl bg-[#100e19] hover:bg-[#161324] border border-purple-500/20 hover:border-purple-400/50 p-5 flex flex-col items-center justify-center gap-2.5"
                      >
                        <span className="absolute top-2.5 left-3 text-[9px] font-bold uppercase tracking-wider text-gray-500">
                          NIGHT MARKET
                        </span>
                        <span className="absolute top-2.5 right-3 text-[10px] font-mono text-gray-500">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <div className="w-9 h-9 rounded-lg bg-purple-500/10 border border-purple-400/20 flex items-center justify-center group-hover:scale-110 transition-transform">
                          <Sparkles className="w-4 h-4 text-purple-300" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-white">Reveal offer</div>
                          <div className="text-[10px] text-gray-500">Tap or click to open</div>
                        </div>
                      </button>

                      {/* Back (Revealed) */}
                      <button
                        onClick={() => openInspector("NIGHT MARKET", nightMarketModalItems, idx)}
                        style={{
                          backfaceVisibility: "hidden",
                          transform: "rotateY(180deg)",
                        }}
                        className="absolute inset-0 w-full h-full group text-left rounded-xl bg-[#12101d] hover:bg-[#181527] border border-purple-500/30 hover:border-purple-400/60 p-4 flex flex-col justify-between gap-3"
                      >
                        <span className="absolute top-3 right-3 px-2 py-0.5 rounded-md bg-purple-500/20 border border-purple-400/30 text-[10px] font-black text-purple-300">
                          -{offer.discountPercent}%
                        </span>
                        <div className="h-24 flex items-center justify-center rounded-lg bg-black/30 p-3">
                          {item?.iconUrl && (
                            <img
                              src={item.iconUrl}
                              alt={item.name}
                              className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform"
                            />
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white truncate">
                            {item?.name ?? offer.uuid}
                          </span>
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            <span className="text-xs font-mono font-black text-purple-300">
                              {offer.discountCost} VP
                            </span>
                            <span className="text-[10px] text-gray-500 line-through">
                              {offer.baseCost}
                            </span>
                          </div>
                        </div>
                      </button>
                    </motion.div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Featured Bundle with clickable item strip */}
          {storeData.featuredBundle && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-[0.14em] text-gray-300">
                  Featured Bundle
                </span>
                <span className="text-xs font-mono text-gray-400">
                  {formatCountdown(storeData.featuredBundle.remainingSeconds)}
                </span>
              </div>
              <div
                onClick={() => {
                  if (bundleModalItems.length > 0) {
                    openInspector(bundleMeta?.name ?? "Featured Bundle", bundleModalItems, 0);
                  }
                }}
                className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#0d0e14] min-h-[168px] flex flex-col justify-end p-5 cursor-pointer group"
              >
                {bundleMeta?.icon && (
                  <img
                    src={bundleMeta.icon}
                    alt={bundleMeta.name}
                    className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:scale-105 transition-transform duration-300"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#090a0f] via-[#090a0f]/60 to-transparent" />
                <div className="relative z-10 w-full space-y-3">
                  <div className="flex items-end justify-between">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-300">
                        FEATURED COLLECTION
                      </div>
                      <div className="text-2xl font-black text-white">
                        {bundleMeta?.name ?? "Featured Bundle"}
                      </div>
                    </div>
                    {storeData.featuredBundle.cost > 0 && (
                      <div className="text-lg font-black text-white font-mono">
                        {storeData.featuredBundle.cost.toLocaleString()} VP
                      </div>
                    )}
                  </div>

                  {bundleModalItems.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {bundleModalItems.slice(0, 6).map((bItem, i) => (
                        <button
                          key={bItem.uuid}
                          onClick={(e) => {
                            e.stopPropagation();
                            openInspector(
                              bundleMeta?.name ?? "Featured Bundle",
                              bundleModalItems,
                              i
                            );
                          }}
                          className="w-14 h-9 rounded-lg bg-[#090a0f]/90 border border-white/15 hover:border-[#ff4655] p-1 flex items-center justify-center transition-all"
                          title={bItem.name}
                        >
                          {bItem.iconUrl && (
                            <img
                              src={bItem.iconUrl}
                              alt={bItem.name}
                              className="max-h-full max-w-full object-contain"
                            />
                          )}
                        </button>
                      ))}
                      {bundleModalItems.length > 6 && (
                        <span className="px-2 py-1 rounded-lg bg-[#090a0f]/90 border border-white/10 text-[10px] font-bold text-gray-300">
                          +{bundleModalItems.length - 6}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Daily Offers */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#ff4655]" />
                <h2 className="text-xs font-black uppercase tracking-[0.14em] text-gray-300">
                  Daily Offers
                </h2>
              </div>
              <span className="flex items-center gap-1.5 text-xs font-mono text-gray-400">
                <Clock className="w-3.5 h-3.5 text-gray-500" />
                {formatCountdown(storeData.dailyRemainingSeconds)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {storeData.dailyOffers.map((offer, idx) => {
                const item = resolvedSkins[offer.uuid];
                return (
                  <button
                    key={offer.uuid}
                    onClick={() => openInspector("DAILY OFFER", dailyModalItems, idx)}
                    className="group text-left rounded-xl bg-[#0d0e14] hover:bg-[#13141d] border border-white/[0.06] hover:border-white/20 p-4 transition-all flex flex-col justify-between gap-4"
                  >
                    <div className="h-32 flex items-center justify-center rounded-lg bg-[#090a0f] p-3 overflow-hidden">
                      {item?.iconUrl ? (
                        <img
                          src={item.iconUrl}
                          alt={item.name}
                          className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform"
                        />
                      ) : (
                        <ShoppingBag className="w-7 h-7 text-gray-600" />
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">
                        {item?.name ?? offer.uuid}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-amber-400 flex-shrink-0">
                        {offer.cost.toLocaleString()} VP
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Accessories */}
          {storeData.accessories && storeData.accessories.offers.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  <h2 className="text-xs font-black uppercase tracking-[0.14em] text-gray-300">
                    Accessories
                  </h2>
                </div>
                <span className="flex items-center gap-1.5 text-xs font-mono text-gray-400">
                  <Clock className="w-3.5 h-3.5 text-gray-500" />
                  {formatCountdown(storeData.accessories.remainingSeconds)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {storeData.accessories.offers.map((offer, idx) => {
                  const item = resolvedAccessories[offer.uuid];
                  return (
                    <button
                      key={offer.uuid}
                      onClick={() => openInspector("ACCESSORY", accessoryModalItems, idx)}
                      className="group text-left rounded-xl bg-[#0d0e14] hover:bg-[#13141d] border border-white/[0.06] hover:border-white/20 p-4 flex flex-col justify-between gap-3 transition-all"
                    >
                      <div className="h-32 w-full flex items-center justify-center rounded-lg bg-[#090a0f] p-3 overflow-hidden">
                        {item?.iconUrl && (
                          <img
                            src={item.iconUrl}
                            alt={item.name}
                            className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform"
                          />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="text-xs font-bold text-white truncate">
                          {item?.name ?? offer.uuid}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-[#ff7885] flex-shrink-0">
                          {offer.cost.toLocaleString()} KC
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Rich Inspector Modal (Levels + Finisher Video + Variants + Item Carousel) */}
      {modalIdx !== null && modalItems[modalIdx] && (() => {
        const current = modalItems[modalIdx];
        const details = skinDetails[current.uuid];
        const chromas = details?.chromas ?? [];
        const levels = details?.levels ?? [];
        const activeChroma = chromas[previewChromaIdx];
        const activeLevel = levels[previewLevelIdx];
        const videoUrl = activeLevel?.streamedVideo || null;
        const imgUrl =
          activeChroma?.fullRender || activeChroma?.displayIcon || current.iconUrl || null;

        const goTo = (nextIdx: number) => {
          setModalIdx(nextIdx);
          setPreviewChromaIdx(0);
          setPreviewLevelIdx(0);
          if (modalItems[nextIdx]) ensureSkinDetails(modalItems[nextIdx].uuid);
        };

        return (
          <div
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setModalIdx(null)}
          >
            <div
              className="w-full max-w-3xl rounded-2xl bg-[#0d0e14] border border-white/10 p-6 space-y-4 relative"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    {modalTitle}
                  </div>
                  <h3 className="text-lg font-black text-white">{current.name}</h3>
                </div>
                <div className="flex items-center gap-2">
                  {current.badgeText && (
                    <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 text-xs font-black">
                      {current.badgeText}
                    </span>
                  )}
                  <span className="px-2 py-1 rounded bg-white/[0.06] text-[11px] font-mono text-gray-300">
                    {modalIdx + 1} / {modalItems.length}
                  </span>
                  <button
                    onClick={() => setModalIdx(null)}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="relative h-80 rounded-xl bg-[#07080c] border border-white/[0.06] flex items-center justify-center p-6 overflow-hidden">
                <button
                  onClick={() =>
                    goTo((modalIdx - 1 + modalItems.length) % modalItems.length)
                  }
                  className="absolute left-3 z-10 p-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-gray-300"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {videoUrl && previewLevelIdx > 0 ? (
                  <video
                    key={videoUrl}
                    src={videoUrl}
                    controls
                    autoPlay
                    loop
                    className="max-h-full max-w-full rounded-lg"
                  />
                ) : imgUrl ? (
                  <img
                    src={imgUrl}
                    alt={current.name}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <ShoppingBag className="w-10 h-10 text-gray-600" />
                )}

                <button
                  onClick={() => goTo((modalIdx + 1) % modalItems.length)}
                  className="absolute right-3 z-10 p-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-gray-300"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Levels & Variants */}
              {(levels.length > 1 || chromas.length > 1) && (
                <div className="flex flex-wrap items-center justify-between gap-4 bg-[#090a0f] border border-white/[0.06] rounded-xl p-3">
                  {levels.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mr-1">
                        LEVELS
                      </span>
                      {levels.map((lv, idx) => (
                        <button
                          key={lv.uuid}
                          onClick={() => setPreviewLevelIdx(idx)}
                          className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 ${
                            previewLevelIdx === idx
                              ? "bg-white text-black"
                              : "bg-white/[0.06] text-gray-300 hover:bg-white/[0.12]"
                          }`}
                        >
                          {idx === 0 ? "BASE" : idx + 1}
                          {lv.streamedVideo && idx > 0 && <Play className="w-2.5 h-2.5" />}
                        </button>
                      ))}
                    </div>
                  )}

                  {chromas.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mr-1">
                        VARIANTS
                      </span>
                      {chromas.map((ch, idx) => (
                        <button
                          key={idx}
                          onClick={() => {
                            setPreviewChromaIdx(idx);
                            setPreviewLevelIdx(0);
                          }}
                          className={`w-6 h-6 rounded-full border-2 overflow-hidden ${
                            previewChromaIdx === idx
                              ? "border-[#ff4655] scale-110"
                              : "border-white/15 opacity-70"
                          }`}
                        >
                          {ch.swatch ? (
                            <img src={ch.swatch} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full bg-white/10" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Thumbnail Strip + Price */}
              <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {modalItems.map((m, i) => (
                    <button
                      key={m.uuid}
                      onClick={() => goTo(i)}
                      className={`w-12 h-8 rounded-lg bg-[#090a0f] border p-1 flex items-center justify-center flex-shrink-0 ${
                        i === modalIdx ? "border-[#ff4655]" : "border-white/10 opacity-60"
                      }`}
                    >
                      {m.iconUrl && (
                        <img
                          src={m.iconUrl}
                          alt=""
                          className="max-h-full max-w-full object-contain"
                        />
                      )}
                    </button>
                  ))}
                </div>
                <span className="text-sm font-black text-amber-400 font-mono flex-shrink-0 ml-3">
                  {current.priceText}
                </span>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
