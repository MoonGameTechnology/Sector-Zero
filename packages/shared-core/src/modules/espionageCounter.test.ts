import { applyWithStationedAgent } from '../testkit/spies';
import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { espionageModule, MISSION_HOURS } from './espionage';
import { diplomacyModule } from './diplomacy';
import {
  createInitialState,
  type GameState,
  type Planet,
  type Player,
  type Spy,
} from '../state/gameState';
import { getStance, setStance } from '../state/diplomacy';
import { coalitionOf } from '../state/coalition';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, Context, DomainEvent } from '../action/types';
import type { GameModule } from '../kernel/module';
import { instantSpies, scoutedAll, spyMap } from '../testkit/spies';

// SPY-11: the counter-intelligence agent and war on exposure.

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['credits'],
  units: { cruiser: { faction: 'x', stats: { attack: 4, defense: 4, speed: 6, hp: 20 } } },
  factions: {},
  buildings: {},
  events: {},
});
const HOUR = 3_600_000;
const END = MISSION_HOURS * HOUR;
const ctx = (now = 0): Context => ({ now, data });

const pin = (id: string, hook: string, value: number): GameModule => ({
  id,
  version: '1.0.0',
  setup(api) {
    api.hook<number>(hook, () => value);
  },
});
/** Records the base detect / kill odds the pipelines receive. */
function probe() {
  const seen = { detect: [] as number[], kill: [] as number[] };
  const mod: GameModule = {
    id: 'probe',
    version: '1.0.0',
    setup(api) {
      api.hook<number>('espionage.detect', (base) => (seen.detect.push(base), base));
      api.hook<number>('espionage.kill', (base) => (seen.kill.push(base), base));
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
  const s = createInitialState({ seed: 'counter', version: { data: '0.1.0', manifest: '1' } });
  const out: GameState = {
    ...s,
    players: { p1: player('p1'), p2: player('p2'), p3: player('p3') },
    planets: { A: planet('A', 'p1'), B: planet('B', 'p2', 10_000), N: planet('N', null, 20_000) },
  };
  return spyMap(out);
}
let seq = 0;
/** A spy of the network posted as a guard on `planetId`. */
const guard = (planetId: string): Spy => ({
  id: 1,
  gen: 1,
  state: 'work',
  location: planetId,
  op: 'counter',
  mission: 1,
  posted: true,
});
function spy(playerId: string, planetId: string, op: string): Action {
  return {
    id: `s:${++seq}`,
    type: 'espionage.spy',
    playerId,
    payload: { planetId, op },
    issuedAt: 0,
  };
}
function recall(playerId: string, planetId: string): Action {
  return {
    id: `r:${++seq}`,
    type: 'espionage.recall',
    playerId,
    payload: { planetId },
    issuedAt: 0,
  };
}
const ofType = (events: DomainEvent[], type: string) => events.filter((e) => e.type === type);

function kernel(extra: GameModule[] = []) {
  return createKernel([diplomacyModule, espionageModule, instantSpies, ...extra]);
}
/** Apply `actions` at `at`, then run the clock to `to`. */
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

describe('SPY-11 — posting a counter-intelligence agent', () => {
  it('guards your own world: posted after 12h and stays until recalled', () => {
    const k = kernel();
    const { state, events } = play(
      k,
      baseState(),
      [spy('p1', 'A', 'counter')],
      0,
      END + 5 * 24 * HOUR,
    );
    expect(ofType(events, 'espionage.posted').map((e) => e.payload)).toEqual([
      { owner: 'p1', spyId: 1, planetId: 'A' },
    ]);
    expect(state.spies?.p1?.[0]).toEqual({ ...guard('A'), departedAt: 0, postedAt: END });
    const back = k.applyAction(state, recall('p1', 'A'), ctx(END + 5 * 24 * HOUR));
    if (!back.ok) throw new Error(back.code);
    expect(back.state.spies?.p1?.[0]).toMatchObject({ state: 'rest', location: 'A' }); // A is the capital
  });

  it('an unowned world cannot be guarded; one guard per world', () => {
    const k = kernel();
    expect(
      (applyWithStationedAgent(k, baseState(), spy('p1', 'N', 'counter'), ctx(0)) as { code?: string }).code,
    ).toBe('E_BAD_TARGET');
    const once = applyWithStationedAgent(k, baseState(), spy('p1', 'A', 'counter'), ctx(0));
    if (!once.ok) throw new Error(once.code);
    expect(
      (applyWithStationedAgent(k, once.state, spy('p1', 'A', 'counter'), ctx(0)) as { code?: string }).code,
    ).toBe('E_BAD_TARGET');
  });

  it('recalled on the way, it never takes the post', () => {
    const k = kernel();
    const { state, events } = play(
      k,
      baseState(),
      [spy('p1', 'A', 'counter'), recall('p1', 'A')],
      0,
      END,
    );
    expect(ofType(events, 'espionage.posted')).toEqual([]);
    expect(state.spies?.p1?.[0]).toMatchObject({ state: 'rest', location: 'A' });
  });

  it('recall with nothing to recall is refused', () => {
    const r = kernel().applyAction(baseState(), recall('p1', 'A'), ctx(0));
    expect(r.ok ? null : r.code).toBe('E_BAD_TARGET');
  });
});

describe('SPY-11 — the guard against aggressive missions', () => {
  const posted = (s: GameState, owner: string, planetId: string): GameState => ({
    ...s,
    spies: { [owner]: [guard(planetId)] },
  });
  const never = [pin('d0', 'espionage.chance', 0)];

  it('adds +0.2 detect / +0.15 kill against a foreign spy', () => {
    const { seen, mod } = probe();
    play(
      kernel([...never, mod]),
      posted(baseState(), 'p2', 'B'),
      [spy('p1', 'B', 'recon')],
      0,
      END,
    );
    expect(seen.detect[0]).toBeCloseTo(0.5 + 0.2);
    expect(seen.kill[0]).toBeCloseTo(0.1 + 0.15);
  });

  it('a third party guarding the world counts too — but not against its own ally', () => {
    const third = posted(baseState(), 'p3', 'B');
    const a = probe();
    play(kernel([...never, a.mod]), third, [spy('p1', 'B', 'recon')], 0, END);
    expect(a.seen.detect[0]).toBeCloseTo(0.7);
    const allied = posted(baseState(), 'p3', 'B');
    setStance(allied, 'p1', 'p3', 'alliance');
    const b = probe();
    play(kernel([...never, b.mod]), allied, [spy('p1', 'B', 'recon')], 0, END);
    expect(b.seen.detect[0]).toBeCloseTo(0.5);
  });
});

describe('exposure declares no war (owner 2026-11-04, was SPY-11)', () => {
  const caught = [
    pin('miss', 'espionage.chance', 0),
    pin('seen', 'espionage.detect', 1),
    pin('live', 'espionage.kill', 0),
  ];

  it('a detected spy keeps the stance — an alliance holds, the exposure is still news', () => {
    const s = baseState();
    setStance(s, 'p1', 'p2', 'alliance');
    const { state, events } = play(kernel(caught), s, [spy('p1', 'B', 'sabotage')], 0, END);
    expect(getStance(state, 'p1', 'p2')).toBe('alliance');
    expect(ofType(events, 'diplomacy.changed')).toEqual([]);
    expect(ofType(events, 'espionage.exposed')).toHaveLength(1);
  });

  it('a recon agent caught on arrival keeps the stance too', () => {
    const s = baseState();
    setStance(s, 'p1', 'p2', 'pact');
    const posted = [
      pin('hit', 'espionage.chance', 1),
      pin('seen', 'espionage.detect', 1),
      pin('live', 'espionage.kill', 0),
    ];
    const { state, events } = play(kernel(posted), s, [spy('p1', 'B', 'recon')], 0, END);
    expect(getStance(state, 'p1', 'p2')).toBe('pact');
    expect(ofType(events, 'espionage.exposed')).toHaveLength(1);
  });

  it('an unnoticed spy changes nothing', () => {
    const s = baseState();
    setStance(s, 'p1', 'p2', 'pact');
    const quiet = [pin('miss', 'espionage.chance', 0), pin('unseen', 'espionage.detect', 0)];
    const { state } = play(kernel(quiet), s, [spy('p1', 'B', 'theft')], 0, END);
    expect(getStance(state, 'p1', 'p2')).toBe('pact');
  });

  it('without the diplomacy module exposure stays a report, not a crash', () => {
    const k = createKernel([espionageModule, instantSpies, ...caught]);
    const sent = applyWithStationedAgent(k, baseState(), spy('p1', 'B', 'recon'), ctx(0));
    if (!sent.ok) throw new Error(sent.code);
    const done = k.advanceTo(sent.state, ctx(END));
    expect(done.ok).toBe(true);
  });
});

describe('SPY-11 — coalition protection', () => {
  const hostileOps = ['recon', 'sabotage', 'theft', 'research'] as const;
  const action = (type: string, playerId: string, payload: unknown = {}): Action => ({
    id: `coal-spy:${++seq}`,
    type,
    playerId,
    payload,
    issuedAt: 0,
  });
  function join(k: ReturnType<typeof kernel>, s: GameState): GameState {
    return play(
      k,
      s,
      [
        action('diplomacy.declare', 'p1', { target: 'p2', stance: 'alliance' }),
        action('diplomacy.declare', 'p2', { target: 'p1', stance: 'alliance' }),
      ],
      s.time,
      s.time,
    ).state;
  }

  it.each(hostileOps)('refuses %s within a real coalition before payment', (op) => {
    const calls: string[] = [];
    const k = kernel([
      {
        id: 'spy-cost-probe',
        version: '1',
        setup(api) {
          api.hook<number>('espionage.agents', (base) => {
            calls.push('agents');
            return base;
          });
          api.hook<Record<string, number>>('espionage.cost', (base) => {
            calls.push('cost');
            return base;
          });
        },
      },
    ]);
    const s = join(k, baseState());
    expect(coalitionOf(s, 'p1')?.members).toEqual(['p1', 'p2']);
    const before = JSON.parse(JSON.stringify(s)) as GameState;
    expect(applyWithStationedAgent(k, s, spy('p1', 'B', op), ctx())).toMatchObject({
      ok: false,
      code: 'E_BAD_TARGET',
    });
    expect(calls).not.toContain('cost');
    expect(s).toEqual(before);
  });

  it.each(['leave', 'kick'] as const)(
    'protects both members throughout a pending %s at ×24, then allows missions',
    (kind) => {
      const k = kernel();
      const s = join(k, baseState());
      const departureAt = 24 * HOUR * 24;
      const pending = play(
        k,
        s,
        [
          action('coalition.clock.rebase', 'p1', {
            wallTime: 1_800_000_000_000,
            gameTime: 0,
            timeScale: 24,
          }),
          action(
            `coalition.${kind}`,
            kind === 'leave' ? 'p2' : 'p1',
            kind === 'leave' ? {} : { target: 'p2' },
          ),
        ],
        0,
        departureAt - 1,
      ).state;
      expect(coalitionOf(pending, 'p2')?.departures?.p2?.at).toBe(departureAt);
      for (const [actor, target] of [
        ['p1', 'B'],
        ['p2', 'A'],
      ] as const)
        for (const op of hostileOps)
          expect(
            applyWithStationedAgent(k, pending, spy(actor, target, op), ctx(departureAt - 1)),
          ).toMatchObject({ ok: false, code: 'E_BAD_TARGET' });
      const departed = play(k, pending, [], departureAt, departureAt).state;
      expect(coalitionOf(departed, 'p2')).toBeNull();
      expect(applyWithStationedAgent(k, departed, spy('p2', 'A', 'theft'), ctx(departureAt)).ok).toBe(true);
    },
  );

  it.each(hostileOps)(
    'aborts an in-flight %s after joining, without damage, exposure, or RNG draws',
    (op) => {
      const k = kernel();
      const sent = play(k, baseState(), [spy('p1', 'B', op)], 0, 0).state;
      const allied = join(k, sent);
      const before = JSON.parse(JSON.stringify(allied)) as GameState;
      const { state, events } = play(k, allied, [], 0, END);
      expect(
        events.filter(
          (event) => event.type.startsWith('espionage.') && event.type !== 'espionage.resolve',
        ),
      ).toEqual([
        expect.objectContaining({
          type: 'espionage.aborted',
          payload: { owner: 'p1', spyId: 1, planetId: 'B', kind: op },
        }),
      ]);
      expect(state.players).toEqual(before.players);
      expect(state.planets).toEqual(before.planets);
      expect(state.intel).toEqual(before.intel);
      expect(state.rng).toEqual(before.rng);
      expect(state.spies?.p1?.[0]).toMatchObject({ state: 'wait', location: 'B' }); // waits for orders there
      expect(getStance(state, 'p1', 'p2')).toBe('alliance');
      expect(coalitionOf(state, 'p1')?.members).toEqual(['p1', 'p2']);
      expect(ofType(events, 'diplomacy.changed')).toEqual([]);
    },
  );

  it('rechecks the current world owner and keeps protection during a pending departure', () => {
    const k = kernel();
    const s = join(k, baseState());
    s.planets.B!.owner = 'p3';
    s.scouted = scoutedAll(s); // p1 knows the world is p3's
    const sent = play(k, s, [spy('p1', 'B', 'theft')], 0, 0).state;
    const captured = {
      ...sent,
      planets: { ...sent.planets, B: { ...sent.planets.B!, owner: 'p2' } },
    };
    const pending = play(k, captured, [action('coalition.leave', 'p2')], 0, 0).state;
    const { state, events } = play(k, pending, [], 0, END);
    expect(ofType(events, 'espionage.aborted')).toHaveLength(1);
    expect(state.players.p2!.resources).toEqual(pending.players.p2!.resources);
    expect(state.rng).toEqual(pending.rng);
    expect(coalitionOf(state, 'p2')?.departures?.p2).toEqual(
      coalitionOf(pending, 'p2')?.departures?.p2,
    );
  });

  it('still allows a counter-intelligence agent to guard a coalition member', () => {
    const k = kernel();
    const { state, events } = play(k, join(k, baseState()), [spy('p1', 'B', 'counter')], 0, END);
    expect(ofType(events, 'espionage.posted').map((event) => event.payload)).toEqual([
      { owner: 'p1', spyId: 1, planetId: 'B' },
    ]);
    expect(state.spies?.p1?.[0]).toMatchObject({ op: 'counter', posted: true, location: 'B' });
    expect(getStance(state, 'p1', 'p2')).toBe('alliance');
  });
});

describe('SPY-11 — guard against guard', () => {
  /** p1 and p2 both guard world `w`; the sweep of each hunts the other when at war. */
  const bothPosted = (w: string): GameState => ({
    ...baseState(),
    spies: { p1: [guard(w)], p2: [guard(w)] },
  });
  /** Kick off p1's sweep by posting a fresh p1 guard through the kernel. */
  function sweeps(s: GameState, days: number) {
    const k = kernel();
    const start: GameState = { ...s, spies: { p2: s.spies!.p2! } };
    return play(k, start, [spy('p1', 'B', 'counter')], 0, END + days * 24 * HOUR);
  }

  it('at war, a guard sooner or later catches the enemy guard — and no war is declared anew', () => {
    const s = bothPosted('B');
    setStance(s, 'p1', 'p2', 'war');
    const { state, events } = sweeps(s, 30);
    const hit = ofType(events, 'espionage.counter.caught');
    expect(hit.length).toBeGreaterThan(0);
    expect(hit[0]!.payload).toMatchObject({ owner: 'p1', planetId: 'B', spy: 'p2' });
    expect(ofType(events, 'espionage.counter.lost')[0]!.payload).toMatchObject({
      owner: 'p2',
      planetId: 'B',
    });
    expect((state.spies?.p2 ?? []).some((a) => a.posted)).toBe(false);
    expect(ofType(events, 'diplomacy.changed')).toEqual([]);
  });

  it('at peace, guards on the same world leave each other alone', () => {
    const s = bothPosted('B');
    setStance(s, 'p1', 'p2', 'peace');
    const { events } = sweeps(s, 30);
    expect(ofType(events, 'espionage.counter.caught')).toEqual([]);
  });
});
