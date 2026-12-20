import { readFileSync } from 'node:fs';
import { loadGameData } from '../data/loadGameData';
import { activeHeroCardIds, type ActiveHeroCardId } from '../util/heroCardSkills';
import { describe, it, expect } from 'vitest';
import { createKernel } from '../kernel/kernel';
import type { GameModule } from '../kernel/module';
import { movementModule } from './movement';
import { heroModule } from './hero';
import { heroEffectsModule } from './heroEffects';
import { combatModule } from './combat';
import {
  createInitialState,
  type Battle,
  type Fleet,
  type GameState,
  type Hero,
  type Planet,
  type Player,
} from '../state/gameState';
import { parseGameData, type GameData } from '../data/schemas';
import { identifiedNodes, visibleState } from '../state/visibility';
import type { Action, AdvanceResult, ApplyResult, Context } from '../action/types';

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal'],
  units: {
    hero: { faction: 'x', stats: { attack: 0, defense: 0, speed: 5, hp: 120 }, line: 'front', traits: ['hero'] },
    warship: { faction: 'x', stats: { attack: 20, defense: 20, speed: 5, hp: 200 }, line: 'front' },
  },
  factions: {},
  buildings: {},
  events: {},
  sectorKinds: { planet: { scoreValue: 50, capturable: true, buildable: true, orbit: true } },
  planetTypes: { terran: { productionBonus: 0, defenseBonus: 0 } },
  heroAbilities: {
    pursuit: { name: 'Interception Course', type: 'pursuit', cooldownHours: 24, range: 0 },
    // recall: range-0, untargeted; the 24h cooldown is the whole cost.
    recall: { name: 'Отзыв', type: 'recall', cooldownHours: 24, range: 0 },
    // rally: a time-boxed self-aura — +10% combat.damage to own fleets within 300 for 2h.
    rally: {
      name: 'Сбор',
      type: 'aura',
      cooldownHours: 18,
      range: 0,
      params: { combatBonus: 0.1, durationHours: 2, radius: 300 },
    },
    bulwark: {
      name: 'Бастион', type: 'aura', cooldownHours: 20, range: 0,
      params: { defenseBonus: 0.15, durationHours: 2, radius: 42 },
    },
    // a malformed aura (no bonus / no duration) — the provider must reject it.
    dud: { name: 'Dud', type: 'aura', cooldownHours: 5, range: 0, params: {} },
    // scan: a ranged (400) fog reveal — full-identify within radius 250 of the target for 3h.
    scan: {
      name: 'Разведка',
      type: 'reveal',
      cooldownHours: 10,
      range: 400,
      params: { radius: 250, durationHours: 3 },
    },
    // the PSI knobs are plain catalogue params: they turn the lit zone into a combat zone.
    psiscan: {
      name: 'PsiScan',
      type: 'reveal',
      cooldownHours: 10,
      range: 400,
      params: { radius: 250, durationHours: 3, weakPointBonus: 0.05 },
    },
    psiscan2: {
      name: 'PsiScan2',
      type: 'reveal',
      cooldownHours: 10,
      range: 400,
      params: { radius: 250, durationHours: 3, weakPointBonus: 0.05, evasionBonus: 0.05 },
    },
    // a NEGATIVE knob — a "bonus" must never be able to help the wrong side.
    badscan: {
      name: 'BadScan',
      type: 'reveal',
      cooldownHours: 5,
      range: 400,
      params: { radius: 250, durationHours: 3, weakPointBonus: -0.5, evasionBonus: -0.5 },
    },
    // a malformed reveal (ranged so a target is supplied, but no radius/duration) — reject.
    dudscan: { name: 'DudScan', type: 'reveal', cooldownHours: 5, range: 400, params: {} },
    // jump: a ranged (600) teleport of the hero's whole ship — `recall` with a target.
    jump: { name: 'Прыжок', type: 'jump', cooldownHours: 36, range: 600 },
    // decoy: a ranged (600) phantom radar contact for 4h, radiating an M-sized signature.
    decoy: {
      name: 'Фантом',
      type: 'decoy',
      cooldownHours: 8,
      range: 600,
      params: { signature: 8, durationHours: 4 },
    },
    // a malformed decoy (no signature / no duration) — the provider must reject it.
    duddecoy: { name: 'DudDecoy', type: 'decoy', cooldownHours: 5, range: 600, params: {} },
  },
});
const HOUR = 3_600_000;
const ctx = (now: number): Context => ({ now, data });

function player(id: string): Player {
  return { id, name: id, faction: 'x', status: 'active', resources: {} };
}
function planet(id: string, owner: string | null, x: number): Planet {
  return {
    id,
    owner,
    position: { x, y: 0 },
    links: [],
    kind: 'planet',
    planetType: 'terran',
    resources: {},
    buildings: [],
    garrison: [],
    traits: [],
  };
}
function act(type: string, playerId: string, payload: unknown, seq = 1): Action {
  return { id: `s:${playerId}:${seq}`, type, playerId, payload, issuedAt: 0 };
}
function errCode(r: ApplyResult): string {
  if (r.ok) throw new Error('expected rejection, got ok');
  return r.code;
}
function okApply(r: ApplyResult): ApplyResult & { ok: true } {
  if (!r.ok) throw new Error(`apply failed: ${r.code}`);
  return r;
}
function okAdvance(r: AdvanceResult): AdvanceResult & { ok: true } {
  if (!r.ok) throw new Error(`advance failed: ${r.code}`);
  return r;
}
// Trigger a battle: emit fleet.arrived for a fleet parked over a hostile one.
const arriveModule: GameModule = {
  id: 'test-arrive',
  version: '1.0.0',
  setup(api) {
    api.onAction('arrive', (a, h) => {
      const fleetId = (a.payload as { fleetId: string }).fleetId;
      h.emit('fleet.arrived', { fleetId, at: h.state.fleets[fleetId]?.location });
    });
  },
};

describe('heroEffects — recall (the first hero.effect.<type> capability provider)', () => {
  const kernel = createKernel([heroModule, heroEffectsModule]);

  /** HOME(p1) is the hero's capital; FAR(p1) is where its ship is parked. */
  function world(over?: {
    fleet?: Partial<Fleet>;
    hero?: Partial<Hero>;
    battles?: Record<string, Battle>;
  }): GameState {
    const s = createInitialState({ seed: 'fx', version: { data: '0.1.0', manifest: '1' } });
    const f1: Fleet = {
      id: 'f1',
      owner: 'p1',
      location: 'FAR',
      movement: null,
      units: [{ unit: 'hero', count: 1 }],
      traits: [],
      ...over?.fleet,
    };
    const hero: Hero = {
      id: 'hero:p1:1',
      owner: 'p1',
      location: 'FAR',
      home: 'HOME',
      cooldowns: {},
      alive: true,
      fleetId: 'f1',
      abilities: ['recall'],
      ...over?.hero,
    };
    return {
      ...s,
      players: { p1: player('p1') },
      planets: { HOME: planet('HOME', 'p1', 0), FAR: planet('FAR', 'p1', 500) },
      fleets: { f1 },
      heroes: { 'hero:p1:1': hero },
      ...(over?.battles ? { battles: over.battles } : {}),
    };
  }
  describe('Galactic War card ranks at the cast dispatcher', () => {
    const catalogue = loadGameData(name => JSON.parse(readFileSync(new URL('../../../../data/' + name, import.meta.url), 'utf8')));
    const context: Context = { now: 0, data: catalogue };
    function cast(id: ActiveHeroCardId, rank: number, distance = 50) {
      const state = world({ hero: {
        abilities: [id], equipped: [id], skillRanks: { [id]: rank },
      } });
      state.planets.FAR!.position.x = distance;
      if (id === 'annihilate') {
        state.planets.HOME!.owner = 'p2';
        state.capital = {};
      }
      return kernel.applyAction(state, act('hero.ability', 'p1', {
        heroId: 'hero:p1:1', abilityId: id, target: 'HOME',
      }), context);
    }

    it.each([undefined, 1, 2, 3, 4])('feeds native beacon and lab ranks %s into damage and salvage', rank => {
      const probe: GameModule = { id: 'test-hooks', version: '1', setup(api) {
        api.onAction('probe', (_action, h) => {
          h.emit('measured', {
            damage: h.hook('combat.damage', 1, { attacker: 'p1', attackerFleet: 'escort', location: 'FAR' }),
            share: h.hook('salvage.share', 0.05, { playerId: 'p1', location: 'FAR' }),
          });
        });
      } };
      const state = world({ hero: { archetype: 'commander', passives: ['rally_beacon'],
        ...(rank ? { skillRanks: { rally_beacon: rank } } : {}) } });
      state.fleets.escort = { ...state.fleets.f1!, id: 'escort', units: [{ unit: 'warship', count: 1 }] };
      state.heroes!.scientist = { ...state.heroes!['hero:p1:1']!, id: 'scientist', archetype: 'scientist',
        passives: ['field_lab'], skillRanks: rank ? { field_lab: rank } : {} };
      const result = okApply(createKernel([heroModule, probe]).applyAction(state, act('probe', 'p1', {}), context));
      const measured = result.events.find(e => e.type === 'measured')!.payload as { damage: number; share: number };
      const gain = Math.max(0, (rank ?? 1) - 1) * 0.01;
      expect(measured.damage).toBeCloseTo(1.08 + gain);
      expect(measured.share).toBeCloseTo(0.15 + gain);
    });

    it('covers every non-service cast of normal heroes, and every card is a real cast', () => {
      const castable = Object.values(catalogue.heroes).filter(hero => !hero.boss)
        .flatMap(hero => hero.startAbilities).filter(id => !catalogue.heroAbilities[id]!.type.startsWith('spawn_'));
      const cards: readonly string[] = activeHeroCardIds;
      expect(castable.filter(id => !cards.includes(id))).toEqual([]);
      for (const id of activeHeroCardIds) {
        expect(catalogue.heroAbilities[id]!.type.startsWith('spawn_'), id).toBe(false);
      }
    });

    it.each([1, 2, 3, 4])('applies rank %i to the catalogue cast and keeps the original cooldown keys', rank => {
      const step = rank - 1;
      const resultHero = (id: ActiveHeroCardId) => okApply(cast(id, rank)).state.heroes!['hero:p1:1']!;
      const rally = resultHero('rally');
      expect(rally.activeAuras![0]!.bonus).toBeCloseTo(0.1 + step * 0.01);
      expect(rally.activeAuras![0]!.radius).toBe(42);
      expect(rally.cooldowns!['fx:aura']).toBe(18 * HOUR);
      const bulwark = resultHero('bulwark').activeAuras![0]!;
      expect(bulwark.bonus).toBeCloseTo(0.15 + step * 0.01);
      expect(bulwark).toMatchObject({ defensive: true, radius: 42 });
      expect(resultHero('scan').activeReveals![0]).toEqual({
        center: 'HOME', radius: 250, until: (3 + step * 0.5) * HOUR,
      });
      const lane = okApply(cast('corridor', rank)).state.tempLanes![0]!;
      expect(lane.speedBonus).toBeCloseTo(0.5 + step * 0.05);
      expect(lane.tier).toBe(1);
      expect(resultHero('recall').cooldowns!['fx:recall']).toBe((24 - step) * HOUR);
      expect(resultHero('decoy_signal').activeDecoys![0]!.until).toBe((4 + step * 0.5) * HOUR);
      for (const [id, reach] of [['warp_jump', 350 + step * 25], ['annihilate', 500 + step * 10]] as const) {
        expect(cast(id, rank, reach).ok).toBe(true);
        expect(errCode(cast(id, rank, reach + 1))).toBe('E_OUT_OF_RANGE');
      }
    });
  });
  it('marks without moving and restores a timed bonus only on explicit attacks against the marked hulls', () => {
    const k = createKernel([heroModule, heroEffectsModule, movementModule]);
    const state = world({ hero: { abilities: ['pursuit'], pursuitRank: 4 } });
    state.planets.HOME!.links = ['FAR'];
    state.planets.FAR!.links = ['HOME'];
    state.players.p2 = player('p2');
    state.fleets.foe = { id: 'foe', owner: 'p2', location: 'HOME', movement: null, units: [{ unit: 'warship', count: 1 }], traits: [] };
    const order = act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'pursuit', target: 'foe' });
    const withoutCard = structuredClone(state);
    delete withoutCard.heroes!['hero:p1:1']!.pursuitRank;
    expect(errCode(k.applyAction(withoutCard, order, ctx(0)))).toBe('E_NO_ABILITY');
    const normal = okApply(k.applyAction(state, act('fleet.move', 'p1', { fleetId: 'f1', to: 'HOME' }), ctx(0))).state;
    const cast = okApply(k.applyAction(state, order, ctx(0))).state;
    const plainTime = normal.fleets.f1!.movement!.arrivesAt;
    const attack = act('fleet.move', 'p1', { fleetId: 'f1', to: 'FAR', follow: 'foe', attackApproach: true }, 2);
    expect(cast.fleets.f1!.movement).toBeNull();
    expect(cast.heroes!['hero:p1:1']!.pursuit).toMatchObject({ target: 'foe', until: 24 * HOUR });
    expect(cast.fleets.foe!.units[0]!.marks).toHaveLength(1);
    expect(state.fleets.foe!.units[0]!.marks).toBeUndefined();
    const flight = okApply(k.applyAction(cast, attack, ctx(0))).state;
    expect(flight.fleets.f1!.movement!.arrivesAt).toBeCloseTo(plainTime / 1.2, -1);
    expect(flight.fleets.f1!.movement!.to).toBe('HOME'); // stale client destination ignored
    const stop = okApply(k.applyAction(flight, act('fleet.stop', 'p1', { fleetId: 'f1' }, 3), ctx(1000))).state;
    expect(stop.fleets.f1!.follow).toBeUndefined();
    expect(stop.heroes!['hero:p1:1']!.pursuit?.until).toBe(24 * HOUR);
    expect(errCode(k.applyAction(stop, order, ctx(1000)))).toBe('E_COOLDOWN');
    const moving = okApply(k.applyAction(stop, { ...attack, id: 'again' }, ctx(1000))).state;
    expect(moving.fleets.f1!.movement!.arrivesAt).toBeCloseTo(1000 + (1 - stop.fleets.f1!.edge!.t) * plainTime / 1.2, -1);
    moving.fleets.foe!.location = null;
    moving.fleets.foe!.movement = { from: 'FAR', to: 'HOME', departedAt: 0, arrivesAt: HOUR };
    const tracked = okAdvance(k.advanceTo(JSON.parse(JSON.stringify(moving)), ctx(HOUR / 12 + 1000))).state;
    expect(tracked.fleets.f1!.follow?.goal).toEqual({ toEdge: { from: 'FAR', to: 'HOME', t: (HOUR / 12 + 1000) / HOUR } });
    const lost = structuredClone(tracked);
    delete lost.fleets.foe;
    const final = okAdvance(k.advanceTo(lost, ctx(HOUR / 6 + 1000))).state;
    expect(final.fleets.f1!.follow).toBeUndefined();
    expect(final.fleets.f1!.movement?.parkT).toBeCloseTo(1 / 12);
    const hidden = structuredClone(cast);
    hidden.planets.HOME!.owner = 'p2';
    hidden.sight = { world: 1, fleet: 1, radarScale: 1 };
    const view = visibleState(hidden, 'p1', data);
    expect(view.fleets.foe!.markedUntil).toBe(24 * HOUR);
    expect(view.fleets.foe!.units[0]!.marks).toBeUndefined();
    expect(visibleState(hidden, 'p2', data).fleets.foe!.units[0]!.marks).toBeUndefined();
    const expired = okAdvance(k.advanceTo(hidden, ctx(24 * HOUR))).state;
    expect(expired.fleets.foe!.units[0]!.marks).toBeUndefined();
    expect(visibleState(expired, 'p1', data).fleets.foe).toBeUndefined();
  });

  const cast = (seq = 1) => act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'recall' }, seq);

  it('warps the hero ship home to its capital and follows the node memory', () => {
    const r = okApply(kernel.applyAction(world(), cast(), ctx(0)));
    expect(r.state.fleets.f1?.location).toBe('HOME');
    expect(r.state.fleets.f1?.movement).toBeNull();
    expect(r.state.heroes!['hero:p1:1']?.location).toBe('HOME');
    expect(r.events.map((e) => e.type)).toContain('hero.recalled');
    expect(r.state.heroes!['hero:p1:1']?.cooldowns['fx:recall']).toBeGreaterThan(0);
  });

  it('snaps a mid-flight ship home (clears movement + any parked edge)', () => {
    const flying = world({
      fleet: { location: null, movement: { to: 'HOME', from: 'FAR', departedAt: 0, arrivesAt: HOUR }, edge: { from: 'FAR', to: 'HOME', t: 0.5 } },
    });
    const r = okApply(kernel.applyAction(flying, cast(), ctx(0)));
    expect(r.state.fleets.f1?.location).toBe('HOME');
    expect(r.state.fleets.f1?.movement).toBeNull();
    expect(r.state.fleets.f1?.edge).toBeNull();
  });

  it('cools down: a second recall inside 24h is E_COOLDOWN', () => {
    const r = okApply(kernel.applyAction(world(), cast(1), ctx(0)));
    expect(errCode(kernel.applyAction(r.state, cast(2), ctx(HOUR)))).toBe('E_COOLDOWN');
  });

  it('rejects a reserve (undeployed) hero — nothing to recall', () => {
    const reserve = world({ hero: { alive: undefined, fleetId: undefined } });
    delete reserve.fleets.f1;
    expect(errCode(kernel.applyAction(reserve, cast(), ctx(0)))).toBe('E_HERO_NOT_DEPLOYED');
  });

  it('refuses to warp a ship out of an active battle (E_FLEET_BUSY)', () => {
    const inFight = world({ fleet: { battleId: 'b1' }, battles: { b1: {} as Battle } });
    expect(errCode(kernel.applyAction(inFight, cast(), ctx(0)))).toBe('E_FLEET_BUSY');
  });

  it('rejects when the hero has no capital anchor (E_NO_CAPITAL)', () => {
    const homeless = world({ hero: { home: undefined } });
    expect(errCode(kernel.applyAction(homeless, cast(), ctx(0)))).toBe('E_NO_CAPITAL');
  });

  it('rejects a no-op recall when already parked idle at the capital (E_SAME_LOCATION)', () => {
    const atHome = world({ fleet: { location: 'HOME' }, hero: { location: 'HOME' } });
    expect(errCode(kernel.applyAction(atHome, cast(), ctx(0)))).toBe('E_SAME_LOCATION');
  });

  it('a stale battleId (battle already gone) does NOT block the recall', () => {
    const stale = world({ fleet: { battleId: 'ghost' } });
    const r = okApply(kernel.applyAction(stale, cast(), ctx(0)));
    expect(r.state.fleets.f1?.location).toBe('HOME');
  });
});

describe('heroEffects — aura (rally/bulwark → time-boxed combat.damage)', () => {
  const kernel = createKernel([heroModule, heroEffectsModule]);
  const rally = act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'rally' });

  /** A shipless hero at its capital, carrying rally (aura fires from `Hero.location`). */
  function auraWorld(): GameState {
    const s = createInitialState({ seed: 'aura', version: { data: '0.1.0', manifest: '1' } });
    return {
      ...s,
      players: { p1: player('p1') },
      planets: { HOME: planet('HOME', 'p1', 0) },
      heroes: {
        'hero:p1:1': { id: 'hero:p1:1', owner: 'p1', location: 'HOME', home: 'HOME', cooldowns: {}, alive: true, abilities: ['rally'] },
      },
    };
  }

  it('casting rally stores a live aura on the hero + starts the fx:aura cooldown', () => {
    const r = okApply(kernel.applyAction(auraWorld(), rally, ctx(0)));
    const auras = r.state.heroes!['hero:p1:1']?.activeAuras;
    expect(auras).toEqual([{ bonus: 0.1, radius: 300, until: 2 * HOUR }]);
    expect(r.state.heroes!['hero:p1:1']?.cooldowns['fx:aura']).toBeGreaterThan(0);
    expect(r.events.map((e) => e.type)).toContain('hero.aura');
  });

  it('rejects a malformed (no-bonus / no-duration) aura, charging nothing', () => {
    const st = auraWorld();
    st.heroes!['hero:p1:1']!.abilities = ['dud'];
    const dud = act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'dud' });
    expect(errCode(kernel.applyAction(st, dud, ctx(0)))).toBe('E_BAD_EFFECT');
  });

  it('recasting prunes an expired aura — the list never grows unbounded', () => {
    const st = auraWorld();
    st.heroes!['hero:p1:1']!.activeAuras = [{ bonus: 0.1, radius: 300, until: 1 }]; // long expired
    const r = okApply(kernel.applyAction(st, rally, ctx(HOUR)));
    const auras = r.state.heroes!['hero:p1:1']?.activeAuras;
    expect(auras).toEqual([{ bonus: 0.1, radius: 300, until: HOUR + 2 * HOUR }]); // only the fresh one
  });

  it('the aura window compresses with the match timeScale, like its fx: cooldown', () => {
    // On a ×4 match a 2h aura lasts 2h/4 of world time — the same hoursToMs rule
    // every other hero duration follows. A raw MS_PER_HOUR window would outlive
    // its own compressed cooldown (the pre-fix drift).
    const scaled: Context = { now: 0, data, config: { timeScale: 4 } };
    const r = okApply(kernel.applyAction(auraWorld(), rally, scaled));
    const auras = r.state.heroes!['hero:p1:1']?.activeAuras;
    expect(auras).toEqual([{ bonus: 0.1, radius: 300, until: (2 * HOUR) / 4 }]);
  });

  // --- the aura actually reaching combat.damage ------------------------------
  const battleKernel = createKernel([heroModule, heroEffectsModule, combatModule, arriveModule]);
  /** p1's fleet A fights p2's D over P(0,0); the hero sits at `heroAt` with `auras`. */
  function battleBase(heroAt: number, auras: Hero['activeAuras']): GameState {
    const s = createInitialState({ seed: 'ab', version: { data: '0.1.0', manifest: '1' } });
    return {
      ...s,
      players: { p1: player('p1'), p2: player('p2') },
      planets: { P: planet('P', null, 0), H: planet('H', 'p1', heroAt) },
      fleets: {
        A: { id: 'A', owner: 'p1', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
        D: { id: 'D', owner: 'p2', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
      },
      heroes: { 'hero:p1:1': { id: 'hero:p1:1', owner: 'p1', location: 'H', home: 'H', cooldowns: {}, alive: true, abilities: ['rally'], ...(auras ? { activeAuras: auras } : {}) } },
    };
  }
  function round(st: GameState): { dmgToDefender: number; dmgToAttacker: number } {
    const started = okApply(battleKernel.applyAction(st, act('arrive', 'p1', { fleetId: 'A' }), ctx(0)));
    const r = okAdvance(battleKernel.advanceTo(started.state, ctx(HOUR)));
    return r.events.find((e) => e.type === 'combat.round')?.payload as {
      dmgToDefender: number;
      dmgToAttacker: number;
    };
  }
  const LIVE = [{ bonus: 0.1, radius: 300, until: 10 * HOUR }];

  it('a live aura near the hero buffs its fleet damage (×1.1); a distant battle does not', () => {
    const near = round(battleBase(200, LIVE)); // 200 ≤ radius 300
    expect(near.dmgToDefender).toBe(22); // 20 × 1.1 — p1 attacks harder
    expect(near.dmgToAttacker).toBeCloseTo(20 * (1 - near.dmgToDefender / 200), 10); // p2's return fire unbuffed
    const far = round(battleBase(700, LIVE)); // 700 > 300
    expect(far.dmgToDefender).toBe(20);
    expect(far.dmgToAttacker).toBeCloseTo(20 * (1 - far.dmgToDefender / 200), 10);
  });

  it('Bulwark at the radius boundary mitigates incoming fleet damage without raising the first shot', () => {
    function castAt(heroAt: number): GameState {
      const state = battleBase(heroAt, undefined);
      state.heroes!['hero:p1:1']!.abilities = ['bulwark', 'rally'];
      return okApply(battleKernel.applyAction(state,
        act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'bulwark' }), ctx(0))).state;
    }
    const base = round(battleBase(42, undefined));
    const covered = castAt(42);
    const hit = round(covered);
    expect(hit.dmgToDefender).toBe(base.dmgToDefender);
    expect(hit.dmgToAttacker).toBeCloseTo(base.dmgToAttacker / 1.15, 10);
    expect(round(castAt(43))).toEqual(base);
    expect(errCode(battleKernel.applyAction(covered, rally, ctx(HOUR)))).toBe('E_COOLDOWN');

    const missile = { phase: 'missile', location: 'P', attacker: 'p2', defender: 'p1' };
    const incoming = { ...missile, defenderFleet: 'A' };
    const checks = [
      { name: 'combat.mitigation', base: 0.2, args: incoming },
      { name: 'combat.mitigation', base: 0, args: missile },
    ];
    const pools = (now: number) => battleKernel.traceHooks(covered, checks, ctx(now))!.map(t => t.value);
    expect(pools(HOUR)[0]).toBeCloseTo(0.35, 10);
    expect(pools(HOUR)[1]).toBe(0);
    expect(pools(2 * HOUR)).toEqual([0.2, 0]);
  });

  it('an EXPIRED aura contributes nothing (filtered by `until` at read time)', () => {
    const expired = round(battleBase(200, [{ bonus: 0.1, radius: 300, until: 0 }])); // until ≤ now
    expect(expired.dmgToDefender).toBe(20);
  });
});

describe('heroEffects — reveal (scan → time-boxed fog lift, owner-only)', () => {
  const kernel = createKernel([heroModule, heroEffectsModule]);
  const scan = act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'scan', target: 'T' });

  /** p1's hero at H(0,0) with a ship; T(300,0) is the neutral scan target (≤ range 400).
   *  NEAR(350,0) is a rival world ≤ radius 250 of T; FARW(900,0) is a rival world outside.
   *  No links / radar ⇒ p1 identifies only its own H until the scan lifts the fog. */
  function revealWorld(): GameState {
    const s = createInitialState({ seed: 'rv', version: { data: '0.1.0', manifest: '1' } });
    return {
      ...s,
      players: { p1: player('p1'), p2: player('p2') },
      planets: {
        H: planet('H', 'p1', 0),
        T: planet('T', null, 300),
        NEAR: planet('NEAR', 'p2', 350),
        FARW: planet('FARW', 'p2', 900),
      },
      fleets: {
        f1: { id: 'f1', owner: 'p1', location: 'H', movement: null, traits: [], units: [{ unit: 'hero', count: 1 }] },
      },
      heroes: {
        'hero:p1:1': { id: 'hero:p1:1', owner: 'p1', location: 'H', home: 'H', cooldowns: {}, alive: true, fleetId: 'f1', abilities: ['scan'] },
      },
    };
  }

  it('casting scan stores a live reveal on the hero + starts the fx:reveal cooldown', () => {
    const r = okApply(kernel.applyAction(revealWorld(), scan, ctx(0)));
    expect(r.state.heroes!['hero:p1:1']?.activeReveals).toEqual([{ center: 'T', radius: 250, until: 3 * HOUR }]);
    expect(r.state.heroes!['hero:p1:1']?.cooldowns['fx:reveal']).toBeGreaterThan(0);
    expect(r.events.map((e) => e.type)).toContain('hero.revealed');
  });

  it('lifts the fog for p1 within radius, not outside — and never for the rival', () => {
    const before = identifiedNodes(revealWorld(), 'p1', data);
    expect(before.has('NEAR')).toBe(false); // a rival world, no radar/adjacency → hidden pre-scan
    const r = okApply(kernel.applyAction(revealWorld(), scan, ctx(0)));
    const p1sees = identifiedNodes(r.state, 'p1', data);
    expect(p1sees.has('NEAR')).toBe(true); // ≤ 250 of the target → revealed
    expect(p1sees.has('FARW')).toBe(false); // 900 > radius reach → still fogged
    // the reveal is scoped to the caster's projection — p2 never sees p1's scan.
    expect(identifiedNodes(r.state, 'p2', data).has('NEAR')).toBe(true); // p2's own world (trivially)
    expect(identifiedNodes(r.state, 'p2', data).has('H')).toBe(false); // p2 does NOT gain p1's scan
  });

  it('the reveal expires: once state.time passes `until`, the fog closes again', () => {
    const r = okApply(kernel.applyAction(revealWorld(), scan, ctx(0)));
    expect(identifiedNodes(r.state, 'p1', data).has('NEAR')).toBe(true); // live at t=0
    const later: GameState = { ...r.state, time: 4 * HOUR }; // past until=3h
    expect(identifiedNodes(later, 'p1', data).has('NEAR')).toBe(false);
  });

  it("a benched hero's reveal goes dark: only a DEPLOYED hero lights coverage (BF-24)", () => {
    const r = okApply(kernel.applyAction(revealWorld(), scan, ctx(0)));
    const benched: GameState = structuredClone(r.state);
    delete benched.heroes!['hero:p1:1']!.alive; // back to the reserve shape
    expect(identifiedNodes(benched, 'p1', data).has('NEAR')).toBe(false);
  });

  it('rejects a malformed (no radius / no duration) reveal, charging nothing', () => {
    const st = revealWorld();
    st.heroes!['hero:p1:1']!.abilities = ['dudscan'];
    const dud = act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'dudscan', target: 'T' });
    expect(errCode(kernel.applyAction(st, dud, ctx(0)))).toBe('E_BAD_EFFECT');
  });

  it('an out-of-range target is refused by the dispatcher (E_OUT_OF_RANGE) before the effect', () => {
    const far = act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'scan', target: 'FARW' }); // 900 > 400
    expect(errCode(kernel.applyAction(revealWorld(), far, ctx(0)))).toBe('E_OUT_OF_RANGE');
  });
});

describe('heroEffects — the PSI knobs (scan params → combat inside the lit zone)', () => {
  const kernel = createKernel([heroModule, heroEffectsModule]);

  /** p1's hero at H(0,0), scanning T(300,0) with the reveal `ability`. */
  function castWorld(ability: string): GameState {
    const s = createInitialState({ seed: 'psi', version: { data: '0.1.0', manifest: '1' } });
    return {
      ...s,
      players: { p1: player('p1') },
      planets: { H: planet('H', 'p1', 0), T: planet('T', null, 300) },
      fleets: {
        f1: { id: 'f1', owner: 'p1', location: 'H', movement: null, traits: [], units: [{ unit: 'hero', count: 1 }] },
      },
      heroes: {
        'hero:p1:1': { id: 'hero:p1:1', owner: 'p1', location: 'H', home: 'H', cooldowns: {}, alive: true, fleetId: 'f1', abilities: [ability] },
      },
    };
  }
  const cast = (ability: string): Hero['activeReveals'] =>
    okApply(kernel.applyAction(castWorld(ability), act('hero.ability', 'p1', {
      heroId: 'hero:p1:1', abilityId: ability, target: 'T',
    }), ctx(0))).state.heroes!['hero:p1:1']?.activeReveals;

  // --- what the cast stamps on the reveal (catalogue params reaching a CAPABILITY effect) ---

  it('a plain reveal stamps no combat numbers at all', () => {
    expect(cast('scan')).toEqual([{ center: 'T', radius: 250, until: 3 * HOUR }]);
  });

  it('the PSI knobs in the catalogue stamp weakPoints, then evasion', () => {
    expect(cast('psiscan')).toEqual([{ center: 'T', radius: 250, until: 3 * HOUR, weakPoints: 0.05 }]);
    expect(cast('psiscan2')).toEqual([
      { center: 'T', radius: 250, until: 3 * HOUR, weakPoints: 0.05, evasion: 0.05 },
    ]);
  });

  it('a NEGATIVE knob is dropped, not inverted (a bonus never helps the wrong side)', () => {
    expect(cast('badscan')).toEqual([{ center: 'T', radius: 250, until: 3 * HOUR }]);
  });

  // --- what a lit zone does to a battle fought inside it -----------------------

  const battleKernel = createKernel([heroModule, heroEffectsModule, combatModule, arriveModule]);
  const LIT = [{ center: 'P', radius: 250, until: 10 * HOUR, weakPoints: 0.05, evasion: 0.05 }];

  /** p1's fleet A fights p2's D over P(0,0). The scan belongs to `owner` (a THIRD party
   *  by default is not what we want, so it defaults to p1) and sits at H, off the field —
   *  the zone is the radar picture, not the hero's position. */
  function zoneWorld(over?: {
    owner?: string;
    reveals?: Hero['activeReveals'];
    diplomacy?: GameState['diplomacy'];
  }): GameState {
    const s = createInitialState({ seed: 'psiz', version: { data: '0.1.0', manifest: '1' } });
    const owner = over?.owner ?? 'p1';
    return {
      ...s,
      players: { p1: player('p1'), p2: player('p2'), p3: player('p3') },
      planets: { P: planet('P', null, 0), H: planet('H', owner, 900) },
      fleets: {
        A: { id: 'A', owner: 'p1', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
        D: { id: 'D', owner: 'p2', location: 'P', movement: null, traits: [], units: [{ unit: 'warship', count: 1 }] },
      },
      heroes: {
        'hero:x:1': { id: 'hero:x:1', owner, location: 'H', home: 'H', cooldowns: {}, alive: true, abilities: ['scan'], activeReveals: over?.reveals ?? LIT },
      },
      ...(over?.diplomacy ? { diplomacy: over.diplomacy } : {}),
    };
  }
  function round(st: GameState): { dmgToDefender: number; dmgToAttacker: number } {
    const started = okApply(battleKernel.applyAction(st, act('arrive', 'p1', { fleetId: 'A' }), ctx(0)));
    const r = okAdvance(battleKernel.advanceTo(started.state, ctx(HOUR)));
    return r.events.find((e) => e.type === 'combat.round')?.payload as {
      dmgToDefender: number;
      dmgToAttacker: number;
    };
  }

  it('the scan`s owner: the enemy in the zone takes MORE, the owner`s own fleet takes LESS', () => {
    const r = round(zoneWorld()); // p1 owns the scan; p2 is hostile by the FFA default
    expect(r.dmgToDefender).toBeCloseTo(20 * 1.05, 6); // p2 takes 20 → 21
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200) / 1.05, 6); // p1 takes 20 → 19.05
  });

  it('step 2 alone touches only the enemy — the owner`s own fleet is not yet protected', () => {
    const r = round(zoneWorld({ reveals: [{ center: 'P', radius: 250, until: 10 * HOUR, weakPoints: 0.05 }] }));
    expect(r.dmgToDefender).toBeCloseTo(20 * 1.05, 6);
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200), 10);
  });

  it('an ALLY of the scan`s owner is covered too, and the ally`s enemy is exposed', () => {
    // The scan belongs to p3, who is nowhere near the battle: p1 is its ally, p2 its enemy.
    const r = round(zoneWorld({ owner: 'p3', diplomacy: { 'p1|p3': 'alliance' } }));
    expect(r.dmgToDefender).toBeCloseTo(20 * 1.05, 6); // p2 — hostile to p3 (FFA default)
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200) / 1.05, 6); // p1 — p3's ally
  });

  it('a NEUTRAL is untouched by either step — a scan is not an area attack', () => {
    // p3 owns the scan and is at peace with BOTH sides: nothing applies to anyone.
    const r = round(zoneWorld({ owner: 'p3', diplomacy: { 'p1|p3': 'peace', 'p2|p3': 'peace' } }));
    expect(r.dmgToDefender).toBe(20);
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200), 10);
  });

  it('a battle OUTSIDE the lit zone is ordinary combat', () => {
    const r = round(zoneWorld({ reveals: [{ center: 'H', radius: 250, until: 10 * HOUR, weakPoints: 0.05, evasion: 0.05 }] })); // H is 900 away
    expect(r.dmgToDefender).toBe(20);
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200), 10);
  });

  it('an EXPIRED scan stops fighting, exactly as it stops lifting fog', () => {
    const r = round(zoneWorld({ reveals: [{ center: 'P', radius: 250, until: 0, weakPoints: 0.05, evasion: 0.05 }] }));
    expect(r.dmgToDefender).toBe(20);
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200), 10);
  });

  it('a DEAD hero`s zone goes dark — the radar picture dies with its hero (BF-24)', () => {
    const st = zoneWorld();
    delete st.heroes!['hero:x:1']!.alive;
    const r = round(st);
    expect(r.dmgToDefender).toBe(20);
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200), 10);
  });

  it('composes with the aura hook instead of replacing it (both registrants fire)', () => {
    const st = zoneWorld();
    st.heroes!['hero:x:1']!.activeAuras = [{ bonus: 0.1, radius: 1000, until: 10 * HOUR }]; // p1's own aura, reaching P
    const r = round(st);
    expect(r.dmgToDefender).toBeCloseTo(20 * 1.1 * 1.05, 6); // aura (dealing side) × weak points (taking side)
    expect(r.dmgToAttacker).toBeCloseTo(20 * (1 - r.dmgToDefender / 200) / 1.05, 6); // p2 deals: no aura, but p1 evades
  });
});

describe('heroEffects — jump (a targeted recall: the hero ship warps to a node in range)', () => {
  const kernel = createKernel([heroModule, heroEffectsModule]);

  /** A(p1) holds the hero ship, B is 500 away (inside the 600 range), C is 1500 (outside). */
  function world(over?: {
    fleet?: Partial<Fleet>;
    hero?: Partial<Hero>;
    battles?: Record<string, Battle>;
  }): GameState {
    const s = createInitialState({ seed: 'fx', version: { data: '0.1.0', manifest: '1' } });
    const f1: Fleet = {
      id: 'f1',
      owner: 'p1',
      location: 'A',
      movement: null,
      // The hold rides along: a jump must carry the landing force, not strand it.
      units: [
        { unit: 'hero', count: 1 },
        { unit: 'warship', count: 3 },
      ],
      traits: [],
      ...over?.fleet,
    };
    const hero: Hero = {
      id: 'hero:p1:1',
      owner: 'p1',
      location: 'A',
      home: 'A',
      cooldowns: {},
      alive: true,
      fleetId: 'f1',
      abilities: ['jump'],
      ...over?.hero,
    };
    return {
      ...s,
      players: { p1: player('p1') },
      planets: {
        A: planet('A', 'p1', 0),
        B: planet('B', null, 500),
        C: planet('C', null, 1500),
      },
      fleets: { f1 },
      heroes: { 'hero:p1:1': hero },
      ...(over?.battles ? { battles: over.battles } : {}),
    };
  }
  const cast = (target: string, seq = 1) =>
    act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId: 'jump', target }, seq);

  it('moves the whole ship — hold included — to the target and follows the node memory', () => {
    const r = okApply(kernel.applyAction(world(), cast('B'), ctx(0)));
    expect(r.state.fleets.f1?.location).toBe('B');
    expect(r.state.fleets.f1?.movement).toBeNull();
    // The landing force travels with the hull; a jump is a move, not a respawn.
    expect(r.state.fleets.f1?.units).toEqual([
      { unit: 'hero', count: 1 },
      { unit: 'warship', count: 3 },
    ]);
    expect(r.state.heroes!['hero:p1:1']?.location).toBe('B');
    expect(r.events.map((e) => e.type)).toContain('hero.jumped');
    expect(r.state.heroes!['hero:p1:1']?.cooldowns['fx:jump']).toBeGreaterThan(0);
  });

  it('snaps a mid-flight ship to the target (clears movement + any parked edge)', () => {
    const flying = world({
      fleet: {
        location: null,
        movement: { to: 'C', from: 'A', departedAt: 0, arrivesAt: HOUR },
        edge: { from: 'A', to: 'C', t: 0.5 },
      },
    });
    const r = okApply(kernel.applyAction(flying, cast('B'), ctx(0)));
    expect(r.state.fleets.f1?.location).toBe('B');
    expect(r.state.fleets.f1?.movement).toBeNull();
    expect(r.state.fleets.f1?.edge).toBeNull();
  });

  it('refuses a target beyond the ability range — the generic gate, before the effect', () => {
    expect(errCode(kernel.applyAction(world(), cast('C'), ctx(0)))).toBe('E_OUT_OF_RANGE');
  });

  it('refuses to warp a ship out of an active battle (E_FLEET_BUSY)', () => {
    const inFight = world({ fleet: { battleId: 'b1' }, battles: { b1: {} as Battle } });
    expect(errCode(kernel.applyAction(inFight, cast('B'), ctx(0)))).toBe('E_FLEET_BUSY');
  });

  it('rejects a reserve (undeployed) hero — nothing to move', () => {
    const reserve = world({ hero: { alive: undefined, fleetId: undefined } });
    delete reserve.fleets.f1;
    expect(errCode(kernel.applyAction(reserve, cast('B'), ctx(0)))).toBe('E_HERO_NOT_DEPLOYED');
  });

  it('rejects a no-op jump onto the node it already idles on (E_SAME_LOCATION)', () => {
    expect(errCode(kernel.applyAction(world(), cast('A'), ctx(0)))).toBe('E_SAME_LOCATION');
  });

  it('a rejected jump costs nothing — the cooldown is not burned', () => {
    const before = world();
    const r = kernel.applyAction(before, cast('C'), ctx(0));
    expect(r.ok).toBe(false);
    // Fail-secure: the kernel discards the whole draft, so nothing at all was written.
    expect(before.heroes!['hero:p1:1']?.cooldowns['fx:jump']).toBeUndefined();
  });

  it('cools down: a second jump inside 36h is E_COOLDOWN', () => {
    const r = okApply(kernel.applyAction(world(), cast('B', 1), ctx(0)));
    expect(errCode(kernel.applyAction(r.state, cast('A', 2), ctx(HOUR)))).toBe('E_COOLDOWN');
  });
});

describe('heroEffects — decoy (a phantom radar contact, stored on the hero)', () => {
  const kernel = createKernel([heroModule, heroEffectsModule]);

  function world(abilities: string[] = ['decoy']): GameState {
    const s = createInitialState({ seed: 'fx', version: { data: '0.1.0', manifest: '1' } });
    const f1: Fleet = {
      id: 'f1',
      owner: 'p1',
      location: 'A',
      movement: null,
      units: [{ unit: 'hero', count: 1 }],
      traits: [],
    };
    const hero: Hero = {
      id: 'hero:p1:1',
      owner: 'p1',
      location: 'A',
      home: 'A',
      cooldowns: {},
      alive: true,
      fleetId: 'f1',
      abilities,
    };
    return {
      ...s,
      players: { p1: player('p1') },
      planets: {
        A: planet('A', 'p1', 0),
        B: planet('B', null, 500),
        D: planet('D', null, 400),
        C: planet('C', null, 1500),
      },
      fleets: { f1 },
      heroes: { 'hero:p1:1': hero },
    };
  }
  const cast = (abilityId: string, target: string, seq = 1) =>
    act('hero.ability', 'p1', { heroId: 'hero:p1:1', abilityId, target }, seq);

  it('records the phantom on the hero with the cast signature and window', () => {
    const r = okApply(kernel.applyAction(world(), cast('decoy', 'B'), ctx(0)));
    expect(r.state.heroes!['hero:p1:1']?.activeDecoys).toEqual([
      { at: 'B', signature: 8, until: 4 * HOUR },
    ]);
    expect(r.events.map((e) => e.type)).toContain('hero.decoyed');
  });

  it('creates NO fleet and no unit — a decoy is a lie told to the projection, not a force', () => {
    const before = world();
    const r = okApply(kernel.applyAction(before, cast('decoy', 'B'), ctx(0)));
    // The simulation must not be able to tell a decoy exists: an empty fleet would be
    // pulled into battles, could capture, and would count toward victory.
    expect(Object.keys(r.state.fleets)).toEqual(Object.keys(before.fleets));
    expect(r.state.planets.B?.garrison).toEqual([]);
    expect(r.state.planets.B?.owner).toBeNull();
  });

  it('prunes expired phantoms on the next cast and keeps the live one', () => {
    const first = okApply(kernel.applyAction(world(), cast('decoy', 'B', 1), ctx(0)));
    // 8h cooldown > 4h duration, so by the time it can be cast again the first is dead.
    const second = okApply(kernel.applyAction(first.state, cast('decoy', 'D', 2), ctx(9 * HOUR)));
    expect(second.state.heroes!['hero:p1:1']?.activeDecoys).toEqual([
      { at: 'D', signature: 8, until: 13 * HOUR },
    ]);
  });

  it('refuses a target beyond the ability range', () => {
    expect(errCode(kernel.applyAction(world(), cast('decoy', 'C'), ctx(0)))).toBe('E_OUT_OF_RANGE');
  });

  it('rejects a malformed decoy (no signature / no duration) so the cooldown is not wasted', () => {
    expect(errCode(kernel.applyAction(world(['duddecoy']), cast('duddecoy', 'B'), ctx(0)))).toBe(
      'E_BAD_EFFECT',
    );
  });

  it('rejects an ability the hero does not carry', () => {
    expect(errCode(kernel.applyAction(world([]), cast('decoy', 'B'), ctx(0)))).toBe(
      'E_NOT_EQUIPPED',
    );
  });
});
