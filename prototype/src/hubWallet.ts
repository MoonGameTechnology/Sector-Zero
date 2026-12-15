/**
 * Кошелёк главного экрана (UIX-10.2, заказ владельца 2026-10-01: «на главном экране должны
 * показываться, сколько валюты есть; можно там же рядом кнопку аукциона»).
 *
 * Показываются только известные балансы; нулём неизвестный баланс не подменяется:
 *  - Суверены — та же золотая стеклянная плашка с «+» (`.dl-donate`), дверь в магазин
 *    «Снабжения». Число — точный баланс из ответа аккаунта. Пока он неизвестен,
 *    на месте суммы видно многоточие.
 *  - Варранты ⌖ — кошелёк аукциона, а клавиша при нём и есть дверь в аукцион: валюта и место,
 *    где её тратят, в одной кнопке. Число — последний ответ сервера; без входа 0, как в шапке
 *    самого аукциона.
 */
import { currencyArt } from './currencyIcons';
import { t } from '../../localization/runtime';
import { esc, kfmt, nfmt } from './format';
import { AUCTION_OPEN } from './auctionGate';

export interface HubWallet {
  sovereigns: number | null;
  warrants: number;
}

/** Золотая плашка Суверенов — одна на хаб и строку статуса партии; `attr` — её метка нажатия. */
export function sovereignChipHtml(n: number | null, attr: string): string {
  const sov = n === null ? null : nfmt(n);
  return (
    // Многоточие без пояснения игрок читал как зависание (аудит 2026-12-09, находка 15):
    // пока баланс не пришёл, подсказка говорит это словами.
    `<button type="button" class="dl-donate" ${attr} title="${t(sov === null ? 'hub.sovereigns.pending' : 'hub.sovereigns')}" aria-label="${sov === null ? t('donate.open') : t('donate.aria', { n: sov })}">` +
    `<i aria-hidden="true"><img src="${esc(currencyArt.sovereigns)}" width="20" height="20" alt=""></i><b>${sov ?? '…'}</b><em aria-hidden="true">+</em>` +
    `<span class="dl-glint" aria-hidden="true"></span></button>`
  );
}

/** Фиолетовая плашка Варрантов с клавишей «Аукцион» — одна на главный экран и «Арсенал»;
 *  `attr` — её метка нажатия. */
export function warrantsChipHtml(n: number, attr: string): string {
  const war = kfmt(n);
  const seal = `<img src="${esc(currencyArt.warrants)}" width="20" height="20" alt="">`;
  // Аукцион спрятан — плашка только показывает Варранты (их тратит заточка модулей).
  if (!AUCTION_OPEN)
    return `<span class="tw-cur tw-warrants" title="${t('hub.wallet.warrants', { n: war })}">${seal}${war}</span>`;
  return (
    `<button type="button" class="tw-cur tw-warrants" ${attr} title="${t('hub.wallet.auction', { n: war })}" aria-label="${t('hub.wallet.auction', { n: war })}">` +
    `${seal}${war}<span class="hw-go" aria-hidden="true">${t('hub.tile.auction')}</span></button>`
  );
}

export function hubWalletHtml(w: HubWallet): string {
  return (
    sovereignChipHtml(w.sovereigns, 'data-hub-wallet="donate"') +
    warrantsChipHtml(w.warrants, 'data-hub-wallet="auction"')
  );
}

export interface HubWalletHost {
  root: HTMLElement;
  wallet(): HubWallet;
  /** «+» у Суверенов: открыть магазин. */
  donate(): void;
  /** Плашка Варрантов: открыть аукцион. */
  auction(): void;
}

/** Хаб зовёт `render` при каждом переходе и после ответа аукциона; нажатия ловит сам кошелёк. */
export function initHubWallet(h: HubWalletHost): { render(): void } {
  let last = '';
  const render = (): void => {
    const html = hubWalletHtml(h.wallet());
    if (html === last) return;
    h.root.innerHTML = html;
    last = html;
  };
  h.root.addEventListener('click', (ev) => {
    const go = (ev.target as Element).closest<HTMLElement>('[data-hub-wallet]')?.dataset.hubWallet;
    if (go === 'donate') h.donate();
    if (go === 'auction') h.auction();
  });
  return { render };
}
