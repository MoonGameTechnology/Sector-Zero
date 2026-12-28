import { inVeil, isBlindVeil, lensFactor, nearestOf, publicProvinces } from './exploration';
import { markUntil, projectPursuit } from './pursuit';
import type { OnSignal } from './radarSignals';
import { projectMarketHistory } from './marketHistory';
import { projectTreaties } from './treaties';
import { projectSessionFactions } from './sessionFactions';
import { buildingLevel, type GameData, type UnitDef } from '../data/schemas';
import { observedSwarm } from './swarmIntel';
import { peekValues } from '../util/draft';
import { effectiveStat } from '../util/loadout';
import { recordValues } from '../util/records';
import { isForkSite } from './forkSite';
import { withLandmarks } from './landmarks';
import { spyStands, trackingFleet } from './spyKnowledge';
import { getStance, hasMapShare, offerInvolves } from './diplomacy';
import { laneIsPublic } from './corridor';
import { fleetNodeAt, fleetPositionAt } from './fleetPosition';
import { hideSquadronPlans } from './shuttle';
import { patrolRadarCircles, patrolRadarSources } from './patrolRadar';
export { visibleOrdnance } from './ordnance';
import { projectOrdnance, inRadius, isMissileFleet, rocketMineModule } from './ordnance';
import { cloakedReach, eyeReach, fleetCloak } from './cloak';
import { fleetSightBonus } from './fleetSight';
import { visibleMinefields, isMineFleet, mineDetectionRange, mineFleetVisible } from './minefields';
import {
  airEmitters as foreignAirEmitters,
  hangingPatrolsSeen,
  liveStacks,
  sortiesInSight,
  type AircraftView,
  type SeenSortie,
} from './aircraftSight';
import { detectSignals, fleetSignalStrength, type RadarSource, type SignalEmitter, type SignatureContact } from './radarSignals';
import { coverageInCircles, withProjectedSensors, type Coverage, type SightCircle } from './sensorView';
export type { Coverage, SightCircle } from './sensorView';
export { fleetSightBonus } from './fleetSight';
export type { SignatureContact, SignatureSize } from './radarSignals';
import type { DomainEvent } from '../action/types';
import type {
  Battle,
  BattleId,
  Fleet,
  FleetId,
  GameState,
  Planet,
  PlanetId,
  PlayerId,
  ScheduledEvent,
  SeenPatrol,
  SightRules,
  TempLane,
  UnitStack,
} from './gameState';

/** A scheduled event belongs to a player when it clearly references their own planet,
 *  fleet, or is owner-tagged for them. Used to keep a player's OWN pending construction /
 *  production / arrivals in their view (the client renders the build queue + ETAs from
 *  them) while every enemy timer stays hidden. */
function scheduledOwnedBy(event: ScheduledEvent, viewerId: PlayerId, state: GameState): boolean {
  const raw = event.payload;
  const p = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  // An event that names its player (`owner`, or `playerId` as on `technology.complete` and
  // `construction.complete`) belongs to that player ALONE. The planet/fleet fallback below
  // answers «who owns it NOW», so a world captured mid-build would hand its new owner the
  // previous owner's pending order (unit, count, loadout) — the tag wins over the location.
  if ('owner' in p || 'playerId' in p) return p.owner === viewerId || p.playerId === viewerId;
  if (typeof p.planetId === 'string' && state.planets[p.planetId]?.owner === viewerId) return true;
  if (typeof p.fleetId === 'string' && state.fleets[p.fleetId]?.owner === viewerId) return true;
  return false;
}

/**
 * Fog of war as a SECURITY boundary (docs/modulesystem.md, deep-technical-roadmap
 * §6). `visibleState` is a pure projection the server runs before sending state
 * to a client: it physically removes everything `viewerId` may not see, so a
 * tampered client has no hidden data to reveal — not "send all, hide on the
 * client". It never feeds back into the reducer (determinism is untouched); it
 * is a read-only view.
 *
 * This is the first brick (current-visibility + radar signatures). Persistent
 * memory of last-seen state (variant B) layers on top in a follow-up.
 */

/**
 * Общие радиусы зрения ядра — у матча без своих чисел в режиме (решение владельца
 * 2026-09-24: «круги везде», «единый радиус»). Подобраны по основной карте (nexus:
 * ближайший сосед ~80, линия ~119): мир видит ближнее кольцо соседей, флот — узел, в
 * котором стоит, и почти ничего в пути. Разведка дальше — радаром: массив в мире
 * (240/330/420), радарный корабль или модуль, разведдрон.
 *
 * До этого свой мир раскрывал соседей ПО ЛИНИЯМ на любом расстоянии, а флот — ближайший
 * к нему узел, хоть на середине длинной линии. Граница обзора при этом рисовалась
 * кругами радара, и мир за ней светился, а мир рядом без линии — нет.
 */
export const DEFAULT_SIGHT: Readonly<SightRules> = { world: 120, fleet: 40, radarScale: 1 };

/** Радиусы зрения матча: его собственные (`state.sight`, из режима) или общие. Сломанные
 *  числа (не конечные, отрицательные, нулевой масштаб) читаются как общие целиком — карта
 *  не должна ослепнуть или прозреть от опечатки в данных. */
export function sightRulesOf(state: Pick<GameState, 'sight'>): Readonly<SightRules> {
  const s = state.sight;
  const ok = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const kindsOk = (k: unknown): boolean =>
    k === undefined || (!!k && typeof k === 'object' && Object.values(k).every(ok));
  return s && ok(s.world) && ok(s.fleet) && ok(s.radarScale) && s.radarScale > 0 && kindsOk(s.byKind)
    ? s
    : DEFAULT_SIGHT;
}

/** Базовый обзор своего мира: число его вида провинции (`byKind`) или общее `world`. Вид
 *  ищется только среди СОБСТВЕННЫХ ключей таблицы: `__proto__` или `constructor` в данных
 *  не должен прочитаться как обзор. */
export function worldSightOf(rules: Readonly<SightRules>, kind: string | undefined): number {
  const own = rules.byKind;
  return kind !== undefined && own && Object.prototype.hasOwnProperty.call(own, kind)
    ? own[kind]!
    : rules.world;
}

/** A radar projects TWO concentric ranges: it catches coarse signatures out to its
 *  full reach, and fully identifies contacts within the inner half of that reach
 *  (close contacts are resolved; far ones are just blips). */
const IDENTIFY_REACH_FRACTION = 0.5;

/** The state as one player may see it: a filtered `GameState`, the radar
 *  contacts that stand in for fleets detected but not identified, and the ids of
 *  worlds shown from memory (greyed "last known", variant B). */
export type VisibleState = GameState & {
  signatures: SignatureContact[];
  remembered: PlanetId[];
};

/**
 * Radar reach one stack projects: the hull's OWN dish plus what its installed
 * modules add.
 *
 * The two live in different places on purpose, and that is the whole subtlety:
 * `UnitDef.radarRange` is a top-level field, while a module's delta lands in the
 * `stats` bag. `effectiveStats` seeds itself from `def.stats` — which carries no
 * `radarRange` — so what it returns for that key IS the module sum. They add up;
 * neither shadows the other.
 *
 * (Before this, radar was read straight off `def.radarRange`, so a radar module
 * was bought, priced and displayed — and changed nothing.)
 */
export function stackRadarRange(
  def: UnitDef,
  stack: Pick<UnitStack, 'modules'>,
  data: GameData,
): number {
  return def.radarRange + (effectiveStat(def, stack, data, 'radarRange') ?? 0);
}

/** Radar reach (distance, in map units) a fleet projects, from its loudest radar-ship.
 *  Exported so the client draws the same circle the fog computes — a second copy of
 *  this rule is how a module silently stops counting on one side of the wire. */
export function fleetRadarRange(fleet: Pick<Fleet, 'units'>, data: GameData): number {
  let reach = 0;
  for (const stack of fleet.units) {
    const def = data.units[stack.unit];
    if (def && stack.count > 0) reach = Math.max(reach, stackRadarRange(def, stack, data));
  }
  return reach;
}

/** A fleet's CONTINUOUS map position right now — the shared interpolation
 *  (`state/fleetPosition.ts`) evaluated at `state.time`, so a fleet's sensor
 *  reach tracks the SHIP, not its destination. */
function fleetPosition(state: GameState, fleet: Fleet): { x: number; y: number } | null {
  return fleetPositionAt(state, fleet, state.time);
}

/** The node a fleet is NEAREST to right now — its anchor for graph-hop identify and
 *  for where its radar contact blips. Same shared interpolation, at `state.time`. */
function fleetNode(state: GameState, fleet: Fleet): PlanetId | null {
  return fleetNodeAt(state, fleet, state.time);
}

/** ECON-2 «блэкаут»: unpaid energy (the economy module's `arrears` marker) halves
 *  the owner's sensors and AA until the bill is coverable again. One constant for
 *  both surfaces (radar reach here, AA damage in orbital.ts) — a single balance knob. */
export const BLACKOUT_MULT = 0.5;

/** Viewer-wide radar-reach multiplier: ×(1 + Σ completed-tech `radarRangeBonus`
 *  + faction passive `radarRangeBonus`) — how technologies and factions extend
 *  every radar the player fields (A2). Data-driven; no data → ×1. An owner in
 *  energy `arrears` runs at `BLACKOUT_MULT` on top (ECON-2): unpaid grids dim
 *  every screen the player fields — deterministic state read, replays intact. */
function radarMultiplier(state: GameState, viewerId: PlayerId, data: GameData): number {
  const player = state.players[viewerId];
  if (!player) return 1;
  let bonus = data.factions[player.faction]?.passives.radarRangeBonus ?? 0;
  for (const id of player.technologies?.completed ?? []) {
    bonus += data.technologies[id]?.effects.radarRangeBonus ?? 0;
  }
  const mult = Math.max(0, 1 + bonus); // a (mis)configured negative pile-up darkens, never inverts
  return player.arrears?.includes('energy') ? mult * BLACKOUT_MULT : mult;
}

/** The players whose sensors feed `viewerId`'s screen: the viewer plus everyone they
 *  hold the `alliance` stance with — «общая видимость» for a союз / коалиция (in this
 *  model a coalition IS the alliance stance, see `victory.ts`). `pact`/`peace` do NOT
 *  share intel: a non-aggression treaty is not an intelligence treaty.
 *
 *  Deliberately the DIRECT neighbourhood, not victory's mutually-allied clique and not
 *  a connected component: sharing is pairwise. With A–B and B–C allied but A–C at war,
 *  B sees both sides' intel while A and C — who never agreed to anything — share
 *  nothing. A component would silently leak A's map to their enemy through B.
 *
 *  The viewer is always first, and the rest follow `state.players` order, so the union
 *  below is built in a fixed order (invariant #1: no order-dependent behaviour). Both
 *  ends of an `alliance` see each other (`getStance` is symmetric), so the sharing is
 *  mutual by construction. */
function visionBloc(state: GameState, viewerId: PlayerId): PlayerId[] {
  const bloc: PlayerId[] = [viewerId];
  for (const id of Object.keys(state.players)) {
    if (id === viewerId) continue;
    // MAPSHARE-1: карту делит и СОЮЗ, и отдельный договор об обмене картами. Второй
    // ортогонален лестнице стоек — его заключают и при мире, и при пакте, — но на
    // разведку действует ровно так же, поэтому вход в блок зрения один.
    if (getStance(state, viewerId, id) === 'alliance' || hasMapShare(state, viewerId, id)) {
      bloc.push(id);
    }
  }
  return bloc;
}

/** Дальность радара мира без множителей: лучший из его массивов по уровню. */
function worldRadarRaw(planet: Pick<Planet, 'buildings'>, data: GameData): number {
  let reach = 0;
  for (const b of planet.buildings) {
    const def = data.buildings[b.type];
    if (def) reach = Math.max(reach, buildingLevel(def, b.level).radarRange);
  }
  return reach;
}

/** Дальность засечки радара мира — с масштабом режима и множителем ВЛАДЕЛЬЦА (технологии,
 *  фракция, блэкаут). Экспорт — чтобы клиент рисовал тот же круг, что считает туман. */
export function worldRadarReach(state: GameState, planet: Planet, data: GameData): number {
  if (planet.owner === null) return 0;
  const scale = sightRulesOf(state).radarScale;
  return worldRadarRaw(planet, data) * scale * radarMultiplier(state, planet.owner, data);
}

/** То же для флота: его самый «слышащий» корабль, масштаб режима, множитель владельца. */
export function fleetRadarReach(state: GameState, fleet: Fleet, data: GameData): number {
  const scale = sightRulesOf(state).radarScale;
  return fleetRadarRange(fleet, data) * lensFactor(state, fleet) * scale * radarMultiplier(state, fleet.owner, data);
}

/** Круги игроков `owners` — их собственные глаза и радары, по списку на владельца. Множитель
 *  радара у каждого свой: технологии союзника расширяют его радары, а союзник в блэкауте даёт
 *  тусклую картинку (ECON-2) — ровно как на его собственном экране. Базовые круги мира и
 *  флота — «глаза», а не радар: множители радара (и блэкаут) их не трогают.
 *
 *  Один проход по мирам и флотам на всех владельцев сразу, а не проход на каждого: туман на
 *  двадцать игроков иначе перебирал бы карту двадцать раз за шаг. Круги владельца идут в том
 *  же порядке, что и при проходе по нему одному: миры, флоты, патрули, герои. */
function circlesByOwner(
  state: GameState,
  owners: readonly PlayerId[],
  data: GameData,
  rules: Readonly<SightRules>,
  planets: readonly Planet[] = peekValues(state.planets),
): Map<PlayerId, SightCircle[]> {
  const byOwner = new Map<PlayerId, SightCircle[]>();
  const multOf = new Map<PlayerId, number>();
  for (const ownerId of owners) {
    byOwner.set(ownerId, []);
    multOf.set(ownerId, radarMultiplier(state, ownerId, data) * rules.radarScale);
  }
  const circle = (
    ownerId: PlayerId,
    source: SightCircle['source'],
    at: { x: number; y: number },
    base: number,
    radar: number,
  ): void => {
    byOwner.get(ownerId)!.push({
      owner: ownerId,
      source,
      x: at.x,
      y: at.y,
      ...(radar * IDENTIFY_REACH_FRACTION > base && { direct: base }),
      identify: Math.max(base, radar * IDENTIFY_REACH_FRACTION),
      signature: Math.max(base, radar),
    });
  };
  for (const planet of planets) {
    const mult = planet.owner === null ? undefined : multOf.get(planet.owner);
    if (mult === undefined) continue;
    const radar = worldRadarRaw(planet, data) * mult;
    circle(planet.owner!, { kind: 'world', id: planet.id }, planet.position, worldSightOf(rules, planet.kind), radar);
  }
  for (const fleet of peekValues(state.fleets)) {
    const mult = multOf.get(fleet.owner);
    if (mult === undefined) continue;
    const ownerId = fleet.owner;
    // Круг стоит там, где КОРАБЛЬ, а не в узле назначения и не в ближайшем узле.
    const pos = fleetPosition(state, fleet);
    if (isMineFleet(fleet, data)) {
      const eye = pos && mineEye(fleet, pos, data);
      if (eye) byOwner.get(ownerId)!.push(eye);
      continue;
    }
    // Ракета (SM-3.7b) не глаз и не радар: она летит к цели, а не смотрит.
    if (isMissileFleet(fleet, data)) continue;
    if (pos) circle(ownerId, { kind: 'fleet', id: fleet.id }, pos, rules.fleet + fleetSightBonus(fleet, data), fleetRadarRange(fleet, data) * lensFactor(state, fleet) * mult);
  }
  for (const [ownerId, out] of byOwner) out.push(...patrolRadarCircles(state, ownerId, IDENTIFY_REACH_FRACTION));
  // HERO-FX3 `reveal` (scan): the owner's OWN living heroes' active time-boxed reveals
  // light a full-identify zone around their target node until it expires.
  for (const hero of recordValues(state.heroes ?? {})) {
    if (!byOwner.has(hero.owner) || hero.alive !== true) continue; // deployed only (BF-24)
    for (const r of hero.activeReveals ?? []) {
      const at = state.planets[r.center]?.position;
      if (r.until > state.time && at) circle(hero.owner, { kind: 'reveal', id: hero.id }, at, r.radius, 0);
    }
  }
  return byOwner;
}

/** Глаз ракетной мины в точке `pos`, а у контактной — `null`. Контактная мина не глаз
 *  (SM-3.6). Ракетная — глаз и радар своего модуля, как и прежде, когда она лежала вне
 *  `fleets` (SM-3.7a): опознаёт по позиции. */
function mineEye(fleet: Fleet, pos: { x: number; y: number }, data: GameData): SightCircle | null {
  const rocket = rocketMineModule(fleet, data);
  return rocket
    ? {
        owner: fleet.owner,
        source: { kind: 'mine', id: fleet.id },
        ...pos,
        identify: rocket.def.sightRange,
        signature: rocket.def.radarRange,
      }
    : null;
}

/** Все круги, которыми видит `viewerId`: его собственные и его блока зрения (союз, обмен
 *  картами). Порядок фиксирован — зритель, затем `state.players` (инвариант №1).
 *  `planets` — миры `state.planets` в порядке записи (`recordValues`), если они у
 *  вызывающего уже есть: ответ тот же, без своего обхода записи. */
export function sightCircles(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
  planets?: readonly Planet[],
): SightCircle[] {
  const bloc = visionBloc(state, viewerId);
  const byOwner = circlesByOwner(state, bloc, data, sightRulesOf(state), planets);
  return bloc.flatMap((memberId) => byOwner.get(memberId)!);
}

/** Use the same rule for orders, map contacts, missiles and the AI projection. */
function seenByEyes(
  circles: readonly SightCircle[], at: { x: number; y: number }, veil: boolean, cloak = 0,
): boolean {
  return circles.some((c) => {
    if (veil && c.direct === 0) return false;
    const reach = eyeReach(c, cloak);
    return inRadius(at, c, veil ? Math.min(c.direct ?? c.identify, reach) : reach);
  });
}

/** Fleets identified at their actual position by any shared sight circle.
 * Nearest worlds only anchor radar markers; they cannot identify a ship in transit.
 * Mines and missiles retain their own visibility rules. */
export function fleetsSeenByPosition(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
  eyes: readonly SightCircle[] = sightCircles(state, viewerId, data),
  fleets: readonly Fleet[] = Object.values(state.fleets),
): Set<FleetId> {
  const seen = new Set<FleetId>();
  if (eyes.length === 0) return seen;
  for (const fleet of fleets) {
    if (fleet.owner === viewerId || isMineFleet(fleet, data) || isMissileFleet(fleet, data)) continue;
    const at = fleetPosition(state, fleet);
    const cloak = fleetCloak(state, fleet, data);
    if (at && seenByEyes(eyes, at, inVeil(state, fleet), cloak)) seen.add(fleet.id);
  }
  return seen;
}

/** Опознан ли флот тем, что стоит у опознанного мира. Флот под маскировочным полем этим не
 *  выдаётся (его ищут глаза по позиции, {@link fleetsSeenByPosition}) — кроме шпиона на
 *  самом мире. */
export function seenAtNode(
  state: GameState,
  viewerId: PlayerId,
  fleet: Fleet,
  identify: ReadonlySet<PlanetId>,
  data: GameData,
): boolean {
  if (fleet.location === null || !identify.has(fleet.location)) return false;
  return fleetCloak(state, fleet, data) === 0 || spiedPlanets(state, viewerId).has(fleet.location);
}

/**
 * Видна ли ракета (SM-3.7b; резолюция владельца 2026-10-06: «по обычному туману: глаза и
 * радар по её позиции»). Своя — всегда. Чужая — в живом окне шпионажа по флотам её хозяина
 * и целиком, когда её точка внутри опознания хоть одного круга зрителя с его блоком зрения;
 * ракета летит вне дорог, поэтому узел тут не мерка. Под одним радаром — только безымянная
 * отметка (`radarSignatures`). Особого предупреждения цели нет: цель без глаз узнаёт о
 * ракете по попаданию. Одно правило на проекцию, `isVisibleTo` и удар челноков: ракету,
 * которую зритель видит, он может и бить (замечание Codex на #1503). `circles` — для
 * вызывающего, который проверяет много ракет одним проходом.
 */
export function missileVisible(
  state: GameState,
  fleet: Fleet,
  viewerId: PlayerId,
  data: GameData,
  circles: readonly SightCircle[] = sightCircles(state, viewerId, data),
): boolean {
  if (fleet.owner === viewerId) return !fleet.flight?.blindLaunch;
  const at = fleetPosition(state, fleet);
  return !!at && seenByEyes(circles, at, inVeil(state, fleet));
}

/** Чужие висящие патрули, которые видит зритель (SHU-6.10): круг и состав. Правила —
 *  `hangingPatrolsSeen` (`aircraftSight.ts`); свой патруль сюда не входит, он в `strikes`. */
export function patrolsSeenBy(state: GameState, viewerId: PlayerId, data: GameData): SeenPatrol[] {
  return hangingPatrolsSeen(state, viewerId, data, aircraftView(state, viewerId, data)).map((st) => ({
    owner: st.owner,
    at: { x: st.to.x, y: st.to.y },
    radius: st.patrol!.radius,
    units: liveStacks(st),
  }));
}

/** Чужие эскадры в полёте, которые видит зритель (SHU-6.16): правила — `sortiesInSight`. */
export function sortiesSeenBy(state: GameState, viewerId: PlayerId, data: GameData): SeenSortie[] {
  return sortiesInSight(state, viewerId, aircraftView(state, viewerId, data));
}

/** Глаза и блок зрения зрителя для правил авиации (`aircraftSight.ts`); круги — лениво. */
function aircraftView(state: GameState, viewerId: PlayerId, data: GameData, planets?: readonly Planet[], known?: readonly SightCircle[]): AircraftView {
  let eyes = known;
  return { bloc: new Set(visionBloc(state, viewerId)), eyes: () => (eyes ??= sightCircles(state, viewerId, data, planets)) };
}

/** Чужая авиация в проекции: висящие патрули и эскадры в полёте; пустой список — без поля. */
function writeSeenAircraft(view: GameState, state: GameState, viewerId: PlayerId, data: GameData): void {
  const patrols = patrolsSeenBy(state, viewerId, data);
  if (patrols.length > 0) view.seenPatrols = patrols;
  else delete view.seenPatrols;
  const sorties = sortiesSeenBy(state, viewerId, data);
  if (sorties.length > 0) view.seenSorties = sorties;
  else delete view.seenSorties;
}

/** What `viewerId` can sense this instant: an identify range (full detail) and a
 *  wider radar range (signatures only) — the worlds inside the viewer's sight circles
 *  (`sightCircles`), UNIONED over the vision bloc, so allies pool their reconnaissance.
 *
 *  This is the single point the whole fog boundary reads: the per-player projection
 *  (`project`), the remembered-fog writer (`visibilityModule`), the broadcast event
 *  filter (`matchRoom`) and threat scanning all route through here, so shared vision
 *  stays consistent across every surface instead of being re-derived per caller.
 *
 *  `planets` — the worlds of `state.planets` in record order (`recordValues`) when the
 *  caller already holds them: the same answer without a walk of its own. */
export function sensorCoverage(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
  planets?: readonly Planet[],
): Coverage {
  return sensorCoverageOf(state, [viewerId], data, planets).get(viewerId)!;
}

/** Сторона клетки сетки миров в `sensorCoverageOf`. Ответ от неё не зависит: сетка лишь
 *  отсеивает миры заведомо вне круга, а решает точное сравнение квадратов расстояний. */
const COVERAGE_CELL = 256;

/** Номер клетки сетки по паре её координат. Уникален, пока клетка по модулю меньше 2^19 —
 *  это сотня миллионов единиц карты при стороне 256. */
function cellKey(cx: number, cy: number): number {
  return cx * 0x100000 + cy;
}

/** Миры на сетке `sensorCoverageOf`: координаты плоскими массивами и номера миров по клеткам. */
interface PlanetGrid {
  planets: readonly Planet[];
  xs: Float64Array;
  ys: Float64Array;
  cells: Map<number, number[]>;
}

/** Сетка прошлого вызова. Ход мира правит одну копию состояния на весь вызов, и память
 *  тумана за кадр спрашивает зрение десяток раз по тем же мирам. */
let lastGrid: PlanetGrid | null = null;

/** Сетка миров `planets`. Те же объекты миров в том же порядке — та же сетка: мир на карте
 *  не двигается, а заменённый или новый мир (станция) — уже другой объект. */
function planetGrid(planets: readonly Planet[]): PlanetGrid {
  const last = lastGrid;
  if (
    last &&
    last.planets.length === planets.length &&
    planets.every((p, i) => p === last.planets[i])
  ) {
    return last;
  }
  // Координаты миров — плоскими массивами: проверка круга читает их десятки тысяч раз за
  // отрезок, и два перехода по ссылкам (мир → позиция) стоили дороже самой проверки.
  const xs = new Float64Array(planets.length);
  const ys = new Float64Array(planets.length);
  const cells = new Map<number, number[]>();
  planets.forEach((planet, i) => {
    xs[i] = planet.position.x;
    ys[i] = planet.position.y;
    const key = cellKey(
      Math.floor(planet.position.x / COVERAGE_CELL),
      Math.floor(planet.position.y / COVERAGE_CELL),
    );
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  });
  return (lastGrid = { planets, xs, ys, cells });
}

/**
 * {@link sensorCoverage} для многих зрителей за один заход — те же множества в том же
 * порядке (порядке `state.planets`). Память тумана пишет каждого активного игрока на
 * каждом отрезке времени, и прежний перебор «каждый мир × каждый круг» на двадцать
 * игроков съедал треть хода мира.
 *
 * Отсюда два приёма. Круги всех нужных владельцев собраны одним проходом по карте
 * (`circlesByOwner`). Миры разложены по сетке, и круг смотрит только клетки под своим
 * квадратом: мир вне квадрата дальше радиуса засечки, а значит, и старый перебор его
 * пропускал. Внутри квадрата — то же точное сравнение квадратов расстояний, что и
 * всегда, без корней. Круг, чей квадрат шире самой карты (или с нечисловым радиусом),
 * перебирает все миры — тем же сравнением.
 */
export function sensorCoverageOf(
  state: GameState,
  viewerIds: readonly PlayerId[],
  data: GameData,
  planets: readonly Planet[] = recordValues(state.planets),
  eyesByViewer?: Map<PlayerId, SightCircle[]>,
): Map<PlayerId, Coverage> {
  const { xs, ys, cells } = planetGrid(planets);
  const blocs = viewerIds.map((viewerId) => visionBloc(state, viewerId));
  const byOwner = circlesByOwner(
    state,
    [...new Set(blocs.flat())],
    data,
    sightRulesOf(state),
    planets,
  );
  const coverage = new Map<PlayerId, Coverage>();
  viewerIds.forEach((viewerId, v) => {
    // 0 — не видно, 1 — засечка, 2 — опознание (опознание всегда и засечка).
    const seen = new Uint8Array(planets.length);
    // Миры, отмеченные хоть раз: множества ниже собираются из них, а не перебором карты.
    const hit: number[] = [];
    let cx = 0;
    let cy = 0;
    let signature2 = 0;
    let identify2 = 0;
    let direct2 = 0;
    const check = (i: number): void => {
      const dx = xs[i]! - cx;
      const dy = ys[i]! - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 > signature2) return;
      if (seen[i] === 0) hit.push(i);
      if (d2 <= (isBlindVeil(state, planets[i]) ? direct2 : identify2)) seen[i] = 2;
      else if (seen[i] === 0) seen[i] = 1;
    };
    for (const memberId of blocs[v]!) {
      for (const c of byOwner.get(memberId)!) {
        cx = c.x;
        cy = c.y;
        signature2 = c.signature * c.signature;
        identify2 = c.identify * c.identify;
        direct2 = c.direct === 0 ? -1 : (c.direct ?? c.identify) ** 2;
        // Запас в единицу — против округления на краю квадрата; лишний мир отсеет `check`.
        const r = Math.sqrt(signature2) + 1;
        const x0 = Math.floor((c.x - r) / COVERAGE_CELL);
        const x1 = Math.floor((c.x + r) / COVERAGE_CELL);
        const y0 = Math.floor((c.y - r) / COVERAGE_CELL);
        const y1 = Math.floor((c.y + r) / COVERAGE_CELL);
        if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= cells.size)) {
          for (let i = 0; i < planets.length; i++) check(i);
          continue;
        }
        for (let gx = x0; gx <= x1; gx++) {
          for (let gy = y0; gy <= y1; gy++) {
            const cell = cells.get(cellKey(gx, gy));
            if (cell) for (const i of cell) check(i);
          }
        }
      }
    }
    // Порядок множеств — порядок `state.planets`, как у перебора карты целиком.
    hit.sort((a, b) => a - b);
    const identify = new Set<PlanetId>();
    const radar = new Set<PlanetId>();
    for (const i of hit) {
      const id = planets[i]!.id;
      radar.add(id);
      if (seen[i] === 2) identify.add(id);
    }
    coverage.set(viewerId, { identify, radar });
    eyesByViewer?.set(viewerId, blocs[v]!.flatMap(id => byOwner.get(id)!));
  });
  return coverage;
}

/** Worlds under the viewer's LIVE recon windows (espionage, SPY-8). */
function spiedPlanets(state: GameState, viewerId: PlayerId): Set<PlanetId> {
  return new Set(
    (state.intel?.[viewerId] ?? []).filter((g) => g.until > state.time).map((g) => g.target),
  );
}

/** What the viewer's live recon has dug up beyond the world itself (SPY-13): the owners
 *  whose treasury (layer 2), the worlds whose build queue and the owners whose research
 *  (layer 3), and the owners whose pending diplomatic offers (layer 4) it opens. The owner
 *  is whoever holds the world NOW — the agent digs into the world, not into a past owner. */
export interface IntelDepth {
  treasury: Set<PlayerId>;
  queues: Set<PlanetId>;
  research: Set<PlayerId>;
  offers: Set<PlayerId>;
}

export function intelDepth(state: GameState, viewerId: PlayerId): IntelDepth {
  const depth: IntelDepth = { treasury: new Set(), queues: new Set(), research: new Set(), offers: new Set() };
  for (const g of state.intel?.[viewerId] ?? []) {
    const layer = g.layer ?? 1;
    const owner = state.planets[g.target]?.owner;
    if (g.until <= state.time || layer < 2 || !owner || owner === viewerId) continue;
    depth.treasury.add(owner);
    if (layer >= 3) {
      depth.queues.add(g.target);
      depth.research.add(owner);
    }
    if (layer >= 4) depth.offers.add(owner);
  }
  return depth;
}

/** The set of nodes `viewerId` currently identifies (full detail). Exported so
 *  `visibilityModule` snapshots exactly what the projection treats as live. */
export function identifiedNodes(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
): Set<PlanetId> {
  return sensorCoverage(state, viewerId, data).identify;
}

/** Shared radar projection for the server and solo client. It deliberately contains
 * no fleet identity, owner, count or loadout; identification remains a separate rule.
 * `planets` — the worlds of `state.planets` in record order, as `sensorCoverageOf` takes them. */
export function radarSources(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
  planets: readonly Planet[] = recordValues(state.planets),
  sharedOnly = false,
): RadarSource[] {
  const sources: RadarSource[] = [];
  const scale = sightRulesOf(state).radarScale;
  for (const owner of visionBloc(state, viewerId)) {
    if (sharedOnly && owner === viewerId) continue;
    const mult = scale * radarMultiplier(state, owner, data);
    const add = (at: { x: number; y: number }, range: number, level: number): void => {
      if (range * mult > 0) sources.push({ ...at, range: range * mult, level });
    };
    for (const planet of planets) {
      if (planet.owner !== owner) continue;
      for (const b of planet.buildings) {
        const def = data.buildings[b.type];
        if (!def) continue;
        const lv = buildingLevel(def, b.level);
        add(planet.position, lv.radarRange, lv.radarLevel);
      }
    }
    for (const fleet of Object.values(state.fleets)) {
      if (fleet.owner !== owner) continue;
      const at = fleetPosition(state, fleet);
      if (!at) continue;
      if (isMineFleet(fleet, data)) {
        // Радар у мины — только у ракетной, своего модуля (SM-3.7a), без множителей игрока.
        const rocket = rocketMineModule(fleet, data);
        if (rocket) sources.push({ ...at, range: rocket.def.radarRange, level: rocket.def.radarLevel });
        continue;
      }
      // Ракета (SM-3.7b) не радар, как и не глаз (`playerCircles`): правило держит код, а не
      // данные — иначе радар у юнита или модуля заградителя сделал бы её разведчиком.
      if (isMissileFleet(fleet, data)) continue;
      for (const stack of fleet.units) {
        const def = data.units[stack.unit];
        if (def && stack.count > 0) add(at, stackRadarRange(def, stack, data) * lensFactor(state, fleet), def.radarLevel);
      }
    }
    sources.push(...patrolRadarSources(state, owner));
  }
  return sources;
}

export function radarSignatures(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
  identify: ReadonlySet<PlanetId> = identifiedNodes(state, viewerId, data),
  seenAt: ReadonlySet<FleetId> = fleetsSeenByPosition(state, viewerId, data),
  planets?: readonly Planet[],
  onSignal?: OnSignal,
): SignatureContact[] {
  if (state.match.status === 'ended') return [];
  const sources = radarSources(state, viewerId, data, planets);
  if (!sources.length) return [];
  // A fleet in the viewer's own battle is shown in full (`engagementOf`) — no blip on top.
  const engaged = engagementOf(state, viewerId).fleets;
  const emitters: SignalEmitter[] = [];
  const mineEmitters: Array<{ emitter: SignalEmitter; reach: number }> = [];
  const cloakEmitters: Array<{ emitter: SignalEmitter; cloak: number }> = [];
  let eyes: SightCircle[] | undefined;
  let provinces: PlanetId[] | undefined;
  for (const fleet of Object.values(state.fleets)) {
    if (fleet.owner === viewerId || inVeil(state, fleet)) continue;
    // Мина (SM-3.6): видимая вблизи — полностью, иначе — слабая отметка, которую ловит
    // только близкий радар. Шпионаж, опознанный узел и чужой бой её не раскрывают.
    if (isMineFleet(fleet, data)) {
      const node = fleetNode(state, fleet);
      const at = fleetPosition(state, fleet);
      if (node === null || !at || mineFleetVisible(state, fleet, viewerId, data)) continue;
      // Ракетная мина излучает по своему модулю (`mineSignature`), контактная — по юниту.
      const rocket = rocketMineModule(fleet, data);
      const strength = rocket ? rocket.def.mineSignature : fleetSignalStrength(fleet, data);
      mineEmitters.push({
        emitter: { location: node, ...at, inTransit: !!fleet.edge, strength, ...(onSignal && { source: 'm:' + fleet.id }) },
        reach: mineDetectionRange(fleet, data),
      });
      continue;
    }
    // Ракета (SM-3.7b): увиденная глазами — целиком, иначе — отметка по её сигнатуре в точке
    // полёта. Узла у неё нет, поэтому опознанный узел её не раскрывает. Якорь отметки —
    // ближайшая ПРОВИНЦИЯ, а не ближайший мир: площадку крепости (`fork`) проекция прячет
    // от того, кто её не видел, и её id в отметке выдал бы её (замечание Codex на #1503).
    if (isMissileFleet(fleet, data)) {
      const at = fleetPosition(state, fleet);
      if (!at) continue;
      if (missileVisible(state, fleet, viewerId, data, (eyes ??= sightCircles(state, viewerId, data, planets)))) continue;
      const location = nearestOf((provinces ??= publicProvinces(state)), state, at);
      if (location === null) continue;
      emitters.push({ location, ...at, inTransit: true, strength: fleetSignalStrength(fleet, data), ...(onSignal && { source: 'm:' + fleet.id }) });
      continue;
    }
    // Опознанный кругом зрения виден целиком — отметка поверх была бы вторым
    // значком одного корабля.
    if (engaged.has(fleet.id) || seenAt.has(fleet.id) || markUntil(fleet, viewerId, state.time) ||
        trackingFleet(state, viewerId, fleet.id)) continue;
    const location = fleetNode(state, fleet);
    const at = fleetPosition(state, fleet);
    if (location === null || seenAtNode(state, viewerId, fleet, identify, data) || !at) continue;
    const emitter: SignalEmitter = { location, ...at, strength: fleetSignalStrength(fleet, data) };
    if (onSignal) emitter.source = 'f:' + fleet.id;
    const node = state.planets[location]?.position;
    if (node && (node.x !== at.x || node.y !== at.y)) emitter.inTransit = true;
    const cloak = fleetCloak(state, fleet, data);
    if (cloak > 0) cloakEmitters.push({ emitter, cloak });
    else emitters.push(emitter);
  }
  // Чужая авиация, не увиденная глазами, — отметка по сигнатуре машин (SHU-6.16).
  const air = foreignAirEmitters(state, viewerId, data, aircraftView(state, viewerId, data, planets, eyes), (at) =>
    nearestOf((provinces ??= publicProvinces(state)), state, at),
  );
  // Decoys obey the same sensitivity, proximity and expiry rules as real emissions.
  for (const hero of Object.values(state.heroes ?? {})) {
    if (hero.owner === viewerId || hero.alive !== true) continue;
    for (const decoy of hero.activeDecoys ?? []) {
      const at = state.planets[decoy.at]?.position;
      if (decoy.until <= state.time || identify.has(decoy.at) || !at || isBlindVeil(state, state.planets[decoy.at])) continue;
      emitters.push({ location: decoy.at, ...at, strength: decoy.signature,
        ...(onSignal && { source: 'd:' + JSON.stringify([hero.id, decoy.at, decoy.until]) }) });
    }
  }
  const contacts = detectSignals(emitters, sources, onSignal);
  // Mines have the lowest emission and can be picked up only at close range.
  // A coarse blip carries no mine id, owner, launch doctrine or module configuration.
  for (const { emitter, reach } of mineEmitters)
    contacts.push(...detectSignals([emitter], sources.map((r) => ({ ...r, range: Math.min(r.range, reach) })), onSignal));
  // Маскировочное поле (SM-4.3): тот же радар, но с меньшей дальностью для этого флота.
  for (const { emitter, cloak } of cloakEmitters)
    contacts.push(...detectSignals([emitter], sources.map((r) => ({ ...r, range: cloakedReach(r.range, cloak) })), onSignal));
  // Авиация группируется только с авиацией: эскадра над флотом не прибавляет ему размера.
  for (const contact of detectSignals(air.filter(e => !isBlindVeil(state, state.planets[e.location])), sources))
    contacts.push({ ...contact, air: true });
  return contacts;
}

/** Стоит ли в бою сторона кого-то из `bloc`. */
function fightsIn(battle: Pick<Battle, 'sides'>, bloc: ReadonlySet<PlayerId>): boolean {
  return battle.sides.some((side) => side.owner !== null && bloc.has(side.owner));
}

/** Входит ли кто-то из `owners` в блок зрения зрителя (он сам, союзники, обмен картами).
 *  Нужен там, где боя в состоянии уже нет: бой, начавшийся и кончившийся между двумя
 *  кадрами, знают только по событиям, и аудиторию ему отвечает список его сторон. */
export function inVisionBloc(state: GameState, viewerId: PlayerId, owners: Iterable<PlayerId | null>): boolean {
  const bloc = new Set(visionBloc(state, viewerId));
  for (const owner of owners) if (owner !== null && bloc.has(owner)) return true;
  return false;
}

/** Стороны боёв, которых в итоговом состоянии уже нет, — по событиям пакета: `battle.started`
 *  называет атакующего и обороняющегося, `battle.joined` — каждого вступившего. Аудиторию
 *  такого боя (`inVisionBloc` по этим сторонам) одинаково считают сервер, раздавая события,
 *  и местная симуляция клиента, повторяя тот же фильтр (замечание Codex на #1417). */
export function flashBattles(events: readonly DomainEvent[], state: GameState): Map<string, Array<PlayerId | null>> {
  const out = new Map<string, Array<PlayerId | null>>();
  for (const e of events) {
    const p = (e.payload ?? {}) as Record<string, unknown>;
    const id = p.battleId;
    if (typeof id !== 'string' || Object.hasOwn(state.battles, id)) continue;
    const owners = out.get(id) ?? [];
    if (e.type === 'battle.started') owners.push(sideOwner(p.attacker), sideOwner(p.defender));
    else if (e.type === 'battle.joined') owners.push(sideOwner(p.owner));
    else continue;
    out.set(id, owners);
  }
  return out;
}

function sideOwner(v: unknown): PlayerId | null {
  return typeof v === 'string' ? v : null;
}

/** Бои, в которых дерётся зритель или его блок зрения, и флоты этих боёв. */
export interface Engagement {
  battles: Set<BattleId>;
  fleets: Set<FleetId>;
}

/**
 * Свой бой виден целиком — сам бой и каждый флот в нём, где бы ни стоял его якорь.
 *
 * Опознание привязано к УЗЛАМ: чужой флот виден, когда опознан ближайший к нему мир. А
 * перехват случается на полпути: посреди длинной трассы оба флота далеко от миров, и
 * ни один круг зрения ближайший узел не накрывает. Бой при этом идёт — `startBattle`
 * снимает с флота движение, — и игрок видел, как его флот встал посреди пустоты без
 * врага и без отметки боя (владелец 2026-09-29: «мой флот столкнулся с невидимым
 * вражеским флотом. Я сначала даже и не понял, почему замер мой флот»).
 *
 * Утечки тут нет: кто стреляет по твоим кораблям, ты знаешь из самого боя. Блок зрения
 * (союз, обмен картами) делит и это — ровно как делит круги зрения.
 */
export function engagementOf(state: GameState, viewerId: PlayerId): Engagement {
  const bloc = new Set(visionBloc(state, viewerId));
  const battles = new Set<BattleId>();
  for (const battle of Object.values(state.battles)) {
    if (fightsIn(battle, bloc)) battles.add(battle.id);
  }
  const fleets = new Set<FleetId>();
  for (const fleet of Object.values(state.fleets)) {
    if (fleet.battleId && battles.has(fleet.battleId)) fleets.add(fleet.id);
  }
  return { battles, fleets };
}

/** Ad-hoc query (A4): can `viewerId` see this object at IDENTIFY detail right
 *  now? Exactly the rule `visibleState` projects by — own objects always, a fleet in
 *  the viewer's own battle always (`engagementOf`), others by their actual position
 *  in shared sight circles (or stationed at an identified world). A radar-only contact answers false
 *  (detected is not seen), remembered fog answers false (stale is not now), and
 *  an unknown id answers false (fail-secure). Fog is opt-in: a host that does
 *  not enforce it simply never consults this and everything stays visible.
 *
 *  Computing coverage is the expensive part — a caller checking MANY objects for
 *  one viewer should hoist `identifiedNodes(state, viewerId, data)` once and pass
 *  it as `identified` (the matchRoom event-filter pattern); stationed fleets then use a
 *  set lookup; travelling fleets still require a position check. Omitted, the coverage is computed per call. */
export function isVisibleTo(
  state: GameState,
  viewerId: PlayerId,
  target: { planetId: PlanetId } | { fleetId: string },
  data: GameData,
  identified?: Set<PlanetId>,
): boolean {
  if ('planetId' in target) {
    const planet = state.planets[target.planetId];
    if (!planet) return false;
    if (state.match.status === 'ended') return true;
    if (planet.owner === viewerId) return true;
    return (identified ?? identifiedNodes(state, viewerId, data)).has(target.planetId);
  }
  const fleet = state.fleets[target.fleetId];
  if (!fleet) return false;
  if (state.match.status === 'ended') return true;
  if (fleet.owner === viewerId) return !fleet.flight?.blindLaunch;
  // Мина видна только вблизи — ни опознанный узел, ни круг мины её не раскрывают (SM-3.6).
  if (isMineFleet(fleet, data)) return mineFleetVisible(state, fleet, viewerId, data);
  // Ракета — по своей позиции, глазами блока зрения, и в окне шпионажа (SM-3.7b).
  if (isMissileFleet(fleet, data)) return missileVisible(state, fleet, viewerId, data);
  if (trackingFleet(state, viewerId, fleet.id) || markUntil(fleet, viewerId, state.time)) return true;
  const battle = fleet.battleId ? state.battles[fleet.battleId] : undefined;
  if (battle && fightsIn(battle, new Set(visionBloc(state, viewerId)))) return true;
  // A world intel window covers ships stationed there, not a whole outgoing lane.
  const cloak = fleetCloak(state, fleet, data);
  if (fleet.location !== null) {
    if (spiedPlanets(state, viewerId).has(fleet.location)) return true;
    // Под маскировочным полем опознанный мир флот не выдаёт — только глаза по позиции.
    if (cloak === 0) return (identified ?? identifiedNodes(state, viewerId, data)).has(fleet.location);
  }
  const at = fleetPositionAt(state, fleet, state.time);
  return !!at && seenByEyes(sightCircles(state, viewerId, data), at, inVeil(state, fleet), cloak);
}

/**
 * Project `state` to what `viewerId` may see. Pure: the input is never mutated
 * (works on a `deepClone`). Hides every other player's private data, the
 * unexplored map's contents, unseen fleets/battles and the whole schedule
 * (it leaks future intent); radar-only enemy fleets become coarse signatures.
 */
export function visibleState(state: GameState, viewerId: PlayerId, data: GameData): VisibleState {
  return visibleView(state, viewerId, data).view;
}

/** A player's projection plus the identify set it was computed from. */
export interface VisibleView {
  view: VisibleState;
  /** Nodes visible in this projection, including the display-only post-match reveal.
   * Actual exploration facts use sensorCoverage / identifiedNodes instead. */
  identified: Set<PlanetId>;
}

/**
 * Чужой ЛИЧНЫЙ коридор героя (ступени 1–2) зрителю не показывается: ни сам лейн, ни
 * ребро, которое он добавил в `links`. Пройти по нему зритель всё равно не может
 * (`corridorVeto`), а видимый коридор заранее выдаёт, куда ударит чужой герой. Общий
 * коридор (ступень 3) и коридор без героя (старое состояние) проходимы для всех, поэтому
 * остаются на карте.
 *
 * `topology` — счётчик ВСЕХ открытий и закрытий, включая чужие, поэтому вместо него зритель
 * получает отпечаток видимых ему коридоров. Клиенту он нужен только как ключ кэша дорог и
 * меняется ровно тогда, когда меняются видимые ему `links`.
 */
function hideRivalCorridors(state: GameState, view: VisibleState, viewerId: PlayerId): void {
  const lanes = state.tempLanes ?? [];
  const shown = lanes.filter(
    (l) => l.owner === viewerId || laneIsPublic(l) || l.heroId === undefined,
  );
  // Видимый коридор поверх ребра, добавленного скрытым: для зрителя ребро добавил он, иначе
  // `isCorridorEdge` у клиента счёл бы ребро дорогой, а у сервера — коридором (BAL-19).
  const riders = new Set<TempLane>();
  for (const lane of lanes) {
    if (shown.includes(lane) || !lane.addedLink) continue;
    const join = (l: TempLane): boolean =>
      (l.from === lane.from && l.to === lane.to) || (l.from === lane.to && l.to === lane.from);
    const over = shown.filter(join);
    for (const l of over) riders.add(l);
    if (over.length > 0) continue; // то же ребро держит видимый коридор
    for (const [a, b] of [[lane.from, lane.to], [lane.to, lane.from]] as const) {
      const planet = view.planets[a];
      if (planet?.links) planet.links = planet.links.filter((id) => id !== b);
    }
  }
  if (shown.length === 0) {
    delete view.tempLanes;
    delete view.topology;
    return;
  }
  view.tempLanes = shown.map((l) => (riders.has(l) ? { ...l, addedLink: true } : { ...l }));
  const ids = shown.map((l) => l.id).sort();
  let fp = 0x811c9dc5; // FNV-1a по id видимых коридоров
  for (const ch of ids.join('\0')) {
    fp = Math.imul(fp ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  }
  view.topology = fp;
}

/**
 * `visibleState` plus the identify set behind it, from ONE coverage pass.
 * The broadcast path needs both (the view to diff, the set to fog-filter
 * events); computing them together halves the per-player coverage work.
 */
export function visibleView(state: GameState, viewerId: PlayerId, data: GameData): VisibleView {
  const coverage = viewCoverage(state, viewerId, data);
  return { view: project(state, viewerId, data, coverage), identified: coverage.identify };
}

/** Display-only coverage. Actual sensors must never gain post-match knowledge:
 * visibilityModule records them as exploration facts for rewards and career. */
export function viewCoverage(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
  planets: readonly Planet[] = recordValues(state.planets),
): Coverage {
  if (state.match.status !== 'ended') {
    const sensors = state.sensorView;
    const live =
      sensors?.viewerId === viewerId
        ? coverageInCircles(state, planets, sensors.circles)
        : sensorCoverage(state, viewerId, data, planets);
    // Stars, black holes and their rings are on every map from the start (`landmarks.ts`).
    return withLandmarks(live, planets, data);
  }
  return {
    identify: new Set(planets.map((p) => p.id)),
    radar: new Set(planets.map((p) => p.id)),
  };
}

/** Strip every other player's intel windows, spies and reconnoitred worlds from `view` —
 *  and the key entirely when the viewer has none: no empty-map blip in third-party deltas. */
function keepOwnSpying(view: GameState, viewerId: PlayerId): void {
  for (const key of ['intel', 'spies', 'scouted'] as const) {
    const own: unknown = view[key]?.[viewerId];
    const some = Array.isArray(own) ? own.length > 0 : !!own && Object.keys(own).length > 0;
    if (some) (view as unknown as Record<string, unknown>)[key] = { [viewerId]: own };
    else delete view[key];
  }
}

/** Последний увиденный владелец провинций — знание ИГРОКА, как `surveyed`: зрителю уходит
 *  только своя память, пустая не передаётся. */
function keepOwnProvinceOwners(view: GameState, state: GameState, viewerId: PlayerId): void {
  const owners = state.provinceOwners?.[viewerId];
  if (owners && Object.keys(owners).length) view.provinceOwners = { [viewerId]: { ...owners } };
  else delete view.provinceOwners;
}

/** The projection body, over a precomputed coverage (see `visibleView`). */
function project(
  state: GameState,
  viewerId: PlayerId,
  data: GameData,
  coverage: Coverage,
): VisibleState {
  // Stolen recon windows (espionage, SPY-8): the viewer's LIVE grants make their worlds
  // read as identified — contents and orbit alike. Expired grants open nothing — expiry
  // is enforced HERE, at the security boundary, not only by the module's housekeeping.
  const spied = spiedPlanets(state, viewerId);
  const identify = spied.size ? new Set([...coverage.identify, ...spied]) : coverage.identify;
  const depth = intelDepth(state, viewerId);
  const view = withProjectedSensors(state, viewerId, data) as VisibleState;
  projectOrdnance(view, state, viewerId);
  // EVT-2 bookkeeping is SERVER-SIDE ONLY. It is keyed by node and priced from what
  // died there, so shipping it would report a battle's toll on worlds the viewer
  // cannot see — including ones they have never scouted. The player learns what they
  // salvaged from `salvage.paid`, which is addressed to them by name.
  delete view.salvage;
  // The id and timeline counters are server-side too: they rise for every entity minted
  // and every event scheduled anywhere, so a rise with nothing new in sight would tell a
  // blind viewer that something happened in the dark — a hidden missile launched and keeps
  // flying (its minute-by-minute flight step is a timer, Codex on #1503), a battle broke
  // out, a shuttle strike took off, a hangar filled a squadron, a hero ship formed. The
  // server mints ids and seqs; no client needs any of these counters. What stays: an id
  // the viewer IS shown carries its seq, so their own next entity still samples the
  // global count — opaque ids would close that, at the price of a replay-visible change.
  delete view.fleetSeq;
  delete (view as Partial<GameState>).scheduleSeq;
  delete (view as Partial<GameState>).battleSeq;
  delete view.strikeSeq;
  delete view.squadronSeq;
  delete view.heroSeq;
  const fields = visibleMinefields(state, viewerId);
  if (fields) view.minefields = fields;
  else delete view.minefields;
  // Private dossier plus this instant's resolved contacts. Never retain another
  // observer's records, and never put remembered fleets back on the live map.
  const contacts = {
    ...view.swarmIntel?.[viewerId],
    ...observedSwarm(state, viewerId, identify, state.time, undefined,
      (f) => isVisibleTo(state, viewerId, { fleetId: f.id }, data, identify)),
  };
  if (Object.keys(contacts).length) view.swarmIntel = { [viewerId]: contacts };
  else delete view.swarmIntel;

  // Обследованные провинции — знание ИГРОКА: свои уходят ему, чужие сняты. Чужой список
  // показал бы, где летали корабли соседа.
  if (view.surveyed?.[viewerId]) view.surveyed = { [viewerId]: view.surveyed[viewerId]! };
  else delete view.surveyed;
  keepOwnProvinceOwners(view, state, viewerId);

  // PVR-4.5: журнал адаптаций — знание ИГРОКА, поэтому фильтруется по зрителю тем же
  // правилом, что досье: своё видно, чужое снято целиком. Чужой журнал показал бы, что
  // успел выяснить сосед, — это разведка чужой разведки.
  const journal = view.swarmJournal?.[viewerId];
  if (journal) view.swarmJournal = { [viewerId]: journal };
  else delete view.swarmJournal;

  // Факты задач забега (`missionFacts`) — фильтруются по зрителю: свои удержания, свои
  // потери, свои доставленные беженцы. Чужой `held` рассказал бы, кто и когда взял мир в
  // тумане, а чужой `fallen` — что сосед потерял.
  const mf = view.missionFacts;
  if (mf) {
    const held = Object.fromEntries(
      Object.entries(mf.held ?? {}).filter(([, v]) => v.owner === viewerId),
    );
    const longest = Object.fromEntries(
      Object.entries(mf.longest ?? {}).flatMap(([id, by]) =>
        by[viewerId] !== undefined ? [[id, { [viewerId]: by[viewerId]! }]] : [],
      ),
    );
    const mine: NonNullable<GameState['missionFacts']> = {};
    if (mf.recruited?.[viewerId]) mine.recruited = { [viewerId]: [...mf.recruited[viewerId]!] };
    if (Object.keys(held).length) mine.held = held;
    if (Object.keys(longest).length) mine.longest = longest;
    if (mf.fallen?.[viewerId]) mine.fallen = { [viewerId]: [...mf.fallen[viewerId]!] };
    if (mf.evacuated?.[viewerId] !== undefined)
      mine.evacuated = { [viewerId]: mf.evacuated[viewerId]! };
    if (mf.contacted?.[viewerId]) mine.contacted = { [viewerId]: [...mf.contacted[viewerId]!] };
    // PVR-8.4: о каком месте эпизода знает сосед — разведка его разведки.
    if (mf.found?.[viewerId]) mine.found = { [viewerId]: [...mf.found[viewerId]!] };
    if (Object.keys(mine).length) view.missionFacts = mine;
    else delete view.missionFacts;
  }
  // Other players' private data: keep identity, drop treasury and research (incl. the
  // chosen research leader — its branch focus / +slot is strategic, not public). A posted
  // recon agent's deeper layers (SPY-13) keep the treasury and the research of its world's owner.
  for (const player of Object.values(view.players)) {
    if (player.id === viewerId) continue;
    if (!depth.treasury.has(player.id)) player.resources = {};
    if (!depth.research.has(player.id)) delete player.technologies;
    delete player.scientist;
    delete player.scientists; // the council (branch focus / +slot) — same intel as the legacy field
    delete player.arrears; // unpaid bills read as treasury intel — owner-private
    // Autopilot status is «спит — можно бить» intel, the SITREP journal narrates
    // the owner's defenses, and hold points are targeting intel («вот его якоря»)
    // — all strictly owner-private (ST-2.4 / ST-2.1).
    for (const key of ['steward', 'stewardLog', 'stewardHoldPoints', 'heroSkillPresets'] as const) delete player[key];
    delete player.arsenal; // what an enemy CAN build is strategic intel (ARS-3)
    delete player.speedup; // how much a rival has paid to hurry is owner-private (TEC-3)
    delete player.territoryTransferReadyAt; // a rival's gift cooldown is owner-private
  }
  // Scoreboard: each player's live planet/fleet/unit totals aggregate territory
  // the viewer can't see, so an enemy's `scores` line is fog-sensitive intel
  // (its `total`/`fleets` tick reveals a build-up or a capture behind the fog).
  // While ongoing, keep only the viewer's own line. Final scores are public
  // alongside the finished map; status/winner always stay.
  if (view.match?.scores && state.match.status !== 'ended') {
    const own = view.match.scores[viewerId];
    view.match.scores = own ? { [viewerId]: own } : {};
  }
  // Боевые очки (BAL-16) — та же разведка: их рост у соперника выдаёт бой за туманом.
  if (view.match?.battlePoints && state.match.status !== 'ended') {
    const own = view.match.battlePoints[viewerId];
    if (own !== undefined) view.match.battlePoints = { [viewerId]: own };
    else delete view.match.battlePoints;
  }
  // Stolen intel is the thief's secret, and so are the spy network (SPY-6: where a rival's
  // spies are says whom they spy on, turned agents — SPY-18 — who caught whom) and what the
  // spies found (SPY-24): only the viewer's own stays (`keepOwnSpying`).
  keepOwnSpying(view, viewerId);
  const offers = view.spyOffers?.[viewerId];
  if (offers?.length) view.spyOffers = { [viewerId]: offers };
  else delete view.spyOffers;
  // Diplomatic OFFERS are private to the two negotiating parties (the committed
  // stances themselves are public): a third party must not see who is suing for
  // peace with whom. Keep only offers the viewer sends or receives; a map left
  // Drop empty maps too so another viewer’s delta reveals nothing.
  projectTreaties(view, viewerId);
  projectMarketHistory(view, viewerId);
  if (view.mapShareOffers) {
    // MAPSHARE-1: предложение обмена картами — переговоры двоих, как и стоечный оффер.
    for (const key of Object.keys(view.mapShareOffers)) {
      if (!offerInvolves(key, viewerId)) delete view.mapShareOffers[key];
    }
    if (Object.keys(view.mapShareOffers).length === 0) delete view.mapShareOffers;
  }
  if (view.diplomacyOffers) {
    // SPY-13, layer 4: a posted recon agent reads its world's owner's offers too.
    const spiedOffers = [...depth.offers];
    for (const key of Object.keys(view.diplomacyOffers)) {
      if (offerInvolves(key, viewerId) || spiedOffers.some((o) => offerInvolves(key, o))) continue;
      delete view.diplomacyOffers[key];
    }
    if (Object.keys(view.diplomacyOffers).length === 0) delete view.diplomacyOffers;
  }
  // Heroes are private: a viewer sees only their own (position + cooldowns).
  if (view.heroes) {
    for (const id of Object.keys(view.heroes)) {
      if (view.heroes[id]?.owner !== viewerId) delete view.heroes[id];
    }
  }
  hideRivalCorridors(state, view, viewerId);
  // Order chains and standing orders (`standingOrdersModule`'s `orders` / `autoAssault`,
  // and the prototype-style `forcedMarch`) are future intent — exactly what `scheduled`
  // is stripped for below. Keep only the entries of the viewer's OWN fleets; a map left
  // empty is removed (same delta hygiene as offers).
  for (const key of ['orders', 'autoAssault', 'autoRetreat', 'forcedMarch'] as const) {
    const host = view as unknown as Record<string, Record<string, unknown> | undefined>;
    const map = host[key];
    if (!map) continue;
    for (const fleetId of Object.keys(map)) {
      if (state.fleets[fleetId]?.owner !== viewerId) delete map[fleetId];
    }
    if (Object.keys(map).length === 0) delete host[key];
  }
  // A rival's capital designation is their hero-respawn anchor — the same
  // targeting intel as steward hold points («вот его якорь»). Keep only the
  // viewer's own entry; an empty map is removed (delta hygiene, as above).
  if (view.capital) {
    for (const playerId of Object.keys(view.capital)) {
      if (playerId !== viewerId) delete view.capital[playerId];
    }
    if (Object.keys(view.capital).length === 0) delete view.capital;
  }
  // Точки сбора (RALLY-1) — куда пойдут подкрепления, то есть то же будущее намерение.
  // Остаются только записи зрителя; пустая карта убирается.
  if (view.rallyPoints) {
    for (const playerId of Object.keys(view.rallyPoints)) {
      if (playerId !== viewerId) delete view.rallyPoints[playerId];
    }
    if (Object.keys(view.rallyPoints).length === 0) delete view.rallyPoints;
  }

  // Челночные удары (SHU-1.2): свои видны, чужие сняты целиком — база, цель, эскадра и
  // срок остаются тылом хозяина. Что о чужом вылете видно со стороны, пишут списки ниже.
  if (view.strikes) {
    const mine = view.strikes.filter((s) => s.owner === viewerId);
    if (mine.length === 0) delete view.strikes;
    else view.strikes = mine.map((s) => ({ ...s, units: s.units.map((u) => ({ ...u })) }));
  }
  // SHU-6.10, SHU-6.16: чужой патруль и чужая эскадра в полёте в обзоре — своими списками.
  writeSeenAircraft(view, state, viewerId, data);

  projectPlanets(view, state, viewerId, identify, depth);
  // A radar can locate the veil itself. Keep only its kind so a projected sensor
  // pass cannot accidentally identify a hidden world now stripped of its terrain.
  for (const id of coverage.radar) {
    const p = state.planets[id];
    if (p && view.planets[id] && isBlindVeil(state, p)) view.planets[id]!.kind = p.kind;
  }
  delete view.fog; // memory is authoritative-internal — never shipped raw
  // The seeded RNG stream (sfc32 a/b/c/d) is the world's dice: a client holding it can
  // roll every upcoming combat round / dark event before the server does — the sharpest
  // hidden-information leak there is. Authoritative-internal like `fog`; `hashState`
  // never reads it, so the desync digest is unaffected.
  //
  // ВНИМАНИЕ на будущее. Здесь стояло обоснование «ядро крутит только сервер, сетевой
  // клиент лишь рисует снапшоты и applyAction не зовёт». Оно ПРОТУХЛО (RULES-1): клиент
  // зовёт `canApply`, чтобы погасить недоступные приказы, то есть гоняет те же
  // обработчики на этой самой проекции. Резать поток всё равно правильно — но ядро
  // обязано переживать его отсутствие, а не падать: `runStep` подставляет `AbsentRng`
  // и отвечает `E_NO_RNG` тому, кто до костей дотянулся (kernel.ts). Не «чините» это
  // место, возвращая клиенту поток.
  delete (view as Partial<GameState>).rng;

  // PVR-4.2: память Роя снимается целиком. Это не «серверная кухня», а правило игры:
  // §3.4 требует, чтобы игрок узнавал вывод противника из ЖУРНАЛА адаптаций (PVR-4.5),
  // где подтверждённый факт отделён от гипотезы, — а не читал счётчик наблюдений прямо
  // из состояния. Отдать его клиенту значило бы выдать и то, чего Рой ещё не показал.
  delete (view as Partial<GameState>).expedition;
  delete (view as Partial<GameState>).sortie;
  delete (view as Partial<GameState>).swarmColony;
  delete (view as Partial<GameState>).swarmMemory;
  // PVR-4.3: идущий проект адаптации снимается по той же причине, что и память.
  // §3.9: игрок узнаёт об уровне ПОСЛЕ того, как тот проявился в завершённом бою, а не
  // из состояния. Видимый счётчик «до перехватчика осталось 4 часа» — это разведка,
  // которой не было.
  delete (view as Partial<GameState>).swarmAdapts;
  // AUD-20: рецепт Роя — то же знание о проекте, только законченном. Игрок видит ответ
  // в бою (журнал), а не читает уровень из состояния.
  delete (view as Partial<GameState>).swarmRecipes;
  // Сеть Роя: что знает каждая его часть — это его память, а не разведка игрока. Сами
  // узлы (ретрансляторы во флотах, центры на мирах) видны обычным туманом.
  delete (view as Partial<GameState>).swarmNet;

  // Fleets: own + identified enemy stay; radar-only enemy → a coarse signature;
  // everything else is removed entirely.
  const seenAt = fleetsSeenByPosition(state, viewerId, data);
  view.signatures = radarSignatures(state, viewerId, data, identify, seenAt);
  const engaged = engagementOf(state, viewerId);
  let eyes: SightCircle[] | undefined;
  for (const id of Object.keys(view.fleets).sort()) {
    const fleet = view.fleets[id];
    if (!fleet || fleet.owner === viewerId || state.match.status === 'ended') continue;
    // Чужая мина — только вблизи; шпионаж, бой и опознанный узел её не раскрывают (SM-3.6).
    if (isMineFleet(fleet, data)) {
      const original = state.fleets[id];
      if (!original || !mineFleetVisible(state, original, viewerId, data)) delete view.fleets[id];
      continue;
    }
    // Ракета (SM-3.7b) — глазами по её позиции; под одним радаром она — отметка выше.
    if (isMissileFleet(fleet, data)) {
      const original = state.fleets[id];
      if (!original || !missileVisible(state, original, viewerId, data, (eyes ??= sightCircles(state, viewerId, data))))
        delete view.fleets[id];
      continue;
    }
    if (engaged.fleets.has(id) || trackingFleet(state, viewerId, id) || markUntil(fleet, viewerId, state.time)) continue;
    // All sight sources identify the actual ship position, including mid-lane.
    if (seenAt.has(id)) continue;
    if (seenAtNode(state, viewerId, state.fleets[id]!, identify, data)) continue; // stationed at an identified world
    delete view.fleets[id];
  }
  // SHU-6.6: удержание патруля у чужого корабля — намерение, как и у мира выше. Режется у
  // всех оставшихся чужих флотов разом: опознанный, вскрытый шпионом и стоящий в моём бою
  // показывают ангар, но не планы.
  for (const fleet of Object.values(view.fleets)) {
    projectPursuit(state, fleet, viewerId);
    if (fleet.owner === viewerId) continue;
    for (const squad of fleet.hangar ?? []) hideSquadronPlans(squad);
    // Счётчик вылетов носителя — как у порта выше: по нему читался бы скрытый удар.
    delete fleet.sortie;
    // The current leg is observable; later waypoints and post-battle orders are private.
    delete fleet.resume;
    // Намерение слиться (`mergeInto`, MRG-1) — тот же план: выдало бы, к кому флот идёт.
    delete fleet.mergeInto;
    delete fleet.aircraftLoading;
    delete fleet.refit; // заказ снаряжения героя (HPR-1.6.1) — тоже план
    // Offensive reserves and radar readings are private to the fleet's owner.
    delete fleet.overcharge;
    delete fleet.beamLock;
    delete fleet.silentUntil;
    delete fleet.repairFocus;
    delete fleet.shellPriority;
    delete fleet.radarPulse;
    delete fleet.radarPulseReadyAt;
    if (fleet.movement) {
      delete fleet.movement.path;
      delete fleet.movement.destination;
      delete fleet.movement.parkT;
    }
  }
  // Battles you cannot see, and enemy timers from the schedule (it leaks future
  // events) — but KEEP the viewer's own pending events: their construction/production/
  // arrivals are their own information, and the client renders the build queue + ETAs
  // from them. (A blanket strip is why the build queue showed nothing in net mode.)
  for (const id of Object.keys(view.battles)) {
    const battle = view.battles[id];
    if (battle && !identify.has(battle.location) && !engaged.battles.has(id)) delete view.battles[id];
  }
  // SPY-13, layer 3: the orders now under way on a spied world (`construction.complete`)
  // are its build queue's head — the same plans the layer opens.
  view.scheduled = view.scheduled.filter(
    (e) =>
      scheduledOwnedBy(e, viewerId, state) ||
      (e.type === 'construction.complete' &&
        depth.queues.has(String((e.payload as { planetId?: unknown } | null)?.planetId))),
  );

  // Контракт операции (PVR-8.3): очаги, пороги и факты разгрома — правила главы, их видят
  // все. Флоты соединений — только те, что зритель видит и так: учёт идёт и за частями,
  // отделёнными в тумане, и их id рассказали бы, что враг разделился и когда.
  // Контрудар (PVR-8.4) — замысел врага: когда и куда он двинет уцелевшее, игрок узнаёт по
  // наблюдаемому курсу, а не из состояния.
  if (view.operation) {
    for (const force of Object.values(view.operation.forces))
      force.fleets = force.fleets.filter((id) => view.fleets[id] !== undefined);
    delete view.operation.counterattack;
  }

  return projectSessionFactions(view, viewerId, data, view.remembered);
}

/** Planets of the projection: topology (id / position / links) stays, contents the viewer
 *  cannot see are stripped. A world seen before shows its remembered snapshot (variant B);
 *  one never identified shows nothing. Lifted out of `project` (SLIM-6). */
function projectPlanets(
  view: VisibleState,
  state: GameState,
  viewerId: PlayerId,
  identify: ReadonlySet<PlanetId>,
  depth: IntelDepth,
): void {
  const remembered: PlanetId[] = [];
  const memory = state.fog?.[viewerId];
  const surveyed = state.surveyed?.[viewerId];
  // Миры, на земле которых идёт СВОЙ наземный бой зрителя (или его блока зрения). Бой
  // проекция и так оставляет (`engagementOf`), а обе его стороны живут в самом мире —
  // гарнизон и плацдармы. Без них неопознанный мир отдавал бы бой с пустыми сторонами или
  // протухший снимок памяти (замечание Codex на #1408).
  // Мир → владельцы плацдармов, стоящих СТОРОНАМИ этих боёв: берег, оставшийся на земле без
  // боя (после перемирия или ничьей), в бою не участвует и остаётся в тумане (замечание Codex
  // на #1417).
  const spiedOn = new Set((state.spies?.[viewerId] ?? []).filter(spyStands).map((spy) => spy.location));
  const engagedBattles = engagementOf(state, viewerId).battles;
  const groundFights = new Map<PlanetId, Set<PlayerId>>();
  for (const b of Object.values(state.battles)) {
    if (b.phase !== 'ground' || !engagedBattles.has(b.id)) continue;
    const shores = groundFights.get(b.location) ?? new Set<PlayerId>();
    for (const side of b.sides) if (side.ref.kind === 'beachhead') shores.add(side.ref.owner);
    groundFights.set(b.location, shores);
  }
  for (const planet of Object.values(view.planets)) {
    // BLD-1. Очередь стройки — БУДУЩЕЕ НАМЕРЕНИЕ, ровно то, за что ниже режут
    // `scheduled` и выше — цепочки приказов: «что он собирается построить» это разведка
    // планов, а не наблюдение мира. Поэтому режется РАНЬШЕ развилки видимости: чужой
    // мир не отдаёт очередь, даже когда ты смотришь на него в упор.
    // SPY-13, layer 3: a posted recon agent reads the plans of its world — the queue and a
    // paused site; the rest stays cut.
    const queueSpied = depth.queues.has(planet.id);
    if (planet.owner !== viewerId) {
      delete planet.groundRally;
      if (!queueSpied) delete planet.buildQueue;
      // SHU-6.6. «Держать патруль» — постоянный приказ эскадры, то же намерение, что
      // цепочки и авто-штурм: точка, где хозяин снова встанет кругом, — разведка планов.
      // Ангар опознанного мира виден, флаг удержания и срок заправки в нём — нет.
      for (const squad of planet.hangar ?? []) hideSquadronPlans(squad);
      // FOG-9. Приостановленная стройка — то же НАМЕРЕНИЕ, только с паузой: вид, уровень
      // и остаток цены рассказывают, что хозяин собирался тут поставить и сколько уже
      // вложил. Резалось всё вокруг (`scheduled`, цепочки приказов, очередь), а это
      // поле — нет, поэтому опознанный чужой мир отдавал планы прежнего владельца
      // целиком. Режем там же и по той же причине.
      if (!queueSpied) delete planet.pausedConstruction;
      // SPY-15: подрыв экономики — тайна владельца мира: чужой срок подрыва рассказал бы,
      // что на мир работает чужой агент.
      delete planet.disruptedUntil;
      // BAL-19: освоение знают двое — кто взял и у кого взяли; третьему оно выдало бы чужой захват.
      if (planet.integration?.claim !== viewerId) delete planet.integration;
      // Счётчик вылетов порта (`sortie`): чужие удары сняты целиком (`strikes` выше), а
      // убыль топлива и начавшаяся перезарядка выдали бы скрытый вылет и без них.
      delete planet.sortie;
      for (const building of planet.buildings) delete building.repair;
      if (planet.fortress) {
        if (identify.has(planet.id)) {
          planet.fortress = { level: planet.fortress.level, damageCursor: planet.fortress.damageCursor };
        } else delete planet.fortress;
      }
    }
    // FORT-5.13. `priorKind` — СЛУЖЕБНАЯ память конверсии («чем узел был до крепости»),
    // и наружу она не идёт НИКОМУ: само её наличие выдаёт стоящую крепость, а значение —
    // исходный вид местности под ней. Неопознанный узел отдавал бы и то и другое, а
    // запомненный — конверсию, случившуюся уже после последнего наблюдения (в снимке
    // памяти этого поля нет). Режется до развилки видимости и у всех сразу, как `fog` и
    // поток ГСЧ: внутреннее поле ядра, которому в проекции делать нечего.
    delete planet.priorKind;
    // Ждущий флот (`joinsOnArrival`) ещё не в игре: зритель знает только свой — он и есть
    // цель, куда вести флот. Чужой выдал бы состав и место до всякой разведки.
    if (planet.awaitingFleets) {
      const own = planet.awaitingFleets.filter((f) => f.owner === viewerId);
      if (own.length > 0) planet.awaitingFleets = own;
      else delete planet.awaitingFleets;
    }
    if (planet.owner === viewerId || identify.has(planet.id)) continue;
    // FORT-6.1: площадка крепости на развилке — не топология карты, а сооружение, и само
    // её существование говорит «здесь стоит (или стояла) крепость». Провинции видны всем
    // (они и есть карта), а площадку, которую зритель не видел ни разу, он не получает
    // вовсе — иначе туман выдавал бы каждую крепость на дорогах. Увиденную помнит, как и
    // любой мир.
    if (isForkSite(planet) && !memory?.[planet.id]) {
      delete view.planets[planet.id];
      continue;
    }
    // Ангар чужого мира не виден НИКОГДА (SHU-1.1): челнок стоит внутри порта, а не на
    // орбите — снаружи видно здание, но не то, сколько машин в нём. Единственное
    // исключение выше по функции: шпионаж (окно разведки опознаёт мир) вскрывает его
    // целиком и сюда не доходит.
    delete planet.hangar;
    // ROS-1.5: плацдарм — войска НА ЗЕМЛЕ чужого мира, и виден он ровно там же, где
    // виден гарнизон. На неопознанном мире его быть не должно: иначе десант соседа
    // выдавал бы и сам факт вторжения, и место, куда игрок не смотрит. В памятном
    // снимке его нет намеренно — плацдарм живёт часы, и «помнить» его значило бы
    // показывать заведомо протухшее.
    delete planet.beachheads;
    const snap = memory?.[planet.id];
    // Survey alone reveals only the sector type. Never refresh its history through fog.
    if (snap?.annihilated) planet.annihilated = true;
    else delete planet.annihilated;
    if (snap) {
      planet.owner = snap.owner;
      planet.garrison = snap.garrison.map((s) => ({ ...s }));
      planet.buildings = snap.buildings.map((b) => {
        const visible = { ...b };
        delete visible.repair;
        return visible;
      });
      planet.resources = {};
      if (snap.terrain === undefined) delete planet.terrain;
      else planet.terrain = snap.terrain;
      if (snap.planetType === undefined) delete planet.planetType;
      else planet.planetType = snap.planetType;
      if (snap.kind === undefined) delete planet.kind;
      else planet.kind = snap.kind;
      remembered.push(planet.id);
    } else {
      planet.owner = null;
      planet.garrison = [];
      planet.buildings = [];
      planet.resources = {};
      // A province the viewer's ship has been inside keeps the type that ship found there
      // (`surveyed`), and only the type: owner and contents still take a scan.
      const found = surveyed?.[planet.id];
      if (found?.terrain === undefined) delete planet.terrain;
      else planet.terrain = found.terrain;
      if (found?.planetType === undefined) delete planet.planetType;
      else planet.planetType = found.planetType;
      if (found?.kind === undefined) delete planet.kind;
      else planet.kind = found.kind;
    }
    // SPM-1 (owner's report 2026-11-20): a world the viewer's own spy stands on — waiting
    // there or at work — is one whose holder they know, live, as the core checks spy
    // orders by it (`spyKnownOwner`). Its owner only: contents still take a scan. Without
    // it a network client read the fog's «nobody» and greyed every task against the world
    // its spy had just reached.
    if (spiedOn.has(planet.id)) planet.owner = state.planets[planet.id]!.owner;
    // Свой наземный бой: его стороны — живые. Хозяин, гарнизон и плацдармы боя — то, с чем и
    // против кого зритель дерётся прямо сейчас; постройки, склады и посторонние берега мира
    // остаются в тумане.
    const shores = groundFights.get(planet.id);
    if (shores) {
      const live = state.planets[planet.id]!;
      planet.owner = live.owner;
      planet.garrison = live.garrison.map((st) => ({ ...st }));
      const fighting = (live.beachheads ?? []).filter((b) => shores.has(b.owner));
      if (fighting.length > 0) {
        planet.beachheads = fighting.map((b) => ({ ...b, units: b.units.map((st) => ({ ...st })) }));
      }
    }
  }
  remembered.sort();
  view.remembered = remembered;
}
