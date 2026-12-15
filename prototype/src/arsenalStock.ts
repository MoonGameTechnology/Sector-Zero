/**
 * «Арсенал» по образцу аукциона (макет владельца 2026-11-25): ряд разделов внизу, плитки
 * карточек, материалов и героев и подробности карточки или материала. Что в каком разделе —
 * `decisions/arsenalShelf.ts`; модули и корабли рисует `arsenalScreen.ts`.
 *
 * Карточки ускорения и ресурсов (TEC-5) переехали сюда из «Снабжения»: это часть коллекции
 * аккаунта. На ускорении — двойная стрелка и срок, на универсальной карте — ящик.
 */
import { paradePortrait } from './profileStudio';
import type { ProfileAppearance } from '../../packages/protocol/src/playerProfile';
import { currencyHtml } from './currencyIcons';
import type {
  MetaEconomyView,
  MetaMaterialView,
} from '../../packages/protocol/src/metaEconomyView';
import { heroPortraitHtml } from '../../packages/client/src/heroPortraits';
import { t, tData } from '../../localization/runtime';
import { ARSENAL_CATEGORIES, type ArsenalCategory } from '../../decisions/arsenalShelf';
import { glyph, materialIcon } from './marketParts';
import { data } from './gameData';
import { AUCTION_OPEN } from './auctionGate';
import { esc, nfmt } from './format';
import { cardAmount, cardRarity } from './inventoryCard';
import { cardFace, cardTime, shelfDockHtml } from './shelfKit';
import { heroSkillLayout } from '../../packages/shared-core/src/util/heroSkillPreset';
import { cardProgress, collectionRarity, rarityForReader } from './arsenalRarity';

const svg = (body: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const CAT_ICON: Record<ArsenalCategory, string> = {
  skills: svg('<path d="m14 2-9 12h6l-1 8 9-13h-6z"/>'),
  all: glyph('all'),
  cards: glyph('card'),
  weapon: glyph('weapon'),
  defense: glyph('defense'),
  utility: glyph('utility'),
  hulls: glyph('hull'),
  heroes: svg(
    '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c.8-4 3.8-6.2 7.5-6.2s6.7 2.2 7.5 6.2"/>',
  ),
  materials: glyph('material'),
};
const CAT_KEY: Record<ArsenalCategory, string> = {
  skills: 'arsenal.tab.skills',
  all: 'arsenal.cat.all',
  cards: 'arsenal.cat.cards',
  weapon: 'arsenal.group.weapon',
  defense: 'arsenal.group.defense',
  utility: 'arsenal.group.utility',
  hulls: 'arsenal.tab.hulls',
  heroes: 'arsenal.tab.heroes',
  materials: 'arsenal.materials',
};

/** Ряд разделов. `counts` — подпись под названием («2 из 4»), где она есть. */
export function arsenalDockHtml(
  category: ArsenalCategory,
  counts: Partial<Record<ArsenalCategory, string>>,
): string {
  return shelfDockHtml(
    ARSENAL_CATEGORIES.map((c) => ({
      attr: `data-ar-cat="${c}"`,
      icon: CAT_ICON[c],
      label: t(CAT_KEY[c]),
      count: counts[c],
      pressed: c === category,
    })),
    t('arsenal.tabs'),
  );
}

const have = (m: MetaMaterialView): number => m.tradable + m.soulbound;

/** Плитка карточки или материала: число в углу — сколько у игрока, пунктир — ни одной. */
export function stockTileHtml(m: MetaMaterialView, selected: boolean, wide: boolean): string {
  const n = have(m);
  const sub = m.card
    ? n > 0
      ? t(m.card.kind === 'speedup' ? 'arsenal.card.speedup.short' : m.card.resource ? 'arsenal.card.resources' : 'arsenal.card.resources.short')
      : t('arsenal.stock.zero')
    : '';
  return (
    `<button type="button" class="ar-tile ar-sc${m.card ? ' card' : ' ar-material'}${n > 0 ? '' : ' miss'}" data-ar-stock="${esc(m.id)}" ${wide ? `aria-pressed="${selected}"` : 'aria-haspopup="dialog"'}>` +
    `<span class="ar-art">${materialIcon(m)}${n > 0 ? `<b class="ar-n">${nfmt(n)}</b>` : ''}</span>` +
    `<span class="ar-nm">${esc(t(m.card?.kind === 'resources' && !m.card.resource ? 'shop.wheel.universal' : m.nameKey))}</span>` +
    (sub ? `<span class="ar-sub">${esc(sub)}</span>` : '') + '</button>'
  );
}

/** До загрузки коллекции звёзды неизвестны. Ноль означает закрытого героя. */
export function heroTileHtml(key: string, selected: boolean, wide: boolean, stars?: number, commander?: ProfileAppearance): string {
  const def = data.heroes[key];
  const rarity = collectionRarity('hero', key);
  const progress = stars === undefined ? '' : cardProgress(stars, heroSkillLayout(key, data).slots);
  return (
    `<button type="button" class="ar-tile ar-hero" data-ar-hero="${esc(key)}" style="--rar:${rarity.color}" ${wide ? `aria-pressed="${selected}"` : 'aria-haspopup="dialog"'}>` +
    `<span class="ar-art">${key === 'commander' && commander ? paradePortrait(commander) : heroPortraitHtml(key)}</span><span class="ar-nm">${esc(tData(def?.name ?? key))}</span>${rarity.label}${progress}</button>`
  );
}

/** Герои арсенала: все, кроме боссов. */
export const arsenalHeroIds = (): string[] =>
  Object.entries(data.heroes)
    .filter(([, hero]) => !hero.boss)
    .map(([key]) => key);

/** Подробности карточки или материала: что даёт, сколько и какие, во что идёт, продать. */
export function stockDetailHtml(view: MetaEconomyView, id: string): string {
  const m = view.materials.find((x) => x.id === id);
  if (!m || have(m) <= 0) return '';
  const row = (label: string, value: string): string =>
    `<div class="ar-stat"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const card = m.card;
  const head = card
    ? `<span class="ar-dt-card">${cardFace(card, true)}</span>`
    : `<span class="ar-material-portrait" aria-hidden="true">${materialIcon(m)}</span>`;
  const kind = card
    ? t(card.kind === 'speedup' ? 'arsenal.card.speedup' : 'arsenal.card.resources')
    : t('arsenal.material');
  const previews = card?.kind === 'resources' && !card.resource
    ? Object.keys(data.timeValue.referenceHour).map(resource =>
      `<div>${cardFace({ ...card, resource })}<small>${esc(t('hud.resource.' + resource))}</small></div>`).join('')
    : '';
  const effect = card?.resource
    ? row(t('hud.resource.' + card.resource), cardAmount(card))
    : card
    ? `<div class="ar-dt-eff"><span>${esc(card.units !== undefined ? t('arsenal.card.resources.short') : t(card.kind === 'speedup' ? 'arsenal.card.speedup.effect' : 'arsenal.card.resources.effect', { time: cardTime(card.hours) }))}</span></div>` +
      `<p class="ar-note">${currencyHtml(t(card.kind === 'speedup' ? 'arsenal.card.speedup.use' : 'arsenal.card.resources.use'))}</p>`
    : '';
  const uses = card
    ? []
    : view.recipes.filter((r) => r.ingredients.some((i) => i.materialId === m.id));
  const usesHtml = uses.length
    ? `<div class="ar-sec"><h4>${t('arsenal.stock.recipes')}</h4><div class="ar-mchips">${uses
        .map(
          (r) =>
            `<button type="button" class="ar-mchip" data-ar-module="${esc(r.defId)}">${esc(tData(data.modules[r.defId]?.name ?? r.defId))}</button>`,
        )
        .join('')}</div></div>`
    : '';
  return (
    `<div class="ar-dt"><div class="ar-dt-head">${head}<div><h3 id="ar-dt-title">${esc(t(m.card?.kind === 'resources' && !m.card.resource ? 'shop.wheel.universal' : m.nameKey))}</h3>` +
    `<div class="ar-dt-meta"><span>${esc(kind)}</span>${card ? rarityForReader(t('rarity.' + cardRarity(card.hours))) : ''}</div></div></div>${effect}` +
    (previews ? `<div class="ar-card-options">${previews}</div>` : '') +
    `<div class="ar-sec"><h4>${t('arsenal.stock.have', { n: nfmt(have(m)) })}</h4><div class="ar-stats">` +
    row(t('supply.tradable'), nfmt(m.tradable)) +
    row(t('supply.personal'), nfmt(m.soulbound)) +
    `</div></div>${usesHtml}` +
    (AUCTION_OPEN && m.tradable > 0
      ? `<div class="ar-acts-row"><button type="button" class="btn-second" data-ar-auction>${t('arsenal.stock.auction')}</button></div>`
      : '') +
    '</div>'
  );
}
