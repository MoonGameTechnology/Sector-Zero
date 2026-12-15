import { t } from '../../localization/runtime';
import { treatyOrder, setResourceEmbargo } from '../../decisions/actions';
import type { GameState, Action } from '../../packages/shared-core/src/index';
import {
  embargoMode,
  treatyHistory,
  type TreatySide,
  type EmbargoMode,
} from '../../packages/shared-core/src/state/treaties';
import { esc } from './format';
import { transferableTerritory } from '../../packages/shared-core/src/state/territoryTransfer';
import { ctx } from './protoKernel';
import { treatyEditor } from './treatyEditor';
import { isTradeTreaty } from '../../packages/shared-core/src/state/tradeIncome';
import { treatyButton, treatyCard, treatyTerms } from './treatyCards';

interface Host {
  state(): GameState;
  me(): string;
  placeName(id: string): string;
  playerOrder(a: Action): boolean;
}
const embargoKeys: Record<EmbargoMode, string> = {
  off: 'treaty.off',
  buy: 'treaty.buy',
  sell: 'treaty.sell',
  both: 'treaty.both',
};
const resourceName = (r: string) => t('hud.resource.' + r);
const options = (entries: string[], value: string, label: (v: string) => string) =>
  entries
    .map(
      (v) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(label(v))}</option>`,
    )
    .join('');
export function openTreatyDialog(
  host: Host,
  seat: string,
  goods: string[],
  name: string,
  op: string,
  id?: number,
): void {
  const me = host.me();
  const state = host.state();
  const history = treatyHistory(state, me, seat);
  const row = history.find((r) => r.id === id);
  const place = (pid: string) => host.placeName(pid);
  const transfer = op === 'transfer' || !!row?.give.territory;
  const action = (cmd: 'accept' | 'withdraw' | 'decline' | 'end') =>
    id !== undefined && host.playerOrder(treatyOrder(me, { target: seat, op: cmd, id }, transfer));
  if (op === 'accept' || op === 'withdraw' || op === 'decline') {
    action(op);
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'tr-dialog';
  const button = (cmd: string, key: string) => treatyButton(cmd, t(key));
  const paint = (title: string, body: string) => {
    dialog.innerHTML = `<header><div><small>${esc(name)}</small><h2>${esc(title)}</h2></div>${button('close', 'hud.close')}</header>${body}<p role="alert"></p>`;
  };
  let read: (() => { give: TreatySide; request: TreatySide } | null) | undefined;
  if (op === 'transfer') {
    const data = ctx(state.time, state).data;
    const eligible = Object.keys(state.planets).filter(pid => transferableTerritory(data, state, me, pid))
      .sort((a, b) => place(a).localeCompare(place(b)));
    paint(t('treaty.transfer'), eligible.length
      ? '<div data-editing><p>' + esc(t('diplo.help.transfer')) + '</p><label>' + esc(t('treaty.transfer-world')) +
        '<select data-territory><option value=""></option>' + options(eligible, '', place) +
        '</select></label>' + button('preview', 'treaty.preview') + '</div><section data-preview hidden></section>'
      : '<p>' + esc(t('treaty.transfer-empty')) + '</p>');
    read = () => {
      const territory = dialog.querySelector<HTMLSelectElement>('[data-territory]')?.value;
      return territory && eligible.includes(territory) ? { give: { territory }, request: {} } : null;
    };
  } else if (op === 'new' || op === 'trade' || op === 'counter') {
    const prior = op === 'counter' ? row : undefined;
    if (op === 'counter' && !prior) return;
    const trade = op === 'trade' || (!!prior && isTradeTreaty(prior));
    paint(
      t(trade ? 'treaty.trade' : 'treaty.passage'),
      '<div data-editing><div data-editor></div>' +
        (history.some((r) => r.status === 'active' && isTradeTreaty(r) === trade)
          ? `<p>${t('treaty.same-kind')}</p>`
          : '') +
        button('preview', 'treaty.preview') +
        '</div><section data-preview hidden></section>',
    );
    read = treatyEditor(
      dialog.querySelector('[data-editor]')!,
      state,
      me,
      seat,
      name,
      goods.filter((r) => r !== 'credits'),
      place,
      trade,
      prior,
    );
  } else if (op === 'end' && row) {
    paint(t('treaty.end'), `<p>${t('treaty.end-hint')}</p>` + button('confirm-end', 'treaty.end'));
  } else if (op === 'embargo') {
    paint(
      t('treaty.embargo'),
      `<p>${t('treaty.embargo-hint')}</p>` +
        goods
          .map(
            (r) =>
              `<label>${esc(resourceName(r))}<select data-good="${esc(r)}">${options(['off', 'buy', 'sell', 'both'], embargoMode(state, me, seat, r), (k) => t(embargoKeys[k as EmbargoMode]))}</select><small>${t('treaty.their-policy')} · ${t(embargoKeys[embargoMode(state, seat, me, r)])}</small></label>`,
          )
          .join('') +
        button('save', 'treaty.apply'),
    );
  } else {
    paint(
      t('treaty.list'),
      (history.length ? '' : `<p>${t('diplo.menu.empty')}</p>`) +
        [...history]
          .reverse()
          .map((r) => treatyCard(r, me, place, name, state, true))
          .join(''),
    );
  }
  dialog.onclick = (e) => {
    const target = e.target as Element;
    const cmd = target.closest<HTMLElement>('[data-treaty]');
    if (!cmd) return;
    const next = cmd.dataset.treaty!;
    if (next === 'edit' || next === 'preview') {
      const terms = read?.();
      const alert = dialog.querySelector<HTMLElement>('[role=alert]')!;
      if (!terms) {
        alert.textContent = t('treaty.invalid');
        return;
      }
      alert.textContent = '';
      const editing = dialog.querySelector<HTMLElement>('[data-editing]')!;
      const preview = dialog.querySelector<HTMLElement>('[data-preview]')!;
      editing.hidden = next === 'preview';
      preview.hidden = !editing.hidden;
      if (editing.hidden) {
        preview.innerHTML =
          `<article class="tr-card"><header><strong>${esc(t('treaty.for', { who: name }))}</strong></header>
          <dl><dt>${t('treaty.receive')}</dt><dd>${treatyTerms(terms.request, place)}</dd>
          <dt>${t('treaty.give')}</dt><dd>${treatyTerms(terms.give, place)}</dd></dl></article>` +
          button('edit', 'treaty.edit') +
          ' ' +
          button('send', 'treaty.send');
      }
      dialog
        .querySelector<HTMLElement>(
          editing.hidden ? '[data-treaty="send"]' : '[data-treaty="preview"]',
        )
        ?.focus();
      return;
    }
    if (next === 'send') {
      const terms = read?.();
      if (!terms) {
        dialog.querySelector('[role=alert]')!.textContent = t('treaty.invalid');
        return;
      }
      if (
        !host.playerOrder(
          treatyOrder(me, {
            target: seat,
            op: 'offer',
            ...terms,
            ...(op === 'counter' ? { replaces: id } : {}),
          }, transfer),
        )
      )
        return;
    } else if (next === 'save') {
      const changes = [...dialog.querySelectorAll<HTMLSelectElement>('[data-good]')]
        .map((select) => ({
          resource: select.dataset.good!,
          mode: select.value as EmbargoMode,
        }))
        .filter((c) => c.mode !== embargoMode(state, me, seat, c.resource));
      if (changes.length && !host.playerOrder(setResourceEmbargo(me, seat, changes))) return;
    } else if (next === 'confirm-end') {
      if (!action('end')) return;
    } else if (next !== 'close') {
      dialog.close();
      openTreatyDialog(
        host,
        seat,
        goods,
        name,
        next,
        cmd.dataset.id ? Number(cmd.dataset.id) : undefined,
      );
      return;
    }
    dialog.close();
  };
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
