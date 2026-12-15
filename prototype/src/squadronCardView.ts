/**
 * КАРТОЧКА ЭСКАДРЫ НА СТОЯНКЕ (концепт «Управление эскадрой», заказ владельца 2026-11-08) —
 * та же вёрстка, что у эскадры в воздухе (`aloftPanelHtml`): имя, строка «где стоит и можно
 * ли лететь», состав, ряд приказов. Открывается тапом по значку ангара на карте.
 *
 * Что предлагать, решают `squadronPanel.ts` (кнопки ангара) и `decisions/hangarBadge.ts`
 * (строка состояния); здесь только разметка. Кнопки шлют те же действия, что и ангар в
 * «i» мира (`wingstrike`, `wingpatrol`…): у приказа одно имя и один обработчик, где бы
 * ни стояла кнопка. Кнопка есть, только если ядро примет приказ прямо сейчас.
 *
 * Строка «Ещё здесь» — остальные эскадры той же базы: тап по имени выделяет её, а пока
 * взведено слияние, имя становится «сюда».
 */
import type { Action, GameState, Planet, Squadron } from '../../packages/shared-core/src/index';
import { fleetShuttleBay, hasMissiles, MISSILE_SALVO } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import { parkedState } from '../../decisions/hangarBadge';
import {
  loadGate,
  parkedSquadronGates,
  unloadGate,
  type OrderGate,
} from '../../decisions/orderGate';
import { fleetCallsign } from './fleetName';
import { esc, fmtEta } from './format';
import { data, loadShuttle, unloadShuttle } from './game';
import {
  dockedCarrier,
  fleetHangar,
  hasHangar,
  planetHangar,
  type HangarView,
} from './hangarPanel';
import { squadMerge } from './interaction';
import { squadronRelocateSpots } from './mapAim';
import { ownerColor } from './mapPalette';
import { cardHeader } from './panelKit';
import { worldName } from './planetName';
import { HOUR } from './time';
import { gatedOrder, wingOrder, wingOrdersHtml, type WingOrder } from './wingOrders';
import { liveTimerHtml } from './liveTimers';
import { squadronTilesHtml } from './squadronTiles';
import {
  mergeTargets,
  SQUADRON_KIND_KEY,
  squadronCallsignOf,
  squadronCards,
  type SquadronCard,
} from './squadronPanel';

/** Что карточке нужно от игры. */
export interface SquadronCardDeps {
  world: GameState;
  me: string;
}

/** Где стоит эскадра: порт мира или трюм своего носителя. */
type Spot =
  | { kind: 'port'; planet: Planet; view: HangarView }
  | { kind: 'hold'; fleetId: string; view: HangarView };

function spotOf(s: GameState, me: string, id: string): Spot | null {
  for (const p of Object.values(s.planets)) {
    if (p.owner !== me || !(p.hangar ?? []).some((q) => q.id === id)) continue;
    const view = planetHangar(p, data, s);
    return view ? { kind: 'port', planet: p, view } : null;
  }
  for (const f of Object.values(s.fleets)) {
    if (f.owner !== me || !(f.hangar ?? []).some((q) => q.id === id)) continue;
    const view = fleetHangar(f, data, s);
    return view ? { kind: 'hold', fleetId: f.id, view } : null;
  }
  return null;
}

/** Где в тексте встанет срок заправки — знак, которого нет ни в одной локали. */
const LEFT = '\u0001';

/** Можно ли лететь: «готова», «заправка 25м», «носитель в бою» (`hangarBadge.ts`,
 *  правило 5). Срок заправки — на месте {@link LEFT}; `readyAt` — когда он кончится. */
function stateText(
  spot: Spot,
  sq: Squadron | undefined,
  deps: SquadronCardDeps,
): { text: string; readyAt?: number } {
  const boarding = sq && spot.view.boarding?.get(sq.id);
  if (boarding !== undefined) return { text: `${t('map.transfer.load')} ${LEFT}`, readyAt: boarding };
  const st = parkedState(spot.view.blocked, sq?.readyAt, deps.world.time);
  // Ракеты не заправляются: им важно одно — не в бою ли база.
  if (sq && hasMissiles(sq, data))
    return { text: t(st.kind === 'busy' ? 'side.squad.busy' : 'side.missile.ready') };
  if (st.kind === 'busy') return { text: t('side.squad.busy') };
  if (st.kind === 'ready') return { text: t('side.squad.ready') };
  return { text: t('side.squad.refuel', { left: LEFT }), readyAt: st.readyAt };
}

/** То же разметкой: срок — живой отсчёт. */
function stateHtml(spot: Spot, sq: Squadron | undefined, deps: SquadronCardDeps): string {
  const { text, readyAt } = stateText(spot, sq, deps);
  return readyAt === undefined ? esc(text) : esc(text).replace(LEFT, liveTimerHtml(readyAt));
}

/** Строка под именем (разметка): где стоит и можно ли лететь. */
function statusLineHtml(spot: Spot, deps: SquadronCardDeps, sq: Squadron | undefined): string {
  const where =
    spot.kind === 'port'
      ? t('side.squad.port', { name: worldName(deps.world, spot.planet.id) })
      : t('side.squad.hold', { name: fleetCallsign(spot.fleetId) });
  return `${esc(where)} · ${stateHtml(spot, sq, deps)}`;
}

function squadronOf(spot: Spot, deps: SquadronCardDeps, id: string): Squadron | undefined {
  const hangar =
    spot.kind === 'port' ? spot.planet.hangar : deps.world.fleets[spot.fleetId]?.hangar;
  return hangar?.find((q) => q.id === id);
}

/** Строка состояния своей эскадры на стоянке (разметка с живым отсчётом) — та же, что
 *  под именем в её карточке; `null` — такой эскадры на стоянке нет. Её же читает список
 *  «◇ Авиация». */
export function parkedStatusHtml(id: string, deps: SquadronCardDeps): string | null {
  const spot = spotOf(deps.world, deps.me, id);
  if (!spot) return null;
  return statusLineHtml(spot, deps, squadronOf(spot, deps, id));
}

/** Строка эскадры в списке «Выберите объект»: сколько бортов и можно ли лететь. Где она
 *  стоит, список не повторяет: его открыл тап по этому самому месту. */
export function parkedPickText(id: string, deps: SquadronCardDeps): string | null {
  const spot = spotOf(deps.world, deps.me, id);
  const sq = spot && squadronOf(spot, deps, id);
  if (!spot || !sq) return null;
  // Простой текст (его экранирует вызывающий): срок — остаток на момент мира.
  const { text, readyAt } = stateText(spot, sq, deps);
  const left = readyAt === undefined ? '' : fmtEta((readyAt - deps.world.time) / HOUR);
  return `${boardsText(sq)} · ${text.replace(LEFT, left)}`;
}

function boardsText(sq: Squadron): string {
  return t('avia.ships', { n: sq.units.reduce((n, st) => n + st.count, 0) });
}

/** Носитель ли флот: у него есть трюм под шаттлы, занят он или нет. Тот же источник, что у
 *  ангара (`fleetHangar`): трюм дают и корпуса, и модули — у корабля героя он модульный. */
const carries = (f: GameState['fleets'][string], s: GameState): boolean =>
  hasHangar(fleetHangar(f, data, s));

/** Перегрузка ЭТОЙ эскадры между портом и своим носителем у мира. Ядро возит соединение
 *  целиком; кнопка видна, когда носитель у мира есть, а мешающее условие — бой, путь, второй
 *  носитель, нехватка мест — называет нажатие (`decisions/orderGate.ts`). */
function transferOrder(spot: Spot, card: SquadronCard, deps: SquadronCardDeps): WingOrder | null {
  const s = deps.world;
  let gate: OrderGate;
  if (spot.kind === 'port') {
    const mine = Object.values(s.fleets).filter(
      (f) => f.owner === deps.me && f.location === spot.planet.id && carries(f, s),
    );
    // Кандидаты ядра (`dockedCarrier`): стоят, не в бою, с местом в трюме. Причина «флотов
    // несколько» — только среди них: занятый или полный флот у мира грузу не мешает.
    const idle = mine.filter((f) => !f.movement && !f.battleId && fleetShuttleBay(f, data) > 0);
    const ship = dockedCarrier(idle, spot.planet.id, deps.me, data);
    const hold = ship ? fleetHangar(ship, data, s) : null;
    // Свободного нет — объясняем по первому флоту с трюмом: бой, путь или полный трюм.
    const busy = idle.length === 0 ? mine[0] : undefined;
    gate = loadGate({
      carriers: idle.length > 1 ? idle.length : mine.length > 0 ? 1 : 0,
      carrierBattle: !!busy?.battleId,
      carrierMoving: !!busy?.movement,
      need: card.places,
      free: hasHangar(hold) ? hold.free : 0,
    });
    return gatedOrder('load', 'sqload', card.id, gate);
  }
  const f = s.fleets[spot.fleetId];
  if (!f) return null;
  const at = f.location ? s.planets[f.location] : undefined;
  gate = unloadGate({
    battle: !!f.battleId,
    moving: !!f.movement,
    atOwnWorld: !!at && at.owner === deps.me,
    port: !!at && hasHangar(planetHangar(at, data)),
  });
  return gatedOrder('unload', 'squnload', card.id, gate);
}

/** Факты стоянки для ворот приказов (`decisions/orderGate.ts`): бой базы, остаток заправки
 *  строкой, куда лететь, с кем сливаться и чем отделять. */
function parkedGates(spot: Spot, card: SquadronCard, deps: SquadronCardDeps) {
  const sq = squadronOf(spot, deps, card.id);
  const from = spot.kind === 'port' ? { planetId: spot.planet.id } : { fleetId: spot.fleetId };
  const now = deps.world.time;
  return parkedSquadronGates({
    missiles: card.missiles,
    baseBattle: spot.view.blocked === 'busy',
    refuelLeft: card.refuelAt === null ? null : fmtEta((card.refuelAt - now) / HOUR),
    patrolKind: card.patrolKind,
    cargo: card.cargo.length > 0,
    relocateSpots: sq ? squadronRelocateSpots(sq, from).length : 0,
    machines: card.machines,
    mixedCargo: new Set(card.cargo.map((c) => c.unit)).size > 1,
    mergePartners: mergeTargets(spot.view, card.id, data).length,
    mergeReady: mergeTargets(spot.view, card.id, data, now).length,
  });
}

/** Карточка своей эскадры на стоянке; `null` — такой эскадры у места больше нет. */
export function parkedSquadronHtml(id: string, deps: SquadronCardDeps): string | null {
  const spot = spotOf(deps.world, deps.me, id);
  if (!spot) return null;
  const from = spot.kind === 'port' ? { planetId: spot.planet.id } : { fleetId: spot.fleetId };
  const cards = squadronCards(spot.view, {
    mine: true,
    data,
    relocate: (sq) => squadronRelocateSpots(sq, from).length > 0,
    now: deps.world.time,
  });
  const card = cards.find((c) => c.id === id);
  if (!card) return null;
  const cargo = card.cargo.reduce((n, c) => n + c.count, 0);
  const notes = [
    statusLineHtml(spot, deps, squadronOf(spot, deps, id)),
    ...(cargo > 0 ? [esc(t('side.wing.cargo', { n: cargo }))] : []),
    ...(card.hull !== null ? [esc(t('side.wing.hull', { p: card.hull }))] : []),
    ...(card.hold ? [esc(t('side.wing.holding'))] : []),
  ];
  const title = `${t(SQUADRON_KIND_KEY)} «${card.name}»`;
  let h =
    // Точки строки состояния — с пробелами и на ПК: «В порту Бета · готова» читается
    // словами, а сжатое «Бета·вылетов» слипалось (тест владельца 2026-11-15).
    cardHeader(ownerColor(deps.me), title, '', { subLive: notes.join(' · ') }) +
    squadronTilesHtml(card.stacks, card.cargo, deps.world.players[deps.me]?.faction);
  if (spot.view.boarding?.has(id)) return h + siblingsHtml(spot.view, id, false, deps.world.time);
  // Ворота приказов (`decisions/orderGate.ts`): приказ, которого у эскадры нет, скрыт; тот,
  // что есть, но сейчас не пройдёт, виден помеченным, и нажатие называет причину.
  const gates = parkedGates(spot, card, deps);
  const merging = squadMerge?.from === card.id;
  const salvo = Math.min(MISSILE_SALVO, card.machines);
  const mergeOrder = gatedOrder('merge', 'wingmerge', id, gates.merge);
  const orders = [
    gatedOrder('launch', 'msllaunch', id, gates.launch),
    salvo > 1 && gatedOrder('salvo', 'mslsalvo', id, gates.launch, { n: salvo }),
    gatedOrder('strike', 'wingstrike', id, gates.strike),
    gatedOrder('patrol', 'wingpatrol', id, gates.patrol),
    gatedOrder('relocate', 'wingrelocate', id, gates.relocate),
    transferOrder(spot, card, deps),
    gatedOrder('split', 'wingsplit', id, gates.split),
    // Слияние взведено — плитка горит, повторное нажатие его снимает.
    mergeOrder && { ...mergeOrder, on: merging },
    // Держит патруль и ждёт дома заправки: плитка горит, нажатие отпускает.
    card.hold && wingOrder('keep', 'wingrelease', id, true),
  ];
  h += wingOrdersHtml(orders, id);
  h += siblingsHtml(spot.view, card.id, merging, deps.world.time);
  return h;
}

/** «Ещё здесь»: остальные эскадры базы отдельным блоком плиток — не в ряду приказов, где
 *  имя соседки читалось как ещё один приказ. Плитка — тот же «◇», что на значке ангара, имя
 *  и число бортов; тап выделяет соседку. Пока взведено слияние — плитки тех, куда слить. */
function siblingsHtml(view: HangarView, id: string, merging: boolean, now: number): string {
  const others = view.squadrons.filter((sq) => sq.id !== id && sq.units.some((st) => st.count > 0));
  if (others.length === 0) return '';
  const into = merging ? new Set(mergeTargets(view, id, data, now)) : new Set<string>();
  const tiles = others
    .map((sq) => {
      const [act, mark] = into.has(sq.id) ? ['wingmergeto', '⛬'] : ['sqpick', '◇'];
      return (
        `<button type="button" class="btn-second wing-sib${act === 'wingmergeto' ? ' into' : ''}" data-act="${act}" data-arg="${esc(sq.id)}">` +
        `<span class="ws-name">${mark} ${esc(squadronCallsignOf(sq.id))}</span>` +
        `<span class="ws-sub">${esc(boardsText(sq))}</span></button>`
      );
    })
    .join('');
  const label = merging ? t('side.wing.merge.pick') : t('side.squad.siblings');
  return (
    `<div class="row aloft-acts wing-sibs">` +
    `<div class="fc-title wing-sibs-title"><b>${esc(label)}</b></div>${tiles}</div>`
  );
}

/** Приказ перегрузить эскадру `id`: из порта на свой носитель у причала (`up`) или из трюма
 *  в порт мира, где стоит носитель. `null` — перегружать некуда. */
export function squadronTransfer(s: GameState, me: string, id: string, up: boolean): Action | null {
  const spot = spotOf(s, me, id);
  if (!spot || spot.view.boarding?.has(id)) return null;
  const carrier =
    spot.kind === 'port'
      ? dockedCarrier(Object.values(s.fleets), spot.planet.id, me, data)?.id
      : spot.fleetId;
  const at = spot.kind === 'port' ? spot.planet.id : carrier && s.fleets[carrier]?.location;
  if (!carrier) return null;
  const fortress = at && s.planets[at]?.fortress ? at : undefined;
  return (up ? loadShuttle : unloadShuttle)(me, carrier, id, fortress);
}
