import { afterEach, expect, it } from 'vitest';
import { pveModeId, pveState } from '../../packages/client/src/gameData';
import { freshSectorZeroProgress, newSectorHero, prepareSectorZeroRun } from '../../decisions/sectorZeroProgress';
import { serializeSealedRunSave, parseSealedRunSave } from '../../decisions/runSeal';
import { RUN_SAVE_VERSION } from '../../decisions/runSave';
import type { GameState } from '../../packages/shared-core/src';
import { data } from './gameData';
import { order, setMatchMode } from './protoKernel';

afterEach(() => setMatchMode(undefined));

function expedition(archetype: string, equipped: string[]) {
  const profile = freshSectorZeroProgress(data, 'expedition-combat');
  profile.selectedHero = archetype;
  profile.heroes[archetype] = { ...newSectorHero(archetype, data), level: 2, equipped };
  const mode = pveModeId(0)!;
  setMatchMode(mode);
  return prepareSectorZeroRun(pveState(data, 0), profile, data);
}

function cast(state: GameState, abilityId: string, target?: string) {
  return order(state, {
    type: 'hero.ability', id: abilityId, playerId: 'p1', issuedAt: state.time,
    payload: { heroId: 'sector-zero:hero', abilityId, ...(target ? { target } : {}) },
  }, state.time);
}

it('keeps the active expedition aura and shared cooldown after a signed save and reload', () => {
  const start = expedition('commander', ['rally', 'bulwark']);
  const rally = cast(start, 'rally');
  expect(rally.error).toBeUndefined();
  const raw = serializeSealedRunSave({
    v: RUN_SAVE_VERSION, mode: pveModeId(0)!, state: rally.state,
    difficulty: 'weak', sectorZeroAttempt: 1, sectorZeroMission: 0,
  }, 'expedition-combat');
  const restored = parseSealedRunSave(raw, 'expedition-combat')!.state as GameState;
  expect(restored.heroes!['sector-zero:hero']!.activeAuras).toHaveLength(1);
  expect(cast(restored, 'bulwark').error).toBe('E_COOLDOWN');
  expect(cast(restored, 'scan', restored.capital!.p1).error).toBe('E_NOT_EQUIPPED');
});

it('protects the expedition capital and refuses recall after its capture', () => {
  const state = expedition('ravager', ['recall', 'annihilate']);
  const home = state.capital!.p1!;
  expect(cast(state, 'annihilate', home).error).toBe('E_NOT_DESTRUCTIBLE');
  state.planets[home]!.owner = null;
  expect(cast(state, 'recall').error).toBe('E_NO_CAPITAL');
  expect(state.heroes!['sector-zero:hero']!.cooldowns).toEqual({});
});
