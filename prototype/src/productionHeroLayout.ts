import { t } from '../../localization/runtime';
import { INFO_ICON } from './infoIcon';
import { esc } from './format';
import { catalogPortraitHtml } from './shipArt';
import { data } from './gameData';
import type { Hero } from '../../packages/shared-core/src/index';
import { heroFlagshipStats } from './heroFlagshipView';
import { displayUnit } from './format';
import { holoIcon } from './holographicIcons';

/** `art` — the skill's picture for the opened sheet (already-built markup, `collectionArt`). */
export function skillInformation(name: string, description: string, art = ''): string {
  return information(name, esc(description), art);
}

/** Canonical moduleEffect markup is already escaped by its renderer. */
export function moduleInformation(name: string, effects: string): string { return information(name, effects); }

function information(name: string, content: string, art = ''): string {
  return `<details class="pw-skill-description"><summary aria-label="${t('production.info')}">${INFO_ICON}<span>${esc(name)}</span></summary><div class="hx-note">${art}${content}</div></details>`;
}

/**
 * The «Герои» window (HPR-1.8.3, owner's mock-up 2026-12-09): the roster on the left (a strip
 * on the phone), the chosen hero on the right — identity, the one main action (mobilize to a
 * picked world, or the hero's state), then its ship and its skills side by side.
 */
export function heroWindowLayout(
  roster: string, identity: string, action: string, abilities: string, ship: string, overview: string,
): string {
  return `<div class="hw-layout"><nav class="hw-roster">${roster}</nav>` +
    `<article class="hw-detail pw-hero-summary">${identity}<div class="hw-action hx-dstat">${action}</div>` +
    `<div class="hw-cols"><section class="hw-ship">${ship}</section><section class="hw-skills">${abilities}</section></div>` +
    `<details class="pw-hero-dossier"><summary aria-label="${t('production.info')}">${INFO_ICON}<span>${t('hero.person.dossier')}</span></summary>${overview}</details></article></div>`;
}

export function heroShipStats(hero: Hero, hull: string): string {
  const values = heroFlagshipStats(hero, hull);
  const labels = { hp: 'production.stat.hp', attack: 'production.stat.attack', defense: 'production.stat.defense-short', speed: 'production.stat.speed-short' };
  return `<div class="pw-compare pw-hardware-stats">${(['hp','attack','defense','speed'] as const).map(key => `<span data-pw-hardware-stat="${key}" data-hero="${esc(hero.id)}" data-value="${values[key] ?? 0}"><small>${t(labels[key])}</small><b>${values[key] ?? 0}</b></span>`).join('')}</div>`;
}

/** Hardware keeps the same tile/picker idiom as ordinary ship fittings. */
export function productionHeroEquipment(hero: Hero, hull: string, slots: string, pool: string, caption: string, faction?: string): string {
  return `<details class="pw-hero-equipment" open data-hero="${esc(hero.id)}"><summary>${t('production.hero-equip')}</summary><div class="pw-hardware-current">${catalogPortraitHtml('u', hull, data, 'portrait', faction)}<span><b>${esc(displayUnit(hull))}</b><small>${caption}</small></span></div><button class="btn-second pw-hardware-hull" data-pw-hardware-hull>${t('production.flagship-picker')}</button>${heroShipStats(hero, hull)}<div class="pw-hardware-stage">${catalogPortraitHtml('u', hull, data, 'portrait', faction)}<div class="hx-bays pw-hardware-bays">${slots}</div></div><section class="pw-hardware-pool" data-hero="${esc(hero.id)}" hidden><header class="pw-module-heading">${t('production.module-pool')}</header><div class="pw-hardware-options">${pool || t('hero.abil.empty')}</div></section><p class="pw-hardware-note">${t('production.hero-equipment-note')}</p></details>`;
}

export function productionHardwareEmpty(slot: string, label: string, disabled: boolean): string {
  return `<button class="hx-bay off pw-hardware-slot" data-pw-hardware-slot="${slot}" aria-label="${esc(t('hero.ship.empty', { k: label }))}"${disabled ? ' disabled' : ''}><small>${esc(label)}</small>${holoIcon('plus-circle')}<strong>${t('yard.slot.empty')}</strong></button>`;
}
