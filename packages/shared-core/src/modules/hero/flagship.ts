import type { ModuleSetupApi } from '../../kernel/module';
import type { Hero } from '../../state/gameState';
import type { GameData, ShipSlotType, ModuleDef } from '../../data/schemas';
import { heroFlagshipChoices, skillFitsHull } from '../../state/heroFlagship';
import { validateInstalled } from '../../util/fitting';
import type { SlotCounts } from '../../util/loadout';
import { moduleAllowed } from '../../util/loadout';
import { beginHeroChange } from './refit';

export function registerHeroFlagship(
  api: ModuleSetupApi,
  slotsOf: (hero: Hero, unit: string, data: GameData) => SlotCounts,
): void {
  api.onAction('hero.flagship', (action, h) => {
    const p = action.payload as { heroId?: string; unit?: string; modules?: string[] };
    if (
      typeof p.heroId !== 'string' ||
      typeof p.unit !== 'string' ||
      !Array.isArray(p.modules) ||
      !p.modules.every((id) => typeof id === 'string')
    )
      return h.reject('E_BAD_PAYLOAD');
    const owned = h.state.heroes?.[p.heroId];
    if (!owned || owned.owner !== action.playerId) return h.reject('E_FORBIDDEN');
    // Where and at what price — the one refit rule of every kit axis (HPR-1.6.1).
    const { target: hero, commit } = beginHeroChange(h, owned);
    if (!heroFlagshipChoices(h.state, hero, h.ctx.data).includes(p.unit))
      return h.reject('E_NOT_OWNED');
    // The atomic hull change may retain/remove fittings, never mint another module.
    if (p.modules.some((id) => !(hero.modules ?? []).includes(id))) return h.reject('E_NOT_OWNED');
    if (h.state.match.flagshipModules === false && p.modules.length) return h.reject('E_NOT_ALLOWED');
    const unit = p.unit;
    const def = h.ctx.data.units[unit]!;
    const slots = slotsOf(hero, unit, h.ctx.data);
    const fit = validateInstalled<ModuleDef>(
      {
        item: (id) => h.ctx.data.modules[id],
        category: (m) => m.slot,
        capacity: (c) => slots[c as ShipSlotType],
        wildcard: def.slots.universal ?? 0,
        allowed: (m) => moduleAllowed(unit, def, m),
      },
      p.modules,
    );
    if (!fit.ok) return h.reject('E_NO_SLOT');
    hero.flagship = unit;
    hero.modules = [...p.modules];
    // A skill tied to the old hull goes back to the pool (HPR-1.7.2); the card stays owned.
    // A legacy hero without `equipped` wears every owned ability, as `equippedOf` reads it.
    const worn = hero.equipped ?? (hero.abilities ?? []).filter((id): id is string => id !== null);
    const off = worn.filter((id) => !skillFitsHull(id, unit, h.ctx.data));
    if (off.length) hero.equipped = worn.filter((id) => !off.includes(id));
    commit();
    for (const abilityId of off) h.emit('hero.unequipped', { owner: hero.owner, heroId: hero.id, abilityId });
    h.emit('hero.flagship.changed', { owner: hero.owner, heroId: hero.id, unit });
  });
}
