import {
  CORP_MARKS, CORP_FRAMES, CORP_UNLOCKS, emblemCode, emblemParts,
  type CorpMark, type CorpFrame,
  corpEmblemId,
  type CorpEmblemId,
} from '../../packages/protocol/src/corpIdentity';
import { corpStyleName } from './corpArt';
import { t } from '../../localization/runtime';
import { esc } from './format';

/** Hand-drawn vector marks inside the existing corporate hexagon. */
const MARKS: Readonly<Record<CorpMark, string>> = {
  mantis: '<path d="M7 12l8 3 5 7 5-7 8-3-5 15-8 7-8-7zM11 8l9 15 9-15M14 23l4 2m4 0 4-2"/>',
  pulsar: '<path d="M20 7l4 12 9 3-9 3-4 12-4-12-9-3 9-3z"/><path d="M13 13C6 17 6 27 13 31m14-18c7 4 7 14 0 18"/>',
  lynx: '<path d="M9 10l8 7 3-3 3 3 8-7-2 12 3 3-12 9-12-9 3-3zM12 22l6 2m10-2-6 2m-5 4h6l-3 3z"/>',
  trident: '<path d="M20 36V9m-4 5 4-5 4 5M8 16l4 10 8 4 8-4 4-10M8 21v-5l5 2m14 0 5-2v5"/>',
  sunbird: '<path d="M20 34l-4-8-8-5 6 1-7-10 11 7 2-7 2 7 11-7-7 10 6-1-8 5z"/><path d="M17 20l3 5 3-5"/>',
  titan: '<path d="M10 26V15l10-6 10 6v11l-7 8V23l6-3-9 1-9-1 6 3v11zM20 10v7m-6-4 1 4m11-4-1 4"/>',
  vortex: '<g class="ce-turn"><path d="M8 22Q9 9 23 10L18 17Q12 17 8 22ZM20 10Q33 11 32 25L25 20Q25 14 20 10ZM32 22Q31 35 17 34L22 27Q28 27 32 22ZM20 34Q7 33 8 19L15 24Q15 30 20 34Z"/></g><circle cx="20" cy="22" r="2"/>',
  aurora: '<path d="M7 23l4-9 4 14 5-19 5 19 4-14 4 9-13 12z"/><path class="ce-beam" d="M8 22h7l5-7 5 7h7"/>',
  sentinel: '<path d="M20 8l11 8v10l-11 9-11-9V16zM9 16l11 6 11-6M9 24l7 4m8 0 7-4M20 22v13"/><path d="M16 15l4-3 4 3-4 3z"/>',
  griffin: '<path d="M11 32l4-10-8-10 11 5 6-6 8 5-8 1 4 9-8 8-1-9zM22 15l2 1m-15 6 6 4m12 4 6-8"/>',
  cosmos: '<circle cx="20" cy="22" r="9"/><path d="M6 28l28-12M15 12l4 6 7 1-5 5 1 8-6-5-7 1 5-6z"/>',
  citadel: '<path d="M9 14l6 5 5-11 5 11 6-5v12l-11 9-11-9zM9 21l11 8 11-8m-11 8v6M20 16l-3 6 3 3 3-3z"/>',
  falcon:
    '<path d="M20 16l-4-5-8-2 4 8-5-1 9 10 4 8 4-8 9-10-5 1 4-8-8 2z"/><path d="M16 21l4-5 4 5M17 27h6"/>',
  phoenix:
    '<path d="M20 9c-7 8-2 9-6 13l-7-6 4 11 9 7 9-7 4-11-7 6c-4-3 1-7-6-13z"/><path d="M17 26l3-6 3 6-3 7z"/>',
  wolf: '<path d="M9 11l8 4h6l8-4-2 17-9 7-9-7zM9 11l5 12 6 6 6-6 5-12M14 22l3 1m6 0 3-1m-9 6h6l-3 5z"/>',
  dragon:
    '<path d="M10 31c12 5 20-1 13-7l-6-5 4-8 9 2-2 6-5-2-1 4c12 6 7 14-2 14M20 12l-7-2 3 7-9 5 10 1M24 11l1-4"/>',
  lion: '<path d="M20 8l7 3 5 7-1 10-7 7h-8l-7-7-1-10 5-7zM14 16h12l2 10-8 6-8-6zM14 21l3 1m6 0 3-1m-8 5h4l-2 3z"/>',
  shield:
    '<path d="M20 9l12 5-2 13-10 8-10-8-2-13zM14 20l6-6 6 6-6 10z"/><path d="M12 14l8 4 8-4"/>',
  blade: '<path d="M13 29l15-19 2 2-13 21-4-4zM10 25l11 9M12 32l-3 4m-1-4 5 4M18 27l-2-2"/>',
  compass:
    '<path d="M20 7l4 11 9 4-9 4-4 11-4-11-9-4 9-4zM20 14v16M13 22h14"/><circle cx="20" cy="22" r="3"/>',
  orbit:
    '<circle cx="20" cy="22" r="6"/><ellipse cx="20" cy="22" rx="15" ry="6" transform="rotate(-35 20 22)"/><circle cx="29" cy="13" r="2"/>',
  nova: '<path d="M20 7l3 10 8-6-5 9 9 2-9 3 5 9-8-6-3 9-3-9-8 6 5-9-9-3 9-2-5-9 8 6z"/>',
  comet:
    '<circle cx="24" cy="27" r="7"/><path d="M11 9l10 11M7 17l10 10M20 8l10 13M10 26l5 6M23 25l3 4"/>',
  crystal: '<path d="M20 7l11 14-11 16L9 21zM20 7l-4 14 4 16 4-16zM9 21h22"/>',
  forge: '<path d="M8 22h24l-6 5h-5v5h5v3H13v-3h5v-5h-4zM17 12l5-4 6 6-5 4zM21 17l-6 6"/>',
  beacon:
    '<path d="M14 35l4-19h4l4 19zM17 25h6M20 9v3M12 13l-3-2m19 2 3-2M10 18H6m24 0h4"/><circle cx="20" cy="16" r="3"/>',
  eye: '<path d="M6 22c8-13 20-13 28 0-8 13-20 13-28 0z"/><circle cx="20" cy="22" r="6"/><path d="M20 18v8M12 10l2 4m14-4-2 4m-6-8v5"/>',
  crown: '<path d="M8 15l8 6 4-12 4 12 8-6-4 18H12zM13 28h14M18 25l2-3 2 3-2 3z"/>',
  spire: '<path d="M8 34h24M11 34V21l5-4v17M16 34V15l4-7 4 7v19M24 34V17l5 4v13M19 20h2m-2 6h2"/>',
  wing: '<path d="M10 33C5 22 17 10 32 9c-1 12-11 23-22 24zM10 33l16-17M15 27l-1-9m6 4-1-8m-4 13 10-1m-5-4h9"/>',
  anchor:
    '<circle cx="20" cy="12" r="4"/><path d="M20 16v20M13 20h14M7 25c1 7 6 10 13 11 7-1 12-4 13-11M7 25l-1 6m1-6 6 2m20-2 1 6m-1-6-6 2"/>',
  helix:
    '<path d="M12 8c0 11 16 17 16 28M28 8c0 11-16 17-16 28M13 12h14M16 18h8m-8 8h8m-11 6h14"/>',
};

export const CORP_EMBLEM_LABEL: Readonly<Record<CorpMark, string>> = {
  mantis: 'corp.emblem.mantis', pulsar: 'corp.emblem.pulsar', lynx: 'corp.emblem.lynx', trident: 'corp.emblem.trident',
  sunbird: 'corp.emblem.sunbird', titan: 'corp.emblem.titan', vortex: 'corp.emblem.vortex', aurora: 'corp.emblem.aurora',
  sentinel: 'corp.emblem.sentinel', griffin: 'corp.emblem.griffin', cosmos: 'corp.emblem.cosmos', citadel: 'corp.emblem.citadel',
  falcon: 'corp.emblem.falcon',
  phoenix: 'corp.emblem.phoenix',
  wolf: 'corp.emblem.wolf',
  dragon: 'corp.emblem.dragon',
  lion: 'corp.emblem.lion',
  shield: 'corp.emblem.shield',
  blade: 'corp.emblem.blade',
  compass: 'corp.emblem.compass',
  orbit: 'corp.emblem.orbit',
  nova: 'corp.emblem.nova',
  comet: 'corp.emblem.comet',
  crystal: 'corp.emblem.crystal',
  forge: 'corp.emblem.forge',
  beacon: 'corp.emblem.beacon',
  eye: 'corp.emblem.eye',
  crown: 'corp.emblem.crown',
  spire: 'corp.emblem.spire',
  wing: 'corp.emblem.wing',
  anchor: 'corp.emblem.anchor',
  helix: 'corp.emblem.helix',
};

const FRAMES: Record<CorpFrame, string> = {
  hex: 'M20 1.5L37.5 11.5V32.5L20 42.5L2.5 32.5V11.5Z',
  round: 'M20 3a19 19 0 1 1 0 38 19 19 0 1 1 0-38Z',
  diamond: 'M20 1 39 19V25L20 43 1 25V19Z',
  crest: 'M20 2Q27 8 38 7L36 27Q32 37 20 42Q8 37 4 27L2 7Q13 8 20 2Z',
  laurel: 'M20 5a17 17 0 1 1 0 34 17 17 0 1 1 0-34ZM14 41L4 35 1 29M26 41l10-6 3-6M4 35v-4m32 4v-4',
  corona: 'M20 1 26 7 37 4 35 13 39 19 36 31 20 42 4 31 1 19 5 13 3 4 14 7Z',
  circuit: 'M2 14 11 5H29L38 14V30L29 39H11L2 30ZM14 2h12M14 42h12M5 8v-4h4m22 0h4v4',
  royal: 'M20 3L37 10V30L20 41 3 30V10ZM1 5 8 2M32 2l7 3M5 35l8 6M27 41l8-6',
  star: 'M20 1 27 9 39 10 36 24 38 38 25 37 20 43 15 37 2 38 4 24 1 10 13 9Z',
  spireguard: 'M20 1 32 10 37 5V31L26 39V36L20 43 14 36V39L3 31V5L8 10Z',
};
const PALETTES = [
  ['#72faff','#116bb5'], ['#ffcc6d','#f24822'], ['#b2d8ff','#3862e6'], ['#ffa3c5','#ba1c52'],
  ['#ffe791','#c97916'], ['#76ffce','#049483'], ['#edc0ff','#8d4af7'], ['#a7faf8','#3280ed'],
] as const;

export function corpEmblem(corpId: string, selected?: unknown, size = 40): string {
  const id = corpEmblemId(corpId, selected);
  const [mark, frame] = emblemParts(id);
  const [light, dark] = PALETTES[CORP_MARKS.indexOf(mark) % PALETTES.length]!;
  return (
    `<svg class="cb-emb ce-${frame}" data-corp-emblem="${id}" style="--ce-hi:${light};--ce-lo:${dark}" width="${size}" height="${Math.round(size * 1.1)}" viewBox="0 0 40 44" aria-hidden="true">` +
    `<path class="ce-rim" d="${FRAMES[frame]}"/><path class="ce-inset" transform="translate(2 2.2) scale(.9)" d="${FRAMES[frame]}"/>` +
    `<g transform="translate(2 2.2) scale(.9)"><g class="ce-shadow" transform="translate(0 1.4)">${MARKS[mark]}</g><g class="ce-glyph">${MARKS[mark]}</g></g></svg>`
  );
}

const FRAME_LABEL: Record<CorpFrame, string> = {
  hex: 'corp.frame.hex',
  diamond: 'corp.frame.diamond',
  round: 'corp.frame.round',
  crest: 'corp.frame.crest',
  laurel: 'corp.frame.laurel',
  corona: 'corp.frame.corona',
  circuit: 'corp.frame.circuit',
  royal: 'corp.frame.royal',
  star: 'corp.frame.star',
  spireguard: 'corp.frame.spireguard',
};

export function styleEmblem(style: string): string {
  const mark = CORP_MARKS.find(id => CORP_UNLOCKS[id] === style);
  const frame = CORP_FRAMES.find(id => CORP_UNLOCKS[id] === style);
  return mark && frame ? `<div class="ce-kit">${corpEmblem('', emblemCode(mark, frame), 50)}<span>${esc(t(CORP_EMBLEM_LABEL[mark]))} · ${esc(t(FRAME_LABEL[frame]))}</span></div>` : '';
}

/** The unframed legacy hex still uses the original mark id. The picker
 * changes either component without resetting the other. */
export function corpEmblemPicker(selected: CorpEmblemId, busy: boolean, draft = false, unlocked: readonly string[] = []): string {
  const [mark, frame] = emblemParts(selected);
  const choice = (key: CorpMark | CorpFrame, id: CorpEmblemId, label: string, isFrame: boolean) => {
    const need = CORP_UNLOCKS[key];
    const locked = need && !unlocked.includes(need);
    if (draft && locked) return '';
    const reason = !locked ? '' : need.startsWith('ava_') ? t('corp.medal.' + need + '.condition') : t(corpStyleName(need));
    const title = esc(reason ? label + ' · ' + reason : label);
    const attr = draft ? `data-corpdraft="${id}"` : `data-corpact="emblem" data-corparg="${id}"`;
    const action = locked ? '' : attr;
    return `<button type="button" class="cb-emblem-choice${locked ? ' locked' : ''}" ${action} data-ce-part="${isFrame ? 'frame' : 'mark'}" ` +
      `aria-pressed="${id === selected}" aria-label="${title}" title="${title}"${busy || locked ? ' disabled' : ''}>` +
      `${corpEmblem('', id, 38)}${locked ? '<span aria-hidden="true">▣</span>' : ''}</button>`;
  };
  const group = (title: string, cells: string) =>
    `<h4 class="ce-label">${esc(title)}</h4><div class="cb-emblems" role="group" aria-label="${esc(title)}">${cells}</div>`;
  const items = (requirement?: string) =>
    CORP_MARKS.filter(k => CORP_UNLOCKS[k] === requirement).map(k => choice(k, emblemCode(k, frame), t(CORP_EMBLEM_LABEL[k]), false)).join('') +
    CORP_FRAMES.filter(k => CORP_UNLOCKS[k] === requirement).map(k => choice(k, emblemCode(mark, k), t(FRAME_LABEL[k]), true)).join('');
  const specials = draft ? '' : [...new Set(Object.values(CORP_UNLOCKS))].map(need => {
    const medal = need.startsWith('ava_');
    const label = medal ? t('corp.medal.' + need + '.condition') : t(corpStyleName(need));
    const open = unlocked.includes(need);
    return `<section class="ce-special"><div class="ce-group">${items(need)}</div><span>${esc(label)}` +
      (open ? ' ✓' : medal ? '' : `<small>${esc(t('corp.settings.appearance'))}</small>`) + '</span></section>';
  }).join('');
  return `<div class="ce-preview">${corpEmblem('', selected, 68)}<span><b>${esc(t(CORP_EMBLEM_LABEL[mark]))}</b><small>${esc(t(FRAME_LABEL[frame]))}</small></span></div>` +
    group(t('corp.frame.title'), CORP_FRAMES.filter(k => !CORP_UNLOCKS[k]).map(k => choice(k, emblemCode(mark,k), t(FRAME_LABEL[k]), true)).join('')) +
    group(t('corp.emblem.title'), CORP_MARKS.filter(k => !CORP_UNLOCKS[k]).map(k => choice(k, emblemCode(k, frame), t(CORP_EMBLEM_LABEL[k]), false)).join('')) +
    specials;
}
