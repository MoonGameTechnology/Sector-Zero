import { materialArt } from './collectionArt';
import type { ProfileAppearance } from '../../packages/protocol/src/playerProfile';
import { currencyHtml, currencyIcon } from './currencyIcons';
import { createSkillDialog } from './arsenalSkillDialog';
import { arsenalSkillName } from './arsenalSkills';
import { councilHeading, scientistDetail } from './arsenalScientists';
import { createScientistClient, type ScientistShelf } from './scientistStock';
import { buildModuleCopies } from '../../packages/shared-core/src/index';
import { createHeroPresetClient } from './heroPresetClient';
import type { HeroSkillPresets } from '../../packages/shared-core/src/util/heroSkillPreset';
import { arsenalHeroDetailHtml, replaceArsenalSkill } from './arsenalHeroes';
import { arsenalDockHtml, arsenalHeroIds, stockDetailHtml } from './arsenalStock';
import { keepOpen, parseCategory, type ArsenalCategory } from '../../decisions/arsenalShelf';
import {
  bar,
  catalogOf,
  detailTab,
  dockCounts,
  flagshipIds,
  flagshipStatus,
  goalRecipe,
  moduleName,
  moduleRarity,
  rarityOf,
  recipeOf,
  shownEntries,
  STARTER,
  tileOf,
} from './arsenalGrid';
/**
 * «Арсенал» — the hub tab over the account's persistent collection and its workshop (ARS-5,
 * REFM-5; переделан по макету, заказ владельца 2026-10-19 и «Делай» 2026-10-20).
 *
 * The tab answers three questions the old grid of identical tiles did not: what the shipyard
 * of an online match may build (the rule line on top), what is still missing (dashed cards
 * with their materials), and how to get it (ways in the detail: workshop, match reward with its
 * odds, season, auction, store). Crafting, the workshop goal and salvage moved here from
 * «Снабжение», next to the module they make.
 *
 * What is shown and allowed is decided in `decisions/arsenalView.ts`; this module is the
 * markup and the wiring. Data: the collection is cache-first per callsign (the tab paints at
 * once, then the server's view replaces it), the workshop and odds come from the shared
 * economy session (`metaEconomyClient.ts`) and are never cached. A guest, or an account whose
 * collection is still unknown, sees the starter kit every account receives — for display
 * only, it carries no actions.
 *
 * PC shows the detail beside the list; a narrow tab (phone) opens it as a sheet over the hub.
 * Since 2026-11-25 the tab is laid out like the auction (`arsenalGrid.ts`): one grid of
 * tiles, a search line, a dock of sections below; cards and materials live here too.
 */
import { moduleCopyControls, moduleUpgradeConfirm, moduleItemEffects, moduleUpgradeResult, moduleItemHtml } from './moduleProgression';
import type { ModuleUpgradeQuote } from '../../packages/protocol/src/metaEconomyView';
import type { ArsenalItem } from '../../packages/shared-core/src/index';
import type { MetaEconomyView, MetaRecipeView } from '../../packages/protocol/src/metaEconomyView';
import { t } from '../../localization/runtime';
import {
  canSell,
  copiesOf,
  defaultModule,
  dropOdds,
  fitsOf,
  isLastCopy,
  owns,
  percent,
  recipeProgress,
  seasonWays,
} from '../../decisions/arsenalView';
import { moduleOfferFor } from '../../decisions/shopView';
import { warrantsChipHtml } from './hubWallet';
import { AUCTION_OPEN } from './auctionGate';
import { shelfHeadHtml, shelfSearchHtml } from './shelfKit';
import { data } from './gameData';
import { esc, nfmt } from './format';
import { unitTitle } from './dossiers';
import { parseArsenalItems } from './arsenal';
import { collectionRarity } from './arsenalRarity';
import { moduleCardArt, SLOT_KEY } from './moduleIcons';
import { effectChip } from './moduleEffect';
import { catalogPortraitHtml } from './shipArt';
import { detach } from './detach';
import {
  createMetaEconomyClient,
  type MetaEconomyStatus,
  type MetaSession,
} from './metaEconomyClient';

const ORIGIN_KEY: Record<ArsenalItem['origin'], string> = {
  starter: 'arsenal.origin.starter',
  drop: 'arsenal.origin.drop',
  craft: 'arsenal.origin.craft',
  auction: 'arsenal.origin.auction',
  lootbox: 'arsenal.origin.lootbox',
  rent: 'arsenal.origin.rent',
  commerce: 'arsenal.origin.commerce',
  ad: 'arsenal.origin.ad',
  season: 'arsenal.origin.season',
  academy: 'arsenal.origin.academy',
};


/** «откуда» — the localized origin label. Exported because the Верфь tags its cards
 *  with it too (LARS-4), and the arsenal owns that vocabulary. */
export function originLabel(origin: ArsenalItem['origin']): string {
  return t(ORIGIN_KEY[origin]);
}

/** Display name of one owned thing, per kind: hulls read as units, modules as their
 *  catalogue name (falling back to the raw defId). */
export function arsenalItemName(item: ArsenalItem): string {
  if (item.kind === 'hull') return unitTitle(item.defId);
  return moduleName(item.defId);
}

const effectsOf = (id: string): string[] =>
  Object.entries(data.modules[id]?.effects.stats ?? {}).map(([k, v]) => effectChip(k, v));
const materialName = (view: MetaEconomyView, id: string): string =>
  t(view.materials.find((m) => m.id === id)?.nameKey ?? `meta.material.${id}`);
const off = (disabled: boolean): string => (disabled ? ' disabled' : '');
/** Selector of the button that carries `attr="value"` (focus goes back to it). */
const byAttr = (attr: string, value: string): string =>
  `[${attr}="${value.replace(/["\\]/g, '\\$&')}"]`;

/** What a guest, or an account whose collection is still unknown, is shown. Display only. */
export function starterPreview(): ArsenalItem[] {
  return STARTER.map((s) => ({
    itemId: `starter:${s.kind}:${s.defId}`,
    kind: s.kind,
    form: 'blueprint',
    defId: s.defId,
    soulbound: true,
    origin: 'starter',
    acquiredAt: 0,
  }));
}

/** Which detail is open: a module, a ship, a hero, or a card / material («stock»). */
export type ArsenalTab = 'modules' | 'hulls' | 'heroes' | 'scientists' | 'skills' | 'stock';
export type ArsenalConfirm =
  { kind: 'craft'; recipeId: string } | { kind: 'salvage'; itemId: string } | { kind: 'upgrade'; quote: ModuleUpgradeQuote };

/** Everything one paint needs. Pure input of `arsenalHtml` / `arsenalDetailHtml`. */
export interface ArsenalState {
  commander?: ProfileAppearance;
  upgradeResult?: import('../../packages/protocol/src/metaEconomyView').MetaCommandReceipt['moduleUpgrade'];
  /** The collection shown: the account's, or the starter preview. */
  items: readonly ArsenalItem[];
  /** The workshop, odds and seasons; null for a guest or while the server is unknown. */
  view: MetaEconomyView | null;
  guest: boolean;
  canSignIn: boolean;
  busy: boolean;
  tab: ArsenalTab;
  /** The module and the ship whose detail is open on each tab. */
  module: string | undefined;
  hull: string | undefined;
  hero?: string;
  scientist?: string;
  scientistShelf?: ScientistShelf;
  /** The open card or material (`MetaMaterialView.id`). */
  stock?: string;
  /** The dock's section and the search line (`decisions/arsenalShelf.ts`); default «Все». */
  category?: ArsenalCategory;
  query?: string;
  presets?: HeroSkillPresets;
  heroProgress?: import('../../packages/shared-core/src/util/heroSkillPreset').GalacticHeroProgress;
  presetSlot?: number;
  presetBusy?: boolean;
  presetFailed?: boolean;
  confirm: ArsenalConfirm | null;
  /** A read problem, shown under the head. */
  status: { text: string; error: boolean } | null;
  /** The outcome of the last action, shown on top of the detail where the action was. */
  notice: { text: string; error: boolean } | null;
  /** The detail sits beside the list: the list marks the open card. */
  wide: boolean;
  /** The auction wallet, on the head's door to the auction (as on the home screen). */
  warrants?: number;
}

function guestHtml(s: ArsenalState): string {
  return (
    `<section class="ar-guest"><div><b>${t('arsenal.guest.title')}</b><p>${t('arsenal.guest.body')}</p></div>` +
    (s.canSignIn
      ? `<button type="button" class="btn-main" data-ar-sign-in>${t('arsenal.guest.sign-in')}</button>`
      : '') +
    '</section>'
  );
}

/** The workshop bench on top of the modules: what the goal still needs. */
function goalHtml(s: ArsenalState): string {
  if (s.guest) return guestHtml(s);
  if (!s.view) return '';
  const recipe = goalRecipe(s.view);
  if (!recipe) {
    return (
      `<section class="ar-goal empty"><span class="ar-goal-ic" aria-hidden="true">⚒</span>` +
      `<div class="ar-goal-t"><b>${t('arsenal.goal.none')}</b><p>${t('arsenal.goal.none.hint')}</p></div>` +
      `<div class="ar-goal-act"><button type="button" class="btn-second" data-ar-pick>${t('arsenal.goal.pick')}</button></div></section>`
    );
  }
  const view = s.view;
  const id = recipe.defId;
  const p = recipeProgress(recipe);
  const chips = recipe.ingredients
    .map((i) => {
      const have = i.tradable + i.soulbound;
      return `<span class="ar-mat${have >= i.required ? ' done' : ' short'}">${materialArt(i.materialId)}${esc(materialName(view, i.materialId))} <b>${nfmt(have)}/${nfmt(i.required)}</b></span>`;
    })
    .join('');
  return (
    `<section class="ar-goal r-${rarityOf(id)}"><span class="ar-goal-ic" aria-hidden="true">${moduleCardArt(id)}</span>` +
    `<div class="ar-goal-t"><span class="ar-goal-k">${t('arsenal.goal.title')}</span><div class="ar-goal-n"><b>${esc(moduleName(id))}</b>${moduleRarity(rarityOf(id))}</div></div>` +
    `<div class="ar-mats">${chips}</div>` +
    `<div class="ar-goal-act"><div class="ar-goal-p"><span>${t('arsenal.materials')}</span><b>${t('arsenal.count', { n: nfmt(p.got), m: nfmt(p.need) })}</b></div>${bar(percent(p.got, p.need), p.ready)}` +
    `<div class="ar-row2"><button type="button" class="btn-main" data-ar-craft="${esc(recipe.id)}"${off(!p.ready || s.busy)}>${t('arsenal.craft')}</button>` +
    `<button type="button" class="btn-second" data-ar-module="${esc(id)}">${t('arsenal.details')}</button></div></div></section>`
  );
}

function statusHtml(st: { text: string; error: boolean } | null, retry = false): string {
  if (!st?.text) return '';
  return (
    `<p class="ar-status${st.error ? ' error' : ''}" role="status">${esc(st.text)}` +
    (retry
      ? ` <button type="button" class="btn-quiet" data-ar-refresh>${t('arsenal.retry')}</button>`
      : '') +
    '</p>'
  );
}

/** The whole tab, laid out like the auction: head with the wallet, the search line, the goal
 *  (or guest) card, one grid of tiles, on a wide tab the detail beside it, the dock below. */
export function arsenalHtml(s: ArsenalState): string {
  const category = s.category ?? 'all';
  const entries = shownEntries(s);
  const tiles = entries.map((entry, i) => {
    const council = category === 'heroes' && entry.kind === 'scientist' && entries[i - 1]?.kind !== 'scientist';
    return (council ? councilHeading(s.scientistShelf) : '') + tileOf(s, entry);
  }).join('');
  const stockShelf = category === 'cards' || category === 'materials';
  const moduleShelf = category === 'all' || category === 'weapon' || category === 'defense' || category === 'utility';
  const hint = category === 'skills'
    ? `<p class="ar-how">${esc(t('arsenal.skills.how'))}</p><details class="ar-hint"><summary>${esc(t('hero.card.collection'))}</summary><p>${esc(t('hero.card.drop-rule', { name: arsenalSkillName('pursuit') }))}</p></details>`
    : category === 'heroes' || category === 'hulls' || category === 'materials' ? '' : `<p class="ar-hint">${t(category === 'cards' ? 'arsenal.hint.cards' : 'arsenal.hint')}</p>`;
  const empty = `<p class="ar-empty">${t(stockShelf && !s.view && !s.query ? 'arsenal.stock.guest' : 'arsenal.empty')}</p>`;
  return (
    shelfHeadHtml('arsenal.hub', 'hub.nav.arsenal', warrantsChipHtml(s.warrants ?? 0, 'data-ar-auction')) +
    `<div class="ar-main${s.tab === 'skills' || category === 'skills' ? ' ar-skills-shelf' : ''}"><div class="ar-list" role="tabpanel">` +
    shelfSearchHtml('data-ar-search', s.query ?? '', 'arsenal.search') +
    statusHtml(s.status, s.status?.error === true) +
    (moduleShelf || s.guest ? goalHtml(s) : '') +
    (category === 'skills' && s.presetFailed ? `<p class="ar-status" role="status">${esc(t('arsenal.failed'))} <button type="button" class="btn-second" data-ar-preset-retry>${esc(t('arsenal.retry'))}</button></p>` : '') +
    (s.scientistShelf === 'failed' && (category === 'heroes' || category === 'all')
      ? statusHtml({ text: t('arsenal.scientist.failed'), error: true }, true) : '') +
    hint +
    (tiles ? `<div class="ar-grid${category === 'materials' ? ' ar-materials' : ''}">${tiles}</div>` : empty) + '</div>' +
    (s.wide && s.tab !== 'skills' && category !== 'skills' ? `<aside class="ar-detail">${arsenalDetailHtml(s)}</aside>` : '') +
    '</div>' +
    arsenalDockHtml(category, dockCounts(s))
  );
}

function fitsHtml(id: string, hulls: readonly string[]): string {
  const fits = fitsOf(id, hulls.filter(h => !flagshipIds.includes(h)), data);
  const chips = fits.hulls.map(
    (h) =>
      `<button type="button" class="ar-fchip" data-ar-codex="u:${esc(h)}">${catalogPortraitHtml('u', h, data, 'thumb')}${esc(unitTitle(h))}</button>`,
  );
  if (!chips.length) return fits.flagship ? `<p class="ar-note">${t('arsenal.fits.flagship-only')}</p>` : '';
  return `<div class="ar-sec"><h4>${t('arsenal.fits')}</h4><div class="ar-fits">${chips.join('')}</div></div>`;
}

function copiesHtml(s: ArsenalState, id: string): string {
  const selected = buildModuleCopies(s.items).find((i) => i.defId === id)?.itemId;
  const copies = copiesOf(s.items, id).sort((a, b) => Number(b.itemId === selected) - Number(a.itemId === selected));
  if (copies.every((c) => c.origin === 'starter'))
    return `<div class="ar-sec"><h4>${t('arsenal.copies')}</h4><p class="ar-note">${t('arsenal.copies.starter')}</p></div>`;
  let actionable = false;
  const rows = copies
    .map((c) => {
      const sell = AUCTION_OPEN && !!s.view && canSell(c);
      const salvage = !!s.view?.salvageableItemIds.includes(c.itemId);
      if (sell || salvage) actionable = true;
      const [statusKey, cls] =
        c.origin === 'starter'
          ? ['arsenal.copy.forever', '']
          : canSell(c)
            ? [AUCTION_OPEN ? 'arsenal.copy.sellable' : '', ' ok']
            : c.soulbound
              ? ['arsenal.copy.bound', ' bound']
              : ['arsenal.copy.no-sale', ''];
      // Copies differ by grade and wear, and selling or salvaging takes THIS one. Where and
      // when a copy was obtained is not shown: the owner ruled it noise for the player.
      const state = [
        c.grade ? t('arsenal.copy.grade', { n: c.grade }) : '',
        typeof c.durability === 'number' ? t('arsenal.copy.durability', { n: c.durability }) : '',
      ]
        .filter(Boolean)
        .join(', ');
      return (
        `<div class="ar-copy"><div>${state ? `<b>${esc(state)}</b>` : ''}` +
        (statusKey ? `<span class="ar-copy-st${cls}">${t(statusKey)}</span>` : '') + '</div><div class="ar-acts">' +
        (sell
          ? `<button type="button" class="btn-second" data-ar-sell="${esc(c.itemId)}"${off(s.busy)}>${t('arsenal.sell')}</button>`
          : '') +
        (salvage
          ? `<button type="button" class="btn-second" data-ar-salvage="${esc(c.itemId)}"${off(s.busy)}>${t('arsenal.salvage')}</button>`
          : '') +
        '</div>' + (s.view?.moduleUpgrades && c.kind === 'module' ? moduleCopyControls(c, s.items, s.view, s.busy) : '') + '</div>'
      );
    })
    .join('');
  const note =
    copies.length > 1
      ? `<p class="ar-note">${t('arsenal.copies.spare')}</p>`
      : actionable
        ? `<p class="ar-note">${t('arsenal.copies.one')}</p>`
        : '';
  return (
    `<div class="ar-sec"><h4>${t('arsenal.copies')}<small>${t('arsenal.copies.count', { n: copies.length })}</small></h4>` +
    `<div class="ar-copies">${rows}</div>${note}</div>`
  );
}

function workshopWayHtml(s: ArsenalState, view: MetaEconomyView, recipe: MetaRecipeView): string {
  const p = recipeProgress(recipe);
  const rows = recipe.ingredients
    .map((i) => {
      const have = i.tradable + i.soulbound;
      return (
        `<div class="ar-mrow"><span>${materialArt(i.materialId)}${esc(materialName(view, i.materialId))}</span>` +
        `<b${have < i.required ? ' class="lack"' : ''}>${nfmt(have)}/${nfmt(i.required)}</b>${bar(percent(have, i.required), have >= i.required)}</div>`
      );
    })
    .join('');
  const short =
    !p.ready && p.short.length
      ? `<p class="ar-note warn">${esc(t('arsenal.craft.short', { list: p.short.map((m) => `${materialName(view, m.materialId)} ${nfmt(m.missing)}`).join(', ') }))}</p>`
      : '';
  const goal =
    view.supplyGoal === recipe.id
      ? `<span class="ar-tagline">${t('arsenal.goal.current')}</span>`
      : `<button type="button" class="btn-second" data-ar-goal="${esc(recipe.id)}"${off(s.busy)}>${t('arsenal.goal.set')}</button>`;
  return (
    `<div class="ar-way"><div class="ar-way-h"><i aria-hidden="true">⚒</i><b>${t('arsenal.way.workshop')}</b><small>${t('arsenal.count', { n: nfmt(p.got), m: nfmt(p.need) })}</small></div>` +
    `<div class="ar-rows">${rows}</div>${short}` +
    `<div class="ar-acts-row"><button type="button" class="btn-main" data-ar-craft="${esc(recipe.id)}"${off(!p.ready || s.busy)}>${t('arsenal.craft')}</button>${goal}</div></div>`
  );
}

function dropWayHtml(view: MetaEconomyView, id: string): string {
  if (!view.drops) return '';
  const odds = dropOdds(view.drops, id, 'module');
  if (odds.share === null) return '';
  const places = odds.places
    .map((p) =>
      p.to === null
        ? t('arsenal.odds.rest', { chance: p.chance })
        : p.from === p.to
          ? t('arsenal.odds.one', { chance: p.chance, n: p.from })
          : t('arsenal.odds.range', { chance: p.chance, from: p.from, to: p.to }),
    )
    .join(', ');
  const text =
    t('arsenal.odds.lead', { list: places }) +
    (odds.dryRun ? ` ${t('arsenal.odds.pity', { n: odds.dryRun })}` : '');
  return (
    `<div class="ar-way"><div class="ar-way-h"><i aria-hidden="true">★</i><b>${t('arsenal.way.drop')}</b><small>${t('arsenal.way.drop.share', { n: odds.share })}</small></div>` +
    `<p>${esc(text)}</p></div>`
  );
}

function seasonWaysHtml(view: MetaEconomyView, id: string): string {
  return seasonWays(view.seasons, id)
    .map(
      (w) =>
        `<div class="ar-way"><div class="ar-way-h"><i aria-hidden="true">◎</i><b>${esc(t('arsenal.way.season', { name: t(w.nameKey) }))}</b><small>${t('arsenal.way.season.level', { n: w.level })}</small></div>` +
        `<p>${t(w.choices > 1 ? 'arsenal.season.choice' : 'arsenal.season.grant', { level: w.level, n: w.choices })} ${t('arsenal.season.yours', { n: w.current, m: w.levels })}</p>` +
        `${bar(percent(w.current, w.level), w.claimable)}<div class="ar-acts-row"><button type="button" class="btn-quiet" data-ar-season>${t(w.claimable ? 'arsenal.season.claim' : 'arsenal.season.open')}</button></div></div>`,
    )
    .join('');
}

/** The store's single-module offer, while it can still be bought: it opens the shop on it. */
function shopWayHtml(view: MetaEconomyView, id: string): string {
  const offer = moduleOfferFor(view.store ?? [], id);
  if (!offer) return '';
  return (
    `<div class="ar-way"><div class="ar-way-h"><i aria-hidden="true">◈</i><b>${t('arsenal.way.shop')}</b><small>${currencyHtml(t('arsenal.shop.price', { n: nfmt(offer.price) }))}</small></div>` +
    `<div class="ar-acts-row"><button type="button" class="btn-quiet" data-ar-store="${esc(offer.id)}">${t('arsenal.shop.open')}</button></div></div>`
  );
}

function waysHtml(s: ArsenalState, id: string): string {
  if (s.guest)
    return `<div class="ar-sec"><h4>${t('arsenal.ways')}</h4><p class="ar-note">${t('arsenal.ways.guest')}</p></div>`;
  const view = s.view;
  if (!view) return '';
  const recipe = recipeOf(view, id);
  const ways = [
    recipe ? workshopWayHtml(s, view, recipe) : '',
    dropWayHtml(view, id),
    seasonWaysHtml(view, id),
    AUCTION_OPEN
      ? `<div class="ar-way"><div class="ar-way-h"><i aria-hidden="true">${currencyIcon('warrants')}</i><b>${t('arsenal.way.auction')}</b></div>` +
        `<div class="ar-acts-row"><button type="button" class="btn-quiet" data-ar-auction>${t('arsenal.auction.open')}</button></div></div>`
      : '',
    shopWayHtml(view, id),
  ].join('');
  return `<div class="ar-sec"><h4>${t('arsenal.ways')}</h4><div class="ar-ways">${ways}</div></div>`;
}

function confirmHtml(s: ArsenalState): string {
  const c = s.confirm;
  const view = s.view;
  if (!c || !view) return '';
  const buttons = (attr: string, label: string): string =>
    `<div class="ar-acts-row"><button type="button" class="btn-main" ${attr}${off(s.busy)}>${label}</button>` +
    `<button type="button" class="btn-quiet" data-ar-cancel>${t('arsenal.cancel')}</button></div>`;
  if (c.kind === 'upgrade') return moduleUpgradeConfirm(c.quote, s.items, s.busy);
  if (c.kind === 'craft') {
    const recipe = view.recipes.find((r) => r.id === c.recipeId);
    if (!recipe) return '';
    const list = recipe.ingredients
      .map((i) => `${materialName(view, i.materialId)} ${nfmt(i.required)}`)
      .join(', ');
    const goal = goalRecipe(view);
    const clash =
      goal &&
      goal.id !== recipe.id &&
      goal.ingredients.some((g) => recipe.ingredients.some((i) => i.materialId === g.materialId));
    return (
      `<div class="ar-confirm" role="group"><p>${esc(t('arsenal.craft.confirm', { item: moduleName(recipe.defId), list }))}</p>` +
      (recipe.requiresSoulbound ? `<p class="ar-note warn">${t('arsenal.craft.bound')}</p>` : '') +
      (clash
        ? `<p class="ar-note warn">${esc(t('arsenal.craft.clash', { item: moduleName(goal.defId) }))}</p>`
        : '') +
      buttons(`data-ar-craft-do="${esc(recipe.id)}"`, t('arsenal.craft')) +
      '</div>'
    );
  }
  const item = s.items.find((i) => i.itemId === c.itemId);
  const recipe = item && recipeOf(view, item.defId);
  if (!item || !recipe) return '';
  const list = recipe.salvage
    .map((m) => `${materialName(view, m.materialId)} ${nfmt(m.quantity)}`)
    .join(', ');
  return (
    `<div class="ar-confirm" role="group"><p>${esc(t('arsenal.salvage.confirm', { item: arsenalItemName(item), list }))}</p>` +
    (item.grade || item.rarity ? moduleItemHtml(item) + `<p class="ar-note warn">${t('module.salvage-upgraded')}</p>` : '') +
    (item.soulbound ? `<p class="ar-note">${t('arsenal.salvage.bound')}</p>` : '') +
    (isLastCopy(s.items, item) ? `<p class="ar-note warn">${t('arsenal.salvage.last')}</p>` : '') +
    buttons(`data-ar-salvage-do="${esc(item.itemId)}"`, t('arsenal.salvage')) +
    '</div>'
  );
}

function moduleDetailHtml(s: ArsenalState, id: string, hulls: readonly string[]): string {
  const own = owns(s.items, id);
  const def = data.modules[id];
  const copy = buildModuleCopies(s.items).find((i) => i.defId === id);
  const tier = copy?.rarity ?? rarityOf(id);
  const effects = copy ? moduleItemEffects(copy) : effectsOf(id);
  return (
    `<div class="ar-dt r-${tier}"><div class="ar-dt-head"><span class="ar-dt-ic${own ? '' : ' miss'}" aria-hidden="true">${moduleCardArt(id)}</span>` +
    `<div><h3 id="ar-dt-title">${esc(moduleName(id))}</h3><div class="ar-dt-meta">${moduleRarity(tier)}${copy?.grade ? `<span class="ar-rw">★${copy.grade}</span>` : ''}` +
    (def ? `<span>${t('arsenal.slot', { slot: t(SLOT_KEY[def.slot] ?? def.slot) })}</span>` : '') +
    `<span>${t(own ? 'arsenal.owned' : 'arsenal.missing')}</span></div></div></div>` +
    statusHtml(s.notice) +
    moduleUpgradeResult(s.upgradeResult, s.items) +
    (s.view?.moduleUpgrades ? `<p class="ar-note">${t('module.no-refit')}</p><p class="ar-note">${t('module.blueprint-source', { first: Math.round((s.view.moduleBlueprintOdds?.first ?? 0) * 100), other: Math.round((s.view.moduleBlueprintOdds?.other ?? 0) * 100) })}</p>` : '') +
    (effects.length
      ? `<div class="ar-dt-eff">${effects.map((e) => `<span>${esc(e)}</span>`).join('')}</div>`
      : '') +
    (def?.description ? `<p class="ar-note">${esc(t(def.description))}</p>` : '') +
    confirmHtml(s) +
    (own ? fitsHtml(id, hulls) + copiesHtml(s, id) + (s.view && recipeOf(s.view, id) ? workshopWayHtml(s, s.view, recipeOf(s.view, id)!) : '') + (AUCTION_OPEN ? `<button class="btn-second" data-ar-auction>${t('arsenal.way.auction')}</button>` : '') : waysHtml(s, id) + fitsHtml(id, hulls)) +
    `<div class="ar-acts-row"><button type="button" class="btn-quiet" data-ar-codex="md:${esc(id)}">${t('arsenal.codex')}</button></div></div>`
  );
}

function hullDetailHtml(s: ArsenalState, id: string): string {
  const def = data.units[id];
  if (!def) return '';
  const st = def.stats;
  const stat = (key: string, value: string): string =>
    `<div class="ar-stat"><span>${t(key)}</span><b>${esc(value)}</b></div>`;
  const stats = [
    stat('codex.row.atk-def', `${nfmt(st.attack)} / ${nfmt(st.defense)}`),
    stat('codex.row.hull', nfmt(st.hp)),
    stat('codex.row.speed', nfmt(st.speed)),
    st.cargoCapacity ? stat('codex.row.cargo', nfmt(st.cargoCapacity)) : '',
    def.radarRange ? stat('codex.row.radar', nfmt(def.radarRange)) : '',
  ].join('');
  const rarity = collectionRarity('hull', id);
  return (
    `<div class="ar-dt" style="--rar:${rarity.color}">${catalogPortraitHtml('u', id, data, 'portrait')}<div><h3 id="ar-dt-title">${esc(unitTitle(id))}</h3>` +
    `<div class="ar-dt-meta"><span>${t('arsenal.flagship')}</span>${rarity.label}<span>${esc(flagshipStatus(s, id))}</span></div></div>` +
    `<div class="ar-stats">${stats}</div>` +
    `<div class="ar-acts-row"><button type="button" class="btn-quiet" data-ar-codex="u:${esc(id)}">${t('arsenal.codex')}</button></div></div>`
  );
}

/** The detail of the open module or ship: beside the list on PC, in the sheet on a phone. */
export function arsenalDetailHtml(s: ArsenalState): string {
  if (s.tab === 'skills') return '';
  if (s.tab === 'scientists') return scientistDetail(s.scientist, s.scientistShelf);
  if (s.tab === 'heroes') return arsenalHeroDetailHtml(s.hero ?? arsenalHeroIds()[0], s);
  if (s.tab === 'stock') return s.view && s.stock ? stockDetailHtml(s.view, s.stock) : '';
  const { hulls, modules } = catalogOf(s);
  if (s.tab === 'modules')
    return s.module && modules.includes(s.module) ? moduleDetailHtml(s, s.module, hulls) : '';
  return s.hull && flagshipIds.includes(s.hull) ? hullDetailHtml(s, s.hull) : '';
}

/** What the tab needs from the hub. */
export interface ArsenalHost {
  commander?(): ProfileAppearance | undefined;
  editMedals?(): void;
  /** The tab's container (`#hp-arsenal`) — painted and click-delegated here. */
  root(): HTMLElement;
  /** The phone sheet (`#arsenal-sheet`), a child of the hub outside its scrolling body. */
  sheet(): HTMLElement;
  /** The tab is too narrow for the detail beside the list. */
  narrow(): boolean;
  /** The last known collection for the CURRENT callsign, as stored (parsed here, so a
   *  corrupt blob degrades to the starter preview rather than throwing). */
  readCache(): unknown;
  /** Persist a freshly fetched collection for the current callsign. */
  writeCache(items: readonly ArsenalItem[]): void;
  /** A validated server inventory, never the cached starter preview. */
  confirmed?(items: readonly ArsenalItem[]): void;
  /** Open the codex card for a `<kind>:<defId>` key. */
  openCodex(key: string): void;
  /** HTTP base + session token, or null when there is no server, no accounts, or no session
   *  a prior join already stashed — the tab never prompts for a password just to LOOK. */
  authorizedBase(): Promise<MetaSession | null>;
  /** A sign-in exists for this build and server. */
  canSignIn(): boolean;
  signIn(): void;
  openAuction(): void;
  /** The auction wallet's last known balance (the home screen's number). */
  warrants?(): number;
  heroPresetKey?(): string;
  /** The auction's sell form for this copy. */
  sell(itemId: string): void;
  /** «Снабжение» on its season (rewards are claimed there). */
  openSeason(): void;
  /** «Магазин» on this module's offer. */
  openStore(offerId: string): void;
  /** After a confirmed craft or salvage (the wallet, the auction). */
  changed?(): Promise<void>;
  requestId?(): string;
}

const readStatus = (st: MetaEconomyStatus): ArsenalState['status'] => {
  if (st.kind === 'loading') return { text: t('arsenal.loading'), error: false };
  if (st.kind === 'unavailable') return { text: t('arsenal.unavailable'), error: true };
  return null;
};
const actionNotice = (st: MetaEconomyStatus, acting: boolean): ArsenalState['notice'] => {
  if (!acting) return null;
  if (st.kind === 'pending') return { text: t('arsenal.pending'), error: false };
  if (st.kind === 'done' && st.receipt?.moduleUpgrade?.success) return null;
  if (st.kind === 'done') return st.key ? { text: t(st.key), error: false } : null;
  if (st.kind === 'failed') return { text: t(st.key ?? 'arsenal.failed'), error: true };
  return null;
};

interface ArsenalController {
  refresh(): Promise<void>;
  items(): readonly ArsenalItem[];
  /** Another commander signed in or out: drop the collection, as at boot. */
  forget(): void;
  /** Re-lay the tab after its width changed (detail beside the list ⇄ sheet). */
  relayout(): void;
  /** The auction wallet may have changed: repaint the tab if the head's number is stale. */
  repaint(): void;
  /** The phone sheet is open (a layer of the Back ladder). */
  isOpen(): boolean;
  /** Close the sheet: Back, or the hub left the tab. */
  closeTop(): void;
  close(): void;
}

/** The workshop's commands that need no navigation: module select and upgrade, craft after
 *  its confirmation, the goal, salvage. Each re-checks the server's view before it goes. */
function workshopClick(
  d: DOMStringMap,
  view: MetaEconomyView,
  confirm: ArsenalConfirm | null,
  ask: (next: ArsenalConfirm) => void,
  act: (path: string, body: Record<string, unknown>, successKey?: string) => void,
): void {
    if (d.arSelect) return act('/meta-economy/module/select', { itemId: d.arSelect }, 'module.done');
    if (d.arUpgrade) {
      const quote = view.moduleUpgrades?.find((q) => q.itemId === d.arUpgrade && q.mode === d.arMode);
      if (quote && !quote.reason) ask({ kind: 'upgrade', quote: structuredClone(quote) });
      return;
    }
    if (d.arUpgradeDo !== undefined && confirm?.kind === 'upgrade') {
      const q = confirm.quote;
      return act('/meta-economy/module/upgrade', { itemId: q.itemId, mode: q.mode, grade: q.grade, rarity: q.rarity, ingredientIds: q.ingredientIds, allowSoulbound: q.binds });
    }
    if (d.arCraftDo) {
      const recipe = view.recipes.find((r) => r.id === d.arCraftDo);
      if (!recipe?.canCraft || confirm?.kind !== 'craft' || confirm.recipeId !== recipe.id) return;
      return act(
        '/meta-economy/craft',
        { recipeId: recipe.id, allowSoulbound: recipe.requiresSoulbound },
        'arsenal.craft.done',
      );
    }
    if (d.arGoal) {
      if (!view.recipes.some((r) => r.id === d.arGoal)) return;
      return act('/meta-economy/supply-goal', { recipeId: d.arGoal });
    }
    if (d.arSalvage) {
      if (!view.salvageableItemIds.includes(d.arSalvage)) return;
      return ask({ kind: 'salvage', itemId: d.arSalvage });
    }
    if (d.arSalvageDo) {
      const itemId = d.arSalvageDo;
      if (
        !view.salvageableItemIds.includes(itemId) ||
        confirm?.kind !== 'salvage' ||
        confirm.itemId !== itemId
      )
        return;
      return act('/meta-economy/salvage', { itemId }, 'arsenal.salvage.done');
    }
}

function paintArsenalPanels(host: ArsenalHost, s: ArsenalState, sheetOpen: boolean): void {
  const root = host.root();
  const sameCategory = root.querySelector?.<HTMLElement>('.ar-cat[aria-pressed="true"]')?.dataset.arCat === s.category;
  const listTop = sameCategory ? root.querySelector?.('.ar-list')?.scrollTop : 0;
  const detailTop = sameCategory ? root.querySelector?.('.ar-detail')?.scrollTop : 0;
  const sheetTop = host.sheet().querySelector?.('.ar-sheet-body')?.scrollTop ?? 0;
  root.innerHTML = arsenalHtml(s);
  const list = root.querySelector?.('.ar-list');
  if (list) list.scrollTop = listTop ?? 0;
  const fresh = root.querySelector?.('.ar-detail');
  if (fresh) fresh.scrollTop = detailTop ?? 0;
  const sheet = host.sheet();
  sheet.innerHTML = sheetOpen
    ? `<div class="ar-scrim" data-ar-close></div><div class="ar-sheet" role="dialog" aria-modal="true" aria-labelledby="ar-dt-title">` +
      `<div class="ar-sheet-top"><button type="button" class="btn-x" data-ar-close aria-label="${esc(t('arsenal.close'))}">✕</button></div>` +
      `<div class="ar-sheet-body">${arsenalDetailHtml(s)}</div></div>`
    : '';
  sheet.classList.toggle('open', sheetOpen);
  const sheetBody = sheet.querySelector?.('.ar-sheet-body');
  if (sheetBody) sheetBody.scrollTop = sheetTop;
}

/** The Heroes shelf includes both collections. Refresh them on navigation and on account updates. */
function accountCollections(host: ArsenalHost, paint: () => void) {
  const ownerKey = () => host.heroPresetKey?.() ?? 'vd.hero-skills.guest';
  const presetClient = createHeroPresetClient(ownerKey, () => host.authorizedBase(), paint);
  const scientists = createScientistClient(ownerKey, () => host.authorizedBase(), paint);
  function refreshCollections(category: ArsenalCategory, tab?: ArsenalTab): void {
    const heroes = category === 'all' || category === 'heroes';
    if (heroes) detach('арсенал: учёные', scientists.refresh());
    if (heroes || category === 'skills' || tab === 'heroes') detach('арсенал: навыки', presetClient.update());
  }
  return { presetClient, scientists, refreshCollections };
}

/** Wire the tab up: paints, the cache, the shared economy session and the sheet. Call once
 *  at boot — it attaches the click delegates. */
export function initArsenal(host: ArsenalHost): ArsenalController {
  let items: ArsenalItem[] = [];
  let tab: ArsenalTab = 'modules';
  const selected: Partial<Record<ArsenalTab, string>> = {};
  let category: ArsenalCategory = 'all';
  let query = '';
  let presetSlot: number | undefined;
  const { presetClient, scientists, refreshCollections } = accountCollections(host, paint);
  /** The player opened an item: the default (the goal, the first missing) no longer moves it. */
  let chosen = false;
  let confirm: ArsenalConfirm | null = null;
  let sheetOpen = false;
  let wide = !host.narrow();
  /** The card the sheet was opened from, to return focus to. */
  let returnTo: string | null = null;
  /** A write was sent from this tab and its outcome belongs on the detail. */
  let acting = false;
  /** The last accepted view, kept on screen (inert) while a read is under way. */
  let lastView: MetaEconomyView | null = null;
  /** The session changed: what was read for the previous one is not drawn until a new read. */
  let forgotten = false;

  const client = createMetaEconomyClient({
    authorizedBase: () => host.authorizedBase(),
    paint: () => paint(),
    accept: (view) => {
      forgotten = false;
      items = parseArsenalItems(view.items);
      host.writeCache(items);
      host.confirmed?.(items);
    },
    ...(host.changed ? { changed: () => host.changed!() } : {}),
    ...(host.requestId ? { requestId: () => host.requestId!() } : {}),
  });

  function state(): ArsenalState {
    const st = client.status();
    const live = forgotten ? null : client.view();
    if (live) lastView = live;
    else if (!client.busy()) lastView = null;
    const view = live ?? lastView;
    const guest = st.kind === 'guest';
    // A guest is promised the starter kit: the cache belongs to a session that is gone.
    const shown = guest || !items.length ? starterPreview() : items;
    const shownView = guest ? null : view;
    const { modules } = catalogOf({ items: shown, view: shownView });
    if (!chosen || !selected.modules || !modules.includes(selected.modules))
      selected.modules = defaultModule(modules, shown, goalRecipe(view)?.defId ?? null);
    if (!selected.hulls || !flagshipIds.includes(selected.hulls)) selected.hulls = flagshipIds[0];
    // Rule 3 of `decisions/arsenalShelf.ts`: the detail follows the section.
    const scientistShelf = scientists.state();
    const visible = shownEntries({ items: shown, view: shownView, category, query, scientistShelf });
    const keep = keepOpen(visible.find((e) => detailTab(e.kind) === tab && e.id === selected[tab]), visible);
    if (keep) {
      tab = detailTab(keep.kind);
      selected[tab] = keep.id;
    } else if (tab === 'stock' || tab === 'scientists' || tab === 'skills') {
      delete selected[tab];
      sheetOpen = false;
    }
    return {
      items: shown,
      view: shownView,
      guest,
      canSignIn: host.canSignIn(),
      busy: client.busy(),
      tab,
      module: selected.modules,
      hull: selected.hulls,
      category,
      query,
      hero: selected.heroes,
      commander: host.commander?.(),
      scientist: selected.scientists,
      scientistShelf,
      stock: selected.stock,
      ...presetClient.state(),
      ...(presetSlot === undefined ? {} : { presetSlot }),
      confirm,
      status: readStatus(st),
      notice: actionNotice(st, acting),
      upgradeResult: acting && st.kind === 'done' ? st.receipt?.moduleUpgrade : undefined,
      wide,
      warrants: host.warrants?.() ?? 0,
    };
  }

  let shownWarrants = 0;
  let shownCommander: ProfileAppearance | undefined;

  function paint(): void {
    const s = state();
    shownWarrants = s.warrants ?? 0;
    shownCommander = s.commander;
    paintArsenalPanels(host, s, sheetOpen);
    skillDialog.refresh(s);
    if (s.upgradeResult?.success) detailBox()?.querySelector?.('.mi-reward')?.scrollIntoView?.({ block: 'start' });
  }

  /** The detail box the open item lives in now. */
  const detailBox = (): Element | null | undefined =>
    sheetOpen
      ? host.sheet().querySelector?.('.ar-sheet-body')
      : host.root().querySelector?.('.ar-detail');

  const skillDialog = createSkillDialog({
    state: presetClient.state,
    focusRoot: () => sheetOpen ? host.sheet() : host.root(),
    equip: equipSkill,
    changeSlot(index) {
      presetSlot = index;
      paint();
      detailBox()?.querySelector<HTMLElement>('.ar-skill-picker button')?.focus();
    },
  });

  function open(kind: ArsenalTab, id: string, from?: string): void {
    // A module opened from a material's chip may lie outside the section: show it. Checked
    // before the selection moves, or the section rule would move it back to its first item.
    if (!shownEntries(state()).some((e) => detailTab(e.kind) === kind && e.id === id)) {
      category = 'all';
      query = '';
    }
    tab = kind;
    presetSlot = undefined;
    selected[kind] = id;
    if (kind === 'heroes') detach('арсенал: навыки', presetClient.update());
    if (kind === 'modules' || kind === 'hulls') chosen = true;
    confirm = null;
    acting = false;
    if (!wide && !sheetOpen) {
      sheetOpen = true;
      returnTo = from ?? null;
    }
    paint();
    const box = detailBox();
    if (box) box.scrollTop = 0;
    if (sheetOpen)
      host.sheet().querySelector?.<HTMLElement>('.btn-x')?.focus({ preventScroll: true });
  }

  function equipSkill(pick: string): void {
    const hero = selected.heroes;
    if (!hero || presetSlot === undefined) return;
    const slots = replaceArsenalSkill(hero, presetClient.state().presets, presetSlot, pick || null);
    if (!slots) return;
    presetSlot = undefined;
    detach('арсенал: сохранить навыки', presetClient.update({ hero, slots }));
  }

  function close(): void {
    skillDialog.close();
    if (!sheetOpen) return;
    sheetOpen = false;
    presetSlot = undefined;
    confirm = null;
    acting = false;
    paint();
    if (returnTo)
      host.root().querySelector?.<HTMLElement>(returnTo)?.focus({ preventScroll: true });
    returnTo = null;
  }

  function ask(next: ArsenalConfirm): void {
    confirm = next;
    acting = false;
    paint();
    detailBox()?.querySelector?.('.ar-confirm')?.scrollIntoView?.({ block: 'nearest' });
  }

  function act(path: string, body: Record<string, unknown>, successKey?: string): void {
    confirm = null;
    acting = true;
    detach('арсенал: мастерская', client.mutate(path, body, successKey));
  }

  function onClick(ev: Event): void {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('button, [data-ar-close]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const d = el.dataset;
    if (d.arMedals !== undefined) return host.editMedals?.();
    if (d.arSkillInfo) return skillDialog.show(el);
    if (d.arClose !== undefined) return close();
    if (d.arCat) {
      category = parseCategory(d.arCat);
      sheetOpen = false;
      presetSlot = undefined;
      refreshCollections(category);
      confirm = null;
      acting = false;
      return paint();
    }
    if (d.arPresetRetry !== undefined) { detach('арсенал: навыки', presetClient.update()); return; }
    if (d.arStar) {
      presetSlot = undefined;
      detach('арсенал: звезда героя', presetClient.update({ hero: d.arStar, from: Number(d.from) }));
      return;
    }
    if (d.arSkillSlot !== undefined && d.arForHero) {
      selected.heroes = d.arForHero;
      const index = Number(d.arSkillSlot);
      presetSlot = presetSlot === index ? undefined : index;
      return paint();
    }
    if (d.arSkillPick !== undefined) return equipSkill(d.arSkillPick);
    if (d.arScientist) return open('scientists', d.arScientist, byAttr('data-ar-scientist', d.arScientist));
    if (d.arHero) return open('heroes', d.arHero, byAttr('data-ar-hero', d.arHero));
    if (d.arStock) return open('stock', d.arStock, byAttr('data-ar-stock', d.arStock));
    if (d.arModule) return open('modules', d.arModule, byAttr('data-ar-module', d.arModule));
    if (d.arHull) return open('hulls', d.arHull, byAttr('data-ar-hull', d.arHull));
    if (d.arPick !== undefined) {
      const s = state();
      const pick = defaultModule(catalogOf(s).modules, s.items, null);
      if (pick) open('modules', pick, '[data-ar-pick]');
      return;
    }
    if (d.arCodex) return host.openCodex(d.arCodex);
    if (d.arSignIn !== undefined) return host.signIn();
    if (d.arAuction !== undefined) return host.openAuction();
    if (d.arStore) return host.openStore(d.arStore);
    if (d.arSeason !== undefined) return host.openSeason();
    if (d.arRefresh !== undefined) {
      detach('арсенал: обновление', refresh());
      return;
    }
    if (d.arCancel !== undefined) {
      confirm = null;
      return paint();
    }
    const view = client.view();
    if (client.busy() || !view) return;
    if (d.arSell) {
      const item = items.find((i) => i.itemId === d.arSell);
      if (!item || !canSell(item)) return;
      close();
      return host.sell(item.itemId);
    }
    if (d.arCraft) {
      const recipe = view.recipes.find((r) => r.id === d.arCraft);
      if (!recipe?.canCraft) return;
      // The confirmation is drawn in the detail. On a phone that is the sheet, still closed
      // when the goal card asks, even if the goal's module is already the selected one.
      if (tab !== 'modules' || selected.modules !== recipe.defId || (!wide && !sheetOpen))
        open('modules', recipe.defId, byAttr('data-ar-craft', recipe.id));
      return ask({ kind: 'craft', recipeId: recipe.id });
    }
    workshopClick(d, view, confirm, ask, act);
  }

  // Escape and Android Back close the sheet through the hub's layer ladder (`BACK_LAYERS`
  // in main.ts): a codex card opened from the sheet lies above it and closes first.
  host.root().addEventListener('click', onClick);
  host.sheet().addEventListener('click', onClick);
  // The search line narrows the section as the player types; the repaint keeps the caret.
  host.root().addEventListener('input', (ev: Event) => {
    const input = ev.target as HTMLInputElement;
    if (input.dataset?.arSearch === undefined) return;
    query = input.value;
    paint();
    const fresh = host.root().querySelector?.<HTMLInputElement>('[data-ar-search]');
    fresh?.focus({ preventScroll: true });
    fresh?.setSelectionRange?.(query.length, query.length);
  });

  /** Cache-first paint, then the server's view. A failed read keeps the cache. */
  async function refresh(): Promise<void> {
    refreshCollections(category, tab);
    items = parseArsenalItems(host.readCache());
    acting = false;
    paint();
    await client.refresh();
  }

  return {
    refresh,
    items: () => (client.status().kind === 'guest' ? [] : items),
    forget: () => {
      skillDialog.close();
      presetClient.forget();
      scientists.forget();
      presetSlot = undefined;
      items = [];
      lastView = null;
      forgotten = true;
    },
    relayout: () => {
      const next = !host.narrow();
      if (next === wide) return;
      wide = next;
      if (wide) sheetOpen = false;
      paint();
    },
    repaint: () => {
      if ((host.warrants?.() ?? 0) !== shownWarrants || host.commander?.() !== shownCommander) paint();
    },
    isOpen: () => sheetOpen || skillDialog.isOpen(),
    closeTop: () => skillDialog.isOpen() ? skillDialog.close() : close(),
    close,
  };
}
