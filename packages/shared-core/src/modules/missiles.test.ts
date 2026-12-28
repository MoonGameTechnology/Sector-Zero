/**
 * РАКЕТЫ ИЗ АНГАРА (решения владельца 2026-11-09).
 *
 * 1. Ракета строится в порту и встаёт в ангар эскадрой, как челнок.
 * 2. Пуск — `missile.launch`: из порта или трюма, по видимому флоту или координатам мира,
 *    в дальности ракеты; залп тратит столько ракет, сколько пущено.
 * 3. Ракета самонаводящаяся: идёт за флотом и попадает, где бы он ни был, пока он не дальше
 *    дальности от точки пуска. Дальше — промах (`missile.missed`). По миру промаха нет, и
 *    взрыв бьёт его здания.
 * 4. Ракетная эскадра не вылетает как челноки и не сводится с ними.
 */
import { describe, expect, it } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { diplomacyModule } from './diplomacy';
import { visibleState } from '../state/visibility';
import { movementModule } from './movement';
import { constructionModule } from './construction';
import { shuttleModule } from './shuttle';
import { rocketMinesModule } from './rocketMines';
import { missilesModule } from './missiles';
import { createInitialState, type Fleet, type GameState } from '../state/gameState';
import { parseGameData, type GameData } from '../data/schemas';
import { getStance, setStance } from '../state/diplomacy';
import { fleetHoldFree } from '../state/shuttle';
import { isMissileFleet } from '../state/ordnance';
import { deepFreeze } from '../util/clone';

const HOUR = 3_600_000;

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    ship: { faction: 'x', stats: { attack: 1, defense: 0, speed: 60, hp: 400 } },
    carrier: { faction: 'x', stats: { attack: 1, defense: 0, speed: 60, hp: 400, cargoCapacity: 3 } },
    defense: { faction: 'x', stats: { attack: 1, defense: 1, speed: 60, hp: 100, pointDefense: 90 } },
    cruise: {
      faction: 'neutral',
      traits: ['shuttle', 'missile'],
      stats: { attack: 0, defense: 0, speed: 240, hp: 12, strikeRange: 240 },
      signature: 13,
      cost: { metal: 10 },
      buildTimeHours: 0,
      warhead: { damage: 100, blastRadius: 12 },
    },
    heavy: {
      faction: 'neutral', traits: ['shuttle', 'missile'],
      stats: { attack: 0, defense: 0, speed: 240, hp: 12, strikeRange: 240 },
      warhead: { damage: 100, blastRadius: 12, structureMultiplier: 3 },
    },
    interceptor: {
      faction: 'x',
      traits: ['shuttle'],
      stats: {
        attack: 14,
        shuttleDamage: 24,
        defense: 3,
        speed: 50,
        hp: 10,
        strikeRange: 250,
      },
      cost: { metal: 10 },
      buildTimeHours: 0,
    },
  },
  technologies: {
    speed: { name: 'Speed', effects: { missileSpeedBonus: 0.2 } },
    resonance: { name: 'Resonance', unlocks: { abilities: ['orbital_resonance'] } },
  },
  factions: {},
  buildings: {
    spaceport: { name: 'Spaceport', cost: {}, buildTimeHours: 0, hp: 30, shuttleBay: 2 },
    mine: { name: 'Mine', cost: {}, buildTimeHours: 0, hp: 500 },
  },
  events: {},
});

const kernel = createKernel([
  diplomacyModule,
  movementModule,
  constructionModule,
  shuttleModule,
  rocketMinesModule,
  missilesModule,
]);

function world(): GameState {
  const s = createInitialState({ seed: 'msl', version: { data: '0.1.0', manifest: '1' } });
  s.sight = { world: 300, fleet: 300, radarScale: 1 };
  for (const id of ['p', 'q'])
    s.players[id] = { id, name: id, faction: 'x', status: 'active', resources: { metal: 1000 } };
  const planet = (
    id: string,
    owner: string | null,
    x: number,
    buildings: Array<[string, number]>,
  ) => ({
    id,
    owner,
    position: { x, y: 0 },
    resources: {},
    buildings: buildings.map(([type, hp]) => ({ type, level: 1, hp })),
    garrison: [],
    traits: [],
    links: [] as string[],
  });
  s.planets.A = planet('A', 'p', 0, [['spaceport', 30]]);
  s.planets.B = planet('B', 'q', 200, [['mine', 500]]);
  s.planets.C = planet('C', null, 600, []);
  s.planets.A.links = ['B'];
  s.planets.B.links = ['A', 'C'];
  s.planets.C.links = ['B'];
  s.planets.A.hangar = [{ id: 'sq:p:1', units: [{ unit: 'cruise', count: 3 }] }];
  s.fleets.target = {
    id: 'target',
    owner: 'q',
    location: 'B',
    movement: null,
    edge: null,
    units: [{ unit: 'ship', count: 1 }],
    traits: [],
    battleId: null,
  } as Fleet;
  setStance(s, 'p', 'q', 'war');
  return s;
}

let seq = 0;
function act(s: GameState, type: string, payload: unknown, playerId = 'p') {
  return kernel.applyAction(
    deepFreeze(structuredClone(s)),
    { id: `m:${seq++}`, playerId, type, payload, issuedAt: s.time },
    { now: s.time, data },
  );
}
function ok(s: GameState, type: string, payload: unknown, playerId = 'p'): GameState {
  const r = act(s, type, payload, playerId);
  if (!r.ok) throw new Error(r.code);
  return r.state;
}
function advance(s: GameState, now: number) {
  const r = kernel.advanceTo(s, { now, data });
  if (!r.ok) throw new Error(r.code);
  expect(r.failures).toEqual([]);
  return r;
}
const missiles = (s: GameState) => Object.values(s.fleets).filter((f) => isMissileFleet(f, data));
const launch = (extra: Record<string, unknown> = {}) => ({
  planetId: 'A',
  squadronId: 'sq:p:1',
  targetFleetId: 'target',
  ...extra,
});

describe('missile launch', () => {
  it('a built missile stands in the hangar as a squadron, like a shuttle', () => {
    const s = world();
    s.planets.A!.hangar = [];
    const built = advance(
      ok(s, 'unit.build', { planetId: 'A', unit: 'cruise', count: 2 }),
      1,
    ).state;
    expect(built.planets.A!.hangar).toEqual([
      expect.objectContaining({ units: [expect.objectContaining({ unit: 'cruise', count: 2 })] }),
    ]);
  });

  it('spends one missile per launched one and flies it as a fleet; a salvo spends more', () => {
    const one = ok(world(), 'missile.launch', launch());
    expect(one.planets.A!.hangar![0]!.units[0]!.count).toBe(2);
    expect(missiles(one)).toHaveLength(1);
    const all = ok(world(), 'missile.launch', launch({ count: 3 }));
    expect(all.planets.A!.hangar).toEqual([]);
    expect(missiles(all)).toHaveLength(3);
    expect(act(world(), 'missile.launch', launch({ count: 4 }))).toMatchObject({
      ok: false,
      code: 'E_NOT_ENOUGH',
    });
  });

  it('releases hold space on launch, allowing a course and another shot before impact', () => {
    const start = world();
    start.fleets.carrier = {
      ...start.fleets.target!, id: 'carrier', owner: 'p', location: 'A',
      units: [{ unit: 'carrier', count: 1 }], hangar: start.planets.A!.hangar,
    };
    delete start.planets.A!.hangar;
    const shot = { fleetId: 'carrier', squadronId: 'sq:p:1', targetPlanetId: 'B' };
    const free = (s: GameState) => fleetHoldFree(s, s.fleets.carrier!, data);
    expect(free(start)).toBe(0);
    const first = ok(start, 'missile.launch', shot);
    expect(free(first)).toBe(1);
    const moving = ok(first, 'fleet.move', { fleetId: 'carrier', to: 'B' });
    const second = ok(moving, 'missile.launch', shot);
    expect(second.fleets.carrier!.movement).toBeTruthy();
    expect(second.time).toBe(start.time);
    expect(free(second)).toBe(2);
    expect(missiles(second)).toHaveLength(2);
  });

  it('uses researched speed for initial flight and subsequent guidance', () => {
    const s = world();
    s.players.p!.technologies = { completed: ['speed'] };
    const launched = ok(s, 'missile.launch', launch());
    const fleet = missiles(launched)[0]!;
    expect(launched.ordnance!.guidance![fleet.id]!.speed).toBe(288);
    expect(fleet.flight!.arrivesAt).toBeLessThan(missiles(ok(world(), 'missile.launch', launch()))[0]!.flight!.arrivesAt);
  });

  it('refuses a target out of range, unseen, friendly, or another missile', () => {
    const far = world();
    far.fleets.target!.location = 'C';
    far.sight = { world: 700, fleet: 700, radarScale: 1 };
    expect(act(far, 'missile.launch', launch())).toMatchObject({
      ok: false,
      code: 'E_OUT_OF_RANGE',
    });
    const blind = world();
    blind.sight = { world: 0, fleet: 0, radarScale: 1 };
    expect(act(blind, 'missile.launch', launch())).toMatchObject({
      ok: false,
      code: 'E_NO_TARGET',
    });
    const peace = world();
    setStance(peace, 'p', 'q', 'alliance');
    expect(act(peace, 'missile.launch', launch())).toMatchObject({
      ok: false,
      code: 'E_NOT_HOSTILE',
    });
    const neutral = world();
    expect(
      act(neutral, 'missile.launch', { planetId: 'A', squadronId: 'sq:p:1', targetPlanetId: 'C' }),
    ).toMatchObject({ ok: false, code: 'E_OUT_OF_RANGE' });
  });

  it.each(['targetFleetId', 'targetPlanetId'])('declares war once for a valid salvo at an identified neutral %s', key => {
    const s = world();
    setStance(s, 'p', 'q', 'peace');
    const order = { planetId: 'A', squadronId: 'sq:p:1', [key]: key === 'targetFleetId' ? 'target' : 'B', count: 2 };
    const r = act(s, 'missile.launch', order);
    if (!r.ok) throw new Error(r.code);
    expect(getStance(r.state, 'p', 'q')).toBe('war');
    expect(r.events.filter(e => e.type === 'diplomacy.changed')).toHaveLength(1);
    expect(missiles(r.state)).toHaveLength(2);
    expect(act(s, 'missile.launch', { ...order, count: 4 })).toMatchObject({ ok: false, code: 'E_NOT_ENOUGH' });
    expect(getStance(s, 'p', 'q')).toBe('peace');
  });

  it.each([null, 'q'])('accepts the same blind launch at coordinates regardless of owner (%s)', owner => {
    const s = world();
    s.sight = { world: 0, fleet: 0, radarScale: 1 };
    s.planets.B!.owner = owner;
    setStance(s, 'p', 'q', 'peace');
    if (!owner) delete s.fleets.target;
    const order = { planetId: 'A', squadronId: 'sq:p:1', targetPlanetId: 'B' };
    const r = act(s, 'missile.launch', order);
    if (!r.ok) throw new Error(r.code);
    const [rocket] = missiles(r.state);
    expect(rocket!.flight?.blindLaunch).toBe(true);
    expect(r.state.planets.A!.hangar![0]!.units[0]!.count).toBe(2);
    const view = visibleState(r.state, 'p', data);
    expect(view.fleets[rocket!.id]).toBeUndefined();
    expect(view.ordnance?.warheads?.[rocket!.id]).toBeUndefined();
    expect(r.events.filter(e => e.type === 'diplomacy.changed')).toEqual([]);
    const hit = advance(r.state, HOUR);
    expect(hit.state.planets.B!.buildings[0]!.hp).toBe(owner ? 400 : 500);
    expect(getStance(hit.state, 'p', 'q')).toBe(owner ? 'war' : 'peace');
    const declarations = hit.events.filter(e => e.type === 'diplomacy.changed');
    expect(declarations).toHaveLength(owner ? 1 : 0);
    if (owner) expect(declarations[0]!.payload).toEqual({ a: 'p', b: owner, stance: 'war', from: 'peace', cause: 'missile.impact' });
    expect(hit.events.filter(e => ['rocketMine.hit', 'rocketMine.detonated', 'fleet.destroyed'].includes(e.type))
      .every(e => (e.payload as { unobservedBy?: string }).unobservedBy === 'p')).toBe(true);
    const bursts = hit.events.filter(e => e.type === 'missile.burst');
    expect(bursts.some(e => (e.payload as { owner: string }).owner === 'p')).toBe(false);
    if (owner) expect(bursts).toMatchObject([
      { payload: { owner, point: { x: 200, y: 0 }, unit: 'cruise', outcome: 'impact' } },
    ]);
  });

  it.each(['peace', 'war', 'alliance'] as const)(
    'resolves the current occupant and diplomatic stance (%s) at blind impact', stance => {
      const s = world();
      s.sight = { world: 0, fleet: 0, radarScale: 1 };
      s.planets.B!.owner = null;
      const order = { planetId: 'A', squadronId: 'sq:p:1', targetPlanetId: 'B' };
      const launched = structuredClone(ok(s, 'missile.launch', order));
      setStance(launched, 'p', 'q', stance);
      const hit = advance(launched, HOUR);
      const declarations = hit.events.filter(e => e.type === 'diplomacy.changed');
      expect(declarations).toHaveLength(stance === 'peace' ? 1 : 0);
      expect(getStance(hit.state, 'p', 'q')).toBe(stance === 'alliance' ? 'alliance' : 'war');
      expect(hit.state.fleets.target!.units[0]!.hp ?? 400).toBe(stance === 'alliance' ? 400 : 300);
      expect(hit.state.planets.B!.buildings[0]!.hp).toBe(500);
    },
  );

  it('a hidden defender can intercept without reporting it to the firing player', () => {
    const s = world();
    s.sight = { world: 0, fleet: 0, radarScale: 1 };
    setStance(s, 'p', 'q', 'peace');
    s.fleets.target!.units = [{ unit: 'defense', count: 1 }];
    const r = advance(ok(s, 'missile.launch', { planetId: 'A', squadronId: 'sq:p:1', targetPlanetId: 'B' }), HOUR);
    expect(r.state.planets.B!.buildings[0]!.hp).toBe(500);
    expect(getStance(r.state, 'p', 'q')).toBe('peace');
    expect(r.events).toContainEqual({ type: 'rocketMine.intercepted',
      payload: expect.objectContaining({ playerId: 'q', unobservedBy: 'p' }) });
    const point = (r.events.find(e => e.type === 'missileDefense.fired')!.payload as { toPoint: unknown }).toPoint;
    expect(r.events.filter(e => e.type === 'missile.burst')).toMatchObject([
      { payload: { owner: 'q', point, unit: 'cruise', outcome: 'intercept' } },
    ]);
  });

  it.each([
    { route: 'enter', protects: 'planet', intercepted: true },
    { route: 'tick', protects: 'fleet', intercepted: true },
    { route: 'enter', protects: 'neither', intercepted: false },
  ])('neutral shuttle patrol on $route defending $protects intercepts=$intercepted', ({ route, protects, intercepted }) => {
    const s = world();
    s.sight = { world: 0, fleet: 0, radarScale: 0 };
    setStance(s, 'p', 'q', 'peace');
    if (protects !== 'planet') s.planets.B!.owner = null;
    if (protects !== 'fleet') delete s.fleets.target;
    const order = { planetId: 'A', squadronId: 'sq:p:1', targetPlanetId: 'B' };
    const launched = structuredClone(ok(s, 'missile.launch', order));
    const tick = route === 'tick';
    launched.strikes = [{
      id: 'patrol:q', owner: 'q', base: { kind: 'planet', id: 'B' }, squadronId: 'sq:q',
      units: [{ unit: 'interceptor', count: 1 }], target: { kind: 'point' },
      to: { x: 200, y: 0 }, departedAt: 0, arrivesAt: HOUR * 4, leg: 'patrol',
      patrol: { hours: 4, radius: tick ? 250 : 40, radar: true },
    }];
    if (tick) launched.scheduled.push({
      id: 'patrol-tick', at: 1000, seq: launched.scheduled.reduce((n, e) => Math.max(n, e.seq), 0) + 1, type: 'shuttle.patrol.tick', payload: { strikeId: 'patrol:q' },
    });
    const r = advance(launched, HOUR);
    const downed = r.events.filter(e => e.type === 'shuttle.missileDowned');
    expect(downed).toHaveLength(intercepted ? 1 : 0);
    if (intercepted) expect(downed[0]!.payload).toMatchObject({ owner: 'q', unobservedBy: 'p' });
    if (intercepted) expect(r.events.filter(e => e.type === 'missile.burst')).toMatchObject([
      { payload: { owner: 'q', unit: 'cruise', outcome: 'shuttle', point: { x: expect.any(Number), y: 0 } } },
    ]);
    expect(getStance(r.state, 'p', 'q')).toBe('peace');
    expect(r.events.some(e => e.type === 'rocketMine.detonated')).toBe(!intercepted);
  });

  it('a damaged port does not launch', () => {
    const s = world();
    s.planets.A!.buildings[0]!.hp = 10;
    expect(act(s, 'missile.launch', launch())).toMatchObject({ ok: false, code: 'E_PORT_DAMAGED' });
  });

  it('one impact per participant when two fleets and the world are hit together', () => {
    const w = world();
    w.fleets.another = { ...structuredClone(w.fleets.target!), id: 'another' };
    const s = ok(w, 'missile.launch', { planetId: 'A', squadronId: 'sq:p:1', targetPlanetId: 'B' });
    const id = missiles(s)[0]!.id;
    const events = advance(s, HOUR).events;
    expect(events.filter(e => e.type === 'rocketMine.hit')).toHaveLength(2);
    expect(events.filter(e => e.type === 'missile.burst').map(e => e.payload)).toEqual(
      ['p','q'].map(owner => ({ owner, missileId: id, unit: 'cruise', point: { x: 200, y: 0 }, outcome: 'impact' })),
    );
  });

  it.each([{ x: 320.5, intercepted: true }, { x: 321.5, intercepted: false }])(
    'checks terminal defense at the guided point with a defender at $x', ({ x, intercepted }) => {
      const start = world();
      start.planets.C!.position.x = x;
      start.fleets.guard = { ...start.fleets.target!, id: 'guard', location: 'C', units: [{ unit: 'defense', count: 1 }] };
      const launched = ok(start, 'missile.launch', launch());
      const eta = missiles(launched)[0]!.flight!.arrivesAt;
      const last = advance(launched, eta - HOUR / 60).state;
      const moving = ok(last, 'fleet.move', { fleetId: 'target', to: 'C' }, 'q');
      const hit = advance(moving, eta);
      const shots = hit.events.filter(e => e.type === 'missileDefense.fired');
      expect(shots).toHaveLength(intercepted ? 1 : 0);
      if (intercepted) expect(shots[0]!.payload).toMatchObject({ toPoint: { x: expect.closeTo(201, 4), y: 0 } });
      expect(hit.state.fleets.target!.units[0]!.hp ?? 400).toBe(intercepted ? 400 : 300);
    },
  );

  it('hits the fleet that stands still', () => {
    const s = ok(world(), 'missile.launch', launch());
    const fl = missiles(s)[0]!.flight!;
    const hit = advance(s, fl.arrivesAt).state;
    expect(missiles(hit)).toHaveLength(0);
    expect(hit.fleets.target!.units[0]!.hp).toBe(300);
  });

  it('homes on a fleet that moves away and hits it while it stays within range of the launch point', () => {
    const s = ok(world(), 'missile.launch', launch());
    const first = missiles(s)[0]!.flight!.arrivesAt;
    // The target slips 30 units further along the lane — still within 240 of A.
    s.fleets.target = {
      ...s.fleets.target!,
      location: null,
      edge: { from: 'B', to: 'C', t: 0.075 },
    };
    const r = advance(s, first + HOUR);
    expect(r.events.map((e) => e.type)).not.toContain('missile.missed');
    expect(r.events.filter(e => e.type === 'missile.burst')).toContainEqual({
      type: 'missile.burst',
      payload: expect.objectContaining({ owner: 'q', point: { x: 230, y: 0 }, outcome: 'impact' }),
    });
    expect(missiles(r.state)).toHaveLength(0);
    expect(r.state.fleets.target!.units[0]!.hp).toBe(300);
  });

  it('misses only when the target is beyond range from the launch point', () => {
    const s = ok(world(), 'missile.launch', launch());
    s.fleets.target = {
      ...s.fleets.target!,
      location: null,
      edge: { from: 'B', to: 'C', t: 0.25 },
    };
    const r = advance(s, HOUR);
    expect(r.events.map((e) => e.type)).toContain('missile.missed');
    expect(r.events.map((e) => e.type)).not.toContain('missile.burst');
    expect(missiles(r.state)).toHaveLength(0);
    expect(r.state.fleets.target!.units[0]!.hp).toBeUndefined();
    expect(r.state.ordnance?.guidance ?? {}).toEqual({});
  });

  it('never misses a world and wears its buildings', () => {
    const s = ok(world(), 'missile.launch', {
      planetId: 'A',
      squadronId: 'sq:p:1',
      targetPlanetId: 'B',
    });
    const hit = advance(s, HOUR).state;
    expect(hit.planets.B!.buildings[0]!.hp).toBeLessThan(500);
    expect(hit.fleets.target!.units[0]!.hp).toBe(300);
  });

  it.each([
    { planet: true, resonance: false, buildingHp: 200 },
    { planet: true, resonance: true, buildingHp: 200 },
    { planet: false, resonance: false, buildingHp: 500 },
    { planet: false, resonance: true, buildingHp: 200 },
  ])('separates building and fleet damage ($planet, $resonance)', ({ planet, resonance, buildingHp }) => {
    const s = world();
    s.planets.A!.hangar![0]!.units[0]!.unit = 'heavy';
    s.players.p!.technologies = { completed: resonance ? ['resonance'] : [] };
    const target = planet ? { targetPlanetId: 'B' } : { targetFleetId: 'target' };
    const hit = advance(ok(s, 'missile.launch', { planetId: 'A', squadronId: 'sq:p:1', ...target }), HOUR).state;
    expect(hit.fleets.target!.units[0]!.hp).toBe(300);
    expect(hit.planets.B!.buildings[0]!.hp).toBe(buildingHp);
  });

  it.each(['neutral', 'lane'])('does not relay a fleet hit to a %s world or a nearby world', (where) => {
    const s = world();
    s.players.p!.technologies = { completed: ['resonance'] };
    if (where === 'neutral') s.planets.B!.owner = null;
    else {
      s.fleets.target!.location = null;
      s.fleets.target!.edge = { from: 'A', to: 'B', t: 0.99 };
    }
    const hit = advance(ok(s, 'missile.launch', launch()), HOUR).state;
    expect(hit.fleets.target!.units[0]!.hp).toBe(300);
    expect(hit.planets.B!.buildings[0]!.hp).toBe(500);
  });

  it('launches from a carrier hold as well', () => {
    const s = world();
    s.fleets.carrier = {
      id: 'carrier',
      owner: 'p',
      location: 'A',
      movement: null,
      edge: null,
      units: [{ unit: 'ship', count: 1 }],
      traits: [],
      battleId: null,
      hangar: s.planets.A!.hangar,
    } as Fleet;
    s.planets.A!.hangar = [];
    const r = ok(s, 'missile.launch', {
      fleetId: 'carrier',
      squadronId: 'sq:p:1',
      targetFleetId: 'target',
    });
    expect(missiles(r)).toHaveLength(1);
    expect(r.fleets.carrier!.hangar![0]!.units[0]!.count).toBe(2);
  });

  it('a missile squadron does not fly shuttle orders and does not merge with shuttles', () => {
    const s = world();
    expect(
      act(s, 'shuttle.strike', { planetId: 'A', squadronId: 'sq:p:1', targetFleetId: 'target' }),
    ).toMatchObject({ ok: false, code: 'E_MISSILE_SQUADRON' });
    s.planets.A!.hangar!.push({ id: 'sq:p:2', units: [{ unit: 'interceptor', count: 1 }] });
    expect(
      act(s, 'shuttle.merge', { planetId: 'A', squadronId: 'sq:p:2', intoId: 'sq:p:1' }),
    ).toMatchObject({ ok: false, code: 'E_MISSILE_SQUADRON' });
    expect(
      act(s, 'missile.launch', { planetId: 'A', squadronId: 'sq:p:2', targetFleetId: 'target' }),
    ).toMatchObject({ ok: false, code: 'E_NOT_MISSILE' });
  });

  it('missiles in the hangar do not dry up the port: shuttles keep their fuel', () => {
    const s = world();
    s.planets.A!.hangar!.push({ id: 'sq:p:2', units: [{ unit: 'interceptor', count: 1 }] });
    const r = act(s, 'shuttle.strike', {
      planetId: 'A',
      squadronId: 'sq:p:2',
      targetFleetId: 'target',
    });
    expect(r).toMatchObject({ ok: true });
  });

  it('is identical across advance partitions', () => {
    const s = ok(world(), 'missile.launch', launch({ count: 2 }));
    s.fleets.target = {
      ...s.fleets.target!,
      location: null,
      edge: { from: 'B', to: 'C', t: 0.05 },
    };
    const whole = advance(s, HOUR).state;
    let step = s;
    for (let t = 7_000; t < HOUR; t += 7_000) step = advance(step, t).state;
    expect(advance(step, HOUR).state).toEqual(whole);
  });
});
