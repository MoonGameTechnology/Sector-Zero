import type {
  MatchStatus,
  PlayerId,
  PlanetId,
  MatchEndReason,
  MatchScore,
  PlayerReward,
} from './gameState';

/** Free agents per player in newly created matches. */
export const BASE_SPY_AGENTS = 0;

export interface MatchState {
  status: MatchStatus;
  winner: PlayerId | null;
  /** Every winner of a coalition (alliance) score win, sorted (GDD §3.3). Present
   *  only when a coalition won together; `winner` then holds its top scorer. */
  winners?: PlayerId[];
  endedAt?: number;
  reason?: MatchEndReason;
  scores: Record<PlayerId, MatchScore>;
  /** Free agents at match creation. Snapshots predating this rule started with three. */
  startingSpies?: 0 | 3;
  /** Pinned at creation. Absent in legacy snapshots means the original unscaled scoring. */
  buildingScoreDivisor?: number;
  /** Pinned at creation: may players use actions paid in Sovereigns (account premium
   *  currency) in this match. Absent = allowed, as before the setting existed. */
  goldActions?: boolean;
  randomSpawn?: boolean;
  /** New Sector Zero expeditions opt in to sensor effects on their authored
   * nebulae and ion storms. A restored legacy match keeps the rules it started with. */
  terrainSensors?: boolean;
  /** New Galactic War matches have fixed flagship hardware. Missing in older saves. */
  flagshipModules?: false;
  /** Public capture targets and holders; no intelligence about the garrison is included. */
  capitalObjectives?: Record<PlayerId, { planetId: PlanetId; owner: PlayerId | null }>;
  /** Battle points accrued so far (BAL-16): +20 per battle won against a player, −4 per
   *  battle lost to one. Cumulative, unlike the territory snapshot; added into each
   *  `scores[id].total`. Absent until the first such battle. */
  battlePoints?: Record<PlayerId, number>;
  /** Session-end reward table (GDD §3.4), written once when the match ends —
   *  every seated player gets a row (participation pays even in defeat). */
  rewards?: Record<PlayerId, PlayerReward>;
}
