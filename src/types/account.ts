export type RankTier =
  | "Unranked"
  | "Iron" | "Bronze" | "Silver" | "Gold"
  | "Platinum" | "Diamond" | "Ascendant"
  | "Immortal" | "Radiant";

export interface AccountRank {
  tier: RankTier;
  division: number; // 1-3, 0 for Immortal/Radiant
  rr: number;       // 0-100
  peakTier?: RankTier;
  peakDivision?: number;
  partyId?: string | null;
  playerCardId?: string | null;
}

export interface AccountOverview {
  level: number;
  xpProgress: number;    // 0-1 float (progress to next level)
  rank?: AccountRank;
  vpBalance: number;
  radianiteBalance: number;
  kingdomCredits: number;
  playerCardUrl?: string;
  titleText?: string;
}

export type AccountRegion = "NA" | "EU" | "AP" | "KR" | "BR" | "LATAM";

export interface Account {
  id: string;             // local uuid
  profileId?: string;     // Rust profile folder ID in %APPDATA%/assist-lite/profiles
  displayName: string;   // e.g. "Main" or "Smurf"
  riotId?: string;        // "GameName#TAG"
  puuid?: string;
  region?: AccountRegion;
  shard?: string;         // "na" | "eu" | "ap" | "kr"
  // Fetched overview data (cached)
  overview?: AccountOverview;
  lastUpdated?: string;   // ISO timestamp
  color?: string;         // user-chosen accent color for the card
  addedAt: string;        // ISO timestamp
  sessionExpired?: boolean;
}

export interface FetchedAccountData {
  puuid: string;
  riotId: string;
  region: AccountRegion;
  shard: string;
  level: number;
  xpProgress: number;
  rank: AccountRank;
  vpBalance: number;
  radianiteBalance: number;
  kingdomCredits: number;
  playerCardUrl?: string;
}

export interface StoreOffer {
  uuid: string;
  cost: number;
}

export interface NightMarketOffer {
  uuid: string;
  baseCost: number;
  discountCost: number;
  discountPercent: number;
}

export interface NightMarketData {
  remainingSeconds: number;
  offers: NightMarketOffer[];
}

export interface AccessoryOffer {
  uuid: string;
  itemTypeId: string;
  cost: number;
}

export interface AccessoryStoreData {
  remainingSeconds: number;
  offers: AccessoryOffer[];
}

export interface BundleItemOffer {
  uuid: string;
  itemTypeId: string;
  cost: number;
}

export interface FeaturedBundleData {
  bundleId: string;
  remainingSeconds: number;
  cost: number;
  items?: BundleItemOffer[];
}

export interface FetchedStoreData {
  dailyRemainingSeconds: number;
  dailyOffers: StoreOffer[];
  featuredBundle?: FeaturedBundleData;
  nightMarket?: NightMarketData;
  accessories?: AccessoryStoreData;
}

export interface MatchHistoryEntry {
  matchId: string;
  mapId: string;
  queue: string;
  isRanked: boolean;
  agentId?: string;
  kills: number;
  deaths: number;
  assists: number;
  teamScore: number;
  enemyScore: number;
  won: boolean;
  rrChange: number;
  startTimeMs: number;
}

export interface LiveMatchPlayer {
  puuid: string;
  riotId: string;
  agentId?: string;
  teamId: string;
  level: number;
  incognito: boolean;
  rankTier: RankTier;
  rankDivision: number;
  rr: number;
  peakTier?: RankTier;
  peakDivision?: number;
  partyId?: string | null;
  playerCardId?: string | null;
}

export interface LiveMatchData {
  inMatch: boolean;
  phase: "pregame" | "ingame" | "none";
  mapId: string;
  queueId: string;
  allyScore?: number;
  enemyScore?: number;
  players: LiveMatchPlayer[];
}

export interface LoadoutGun {
  gunId: string;
  skinId: string;
  chromaId: string;
  buddyId?: string;
}

export interface FetchedLoadoutData {
  playerCardId?: string;
  playerTitleId?: string;
  guns: LoadoutGun[];
  ownedSkinLevelIds?: string[];
  ownedChromaIds?: string[];
}

export interface PartyMember {
  puuid: string;
  riotId: string;
  playerCardId: string;
  level: number;
  isReady: boolean;
  isLeader: boolean;
  rankTier: RankTier;
  rankDivision: number;
  pingMs?: number;
  incognito: boolean;
}

export interface PartyData {
  inParty: boolean;
  partyId: string;
  state: string;
  queueId: string;
  accessibility: string;
  inviteCode: string;
  isLeader: boolean;
  selfPuuid: string;
  members: PartyMember[];
}

export interface MatchDetailPlayer {
  puuid: string;
  riotId: string;
  agentId: string;
  teamId: string;
  partyId: string;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  rankTier: number;
  level: number;
  roundsPlayed: number;
  acs: number;
  adr: number;
  hsPct: number;
  kastPct: number;
  fk: number;
  fd: number;
  totalDamage: number;
}

export interface MatchRoundKill {
  timeMs: number;
  killerPuuid: string;
  victimPuuid: string;
  weaponId: string;
  killerX: number;
  killerY: number;
  victimX: number;
  victimY: number;
}

export interface MatchRoundEconomy {
  puuid: string;
  weaponId: string;
  loadoutValue: number;
  remaining: number;
  spent: number;
}

export interface MatchRoundData {
  roundNum: number;
  roundResult: string;
  winningTeam: string;
  kills: MatchRoundKill[];
  economies: MatchRoundEconomy[];
}

export interface MatchDetailsData {
  matchId: string;
  gameLengthMillis: number;
  players: MatchDetailPlayer[];
  rounds: MatchRoundData[];
}

export interface PlayerSeasonRank {
  seasonId: string;
  seasonName: string;
  rankTier: number;
  tierName: string;
  rr: number;
  wins: number;
  games: number;
  isPeak: boolean;
}

export interface PlayerRankProfile {
  currentTier: number;
  currentTierName: string;
  currentRr: number;
  peakTier: number;
  peakTierName: string;
  peakRr: number;
  peakSeasonName: string;
  seasons: PlayerSeasonRank[];
}
