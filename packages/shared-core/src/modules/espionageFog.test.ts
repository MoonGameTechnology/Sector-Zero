import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { espionageModule, MISSION_HOURS, SPY_OP_COST } from './espionage';
import { spyLevelsModule } from './spyLevels';
import { createInitialState, type GameState, type Planet, type Player } from '../state/gameState';
import { spyKnownOwner } from '../state/spyKnowledge';
import { visibleState } from '../state/visibility';
import { parseGameData, type GameData } from '../data/schemas';
import type { Action, ApplyResult, Context, DomainEvent } from '../action/types';
import type { GameModule } from '../kernel/module';
import { instantSpies, spyMap, unscouted } from '../testkit/spies';

// SPY-24 (owner's report 2026-11-11): a spy order must not tell the player whose a world in
// the fog is. An order is checked against what the player knows — sight or an earlier recon
// by their spy; recon itself goes anywhere, unclaimed worlds included.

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
const pin = (id: string, hook: string, value: number): GameModule => ({
  id,
  version: '1.0.0',
  setup(api) {
    api.hook<number>(hook, () => value);
  },
});
const sure = pin('sure', 'espionage.chance', 1);
const unseen = pin('unseen', 'espionage.detect', 0);

function player(id: string): Player {
  return { id, name: id, faction: '', status: 'active', resources: { credits: 50_000, microelectronics: 1000 } };
}
function planet(id: string, owner: string | null, x: number): Planet {
  return { id, owner, position: { x, y: 0 }, resources: {}, buildings: [], garrison: [], traits: [] };
}
/** H — p1's capital; S — p2's world next to it (in sight); B — p2's, N — nobody's, both far
 *  out in the fog. Nobody has reconnoitred anything. */
function fogged(): GameState {
  const s = createInitialState({ seed: 'fog', version: { data: '0.1.0', manifest: '1' } });
  return unscouted(
    spyMap({
      ...s,
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        H: planet('H', 'p1', 0),
        S: planet('S', 'p2', 50),
        B: planet('B', 'p2', 10_000),
        N: planet('N', null, -10_000),
      },
      capital: { p1: 'H', p2: 'S' },
    }),
  );
}
let seq = 0;
const order = (planetId: string, op: string): Action => ({
  id: `spy:${++seq}`,
  type: 'espionage.spy',
  playerId: 'p1',
  payload: { planetId, op },
  issuedAt: 0,
});
const kernel = (...extra: GameModule[]) => createKernel([espionageModule, instantSpies, ...extra]);
const code = (r: ApplyResult) => (r.ok ? 'ok' : r.code);
const ofType = (events: DomainEvent[], type: string) => events.filter((e) => e.type === type);
function ok(r: ApplyResult): ApplyResult & { ok: true } {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}

describe('SPY-24 — an order does not give away the owner of a world in the fog', () => {
  it.each(['sabotage', 'theft', 'research', 'delay', 'disrupt', 'counter'])(
    '%s: a held world and an unclaimed one in the fog give the same answer, nothing paid',
    (op) => {
      const k = kernel();
      const s = fogged();
      for (const world of ['B', 'N']) {
        const r = k.applyAction(s, order(world, op), ctx(0));
        expect(code(r)).toBe('E_BAD_TARGET');
      }
    },
  );

  it('relocation goes to any world in the fog, held or unclaimed, at the same price', () => {
    const k = kernel();
    const paid = ['B', 'N'].map((world) => {
      const r = ok(k.applyAction(fogged(), order(world, 'relocate'), ctx(0)));
      return 50_000 - (r.state.players.p1!.resources.credits ?? 0);
    });
    expect(paid).toEqual([SPY_OP_COST.relocate, SPY_OP_COST.relocate]);
  });

  function stationed(k: ReturnType<typeof kernel>, state: GameState, world: string) {
    return ok(k.applyAction(state, order(world, 'relocate'), ctx(0))).state;
  }

  it('a world in sight takes an order as it is: the held one a deed, the unclaimed one none', () => {
    const k = kernel();
    const s = fogged();
    s.planets.N = planet('N', null, 60); // pulled into H's sight
    expect(code(k.applyAction(stationed(k, s, 'S'), order('S', 'sabotage'), ctx(0)))).toBe('ok');
    expect(code(k.applyAction(s, order('N', 'sabotage'), ctx(0)))).toBe('E_BAD_TARGET');
  });

  it('recon of a held world, recalled, leaves the owner known: a new deed still needs an agent there', () => {
    const k = kernel(sure, unseen);
    const sent = ok(k.applyAction(stationed(k, fogged(), 'B'), order('B', 'recon'), ctx(0)));
    const posted = k.advanceTo(sent.state, ctx(END));
    if (!posted.ok) throw new Error(posted.code);
    const recall: Action = {
      id: 'recall:1',
      type: 'espionage.recall',
      playerId: 'p1',
      payload: { planetId: 'B', op: 'recon' },
      issuedAt: END,
    };
    const back = ok(k.applyAction(posted.state, recall, ctx(END)));
    expect(back.state.scouted?.p1?.B).toEqual({ owner: 'p2', at: END });
    expect(back.state.intel?.p1 ?? []).toEqual([]); // the window closed with the recall
    expect(code(k.applyAction(back.state, order('B', 'sabotage'), ctx(END)))).toBe('E_BAD_TARGET');
  });

  it('recon of an unclaimed world: no rolls, a plain look, the spy comes straight home', () => {
    const k = kernel();
    const sent = ok(k.applyAction(stationed(k, fogged(), 'N'), order('N', 'recon'), ctx(0)));
    const done = k.advanceTo(sent.state, ctx(END));
    if (!done.ok) throw new Error(done.code);
    expect(done.state.rng).toEqual(sent.state.rng);
    expect(ofType(done.events, 'intel.stolen').map((e) => e.payload)).toEqual([
      { owner: 'p1', spyId: 1, target: null, kind: 'recon', planetId: 'N', until: END + 24 * HOUR },
    ]);
    expect(done.state.scouted?.p1?.N).toEqual({ owner: null, at: END });
    expect(done.state.spies?.p1?.[0]).toMatchObject({ state: 'rest', location: 'H' });
    expect(done.state.spies?.p1?.[0]?.posted).toBeUndefined();
    // Known to be unclaimed: a deed there is refused as on a world in sight.
    expect(code(k.applyAction(done.state, order('N', 'theft'), ctx(END)))).toBe('E_BAD_TARGET');
  });

  it('recon of a world whose owner is out of the game goes the same unguarded way', () => {
    const k = kernel();
    const s = fogged();
    s.players.p2!.status = 'defeated';
    const sent = ok(k.applyAction(stationed(k, s, 'B'), order('B', 'recon'), ctx(0)));
    const done = k.advanceTo(sent.state, ctx(END));
    if (!done.ok) throw new Error(done.code);
    expect(ofType(done.events, 'intel.stolen')[0]?.payload).toMatchObject({ target: 'p2' });
    expect(ofType(done.events, 'espionage.detected')).toEqual([]);
    expect(done.state.rng).toEqual(sent.state.rng);
  });

  it('what the spy found goes stale quietly: memory is insufficient to order a deed', () => {
    const k = kernel();
    const s = { ...fogged(), scouted: { p1: { B: { owner: 'p2', at: 0 } } } };
    s.planets.B = { ...s.planets.B!, owner: null }; // abandoned since, in the fog
    const r = k.applyAction(s, order('B', 'sabotage'), ctx(0));
    expect(code(r)).toBe('E_BAD_TARGET');
    expect(s.players.p1!.resources.credits).toBe(50_000);
  });

  it('a spy that got to a world knows whose it is: a move there opens the deeds, no recon needed', () => {
    const k = kernel();
    const moved = ok(k.applyAction(fogged(), order('B', 'relocate'), ctx(0)));
    expect(moved.state.scouted?.p1?.B).toEqual({ owner: 'p2', at: 0 });
    expect(code(k.applyAction(moved.state, order('B', 'sabotage'), ctx(0)))).toBe('ok');
    const stray = ok(k.applyAction(fogged(), order('N', 'relocate'), ctx(0)));
    expect(code(k.applyAction(stray.state, order('N', 'sabotage'), ctx(0)))).toBe('E_BAD_TARGET');
  });

  it('a spy on its way learns whose every world it passes', () => {
    // H — M — B in a line, no other lanes: a spy to B flies over M.
    const s = fogged();
    s.planets = {
      H: { ...s.planets.H!, links: ['M'] },
      M: { ...planet('M', 'p2', 5_000), links: ['H', 'B'] },
      B: { ...s.planets.B!, links: ['M'] },
      S: { ...s.planets.S!, links: [] },
      N: { ...s.planets.N!, links: [] },
    };
    const sent = ok(kernel().applyAction(s, order('B', 'relocate'), ctx(0)));
    expect(Object.keys(sent.state.scouted?.p1 ?? {}).sort()).toEqual(['B', 'M']);
  });

  it('no fog inside a coalition: a member’s world out of sight is known, and no target', () => {
    const k = kernel();
    const s: GameState = {
      ...fogged(),
      coalitions: {
        c1: { id: 'c1', founder: 'p1', members: ['p1', 'p2'], emblem: 'star', description: '' },
      },
    };
    expect(spyKnownOwner(s, 'p1', 'B', new Set())).toEqual({ owner: 'p2' });
    expect(code(k.applyAction(stationed(k, s, 'B'), order('B', 'recon'), ctx(0)))).toBe('E_BAD_TARGET');
    expect(code(k.applyAction(stationed(k, s, 'B'), order('B', 'counter'), ctx(0)))).toBe('ok');
  });

  it('the newer of the fog memory and the spy record says whose the world is', () => {
    const s = fogged();
    const none = new Set<string>();
    s.scouted = { p1: { B: { owner: 'p2', at: 10 } } };
    expect(spyKnownOwner(s, 'p1', 'B', none)).toEqual({ owner: 'p2' });
    s.fog = { p1: { B: { owner: null, garrison: [], buildings: [], at: 20 } } };
    expect(spyKnownOwner(s, 'p1', 'B', none)).toEqual({ owner: null });
    s.fog.p1!.B!.at = 5;
    expect(spyKnownOwner(s, 'p1', 'B', none)).toEqual({ owner: 'p2' });
    expect(spyKnownOwner(s, 'p1', 'N', none)).toBeUndefined();
    expect(spyKnownOwner(s, 'p1', 'H', none)).toEqual({ owner: 'p1' });
  });

  it('boards one identified fleet and tracks only that fleet after a separate recon order', () => {
    const k = kernel(unseen);
    const s = fogged();
    const fleet = { id: 'ship', owner: 'p2', location: 'S', movement: null, traits: [], units: [] };
    s.fleets.ship = fleet;
    s.fleets.other = { ...fleet, id: 'other', location: 'B' };
    const atFleet = (op: string, id = 'ship') => ({
      ...order('S', op), payload: { planetId: 'S', spyId: 1, fleetId: id, op },
    });
    expect(code(k.applyAction(s, atFleet('recon'), ctx()))).toBe('E_BAD_TARGET');
    expect(code(k.applyAction(s, atFleet('relocate', 'other'), ctx()))).toBe('E_BAD_TARGET');
    const landed = ok(k.applyAction(s, atFleet('relocate'), ctx())).state;
    expect(landed.spies?.p1?.[0]).toMatchObject({ state: 'wait', fleetId: 'ship' });
    expect(code(k.applyAction(landed, { ...order('S', 'sabotage'), payload: { planetId: 'S', op: 'sabotage', spyId: 1 } }, ctx()))).toBe('E_BAD_TARGET');
    landed.fleets.ship!.location = 'B';
    const docked = k.advanceTo(landed, ctx(1));
    if (!docked.ok) throw new Error(docked.code);
    expect(visibleState(docked.state, 'p1', data).fleets.ship).toBeUndefined();
    const recon = { ...atFleet('recon'), payload: { planetId: 'B', fleetId: 'ship', spyId: 1, op: 'recon' } };
    const working = ok(k.applyAction(docked.state, recon, ctx(1))).state;
    expect(visibleState(working, 'p1', data).fleets.ship).toBeUndefined();
    const finished = k.advanceTo(working, ctx(END + 1));
    if (!finished.ok) throw new Error(finished.code);
    const reported = finished.state;
    const view = visibleState(reported, 'p1', data);
    expect(view.fleets.ship?.id).toBe('ship');
    expect(view.fleets.other).toBeUndefined();
    expect(view.planets.B?.owner).toBeNull();
    const cancel = { ...order('B', 'recon'), type: 'espionage.cancel', payload: { spyId: 1 } };
    const back = ok(k.applyAction(reported, cancel, ctx(END + 1))).state;
    expect(back.spies?.p1?.[0]).toMatchObject({ state: 'rest', location: 'H' });
    expect(visibleState(back, 'p1', data).fleets.ship).toBeUndefined();
  });

  it('applies the recon rank to exposure on an active fleet watch, including before its first report', () => {
    function risk(recon: number, observe: boolean) {
      const seen: number[] = [];
      const k = kernel(spyLevelsModule, {
        id: 'record-detection', version: '1.0.0',
        setup(api) { api.hook<number>('espionage.detect', v => { seen.push(v); return 0; }); },
      });
      const s = fogged();
      s.fleets.ship = { id: 'ship', owner: 'p2', location: 'S', movement: null, traits: [], units: [] };
      s.spies = { p1: [{ id: 1, gen: 1, state: 'rest', location: 'H', lines: { recon } }] };
      const target = { planetId: 'S', spyId: 1, fleetId: 'ship' };
      const boarded = ok(k.applyAction(s, { ...order('S', 'relocate'), payload: { ...target, op: 'relocate' } }, ctx())).state;
      const state = observe
        ? ok(k.applyAction(boarded, { ...order('S', 'recon'), payload: { ...target, op: 'recon' } }, ctx(END - 1))).state
        : boarded;
      ok(k.advanceTo(state, ctx(2 * END - 1)));
      return seen;
    }
    expect(risk(1, false)).toEqual([]);
    expect(risk(0, true)).toHaveLength(1);
    expect(risk(0, true)[0]! - risk(1, true)[0]!).toBeCloseTo(0.03);
  });

  it('a fleet watch uses its recon rank for the fee and first report, then earns XP only for full days on post', () => {
    const k = kernel(spyLevelsModule, unseen);
    const s = fogged();
    s.fleets.ship = { id: 'ship', owner: 'p2', location: 'S', movement: null, traits: [], units: [] };
    s.spies = { p1: [{ id: 1, gen: 1, mission: 7, state: 'wait', location: 'S', fleetId: 'ship', lines: { recon: 15 } }] };
    const action = { ...order('S', 'recon'), payload: { planetId: 'S', spyId: 1, fleetId: 'ship', op: 'recon' } };
    const working = ok(k.applyAction(s, action, ctx())).state;
    const reportAt = working.spies!.p1![0]!.arrivesAt!;
    expect(reportAt).toBeCloseTo(END * 0.8);
    expect(s.players.p1!.resources.credits! - working.players.p1!.resources.credits!).toBe(SPY_OP_COST.recon * 1.75);
    const report = ok(k.advanceTo(working, ctx(reportAt))).state;
    expect(report.spies!.p1![0]).toMatchObject({ posted: true, lines: { recon: 15 } });
    const day = reportAt + 24 * HOUR;
    expect(ok(k.advanceTo(report, ctx(day))).state.spies!.p1![0]!.lines).toEqual({ recon: 15.25 });
    const recalled = ok(k.applyAction(ok(k.advanceTo(report, ctx(day - 1))).state, { ...action, type: 'espionage.cancel', payload: { spyId: 1 } }, ctx(day - 1))).state;
    expect(ok(k.advanceTo(recalled, ctx(day))).state.spies!.p1![0]!.lines).toEqual({ recon: 15 });
  });

  it('ends an active fleet watch if the fleet owner joins the same coalition', () => {
    const k = kernel(spyLevelsModule, unseen);
    const s = fogged();
    s.fleets.ship = { id: 'ship', owner: 'p2', location: 'S', movement: null, traits: [], units: [] };
    s.spies = { p1: [{ id: 1, gen: 1, state: 'wait', location: 'S', fleetId: 'ship' }] };
    const recon = { ...order('S', 'recon'), payload: { planetId: 'S', spyId: 1, fleetId: 'ship', op: 'recon' } };
    const working = ok(k.applyAction(s, recon, ctx())).state;
    working.coalitions = { c: { id: 'c', founder: 'p1', members: ['p1', 'p2'], emblem: 'star', description: '' } };
    const after = ok(k.advanceTo(working, ctx(END + 48 * HOUR)));
    expect(after.state.spies!.p1![0]).toMatchObject({ state: 'wait', fleetId: 'ship' });
    expect(after.state.spies!.p1![0]!.lines).toBeUndefined();
    expect(after.events.filter(e => e.type === 'espionage.aborted')).toHaveLength(1);
  });

  it('recalling at sea stops tracking immediately and lands the agent at the next port', () => {
    const k = kernel(unseen);
    const s = fogged();
    s.spies = { p1: [{ id: 1, gen: 1, mission: 10, state: 'work', location: 'S', fleetId: 'ship', op: 'recon', posted: true }] };
    s.fleets.ship = { id: 'ship', owner: 'p2', location: null, edge: { from: 'S', to: 'B', t: 0.5 }, movement: null, traits: [], units: [] };
    const cancel = { ...order('S', 'recon'), type: 'espionage.cancel', payload: { spyId: 1 } };
    const recalled = ok(k.applyAction(s, cancel, ctx())).state;
    expect(recalled.spies?.p1?.[0]).toMatchObject({ fleetId: 'ship', disembark: true });
    expect(recalled.spies?.p1?.[0]?.posted).toBeUndefined();
    expect(code(k.applyAction(recalled, cancel, ctx()))).toBe('E_BAD_TARGET');
    recalled.fleets.ship!.location = 'B';
    delete recalled.fleets.ship!.edge;
    const docked = k.advanceTo(recalled, ctx(1));
    if (!docked.ok) throw new Error(docked.code);
    expect(docked.state.spies?.p1?.[0]).toMatchObject({ location: 'H', state: 'rest' });
    expect(docked.state.spies?.p1?.[0]?.fleetId).toBeUndefined();
  });

  it('waits at the rendezvous world if the fleet leaves before boarding', () => {
    const k = createKernel([espionageModule]);
    const s = fogged();
    s.fleets.ship = { id: 'ship', owner: 'p2', location: 'S', movement: null, traits: [], units: [] };
    const a = { ...order('S', 'relocate'), payload: { planetId: 'S', spyId: 1, fleetId: 'ship', op: 'relocate' } };
    const trip = ok(k.applyAction(s, a, ctx())).state;
    trip.fleets.ship!.location = 'B';
    const there = k.advanceTo(trip, ctx(trip.spies!.p1![0]!.arrivesAt!));
    if (!there.ok) throw new Error(there.code);
    expect(there.state.spies?.p1?.[0]).toMatchObject({ state: 'wait', location: 'S' });
    expect(there.state.spies?.p1?.[0]?.fleetId).toBeUndefined();
    expect(there.state.scouted?.p1?.B).toBeUndefined();
  });

  it('the same unknown world has identical travel times and waypoints regardless of its holder', () => {
    const k = createKernel([espionageModule]);
    const travel = (holder: string | null) => {
      const s = fogged();
      s.planets.B!.owner = holder;
      const r = ok(k.applyAction(s, order('B', 'relocate'), ctx()));
      return [r.events, r.state.spies?.p1?.[0]?.way];
    };
    expect(travel(null)).toEqual(travel('p2'));
  });

  it('a named spy cannot pay to reset the exposure timer on the same world', () => {
    const k = kernel();
    const s = stationed(k, fogged(), 'B');
    const before = JSON.stringify(s);
    const a = order('B', 'relocate');
    const r = k.applyAction(s, { ...a, payload: { planetId: 'B', op: 'relocate', spyId: 1 } }, ctx(1));
    expect(code(r)).toBe('E_BAD_TARGET');
    expect(JSON.stringify(s)).toBe(before);
  });

  it('the last owner seen before leaving stays in memory', () => {
    const k = kernel();
    const s = stationed(k, fogged(), 'B');
    s.planets.B!.owner = null;
    const r = ok(k.applyAction(s, { ...order('N', 'relocate'), payload: { planetId: 'N', op: 'relocate', spyId: 1 } }, ctx(10)));
    expect(r.state.scouted?.p1?.B).toEqual({ owner: null, at: 10 });
  });

  it('what the spies found is the spying player’s secret in the projection', () => {
    const s = {
      ...fogged(),
      scouted: { p1: { B: { owner: 'p2', at: 0 } }, p2: { H: { owner: 'p1', at: 0 } } },
    };
    expect(visibleState(s, 'p1', data).scouted).toEqual({ p1: { B: { owner: 'p2', at: 0 } } });
    expect(
      visibleState({ ...s, scouted: { p2: s.scouted.p2 } }, 'p1', data).scouted,
    ).toBeUndefined();
  });

  it('the projection shows the owner of the world the spy stands on, and only the owner', () => {
    // SPM-1 (owner's report 2026-11-20): a network client reads the projection, not the
    // world. Its spy waiting on B must see B as p2's there too, or the window greys every
    // deed against the world the spy has just reached as «nobody's».
    const s = fogged();
    s.planets.B = { ...s.planets.B!, resources: { credits: 100 } };
    const there = ok(kernel().applyAction(s, order('B', 'relocate'), ctx(0))).state;
    expect(there.spies?.p1?.find((x) => x.location === 'B')?.state).toBe('wait');
    const seen = visibleState(there, 'p1', data);
    expect(seen.planets.B?.owner).toBe('p2');
    expect(seen.planets.B?.resources).toEqual({});
    expect(spyKnownOwner(seen, 'p1', 'B', new Set())).toEqual({ owner: 'p2' });
    expect(seen.planets.N?.owner).toBeNull();
    // On its way the spy stands nowhere yet: the world stays in the fog.
    const flying = ok(
      createKernel([espionageModule]).applyAction(s, order('B', 'relocate'), ctx(0)),
    );
    expect(flying.state.spies?.p1?.find((x) => x.location === 'B')?.state).toBe('travel');
    expect(visibleState(flying.state, 'p1', data).planets.B?.owner).toBeNull();
    // Another player's spy standing there opens nothing to p1.
    const theirs = visibleState(there, 'p2', data);
    expect(theirs.planets.N?.owner).toBeNull();
  });
});
