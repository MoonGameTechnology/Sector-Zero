/**
 * Подтверждение отмены идущего заказа на конвейере (PRD-CANCEL).
 *
 * Крестик больше не ставит заказ на паузу: он открывает это окно, а «Отменить» шлёт
 * `construction.cancel` с `discard` — недостроенная доля цены вернётся, готовая пропадёт.
 * Числа считает `decisions/cancelBuild.ts`; окно обновляет их раз в секунду, потому что
 * готовность растёт, пока игрок читает. Заказ исчез (достроился, снят) — окно закрывается.
 */
import {
  FORTRESS_CORE,
  buildProgress,
  orderSpec,
  type Action,
  type GameState,
} from '../../packages/shared-core/src/index';
import { cancelConstruction } from '../../decisions/actions';
import { cancelQuote, type CancelQuote } from '../../decisions/cancelBuild';
import { t } from '../../localization/runtime';
import { buildDurationHours, constructionPayload } from './buildProgress';
import { data } from './gameData';
import { cost, esc } from './format';
import { HOUR } from './time';
import { constructionLabel } from './worldQueries';

export interface CancelBuildHost {
  state(): GameState;
  me(): string;
  order(action: Action): unknown;
}

/** Цифры отмены идущего заказа `seq` на мире, или null, если он уже не идёт. */
export function activeCancelQuote(s: GameState, planetId: string, seq: number): CancelQuote | null {
  const event = s.scheduled.find((e) => e.type === 'construction.complete' && e.seq === seq);
  const p = event && constructionPayload(event.payload);
  if (!event || !p || p.planetId !== planetId) return null;
  const spec = orderSpec(s, data, p);
  if (!spec) return null;
  const progress = buildProgress(s.time, event.at, buildDurationHours(p, data, s) * HOUR);
  const fortress = p.kind === 'upgrade' && p.building === FORTRESS_CORE && !!s.planets[planetId]?.fortress?.assembly;
  return cancelQuote(spec.cost, progress, fortress);
}

function bodyHtml(q: CancelQuote): string {
  const refund = Object.keys(q.refund).length ? cost(q.refund) : '0';
  return (
    (q.pause ? `<p>${t('production.abort.fortress')}</p>` : `<p class="warn">${t('production.abort.lost', { n: q.donePct })}</p>`) +
    `<p>${t('production.abort.refund', { c: refund })}</p>`
  );
}

/**
 * Открыть подтверждение. false — заказ `seq` не идёт (ждущий в очереди или уже снят):
 * тогда вызывающий снимает его сам, как раньше, — ждущий заказ не оплачен и терять нечего.
 */
export function openCancelBuild(host: CancelBuildHost, planetId: string, seq: number): boolean {
  const s = host.state();
  const first = activeCancelQuote(s, planetId, seq);
  const event = s.scheduled.find((e) => e.type === 'construction.complete' && e.seq === seq);
  const payload = event && constructionPayload(event.payload);
  if (!first || !payload) return false;
  const label = constructionLabel(payload);
  document.getElementById('cancel-build')?.remove();
  const dialog = document.createElement('dialog');
  dialog.id = 'cancel-build';
  dialog.className = 'pw-template-editor pw-speed-dialog pw-cancel-dialog';
  dialog.setAttribute('aria-labelledby', 'pw-cancel-heading');
  // HTML safety -- строитель разметки: имя заказа через esc, тексты — ключи локали, числа — bodyHtml/cost
  dialog.innerHTML =
    `<header><b id="pw-cancel-heading">${t('production.abort.title')}</b>` +
    `<button type="button" class="btn-x" data-cancel-keep aria-label="${esc(t('production.abort.keep'))}">✕</button></header>` +
    `<b>${esc(label)}</b><div class="pw-cancel-body">${bodyHtml(first)}</div>` +
    `<div class="ar-acts-row"><button type="button" class="btn-main" data-cancel-do>${first.pause ? t('production.abort.pause') : t('production.abort.confirm')}</button>` +
    `<button type="button" class="btn-quiet" data-cancel-keep>${t('production.abort.keep')}</button></div>`;
  const body = dialog.querySelector<HTMLElement>('.pw-cancel-body')!;
  let shown = body.innerHTML;
  const refresh = (): void => {
    const q = activeCancelQuote(host.state(), planetId, seq);
    if (!q) {
      dialog.close();
      return;
    }
    const html = bodyHtml(q);
    // HTML safety -- bodyHtml: ключи локали и cost() по числам ядра, ввода игрока нет
    if (html !== shown) body.innerHTML = shown = html;
  };
  dialog.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target === dialog || target.closest('[data-cancel-keep]')) {
      dialog.close();
      return;
    }
    if (!target.closest('[data-cancel-do]')) return;
    dialog.close();
    if (activeCancelQuote(host.state(), planetId, seq)) host.order(cancelConstruction(host.me(), planetId, seq, true));
  });
  document.body.append(dialog);
  dialog.showModal();
  const timer = window.setInterval(refresh, 1000);
  dialog.addEventListener('close', () => {
    clearInterval(timer);
    dialog.remove();
  }, { once: true });
  return true;
}
