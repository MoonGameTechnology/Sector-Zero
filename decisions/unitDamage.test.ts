import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeGameDataBundle } from '../packages/shared-core/src/data/loadGameData';
import { effectiveStats, parseGameData, type GameData } from '../packages/shared-core/src/index';
import { DAMAGE_TARGETS, DAMAGE_TARGET_KEY, unitDamageProfile } from './unitDamage';

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const data: GameData = parseGameData(
  composeGameDataBundle((name) => JSON.parse(readFileSync(path.join(dataDir, name), 'utf8'))),
);

const profile = (unit: string): Record<string, number> => {
  const def = data.units[unit]!;
  return Object.fromEntries(unitDamageProfile(def, def.stats).map((r) => [r.target, r.value]));
};

describe('урон юнита по целям', () => {
  it('корабль: атака по кораблям, половина её по зданиям, ПРО по авиации, доля по войскам', () => {
    const st = data.units.cruiser!.stats;
    expect(profile('cruiser')).toEqual({
      ships: st.attack,
      buildings: st.attack * 0.5,
      air: st.pointDefense ?? 0,
      vehicles: st.attack * 0.05,
      infantry: st.attack * 0.1,
    });
  });

  it.each(['scout', 'scout_drone'])('%s сражается с кораблями, но не обстреливает планету', (unit) => {
    expect(profile(unit)).toMatchObject({ ships: data.units[unit]!.stats.attack, buildings: 0, vehicles: 0, infantry: 0 });
  });

  it('корабль сильнее по пехоте, шаттл — по технике (ROS-1.6b)', () => {
    expect(profile('cruiser').infantry).toBe(2 * profile('cruiser').vehicles!);
    expect(profile('bomber').vehicles).toBe(2 * profile('bomber').infantry!);
  });

  it('по войскам шаттл бьёт сильнее корабля той же атаки (ROS-1.6)', () => {
    const bomber = data.units.bomber!.stats;
    expect(profile('bomber').infantry).toBe(bomber.attack * 0.125);
    expect(profile('bomber').vehicles).toBe(bomber.attack * 0.25);
    // Безоружный десантный челнок по войскам не бьёт.
    expect(profile('landing_shuttle').infantry).toBe(0);
    const same = { attack: 20 };
    const ship = unitDamageProfile(data.units.cruiser!, same).find((r) => r.target === 'infantry')!;
    const wing = unitDamageProfile(data.units.bomber!, same).find((r) => r.target === 'infantry')!;
    expect(wing.value).toBeGreaterThan(ship.value);
  });

  it('осадный урон корабля заменяет долю атаки по зданиям', () => {
    const def = data.units.cruiser!;
    const row = unitDamageProfile(def, { ...def.stats, siegeDamage: 40 }).find(
      (r) => r.target === 'buildings',
    );
    expect(row?.value).toBe(40);
  });

  it('шаттл: бомбардировщик бьёт здания осадным уроном, перехватчик — авиацию', () => {
    const bomber = data.units.bomber!.stats;
    expect(profile('bomber').buildings).toBe(bomber.siegeDamage);
    expect(profile('bomber').ships).toBe(bomber.attack);
    expect(profile('interceptor').air).toBe(data.units.interceptor!.stats.shuttleDamage);
  });

  it.each([
    ['cruise_missile', 30, 30],
    ['shard_missile', 75, 75],
    ['nuclear_missile', 110, 330],
  ] as const)('показывает урон боевой части %s по флоту и зданиям', (id, ships, buildings) => {
    expect(profile(id)).toEqual({ ships, buildings, air: 0, vehicles: 0, infantry: 0 });
  });

  it('шаттл без осадного урона бьёт мир полной атакой', () => {
    const def = data.units.bomber!;
    const row = unitDamageProfile(def, { ...def.stats, siegeDamage: 0 }).find(
      (r) => r.target === 'buildings',
    );
    expect(row?.value).toBe(def.stats.attack);
  });

  it('наземный: ПВО по кораблям, урон по зданиям, по технике и пехоте — свои атака и оборона', () => {
    const tank = data.units.tank!.stats;
    const rows = unitDamageProfile(data.units.tank!, tank);
    const by = Object.fromEntries(rows.map((r) => [r.target, r]));
    expect(by.ships!.value).toBe(tank.aaDamage ?? 0);
    expect(by.buildings!.value).toBe(tank.buildingDamage);
    expect(by.air!.value).toBe(0);
    expect(by.vehicles).toEqual({
      target: 'vehicles',
      value: tank.attackVsVehicle,
      defense: tank.defenseVsVehicle,
    });
    expect(by.infantry).toEqual({
      target: 'infantry',
      value: tank.attackVsInfantry,
      defense: tank.defenseVsInfantry,
    });
    // Танк давит пехоту и слабее по броне (решение владельца 2026-09-25).
    expect(by.infantry!.value).toBeGreaterThan(by.vehicles!.value);
  });

  it('наземный без объявленного рода войск бьёт оба рода своей атакой и обороной', () => {
    const def = data.units.tank!;
    const bare = {
      ...def.stats,
      attackVsInfantry: undefined,
      attackVsVehicle: undefined,
      defenseVsInfantry: undefined,
      defenseVsVehicle: undefined,
    };
    const rows = unitDamageProfile(def, bare);
    const veh = rows.find((r) => r.target === 'vehicles')!;
    expect(veh.value).toBe(def.stats.attack);
    expect(veh.defense).toBe(def.stats.defense);
  });

  it('оснащение доходит до профиля: модуль ПРО виден в уроне по авиации', () => {
    const pdModule = Object.entries(data.modules).find(
      ([, m]) => (m.effects?.stats?.pointDefense ?? 0) > 0,
    );
    expect(pdModule).toBeDefined();
    const [id] = pdModule!;
    const hull = Object.entries(data.units).find(
      ([, u]) =>
        u.domain !== 'ground' &&
        !u.traits.includes('shuttle') &&
        (u.slots?.[data.modules[id]!.slot] ?? 0) > 0,
    );
    expect(hull).toBeDefined();
    const [, def] = hull!;
    const eff = effectiveStats(def, { modules: [id] }, data);
    const air = unitDamageProfile(def, eff).find((r) => r.target === 'air')!.value;
    expect(air).toBeGreaterThan(def.stats.pointDefense ?? 0);
  });

  it('пять строк у каждого юнита каталога, у каждой есть подпись', () => {
    for (const def of Object.values(data.units)) {
      const rows = unitDamageProfile(def, def.stats);
      expect(rows.map((r) => r.target)).toEqual(DAMAGE_TARGETS);
      for (const r of rows) expect(r.value).toBeGreaterThanOrEqual(0);
    }
    for (const target of DAMAGE_TARGETS) expect(DAMAGE_TARGET_KEY[target]).toMatch(/^codex\.dmg\./);
  });
});
