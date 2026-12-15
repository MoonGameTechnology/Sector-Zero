import { expect, it } from 'vitest';
import { createInitialState } from '../packages/shared-core/src/index';
import { airGroupId, airRaid, raidWing } from './academyAviation';
import { GUIDE_ASSAULT } from './firstMatchGuide';

it('waits for interceptor coverage of the friendly port before committing the opposing sortie', () => {
  const s = createInitialState({
    seed: 'air-cover',
    version: { data: 'test', manifest: 'test', dataHash: 'test' },
  });
  const home = (s.planets.home_1 = {
    id: 'home_1',
    owner: 'pilot',
    position: { x: 0, y: 0 },
    buildings: [],
    garrison: [],
    resources: {},
    traits: [],
  });
  s.planets[GUIDE_ASSAULT] = {
    ...home,
    id: GUIDE_ASSAULT,
    position: { x: 80, y: 0 },
    owner: 'patrol',
    hangar: [{ id: raidWing, units: [{ unit: 'bomber', count: 1 }] }],
  };
  s.strikes = [
    {
      id: 'sortie',
      squadronId: airGroupId('interceptor'),
      owner: 'pilot',
      base: { kind: 'planet', id: home.id },
      units: [{ unit: 'interceptor', count: 1 }],
      target: { kind: 'point' },
      to: { x: 61, y: 0 },
      leg: 'out',
      departedAt: 0,
      arrivesAt: 10,
      patrol: { hours: 4, radius: 60 },
    },
  ];
  expect(airRaid(s, 'pilot')).toBeUndefined();
  s.strikes[0]!.to.x = 60;
  expect(airRaid(s, 'other')).toBeUndefined();
  expect(airRaid(s, 'pilot')?.payload).toEqual({
    planetId: GUIDE_ASSAULT,
    squadronId: raidWing,
    targetPlanetId: home.id,
  });
  s.planets[GUIDE_ASSAULT]!.hangar![0]!.readyAt = s.time + 1;
  expect(airRaid(s, 'pilot')).toBeUndefined();
  s.planets[GUIDE_ASSAULT]!.hangar = [];
  expect(airRaid(s, 'pilot')).toBeUndefined();
});
