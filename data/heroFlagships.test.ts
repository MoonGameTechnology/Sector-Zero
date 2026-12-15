/**
 * Линейка флагманских корпусов героя (HPR-1.7.2, §0.40 hero-progression-roadmap.md).
 *
 * Флагман — свой корпус с трейтами `hero` и `flagship`: обычные корпуса герою больше не
 * предлагаются. Роли разведены отсеками и статами, а бюджет отсеков у всех тот же, что у
 * родного корпуса, — иначе выбор корпуса превратился бы в «больше слотов», а не в роль.
 * Навык с требованием корпуса называет только флагманы, иначе его нельзя было бы надеть.
 */
import { describe, expect, it } from 'vitest';
import { shippedGameData } from './bundle';
import { canEquip } from '../packages/shared-core/src/util/loadout';

const data = shippedGameData();
const flagships = Object.keys(data.units).filter((id) => data.units[id]!.traits.includes('flagship'));
const bays = (id: string): number => {
  const s = data.units[id]!.slots;
  return s.weapon + s.defense + s.utility + (s.universal ?? 0);
};

describe('флагманские корпуса', () => {
  it('три роли — штурм, бастион, рейдер — и все они корпуса героя', () => {
    expect(flagships).toEqual(['hero_assault', 'hero_bastion', 'hero_raider']);
    for (const id of flagships) expect(data.units[id]!.traits).toContain('hero');
  });

  it('бюджет отсеков как у родного корпуса, роль — в раскладке', () => {
    for (const id of flagships) expect(bays(id)).toBe(bays('hero'));
    expect(data.units.hero_assault!.slots.weapon).toBe(2);
    expect(data.units.hero_bastion!.slots.defense).toBe(2);
    expect(data.units.hero_raider!.slots.utility).toBe(2);
  });

  it('навык с требованием корпуса называет только корпуса героя', () => {
    const skills = [...Object.values(data.heroAbilities), ...Object.values(data.heroPassives)];
    for (const skill of skills)
      for (const hull of skill.hulls ?? []) expect(data.units[hull]?.traits).toContain('hero');
  });
});

describe('геройские модули (HPR-1.7.5)', () => {
  // Признак «только для героя» — список ВСЕХ корпусов героя в `allowed.units`, а не трейт
  // `hero`: трейт несёт и выданный Роем `swarm_leviathan`, ему эти модули не положены.
  const heroShips = ['hero', ...flagships];
  const heroModules = Object.keys(data.modules).filter((id) => data.modules[id]!.allowed?.units.includes('hero'));
  const fits = (hull: string, module: string) => canEquip(hull, data.units[hull]!, [], module, data);

  it('пять модулей героя открыты каждому корпусу героя', () => {
    expect(heroModules.sort()).toEqual(['cloak_field', 'repair_tender', 'revival_pod', 'rocket_mine_layer', 'salvage_rig', 'tractor_beam']);
    for (const id of heroModules) expect([...data.modules[id]!.allowed!.units].sort(), id).toEqual([...heroShips].sort());
  });

  it('ставятся на любой корпус героя и отказывают обычному стабильным кодом', () => {
    for (const module of heroModules) {
      const slot = data.modules[module]!.slot;
      for (const hull of heroShips)
        if (data.units[hull]!.slots[slot] > 0) expect(fits(hull, module), `${module} → ${hull}`).toEqual({ ok: true });
      expect(fits('cruiser', module)).toEqual({ ok: false, code: 'E_NOT_ALLOWED' });
      expect(fits('swarm_leviathan', module).ok, `${module} → swarm_leviathan`).toBe(false);
    }
  });
});
