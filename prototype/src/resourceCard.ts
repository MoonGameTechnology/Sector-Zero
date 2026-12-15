import { currencyHtml } from './currencyIcons';
import { installCardShortages, matchResourceChoices, resourceTiles } from './matchResourceCards';
import { cardsAvailable } from './speedupClient';
import { MATCH_PURCHASES_ENABLED } from '../../packages/protocol/src/matchPurchases';
/**
 * Resource card (RC-1) — tap a resource chip in the top bar → a popup with the
 * resource name, stock, net flow, an income/expense breakdown, and a button that
 * opens the in-game market on that resource (or shows «not tradeable» for credits).
 *
 * Same REFM shape as the other screens: pure markup functions + `initResourceCard(host)`
 * takes its host dependencies explicitly.
 */
import {
  type GameState,
  uncontrolledPlanets,
  UNCONTROLLED_OUTPUT,
  isIntegrating,
  INTEGRATION_START_OUTPUT,
} from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import { data } from './gameData';
import { detach } from './detach';
import { esc, fmtEta, flowPer, flowRate, resLine } from './format';
import { controlLimitOf, incomeBreakdown } from './economy';
import { resourceOffer, type CardStock } from '../../decisions/speedupOffer';
import { ctx } from './protoKernel';
import { refreshCardStock, requestCard, requestResources, speedupPaid } from './speedupClient';

/** Resources that can be traded on the in-game market (credits are the currency). */
const TRADEABLE = new Set(['metal', 'food', 'energy', 'microelectronics']);

export interface ResourceCardHost {
  root: () => HTMLElement | null;
  state: () => GameState;
  me: () => string;
  icons: Record<string, string>;
  onOpenMarket: (resource: string) => void;
  /** Есть ли рынок у игрока сейчас; в забеге Sector Zero его нет (PVR-6.1). */
  marketShown?: () => boolean;
  /** Пакет снабжения за Суверены (решение владельца 2026-09-24); `null` — купить нельзя
   *  вовсе (не забег, режим без снабжения), и блока нет. */
  supply?: () => CardSupply | null;
  /** Купить пакет: хост платит профилем и зовёт ядро — карточка только сообщает о нажатии. */
  onBuySupply?: () => void;
  /** Чем торгует торговец экспедиции («живой курс»); `null` — торговца нет (не забег или
   *  режим без него), и кнопки нет. */
  traderGoods?: () => readonly string[] | null;
  /** Открыть торговца на этом ресурсе. */
  onOpenTrader?: (resource: string) => void;
}

/** Покупка ресурса за ◆ в сетевой партии (TEC-4): что даст час и почём. */
export interface CardPurchase {
  amount: number;
  price: number;
  hours: number;
  leftHours: number;
}

/** Что карточка знает о пакете снабжения. */
export interface CardSupply {
  pack: Record<string, number>;
  price: number;
  /** Покупок осталось в этом забеге. */
  left: number;
  perRun: number;
  /** Хватает ли Суверенов на профиле. */
  affordable: boolean;
}

export function initResourceCard(host: ResourceCardHost): { open: (resource: string) => void } {
  if (host.root()?.ownerDocument) installCardShortages(host.state, host.me);
  let current = '';
  function paint(resource: string): void {
    const root = host.root();
    if (!root) return;
    current = resource;
    const state = host.state();
    const context = ctx(state.time, state);
    const paid = speedupPaid();
    const showCards = cardsAvailable() && state.match.goldActions !== false && Object.hasOwn(context.data.timeValue.referenceHour, resource);
    root.innerHTML = resourceCardHtml(
      state,
      host.me(),
      resource,
      host.icons,
      host.marketShown?.() ?? true,
      MATCH_PURCHASES_ENABLED ? host.supply?.() ?? null : null,
      host.traderGoods?.()?.includes(resource) ?? false,
      resourceOffer(state, host.me(), resource, context, paid),
      showCards ? [] : null,
    );
    const section = root.querySelector<HTMLElement>('[data-rc-cards]');
    if (section) {
      section.innerHTML = cardsHtml([], 'seatpick.loading');
      detach('resource cards', refreshCardStock().then(ok => {
        if (!root.contains(section)) return;
        const latest = host.state();
        const choices = ok ? matchResourceChoices(latest, host.me(), resource) : [];
        section.innerHTML = cardsHtml(choices, ok ? 'rescard.cards.empty' : 'rescard.cards.failed');
      }));
    }
  }

  function open(resource: string): void {
    const root = host.root();
    if (!root) return;
    paint(resource);
    root.classList.add('show');
  }

  host.root()?.addEventListener('click', (e) => {
    const tg = e.target as HTMLElement;
    if (tg === host.root() || tg.closest('.rc-close')) {
      host.root()?.classList.remove('show');
      return;
    }
    const supplyBtn = tg.closest('[data-rc-supply]') as HTMLButtonElement | null;
    if (supplyBtn) {
      if (MATCH_PURCHASES_ENABLED && !supplyBtn.disabled) host.onBuySupply?.();
      paint(current); // казна и остаток покупок — уже новые
      return;
    }
    if (tg.closest('[data-rc-retry]')) { paint(current); return; }
    const cardBtn = tg.closest<HTMLElement>('[data-rc-card]');
    if (cardBtn) {
      const state = host.state();
      const card = cardsAvailable() && matchResourceChoices(state, host.me(), current)
        .find(c => c.id === cardBtn.dataset.rcCard);
      if (!card) { paint(current); return; }
      host.root()?.classList.remove('show');
      requestCard(card.id, { resource: current }, card.hours);
      return;
    }
    const buyBtn = tg.closest<HTMLElement>('[data-rc-buyres]');
    if (buyBtn) {
      host.root()?.classList.remove('show');
      requestResources(current, Number(buyBtn.dataset.rcBuyres));
      return;
    }
    const traderBtn = tg.closest('[data-rc-trader]') as HTMLElement | null;
    if (traderBtn) {
      host.root()?.classList.remove('show');
      host.onOpenTrader?.(traderBtn.dataset.rcTrader!);
      return;
    }
    const marketBtn = tg.closest('[data-rc-market]') as HTMLElement | null;
    if (marketBtn) {
      const res = marketBtn.dataset.rcMarket!;
      host.root()?.classList.remove('show');
      if (TRADEABLE.has(res)) host.onOpenMarket(res);
      return;
    }
  });

  return { open };
}

/** Pure HTML for the resource card. Exported so tests can assert on structure. */
export function resourceCardHtml(
  state: GameState,
  me: string,
  resource: string,
  icons: Record<string, string>,
  market = true,
  supply: CardSupply | null = null,
  trader = false,
  purchase: CardPurchase | null = null,
  cards: ReadonlyArray<CardStock & { amount: number }> | null = null,
): string {
  const player = state.players[me];
  const stock = Math.round(player?.resources?.[resource] ?? 0);
  const bd = incomeBreakdown(state, me)[resource] ?? { production: 0, buildingUpkeep: 0, unitUpkeep: 0, spySalary: 0, net: 0 };
  const name = t(`hud.resource.${resource}`);
  const icon = icons[resource] ?? '';
  const canTrade = TRADEABLE.has(resource);
  const inDeficit = (player?.arrears ?? []).includes(resource);

  // Все строки карточки — скорости мира: в забеге они в минуту (часы забега, `format.ts`).
  const fmt = (perHour: number) => {
    const v = flowRate(perHour);
    return Math.abs(v) >= 1 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
  };
  const netStr = (bd.net >= 0 ? '+' : '') + fmt(bd.net);
  const netCls = bd.net >= 0 ? 'pos' : 'neg';
  // BAL-19: половина выхода планет вне лимита управления уже вычтена из «Производства
  // миров»; строка объясняет, почему доход ниже, и показывается только тому, у кого такие
  // планеты есть.
  const outside = uncontrolledPlanets(state, data, me, state.modeId, controlLimitOf(state, me)).size;
  const controlNote =
    outside > 0
      ? `<div class="rc-note">${esc(t('rescard.control', { n: outside, p: Math.round(UNCONTROLLED_OUTPUT * 100) }))}</div>`
      : '';
  // То же про освоение взятых планет: их доход ещё растёт до полного. Взятую у меня планету
  // туман может помнить моей, но она не моя.
  const integrating = Object.values(state.planets).filter(
    (p) => p.owner === me && isIntegrating(p, state.time) && p.integration?.claim !== me,
  ).length;
  const integrationNote =
    integrating > 0
      ? `<div class="rc-note">${esc(t('rescard.integration', { n: integrating, p: Math.round(INTEGRATION_START_OUTPUT * 100) }))}</div>`
      : '';

  return `<div class="rc-box">
    <div class="rc-head">
      <span class="rc-ic">${icon}</span>
      <b>${esc(name)}</b>
    </div>
    <div class="rc-stat"><span class="rc-k">${esc(t('rescard.stock'))}</span><span class="rc-v">${stock}</span></div>
    ${inDeficit ? `<div style="color:#ff6b6b;font-size:var(--fs-body);text-align:center;padding:4px 0">${esc(t('hud.deficit'))}</div>` : ''}
    <div class="rc-sec">${esc(t('rescard.income'))}</div>
    <div class="rc-stat"><span class="rc-k">${esc(t('rescard.production'))}</span><span class="rc-v pos">+${fmt(bd.production)}</span></div>
    ${controlNote}
    ${integrationNote}
    <div class="rc-sec">${esc(t('rescard.expense'))}</div>
    <div class="rc-stat"><span class="rc-k">${esc(t('rescard.upkeep'))}</span><span class="rc-v neg">−${fmt(bd.buildingUpkeep)}</span></div>
    <div class="rc-stat"><span class="rc-k">${esc(t('rescard.army'))}</span><span class="rc-v neg">−${fmt(bd.unitUpkeep)}</span></div>
    ${bd.spySalary > 0 ? `<div class="rc-stat"><span class="rc-k">${esc(t('rescard.spies'))}</span><span class="rc-v neg">−${fmt(bd.spySalary)}</span></div>` : ''}
    <div class="rc-sec">${esc(t('rescard.net'))}</div>
    <div class="rc-flow ${netCls}">${netStr}${esc(flowPer())}</div>
    ${supply ? supplyHtml(supply) : ''}
    ${purchase ? purchaseHtml(purchase) : ''}
    ${cards ? `<div data-rc-cards aria-live="polite">${cardsHtml(cards)}</div>` : ''}
    ${market ? `<button class="rc-market ${canTrade ? '' : 'disabled'}" data-rc-market="${esc(resource)}">
      ${canTrade ? esc(t('rescard.market')) : esc(t('rescard.no-trade'))}
    </button>` : ''}
    ${trader ? `<button class="rc-trader" data-rc-trader="${esc(resource)}">${esc(t('rescard.trader'))}</button>` : ''}
    <button class="rc-close">${esc(t('rescard.close'))}</button>
  </div>`;
}
/** Блок «Снабжение»: что в пакете, цена и сколько покупок осталось на забег. Кнопка гаснет,
 *  когда покупать нечем или больше нельзя, но цену и состав показывает всегда: игрок видит,
 *  за что копить (`EC-2.3` — стоимость видна до возможности платить). */
function supplyHtml(supply: CardSupply): string {
  const out = supply.left <= 0;
  const hint = out
    ? t('rescard.supply.none')
    : !supply.affordable
      ? t('rescard.supply.poor', { price: supply.price })
      : t('rescard.supply.left', { n: supply.left, m: supply.perRun });
  return `<div class="rc-sec">${esc(t('rescard.supply'))}</div>
    <div class="rc-supply">${resLine(supply.pack, { sign: true })}</div>
    <button class="rc-buy" data-rc-supply${out || !supply.affordable ? ' disabled' : ''}>${currencyHtml(t('rescard.supply.buy', { price: supply.price }))}</button>
    <div class="rc-note">${currencyHtml(hint)}</div>`;
}

/** Блок «Купить за ◆» (TEC-4): час ресурса из того же бюджета, что ускорение очередей. */
function purchaseHtml(p: CardPurchase): string {
  return `<div class="rc-sec">${currencyHtml(t('rescard.buy'))}</div>
    <button class="rc-buy" data-rc-buyres="${p.hours}">${currencyHtml(t('rescard.buy.button', { n: p.amount, price: p.price }))}</button>
    <div class="rc-note">${esc(t('rescard.buy.note', { left: fmtEta(p.leftHours) }))}</div>`;
}

/** Карточки ресурсов из инвентаря (TEC-6): по кнопке на номинал, без ◆. */
function cardsHtml(cards: ReadonlyArray<CardStock & { amount: number }>, status = 'rescard.cards.empty'): string {
  const heading = `<div class="rc-sec">${esc(t('rescard.cards'))}</div>`;
  if (!cards.length) {
    return heading + `<div class="rc-note">${esc(t(status))}</div>` +
      (status === 'rescard.cards.failed' ? `<button class="rc-buy" data-rc-retry>${esc(t('shop.retry'))}</button>` : '');
  }
  return heading + resourceTiles(cards);
}
