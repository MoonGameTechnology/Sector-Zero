import { arsenalSkillIds, arsenalSkillName, ownedSkillCount, skillTile } from './arsenalSkills';
import { scientistProgress } from './scientistStock';
import { scientistTile } from './arsenalScientists';
import { collectionBadge, collectionMeter } from './collectionDisplay';
import { collectionRarity, rarityForReader } from './arsenalRarity';
/**
 * The arsenal's grid (macket of 2026-11-25, laid out like the auction): the module and ship
 * tiles, what each section shows and the counts under the dock. Cards, materials and heroes
 * draw in `arsenalStock.ts`; the screen and its wiring are `arsenalScreen.ts`.
 */
import { buildModuleCopies } from '../../packages/shared-core/src/index';
import type { MetaEconomyView, MetaRecipeView } from '../../packages/protocol/src/metaEconomyView';
import { t, tData } from '../../localization/runtime';
import {
  arsenalCatalog,
  copiesOf,
  dropOdds,
  FLAGSHIP_HULL,
  owns,
  percent,
  recipeProgress,
  seasonWays,
  type StarterEntry,
} from '../../decisions/arsenalView';
import {
  shelfEntries,
  type ArsenalCategory,
  type ShelfEntry,
  type ShelfKind,
} from '../../decisions/arsenalShelf';
import starterArsenal from '../../data/starterArsenal.json';
import { data } from './gameData';
import { esc, nfmt } from './format';
import { AUCTION_OPEN } from './auctionGate';
import { unitTitle } from './dossiers';
import { moduleCardArt } from './moduleIcons';
import { catalogPortraitHtml } from './shipArt';
import { arsenalHeroIds, heroTileHtml, stockTileHtml } from './arsenalStock';
import type { ArsenalState, ArsenalTab } from './arsenalScreen';

const RARITY_KEY: Record<string, string> = {
  simple: 'rarity.simple',
  unique: 'rarity.unique',
  mythic: 'rarity.mythic',
  legendary: 'rarity.legendary',
};

export const moduleName = (id: string): string => tData(data.modules[id]?.name ?? id);
export const rarityOf = (id: string): string => data.modules[id]?.rarity ?? 'simple';
export const moduleRarity = (tier: string): string => rarityForReader(t(RARITY_KEY[tier] ?? 'rarity.simple'));

export const recipeOf = (view: MetaEconomyView | null, defId: string): MetaRecipeView | undefined =>
  view?.recipes.find((r) => r.defId === defId);
export const goalRecipe = (view: MetaEconomyView | null): MetaRecipeView | undefined =>
  view?.supplyGoal ? view.recipes.find((r) => r.id === view.supplyGoal) : undefined;
export const bar = (pct: number, ok = false): string =>
  `<span class="ar-bar${ok ? ' ok' : ''}"><i style="width:${pct}%"></i></span>`;

/** The starter kit every account receives (`data/starterArsenal.json`). */
export const STARTER: readonly StarterEntry[] = (
  starterArsenal as Array<{ kind: string; defId: string }>
).filter((s): s is StarterEntry => s.kind === 'hull' || s.kind === 'module');

/** The catalog of this paint: the starter kit, the collection and what a reward can bring. */
export const catalogOf = (s: Pick<ArsenalState, 'items' | 'view'>) =>
  arsenalCatalog({ starter: STARTER, items: s.items, obtainable: s.view?.drops?.pool, data });

export function moduleGetHtml(s: ArsenalState, id: string): string {
  const line = (text: string, cls = ''): string => `<span class="ar-get${cls}">${esc(text)}</span>`;
  if (s.guest) return line(t('arsenal.get.guest'));
  if (!s.view) return '';
  const recipe = recipeOf(s.view, id);
  if (recipe) {
    const p = recipeProgress(recipe);
    if (p.ready) return line(t('arsenal.get.ready'), ' ready');
    return `<span class="ar-get">${bar(percent(p.got, p.need))}${esc(t('arsenal.get.materials', { got: nfmt(p.got), need: nfmt(p.need) }))}</span>`;
  }
  if (s.view.drops && dropOdds(s.view.drops, id).share !== null) return line(t('arsenal.get.drop'));
  if (seasonWays(s.view.seasons, id).length > 0) return line(t('arsenal.get.season'));
  return AUCTION_OPEN ? line(t('arsenal.way.auction')) : '';
}

/** A module's tile: the copies in the corner, ★ of the best copy, the goal tag; a missing one
 *  is dashed and says how to get it. Copies of one module are one tile (the shipyard asks
 *  «is there any»). */
export function moduleCard(s: ArsenalState, id: string): string {
  const own = owns(s.items, id);
  const copy = buildModuleCopies(s.items).find((i) => i.defId === id);
  const tier = copy?.rarity ?? rarityOf(id);
  const goal = !own && goalRecipe(s.view)?.defId === id;
  const selected = s.wide && s.tab === 'modules' && s.module === id;
  return (
    `<button type="button" class="ar-tile ar-mc r-${tier}${own ? '' : ' miss'}${goal ? ' goal' : ''}" data-ar-module="${esc(id)}" aria-pressed="${selected}">` +
    `<span class="ar-art">${moduleCardArt(id)}` +
    (own ? `<b class="ar-n">${copiesOf(s.items, id).length}</b>` : '') +
    (copy?.grade ? `<span class="ar-stars">★${copy.grade}</span>` : '') +
    (goal ? `<span class="ar-tag goal">${t('arsenal.tag.goal')}</span>` : '') +
    `</span><span class="ar-nm">${esc(moduleName(id))}</span>` +
    moduleRarity(tier) + (own ? '' : moduleGetHtml(s, id)) +
    '</button>'
  );
}

/** The command hull comes with the hero. The alternative flagships are permanent collections. */
export const flagshipIds = [FLAGSHIP_HULL, ...Object.keys(data.units).filter(
  id => id !== FLAGSHIP_HULL && data.units[id]!.traits.includes('flagship'),
)];

function hasFlagship(s: ArsenalState, id: string): boolean {
  const threshold = data.units[id]?.flagshipShards;
  return id === FLAGSHIP_HULL || owns(s.items, id) ||
    (threshold !== undefined && (s.view?.hullShards?.[id] ?? 0) >= threshold);
}

export function flagshipStatus(s: ArsenalState, id: string): string {
  if (hasFlagship(s, id)) return t('arsenal.owned');
  const cap = data.units[id]?.flagshipShards;
  if (!cap) return t('arsenal.missing');
  return s.view?.hullShards
    ? t('sector-zero.forge.shards', { n: s.view.hullShards[id] ?? 0, cap })
    : t('collection.shards', { n: cap });
}

export function hullCard(s: ArsenalState, id: string): string {
  const own = hasFlagship(s, id);
  const rarity = collectionRarity('hull', id);
  const cost = data.units[id]?.flagshipShards ?? 0;
  const have = s.view?.hullShards?.[id] ?? 0;
  const meter = own || (cost && s.view?.hullShards)
    ? collectionMeter({ unlocked: own, have, cost: own ? 0 : cost })
    : `<span class="ar-sc-status">${esc(flagshipStatus(s, id))}</span>`;
  const selected = s.wide && s.tab === 'hulls' && s.hull === id;
  const art = catalogPortraitHtml('u', id, data, 'portrait') || '<span class="ar-noart"></span>';
  return (
    `<button type="button" class="ar-tile ar-hc" data-ar-hull="${esc(id)}" data-access="${own ? 'owned' : 'locked'}" style="--rar:${rarity.color}" aria-pressed="${selected}">` +
    `<span class="ar-art">${art}${collectionBadge(own)}</span><span class="ar-nm">${esc(unitTitle(id))}</span>` +
    `${rarity.label}${meter}</button>`
  );
}

/** Everything the grid can show, with the kind that decides its section. */
export function shelfOf(
  s: Pick<ArsenalState, 'view' | 'scientistShelf'>,
  modules: readonly string[],
): ShelfEntry[] {
  const slot = (id: string): ShelfKind => {
    const k = data.modules[id]?.slot;
    return k === 'weapon' || k === 'defense' ? k : 'utility';
  };
  const stock = s.scientistShelf;
  const unlocked = (id: string) => Number(typeof stock === 'object' && !!scientistProgress(stock, id)?.unlocked);
  return [
    ...(s.view?.materials ?? []).filter((m) => m.tradable + m.soulbound > 0).map((m) => ({
      kind: (m.card ? 'card' : 'material') as ShelfKind,
      id: m.id,
      name: t(m.nameKey),
    })),
    ...arsenalSkillIds.map(id => ({ kind: 'skill' as const, id, name: arsenalSkillName(id) })),
    ...modules.map((id) => ({ kind: slot(id), id, name: moduleName(id) })),
    ...flagshipIds.map((id) => ({ kind: 'hull' as const, id, name: unitTitle(id) })),
    ...Object.entries(data.scientists).sort(([a], [b]) => unlocked(b) - unlocked(a)).map(([id, def]) => ({ kind: 'scientist' as const, id, name: tData(def.name) })),
    ...arsenalHeroIds().map((id) => ({
      kind: 'hero' as const,
      id,
      name: tData(data.heroes[id]?.name ?? id),
    })),
  ];
}

/** The detail a shelf kind opens. */
export const detailTab = (kind: ShelfKind): ArsenalTab =>
  kind === 'card' || kind === 'material'
    ? 'stock'
    : kind === 'hull'
      ? 'hulls'
      : kind === 'hero'
        ? 'heroes'
        : kind === 'skill' ? 'skills' : kind === 'scientist' ? 'scientists' : 'modules';

/** What the grid shows now (the section under the search line). */
export function shownEntries(
  s: Pick<ArsenalState, 'items' | 'view' | 'category' | 'query' | 'scientistShelf'>,
): ShelfEntry[] {
  const { modules } = catalogOf(s);
  return shelfEntries(shelfOf(s, modules), s.category ?? 'all', s.query ?? '');
}

export function tileOf(s: ArsenalState, e: ShelfEntry): string {
  if (e.kind === 'skill') return skillTile(e.id, s.heroProgress);
  if (e.kind === 'scientist') return scientistTile(e.id, s.tab === 'scientists' && s.scientist === e.id, s.wide, s.scientistShelf);
  if (e.kind === 'hull') return hullCard(s, e.id);
  if (e.kind === 'hero') return heroTileHtml(e.id, s.tab === 'heroes' && s.hero === e.id, s.wide, s.heroProgress?.[e.id]?.stars, s.commander);
  if (e.kind === 'card' || e.kind === 'material') {
    const m = s.view?.materials.find((x) => x.id === e.id);
    return m ? stockTileHtml(m, s.tab === 'stock' && s.stock === e.id, s.wide) : '';
  }
  return moduleCard(s, e.id);
}

/** Counts under the dock's section names: what the account owns of each section. */
export function dockCounts(s: ArsenalState): Partial<Record<ArsenalCategory, string>> {
  const { modules } = catalogOf(s);
  const of = (ids: readonly string[]): string =>
    t('arsenal.count', { n: ids.filter((id) => owns(s.items, id)).length, m: ids.length });
  const slot = (k: string) =>
    modules.filter(
      (id) =>
        data.modules[id]?.slot === k ||
        (k === 'utility' && !['weapon', 'defense'].includes(data.modules[id]?.slot ?? '')),
    );
  const cards = s.view?.materials.filter((m) => m.card);
  const skills = ownedSkillCount(s.heroProgress);
  return {
    ...(skills === undefined ? {} : { skills: t('arsenal.count', { n: skills, m: arsenalSkillIds.length }) }),
    weapon: of(slot('weapon')),
    defense: of(slot('defense')),
    utility: of(slot('utility')),
    hulls: t('arsenal.count', { n: flagshipIds.filter(id => hasFlagship(s, id)).length, m: flagshipIds.length }),
    ...(cards ? { cards: nfmt(cards.reduce((n, m) => n + m.tradable + m.soulbound, 0)) } : {}),
  };
}
