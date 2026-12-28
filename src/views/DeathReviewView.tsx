import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, ChevronRight, Crosshair, Loader2, RefreshCw, ShieldAlert, Skull, Target } from "lucide-react";
import type { Account, MatchDetailsData, MatchHistoryEntry } from "../types/account";
import { resolveAgent, resolveMapAsset, resolveMapName, type ResolvedAgent } from "../utils/matchHelpers";
import { computeDeathReview } from "../utils/deathReview";

// Death Review (trial): AIMLO-style "why did you die that round?" cards,
// built from match data Valet already fetches — no screen capture, no
// external AI service. Each death round gets a cause read from the kill
// sequence (trade window, numbers, economy, timing) plus a next-round fix.

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

export function DeathReviewView({
  accounts,
  activeAccount,
  initialMatchId,
  onInitialMatchConsumed,
}: {
  accounts: Account[];
  activeAccount: Account | null;
  initialMatchId?: string | null;
  onInitialMatchConsumed?: () => void;
}) {
  const [selectedId, setSelectedId] = useState(activeAccount?.id || accounts[0]?.id || "");
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [matchIdx, setMatchIdx] = useState<number | null>(null);
  const [matchMeta, setMatchMeta] = useState<Record<string, { map: string; splash: string | null; agent: ResolvedAgent }>>({});
  const [detail, setDetail] = useState<MatchDetailsData | null>(null);
  const [mapName, setMapName] = useState("");
  const [weapons, setWeapons] = useState<Record<string, string>>({});
  const [agentByPuuid, setAgentByPuuid] = useState<Record<string, ResolvedAgent>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [popupOn, setPopupOn] = useState(() => localStorage.getItem("valet-death-popup") !== "off");

  const selected = accounts.find((a) => a.id === selectedId) || activeAccount || accounts[0];
  const match = matchIdx === null ? null : matches[matchIdx] ?? null;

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
      count: 15,
    })
      .then((raw) => {
        const data = raw.filter(
          (m) => m.queue.toLowerCase() === "competitive" || m.queue.toLowerCase() === "unrated"
        );
        setMatches(data);
        // Deep link from the end-of-match popup: open that match directly.
        // Normal sidebar entry (no initialMatchId) opens the match list.
        const deepIdx = initialMatchId
          ? data.findIndex((m) => m.matchId === initialMatchId)
          : -1;
        setMatchIdx(deepIdx >= 0 ? deepIdx : null);
        // Consume the deep link once it lands, so Refresh and later
        // sidebar entries open the match list again, not this match.
        if (deepIdx >= 0) onInitialMatchConsumed?.();
        Promise.all(
          data.map(async (m) => {
            const [asset, agent] = await Promise.all([
              resolveMapAsset(m.mapId),
              resolveAgent(m.agentId),
            ]);
            return [m.matchId, { map: asset.name, splash: asset.listViewUrl, agent }] as const;
          })
        ).then((entries) => setMatchMeta(Object.fromEntries(entries)));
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

  useEffect(() => {
    if (!initialMatchId || matches.length === 0) return;
    const idx = matches.findIndex((m) => m.matchId === initialMatchId);
    if (idx >= 0) {
      setMatchIdx(idx);
      onInitialMatchConsumed?.();
    } else if (activeAccount && selectedId !== activeAccount.id) {
      // Popup is for the active account; if this view was left on another
      // account, switch so the deep-linked match can be found.
      setSelectedId(activeAccount.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMatchId, matches]);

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

      {matchIdx === null && !loading && matches.length > 0 && (
        <div className="space-y-2 pb-4">
          <div className="text-[11px] font-black uppercase tracking-[0.16em] text-gray-400">
            Pick a match to review your deaths
          </div>
          {matches.map((m, i) => {
            const meta = matchMeta[m.matchId];
            const when = m.startTimeMs
              ? new Date(m.startTimeMs).toLocaleString([], {
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : "";
            return (
              <button
                key={m.matchId}
                onClick={() => setMatchIdx(i)}
                className="w-full flex items-center gap-3 p-3 rounded-2xl bg-gradient-to-r from-[#141522] to-[#0a0b12] border border-white/[0.09] hover:border-[#ff4655]/50 transition-all text-left overflow-hidden relative"
              >
                {meta?.splash && (
                  <img
                    src={meta.splash}
                    alt={meta.map}
                    className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
                  />
                )}
                {meta?.agent.iconUrl && (
                  <img
                    src={meta.agent.iconUrl}
                    alt={meta.agent.name}
                    className="relative w-11 h-11 rounded-xl border border-white/15"
                  />
                )}
                <div className="relative min-w-0">
                  <div className="text-sm font-extrabold text-white">
                    {meta?.map ?? "Match"} · {meta?.agent.name ?? ""}
                    {i === 0 && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-[#ff4655]/20 border border-[#ff4655]/40 text-[9px] font-black uppercase tracking-wider text-[#ff8a94]">
                        Latest
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-400">
                    {m.queue} · {when} · {m.deaths} deaths to review
                  </div>
                </div>
                <div className="relative ml-auto text-right">
                  <div className={`text-base font-black ${m.won ? "text-emerald-300" : "text-[#ff8a94]"}`}>
                    {m.teamScore}:{m.enemyScore} {m.won ? "W" : "L"}
                  </div>
                  <div className="text-xs font-bold text-gray-300">
                    {m.kills}/{m.deaths}/{m.assists}
                    {m.isRanked && m.rrChange !== 0 && (
                      <span className={m.rrChange > 0 ? "text-emerald-300" : "text-[#ff8a94]"}>
                        {" "}· {m.rrChange > 0 ? "+" : ""}{m.rrChange} RR
                      </span>
                    )}
                  </div>
                </div>
                <ChevronRight className="relative w-4 h-4 text-gray-500 shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {match && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setMatchIdx(null)}
            className="px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-xs font-bold text-white inline-flex items-center gap-1.5 hover:bg-white/[0.12]"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> All matches
          </button>
          <span className="text-sm font-extrabold text-white">
            {mapName} · {match.teamScore}:{match.enemyScore} · {match.kills}/{match.deaths}/{match.assists}
          </span>
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-10 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Reading your rounds…
        </div>
      )}
      {!loading && error && <div className="text-sm text-[#ff8a94] py-6">{error}</div>}

      {match && !loading && pattern && (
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

      {match && !loading && !error && cards.length === 0 && (
        <div className="text-sm text-gray-400 py-6">No deaths recorded in this match. Flawless.</div>
      )}

      <div className={`grid grid-cols-1 xl:grid-cols-2 gap-3 pb-4 ${loading || !match ? "hidden" : ""}`}>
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
