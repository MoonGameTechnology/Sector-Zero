import { describe, expect, it } from 'vitest';
import {
  SPY_RANK_THRESHOLDS,
  spyLineOf,
  spyLineXp,
  spyOpRank,
  spyRank,
  spyRankFee,
  spyRankSum,
  spyRankTime,
  splitGuardXp,
} from './spyLevel';

describe('spyRank (SPM-2)', () => {
  it('five ranks at 1 / 3 / 6 / 10 / 15 points of a line', () => {
    expect(SPY_RANK_THRESHOLDS).toEqual([1, 3, 6, 10, 15]);
    expect([0, 0.99, 1, 2.9, 3, 6, 9.99, 10, 15, 99].map(spyRank)).toEqual([0, 0, 1, 1, 2, 3, 3, 4, 5, 5]);
  });

  it('reads broken input as a recruit', () => {
    expect(spyRank(undefined)).toBe(0);
    expect(spyRank(Number.NaN)).toBe(0);
    expect(spyRank(-1)).toBe(0);
  });
});

describe('spy lines', () => {
  it('every operation trains its line, a move trains none', () => {
    expect(['recon', 'sabotage', 'delay', 'disrupt', 'theft', 'research', 'counter', 'relocate'].map(spyLineOf)).toEqual([
      'recon',
      'sabotage',
      'sabotage',
      'sabotage',
      'theft',
      'theft',
      'counter',
      null,
    ]);
  });

  it('a save before SPM-2 keeps its one pool in the line of the operation, else in Разведка', () => {
    expect(spyLineXp({ xp: 4, op: 'delay' })).toEqual({ recon: 0, sabotage: 4, theft: 0, counter: 0 });
    expect(spyLineXp({ xp: 4 })).toEqual({ recon: 4, sabotage: 0, theft: 0, counter: 0 });
    expect(spyLineXp({ xp: 4, lines: { theft: 1 } })).toEqual({ recon: 0, sabotage: 0, theft: 1, counter: 0 });
    expect(spyLineXp({ lines: { theft: Number.NaN, counter: -2, recon: 3 } })).toEqual({
      recon: 3,
      sabotage: 0,
      theft: 0,
      counter: 0,
    });
  });

  it('the portrait shows the sum of ranks; a deed takes the rank of its line', () => {
    const spy = { lines: { recon: 15, theft: 6, counter: 1 } };
    expect(spyRankSum(spy)).toBe(9);
    expect(spyOpRank(spy, 'research')).toBe(3);
    expect(spyOpRank(spy, 'sabotage')).toBe(0);
    expect(spyOpRank(spy, 'relocate')).toBe(0);
  });
});

describe('rank steps', () => {
  it('+15% to the price a rank, every part in whole units', () => {
    expect(spyRankFee({ credits: 300 }, 5)).toEqual({ credits: 525 });
    expect(spyRankFee({ credits: 3000, microelectronics: 40 }, 1)).toEqual({ credits: 3450, microelectronics: 46 });
    expect(spyRankFee({ credits: 3000 }, 0)).toEqual({ credits: 3000 });
    expect(spyRankFee({ credits: 3000 }, 9)).toEqual({ credits: 5250 });
  });

  it('−4% of the time a rank: 0.8 of it at rank 5', () => {
    expect(spyRankTime(0)).toBe(1);
    expect(spyRankTime(5)).toBeCloseTo(0.8);
    expect(spyRankTime(Number.NaN)).toBe(1);
  });
});

describe('splitGuardXp', () => {
  it('gives a lone guard everything', () => {
    expect(splitGuardXp(1.25, [0])).toEqual([1.25]);
  });

  it('weighs by experience, rounds down to 0.25, rest to the veteran', () => {
    expect(splitGuardXp(1, [5, 0])).toEqual([0.75, 0.25]);
    expect(splitGuardXp(1, [0, 5, 2])).toEqual([0, 0.75, 0.25]);
    expect(splitGuardXp(0.5, [0, 3])).toEqual([0, 0.5]);
    expect(splitGuardXp(1.25, [1, 4])).toEqual([0.25, 1]);
    expect(splitGuardXp(1.25, [7, 3, 1])).toEqual([1, 0.25, 0]);
  });

  it('never loses or invents points, and breaks ties by input order', () => {
    for (let n = 1; n <= 6; n++) {
      const split = splitGuardXp(1.25, new Array<number>(n).fill(2));
      expect(split.reduce((a, b) => a + b, 0)).toBe(1.25);
      expect(split[0]).toBe(Math.max(...split));
    }
  });
});
