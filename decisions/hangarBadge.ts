import {
  hasMissiles,
  squadronRefueling,
  type GameData,
  type Squadron,
} from '../packages/shared-core/src/index';

/**
 * ЭСКАДРА НА СТОЯНКЕ — какой значок у базы на карте и что пишет её карточка (концепт
 * «Управление эскадрой», заказ владельца 2026-11-08).
 *
 * До этого решения эскадру на стоянке на карте не было видно: поднять её в удар можно
 * было только из «i» мира или из трюма в карточке носителя. Теперь у своей базы с
 * эскадрами стоит значок ангара, тап по нему выделяет эскадру, и у неё своя карточка.
 *
 * 1. На базе у авиации и ракет отдельные значки. Каждый считает эскадры своего типа.
 * 2. Значок готов, когда доступна хотя бы одна эскадра за ним. Самолёты ждут
 *    заправки, ракеты могут стартовать сразу; бой носителя блокирует обе группы.
 * 3. **Порядок эскадр — порядок ангара.** Он одинаков на всех клиентах, и первый тап по
 *    значку с одной эскадрой выделяет именно её, без догадок.
 * 4. **Чужих значков нет.** Состав чужого порта скрыт туманом; значок рисуется только у
 *    своей базы, и решение об этом принимает вызывающий, передавая только свои места.
 * 5. **Строка состояния — одна на все карточки эскадры:** где стоит и можно ли лететь.
 *    Причина «нельзя» называется своим словом, как в ангаре (`hangarPanel.ts`, правило 3);
 *    у заправки — срок, до которого она идёт (живой таймер рисует вызывающий). Бой
 *    носителя важнее заправки: после неё взлететь всё равно нельзя, пока он не кончится.
 */

/** Почему база не может поднять вылет; `null` — может (то же, что `HangarBlock`). */
export type BaseBlock = 'empty' | 'busy' | null;

export interface HangarBadge {
  kind: 'aircraft' | 'missile';
  ready: boolean;
  squadronIds: string[];
}

/** Live squadrons, in hangar order. Aviation goes first so guided wing selection
 * keeps its anchor when missiles share the base. */
export function hangarBadges(
  squadrons: readonly Squadron[],
  blocked: BaseBlock,
  now: number,
  data: GameData,
): HangarBadge[] {
  const aircraft: HangarBadge = { kind: 'aircraft', ready: false, squadronIds: [] };
  const missiles: HangarBadge = { kind: 'missile', ready: false, squadronIds: [] };
  for (const sq of squadrons) {
    const isMissile = hasMissiles(sq, data);
    const badge = isMissile ? missiles : aircraft;
    badge.squadronIds.push(sq.id);
    badge.ready ||= isMissile
      ? blocked !== 'busy'
      : blocked === null && !squadronRefueling(sq, now);
  }
  return [aircraft, missiles].filter((badge) => badge.squadronIds.length > 0);
}

/** Что пишет строка состояния эскадры на стоянке (правило 5). */
export type ParkedState =
  { kind: 'ready' } | { kind: 'busy' } | { kind: 'refueling'; readyAt: number };

/**
 * Состояние стоянки по ангару места и сроку заправки самой эскадры (`readyAt`, время
 * игры). Пустого ангара здесь не бывает: в нём нет эскадры.
 */
export function parkedState(
  blocked: BaseBlock,
  readyAt: number | undefined,
  now: number,
): ParkedState {
  if (blocked === 'busy') return { kind: 'busy' };
  if (readyAt !== undefined && readyAt > now) return { kind: 'refueling', readyAt };
  return { kind: 'ready' };
}

/** Точка значка на экране и эскадры за ним — то, что нарисовано в этом кадре. */
export interface BadgeHit {
  x: number;
  y: number;
  /** Половина ширины и высоты цели для пальца или мыши. */
  halfW: number;
  halfH: number;
  squadronIds: readonly string[];
}

/**
 * Значок под тапом: ближайший из тех, чей прямоугольник накрывает точку. Значок — отдельная
 * цель для пальца, не меньше 44 px на телефоне, поэтому ширину цели задаёт вызывающий.
 */
export function badgeAt(hits: readonly BadgeHit[], x: number, y: number): BadgeHit | null {
  let best: BadgeHit | null = null;
  let bestD = Infinity;
  for (const h of hits) {
    if (Math.abs(x - h.x) > h.halfW || Math.abs(y - h.y) > h.halfH) continue;
    const d = Math.hypot(x - h.x, y - h.y);
    if (d < bestD) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

/**
 * Что выбирает тап по значку. Одна эскадра — сразу её. Несколько: на ПК повторный тап по
 * тому же значку берёт следующую по кругу (как стопка флотов, `tapCycle.ts`, правило 2),
 * а на телефоне открывается короткий список (`list`).
 */
export function badgeTap(
  squadronIds: readonly string[],
  current: string | null,
  phone: boolean,
): { pick: string } | { list: readonly string[] } | null {
  if (squadronIds.length === 0) return null;
  if (squadronIds.length === 1) return { pick: squadronIds[0]! };
  if (phone) return { list: squadronIds };
  const at = current === null ? -1 : squadronIds.indexOf(current);
  return { pick: squadronIds[(at + 1) % squadronIds.length]! };
}
