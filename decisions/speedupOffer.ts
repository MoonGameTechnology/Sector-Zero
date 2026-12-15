/**
 * Что предложить игроку у идущей очереди (TEC-3.2, `docs/time-economy-roadmap.md`): бесплатно
 * закончить, купить ускорение за ◆ или ничего.
 *
 * 1. **Последние минуты — даром.** Остаток не больше `freeFinishMinutes` — кнопка «Закончить»,
 *    ни ◆, ни бюджета (правило ядра `finishesFree`). Она есть в любой партии.
 * 2. **До 12 реальных часов за нажатие.** Когда укладывается весь остаток, последние
 *    бесплатные минуты завершаются тем же нажатием. Оплачивается только доступная часть
 *    из бюджета партии. Цены и запросы измеряются игровыми часами.
 * 3. **Платить можно только там, где есть кошелёк.** Сетевая партия с аккаунтом, золото не
 *    выключено (`goldActions`), матрица времени есть — иначе платной кнопки нет совсем, а не
 *    серой: игроку незачем видеть цену того, что здесь не продаётся.
 * 4. **Остаток бюджета — словом рядом с ценой** («можно ещё 3 ч 20 мин»), округлён вниз до
 *    10 минут: число растёт с ходом партии, а подпись не должна дёргаться.
 */
import {
  finishesFree,
  speedupLeftHours,
  speedupPrice,
  timeScaleOf,
  type Context,
  type GameState,
  resourceForHours,
  resourceCardHours,
} from '../packages/shared-core/src/index';

import { MAX_QUEUE_SPEEDUP_HOURS } from '../packages/protocol/src/index';

export type SpeedupOffer =
  | { kind: 'finish' }
  | { kind: 'buy'; hours: number; price: number; leftHours: number; realHours: number; finish: boolean }
  | { kind: 'none' }
  /** Ускорять есть что, но суточный бюджет K исчерпан: кнопка видна с причиной
   *  (`decisions/orderGate.ts`, заказ владельца 2026-11-26). */
  | { kind: 'spent' };

const MINUTE = 1 / 60;
const floorMinutes = (hours: number, step: number): number =>
  Math.floor(hours / (step * MINUTE) + 1e-9) * step * MINUTE;

/**
 * Предложение для очереди с остатком `remainingHours` игровых часов. `paid` — правило 3 со
 * стороны клиента (сетевая партия и аккаунт); золото и матрицу проверяет само решение.
 */
export function speedupOffer(
  state: GameState,
  me: string,
  remainingHours: number,
  ctx: Context,
  paid: boolean,
  clockScale = 1,
): SpeedupOffer {
  const def = ctx.data.timeValue;
  if (!(remainingHours > 0)) return { kind: 'none' };
  if (finishesFree(remainingHours, def)) return { kind: 'finish' };
  if (!paid || state.match.goldActions === false || !(def.sovereignsPerHour > 0)) return { kind: 'none' };
  const left = speedupLeftHours(state, me, def, ctx);
  const rate = timeScaleOf(ctx) * clockScale;
  const step = 12 * rate;
  const paidRemainder = remainingHours - def.freeFinishMinutes * MINUTE;
  const finish = remainingHours <= step && paidRemainder <= left && paidRemainder <= MAX_QUEUE_SPEEDUP_HOURS;
  const hours = finish ? paidRemainder : floorMinutes(Math.min(step, left, paidRemainder, MAX_QUEUE_SPEEDUP_HOURS), 1);
  if (!(hours > 0)) return left < MINUTE ? { kind: 'spent' } : { kind: 'none' };
  return {
    kind: 'buy', hours, finish,
    realHours: (finish ? remainingHours : hours) / rate,
    price: speedupPrice(state, me, hours, def, ctx),
    leftHours: floorMinutes(left / rate, 10),
  };
}

/** Покупка ресурса за ◆ (TEC-4): тот же бюджет K и та же цена часа, что у ускорения. Шаг —
 *  час, а когда бюджета меньше часа — его остаток (вниз до минуты); ресурс — сколько стоят эти
 *  часы по матрице, вниз до целого. Нечего купить (нет кошелька, золота, матрицы, ресурса в
 *  ней или бюджета) — `null`. */
export function resourceOffer(
  state: GameState,
  me: string,
  resource: string,
  ctx: Context,
  paid: boolean,
): { hours: number; amount: number; price: number; leftHours: number } | null {
  const def = ctx.data.timeValue;
  if (!paid || state.match.goldActions === false || !Object.hasOwn(def.referenceHour, resource)) return null;
  const left = speedupLeftHours(state, me, def, ctx);
  const hours = floorMinutes(Math.min(1, left), 1);
  const amount = Math.floor(resourceForHours(resource, hours, def));
  if (hours < MINUTE || amount < 1) return null;
  return { hours, amount, price: speedupPrice(state, me, hours, def, ctx), leftHours: floorMinutes(left, 10) };
}

/** Карточка в инвентаре аккаунта (TEC-6), как её отдаёт `GET /meta-economy/me`. */
export interface CardStock {
  id: string;
  kind: 'speedup' | 'resources';
  hours: number;
  count: number;
  resource?: string;
  units?: number;
}

/** Какую карточку ускорения предложить у очереди (TEC-6): самую длинную, что не длиннее
 *  остатка (ничего не сгорит), а если все длиннее — самую короткую. Последние бесплатные
 *  минуты, партия без золота и пустой бюджет — карточки не предлагаются. */
export function queueCardChoices(
  state: GameState, me: string, remainingHours: number, ctx: Context, cards: readonly CardStock[],
): CardStock[] {
  const def = ctx.data.timeValue;
  if (!(remainingHours > 0) || finishesFree(remainingHours, def) || state.match.goldActions === false) return [];
  const left = speedupLeftHours(state, me, def, ctx);
  const owned = cards.filter(c => c.kind === 'speedup' && c.count > 0 && Math.min(c.hours, remainingHours) <= left + 1e-9);
  return owned.sort((a, b) => {
    const aFits = a.hours <= remainingHours + 1e-9;
    const bFits = b.hours <= remainingHours + 1e-9;
    if (aFits !== bFits) return aFits ? -1 : 1;
    return aFits ? b.hours - a.hours : a.hours - b.hours;
  });
}

export function cardOffer(
  state: GameState,
  me: string,
  remainingHours: number,
  ctx: Context,
  cards: readonly CardStock[],
): CardStock | null {
  return queueCardChoices(state, me, remainingHours, ctx, cards)[0] ?? null;
}

/** Карточки ресурсов, которые можно применить сейчас: в бюджете и с ненулевой добычей. */
export function resourceCards(
  state: GameState,
  me: string,
  resource: string,
  ctx: Context,
  cards: readonly CardStock[],
  fixedUnits = true,
): Array<CardStock & { amount: number }> {
  const def = ctx.data.timeValue;
  if (state.match.goldActions === false || !Object.hasOwn(def.referenceHour, resource)) return [];
  const left = speedupLeftHours(state, me, def, ctx);
  return cards
    .filter((c) => c.kind === 'resources' && (!c.resource || c.resource === resource) && c.count > 0 && resourceCardHours(resource, c.hours, c.units, def, fixedUnits) <= left + 1e-9)
    .map((c) => ({ ...c, amount: c.units ?? Math.floor(resourceForHours(resource, c.hours, def)) }))
    .filter((c) => c.amount >= 1)
    .sort((a, b) => a.hours - b.hours);
}

/** Ответ сервера окончательный (итог записан или ничего не списано) или запрос надо повторить
 *  тем же `requestId`: 503 и обрыв — итог неизвестен; 401 — сервер запрос не смотрел, а
 *  прежняя попытка под этим номером могла уже списать ◆. */
export function speedupAnswerFinal(status: number): boolean {
  return status !== 503 && status !== 0 && status !== 401;
}
