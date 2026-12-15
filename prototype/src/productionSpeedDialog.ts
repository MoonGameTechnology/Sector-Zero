import { currencyHtml, currencyText } from './currencyIcons';
import { cardTile } from './inventoryCard';
import { t } from '../../localization/runtime';
import { constructionPayload } from './buildProgress';
import { esc } from './format';
import type { YardHost } from './shipyard';
import { cardButtons, speedupAct, speedupButton } from './speedupButtons';

export function openProductionSpeed(
  host: YardHost,
  world: string,
  seq: string,
  label: string,
): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'pw-template-editor pw-speed-dialog';
  dialog.setAttribute('aria-labelledby', 'pw-speed-heading');
  dialog.innerHTML = `<header><b id="pw-speed-heading">${t('production.accelerate')}</b><button type="button" class="btn-x" aria-label="${esc(t('production.fitting-close'))}">✕</button></header><b>${esc(label)}</b><div class="pw-speed-options match-card-grid"></div>`;
  const options = dialog.querySelector<HTMLElement>('.pw-speed-options')!;
  const offers = () => {
    const s = host.state();
    const order = s.scheduled.find(
      (e) => e.seq === Number(seq) && e.type === 'construction.complete',
    );
    const payload = order && constructionPayload(order.payload);
    if (
      !order ||
      payload?.planetId !== world ||
      s.planets[world]?.owner !== host.me() ||
      order.at <= s.time
    )
      return null;
    return [
      speedupButton(s, host.me(), order.at, 'build', seq),
      ...cardButtons(s, host.me(), order.at, 'build', seq),
    ].filter((b) => b !== undefined);
  };
  let previous = '';
  function refresh(): void {
    const buttons = offers();
    if (!buttons || !host.root().classList.contains('show')) {
      dialog.close();
      return;
    }
    const html =
      buttons
        .map((b) =>
          b.gated
            ? `<p>${currencyHtml(b.title)}</p>`
            : b.card
              ? `<button type="button" class="match-card-tile" data-pw-speed="${esc(b.act)}" data-arg="${esc(b.arg)}" aria-label="${esc(b.label)}" title="${esc(currencyText(b.title))}">${cardTile(b.card,b.card.count)}</button>`
            : `<button type="button" class="pw-speed btn-second" data-pw-speed="${esc(b.act)}" data-arg="${esc(b.arg)}" title="${esc(currencyText(b.title))}">${currencyHtml(b.label)}</button>`,
        )
        .join('') || `<p>${t('production.accelerate-empty')}</p>`;
    if (html !== previous) {
      options.innerHTML = html;
      previous = html;
    }
  }
  dialog.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target === dialog || target.closest('.btn-x')) {
      dialog.close();
      return;
    }
    const button = target.closest<HTMLElement>('[data-pw-speed]');
    if (!button) return;
    const offer = offers()?.find(
      (b) => !b.gated && b.act === button.dataset.pwSpeed && b.arg === button.dataset.arg,
    );
    if (!offer) {
      refresh();
      return;
    }
    dialog.close();
    speedupAct(offer.act, offer.arg, host.me());
  });
  document.body.append(dialog);
  dialog.showModal();
  const timer = window.setInterval(refresh, 1000);
  dialog.addEventListener(
    'close',
    () => {
      clearInterval(timer);
      dialog.remove();
    },
    { once: true },
  );
  refresh();
}
