import { describe, expect, it } from 'vitest';
import { cancelQuote } from './cancelBuild';

describe('cancelQuote (PRD-CANCEL)', () => {
  it('returns the unbuilt share, rounded down, and names the built share', () => {
    expect(cancelQuote({ metal: 50, credits: 5 }, 0.3)).toEqual({
      pause: false,
      donePct: 30,
      refund: { metal: 35, credits: 3 },
    });
  });

  it('never promises more than the price or less than nothing', () => {
    expect(cancelQuote({ metal: 50 }, -0.5).refund).toEqual({ metal: 50 });
    expect(cancelQuote({ metal: 50 }, 1.5)).toEqual({ pause: false, donePct: 100, refund: {} });
    expect(cancelQuote({ metal: 50 }, Number.NaN).refund).toEqual({});
  });

  it('marks the fortress assembly as a pause', () => {
    expect(cancelQuote({ metal: 40 }, 0.5, true).pause).toBe(true);
  });
});
