/**
 * Приказы группе (REFM-228): всё, чем игрок отдаёт приказ выбранным флотам разом. Курс и
 * штурм группой (`tryMoveGroup`, `tryMoveEdgeGroup`, `tryAssaultGroup` с отложенным
 * штурмом цепочкой ядра), запрос войны, когда путь идёт через мирных (`warPrompt`,
 * `confirmWarPrompt`, `cancelWarPrompt`), слияние (`orderMerge`, `mergeGroup`), стойка
 * авто-штурма (`isAutoAssault`, `setAutoAssault`) с соседним чтением порога авто-отхода и
 * вход меню погрузки десанта (`troopsInputFor`, `troopsLiftable`).
 *
 * Модуль — владелец двух состояний. Запрос войны `warPrompt` снаружи только читают; его
 * ставят приказы группе и снимают кнопки окна. Стойку авто-штурма в соло хранит локальный
 * набор (в сети она приказ ядра): смена матча забывает его дверью {@link forgetAutoAssault},
 * сохранение схватки читает {@link soloAutoAssault}, а загрузка возвращает
 * {@link restoreAutoAssault}.
 *
 * Мир, своё место, ленту, имена мест на пути и смену выбора модуль получает хуками
 * {@link initGroupOrders} — импорт из `main.ts` был бы циклом. Приказ уходит конвейером
 * (`orderPipeline.ts`), сеть читается у `netSession.ts`, меню десанта — у владельца выбора.
 */
import type { Action, Fleet, GameState } from '../../packages/shared-core/src/index';
import {
  courseBlockers,
  fleetHoldFree,
  fleetShuttleBay,
  knownOwner,
  MAX_CHAIN_STEPS,
  getStance,
  sumUnitStat,
  type ChainStep,
} from '../../packages/shared-core/src/index';
import { requiresAssaultLanding } from '../../packages/shared-core/src/state/sectorKind';
import { garrisonUnderAssault } from '../../packages/shared-core/src/util/fleet';
import { hasKey, t } from '../../localization/runtime';
import { assaultSteps } from '../../decisions/assaultOrder';
import { bombardCommandAvailable } from '../../decisions/bombardCommand';
import { afterLoadSteps, splitByLoading, type DeferredOrder } from '../../decisions/loadingOrders';
import { mergePlan } from '../../decisions/mergeOrders';
import { refusalKeyOf, refusalText as errText } from '../../decisions/refusalText';
import { planetAssaultLandingEnabled, scoutPassageEnabled } from './matchRulesCatalog';
import { warConfirmPlan } from '../../decisions/warOrders';
import { assaultPlan } from './assaultDispatch';
import { esc } from './format';
import {
  assaultFleet,
  bombardFleet,
  canOrder,
  canOrderAll,
  ctx,
  data,
  declareWar,
  mergeFleet,
  moveFleet,
  moveFleetEdge,
  orbitFleet,
  orderAuto,
  orderChain,
  unloadArmy,
} from './game';
import { troopsPlan } from './interaction';
import { grantsLanding } from '../../packages/shared-core/src/state/treaties';
import { NET } from './netSession';
import { playerOrder } from './orderPipeline';
import { isGroundUnit } from './planetSummary';
import { houseDisplayName } from './setupSeats';
import { autoStance } from './stanceToggle';
import type { TroopsInput } from './troopsMenu';
import { armyTransferRows } from '../../decisions/armyTransferRows';
import { planFor, troopsGate } from './troopsScene';
import { assaultMovers, assaultTargetBlocker, collectBlockers, moveMovers } from './warPrompt';
import { warPromptText, warReason } from './warPromptView';

/** Что приказам группе нужно от игры. Мир, лента, имена и выбор живут в `main.ts`. */
export interface GroupOrdersHost {
  /** Мир на экране. */
  world(): GameState;
  /** Своё место. */
  me(): string;
  /** Строка в ленту. */
  note(text: string, at?: string): void;
  /** Имя места по таблице мест партии, если оно там есть. */
  seatName(id: string): string | undefined;
  /** Выделить флоты (только свои) и перерисовать панель. */
  selectFleets(ids: string[]): void;
  clearSelection(): void;
}

let game: GroupOrdersHost;

/** Поднять приказы группе: хуки игры. Зовётся из `main.ts` один раз, до первого кадра. */
export function initGroupOrders(host: GroupOrdersHost): void {
  game = host;
}

const isGround = (u: string) => isGroundUnit(u, data);

// CC-2 standing order: fleets whose owner opted into AUTO-STORM — they descend and assault
// a hostile world on arrival by themselves (the AI's autoEngage capture loop, opted-in).
const autoAssault = new Set<string>();
/** Стойка авто-штурма в соло — только для чтения: соло-драйвер и сохранение схватки. */
export const soloAutoAssault: ReadonlySet<string> = autoAssault;
/** Смена матча: стойки прошлой партии не переходят в новую. */
export function forgetAutoAssault(): void {
  autoAssault.clear();
}
/** Загрузка сохранённой схватки: вернуть стойки, записанные с ней. */
export function restoreAutoAssault(ids: readonly string[]): void {
  for (const id of ids) autoAssault.add(id);
}

interface AssaultDeparture {
  busy: readonly string[];
  choice: 'after' | 'now';
}

/** Приказ группе, отложенный до ответа на запрос войны. */
type FollowTarget = string | import('../../packages/shared-core/src/state/radarGoal').RadarAddress;
export interface WarPrompt {
  fleetIds: string[];
  destId: string;
  attackApproach?: boolean;
  follow?: FollowTarget;
  edge?: { from: string; to: string; t: number };
  blockers: string[];
  /** PC ШТУРМ command: confirm → the moved fleets also assault on arrival; the
   *  prompt reads as "this is a friendly faction's world — declare war?". */
  assault?: boolean;
  assaultDeparture?: AssaultDeparture;
  shuttle?: { action: Action; cargo: boolean };
}
// A staged move that would cross territory of a player you're at PEACE with: held
// until you confirm in the war-prompt (declaring war opens the route) or cancel.
export let warPrompt: WarPrompt | null = null;

/** Приказ группе, отложенный до ответа окна погрузки (`loadingOrders.ts`). */
interface LoadPrompt {
  /** Весь выбор: «сбросить и лететь» отдаёт приказ им всем. */
  fleetIds: string[];
  /** Флоты с идущей погрузкой или выгрузкой — им «после погрузки» ставит план. */
  busy: string[];
  order: DeferredOrder | { kind: 'edge'; attackApproach?: boolean; follow?: FollowTarget; edge: { from: string; to: string; t: number } };
  minutesLeft: number;
  /** Кто-то из занятых высаживает десант штурмом — окно говорит о высадке. */
  landing: boolean;
  /** Занятые только переоснащаются (HPR-1.6.1) — окно говорит о переоснащении. */
  refit: boolean;
}
// Приказ флоту, который ещё грузит десант: вылет снял бы погрузку, поэтому сперва окно —
// поставить приказ в план после погрузки или сбросить её и лететь. Живёт в том же слое
// `#warprompt`, что и запрос войны: одно окно подтверждения приказа, а не два.
let loadPrompt: LoadPrompt | null = null;
/** Открыто ли окно подтверждения приказа — запрос войны или окно погрузки. */
export function orderPromptOpen(): boolean {
  return warPrompt !== null || loadPrompt !== null;
}

// --- часовая погрузка десанта: ТЕПЕРЬ ЭТО ПРАВИЛО МИРА, а не клиента ----------
// Здесь ЖИЛА очередь `pendingLoads` — заказ час висел в памяти вкладки и только потом
// уходил настоящим `army.load`. Онлайн это означало, что приказ существует, только пока
// открыта вкладка: закрыл (или просто переподключился) — и он исчезал молча, без войск и
// без сообщения, а при `TIME_SCALE=1` игровой час это РЕАЛЬНЫЙ час. С CARGO-1 час считает
// ядро (`shared-core/modules/army.ts`): заказ живёт в состоянии мира как ЗАЯВКА
// (`fleet.loading`), переживает офлайн и одинаково идёт в соло и в сети. Клиенту осталось
// только ЧИТАТЬ её — правил здесь больше нет.

/** Объём трюма, уже обещанный идущими подъёмами этого флота. */
function pendingLoadCargo(fleetId: string): number {
  let n = 0;
  for (const c of game.world().fleets[fleetId]?.loading ?? []) {
    n += c.count * (data.units[c.unit]?.stats.cargoSize ?? 1);
  }
  return n;
}

/** Fail-secure: ядро не выпускает войска из гарнизона, запертого живым боем
 *  (`E_UNDER_ASSAULT`). Без этой проверки заказ ушёл бы и молча отскочил. */
export function troopsLiftable(planetId: string): boolean {
  if (!garrisonUnderAssault(game.world(), planetId)) return true;
  game.note('✖ ' + t('cargo.under-assault'));
  return false;
}

/** GRND-1: собрать вход меню десанта для флота. `null` — показывать нечего: флот не
 *  пришвартован у СВОЕГО мира, или наземных частей нет ни в гарнизоне, ни в трюме.
 *  Здесь и только здесь живая сцена превращается в числа — дальше меню чистое. */
export function troopsInputFor(fleetId: string): TroopsInput | null {
  const s = game.world();
  const ME = game.me();
  const f = s.fleets[fleetId];
  if (!f || !f.location) return null;
  const here = s.planets[f.location];
  if (!here) return null;
  const landing = f.landing ?? [];
  const mine = here.owner === ME;
  const carried = landing.filter((st) => isGround(st.unit) && st.count > 0);
  // Судьба меню — `troopsScene.ts` (REFM-173). ALLY-LAND: круг «свой мир или мир
  // союзника» здесь НЕ переписывается — задаётся вопрос про НАСТОЯЩИЙ приказ, поэтому
  // расширение круга ядром клиент подхватит сам. Вердикт ЛЕНИВЫЙ: на своём мире он не
  // нужен, а с пустым трюмом приказ не из чего собрать.
  const gate = troopsGate({
    docked: !f.movement && !f.battleId,
    worldMine: mine,
    carriesGround: carried.length > 0,
    landingAllowed: () => grantsLanding(s, knownOwner(s, ME, here.id), ME, here.id) && canOrder(s, unloadArmy(ME, fleetId, carried[0]!.unit, 1)) === null,
  });
  if (gate === 'closed') return null;
  const units = armyTransferRows(s, f, mine, data);
  if (!units.length) return null;
  return {
    units,
    capacity: sumUnitStat(f.units, data, 'cargoCapacity'),
    // The hold is shared with shuttles (SHU-5.1): squadrons aboard and out on a sortie take
    // their places too. Counted by the core's own numbers, or «max» offers places the
    // load is then refused for (`E_NO_CAPACITY`, «the hold is full»).
    used:
      sumUnitStat(landing, data, 'cargoSize') +
      fleetShuttleBay(f, data) -
      fleetHoldFree(s, f, data),
    reservedCargo: pendingLoadCargo(fleetId),
    plan: planFor(troopsPlan?.fleetId, fleetId, troopsPlan?.plan),
    asking: troopsPlan?.fleetId === fleetId && !!troopsPlan.asking,
  };
}

// --- diplomacy gate (client order layer) -------------------------------------
// A move that would cross or end on territory of a player you're at PEACE with is
// blocked: you must declare war first. Such a move opens a confirmation ("this
// declares war on …") instead of dispatching. The AI honours the same rule (see
// aiOrders); the kernel only fights once a `war` stance exists (combat.isHostile).
function blockerName(id: string): string {
  // Имя в состоянии — английское имя данных («Azure Compact»): его, как и `NAME`,
  // показывают через `houseDisplayName` (UIX-5.3).
  const name = game.world().players[id]?.name;
  return name !== undefined ? houseDisplayName(name) : (game.seatName(id) ?? id);
}
function shuttleBlocker(id: string, cargo: boolean): string | null {
  const state = game.world();
  const me = game.me();
  const owner = knownOwner(state, me, id);
  if (!owner || owner === me || getStance(state, owner, me) === 'war') return null;
  if (cargo && grantsLanding(state, owner, me, id)) return null;
  return owner;
}
export function tryShuttleWorld(action: Action, destId: string, cargo: boolean): void {
  const owner = shuttleBlocker(destId, cargo);
  if (!owner) { playerOrder(action); return; }
  warPrompt = { fleetIds: [], destId, blockers: [owner], assault: true, shuttle: { action, cargo } };
  renderWarPrompt();
}
/** Живые флоты из выбора: ссылка могла пережить сам флот (погиб, слился, доставлен). */
function livingFleets(fleetIds: readonly string[]): Fleet[] {
  const s = game.world();
  return fleetIds.map((id) => s.fleets[id]).filter((f): f is Fleet => !!f);
}
/** Order every selected fleet to a world. If the route crosses PEACE territory, stage
 *  a war-declaration prompt instead of dispatching (confirm → declare war + advance). */
export function tryMoveGroup(fleetIds: string[], destId: string, askLoading = true): void {
  const ME = game.me();
  // Отсев участников и сбор виновников — `warPrompt.ts` (REFM-57).
  const movers = moveMovers(livingFleets(fleetIds), destId);
  if (!movers.length) return;
  if (askLoading && stageLoadPrompt(movers, { kind: 'move', to: destId })) return;
  const blockers = collectBlockers(movers, id => courseBlockers(game.world(), id, { to: destId }, ctx(game.world().time).config, scoutPassageEnabled() ? data : undefined));
  if (blockers.length) {
    warPrompt = { fleetIds: movers, destId, blockers };
    renderWarPrompt();
    return;
  }
  for (const id of movers) playerOrder(moveFleet(ME, id, destId));
}
/** PC ШТУРМ: send every selected fleet at `destId` (someone else's capturable world)
 *  and assault on arrival. A peaceful target/route stages the war prompt first —
 *  worded as "this is a friendly faction's world". */
export function tryAssaultGroup(fleetIds: string[], destId: string, departure?: AssaultDeparture): void {
  const s = game.world();
  const ME = game.me();
  // Штурмуют ВСЕ выбранные: стоящий у цели штурмует с места (`warPrompt.ts`, REFM-57).
  const movers = assaultMovers(livingFleets(fleetIds));
  if (!movers.length) return;
  if (s.planets[destId]?.owner === ME) return game.note('✖ ' + errText('E_OWN_PLANET'), destId);
  if (!departure && stageLoadPrompt(movers, { kind: 'assault', to: destId })) return;
  const blockers = collectBlockers(movers, id => courseBlockers(s, id, { to: destId }, ctx(s.time).config, scoutPassageEnabled() ? data : undefined));
  // Штурм — не просто ход: даже по свободному маршруту нельзя высадиться на мир
  // НЕвраждебного игрока (ядро: `E_FORBIDDEN`). Спросить об этом ядро нельзя — флот
  // ещё не там, — поэтому владелец цели проверяется здесь и ТОЛЬКО здесь.
  // Владелец цели — тот, кого игрок ВИДИТ (FOG-LEAK): неразведанный мир окно войны не
  // называет; если он чужой, флот встретит границу в пути.
  const target = assaultTargetBlocker(knownOwner(s, ME, destId), ME, (owner) =>
    getStance(s, ME, owner) === 'war',
  );
  const all = target && !blockers.includes(target) ? [...blockers, target] : blockers;
  if (all.length) {
    warPrompt = { fleetIds: movers, destId, blockers: all, assault: true, ...(departure && { assaultDeparture: departure }) };
    renderWarPrompt();
    return;
  }
  dispatchAssault(movers, destId, departure);
}
/**
 * ПРОГНОЗ (не гейт): похоже ли, что к прилёту штурмовать будет нечем. Нужен ровно там,
 * где приказ издаётся НЕ сейчас, — флот ещё летит, спросить ядро про штурм нельзя
 * (оно ответит про мир, в котором флот в другом месте). Поэтому здесь остаётся ручная
 * прикидка, и она честно предупреждает, а не отменяет: десант могут догрузить в пути.
 *
 * RULES-4: там, где приказ издаётся СЕЙЧАС, этой прикидки больше нет — решает
 * `assaultVerdict` ниже.
 */
function assaultNeedsTroops(f: Fleet, planetId: string): boolean {
  const target = game.world().planets[planetId];
  if (!target || (f.landing ?? []).some((u) => u.count > 0)) return false;
  return (planetAssaultLandingEnabled() && requiresAssaultLanding(target)) || target.garrison.some((u) => u.count > 0);
}
/**
 * RULES-4. «Пройдёт ли штурм ПРЯМО СЕЙЧАС» — код отказа или `null`, от ядра.
 *
 * Спрашивается вся связка «встать на низкую орбиту → штурм» (`canOrderAll`, RULES-3):
 * штурм нелегален с дальней орбиты, поэтому вопрос об одном лишь штурме вернул бы
 * `E_WRONG_ORBIT`, а вопрос об одной орбите пропустил бы обречённую пару — и её первая
 * половина применилась бы.
 *
 * Раньше здесь стоял `assaultNeedsTroops`, то есть ОДИН отказ из шести. Остальные пять
 * (`E_OWN_PLANET`, `E_FORBIDDEN` по миру союзника, `E_UNDER_ASSAULT`,
 * `E_ORBIT_CONTESTED`, `E_NOT_CAPTURABLE`) клиент не знал и честно доезжал до отказа —
 * то есть обещанного «одно понятное сообщение вместо потока E_*» предикат не давал.
 */
function assaultVerdict(fleetId: string, f: Fleet): string | null {
  const ME = game.me();
  return canOrderAll(
    game.world(),
    f.orbit === 'near'
      ? [assaultFleet(ME, fleetId)]
      : [orbitFleet(ME, fleetId, 'near'), assaultFleet(ME, fleetId)],
  );
}
/**
 * Удар по миру под выбором — правило 3г `cmdPresence.ts` (заказ владельца 2026-11-01):
 * штурм и бомбардировка стоят в ряду команд и видны, только когда ядро их пропустит.
 *
 * Мир, который выбор может штурмовать С МЕСТА прямо сейчас, или `null`. Все флоты выбора
 * стоят над одним миром (не в пути, не в бою), и хоть одному ядро разрешает штурм. Ряд
 * спрашивает это каждый кадр, поэтому флоту на орбите — проба с памятью (`canOrder`), а
 * связка с переводом на орбиту (`assaultVerdict`, без памяти) — только тому, кто не на ней.
 */
export function assaultHereTarget(fleetIds: readonly string[]): string | null {
  const fleets = livingFleets(fleetIds);
  const at = fleets[0]?.location ?? null;
  if (!at || fleets.some((f) => f.location !== at || f.movement || f.battleId)) return null;
  const ME = game.me();
  const target = game.world().planets[at];
  const landingRequired = !!target && planetAssaultLandingEnabled() && requiresAssaultLanding(target);
  const ok = fleets.some((f) => {
    if (landingRequired && !(f.landing ?? []).some((unit) => unit.count > 0)) return false;
    return f.orbit === 'near'
      ? canOrder(game.world(), assaultFleet(ME, f.id)) === null
      : assaultVerdict(f.id, f) === null;
  });
  return ok ? at : null;
}

/** Флоты выбора, которым ядро сейчас разрешит включить (`on`) или выключить бомбардировку.
 *  Переключают только тех, у кого она в другом положении: включённую не включают дважды. */
export function bombardFleetsFor(fleetIds: readonly string[], on: boolean): string[] {
  const s = game.world();
  const ME = game.me();
  return livingFleets(fleetIds)
    .filter(
      (f) =>
        bombardCommandAvailable(s, f, ME, data, on) &&
        canOrder(s, bombardFleet(ME, f.id, on)) === null,
    )
    .map((f) => f.id);
}

/** Почему бомбардировку не включить (ключ локали), когда цель под флотом ЕСТЬ
 *  (`bombardCommandAvailable`), а ядро отказывает, — бой, вражеская орбита и т. п.
 *  (`decisions/orderGate.ts`: приказ есть — кнопка видна с причиной). `null` — нечего сказать. */
export function bombardBlockFor(fleetIds: readonly string[]): string | null {
  const s = game.world();
  const ME = game.me();
  for (const f of livingFleets(fleetIds)) {
    if (!bombardCommandAvailable(s, f, ME, data, true)) continue;
    const code = canOrder(s, bombardFleet(ME, f.id, true));
    if (code) return hasKey(refusalKeyOf(code)) ? refusalKeyOf(code) : 'order.why.not-now';
  }
  return null;
}

/**
 * Издать связку приказов штурма для флота, стоящего у цели (`assaultOrder.ts`, REFM-141):
 * штурмуют с БЛИЖНЕЙ орбиты, поэтому перевод на неё идёт в паре со штурмом и только если
 * флот не там. Годность самого штурма к этому моменту уже подтвердило ядро (правило 1).
 */
function issueAssault(id: string, orbit: string | undefined): boolean {
  const ME = game.me();
  return assaultSteps(orbit).every(step =>
    playerOrder(step === 'orbit-near' ? orbitFleet(ME, id, 'near') : assaultFleet(ME, id)),
  );
}

function dispatchAssault(fleetIds: string[], destId: string, departure?: AssaultDeparture): void {
  if (game.world().planets[destId]?.owner === game.me()) return;
  const waitForCargo = (id: string) => departure?.choice === 'after' && departure.busy.includes(id);
  const ME = game.me();
  // Правила штурма группой — `assaultDispatch.ts` (REFM-167): стоящий у цели штурмует
  // СЕЙЧАС и получает вердикт ЯДРА (RULES-4: приказ издаётся сейчас, значит ядро знает
  // всю связку запретов), летящему ядро ответить не может — ему только предупреждение,
  // приказ всё равно уходит (десант можно погрузить в пути). Жалоба ОДНА на группу:
  // пять флотов без десанта высыпали бы пять одинаковых строк, и журнал утонул бы.
  const views = fleetIds.flatMap((id) => {
    const f = game.world().fleets[id];
    if (!f) return []; // правило 5: погибших в списке нет
    const parked = f.location === destId && !f.movement;
    return [
      {
        id,
        parked,
        refusal: parked ? assaultVerdict(id, f) : null,
        lacksTroops: !parked && assaultNeedsTroops(f, destId) && !(waitForCargo(id) && f.loading?.length),
      },
    ];
  });
  const plan = assaultPlan(views);
  const warnText = (w: NonNullable<typeof plan.warn>): string =>
    w.kind === 'no-troops'
      ? t('log.assault.warn-no-troops')
      : w.code === 'E_NO_TROOPS'
        ? t('log.assault.no-troops')
        : '✖ ' + errText(w.code);
  let issued = false;
  for (const [i, step] of plan.steps.entries()) {
    // Жалоба встаёт ПЕРЕД действием вызвавшего её флота (правило 4): иначе в журнале
    // «не смог» оказалось бы раньше приказов, которые ушли до него.
    if (i === plan.warnAt && plan.warn) game.note(warnText(plan.warn), destId);
    if (step.kind === 'refused') continue;
    if (step.kind === 'storm') {
      // already parked at the target — storm right away (orbit first if needed)
      if (issueAssault(step.id, game.world().fleets[step.id]?.orbit)) issued = true;
      continue;
    }
    // A chain waits for cargo transfers. A confirmed immediate departure explicitly
    // starts movement first, which cancels those transfers through fleet.departed.
    if (departure?.choice === 'now' && departure.busy.includes(step.id) &&
      !playerOrder(moveFleet(ME, step.id, destId))) continue;
    const existing = waitForCargo(step.id) ? game.world().orders?.[step.id]?.steps ?? [] : [];
    const steps = afterLoadSteps({ kind: 'assault', to: destId }, existing, MAX_CHAIN_STEPS);
    if (playerOrder(orderChain(ME, step.id, steps))) issued = true;
  }
  if (issued) game.clearSelection();
}
/** As tryMoveGroup, but the target is a point on a lane (continuous order). Either lane
 *  endpoint sitting on PEACE territory blocks the march until war is declared. */
export function tryMoveEdgeGroup(
  fleetIds: string[],
  edge: { from: string; to: string; t: number },
  askLoading = true,
  attackApproach = false,
  follow?: FollowTarget,
): void {
  const ME = game.me();
  if (askLoading && stageLoadPrompt(fleetIds, { kind: 'edge', edge, ...(attackApproach && { attackApproach }), ...(follow && { follow }) })) return;
  // Марш упирается в ОБА конца лейна (`warOrders.ts`, REFM-59), а не только в «куда».
  const blockers = collectBlockers(fleetIds, id => courseBlockers(game.world(), id, { toEdge: edge }, ctx(game.world().time).config, scoutPassageEnabled() ? data : undefined));
  if (blockers.length) {
    warPrompt = { fleetIds: [...fleetIds], destId: edge.to, edge, blockers, ...(attackApproach && { attackApproach }), ...(follow && { follow }) };
    renderWarPrompt();
    return;
  }
  for (const id of fleetIds) playerOrder(moveFleetEdge(ME, id, edge, attackApproach, follow));
}
/** Confirm the staged move: declare war on each blocker (opens the lanes), then issue
 *  the held move for every fleet. War-first ordering means the routes are clear when
 *  the moves apply (solo: sequential; net: server applies in send order). */
export function confirmWarPrompt(): void {
  if (!warPrompt) return;
  const ME = game.me();
  const wp = warPrompt;
  warPrompt = null;
  hideWarPrompt();
  if (wp.shuttle) {
    const owner = shuttleBlocker(wp.destId, wp.shuttle.cargo);
    if (owner && !wp.blockers.includes(owner)) return tryShuttleWorld(wp.shuttle.action, wp.destId, wp.shuttle.cargo);
    if (owner && !playerOrder(declareWar(ME, owner))) return;
    playerOrder(wp.shuttle.action);
    return;
  }
  if (wp.assault && game.world().planets[wp.destId]?.owner === ME) return;
  const target = wp.edge ? { toEdge: wp.edge } : { to: wp.destId };
  const blockers = collectBlockers(wp.fleetIds, id => courseBlockers(game.world(), id, target, ctx(game.world().time).config, scoutPassageEnabled() ? data : undefined));
  const owner = knownOwner(game.world(), ME, wp.destId);
  if (wp.assault && owner && owner !== ME && getStance(game.world(), ME, owner) !== 'war' && !blockers.includes(owner)) blockers.push(owner);
  if (blockers.some(id => !wp.blockers.includes(id))) {
    warPrompt = { ...wp, blockers };
    return renderWarPrompt();
  }
  wp.blockers = blockers;
  // Порядок шагов держит `warOrders.ts` (REFM-59): все объявления войны идут ПЕРВЫМИ,
  // иначе приказ упрётся в те же запертые лейны и будет отвергнут ядром.
  for (const step of warConfirmPlan(wp)) {
    if (step.kind === 'declare-war') { if (!playerOrder(declareWar(ME, step.on))) return; }
    else if (step.kind === 'assault') dispatchAssault([...step.fleetIds], step.destId, wp.assaultDeparture);
    else if (step.kind === 'move-edge')
      for (const id of step.fleetIds) playerOrder(moveFleetEdge(ME, id, step.edge, wp.attackApproach, wp.follow));
    else for (const id of step.fleetIds) playerOrder(moveFleet(ME, id, step.destId));
  }
  if (blockers.length) game.note(t('log.war.declared'));
}
/** Закрыть окно подтверждения приказа без приказа: и запрос войны, и окно погрузки. */
export function cancelWarPrompt(): void {
  warPrompt = null;
  loadPrompt = null;
  hideWarPrompt();
}

/** Есть ли в выборе флот с идущей погрузкой, высадкой или переоснащением героя — тогда приказ ждёт ответа окна.
 *  Спрашивают только УЛЕТАЮЩИХ: стоящий над целью штурма никуда не летит, и его высадку
 *  этот приказ не отменит. */
function stageLoadPrompt(fleetIds: string[], order: LoadPrompt['order']): boolean {
  const leaving = livingFleets(fleetIds).filter(
    (f) => order.kind !== 'assault' || f.location !== order.to || !!f.movement,
  );
  const split = splitByLoading(leaving, game.world().time);
  if (!split.busy.length) return false;
  loadPrompt = {
    fleetIds: [...fleetIds],
    busy: split.busy,
    order,
    minutesLeft: split.minutesLeft,
    landing: split.landing,
    refit: split.refit,
  };
  renderLoadPrompt();
  return true;
}

/** Ответ окна погрузки. `after` — занятым флотам приказ встаёт в план после погрузки,
 *  свободные уходят сразу; `now` — приказ всем сразу, вылет снимает погрузку. */
export function confirmLoadPrompt(choice: 'after' | 'now'): void {
  const lp = loadPrompt;
  if (!lp) return;
  loadPrompt = null;
  hideWarPrompt();
  if (lp.order.kind === 'assault')
    return tryAssaultGroup(lp.fleetIds, lp.order.to, { busy: lp.busy, choice });
  const ME = game.me();
  let ids = lp.fleetIds;
  if (choice === 'after' && lp.order.kind !== 'edge') {
    const plans = (game.world() as { orders?: Record<string, { steps: ChainStep[] }> }).orders;
    for (const id of lp.busy) {
      playerOrder(
        orderChain(ME, id, afterLoadSteps(lp.order, plans?.[id]?.steps ?? [], MAX_CHAIN_STEPS)),
      );
    }
    ids = ids.filter((id) => !lp.busy.includes(id));
    if (!ids.length) return;
  }
  const o = lp.order;
  if (o.kind === 'edge') tryMoveEdgeGroup(ids, o.edge, false, o.attackApproach, o.follow);
  else tryMoveGroup(ids, o.to, false);
}

function renderLoadPrompt(): void {
  const el = document.getElementById('warprompt');
  if (!el || !loadPrompt) return;
  // Точку на лейне в план не поставить — шаг плана умеет только мир (`loadingOrders.ts`).
  // Высадка — свои слова окна: отменяется она так же, как погрузка.
  const vars = { n: loadPrompt.busy.length, m: loadPrompt.minutesLeft };
  const txt = loadPrompt.landing
    ? {
        title: t('loadprompt.landing.title'),
        body: t('loadprompt.landing.body', vars),
        after: t('loadprompt.landing.after'),
        now: t('loadprompt.landing.now'),
      }
    : loadPrompt.refit
      ? {
          title: t('loadprompt.refit.title'),
          body: t('loadprompt.refit.body', vars),
          after: t('loadprompt.refit.after'),
          now: t('loadprompt.refit.now'),
        }
      : {
          title: t('loadprompt.title'),
          body: t('loadprompt.body', vars),
          after: t('loadprompt.after'),
          now: t('loadprompt.now'),
        };
  const after =
    loadPrompt.order.kind === 'edge' ? '' : `<button class="lp-after">${txt.after}</button>`;
  el.innerHTML =
    `<div class="wpbox">` +
    `<div class="wp-head">⏳ ${txt.title}</div>` +
    `<div class="wp-body">${txt.body}</div>` +
    `<div class="wp-actions">${after}<button class="lp-now">${txt.now}</button>` +
    `<button class="wp-no">${t('loadprompt.cancel')}</button></div>` +
    `</div>`;
  el.classList.add('show', 'calm');
}
function renderWarPrompt(): void {
  const el = document.getElementById('warprompt');
  if (!el || !warPrompt) return;
  // Что написано и что на кнопках — `warPromptView.ts` (REFM-168): у штурма война и есть
  // цель (прямой вопрос ДА/НЕТ), у транзита она попутная, поэтому кнопка называет
  // ПОСЛЕДСТВИЕ («объявить войну») — «ДА» тут читалось бы как «да, лететь».
  // Имена виновников — чужой ввод в разметке, поэтому экранируются (правило 4).
  const names = warPrompt.blockers.map((b) => esc(blockerName(b))).join(', ');
  const text = warPromptText(warReason(warPrompt.assault));
  el.innerHTML =
    `<div class="wpbox">` +
    `<div class="wp-head">⚔ ${t(text.title)}</div>` +
    `<div class="wp-body">${t(text.body, { names })}</div>` +
    `<div class="wp-actions"><button class="wp-no">${t(text.no)}</button>` +
    `<button class="wp-yes">${t(text.yes)}</button></div>` +
    `</div>`;
  el.classList.remove('calm');
  el.classList.add('show');
}
function hideWarPrompt(): void {
  document.getElementById('warprompt')?.classList.remove('show', 'calm');
}

/** Order `movers` to merge into `anchorId`. Co-located & idle fleets fuse at once;
 *  distant ones are sent to the anchor's sector and finish on arrival (pending). */
export function orderMerge(movers: string[], anchorId: string) {
  const ME = game.me();
  // Правила приказа — `mergeOrders.ts` (REFM-165): якорь только свой и живой (иначе приказ
  // отскочит, а игрок уже увидит «слито»), сам в себя не сливается, чужие и погибшие среди
  // сливаемых пропускаются молча, стоящие вместе сливаются СРАЗУ, остальные летят к якорю —
  // и точка встречи берётся у него (где стоит, а если он уже в пути — конец пути).
  const plan = mergePlan(
    Object.fromEntries(
      Object.entries(game.world().fleets).map(([id, f]) => [
        id,
        { owner: f.owner, location: f.location ?? null, movingTo: f.movement?.to ?? null },
      ]),
    ),
    movers,
    anchorId,
    ME,
  );
  if (!plan) return;
  for (const step of plan.steps) {
    if (step.kind === 'now') {
      playerOrder(mergeFleet(ME, step.mover, anchorId));
      continue;
    }
    // Догоняющего сперва отправляем в путь, и только потом объявляем слияние: ядро
    // принимает «слить» у ЛЕТЯЩЕГО (MRG-1) и держит намерение у себя (`fleet.mergeInto`),
    // поэтому вторая половина приказа больше не живёт в памяти вкладки и исполняется,
    // даже когда игрока нет. Новое намерение вытесняет прежнее самим полем.
    if (step.sendTo) playerOrder(moveFleet(ME, step.mover, step.sendTo));
    playerOrder(mergeFleet(ME, step.mover, anchorId));
  }
  game.selectFleets([anchorId]); // keep the surviving fleet selected for follow-up
  // Слияние на месте объявляет лента по событию ядра `fleet.merged` («флоты объединены ·
  // место»), и только если ядро его приняло. Здесь — лишь те, кто ещё летит к якорю:
  // о них событие придёт позже, по прилёте.
  if (plan.queued) game.note(t('log.fleet.merge-queued', { n: plan.queued }));
}

/** Merge button on a multi-selection: pick a docked anchor, fold the rest into it. */
export function mergeGroup(ids: string[]) {
  const s = game.world();
  const fleets = ids.map((id) => s.fleets[id]).filter((f): f is Fleet => !!f);
  if (fleets.length < 2) return;
  const anchor = fleets.find((f) => f.location && !f.movement) ?? fleets[0]!;
  orderMerge(
    ids.filter((id) => id !== anchor.id),
    anchor.id,
  );
}

/** The CC-2 auto-storm stance of a fleet — authoritative state in NET, local Set solo. */
export function isAutoAssault(fleetId: string): boolean {
  return NET
    ? ((game.world() as { autoAssault?: Record<string, true> }).autoAssault?.[fleetId] ?? false)
    : autoAssault.has(fleetId);
}
/**
 * RETR-2: порог авто-отхода, стоящий на флоте, или `null`, если приказа нет.
 *
 * Читается ИЗ СОСТОЯНИЯ в обоих режимах, в отличие от авто-штурма рядом: тот в соло
 * живёт локальной картой клиента, а этот — приказ ядра (`order.retreat`), и ядро
 * крутится в соло тоже. Своей копии заводить не нужно, а завести — значит разойтись
 * с тем, по чему считает драйвер.
 */
export function autoRetreatAt(fleetId: string): number | null {
  return (
    (game.world() as { autoRetreat?: Record<string, { at: number }> }).autoRetreat?.[fleetId]?.at ??
    null
  );
}

/** CC-2: set the auto-storm stance UNIFORMLY on the given own fleets (☰-row toggle —
 *  a mixed group snaps to one state instead of flipping each). Authoritative in NET
 *  (order.auto — the server presses the storm while you're offline), local Set solo. */
export function setAutoAssault(ids: string[], on: boolean): void {
  const ME = game.me();
  for (const id of ids) {
    // Кому стойка положена — `stanceToggle.ts` (REFM-98).
    const mine = game.world().fleets[id]?.owner === ME;
    if (autoStance(mine, isAutoAssault(id), on) === 'skip') continue;
    if (NET) playerOrder(orderAuto(ME, id, on));
    else if (on) autoAssault.add(id);
    else autoAssault.delete(id);
  }
}
