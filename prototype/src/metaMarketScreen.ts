import { currencyHtml, currencyIcon, currencyText, setCurrencyLabel } from './currencyIcons';
import { moduleItemHtml } from './moduleProgression';
import { auctionStartFloor, type ArsenalItem } from '../../packages/shared-core/src/index';
import type { MetaMaterialListing } from '../../packages/protocol/src/metaEconomy';
import type { MetaMaterialView } from '../../packages/protocol/src/metaEconomyView';
import { hasKey, t } from '../../localization/runtime';
import { refusalKeyOf } from '../../decisions/refusalText';
import { canSell } from '../../decisions/arsenalView';
import { accountLevel } from '../../decisions/playerCareer';
import { esc, nfmt } from './format';
import {
  AUCTION_CATEGORIES,
  AUCTION_HOT_MS,
  catalogTiles,
  countdown,
  bidStep,
  frozenWarrants,
  groupOffers,
  inCategory,
  materialCategory,
  shelfSlots,
  type AuctionCategory,
  type OfferGroup,
} from '../../decisions/auctionHouse';
import { cardDefaultPrice, cardFaceValue, cardMarketBand } from '../../decisions/cardMarketBand';
import { arsenalItemName } from './arsenalScreen';
import { data } from './gameData';
import {
  CAT_ICON,
  CAT_KEY,
  effectsLine,
  glyph,
  TAB_KEY,
  itemCat,
  itemIcon,
  itemKey,
  materialIcon,
  matches,
  sheet,
  stars,
  tierOf,
} from './marketParts';
import { detach } from './detach';
import {
  shelfDockHtml,
  shelfHeadHtml,
  shelfSearchHtml,
  shelfSegHtml,
  shelfTileHtml,
} from './shelfKit';
import {
  auctionTermsHtml,
  BID_SORTS,
  bidsHtml,
  lotRowHtml,
  shelfAuctionTile,
  SORT_KEY,
  type AuctionLot,
  type BidSort,
} from './auctionBids';
import { myOrdersHtml, nameOf, orderFormHtml, orderSample, type MyOrder } from './auctionOrders';

export interface Listing {
  id: string;
  sellerId: string;
  sellerLogin: string;
  item: ArsenalItem;
  price: number;
  createdAt: number;
  mine?: boolean;
}
export interface MarketView {
  balance: number;
  feeRate: number;
  listings: Listing[];
  materialListings?: Array<MetaMaterialListing & { mine?: boolean }>;
  canTrade?: boolean;
  minimumAccountXp?: number;
  materials?: MetaMaterialView[];
  /** Полка продавца от сервера; без неё (старый сервер) мест столько, сколько лотов. */
  shelf?: { open: number; lockedXp: number[] };
  /** Идущие торги (`metaAuction.ts`), без имени лидера. */
  auctions?: AuctionLot[];
  /** Часы сервера в момент ответа: таймеры торгов считаются от них, а не от часов телефона. */
  serverNow?: number;
  /** Свои заказы на покупку (`metaOrders.ts`) и их предел на игрока. */
  orders?: MyOrder[];
  orderLimit?: number;
}
export interface MetaMarketHost {
  root(): HTMLElement;
  arsenal(): readonly ArsenalItem[];
  authorizedBase(): Promise<{ base: string; token: string } | null>;
  note(message: string): void;
  changed?(): void;
  inventoryChanged?(): Promise<void>;
}

const empty: MarketView = { balance: 0, feeRate: 0.08, listings: [] };
const materialLabel = (view: MarketView, id: string): string =>
  t(view.materials?.find((m) => m.id === id)?.nameKey ?? `meta.material.${id}`);
/** Материал по id: карточка или сырьё решает полку и значок (`materialCategory`). Лот без
 *  описи у игрока — сырьё, как и раньше. */
const materialOf = (view: MarketView, id: string): Pick<MetaMaterialView, 'id' | 'card'> =>
  view.materials?.find((m) => m.id === id) ?? { id };

/** Что открыто на экране: вкладка, категория, поиск и раскрытая карточка
 *  (плитка «Купить» по ключу типа или предмет склада `item:`/`mat:`). */
export interface MarketUi {
  tab: 'buy' | 'bids' | 'sell' | 'mine';
  cat: AuctionCategory;
  search: string;
  open: string | null;
  /** Шторка продажи: по цене или на торги, и длительность торгов в часах. */
  mode: 'fixed' | 'bid';
  hours: number;
  /** Порядок лотов «Торгов» и раздел вкладки «Мои». */
  sort: BidSort;
  mineSeg: 'bids' | 'orders';
}
export const defaultMarketUi: MarketUi = {
  tab: 'buy',
  cat: 'all',
  search: '',
  open: null,
  mode: 'fixed',
  hours: 24,
  sort: 'ends',
  mineSeg: 'bids',
};

type BuyOffer =
  | { id: string; price: number; key: string; kind: 'item'; lot: Listing }
  | {
      id: string;
      price: number;
      key: string;
      kind: 'material';
      lot: MetaMaterialListing & { mine?: boolean };
    };

function buyOffers(view: MarketView, ui: MarketUi): BuyOffer[] {
  const items: BuyOffer[] = view.listings
    .filter(
      (l) => inCategory(ui.cat, itemCat(l.item)) && matches(ui.search, arsenalItemName(l.item)),
    )
    .map((l) => ({ id: l.id, price: l.price, key: itemKey(l.item), kind: 'item', lot: l }));
  const materials: BuyOffer[] = (view.materialListings ?? [])
    .filter(
      (l) =>
        inCategory(ui.cat, materialCategory(materialOf(view, l.materialId))) &&
        matches(ui.search, materialLabel(view, l.materialId)),
    )
    .map((l) => ({
      id: l.id,
      price: l.price,
      key: `mat:${l.materialId}`,
      kind: 'material',
      lot: l,
    }));
  return [...items, ...materials];
}

/** Плитка каталога — плитка витрины, как в арсенале: число в углу — сколько предложений,
 *  строка под именем — самая низкая цена; нет в продаже — пунктир. */
function tileHtml(view: MarketView, key: string, group?: OfferGroup<BuyOffer>): string {
  const sample = key.startsWith('mat:') ? null : orderSample(key);
  const mat = sample ? null : materialOf(view, key.slice(4));
  return shelfTileHtml({
    cls: `r-${esc(sample ? tierOf(sample) : 'simple')}${mat?.card ? ' card' : ''}`,
    attrs: `data-mm-open="${esc(key)}" aria-haspopup="dialog"`,
    art: sample ? itemIcon(sample) : materialIcon(mat!),
    n: group?.offers.length,
    badge: sample?.form === 'blueprint' ? `<span class="ar-tag">${t('auction.blueprint')}</span>` : '',
    name: esc(sample ? nameOf(key) : materialLabel(view, key.slice(4))),
    sub: group
      ? `<span class="ar-sub mm-price">${currencyHtml(t('auction.from', { n: nfmt(group.lowest) }))}</span>`
      : `<span class="ar-sub">${t('auction.none.short')}</span>`,
    miss: !group,
  });
}

/** Каталог «Купить»: каждый тип модуля и каждый материал игрока, даже без предложений. */
function catalogKeys(view: MarketView, ui: MarketUi): string[] {
  const modules = Object.keys(data.modules)
    .map((id) => `module:instance:${id}`)
    .filter((key) => {
      const sample = orderSample(key)!;
      return inCategory(ui.cat, itemCat(sample)) && matches(ui.search, nameOf(key));
    });
  const materials = (view.materials ?? [])
    .filter((m) => inCategory(ui.cat, materialCategory(m)) && matches(ui.search, t(m.nameKey)))
    .map((m) => `mat:${m.id}`);
  return [...modules, ...materials];
}

function offerRowHtml(
  view: MarketView,
  offer: BuyOffer,
  disabled: string,
  tradeDisabled: string,
): string {
  if (offer.kind === 'material') {
    const l = offer.lot;
    return `<div class="mm-offer"><span>${esc(l.sellerLogin)} · ×${nfmt(l.quantity)}</span><b>${currencyIcon('warrants')} ${nfmt(l.price)}</b><button type="button" ${l.mine ? 'data-mm-material-cancel' : 'data-mm-material-buy'}="${esc(l.id)}"${l.mine ? disabled : tradeDisabled} class="btn-second">${l.mine ? t('auction.cancel') : t('auction.buy')}</button></div>`;
  }
  const l = offer.lot;
  return `<div class="mm-offer r-${esc(tierOf(l.item))}"><span>${esc(l.sellerLogin)} · ${l.item.kind === 'module' && l.item.form === 'instance' ? esc(t('rarity.' + tierOf(l.item))) : ''} ${stars(l.item)}</span><b>${currencyIcon('warrants')} ${nfmt(l.price)}</b><button type="button" ${l.mine ? 'data-mm-cancel' : 'data-mm-buy'}="${esc(l.id)}"${l.mine ? disabled : tradeDisabled} class="btn-second">${l.mine ? t('auction.cancel') : t('auction.buy')}</button>${effectsLine(l.item)}</div>`;
}

function buyHtml(view: MarketView, ui: MarketUi, disabled: string, tradeDisabled: string): string {
  const groups = groupOffers(buyOffers(view, ui), (o) => o.key);
  const tiles = catalogTiles(catalogKeys(view, ui), groups);
  const grid = tiles.length
    ? `<p class="ar-hint">${t('auction.buy.hint')}</p><div class="ar-grid">${tiles.map((x) => tileHtml(view, x.key, x.group)).join('')}</div>`
    : `<p class="hub-empty">${t('auction.no-match')}</p>`;
  const open = tiles.find((x) => x.key === ui.open);
  if (!open) return grid;
  const sample = open.key.startsWith('mat:') ? null : orderSample(open.key);
  const name = sample ? nameOf(open.key) : materialLabel(view, open.key.slice(4));
  const offers = open.group
    ? `<p class="mm-fee">${t('auction.offers', { n: open.group.offers.length })}</p>${open.group.offers.map((o) => offerRowHtml(view, o, disabled, tradeDisabled)).join('')}`
    : `<p class="mm-fee">${t('auction.none')}</p>`;
  return (
    grid +
    sheet(
      name,
      sample ? itemIcon(sample) : materialIcon(materialOf(view, open.key.slice(4))),
      `${offers}${sample ? orderFormHtml(open.key, open.group ? open.group.lowest - 1 : 100, tradeDisabled) : ''}`,
    )
  );
}

function sellHtml(
  view: MarketView,
  mine: readonly ArsenalItem[],
  ui: MarketUi,
  disabled: string,
  tradeDisabled: string,
  now: number,
): string {
  const myItems = view.listings.filter((l) => l.mine);
  const myMaterials = (view.materialListings ?? []).filter((l) => l.mine);
  const myAuctions = (view.auctions ?? []).filter((l) => l.mine);
  const used = myItems.length + myMaterials.length + myAuctions.length;
  const open = view.shelf?.open ?? used;
  const slots = shelfSlots(used, Math.max(open, used), view.shelf?.lockedXp ?? []);
  // Лот на полке — плитка витрины: бирка «Цена» в углу, цена под именем, «Снять лот» внизу.
  const fixedTile = (art: string, name: string, cls: string, price: number, cancel: string): string =>
    shelfTileHtml({
      tag: 'div',
      cls: `mm-slot used ${cls}`,
      art,
      badge: `<span class="ar-tag">${t('auction.shelf.fixed')}</span>`,
      name,
      sub: `<span class="ar-sub mm-price">${currencyIcon('warrants')} ${nfmt(price)}</span>`,
      foot: `<button type="button" class="btn-second" ${cancel}${disabled}>${t('auction.cancel')}</button>`,
    });
  const lotTile = (index: number): string => {
    if (index < myItems.length) {
      const l = myItems[index]!;
      return fixedTile(
        itemIcon(l.item),
        `${esc(arsenalItemName(l.item))} ${stars(l.item)}`,
        `r-${esc(tierOf(l.item))}`,
        l.price,
        `data-mm-cancel="${esc(l.id)}"`,
      );
    }
    if (index >= myItems.length + myMaterials.length)
      return shelfAuctionTile(
        myAuctions[index - myItems.length - myMaterials.length]!,
        now,
        disabled,
      );
    const l = myMaterials[index - myItems.length]!;
    const m = materialOf(view, l.materialId);
    return fixedTile(
      materialIcon(m),
      `${esc(materialLabel(view, l.materialId))} ×${nfmt(l.quantity)}`,
      m.card ? 'card' : '',
      l.price,
      `data-mm-material-cancel="${esc(l.id)}"`,
    );
  };
  // Пустое место — пунктирная плитка того же размера: свободное ждёт лота, закрытое
  // называет уровень, на котором откроется.
  const emptySlot = (cls: string, icon: 'up' | 'lock', text: string): string =>
    `<div class="ar-tile miss mm-slot ${cls}"><span class="ar-art" aria-hidden="true">${glyph(icon)}</span><span class="ar-nm">${text}</span></div>`;
  const more = view.shelf?.lockedXp.length ?? 0;
  const shelfHtml = `<section class="mm-shelf"><h3 class="mm-sec">${t('auction.shelf', { n: used, max: Math.max(open, used) })}${more ? `<small>${t('auction.shelf.more', { n: more })}</small>` : ''}</h3><div class="ar-grid">${slots
    .map((s) =>
      s.state === 'used'
        ? lotTile(s.index)
        : s.state === 'free'
          ? emptySlot('free', 'up', t('auction.shelf.free'))
          : emptySlot('locked', 'lock', t('auction.shelf.locked', { n: accountLevel(s.xp).level })),
    )
    .join('')}</div></section>`;
  const full = view.shelf !== undefined && used >= view.shelf.open;
  const items = mine.filter(
    (i) =>
      canSell(i) &&
      !view.listings.some((l) => l.item.itemId === i.itemId) &&
      !(view.auctions ?? []).some((l) => l.item.itemId === i.itemId) &&
      inCategory(ui.cat, itemCat(i)) &&
      matches(ui.search, arsenalItemName(i)),
  );
  const materials = (view.materials ?? []).filter(
    (m) => m.tradable > 0 && inCategory(ui.cat, materialCategory(m)) && matches(ui.search, t(m.nameKey)),
  );
  // Привязанное к аккаунту (стартовый набор, личные материалы) не продаётся — на складе
  // аукциона его нет вовсе (решение владельца 2026-11-27): плитка, которую нельзя нажать,
  // только занимала место. Где оно лежит — «Арсенал».
  const stock = [
    ...items.map((i) =>
      shelfTileHtml({
        cls: `r-${esc(tierOf(i))}`,
        attrs: `data-mm-open="item:${esc(i.itemId)}" aria-haspopup="dialog"`,
        art: itemIcon(i),
        badge: i.form === 'blueprint' ? `<span class="ar-tag">${t('auction.blueprint')}</span>` : '',
        name: `${esc(arsenalItemName(i))} ${stars(i)}`,
      }),
    ),
    ...materials.map((m) =>
      shelfTileHtml({
        cls: m.card ? 'card' : '',
        attrs: `data-mm-open="mat:${esc(m.id)}" aria-haspopup="dialog"`,
        art: materialIcon(m),
        n: m.tradable,
        name: esc(t(m.nameKey)),
      }),
    ),
  ].join('');
  const listDisabled = full ? ' disabled' : tradeDisabled;
  let form = '';
  const pick = ui.open?.startsWith('item:')
    ? items.find((i) => i.itemId === ui.open!.slice(5))
    : undefined;
  const pickMat = ui.open?.startsWith('mat:')
    ? materials.find((m) => m.id === ui.open!.slice(4))
    : undefined;
  const fullNote = full ? `<p class="mm-fee">${t('auction.shelf.full')}</p>` : '';
  if (pick) {
    const modes = (['fixed', 'bid'] as const)
      .map(
        (m) =>
          `<button type="button" data-mm-mode="${m}" aria-pressed="${ui.mode === m}">${t(m === 'fixed' ? 'auction.mode.fixed' : 'auction.mode.bid')}</button>`,
      )
      .join('');
    const bid = ui.mode === 'bid';
    const minPrice = bid ? auctionStartFloor(pick, data.modules[pick.defId]?.rarity) : 1;
    const initialPrice = bid ? minPrice : 100;
    form = sheet(
      arsenalItemName(pick),
      itemIcon(pick),
      `${moduleItemHtml(pick)}${pick.form === 'blueprint' ? `<span class="mm-fee">${t('auction.blueprint')}</span>` : ''}<div class="mm-chips" role="group">${modes}</div><label class="mm-field">${t(bid ? 'auction.start-price' : 'auction.price')}${bid ? ' · ' + t('auction.bid.minimum') + ` ${currencyIcon('warrants')} ` + nfmt(minPrice) : ''} <input data-mm-price="${esc(pick.itemId)}" data-price-mode="${ui.mode}" type="number" min="${minPrice}" step="1" inputmode="numeric" value="${initialPrice}"></label>${bid ? auctionTermsHtml(pick.itemId, ui.hours) : ''}<small class="mm-fee">${t('auction.fee', { n: Math.round(view.feeRate * 100) })}</small><small data-mm-net="${esc(pick.itemId)}">${currencyHtml(t('auction.net', { n: nfmt(initialPrice - Math.ceil(initialPrice * view.feeRate)) }))}</small>${fullNote}<button type="button" class="btn-main" ${bid ? 'data-mm-auction-open' : 'data-mm-list'}="${esc(pick.itemId)}"${listDisabled}>${t('auction.list')}</button>`,
    );
  } else if (pickMat) {
    // Карточка (TEC-9): цена лота — в коридоре 50–150% номинала; форма ставит номинал и
    // называет коридор за штуку, проверка при выставлении — `lotAction`.
    const card = pickMat.card;
    const wph = data.timeValue.warrantsPerHour;
    const band = card ? cardMarketBand(card.hours, 1, wph) : null;
    const price = card ? cardDefaultPrice(card.hours, 1, wph) : 100;
    const cardNote = band
      ? `<p class="mm-note">${currencyHtml(t('auction.card.band', { min: nfmt(band.min), max: nfmt(band.max), face: nfmt(cardFaceValue(card!.hours, 1, wph)) }))}</p>`
      : '';
    const hoursAttr = card ? ` data-mm-card-hours="${card.hours}"` : '';
    form = sheet(
      t(pickMat.nameKey),
      materialIcon(pickMat),
      `<span class="mm-fee">${t('auction.available', { n: nfmt(pickMat.tradable) })}</span>${cardNote}<label class="mm-field">${t('auction.quantity')} <input data-mm-quantity="${esc(pickMat.id)}" type="number" min="1" max="${pickMat.tradable}" step="1" inputmode="numeric" value="1"></label><label class="mm-field">${t(card ? 'auction.card.price' : 'auction.price')} <input data-mm-material-price="${esc(pickMat.id)}" type="number" min="1" step="1" inputmode="numeric" value="${price}"></label>${fullNote}<button type="button" class="btn-main" data-mm-material-list="${esc(pickMat.id)}"${hoursAttr}${listDisabled}>${t('auction.list')}</button>`,
    );
  }
  return `${shelfHtml}<h3 class="mm-sec">${t('auction.stock')}</h3><p class="ar-hint">${t('auction.stock.hint')}</p>${stock ? `<div class="ar-grid">${stock}</div>` : `<p class="hub-empty">${t('auction.no-items')}</p>`}${form}`;
}

/** «Мои»: лидирующие ставки (заморожены до конца торгов) и свои заказы. */
function mineHtml(
  view: MarketView,
  ui: MarketUi,
  now: number,
  disabled: string,
  tradeDisabled: string,
): string {
  const seg = shelfSegHtml(
    (['bids', 'orders'] as const).map((k) => ({
      attr: `data-mm-seg="${k}"`,
      label: t(k === 'bids' ? 'auction.mine.bids' : 'auction.mine.orders'),
      pressed: ui.mineSeg === k,
    })),
    t('auction.tab.mine'),
  );
  const lead = (view.auctions ?? []).filter((l) => l.leading);
  const body =
    ui.mineSeg === 'orders'
      ? myOrdersHtml(view.orders ?? [], view.orderLimit ?? 10, disabled)
      : `<p class="ar-hint">${t('auction.mine.bids.hint')}</p>${lead.length ? `<div class="mm-lots">${lead.map((l) => lotRowHtml(l, now, tradeDisabled)).join('')}</div>` : `<p class="hub-empty">${t('auction.mine.bids.empty')}</p>`}`;
  return `${seg}${body}`;
}

export function metaMarketHtml(
  view: MarketView,
  mine: readonly ArsenalItem[],
  busy = false,
  ui: MarketUi = defaultMarketUi,
  now = view.serverNow ?? 0,
): string {
  const disabled = busy ? ' disabled' : '';
  const tradeDisabled = busy || view.canTrade === false ? ' disabled' : '';
  // Режим витрины — строкой сегментов под шапкой; низ, как у «Арсенала», отдан ряду разделов.
  const tabs = shelfSegHtml(
    (['buy', 'bids', 'sell', 'mine'] as const).map((tab) => ({
      attr: `data-mm-tab="${tab}"${ui.tab === tab ? ' aria-current="page"' : ''}`,
      label: t(TAB_KEY[tab]),
      pressed: ui.tab === tab,
    })),
    t('auction.modes'),
  );
  // «Мои» — ставки и заказы, разделы там ничего не делят: ряда нет.
  const dock =
    ui.tab === 'mine'
      ? ''
      : shelfDockHtml(
          AUCTION_CATEGORIES.map((c) => ({
            attr: `data-mm-cat="${c}"`,
            icon: CAT_ICON[c],
            label: t(CAT_KEY[c]),
            pressed: ui.cat === c,
          })),
          t('auction.cats'),
        );
  const gate =
    view.canTrade === false
      ? `<p class="mm-fee">${view.minimumAccountXp === undefined ? t('err.level-required') : t('auction.level-required', { n: accountLevel(view.minimumAccountXp).level })}</p>`
      : '';
  const frozen = frozenWarrants(view.auctions ?? [], view.orders ?? []);
  const sort =
    ui.tab === 'bids'
      ? `<select data-mm-sort aria-label="${esc(t('auction.sort'))}">${BID_SORTS.map((k) => `<option value="${k}"${ui.sort === k ? ' selected' : ''}>${t(SORT_KEY[k])}</option>`).join('')}</select>`
      : '';
  const tools =
    ui.tab === 'buy' || ui.tab === 'bids'
      ? `<div class="mm-tools">${shelfSearchHtml('data-mm-filter="search"', ui.search, 'auction.search')}${sort}</div>`
      : '';
  const body =
    ui.tab === 'buy'
      ? buyHtml(view, ui, disabled, tradeDisabled)
      : ui.tab === 'bids'
        ? bidsHtml(view.auctions ?? [], ui.cat, ui.search, ui.open, now, tradeDisabled, ui.sort)
        : ui.tab === 'mine'
          ? mineHtml(view, ui, now, disabled, tradeDisabled)
          : sellHtml(view, mine, ui, disabled, tradeDisabled, now);
  const wallet = `<span class="tw-cur tw-warrants"><i aria-hidden="true">${currencyIcon('warrants')}</i>${nfmt(view.balance)}</span>${frozen ? `<small>${currencyHtml(t('auction.order.frozen', { n: nfmt(frozen) }))}</small>` : ''}`;
  return `${shelfHeadHtml('auction.hub', 'auction.title', wallet)}${tabs}${gate}<div class="mm-body">${tools}${body}</div>${dock}`;
}

type LotAction =
  | { path: string; body: Record<string, unknown>; idField: 'requestId' | 'tradeId' | null }
  | { note: string };

/** Кнопка лота → запрос к серверу, или текст, почему введённое не годится. */
function lotAction(el: HTMLButtonElement, root: HTMLElement, hours: number): LotAction | null {
  const field = (attribute: string, id: string) =>
    root.querySelector<HTMLInputElement>(`[${attribute}="${CSS.escape(id)}"]`);
  const input = (attribute: string, id: string) => Number(field(attribute, id)?.value);
  const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
  let path: string;
  let body: Record<string, unknown>;
  let idField: 'requestId' | 'tradeId' | null = null;
  if (el.dataset.mmBuy) {
    path = '/meta-market/buy';
    body = { listingId: el.dataset.mmBuy };
    idField = 'tradeId';
  } else if (el.dataset.mmCancel) {
    path = '/meta-market/cancel';
    body = { listingId: el.dataset.mmCancel };
  } else if (el.dataset.mmList) {
    const price = input('data-mm-price', el.dataset.mmList);
    if (!positive(price)) {
      return { note: t('auction.invalid-amount') };
    }
    path = '/meta-market/list';
    body = { itemId: el.dataset.mmList, price };
  } else if (el.dataset.mmAuctionOpen) {
    const itemId = el.dataset.mmAuctionOpen;
    const priceField = field('data-mm-price', itemId);
    const start = Number(priceField?.value);
    if (!positive(start)) return { note: t('auction.invalid-amount') };
    if (start < Number(priceField?.min)) return { note: t('err.bid-too-low') };
    const buyoutText =
      root
        .querySelector<HTMLInputElement>(`[data-mm-buyout-price="${CSS.escape(itemId)}"]`)
        ?.value.trim() ?? '';
    const buyout = buyoutText ? Number(buyoutText) : undefined;
    if (buyout !== undefined && !(positive(buyout) && buyout > start)) {
      return { note: t('auction.invalid-buyout') };
    }
    path = '/meta-market/auction/open';
    body = { itemId, start, hours: hours, ...(buyout === undefined ? {} : { buyout }) };
  } else if (el.dataset.mmBid || el.dataset.mmBuyout) {
    const listingId = (el.dataset.mmBid ?? el.dataset.mmBuyout)!;
    const amount = el.dataset.mmBuyout
      ? Number(el.dataset.mmBuyoutAmount)
      : input('data-mm-bid-amount', listingId);
    if (!positive(amount)) {
      return { note: t('auction.invalid-amount') };
    }
    if (el.dataset.mmBid && amount < Number(field('data-mm-bid-amount', listingId)?.min))
      return { note: t('err.bid-too-low') };
    path = '/meta-market/auction/bid';
    body = { listingId, amount };
    idField = 'tradeId';
  } else if (el.dataset.mmOrder) {
    const key = el.dataset.mmOrder;
    const price = input('data-mm-order-price', key);
    const quantity = input('data-mm-order-qty', key);
    if (!key || !positive(price) || !positive(quantity)) {
      return { note: t('auction.invalid-amount') };
    }
    path = '/meta-market/order';
    body = { key, price, quantity };
    idField = 'requestId';
  } else if (el.dataset.mmOrderCancel) {
    path = '/meta-market/order/cancel';
    body = { orderId: el.dataset.mmOrderCancel };
  } else if (el.dataset.mmMaterialBuy) {
    path = '/meta-market/material/buy';
    body = { listingId: el.dataset.mmMaterialBuy };
    idField = 'tradeId';
  } else if (el.dataset.mmMaterialCancel) {
    path = '/meta-market/material/cancel';
    body = { listingId: el.dataset.mmMaterialCancel };
  } else if (el.dataset.mmMaterialList) {
    const materialId = el.dataset.mmMaterialList;
    const quantity = input('data-mm-quantity', materialId);
    const price = input('data-mm-material-price', materialId);
    if (!positive(quantity) || !positive(price)) {
      return { note: t('auction.invalid-amount') };
    }
    // Карточка: коридор цены за весь лот (TEC-9) — назвать его до отправки, а не ждать отказа.
    const hours = Number(el.dataset.mmCardHours);
    if (hours > 0) {
      const band = cardMarketBand(hours, quantity, data.timeValue.warrantsPerHour);
      if (price < band.min || price > band.max)
        return { note: t('auction.card.out-of-band', { min: nfmt(band.min), max: nfmt(band.max), n: quantity }) };
    }
    path = '/meta-market/material/list';
    body = { materialId, quantity, price };
    idField = 'requestId';
  } else return null;
  return { path, body, idField };
}

export function initMetaMarket(host: MetaMarketHost): {
  refresh(): Promise<void>;
  sync(): Promise<void>;
  balance(): number;
  /** «Продать» в арсенале: после ближайшей загрузки форма этой копии в фокусе. */
  focusSell(itemId: string): void;
} {
  let view = empty;
  let busy = false;
  let identity = '';
  let ui: MarketUi = { ...defaultMarketUi };
  const drafts = new Map<string, string>();
  let wantSell: string | null = null;
  const attempts = new Map<string, string>();
  /** Разница часов сервера и устройства: таймер торгов идёт по серверу. */
  let clockOffset = 0;
  const clientNow = (): number => Date.now() + clockOffset;
  let ticker: ReturnType<typeof setInterval> | null = null;
  const tick = (): void => {
    const now = clientNow();
    let ended = false;
    host
      .root()
      .querySelectorAll?.<HTMLElement>('[data-mm-end]')
      .forEach((el) => {
        const left = Number(el.dataset.mmEnd) - now;
        el.textContent = countdown(left);
        (el.closest('.mm-timer') ?? el).classList.toggle('hot', left < AUCTION_HOT_MS);
        if (left <= 0) ended = true;
      });
    // Торги вышли — сервер их уже закрыл или закроет при обзоре: перечитать один раз.
    if (ended && !busy) {
      view = { ...view, auctions: (view.auctions ?? []).filter((l) => l.endsAt > now) };
      detach('аукцион: конец торгов', refresh());
    }
  };
  const updateNet = (el: HTMLInputElement) => {
    if (el.dataset.mmBidAmount) {
      const place = host
        .root()
        .querySelector(`[data-mm-bid="${CSS.escape(el.dataset.mmBidAmount)}"]`);
      if (place) setCurrencyLabel(place, t('auction.bid.place-do', { n: nfmt(Number(el.value) || 0) }));
    }
    if (!el.dataset.mmPrice) return;
    const output = host.root().querySelector(`[data-mm-net="${CSS.escape(el.dataset.mmPrice)}"]`);
    if (output)
      setCurrencyLabel(output, t('auction.net', {
        n: nfmt(Math.max(0, Number(el.value) - Math.ceil(Number(el.value) * view.feeRate))),
      }));
  };
  const paint = () => {
    const root = host.root();
    root
      .querySelectorAll?.<HTMLInputElement>(
        'input[data-mm-price],input[data-mm-material-price],input[data-mm-quantity],input[data-mm-buyout-price],input[data-mm-order-price],input[data-mm-order-qty]',
      )
      .forEach((el) =>
        drafts.set(
          [...el.attributes]
            .filter((a) => a.name.startsWith('data-mm-') || a.name === 'data-price-mode')
            .map((a) => a.name + a.value)
            .join(''),
          el.value,
        ),
      );
    root.innerHTML = metaMarketHtml(view, host.arsenal(), busy, ui, clientNow());
    root
      .querySelectorAll?.<HTMLInputElement>(
        'input[data-mm-price],input[data-mm-material-price],input[data-mm-quantity],input[data-mm-buyout-price],input[data-mm-order-price],input[data-mm-order-qty]',
      )
      .forEach((el) => {
        const v = drafts.get(
          [...el.attributes]
            .filter((a) => a.name.startsWith('data-mm-') || a.name === 'data-price-mode')
            .map((a) => a.name + a.value)
            .join(''),
        );
        if (v !== undefined) el.value = v;
        updateNet(el);
      });
  };
  const request = async (path: string, body?: object) => {
    const auth = await host.authorizedBase();
    if (!auth) throw new Error('E_AUTH');
    const currentIdentity = auth.base + auth.token;
    if (body && currentIdentity !== identity) {
      view = empty;
      attempts.clear();
      throw new Error('E_AUTH');
    }
    if (currentIdentity !== identity) {
      identity = currentIdentity;
      attempts.clear();
      drafts.clear();
      ui = { ...defaultMarketUi };
    }
    const res = await fetch(auth.base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${auth.token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = (await res.json().catch(() => ({ error: 'E_NETWORK' }))) as { error?: string };
    if (!res.ok || result.error) throw new Error(result.error ?? 'E_NETWORK');
    return result;
  };
  const load = async () => {
    const [market, economy] = await Promise.all([
      request('/meta-market'),
      request('/meta-economy/me').catch(() => ({})),
    ]);
    view = {
      ...(market as unknown as MarketView),
      materials: (economy as { materials?: MetaMaterialView[] }).materials ?? [],
    };
    if (typeof view.serverNow === 'number') clockOffset = view.serverNow - Date.now();
    if (!ticker && typeof setInterval === 'function') ticker = setInterval(tick, 1000);
    paint();
    if (wantSell) {
      ui = { ...ui, tab: 'sell', cat: 'all', search: '', open: `item:${wantSell}` };
      paint();
      const price = host
        .root()
        .querySelector<HTMLInputElement>(`[data-mm-price="${CSS.escape(wantSell)}"]`);
      price?.scrollIntoView({ block: 'center' });
      wantSell = null;
    }
    host.changed?.();
  };
  const noteError = (error: unknown) => {
    const key = refusalKeyOf(error instanceof Error ? error.message : 'E_NETWORK');
    host.note(hasKey(key) ? t(key) : t('supply.failed'));
  };
  const refresh = async () => {
    paint();
    try {
      await load();
    } catch (e) {
      wantSell = null;
      noteError(e);
    }
  };
  const sync = async () => {
    try {
      const result = await request('/meta-market');
      view = { ...(result as unknown as MarketView), materials: view.materials };
      host.changed?.();
    } catch {
      /* A guest or an unreachable server keeps the previous wallet. */
    }
  };
  host.root().addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement;
    if (el.dataset.mmSort !== undefined) {
      ui = { ...ui, sort: el.value as BidSort };
      paint();
    } else if (el.dataset.mmFilter === 'search') {
      ui = { ...ui, search: el.value, open: null };
      const selection = el.selectionStart;
      paint();
      const next = host.root().querySelector<HTMLInputElement>('[data-mm-filter="search"]');
      next?.focus();
      if (selection !== null) next?.setSelectionRange?.(selection, selection);
    } else updateNet(el);
  });
  host.root().addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement;
    const nav = target.closest<HTMLElement>(
      '[data-mm-tab],[data-mm-cat],[data-mm-open],[data-mm-close],[data-mm-mode],[data-mm-hours],[data-mm-seg]',
    );
    if (nav && (nav.dataset.mmClose === undefined || nav === target || nav.tagName === 'BUTTON')) {
      if (nav.dataset.mmTab)
        ui = { ...ui, tab: nav.dataset.mmTab as MarketUi['tab'], open: null, search: '' };
      else if (nav.dataset.mmSeg) ui = { ...ui, mineSeg: nav.dataset.mmSeg as MarketUi['mineSeg'] };
      else if (nav.dataset.mmCat)
        ui = { ...ui, cat: nav.dataset.mmCat as AuctionCategory, open: null };
      else if (nav.dataset.mmOpen) ui = { ...ui, open: nav.dataset.mmOpen };
      else if (nav.dataset.mmMode) ui = { ...ui, mode: nav.dataset.mmMode as MarketUi['mode'] };
      else if (nav.dataset.mmHours) ui = { ...ui, hours: Number(nav.dataset.mmHours) };
      else ui = { ...ui, open: null };
      paint();
      return;
    }
    const el = target.closest<HTMLButtonElement>('button');
    if (!el || el.disabled || busy) return;
    if (el.dataset.mmStep) {
      // «−/+» у ставки: шаг 5%, не ниже минимальной ставки сервера.
      const field = el.parentElement?.querySelector<HTMLInputElement>('[data-mm-bid-amount]');
      if (!field) return;
      const value = Number(field.value) || Number(field.min);
      field.value = String(
        Math.max(Number(field.min), value + Number(el.dataset.mmStep) * bidStep(value)),
      );
      updateNet(field);
      return;
    }
    const action = lotAction(el, host.root(), ui.hours);
    if (!action) return;
    if ('note' in action) {
      host.note(currencyText(action.note));
      return;
    }
    const { path, body, idField } = action;
    busy = true;
    paint();
    detach(
      'аукцион: действие по лоту',
      (async () => {
        try {
          const key = path + JSON.stringify(body);
          if (idField) {
            const id = attempts.get(key) ?? crypto.randomUUID();
            attempts.set(key, id);
            body[idField] = id;
          }
          await request(path, body);
          attempts.delete(key);
          // Заказ оставлен — шторка закрыта, видно его во вкладке «Мои».
          if (path === '/meta-market/order')
            ui = { ...ui, tab: 'mine', mineSeg: 'orders', open: null };
          view = { ...empty, canTrade: false };
          await host.inventoryChanged?.();
          await load();
        } catch (e) {
          noteError(e);
        } finally {
          busy = false;
          paint();
        }
      })(),
    );
  });
  return {
    refresh,
    sync,
    balance: () => view.balance,
    focusSell: (itemId) => {
      wantSell = itemId;
    },
  };
}
