/**
 * Где и почём сейчас пойдёт смена снаряжения героя (HPR-1.6.1) — один читатель правила на
 * ядро (`modules/hero/refit.ts`, оно списывает и ставит заявку) и на экран героя (он
 * показывает цену, срок и причину отказа ДО нажатия). Правило — в шапке `refit.ts`.
 */
import { heroCapital } from './heroes';
import type { GameData } from '../data/schemas';
import type { GameState, Hero, ResourceBag } from './gameState';

export type HeroRefitMode =
  /** Резерв, или мёртвый, чья смена за эту гибель уже оплачена: бесплатно и сразу. */
  | { kind: 'free' }
  /** Мёртвый: первая смена за гибель списывает `cost`, времени сверх возвращения нет. */
  | { kind: 'dead'; cost: ResourceBag }
  /** Живой в столице: `cost` и `hours`; при `hours` 0 смена вступает сразу. */
  | { kind: 'dock'; cost: ResourceBag; hours: number }
  /** Идёт переоснащение: правки копятся в заявке бесплатно и вступят в `doneAt`. */
  | { kind: 'refitting'; doneAt: number }
  /** Сменить нельзя — стабильный код отказа. */
  | { kind: 'blocked'; code: 'E_HERO_MOBILIZING' | 'E_NOT_AT_CAPITAL' | 'E_IN_BATTLE' };

/** Цена и срок смены по ступени героя; нет записи — бесплатно и сразу. */
export function heroRefitRule(hero: Hero, data: GameData): { cost: ResourceBag; hours: number } {
  return data.heroGrades[hero.grade ?? '']?.refit ?? { cost: {}, hours: 0 };
}

export function heroRefitMode(state: GameState, hero: Hero, data: GameData): HeroRefitMode {
  if (hero.mobilization) return { kind: 'blocked', code: 'E_HERO_MOBILIZING' };
  const fleet = hero.fleetId ? state.fleets[hero.fleetId] : undefined;
  const rule = heroRefitRule(hero, data);
  if (!fleet) {
    if (hero.alive !== false || hero.refitPaidFor === (hero.cooldowns?.respawn ?? -1)) return { kind: 'free' };
    return { kind: 'dead', cost: rule.cost };
  }
  // Столицу могли ни разу не назначить: тогда якорь — `hero.home`, как у возвращения.
  const capital = heroCapital(state, hero);
  if (!capital || fleet.movement || fleet.edge || fleet.location !== capital) return { kind: 'blocked', code: 'E_NOT_AT_CAPITAL' };
  if (fleet.battleId) return { kind: 'blocked', code: 'E_IN_BATTLE' };
  if (fleet.refit) return { kind: 'refitting', doneAt: fleet.refit.doneAt };
  return { kind: 'dock', cost: rule.cost, hours: rule.hours };
}

/** Герой таким, каким его надо ПОКАЗАТЬ: с заказанным снаряжением, пока идёт переоснащение,
 *  — иначе правка игрока будто не сработала бы до конца срока. */
export function heroWithPendingKit(state: GameState, hero: Hero): Hero {
  const kit = hero.fleetId ? state.fleets[hero.fleetId]?.refit?.kit : undefined;
  if (!kit) return hero;
  const view: Hero = { ...hero };
  for (const key of ['flagship', 'modules', 'moduleSnapshot', 'equipped'] as const) {
    if (kit[key] === undefined) delete view[key];
    else (view as unknown as Record<string, unknown>)[key] = kit[key];
  }
  return view;
}
