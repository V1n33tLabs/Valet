import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Circle,
  Eraser,
  Flame,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  Timer,
  Trash2,
  Undo2,
  Users,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Tactical Board — draw plays, place agents/utility on map minimaps.
// Boards persist per map in localStorage.
// ---------------------------------------------------------------------------

interface BoardMap {
  uuid: string;
  displayName: string;
  displayIcon: string | null;
  splash: string | null;
}
interface BoardAgent {
  uuid: string;
  displayName: string;
  displayIcon: string | null;
}
interface Stroke {
  color: string;
  points: { x: number; y: number }[];
}
interface Marker {
  kind: "agent" | "smoke" | "ping";
  x: number;
  y: number;
  label: string;
  icon?: string | null;
  team: "us" | "them";
}
interface BoardState {
  strokes: Stroke[];
  markers: Marker[];
}

const STROKE_COLORS = ["#ff4655", "#38bdf8", "#34d399", "#fbbf24", "#ffffff"];

export function TacticalBoardView() {
  const [maps, setMaps] = useState<BoardMap[]>([]);
  const [agents, setAgents] = useState<BoardAgent[]>([]);
  const [mapId, setMapId] = useState<string>("");
  const [tool, setTool] = useState<"draw" | "agent" | "smoke" | "ping" | "erase">("draw");
  const [color, setColor] = useState(STROKE_COLORS[0]);
  const [team, setTeam] = useState<"us" | "them">("us");
  const [selectedAgent, setSelectedAgent] = useState<BoardAgent | null>(null);
  const [board, setBoard] = useState<BoardState>({ strokes: [], markers: [] });
  const drawing = useRef<Stroke | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("https://valorant-api.com/v1/maps")
      .then((r) => r.json())
      .then((j) => {
        const list: BoardMap[] = (j.data ?? []).filter(
          (m: BoardMap) => m.displayIcon && !["The Range", "Basic Training"].includes(m.displayName)
        );
        setMaps(list);
        if (list.length) setMapId(list[0].uuid);
      })
      .catch(() => {});
    fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true")
      .then((r) => r.json())
      .then((j) => setAgents(j.data ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!mapId) return;
    try {
      const raw = localStorage.getItem(`valet-board-${mapId}`);
      setBoard(raw ? JSON.parse(raw) : { strokes: [], markers: [] });
    } catch {
      setBoard({ strokes: [], markers: [] });
    }
  }, [mapId]);

  const persist = (next: BoardState) => {
    setBoard(next);
    if (mapId) localStorage.setItem(`valet-board-${mapId}`, JSON.stringify(next));
  };

  const pos = (e: React.PointerEvent) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)),
    };
  };

  const onDown = (e: React.PointerEvent) => {
    const p = pos(e);
    if (tool === "draw") {
      drawing.current = { color, points: [p] };
      persist({ ...board, strokes: [...board.strokes, drawing.current] });
    } else if (tool === "erase") {
      persist({
        strokes: board.strokes.filter(
          (st) => !st.points.some((pt) => Math.hypot(pt.x - p.x, pt.y - p.y) < 4)
        ),
        markers: board.markers.filter((mk) => Math.hypot(mk.x - p.x, mk.y - p.y) >= 4),
      });
    } else {
      const marker: Marker = {
        kind: tool,
        x: p.x,
        y: p.y,
        team,
        label:
          tool === "agent"
            ? selectedAgent?.displayName ?? "Agent"
            : tool === "smoke"
              ? "Smoke"
              : "Ping",
        icon: tool === "agent" ? selectedAgent?.displayIcon : null,
      };
      persist({ ...board, markers: [...board.markers, marker] });
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    drawing.current.points.push(pos(e));
    setBoard((b) => ({ ...b, strokes: [...b.strokes] }));
  };

  const onUp = () => {
    if (drawing.current) {
      drawing.current = null;
      persist(board);
    }
  };

  const currentMap = maps.find((m) => m.uuid === mapId);

  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={mapId}
          onChange={(e) => setMapId(e.target.value)}
          className="bg-[#0d0e14] border border-white/10 rounded-lg px-3 py-2 text-xs font-bold text-white outline-none"
        >
          {maps.map((m) => (
            <option key={m.uuid} value={m.uuid}>
              {m.displayName}
            </option>
          ))}
        </select>
        {(
          [
            { id: "draw", label: "Draw", Icon: PenLine },
            { id: "agent", label: "Agent", Icon: Users },
            { id: "smoke", label: "Smoke", Icon: Circle },
            { id: "ping", label: "Ping", Icon: Timer },
            { id: "erase", label: "Erase", Icon: Eraser },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setTool(id)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
              tool === id
                ? "bg-[#ff4655] border-[#ff4655] text-white"
                : "bg-white/[0.04] border-white/10 text-gray-300 hover:bg-white/[0.08]"
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
        <div className="flex items-center gap-1.5">
          {STROKE_COLORS.map((c) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              className={`w-6 h-6 rounded-full border-2 ${color === c ? "border-white" : "border-transparent"}`}
              style={{ background: c }}
            />
          ))}
        </div>
        <div className="flex rounded-lg overflow-hidden border border-white/10">
          {(["us", "them"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTeam(t)}
              className={`px-3 py-2 text-xs font-bold ${
                team === t
                  ? t === "us"
                    ? "bg-emerald-500/80 text-white"
                    : "bg-[#ff4655] text-white"
                  : "bg-white/[0.04] text-gray-400"
              }`}
            >
              {t === "us" ? "Us" : "Them"}
            </button>
          ))}
        </div>
        <button
          onClick={() =>
            persist({
              strokes: board.strokes.slice(0, -1),
              markers: board.markers,
            })
          }
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-white/[0.04] border border-white/10 text-gray-300 hover:bg-white/[0.08]"
        >
          <Undo2 className="w-3.5 h-3.5" /> Undo stroke
        </button>
        <button
          onClick={() => persist({ strokes: [], markers: [] })}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-white/[0.04] border border-white/10 text-[#ff9aa4] hover:bg-white/[0.08]"
        >
          <Trash2 className="w-3.5 h-3.5" /> Clear
        </button>
      </div>

      {tool === "agent" && (
        <div className="flex flex-wrap gap-1.5">
          {agents.map((a) => (
            <button
              key={a.uuid}
              onClick={() => setSelectedAgent(a)}
              title={a.displayName}
              className={`rounded-lg overflow-hidden border-2 transition-all ${
                selectedAgent?.uuid === a.uuid ? "border-[#ff4655]" : "border-transparent opacity-70 hover:opacity-100"
              }`}
            >
              {a.displayIcon && <img src={a.displayIcon} alt={a.displayName} className="w-9 h-9 object-cover" />}
            </button>
          ))}
        </div>
      )}

      <div
        ref={boardRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        className="relative mx-auto w-full max-w-[760px] aspect-square rounded-2xl bg-[#0d0e14] border border-white/[0.08] overflow-hidden cursor-crosshair touch-none select-none"
      >
        {currentMap?.displayIcon ? (
          <img
            src={currentMap.displayIcon}
            alt={currentMap.displayName}
            className="absolute inset-0 w-full h-full object-contain opacity-90 pointer-events-none"
            draggable={false}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500">
            Loading map…
          </div>
        )}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
          {board.strokes.map((st, i) => (
            <polyline
              key={i}
              points={st.points.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke={st.color}
              strokeWidth="0.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
        {board.markers.map((mk, i) => (
          <div
            key={i}
            className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center"
            style={{ left: `${mk.x}%`, top: `${mk.y}%` }}
          >
            {mk.kind === "agent" && mk.icon ? (
              <img
                src={mk.icon}
                alt={mk.label}
                className={`w-9 h-9 rounded-full object-cover border-2 ${
                  mk.team === "us" ? "border-emerald-400" : "border-[#ff4655]"
                }`}
              />
            ) : mk.kind === "smoke" ? (
              <div
                className={`w-12 h-12 rounded-full border-2 border-dashed ${
                  mk.team === "us" ? "bg-emerald-400/25 border-emerald-300" : "bg-[#ff4655]/25 border-[#ff7885]"
                }`}
              />
            ) : (
              <div className="w-3.5 h-3.5 rotate-45 bg-amber-300 border border-black/50" />
            )}
            <span className="text-[9px] font-black text-white bg-black/60 rounded px-1 mt-0.5">
              {mk.label}
            </span>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-gray-500 text-center">
        Boards save automatically per map. Draw routes, drop smokes, place both teams — plan the
        execute before you queue.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Warmup Routine — timed aim/movement phases with a daily streak.
// ---------------------------------------------------------------------------

interface Phase {
  name: string;
  detail: string;
  seconds: number;
}

const ROUTINE: Phase[] = [
  { name: "Range — strafing bots", detail: "Eliminate 50, strafe between every shot. Accuracy over speed.", seconds: 180 },
  { name: "Range — hard bots", detail: "Eliminate 30 on Hard. Flick, reset crosshair to head level.", seconds: 180 },
  { name: "Deathmatch — Sheriff only", detail: "One-tap discipline. No crouch-spraying, counter-strafe every duel.", seconds: 420 },
  { name: "Deathmatch — Vandal", detail: "Play for first-blood angles. Trade spacing, reposition after kills.", seconds: 420 },
  { name: "Utility reps", detail: "Your agent's 3 key lineups on today's map, 5 clean reps each.", seconds: 240 },
];

// Local calendar day (YYYY-MM-DD) — toISOString() is UTC, which in IST
// would credit a post-midnight warmup to the previous day.
const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function WarmupView() {
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [remaining, setRemaining] = useState(ROUTINE[0].seconds);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<boolean[]>(ROUTINE.map(() => false));
  const [history, setHistory] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("valet-warmup-days") ?? "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setRemaining((r) => Math.max(0, r - 1)), 1000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => {
    if (remaining === 0 && running) {
      setRunning(false);
      completePhase(phaseIdx);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, running]);

  const streak = useMemo(() => {
    const days = new Set(history);
    let count = 0;
    const d = new Date();
    if (!days.has(localDay(d))) d.setDate(d.getDate() - 1);
    while (days.has(localDay(d))) {
      count++;
      d.setDate(d.getDate() - 1);
    }
    return count;
  }, [history]);

  const completePhase = (idx: number) => {
    const next = done.map((v, i) => (i === idx ? true : v));
    setDone(next);
    if (next.every(Boolean)) {
      const today = localDay(new Date());
      if (!history.includes(today)) {
        const h = [...history, today];
        setHistory(h);
        localStorage.setItem("valet-warmup-days", JSON.stringify(h));
      }
    }
    if (idx + 1 < ROUTINE.length) {
      setPhaseIdx(idx + 1);
      setRemaining(ROUTINE[idx + 1].seconds);
    }
  };

  const reset = () => {
    setPhaseIdx(0);
    setRemaining(ROUTINE[0].seconds);
    setRunning(false);
    setDone(ROUTINE.map(() => false));
  };

  const totalMinutes = Math.round(ROUTINE.reduce((s, p) => s + p.seconds, 0) / 60);
  const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
  const ss = String(remaining % 60).padStart(2, "0");
  const allDone = done.every(Boolean);

  return (
    <div className="p-5 space-y-4 w-full">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black text-white">Daily Warmup</h2>
          <p className="text-xs text-gray-500">
            {totalMinutes} minutes, {ROUTINE.length} phases. Finish it before ranked, every day.
          </p>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#ff4655]/10 border border-[#ff4655]/25">
          <Flame className="w-4 h-4 text-[#ff7885]" />
          <span className="text-sm font-black text-white">{streak} day streak</span>
        </div>
      </div>

      <div className="rounded-2xl bg-[#0d0e14] border border-white/[0.07] p-6 text-center">
        {allDone ? (
          <>
            <Check className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
            <p className="text-base font-black text-white">Warmup complete. Queue up.</p>
            <p className="text-xs text-gray-500 mt-1">Streak saved for today.</p>
          </>
        ) : (
          <>
            <p className="text-[10px] font-black uppercase tracking-wider text-gray-500">
              Phase {phaseIdx + 1} of {ROUTINE.length}
            </p>
            <p className="text-xl font-black text-white mt-1">{ROUTINE[phaseIdx].name}</p>
            <p className="text-xs text-gray-400 mt-1">{ROUTINE[phaseIdx].detail}</p>
            <p className="text-6xl font-black font-mono text-white my-4">
              {mm}:{ss}
            </p>
            <div className="flex justify-center gap-2">
              <button
                onClick={() => setRunning((r) => !r)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#ff4655] hover:bg-[#ff5e6c] text-white text-sm font-black"
              >
                {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {running ? "Pause" : "Start"}
              </button>
              <button
                onClick={() => completePhase(phaseIdx)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/[0.06] border border-white/10 text-white text-sm font-bold hover:bg-white/[0.1]"
              >
                <Check className="w-4 h-4" /> Done, next
              </button>
              <button
                onClick={reset}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-gray-300 text-sm font-bold hover:bg-white/[0.08]"
              >
                <RotateCcw className="w-4 h-4" /> Reset
              </button>
            </div>
          </>
        )}
      </div>

      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {ROUTINE.map((p, i) => (
          <button
            key={p.name}
            onClick={() => {
              setPhaseIdx(i);
              setRemaining(p.seconds);
              setRunning(false);
            }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-colors ${
              i === phaseIdx && !allDone
                ? "bg-[#ff4655]/[0.07] border-[#ff4655]/30"
                : "bg-[#0d0e14] border-white/[0.06] hover:bg-white/[0.03]"
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                done[i] ? "bg-emerald-500 text-white" : "bg-white/10 text-gray-300"
              }`}
            >
              {done[i] ? <Check className="w-3.5 h-3.5" /> : i + 1}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-bold text-white">{p.name}</span>
              <span className="block text-[11px] text-gray-500 truncate">{p.detail}</span>
            </span>
            <span className="text-xs font-mono font-bold text-gray-400">
              {Math.round(p.seconds / 60)} min
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
