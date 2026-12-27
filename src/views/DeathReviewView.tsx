import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Crosshair, Loader2, RefreshCw, ShieldAlert, Skull, Target } from "lucide-react";
import type { Account, MatchDetailsData, MatchHistoryEntry } from "../types/account";
import { resolveAgent, resolveMapName, type ResolvedAgent } from "../utils/matchHelpers";
import { computeDeathReview } from "../utils/deathReview";

// Death Review (trial): AIMLO-style "why did you die that round?" cards,
// built from match data Valet already fetches — no screen capture, no
// external AI service. Each death round gets a cause read from the kill
// sequence (trade window, numbers, economy, timing) plus a next-round fix.

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

export function DeathReviewView({
  accounts,
  activeAccount,
}: {
  accounts: Account[];
  activeAccount: Account | null;
}) {
  const [selectedId, setSelectedId] = useState(activeAccount?.id || accounts[0]?.id || "");
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [matchIdx, setMatchIdx] = useState(0);
  const [detail, setDetail] = useState<MatchDetailsData | null>(null);
  const [mapName, setMapName] = useState("");
  const [weapons, setWeapons] = useState<Record<string, string>>({});
  const [agentByPuuid, setAgentByPuuid] = useState<Record<string, ResolvedAgent>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [popupOn, setPopupOn] = useState(() => localStorage.getItem("valet-death-popup") !== "off");

  const selected = accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0];
  const match = matches[matchIdx] ?? null;

  useEffect(() => {
    fetch("https://valorant-api.com/v1/weapons")
      .then((r) => r.json())
      .then((j) => {
        const w: Record<string, string> = {};
        for (const wp of j.data ?? []) if (wp.uuid && wp.displayName) w[wp.uuid.toLowerCase()] = wp.displayName;
        setWeapons(w);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selected?.profileId) return;
    setLoading(true);
    setError(null);
    invoke<MatchHistoryEntry[]>("fetch_match_history", {
      profileId: selected.profileId,
      fallbackRegion: selected.region ?? null,
      startIndex: 0,
      count: 10,
    })
      .then((raw) => {
        const data = raw.filter(
          (m) => m.queue.toLowerCase() === "competitive" || m.queue.toLowerCase() === "unrated"
        );
        setMatches(data);
        setMatchIdx(0);
        if (!data.length) setError("No competitive/unrated matches found for this account yet.");
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, reloadKey]);

  useEffect(() => {
    if (!selected?.profileId || !match) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      invoke<MatchDetailsData>("fetch_match_details", {
        profileId: selected.profileId,
        matchId: match.matchId,
        fallbackRegion: selected.region ?? null,
      }),
      resolveMapName(match.mapId),
    ])
      .then(async ([d, mn]) => {
        if (cancelled) return;
        setDetail(d);
        setMapName(mn);
        const entries = await Promise.all(
          d.players.map(async (pl) => [pl.puuid, await resolveAgent(pl.agentId)] as const)
        );
        if (!cancelled) setAgentByPuuid(Object.fromEntries(entries));
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.matchId, selected?.id]);

  const { cards, pattern } = useMemo(
    () => computeDeathReview(detail, match, selected, weapons, agentByPuuid),
    [detail, match, selected, weapons, agentByPuuid]
  );

  return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2">
            <Skull className="w-5 h-5 text-[#ff4655]" /> Death Review
            <span className="px-2 py-0.5 rounded-md bg-[#ff4655]/15 border border-[#ff4655]/40 text-[10px] font-black uppercase tracking-wider text-[#ff8a94]">
              Trial
            </span>
          </h1>
          <p className="text-xs text-gray-400 mt-1">
            Why did you die that round? Read from your match data — no screen watching, nothing leaves this PC.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selected?.id ?? ""}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-xs font-bold text-white"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id} className="bg-[#141522]">
                {a.riotId || a.displayName}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              const next = !popupOn;
              setPopupOn(next);
              localStorage.setItem("valet-death-popup", next ? "on" : "off");
            }}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 ${
              popupOn
                ? "bg-[#ff4655]/15 border-[#ff4655]/50 text-white"
                : "bg-white/[0.06] border-white/10 text-gray-400"
            }`}
            title="Pop a death card in Valet when your match ends"
          >
            End-of-match popup: {popupOn ? "On" : "Off"}
          </button>
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            className="px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-xs font-bold text-white inline-flex items-center gap-1.5 hover:bg-white/[0.12]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {matches.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {matches.slice(0, 5).map((m, i) => (
            <button
              key={m.matchId}
              onClick={() => setMatchIdx(i)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                i === matchIdx
                  ? "bg-[#ff4655]/15 border-[#ff4655]/50 text-white"
                  : "bg-white/[0.04] border-white/[0.08] text-gray-400 hover:text-white"
              }`}
            >
              {i === 0 ? "Latest" : `-${i}`} · {m.teamScore}:{m.enemyScore} · {m.kills}/{m.deaths}/{m.assists}
            </button>
          ))}
          {mapName && <span className="self-center text-xs font-bold text-gray-400">{mapName}</span>}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-10 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Reading your rounds…
        </div>
      )}
      {!loading && error && <div className="text-sm text-[#ff8a94] py-6">{error}</div>}

      {!loading && pattern && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-[#ff4655]/20 to-transparent border border-[#ff4655]/35">
          <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-[#ff8a94]">
            <ShieldAlert className="w-3.5 h-3.5" /> Does it keep happening?
          </div>
          <p className="text-sm font-extrabold text-white mt-1.5">
            {pattern.tag} — {pattern.count} of your {cards.length} deaths this match.
          </p>
          <p className="text-xs text-gray-300 mt-1">{pattern.fix}</p>
        </div>
      )}

      {!loading && !error && cards.length === 0 && match && (
        <div className="text-sm text-gray-400 py-6">No deaths recorded in this match. Flawless.</div>
      )}

      <div className={`grid grid-cols-1 xl:grid-cols-2 gap-3 pb-4 ${loading ? "hidden" : ""}`}>
        {cards.map((c) => (
          <div
            key={c.roundNum}
            className="rounded-2xl bg-gradient-to-b from-[#141522] to-[#0a0b12] border border-white/[0.09] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-300">
                Round {c.roundNum} · died at {fmtTime(c.timeSec)} · {c.aliveUs}v{c.aliveThem}
              </div>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${
                  c.wonRound
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-[#ff4655]/15 border-[#ff4655]/40 text-[#ff8a94]"
                }`}
              >
                {c.wonRound ? "Round won" : "Round lost"}
              </span>
            </div>
            <div className="flex items-center gap-2.5 mt-3">
              {c.killerAgent.iconUrl && (
                <img src={c.killerAgent.iconUrl} alt={c.killerAgent.name} className="w-9 h-9 rounded-lg border border-white/10" />
              )}
              <div>
                <div className="text-sm font-extrabold text-white">
                  Killed by {c.killerAgent.name} <span className="text-gray-400 font-bold">({c.killerName})</span>
                </div>
                <div className="text-xs text-gray-400 inline-flex items-center gap-1">
                  <Crosshair className="w-3 h-3" /> {c.weapon}
                </div>
              </div>
              <span className="ml-auto px-2.5 py-1 rounded-lg bg-white/[0.07] border border-white/10 text-xs font-black text-white">
                {c.verdict}
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {c.causes.map((cause) => (
                <div key={cause.tag} className="text-xs leading-relaxed">
                  <span className="font-black text-[#ff8a94]">{cause.tag}.</span>{" "}
                  <span className="text-gray-300">{cause.why}</span>
                </div>
              ))}
              <div className="flex gap-1.5 text-xs leading-relaxed text-emerald-200/90 pt-1 border-t border-white/[0.06]">
                <Target className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{c.causes[0].fix}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
