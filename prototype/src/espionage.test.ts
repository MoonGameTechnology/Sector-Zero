import { describe, it, expect } from 'vitest';
import {
  newGame,
  buildBuilding,
  cancelConstruction,
  upgradeBuilding,
  order,
  spyOn,
  recallSpy,
  advance,
  botFavour,
  FAVOUR_SPY_CAUGHT_HIT,
  HOUR,
} from './game';
import { getStance, paidSpies, spyRoster, type GameState } from '../../packages/shared-core/src/index';
import { answerDefector } from '../../decisions/actions';
import { MAX_ROSTER } from '../../packages/shared-core/src/modules/espionage/defector';
import type { StepOut } from './protoKernel';

// The core espionageModule wired into the prototype kernel: `espionage.spy` sends an
// agent to a WORLD (SPY-8), burns the fee at once and rolls the seeded RNG when the
// 12h mission resolves; a recon success grants a live intel window on that world in
// `state.intel[actor]`. These tests drive it через the prototype's own order() path —
// the same path the UI buttons use.

/** A rich actor so repeated attempts never trip E_INSUFFICIENT. */
function funded(): GameState {
  const s = newGame();
  s.match.startingSpies = 3;
  s.players['p1']!.resources.credits = 100_000;
  // SPM-10: the attacking operations take microelectronics on top of credits
  s.players['p1']!.resources.microelectronics = 1000;
  return s;
}

/** A world of `owner` in the fresh prototype map. */
function worldOf(s: GameState, owner: string): string {
  return Object.values(s.planets).find((p) => p.owner === owner)!.id;
}

/** Send one recon mission and let it resolve (SPY-23: the way there, 12h of work + slack). */
function mission(s: GameState, planetId: string): StepOut {
  const move = order(s, spyOn('p1', planetId, 'relocate', 1), s.time);
  expect(move.error).toBeUndefined();
  const landed = advance(move.state, move.state.spies!.p1![0]!.arrivesAt!).state;
  const sent = order(landed, spyOn('p1', planetId, 'recon', 1), landed.time);
  expect(sent.error).toBeUndefined();
  const newest = sent.state.spies!['p1']!.reduce((a, b) =>
    (b.mission ?? 0) > (a.mission ?? 0) ? b : a,
  );
  const arrives = newest.state === 'travel' ? newest.arrivesAt! : sent.state.time;
  const done = advance(sent.state, arrives + 13 * HOUR);
  return { state: done.state, events: [...sent.events, ...done.events] };
}

describe('espionage in the prototype kernel (SPY-8 playable)', () => {
  it('starts every new seat empty and refuses an order from an unowned agent', () => {
    const state = newGame();
    for (const playerId of Object.keys(state.players)) {
      expect(spyRoster(state, playerId)).toEqual([]);
      expect(paidSpies(state, playerId)).toEqual([]);
    }
    const result = order(state, spyOn('p1', worldOf(state, 'p2'), 'relocate', 1), state.time);
    expect(result.error).toBe('E_NO_AGENT');
    expect(spyRoster(result.state, 'p1')).toEqual([]);
  });

  it('grants one usable regular agent only when the first bureau finishes', () => {
    const state = newGame();
    const home = state.capital!.p1!;
    state.players.p1!.resources.credits = 25_000; // Cover the bureau, the subsequent mission and rebuilding.
    const build = buildBuilding('p1', home, 'counterintel');
    const start = order(state, build, state.time);
    expect(start.error).toBeUndefined();
    const job = start.state.scheduled.find((event) => event.type === 'construction.complete')!;
    const cancelled = order(start.state, cancelConstruction('p1', home, job.seq), start.state.time);
    expect(cancelled.error).toBeUndefined();
    expect(spyRoster(advance(cancelled.state, job.at).state, 'p1')).toEqual([]);
    expect(spyRoster(advance(start.state, job.at - 1).state, 'p1')).toEqual([]);

    const done = advance(start.state, job.at);
    const regular = [{ id: 1, gen: 1, state: 'rest', location: home }];
    expect(spyRoster(done.state, 'p1')).toEqual(regular);
    expect(paidSpies(done.state, 'p1')).toEqual(regular);
    expect(spyRoster(done.state, 'p2')).toEqual([]);
    expect(done.events.filter((event) => event.type === 'espionage.recruited')).toEqual([
      { type: 'espionage.recruited', payload: { owner: 'p1', spyId: 1 } },
    ]);
    const dispatch = order(done.state, spyOn('p1', worldOf(state, 'p2'), 'relocate', 1), job.at);
    expect(dispatch.error).toBeUndefined();

    const upgrade = order(done.state, upgradeBuilding('p1', home, 'counterintel'), job.at);
    expect(upgrade.error).toBeUndefined();
    const upgraded = advance(upgrade.state, upgrade.state.scheduled.find((e) => e.type === 'construction.complete')!.at);
    expect(spyRoster(upgraded.state, 'p1')).toEqual(regular);
    expect(upgraded.events.some((e) => e.type === 'espionage.recruited')).toBe(false);

    // Rebuild after destruction while the first agent is on a mission.
    const rebuilding = structuredClone(dispatch.state);
    rebuilding.planets[home]!.buildings = rebuilding.planets[home]!.buildings.filter((b) => b.type !== 'counterintel');
    rebuilding.players.p1!.resources.credits = 1000;
    const second = order(rebuilding, build, rebuilding.time);
    expect(second.error).toBeUndefined();
    const rebuilt = advance(second.state, second.state.scheduled.find((e) => e.type === 'construction.complete')!.at);
    expect(spyRoster(rebuilt.state, 'p1')).toHaveLength(1);
    expect(rebuilt.events.some((e) => e.type === 'espionage.recruited')).toBe(false);
  });

  it('keeps room for the bureau agent when a captured bureau has already turned enemy spies', () => {
    const state = newGame();
    const home = state.capital!.p1!;
    const defectors = Array.from({ length: MAX_ROSTER - 1 }, (_, i) => ({
      id: i + 1, gen: 1, state: 'rest' as const, location: home, defector: 'p2',
    }));
    state.spies = { p1: defectors };
    state.spyOffers = { p1: [{ id: 1, from: 'p2', planetId: home, kind: 'wait', at: 0, until: 24 * HOUR }] };
    expect(order(state, answerDefector('p1', 1, true), state.time).error).toBe('E_BAD_TARGET');
    const start = order(state, buildBuilding('p1', home, 'counterintel'), state.time);
    expect(start.error).toBeUndefined();
    const job = start.state.scheduled.find((event) => event.type === 'construction.complete')!;
    const done = advance(start.state, job.at);
    expect(spyRoster(done.state, 'p1')).toEqual([
      ...defectors, { id: MAX_ROSTER, gen: 1, state: 'rest', location: home },
    ]);
  });

  it('a recon mission on an enemy world grants a live window on it and burns the fee', () => {
    const before = funded();
    const target = worldOf(before, 'p2');
    let st = before;
    for (let i = 0; i < 12; i++) {
      // SPY-6: retries need a free agent each
      const out = mission(st, target);
      st = { ...out.state, spies: undefined };
      // Every attempt is a real dispatch (fee burned, agent away), not a refusal.
      expect(out.events.some((e) => e.type === 'espionage.sent')).toBe(true);
      if (st.intel?.['p1']?.some((g) => g.target === target)) return;
    }
    throw new Error('no success in 12 seeded missions — chance pipeline broken?');
  });

  it('spying on your own world is rejected', () => {
    const st = funded();
    expect(order(st, spyOn('p1', worldOf(st, 'p1'), 'recon'), st.time).error).toBe('E_BAD_TARGET');
  });

  it('SPY-13: the recon agent stays on post, and its recall closes the intel', () => {
    let st = funded();
    const target = worldOf(st, 'p2');
    for (let i = 0; i < 12; i++) {
      const out = mission(st, target).state;
      if (out.intel?.['p1']?.length) {
        st = out;
        break;
      }
      st = { ...out, spies: undefined };
    }
    expect(st.intel?.['p1']?.[0]).toMatchObject({ target, layer: 1 });
    const recalled = order(st, recallSpy('p1', target, 'recon'), st.time);
    expect(recalled.error).toBeUndefined();
    expect(recalled.state.intel?.['p1'] ?? []).toHaveLength(0);
  });

  it('SPY-2: a bot that catches your spy red-handed sours its favour toward you', () => {
    // Keep spying until a mission is DETECTED with the spy identified (failed
    // attempt, base 0.4 × detect 0.5 → a couple dozen seeded tries always land one).
    let st = funded();
    const target = worldOf(st, 'p2');
    for (let i = 0; i < 40; i++) {
      const before = botFavour(st, 'p2', 'p1');
      const out = mission(st, target);
      // SPY-6: the network holds 3 agents — send them home so the retries never trip
      // E_NO_AGENT (this test is about favour, not about the network).
      st = { ...out.state, spies: undefined };
      const caught = out.events.find(
        (e) => e.type === 'espionage.detected' && (e.payload as { spy?: string }).spy === 'p1',
      );
      if (caught) {
        expect((caught.payload as { owner: string }).owner).toBe('p2'); // addressed to the victim
        // Favour heals a little over the 12h mission, so the hit shows as a drop below
        // where it started — the drop is at least most of the spy hit.
        expect(botFavour(st, 'p2', 'p1')).toBeLessThan(before - FAVOUR_SPY_CAUGHT_HIT / 2);
        // SPY-22: the exposure declares no war (owner's resolution 2026-11-04).
        expect(getStance(st, 'p1', 'p2')).toBe('peace');
        return;
      }
    }
    throw new Error('no red-handed detection in 40 seeded missions');
  });

  it('SPY-6: three agents away → the fourth mission is refused with E_NO_AGENT', () => {
    let st = funded();
    const target = worldOf(st, 'p2');
    // SPY-24: deeds go only to a world the player knows — as if reconnoitred before.
    st = { ...st, scouted: { p1: { [target]: { owner: 'p2', at: st.time } } } };
    // SPY-13: one recon agent per world — the network goes on three different operations.
    for (const id of [1, 2, 3]) st = order(st, spyOn('p1', target, 'relocate', id), st.time).state;
    st = advance(st, st.spies!.p1![0]!.arrivesAt!).state;
    for (const op of ['recon', 'sabotage', 'theft'] as const) {
      const out = order(st, spyOn('p1', target, op), st.time);
      expect(out.error).toBeUndefined();
      st = out.state;
    }
    expect(st.spies?.['p1']?.filter((x) => x.state !== 'rest')).toHaveLength(3);
    expect(order(st, spyOn('p1', target, 'research'), st.time).error).toBe('E_NO_AGENT');
    expect(order(st, spyOn('p1', worldOf(st, 'p1'), 'counter'), st.time).error).toBe('E_NO_AGENT');
  });
});
