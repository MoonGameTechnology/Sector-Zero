import { describe, expect, it } from 'vitest';
import { shippedGameData } from '../data/bundle';
import { pveState } from '../packages/client/src/gameData';
import { setStance } from '../packages/shared-core/src/index';
import { seedColony } from '../packages/shared-core/src/util/swarmColony';
import { swarmPincer } from './swarmPincer';

const data = shippedGameData();

function front() {
  const s = pveState(data);
  seedColony(s, data);
  setStance(s, 'p3', 'p1', 'war');
  const target = s.planets.shoal!;
  target.owner = 'p1';
  s.fleets = {};
  for (const [i, id] of ['ridge', 'drift'].entries()) {
    const p = s.planets[id]!;
    p.owner = 'p3';
    p.position = { x: target.position.x + (i ? 20 : -20), y: target.position.y };
    s.fleets[id] = {
      id, owner: 'p3', movement: null, location: id, traits: [], orbit: 'near',
      units: [{ unit: 'swarm_brood_mother', count: 1 }, { unit: 'swarm_relay_small', count: 1 },
        { unit: 'swarm_hunter', count: 2 }],
      landing: [{ unit: 'swarm_lander', count: 2 }],
    };
  }
  return s;
}

describe('coordinated assault', () => {
  it('respects reserved wings, a battle lock and peace, without changing its input', () => {
    const s = front();
    const before = JSON.stringify(s);
    const plan = () => swarmPincer(s, data, new Set());
    expect(plan().moves).toEqual(['drift', 'ridge'].map((fleetId) => ({ fleetId, to: 'shoal' })));
    expect(swarmPincer(s, data, new Set(['drift'])).held.size).toBe(0);
    expect(JSON.stringify(s)).toBe(before);
    s.fleets.ridge!.battleId = 'battle';
    expect(plan().held.size).toBe(0);
    delete s.fleets.ridge!.battleId;
    setStance(s, 'p3', 'p1', 'peace');
    expect(plan().held.size).toBe(0);
  });

  it('requires an identified target even with the two wings still linked', () => {
    const s = front();
    s.planets.shoal!.position = { x: 9000, y: 9000 };
    expect(swarmPincer(s, data, new Set()).held.size).toBe(0);
  });
});
