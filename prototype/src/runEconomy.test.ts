import { afterEach, describe, expect, it } from 'vitest';
import { data } from './gameData';
import {
  advance,
  order,
  setMatchMode,
  setMatchTravelSpeed,
  setMatchVeteranPower,
  setMatchPveBoss,
} from './protoKernel';
import { netIncome } from './economy';
import { pveState, pveModeId } from '../../packages/client/src/gameData';
import { freshSectorZeroProgress, prepareSectorZeroRun } from '../../decisions/sectorZeroProgress';
import { buildBuilding, buildUnit } from '../../decisions/actions';
import { measureRunEconomy, ECONOMY_HOUR } from '../runEconomy';
import type { RunDifficulty } from '../../decisions/runDifficulty';

afterEach(() => {
  setMatchMode(undefined);
  setMatchTravelSpeed(1);
  setMatchVeteranPower(false);
  setMatchPveBoss(false);
});

function start(mission: number, difficulty: RunDifficulty = 'weak') {
  setMatchMode(pveModeId(mission));
  return prepareSectorZeroRun(
    pveState(data, mission, difficulty),
    freshSectorZeroProgress(data, 'economy-test'),
    data,
  );
}

describe('economy of a fresh Sector Zero run, without paid supply', () => {
  for (let mission = 0; mission < 6; mission++)
    for (const difficulty of ['weak', 'strong'] as const) {
      it(`chapter ${mission + 1}, ${difficulty}: starter maintenance is sustainable through the first wave`, () => {
        const state = start(mission, difficulty);
        const flow = netIncome(state, 'p1');
        for (const res of ['credits', 'food', 'energy', 'metal'])
          expect(flow[res], res).toBeGreaterThan(0);
        const next = advance(state, 6 * ECONOMY_HOUR).state;
        expect(next.players.p1!.arrears ?? []).toEqual([]);
        for (const res of ['credits', 'food', 'energy', 'metal'])
          expect(next.players.p1!.resources[res]).toBeGreaterThan(
            state.players.p1!.resources[res] ?? 0,
          );
        const home = Object.values(state.planets).find(
          (p) => p.owner === 'p1' && p.buildings.some((b) => b.type === 'shipyard'),
        )!;
        const ship = order(state, buildUnit('p1', home.id, 'cruiser'), state.time);
        expect(ship.error).toBeUndefined(); // starter chips bridge the first replacements
        expect(ship.state.players.p1!.resources.microelectronics).toBe(12 - data.units.cruiser!.cost.microelectronics!);
        const exhausted = structuredClone(state);
        exhausted.players.p1!.resources.microelectronics = 0;
        expect(order(exhausted, buildUnit('p1', home.id, 'frigate'), state.time).error).toBe(
          'E_INSUFFICIENT',
        );
      });

      it(`chapter ${mission + 1}, ${difficulty}: infrastructure becomes self-sustaining without the shop`, () => {
        // No drivers: isolate the economy from combat/captures. Wave events and real costs still run.
        const probe = measureRunEconomy(mission, difficulty, 'industry', false);
        const late = probe.samples.find((s) => s.hour === 24)!;
        expect(late.resources.microelectronics).toBeGreaterThan(
          probe.samples[0]!.resources.microelectronics!,
        );
        for (const res of ['food', 'energy', 'credits', 'metal', 'microelectronics'])
          expect(late.net[res], res).toBeGreaterThan(0);
        expect(probe.debtHours).toEqual({});
        expect(probe.spent.metal).toBeGreaterThan(0);
        expect(probe.supplyUsed).toBe(0);
      });
    }

  it('zero food and energy recover through ordinary construction, without a premium pack', () => {
    let state = start(1);
    state.players.p1!.resources.food = 0;
    state.players.p1!.resources.energy = 0;
    state.players.p1!.arrears = ['energy', 'food'];
    const home = state.planets.landing!;
    home.garrison.push({ unit: 'militia', count: 30 });
    home.buildings.push({ type: 'fabricator', level: 1, hp: data.buildings.fabricator!.hp });
    home.buildings = home.buildings.filter(b => b.type !== 'farm' && b.type !== 'power_plant');
    for (const building of ['farm', 'power_plant']) {
      const out = order(state, buildBuilding('p1', home.id, building), state.time);
      expect(out.error).toBeUndefined();
      state = out.state;
    }
    for (let hour = 1; hour <= 6; hour++) state = advance(state, hour * ECONOMY_HOUR).state;
    expect(state.players.p1!.arrears ?? []).toEqual([]);
    expect(state.players.p1!.resources.food).toBeGreaterThan(0);
    expect(state.players.p1!.resources.energy).toBeGreaterThan(0);
    expect(state.pve?.supplies?.p1 ?? 0).toBe(0);
  });

  it('the repeatable combat probe builds real reinforcements and reaches a verdict in chapter I', () => {
    const probe = measureRunEconomy(0, 'weak', 'defense');
    expect(probe.built.heavy_infantry).toBeGreaterThan(0);
    expect(probe.result).toBe('pve-cleared');
    expect(probe.supplyUsed).toBe(0);
  });

  it.each([1, 6] as const)('chapter II cannot be cleared by idling (%i steps/hour)', (steps) => {
    const probe = measureRunEconomy(1, 'weak', 'idle', true, undefined, steps);
    expect(probe.result).toBe('pve-failed');
    expect(probe.supplyUsed).toBe(0);
  });

  it('chapter II can be won on a fresh profile by defending home and taking Dust Reach', () => {
    const probe = measureRunEconomy(1, 'weak', 'defense', true, {
      fleetId: 'p1_1', target: 'dust_reach', hour: 24,
    });
    expect(probe.sortieAccepted).toBe(true);
    expect(probe.targetHeld).toBe(true);
    expect(probe.built.heavy_infantry).toBeGreaterThan(0);
    expect(probe.result).toBe('pve-cleared');
    expect(probe.winner).toBe('p1');
    expect(probe.supplyUsed).toBe(0);
  });

  it('an industrial opening sustains ship replacements after the starter chips run out', () => {
    const probe = measureRunEconomy(1, 'weak', 'fleet', false);
    expect(probe.built.cruiser).toBeGreaterThan(4);
    expect(probe.debtHours).toEqual({});
    expect(probe.supplyUsed).toBe(0);
  });

  it('repeating a scenario produces the same resource curve and battle outcome', () => {
    expect(measureRunEconomy(0, 'weak', 'defense')).toEqual(
      measureRunEconomy(0, 'weak', 'defense'),
    );
  });
});
