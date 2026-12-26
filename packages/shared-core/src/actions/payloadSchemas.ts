import { treatySchema, embargoSchema } from '../state/treaties';
import { z } from 'zod';
import { TRADER_MAX_UNITS } from '../modules/trader';
import { MAX_RESEARCH_QUEUE } from '../modules/technology';
import { COALITION_DESC_MAX } from '../state/coalition';

/**
 * SV-1.2 — per-action-type payload schemas, enforced at the action-layer gate BEFORE the
 * reducer, so a well-formed envelope carrying a garbage payload is rejected up front
 * (CLAUDE.md invariant #5: "payload already validated by the action layer"). These mirror
 * exactly what each module handler reads off `action.payload`; they are intentionally not
 * stricter than the handlers (unknown extra keys are ignored, as the handlers ignore them),
 * only well-formedness of the fields the reducer actually consumes.
 *
 * The map is game knowledge, so it lives in shared-core (next to the modules that own the
 * actions); the generic gate stays game-agnostic and receives `isValidActionPayload` as an
 * injected validator. A type with no entry is NOT client-submittable (internal scheduled
 * actions like `arrive`, or an unknown type) — `isValidActionPayload` returns false for it.
 */

const id = z.string().min(1); // a planet / fleet / unit / building / technology id
/** Штуки одной сделки у торговца — та же граница, что проверяет модуль. */
const traderUnits = z.number().int().min(1).max(TRADER_MAX_UNITS);
const count = z.number().int().positive().safe(); // a unit count: positive safe integer

export const actionPayloadSchemas: Record<string, z.ZodType> = {
  // movement.ts
  'fleet.move': z
    .object({
      fleetId: id,
      to: id.optional(),
      attackApproach: z.boolean().optional(),
      follow: z.union([id, z.object({
        location: id, position: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
      })]).optional(),
      toEdge: z.object({ from: id, to: id, t: z.number().finite() }).optional(),
    })
    .refine((p) => p.to !== undefined || p.toEdge !== undefined, {
      message: 'fleet.move needs a `to` node or a `toEdge`',
    }),
  'fleet.stop': z.object({ fleetId: id }),
  'fleet.deployRocketMine': z.object({ fleetId: id, mode: z.enum(['any', 'confirmed','carrier']) }),
  'rocketMine.mode': z.object({ mineId: id, mode: z.enum(['any', 'confirmed','carrier']) }),
  'rocketMine.disarm': z.object({ mineId: id }),
  // Пуск ракет из ангара (missiles-roadmap): база и цель — ровно по одной, это гейт
  // обработчика; залп — до 12 ракет одним приказом.
  'missile.launch': z.object({
    planetId: id.optional(),
    fleetId: id.optional(),
    squadronId: id,
    targetFleetId: id.optional(),
    targetPlanetId: id.optional(),
    count: z.number().int().min(1).max(12).optional(),
  }),
  // orbital.ts
  'fleet.orbit': z.object({ fleetId: id, orbit: z.literal('near') }), // a single orbit (GDD §7.4)
  'fleet.bombard': z.object({ fleetId: id, on: z.boolean() }),
  // combat.ts (melee battles)
  'fleet.assault': z.object({ fleetId: id }),
  // `to` — точка отхода (RETR-1). Необязательна: без неё отступление только расцепляет
  // бой, как и раньше, поэтому старый клиент остаётся валидным.
  'fleet.retreat': z.object({ fleetId: id, to: id.optional() }),
  'battle.attack': z.object({ battleId: id, side: id.optional() }),
  'battle.retreat': z.object({ battleId: id, to: id }),
  // minefield.ts (SM-3.4): поставить минное поле на узле, где стоит флот
  'fleet.moduleOrder': z.object({fleetId:id,module:id,target:z.string().max(200)}),
  'fleet.radarPulse': z.object({ fleetId: id }),
  'fleet.layMines': z.object({ fleetId: id }),
  // army.ts
  'army.prepare': z.object({ fleetId: id }),
  'army.load': z.object({ fleetId: id, unit: id, count: count.optional(), group: id.max(128).optional(), first: z.enum(['wounded', 'healthy']).optional() }),
  'army.unload': z.object({ fleetId: id, unit: id, count: count.optional(), group: id.max(128).optional() }),
  // hero.ts
  // AUD-18: `hero.move` и `planet.annihilate` сняты — у них нет схемы, значит шлюз их не
  // примет. Второй был живым обходом: аннигилировал миры героем без этой способности.
  'hero.ability': z.object({ heroId: id, abilityId: id, target: id.optional() }),
  'hero.mobilization.cancel': z.object({ heroId: id }),
  'hero.demobilize': z.object({ heroId: id }),
  'hero.flagship': z.object({ heroId: id, unit: id, modules: z.array(id).max(32) }),
  'hero.spawn': z.object({ heroId: id, at: id }),
  'hero.equip': z.object({ heroId: id, abilityId: id }),
  'hero.unequip': z.object({ heroId: id, abilityId: id }),
  'hero.install': z.object({ heroId: id, moduleId: id }),
  'hero.uninstall': z.object({ heroId: id, moduleId: id }),
  // station.ts. `trail` — крепость на развилке этой тропы провинции `planetId` (FORT-6.1).
  'station.deploy': z.object({ planetId: id, trail: z.number().int().nonnegative().optional(), modules: z.array(id).max(16).optional() }),
  'station.repair': z.object({ planetId: id }),
  'building.repair': z.object({ planetId: id, building: id, uid: id.optional() }),
  // seatClaim.ts (ENTRY-3): схемы у `seat.claim` НЕТ намеренно, как у `seat.confirm`.
  // Заявку подаёт сервер во входе (`joinSeat.ts`), где дом сверяется со списком этого
  // матча и с ростером AvA; от клиента она прошла бы мимо обеих сверок.
  // construction.ts
  'building.construct': z.object({ planetId: id, building: id }),
  'building.upgrade': z.object({ planetId: id, building: id }),
  'unit.build': z.object({
    planetId: id,
    unit: id,
    count: count.optional(),
    // The ship loadout chosen in the «Верфь» constructor — validated/priced/stamped by
    // the reducer (validateLoadout); the schema only bounds well-formedness.
    modules: z.array(id).max(32).optional(),
    // Десантный челнок (трейт `lander`) строится сразу с наземным юнитом внутри
    // (SHU-5.2): здесь — какой именно. Проверяет и ценит его редьюсер.
    troop: id.optional(),
  }),
  // construction.ts — cancel an ACTIVE order (refund the unbuilt share, pause it) by
  // the `scheduled` event's `seq`; with `discard` the order is dropped instead of
  // paused (PRD-CANCEL); resume a paused one (pay the remainder, continue
  // from the same progress) by its `PausedConstructionSite.id` (= the original `seq`).
  'construction.cancel': z.object({
    planetId: id,
    seq: z.number().int().nonnegative(),
    discard: z.boolean().optional(),
  }),
  'construction.resume': z.object({ planetId: id, id: z.number().int().nonnegative() }),
  // technology.ts
  'technology.research': z.object({ technology: id }),
  // SES-3: sink the premium resource into one ACTIVE research (diminishing returns)
  'technology.boost': z.object({ technology: id }),
  // TEC-3: бесплатно закончить последние минуты своей очереди (стройка по номеру или
  // идущее исследование). Платное `queue.speedup` — только хоста, схемы у него нет.
  'queue.finish': z.union([
    z.object({ kind: z.literal('construction'), seq: z.number().int().nonnegative() }),
    z.object({ kind: z.literal('research'), technology: id }),
  ]),
  // RQ-1: research queue — append, remove (with dependants), move to index `to`
  'technology.queue': z.object({ technology: id }),
  'technology.dequeue': z.object({ technology: id }),
  'technology.queue.move': z.object({
    technology: id,
    to: z.number().int().nonnegative().max(MAX_RESEARCH_QUEUE - 1),
  }),
  // espionage.ts — send an agent on an operation against one world (SPY-8)
  'espionage.spy': z.object({
    planetId: id,
    fleetId: id.optional(),
    op: z.enum(['relocate', 'recon', 'sabotage', 'delay', 'disrupt', 'theft', 'research', 'counter']),
    spyId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
  }),
  // SPY-23: call a named spy off its order and home to the capital
  'espionage.cancel': z.object({ spyId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }),
  // a turned enemy agent asks to join (SPY-18): take it in, or turn it down and it flees
  'espionage.defector.accept': z.object({ offerId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }),
  'espionage.defector.refuse': z.object({ offerId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }),
  // SPY-11: call a counter-intelligence agent off its post (or off its way there);
  // SPY-13: `op: 'recon'` calls a posted recon agent off instead
  'espionage.recall': z.object({ planetId: id, op: z.enum(['counter', 'recon']).optional() }),
  // market.ts — amounts are plain positive numbers (resources accrue continuously,
  // so fractional amounts are legal); price is a positive unit price (≥ 1) — the
  // anti-wash-trade guard (SEC-A06-5): a `price: 0` listing is a free resource
  // transfer, the documented vehicle once alts exist. `.min(1)` rejects both 0
  // and negatives (the old `.nonnegative()` allowed 0, which the audit flagged).
  // CONV-9 свёл книгу в одну реализацию, и схема перестала быть объединением двух
  // диалектов: `side` теперь ОБЯЗАТЕЛЕН (книга двусторонняя), заполнение называется
  // `market.take`, отмена адресуется `id`. Прежний `market.buy` и вариант отмены по
  // `orderId` принадлежали односторонней версии ядра и ушли вместе с ней.
  'market.list': z.object({
    side: z.enum(['sell', 'buy']),
    resource: id,
    amount: z.number().finite().positive(),
    price: z.number().finite().min(1),
  }),
  'market.take': z.object({ id: id, amount: z.number().finite().positive().optional() }),
  'market.cancel': z.object({ id: id }),
  // trader.ts — торговец экспедиции («живой курс»). Клиент шлёт только «сколько штук»:
  // цену считает ядро по курсу на момент сделки, так что прислать свою цену нечем. Штуки —
  // целое ≥ 1 и не больше потолка ядра (`TRADER_MAX_UNITS`).
  'trader.buy': z.object({ resource: id, amount: traderUnits }),
  'trader.sell': z.object({ resource: id, amount: traderUnits }),
  'trader.swap': z.object({ give: id, get: id, amount: traderUnits }),
  // extraction.ts — накопитель архива главы IV: какой флот у архива ведёт извлечение.
  'extraction.start': z.object({ fleetId: id }),
  // captive.ts — пленный главы V: какой флот у взятого убежища принимает его на борт.
  'captive.load': z.object({ fleetId: id }),
  // rendezvous.ts — приказ союзнику главы IV: вид и ОДНА цель — провинция или флот.
  'ally.order': z.union([
    z.object({ ally: id, kind: z.enum(['guard', 'attack', 'scout']), planet: id }),
    z.object({ ally: id, kind: z.enum(['guard', 'attack']), fleet: id }),
  ]),
  'ally.cancel': z.object({ ally: id }),
  // diplomacy.ts — one action for the whole protocol (D2+D3): escalation applies
  // at once, a friendlier declaration records/commits a mutual-consent offer
  'diplomacy.declare': z.object({
    target: id,
    stance: z.enum(['war', 'peace', 'pact', 'alliance']),
  }),
  // MAPSHARE-1: договор об обмене картами — отдельное соглашение поверх лестницы
  // стоек (заключение по взаимному согласию, расторжение одностороннее).
  'diplomacy.treaty': treatySchema,
  'diplomacy.transfer': treatySchema,
  'diplomacy.embargo': embargoSchema,
  'diplomacy.mapshare': z.object({ target: id, on: z.boolean() }),
  // Coalition founding, declined offers, membership and public presentation.
  'diplomacy.decline': z.object({ target: id }),
  'diplomacy.withdraw': z.object({ target: id, stance: z.enum(['peace', 'pact', 'alliance']) }),
  'coalition.create': z.object({}),
  'coalition.leave': z.object({}),
  'coalition.kick': z.object({ target: id }),
  'coalition.edit': z.object({
    emblem: id,
    description: z.string().max(COALITION_DESC_MAX),
  }),
  // --- prototype-host actions (the netserver runs the prototype's kernel) -----------
  // fleet.launch/merge/split/engage: canonical `fleetOpsModule` handles these too
  // (the missing garrison→mobile-fleet link) — not prototype-only anymore, the
  // section header above is stale for this group specifically.
  'fleet.launch': z.object({ planetId: id }),
  'fleet.merge': z.object({ from: id, into: id }),
  // FSPLIT-1/2: `modules` адресует КОНКРЕТНЫЙ стек (лоадаут — часть его идентичности,
  // SM-0.3), `moduleKey` уточняет прокачку, `takeLanding` делит трюм. Без этих полей payload прежний,
  // и старые отправители (бот, крылья эскадрилий) валидируются как раньше.
  'fleet.split': z.object({
    fleetId: id,
    take: z
      .array(z.object({ unit: id, modules: z.array(id).max(8).optional(), moduleKey: z.string().min(1).max(2048).optional(), count }))
      .min(1)
      .max(32),
    takeLanding: z
      .array(z.object({ unit: id, count }))
      .max(32)
      .optional(),
  }),
  'fleet.engage': z.object({ fleetId: id, targetId: id }),
  // shuttle free-space movement (shuttleModule) — strike/return off the lane graph
  // Вылет челноков из порта (SHU-1.2). Ровно одна цель из двух — «обе или ни одной»
  // схема не выражает, это проверяет обработчик (fail-secure).
  'shuttle.strike': z.object({
    // База вылета — мир с космопортом ИЛИ флот-носитель (SHU-2.1). Ровно одна из двух,
    // как и цель: «обе или ни одной» схема не выражает, это гейт обработчика.
    planetId: id.optional(),
    fleetId: id.optional(),
    // ЭСКАДРА (SHU-4.2): летит соединение целиком, поэтому «юнит и сколько» тут больше
    // нет. Груза тоже нет — десантный челнок строится с бойцом внутри (SHU-5.2).
    squadronId: id,
    targetFleetId: id.optional(),
    targetPlanetId: id.optional(),
  }),
  // ПАТРУЛЬ (SHU-6.2): та же база и та же эскадра, что у удара, но цель — ТОЧКА карты, а
  // не флот или мир. Радиус точки от базы проверяет обработчик: схема его не знает.
  // `hold` — «Держать патруль» (SHU-6.6): вернувшись, эскадра встанет снова сама.
  'shuttle.patrol': z.object({
    planetId: id.optional(),
    fleetId: id.optional(),
    squadronId: id,
    at: z.object({ x: z.number().finite(), y: z.number().finite() }),
    hold: z.boolean().optional(),
    radar: z.boolean().optional(),
  }),
  // «Домой» эскадре в воздухе (SHU-6.2 — патруль, SHU-6.13 — любой вылет на пути туда) —
  // по id вылета: эскадры в ангаре нет, она в воздухе.
  'shuttle.recall': z.object({ strikeId: id }),
  // НОВАЯ ЦЕЛЬ или НОВАЯ ТОЧКА ПАТРУЛЯ эскадре в воздухе (SHU-6.13). Ровно одна из трёх
  // целей — «одна и только одна» схема не выражает, это гейт обработчика, как и радиус.
  'shuttle.redirect': z.object({
    strikeId: id,
    targetFleetId: id.optional(),
    targetPlanetId: id.optional(),
    at: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  }),
  // «ДЕРЖАТЬ ПАТРУЛЬ» (SHU-6.6): у патруля в воздухе — по id вылета, у эскадры, ждущей
  // дома, — по базе и эскадре (там удержание можно только снять). Какая из двух форм и
  // «ровно одна база», схема не выражает — это гейт обработчика.
  'shuttle.hold': z.object({
    strikeId: id.optional(),
    planetId: id.optional(),
    fleetId: id.optional(),
    squadronId: id.optional(),
    on: z.boolean(),
  }),
  // ПРАВИЛО ЦЕЛЕЙ патруля в воздухе (SHU-6.18): любая метка радара или только опознанная.
  'shuttle.engage': z.object({ strikeId: id, radar: z.boolean() }),
  // ПЕРЕЛЁТ на другую свою базу (SHU-6.4). И откуда, и куда — ровно одна база из двух
  // (мир или корабль): «обе или ни одной» схема не выражает, это гейт обработчика, как и
  // дальность перелёта. Две формы: эскадра ангара (база + `squadronId`) или эскадра в
  // воздухе (SHU-6.13) — по `strikeId`, как у «Домой».
  'shuttle.relocate': z.union([
    z.object({
      planetId: id.optional(),
      fleetId: id.optional(),
      squadronId: id,
      toPlanetId: id.optional(),
      toFleetId: id.optional(),
    }),
    z.object({ strikeId: id, toPlanetId: id.optional(), toFleetId: id.optional() }),
  ]),
  // Перегрузка челноков между космопортом и стоящим там носителем (SHU-2.1).
  'shuttle.load': z.object({ fleetId: id, squadronId: id, planetId: id.optional() }),
  'shuttle.unload': z.object({ fleetId: id, squadronId: id, planetId: id.optional() }),
  // Пересборка ангара (SHU-4.2). База — мир ИЛИ носитель, ровно одна из двух: как и у
  // вылета, «обе или ни одной» схема не выражает, это гейт обработчика. Эскадру в воздухе
  // (SHU-6.13) делят по `strikeId` вместо базы и эскадры ангара.
  'shuttle.split': z.union([
    z.object({
      planetId: id.optional(),
      fleetId: id.optional(),
      squadronId: id,
      units: z.array(z.object({ unit: id, count })).min(1),
    }),
    z.object({ strikeId: id, units: z.array(z.object({ unit: id, count })).min(1) }),
  ]),
  'shuttle.merge': z.object({
    planetId: id.optional(),
    fleetId: id.optional(),
    squadronId: id,
    intoId: id,
  }),
  // capital (hero respawn / re-fit anchor)
  'capital.designate': z.object({ planetId: id }),
  // точка сбора мира-верфи (RALLY-1): `to` — свой мир, `null` снимает точку
  'rally.point': z.object({ planetId: id, to: id.nullable() }),
  // забег: усиление, выбранное между волнами (PVR-1.4). `tech` сверяется с пулом
  // режима в модуле — схема отвечает только за форму конверта.
  'pve.boon': z.object({ tech: id }),
  // steward («Хранитель») — postures are data-driven; the module gates the value
  'steward.delegate': z.object({ posture: z.string().min(1), until: z.number().finite() }),
  'steward.recall': z.object({}),
  // Hold point (ST-2.1) — a player-designated standing order; the module gates
  // ownership/cap. (`steward.report` stays deliberately ABSENT: the SITREP stamp
  // is the SERVER driver's, like `chain.stamp` — a client must not forge it.)
  'steward.holdpoint': z.object({ planetId: id, on: z.boolean() }),
  // standing orders (CC-2 auto-storm, RETR-2 auto-retreat) — client toggles only.
  'order.auto': z.object({ fleetId: id, on: z.boolean() }),
  // RETR-2: порог и точка нужны только при включении — снимается приказ одним `on: false`.
  // Ступени порога закрыты списком в самом модуле; здесь достаточно формы.
  'order.retreat': z.object({
    fleetId: id,
    on: z.boolean(),
    at: z.number().optional(),
    to: id.optional(),
  }),
  // BOOST-1 форс-марш: +50% speed for hull wear while in transit — client toggle.
  'fleet.forcemarch': z.object({ fleetId: id, on: z.boolean() }),
  // Платный мгновенный ремонт корпуса (карточка флота): цена выводится из state
  // на сервере — клиент шлёт только намерение.
  'fleet.instantRepair': z.object({ fleetId: id }),
  // CC-1 order chain — the client atomically sets/cancels ([]) a fleet's whole queued
  // plan; the module re-validates against live state (known worlds, ownership).
  // `chain.stamp` is deliberately ABSENT: it is the SERVER driver's runtime stamp
  // (consumed head / armed wait deadline) — a client must not advance its own chain.
  'order.chain': z.object({
    fleetId: id,
    steps: z
      .array(
        z.union([
          z.object({ kind: z.literal('move'), to: id }),
          z.object({ kind: z.literal('wait'), hours: z.number().positive().finite() }),
          z.object({ kind: z.literal('assault') }),
          // hero ability cast as a step (CC-1 × HERO-4): the fleet's hero casts it
          // once the fleet is free; `target` — optional world for ranged casts.
          // Keep in lockstep with `state/chain.ts` — this arm was missing at first,
          // so a gated server rejected plans a solo match accepted.
          z.object({
            kind: z.literal('ability'),
            abilityId: id,
            target: id.nullable().optional(),
          }),
        ]),
      )
      .max(8),
  }),
};

/** True if `payload` is a valid payload for the client-submittable action `type`. A type
 *  with no schema (an internal scheduled action, or an unknown type) returns false — the
 *  gate then rejects it, so a client can only submit the actions it is meant to. */
export function isValidActionPayload(type: string, payload: unknown): boolean {
  // Wire action names must be entries in the catalog, never Object.prototype members.
  if (!Object.hasOwn(actionPayloadSchemas, type)) return false;
  const schema = actionPayloadSchemas[type];
  if (!schema) return false;
  return schema.safeParse(payload).success;
}

/**
 * Every wire-reachable client action type — the gate's own catalog, derived from the map
 * above so the two can never disagree.
 *
 * AUD-6: this used to live inside `testkit/arbitraries.ts`, which is not part of the
 * package's public surface. The enumerated set of legal client actions is the single most
 * useful artefact for anyone writing a client, and it was reachable only by deep-importing
 * a test-only file. It belongs next to the schemas it is computed from.
 */
export const CLIENT_ACTION_TYPES: readonly string[] = Object.keys(actionPayloadSchemas);
