import { useEffect, useRef, useState } from "react";
import {
  Map as MapIcon,
  Pencil,
  ArrowUpRight,
  Minus,
  Trash2,
  Undo2,
  Plus,
  ChevronLeft,
  Circle,
  Diamond,
} from "lucide-react";

interface MapMeta {
  uuid: string;
  displayName: string;
  displayIcon: string | null;
  splash: string;
}

interface AgentMeta {
  uuid: string;
  displayName: string;
  displayIcon: string;
}

interface PlacedAgent {
  id: string;
  name: string;
  icon: string;
  xPct: number;
  yPct: number;
  team?: "us" | "them";
}

interface BoardMarker {
  id: string;
  kind: "smoke" | "ping";
  xPct: number;
  yPct: number;
  team: "us" | "them";
}

interface DrawStroke {
  tool: "pen" | "line" | "arrow";
  color: string;
  points: { x: number; y: number }[];
}

export function StrategiesView() {
  const [maps, setMaps] = useState<MapMeta[]>([]);
  const [agents, setAgents] = useState<AgentMeta[]>([]);
  const [activeMap, setActiveMap] = useState<MapMeta | null>(null);
  const [tool, setTool] = useState<"pen" | "line" | "arrow" | "agent" | "smoke" | "ping">("pen");
  const [color, setColor] = useState("#ff4655");
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [currentStroke, setCurrentStroke] = useState<DrawStroke | null>(null);
  const [placedAgents, setPlacedAgents] = useState<PlacedAgent[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<AgentMeta | null>(null);
  const [side, setSide] = useState<"Attack" | "Defense">("Attack");
  const [team, setTeam] = useState<"us" | "them">("us");
  const [markers, setMarkers] = useState<BoardMarker[]>([]);
  const loadedMapRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("https://valorant-api.com/v1/maps").then((r) => r.json()),
      fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true").then((r) => r.json()),
    ]).then(([mJson, aJson]) => {
      const validMaps: MapMeta[] = (mJson.data ?? []).filter(
        (m: MapMeta) => m.displayIcon && m.displayName !== "The Range"
      );
      setMaps(validMaps);
      const validAgents: AgentMeta[] = aJson.data ?? [];
      setAgents(validAgents);
      if (validAgents.length > 0) setSelectedAgent(validAgents[0]);
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const all = currentStroke ? [...strokes, currentStroke] : strokes;

    for (const s of all) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      ctx.beginPath();
      if (s.tool === "pen") {
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x, s.points[i].y);
        }
        ctx.stroke();
      } else {
        const start = s.points[0];
        const end = s.points[s.points.length - 1];
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();

        if (s.tool === "arrow") {
          const angle = Math.atan2(end.y - start.y, end.x - start.x);
          const headLen = 12;
          ctx.beginPath();
          ctx.moveTo(end.x, end.y);
          ctx.lineTo(
            end.x - headLen * Math.cos(angle - Math.PI / 6),
            end.y - headLen * Math.sin(angle - Math.PI / 6)
          );
          ctx.lineTo(
            end.x - headLen * Math.cos(angle + Math.PI / 6),
            end.y - headLen * Math.sin(angle + Math.PI / 6)
          );
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }, [strokes, currentStroke, activeMap]);

  // Boards persist per map (merged from the standalone Tactical Board).
  useEffect(() => {
    if (!activeMap) return;
    loadedMapRef.current = null;
    try {
      const raw = localStorage.getItem(`valet-strategy-board-${activeMap.uuid}`);
      const saved = raw ? JSON.parse(raw) : null;
      setStrokes(saved?.strokes ?? []);
      setPlacedAgents(saved?.placedAgents ?? []);
      setMarkers(saved?.markers ?? []);
    } catch {
      setStrokes([]);
      setPlacedAgents([]);
      setMarkers([]);
    }
    loadedMapRef.current = activeMap.uuid;
  }, [activeMap]);

  useEffect(() => {
    if (!activeMap || loadedMapRef.current !== activeMap.uuid) return;
    localStorage.setItem(
      `valet-strategy-board-${activeMap.uuid}`,
      JSON.stringify({ strokes, placedAgents, markers })
    );
  }, [strokes, placedAgents, markers, activeMap]);

  const getCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
      xPct: ((e.clientX - rect.left) / rect.width) * 100,
      yPct: ((e.clientY - rect.top) / rect.height) * 100,
    };
  };

  if (!activeMap) {
    return (
      <div className="h-full overflow-y-auto p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300">
              PRO UNLOCKED • STRATEGY LIBRARY
            </div>
            <h1 className="text-2xl font-black mt-0.5 text-gradient-riot">📋 All Playbooks</h1>
            <p className="text-xs text-gray-400">
              Pick any map to open the interactive 2D Strategy Board with drawing tools &amp; agent tokens.
            </p>
          </div>
          {maps[0] && (
            <button
              onClick={() => setActiveMap(maps[0])}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#ff4655] hover:bg-[#e63e4c] text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Playbook
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {maps.map((m) => (
            <button
              key={m.uuid}
              onClick={() => {
                setActiveMap(m);
                setStrokes([]);
                setPlacedAgents([]);
              }}
              className="group text-left rounded-2xl overflow-hidden bg-[#0d0e14] border border-white/[0.07] hover:border-[#ff4655]/45 transition-all"
            >
              <div className="h-36 relative overflow-hidden">
                <img
                  src={m.splash}
                  alt={m.displayName}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0d0e14] via-transparent to-transparent" />
                <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-[#ff4655] text-[10px] font-bold text-white">
                  Attack / Defense
                </span>
              </div>
              <div className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-sm font-black text-white">{m.displayName}</div>
                  <div className="text-[11px] text-gray-400">Interactive Strategy Board</div>
                </div>
                <MapIcon className="w-4 h-4 text-gray-500 group-hover:text-[#ff4655]" />
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex overflow-hidden">
      {/* Main Interactive Radar Canvas */}
      <div className="flex-1 flex flex-col bg-[#08090c] p-4 overflow-hidden">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setActiveMap(null)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0d0e14] border border-white/10 text-xs font-semibold text-gray-300 hover:text-white"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Library
            </button>
            <span className="text-sm font-black text-white uppercase tracking-wider">
              {activeMap.displayName}
            </span>
            <div className="flex bg-[#0d0e14] p-0.5 rounded-lg border border-white/10">
              {(["Attack", "Defense"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSide(s)}
                  className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                    side === s ? "bg-[#ff4655] text-white" : "text-gray-400"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setStrokes((prev) => prev.slice(0, -1))}
              className="p-2 rounded-lg bg-[#0d0e14] border border-white/10 text-gray-300 hover:text-white"
              title="Undo stroke"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setStrokes([]);
                setPlacedAgents([]);
                setMarkers([]);
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0d0e14] border border-white/10 text-xs font-semibold text-gray-300 hover:text-white"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#ff4655]" />
              Clear
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center relative rounded-2xl bg-[#0d0e14] border border-white/[0.06] overflow-hidden">
          <div className="relative h-[520px] w-[520px] max-h-full max-w-full">
            {activeMap.displayIcon && (
              <img
                src={activeMap.displayIcon}
                alt={activeMap.displayName}
                className="w-full h-full object-contain opacity-90 pointer-events-none select-none"
              />
            )}

            <canvas
              ref={canvasRef}
              width={640}
              height={640}
              onMouseDown={(e) => {
                const pt = getCoords(e);
                if (tool === "agent" && selectedAgent) {
                  setPlacedAgents((prev) => [
                    ...prev,
                    {
                      id: `${Date.now()}-${Math.random()}`,
                      name: selectedAgent.displayName,
                      icon: selectedAgent.displayIcon,
                      xPct: pt.xPct,
                      yPct: pt.yPct,
                      team,
                    },
                  ]);
                  return;
                }
                if (tool === "smoke" || tool === "ping") {
                  setMarkers((prev) => [
                    ...prev,
                    {
                      id: `${Date.now()}-${Math.random()}`,
                      kind: tool,
                      xPct: pt.xPct,
                      yPct: pt.yPct,
                      team,
                    },
                  ]);
                  return;
                }
                if (tool !== "agent") {
                  setCurrentStroke({ tool, color, points: [{ x: pt.x, y: pt.y }] });
                }
              }}
              onMouseMove={(e) => {
                if (!currentStroke) return;
                const pt = getCoords(e);
                setCurrentStroke((prev) =>
                  prev ? { ...prev, points: [...prev.points, { x: pt.x, y: pt.y }] } : null
                );
              }}
              onMouseUp={() => {
                if (currentStroke) {
                  setStrokes((prev) => [...prev, currentStroke]);
                  setCurrentStroke(null);
                }
              }}
              className="absolute inset-0 w-full h-full cursor-crosshair"
            />

            {markers.map((mk) => (
              <button
                key={mk.id}
                onClick={() => setMarkers((prev) => prev.filter((m) => m.id !== mk.id))}
                title={`${mk.kind === "smoke" ? "Smoke" : "Ping"} (click to remove)`}
                style={{ left: `${mk.xPct}%`, top: `${mk.yPct}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center hover:scale-110 transition-transform"
              >
                {mk.kind === "smoke" ? (
                  <span
                    className={`block w-12 h-12 rounded-full border-2 border-dashed ${
                      mk.team === "us"
                        ? "bg-emerald-400/25 border-emerald-300"
                        : "bg-[#ff4655]/25 border-[#ff7885]"
                    }`}
                  />
                ) : (
                  <span className="block w-3.5 h-3.5 rotate-45 bg-amber-300 border border-black/50" />
                )}
                <span className="text-[9px] font-black text-white bg-black/60 rounded px-1 mt-0.5">
                  {mk.kind === "smoke" ? "Smoke" : "Ping"}
                </span>
              </button>
            ))}

            {placedAgents.map((pa) => (
              <button
                key={pa.id}
                onClick={() =>
                  setPlacedAgents((prev) => prev.filter((item) => item.id !== pa.id))
                }
                title={`${pa.name} (click to remove)`}
                style={{ left: `${pa.xPct}%`, top: `${pa.yPct}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 bg-[#090a0f] overflow-hidden shadow-lg hover:scale-110 transition-transform ${pa.team === "them" ? "border-[#ff4655]" : "border-emerald-400"}`}
              >
                <img src={pa.icon} alt={pa.name} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Tools & Agents Panel (like ValoCoach Strategy Board) */}
      <aside className="w-72 flex-shrink-0 bg-[#0d0e14] border-l border-white/[0.06] p-4 flex flex-col gap-4 overflow-y-auto">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-2">
            Tools
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: "pen", label: "Draw", icon: Pencil },
                { id: "line", label: "Line", icon: Minus },
                { id: "arrow", label: "Arrow", icon: ArrowUpRight },
                { id: "smoke", label: "Smoke", icon: Circle },
                { id: "ping", label: "Ping", icon: Diamond },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTool(t.id)}
                  className={`flex flex-col items-center gap-1 py-2.5 rounded-lg border text-[11px] font-semibold ${
                    tool === t.id
                      ? "bg-[#1a1116] border-[#ff4655]/40 text-white"
                      : "bg-[#090a0f] border-white/[0.06] text-gray-400 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex rounded-lg overflow-hidden border border-white/10 mt-3">
            {(["us", "them"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTeam(t)}
                className={`flex-1 py-1.5 text-[11px] font-bold ${
                  team === t
                    ? t === "us"
                      ? "bg-emerald-500/80 text-white"
                      : "bg-[#ff4655] text-white"
                    : "bg-[#090a0f] text-gray-400"
                }`}
              >
                {t === "us" ? "Us" : "Them"}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 mt-3">
            {["#ff4655", "#38bdf8", "#34d399", "#fbbf24", "#ffffff"].map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                style={{ backgroundColor: c }}
                className={`w-5 h-5 rounded-full border-2 ${
                  color === c ? "border-white scale-110" : "border-transparent opacity-70"
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-2">
            Agents (Click to Place on Map)
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {agents.map((ag) => {
              const active = tool === "agent" && selectedAgent?.uuid === ag.uuid;
              return (
                <button
                  key={ag.uuid}
                  onClick={() => {
                    setSelectedAgent(ag);
                    setTool("agent");
                  }}
                  className={`p-1.5 rounded-lg border flex flex-col items-center gap-1 transition-all ${
                    active
                      ? "bg-[#1a1116] border-[#ff4655]"
                      : "bg-[#090a0f] border-white/[0.06] hover:border-white/20"
                  }`}
                >
                  <img
                    src={ag.displayIcon}
                    alt={ag.displayName}
                    className="w-8 h-8 rounded object-cover"
                  />
                  <span className="text-[9px] text-gray-300 truncate w-full text-center">
                    {ag.displayName}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
