import type { ProfileAppearance } from '../../packages/protocol/src/playerProfile';
import { wornMedals } from '../../decisions/playerProfile';
import { paradePortrait } from './profileStudio';
import { activeCardRank, cardDescription, cardRankLabel } from './heroCardLabels';
import { isHeroCardId } from '../../packages/shared-core/src/util/heroCardSkills';
import { HERO_COPY_SHARDS, mergeHeroCopies } from '../../packages/protocol/src/commanderCollection';
import { t, tData } from '../../localization/runtime';
import { heroPortraitHtml } from '../../packages/client/src/heroPortraits';
import { data } from './gameData';
import { heroSkillLayout, nextHeroStarCost, type HeroSkillPresets } from '../../packages/shared-core/src/util/heroSkillPreset';
import { collectionArt } from './collectionArt';
import { cardProgress, collectionRarity } from './arsenalRarity';
import { esc } from './format';

interface PresetView {
  commander?: ProfileAppearance;
  presets?: HeroSkillPresets;
  heroProgress?: import('../../packages/shared-core/src/util/heroSkillPreset').GalacticHeroProgress;
  presetSlot?: number;
  presetBusy?: boolean;
  presetFailed?: boolean;
}

export function presetSlots(id: string, layout: ReturnType<typeof heroSkillLayout>, presets: HeroSkillPresets) {
  const chosen = presets[id] ?? layout.basePool;
  return Array.from({ length: layout.removable }, (_, i) => chosen[i] ?? null);
}

export function replaceArsenalSkill(hero: string, presets: HeroSkillPresets, slot: number, pick: string | null) {
  const layout = heroSkillLayout(hero, data);
  const slots = presetSlots(hero, layout, presets);
  if (slot < 0 || slot >= slots.length || (pick && !layout.pool.includes(pick))) return undefined;
  const previous = pick ? slots.indexOf(pick) : -1;
  if (previous >= 0) slots[previous] = slots[slot] ?? null;
  slots[slot] = pick;
  return slots;
}

function skillAttrs(key: string) {
  return `data-ar-skill-info="${esc(key)}" aria-haspopup="dialog" style="--rar:${collectionRarity('skill', key).color}"`;
}

function skillLabel(key: string, progress?: NonNullable<PresetView['heroProgress']>[string]): string {
  const passive = data.heroPassives[key];
  const def = passive ?? data.heroAbilities[key]!;
  if (key === 'pursuit') return collectionArt('skill', key) + `<b class="r-legendary">${esc(tData(def.name))} · ${progress?.pursuitRank ?? 1}</b><small>${esc(t('rarity.legendary'))}</small>`;
  const rank = activeCardRank(key, progress?.skillRanks);
  if (rank && isHeroCardId(key)) return collectionArt('skill', key) + `<b>${esc(tData(def.name))} · ${cardRankLabel(rank)}</b>`;
  return collectionArt('skill', key) + '<b>' + esc(tData(def.name)) + '</b>';
}

/** Подробности героя арсенала. Каталог не выдаёт героя аккаунту: в Galactic War состав
 *  определяется партией. Плитки героев рисует `arsenalStock.ts`. */
export function arsenalHeroDetailHtml(id: string | undefined, view: PresetView = {}): string {
  const hero = id && data.heroes[id];
  if (!id || !hero || hero.boss) return '';
  const layout = heroSkillLayout(id, data);
  const slots = presetSlots(id, layout, view.presets ?? {});
  const locked = layout.innate;
  const progress = view.heroProgress?.[id];
  const fixedTile = locked
    ? `<button type="button" class="ar-hero-skill ar-fixed-skill" ${skillAttrs(locked)}>${skillLabel(locked, progress)}<small>${t('arsenal.heroes.skills')}</small></button>`
    : '';
  const disabled = view.presetBusy || view.presetFailed ? ' disabled' : '';
  const open = progress ? Math.min(layout.slots, progress.stars) - Number(!!locked) : layout.removable;
  const cost = progress ? nextHeroStarCost(progress.stars, layout.slots) : undefined;
  const collection = progress?.copies && progress.shards !== undefined
    ? { stars: progress.stars, copies: progress.copies, shards: progress.shards } : undefined;
  const commander = id === 'commander' ? view.commander : undefined;
  const medalCount = commander ? wornMedals(commander).length : 0;
  const rating = progress ? cardProgress(progress.stars, layout.slots) : '';
  const starPanel = collection ? `<div class="ar-hero-match">${commander ? '' : rating}<div>${t('collection.shards', { n: collection.shards })} / ${HERO_COPY_SHARDS}</div>
    <p>${t('collection.copies', { n: collection.copies[1] ?? 0 })}</p>${collection.stars > 0 && collection.stars < layout.slots
      ? `<button class="btn-second" data-ar-star="${esc(id)}" data-from="${collection.stars}"${disabled || !mergeHeroCopies(collection, collection.stars, layout.slots) ? ' disabled' : ''}>${t('collection.merge', { n: collection.stars + 1 })}</button>` : ''}</div>` : progress ? `<div class="ar-hero-match"><b>★ ${progress.stars} / ${layout.slots}</b> · ${t('hero.star.tokens', { n: progress.tokens ?? 0 })}${cost === undefined ? '' : ` <button class="btn-second" data-ar-star="${esc(id)}" data-from="${progress.stars}"${disabled || (progress.tokens ?? 0) < cost ? ' disabled' : ''}>${t('hero.star.raise', { n: cost })}</button>`}</div>` : '';
  const tiles = slots.map((key, index) => index >= open
    ? `<div class="ar-hero-skill ar-locked"><span aria-hidden="true">🔒</span><small>${t('hero.slot.required-stars', { n: index + Number(!!locked) + 1 })}</small></div>`
    :
    `<button type="button" data-ar-for-hero="${esc(id)}" data-ar-skill-slot="${index}" ${key ? skillAttrs(key) : ''} aria-expanded="${view.presetSlot === index}"${key ? '' : disabled}>` +
    (key ? skillLabel(key, progress) : `<span aria-hidden="true">＋</span><b>${t('hero.slot.empty')}</b>`) + '</button>').join('');
  const index = view.presetSlot;
  let picker = '';
  if (index !== undefined && index >= 0 && index < open) {
    const choices = layout.pool.filter(key => key !== slots[index] && (layout.basePool.includes(key) || (key === 'pursuit' ? progress?.pursuitRank : activeCardRank(key, progress?.skillRanks)))).map(key =>
      `<button type="button" data-ar-skill-pick="${esc(key)}" ${skillAttrs(key)}>${skillLabel(key, progress)}</button>`).join('');
    const current = slots[index];
    const selected = current ? data.heroAbilities[current] ?? data.heroPassives[current] : undefined;
    const description = current && selected?.description ? `<p>${esc(cardDescription(current, t(selected.description), progress?.skillRanks))}</p>` : '';
    const remove = slots[index] ? `<button type="button" class="btn-second" data-ar-skill-pick=""${disabled}>${t('hero.slot.remove')}</button>` : '';
    picker = `<div class="ar-skill-picker">${description}<h4>${t('hero.slot.pool')}</h4><div class="ar-skill-tiles">${choices || `<p>${t('hero.abil.empty')}</p>`}</div>${remove}</div>`;
  }
  const rarity = collectionRarity('hero', id);
  const name = `<h3 id="ar-dt-title">${esc(tData(hero.name))}</h3>${rarity.label}`;
  const header = commander
    ? `<header class="ar-parade-title"><div>${name}</div>${rating}</header>
       <div class="ar-parade">${paradePortrait(commander)}
         <div class="ar-parade-caption"><span>${t('profile.worn', { n: medalCount })}</span>
           <button type="button" class="btn-link" data-ar-medals>${t(medalCount > 1 ? 'profile.reorder' : 'profile.collection')} →</button></div>
       </div>`
    : `<header>${heroPortraitHtml(id)}<div>${name}</div></header>`;
  return `<article class="ar-hero-detail" style="--rar:${rarity.color}">${header}<p>${esc(t(hero.description ?? ''))}</p>
      ${starPanel}<h4>${t('production.abilities')}</h4><div class="ar-skill-tiles ar-hero-skills">${fixedTile}${tiles}</div>${picker}
      ${view.presetFailed ? `<p role="status">${t('arsenal.failed')} <button class="btn-second" data-ar-preset-retry aria-label="${esc(t('arsenal.heroes.retry'))}">↻</button></p>` : ''}
      <div class="ar-hero-match"><p>${t('arsenal.heroes.match')}</p></div>
    </article>`;
}
