/**
 * Строители приказов игрока (MIG-5) — тонкие конструкторы конверта `Action`, которыми
 * интерфейс выписывает намерение, плюс `canTraverse` (кого пропускает чужая провинция).
 *
 * Это КЛИЕНТСКАЯ половина контракта, вторая половина которого — `actionPayloadSchemas`
 * в ядре: гейт `@void/action-layer` сверяет payload со схемой ДО редьюсера и отвечает
 * `E_BAD_PAYLOAD`, если половины разошлись. Разъезд не ловится ни typecheck'ом, ни
 * сборкой (payload здесь — `unknown`), поэтому его ловит тест рядом: каждый строитель
 * проверяется НАСТОЯЩЕЙ схемой, а не своим представлением о ней.
 *
 * Почему файл общий (`/decisions`), а не прототипный: выписать приказ обязаны оба
 * клиента, и выписать ОДИНАКОВО. Своя копия у второго клиента означала бы не «немного
 * другой код», а другой payload — то есть приказ, который сервер молча отвергнет, хотя
 * у соседнего клиента тот же жест работает. Извлечено из `game.ts` (REFP-22/27), потому
 * и чисто: из всего ядра нужны только типы и `getStance`.
 *
 * Единственное состояние здесь — счётчик `seqCounter` в `act()`: он делает id приказа
 * уникальным в пределах ОДНОЙ загрузки клиента. Это не решение и не правило мира —
 * пространство имён для id, поэтому у каждой сборки оно своё и сходиться им не нужно.
 */
import type { RadarAddress } from '../packages/shared-core/src/state/radarGoal';
import type { TreatyCommand, EmbargoChange } from '../packages/shared-core/src/state/treaties';
import {
  getStance,
  type Action,
  type DiplomaticStance,
  type GameState,
  type SpyOp,
  type StewardPosture,
} from '../packages/shared-core/src/index';

let seqCounter = 0;
/** Exported for `game.ts`'s remaining, not-yet-extracted action builders (market/
 *  division/hero/chain orders) — keeps ONE shared `seqCounter` namespace across
 *  both files rather than forking the id sequence. Not part of the public
 *  `./game` façade re-export; internal use only. */
export const act = (playerId: string, type: string, payload: unknown): Action => ({
  id: `ui:${playerId}:${seqCounter++}`,
  type,
  playerId,
  payload,
  issuedAt: 0,
});

export const moveFleet = (playerId: string, fleetId: string, to: string, attackApproach = false, follow?: string | RadarAddress) =>
  act(playerId, 'fleet.move', { fleetId, to, ...(follow && { follow }), ...(attackApproach && { attackApproach: true }) });
/** March to a continuous point ON a lane (Bytro-style): the army routes to the
 *  road and parks at fraction `t` along (`from`,`to`) instead of at a node. */
export const moveFleetEdge = (
  playerId: string,
  fleetId: string,
  edge: { from: string; to: string; t: number },
  attackApproach = false,
  follow?: string | RadarAddress,
) => act(playerId, 'fleet.move', { fleetId, toEdge: edge, ...(follow && { follow }), ...(attackApproach && { attackApproach: true }) });
export const stopFleet = (playerId: string, fleetId: string) =>
  act(playerId, 'fleet.stop', { fleetId });
// A single orbit (GDD §7.4): the only value is 'near' — "enter orbit".
export const orbitFleet = (playerId: string, fleetId: string, orbit: 'near' = 'near') =>
  act(playerId, 'fleet.orbit', { fleetId, orbit });
export const assaultFleet = (playerId: string, fleetId: string) =>
  act(playerId, 'fleet.assault', { fleetId });
/** Отступить из боя. `to` (RETR-1) уводит флот курсом на узел сразу после расцепления;
 *  без него флот только выходит из боя и остаётся на месте, как было до RETR-1. */
export const retreatFleet = (playerId: string, fleetId: string, to?: string) =>
  act(playerId, 'fleet.retreat', to === undefined ? { fleetId } : { fleetId, to });
export const attackBattle = (playerId: string, battleId: string, side?: string) =>
  act(playerId, 'battle.attack', side === undefined ? { battleId } : { battleId, side });
export const retreatBattle = (playerId: string, battleId: string, to: string) =>
  act(playerId, 'battle.retreat', { battleId, to });
/** Поставить/снять авто-отступление (RETR-2): `at` — доля оставшегося корпуса от
 *  максимального, `to` — куда уходить. Снятие — один `on: false`. */
export const orderRetreat = (
  playerId: string,
  fleetId: string,
  on: boolean,
  at?: number,
  to?: string,
) => act(playerId, 'order.retreat', on ? { fleetId, on, at, to } : { fleetId, on });
export const bombardFleet = (playerId: string, fleetId: string, on: boolean) =>
  act(playerId, 'fleet.bombard', { fleetId, on });
/** Поднять ЭСКАДРУ из порта мира по цели (SHU-1.2, адресация — SHU-4.2). Груз десанта
 *  здесь не передаётся: десантный челнок строится с бойцом внутри (SHU-5.2, `buildUnit`
 *  с `troop`). */
export const strikeShuttle = (
  playerId: string,
  // БАЗА вылета — мир с портом ИЛИ носитель (SHU-2.1), ровно одна из двух: ядро ищет
  // мир в `planets`, носитель — в `fleets`. Раньше здесь стоял голый `planetId`, и удар
  // с КАРТОЧКИ НОСИТЕЛЯ (панель флота, SHU-4.3) уезжал с id флота в поле мира —
  // отбивался `E_NO_TARGET`. Размеченная база не даёт перепутать их молча.
  base: { planetId: string } | { fleetId: string },
  squadronId: string,
  target: { targetFleetId: string } | { targetPlanetId: string },
) => act(playerId, 'shuttle.strike', { ...base, squadronId, ...target });
/** Пустить ракеты эскадры по цели (missiles-roadmap): база и цель — как у удара, `count` —
 *  размер залпа, по умолчанию одна. */
export const launchMissiles = (
  playerId: string,
  base: { planetId: string } | { fleetId: string },
  squadronId: string,
  target: { targetFleetId: string } | { targetPlanetId: string },
  count = 1,
) => act(playerId, 'missile.launch', { ...base, squadronId, ...target, count });
/** Поставить ЭСКАДРУ в патруль над точкой карты (SHU-6.2): та же база, что у удара, а
 *  цель — точка в мировых координатах, а не флот или мир. `hold` — «Держать патруль»
 *  (SHU-6.6): вернувшись, эскадра встанет снова сама. */
export const patrolShuttle = (
  playerId: string,
  base: { planetId: string } | { fleetId: string },
  squadronId: string,
  at: { x: number; y: number },
  hold = false,
) =>
  act(playerId, 'shuttle.patrol', {
    ...base,
    squadronId,
    at: { x: at.x, y: at.y },
    ...(hold ? { hold: true } : {}),
  });
/** «Домой» эскадре в воздухе — по id вылета: патрулю раньше срока (SHU-6.2), любому
 *  вылету на пути туда (SHU-6.13). Уже повернувшую домой ядро отобьёт `E_RETURNING`. */
export const recallPatrol = (playerId: string, strikeId: string) =>
  act(playerId, 'shuttle.recall', { strikeId });
/** НОВЫЙ ПРИКАЗ эскадре в воздухе (SHU-6.13) — по id вылета: другой флот или мир для
 *  удара, либо точка патруля. Радиус считается от базы, второго вылета приказ не стоит. */
export const redirectSquadron = (
  playerId: string,
  strikeId: string,
  target: { targetFleetId: string } | { targetPlanetId: string } | { at: { x: number; y: number } },
) =>
  act(playerId, 'shuttle.redirect', {
    strikeId,
    ...('at' in target ? { at: { x: target.at.x, y: target.at.y } } : target),
  });
/** «Держать патруль» у патруля в воздухе (SHU-6.6) — по id вылета. Включить можно, пока
 *  патруль не повернул домой, снять — всегда. */
export const holdPatrol = (playerId: string, strikeId: string, on: boolean) =>
  act(playerId, 'shuttle.hold', { strikeId, on });
/** Правило целей патруля в воздухе (SHU-6.18) — по id вылета: `radar` — бросаться на любую
 *  метку радара в круге, иначе только на опознанную цель. */
export const engagePatrol = (playerId: string, strikeId: string, radar: boolean) =>
  act(playerId, 'shuttle.engage', { strikeId, radar });
/** Снять «Держать патруль» с эскадры, которая ждёт дома перезарядки (SHU-6.6). Включить
 *  дома нечего: точку берут у патруля, для этого есть `patrolShuttle` с `hold`. */
export const releaseHold = (
  playerId: string,
  base: { planetId: string } | { fleetId: string },
  squadronId: string,
) => act(playerId, 'shuttle.hold', { ...base, squadronId, on: false });
/** ПЕРЕЛЁТ эскадры на другую свою базу (SHU-6.4). Обе базы размечены, как у удара: ядро
 *  ищет мир в `planets`, корабль — в `fleets`, и перепутать их молча нельзя. */
export const relocateShuttle = (
  playerId: string,
  base: { planetId: string } | { fleetId: string },
  squadronId: string,
  dest: { toPlanetId: string } | { toFleetId: string },
) => act(playerId, 'shuttle.relocate', { ...base, squadronId, ...dest });
/** ПЕРЕЛЁТ эскадры прямо из воздуха (SHU-6.13) — по id вылета, дальность от точки, где
 *  эскадра сейчас. */
export const relocateAloft = (
  playerId: string,
  strikeId: string,
  dest: { toPlanetId: string } | { toFleetId: string },
) => act(playerId, 'shuttle.relocate', { strikeId, ...dest });
/** Перегрузка ЭСКАДРЫ между космопортом мира и стоящим там носителем (SHU-2.1):
 *  `load` — с мира на борт, `unload` — с борта на мир. Соединение едет целиком. */
export const loadShuttle = (playerId: string, fleetId: string, squadronId: string, planetId?: string) =>
  act(playerId, 'shuttle.load', { fleetId, squadronId, ...(planetId ? { planetId } : {}) });
export const unloadShuttle = (playerId: string, fleetId: string, squadronId: string, planetId?: string) =>
  act(playerId, 'shuttle.unload', { fleetId, squadronId, ...(planetId ? { planetId } : {}) });
/** Делёж и слияние эскадр в пределах базы (SHU-4.2). */
export const splitSquadron = (
  playerId: string,
  base: { planetId: string } | { fleetId: string },
  squadronId: string,
  units: Array<{ unit: string; count: number }>,
) => act(playerId, 'shuttle.split', { ...base, squadronId, units });
/** Делёж эскадры В ВОЗДУХЕ (SHU-6.13) — по id вылета: отделённая часть летит своим вылетом
 *  с тем же приказом. */
export const splitAloft = (
  playerId: string,
  strikeId: string,
  units: Array<{ unit: string; count: number }>,
) => act(playerId, 'shuttle.split', { strikeId, units });
export const mergeSquadron = (
  playerId: string,
  base: { planetId: string } | { fleetId: string },
  squadronId: string,
  intoId: string,
) => act(playerId, 'shuttle.merge', { ...base, squadronId, intoId });
export const prepareArmy = (playerId: string, fleetId: string) =>
  act(playerId, 'army.prepare', { fleetId });
/** Explicit group ID, or the legacy wounded/healthy priority for type-only callers. */
export const loadArmy = (
  playerId: string,
  fleetId: string,
  unit: string,
  count = 1,
  groupOrFirst?: string,
) => act(playerId, 'army.load', {
  fleetId, unit, count,
  ...(groupOrFirst === 'wounded' || groupOrFirst === 'healthy'
    ? { first: groupOrFirst }
    : groupOrFirst !== undefined ? { group: groupOrFirst } : {}),
});
export const unloadArmy = (
  playerId: string,
  fleetId: string,
  unit: string,
  count = 1,
  group?: string,
) =>
  act(playerId, 'army.unload', { fleetId, unit, count, ...(group !== undefined ? { group } : {}) });
export const launchFleet = (playerId: string, planetId: string) =>
  act(playerId, 'fleet.launch', { planetId });
export const mergeFleet = (playerId: string, from: string, into: string) =>
  act(playerId, 'fleet.merge', { from, into });
/** Отделить часть флота. `take[i].modules` адресует КОНКРЕТНЫЙ стек (FSPLIT-1):
 *  лоадаут — часть личности стека (SM-0.3), поэтому «два крейсера» неоднозначны, пока
 *  один и тот же корпус летает и с начинкой, и голым; без поля — прежнее поведение
 *  (любой стек), `[]` — адрес голых. `takeLanding` делит десант в трюме (FSPLIT-2);
 *  без него весь десант остаётся исходному флоту, как было. */
export const splitFleet = (
  playerId: string,
  fleetId: string,
  take: Array<{ unit: string; modules?: string[]; moduleKey?: string; count: number }>,
  takeLanding?: Array<{ unit: string; count: number }>,
) => act(playerId, 'fleet.split', { fleetId, take, ...(takeLanding ? { takeLanding } : {}) });
export const buildBuilding = (playerId: string, planetId: string, building: string) =>
  act(playerId, 'building.construct', { planetId, building });
export const upgradeBuilding = (playerId: string, planetId: string, building: string) =>
  act(playerId, 'building.upgrade', { planetId, building });
/** `troop` — наземный юнит внутри десантного челнока (трейт `lander`, SHU-5.2): ядро
 *  требует его у такого челнока и отбивает у любого другого юнита, поэтому в payload
 *  он попадает только переданным. */
export const buildUnit = (
  playerId: string,
  planetId: string,
  unit: string,
  count = 1,
  troop?: string,
) =>
  act(playerId, 'unit.build', { planetId, unit, count, ...(troop !== undefined ? { troop } : {}) });
/** Build a hull with a chosen module loadout (the «Оснащение корабля» constructor).
 *  The modules ride in the `unit.build` payload; the core stamps them onto the built
 *  stack (validated + priced by `loadout.ts`), locked for good — no refit. `troop` —
 *  боец десантного челнока (SHU-5.2), как у `buildUnit`. */
export const buildShip = (
  playerId: string,
  planetId: string,
  unit: string,
  count: number,
  modules: string[],
  troop?: string,
) =>
  act(playerId, 'unit.build', {
    planetId,
    unit,
    count,
    modules,
    ...(troop !== undefined ? { troop } : {}),
  });
/** Cancel an ACTIVE (already paid) building/upgrade/unit order: refunds the unbuilt
 *  share of its cost and parks it as a resumable paused site, or with `discard` drops it
 *  for good (PRD-CANCEL, the conveyor's ×) — `seq` is the order's
 *  `construction.complete` scheduled-event seq (already read off `s.scheduled`, e.g.
 *  by `activeConstruction()`). */
export const cancelConstruction = (playerId: string, planetId: string, seq: number, discard = false) =>
  act(playerId, 'construction.cancel', discard ? { planetId, seq, discard } : { planetId, seq });
/** Resume a paused site: pays exactly what was refunded, continues from the same
 *  progress. `id` is the `PausedConstructionSite.id` (= the original order's `seq`). */
export const resumeConstruction = (playerId: string, planetId: string, id: number) =>
  act(playerId, 'construction.resume', { planetId, id });
export const engageFleet = (playerId: string, fleetId: string, targetId: string) =>
  act(playerId, 'fleet.engage', { fleetId, targetId });
/** Lay a separate immobile fortress at an owned province; terrain stays intact. */
export const deployStation = (playerId: string, planetId: string, modules?: string[]) =>
  act(playerId, 'station.deploy', { planetId, ...(modules ? { modules } : {}) });
/** Поставить космическую крепость на РАЗВИЛКУ тропы `trail` своей провинции `province`
 *  (FORT-6.1): крепость встаёт на ромб развилки, её орудия ловят каждого на этой тропе.
 *  Можно ли — решает `forkFortressRaise` (`fortressRaise.ts`) тем же правилом, что и ядро. */
export const deployForkFortress = (playerId: string, province: string, trail: number, modules?: string[]) =>
  act(playerId, 'station.deploy', { planetId: province, trail, ...(modules ? { modules } : {}) });
export const repairStation = (playerId: string, planetId: string) =>
  act(playerId, 'station.repair', { planetId });
export const repairBuilding = (playerId: string, planetId: string, building: string, uid?: string) =>
  act(playerId, 'building.repair', { planetId, building, ...(uid ? { uid } : {}) });
/** Begin researching a session technology (one active at a time — technologyModule). */
export const researchTech = (playerId: string, technology: string) =>
  act(playerId, 'technology.research', { technology });
/** RQ-1: поставить тему в хвост очереди исследований. Свободный слот и деньги — ядро
 *  начнёт её сразу; иначе она ждёт и стартует сама, когда до неё дойдёт очередь. */
export const queueTech = (playerId: string, technology: string) =>
  act(playerId, 'technology.queue', { technology });
/** RQ-1: снять тему из очереди — вместе с темами, чей предок без неё не изучится. */
export const dequeueTech = (playerId: string, technology: string) =>
  act(playerId, 'technology.dequeue', { technology });
/** RQ-1: переставить тему очереди на место `to` (с нуля). Выше своего предка — отказ. */
export const moveQueuedTech = (playerId: string, technology: string, to: number) =>
  act(playerId, 'technology.queue.move', { technology, to });
/** TEC-3: бесплатно закончить последние минуты своей очереди — заказ стройки по номеру
 *  или идущее исследование. Остаток длиннее `freeFinishMinutes` — ядро откажет. */
export const finishQueue = (
  playerId: string,
  ref: { kind: 'construction'; seq: number } | { kind: 'research'; technology: string },
) => act(playerId, 'queue.finish', ref);
/** «Хранитель»: hand this seat to the AI until game-time `until`, running `posture` —
 *  'defend' («Оборона», the safe default) or 'active_defend' («Активная оборона»,
 *  ST-3.3: + forecast-gated counterstrike and shuttle fire-watch on own soil).
 *  Rejected (E_STEWARD_LOCKED) until the Steward tech is researched. */
export const delegateSteward = (
  playerId: string,
  until: number,
  posture: StewardPosture = 'defend',
) => act(playerId, 'steward.delegate', { posture, until });
/** Take the seat back early (a safe no-op if nothing was delegated). */
export const recallSteward = (playerId: string) => act(playerId, 'steward.recall', {});
/** Mark (or unmark) an OWN world as a hold point (ST-2.1) — a standing order the
 *  Steward honors under any posture: never auto-evacuated, reinforced under threat. */
export const setHoldPoint = (playerId: string, planetId: string, on: boolean) =>
  act(playerId, 'steward.holdpoint', { planetId, on });
/** Declare war on (or otherwise re-stance) another commander. */
/** MAPSHARE-1: предложить / принять / расторгнуть договор об обмене картами. */
export const treatyOrder = (playerId: string, payload: TreatyCommand, transfer = false) =>
  act(playerId, transfer ? 'diplomacy.transfer' : 'diplomacy.treaty', payload);
export const setResourceEmbargo = (playerId: string, target: string, changes: EmbargoChange[]) => act(playerId, 'diplomacy.embargo', { target, changes });
export const shareMap = (playerId: string, target: string, on: boolean) =>
  act(playerId, 'diplomacy.mapshare', { target, on });
/** COAL-1: отказаться от предложения стойки, которое сделал `target`. */
export const declineOffer = (playerId: string, target: string) =>
  act(playerId, 'diplomacy.decline', { target });
export const withdrawOffer = (playerId: string, target: string, stance: DiplomaticStance) =>
  act(playerId, 'diplomacy.withdraw', { target, stance });
/** Create a coalition before inviting another player. */
export const createCoalition = (playerId: string) => act(playerId, 'coalition.create', {});
/** COAL-1: выйти из своей коалиции. */
export const leaveCoalition = (playerId: string) => act(playerId, 'coalition.leave', {});
/** Schedule another coalition member's departure. */
export const kickCoalitionMember = (playerId: string, target: string) =>
  act(playerId, 'coalition.kick', { target });
/** COAL-1: эмблема и описание своей коалиции. */
export const editCoalition = (playerId: string, emblem: string, description: string) =>
  act(playerId, 'coalition.edit', { emblem, description });
export const declareWar = (playerId: string, target: string, stance: DiplomaticStance = 'war') =>
  act(playerId, 'diplomacy.declare', { target, stance });
/** Send a spy on an operation against a world, or to wait there (`relocate`) — the named
 *  spy, or the closest free one (SPY-8/9/22). */
export const spyOn = (playerId: string, planetId: string, op: SpyOp, spyId?: number, fleetId?: string) =>
  act(playerId, 'espionage.spy', { planetId, op, ...(spyId !== undefined && { spyId }), ...(fleetId && { fleetId }) });
/** Call a named spy off its order and home to the capital (SPY-23). */
export const cancelSpy = (playerId: string, spyId: number) => act(playerId, 'espionage.cancel', { spyId });
/** Answer a turned enemy agent asking to join (SPY-18): take it in, or turn it down — it flees. */
export const answerDefector = (playerId: string, offerId: number, accept: boolean) =>
  act(playerId, accept ? 'espionage.defector.accept' : 'espionage.defector.refuse', { offerId });
/** Call a counter-intelligence agent off its post on this world (SPY-11), or the posted
 *  recon agent with `op: 'recon'` (SPY-13). */
export const recallSpy = (playerId: string, planetId: string, op?: 'recon') =>
  act(playerId, 'espionage.recall', op ? { planetId, op } : { planetId });
/** Cast a hero ability (HERO-4 dispatcher); `target` — planet id for ranged casts.
 *  Pulled ahead of the rest of the "hero engine" builder cluster (REFP-22's deferred
 *  remainder) because REFP-24's `serverChainActions` (CC-1 chain driver) needs it for
 *  its `ability`-step branch — a leaf builder, no state entanglement of its own. */
export const castHeroAbility = (
  playerId: string,
  heroId: string,
  abilityId: string,
  target?: string,
) =>
  act(playerId, 'hero.ability', { heroId, abilityId, ...(target !== undefined ? { target } : {}) });

/** Can `mover`'s fleets enter/traverse a province owned by `owner`? Neutral, your own,
 *  and players you're at war / pact / alliance with are passable; a player you're at
 *  PEACE with is blocked (you'd have to declare war first). */
export function canTraverse(state: GameState, mover: string, owner: string | null): boolean {
  if (owner == null || owner === mover) return true;
  return getStance(state, mover, owner) !== 'peace';
}

// Standing-order toggles, pulled ahead of the rest of the REFP-22 remainder (like
// `castHeroAbility` before them): `stewardGuard.ts` (REFP-25) and `aiOrders` stand
// patrols down/up, and these are leaf builders with no state entanglement.
/** Toggle the CC-2 auto-storm stance on an owned fleet (authoritative standing order). */
export const orderAuto = (playerId: string, fleetId: string, on: boolean) =>
  act(playerId, 'order.auto', { fleetId, on });
/** CC-1: set (or [] = cancel) an owned fleet's whole order chain atomically. */
export const orderChain = (playerId: string, fleetId: string, steps: ChainStep[]) =>
  act(playerId, 'order.chain', { fleetId, steps });
/** BOOST-1: toggle форс-марш on an owned fleet (+50% speed, hull wear in transit). */
export const forceMarchFleet = (playerId: string, fleetId: string, on: boolean) =>
  act(playerId, 'fleet.forcemarch', { fleetId, on });
export const pulseFleetRadar = (playerId: string, fleetId: string) =>
  act(playerId, 'fleet.radarPulse', { fleetId });
/** SM-3.4: поставить минное поле на узле, где стоит флот с заградителем. */
export const layMinesFleet = (playerId: string, fleetId: string) =>
  act(playerId, 'fleet.layMines', { fleetId });
/** Платный мгновенный ремонт корпуса всего флота (цена — `instantRepairCost`). */
export const instantRepairFleet = (playerId: string, fleetId: string) =>
  act(playerId, 'fleet.instantRepair', { fleetId });
/** Тот же ремонт, оплаченный Суверенами со счёта (забег Sector Zero). Выпускает ХОСТ после
 *  списания; гейт его от клиента не принимает — схемы у типа нет намеренно. */
export const premiumRepairFleet = (playerId: string, fleetId: string) =>
  act(playerId, 'fleet.premiumRepair', { fleetId });
/** The chain driver's runtime stamp: consumed head / armed wait deadline. */
export const chainStamp = (
  playerId: string,
  fleetId: string,
  steps: ChainStep[],
  waitUntil?: number,
) =>
  act(
    playerId,
    'chain.stamp',
    waitUntil === undefined ? { fleetId, steps } : { fleetId, steps, waitUntil },
  );

/** AUD-20: проект адаптации Роя. Приказ ДРАЙВЕРА Роя (бот забега, серверный оркестратор),
 *  а не игрока: гейт его от клиента не принимает — схемы у типа нет намеренно, а ядро
 *  отклоняет его от любого места, кроме Роя (`E_NOT_SWARM`). */
export const swarmAdapt = (playerId: string, moduleId: string, fleetId: string) =>
  act(playerId, 'swarm.adapt', { moduleId, fleetId });

export const swarmFormation = (playerId: string, armored: boolean) =>
  act(playerId, 'swarm.formation', { armored });

// Market listing, pulled ahead of the REFP-22 remainder for the same reason as the
// standing-order toggles above: `aiOrders` (ai.ts, REFP-26) places lots and must not
// import the facade back. Leaf builder — only the `MarketSide` type rides along.
import type { MarketSide } from '../packages/shared-core/src/index';
/** List an open lot on the session market (sell `amount` at `price`, or a buy bid). */
export const marketList = (
  playerId: string,
  side: MarketSide,
  resource: string,
  amount: number,
  price: number,
) => act(playerId, 'market.list', { side, resource, amount, price });

// REFP-22 (остаток): the second, scattered builder batch — the state it was
// interleaved with in game.ts has since been extracted (chains REFP-8, divisions
// REFP-13, market REFP-12), leaving pure leaf builders. Патрульный штамп отсюда ушёл
// вместе с моделью «крыло как флот» (SHU-2.2).
import type { ChainStep } from '../packages/shared-core/src/index';
/** Take (fill) up to `amount` from an open lot — buy from a sell lot / sell into a buy lot. */
export const marketTake = (playerId: string, id: string, amount?: number) =>
  act(playerId, 'market.take', amount === undefined ? { id } : { id, amount });
/** Торговец экспедиции: купить `amount` штук товара по текущему курсу. */
export const traderBuy = (playerId: string, resource: string, amount: number) =>
  act(playerId, 'trader.buy', { resource, amount });
/** Торговец экспедиции: продать `amount` штук товара по текущему курсу. */
export const traderSell = (playerId: string, resource: string, amount: number) =>
  act(playerId, 'trader.sell', { resource, amount });
/** Торговец экспедиции: продать `amount` штук `give` и на всю выручку купить `get`. */
export const traderSwap = (playerId: string, give: string, get: string, amount: number) =>
  act(playerId, 'trader.swap', { give, get, amount });
/** Глава IV: назначить флот у архива на извлечение накопителя (PVR-7.3). */
export const extractionStart = (playerId: string, fleetId: string) =>
  act(playerId, 'extraction.start', { fleetId });
/** Глава V: принять взятого пленного на борт флота у убежища (PVR-9.5). */
export const captiveLoad = (playerId: string, fleetId: string) =>
  act(playerId, 'captive.load', { fleetId });
/** Глава IV: приказ союзнику — охранять, атаковать или разведать цель (PVR-7.4). */
export const allyOrder = (
  playerId: string,
  ally: string,
  kind: 'guard' | 'attack' | 'scout',
  target: { planet: string } | { fleet: string },
) => act(playerId, 'ally.order', { ally, kind, ...target });
/** Глава IV: отменить операцию союзника. */
export const allyCancel = (playerId: string, ally: string) =>
  act(playerId, 'ally.cancel', { ally });
/** Reclaim your own lot, refunding its remaining escrow. */
export const marketCancel = (playerId: string, id: string) =>
  act(playerId, 'market.cancel', { id });
/** Designate one of your inhabited worlds as your capital (hero respawn / re-fit anchor). */
export const designateCapital = (playerId: string, planetId: string) =>
  act(playerId, 'capital.designate', { planetId });
/** Точка сбора мира-верфи (RALLY-1): куда сами летят построенные там корабли. `null`
 *  снимает точку. */
export const setGroundRally = (playerId: string, planetId: string, fleetId: string, enabled: boolean) =>
  act(playerId, 'army.rally', { planetId, fleetId, enabled });

export const setRallyPoint = (playerId: string, planetId: string, to: string | null) =>
  act(playerId, 'rally.point', { planetId, to });

/** Забрать усиление, предложенное забегом между волнами (PVR-1.4). Что предложить —
 *  `decisions/waveBoons.ts`; кому и сколько должно — `pveModule`, он же и проверяет. */
export const takeBoon = (playerId: string, tech: string) => act(playerId, 'pve.boon', { tech });
/** Пакет снабжения забега — хостовое действие: хост зовёт его, только если профиль может
 *  заплатить Сувернами (`run-supply` в `decisions/sectorZeroProgress.ts`). */
export const buySupply = (playerId: string) => act(playerId, 'pve.supply', {});
/** «Завершить экспедицию» (PVR-6.29) — хостовое действие одиночного забега: сдавшийся
 *  проигрывает сразу, засчёт тот же, что у проигранного забега. Гейт его не принимает. */
export const abandonRun = (playerId: string) => act(playerId, 'pve.abandon', {});

// --- hero engine (core heroModule, HERO-3..9): the data-driven hero actions ---
// `castHeroAbility` moved to `actions.ts` (REFP-24) — imported/re-exported in the
// REFP-22 block above alongside its siblings.
/** Raise an undeployed hero's ship at an owned world (or own fleet / allied world
 *  when the hero carries the matching spawn-marker ability). */
export const spawnHero = (playerId: string, heroId: string, at: string) =>
  act(playerId, 'hero.spawn', { heroId, at });
/** Change the hero's hull and keep the listed modules (HPR-1.7.2). Where and at what price —
 *  the refit rule of every kit change (`heroRefitMode`, HPR-1.6.1). */
export const selectHeroFlagship = (playerId: string, heroId: string, unit: string, modules: string[]) =>
  act(playerId, 'hero.flagship', { heroId, unit, modules });
export const demobilizeHero = (playerId: string, heroId: string) =>
  act(playerId, 'hero.demobilize', { heroId });
export const cancelHeroMobilization = (playerId: string, heroId: string) =>
  act(playerId, 'hero.mobilization.cancel', { heroId });

export const installHeroModule = (playerId: string, heroId: string, moduleId: string) =>
  act(playerId, 'hero.install', { heroId, moduleId });
/** Take a module back out of its bay — the hero keeps owning it, the ship just flies без него. */
export const uninstallHeroModule = (playerId: string, heroId: string, moduleId: string) =>
  act(playerId, 'hero.uninstall', { heroId, moduleId });
/** Put an owned ability into one of the hero's skill slots (HPR-1.2). The budget exists
 *  so the player can choose, not to lock them in — so this is reversible too. */
export const equipHeroAbility = (playerId: string, heroId: string, abilityId: string) =>
  act(playerId, 'hero.equip', { heroId, abilityId });
/** Take an ability back out of its slot — it stays owned, just not worn. */
export const unequipHeroAbility = (playerId: string, heroId: string, abilityId: string) =>
  act(playerId, 'hero.unequip', { heroId, abilityId });

export const fleetModuleOrder = (playerId:string,fleetId:string,module:string,target:string) =>
  act(playerId,'fleet.moduleOrder',{fleetId,module,target});
export const deployRocketMine = (playerId: string, fleetId: string, mode: 'any' | 'confirmed'|'carrier') =>
  act(playerId, 'fleet.deployRocketMine', { fleetId, mode });
export const setRocketMineMode = (playerId: string, mineId: string, mode: 'any' | 'confirmed'|'carrier') =>
  act(playerId, 'rocketMine.mode', { mineId, mode });
export const disarmRocketMine = (playerId: string, mineId: string) =>
  act(playerId, 'rocketMine.disarm', { mineId });
