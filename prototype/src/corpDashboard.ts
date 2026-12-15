import { t } from '../../localization/runtime';
import type { CorpHubPaint } from './corpHubView';
import type { CorpBuildingView } from '../../packages/protocol/src/corpInfrastructure';
import { esc, nfmt } from './format';
import { materialArt } from './collectionArt';
import { bankAmounts, CORP_MATERIAL_NAMES } from './corpMaterialsView';

export function findGoal(p: CorpHubPaint): CorpBuildingView | undefined {
  const view = p.view;
  if (!view) return;
  return view.buildings.find(b => b.id === view.construction?.buildingId) ??
    view.buildings.find(b => b.id === p.materials?.goal && b.next) ??
    view.buildings.find(b => b.id === 'headquarters' && b.next) ??
    view.buildings.find(b => b.next);
}

export function sharedGoal(p: CorpHubPaint): string {
  const goal = findGoal(p);
  const recent = p.materials?.history.find(e => e.match && e.match.login === p.me?.login);
  const last = recent
    ? `<span>${esc(t('corp.auto.credited'))}</span><b class="cb-amounts">${bankAmounts(recent.amounts)}</b>`
    : esc(t(p.materials ? 'corp.auto.after' : 'corp.materials.unavailable'));
  const heading = goal ? `<button class="btn-quiet cb-goal-title" type="button" data-corpbld="${esc(goal.id)}">` +
    `<strong>${esc(t(goal.nameKey))}</strong><b>${goal.level ? `${goal.level} → ${goal.level + 1}` : esc(t(p.view?.construction ? 'corp.hub.key.build' : 'corp.buildings.build'))}</b></button>` : esc(t('corp.buildings.max'));
  const target = goal?.next;
  const needs = Object.entries(target?.materials ?? {}).filter(([,n]) => n > 0);
  const missing: string[] = [];
  const stock = needs.map(([id,n]) => {
    const have = p.materials?.materials.find(r => r.id === id)?.available;
    const label = esc(t(CORP_MATERIAL_NAMES[id] ?? 'corp.materials.title'));
    if (have !== undefined && have < n)
      missing.push(`<span title="${label}" aria-label="${label} ${n - have}">${materialArt(id)}${nfmt(n - have)}</span>`);
    return `<div class="cb-demand${have !== undefined && have >= n ? ' met' : ''}" role="group" aria-label="${label}" title="${label}">${materialArt(id)}` +
      `<span>${label}</span><b>${have === undefined ? '—' : nfmt(Math.min(have,n))}/${nfmt(n)}</b>` +
      `<progress value="${Math.min(n, have ?? 0)}" max="${n}" aria-label="${label}"></progress></div>`;
  }).join('');
  const shortage = missing.length ? `<div class="cb-shortage">${esc(t('corp.auto.short'))}<b class="cb-amounts">${missing.join('')}</b></div>` : '';
  const need = target && !p.view?.construction
    ? (stock ? `<div class="cb-needs">${stock}</div>` : '') + shortage + `<small>${esc(target.cost ? t('corp.hub.req.cost', { cost: nfmt(target.cost), n: nfmt(p.view?.influence ?? 0) }) : t('corp.buildings.free'))}</small>` : '';
  return `<section class="cb-goal"><h3>${esc(t(p.view?.construction ? 'corp.hub.key.build' : 'corp.auto.goal'))}</h3>${heading}${need}` +
    `<button type="button" class="btn-second cb-transfer" data-corpjump="treasury">${last}<i aria-hidden="true">›</i></button></section>`;
}

export function deposits(p: CorpHubPaint, login: string): string {
  if (!p.materials?.daily) return '';
  const amounts: Record<string, number> = {};
  for (const row of p.materials.daily) if (row.login === login)
    for (const [id,n] of Object.entries(row.amounts)) amounts[id] = (amounts[id] ?? 0) + n;
  return `<div class="cb-transfer">${esc(t('corp.auto.week'))}<b class="cb-amounts">${bankAmounts(amounts) || '—'}</b></div>`;
}

export const searchField = (key: string) =>
  `<input type="search" class="cb-query" data-corpquery maxlength="80" placeholder="${esc(t(key))}" aria-label="${esc(t(key))}">`;

// Keep live data separate from local navigation. Repainting on a poll must
// neither clear a query nor carry it over to another account or panel.
const contexts = new WeakMap<HTMLElement, string>();
export function updateDashboard(root: HTMLElement, render: () => void, context: string): void {
  const keep = contexts.get(root) === context;
  const input = keep ? root.querySelector<HTMLInputElement>('[data-corpquery]') : null;
  const wasFocused = input && root.ownerDocument.activeElement === input;
  const opened = keep ? Array.from(root.querySelectorAll('details[open][data-keep]'), d => d.getAttribute('data-keep')) : [];
  contexts.set(root, context);
  render();
  if (input) {
    const next = root.querySelector<HTMLInputElement>('[data-corpquery]');
    if (next) {
      next.value = input.value;
      filterRows(next);
      if (wasFocused) next.focus({ preventScroll: true });
    }
  }
  for (const item of root.querySelectorAll<HTMLDetailsElement>('details[data-keep]'))
    if (opened.includes(item.dataset.keep ?? '')) item.open = true;
}

function filterRows(input: HTMLInputElement): void {
  const query = input.value.trim().toLocaleLowerCase();
  const scope = input.closest('.cb-card');
  if (!scope) return;
  const rows = scope.querySelectorAll<HTMLElement>('[data-corpname]');
  let found = false;
  for (const el of rows) {
    el.hidden = !(el.dataset.corpname ?? '').toLocaleLowerCase().includes(query);
    found ||= !el.hidden;
  }
  const empty = scope.querySelector<HTMLElement>('[data-empty-search]');
  if (empty) empty.hidden = found || !rows.length;
}

export function bindDashboard(root: HTMLElement): void {
  root.addEventListener('input', e => {
    const input = e.target as HTMLInputElement;
    if (input.matches('[data-corpquery]')) filterRows(input);
  });
  root.addEventListener('click', e => {
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-corp-list]');
    if (!button) return;
    const list = root.querySelector<HTMLDetailsElement>('.cb-directory');
    if (!list) return;
    list.open = true;
    list.querySelector('summary')?.focus({ preventScroll: true });
    list.scrollIntoView({ block: 'start' });
  });
}
