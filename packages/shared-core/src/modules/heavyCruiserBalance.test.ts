import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadGameData } from '../data/loadGameData';
import { createKernel } from '../kernel/kernel';
import { setStance } from '../state/diplomacy';
import { createInitialState } from '../state/gameState';
import { combatModule } from './combat';
import { fleetOpsModule } from './fleetOps';

const data = loadGameData(name =>
  JSON.parse(readFileSync(new URL('../../../../data/' + name, import.meta.url), 'utf8')),
);
const kernel = createKernel([fleetOpsModule, combatModule]);

it.each([
  ['heavy', 'pair'],
  ['pair', 'heavy'],
])('equal-cost cruisers, both sides order attack: %s can win by engaging first', (initiator, defender) => {
  const state = createInitialState({
    seed: 'cruiser-initiative', version: { data: data.version, manifest: '1' },
  });
  state.planets.orbit = {
    id: 'orbit', owner: null, position: { x: 0, y: 0 }, resources: {}, traits: [], buildings: [], garrison: [],
  };
  for (const [id, unit, count] of [['heavy', 'heavy_cruiser', 1], ['pair', 'cruiser', 2]] as const) {
    state.players[id] = { id, name: id, faction: '', resources: {}, status: 'active' };
    state.fleets[id] = {
      id, owner: id, location: 'orbit', orbit: 'near', movement: null, traits: [], units: [{ unit, count }],
    };
  }
  setStance(state, 'heavy', 'pair', 'war');
  const context = { data, now: 0 };
  const engage = kernel.applyAction(state, {
    type: 'fleet.engage', playerId: initiator, id: 'engage', issuedAt: 0,
    payload: { fleetId: initiator, targetId: defender },
  }, context);
  if (!engage.ok) throw Error(engage.code);
  const counter = kernel.applyAction(engage.state, {
    type: 'battle.attack', playerId: defender, id: 'counter', issuedAt: 0,
    payload: { battleId: engage.state.fleets[initiator]!.battleId },
  }, context);
  if (!counter.ok) throw Error(counter.code);
  const result = kernel.advanceTo(counter.state, { data, now: 24 * 3_600_000 });
  if (!result.ok) throw Error(result.code);
  expect(result.failures).toEqual([]);
  expect(result.state.fleets[initiator]?.units[0]?.count).toBeGreaterThan(0);
  expect(result.state.fleets[defender]).toBeUndefined();
});
