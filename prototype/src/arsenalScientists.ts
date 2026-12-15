import { collectionBadge, collectionMeter } from './collectionDisplay';
import { scientistProgress, type ScientistShelf } from './scientistStock';
import { t, tData } from '../../localization/runtime';
import { collectionArt } from './collectionArt';
import { collectionRarity } from './arsenalRarity';
import { data } from './gameData';
import { esc } from './format';
import { sciInfluenceText } from './sciPick';
import { branchLabel } from './techTreeModel';

function progressFor(id: string, shelf?: ScientistShelf) {
  return typeof shelf === 'object' ? scientistProgress(shelf, id) : undefined;
}

export function councilHeading(shelf?: ScientistShelf): string {
  const ids = Object.keys(data.scientists);
  const known = typeof shelf === 'object' && ids.every(id => progressFor(id, shelf));
  const n = ids.filter(id => progressFor(id, shelf)?.unlocked).length;
  const count = known ? `<small>${esc(t('arsenal.scientist.count', { n, total: ids.length }))}</small>` : '';
  return `<h3 class="ar-council-title">${esc(t('setup.council.label'))}${count}</h3>`;
}

function scientistStatus(id: string, shelf?: ScientistShelf, detail = false): string {
  const progress = progressFor(id, shelf);
  if (!progress) {
    const text = shelf === 'loading' ? t('seatpick.loading') : t('arsenal.scientist.unknown');
    return `<span class="ar-sc-status">${esc(text)}</span>`;
  }
  return collectionMeter(progress, detail);
}

export function scientistTile(id: string, selected: boolean, wide: boolean, shelf?: ScientistShelf): string {
  const name = tData(data.scientists[id]!.name);
  const rarity = collectionRarity('scientist', id);
  const progress = progressFor(id, shelf);
  const badge = progress ? collectionBadge(progress.unlocked) : '';
  const state = progress ? progress.unlocked ? 'owned' : 'locked' : 'unknown';
  return `<button type="button" class="ar-tile ar-sc" data-ar-scientist="${esc(id)}" data-access="${state}" style="--rar:${rarity.color}" ${wide ? `aria-pressed="${selected}"` : 'aria-haspopup="dialog"'}>
    <span class="ar-art">${collectionArt('scientist', id)}${badge}</span><span class="ar-nm">${esc(name)}</span>
    ${rarity.label}${scientistStatus(id, shelf)}</button>`;
}

export function scientistDetail(id?: string, shelf?: ScientistShelf): string {
  const def = id && data.scientists[id];
  if (!id || !def) return '';
  const rarity = collectionRarity('scientist', id);
  return `<article class="ar-hero-detail ar-scientist-detail" style="--rar:${rarity.color}"><header>${collectionArt('scientist', id)}
    <div><small>${esc(t('gw.graduation.scientist'))}</small><h3 id="ar-dt-title">${esc(tData(def.name))}</h3>${rarity.label}</div></header>
    ${scientistStatus(id, shelf, true)}
    <p>${esc(t(def.description ?? ''))}</p><p>${esc(sciInfluenceText(id, data, branchLabel))}</p>
    <p class="ar-note">${esc(t('collection.scientist.note'))}</p></article>`;
}
