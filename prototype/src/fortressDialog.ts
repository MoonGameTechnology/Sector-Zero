import { fortressDeployPrice } from './matchRulesCatalog';
import {
  FORTRESS_BODY, fortressLoadoutHull, issuedFortressModule,
  effectiveStats, matchCost, matchBuildingHours, type Action, type GameState,
} from '../../packages/shared-core/src/index';
import { createLoadoutEditor, applyLoadoutAction } from '../../packages/client/src/loadoutEditor';
import { deployStation, deployForkFortress } from '../../decisions/actions';
import { refusalText } from '../../decisions/refusalText';
import { t, tData } from '../../localization/runtime';
import { data } from './gameData';
import { cost, esc, fmtEta } from './format';
import { catalogPortraitHtml } from './shipArt';
import { collectionArt } from './collectionArt';
import { effectChip, STAT_KEY } from './moduleEffect';

const modulePurpose: Record<string, string> = {
  point_defense_array: 'fortress.fitting.air',
  shield_booster: 'fortress.fitting.shield',
  ablative_plating: 'fortress.fitting.armor',
  targeting_array: 'fortress.fitting.targeting',
  cargo_bay: 'fortress.fitting.cargo',
};

interface FortressDialogHost {
  state(): GameState;
  me(): string;
  probe(action: Action): string | null;
  order(action: Action): boolean;
  placed(): void;
}

export function isFortressDialogOpen(): boolean {
  return (document.getElementById('fortress-order') as HTMLDialogElement | null)?.open === true;
}

export function closeFortressDialog(): void {
  (document.getElementById('fortress-order') as HTMLDialogElement | null)?.close();
}

/** Uses the ordinary loadout reducer, with the building bays reserved by the core. */
export function openFortressDialog(host: FortressDialogHost, province: string, trail?: number): void {
  if (document.getElementById('fortress-order')) return;
  const hull = fortressLoadoutHull(data);
  if (!hull) return;
  const fitting = { ...data, units: { ...data.units, [FORTRESS_BODY]: hull },
    modules: Object.fromEntries(Object.entries(data.modules).filter(([id]) => !issuedFortressModule(id))) };
  let modules: string[] = [];
  let slot = 'defense';
  let candidate: string | undefined;
  let applyPreview: (() => void) | undefined;
  const order = (): Action => trail === undefined ? deployStation(host.me(), province, modules)
    : deployForkFortress(host.me(), province, trail, modules);
  const dialog = document.createElement('dialog');
  dialog.id = 'fortress-order';
  dialog.setAttribute('aria-labelledby', 'fortress-order-title');
  const render = (): void => {
    const state = host.state();
    const resources = state.players[host.me()]?.resources ?? {};
    const arsenal = state.players[host.me()]?.arsenal;
    const model = createLoadoutEditor(FORTRESS_BODY, fitting, resources, { modules, pricing: state.pricing,
      ...(arsenal ? { ownedModules: new Set(arsenal.modules), moduleStars: arsenal.stars, moduleRarity: arsenal.rarity } : {}),
    });
    if (!model.ok) return;
    const fitted = model.slots.find(bay => bay.type === slot)?.moduleId;
    const empty = fitted ? applyLoadoutAction({ kind: 'unequip', moduleId: fitted }, model, fitting, resources) : model;
    if (!empty.ok) return;
    const preview = candidate && candidate !== fitted
      ? applyLoadoutAction({ kind: 'equip', moduleId: candidate }, empty, fitting, resources)
      : candidate ? empty : model;
    if (!preview.ok) return;
    applyPreview = candidate ? () => { modules = preview.modules; candidate = undefined; } : undefined;
    const price = { ...matchCost(state, fortressDeployPrice()) };
    for (const [key, value] of Object.entries(preview.modulesCost)) price[key] = (price[key] ?? 0) + value;
    const block = host.probe(order());
    const scroll = dialog.querySelector('.fortress-body')?.scrollTop ?? 0;
    const showInfo = dialog.querySelector('details')?.open ?? false;
    const bays = model.slots.map(bay =>
      `<button type="button" class="fortress-bay" data-bay="${esc(bay.type)}" aria-pressed="${slot === bay.type}">${bay.moduleId ? collectionArt('module', bay.moduleId) : '＋'}<small>${esc(t('yard.slot.' + bay.type))}</small></button>`
    ).join('');
    const options = empty.palette.filter(o => o.installable && o.slot === slot);
    const palette = options.map(o =>
      `<button type="button" class="fortress-module" data-fit="${esc(o.id)}" aria-pressed="${candidate === o.id}">${collectionArt('module', o.id)}<b>${o.id === fitted ? '✓ ' : ''}${esc(tData(o.name))}</b><span>${cost(o.cost, resources)}</span></button>`
    ).join('');
    const boosts = { moduleStars: arsenal?.stars, moduleRarity: arsenal?.rarity, stationScale: 1 };
    const before = effectiveStats(hull, { ...boosts, modules }, data);
    const after = effectiveStats(hull, { ...boosts, modules: preview.modules }, data);
    const base = effectiveStats(hull, { stationScale: 1 }, data);
    const equippedStats = Object.keys({ ...before, ...after }).filter(k =>
      (before[k] ?? 0) !== (base[k] ?? 0) || (after[k] ?? 0) !== (before[k] ?? 0));
    const stats = [...new Set(['hp', 'attack', 'defense', 'shield', ...equippedStats])].map(k => {
      const current = before[k] ?? 0;
      const next = after[k] ?? 0;
      return `<div><small>${esc(t(STAT_KEY[k] ?? k))}</small><b>${+current.toFixed(2)}${current === next ? '' : ' → ' + (+next.toFixed(2))}</b></div>`;
    }).join('');
    const option = options.find(o => o.id === candidate);
    const capability = option && (modulePurpose[option.id] ? t(modulePurpose[option.id]!) :
      Object.entries(option.effect).map(([k,v]) => effectChip(k,v)).join(' · '));
    dialog.innerHTML = `<header class="fortress-heading"><h2 id="fortress-order-title">${esc(t('fortress.order-title'))}</h2><button type="button" class="btn-x" data-fort-close aria-label="${esc(t('browser.description.close'))}">×</button></header>` +
      `<div class="fortress-body"><div class="fortress-stage">${catalogPortraitHtml('b', 'starfort', data)}<div class="fortress-bays">${bays}</div></div>` +
      `<h3>${esc(t('fortress.fitting.stats'))}</h3><div class="fortress-stats">${stats}</div>` +
      `<h3>${esc(t('yard.modules.for-slot', {s:t('yard.slot.' + slot)}))}</h3><div class="fortress-modules">${palette || esc(t('yard.modules.none'))}</div>` +
      (capability ? `<p class="fortress-capability"><b>${esc(tData(option!.name))}</b> · ${esc(capability)}</p>` : '') +
      `<details${showInfo ? ' open' : ''}><summary>${esc(t('production.info'))}</summary><p>${esc(t('fortress.order-note'))}</p></details></div>` +
      `<footer><div>${cost(price, resources)} · ◷ ${fmtEta(matchBuildingHours(state, data.buildings.starfort?.buildTimeHours ?? 0))}</div>` +
      (candidate ? `<button type="button" class="btn-main" data-fort-apply>${esc(t(candidate === fitted ? 'yard.module.take-off' : 'sector-zero.prep.equip'))}</button>` :
        (block ? `<small role="status">${esc(refusalText(block))}</small>` : '') +
        `<button type="button" class="btn-main" data-fort-build${block ? ' disabled' : ''}>${esc(t('side.fortress.raise'))}</button>`) + '</footer>';
    const body = dialog.querySelector('.fortress-body');
    if (body) body.scrollTop = scroll;
  };
  dialog.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-fort-close]')) dialog.close();
    else if (target.closest('[data-bay]')) {
      const bay = target.closest<HTMLElement>('[data-bay]')!.dataset.bay;
      if (!bay) return;
      slot = bay;
      candidate = undefined;
      render();
      dialog.querySelector<HTMLElement>('.fortress-modules button')?.focus({ preventScroll: true });
    } else if (target.closest('[data-fort-apply]')) {
      applyPreview?.();
      render();
      dialog.querySelector<HTMLElement>('[data-bay][aria-pressed=true]')?.focus({ preventScroll: true });
    } else if (target.closest('[data-fort-build]')) {
      if (host.order(order())) { dialog.close(); host.placed(); }
      else render();
    } else {
      const id = target.closest<HTMLElement>('[data-fit]')?.dataset.fit;
      if (!id) return;
      candidate = candidate === id ? undefined : id;
      render();
      Array.from(dialog.querySelectorAll<HTMLElement>('[data-fit]')).find(el => el.dataset.fit === id)?.focus({ preventScroll: true });
    }
  });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove());
  render();
  document.body.appendChild(dialog);
  dialog.showModal();
}
