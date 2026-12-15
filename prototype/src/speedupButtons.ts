import { MATCH_PURCHASES_ENABLED } from '../../packages/protocol/src/matchPurchases';
/**
 * Кнопка ускорения у идущей очереди (TEC-3.2): подпись из решения `decisions/speedupOffer.ts`
 * и разбор нажатия. Стройка (конвейер мира) и исследование (окошко узла) рисуют её каждый
 * своей разметкой, а предложение и приказ — отсюда, одни на оба места.
 */
import { hoursToMs, timeScaleOf, type GameState, type QueueRef } from '../../packages/shared-core/src/index';
import { finishQueue } from '../../decisions/actions';
import { queueCardChoices, speedupOffer } from '../../decisions/speedupOffer';
import { t } from '../../localization/runtime';
import { fmtEta } from './format';
import { playerOrder } from './orderPipeline';
import { toast } from './toastStack';
import { networkClockScale } from './matchRulesCatalog';
import { ctx } from './protoKernel';
import { stockCardName } from './stockCardName';
import { cardsAvailable, cardStock, requestCard, requestSpeedup, speedupPaid } from './speedupClient';

export interface SpeedupButton {
  card?: { kind: 'speedup'; hours: number; count: number };
  act: string;
  arg: string;
  label: string;
  title: string;
  /** Приказ есть, но сейчас не пройдёт: кнопка помечена, нажатие называет причину. */
  gated?: true;
}

/** Кнопка для очереди, которая закончится в `at`: `kind` — стройка (`build`) или наука
 *  (`tech`), `id` — номер заказа или технология. `undefined` — предлагать нечего. */
export function speedupButton(
  s: GameState,
  me: string,
  at: number,
  kind: 'build' | 'tech',
  id: string,
): SpeedupButton | undefined {
  if (!MATCH_PURCHASES_ENABLED) return undefined;
  const c = ctx(s.time, s);
  const offer = speedupOffer(s, me, (at - s.time) / hoursToMs(c, 1), c, speedupPaid(), networkClockScale());
  if (offer.kind === 'finish')
    return { act: `finish${kind}`, arg: id, label: `✓ ${t('speedup.finish')}`, title: t('speedup.finish.title') };
  // Бюджет на сутки исчерпан: кнопка видна, нажатие объясняет, когда он вырастет.
  if (offer.kind === 'spent')
    return { act: 'speedwhy', arg: id, label: t('speedup.spent'), title: t('speedup.spent.why'), gated: true };
  if (offer.kind !== 'buy') return undefined;
  const time = fmtEta(offer.realHours);
  // The server recalculates a shorter order at purchase time. Whole-minute bounds keep
  // passive refreshes from replacing the touch target for every elapsed millisecond.
  const limit = offer.finish ? Math.ceil(offer.hours * 60) / 60 : offer.hours;
  return {
    act: `speed${kind}`,
    arg: JSON.stringify([id, limit, offer.price, timeScaleOf(c) * networkClockScale(), offer.finish]),
    label: offer.finish ? t('speedup.finish-paid', { time, n: offer.price }) : t('speedup.buy', { time, n: offer.price }),
    title: offer.finish ? t('speedup.finish-paid.title', { time }) : t('speedup.buy.title', { time, n: offer.price, left: fmtEta(offer.leftHours) }),
  };
}

/** Кнопка карточки ускорения из инвентаря аккаунта (TEC-6) рядом с кнопкой за ◆. */
export function cardButtons(
  s: GameState, me: string, at: number, kind: 'build' | 'tech', id: string,
): SpeedupButton[] {
  if (s.match.goldActions === false || !cardsAvailable()) return [];
  const c = ctx(s.time, s);
  const cards = queueCardChoices(s, me, (at - s.time) / hoursToMs(c, 1), c, cardStock());
  return cards.map(card => {
    const name = stockCardName(card.id, card.hours, card.resource);
    return {
      card: { kind: 'speedup', hours: card.hours, count: card.count },
      act: `card${kind}`, arg: `${id}:${card.id}`,
      label: t('speedup.card', { card: name, n: card.count }),
      title: t('speedup.card.title', { card: name }),
    };
  });
}

const refOf = (kind: string, id: string): QueueRef | null =>
  kind === 'build'
    ? Number.isInteger(Number(id)) && id !== ''
      ? { kind: 'construction', seq: Number(id) }
      : null
    : kind === 'tech' && id
      ? { kind: 'research', technology: id }
      : null;

/** Нажатие кнопки из {@link speedupButton}; `false` — это не она. */
export function speedupAct(act: string, arg: string, me: string): boolean {
  if (!MATCH_PURCHASES_ENABLED && !(act === 'cardbuild' || act === 'cardtech')) return false;
  if (act === 'speedwhy') return (toast(t('speedup.spent.why')), true);
  const m = /^(speed|finish|card)(build|tech)$/.exec(act);
  if (!m) return false;
  if (m[1] === 'speed') {
    const [id, hours, maxPrice, rate, finish] = JSON.parse(arg) as [string, number, number, number, boolean];
    const ref = refOf(m[2]!, id);
    if (ref) requestSpeedup(ref, hours, maxPrice, rate, finish);
    return true;
  }
  const cut = arg.lastIndexOf(':');
  const ref = refOf(m[2]!, m[1] === 'finish' ? arg : arg.slice(0, cut));
  if (!ref) return true;
  if (m[1] === 'finish') playerOrder(finishQueue(me, ref));
  else if (m[1] === 'card') {
    const card = cardStock().find((c) => c.id === arg.slice(cut + 1));
    if (cut > 0 && card) requestCard(card.id, ref, card.hours);
  }
  return true;
}
