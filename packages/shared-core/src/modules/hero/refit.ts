/**
 * Переоснащение героя (HPR-1.6.1, резолюции §0.36/§0.37 и владельца 2026-12-09): одно правило
 * «где и почём» на все оси снаряжения — навыки (`hero.equip`/`hero.unequip`), модули
 * (`hero.install`/`hero.uninstall`) и корпус (`hero.flagship`).
 *
 * 1. **Резерв** (жив, корабля нет, не мобилизуется) — бесплатно и сразу, как прежде.
 * 2. **Мёртвый** — где угодно, за ресурсы ступени (`heroGrades[grade].refit.cost`), один раз за
 *    гибель; времени сверх возвращения нет, воскреснет уже в новом.
 * 3. **Живой корабль в поле** — только стоя в СТОЛИЦЕ (`state.capital[owner]`, иначе
 *    `hero.home` — столицу могли ни разу не назначить), не в бою; за ресурсы и
 *    `refit.hours`. Пока идёт срок, ВСЁ заказанное копится в заявке `fleet.refit` и вступает в
 *    силу разом в конце; новые правки в эту заявку бесплатны и срок не двигают.
 * 4. **Вылет снимает заявку и возвращает цену** — как погрузку (`army.ts`). Окно «сразу /
 *    после переоснащения» — клиентское: флот с заявкой не свободен (`fleetIdle`), поэтому
 *    шаг плана ждёт конца сам.
 * 5. **Гибель во время срока** — заявка гибнет с кораблём; мёртвый герой меняется по п. 2.
 *
 * Обработчики действий не знают, куда идёт правка: они меняют `target` — самого героя (п. 1–2)
 * или его копию с заказанным снаряжением (п. 3) — и зовут `commit()`.
 */
import { hoursToMs } from '../../action/types';
import type { HandlerContext, ModuleSetupApi } from '../../kernel/module';
import type { Fleet, Hero } from '../../state/gameState';
import type { HeroKit } from '../../state/heroKit';
import { heroFlagshipUnit } from '../../state/heroFlagship';
import { heroRefitMode } from '../../state/heroRefit';
import { heroShipStack } from '../../util/heroLoadout';
import { canAfford, payCost, refundCost } from '../../util/treasury';
import { deepClone } from '../../util/clone';

export interface HeroChange {
  /** Герой, которого правит обработчик: сам герой или копия с заказанным снаряжением. */
  target: Hero;
  /** Зафиксировать правку: записать заказ в заявку или перештамповать корабль. */
  commit(): void;
}

const KIT_KEYS = ['flagship', 'modules', 'moduleSnapshot', 'equipped'] as const;

function kitOf(hero: Hero): HeroKit {
  const kit: HeroKit = {};
  for (const key of KIT_KEYS) {
    const value = hero[key];
    if (value !== undefined) (kit as Record<string, unknown>)[key] = deepClone(value);
  }
  return kit;
}

function wearKit(hero: Hero, kit: HeroKit): void {
  for (const key of KIT_KEYS) {
    if (kit[key] === undefined) delete hero[key];
    else (hero as unknown as Record<string, unknown>)[key] = kit[key];
  }
}

function charge(h: HandlerContext, hero: Hero, cost: Record<string, number>): void {
  const player = h.state.players[hero.owner];
  if (!player) return h.reject('E_NO_PLAYER');
  if (!canAfford(player.resources, cost)) return h.reject('E_INSUFFICIENT');
  payCost(player.resources, cost);
}

/** Пересобрать стек корабля героя под его нынешнее снаряжение: корпус, модули, звёзды.
 *  Док в столице чинит корабль — новый корпус приходит целым. */
function restampHeroShip(h: HandlerContext, hero: Hero, fleet: Fleet, oldUnit: string): void {
  const at = fleet.units.findIndex((st) => st.heroId === hero.id);
  const index = at >= 0 ? at : fleet.units.findIndex((st) => st.unit === oldUnit && st.count > 0);
  if (index < 0) return;
  const old = fleet.units[index]!;
  const { modules: _m, moduleStars: _s, moduleRarity: _r, hp: _hp, ...rest } = old;
  fleet.units[index] = { ...rest, ...heroShipStack(h, hero, heroFlagshipUnit(hero, h.ctx.data)) };
}

/** Куда и почём идёт правка снаряжения героя (п. 1–3 шапки). Отказ — стабильным кодом. */
export function beginHeroChange(h: HandlerContext, hero: Hero): HeroChange {
  const mode = heroRefitMode(h.state, hero, h.ctx.data);
  const fleet = hero.fleetId ? h.state.fleets[hero.fleetId] : undefined;
  switch (mode.kind) {
    case 'blocked':
      return h.reject(mode.code);
    case 'free':
      return { target: hero, commit: () => undefined };
    case 'dead':
      charge(h, hero, mode.cost);
      hero.refitPaidFor = hero.cooldowns?.respawn ?? -1;
      return { target: hero, commit: () => undefined };
    case 'refitting':
      return staged(hero, fleet!, fleet!.refit!.kit);
    case 'dock': {
      charge(h, hero, mode.cost);
      if (mode.hours <= 0) {
        const oldUnit = heroFlagshipUnit(hero, h.ctx.data);
        return { target: hero, commit: () => restampHeroShip(h, hero, fleet!, oldUnit) };
      }
      const doneAt = h.ctx.now + hoursToMs(h.ctx, mode.hours);
      fleet!.refit = { heroId: hero.id, doneAt, paid: { ...mode.cost }, kit: kitOf(hero) };
      h.schedule(doneAt, 'hero.refit.done', { heroId: hero.id, doneAt });
      h.emit('hero.refit.started', { owner: hero.owner, heroId: hero.id, fleetId: fleet!.id, doneAt });
      return staged(hero, fleet!, fleet!.refit.kit);
    }
  }
}

function staged(hero: Hero, fleet: Fleet, kit: HeroKit): HeroChange {
  const target: Hero = { ...hero };
  wearKit(target, deepClone(kit));
  return {
    target,
    commit: () => {
      if (fleet.refit) fleet.refit.kit = kitOf(target);
    },
  };
}

/** Конец срока и вылет до конца (п. 3–4 шапки). */
export function registerHeroRefit(api: ModuleSetupApi): void {
  api.on('hero.refit.done', (event, h) => {
    const p = event.payload as { heroId?: string; doneAt?: number };
    const hero = typeof p.heroId === 'string' ? h.state.heroes?.[p.heroId] : undefined;
    const fleet = hero?.fleetId ? h.state.fleets[hero.fleetId] : undefined;
    // Заявку сняли (вылет) или корабль погиб — срок отработал вхолостую.
    if (!hero || !fleet?.refit || fleet.refit.heroId !== hero.id || fleet.refit.doneAt !== p.doneAt) return;
    const oldUnit = heroFlagshipUnit(hero, h.ctx.data);
    wearKit(hero, fleet.refit.kit);
    delete fleet.refit;
    restampHeroShip(h, hero, fleet, oldUnit);
    h.emit('hero.refitted', { owner: hero.owner, heroId: hero.id, fleetId: fleet.id });
  });

  api.on('fleet.departed', (event, h) => {
    const p = event.payload as { fleetId?: string };
    const fleet = typeof p?.fleetId === 'string' ? h.state.fleets[p.fleetId] : undefined;
    const refit = fleet?.refit;
    if (!fleet || !refit) return;
    const player = h.state.players[fleet.owner];
    if (player) refundCost(player.resources, refit.paid);
    delete fleet.refit;
    h.emit('hero.refit.cancelled', { owner: fleet.owner, heroId: refit.heroId, fleetId: fleet.id });
  });
}
