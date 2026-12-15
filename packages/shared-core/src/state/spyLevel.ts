/**
 * Spy experience by line and ranks (SPM-2; owner's resolution 2026-11-20, SPM-0). A spy
 * earns experience in four lines (`SpyLine`): Разведка, Диверсия, Кража, Контрразведка. A
 * line has five ranks at 1 / 3 / 6 / 10 / 15 points, and there is no cap on how many lines
 * one spy grows («мастер на все руки»). A replacement starts at zero; a killed or turned
 * spy takes its ranks with it.
 *
 * Each rank is an even step on the deeds of ITS line, never a leap (owner 2026-11-20 07:14):
 * +3% to success, −3% to the odds of detection, −4% to the time of the deed and +15% to its
 * price. A rank of Контрразведка also raises a guard's share in catching a hostile spy by
 * 0.02. New abilities come at ranks 3 and 5 (SPM-4, SPM-5).
 *
 * Pure numbers only: the spy-levels module awards the points and applies the steps.
 */
import type { Spy, SpyLine, SpyOffer } from './spy';

/** The lines, in the order the spy window shows them. */
export const SPY_LINES: readonly SpyLine[] = ['recon', 'sabotage', 'theft', 'counter'];

/** The line an operation trains and draws its rank from; a move trains none. */
export function spyLineOf(op: string | undefined): SpyLine | null {
  switch (op) {
    case 'recon':
      return 'recon';
    case 'sabotage':
    case 'delay':
    case 'disrupt':
      return 'sabotage';
    case 'theft':
    case 'research':
      return 'theft';
    case 'counter':
      return 'counter';
    default:
      return null;
  }
}

/** Total points of a line at which ranks 1…5 are reached. */
export const SPY_RANK_THRESHOLDS: readonly number[] = [1, 3, 6, 10, 15];
export const SPY_MAX_RANK = SPY_RANK_THRESHOLDS.length;

/** What each deed is worth, in points of the deed's line. */
export const SPY_XP = {
  /** A successful theft, research theft, sabotage, queue delay or economic disruption. */
  deed: 1,
  /** A failed one the spy walked away from alive. */
  failed: 1.5,
  /** Every completed `SPY_RECON_XP_HOURS` a recon spy survives on post; an unfinished
   *  span cut short by capture or recall earns nothing, an earned step is never lost. */
  reconStep: 0.25,
  /** Counter-intelligence caught a hostile spy who got away alive. */
  catch: 0.5,
  /** Counter-intelligence's catch was killed. */
  kill: 1,
  /** Counter-intelligence's catch was turned. */
  turn: 1.25,
} as const;
/** How long a recon spy stays on post for one `SPY_XP.reconStep`, game-hours. */
export const SPY_RECON_XP_HOURS = 24;

/** What one rank adds to the deeds of its line (owner's resolution 2026-11-20). */
export const SPY_RANK_STEP = {
  /** To the deed's success chance. */
  chance: 0.03,
  /** Taken off the odds the spy is detected on the deed. */
  detect: 0.03,
  /** Taken off the deed's time, as a share of it. */
  time: 0.04,
  /** Added to the deed's price, as a share of it. */
  price: 0.15,
} as const;
/** What one rank of Контрразведка adds to a guard's share in catching a hostile spy
 *  (+0.20 for a guard on the world → +0.30 at rank 5). */
export const SPY_GUARD_RANK_BONUS = 0.02;

/** The rank `xp` points reach in a line (0–5). Broken input (NaN, negative) is rank 0. */
export function spyRank(xp: number | undefined): number {
  if (xp === undefined || !Number.isFinite(xp)) return 0;
  let rank = 0;
  for (const t of SPY_RANK_THRESHOLDS) if (xp >= t) rank++;
  return rank;
}

/** Points kept to hundredths: 0.3 and 0.25 add up without float drift. */
export const roundXp = (xp: number): number => Math.round(xp * 100) / 100;

const clean = (xp: unknown): number =>
  typeof xp === 'number' && Number.isFinite(xp) && xp > 0 ? xp : 0;

/** A spy's experience in every line. A save before SPM-2 kept one pool (`xp`): it is read
 *  as the experience of the line of the spy's operation, or of Разведка when it has none. */
export function spyLineXp(spy: Pick<Spy, 'lines' | 'xp' | 'op'> | Pick<SpyOffer, 'lines' | 'xp'>): Record<SpyLine, number> {
  const out: Record<SpyLine, number> = { recon: 0, sabotage: 0, theft: 0, counter: 0 };
  if (spy.lines) {
    for (const line of SPY_LINES) out[line] = clean(spy.lines[line]);
    return out;
  }
  const legacy = clean(spy.xp);
  if (legacy > 0) out[spyLineOf('op' in spy ? spy.op : undefined) ?? 'recon'] = legacy;
  return out;
}

/** A spy's rank in every line. */
export function spyRanks(spy: Parameters<typeof spyLineXp>[0]): Record<SpyLine, number> {
  const xp = spyLineXp(spy);
  return { recon: spyRank(xp.recon), sabotage: spyRank(xp.sabotage), theft: spyRank(xp.theft), counter: spyRank(xp.counter) };
}

/** The number on the spy's portrait: the sum of its ranks (0–20). */
export function spyRankSum(spy: Parameters<typeof spyLineXp>[0]): number {
  const r = spyRanks(spy);
  return r.recon + r.sabotage + r.theft + r.counter;
}

/** The rank a spy brings to `op`: its rank in the operation's line, 0 for a move. */
export function spyOpRank(spy: Parameters<typeof spyLineXp>[0], op: string): number {
  const line = spyLineOf(op);
  return line ? spyRanks(spy)[line] : 0;
}

/** `fee` for a spy of `rank` in the deed's line: +15% a rank to every part, whole units. */
export function spyRankFee(fee: Readonly<Record<string, number>>, rank: number): Record<string, number> {
  const k = 1 + SPY_RANK_STEP.price * clampRank(rank);
  return Object.fromEntries(Object.entries(fee).map(([r, n]) => [r, Math.round(n * k)]));
}

/** The share of a deed's time a spy of `rank` takes: −4% a rank. */
export function spyRankTime(rank: number): number {
  return 1 - SPY_RANK_STEP.time * clampRank(rank);
}

function clampRank(rank: number): number {
  return Math.min(SPY_MAX_RANK, Math.max(0, Math.floor(Number.isFinite(rank) ? rank : 0)));
}

/**
 * Split `total` points between the guards who made one catch (owner's resolution
 * 2026-11-10): the guards are ranked by experience (most first; a tie keeps the input
 * order, which the caller makes deterministic), the n-th of N weighs N−n+1, each share is
 * rounded DOWN to 0.25 and the rest goes to the most experienced — experience must not
 * come easily to recruits riding on veterans' work. Returns the points per guard in the
 * INPUT order. Counted in quarters, so no float drift.
 */
export function splitGuardXp(total: number, guardXp: readonly number[]): number[] {
  const n = guardXp.length;
  if (n === 0) return [];
  const quarters = Math.round(total * 4);
  const rank = guardXp
    .map((_, i) => i)
    .sort((a, b) => (guardXp[b] ?? 0) - (guardXp[a] ?? 0) || a - b);
  const weightSum = (n * (n + 1)) / 2;
  const out = new Array<number>(n).fill(0);
  let given = 0;
  rank.forEach((guard, place) => {
    const q = Math.floor((quarters * (n - place)) / weightSum);
    out[guard] = q;
    given += q;
  });
  const top = rank[0]!;
  out[top] = (out[top] ?? 0) + quarters - given;
  return out.map((q) => q / 4);
}
