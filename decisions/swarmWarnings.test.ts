import { afterEach, describe, expect, it } from 'vitest';
import { pveModeId, pveState } from '../packages/client/src/gameData';
import type { Fleet } from '../packages/shared-core/src/index';
import { data } from '../prototype/src/gameData';
import { advance, setMatchMode } from '../prototype/src/protoKernel';
import { swarmWarnings } from './swarmWarnings';

function detected(fleets: Fleet[]) {
  setMatchMode(pveModeId(1));
  const state = advance(pveState(data, 1, 'weak'), 1).state;
  state.fleets = Object.fromEntries(fleets.map((f) => [f.id, f]));
  return swarmWarnings(
    state,
    'p1',
    data,
    () => true,
    () => true,
  );
}

function wing(id: string, from: string, to: string, arrivesAt: number): Fleet {
  return {
    id,
    owner: 'swarm',
    location: null,
    movement: { from, to, departedAt: 0, arrivesAt },
    units: [{ unit: 'swarm_brood_mother', count: 1 }],
    traits: [],
  };
}

afterEach(() => setMatchMode(undefined));

describe('Swarm alert priority', () => {
  it('uses the earliest arrival per destination without joining unrelated fronts', () => {
    const groups = [
      wing('a', 'nest', 'landing', 15),
      wing('b', 'nest', 'landing', 8),
      wing('c', 'deep_drift', 'cold_shoal', 10),
    ];
    expect(detected(groups)).toEqual([
      { kind: 'incoming', node: 'landing', at: 8, spines: false },
      { kind: 'incoming', node: 'cold_shoal', at: 10, spines: false },
    ]);
  });

  it('keeps the active landing deadline and visible spines in either observation order', () => {
    const landing = wing('a', 'nest', 'landing', 7);
    landing.movement = null;
    landing.location = 'landing';
    landing.assaultLanding = {
      planetId: 'landing',
      startAt: 0,
      doneAt: 19,
      troops: { swarm_lander: 1 },
    };
    const second = wing('b', 'deep_drift', 'landing', 8);
    second.units[0]!.modules = ['swarm_spine'];
    const third = wing('c', 'nest', 'landing', 5);
    const alert = [{ kind: 'landing', node: 'landing', at: 19, spines: true }];
    expect(detected([landing, second, third])).toEqual(alert);
    expect(detected([third, second, landing])).toEqual(alert);
  });
});
