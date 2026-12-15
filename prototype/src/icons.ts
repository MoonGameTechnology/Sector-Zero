/**
 * Icon vocabulary (REFM-3) — the text glyphs for buildings / units / province kinds
 * and the two renderers that turn a unit id into menu-ready markup. Extracted from
 * `main.ts` right after `format.ts` and for the same reason: every screen brick needs
 * icons, and a shared leaf module beats threading the same three helpers through each
 * one's `deps` object.
 *
 * Data-driven, no state: `unitIconHtml` takes the side colour as an argument (in
 * `main.ts` it defaulted to the module-level `youColor`, which a leaf module must not
 * reach for — call sites pass it, and «твой цвет» stays the host's business).
 */
import { unitGlyphSvg } from './unitGlyphs';
import type { GameData } from '../../packages/shared-core/src/index';

/** Producer buildings echo their resource's glyph (`TECH_CUR` in `format.ts`) — keep
 *  the two in sync when the resource family changes. */
export const BUILD_ICON: Record<string, string> = {
  capitol: '★',
  mine: '❒',
  refinery: '◇',
  tax_office: '⛁',
  counterintel: '⌖', // бюро контрразведки: прицел на чужого агента (SPY-7)
  farm: '⚘',
  power_plant: 'ϟ',
  fabricator: '▣',
  barracks: '▤',
  fort: '⬡',
  starfort: '✦',
  radar: '⊚',
  orbital_aa: '⌁',
  zonal_aa: '✳', // зональное ПВО: разрыв зенитного снаряда — контрмера ЧЕЛНОКАМ
  missile_silos: '⋀',
  spaceport: '⊞', // космопорт: ангар челноков (YARD-1) — корабли закладывает верфь
  void_hangar: '⊟', // ангар КРЕПОСТИ (FORT-5.7): её собственный причал под челноки
  void_shield: '◌', // щитовой контур КРЕПОСТИ (FORT-5.10): оболочка поля вокруг неё
  metal_station: '⛏', // утилизационная станция — металл из обломков
  hospital: '✚', // полевой госпиталь: единственный источник лечения гарнизона
  factory: '⌬', // завод техники: постройка наземной техники и эскадрилий
  station_shipyard: '⊟',
  station_sensor: '⊚',
  station_reactor: 'ϟ',
  station_fabricator: '▣',
  station_hangar: '⊟',
  station_medbay: '✚',
  station_shield: '◌',
  station_defense: '⌁',
  shipyard: '⊟', // верфь: без неё корабль на мире не заложить (YARD-1)
  swarm_hive: '⬢', // PVR-4.4: наземный орган выращивания
  swarm_synapse: '▣',
  swarm_datacenter: '⊛', // центр данных Роя: узел сети, хранит знание своей части
  biomass_pit: '❀', // биомасса бандла
  mine_t1: '❒', // те же шахты бандла, что и `mine` в клиенте
  mine_t2: '❒',
  star_forge: '⚒', // капстоун индустрии (TT-5.2): кузня — молот и кирка
};

/** Text glyph per unit — the fallback for ground units and for anything the poster
 *  silhouette family (space-only) does not cover. */
export const UNIT_ICON: Record<string, string> = {
  swarm_lander: '♆',
  swarm_relay: '⊕', // большой ретранслятор Роя — пост сети
  swarm_relay_small: '⊙', // малый ретранслятор — идёт с волной
  cruiser: '▲',
  heavy_cruiser: '⏶', // усиленный крейсер — тот же клин линии, только тяжелее
  scout: '◌',
  siege: '✦',
  shuttle_carrier: '⬢', // плавучий космопорт — сплошной корпус, весь объём под ангар
  interceptor: '△', // light strike wing (hollow, to read apart from the cruiser ▲)
  bomber: '⧨', // челнок с бомбовой нагрузкой — тот же треугольник, но «полный»
  heavy_striker: '⧯', // тяжёлый страйкер — та же «полная» форма, но крупнее и дальнобойнее
  landing_shuttle: '⧗', // десантный борт: везёт не бомбы, а людей — и садится с ними
  hero: '♔', // the player's projection — a crowned flagship
  militia: '▿', // massed light foot
  heavy_infantry: '◆', // the armoured line
  special_forces: '✱', // the elite few
  tank: '▮', // the heavy armour block
  airborne_ifv: '▰',
  drop_infantry: '⇓', // сброшенная с орбиты пехота — стрелка вниз, а не ещё один клин
  garrison: '⊓', // гарнизон форта: не клин и не строй — укрытие, из которого не выходят
  pirate_boarder: '▿',
  pirate_marauder: '◆',
  pirate_tank: '▮',
  pirate_skiff: '◌',
  pirate_frigate: '⟁',
  pirate_cruiser: '▲',
};

/** A small glyph per province KIND, drawn above each province so its type reads at a
 *  glance (planet / asteroid / nebula / wreck-field / storm / …). Text glyphs only. */
export const KIND_ICON: Record<string, string> = {
  planet: '◉',
  dead_world: '⊗',
  asteroid: '⬡',
  asteroid_cluster: '⬢',
  rift: '⋈',
  accretion_disk: '◎',
  star: '☀',
  corona: '✺',
  dust_shell: '◌',
  stellar_wind: '≈',
  planetary_nebula: '❂',
  pulsar_wind: '⌇',
  circumbinary_disk: '◍',
  nebula: '≋',
  dense_nebula: '❋',
  graveyard: '⊘',
  ion_storm: '⌁',
  solar_flare: '✸',
};

/** Text glyph of a unit: its own, else the domain default (ground ◆ / space ▲). */
export function unitIcon(unit: string, data: GameData): string {
  return UNIT_ICON[unit] ?? (data.units[unit]?.domain === 'ground' ? '◆' : '▲');
}

/** Ship/unit icon for MENUS (build menu, garrison composition, codex, constructor,
 *  split, asset lists…): the current poster silhouette (`unitGlyphs` — «силуэт = что,
 *  цвет = чей») for ships, so every menu speaks the same shape language as the map
 *  markers and the fleet card; ground units keep the text glyph (the silhouette family
 *  is space-only). `px` fits the SVG box to the icon slot; `color` is the side tint. */
export function unitIconHtml(
  unit: string,
  data: GameData,
  color: string,
  px = 22,
  ownerFaction?: string,
): string {
  const def = data.units[unit];
  if (def && def.domain !== 'ground') return unitGlyphSvg(def, { unitId: unit, ownerFaction, color, px });
  return unitIcon(unit, data);
}

// The five session resources: inline-SVG line art traced from the mock (two coin
// rings, isometric cube, sprout, bolt, IC chip), stroke=currentColor so ONE
// stylesheet accent (`--rc-*` / `.rc-*`) tints the icon wherever it appears — the
// top bar, cost rows, the market book, tech-tree prices. One dictionary, one look:
// a player who learned the bar reads every other surface for free.
export const RES_SVG: Record<string, string> = {
  biomass: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M8 1C12 1 15 5 13 10S6 16 3 12 2 4 8 1Z"/><circle cx="8" cy="7" r="2"/><path d="m5 11 2 1m4-3 1 2"/></svg>',

  credits:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="6" cy="6.2" r="3.9"/><circle cx="10" cy="9.8" r="3.9"/></svg>',
  metal:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M8 1.8 13.4 4.9v6.2L8 14.2 2.6 11.1V4.9L8 1.8Z"/><path d="M2.6 4.9 8 8l5.4-3.1M8 8v6.2"/></svg>',
  food: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 14.2V8.8"/><path d="M8 9.6C8 6.4 6.2 4.8 3.6 4.6c.2 3 1.9 4.7 4.4 5Z"/><path d="M8 9.6c0-3.2 1.8-4.8 4.4-5-.2 3-1.9 4.7-4.4 5Z"/></svg>',
  energy:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M9.3 1.6 4.2 8.9h3.2L6.4 14.4l5.4-7.6H8.5l.8-5.2Z"/></svg>',
  microelectronics:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><rect x="4.6" y="4.6" width="6.8" height="6.8" rx="1"/><rect x="7" y="7" width="2" height="2"/><path d="M6.4 4.6v-2M9.6 4.6v-2M6.4 13.4v-2M9.6 13.4v-2M4.6 6.4h-2M4.6 9.6h-2M13.4 6.4h-2M13.4 9.6h-2"/></svg>',
};
