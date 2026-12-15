import { expect, it } from 'vitest';
import { createInitialState } from '../packages/shared-core/src/index';
import { academyThreat } from './academyOperations';
import { GUIDE_ASSAULT } from './firstMatchGuide';

it('launches the raid only from a hostile base against the player’s covered yard', () => {
  const s = createInitialState({
    seed: 'academy',
    version: { data: 'test', manifest: 'test', dataHash: 'test' },
  });
  const home = (s.planets.home_1 = {
    id: 'home_1',
    owner: 'p1',
    position: { x: 0, y: 0 },
    buildings: [],
    garrison: [],
    resources: {},
    traits: [],
  });
  const base = (s.planets[GUIDE_ASSAULT] = {
    ...home,
    id: GUIDE_ASSAULT,
    owner: 'patrol',
    hangar: [{ id: 'academy-raid', units: [{ unit: 'bomber', count: 1 }] }],
  });
  const escort = (s.fleets['lesson-fleet'] = {
    id: 'lesson-fleet',
    owner: 'p1',
    location: home.id,
    units: [{ unit: 'frigate', count: 5 }],
    movement: null,
    landing: [],
    traits: [],
    battleId: null,
  });
  expect(academyThreat(s, 'p1')).toBeUndefined();
  s.mapId = 'training-hold-yard';
  expect(academyThreat(s, 'p1')?.type).toBe('shuttle.strike');
  escort.owner = 'patrol';
  expect(academyThreat(s, 'p1')).toBeUndefined();
  escort.owner = 'p1';
  base.owner = 'p1';
  expect(academyThreat(s, 'p1')).toBeUndefined();
});
