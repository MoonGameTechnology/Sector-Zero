import { describe, expect, it } from 'vitest';
import { earnedMedalGrades, ownedLooks, parseAppearance, seasonMedalsOf } from './playerProfile';

describe('earnedMedalGrades', () => {
  it('lists every reached degree, lower classes included, in medal order', () => {
    expect(earnedMedalGrades({})).toEqual([]);
    // 10 wins jump straight to class II of «first»: class III is reached too.
    expect(earnedMedalGrades({ wins: 10, tutorial: 1 })).toEqual([
      { medalId: 'first', grade: 3 },
      { medalId: 'first', grade: 2 },
      { medalId: 'tutorial', grade: 3 },
    ]);
    // Two medals read the same counter: 100 wins is «first» I and «legend» III.
    expect(earnedMedalGrades({ wins: 100 }).map((g) => `${g.medalId}:${g.grade}`)).toEqual([
      'first:3',
      'first:2',
      'first:1',
      'legend:3',
    ]);
  });
});

describe('season looks and medals (owner 2026-11-26)', () => {
  const base = { portrait: 2, slots: Array(15).fill(null) };
  it('reads a look whose every kind wears a cosmetic of that kind, and drops an empty one', () => {
    const look = { portrait: 'frontier_officer_portrait', banner: 'frontier_profile_banner' };
    expect(parseAppearance({ ...base, look })).toEqual({ ...base, look });
    expect(parseAppearance({ ...base, look: {} })).toEqual(base);
    expect(parseAppearance({ ...base, look: { frame: 'frontier_profile_banner' } })).toBeNull();
    expect(parseAppearance({ ...base, look: { hat: 'frontier_portrait_frame' } })).toBeNull();
    expect(parseAppearance({ ...base, look: ['frontier_portrait_frame'] })).toBeNull();
  });
  it('lists owned profile looks in catalog order and the best medal degree per season', () => {
    expect(ownedLooks(['frontier_profile_banner', 'x', 'frontier_officer_portrait'])).toEqual([
      'frontier_officer_portrait',
      'frontier_profile_banner',
    ]);
    expect(
      seasonMedalsOf(['medal:s1:3', 'medal:s2:2', 'medal:s1:1', 'medal:s1:2', 'medal:bad', 'medal:S:1']),
    ).toEqual([
      { seasonId: 's1', grade: 1 },
      { seasonId: 's2', grade: 2 },
    ]);
  });
});
