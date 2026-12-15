import { describe, expect, it } from 'vitest';
import { data } from './gameData';
import { netIncome, incomeBreakdown } from './economy';
import { pveState } from '../../packages/client/src/gameData';
import {
  createKernel,
  planetTypeModule,
  taxModule,
  factionModule,
  controlModule,
  economyModule,
  type GameState,
} from '../../packages/shared-core/src/index';

const HOUR = 3_600_000;
const kernel = createKernel([
  planetTypeModule,
  taxModule,
  factionModule,
  controlModule,
  economyModule,
]);
function base() {
  const state = pveState(data);
  state.scheduled = [];
  state.players.p1!.resources = {
    credits: 10000,
    metal: 10000,
    food: 10000,
    energy: 10000,
    microelectronics: 10000,
  };
  return state;
}
function assertParity(state: GameState, hours = 1) {
  const flow = netIncome(state, 'p1');
  const breakdown = incomeBreakdown(state, 'p1');
  const out = kernel.advanceTo(state, { now: state.time + hours * HOUR, data });
  expect(out.ok).toBe(true);
  if (!out.ok) throw new Error(out.code);
  for (const res of new Set([...Object.keys(flow), ...Object.keys(breakdown)])) {
    const delta =
      (out.state.players.p1!.resources[res] ?? 0) - (state.players.p1!.resources[res] ?? 0);
    expect(delta / hours, res).toBeCloseTo(flow[res] ?? 0, 6);
    const b = breakdown[res]!;
    expect(b.net, res).toBeCloseTo(flow[res] ?? 0, 8);
    expect(b.production - b.buildingUpkeep - b.unitUpkeep, res).toBeCloseTo(b.net, 8);
  }
}

describe('income readouts match actual settlement', () => {
  it('separates tax-boosted credit revenue from maintenance', () => {
    const state = base();
    state.planets.home_a!.buildings.push(
      { type: 'tax_office', level: 1, hp: 16 },
      { type: 'power_plant', level: 2, hp: 28 },
    );
    assertParity(state);
    expect(incomeBreakdown(state, 'p1').credits!.buildingUpkeep).toBeGreaterThan(0);
  });
  it('keeps charging buildings while a battle stops production', () => {
    const state = base();
    state.battles = {
      test: {
        id: 'test',
        location: 'home_a',
        phase: 'ground',
        sides: [],
        round: 0,
      },
    };
    assertParity(state);
    expect(incomeBreakdown(state, 'p1').energy!.buildingUpkeep).toBeGreaterThan(0);
  });
  it('applies resource-specific richness to mines as well as passive output', () => {
    const state = base();
    state.planets.home_a!.planetType = 'dead_world';
    assertParity(state);
  });
  it('excludes captured Swarm organs from both output and upkeep', () => {
    const state = base();
    const before = netIncome(state, 'p1');
    state.planets.home_a!.buildings.push({ type: 'swarm_synapse', level: 1, hp: 20 });
    expect(netIncome(state, 'p1')).toEqual(before);
    assertParity(state);
  });
  it('shows the production of a paused site in the resource card', () => {
    const state = base();
    state.planets.home_a!.pausedConstruction = [
      { id: 1, playerId: 'p1', kind: 'building', building: 'power_plant', progress: 0.75, remainingHours: 1, remainingCost: { metal: 27.5, credits: 7.5 } },
    ];
    assertParity(state);
  });
});
