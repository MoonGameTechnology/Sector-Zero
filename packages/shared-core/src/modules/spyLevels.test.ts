import { applyWithStationedAgent } from '../testkit/spies';
import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { espionageModule, MISSION_HOURS, SPY_OP_COST, SPY_OP_MICRO } from './espionage';
import { diplomacyModule } from './diplomacy';
import { spyLevelsModule } from './spyLevels';
import { seedRng } from '../rng/rng';
import { createInitialState, type GameState, type Planet, type Player } from '../state/gameState';
import { setStance } from '../state/diplomacy';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, Context, DomainEvent } from '../action/types';
import type { GameModule } from '../kernel/module';
import { instantSpies, spyMap } from '../testkit/spies';

// Spy experience by line and ranks (SPM-2, owner's resolution 2026-11-20).

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['credits'],
  units: {},
  factions: {},
  buildings: {},
  events: {},
});
const HOUR = 3_600_000;
const END = MISSION_HOURS * HOUR;
const ctx = (now = 0): Context => ({ now, data });

/** Pins a pipeline to `value` — placed AFTER `spy-levels`, so it overrides the level bonus. */
const pin = (hook: string, value: number): GameModule => ({
  id: `pin:${hook}:${value}`,
  version: '1.0.0',
  setup(api) {
    api.hook<number>(hook, () => value);
  },
});
/** Records what a pipeline hands on, after `spy-levels` bent it. */
function probe(hook: string) {
  const seen: number[] = [];
  const mod: GameModule = {
    id: `probe:${hook}`,
    version: '1.0.0',
    setup(api) {
      api.hook<number>(hook, (v) => (seen.push(v), v));
    },
  };
  return { seen, mod };
}

function player(id: string): Player {
  return { id, name: id, faction: '', status: 'active', resources: { credits: 50_000, microelectronics: 1000 } };
}
function planet(id: string, owner: string | null, x = 0): Planet {
  return {
    id,
    owner,
    position: { x, y: 0 },
    resources: {},
    buildings: [],
    garrison: [],
    traits: [],
  };
}
function baseState(): GameState {
  const s = createInitialState({ seed: 'levels', version: { data: '0.1.0', manifest: '1' } });
  return spyMap({
    ...s,
    players: { p1: player('p1'), p2: player('p2'), p3: player('p3') },
    planets: { A: planet('A', 'p1'), B: planet('B', 'p2', 10_000), C: planet('C', 'p3', 20_000) },
  });
}
let seq = 0;
const spy = (playerId: string, planetId: string, op: string): Action => ({
  id: `s:${++seq}`,
  type: 'espionage.spy',
  playerId,
  payload: { planetId, op },
  issuedAt: 0,
});
const ofType = (events: DomainEvent[], type: string) => events.filter((e) => e.type === type);

function kernel(extra: GameModule[] = []) {
  return createKernel([diplomacyModule, espionageModule, spyLevelsModule, instantSpies, ...extra]);
}
function play(
  k: ReturnType<typeof kernel>,
  s: GameState,
  actions: Action[],
  at: number,
  to: number,
) {
  let st = s;
  const events: DomainEvent[] = [];
  for (const a of actions) {
    const r = applyWithStationedAgent(k, st, a, ctx(at));
    if (!r.ok) throw new Error(`${a.type}: ${r.code}`);
    st = r.state;
    events.push(...r.events);
  }
  const done = k.advanceTo(st, ctx(to));
  if (!done.ok) throw new Error(done.code);
  return { state: done.state, events: [...events, ...done.events] };
}
const linesOf = (s: GameState, owner: string, id = 1) =>
  s.spies?.[owner]?.find((x) => x.id === id)?.lines;

describe('spy experience — deeds', () => {
  it('a successful deed is worth 1 point of its line and rank 1 there', () => {
    const lineOf = { theft: 'theft', research: 'theft', sabotage: 'sabotage', disrupt: 'sabotage', delay: 'sabotage' } as const;
    for (const op of ['theft', 'sabotage', 'disrupt', 'delay', 'research'] as const) {
      const k = kernel([pin('espionage.chance', 1), pin('espionage.detect', 0)]);
      const { state, events } = play(k, baseState(), [spy('p1', 'B', op)], 0, END);
      expect(linesOf(state, 'p1')).toEqual({ [lineOf[op]]: 1 });
      expect(ofType(events, 'espionage.rankUp').map((e) => e.payload)).toEqual([
        { owner: 'p1', spyId: 1, line: lineOf[op], rank: 1 },
      ]);
    }
  });

  it('a failure the spy walks away from is worth 1.5; a spy killed on its deed takes nothing home', () => {
    // The core never lets the odds fall below 5%: look at the seeds whose roll failed.
    let failures = 0;
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const k = kernel([pin('espionage.chance', 0), pin('espionage.detect', 0)]);
      const failed = play(
        k,
        { ...baseState(), rng: seedRng(seed) },
        [spy('p1', 'B', 'theft')],
        0,
        END,
      );
      if (ofType(failed.events, 'espionage.failed').length === 0) continue;
      failures++;
      expect(linesOf(failed.state, 'p1')).toEqual({ theft: 1.5 });
    }
    expect(failures).toBeGreaterThan(0);
    const killed = play(
      kernel([pin('espionage.chance', 1), pin('espionage.detect', 1), pin('espionage.kill', 1)]),
      baseState(),
      [spy('p1', 'B', 'theft')],
      0,
      END,
    );
    expect(linesOf(killed.state, 'p1')).toBeUndefined();
  });

  it('successes and survived failures accumulate in the same skill', () => {
    const k = kernel([pin('espionage.chance', 0), pin('espionage.detect', 0)]);
    let s = baseState();
    let failed = 0;
    let done = 0;
    for (let i = 0; i < 10; i++) {
      const r = play(k, s, [spy('p1', 'B', 'sabotage')], i * END, (i + 1) * END);
      failed += ofType(r.events, 'espionage.failed').length;
      done += ofType(r.events, 'espionage.succeeded').length;
      s = r.state;
    }
    expect(failed + done).toBe(10);
    expect(linesOf(s, 'p1')).toEqual({ sabotage: failed * 1.5 + done });
  });

  it('an undetected rookie can retry from the same world with the newly earned rank', () => {
    const chances = probe('espionage.chance');
    const k = kernel([chances.mod]);
    // First attempt fails unnoticed. The retry rolls 0.6268, between rookie and rank-one odds.
    const s = { ...baseState(), rng: seedRng('retry-186') };
    const order = (op: string) => ({
      ...spy('p1', 'B', op), payload: { planetId: 'B', op, spyId: 1 },
    });
    const apply = (state: GameState, op: string, now: number) => {
      const placed = k.applyAction(state, order(op), ctx(now));
      if (!placed.ok) throw new Error(placed.code);
      return placed.state;
    };
    const advance = (state: GameState, now: number) => {
      const done = k.advanceTo(state, ctx(now));
      if (!done.ok) throw new Error(done.code);
      return done;
    };
    const onSite = apply(s, 'relocate', 0);
    const failed = advance(apply(onSite, 'sabotage', 0), END);
    expect(ofType(failed.events, 'espionage.rankUp')[0]?.payload).toMatchObject({ spyId: 1, line: 'sabotage', rank: 1 });
    expect(failed.state.spies!.p1![0]).toMatchObject({ state: 'wait', location: 'B', lines: { sabotage: 1.5 } });
    const retry = apply(failed.state, 'sabotage', END);
    expect(retry.players.p1!.resources.credits).toBeLessThan(failed.state.players.p1!.resources.credits!);
    const finish = retry.spies!.p1![0]!.arrivesAt!;
    expect(finish - END).toBeCloseTo(END * 0.96);
    const retried = advance(retry, finish);
    expect(ofType(retried.events, 'espionage.succeeded')).toHaveLength(1);
    expect(linesOf(retried.state, 'p1')).toEqual({ sabotage: 2.5 });
    expect(chances.seen).toHaveLength(2);
    expect(chances.seen[1]! - chances.seen[0]!).toBeCloseTo(0.03);
  });

  it('a save before SPM-2: the old pool moves into the line at the first award', () => {
    const k = kernel([pin('espionage.chance', 1), pin('espionage.detect', 0)]);
    const s = play(k, baseState(), [spy('p1', 'B', 'theft')], 0, END).state;
    delete s.spies!.p1![0]!.lines;
    s.spies!.p1![0]!.xp = 2;
    const after = play(k, s, [spy('p1', 'B', 'sabotage')], END, 2 * END).state;
    expect(after.spies!.p1![0]!.xp).toBeUndefined();
    expect(linesOf(after, 'p1')).toEqual({ recon: 2, sabotage: 1 });
  });
});

describe('spy experience — recon', () => {
  it('0.25 of Разведка for every full day on post; an unfinished day earns nothing', () => {
    const k = kernel([pin('espionage.chance', 1), pin('espionage.detect', 0)]);
    const posted = play(k, baseState(), [spy('p1', 'B', 'recon')], 0, END + 24 * HOUR - 1);
    expect(linesOf(posted.state, 'p1')).toBeUndefined();
    const day = k.advanceTo(posted.state, ctx(END + 24 * HOUR));
    if (!day.ok) throw new Error(day.code);
    expect(linesOf(day.state, 'p1')).toEqual({ recon: 0.25 });
    const three = k.advanceTo(day.state, ctx(END + 72 * HOUR));
    if (!three.ok) throw new Error(three.code);
    expect(linesOf(three.state, 'p1')).toEqual({ recon: 0.75 });
  });

  it('a spy caught before the day is out keeps what it earned and gets no more', () => {
    const k = kernel([pin('espionage.chance', 1), pin('espionage.detect', 0)]);
    const day = play(k, baseState(), [spy('p1', 'B', 'recon')], 0, END + 30 * HOUR);
    expect(linesOf(day.state, 'p1')).toEqual({ recon: 0.25 });
    // From now on every check exposes it (but leaves it alive): the next deepen.
    const caught = createKernel([
      diplomacyModule,
      espionageModule,
      spyLevelsModule,
      instantSpies,
      pin('espionage.detect', 1),
      pin('espionage.kill', 0),
    ]);
    const after = caught.advanceTo(day.state, ctx(END + 96 * HOUR));
    if (!after.ok) throw new Error(after.code);
    expect(linesOf(after.state, 'p1')).toEqual({ recon: 0.25 });
  });
});

describe('spy experience — Контрразведка', () => {
  /** p2's and its ally p3's guards stand on B (p2's guard with `veteran` points of Контрразведка); p1 steals there. */
  function guarded(veteran: number) {
    const s = baseState();
    setStance(s, 'p2', 'p3', 'alliance');
    const k = kernel();
    const posted = play(k, s, [spy('p2', 'B', 'counter'), spy('p3', 'B', 'counter')], 0, END);
    const st = posted.state;
    st.spies!.p2![0]!.lines = { counter: veteran, recon: 9 };
    return st;
  }
  const raid = (mods: GameModule[], s: GameState) =>
    play(
      kernel([pin('espionage.chance', 1), pin('espionage.detect', 1), ...mods]),
      s,
      [spy('p1', 'B', 'theft')],
      END,
      2 * END,
    );

  it('only the strongest posted counter rank raises mortality after detection', () => {
    const chances: number[] = [];
    for (const xp of [0, 15]) {
      const kill = probe('espionage.kill');
      raid([kill.mod], guarded(xp));
      chances.push(kill.seen[0]!);
    }
    expect(chances[1]! - chances[0]!).toBeCloseTo(0.10); // five ranks, two points each
  });

  it('a kill (1 point) is split: the veteran 0.75, the recruit 0.25 — allies count too', () => {
    const { state } = raid([pin('espionage.kill', 1)], guarded(5));
    expect(linesOf(state, 'p2')).toEqual({ counter: 5.75, recon: 9 });
    expect(linesOf(state, 'p3')).toEqual({ counter: 0.25 });
  });

  it('a catch (0.5) goes all to the veteran', () => {
    const { state } = raid([pin('espionage.kill', 0)], guarded(5));
    expect(linesOf(state, 'p2')).toEqual({ counter: 5.5, recon: 9 });
    expect(linesOf(state, 'p3')).toBeUndefined();
  });

  it('a turn is worth 1.25: 1 and 0.25', () => {
    const { state } = raid([pin('espionage.kill', 1), pin('espionage.turn', 1)], guarded(5));
    expect(linesOf(state, 'p2')).toEqual({ counter: 6, recon: 9 });
    expect(linesOf(state, 'p3')).toEqual({ counter: 0.25 });
  });

  it('a catch with no guard on the world gives nobody experience', () => {
    const { state, events } = raid([pin('espionage.kill', 1)], baseState());
    expect(ofType(events, 'espionage.xp')).toEqual([]);
    expect(state.spies?.p2).toBeUndefined();
  });
});

describe('rank steps on the deed of its line', () => {
  /** p1's spy 1, at home, with these `lines`. */
  function seasoned(lines: Record<string, number>): GameState {
    const k = kernel([pin('espionage.chance', 1), pin('espionage.detect', 0)]);
    const s = play(k, baseState(), [spy('p1', 'B', 'theft')], 0, END).state; // spy 1 exists, home
    s.spies!.p1![0]!.lines = lines;
    return s;
  }

  it('each rank adds 3% to success and takes 3% off detection — only on its own line', () => {
    const chance = probe('espionage.chance');
    const detect = probe('espionage.detect');
    const mods = [chance.mod, detect.mod, pin('espionage.chance', 1)];
    play(kernel(mods), seasoned({ theft: 15, sabotage: 15 }), [spy('p1', 'B', 'theft')], END, 2 * END);
    play(kernel(mods), seasoned({ sabotage: 15 }), [spy('p1', 'B', 'theft')], END, 2 * END);
    expect(chance.seen[0]! - chance.seen[1]!).toBeCloseTo(0.15);
    expect(detect.seen[1]! - detect.seen[0]!).toBeCloseTo(0.15);
  });

  it('each rank takes 4% off the time of the deed and adds 15% to its price', () => {
    const hours = probe('espionage.hours');
    const k = kernel([hours.mod, pin('espionage.chance', 1), pin('espionage.detect', 0)]);
    const before = seasoned({ sabotage: 15 });
    const purse = { ...before.players.p1!.resources };
    const r = applyWithStationedAgent(k, before, spy('p1', 'B', 'sabotage'), ctx(END));
    if (!r.ok) throw new Error(r.code);
    expect(hours.seen[0]).toBeCloseTo(MISSION_HOURS * 0.8);
    expect(r.state.spies!.p1![0]!.arrivesAt).toBe(END + MISSION_HOURS * 0.8 * HOUR);
    const left = r.state.players.p1!.resources;
    expect(purse.credits! - left.credits!).toBe(Math.round(SPY_OP_COST.sabotage * 1.75));
    expect(purse.microelectronics! - left.microelectronics!).toBe(Math.round(SPY_OP_MICRO.sabotage! * 1.75));
  });

  it('a guard of Контрразведка raises the odds a hostile spy is detected by 0.02 a rank', () => {
    function odds(counter: number) {
      const s = baseState();
      const posted = play(kernel(), s, [spy('p2', 'B', 'counter')], 0, END).state;
      if (counter > 0) posted.spies!.p2![0]!.lines = { counter };
      const detect = probe('espionage.detect');
      play(kernel([detect.mod, pin('espionage.chance', 1)]), posted, [spy('p1', 'B', 'theft')], END, 2 * END);
      return detect.seen[0]!;
    }
    expect(odds(15) - odds(0)).toBeCloseTo(0.1);
  });

  it('a move costs its plain fee whatever the ranks', () => {
    const before = seasoned({ recon: 15, theft: 15 });
    const purse = before.players.p1!.resources.credits!;
    const r = kernel().applyAction(before, spy('p1', 'B', 'relocate'), ctx(END));
    if (!r.ok) throw new Error(r.code);
    expect(purse - r.state.players.p1!.resources.credits!).toBe(SPY_OP_COST.relocate);
  });
});
