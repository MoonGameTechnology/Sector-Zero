/** Likes after a network match (owner 2026-12-02, `docs/economy-roadmap.md`): players who
 *  gave orders in an ended match mark up to three other such players. A like counts toward
 *  the profile medal `respect`; the receiver sees only how many arrived. */
export const MATCH_LIKES = {
  /** Likes one player may give in one match. */
  perMatch: 3,
  /** Real time after the match ends while likes are open. */
  windowMs: 72 * 60 * 60 * 1000,
  /** Real time before the same player may be liked again by the same giver. */
  pairCooldownMs: 14 * 24 * 60 * 60 * 1000,
} as const;

/** `GET /matches/:id/likes` for the caller. Seat ids, never account ids. */
export interface MatchLikesView {
  /** The caller may give likes now: a participant, the match ended, the window runs. */
  open: boolean;
  /** When the window closes (epoch ms); absent while the match runs. */
  until?: number;
  /** Likes the caller can still give in this match. */
  remaining: number;
  /** Seats the caller liked in this match. */
  given: string[];
  /** Seats the caller may like: other players who gave orders, not on cooldown. */
  targets: string[];
  /** Seats on the pair cooldown → when the caller may like them again (epoch ms). Only while
   *  likes are open; absent = none. */
  cooldown?: Record<string, number>;
  /** Likes the caller received in this match. */
  received: number;
  /** Sovereigns the giver gets per accepted like (owner 2026-12-02); absent = none. */
  reward?: number;
}

export type MatchLikeError =
  'E_NOT_ENDED' | 'E_CLOSED' | 'E_NOT_PARTICIPANT' | 'E_TARGET' | 'E_LIMIT' | 'E_COOLDOWN';
