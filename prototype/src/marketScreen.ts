import { supportsSessionTrade } from './matchRulesCatalog';
import { historyHtml, resourceFilters } from './sessionMarketHistory';
/**
 * Session market screen (ECON-4, REFM-6) — the in-match two-sided order book: sell
 * lots (asks) and buy lots (bids) per tradeable good, one tab each. You place your
 * own, or take a rival's.
 *
 * `marketModule` ядра — это МОДЕЛЬ (эскроу, комиссия, книга; CONV-9 снял копию);
 * `actions.ts` builds the orders. This is the window: markup + the two bits of view
 * state the box owns (which good is open, which side the form is composing).
 *
 * Same REFM shape as the other screens — the markup is pure (`marketBoxHtml`,
 * `netNoteText`), and only `initMarket(host)` touches the host, through explicit
 * hooks instead of `main.ts`'s module-level state.
 */
import type { Action, GameState } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import { esc, curIc } from './format';
import { data } from './gameData';
import { goodsBlocked } from '../../packages/shared-core/src/state/treaties';
import { MARKET_COMMISSION, marketMinUnitPrice } from '../../packages/shared-core/src/index';
import { marketList, marketTake, marketCancel } from '../../decisions/actions';
import { seatNick } from './seatNicks';
import { houseDisplayName } from './setupSeats';

/** Credits are the currency, so they are not themselves a tradeable good. */
export type MarketGood = 'metal' | 'food' | 'energy' | 'microelectronics';

const MARKET_RES: Array<{ key: MarketGood; label: string }> = [
  { key: 'metal', label: 'market.res.metal' },
  { key: 'food', label: 'market.res.food' },
  { key: 'energy', label: 'market.res.energy' },
  { key: 'microelectronics', label: 'market.res.microelectronics' },
];

export type MarketSide = 'sell' | 'buy';

/** The live «к получению» line under the form: net after the burn for the side that
 *  will RECEIVE credits (a sell lot: you, once someone takes it; a buy bid: the
 *  escrow you post now). Pure — the wiring only feeds it the two input values. */
export function netNoteText(side: MarketSide, amount: number, price: number): string {
  const gross = amount * price;
  const pct = Math.round(MARKET_COMMISSION * 100);
  return side === 'sell'
    ? t('market.net-after-fee', { p: pct, n: Math.floor(gross * (1 - MARKET_COMMISSION)) })
    : t('market.escrow-note', { n: Math.ceil(gross), p: pct });
}

/** The whole window as markup: tabs, your holdings, the compose form, then the ask
 *  and bid books for the open good. Asks sort cheapest-first, bids highest-first —
 *  the best offer for the reader sits on top of each list. */
export function marketBoxHtml(
  state: GameState,
  me: string,
  tab: MarketGood,
  formSide: MarketSide,
  history?: { good: string; limit: number },
): string {
  const res = (state.players[me]?.resources ?? {}) as Record<string, number>;
  // Имя дома в состоянии — английское имя ДАННЫХ (одно на всех, локаль у каждого своя),
  // поэтому переводится на месте показа; ник живого игрока проходит насквозь (AUD-14).
  const nameOf = (id: string): string => esc(seatNick(id) ?? houseDisplayName(state.players[id]?.name ?? id));
  const lots = state.market ?? [];
  const asks = lots
    .filter((l) => l.side === 'sell' && l.resource === tab)
    .sort((a, b) => a.price - b.price);
  const bids = lots
    .filter((l) => l.side === 'buy' && l.resource === tab)
    .sort((a, b) => b.price - a.price);
  const lotRow = (l: (typeof lots)[number], bid: boolean): string => {
    const mine = l.owner === me;
    // ECON-4: получатель кредитов получает выручку после комиссии — в биде это исполнитель.
    const takerNet = Math.floor(l.amount * l.price * (1 - MARKET_COMMISSION));
    // Поля лота приходят из состояния: в разметку они идут числом и экранированным id.
    const amount = Number(l.amount);
    const price = Number(l.price);
    const id = esc(String(l.id));
    const qp = `<span class="mk-qp"><b>${amount}</b> ${curIc(l.resource)} @ ${price} ${curIc('credits')}${
      bid && !mine ? ` <span class="mk-net">→ ${takerNet} ${curIc('credits')}</span>` : ''
    }</span>`;
    const who = `<span class="mk-who">${mine ? t('market.own-lot') : nameOf(l.owner)}</span>`;
    let btn: string;
    if (mine) {
      btn = `<button class="mk-btn btn-second danger" data-mkcancel="${id}">${t('market.cancel')}</button>`;
    } else if (goodsBlocked(state, bid ? me : l.owner, bid ? l.owner : me, l.resource)) {
      btn = `<button class="mk-btn btn-second" disabled>${t('treaty.embargo')}</button>`;
    } else {
      // «Купить»/«Продать» исполняет лот ЦЕЛИКОМ (`marketTake` без количества), и ядро
      // проверяет весь лот: кнопка, горящая при деньгах на одну штуку, вела к отказу.
      const can =
        l.side === 'sell'
          ? (res.credits ?? 0) >= l.amount * l.price
          : (res[l.resource] ?? 0) >= l.amount;
      btn = `<button class="mk-btn btn-second" data-mktake="${id}"${can ? '' : ' disabled'}>${l.side === 'sell' ? t('market.buy') : t('market.sell')}</button>`;
    }
    return `<div class="mk-row ${bid ? 'buy' : ''}">${qp}${who}${btn}</div>`;
  };
  const seg = (side: MarketSide, label: string): string =>
    `<button class="${formSide === side ? 'on' : ''}" data-mkside="${side}">${label}</button>`;
  const stock =
    `<div class="mk-lbl" style="margin-bottom:8px">${t('market.in-treasury')}: ${curIc(tab)} <b style="color:var(--ink)">${Math.round(res[tab] ?? 0)}</b>` +
    ` · ${curIc('credits')} <b style="color:var(--ink)">${Math.round(res.credits ?? 0)}</b></div>`;
  const minPrice = marketMinUnitPrice(data, tab);
  const form =
    `<div class="mk-form"><div class="mk-seg">${seg('sell', t('market.sell'))}${seg('buy', t('market.buy'))}</div>` +
    `<label class="mk-lbl" for="mk-amt">${t('market.qty')}</label><input class="mk-in" id="mk-amt" type="number" inputmode="numeric" min="1" value="10">` +
    `<label class="mk-lbl" for="mk-price">${t('market.price', { min: minPrice })}</label><input class="mk-in" id="mk-price" type="number" inputmode="decimal" min="${minPrice}" step="any" value="${minPrice}">` +
    `<button class="mk-go btn-main" data-mkgo>${t('market.place')}</button></div>` +
    `<div class="mk-lbl" id="mk-net"></div>`;
  const askList = asks.length
    ? asks.map((l) => lotRow(l, false)).join('')
    : `<div class="mk-empty">${t('market.no-asks')}</div>`;
  const bidList = bids.length
    ? bids.map((l) => lotRow(l, true)).join('')
    : `<div class="mk-empty">${t('market.no-bids')}</div>`;
  return (
    `<div class="mkbox"><div class="lw-head"><b>${t('market.title')}</b><button class="mk-close btn-x" aria-label="${esc(t('card.close'))}" style="margin-left:auto">✕</button></div>` +
    (supportsSessionTrade()
      ? `<nav class="mk-mode"><button data-market-view="book" aria-pressed="${!history}">${t('market.book')}</button><button data-market-view="history" aria-pressed="${!!history}">${t('market.history')}</button></nav>`
      : '') +
    resourceFilters(
      MARKET_RES.map((r) => r.key),
      history ? history.good : tab,
      history ? 'data-mhistorygood' : 'data-mtab',
      !!history,
    ) +
    (history
      ? `<section id="marketbody" class="mk-history">${historyHtml(state, me, history.good, history.limit)}</section></div>`
      : `<div id="marketbody"><div data-stock>${stock}</div>${form}<div data-lots>` +
        `<div class="mk-sec">${t('market.side.sell')}${asks.length ? ` · ${asks.length}` : ''}</div>${askList}` +
        `<div class="mk-sec">${t('market.side.buy')}${bids.length ? ` · ${bids.length}` : ''}</div>${bidList}</div></div></div>`)
  );
}

/** What the order book needs from the match screen. */
export interface MarketHost {
  /** The window element (`#market`) — painted and click-delegated here. */
  root(): HTMLElement;
  /** The current match state (read fresh on every paint — it is replaced, not mutated). */
  state(): GameState;
  /** Whose book this is: the seat you are playing. */
  me(): string;
  /** Submit a player order through the host's usual path (gate, net, replay). */
  order(action: Action): void;
  /** Fired when the window opens — the host shows its just-in-time intro card here. */
  onOpen(): void;
}

/** Wire the window up: tabs, the compose form, taking and cancelling lots. Call once
 *  at boot (it attaches the window's click delegate); `open()` is what the rail button
 *  calls. */
export function initMarket(host: MarketHost) {
  let tab: MarketGood = 'metal';
  let formSide: MarketSide = 'sell';
  let history: { good: string; limit: number } | undefined;
  let fillCount = 0;
  let bookKey = '';
  const bookSignature = (state: GameState) => {
    const funds = state.players[host.me()]?.resources;
    return JSON.stringify([
      state.market,
      state.resourceEmbargoes,
      funds?.credits ?? 0,
      funds?.[tab] ?? 0,
    ]);
  };

  // Every lookup is scoped to the window, never to `document`: the box owns these ids,
  // and a module that reaches for the global document is one stray duplicate id away
  // from editing someone else's screen.
  const field = (id: string): number =>
    Number((host.root().querySelector(`#${id}`) as HTMLInputElement | null)?.value) || 0;

  const validOrder = (amount: number, price: number): boolean =>
    Number.isFinite(amount) &&
    amount >= 1 &&
    Number.isFinite(price) &&
    price >= marketMinUnitPrice(data, tab);

  function paint(): void {
    const root = host.root();
    const state = host.state();
    fillCount = state.marketHistory?.length ?? 0;
    bookKey = history ? '' : bookSignature(state);
    root.innerHTML = marketBoxHtml(state, host.me(), tab, formSide, history);
    if (history) return;
    // The «к получению» line follows the inputs live, so it is bound after each paint
    // (the box is re-rendered wholesale, taking its inputs with it).
    const netEl = root.querySelector('#mk-net');
    const place = root.querySelector<HTMLButtonElement>('[data-mkgo]');
    const updNet = (): void => {
      const amount = field('mk-amt');
      const price = field('mk-price');
      if (place) place.disabled = !validOrder(amount, price);
      if (netEl) netEl.textContent = netNoteText(formSide, amount, price);
    };
    updNet();
    root.querySelector('#mk-amt')?.addEventListener('input', updNet);
    root.querySelector('#mk-price')?.addEventListener('input', updNet);
  }

  host.root().addEventListener('click', (e) => {
    const tg = e.target as HTMLElement;
    if (tg === host.root() || tg.closest('.mk-close')) {
      host.root().classList.remove('show');
      return;
    }
    const mode = tg.closest<HTMLElement>('[data-market-view]')?.dataset.marketView;
    if (mode) {
      history = mode === 'history' ? { good: '', limit: 50 } : undefined;
      paint();
      return;
    }
    const filter = tg.closest<HTMLElement>('[data-mhistorygood]');
    if (history && filter) {
      history = { good: filter.dataset.mhistorygood ?? '', limit: 50 };
      paint();
      return;
    }
    if (history && tg.closest('[data-older-fills]')) {
      history.limit += 50;
      paint();
      return;
    }
    const nextTab = (tg.closest('.mk-tab') as HTMLElement | null)?.dataset.mtab;
    if (nextTab) {
      tab = nextTab as MarketGood;
      paint();
      return;
    }
    const side = (tg.closest('.mk-seg button') as HTMLElement | null)?.dataset.mkside;
    if (side) {
      formSide = side as MarketSide;
      paint();
      return;
    }
    if (tg.closest('[data-mkgo]')) {
      const amt = Math.floor(field('mk-amt'));
      const price = field('mk-price');
      if (!validOrder(amt, price)) return;
      host.order(marketList(host.me(), formSide, tab, amt, price));
      paint();
      return;
    }
    const takeId = (tg.closest('[data-mktake]') as HTMLElement | null)?.dataset.mktake;
    if (takeId) {
      host.order(marketTake(host.me(), takeId));
      paint();
      return;
    }
    const cancelId = (tg.closest('[data-mkcancel]') as HTMLElement | null)?.dataset.mkcancel;
    if (cancelId) {
      host.order(marketCancel(host.me(), cancelId));
      paint();
    }
  });

  return {
    refresh: () => {
      if (!host.root().classList.contains('show')) return;
      const state = host.state();
      if (history) {
        if (fillCount === (state.marketHistory?.length ?? 0)) return;
        const root = host.root();
        const open = Array.from(
          root.querySelectorAll<HTMLDetailsElement>('[data-fill][open]'),
          (row) => row.dataset.fill,
        );
        const body = root.querySelector<HTMLElement>('#marketbody')!;
        fillCount = state.marketHistory?.length ?? 0;
        body.innerHTML = historyHtml(state, host.me(), history.good, history.limit);
        for (const row of body.querySelectorAll<HTMLDetailsElement>('[data-fill]'))
          row.open = open.includes(row.dataset.fill);
        return;
      }
      const signature = bookSignature(state);
      if (bookKey === signature) return;
      bookKey = signature;
      // Preserve focus and the price/quantity draft when a remote order or balance changes.
      const content = document.createElement('template');
      content.innerHTML = marketBoxHtml(state, host.me(), tab, formSide);
      for (const selector of ['[data-stock]', '[data-lots]']) {
        const previous = host.root().querySelector(selector);
        const next = content.content.querySelector(selector);
        if (previous && next && previous.innerHTML !== next.innerHTML)
          previous.replaceChildren(...next.childNodes);
      }
    },
    open: (resource?: string) => {
      history = undefined;
      if (resource && MARKET_RES.some((r) => r.key === resource)) {
        tab = resource as MarketGood;
      }
      host.root().classList.add('show');
      paint();
      host.onOpen();
    },
  };
}
