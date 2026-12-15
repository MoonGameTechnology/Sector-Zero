import {
  MAX_CORP_BATCH,
  type CorpArsenalProductionView,
  type CorpArsenalRecipe,
} from '../../packages/protocol/src/corpInfrastructure';
import { t, tData } from '../../localization/runtime';
import { materialArt } from './collectionArt';
import type { WarehouseView } from './corpFacilitiesView';
import { esc, nfmt } from './format';
import { unitTitle } from './dossiers';
import { data } from './gameData';
import { holoIcon } from './holographicIcons';
import { effectChip } from './moduleEffect';
import { moduleCardArt, SLOT_KEY } from './moduleIcons';

type Copy = WarehouseView['items'][number];
type Page = 'stock' | 'recipes' | 'issue' | 'details' | 'craft' | 'reward';
type Receipt = { id: string; quantity: number; battles: number; at: number };
export function workshopState() {
  return {
    page: 'stock' as Page,
    selected: '',
    slot: '',
    search: '',
    quantity: 1,
    term: 3,
    reward: null as Receipt | null,
  };
}
type Screen = ReturnType<typeof workshopState>;
const def = (id: string) => data.corporateModules?.[id] ?? data.modules[id];
const name = (id: string) => esc(def(id) ? tData(def(id)!.name) : unitTitle(id));
const label = (id: string) => esc(t(id));
const btn = (act: string, text: string, value = '', attr = '') =>
  `<button type="button" data-cw="${act}" data-cw-id="${esc(value)}" ${attr}>${text}</button>`;
const back = (where: string, title: string) =>
  `<div class="cw-line">${btn(where, '‹', '', `class="cw-back" aria-label="${label('corp.work.back')}"`)}<strong>${title}</strong></div>`;
const art = (id: string) =>
  `<span class="cw-art" style="--edge:var(--rar-${def(id)?.rarity ?? 'simple'})">${moduleCardArt(id)}</span>`;
const life = (copy: Copy) =>
  copy.maxBattles
    ? `<small>${copy.durability}/${copy.maxBattles}</small><meter min="0" max="${copy.maxBattles}" value="${copy.durability}" class="${copy.durability === 1 ? 'low' : ''}"></meter>`
    : `<small>${esc(t(SLOT_KEY[def(copy.defId)?.slot ?? ''] ?? 'corp.warehouse.item'))}</small>`;
const title = (id: string) =>
  `<div class="cw-hero">${art(id)}<div><small>${label('corp.work.module')}</small><strong>${name(id)}</strong>${Object.entries(
    def(id)?.effects.stats ?? {},
  )
    .map(([k, v]) => `<div class="cw-stat">${esc(effectChip(k, v))}</div>`)
    .join('')}</div></div>`;

export function selectWorkshop(s: Screen, act: string, value: string) {
  switch (act) {
    case 'stock':
    case 'recipes':
    case 'issue':
      if (s.page !== 'details' && s.page !== 'craft') s.search = s.slot = '';
      if (act !== 'issue' || s.page !== 'details') s.selected = '';
      s.page = act;
      break;
    case 'details':
      s.selected = value;
      s.page = act;
      break;
    case 'craft':
      if (s.page !== 'reward') {
        s.term = 3;
        s.quantity = 1;
      }
      s.selected = value;
      s.page = act;
      break;
    case 'term':
      if ([3, 5, 7].includes(Number(value))) s.term = Number(value);
      break;
    case 'count':
      s.quantity = Math.min(MAX_CORP_BATCH, Math.max(1, s.quantity + (value === '+' ? 1 : -1)));
      break;
    case 'slot':
      s.slot = value;
      break;
  }
}

function shelf(s: Screen, stock: WarehouseView, catalog: CorpArsenalProductionView) {
  const recipes = s.page === 'recipes';
  const cell = (id: string, item?: Copy) => {
    const mod = def(id);
    if (s.slot && mod?.slot !== s.slot) return '';
    const subtitle = esc(t(SLOT_KEY[mod?.slot ?? ''] ?? 'corp.warehouse.item'));
    const busy = item?.busy ? `<i title="${esc(t('corp.warehouse.busy'))}">◆</i>` : '';
    return btn(
      item ? 'details' : 'craft',
      `${art(id)}${busy}<b>${name(id)}</b>${item ? life(item) : `<small>${subtitle}</small>`}`,
      item?.itemId ?? id,
      `class="cw-cell" data-cw-name="${name(id).toLowerCase()}"${!name(id).toLowerCase().includes(s.search.trim().toLowerCase()) ? ' hidden' : ''}`,
    );
  };
  const tiles = recipes
    ? catalog.recipes.map((r) => cell(r.defId))
    : stock.items.filter((i) => i.durability !== 0).map((i) => cell(i.defId, i));
  const tabs = [
    ['', 'arsenal.cat.all', 'hexagon'],
    ['weapon', 'yard.slot.weapon', 'crosshair'],
    ['defense', 'yard.slot.defense', 'shield'],
    ['utility', 'yard.slot.utility', 'sun'],
  ] as const;
  const heading = recipes
    ? back('stock', label('corp.work.choose'))
    : `<div class="cw-line"><strong>${label('corp.work.stock')}</strong>${btn('recipes', '＋ ' + esc(t('arsenal.craft')))}</div>`;
  return `${heading}<input type="search" data-cw-search placeholder="${label('corp.work.search')}" aria-label="${label('corp.work.search')}" value="${esc(s.search)}">
    <div class="cw-grid">${tiles.join('')}<p class="cw-empty">${!recipes && !stock.items.some((i) => i.durability !== 0) ? label('corp.work.empty') : label('corp.work.notfound')}</p></div>
    ${recipes ? '' : btn('issue', `${holoIcon('hexagon')} ${label('corp.work.supply')} <span>›</span>`, '', 'class="cw-supply"')}
    <div class="cw-tabs">${tabs.map(([slot, key, icon]) => btn('slot', holoIcon(icon) + esc(t(key)), slot, `aria-pressed="${slot === s.slot}"`)).join('')}</div>`;
}

export function priceFor(r: CorpArsenalRecipe, quote: string) {
  return r.quote === quote
    ? { battles: 3, materials: r.materials, quote }
    : r.extended?.find((o) => o.quote === quote);
}
export function allowance(
  catalog: CorpArsenalProductionView,
  r: CorpArsenalRecipe,
  quote: string,
  quantity: number,
) {
  const option = priceFor(r, quote);
  if (!catalog.canCraft) return esc(t('corp.armory.manager'));
  if (catalog.warehouseLevel < r.warehouseLevel)
    return esc(t('corp.armory.level', { n: r.warehouseLevel }));
  if (!option || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_CORP_BATCH)
    return label('corp.work.missing');
  if (option.battles > 3 && (catalog.engineeringLevel ?? 0) < (option.battles - 1) / 2)
    return label('corp.work.requires');
  return Object.entries(option.materials).some(
    ([id, n]) => (catalog.available[id] ?? 0) < n * quantity,
  )
    ? label('corp.work.missing')
    : '';
}
function craftPanel(
  s: Screen,
  catalog: CorpArsenalProductionView,
  r: CorpArsenalRecipe,
  locked: boolean,
) {
  const option = r.extended?.find((o) => o.battles === s.term) ?? priceFor(r, r.quote)!;
  const termButtons = [3, ...(r.extended ?? []).map((o) => o.battles)]
    .map((n) => {
      const level = (n - 1) / 2;
      const unavailable = n > 3 && level > (catalog.engineeringLevel ?? 0);
      return btn(
        'term',
        `<b>${n}</b><small>${unavailable ? esc(t('corp.work.tech', { n: level })) : esc(t('corp.work.battles', { n }).replace(String(n), ''))}</small>`,
        String(n),
        `aria-pressed="${option.battles === n}"${unavailable || locked ? ' disabled' : ''}`,
      );
    })
    .join('');
  const cost = ['construction_blocks', 'engineering_kits', 'command_cores']
    .map((id, i) => {
      const n = (option.materials[id] ?? 0) * s.quantity,
        available = catalog.available[id] ?? 0;
      return `<tr><th>${materialArt(id)}${label(['corp.work.blocks', 'corp.work.kits', 'corp.work.cores'][i]!)}</th><td class="${n > available ? 'short' : ''}">${n}</td><td>${nfmt(available)}</td></tr>`;
    })
    .join('');
  const blocked = allowance(catalog, r, option.quote, s.quantity);
  const qty = s.quantity;
  return `${back('recipes', esc(t('corp.armory.production')))}<div class="cw-scroll">
    ${title(r.defId)}<div class="cw-line"><b>${label('corp.work.term')}</b><small>${esc(t('corp.work.tech', { n: catalog.engineeringLevel ?? 0 }))}</small></div>
    <div class="cw-terms">${termButtons}</div>
    <div class="cw-line cw-count"><b>${label('corp.work.count')}</b>${btn('count', '−', '-', qty === 1 || locked ? 'disabled' : '')}<strong>${qty}</strong>${btn('count', '+', '+', qty >= MAX_CORP_BATCH || locked ? 'disabled' : '')}</div>
    <table aria-live="polite"><thead><tr><th>${label('corp.work.materials')}</th><td>${label('corp.work.need')}</td><td>${label('corp.work.bank')}</td></tr></thead><tbody>${cost}</tbody></table>
    <p>${label('corp.work.wear')}</p></div><button class="cw-primary" data-corpact="craft-item" data-corparg="${esc(r.defId)}" data-craft-quote="${esc(option.quote)}"${blocked || locked ? ' disabled' : ''}>${blocked || esc(t('corp.work.make', { n: option.battles, q: qty }))}</button>`;
}

function celebration(r: Receipt) {
  const delay = Math.min(3000, Math.max(0, performance.now() - r.at));
  const sparks = Array.from(
    { length: 18 },
    (_, i) => `<i style="--a:${i * 20}deg;--reach:${72 + (i % 3) * 16}px"></i>`,
  ).join('');
  return `<div class="cw-win" role="status" style="--phase:-${delay}ms;--edge:var(--rar-${def(r.id)?.rarity ?? 'simple'})">
    <div class="cw-reactor"><span></span><span></span>${sparks}${art(r.id)}<b></b></div>
    <strong>${name(r.id)} ×${r.quantity}</strong><p>${esc(t('corp.work.ready', { n: r.battles }))}</p></div>
    ${btn('craft', label('corp.work.again'), r.id)}${btn('stock', label('corp.work.toStock'), '', 'class="cw-primary"')}`;
}

export function workshopHtml(
  s: Screen,
  stock: WarehouseView,
  catalog: CorpArsenalProductionView,
  inventory: string,
  locked: boolean,
) {
  const copy = stock.items.find((i) => i.itemId === s.selected);
  const recipe = catalog.recipes.find((r) => r.defId === s.selected);
  if (s.page === 'reward' && s.reward) return celebration(s.reward);
  if (s.page === 'craft' && recipe) return craftPanel(s, catalog, recipe, locked);
  if (s.page === 'issue')
    return back('stock', label('corp.work.supply')) + `<div class="cw-scroll">${inventory}</div>`;
  if (s.page === 'details' && copy)
    return (
      `${back('stock', label('corp.work.details'))}<div class="cw-scroll">${title(copy.defId)}
    <div class="cw-line"><b>${copy.busy ? esc(t('corp.warehouse.busy')) : label('corp.work.left')}</b>${life(copy)}</div><p>${label('corp.work.wear')}</p></div>` +
      btn('issue', label('corp.work.supply')) +
      (catalog.recipes.some((r) => r.defId === copy.defId)
        ? btn('craft', label('corp.work.again'), copy.defId, 'class="cw-primary"')
        : '')
    );
  return shelf(s, stock, catalog);
}
