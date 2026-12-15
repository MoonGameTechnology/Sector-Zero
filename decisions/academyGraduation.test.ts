import { describe, expect, it } from 'vitest';
import type { GameState } from '../packages/shared-core/src/index';
import {
  GRADUATION_BOT,
  GRADUATION_BOT_HOME,
  GRADUATION_MAP,
  graduationWon,
  stageLessonMap,
} from './academyGraduation';

const world = (owner: string): GameState =>
  ({
    planets: { [GRADUATION_BOT_HOME]: { id: GRADUATION_BOT_HOME, owner } },
  }) as unknown as GameState;

describe('act X: the bot capital decides the act', () => {
  it('is not passed while the bot holds its capital', () => {
    expect(graduationWon(world(GRADUATION_BOT), 'p1')).toBe(false);
  });
  it('is passed once the player holds it, whoever had the capital marked', () => {
    expect(graduationWon(world('p1'), 'p1')).toBe(true);
  });
});

describe('act X opens like a skirmish, not like a lesson stage', () => {
  it('keeps the whole-map stage for the scripted acts and lessons only', () => {
    expect(stageLessonMap('training-empire')).toBe(true);
    expect(stageLessonMap('training-navigation')).toBe(true);
    expect(stageLessonMap(GRADUATION_MAP)).toBe(false);
    expect(stageLessonMap('duel-1')).toBe(false);
    expect(stageLessonMap(undefined)).toBe(false);
  });
});
