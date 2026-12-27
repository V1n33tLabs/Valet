import type { Account, MatchDetailsData, MatchHistoryEntry } from "../types/account";
import type { ResolvedAgent } from "./matchHelpers";

// Shared Death Review computation: why-you-died cards from match data.
// Used by the Death Review view and the end-of-match popup.

export interface DeathCard {
  roundNum: number;
  timeSec: number;
  killerName: string;
  killerAgent: ResolvedAgent;
  weapon: string;
  wonRound: boolean;
  aliveUs: number;
  aliveThem: number;
  causes: { tag: string; why: string; fix: string }[];
  verdict: string;
}

export interface DeathPattern {
  tag: string;
  count: number;
  fix: string;
}

// finishingDamage.damageItem is a weapon UUID for gun kills, but an ability
// slot name for ability kills — label those instead of a generic "weapon".
const ABILITY_KILL_LABEL: Record<string, string> = {
  Ability1: "ability",
  Ability2: "ability",
  GrenadeAbility: "ability",
  Ultimate: "ultimate",
};

export function computeDeathReview(
  detail: MatchDetailsData | null,
  match: MatchHistoryEntry | null,
  account: Account | null | undefined,
  weapons: Record<string, string>,
  agentByPuuid: Record<string, ResolvedAgent>
): { cards: DeathCard[]; pattern: DeathPattern | null } {
  const empty = { cards: [] as DeathCard[], pattern: null as null | { tag: string; count: number; fix: string } };
  if (!detail?.players?.length || !match) return empty;
  const riotId = (account?.riotId || account?.displayName || "").toLowerCase();
  const self =
    detail.players.find((pl) => account?.puuid && pl.puuid === account.puuid) ??
    detail.players.find((pl) => pl.riotId?.toLowerCase() === riotId) ??
    detail.players.find(
      (pl) => match.agentId && pl.agentId === match.agentId && pl.kills === match.kills && pl.deaths === match.deaths
    );
  if (!self) return empty;
  const teamOf = new Map(detail.players.map((pl) => [pl.puuid, pl.teamId]));
  const playerOf = new Map(detail.players.map((pl) => [pl.puuid, pl]));
  const enemyTeam = self.teamId === "Blue" ? "Red" : "Blue";
  const out: DeathCard[] = [];
  const tagCounts = new Map<string, { count: number; fix: string }>();

  for (const r of detail.rounds) {
    const kills = [...(r.kills ?? [])].sort((a, b) => a.timeMs - b.timeMs);
    const alive = new Map(detail.players.map((pl) => [pl.puuid, true]));
    const aliveCount = (team: string) =>
      detail.players.filter((pl) => pl.teamId === team && alive.get(pl.puuid)).length;
    let lastMyKillMs = -Infinity;
    let myKills = 0;
    kills.forEach((k, idx) => {
      const beforeUs = aliveCount(self.teamId);
      const beforeThem = aliveCount(enemyTeam);
      if (k.killerPuuid === self.puuid) {
        myKills++;
        lastMyKillMs = k.timeMs;
      }
      if (k.victimPuuid === self.puuid) {
        const killer = playerOf.get(k.killerPuuid);
        const myLoadout = r.economies.find((e) => e.puuid === self.puuid)?.loadoutValue ?? 0;
        const killerLoadout = r.economies.find((e) => e.puuid === k.killerPuuid)?.loadoutValue ?? 0;
        const avenged = kills
          .slice(idx + 1)
          .some(
            (o) =>
              o.victimPuuid === k.killerPuuid &&
              teamOf.get(o.killerPuuid) === self.teamId &&
              o.timeMs - k.timeMs <= 4000
          );
        const firstDeathOfRound = idx === 0;
        const causes: DeathCard["causes"] = [];
        if (firstDeathOfRound)
          causes.push({
            tag: "First death",
            why: "You were the first player down — your team played the rest of the round 4v5.",
            fix: "Next round: let utility or a teammate take first contact, or trade-bait instead of dry-peeking the opening angle.",
          });
        if (!avenged)
          causes.push({
            tag: "Untraded",
            why: "Nobody avenged you within 4 seconds, so the fight gave the enemy a free numbers swing.",
            fix: "Next round: take fights within trade distance of a teammate, or call your swing so someone is ready to refrag.",
          });
        if (beforeUs >= beforeThem + 2)
          causes.push({
            tag: "Threw advantage",
            why: `You died with your team up ${beforeUs}v${beforeThem} — the round was already yours to close.`,
            fix: "Next round: with numbers up, play time and crossfires. Don't hunt the last players alone.",
          });
        if (killerLoadout > 0 && killerLoadout < 2000 && myLoadout >= 2900)
          causes.push({
            tag: "Died to eco",
            why: `A ~${killerLoadout} loadout killed your ~${myLoadout} buy. That's the round economy flipping.`,
            fix: "Next round: respect eco angles — utility-clear close corners and don't take isolated 50/50s vs pistols.",
          });
        if (k.timeMs - lastMyKillMs <= 5000 && myKills > 0)
          causes.push({
            tag: "Chased after kill",
            why: "You died within 5 seconds of your own frag — likely pushing into the refrag.",
            fix: "Next round: after a kill, reset or reposition. The dead player's teammate is already aiming at your spot.",
          });
        if (beforeUs < beforeThem && beforeUs <= 2)
          causes.push({
            tag: "Outnumbered late",
            why: `You died at ${beforeUs}v${beforeThem} — the round was already slipping.`,
            fix: "Next round: in a numbers-down spot, play for the plant/retake timing or save the rifle instead of forcing.",
          });
        if (causes.length === 0)
          causes.push({
            tag: "Fair duel",
            why: "Traded or even-numbers fight — this one is aim/angle, not a decision leak.",
            fix: "Next round: same fight is fine; vary the angle or timing so the same player can't pre-aim you.",
          });
        for (const c of causes) {
          const cur = tagCounts.get(c.tag) ?? { count: 0, fix: c.fix };
          cur.count++;
          tagCounts.set(c.tag, cur);
        }
        out.push({
          roundNum: r.roundNum,
          timeSec: k.timeMs / 1000,
          killerName: killer?.riotId ?? "Unknown",
          killerAgent: agentByPuuid[k.killerPuuid] ?? { name: "Agent", iconUrl: null },
          weapon: weapons[k.weaponId?.toLowerCase()] ?? ABILITY_KILL_LABEL[k.weaponId] ?? "ability",
          wonRound: r.winningTeam === self.teamId,
          aliveUs: beforeUs,
          aliveThem: beforeThem,
          causes,
          verdict: causes[0].tag,
        });
      }
      alive.set(k.victimPuuid, false);
    });
  }
  const top = [...tagCounts.entries()]
    .filter(([tag]) => tag !== "Fair duel")
    .sort((a, b) => b[1].count - a[1].count)[0];
  return {
    cards: out,
    pattern: top ? { tag: top[0], count: top[1].count, fix: top[1].fix } : null,
  };
}
