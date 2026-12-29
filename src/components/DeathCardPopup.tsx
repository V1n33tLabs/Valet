import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Skull, X } from "lucide-react";
import type { Account, LiveMatchData, MatchDetailsData, MatchHistoryEntry } from "../types/account";
import { resolveAgent, resolveMapName, type ResolvedAgent } from "../utils/matchHelpers";
import { computeDeathReview, type DeathCard, type DeathPattern } from "../utils/deathReview";

// Live end-of-match death card: watches live-match phase for the active
// account; when a match ends (ingame -> none), waits for the result to land
// in match history, then pops a summary card in Valet. Trial, opt-out via
// the toggle in Death Review (localStorage "valet-death-popup").

interface PopupData {
  entry: MatchHistoryEntry;
  mapName: string;
  score: string;
  deaths: number;
  pattern: DeathPattern | null;
  worst: DeathCard | null;
}

export function DeathCardPopup({
  activeAccount,
  onOpenReview,
}: {
  activeAccount: Account | null;
  onOpenReview: (entry: MatchHistoryEntry) => void;
}) {
  const [popup, setPopup] = useState<PopupData | null>(null);
  const wasIngame = useRef(false);
  const baselineMatchId = useRef<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!activeAccount?.profileId) return;
    let cancelled = false;
    baselineMatchId.current = null;
    wasIngame.current = false;

    const latestMatch = async (): Promise<MatchHistoryEntry | null> => {
      const raw = await invoke<MatchHistoryEntry[]>("fetch_match_history", {
        profileId: activeAccount.profileId as string,
        fallbackRegion: activeAccount.region ?? null,
        startIndex: 0,
        count: 5,
      }).catch(() => [] as MatchHistoryEntry[]);
      return (
        raw.find(
          (m) => m.queue.toLowerCase() === "competitive" || m.queue.toLowerCase() === "unrated"
        ) ?? null
      );
    };

    const showForMatch = async (match: MatchHistoryEntry) => {
      const [detail, mapName, weapons] = await Promise.all([
        invoke<MatchDetailsData>("fetch_match_details", {
          profileId: activeAccount.profileId as string,
          matchId: match.matchId,
          fallbackRegion: activeAccount.region ?? null,
        }).catch(() => null),
        resolveMapName(match.mapId),
        fetch("https://valorant-api.com/v1/weapons")
          .then((r) => r.json())
          .then((j) => {
            const w: Record<string, string> = {};
            for (const wp of j.data ?? [])
              if (wp.uuid && wp.displayName) w[wp.uuid.toLowerCase()] = wp.displayName;
            return w;
          })
          .catch(() => ({}) as Record<string, string>),
      ]);
      if (!detail || cancelled) return;
      const entries = await Promise.all(
        detail.players.map(async (pl) => [pl.puuid, await resolveAgent(pl.agentId)] as const)
      );
      const agentByPuuid: Record<string, ResolvedAgent> = Object.fromEntries(entries);
      const { cards, pattern } = computeDeathReview(detail, match, activeAccount, weapons, agentByPuuid);
      if (cancelled || cards.length === 0) return;
      const worst =
        cards.find((c) => !c.wonRound && c.verdict !== "Fair duel") ?? cards[0];
      setPopup({
        entry: match,
        mapName,
        score: `${match.teamScore}:${match.enemyScore}`,
        deaths: cards.length,
        pattern,
        worst,
      });
    };

    const poll = async () => {
      if (busy.current || cancelled) return;
      if (localStorage.getItem("valet-death-popup") === "off") return;
      busy.current = true;
      try {
        if (baselineMatchId.current === null) {
          const latest = await latestMatch();
          baselineMatchId.current = latest?.matchId ?? "";
        }
        const lm = await invoke<LiveMatchData>("fetch_live_match", {
          profileId: activeAccount.profileId as string,
          fallbackRegion: activeAccount.region ?? null,
        }).catch(() => null);
        if (!lm || cancelled) return;
        if (lm.phase === "ingame") {
          wasIngame.current = true;
          return;
        }
        if (lm.phase === "none" && wasIngame.current) {
          wasIngame.current = false;
          // Result can take a bit to land in history — retry for ~2 minutes.
          for (let i = 0; i < 6 && !cancelled; i++) {
            const latest = await latestMatch();
            if (latest && latest.matchId !== baselineMatchId.current) {
              baselineMatchId.current = latest.matchId;
              await showForMatch(latest);
              return;
            }
            await new Promise((r) => setTimeout(r, 20000));
          }
        }
      } finally {
        busy.current = false;
      }
    };

    poll();
    const id = setInterval(poll, 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAccount?.id]);

  if (!popup) return null;
  return (
    <div className="fixed bottom-5 right-5 z-50 w-[360px] max-w-[90vw] rounded-2xl bg-gradient-to-b from-[#1a1220] to-[#0d0a14] border border-[#ff4655]/40 shadow-[0_20px_50px_rgba(0,0,0,0.65)] p-4 animate-view-enter">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-[#ff8a94]">
          <Skull className="w-4 h-4" /> Death Review · {popup.mapName} {popup.score}
        </div>
        <button
          onClick={() => setPopup(null)}
          className="p-1 rounded-md text-gray-400 hover:text-white hover:bg-white/10"
          title="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {popup.pattern ? (
        <p className="text-sm font-extrabold text-white mt-2 leading-snug">
          {popup.pattern.tag} — {popup.pattern.count} of your {popup.deaths} deaths.
        </p>
      ) : (
        <p className="text-sm font-extrabold text-white mt-2 leading-snug">
          {popup.deaths} deaths, no repeated leak. Clean match.
        </p>
      )}
      {popup.worst && (
        <p className="text-xs text-gray-300 mt-1.5 leading-relaxed">
          Round {popup.worst.roundNum}: {popup.worst.causes[0].why}
        </p>
      )}
      {popup.pattern && (
        <p className="text-xs text-emerald-200/90 mt-1.5 leading-relaxed">{popup.pattern.fix}</p>
      )}
      <button
        onClick={() => {
          setPopup(null);
          onOpenReview(popup.entry);
        }}
        className="mt-3 w-full px-3 py-2 rounded-lg bg-[#ff4655] hover:bg-[#ff5c6c] text-white text-xs font-black uppercase tracking-wider transition-all"
      >
        Open full Death Review
      </button>
    </div>
  );
}
