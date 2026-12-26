import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Brush, Crosshair, Eraser, Hand, Loader2, MapPin, Minus, Plus, RotateCcw, Search } from "lucide-react";
import { mapLineupAbilityName, matchesPrimaryLineupAbility } from "../utils/matchHelpers";

// Paint-to-find lineup finder.
// Paint where utility should land on the minimap; we match the painted
// area to the nearest map callouts (valorant-api callout coordinates) and
// rank community lineups (LineupsValorant, same source as Browse) whose
// landing callout matches. Selecting a throw draws stand -> land on the map.

const MAPS = [
  "Abyss", "Ascent", "Bind", "Breeze", "Corrode", "Fracture", "Haven",
  "Icebox", "Lotus", "Pearl", "Split", "Summit", "Sunset",
];
const CDN = "https://lineupsvalorant.b-cdn.net";

interface AgentMeta {
  uuid: string;
  displayName: string;
  displayIcon: string;
  abilities?: { slot: string; displayName: string; displayIcon?: string }[];
}

interface MapMeta {
  displayName: string;
  displayIcon: string | null;
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
  callouts?: {
    regionName: string;
    superRegionName: string;
    location: { x: number; y: number };
  }[];
}

interface Callout {
  name: string; // "A Site"
  region: string; // "Site"
  superRegion: string; // "A"
  xPct: number;
  yPct: number;
}

interface ThrowResult {
  id: number;
  title: string;
  start?: string;
  end?: string;
  abilities?: string;
  num_images?: number;
  score?: number;
  matchRank: number; // 0 exact callout, 1 same region, 2 same super-region
}

interface ThrowDetail {
  title: string;
  description?: string;
  overview?: string;
  num_images?: number;
  images?: number;
  lineup_id?: number;
  id: number;
  username?: string;
}

function calloutsFor(map: MapMeta): Callout[] {
  return (map.callouts ?? []).map((c) => {
    const xPct = (c.location.y * map.xMultiplier + map.xScalarToAdd) * 100;
    const yPct = (c.location.x * map.yMultiplier + map.yScalarToAdd) * 100;
    const superRegion = c.superRegionName ?? "";
    const name =
      superRegion && superRegion.length <= 2
        ? `${superRegion} ${c.regionName}`
        : c.regionName;
    return { name, region: c.regionName, superRegion, xPct, yPct };
  });
}

function findCallout(callouts: Callout[], label?: string): Callout | null {
  if (!label) return null;
  const want = label.trim().toLowerCase();
  return (
    callouts.find((c) => c.name.toLowerCase() === want) ??
    callouts.find((c) => want.includes(c.region.toLowerCase()) && want.startsWith(c.superRegion.toLowerCase())) ??
    callouts.find((c) => c.region.toLowerCase() === want) ??
    null
  );
}

function parseThrowMeta(text: string): { charge: string; bounces: string; throwType: string; difficulty: string } {
  const t = text.toLowerCase();
  const charge = /full\s+charge|3\s*bars/.test(t) ? "3 bars" : /2\s*bars/.test(t) ? "2 bars" : /1\s*bar/.test(t) ? "1 bar" : /tap/.test(t) ? "Tap" : "—";
  const bounces = /2\s*bounces/.test(t) ? "2" : /1\s*bounce/.test(t) ? "1" : /no\s*bounce|0\s*bounce/.test(t) ? "0" : "—";
  const throwType = /run.*jump|jump.*run/.test(t) ? "Run + Jump" : /jump/.test(t) ? "Jump throw" : /run/.test(t) ? "Run throw" : /walk/.test(t) ? "Walk throw" : "Standing";
  const hard = (charge === "3 bars" ? 1 : 0) + (bounces === "2" ? 1 : 0) + (throwType.includes("Jump") ? 1 : 0);
  const difficulty = hard >= 2 ? "Hard" : hard === 1 ? "Medium" : "Easy";
  return { charge, bounces, throwType, difficulty };
}

export function LineupFinder() {
  const [mapsMeta, setMapsMeta] = useState<MapMeta[]>([]);
  const [agents, setAgents] = useState<AgentMeta[]>([]);
  const [mapName, setMapName] = useState("Ascent");
  const [agentName, setAgentName] = useState("Sova");
  const [abilityName, setAbilityName] = useState<string | null>(null);
  const [side, setSide] = useState<0 | 1 | 2>(0);
  const [paint, setPaint] = useState<{ x: number; y: number }[]>([]);
  const [painting, setPainting] = useState(false);
  const [toolMode, setToolMode] = useState<"paint" | "pan">("paint");
  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 });
  const panStart = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const [results, setResults] = useState<ThrowResult[]>([]);
  const [searchedFor, setSearchedFor] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<ThrowResult | null>(null);
  const [detail, setDetail] = useState<ThrowDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const boardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("https://valorant-api.com/v1/maps")
      .then((r) => r.json())
      .then((j) => setMapsMeta(j.data ?? []))
      .catch(() => {});
    fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true")
      .then((r) => r.json())
      .then((j) =>
        setAgents(
          (j.data ?? []).sort((a: AgentMeta, b: AgentMeta) => a.displayName.localeCompare(b.displayName))
        )
      )
      .catch(() => {});
  }, []);

  const mapMeta = mapsMeta.find((m) => m.displayName === mapName) ?? null;
  const callouts = useMemo(() => (mapMeta ? calloutsFor(mapMeta) : []), [mapMeta]);
  const agent = agents.find((a) => a.displayName === agentName) ?? null;
  const abilities = agent?.abilities?.filter((ab) => ab.slot !== "Passive" && ab.displayName) ?? [];

  const centroid = paint.length
    ? {
        x: paint.reduce((s, p) => s + p.x, 0) / paint.length,
        y: paint.reduce((s, p) => s + p.y, 0) / paint.length,
      }
    : null;

  const nearestCallouts = useMemo(() => {
    if (!centroid) return [];
    return [...callouts]
      .map((c) => ({ c, d: Math.hypot(c.xPct - centroid.x, c.yPct - centroid.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
  }, [callouts, centroid]);

  const paintAt = (e: React.PointerEvent) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (((e.clientX - rect.left - view.tx) / view.scale) / rect.width) * 100;
    const y = (((e.clientY - rect.top - view.ty) / view.scale) / rect.height) * 100;
    if (x < 0 || x > 100 || y < 0 || y > 100) return;
    setPaint((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.hypot(last.x - x, last.y - y) < 0.5) return prev;
      return [...prev.slice(-600), { x, y }];
    });
  };

  const zoomAt = (clientX: number, clientY: number, factor: number) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    setView((v) => {
      const scale = Math.min(5, Math.max(1, v.scale * factor));
      const cx = clientX - rect.left;
      const cy = clientY - rect.top;
      const tx = cx - ((cx - v.tx) / v.scale) * scale;
      const ty = cy - ((cy - v.ty) / v.scale) * scale;
      return scale === 1 ? { scale: 1, tx: 0, ty: 0 } : { scale, tx, ty };
    });
  };

  const search = async () => {
    if (!centroid || nearestCallouts.length === 0) return;
    setLoading(true);
    setSelected(null);
    setDetail(null);
    const target = nearestCallouts[0].c;
    setSearchedFor(target.name);
    const apiAbilities = abilityName
      ? [mapLineupAbilityName(abilityName)]
      : abilities.map((ab) => mapLineupAbilityName(ab.displayName));
    try {
      const pages = await Promise.all(
        [0, 100].map((startResults) =>
          invoke<{ results?: Omit<ThrowResult, "matchRank">[] }>("fetch_lineups_results", {
            map: mapName,
            resultType: "lineup",
            side,
            abilities: apiAbilities,
            startResults,
            numResults: 100,
          }).catch(() => ({ results: [] }))
        )
      );
      const res = { results: pages.flatMap((pg) => pg.results ?? []) };
      const nearNames = nearestCallouts.map((n) => n.c);
      const ranked: ThrowResult[] = (res.results ?? [])
        .filter((r) => matchesPrimaryLineupAbility(r.abilities, apiAbilities))
        .map((r) => {
          const end = (r.end ?? "").toLowerCase();
          let matchRank = 3;
          if (end === target.name.toLowerCase()) matchRank = 0;
          else if (nearNames.some((c) => c.name.toLowerCase() === end)) matchRank = 1;
          else if (
            target.superRegion &&
            end.startsWith(`${target.superRegion.toLowerCase()} `) &&
            end.includes(target.region.toLowerCase())
          )
            matchRank = 1;
          else if (target.superRegion && end.startsWith(`${target.superRegion.toLowerCase()} `))
            matchRank = 2;
          return { ...r, matchRank };
        })
        .filter((r) => r.matchRank < 3)
        .sort((a, b) => a.matchRank - b.matchRank || (b.score ?? 0) - (a.score ?? 0))
        .slice(0, 24);
      setResults(ranked);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const openThrow = (t: ThrowResult) => {
    setSelected(t);
    setDetail(null);
    setDetailLoading(true);
    invoke<ThrowDetail>("fetch_lineup_detail", { id: t.id, resultType: "lineup" })
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setDetailLoading(false));
  };

  const standCallout = selected ? findCallout(callouts, selected.start) : null;
  const landCallout = selected ? findCallout(callouts, selected.end) : null;
  const landPoint = landCallout
    ? { x: landCallout.xPct, y: landCallout.yPct }
    : centroid;
  const meta = detail
    ? parseThrowMeta(`${detail.title} ${detail.description ?? ""} ${detail.overview ?? ""}`)
    : null;
  const detailImages = detail
    ? Array.from(
        { length: detail.images ?? detail.num_images ?? selected?.num_images ?? 1 },
        (_, i) => `${CDN}/static/lineup_images/${detail.lineup_id ?? detail.id}/${i + 1}.webp`
      )
    : [];

  const chip = (active: boolean) =>
    `px-2.5 py-1 rounded-md text-xs font-semibold border transition-all ${
      active
        ? "bg-[#1a1116] border-[#ff4655] text-white"
        : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
    }`;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-14">Map</span>
          {MAPS.map((m) => (
            <button
              key={m}
              className={chip(mapName === m)}
              onClick={() => {
                setMapName(m);
                setPaint([]);
                setResults([]);
                setSelected(null);
              }}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-14">Agent</span>
          {agents.map((ag) => (
            <button
              key={ag.uuid}
              className={`${chip(agentName === ag.displayName)} flex items-center gap-1.5`}
              onClick={() => {
                setAgentName(ag.displayName);
                setAbilityName(null);
              }}
            >
              <img src={ag.displayIcon} alt="" className="w-4 h-4 rounded-sm object-cover" />
              {ag.displayName}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 w-14">Ability</span>
          <button className={chip(abilityName === null)} onClick={() => setAbilityName(null)}>
            Any
          </button>
          {abilities.map((ab) => (
            <button
              key={ab.slot}
              className={chip(abilityName === ab.displayName)}
              onClick={() => setAbilityName(ab.displayName)}
            >
              {ab.displayName}
            </button>
          ))}
          <span className="mx-2 h-4 w-px bg-white/10" />
          {([
            [0, "All sides"],
            [2, "Attack"],
            [1, "Defense"],
          ] as const).map(([v, label]) => (
            <button key={v} className={chip(side === v)} onClick={() => setSide(v)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        {/* Paint board */}
        <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-gray-200">
              <Brush className="w-3.5 h-3.5 text-[#ff4655]" />
              Paint the landing area
            </div>
            <div className="flex gap-1.5">
              <button className={chip(toolMode === "paint")} onClick={() => setToolMode("paint")} title="Paint">
                <Brush className="w-3.5 h-3.5" />
              </button>
              <button className={chip(toolMode === "pan")} onClick={() => setToolMode("pan")} title="Pan map (or right-drag / scroll to zoom)">
                <Hand className="w-3.5 h-3.5" />
              </button>
              <button className={chip(false)} title="Zoom in" onClick={() => { const r = boardRef.current?.getBoundingClientRect(); if (r) zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.35); }}>
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button className={chip(false)} title="Zoom out" onClick={() => { const r = boardRef.current?.getBoundingClientRect(); if (r) zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.35); }}>
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button className={chip(false)} title="Reset view" onClick={() => setView({ scale: 1, tx: 0, ty: 0 })}>
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                className={chip(false)}
                onClick={() => {
                  setPaint([]);
                  setResults([]);
                  setSelected(null);
                  setSearchedFor("");
                }}
              >
                <span className="flex items-center gap-1"><Eraser className="w-3 h-3" /> Clear</span>
              </button>
              <button
                disabled={!centroid || loading}
                onClick={search}
                className="px-3 py-1 rounded-md text-xs font-bold bg-[#ff4655] text-white disabled:opacity-40 hover:bg-[#ff5c6c] transition-all"
              >
                <span className="flex items-center gap-1">
                  {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                  Find throws
                </span>
              </button>
            </div>
          </div>

          <div
            ref={boardRef}
            className={`relative aspect-square w-full max-w-[640px] mx-auto rounded-xl bg-[#0d0e18] border border-white/[0.07] overflow-hidden touch-none select-none ${toolMode === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair"}`}
            onWheel={(e) => zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.18 : 1 / 1.18)}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (toolMode === "pan" || e.button === 2 || e.button === 1) {
                panStart.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
                return;
              }
              setPainting(true);
              paintAt(e);
            }}
            onPointerMove={(e) => {
              if (panStart.current) {
                const ps = panStart.current;
                setView((v) => ({ ...v, tx: ps.tx + (e.clientX - ps.x), ty: ps.ty + (e.clientY - ps.y) }));
                return;
              }
              if (painting) paintAt(e);
            }}
            onPointerUp={() => {
              setPainting(false);
              panStart.current = null;
            }}
            onPointerLeave={() => {
              setPainting(false);
              panStart.current = null;
            }}
          >
            <div
              className="absolute inset-0"
              style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`, transformOrigin: "0 0" }}
            >
            {mapMeta?.displayIcon && (
              <img
                src={mapMeta.displayIcon}
                alt={mapName}
                className="absolute inset-0 w-full h-full object-contain opacity-90 pointer-events-none"
                draggable={false}
              />
            )}
            <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
              {paint.length > 1 && (
                <polyline
                  points={paint.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke="rgba(255,70,85,0.45)"
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {paint.length === 1 && (
                <circle cx={paint[0].x} cy={paint[0].y} r={2.6} fill="rgba(255,70,85,0.45)" />
              )}
              {selected && standCallout && landPoint && (
                <>
                  <line
                    x1={standCallout.xPct}
                    y1={standCallout.yPct}
                    x2={landPoint.x}
                    y2={landPoint.y}
                    stroke="#38bdf8"
                    strokeWidth={0.7}
                    strokeDasharray="2 1.4"
                  />
                  <circle cx={standCallout.xPct} cy={standCallout.yPct} r={1.8} fill="#38bdf8" stroke="#fff" strokeWidth={0.5} />
                  <circle cx={landPoint.x} cy={landPoint.y} r={2.2} fill="none" stroke="#ff4655" strokeWidth={0.8} />
                </>
              )}
            </svg>
            {callouts.map((c) => (
              <span
                key={c.name}
                style={{ left: `${c.xPct}%`, top: `${c.yPct}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 text-[8px] font-bold text-white/45 pointer-events-none whitespace-nowrap"
              >
                {c.name}
              </span>
            ))}
            </div>
            {centroid && nearestCallouts[0] && (
              <div className="absolute left-2 bottom-2 px-2 py-1 rounded-md bg-black/70 border border-white/10 text-[10px] font-bold text-white flex items-center gap-1">
                <Crosshair className="w-3 h-3 text-[#ff4655]" />
                Target: {nearestCallouts[0].c.name}
                {nearestCallouts[1] && (
                  <span className="text-gray-400 font-semibold">· near {nearestCallouts[1].c.name}</span>
                )}
              </div>
            )}
            {paint.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="px-3 py-1.5 rounded-lg bg-black/65 border border-white/10 text-xs font-bold text-gray-200">
                  Drag to paint · scroll to zoom · right-drag to pan
                </span>
              </div>
            )}
          </div>
          <p className="text-[10px] text-gray-500 mt-2.5 leading-relaxed">
            Throws come from the community LineupsValorant dataset (same source as Browse),
            matched to the callout you painted. Stand/land markers use callout positions,
            so treat them as the area, then follow the step images for the exact spot and aim.
          </p>
        </div>

        {/* Results */}
        <div className="space-y-3">
          <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
            <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-200 mb-3">
              {searchedFor ? `Throws landing ${searchedFor}` : "Throws"}
              {results.length > 0 && <span className="text-gray-500 normal-case tracking-normal"> · {results.length} found</span>}
            </div>
            {loading ? (
              <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#ff4655]" /></div>
            ) : results.length === 0 ? (
              <p className="text-xs text-gray-500 leading-relaxed">
                {searchedFor
                  ? `No ${agentName} throws land on ${searchedFor} in the dataset. Paint a nearby area, switch ability, or clear the side filter.`
                  : "Paint a landing area on the map, then hit Find throws."}
              </p>
            ) : (
              <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                {results.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => openThrow(t)}
                    className={`w-full text-left p-3 rounded-xl border transition-all ${
                      selected?.id === t.id
                        ? "bg-[#1a1116] border-[#ff4655]/60"
                        : "bg-white/[0.03] border-white/[0.07] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-extrabold text-white leading-snug">{t.title}</span>
                      <span className={`shrink-0 text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${
                        t.matchRank === 0 ? "bg-emerald-500/15 text-emerald-300" : t.matchRank === 1 ? "bg-amber-500/15 text-amber-300" : "bg-white/[0.07] text-gray-400"
                      }`}>
                        {t.matchRank === 0 ? "Exact spot" : t.matchRank === 1 ? "Same area" : "Same site"}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5 text-[10px] text-gray-400 font-semibold">
                      <span className="flex items-center gap-1"><MapPin className="w-3 h-3 text-sky-400" /> Stand: {t.start ?? "—"}</span>
                      <span>Lands: {t.end ?? "—"}</span>
                      {t.abilities && <span>{t.abilities}</span>}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {selected && (
            <div className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4">
              <div className="text-sm font-black text-white leading-snug">{selected.title}</div>
              <div className="text-[11px] text-gray-400 font-semibold mt-1">
                Stand at <span className="text-sky-300">{selected.start ?? "—"}</span> → lands{" "}
                <span className="text-[#ff9aa4]">{selected.end ?? "—"}</span>
                {detail?.username && <span className="text-gray-600"> · by {detail.username}</span>}
              </div>
              {detailLoading ? (
                <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#ff4655]" /></div>
              ) : (
                <>
                  {meta && (
                    <div className="grid grid-cols-4 gap-2 mt-3">
                      {[
                        ["Throw", meta.throwType],
                        ["Charge", meta.charge],
                        ["Bounces", meta.bounces],
                        ["Difficulty", meta.difficulty],
                      ].map(([label, val]) => (
                        <div key={label} className="p-2.5 rounded-xl bg-white/[0.035] border border-white/[0.08] text-center">
                          <div className="text-xs font-black text-white">{val}</div>
                          <div className="text-[8px] font-bold uppercase tracking-wider text-gray-500 mt-0.5">{label}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {(detail?.description || detail?.overview) && (
                    <p className="text-xs text-gray-300 leading-relaxed mt-3 whitespace-pre-line">
                      {(detail.description ?? detail.overview ?? "").replace(/<[^>]+>/g, "")}
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                    {detailImages.map((src, i) => (
                      <figure key={src} className="rounded-xl overflow-hidden border border-white/[0.08]">
                        <img src={src} alt={`Step ${i + 1}`} className="w-full aspect-video object-cover" loading="lazy" />
                        <figcaption className="px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-gray-500 bg-black/40">
                          Step {i + 1}{i === 0 ? " · stand spot" : i === detailImages.length - 1 ? " · landing" : " · aim"}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
