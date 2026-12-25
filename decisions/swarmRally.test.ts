import { describe, it, expect } from 'vitest';
import { shippedGameData } from '../data/bundle';
import { pveState, pveModeId } from '../packages/client/src/gameData';
import { setStance, type Fleet } from '../packages/shared-core/src/index';
import { seedColony } from '../packages/shared-core/src/util/swarmColony';
import { swarmRally } from './swarmRally';

const data = shippedGameData();
function front() {
  const s = pveState(data);
  seedColony(s, data);
  s.sight = data.modes[pveModeId()!]!.sight!;
  setStance(s, 'p3', 'p1', 'war');
  const group = (id: string, location: string, unit: string): Fleet => ({
    id,
    location,
    owner: 'p3',
    movement: null,
    traits: [],
    orbit: 'near',
    units: [{ unit, count: 1 }],
    ...(unit === 'swarm_brood_mother' ? { landing: [{ unit: 'swarm_lander', count: 1 }] } : {}),
  });
  // Unmodified map coordinates. Small relays have range 100, these
  // approaches are 331 apart. The scout supplies sight, not connectivity.
  s.planets.drift!.owner = s.planets.pirate_den!.owner = 'p3';
  const left = group('left', 'drift', 'swarm_brood_mother');
  const right = group('right', 'pirate_den', 'swarm_brood_mother');
  for (const f of [left, right]) f.units.push({ unit: 'swarm_relay_small', count: 1 });
  s.fleets = { left, right, scout: group('scout', 'home_a', 'swarm_hunter') };
  const post = group('post', 'drift', 'swarm_relay');
  return { s, post };
}

describe('campaign rally on original chapter I lanes', () => {
  it('requires both contact and an actual command link', () => {
    const { s, post } = front();
    const plan = () => swarmRally(s, data, new Set(), []);
    expect(plan().moves).toEqual([]);
    s.fleets.post = post;
    expect(plan().moves).toEqual(['left', 'right'].map((fleetId) => ({ fleetId, to: 'home_a' })));
    delete s.fleets.scout;
    expect(plan().moves).toEqual([]);
  });

  it('releases the other wing on timeout, a priority call, a destroyed relay or lost sight', () => {
    const { s, post } = front();
    s.fleets.post = post;
    s.swarmColony!.operation = {
      target: 'home_a',
      left: 'left',
      right: 'right',
      a: 'drift',
      b: 'pirate_den',
      scout: 'scout',
      relay: 'post',
      post: 'drift',
      until: s.time + 100,
    };
    const plan = (reserved = new Set<string>()) => swarmRally(s, data, reserved, ['post']);
    expect(plan().strike).toBe(true);
    expect(plan(new Set(['left'])).change).toBeNull();
    delete s.fleets.post;
    expect(plan().change).toBeNull();
    s.fleets.post = post;
    s.time += 100;
    expect(plan()).toMatchObject({ change: null, moves: [] });
    expect(plan().held.size).toBe(0);
  });
});
