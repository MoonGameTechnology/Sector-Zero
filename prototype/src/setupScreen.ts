import { isRouteJunction } from '../../packages/shared-core/src/state/forkSite';
/**
 * Экран настройки схватки — у одного владельца (REFM-212): состояние сетапа (карта, роли
 * мест, команды, родной мир, совет учёных, дом игрока, темп), его разметка, `openSetup`,
 * `buildSetupConfig` и обработчики экрана.
 *
 * Состояние жило `let`'ами в `main.ts`, и писал его не только экран: гид по первому матчу
 * готовил свою партию тремя присвоениями, а сетевой вход и опрос мест ставили карту,
 * сетевой режим и сбрасывали выбранный мир. Теперь они зовут двери модуля
 * ({@link prepareGuidedSetup}, {@link enterNetSetup}, {@link updateNetOffer}), а `main.ts`
 * читает то, что ему нужно (карту, роли мест, темп, сетевой режим), как живые привязки
 * (`export let`) — присвоить мимо владельца не даст компилятор.
 *
 * Места матча, позывной, прокачка командующего, часы, опрос мест, экраны входа и хаба и сам
 * старт схватки живут в `main.ts`; модуль получает их хуками {@link initSetupScreen} —
 * импорт оттуда был бы циклом. Корень экрана и окно совета модуль поднимает сам и отдаёт
 * живыми привязками ({@link setupEl}, {@link sciWin}): их прячут старт партии, реестр слоёв
 * Back и вход в сеть.
 */
import { heroPresetKey, readHeroPresets } from './heroPresetClient';
import { t, tData } from '../../localization/runtime';
import {
  reconcileSelection,
  startEnabled as netStartEnabled,
  type EntryOffer,
} from '../../decisions/entrySetup';
import { nearestHit } from '../../decisions/pointerPick';
import { GUIDE_MAP } from '../../decisions/firstMatchGuide';
import { esc } from './format';
import {
  data,
  MAP,
  PLAYABLE_FACTIONS,
  SECTOR_TYPES,
  START_CANDIDATES,
  type SeatConfig,
  type SetupConfig,
} from './game';
import { DEFAULT_HEROES, type HeroLoadout } from './heroes';
import { DEFAULT_MAP_ID, fixedSideMode, isCurrentMap, isFrontier, mapPreset, seatsByCount, teamForStart, MAP_IDS, type MapId } from './mapCatalog';
import { mapWorldName } from './planetName';
import { resetSandboxConfig } from './sandbox';
import { refreshMatchCreation } from './matchCreation';
import { detach } from './detach';
import { initSciPick, sciCouncilRowHtml } from './sciPick';
import { createScientistClient } from './scientistStock';
import { SNAP_REACH, drawOrder, lanes, mapViewBox, viewBoxPoint } from './setupMap';
import { setupRivalsHtml } from './setupRivals';
import {
  assignSeats,
  factionBonuses,
  houseDisplayName,
  houseNameFor,
  isAiSeat as isAiRole,
  nextSeatRole,
  rivalCount,
  seatFactionIds as seatSeatFactionIds,
  type SeatRole,
} from './setupSeats';
import { DEFAULT_SHIP_LOADOUTS, type ShipLoadout } from './ships';
import { askReplace, saveSolo } from './soloCheckpoint';
import { branchLabel } from './techTree';
import { readLocal, writeLocal } from './localStore';

/** Что экрану нужно от игры. Места, позывной, часы, экраны и старт партии живут в `main.ts`. */
export interface SetupScreenHost {
  /** Места матча по порядку: имя дома и цвет строки. */
  seats: ReadonlyArray<{ id: string; name: string; faction: string; color: string }>;
  /** Позывной из поля входа — имя главного героя. */
  nick(): string;
  authorizedBase?(): Promise<{ base: string; token: string } | null>;
  serverBase?(): string | undefined;
  /** Идёт сетевая партия: её часы ведёт сервер. */
  net(): boolean;
  /** Остановить локальный мир под экраном. */
  halt(): void;
  /** Погасить опрос мест сетевой партии. */
  stopNetPoll(): void;
  showConnect(show: boolean): void;
  openHub(): void;
  /** Старт схватки по собранной настройке. */
  startMatch(setup: SetupConfig): void;
  /** Войти в сетевую партию с выбранным местом — в ЭТОЙ же странице. */
  joinMatch(matchId: string, slot: string | undefined, faction: string | undefined, scientists: readonly string[]): void;
  /** Подпись карты — та же, что в строке обозревателя партий. */
  mapLabel(mapId: string): string;
  /** Цвета карты матча: твой (настройка «свой цвет») и соперника (выбранная палитра).
   *  Мини-карта красит ими старт и занятые миры, чтобы они читались так же, как в партии. */
  sideColors(): { you: string; rival: string };
}

// Дев-сборка: инструменты песочницы на экране настройки (флаг сборщика, как в `main.ts`).
declare const __PLAYER_BUILD__: boolean;
declare const __SECTOR_ZERO_ONLY__: boolean | undefined;

let game: SetupScreenHost;

const $ = (id: string) => document.getElementById(id) as HTMLElement;

// The hidden skirmish screen still initializes; its authored maps are absent from the standalone bundle.
export let setupMapId: MapId =
  typeof __SECTOR_ZERO_ONLY__ !== 'undefined' && __SECTOR_ZERO_ONLY__ ? 'nexus' : DEFAULT_MAP_ID;
let layoutSeed: string | undefined;
const setupPreset = () => mapPreset(setupMapId, layoutSeed);
const setupSeatCount = () => setupPreset().starts.length;

// Single-player setup screen state: per-seat role (seat 0 is always you) + your
// chosen homeworld. Seats 2-10 toggle 'ai'/'off'; an 'ai' seat spawns a rival.
const freshSetupSlots = (): SeatRole[] =>
  game.seats
    .slice(0, setupSeatCount())
    .map((_, i) => (i === 0 ? 'human' : isCurrentMap(setupMapId) || isFrontier(setupMapId) || i === 1 ? 'ai' : 'off'));
// Свежие места сеет `initSetupScreen`: их список — места хоста.
export let setupSlots: SeatRole[] = [];
// Team battle (2v2 etc.): when on, seats fight in sides — same side ALLIED (win
// together, no friendly fire), across sides at WAR from the first hour. Seat 0 (you)
// is always side A; the default when enabling pairs you with seat 1 vs seats 2-3.
// Off ⇒ classic free-for-all. See newGame's team-aware diplomacy seeding.
let setupTeams = false;
// «?» над местами: раскрыто ли правило соперников (UIX-8.2). Только вид, в матч не идёт.
let setupHelp = false;
const DEFAULT_TEAM_SIDES: ReadonlyArray<'A' | 'B'> = [
  'A',
  'A',
  'B',
  'B',
  'A',
  'A',
  'B',
  'B',
  'A',
  'B',
];
let setupSeatTeam: Array<'A' | 'B'> = [...DEFAULT_TEAM_SIDES];
let setupStart: string = START_CANDIDATES[0] ?? MAP[0]!.id;
let setupScientists: string[] = []; // the human's chosen research-leader council (≤2), picked at setup
let setupFaction = 'azure'; // H3: the house the HUMAN plays; AI seats take the remaining ones
// Chosen time-flow multiplier for the launched match (×1/×2/×5/×10/×50/×100). ×1 = today's
// normal play pace; the launch maps it onto the speedbar (applyTimeSpeed). ×100 is a
// single-player-only sandbox pace — in net mode the server owns the clock, so this list
// (and the in-match pace chips) only ever affect the local sim (see `frame()`'s `!NET` guard).
/** Тот же ряд, что в полосе скорости партии (`build.mjs`): ×3600 — час в секунду для проверок. */
const SETUP_SPEEDS = [1, 10, 100, 3600];
export let setupSpeed = 10;

// Pick your homeworld on a mini-map and choose how many AI rivals join, then
// launch a fresh local match. Seat 1 is always you; seats 2-10 toggle AI/off.
// Switch every rival OFF for a solo sandbox — the core never ends a one-player
// match, so it's a peaceful space to read descriptions and learn the interface.
export let setupEl: HTMLElement;
let setupMapEl: HTMLElement;
let setupMapsEl: HTMLElement;
let setupLegendEl: HTMLElement;
let setupSubEl: HTMLElement;
let setupSlotsEl: HTMLElement;
let setupFactionsEl: HTMLElement;
let setupSpeedEl: HTMLElement;
let setupHintEl: HTMLElement;
let setupGoEl: HTMLButtonElement;

// The player's division templates / hero roster / ship blueprints. Pre-match loadout
// EDITORS were removed (modules unlock via tech in-match, so freezing a loadout before
// the match is incoherent — loadout now happens in-match: ships at build time, heroes
// in the capital). These default rosters still seed the match via buildSetupConfig.
const setupHeroes: HeroLoadout[] = DEFAULT_HEROES.map((h) => ({
  name: h.name,
  grade: h.grade,
  abilities: [...h.abilities],
}));

/** The hero's display name — the главный hero shows the player's callsign (nick),
 *  falling back to its localized preset name only while the nick field is empty. */
function heroName(h: HeroLoadout): string {
  return h.grade === 'main' ? game.nick().trim() || tData(h.name) : h.name;
}

const setupShips: ShipLoadout[] = DEFAULT_SHIP_LOADOUTS.map((l) => ({
  hull: l.hull,
  modules: [...l.modules],
}));

// Loadout is chosen in-match now (ships at build time under tech-unlocks, heroes in the
// capital), so the pre-match «Производство» / Герои / Дивизии editors and their inventory chrome
// were removed. `setupTemplates` / `setupHeroes` / `setupShips` above keep seeding the
// match with the default rosters via buildSetupConfig.

/** Сетевой режим экрана настройки (ENTRY-2). `null` — обычная одиночная схватка.
 *
 *  Экран ОДИН на оба режима намеренно: игрок просил «как в одиночке, но в сетевой», и
 *  второй экран с той же картой и теми же карточками разошёлся бы с первым на первой же
 *  правке. Меняется не разметка, а источник данных: кандидаты приходят от сервера, а не
 *  из `START_CANDIDATES`, занятые миры видны и не выбираются, а выбор карты, боты и
 *  скорость времени скрыты (класс экрана `net`): в сетевом матче это не твои решения. */
export let netSetup: { matchId: string; randomSpawn?: boolean; offer: EntryOffer } | null = null;

/** Network choices come from this session, intersected with playable houses. */
function setupHouseIds(): string[] {
  return PLAYABLE_FACTIONS.filter((id) => !netSetup || netSetup.offer.houses.includes(id));
}

/** Стартовые миры, которые сейчас предлагает экран. */
function setupCandidateIds(): string[] {
  if (!netSetup) return [...setupPreset().starts];
  return netSetup.offer.worlds.flatMap((w) => (w.planetId ? [w.planetId] : []));
}

/** Кресло, которое достанется вместе с этим миром (только в сетевом режиме). */
function slotForWorld(planetId: string): string | null {
  return netSetup?.offer.worlds.find((w) => w.planetId === planetId)?.slot ?? null;
}

/** Занят ли этот мир живым игроком. */
function worldTaken(planetId: string): boolean {
  return netSetup?.offer.worlds.find((w) => w.planetId === planetId)?.taken === true;
}

/** Имя мира — как его подпишет карта партии, а не код «C0R1» (UIX-5.2). */
function homeName(id: string): string {
  return mapWorldName(setupMapId, setupPreset().nodes, id);
}

function renderSetupMap(): void {
  // Рамка, трассы без повторов и порядок рисования — в `setupMap.ts` (REFM-45):
  // там же правило «каждое ребро один раз» и «кандидаты рисуются последними».
  const MAP = setupPreset().nodes;
  const order = drawOrder(MAP, setupCandidateIds());
  // Стартовые миры — главное на карте (UIX-16.1). Раньше это были кружки в процент ширины:
  // на телефоне 4–5 px, и «светящийся мир» из подсказки было не найти. Размер — от размаха
  // карты, но не больше трети расстояния до соседнего старта: на Фронтире их полсотни.
  // Поле рамки — по ореолу, иначе крайний старт обрезан краем карты.
  const span = mapViewBox(MAP, 0);
  const unit = Math.max(span.w, span.h) / 100;
  const r = Math.min(2.4 * unit, candidateGap(order.candidates) * 0.3);
  const line = r * 0.22;
  const box = mapViewBox(MAP, Math.max(60, r * 2.4));
  setupMapEl.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
  let svg = '';
  for (const l of lanes(MAP)) {
    svg += `<line x1="${l.from.x}" y1="${l.from.y}" x2="${l.to.x}" y2="${l.to.y}" stroke="#1d3640" stroke-width="3"/>`;
  }
  for (const n of order.plain) {
    if (isRouteJunction(n.id)) {
      svg += `<circle cx="${n.x}" cy="${n.y}" r="6" fill="#c59b52"/>`;
      continue;
    }
    if (n.sector === 'black_hole') {
      svg += `<circle cx="${n.x}" cy="${n.y}" r="140" fill="#03030a" stroke="#8764ce" stroke-width="20"><title>${esc(t('setup.map.hole'))}</title></circle>`;
      continue;
    }
    if (n.sector === 'pirate_base' || n.sector === 'neutral_base') {
      svg += `<rect x="${n.x - 20}" y="${n.y - 20}" width="40" height="40" fill="${SECTOR_TYPES[n.sector]!.color}"><title>${esc(tData(SECTOR_TYPES[n.sector]!.name))}</title></rect>`;
      continue;
    }
    const planet = n.sector === 'planet';
    svg += `<circle cx="${n.x}" cy="${n.y}" r="${planet ? 16 : 11}" fill="${planet ? '#2c5460' : '#1b2d34'}" stroke="#33555f" stroke-width="2"/>`;
  }
  const { you, rival } = game.sideColors();
  for (const n of order.candidates) {
    const name = esc(homeName(n.id));
    // Занятый мир ОСТАЁТСЯ на карте (`entrySetup.ts`, правило 2): карта — это расклад
    // матча, и дырка на месте соперника читалась бы как «там пусто». Он в цвете соперника
    // и не выбирается; о нём говорят подсказка всплывающая и подпись для экранного чтеца.
    const at = `cx="${n.x}" cy="${n.y}"`;
    if (worldTaken(n.id)) {
      svg +=
        `<g class="cand taken" data-cand="${n.id}" data-taken="1" style="--c:${rival}" tabindex="0" role="button" ` +
        `aria-disabled="true" aria-label="${name}, ${esc(t('seatpick.taken'))}"><title>${name}, ${esc(t('seatpick.taken'))}</title>` +
        `<circle class="core" ${at} r="${r * 0.8}" stroke-width="${line}"/></g>`;
      continue;
    }
    if (n.id === setupStart) {
      svg +=
        `<g class="cand you" data-cand="${n.id}" style="--c:${you}" tabindex="0" role="button" aria-pressed="true" ` +
        `aria-label="${name}"><title>${name}</title>` +
        `<circle class="halo" ${at} r="${r * 2.1}"/>` +
        `<circle class="core" ${at} r="${r * 1.15}" stroke-width="${line}"/></g>`;
      continue;
    }
    svg +=
      `<g class="cand free" data-cand="${n.id}" tabindex="0" role="button" aria-pressed="false" aria-label="${name}">` +
      `<title>${name}</title><circle class="halo" ${at} r="${r * 1.9}"/>` +
      `<circle class="ring" ${at} r="${r}" stroke-width="${line}"/></g>`;
  }
  setupMapEl.innerHTML = svg;
  // Легенда — что значат цвета кружков: только те, что есть на карте. «Ваш старт» в сети
  // появляется после выбора, «Занято» бывает только в сетевой партии.
  const item = (cls: string, key: string, color?: string): string =>
    `<span><i class="${cls}"${color ? ` style="--c:${color}"` : ''}></i>${esc(t(key))}</span>`;
  setupLegendEl.innerHTML =
    (setupStart ? item('lg-you', 'setup.legend.you', you) : '') +
    item('lg-free', 'setup.legend.free') +
    (netSetup ? item('lg-taken', 'setup.legend.taken', rival) : '');
}

/** Наименьшее расстояние между стартовыми мирами — чтобы их кружки не слиплись. */
function candidateGap(nodes: ReadonlyArray<{ x: number; y: number }>): number {
  let gap = Infinity;
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++)
      gap = Math.min(gap, Math.hypot(nodes[i]!.x - nodes[j]!.x, nodes[i]!.y - nodes[j]!.y));
  return gap;
}

/** H3 — which house each seat plays: seat 0 (you) = `setupFaction`, then the four
 *  passive houses rotate in stable order across the remaining seats. */
function seatFactionIds(): string[] {
  // Раздача и нумерация домов — в `setupSeats.ts` (REFM-44): твой первый, остальные
  // по кругу в стабильном порядке, со второго круга имя получает номер.
  return seatSeatFactionIds(setupFaction, Object.keys(data.factions), setupSeatCount());
}
function seatHouseName(fid: string, fallback: string, index: number): string {
  return houseNameFor(
    data.factions[fid]?.name ?? fallback,
    index,
    Object.keys(data.factions).length,
  );
}
/** A faction's passive-bonus readout, straight from the data (economy or units). */
export function factionBonusLine(fid: string): string {
  const BONUS_KEY = {
    economy: 'setup.bonus.economy',
    damage: 'setup.bonus.damage',
    speed: 'setup.bonus.speed',
    radar: 'setup.bonus.radar',
  } as const;
  return factionBonuses(data.factions[fid]?.passives)
    .map((b) => t(BONUS_KEY[b.kind], { n: b.pct }))
    .join(' · ');
}

function renderSetupSlots(): void {
  // The faction picker (H3): four houses, each a pure passive bonus — pick yours.
  // Lives in its own container (#setupfactions, the left setup column); the team
  // toggle + seat rows fill #setupslots (the right column).
  let f2 = `<div class="fph">${t('setup.faction.note')}</div><div class="fpick">`;
  // Только ДОМА: каталог фракций несёт ещё Рой и легаси-`vanguard`, и перебор каталога
  // давал сыграть за Улей в обычной партии (баг, замечен владельцем 2026-09-23).
  for (const fid of setupHouseIds()) {
    const f = data.factions[fid];
    if (!f) continue;
    const on = fid === setupFaction;
    f2 +=
      `<button class="fchip${on ? ' on' : ''}" data-fpick="${fid}"><b>${esc(tData(f.name))}</b>` +
      `<span>${factionBonusLine(fid)}</span></button>`;
  }
  f2 += `</div>`;
  setupFactionsEl.innerHTML = f2;
  // Над местами — сколько соперников и одна строка правила; подробности — под «?»
  // (UIX-8.2: инструкция в восемь строк стояла над картой и дублировала подсказки).
  // Team-battle toggle: sides fight as allies. Only meaningful with ≥2 rivals (a 2v2
  // needs three AI seats on); shown always so the player can arm it before adding them.
  // Sector Zero — режим со своей дверью на хабе, а не настройка этой схватки (UIX-15.1).
  let h =
    (fixedSideMode(setupMapId)
      ? `<div class="srivals"><b>${t(setupMapId === 'team-3v3' ? 'setup.teams.fixed-3v3' : 'setup.teams.fixed-2v2')}</b></div>`
      : setupRivalsHtml(rivalCount(setupSlots), setupHelp)) +
    (isCurrentMap(setupMapId) ? '' : `<div class="tmrow"><button class="tmtog${setupTeams ? ' on' : ''}" data-teamtog="1">` +
    `${setupTeams ? '⚔ ' + t('setup.teams.on') : t('setup.teams.off')}</button>` +
    (setupTeams ? `<span class="tmhint">${t('setup.teams.note')}</span>` : '') +
    `</div>`);
  if (seatsByCount(setupMapId)) {
    const count = rivalCount(setupSlots);
    setupSlotsEl.innerHTML = `<label>${t('setup.bots.count')} <input id="setup-bot-count" type="number" min="0" max="${setupSeatCount() - 1}" value="${count}" /></label>`;
    return;
  }
  const fids = seatFactionIds();
  // A/B side chip for a seat (you are locked to A; AI seats toggle side).
  const teamChip = (i: number, locked: boolean): string => {
    const start = assignSeats(setupSeatCount(), setupSlots, setupStart, setupPreset().starts)
      .find((seat) => seat.index === i)?.start;
    const side = (start && teamForStart(setupMapId, start)) ?? setupSeatTeam[i]!;
    locked ||= !!fixedSideMode(setupMapId);
    return `<button class="tmchip s${side}${locked ? ' lock' : ''}" data-teamseat="${i}"${locked ? ' disabled' : ''}>${side}</button>`;
  };
  for (let i = 0; i < setupSeatCount(); i++) {
    const m = game.seats[i]!;
    const role = setupSlots[i]!;
    const house = esc(houseDisplayName(seatHouseName(fids[i]!, m.name, i)));
    if (i === 0) {
      h +=
        `<div class="srow"><span class="dot" style="background:${m.color};color:${m.color}"></span>` +
        `<span class="nm">${house}</span>` +
        (setupTeams || fixedSideMode(setupMapId) ? teamChip(0, true) : '') +
        `<span class="you">${t('comms.you')}</span></div>`;
    } else {
      // Кнопка строки гоняет место по кругу «выкл → слабый → сильный» (AIDIFF-1) —
      // подпись называет ИМЕННО то, что будет играть, а не «вкл/выкл»: иначе выбранная
      // сложность не видна, и игрок не знает, кого позвал.
      const aiOn = isAiRole(role);
      const strong = role === 'ai-strong';
      const label = strong ? t('setup.ai.strong') : aiOn ? t('setup.ai.weak') : t('setup.off');
      h +=
        `<div class="srow ${aiOn ? '' : 'off'}"><span class="dot" style="background:${m.color};color:${m.color}"></span>` +
        `<span class="nm">${house}</span>` +
        ((setupTeams || fixedSideMode(setupMapId)) && aiOn ? teamChip(i, false) : '') +
        `<button class="stog ${aiOn ? 'ai' : ''}${strong ? ' strong' : ''}" data-slot="${i}" title="${esc(t('setup.ai.hint'))}">${label}</button></div>`;
    }
  }
  setupSlotsEl.innerHTML = h;
}

/** Выбор карты — сегментами (UIX-16.1): варианты видны без раскрытия списка. */
function renderSetupMaps(): void {
  setupMapsEl.innerHTML = MAP_IDS.map(
    (id) =>
      `<button class="smapchip btn-second${id === setupMapId ? ' on' : ''}" type="button" data-map="${id}" ` +
      `aria-pressed="${id === setupMapId}">${esc(game.mapLabel(id))}</button>`,
  ).join('');
}

function renderSetup(): void {
  // Сетевой режим прячет решения сервера и показывает шапку партии (класс `net` в
  // `prototype/styles/`).
  setupEl.classList.toggle('net', !!netSetup);
  renderSetupMaps();
  $('setup-map-info').textContent = t(
    setupMapId === 'duel-1' ? 'setup.map.duel-1-info'
      : setupMapId === 'ffa-4' ? 'setup.map.ffa-4-info'
      : setupMapId === 'ffa-14' ? 'setup.map.ffa-14-info'
      : setupMapId === 'ffa-20' ? 'setup.map.ffa-20-info'
      : setupMapId === 'ffa-50' ? 'setup.map.ffa-50-info'
      : setupMapId === 'team-2v2' ? 'setup.map.team-2v2-info'
      : setupMapId === 'team-3v3' ? 'setup.map.team-3v3-info'
      : setupMapId === 'frontier-100'
      ? 'setup.map.frontier-legacy-info'
      : isFrontier(setupMapId)
        ? 'setup.map.frontier-info'
        : 'setup.map.nexus-info',
  );
  setupEl.classList.toggle('random-spawn', !!netSetup?.randomSpawn);
  if (!netSetup?.randomSpawn) renderSetupMap();
  renderSetupSlots();
  renderSetupCouncil();
  for (const c of Array.from(setupSpeedEl.querySelectorAll('[data-spd]')))
    c.classList.toggle('on', Number((c as HTMLElement).dataset.spd) === setupSpeed);
  // Seat 1 (you) is always in, so the match can always launch — including with ZERO
  // rivals: a calm solo sandbox to read descriptions, learn the UI and test in peace
  // (the core never ends a one-player match — victory needs ≥2 active sides).
  // Сетевой режим (ENTRY-2): решения — в `decisions/entrySetup.ts`, здесь только показ.
  // Кнопка заперта, пока не выбран СВОБОДНЫЙ мир — пустой выбор отправил бы игрока на
  // сервер без места, и тот посадил бы куда-нибудь.
  if (netSetup) {
    const { free, worlds } = netSetup.offer;
    // Шапка партии — как её строка в обозревателе: карта, номер, и сколько мест свободно.
    setupSubEl.innerHTML =
      `<b>${esc(game.mapLabel(setupMapId))}</b><span class="mid">${esc(netSetup.matchId)}</span>` +
      `<span>${esc(t('setup.net.free', { n: free, m: worlds.length }))}</span>`;
    const ready = netSetup.randomSpawn ? free > 0 : netStartEnabled(slotForWorld(setupStart), worlds);
    setupGoEl.disabled = !ready;
    setupGoEl.textContent = t('seatpick.go');
    setupHintEl.textContent =
      free === 0
        ? t('seatpick.none-free')
        : netSetup.randomSpawn ? t('setup.random-spawn')
        : ready
          ? t('setup.home.pick', { home: homeName(setupStart) })
          : t('setup.map-hint');
    return;
  }
  const rivals = rivalCount(setupSlots);
  setupGoEl.disabled = false;
  setupGoEl.textContent = rivals === 0 ? t('setup.start.solo') : t('setup.start');
  setupHintEl.textContent = t(rivals === 0 ? 'setup.home.solo' : 'setup.home.pick', {
    home: homeName(setupStart),
  });
}

// Where the Setup screen's Back button returns to — the surface that opened it, so
// arriving from the hub goes back to the hub, not the raw identity card.
let setupReturn: 'welcome' | 'hub' = 'welcome';
// --- scientist council picker: your 2 research leaders, changed from the council row ----
// Окно живёт в `sciPick.ts` (REFM-18); здесь только проводка. Список выбранных —
// `setupScientists` — принадлежит сетапу (его читает старт матча), поэтому ходит хуками.
export let sciWin: HTMLElement;
const councilStock = createScientistClient(
  () => netSetup?.matchId ?? '',
  () => game.authorizedBase?.() ?? Promise.resolve(null),
  () => sciPick.render(),
);
function refreshCouncil(): void {
  detach('scientist collection', councilStock.refresh());
}
let setupCouncilEl: HTMLElement;
function renderSetupCouncil(): void {
  setupCouncilEl.innerHTML = sciCouncilRowHtml(setupScientists, data);
}
let sciPick: ReturnType<typeof initSciPick>;
const openSciPick = (): void => sciPick.open();

export function openSetup(from: 'welcome' | 'hub' = 'welcome'): void {
  detach('match creation access', refreshMatchCreation());
  saveSolo();
  if (!game.net()) game.halt();
  setupReturn = from;
  // Каждый заход начинается ОДИНОЧНЫМ: сетевой режим ставит `openSeatPicker`
  // сразу после этого вызова. Иначе брошенный сетевой заход утёк бы в следующую
  // одиночную схватку — тот же довод, что у чистого выбора в `seatJoin.ts`.
  councilStock.forget();
  netSetup = null;
  layoutSeed = Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
  // A cleared network choice must not seed a solo player without a house.
  if (!PLAYABLE_FACTIONS.includes(setupFaction)) setupFaction = 'azure';
  game.stopNetPoll();
  if (!isCurrentMap(setupMapId)) setupMapId = DEFAULT_MAP_ID;
  setupSlots = freshSetupSlots();
  setupTeams = false; // a fresh setup opens on the classic free-for-all
  setupSeatTeam = [...DEFAULT_TEAM_SIDES];
  setupStart = setupPreset().starts[0]!;
  // Re-consecrate the council each time setup opens, PRE-SEEDED with the recommended
  // newbie pair (командование «Куратор» + генералист «Полимат»): the first permanent
  // choice a new player faces must never be a wall of empty slots + a disabled button.
  // Окно совета больше не всплывает первым (UIX-16.1): пара видна строкой на экране, и
  // сменить её — нажать на эту строку. Guarded by presence so data edits degrade.
  setupScientists = ['overseer', 'polymath'].filter((id) => data.scientists[id]);
  // A lively default: ×1 wall-clock reads as a FROZEN screen to a newcomer, so the
  // setup opens on the last chosen multiplier (first launch: ×10). True real time
  // stays one tap away — the ×1 chip.
  const savedSpeed = Number(readLocal('void.setupSpeed'));
  setupSpeed = SETUP_SPEEDS.includes(savedSpeed) ? savedSpeed : 10;
  game.showConnect(false);
  setupEl.style.display = 'flex';
  $('setup-start').style.display = '';
  // SANDBOX — fenced hook. Each setup opens with the practice tools reset + unticked.
  if (!__PLAYER_BUILD__) {
    resetSandboxConfig();
    const sbx = $('setupsandbox') as HTMLInputElement | null;
    if (sbx) sbx.checked = false;
  }
  renderSetup();
}

export function buildSetupConfig(): SetupConfig {
  // Seats play the HOUSES assigned at setup (H3): you = setupFaction, AI = the rest.
  // Seat name follows the house (its canonical data name); color stays per-seat.
  const fids = seatFactionIds();
  // Кто реально играет и с какого мира стартует — `setupSeats.ts` (REFM-160): место 0
  // всегда твоё, AI-места забирают кандидатов по порядку мимо выключенных, свой мир из
  // кандидатов уже исключён, а закончившиеся кандидаты останавливают раздачу.
  const seats: SeatConfig[] = assignSeats(
    setupSeatCount(),
    setupSlots,
    setupStart,
    setupPreset().starts,
  ).map(({ index: i, start }) => {
    const m = game.seats[i]!;
    return {
      id: m.id,
      name: seatHouseName(fids[i]!, m.name, i),
      faction: fids[i]!,
      start,
      ai: i !== 0,
      ...(setupMapId === 'duel-1' ? { team: i === 0 ? 'A' : 'B' }
        : fixedSideMode(setupMapId) ? { team: teamForStart(setupMapId, start) }
        : setupTeams && setupMapId !== 'ffa-4' ? { team: setupSeatTeam[i] } : {}),
    };
  });
  // Carry the player's division templates + hero roster into the match (deep-cloned).
  return {
    mapId: setupMapId,
    ...(layoutSeed ? { layoutSeed } : {}),
    seats,
    ...(setupScientists.length ? { scientists: [...setupScientists] } : {}),
    heroSkillPresets: readHeroPresets(heroPresetKey(game.serverBase?.(), game.nick())),
    heroes: setupHeroes.map((h) => ({
      name: heroName(h),
      grade: h.grade,
      abilities: [...h.abilities],
    })),
    ships: setupShips.map((l) => ({ hull: l.hull, modules: [...l.modules] })),
  };
}

/** Гид по первому матчу (ONB-2) готовит свою партию: дуэльную карту без соперников и
 *  предсказуемый родной мир и совет, независимо от предыдущей партии. */
export function prepareGuidedSetup(): void {
  setupMapId = GUIDE_MAP;
  setupSlots = ['human', 'off']; // no rivals — a safe, calm sandbox
  setupStart = setupPreset().starts[0]!; // a deterministic homeworld
  setupFaction = 'azure';
  setupScientists = ['overseer', 'polymath'].filter((id) => data.scientists[id]);
  setupTeams = false;
}

/** Сетевой вход (ENTRY-2): экран уже открыт `openSetup('hub')`, карта и места пришли от
 *  сервера. Опрос мест заводит вызывающий. */
export function enterNetSetup(matchId: string, mapId: MapId | undefined, offer: EntryOffer, seed?: string, randomSpawn = false): void {
  layoutSeed = seed;
  setupMapId = mapPreset(mapId).id;
  netSetup = { matchId, offer, randomSpawn };
  setupScientists = ['overseer'];
  councilStock.forget();
  refreshCouncil();
  if (!setupHouseIds().includes(setupFaction)) setupFaction = '';
  // Стартовый мир не подставляем: правило 4 `entrySetup.ts` — кнопка заперта, пока
  // игрок сам не ткнул в свободный мир. Иначе выбор превратился бы в пожелание.
  setupStart = '';
  renderSetup();
}

/** Свежий список мест от опроса. Занятый выбранный мир СБРАСЫВАЕТ выбор, а не переезжает
 *  на соседний (`reconcileSelection`). Если экран уже не сетевой, ответ опоздал — его
 *  отбрасывают. */
export function updateNetOffer(matchId: string, offer: EntryOffer): void {
  if (!netSetup || netSetup.matchId !== matchId) return;
  netSetup = { ...netSetup, offer };
  const houseLost = !!setupFaction && !setupHouseIds().includes(setupFaction);
  if (houseLost) setupFaction = '';
  const fate = reconcileSelection(slotForWorld(setupStart), netSetup.offer.worlds);
  if (fate.kind === 'lost') {
    setupStart = '';
    renderSetup();
    setupHintEl.textContent = t('seatpick.lost');
    return;
  }
  renderSetup();
  if (houseLost) setupHintEl.textContent = t('acc.house-unavailable');
}

/** Выбрать стартовый мир тапом, щелчком или с клавиатуры. */
function pickStart(pick: string): void {
  if (netSetup?.randomSpawn || !setupCandidateIds().includes(pick)) return;
  // Занятый мир виден, но не выбирается (`entrySetup.ts`, правило 2). Молча
  // проигнорировать тап нельзя — это выглядит как непрожатая кнопка, поэтому говорим,
  // что случилось.
  if (worldTaken(pick)) {
    setupHintEl.textContent = t('seatpick.lost');
    return;
  }
  setupStart = pick;
  renderSetup();
}

/** Поднять экран: хуки игры, элементы, окно совета и обработчики. Зовётся из `main.ts`
 *  один раз. */
export function initSetupScreen(host: SetupScreenHost): void {
  game = host;
  setupEl = $('setup');
  setupMapEl = $('setupmap');
  setupMapsEl = $('setupmaps');
  setupLegendEl = $('setuplegend');
  setupSubEl = $('setup-sub');
  setupSlotsEl = $('setupslots');
  setupFactionsEl = $('setupfactions');
  setupSpeedEl = $('setupspeed');
  setupHintEl = $('setuphint');
  setupGoEl = $('setupgo') as HTMLButtonElement;
  setupSlots = freshSetupSlots();
  sciWin = $('scipick');
  setupCouncilEl = $('setupcouncil');
  sciPick = initSciPick({
    root: () => sciWin,
    body: () => $('scipickbody'),
    data: () => data,
    branchLabel,
    stock: () => netSetup ? councilStock.state() : undefined,
    retry: refreshCouncil,
    chosen: () => setupScientists,
    setChosen: (ids) => {
      setupScientists = ids;
      // Строка настройки идёт следом за КАЖДЫМ выбором, а не за закрытием окна: Back
      // закрывает окно мимо кода окна (лестница `BACK_LAYERS`), так что «дорисую при
      // закрытии» разошлось бы с состоянием ровно на этом пути.
      renderSetupCouncil();
    },
  });
  setupCouncilEl.addEventListener('click', openSciPick);

  setupMapsEl.addEventListener('click', (ev) => {
    const id = (ev.target as Element).closest('[data-map]')?.getAttribute('data-map');
    if (!id || netSetup || !MAP_IDS.some((value) => value === id)) return;
    if (id === setupMapId) return;
    setupMapId = mapPreset(id).id;
    setupSlots = freshSetupSlots();
    setupTeams = false;
    setupStart = setupPreset().starts[0]!;
    renderSetup();
  });
  setupSlotsEl.addEventListener('change', (ev) => {
    const input = ev.target as HTMLInputElement;
    if (input.id !== 'setup-bot-count') return;
    const count = Math.max(0, Math.min(setupSeatCount() - 1, Math.floor(Number(input.value) || 0)));
    setupSlots = Array.from({ length: setupSeatCount() }, (_, i) =>
      i === 0 ? 'human' : i <= count ? 'ai' : 'off',
    );
    renderSetup();
  });

  setupMapEl.addEventListener('click', (ev) => {
    const direct = (ev.target as Element).closest('[data-cand]');
    let pick: string | null = direct?.getAttribute('data-cand') ?? null;
    if (!pick) {
      // The candidate circles are ~8px on a phone — a near miss still counts.
      // Перевод тапа в координаты viewBox и радиус снапа — `setupMap.ts` (REFM-126,
      // правила 4–5): SVG растянут с `preserveAspectRatio=meet`, и в экранных пикселях
      // снап промахивался бы тем сильнее, чем сильнее вытянуто окно. Ближайший кандидат —
      // `pointerPick.ts`, тот же поиск, что и на карте матча.
      const at = viewBoxPoint(
        setupMapEl.getBoundingClientRect(),
        (setupMapEl as unknown as SVGSVGElement).viewBox.baseVal,
        ev.clientX,
        ev.clientY,
      );
      if (at) {
        const hit = nearestHit(
          setupCandidateIds().flatMap((id) => {
            const n = setupPreset().nodes.find((m) => m.id === id);
            return n ? [n] : [];
          }),
          (n) => n,
          at.x,
          at.y,
          SNAP_REACH,
        );
        pick = hit?.id ?? null;
      }
    }
    if (pick) pickStart(pick);
  });
  // Список стартовых миров ушёл (UIX-16.1): он повторял карту. Клавиатуре карта отвечает
  // сама — кружки стартов в порядке Tab, Enter и пробел выбирают мир.
  setupMapEl.addEventListener('keydown', (ev) => {
    const key = (ev as KeyboardEvent).key;
    if (key !== 'Enter' && key !== ' ') return;
    const pick = (ev.target as Element).closest('[data-cand]')?.getAttribute('data-cand');
    if (!pick) return;
    ev.preventDefault();
    pickStart(pick);
    // Кружки перерисованы — фокус возвращается на выбранный мир, а не теряется.
    (setupMapEl.querySelector(`[data-cand="${CSS.escape(pick)}"]`) as SVGElement | null)?.focus();
  });
  setupFactionsEl.addEventListener('click', (ev) => {
    const fp = (ev.target as Element).closest('[data-fpick]');
    if (!fp) return;
    const pick = fp.getAttribute('data-fpick');
    if (pick && setupHouseIds().includes(pick)) setupFaction = pick;
    renderSetup();
  });
  setupSlotsEl.addEventListener('click', (ev) => {
    if ((ev.target as Element).closest('[data-teamtog]')) {
      if (isCurrentMap(setupMapId)) return;
      setupTeams = !setupTeams;
      renderSetup();
      return;
    }
    if ((ev.target as Element).closest('[data-setuphelp]')) {
      setupHelp = !setupHelp;
      renderSetup();
      return;
    }
    const ts = (ev.target as Element).closest('[data-teamseat]');
    if (ts) {
      if (isCurrentMap(setupMapId)) return;
      const i = Number(ts.getAttribute('data-teamseat'));
      if (i > 0) setupSeatTeam[i] = setupSeatTeam[i] === 'A' ? 'B' : 'A'; // you (0) are locked to A
      renderSetup();
      return;
    }
    const t = (ev.target as Element).closest('[data-slot]');
    if (!t) return;
    const i = Number(t.getAttribute('data-slot'));
    if (i <= 0 || i >= setupSeatCount()) return;
    setupSlots[i] = isCurrentMap(setupMapId)
      ? setupSlots[i] === 'ai-strong' ? 'ai' : 'ai-strong'
      : nextSeatRole(setupSlots[i]!); // выкл → слабый → сильный → выкл
    renderSetup();
  });
  setupSpeedEl.addEventListener('click', (ev) => {
    const t = (ev.target as Element).closest('[data-spd]');
    if (!t) return;
    setupSpeed = Number(t.getAttribute('data-spd'));
    writeLocal('void.setupSpeed', String(setupSpeed));
    renderSetup();
  });
  setupGoEl.addEventListener('click', () => {
    // В сетевом режиме экран не запускает матч — он отдаёт выбор входу в партию, а мир
    // приходит от сервера. Вход идёт в ЭТОЙ странице, как возвращение в свою партию: раньше
    // здесь был переход по адресу, и игра загружалась заново отдельной страницей поверх
    // меню (плейтест 2026-10-17). Экран прячет вход в партию (`enter` в `main.ts`); до
    // впуска кнопка заперта, чтобы второе нажатие не звонило второй раз.
    if (netSetup) {
      const slot = slotForWorld(setupStart);
      if (netSetup.randomSpawn ? !netSetup.offer.free : !slot) return; // кнопка и так заперта, но выбор мог протухнуть между рендерами
      game.stopNetPoll();
      (setupGoEl as HTMLButtonElement).disabled = true;
      game.joinMatch(netSetup.matchId, slot ?? undefined, setupFaction || undefined, setupScientists);
      return;
    }
    const sandbox = !__PLAYER_BUILD__ && ($('setupsandbox') as HTMLInputElement).checked;
    if (!sandbox && askReplace()) return;
    game.startMatch(buildSetupConfig());
  });
  $('setupcancel').addEventListener('click', () => {
    setupEl.style.display = 'none';
    // Опрос мест живёт, пока открыт сетевой экран (ENTRY-2, правило 5). До REFM-217 «Назад»
    // его не гасил, и хаб переспрашивал места брошенной партии каждые пять секунд.
    game.stopNetPoll();
    if (setupReturn === 'hub') game.openHub();
    else game.showConnect(true);
  });
}
