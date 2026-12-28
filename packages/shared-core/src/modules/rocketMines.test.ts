import { describe, expect, it } from 'vitest';
import { createKernel } from '../kernel/kernel';
import { createInitialState, type GameState } from '../state/gameState';
import { parseGameData } from '../data/schemas';
import { deepFreeze } from '../util/clone';
import { rocketMinesModule } from './rocketMines';
import { movementModule } from './movement';
import { minefieldModule } from './minefield';
import { visibleState } from '../state/visibility';
import { setStance } from '../state/diplomacy';
import { radarSignatures, radarSources, isVisibleTo, sightCircles } from '../state/visibility';
import { inRadius, isMissileFleet, isRocketMineFleet, rocketMinelayer } from '../state/ordnance';
import { fleetPositionAt } from '../state/fleetPosition';
import { shuttleModule } from './shuttle';
import { fleetOpsModule } from './fleetOps';
import type { GameModule } from '../kernel/module';
import { heroEffectsModule } from './heroEffects';

const HOUR = 3_600_000;
const data = parseGameData({
  version: '1',
  resources: ['metal'],
  factions: {},
  buildings: { zonal_aa: { name: 'Area Defense', cost: {}, buildTimeHours: 0, hp: 30, pointDefense: 90 } },
  events: {},
  units: {
    swarm_brood_mother: { faction: 'x', stats: { hp: 100, attack: 1, defense: 1, speed: 100 }, signature: 1 },
    ship: { faction: 'x', stats: { hp: 100, attack: 1, defense: 1, speed: 100 }, signature: 1 },
    light_guard: { faction: 'x', stats: { hp: 100, attack: 1, defense: 1, speed: 100, pointDefense: 1 } },
    guard: {
      faction: 'x',
      stats: { hp: 100, attack: 1, defense: 1, speed: 100, pointDefense: 90 },
    },
    // SM-3.7a: стоящая мина — отряд из этого юнита; `mine` даёт ей правила мины-отряда.
    rocket_mine: {
      faction: 'neutral',
      stats: { hp: 20, attack: 0, defense: 0, speed: 0 },
      signature: 0.1,
      traits: ['immobile', 'issued', 'mine', 'rocketMine'],
    },
    // SM-3.7b: летящая ракета — отряд из этого юнита; корпус и сигнатура — его.
    missile: {
      faction: 'neutral',
      stats: { hp: 12, attack: 0, defense: 0, speed: 0 },
      signature: 13,
      traits: ['immobile', 'issued', 'missile'],
    },
    // Челнок перехвата (SM-3.7b): патруль бьёт ракету, влетевшую в его круг. Ракета —
    // воздушная цель (SM-3.7d): её бьёт `shuttleDamage`, а не `attack`.
    interceptor: {
      faction: 'x',
      traits: ['shuttle'],
      stats: {
        attack: 40,
        shuttleDamage: 48,
        defense: 3,
        speed: 100,
        hp: 10,
        strikeRange: 180,
        patrolHours: 4,
        patrolRadius: 60,
      },
    },
    // Ударник без зенитного оружия: по кораблям бьёт, по ракете — нечем (SM-3.7d).
    striker: {
      faction: 'x',
      traits: ['shuttle'],
      stats: {
        attack: 60,
        defense: 3,
        speed: 100,
        hp: 10,
        strikeRange: 180,
        patrolHours: 4,
        patrolRadius: 60,
      },
    },
    // Контактная мина (SM-3.6) — в неё ракетная мина не целится.
    mine: {
      faction: 'neutral',
      stats: { hp: 20, attack: 0, defense: 0, speed: 0 },
      signature: 0.1,
      traits: ['immobile', 'issued', 'mine'],
    },
  },
  modules: {
    mine: {
      name: 'Rocket Mine',
      slot: 'utility',
      tag: 'horizontal',
      rarity: 'legendary',
      rocketMine: {
        armHours: 0.25,
        cooldownHours: 1,
        scanHours: 1 / 60,
        maxActive: 6,
        radarRange: 120,
        radarLevel: 3,
        sightRange: 20,
        detectionRange: 20,
        speed: 240,
        minFlightHours: 1 / 60,
        damage: 80,
        blastRadius: 10,
        mineSignature: 0.1,
        cost: { metal: 20 },
      },
    },
    // Контактный заградитель (SM-3.4): его мина в той же точке встаёт своим отрядом.
    contact: {
      name: 'Mine Layer',
      slot: 'weapon',
      tag: 'vertical',
      effects: { stats: { mineCharge: 3, mineHit: 0.2 } },
    },
  },
});
const kernel = createKernel([movementModule, rocketMinesModule]);
function world(): GameState {
  const s = createInitialState({ seed: 'rocket', version: { data: '1', manifest: '1' } });
  s.sight = { world: 0, fleet: 10, radarScale: 1 };
  for (const id of ['p', 'q', 'ally'])
    s.players[id] = {
      id,
      name: id,
      faction: 'x',
      status: 'active',
      resources: { metal: 200 },
    };
  for (const [id, x] of [
    ['A', 0],
    ['B', 400],
  ] as const)
    s.planets[id] = {
      id,
      owner: null,
      position: { x, y: 0 },
      resources: {},
      buildings: [],
      garrison: [],
      traits: [],
      links: [id === 'A' ? 'B' : 'A'],
    };
  s.fleets.layer = {
    id: 'layer',
    owner: 'p',
    location: null,
    movement: null,
    edge: { from: 'A', to: 'B', t: 0.5 },
    units: [{ unit: 'ship', count: 1, modules: ['mine'] }],
    traits: [],
  };
  s.fleets.target = {
    id: 'target',
    owner: 'q',
    location: null,
    movement: null,
    edge: { from: 'A', to: 'B', t: 0.7 },
    units: [{ unit: 'ship', count: 1 }],
    traits: [],
  };
  setStance(s, 'p', 'q', 'war');
  return s;
}
function act(s: GameState, type: string, payload: unknown, playerId = 'p') {
  return kernel.applyAction(
    s,
    { id: 's:p:1', playerId, type, payload, issuedAt: s.time },
    { now: s.time, data },
  );
}
function deploy(s = world(), mode: 'any' | 'confirmed' | 'carrier' = 'any') {
  const r = act(deepFreeze(structuredClone(s)), 'fleet.deployRocketMine', {
    fleetId: 'layer',
    mode,
  });
  if (!r.ok) throw new Error(r.code);
  return r.state;
}
function advance(s: GameState, now: number) {
  const r = kernel.advanceTo(s, { now, data });
  if (!r.ok) throw new Error(r.code);
  expect(r.failures).toEqual([]);
  expect(r.partial).toBeUndefined();
  return r.state;
}
function armed(s = world(), mode: 'any' | 'confirmed' | 'carrier' = 'any') {
  return advance(deploy(s, mode), HOUR / 4);
}
/** Стоящие ракетные мины — отряды во `fleets` (SM-3.7a). */
const mines = (s: GameState) => Object.values(s.fleets).filter((f) => isRocketMineFleet(f, data));
/** Летящие ракеты — тоже отряды во `fleets` (SM-3.7b). */
const missiles = (s: GameState) => Object.values(s.fleets).filter((f) => isMissileFleet(f, data));

describe('legendary rocket mine', () => {
  it('requires a fitted module and a parked real road, charges once, and takes time', () => {
    const s = world();
    const start = deploy(s);
    expect(s.ordnance).toBeUndefined();
    expect(start.players.p!.resources.metal).toBe(180);
    expect(mines(start)).toHaveLength(0);
    expect(start.ordnance!.installations).toHaveLength(1);
    expect(missiles(advance(start, HOUR / 4 - 1))).toHaveLength(0);
    s.fleets.layer!.units[0]!.modules = [];
    expect(act(s, 'fleet.deployRocketMine', { fleetId: 'layer', mode: 'any' })).toMatchObject({
      ok: false,
      code: 'E_NO_ROCKET_MINELAYER',
    });
    s.fleets.layer!.units[0]!.modules = ['mine'];
    // A content error must reject the action, not change the rules: a `rocket_mine` without
    // the shared `mine` trait would stand as a fighting fleet (Codex, #1499).
    const loose = {
      ...data,
      units: {
        ...data.units,
        rocket_mine: { ...data.units.rocket_mine!, traits: ['immobile', 'issued', 'rocketMine'] },
      },
    };
    const r = kernel.applyAction(
      s,
      {
        id: 's:p:1',
        playerId: 'p',
        type: 'fleet.deployRocketMine',
        payload: { fleetId: 'layer', mode: 'any' },
        issuedAt: s.time,
      },
      { now: s.time, data: loose },
    );
    expect(r).toMatchObject({ ok: false, code: 'E_NO_ROCKET_MINELAYER' });
    s.fleets.layer!.edge = null;
    s.fleets.layer!.location = 'A';
    expect(act(s, 'fleet.deployRocketMine', { fleetId: 'layer', mode: 'any' })).toMatchObject({
      ok: false,
      code: 'E_MINE_ROAD_REQUIRED',
    });
  });
  it('rejects forged ownership and invalid modes without exposing foreign mines', () => {
    for (const fleetId of ['target', 'missing', '__proto__']) {
      expect(act(world(), 'fleet.deployRocketMine', { fleetId, mode: 'any' })).toMatchObject({
        ok: false,
        code: 'E_NO_FLEET',
      });
    }
    expect(
      act(world(), 'fleet.deployRocketMine', { fleetId: 'layer', mode: 'omniscient' }),
    ).toMatchObject({ ok: false, code: 'E_BAD_PAYLOAD' });
    // Ни чужой флот, ни свой корабль, ни ключ прототипа — не мина.
    for (const mineId of ['missing', '__proto__', 'constructor', 'target', 'layer'])
      expect(act(world(), 'rocketMine.mode', { mineId, mode: 'any' })).toMatchObject({
        ok: false,
        code: 'E_NO_ROCKET_MINE',
      });
  });
  it('cancels unfinished installation when the carrier moves away', () => {
    const start = deploy();
    const moved = act(start, 'fleet.move', { fleetId: 'layer', to: 'A' });
    if (!moved.ok) throw new Error(moved.code);
    const end = advance(moved.state, HOUR / 4);
    expect(end.ordnance!.installations).toHaveLength(0);
    expect(mines(end)).toHaveLength(0);
    expect(missiles(end)).toHaveLength(0);
  });
  it('launches on an anonymous signal only in any-signal mode', () => {
    const any = armed();
    expect(mines(any)).toHaveLength(0);
    expect(any.ordnance!.controls ?? {}).toEqual({});
    expect(missiles(any)).toHaveLength(1);
    // Радар даёт только точку: ни id цели, ни её хозяина ракета не несёт.
    expect(JSON.stringify(missiles(any)[0])).not.toContain('target');
    const confirmed = armed(world(), 'confirmed');
    expect(mines(confirmed)).toHaveLength(1);
    expect(missiles(confirmed)).toHaveLength(0);
  });
  it('holds fire for an identified carrier, ignoring escorts and anonymous contacts', () => {
    const s = world();
    s.fleets.target!.edge!.t = 0.54;
    expect(missiles(armed(s,'carrier'))).toHaveLength(0);
    s.fleets.carrier={...structuredClone(world().fleets.target!),id:'carrier',units:[{unit:'swarm_brood_mother',count:1}]};
    expect(missiles(armed(s,'carrier'))).toHaveLength(0);
    s.fleets.carrier.edge!.t=0.545;
    expect(missiles(armed(s,'carrier'))).toHaveLength(1);
  });
  it('accepts own direct sight and current shared illumination, never stale memory', () => {
    const near = world();
    near.fleets.target!.edge!.t = 0.54;
    expect(missiles(armed(near, 'confirmed'))).toHaveLength(1);
    const shared = world();
    shared.fleets.spotter = {
      ...structuredClone(shared.fleets.target!),
      id: 'spotter',
      owner: 'ally',
    };
    setStance(shared, 'p', 'ally', 'alliance');
    expect(missiles(armed(shared, 'confirmed'))).toHaveLength(1);
    delete shared.fleets.spotter;
    shared.fog = { p: { B: { at: 0, owner: 'q', buildings: [], garrison: [] } } };
    expect(missiles(armed(shared, 'confirmed'))).toHaveLength(0);
  });
  it('does not borrow an ally radar range or trigger outside the mine radar', () => {
    const s = world();
    s.fleets.target!.edge!.t = 0.95;
    s.fleets.spotter = { ...structuredClone(s.fleets.target!), id: 'spotter', owner: 'ally' };
    setStance(s, 'p', 'ally', 'alliance');
    expect(missiles(armed(s, 'confirmed'))).toHaveLength(0);
  });
  it('hits at the scheduled time through shields and can be dodged', () => {
    const launch = armed();
    const m = missiles(launch)[0]!.flight!;
    expect(advance(launch, m.arrivesAt - 1).fleets.target!.units[0]!.hp).toBeUndefined();
    const hit = advance(launch, m.arrivesAt);
    expect(missiles(hit)).toHaveLength(0);
    expect(hit.fleets.target!.units[0]!.hp).toBe(20);
    launch.fleets.target!.edge!.t = 0.9;
    expect(advance(launch, m.arrivesAt).fleets.target!.units[0]!.hp).toBeUndefined();
  });
  it('homes on the fleet behind the signal: hits within radar plus the reserve, misses beyond', () => {
    // Решение владельца 2026-11-09: ракета мины идёт за целью; промах — только когда цель
    // дальше радиуса радара мины с запасом от точки пуска (здесь 120 × 1,5 = 180).
    const reserve = structuredClone(data);
    reserve.modules.mine!.rocketMine!.guidanceReserve = 0.5;
    const run = (s: GameState, now: number) => {
      const r = kernel.advanceTo(s, { now, data: reserve });
      if (!r.ok) throw new Error(r.code);
      return r;
    };
    const launch = run(deploy(), HOUR / 4).state;
    const m = missiles(launch)[0]!.flight!;
    // Цель ушла к t = 0,9 (160 от мины): в запасе — ракета догоняет и бьёт.
    launch.fleets.target!.edge!.t = 0.9;
    const hit = run(launch, m.arrivesAt + HOUR);
    expect(missiles(hit.state)).toHaveLength(0);
    expect(hit.state.fleets.target!.units[0]!.hp).toBe(20);
    // Цель у самого B (200 от мины): за запасом — промах без взрыва.
    launch.fleets.target!.edge!.t = 0.999;
    const miss = run(launch, m.arrivesAt + HOUR);
    expect(miss.events.map((e) => e.type)).toContain('missile.missed');
    expect(miss.state.fleets.target!.units[0]!.hp).toBeUndefined();
  });
  it('CORE-DMG-4: a hero psi zone over the blast point weighs on the hit fleet', () => {
    // Цель стоит на дороге A→B у B: `fleetNodeAt` относит её к провинции B, туда и светим.
    const withHeroes = createKernel([movementModule, rocketMinesModule, heroEffectsModule]);
    const hpAfter = (owner: string, step: { weakPoints?: number; evasion?: number }) => {
      const launch = armed();
      launch.heroes = {
        h: {
          id: 'h',
          owner,
          location: 'B',
          cooldowns: {},
          alive: true,
          activeReveals: [{ center: 'B', radius: 50, until: 10 * HOUR, ...step }],
        },
      };
      const at = missiles(launch)[0]!.flight!.arrivesAt;
      const r = withHeroes.advanceTo(launch, { now: at, data });
      if (!r.ok) throw new Error(r.code);
      return r.state.fleets.target!.units[0]!.hp;
    };
    expect(hpAfter('p', { weakPoints: 0.1 })).toBeCloseTo(100 - 80 * 1.1, 9);
    expect(hpAfter('q', { evasion: 0.25 })).toBeCloseTo(100 - 80 / 1.25, 9);
  });
  it('the blast spares mines in its radius: shuttles remove mines, not missiles (Codex, #1499)', () => {
    const s = world();
    // q's contact and rocket mines 4 from the target, well inside the blast radius of 10.
    for (const [id, unit] of [
      ['qmine', 'mine'],
      ['qrocket', 'rocket_mine'],
    ] as const)
      s.fleets[id] = {
        id,
        owner: 'q',
        location: null,
        movement: null,
        edge: { from: 'A', to: 'B', t: 0.71 },
        units: [{ unit, count: 1, ...(unit === 'rocket_mine' ? { modules: ['mine'] } : {}) }],
        traits: [],
      };
    // And q's own missile hanging at the same point (SM-3.7b): the blast spares it too.
    s.fleets.qmissile = {
      id: 'qmissile',
      owner: 'q',
      location: null,
      movement: null,
      edge: null,
      flight: { from: { x: 284, y: 0 }, to: { x: 284, y: 0 }, departedAt: 0, arrivesAt: 4 * HOUR },
      units: [{ unit: 'missile', count: 1, modules: ['mine'] }],
      traits: [],
    };
    const launch = armed(s);
    const m = missiles(launch).find((f) => f.owner === 'p')!.flight!;
    const hit = advance(launch, m.arrivesAt);
    expect(hit.fleets.target!.units[0]!.hp).toBe(20);
    expect(hit.fleets.qmine!.units[0]).not.toHaveProperty('hp');
    expect(hit.fleets.qrocket!.units[0]).not.toHaveProperty('hp');
    expect(hit.fleets.qmissile!.units[0]).not.toHaveProperty('hp');
  });
  it('allows point defense to destroy the missile before damage', () => {
    const s = world();
    s.fleets.target!.units = [{ unit: 'guard', count: 1 }];
    const launch = armed(s);
    const end = advance(launch, missiles(launch)[0]!.flight!.arrivesAt);
    expect(end.fleets.target!.units[0]!.hp).toBeUndefined();
    expect(missiles(end)).toHaveLength(0);
  });
  it('regular attack cannot intercept; a reloading anti-shuttle PD cannot fire either', () => {
    for (const unit of ['ship', 'guard']) {
      const s = world();
      s.fleets.target!.units = [{ unit, count: 1 }];
      s.fleets.target!.pdCooldownUntil = HOUR;
      const launch = armed(s);
      const end = advance(launch, missiles(launch)[0]!.flight!.arrivesAt);
      expect(end.fleets.target!.units[0]!.hp).toBe(20);
    }
  });
  it('intercepts in flight with the very same cooldown consumed by shuttle fire', () => {
    const s = world();
    s.fleets.target!.units = [{ unit: 'guard', count: 1 }];
    const launch = armed(s);
    const missile = missiles(launch)[0]!.flight!;
    const shot = advance(launch, launch.time + HOUR / 60);
    expect(shot.time).toBeLessThan(missile.arrivesAt);
    expect(missiles(shot)).toHaveLength(0);
    expect(shot.fleets.target!.pdCooldownUntil).toBe(shot.time + HOUR / 3);
    shot.planets.A!.position.x = 280;
    shot.strikes = [
      {
        id: 'shuttle:p:1',
        owner: 'p',
        base: { kind: 'planet', id: 'A' },
        squadronId: 'sq',
        units: [{ unit: 'ship', count: 1 }],
        target: { kind: 'fleet', id: 'target' },
        to: { x: 280, y: 0 },
        departedAt: shot.time,
        arrivesAt: 2 * HOUR,
        leg: 'out',
      },
    ];
    const both = createKernel([shuttleModule, rocketMinesModule]);
    const r = both.advanceTo(shot, { now: shot.time + HOUR / 60, data });
    if (!r.ok) throw new Error(r.code);
    expect(r.events.filter((e) => e.type === 'pd.fired')).toEqual([]);
    expect(r.state.strikes![0]!.units[0]!.hp).toBeUndefined();
    const ready = shot.fleets.target!.pdCooldownUntil!;
    const after = both.advanceTo(r.state, { now: ready + HOUR / 60, data });
    if (!after.ok) throw new Error(after.code);
    expect(after.events.filter(e => e.type === 'pd.fired')).toHaveLength(1);
    expect(after.state.fleets.target!.pdCooldownUntil).toBe(ready + HOUR / 3);
  });
  it('only the permissive mode spends a charge on a decoy and never damages allies', () => {
    const s = world();
    delete s.fleets.target;
    s.planets.C = {
      ...structuredClone(s.planets.B!),
      id: 'C',
      position: { x: 280, y: 0 },
      links: [],
    };
    s.heroes = {
      decoy: {
        id: 'decoy',
        owner: 'q',
        location: 'C',
        cooldowns: {},
        alive: true,
        activeDecoys: [{ at: 'C', until: HOUR, signature: 13 }],
      },
    };
    expect(missiles(armed(s, 'confirmed'))).toHaveLength(0);
    const launch = armed(s, 'any');
    expect(missiles(launch)[0]!.flight!.to).toEqual({ x: 280, y: 0 });
    launch.fleets.friend = {
      ...structuredClone(s.fleets.layer!),
      id: 'friend',
      owner: 'ally',
      edge: { from: 'A', to: 'B', t: 0.7 },
    };
    setStance(launch, 'p', 'ally', 'alliance');
    expect(
      advance(launch, missiles(launch)[0]!.flight!.arrivesAt).fleets.friend!.units[0]!.hp,
    ).toBeUndefined();
  });
  it('respects resources, a player-wide cooldown, and an active-charge limit', () => {
    const poor = world();
    poor.players.p!.resources.metal = 0;
    expect(act(poor, 'fleet.deployRocketMine', { fleetId: 'layer', mode: 'any' })).toMatchObject({
      code: 'E_INSUFFICIENT',
    });
    const s = deploy(world(), 'confirmed');
    s.fleets.second = { ...structuredClone(s.fleets.layer!), id: 'second' };
    expect(act(s, 'fleet.deployRocketMine', { fleetId: 'second', mode: 'any' })).toMatchObject({
      code: 'E_MINES_COOLDOWN',
    });
    s.ordnance!.cooldowns.p = 0;
    // Пять стоящих мин и одна ставится — шестая установка упирается в лимит.
    for (let n = 0; n < 5; n++)
      s.fleets[`m${n}`] = {
        id: `m${n}`,
        owner: 'p',
        location: null,
        movement: null,
        edge: { from: 'A', to: 'B', t: 0.1 + n / 10 },
        units: [{ unit: 'rocket_mine', count: 1, modules: ['mine'] }],
        traits: [],
      };
    expect(act(s, 'fleet.deployRocketMine', { fleetId: 'second', mode: 'any' })).toMatchObject({
      code: 'E_MINE_LIMIT',
    });
  });
  it('changing mode fires at most once and disarm invalidates pending timers', () => {
    const s = armed(world(), 'confirmed');
    const mineId = mines(s)[0]!.id;
    expect(act(s, 'rocketMine.mode', { mineId, mode: 'any' }, 'q')).toMatchObject({
      code: 'E_NO_ROCKET_MINE',
    });
    expect(act(s, 'rocketMine.disarm', { mineId }, 'q')).toMatchObject({
      code: 'E_NO_ROCKET_MINE',
    });
    const switched = act(s, 'rocketMine.mode', { mineId, mode: 'any' });
    if (!switched.ok) throw new Error(switched.code);
    expect(advance(switched.state, HOUR).fleets.target!.units[0]!.hp).toBe(20);
    const disarmed = act(s, 'rocketMine.disarm', { mineId });
    if (!disarmed.ok) throw new Error(disarmed.code);
    // Снятая мина уходит с карты как отработавшая, а не как потеря флота.
    expect(disarmed.events).toContainEqual({
      type: 'fleet.destroyed',
      payload: { fleetId: mineId, owner: 'p', spent: true },
    });
    const later = advance(disarmed.state, HOUR);
    expect(mines(later)).toEqual([]);
    expect(later.ordnance!.controls ?? {}).toEqual({});
    expect(disarmed.state.players.p!.resources.metal).toBe(180);
  });
  it('cannot finish installation without the module; stars scale the installed warhead', () => {
    const s = deploy();
    s.fleets.layer!.units[0]!.modules = [];
    expect(mines(advance(s, HOUR / 4))).toEqual([]);
    expect(missiles(advance(s, HOUR / 4))).toEqual([]);
    const starred = structuredClone(data);
    starred.sectorZeroStars.steps = [{ chance: 1, warrants: 1, bonus: 0.1, pity: 0 }];
    const carrier = world().fleets.layer!;
    carrier.units[0]!.moduleStars = { mine: 1 };
    expect(rocketMinelayer(carrier, starred)!.def.damage).toBe(88);
  });
  it('is identical after save/load and different advance partitions; never launches twice', () => {
    const start = deploy();
    const whole = advance(start, HOUR);
    const split = advance(JSON.parse(JSON.stringify(advance(start, HOUR / 4))), HOUR);
    expect(split).toEqual(whole);
    expect(whole.fleets.target!.units[0]!.hp).toBe(20);
  });
  it('hides stationary mines until close approach and strips private timers and controls', () => {
    const s = armed(world(), 'confirmed');
    const mineId = mines(s)[0]!.id;
    expect(visibleState(s, 'q', data).fleets[mineId]).toBeUndefined();
    expect(visibleState(s, 'q', data).ordnance).toBeUndefined();
    s.fleets.target!.edge!.t = 0.54;
    const near = visibleState(s, 'q', data);
    // Вблизи мина видна отрядом, но её режим, следующий скан и боевая часть — нет.
    expect(near.fleets[mineId]).toBeDefined();
    expect(near.ordnance).toBeUndefined();
    s.fleets.target!.edge!.t = 0.7;
    expect(visibleState(s, 'q', data).fleets[mineId]).toBeUndefined();
    // Хозяину — и мина, и её управление.
    expect(visibleState(s, 'p', data).ordnance!.controls?.[mineId]).toMatchObject({
      mode: 'confirmed',
      damage: 80,
    });
  });
  it('mine emissions are the smallest: only a nearby sensitive radar gets an anonymous S blip', () => {
    const s = armed(world(), 'confirmed');
    delete s.fleets.target;
    s.planets.sensor = {
      ...structuredClone(s.planets.A!),
      id: 'sensor',
      owner: 'q',
      position: { x: 210, y: 0 },
      links: [],
      buildings: [{ type: 'dish', level: 1, hp: 100 }],
    };
    const sensorData = parseGameData({
      ...data,
      buildings: { dish: { name: 'Dish', radarRange: 500, radarLevel: 3 } },
    });
    const mineOnly = structuredClone(s);
    delete mineOnly.fleets.layer;
    // Отметка мины-отряда привязана к её узлу дороги, как у контактной мины (SM-3.6).
    expect(radarSignatures(mineOnly, 'q', sensorData)).toEqual([
      { location: 'A', size: 'S', position: { x: 200, y: 0 } },
    ]);
    sensorData.buildings.dish!.radarLevel = 2;
    expect(radarSignatures(mineOnly, 'q', sensorData)).toEqual([]);
    sensorData.buildings.dish!.radarLevel = 3;
    mineOnly.planets.sensor!.position.x = 240;
    expect(radarSignatures(mineOnly, 'q', sensorData)).toEqual([]);
    expect(visibleState(mineOnly, 'q', sensorData).ordnance).toBeUndefined();
  });
  it('a mine provides real local sight', () => {
    const s = armed(world(), 'confirmed');
    s.fleets.target!.edge!.t = 0.54;
    expect(isVisibleTo(s, 'p', { fleetId: 'target' }, data)).toBe(true);
    expect(visibleState(s, 'p', data).fleets.target).toBeDefined();
  });

  // SM-3.7a: стоящая ракетная мина — неподвижный отряд, как контактная (SM-3.6).
  it('stands as a rocket_mine fleet at the carrier road point, doctrine and warhead kept apart', () => {
    const s = armed(world(), 'confirmed');
    const [mine] = mines(s);
    expect(mine).toMatchObject({
      owner: 'p',
      location: null,
      movement: null,
      edge: { from: 'A', to: 'B', t: 0.5 },
      units: [{ unit: 'rocket_mine', count: 1, modules: ['mine'] }],
    });
    expect(s.ordnance!.controls?.[mine!.id]).toMatchObject({ mode: 'confirmed', damage: 80 });
    // Цель в радаре: мина следит (каждую минуту её спрашивает `time.stop`), а не спит.
    expect(s.ordnance!.controls?.[mine!.id]?.watch).toBeGreaterThan(s.time);
    // Мина — отряд без приказов: ни хода (трейт `immobile`), ни повторной установки собой.
    expect(act(s, 'fleet.move', { fleetId: mine!.id, to: 'A' })).toMatchObject({
      code: 'E_FLEET_IMMOBILE',
    });
    expect(act(s, 'fleet.deployRocketMine', { fleetId: mine!.id, mode: 'any' })).toMatchObject({
      code: 'E_MINE_PASSIVE',
    });
    expect(rocketMinelayer(mine!, data)).toBeNull();
  });

  it('never aims at a mine — contact or rocket — even in the any-signal mode', () => {
    const s = world();
    s.fleets.target!.units = [{ unit: 'mine', count: 3 }];
    s.fleets.rival = {
      id: 'rival',
      owner: 'q',
      location: null,
      movement: null,
      edge: { from: 'A', to: 'B', t: 0.6 },
      units: [{ unit: 'rocket_mine', count: 1, modules: ['mine'] }],
      traits: [],
    };
    const end = armed(s, 'any');
    expect(missiles(end)).toHaveLength(0);
    expect(mines(end).filter((f) => f.owner === 'p')).toHaveLength(1);
  });

  it('a mine destroyed by someone else takes its controls with it', () => {
    const killer: GameModule = {
      id: 'killer',
      version: '1.0.0',
      setup(api) {
        api.onAction('test.kill', (action, h) => {
          const { fleetId } = action.payload as { fleetId: string };
          const owner = h.state.fleets[fleetId]!.owner;
          delete h.state.fleets[fleetId];
          h.emit('fleet.destroyed', { fleetId, owner });
        });
      },
    };
    const both = createKernel([movementModule, rocketMinesModule, killer]);
    const s = armed(world(), 'confirmed');
    const mineId = mines(s)[0]!.id;
    const r = both.applyAction(
      s,
      {
        id: 's:q:1',
        playerId: 'q',
        type: 'test.kill',
        payload: { fleetId: mineId },
        issuedAt: s.time,
      },
      { now: s.time, data },
    );
    if (!r.ok) throw new Error(r.code);
    expect(r.state.ordnance!.controls ?? {}).toEqual({});
  });

  it('a world saved before SM-3.7a/b — no controls, stale mines and missiles lists — still projects and deploys', () => {
    // A Sector Zero run snapshot outlives updates: its ordnance has the old shape.
    const old = world();
    old.ordnance = {
      serials: {},
      cooldowns: {},
      installations: [],
      // Before SM-3.7b a flying missile lived here; the list is read by nothing any more.
      missiles: [
        {
          id: 'rocketMine:p:8',
          owner: 'p',
          moduleId: 'mine',
          from: { x: 200, y: 0 },
          to: { x: 280, y: 0 },
          launchedAt: 0,
          arrivesAt: HOUR,
          damage: 80,
          hp: 12,
        },
      ],
      mines: [
        {
          id: 'rocketMine:p:9',
          owner: 'p',
          moduleId: 'mine',
          position: { x: 200, y: 0 },
          mode: 'any',
        },
      ],
    } as unknown as GameState['ordnance'];
    expect(() => visibleState(old, 'p', data)).not.toThrow();
    // The stale record reaches nobody, not even through the opponent's projection.
    expect(visibleState(old, 'q', data).ordnance).toBeUndefined();
    const placed = armed(old, 'confirmed');
    expect(mines(placed)).toHaveLength(1);
    expect(Object.keys(placed.ordnance!.controls!)).toEqual([mines(placed)[0]!.id]);
  });

  it('a contact mine laid at its point stands apart, and the rocket mine still launches (Codex, #1499)', () => {
    const k = createKernel([movementModule, minefieldModule, rocketMinesModule]);
    const step = (s: GameState, type: string, payload: unknown) => {
      const r = k.applyAction(
        s,
        { id: `s:p:${type}`, playerId: 'p', type, payload, issuedAt: s.time },
        { now: s.time, data },
      );
      if (!r.ok) throw new Error(r.code);
      return r.state;
    };
    const run = (s: GameState, now: number) => {
      const r = k.advanceTo(s, { now, data });
      if (!r.ok) throw new Error(r.code);
      expect(r.failures).toEqual([]);
      return r.state;
    };
    const s = world();
    s.fleets.layer!.units.push({ unit: 'ship', count: 1, modules: ['contact'] });
    s.fleets.target!.edge = { from: 'A', to: 'B', t: 0.95 }; // 180 от мины — вне её радара
    const rocket = run(
      step(s, 'fleet.deployRocketMine', { fleetId: 'layer', mode: 'any' }),
      HOUR / 4,
    );
    const both = run(step(rocket, 'fleet.layMines', { fleetId: 'layer' }), HOUR / 2);
    expect(mines(both).map((f) => f.units)).toEqual([
      [{ unit: 'rocket_mine', count: 1, modules: ['mine'] }],
    ]);
    expect(
      Object.values(both.fleets).filter((f) => f.units.some((st) => st.unit === 'mine')),
    ).toHaveLength(1);
    // Цель входит в радар — ракетная мина, не испорченная соседкой, пускает ракету. Входит
    // ходом, а не правкой состояния: спящая мина узнаёт о подходе из нового отрезка пути.
    const moving = k.applyAction(
      both,
      {
        id: 's:q:move',
        playerId: 'q',
        type: 'fleet.move',
        payload: { fleetId: 'target', to: 'A' },
        issuedAt: both.time,
      },
      { now: both.time, data },
    );
    if (!moving.ok) throw new Error(moving.code);
    // 60 единиц до края радара на скорости 100 — 36 минут.
    const launched = run(moving.state, HOUR / 2 + 0.6 * HOUR + 60_000);
    expect(missiles(launched)).toHaveLength(1);
    expect(mines(launched)).toHaveLength(0);
  });

  it("is its owner's radar: a contact beyond its sight shows as a blip", () => {
    const s = armed(world(), 'confirmed');
    // Цель в 80 от мины: дальше её глаза (20), но в её радаре (120).
    expect(isVisibleTo(s, 'p', { fleetId: 'target' }, data)).toBe(false);
    expect(radarSignatures(s, 'p', data)).toContainEqual(
      expect.objectContaining({ position: { x: 280, y: 0 } }),
    );
  });
});

// Пустой поиск — целый шаг мира. Мина не ищет цель в минуты, когда к её радару заведомо
// никто не подойдёт, и ловит подход в ту же минуту, что и поиск каждую минуту.
describe('a rocket mine skips the minutes nobody can reach its radar', () => {
  const MIN = 60_000;
  const RADAR = 120;
  /** Мина в 200 от A и B, третий мир C в 800: дорога C→B→A проходит мимо мины. */
  function road(): GameState {
    const s = world();
    s.planets.B!.links = ['A', 'C'];
    s.planets.C = { ...s.planets.B!, id: 'C', position: { x: 800, y: 0 }, links: ['B'] };
    return s;
  }
  const scans = (s: GameState) => s.scheduled.filter((e) => e.type === 'rocketMine.scan');
  const order = (s: GameState, to: string, at: number) => {
    const moved = act(advance(s, at), 'fleet.move', { fleetId: 'target', to }, 'q');
    if (!moved.ok) throw new Error(moved.code);
    return moved.state;
  };
  /** Эталон: мина, ищущая каждую минуту, нашла бы цель в первую минуту своей сетки
   *  (`armedAt + k·минута`), когда цель в радиусе радара. Цель идёт тем же маршрутом в мире
   *  без мины — её ход от мины не зависит. */
  const perMinute = (s: GameState, armedAt: number, until: number): number | null => {
    const [mine] = mines(s);
    const at = fleetPositionAt(s, mine!, s.time)!;
    let ghost = structuredClone(s);
    delete ghost.fleets[mine!.id];
    delete ghost.ordnance!.controls![mine!.id];
    ghost.scheduled = ghost.scheduled.filter((e) => e.type !== 'rocketMine.scan');
    for (let t = armedAt + Math.ceil((s.time - armedAt) / MIN) * MIN; t <= until; t += MIN) {
      ghost = advance(ghost, Math.max(t, ghost.time));
      const p = fleetPositionAt(ghost, ghost.fleets.target!, t)!;
      if ((p.x - at.x) ** 2 + (p.y - at.y) ** 2 <= RADAR * RADAR) return t;
    }
    return null;
  };

  it('sleeps while nobody can reach the radar: one pending search, hours ahead', () => {
    const s = road();
    s.fleets.target!.edge = { from: 'A', to: 'B', t: 0.95 }; // 180 от мины, стоит
    const placed = armed(s);
    expect(scans(placed)).toHaveLength(1);
    // Поиск при взводе пуст; следующий — не дальше шести часов вперёд (страховочный предел).
    expect(placed.ordnance!.controls![mines(placed)[0]!.id]!.nextScanAt).toBe(
      HOUR / 4 + MIN + 6 * HOUR,
    );
    expect(missiles(advance(placed, 3 * HOUR))).toHaveLength(0);
  });

  it('keeps watching every minute while a world sits inside the radar: fleets appear there', () => {
    const s = road();
    s.fleets.target!.edge = { from: 'A', to: 'B', t: 0.95 };
    s.planets.D = { ...s.planets.A!, id: 'D', position: { x: 250, y: 60 }, links: [] };
    const placed = armed(s);
    const control = placed.ordnance!.controls![mines(placed)[0]!.id]!;
    expect(control.watch).toBe(HOUR / 4 + MIN);
    expect(control.nextScanAt).toBeUndefined();
    expect(scans(placed)).toHaveLength(0);
  });

  it('launches on the very minute a per-minute search would, whenever the approach starts', () => {
    // Старт цели, миг приказа (не на минуте сетки) и куда идёт: подход, подход через узел
    // (у B начинается новый отрезок) и уход прочь.
    const cases = [
      { from: 'A', to: 'B', t: 0.95, at: HOUR / 4 + 7 * MIN + 13_000, dest: 'A' },
      { from: 'A', to: 'B', t: 0.99, at: HOUR / 2 + 1, dest: 'A' },
      { from: 'A', to: 'B', t: 0.9, at: HOUR / 4 + 30 * MIN, dest: 'A' },
      { from: 'B', to: 'C', t: 0.5, at: HOUR, dest: 'A' },
      { from: 'A', to: 'B', t: 0.96, at: HOUR / 4 + 59_999, dest: 'C' },
    ];
    for (const c of cases) {
      const s = road();
      s.fleets.target!.edge = { from: c.from, to: c.to, t: c.t };
      const moving = order(armed(s), c.dest, c.at);
      const until = c.at + 12 * HOUR;
      const expected = perMinute(moving, HOUR / 4, until);
      const done = kernel.advanceTo(moving, { now: until, data });
      if (!done.ok) throw new Error(done.code);
      // Ракета к `until` уже могла попасть и уйти с карты — миг пуска стоит в её id.
      const launched = done.events.find((e) => e.type === 'rocketMine.launched');
      const missileId = (launched?.payload as { missileId?: string } | undefined)?.missileId;
      const launchedAt = missileId ? Number(/^fleet:missile:(\d+):/.exec(missileId)![1]) : null;
      expect(launchedAt, JSON.stringify(c)).toBe(expected);
      if (c.dest === 'C') expect(expected).toBeNull();
      else expect(expected).not.toBeNull();
    }
  });
});

// Следящая мина (`watch`): рядом с ней чужой отряд, и минуты её сетки проверяет хук
// `time.stop`. Мир останавливается только в минуту, когда поиск найдёт цель, — в ту же
// минуту, что у поиска каждую минуту, — и без шага мира на каждую пустую минуту.
describe('a watching mine stops the world only on the minute it finds a target', () => {
  const MIN = 60_000;
  const control = (s: GameState) => s.ordnance!.controls![mines(s)[0]!.id]!;
  type Events = readonly { type: string; payload: unknown }[];
  /** Миг пуска стоит в id ракеты: к концу хода она уже могла попасть и уйти с карты. */
  const launchedAt = (events: Events): number | null => {
    const launched = events.find((e) => e.type === 'rocketMine.launched');
    const id = (launched?.payload as { missileId?: string } | undefined)?.missileId;
    return id ? Number(/^fleet:missile:(\d+):/.exec(id)![1]) : null;
  };
  /** Ход мира к `now` кусками по `chunk` (или одним), со всеми событиями. */
  const run = (s: GameState, now: number, chunk = Infinity) => {
    const events: { type: string; payload: unknown }[] = [];
    let cur = s;
    while (cur.time < now) {
      const r = kernel.advanceTo(cur, { now: Math.min(now, cur.time + chunk), data });
      if (!r.ok) throw new Error(r.code);
      expect(r.failures).toEqual([]);
      events.push(...r.events);
      cur = r.state;
    }
    return { state: cur, events };
  };

  it('a hostile fleet it cannot identify: one world step for the hour, not sixty', () => {
    const s = armed(world(), 'confirmed'); // цель в 80 от мины, глаз мины — 20
    expect(control(s).watch).toBe(HOUR / 4 + MIN);
    const r = run(s, HOUR / 4 + HOUR);
    expect(r.events.filter((e) => e.type === 'time.advanced')).toHaveLength(1);
    expect(r.events.some((e) => e.type === 'time.stopped')).toBe(false);
    expect(missiles(r.state)).toHaveLength(0);
    expect(r.state.scheduled.filter((e) => e.type === 'rocketMine.scan')).toHaveLength(0);
  });

  it('war on a fleet in plain sight: launches on the first minute of its grid after it', () => {
    const near = world();
    near.fleets.target!.edge!.t = 0.54; // 16 от мины — в её глазу
    setStance(near, 'p', 'q', 'peace');
    const declared = HOUR / 2 + 17_345;
    const watching = advance(armed(near, 'confirmed'), declared);
    expect(missiles(watching)).toHaveLength(0);
    expect(control(watching).watch).toBeDefined();
    const war = structuredClone(watching);
    setStance(war, 'p', 'q', 'war');
    // Сетка мины — от взвода (HOUR/4) по минуте.
    const expected = HOUR / 4 + Math.ceil((declared - HOUR / 4) / MIN) * MIN;
    expect(launchedAt(run(war, HOUR).events)).toBe(expected);
  });

  it('a scout brings the target into sight: same minute as a per-minute search, any partition', () => {
    const s = world();
    s.fleets.scout = {
      id: 'scout',
      owner: 'p',
      location: 'A',
      movement: null,
      edge: null,
      units: [{ unit: 'ship', count: 1 }],
      traits: [],
    };
    const ordered = act(advance(armed(s, 'confirmed'), HOUR / 4 + 13_000), 'fleet.move', {
      fleetId: 'scout',
      to: 'B',
    });
    if (!ordered.ok) throw new Error(ordered.code);
    const start = ordered.state;
    expect(control(start).watch).toBeDefined();
    // Эталон: тот же мир без мины, по минуте сетки; первая минута, когда цель опознана.
    const target = fleetPositionAt(start, start.fleets.target!, start.time)!;
    let ghost = structuredClone(start);
    delete ghost.fleets[mines(ghost)[0]!.id];
    let expected: number | null = null;
    for (let t = HOUR / 4 + MIN; t <= 6 * HOUR && expected === null; t += MIN) {
      if (t <= ghost.time) continue;
      ghost = advance(ghost, t);
      if (sightCircles(ghost, 'p', data).some((c) => inRadius(target, c, c.identify))) expected = t;
    }
    expect(expected).not.toBeNull();
    for (const chunk of [Infinity, 7 * MIN + 1234, MIN]) {
      expect(launchedAt(run(start, 6 * HOUR, chunk).events), String(chunk)).toBe(expected);
    }
  });

  it('falls asleep again once nobody can reach its radar', () => {
    const s = armed(world(), 'confirmed');
    expect(control(s).watch).toBeDefined();
    const leaving = act(advance(s, HOUR / 2), 'fleet.move', { fleetId: 'target', to: 'B' }, 'q');
    if (!leaving.ok) throw new Error(leaving.code);
    const gone = run(leaving.state, 3 * HOUR).state;
    expect(control(gone).watch).toBeUndefined();
    expect(control(gone).nextScanAt).toBeGreaterThan(gone.time);
    expect(gone.scheduled.filter((e) => e.type === 'rocketMine.scan')).toHaveLength(1);
  });
});

// SM-3.7b: летящая ракета — отряд без приказов («Ракета тоже является отрядом. Только его
// невозможно контролировать», решение владельца 2026-09-30); полёт по прямой, обычный туман
// (резолюция 2026-10-06); сбивают её ПРО и челноки, корабли — нет.
describe('a flying missile is a fleet without orders (SM-3.7b)', () => {
  it('flies straight from the mine to the point; its id names no owner; the warhead stays apart', () => {
    const launch = armed();
    const [m] = missiles(launch);
    expect(m).toMatchObject({
      owner: 'p',
      location: null,
      movement: null,
      units: [{ unit: 'missile', count: 1, modules: ['mine'] }],
      flight: { from: { x: 200, y: 0 }, to: { x: 280, y: 0 }, departedAt: HOUR / 4 },
    });
    expect(m!.id).toMatch(/^fleet:missile:\d+:\d+$/);
    expect(launch.ordnance!.warheads).toEqual({ [m!.id]: 80 });
    const fl = m!.flight!;
    expect(fleetPositionAt(launch, m!, (fl.departedAt + fl.arrivesAt) / 2)).toEqual({
      x: 240,
      y: 0,
    });
    // Приказов нет: ни хода (стоянки, от которой строят маршрут, у ракеты нет), ни своей мины.
    expect(act(launch, 'fleet.move', { fleetId: m!.id, to: 'A' })).toMatchObject({
      code: 'E_FLEET_BUSY',
    });
    expect(act(launch, 'fleet.deployRocketMine', { fleetId: m!.id, mode: 'any' })).toMatchObject({
      code: 'E_MISSILE_PASSIVE',
    });
    // Попала — ушла с карты израсходованной, вместе с боевой частью.
    const r = kernel.advanceTo(launch, { now: fl.arrivesAt, data });
    if (!r.ok) throw new Error(r.code);
    expect(r.events).toContainEqual({
      type: 'fleet.destroyed',
      payload: { fleetId: m!.id, owner: 'p', spent: true },
    });
    expect(missiles(r.state)).toEqual([]);
    expect(r.state.ordnance!.warheads ?? {}).toEqual({});
  });

  it('passes the ordinary fog: a blind target sees nothing, eyes see it whole, a radar a blip', () => {
    const launch = armed();
    const m = missiles(launch)[0]!;
    // Цель без глаз на ракету о ней не знает: ни отряда, ни отметки, ни id где-либо.
    expect(isVisibleTo(launch, 'q', { fleetId: m.id }, data)).toBe(false);
    expect(JSON.stringify(visibleState(launch, 'q', data))).not.toContain(m.id);
    // Пуск поднял счётчики id флотов и таймеров, но до цели они не доезжают: прирост без
    // нового в обзоре выдал бы пуск, а поминутный шаг полёта — саму ракету (Codex на #1503).
    expect(launch.fleetSeq).toBeGreaterThan(0);
    expect(launch.scheduleSeq).toBeGreaterThan(0);
    expect(visibleState(launch, 'q', data)).not.toHaveProperty('fleetSeq');
    expect(visibleState(launch, 'q', data)).not.toHaveProperty('scheduleSeq');
    // Влетела в глаза цели (обзор 10) — видна целиком, с хозяином; боевая часть — нет.
    const fl = m.flight!;
    const close = advance(launch, fl.departedAt + 0.95 * (fl.arrivesAt - fl.departedAt));
    const seen = visibleState(close, 'q', data);
    expect(seen.fleets[m.id]).toMatchObject({ owner: 'p', flight: { to: { x: 280, y: 0 } } });
    expect(seen.ordnance).toBeUndefined();
    // Хозяину — и боевая часть; союзнику — нет.
    expect(visibleState(launch, 'p', data).ordnance!.warheads).toEqual({ [m.id]: 80 });
    setStance(launch, 'p', 'ally', 'alliance');
    expect(visibleState(launch, 'ally', data).ordnance).toBeUndefined();
    // Под одним радаром — безымянная отметка в точке полёта, крупная по сигнатуре ракеты.
    const radar = structuredClone(launch);
    delete radar.fleets.layer;
    radar.planets.sensor = {
      ...structuredClone(radar.planets.A!),
      id: 'sensor',
      owner: 'q',
      position: { x: 200, y: 300 },
      links: [],
      buildings: [{ type: 'dish', level: 1, hp: 100 }],
    };
    const sensorData = parseGameData({
      ...data,
      buildings: { dish: { name: 'Dish', radarRange: 500, radarLevel: 1 } },
    });
    expect(radarSignatures(radar, 'q', sensorData)).toEqual([
      { location: 'A', size: 'L', position: { x: 200, y: 0 } },
    ]);
    expect(visibleState(radar, 'q', sensorData).fleets[m.id]).toBeUndefined();
    // Площадка крепости в 10 от ракеты отметку не якорит: проекция прячет её от того, кто её
    // не видел, а id в отметке выдал бы площадку (замечание Codex на #1503).
    radar.planets.fork1 = {
      ...structuredClone(radar.planets.A!),
      id: 'fork1',
      owner: null,
      position: { x: 210, y: 0 },
      links: [],
      buildings: [],
      fork: { province: 'A', trail: 0 },
    };
    const blips = visibleState(radar, 'q', sensorData).signatures;
    expect(blips).toEqual([{ location: 'A', size: 'L', position: { x: 200, y: 0 } }]);
    expect(JSON.stringify(visibleState(radar, 'q', sensorData))).not.toContain('fork1');
  });

  it('is no radar either, whatever radar the data gives it (Codex, #1503)', () => {
    const launch = armed();
    const m = missiles(launch)[0]!;
    // Радар у юнита ракеты и у модуля заградителя: правило «не радар» держит код, а не данные.
    const layerId = m.units[0]!.modules![0]!;
    const layer = data.modules[layerId]!;
    const radarData = parseGameData({
      ...data,
      units: { ...data.units, missile: { ...data.units.missile!, radarRange: 500, radarLevel: 3 } },
      modules: {
        ...data.modules,
        [layerId]: {
          ...layer,
          effects: { ...layer.effects, stats: { ...layer.effects.stats, radarRange: 300 } },
        },
      },
    });
    const without = structuredClone(launch);
    delete without.fleets[m.id];
    expect(radarSources(launch, 'p', radarData)).toEqual(radarSources(without, 'p', radarData));
  });

  it('is no eye: its owner sees neither a mine nor a ship through it', () => {
    const launch = armed();
    const m = missiles(launch)[0]!;
    // Чужая мина в 4 от ракеты: глаз у ракеты нет, корабля p рядом нет — мина скрыта.
    launch.fleets.qmine = {
      id: 'qmine',
      owner: 'q',
      location: null,
      movement: null,
      edge: { from: 'A', to: 'B', t: 0.51 },
      units: [{ unit: 'mine', count: 1 }],
      traits: [],
    };
    delete launch.fleets.layer;
    expect(fleetPositionAt(launch, m, launch.time)).toEqual({ x: 200, y: 0 });
    expect(isVisibleTo(launch, 'p', { fleetId: 'qmine' }, data)).toBe(false);
    expect(visibleState(launch, 'p', data).fleets.qmine).toBeUndefined();
    // И корабль у конца полёта ей не виден: ракета летит, а не смотрит. Пост q стоит на узле
    // C в 2 от точки ракеты на 95% пути — будь ракета глазом, узел был бы опознан.
    launch.planets.C = {
      ...structuredClone(launch.planets.A!),
      id: 'C',
      position: { x: 278, y: 0 },
      links: [],
    };
    launch.fleets.post = {
      ...structuredClone(launch.fleets.target!),
      id: 'post',
      location: 'C',
      edge: null,
    };
    const fl = m.flight!;
    const close = advance(launch, fl.departedAt + 0.95 * (fl.arrivesAt - fl.departedAt));
    expect(isVisibleTo(close, 'p', { fleetId: 'post' }, data)).toBe(false);
    expect(visibleState(close, 'p', data).fleets.post).toBeUndefined();
  });

  it('a mine never aims at a missile — the warhead is for ships', () => {
    const s = world();
    s.fleets.target!.edge = { from: 'A', to: 'B', t: 0.95 }; // 180 от мины — вне её радара
    // Чужая ракета пересекает радар мины.
    s.fleets.incoming = {
      id: 'incoming',
      owner: 'q',
      location: null,
      movement: null,
      edge: null,
      flight: {
        from: { x: 260, y: 30 },
        to: { x: 260, y: -30 },
        departedAt: 0,
        arrivesAt: 4 * HOUR,
      },
      units: [{ unit: 'missile', count: 1, modules: ['mine'] }],
      traits: [],
    };
    const end = armed(s, 'any');
    expect(missiles(end).filter((f) => f.owner === 'p')).toEqual([]);
    expect(mines(end).filter((f) => f.owner === 'p')).toHaveLength(1);
  });

  it('a shuttle patrol shoots it down in its circle; the target is never hit', () => {
    const launch = armed();
    const m = missiles(launch)[0]!;
    // Патруль q висит над (250, 0) кругом 40: носитель p (200) вне круга, ракета войдёт.
    launch.strikes = [
      {
        id: 'strike:q:1',
        owner: 'q',
        base: { kind: 'planet', id: 'B' },
        squadronId: 'sq:q:1',
        units: [{ unit: 'interceptor', count: 2 }],
        target: { kind: 'point' },
        to: { x: 250, y: 0 },
        departedAt: launch.time,
        arrivesAt: launch.time + 4 * HOUR,
        leg: 'patrol',
        patrol: { hours: 4, radius: 40 },
      },
    ];
    const clock: GameModule = {
      id: 'clock',
      version: '1.0.0',
      setup(api) {
        api.onAction('test.patrolTick', (action, h) => {
          const { at } = action.payload as { at: number };
          h.schedule(at, 'shuttle.patrol.tick', { strikeId: 'strike:q:1' });
        });
      },
    };
    const k = createKernel([movementModule, rocketMinesModule, shuttleModule, clock]);
    // Тик через 5 минут полёта: ракета в (220, 0), в 30 от центра круга.
    const tick = k.applyAction(
      launch,
      {
        id: 's:q:1',
        playerId: 'q',
        type: 'test.patrolTick',
        payload: { at: launch.time + 5 * 60_000 },
        issuedAt: launch.time,
      },
      { now: launch.time, data },
    );
    if (!tick.ok) throw new Error(tick.code);
    const r = k.advanceTo(tick.state, { now: m.flight!.arrivesAt, data });
    if (!r.ok) throw new Error(r.code);
    expect(r.failures).toEqual([]);
    expect(r.events).toContainEqual(
      expect.objectContaining({
        type: 'shuttle.hit',
        payload: expect.objectContaining({ targetId: m.id }),
      }),
    );
    expect(missiles(r.state)).toEqual([]);
    expect(r.state.ordnance!.warheads ?? {}).toEqual({});
    expect(r.events.map((e) => e.type)).not.toContain('rocketMine.hit');
    expect(r.state.fleets.target!.units[0]!.hp).toBeUndefined();
    // Сбитая ракета уходит отработавшей, как после попадания: «флот уничтожен» о ней не
    // пишется, конец объявляет своя строка — хозяину ракеты и хозяину челноков.
    expect(r.events).toContainEqual({
      type: 'fleet.destroyed',
      payload: { fleetId: m.id, owner: 'p', spent: true },
    });
    expect(r.events).toContainEqual({
      type: 'shuttle.missileDowned',
      payload: { owner: 'q', playerId: 'p', missileId: m.id },
    });
    // И юнитом она не «гибнет», как и под ПРО: `unit.died` засчитал бы её потерей и
    // убийством в счёте PvE, трофеях и опыте героя (замечание Codex на #1503).
    expect(r.events.map((e) => e.type)).not.toContain('unit.died');
  });

  // SM-3.7d (решение владельца 2026-10-14): ракета — воздушная цель, а патруль бьёт её и в
  // момент влёта в круг, не дожидаясь своего тика.
  describe('патруль и ракета (SM-3.7d)', () => {
    const patrolOver = (
      s: GameState,
      unit: string,
      at: { x: number; y: number },
      radius: number,
    ) => {
      s.strikes = [
        {
          id: 'strike:q:1',
          owner: 'q',
          base: { kind: 'planet', id: 'B' },
          squadronId: 'sq:q:1',
          units: [{ unit, count: 2 }],
          target: { kind: 'point' },
          to: at,
          departedAt: s.time,
          arrivesAt: s.time + 4 * HOUR,
          leg: 'patrol',
          patrol: { hours: 4, radius },
        },
      ];
      return s;
    };
    const fly = (s: GameState, until: number) => {
      const k = createKernel([movementModule, rocketMinesModule, shuttleModule]);
      const r = k.advanceTo(s, { now: until, data });
      if (!r.ok) throw new Error(r.code);
      expect(r.failures).toEqual([]);
      return r;
    };

    it('влёт в круг — выстрел сразу, без тика патруля', () => {
      const launch = armed();
      const m = missiles(launch)[0]!;
      // Круг 40 над (250, 0): пуск (200, 0) снаружи, путь к (280, 0) входит в круг.
      const r = fly(patrolOver(launch, 'interceptor', { x: 250, y: 0 }, 40), m.flight!.arrivesAt);
      expect(r.events).toContainEqual({
        type: 'shuttle.missileDowned',
        payload: { owner: 'q', playerId: 'p', missileId: m.id },
      });
      expect(r.events.map((e) => e.type)).not.toContain('shuttle.patrol.tick');
      expect(r.events.map((e) => e.type)).not.toContain('rocketMine.hit');
    });

    it('влёт на последнем отрезке до цели — выстрел до попадания (Codex на #1644)', () => {
      const launch = armed();
      const m = missiles(launch)[0]!;
      // Шаг полёта — минута (4 ед.), последний шаг в (276, 0), цель (280, 0). Круг 4 над
      // (282, 0) накрывает цель, но не точку последнего шага: в круг ракета входит только на
      // отрезке, который до попадания уже не объявлялся шагом.
      const r = fly(patrolOver(launch, 'interceptor', { x: 282, y: 0 }, 4), m.flight!.arrivesAt);
      expect(r.events).toContainEqual({
        type: 'shuttle.missileDowned',
        payload: { owner: 'q', playerId: 'p', missileId: m.id },
      });
      expect(r.events.map((e) => e.type)).not.toContain('rocketMine.hit');
      expect(r.events.map((e) => e.type)).not.toContain('rocketMine.detonated');
    });

    it.each([{ x: 220.5, intercepted: true }, { x: 221.5, intercepted: false }])(
      'carrier-only mine follows a moving Brood Mother into the final patrol check at $x',
      ({ x, intercepted }) => {
        const s = world();
        const target = s.fleets.target!;
        target.edge!.t = 0.54;
        target.units = [{ unit: 'swarm_brood_mother', count: 1 }];
        // A closer escort is also identified, but must not attract the carrier-only shot.
        s.fleets.escort = { ...world().fleets.target!, id: 'escort', edge: { from: 'A', to: 'B', t: 0.53 } };
        const launch = armed(s, 'carrier');
        const missile = missiles(launch)[0]!;
        expect(launch.ordnance!.guidance![missile.id]!.fleetId).toBe('target');
        // The last 30 seconds take the Mother from x=216 to x≈216.83. Only one
        // of the two patrol circles is crossed, and only on the corrected leg.
        const eta = missile.flight!.arrivesAt;
        const moving = act(advance(launch, eta - HOUR / 120), 'fleet.move', { fleetId: 'target', to: 'B' }, 'q');
        if (!moving.ok) throw new Error(moving.code);
        const resume: GameState = JSON.parse(JSON.stringify(moving.state));
        const result = fly(patrolOver(resume, 'interceptor', { x, y: 0 }, 4), eta);
        expect(result.events.filter(e => e.type === 'shuttle.missileDowned')).toHaveLength(intercepted ? 1 : 0);
        expect(result.state.fleets.target!.units[0]!.hp ?? 100).toBe(intercepted ? 100 : 20);
      },
    );

    it('ракета, пущенная внутри круга, не влетает — до тика патруль молчит', () => {
      const launch = armed();
      const m = missiles(launch)[0]!;
      const r = fly(
        patrolOver(launch, 'interceptor', { ...m.flight!.from }, 40),
        m.flight!.arrivesAt,
      );
      expect(r.events.map((e) => e.type)).not.toContain('shuttle.missileDowned');
    });

    it('без `shuttleDamage` ракету не сбить: ни на влёте, ни приказом', () => {
      const launch = armed();
      const m = missiles(launch)[0]!;
      const r = fly(patrolOver(launch, 'striker', { x: 250, y: 0 }, 40), m.flight!.arrivesAt);
      expect(r.events.map((e) => e.type)).not.toContain('shuttle.missileDowned');
      // Удар приказом по видимой ракете — отказ: бить её нечем.
      const k = createKernel([shuttleModule]);
      const near = advance(
        launch,
        m.flight!.departedAt + 0.95 * (m.flight!.arrivesAt - m.flight!.departedAt),
      );
      near.strikes = [];
      near.planets.B = {
        ...near.planets.B!,
        owner: 'q',
        buildings: [{ type: 'spaceport', level: 1, hp: 30 }],
        hangar: [{ id: 'sq:q', units: [{ unit: 'striker', count: 2 }] }],
      };
      const strikeData = parseGameData({
        ...data,
        buildings: {
          spaceport: { name: 'Spaceport', cost: {}, buildTimeHours: 0, hp: 30, shuttleBay: 12 },
        },
      });
      const res = k.applyAction(
        near,
        {
          id: 's:q:2',
          playerId: 'q',
          type: 'shuttle.strike',
          payload: { planetId: 'B', squadronId: 'sq:q', targetFleetId: m.id },
          issuedAt: near.time,
        },
        { now: near.time, data: strikeData },
      );
      expect(res.ok ? 'ok' : res.code).toBe('E_INVALID_TARGET');
    });
  });

  it('a shuttle strike by order finds it only in sight — its id is predictable', () => {
    const launch = armed();
    const m = missiles(launch)[0]!;
    const fl = m.flight!;
    const strikeData = parseGameData({
      ...data,
      buildings: {
        spaceport: { name: 'Spaceport', cost: {}, buildTimeHours: 0, hp: 30, shuttleBay: 12 },
      },
    });
    const k = createKernel([shuttleModule]);
    const strike = (s: GameState) => {
      s.planets.B = {
        ...s.planets.B!,
        owner: 'q',
        buildings: [{ type: 'spaceport', level: 1, hp: 30 }],
        hangar: [{ id: 'sq:q', units: [{ unit: 'interceptor', count: 2 }] }],
      };
      const r = k.applyAction(
        s,
        {
          id: 's:q:1',
          playerId: 'q',
          type: 'shuttle.strike',
          payload: { planetId: 'B', squadronId: 'sq:q', targetFleetId: m.id },
          issuedAt: s.time,
        },
        { now: s.time, data: strikeData },
      );
      return r.ok ? 'ok' : r.code;
    };
    // На полпути (240, 0): в радиусе удара от B (160 ≤ 180), но цель её не видит.
    const mid = (fl.departedAt + fl.arrivesAt) / 2;
    expect(strike(advance(launch, mid))).toBe('E_NO_TARGET');
    // У самой цели (276, 0) — видна, удар уходит.
    expect(strike(advance(launch, fl.departedAt + 0.95 * (fl.arrivesAt - fl.departedAt)))).toBe(
      'ok',
    );
  });

  it('«Attack» on a missile is the same refusal as on a missing fleet (Codex, #1503)', () => {
    // Корабли ракету не бьют, а её id предсказуем: иной код отказа выдал бы скрытый пуск.
    const launch = armed();
    const m = missiles(launch)[0]!;
    launch.fleets.picket = {
      id: 'picket',
      owner: 'q',
      location: 'A',
      movement: null,
      units: [{ unit: 'ship', count: 1 }],
      traits: [],
    };
    const k = createKernel([movementModule, fleetOpsModule, rocketMinesModule]);
    const order = (type: string, payload: Record<string, unknown>) => {
      const r = k.applyAction(
        launch,
        { id: 's:q:1', playerId: 'q', type, payload, issuedAt: launch.time },
        { now: launch.time, data },
      );
      return r.ok ? 'ok' : r.code;
    };
    const engage = (targetId: string) => order('fleet.engage', { fleetId: 'picket', targetId });
    expect(engage(m.id)).toBe('E_NO_FLEET');
    expect(engage('fleet:missile:0:999')).toBe('E_NO_FLEET');
    // И в любом другом поле приказа чужая ракета — та же пустота, что несуществующий id, а не
    // «не твой» (`E_FORBIDDEN`): поменять поля местами пуск не выдаёт (Codex, #1503).
    for (const id of [m.id, 'fleet:missile:0:999']) {
      expect(order('fleet.engage', { fleetId: id, targetId: 'picket' })).toBe('E_NO_FLEET');
      expect(order('fleet.merge', { from: id, into: 'picket' })).toBe('E_NO_FLEET');
      expect(order('fleet.merge', { from: 'picket', into: id })).toBe('E_NO_FLEET');
      expect(order('fleet.split', { fleetId: id, take: [] })).toBe('E_NO_FLEET');
    }
  });

  it('a missile without a hull is refused at deployment: nothing to shoot down (Codex, #1503)', () => {
    const missile = data.units.missile!;
    const hollow = {
      ...data,
      units: { ...data.units, missile: { ...missile, stats: { ...missile.stats, hp: 0 } } },
    };
    const s = world();
    const r = kernel.applyAction(
      s,
      {
        id: 's:p:1',
        playerId: 'p',
        type: 'fleet.deployRocketMine',
        payload: { fleetId: 'layer', mode: 'any' },
        issuedAt: s.time,
      },
      { now: s.time, data: hollow },
    );
    expect(r).toMatchObject({ ok: false, code: 'E_NO_ROCKET_MINELAYER' });
  });
});

it.each([false, true])('captures the actual missile-defense volley and impact position (blind=%s)', blind => {
  const s = world();
  s.fleets.target!.units = [{ unit: 'guard', count: 1 }];
  const launch = armed(s);
  const flight = missiles(launch)[0]!.flight!;
  if (blind) flight.blindLaunch = true;
  const result = kernel.advanceTo(launch, { now: launch.time + HOUR / 60, data });
  if (!result.ok) throw Error(result.code);
  const shot = result.events.find(e => e.type === 'missileDefense.fired');
  expect(shot?.payload).toMatchObject({
    owner: launch.fleets.target!.owner, destroyed: true, sourceFleetId: 'target',
    fromPoint: { x: expect.any(Number), y: 0 }, toPoint: { x: expect.any(Number), y: 0 },
    ...(blind ? { unobservedBy: 'p', playerId: launch.fleets.target!.owner } : {}),
  });
  expect(missiles(result.state)).toHaveLength(0);
});

it('shows a nonlethal ship volley, then the planetary intercept after the missile leaves the map', () => {
  const s = world();
  s.fleets.target!.units = [{ unit: 'light_guard', count: 1 }];
  s.planets.C = {
    ...structuredClone(s.planets.B!), id: 'C', owner: 'q', position: { x: 278, y: 0 },
    buildings: [{ type: 'zonal_aa', hp: 30, level: 1 }], links: [],
  };
  const launch = armed(s);
  const result = kernel.advanceTo(launch, { now: missiles(launch)[0]!.flight!.arrivesAt, data });
  if (!result.ok) throw Error(result.code);
  const shots = result.events.filter(e => e.type === 'missileDefense.fired');
  expect(shots[1]?.payload).not.toHaveProperty('sourceFleetId');
  expect(shots.map(e => e.payload)).toEqual([
    expect.objectContaining({ owner: 'q', destroyed: false, sourceFleetId: 'target' }),
    expect.objectContaining({ owner: 'q', fromPoint: { x: 278, y: 0 }, destroyed: true }),
  ]);
  expect(missiles(result.state)).toHaveLength(0);
});
