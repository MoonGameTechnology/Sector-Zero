import { describe, expect, it } from 'vitest';
import type { GameState } from '../packages/shared-core/src/index';
import { EMPIRE_OUTPOST, capitalMoved, worldTaken } from './academyEmpire';
import { GUIDE_ASSAULT } from './firstMatchGuide';

// The limit and integration arithmetic runs on the live core in `galacticLessons.test.ts`
// (12,5% beyond the limit, the capitol moving the limit's centre); here the plain reads.
const world = (owner: string, capital: string): GameState =>
  ({
    planets: { [GUIDE_ASSAULT]: { id: GUIDE_ASSAULT, owner } },
    capital: { me: capital },
  }) as unknown as GameState;

describe('акт «Империя» (ONB-25)', () => {
  it('мир взят, только когда он игрока', () => {
    expect(worldTaken(world('patrol', 'home_1'), 'me')).toBe(false);
    expect(worldTaken(world('me', 'home_1'), 'me')).toBe(true);
  });

  it('столица перенесена, только когда она на форпосте', () => {
    expect(capitalMoved(world('me', 'home_1'), 'me')).toBe(false);
    expect(capitalMoved(world('me', EMPIRE_OUTPOST), 'me')).toBe(true);
  });
});
