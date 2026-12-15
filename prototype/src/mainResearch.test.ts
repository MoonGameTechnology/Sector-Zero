import { describe, expect, it } from 'vitest';
import { newGame, networkSeats } from './matchSetup';
import { data } from './gameData';
import { order, advance, canOrder, traceHooks } from './protoKernel';
import { HOUR } from './time';
import { act, buildBuilding, buildUnit, researchTech, spawnHero } from '../../decisions/actions';
import { matchBuildingHours, matchHours, technologyLock, techInMatch, technologiesUnlocking } from '../../packages/shared-core/src/index';
import { TECH_BRANCHES, techTreeHtml } from './techTree';
import { aiOrders } from './ai';
import type { MapId } from './mapCatalog';

const fresh = (id: MapId = 'duel-1') => newGame({ mapId: id, seats: networkSeats('ffa', id) });
const rich = () => {
  const s = fresh();
  s.players.p1!.resources = { credits: 10000, metal: 10000, microelectronics: 1000, food: 1000, energy: 1000 };
  return s;
};

describe('main-game research progression', () => {
  it.each(['duel-1', 'ffa-4'] as const)('%s starts every seat with only the scout researched and deployed', (id) => {
    const s = fresh(id);
    expect(s.techRules?.ruleset).toBe('main');
    for (const p of Object.values(s.players)) {
      expect(p.technologies?.completed).toEqual(['scout_design']);
      expect(Object.values(s.fleets).filter((f) => f.owner === p.id).flatMap((f) => f.units))
        .toEqual([{ unit: 'scout', count: 1 }]);
    }
    expect(Object.values(s.heroes ?? {}).some((h) => h.alive)).toBe(false);
    expect(Object.values(s.planets).filter((p) => p.owner).every((p) => p.garrison.length > 0)).toBe(true);
    expect(JSON.parse(JSON.stringify(s)).techRules).toEqual(s.techRules);
  });

  it('has 62 nodes, six branches, valid unlock references and no prerequisite cycles', () => {
    const s = fresh();
    const ids = Object.keys(data.technologies).filter((id) => !data.technologies[id]!.grantOnly && techInMatch(s, id, data));
    expect(ids).toHaveLength(62);
    expect(new Set(ids.map((id) => data.technologies[id]!.branch)).size).toBe(6);
    const visit = (id: string, chain: string[] = []) => {
      expect(chain, id).not.toContain(id);
      const def = data.technologies[id]!;
      expect(def).toBeDefined();
      for (const parent of def.prerequisites) {
        expect(ids).toContain(parent);
        visit(parent, [...chain, id]);
      }
      for (const unit of def.unlocks.units ?? []) expect(data.units[unit], unit).toBeDefined();
      for (const building of def.unlocks.buildings ?? []) expect(data.buildings[building], building).toBeDefined();
    };
    ids.forEach((id) => visit(id));
    const html = TECH_BRANCHES.map((b) => techTreeHtml(s, 'p1', b.key, null)).join('');
    for (const id of ids.filter((id) => id !== 'scout_design')) expect(html).toContain(`data-tech="${id}"`);
  });

  it('opens the three missile hulls before damage, flight speed and orbital resonance', () => {
    const s = fresh();
    s.time += 20 * 24 * HOUR;
    const player = s.players.p1!;
    const progression = [
      ['guidance_arrays', 'cruise_missile'],
      ['shard_payloads', 'shard_missile'],
      ['nuclear_payloads', 'nuclear_missile'],
    ] as const;
    const lock = (id: string) => technologyLock(data.technologies[id]!, s, 'p1', data, id);
    expect(technologiesUnlocking(data, 'building', 'missile_silos', s)).toEqual(['missile_infrastructure']);
    expect(lock('missile_infrastructure')).toBeNull();
    expect(lock('guidance_arrays')).not.toBeNull();
    player.technologies!.completed.push('missile_infrastructure');
    for (const [tech, unit] of progression) {
      expect(technologiesUnlocking(data, 'unit', unit, s)).toEqual([tech]);
      expect(lock('warhead_miniaturization')).not.toBeNull();
      expect(lock(tech)).toBeNull();
      player.technologies!.completed.push(tech);
    }
    expect(lock('warhead_miniaturization')).toBeNull();
    expect(lock('orbital_resonance')).not.toBeNull();
    player.technologies!.completed.push('warhead_miniaturization');
    expect(lock('saturation_barrage')).toBeNull();
    expect(lock('orbital_resonance')).toBeNull();
    const basic = data.units.cruise_missile!.warhead!;
    expect(data.units.shard_missile!.warhead!.blastRadius).toBeGreaterThan(basic.blastRadius);
    expect(data.units.nuclear_missile!.warhead!.structureMultiplier).toBe(3);
  });

  it('gates every ordinary human unit independently in the authoritative construction hook', () => {
    const s = fresh();
    const units = Object.entries(data.units).filter(([, u]) =>
      !['swarm', 'pirates', 'neutral'].includes(u.faction) && !u.traits.includes('issued'));
    for (const [id, u] of units) {
      const locks = technologiesUnlocking(data, 'unit', id, s);
      expect(locks, id).toHaveLength(1);
      // The hero's hulls share one research: flagship command opens the native hull and
      // every flagship hull a player may own (HPR-1.7.2).
      if (u.traits.includes('hero')) expect(data.technologies[locks[0]!]!.unlocks.units, id).toContain(id);
      else expect(data.technologies[locks[0]!]!.unlocks.units, id).toEqual([id]);
      const trace = traceHooks(s, [{ name: 'construction.requirement', base: { allowed: true }, args: { playerId: 'p1', kind: 'unit', id } }]);
      expect(trace?.[0]?.value, id).toEqual(id === 'scout' ? { allowed: true } : { allowed: false, code: 'E_TECH_LOCKED' });
    }
  });

  it('earns the first military research prices and then constructs the unlocked ship', () => {
    let s = fresh();
    expect(canOrder(s, buildUnit('p1', 'home_1', 'frigate'))).toBe('E_TECH_LOCKED');
    for (const tech of ['frigate_design', 'militia_training']) {
      for (let hours = 0; hours < 160 && canOrder(s, researchTech('p1', tech)) === 'E_INSUFFICIENT'; hours++)
        s = advance(s, s.time + HOUR).state;
      const r = order(s, researchTech('p1', tech), s.time);
      expect(r.error).toBeUndefined(); s = r.state;
    }
    s = advance(s, s.time + 2 * HOUR).state;
    expect(s.players.p1!.technologies!.completed).toEqual(expect.arrayContaining(['frigate_design', 'militia_training']));
    expect(canOrder(s, buildUnit('p1', 'home_1', 'frigate'))).toBeNull();
    expect(canOrder(s, buildUnit('p1', 'home_1', 'cruiser'))).toBe('E_TECH_LOCKED');
  });

  it('keeps basic infrastructure open and unlocks special buildings by research', () => {
    let s = rich();
    expect(canOrder(s, buildBuilding('p1', 'home_1', 'barracks'))).toBeNull();
    expect(canOrder(s, buildBuilding('p1', 'home_1', 'spaceport'))).toBe('E_TECH_LOCKED');
    const r = order(s, researchTech('p1', 'spaceport_infrastructure'), s.time);
    const hours = matchHours(s, data.technologies.spaceport_infrastructure!.researchTimeHours);
    expect(r.error).toBeUndefined(); s = advance(r.state, (hours + 1) * HOUR).state;
    expect(canOrder(s, buildBuilding('p1', 'home_1', 'spaceport'))).toBeNull();
  });

  it('requires completed local silos and a spaceport for each researched missile', () => {
    let s = rich();
    const home = 'home_1';
    const silo = buildBuilding('p1', home, 'missile_silos');
    expect(canOrder(s, silo)).toBe('E_TECH_LOCKED');
    s.players.p1!.technologies!.completed.push('missile_infrastructure', 'guidance_arrays', 'shard_payloads', 'nuclear_payloads');
    const other = Object.values(s.planets).find(p => p.owner === null)!;
    other.owner = 'p1';
    other.buildings.push({ type: 'missile_silos', level: 1, hp: 30 });
    const units = ['cruise_missile', 'shard_missile', 'nuclear_missile'];
    const check = (code: string | null) => {
      for (const unit of units) expect(canOrder(structuredClone(s), buildUnit('p1', home, unit)), unit).toBe(code);
    };
    check('E_NO_MISSILE_SILO');
    const started = order(s, silo, s.time);
    expect(started.error).toBeUndefined();
    s = started.state;
    check('E_NO_MISSILE_SILO');
    s = advance(s, s.time + matchBuildingHours(s, data.buildings.missile_silos!.buildTimeHours) * HOUR + HOUR).state;
    check('E_NO_PORT');
    s.planets[home]!.buildings.push({ type: 'spaceport', level: 1, hp: data.buildings.spaceport!.hp });
    check(null);
    const first = order(s, buildUnit('p1', home, 'cruise_missile'), s.time);
    expect(first.error).toBeUndefined();
    const second = order(first.state, buildUnit('p1', home, 'shard_missile'), s.time);
    expect(second.error).toBeUndefined();
    s = second.state;
    expect(s.planets[home]!.buildQueue?.some(q => q.unit === 'shard_missile')).toBe(true);
    s.planets[home]!.buildings.find(b => b.type === 'missile_silos')!.hp = 0;
    check('E_NO_MISSILE_SILO');
    const active = s.scheduled.find(e => e.type === 'construction.complete' && (e.payload as { unit?: string }).unit === 'cruise_missile')!;
    const paused = order(s, act('p1', 'construction.cancel', { planetId: home, seq: active.seq }), s.time + HOUR);
    expect(paused.error).toBeUndefined();
    expect(paused.state.planets[home]!.buildQueue ?? []).toEqual([]);
    expect(paused.state.scheduled.some(e => e.type === 'construction.complete' && (e.payload as { unit?: string }).unit === 'shard_missile')).toBe(false);
    expect(canOrder(paused.state, act('p1', 'construction.resume', { planetId: home, id: active.seq }))).toBe('E_NO_MISSILE_SILO');
  });

  it('cannot bypass the opening through a free hero deployment', () => {
    const s = rich(); const id = Object.values(s.heroes!).find((h) => h.owner === 'p1')!.id;
    const action = spawnHero('p1', id, 'home_1');
    expect(canOrder(s, action)).toBe('E_TECH_LOCKED');
    s.players.p1!.technologies!.completed.push('signal_corps', 'flagship_command');
    expect(canOrder({ ...s }, action)).toBeNull();
  });

  it('keeps the additional gates out of legacy/campaign research', () => {
    const s = newGame();
    expect(technologyLock(data.technologies.frigate_design!, s, 'p1', data, 'frigate_design')).toBe('E_NOT_IN_MATCH');
    expect(technologiesUnlocking(data, 'unit', 'frigate', s)).toEqual([]);
    expect(techTreeHtml(s, 'p1', 'space', null)).not.toContain('data-tech="frigate_design"');
    expect(canOrder(s, buildUnit('p1', 'A', 'frigate'))).not.toBe('E_TECH_LOCKED');
  });

  it.each(['weak', 'strong'] as const)('%s AI researches its opening instead of remaining scout-only', (profile) => {
    let s = fresh();
    s.players.p2!.ai = true;
    let research = 0;
    for (let hour = 0; hour <= 160; hour += 2) {
      s = advance(s, hour * HOUR).state;
      for (const a of aiOrders(s, 'p2', 'expand', profile)) {
        const result = order(s, a, s.time);
        expect(result.error, a.type).not.toBe('E_TECH_LOCKED');
        if (!result.error && a.type === 'technology.research') research++;
        s = result.state;
      }
    }
    expect(research).toBeGreaterThan(0);
    expect(s.players.p2!.technologies!.completed).toContain('militia_training');
    expect(s.players.p2!.technologies!.completed).toContain('frigate_design');
  });
});
