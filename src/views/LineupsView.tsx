import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { MapPin, ArrowLeft, ChevronLeft, ChevronRight, Image as ImageIcon, Film, X } from "lucide-react";
import { mapLineupAbilityName, matchesPrimaryLineupAbility } from "../utils/matchHelpers";
import { LineupFinder } from "./LineupFinder";

interface AgentMeta {
  uuid: string;
  displayName: string;
  displayIcon: string;
  abilities?: { slot: string; displayName: string; displayIcon?: string }[];
}

interface LineupResult {
  id: number;
  type: "lineup" | "setup";
  map: string;
  title: string;
  start?: string;
  end?: string;
  position?: string;
  abilities?: string | { ability: string; num_images?: number }[];
  num_images?: number;
}

interface LineupDetailResponse {
  id: number;
  lineup_id?: number;
  title: string;
  map: string;
  start?: string;
  end?: string;
  position?: string;
  abilities?: string | { lineup_id?: number | null; ability: string; description?: string; num_images?: number; video?: string | null; video_url?: string | null }[];
  description?: string;
  overview?: string;
  num_images?: number;
  images?: number;
  video?: string | null;
  video_url?: string | null;
  videos?: string[] | null;
  youtube?: string | null;
  youtube_url?: string | null;
  username?: string;
}

interface ViewerMediaItem {
  url: string;
  kind: "image" | "video" | "youtube";
  caption?: string;
}

function resolveMediaKind(rawUrl: string): { url: string; kind: "image" | "video" | "youtube" } {
  const trimmed = rawUrl.trim();
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{6,})/
  );
  if (ytMatch) {
    return { url: `https://www.youtube.com/embed/${ytMatch[1]}`, kind: "youtube" };
  }
  const fullUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `${CDN}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
  const kind = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(fullUrl) ? "video" : "image";
  return { url: fullUrl, kind };
}

const MAPS = [
  "Abyss",
  "Ascent",
  "Bind",
  "Breeze",
  "Corrode",
  "Fracture",
  "Haven",
  "Icebox",
  "Lotus",
  "Pearl",
  "Split",
  "Summit",
  "Sunset",
];

const CDN = "https://lineupsvalorant.b-cdn.net";

function parseLineupHud(text?: string): {
  charge: number | null;
  bounces: number | null;
  throwType: string | null;
  oneWay: boolean;
} {
  if (!text) return { charge: null, bounces: null, throwType: null, oneWay: false };
  const t = text.toLowerCase();
  let charge: number | null = null;
  let bounces: number | null = null;
  let throwType: string | null = null;

  if (/\bfull\s+charge\b|\b3\s*(?:full\s*)?bars?\b|\bthree\s*(?:full\s*)?bars?\b/.test(t)) {
    charge = 3;
  } else if (/\b2\s*(?:full\s*)?bars?\b|\btwo\s*(?:full\s*)?bars?\b|\bdouble\s*charge\b/.test(t)) {
    charge = 2;
  } else if (/\b1\s*(?:full\s*)?bar\b|\bone\s*(?:full\s*)?bar\b|\bsingle\s*charge\b/.test(t)) {
    charge = 1;
  } else if (/\btap\b|\b0\s*bars?\b|\bno\s*charge\b|\bzero\s*charge\b/.test(t)) {
    charge = 0;
  }

  if (/\b2\s*bounces?\b|\btwo\s*bounces?\b|\bdouble\s*bounce\b/.test(t)) {
    bounces = 2;
  } else if (/\b1\s*bounce\b|\bone\s*bounce\b|\bsingle\s*bounce\b/.test(t)) {
    bounces = 1;
  } else if (/\bno\s*bounces?\b|\b0\s*bounces?\b|\bzero\s*bounces?\b/.test(t)) {
    bounces = 0;
  }

  if (/\brun(?:ning)?\s*(?:\+|and)?\s*jump\b|\bjump\s*(?:\+|and)?\s*run\b/.test(t)) {
    throwType = "Run + Jump";
  } else if (/\bjump\s*(?:throw|left|right|click)?\b/.test(t)) {
    throwType = "Jump Throw";
  } else if (/\brun(?:ning)?\s*(?:throw|left|right|click)?\b/.test(t)) {
    throwType = "Run Throw";
  } else if (/\bwalk(?:ing)?\s*(?:throw|left|right|click)?\b/.test(t)) {
    throwType = "Walk Throw";
  } else if (/\bcrouch(?:ing)?\b/.test(t)) {
    throwType = "Crouch";
  }

  const oneWay = /\bone[\s-]?way\b/.test(t);

  return { charge, bounces, throwType, oneWay };
}

function decodeHtml(str: string): string {
  return str
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/<br\s*\/?>/gi, "\n");
}

function getThumbUrl(item: LineupResult): string {
  if (item.type === "setup") {
    return `${CDN}/static/setup_images_thumbnail/${item.id}/cover.webp`;
  }
  const n = item.num_images && item.num_images > 0 ? item.num_images : 1;
  return `${CDN}/static/lineup_images_thumbnail/${item.id}/${n}.webp`;
}

export function LineupsView() {
  const [agents, setAgents] = useState<AgentMeta[]>([]);
  const [typeFilter, setTypeFilter] = useState<"Lineups" | "Setups">("Lineups");
  const [mapFilter, setMapFilter] = useState<string | null>(null);
  const [agentFilter, setAgentFilter] = useState("Any agent");
  const [abilityFilter, setAbilityFilter] = useState("Any ability");
  const [sideFilter, setSideFilter] = useState<"All sides" | "Attack" | "Defense">("All sides");

  const [results, setResults] = useState<LineupResult[]>([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loading, setLoading] = useState(false);

  const [selectedItem, setSelectedItem] = useState<LineupResult | null>(null);
  const [detail, setDetail] = useState<LineupDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [mode, setMode] = useState<"browse" | "finder">("browse");
  const [showLineups, setShowLineups] = useState<boolean>(
    () => localStorage.getItem("valet_show_lineups") !== "0"
  );

  useEffect(() => {
    const sync = () => setShowLineups(localStorage.getItem("valet_show_lineups") !== "0");
    window.addEventListener("valet-lineups-setting-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("valet-lineups-setting-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true")
      .then((r) => r.json())
      .then((json) => {
        const list: AgentMeta[] = (json.data ?? []).sort((a: AgentMeta, b: AgentMeta) =>
          a.displayName.localeCompare(b.displayName)
        );
        setAgents(list);
      })
      .catch(() => {});
  }, []);

  const selectedAgentMeta = agents.find((a) => a.displayName === agentFilter);
  const agentAbilities =
    selectedAgentMeta?.abilities?.filter((ab) => ab.slot !== "Passive" && ab.displayName) ?? [];

  useEffect(() => {
    if (!showLineups || !mapFilter) {
      setResults([]);
      setTotalResults(0);
      setSelectedItem(null);
      setDetail(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setSelectedItem(null);
    setDetail(null);

    const apiType = typeFilter === "Setups" ? "setup" : "lineup";
    const apiSide = sideFilter === "Defense" ? 1 : sideFilter === "Attack" ? 2 : 0;

    let apiAbilities: string[] = [];
    if (agentFilter !== "Any agent") {
      if (abilityFilter !== "Any ability") {
        apiAbilities = [mapLineupAbilityName(abilityFilter)];
      } else {
        apiAbilities = agentAbilities.map((ab) => mapLineupAbilityName(ab.displayName));
      }
    }

    invoke<{ results?: LineupResult[]; num_results?: number }>("fetch_lineups_results", {
      map: mapFilter,
      resultType: apiType,
      side: apiSide,
      abilities: apiAbilities,
      startResults: 0,
      numResults: 40,
    })
      .then((res) => {
        if (cancelled) return;
        const mapped = (res.results ?? []).map((r) => ({
          ...r,
          type: (r.type ?? apiType) as "lineup" | "setup",
        }));
        const list =
          apiType === "lineup" && apiAbilities.length > 0
            ? mapped.filter((r) => matchesPrimaryLineupAbility(r.abilities, apiAbilities))
            : mapped;
        setResults(list);
        setTotalResults(
          apiType === "lineup" && apiAbilities.length > 0
            ? list.length
            : (res.num_results ?? list.length)
        );
      })
      .catch(() => {
        if (!cancelled) {
          setResults([]);
          setTotalResults(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showLineups, mapFilter, typeFilter, agentFilter, abilityFilter, sideFilter, agents.length]);

  const openItem = (item: LineupResult) => {
    setSelectedItem(item);
    setStepIndex(0);
    setDetail(null);
    setDetailLoading(true);
    invoke<LineupDetailResponse>("fetch_lineup_detail", {
      id: item.id,
      resultType: item.type,
    })
      .then((d) => setDetail(d))
      .catch(() => setDetail(null))
      .finally(() => setDetailLoading(false));
  };

  // Build media list (videos + images) & caption for the right-hand viewer
  const viewerImages: ViewerMediaItem[] = [];
  if (selectedItem && detail) {
    const baseCaption = detail.description
      ? decodeHtml(detail.description)
      : detail.overview
        ? decodeHtml(detail.overview)
        : undefined;
    const extraVideos = [
      detail.video,
      detail.video_url,
      detail.youtube,
      detail.youtube_url,
      ...(Array.isArray(detail.videos) ? detail.videos : []),
    ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    for (const v of extraVideos) {
      const resolved = resolveMediaKind(v);
      viewerImages.push({
        url: resolved.url,
        kind: resolved.kind === "image" ? "video" : resolved.kind,
        caption: baseCaption,
      });
    }

    if (selectedItem.type === "lineup") {
      const count = detail.images ?? detail.num_images ?? selectedItem.num_images ?? 1;
      const lid = detail.lineup_id ?? detail.id ?? selectedItem.id;
      for (let i = 1; i <= count; i++) {
        const resolved = resolveMediaKind(`${CDN}/static/lineup_images/${lid}/${i}.webp`);
        viewerImages.push({
          ...resolved,
          caption: baseCaption,
        });
      }
    } else {
      viewerImages.push({
        url: `${CDN}/static/setup_images/${detail.id}/cover.webp`,
        kind: "image",
        caption: detail.overview ? decodeHtml(detail.overview) : undefined,
      });
      if (Array.isArray(detail.abilities)) {
        detail.abilities.forEach((ab, idx) => {
          const abCap = `${ab.ability}: ${ab.description ? decodeHtml(ab.description) : ""}`;
          const abVideo = ab.video || ab.video_url;
          if (typeof abVideo === "string" && abVideo.trim().length > 0) {
            const resolved = resolveMediaKind(abVideo);
            viewerImages.push({
              url: resolved.url,
              kind: resolved.kind === "image" ? "video" : resolved.kind,
              caption: abCap,
            });
          }
          const count = ab.num_images ?? 1;
          for (let j = 1; j <= count; j++) {
            const url = ab.lineup_id
              ? `${CDN}/static/lineup_images/${ab.lineup_id}/${j}.webp`
              : `${CDN}/static/setup_images/${detail.id}/images/${idx + 1}/${j}.webp`;
            viewerImages.push({
              url,
              kind: "image",
              caption: abCap,
            });
          }
        });
      }
    }
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff4655]">
            COMMUNITY LINEUPS
          </div>
          <h1 className="text-2xl font-black mt-0.5 text-gradient-riot">🎯 Lineups.</h1>
          <p className="text-xs text-gray-400">
            {mapFilter
              ? "Open a lineup to see its images and steps."
              : "Community lineups and setups, by map, agent and side."}
          </p>
          {mapFilter && (
            <div className="text-[11px] text-gray-500 mt-0.5">
              Showing: {typeFilter}, {mapFilter}, {agentFilter}, {sideFilter}
            </div>
          )}
        </div>
      </div>

      {/* Browse vs paint-to-find finder */}
      <div className="flex rounded-xl overflow-hidden border border-white/10 w-fit">
        {([
          ["browse", "Browse lineups"],
          ["finder", "🎨 Paint Finder"],
        ] as const).map(([m, label]) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`px-4 py-2 text-xs font-extrabold transition-all ${
              mode === m ? "bg-[#ff4655] text-white" : "bg-[#0d0e14] text-gray-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "finder" && showLineups ? (
        <LineupFinder />
      ) : (
      <>
      {/* Filter Panel matching ValoCoach 1.mp4 */}
      {!showLineups ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-8 text-center space-y-2">
          <div className="text-sm font-bold text-white">Lineups from LineupsValorant are disabled</div>
          <p className="text-xs text-gray-400 max-w-md mx-auto">
            Enable <span className="text-gray-200 font-semibold">Show lineups from LineupsValorant</span> in Settings &rarr; Data &amp; storage to load community lineups and setups.
          </p>
        </div>
      ) : (
      <>
      <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.05]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-12">
              TYPE
            </span>
            {(["Lineups", "Setups"] as const).map((tp) => (
              <button
                key={tp}
                onClick={() => setTypeFilter(tp)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                  typeFilter === tp
                    ? "bg-white/[0.14] text-white"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                {tp}
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              setTypeFilter("Lineups");
              setMapFilter(null);
              setAgentFilter("Any agent");
              setAbilityFilter("Any ability");
              setSideFilter("All sides");
            }}
            className="text-xs font-semibold text-gray-400 hover:text-white"
          >
            Clear filters
          </button>
        </div>

        {/* MAP */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-12">
            MAP
          </span>
          {MAPS.map((m) => (
            <button
              key={m}
              onClick={() => setMapFilter(m)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                mapFilter === m
                  ? "bg-white/[0.14] text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {/* AGENT */}
        <div className="flex flex-wrap items-start gap-1.5 pt-2 border-t border-white/[0.05]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-12 pt-1.5">
            AGENT
          </span>
          <div className="flex-1 flex flex-wrap gap-1.5">
            <button
              onClick={() => {
                setAgentFilter("Any agent");
                setAbilityFilter("Any ability");
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                agentFilter === "Any agent"
                  ? "bg-[#1a1116] border-[#ff4655] text-white"
                  : "bg-[#090a0f] text-gray-400 hover:text-white border-white/[0.06]"
              }`}
            >
              Any agent
            </button>
            {agents.map((ag) => (
              <button
                key={ag.uuid}
                onClick={() => {
                  setAgentFilter(ag.displayName);
                  setAbilityFilter("Any ability");
                }}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-semibold border transition-all ${
                  agentFilter === ag.displayName
                    ? "bg-[#1a1116] border-[#ff4655] text-white"
                    : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                }`}
              >
                <img src={ag.displayIcon} alt="" className="w-4 h-4 rounded-sm object-cover" />
                {ag.displayName}
              </button>
            ))}
          </div>
        </div>

        {/* ABILITY (only after Agent is selected) */}
        {agentFilter !== "Any agent" && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.05]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-12">
              ABILITY
            </span>
            <button
              onClick={() => setAbilityFilter("Any ability")}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                abilityFilter === "Any ability"
                  ? "bg-[#1a1116] border-[#ff4655] text-white"
                  : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
              }`}
            >
              Any ability
            </button>
            {agentAbilities.map((ab) => (
              <button
                key={ab.displayName}
                onClick={() => setAbilityFilter(ab.displayName)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                  abilityFilter === ab.displayName
                    ? "bg-[#1a1116] border-[#ff4655] text-white"
                    : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                }`}
              >
                {ab.displayIcon && (
                  <img src={ab.displayIcon} alt="" className="w-3.5 h-3.5 object-contain" />
                )}
                {ab.displayName}
              </button>
            ))}
          </div>
        )}

        {/* SIDE */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.05]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-12">
            SIDE
          </span>
          {(["All sides", "Attack", "Defense"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setSideFilter(s)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                sideFilter === s
                  ? "bg-white/[0.14] text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Results Area */}
      {!mapFilter ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-6 space-y-2">
          <div className="w-9 h-9 rounded-lg bg-[#090a0f] border border-sky-500/30 flex items-center justify-center text-sky-400">
            <MapPin className="w-4 h-4" />
          </div>
          <div className="text-sm font-black text-white">Pick a map to see lineups.</div>
          <p className="text-xs text-gray-400">
            Then choose an agent, an ability and a side.
          </p>
        </div>
      ) : loading ? (
        <div className="space-y-3">
          <div className="text-xs text-gray-400">Loading {typeFilter.toLowerCase()}...</div>
          <div className="h-24 rounded-2xl bg-[#0d0e14] border border-white/[0.06] animate-pulse" />
          <div className="h-24 rounded-2xl bg-[#0d0e14] border border-white/[0.06] animate-pulse" />
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.06] p-5 text-xs text-gray-300">
          No {typeFilter.toLowerCase()} found. The name of this ability isn&apos;t checked yet, so this may be a gap on our side.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-gray-400">
            {typeFilter}, {mapFilter}, {agentFilter}, {sideFilter}, {totalResults} {typeFilter.toLowerCase()}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left List */}
            <div
              className={`${
                selectedItem ? "lg:col-span-5" : "lg:col-span-12"
              } space-y-2.5 max-h-[580px] overflow-y-auto pr-1`}
            >
              {results.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                const subtitle =
                  item.type === "setup"
                    ? item.position || item.map
                    : `from ${item.start || "Start"} to ${item.end || "Site"}`;
                const abList = Array.isArray(item.abilities)
                  ? item.abilities.map((a) => a.ability)
                  : typeof item.abilities === "string" && item.abilities
                  ? item.abilities.split(",").map((s) => s.trim())
                  : [];
                const imgCount =
                  item.type === "setup" && Array.isArray(item.abilities)
                    ? item.abilities.reduce((s, a) => s + (a.num_images ?? 1), 1)
                    : item.num_images ?? 0;

                return (
                  <button
                    key={`${item.type}-${item.id}`}
                    onClick={() => openItem(item)}
                    className={`w-full text-left rounded-xl p-3 border transition-all flex items-center gap-3.5 ${
                      isSelected
                        ? "bg-[#14101a] border-[#ff4655]/60"
                        : "bg-[#0d0e14] border-white/[0.06] hover:border-white/20"
                    }`}
                  >
                    <img
                      src={getThumbUrl(item)}
                      alt={item.title}
                      className="w-24 h-14 rounded-lg object-cover bg-black/50 shrink-0 border border-white/[0.06]"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-xs font-black text-white truncate">
                        {decodeHtml(item.title)}
                      </div>
                      <div className="text-[11px] text-gray-400 truncate">{subtitle}</div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-gray-500">
                        {abList.length > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-gray-300 font-bold uppercase">
                            COMBO
                          </span>
                        )}
                        {abList.slice(0, 2).map((a, idx) => (
                          <span key={idx} className="text-gray-300 font-semibold">
                            {a}
                          </span>
                        ))}
                        {imgCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-gray-400">
                            <ImageIcon className="w-3 h-3" />
                            {imgCount} images
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Viewer */}
            {selectedItem && (
              <div className="lg:col-span-7 rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-5 space-y-4">
                <button
                  onClick={() => {
                    setSelectedItem(null);
                    setDetail(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-400 hover:text-white"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to results
                </button>

                <div>
                  <h2 className="text-lg font-black text-white">
                    {decodeHtml(detail?.title || selectedItem.title)}
                  </h2>
                  <div className="text-xs text-gray-400 mt-0.5">
                    {selectedItem.map}{" "}
                    {selectedItem.type === "setup"
                      ? `• ${detail?.position || selectedItem.position || ""}`
                      : `from ${detail?.start || selectedItem.start || ""} to ${
                          detail?.end || selectedItem.end || ""
                        }`}
                  </div>
                </div>

                {detailLoading ? (
                  <div className="aspect-video rounded-xl bg-[#090a0f] border border-white/[0.06] flex items-center justify-center text-xs text-gray-400">
                    Loading lineup...
                  </div>
                ) : viewerImages.length > 0 ? (
                  <div className="space-y-3">
                    <div className="rounded-xl overflow-hidden bg-black border border-white/[0.08] aspect-video flex items-center justify-center">
                      {viewerImages[stepIndex]?.kind === "video" ? (
                        <video
                          key={viewerImages[stepIndex].url}
                          src={viewerImages[stepIndex].url}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-contain"
                        />
                      ) : viewerImages[stepIndex]?.kind === "youtube" ? (
                        <iframe
                          key={viewerImages[stepIndex].url}
                          src={viewerImages[stepIndex].url}
                          title={selectedItem.title}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                          className="w-full h-full border-0"
                        />
                      ) : (
                        <button
                          className="w-full h-full cursor-zoom-in"
                          onClick={() => setLightboxOpen(true)}
                          title="Tap to enlarge"
                        >
                          <img
                            src={viewerImages[stepIndex]?.url}
                            alt={selectedItem.title}
                            className="w-full h-full object-contain"
                          />
                        </button>
                      )}
                    </div>

                    {(() => {
                      const { charge, bounces, throwType, oneWay } = parseLineupHud(
                        viewerImages[stepIndex]?.caption
                      );
                      if (charge === null && bounces === null && !throwType && !oneWay) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-xl bg-[#090a0f] border border-white/[0.07]">
                          {charge !== null && (
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                                Charge
                              </span>
                              <div className="flex items-center gap-1">
                                {[1, 2, 3].map((bar) => (
                                  <span
                                    key={bar}
                                    className={`w-5 h-2 rounded-sm transition-colors ${
                                      bar <= charge
                                        ? "bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.6)]"
                                        : "bg-white/10"
                                    }`}
                                  />
                                ))}
                              </div>
                              <span className="text-[11px] font-mono font-bold text-sky-300">
                                {charge === 3 ? "FULL" : charge === 0 ? "TAP" : `${charge}/3`}
                              </span>
                            </div>
                          )}
                          {bounces !== null && (
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                                Bounces
                              </span>
                              <div className="flex items-center gap-1.5">
                                {[1, 2].map((b) => (
                                  <span
                                    key={b}
                                    className={`w-2.5 h-2.5 rotate-45 rounded-[2px] transition-colors ${
                                      b <= bounces
                                        ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]"
                                        : "bg-white/10"
                                    }`}
                                  />
                                ))}
                              </div>
                              <span className="text-[11px] font-mono font-bold text-amber-300">
                                {bounces}
                              </span>
                            </div>
                          )}
                          {throwType && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-black uppercase tracking-wider text-emerald-300">
                              {throwType}
                            </span>
                          )}
                          {oneWay && (
                            <span className="px-2 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-[10px] font-black uppercase tracking-wider text-purple-300">
                              One-Way
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                          disabled={stepIndex === 0}
                          className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-bold text-white inline-flex items-center gap-1"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Previous
                        </button>
                        <span className="text-xs font-mono text-gray-400">
                          {stepIndex + 1} of {viewerImages.length}
                        </span>
                        <button
                          onClick={() =>
                            setStepIndex((i) => Math.min(viewerImages.length - 1, i + 1))
                          }
                          disabled={stepIndex >= viewerImages.length - 1}
                          className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-bold text-white inline-flex items-center gap-1"
                        >
                          Next
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {viewerImages.map((item, idx) => (
                          <button
                            key={idx}
                            onClick={() => setStepIndex(idx)}
                            title={item.kind !== "image" ? `Video ${idx + 1}` : `Step ${idx + 1}`}
                            className={`h-7 px-2 rounded-lg text-xs font-bold border inline-flex items-center gap-1 ${
                              idx === stepIndex
                                ? "bg-white/[0.14] border-white/30 text-white"
                                : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                            }`}
                          >
                            {item.kind !== "image" && <Film className="w-3 h-3 text-[#ff4655]" />}
                            {idx + 1}
                          </button>
                        ))}
                      </div>
                    </div>

                    {viewerImages[stepIndex]?.caption && (
                      <div className="p-3.5 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-300 whitespace-pre-line leading-relaxed">
                        {viewerImages[stepIndex].caption}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-[#090a0f] border border-white/[0.06] text-xs text-gray-400">
                    No images available for this entry.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      </>
      )}
      </>
      )}

      {lightboxOpen && viewerImages[stepIndex]?.kind === "image" && (
        <div
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 border border-white/20 text-white hover:bg-white/20"
            onClick={() => setLightboxOpen(false)}
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
          {stepIndex > 0 && (
            <button
              className="absolute left-4 p-2 rounded-full bg-white/10 border border-white/20 text-white hover:bg-white/20"
              onClick={(e) => { e.stopPropagation(); setStepIndex(stepIndex - 1); }}
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}
          {stepIndex < viewerImages.length - 1 && (
            <button
              className="absolute right-4 p-2 rounded-full bg-white/10 border border-white/20 text-white hover:bg-white/20"
              onClick={(e) => { e.stopPropagation(); setStepIndex(stepIndex + 1); }}
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
          <figure className="max-w-[92vw]" onClick={(e) => e.stopPropagation()}>
            <img
              src={viewerImages[stepIndex].url}
              alt={selectedItem?.title ?? "Lineup step"}
              className="max-h-[86vh] w-auto rounded-2xl border border-white/15 shadow-2xl object-contain"
            />
            <figcaption className="text-center text-xs font-bold text-gray-300 mt-3">
              Step {stepIndex + 1} of {viewerImages.length} · {selectedItem?.title}
            </figcaption>
          </figure>
        </div>
      )}
    </div>
  );
}
