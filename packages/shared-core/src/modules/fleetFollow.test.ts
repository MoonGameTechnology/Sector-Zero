import { describe, expect, it } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { createInitialState, type Fleet, type GameState, type Planet } from '../state/gameState';
import { setStance } from '../state/diplomacy';
import { radarSignatures, visibleState } from '../state/visibility';
import { parseGameData } from '../data/schemas';
import { isValidActionPayload } from '../actions/payloadSchemas';
import { movementModule } from './movement';
import { fleetOpsModule } from './fleetOps';
import { heroModule } from './hero';
import { heroEffectsModule } from './heroEffects';
import { autoMergeModule } from './autoMerge';
import { markUntil, pursuitEffect } from '../state/pursuit';

const data = parseGameData({
  version: '0.1.0', resources: ['metal'], factions: {}, events: {},
  units: {
    hero: { faction: 'x', stats: { attack: 1, defense: 1, speed: 20, hp: 100 }, traits: ['hero'] },
    ship: { faction: 'x', stats: { attack: 1, defense: 1, speed: 15, hp: 100 }, signature: 8 },
  },
  buildings: { radar: { name: 'Radar', radarRange: 400, radarLevel: 3 } },
  sectorKinds: { planet: { scoreValue: 1, capturable: true, buildable: true, orbit: true } },
  planetTypes: { terran: { productionBonus: 0 } },
  heroAbilities: { pursuit: { name: 'Interception Course', type: 'pursuit', cooldownHours: 24, range: 0 } },
});
const k = createKernel([movementModule, fleetOpsModule, heroModule, heroEffectsModule, autoMergeModule]);
const step = 300_000;

function ship(id: string, t: number, count = 1): Fleet {
  return { id, owner: 'p2', location: null, edge: { from: 'a', to: 'b', t }, movement: null,
    units: [{ unit: 'ship', count }], traits: [] };
}

function scenario(): GameState {
  const planet = (id: string, x: number, links: string[]): Planet => ({
    id, position: { x, y: 0 }, owner: id === 'a' ? 'p1' : null, links, traits: [], kind: 'planet',
    planetType: 'terran', buildings: [], resources: {}, garrison: [],
  });
  const s = createInitialState({ seed: 'track', version: { data: '0.1.0', manifest: '1' } });
  for (const id of ['p1', 'p2', 'p3']) s.players[id] = { id, name: id, faction: 'x', status: 'active', resources: {} };
  s.planets = { a: planet('a', 0, ['b']), b: planet('b', 500, ['a']) };
  s.fleets = {
    h: { id: 'h', owner: 'p1', location: 'a', movement: null, units: [{ unit: 'hero', count: 1 }], traits: [] },
    f: ship('f', 0.6, 7),
  };
  s.heroes = { hero: { id: 'hero', owner: 'p1', alive: true, fleetId: 'h', location: 'a',
    cooldowns: {}, abilities: ['pursuit'], pursuitRank: 4 } };
  s.sight = { world: 1, fleet: 501, radarScale: 1 };
  return s;
}

function radar(s: GameState) {
  s.sight!.fleet = 1;
  s.planets.a!.buildings = [{ type: 'radar', level: 1, hp: 100 }];
}

function apply(s: GameState, type: string, payload: unknown, playerId = 'p1') {
  expect(isValidActionPayload(type, payload)).toBe(true);
  return k.applyAction(s, { id: type, playerId, type, payload, issuedAt: s.time }, { now: s.time, data });
}
function order(...args: Parameters<typeof apply>) {
  const r = apply(...args);
  if (!r.ok) throw Error(r.code);
  return r.state;
}
function tick(s: GameState, wait = step) {
  const r = k.advanceTo(s, { now: s.time + wait, data });
  if (!r.ok) throw Error(r.code);
  return r.state;
}
function attack(s: GameState, target: unknown = 'f') {
  return order(s, 'fleet.move', { fleetId: 'h', to: 'b', follow: target, attackApproach: true });
}
function split(s: GameState, count: number, fleetId = 'f') {
  const next = order(s, 'fleet.split', { fleetId, take: [{ unit: 'ship', count }] }, 'p2');
  const id = Object.keys(next.fleets).find(id => !s.fleets[id])!;
  return { next, id };
}
function cast(s: GameState) {
  return order(s, 'hero.ability', { heroId: 'hero', abilityId: 'pursuit', target: 'f' });
}

describe('fleet contact orders', () => {
  it('updates the destination, then retains only the last observation through fog and a save', () => {
    let s = attack(scenario());
    s.fleets.f!.edge!.t = 0.68;
    s = tick(s);
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.68);
    s.sight!.fleet = 1;
    s.fleets.f!.edge!.t = 0.85;
    s = tick(JSON.parse(JSON.stringify(s)));
    expect(s.fleets.h!.follow).toBeUndefined();
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.68);
    s.sight!.fleet = 501;
    expect(tick(s).fleets.h!.movement?.parkT).toBeCloseTo(0.68);
  });
  it('follows the original single ship through split and the receiving fleet through merge', () => {
    const { next, id } = split(attack(scenario()), 6);
    next.fleets.f!.edge!.t = 0.74;
    let s = tick(next);
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.74);
    for (const f of [s.fleets[id]!, s.fleets.f!]) Object.assign(f, { location: 'b', edge: null });
    s = order(s, 'fleet.merge', { from: 'f', into: id }, 'p2');
    Object.assign(s.fleets[id]!, { location: null, edge: { from: 'a', to: 'b', t: 0.84 } });
    s = tick(s);
    expect(s.fleets.h!.follow?.target).toBe(id);
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.84);
  });
  it('downgrades to a radar blip, then reacquires a fully identified ship', () => {
    let s = attack(scenario());
    radar(s);
    s.fleets.f!.edge!.t = 0.67;
    s = tick(s);
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.67);
    expect(s.fleets.h!.follow?.target).toBeUndefined();
    const view = visibleState(s, 'p1', data);
    expect(view.fleets.h!.follow).toBeUndefined();
    expect(view.fleets.f).toBeUndefined();
    expect(view.signatures[0]).toEqual({ location: 'b', position: { x: 335, y: 0 }, size: 'L' });
    s.sight!.fleet = 501;
    expect(tick(s).fleets.h!.follow?.target).toBe('f');
  });
  it('takes the nearest split branch, ignoring a closer unrelated signal and keeping the choice', () => {
    const initial = scenario();
    radar(initial);
    const signal = radarSignatures(initial, 'p1', data)[0]!;
    const { next, id } = split(attack(initial, signal), 3);
    next.fleets.f!.edge!.t = 0.76;
    next.fleets[id]!.edge!.t = 0.61;
    next.fleets.other = ship('other', 0.46);
    let s = tick(next);
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.61);
    s.fleets.f!.edge!.t = 0.56;
    s.fleets[id]!.edge!.t = 0.71;
    s = tick(s);
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.71);
    delete s.fleets[id];
    s = tick(s);
    expect(s.fleets.h!.follow).toBeUndefined();
    expect(s.fleets.h!.movement?.parkT).toBeCloseTo(0.71);
  });
  it('rejects hidden ids, absent signals and a fabricated speed shortcut', () => {
    const s = scenario();
    radar(s);
    for (const follow of ['f', 'missing', '__proto__', 'h', { location: 'b' }]) {
      expect(apply(s, 'fleet.move', { fleetId: 'h', to: 'b', follow, attackApproach: true }))
        .toMatchObject({ ok: false, code: 'E_NO_FLEET' });
    }
    expect(apply(s, 'fleet.move', { fleetId: 'h', to: 'b', follow: 'f' })).toMatchObject({ ok: false, code: 'E_BAD_PAYLOAD' });
  });
  it('keeps marks on every original hull, never on a new identical reinforcement after separation', () => {
    let s = cast(scenario());
    radar(s);
    const branch = split(s, 6);
    s = branch.next;
    s.fleets.extra = ship('extra', 0.6, 3);
    for (const f of [s.fleets.extra, s.fleets.f!]) Object.assign(f, { location: 'b', edge: null });
    s = order(s, 'fleet.merge', { from: 'f', into: 'extra' }, 'p2');
    const detached = split(s, 3, 'extra');
    s = detached.next;
    const view = visibleState(s, 'p1', data);
    expect(view.fleets[detached.id]).toBeUndefined();
    expect(view.fleets[branch.id]!.markedUntil).toBe(86_400_000);
    expect(view.fleets.extra!.markedUntil).toBe(86_400_000);
    expect(visibleState(s, 'p3', data).fleets.extra).toBeUndefined();
    expect(visibleState(s, 'p2', data).fleets.extra!.units[0]!.marks).toBeUndefined();
    expect(markUntil(s.fleets[detached.id]!, 'p1', s.time)).toBe(0);
    for (const id of [branch.id, 'extra']) {
      const chase = attack(s, id);
      expect(pursuitEffect(chase, chase.fleets.h!, chase.time)?.bonus).toBe(0.2);
    }
    s.sight!.fleet = 501;
    const plain = attack(s, detached.id);
    expect(pursuitEffect(plain, plain.fleets.h!, plain.time)).toBeUndefined();
  });
  it('retains the lower rank bonus on a visible merger without granting vision', () => {
    const start = scenario();
    start.heroes!.hero!.pursuitRank = 2;
    start.fleets.f!.location = 'b';
    delete start.fleets.f!.edge;
    start.fleets.receiver = { ...ship('receiver', 0), edge: null, location: 'b' };
    let s = attack(cast(start));
    s = order(s, 'fleet.merge', { from: 'f', into: 'receiver' }, 'p2');
    s = tick(s);
    expect(s.heroes!.hero!.pursuit?.target).toBe('receiver');
    expect(pursuitEffect(s, s.fleets.h!, s.time)?.bonus).toBe(0.13);
    s.sight!.fleet = 1;
    s = tick(s);
    expect(s.fleets.h!.follow).toBeUndefined();
    expect(visibleState(s, 'p1', data).fleets.receiver).toBeUndefined();
  });
  it('ends a known chase on peace even if the target could still generate radar contacts', () => {
    const s = attack(scenario());
    radar(s);
    setStance(s, 'p1', 'p2', 'peace');
    s.fleets.f!.edge!.t = 0.73;
    const final = tick(s);
    expect(final.fleets.h!.follow).toBeUndefined();
    expect(final.fleets.h!.movement?.parkT).toBeCloseTo(0.6);
  });
  it('marks each of seven single ships privately until the original deadline', () => {
    let s = cast(scenario());
    for (let i = 0; i < 6; i++) s = split(s, 1).next;
    s.sight!.fleet = 1;
    s = tick(JSON.parse(JSON.stringify(s)), 86_399_999);
    const view = visibleState(s, 'p1', data);
    expect(Object.values(view.fleets).filter(f => f.markedUntil === 86_400_000)).toHaveLength(7);
    expect(Object.keys(visibleState(s, 'p3', data).fleets)).toHaveLength(0);
    expect(Object.keys(visibleState(tick(s, 1), 'p1', data).fleets)).toEqual(['h']);
  });
  it('cancels the explicit merge when stopping the approach', () => {
    let s = scenario();
    s.fleets.receiver = { ...ship('receiver', 0), edge: null, location: 'b' };
    s = order(s, 'fleet.move', { fleetId: 'f', to: 'b' }, 'p2');
    s = order(s, 'fleet.merge', { from: 'f', into: 'receiver' }, 'p2');
    expect(s.fleets.f!.mergeInto).toBe('receiver');
    s = order(s, 'fleet.stop', { fleetId: 'f' }, 'p2');
    expect(s.fleets.f!.mergeInto).toBeUndefined();
  });
});
