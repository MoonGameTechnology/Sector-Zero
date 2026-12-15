import { grantsLanding } from '../state/treaties';
import { announceCasualty } from './casualties';
import { captureCasualtyCost, partitionCasualtyCost } from './casualtyCost';
import type { HandlerContext } from '../kernel/module';
import type {
  CombatantRef,
  Fleet,
  GameState,
  PlanetId,
  PlayerId,
  UnitStack,
} from '../state/gameState';
import type { GameData } from '../data/schemas';
import { cappedUnitBreakdown, type StackContribution } from './stacks';
import { classShares, poolsTotal, targetClassOf, type ClassPools } from './groundTargets';
import { formationShares } from './formation';
import { effectiveStats } from './loadout';
import { getStance, type DiplomacyCapability } from '../state/diplomacy';
import { MISSILE_TRAIT } from '../state/minefields';
import { unitHasTrait } from '../data/traits';
import { laneTrunks, T_EPS, type TrunkSpan } from '../state/roads';
import { fortressSiteOf, refreshFortressBody } from '../state/fortress';
import { divertFortressDamage } from './fortressDamage';
import { legTimeAt } from '../state/fleetPosition';

/**
 * Shared combat primitives — the damage model, combatant-side accessors,
 * hostility test and lane-occupancy math used by the combat family of modules
 * (`combat` melee battles, `orbital` AA/bombardment,
 * `intercept` lane crossings). A helper library, NOT a module: the modules stay
 * decoupled from each other (invariant #3) and share only these pure(ish)
 * functions, exactly like `util/fleet.ts` / `state/route.ts`.
 */

/** Stalemate safety valve: a battle is force-resolved (winner null) once its round
 *  counter EXCEEDS this — shared by the live combat module and the previewBattle
 *  forecast so the two can never drift apart. */
export const MAX_COMBAT_ROUNDS = 240;

export { TIER_ORDER, LINE_SHARE, unitTier, lineShares, type Tier } from './formation';

// --- combatant side access (ships / landing troops / planet garrison) --------

export function sideUnits(state: GameState, ref: CombatantRef): UnitStack[] | null {
  switch (ref.kind) {
    case 'fleet':
      return state.fleets[ref.fleetId]?.units ?? null;
    case 'landing': {
      const f = state.fleets[ref.fleetId];
      return f ? (f.landing ?? []) : null;
    }
    // ROS-1.5: плацдарм — тот же десант, только держит его МИР, а не флот.
    // MSB-4: плацдармов на мире может быть несколько, и адресует их ВЛАДЕЛЕЦ в ссылке.
    case 'beachhead':
      return beachheadOf(state, ref.planetId, ref.owner)?.units ?? null;
    case 'garrison':
      return state.planets[ref.planetId]?.garrison ?? null;
  }
}

/** Плацдарм КОНКРЕТНОГО владельца на мире (MSB-4). Один аксессор на всех читателей:
 *  список короткий (по числу штурмующих), а искать его руками в семи местах значило бы
 *  семь раз повторить правило «плацдарм адресуется парой (мир, владелец)». */
export function beachheadOf(
  state: GameState,
  planetId: string,
  owner: PlayerId,
): { owner: PlayerId; units: UnitStack[] } | undefined {
  return state.planets[planetId]?.beachheads?.find((b) => b.owner === owner);
}

export function setSideUnits(state: GameState, ref: CombatantRef, units: UnitStack[]): void {
  switch (ref.kind) {
    case 'fleet': {
      const f = state.fleets[ref.fleetId];
      if (f) f.units = units;
      return;
    }
    case 'landing': {
      const f = state.fleets[ref.fleetId];
      if (f) f.landing = units;
      return;
    }
    case 'beachhead': {
      const beachhead = beachheadOf(state, ref.planetId, ref.owner);
      if (beachhead) beachhead.units = units;
      return;
    }
    case 'garrison': {
      const p = state.planets[ref.planetId];
      if (p) p.garrison = units;
      return;
    }
  }
}

export function sideAlive(state: GameState, ref: CombatantRef): boolean {
  const units = sideUnits(state, ref);
  return !!units && units.some((s) => s.count > 0);
}

/** All living units fire with linear hull health and soft 20/10 efficiency.
 * The breakdown also feeds veteran credit, using exactly the same contributions. */
export function sideDamageBreakdown(
  state: GameState,
  ref: CombatantRef,
  data: GameData,
  stat: 'attack' | 'defense',
): { total: number; rows: StackContribution[] } {
  const units = sideUnits(state, ref);
  if (!units) return { total: 0, rows: [] };
  const rows = cappedUnitBreakdown(units, data, stat);
  let total = 0;
  for (const row of rows) total += row.damage;
  return { total, rows };
}

/**
 * ЗАПИСАТЬ ЗАСЛУГУ ЗА РАУНД (VET-2): развесить `dealt` — то, что РЕАЛЬНО легло на врагов
 * после хука и делёжа, — по стекам, которые этот залп и выпустили.
 *
 * Развеска по доле в ЗАЛПЕ, а не по числу стволов: стек из двух тяжёлых копий сделал
 * больше, чем стек из двух катеров, и медаль обязана это различать. Доля берётся от
 * `volley` (залп ДО хука), а множится на `dealt` (после) — так технология или аура,
 * усилившая сторону, достаётся всем её стекам пропорционально, а не одному.
 *
 * Пишется величина НА ЮНИТ (см. {@link UnitStack.damageDealt}), и только если она
 * положительна: транспорт, стоявший в линии огня с нулевой пушкой, поля не заводит —
 * «не стрелял» и «стрелял на ноль» для медали разные вещи.
 */
export function creditVolley(
  state: GameState,
  ref: CombatantRef,
  shot: { total: number; rows: StackContribution[] },
  dealt: number,
): void {
  if (shot.total <= 0 || dealt <= 0) return;
  const units = sideUnits(state, ref);
  if (!units) return;
  for (const row of shot.rows) {
    if (row.damage <= 0) continue;
    const stack = units[row.index];
    if (!stack || stack.count <= 0) continue;
    stack.damageDealt =
      (stack.damageDealt ?? 0) + ((row.damage / shot.total) * dealt) / stack.count;
  }
}

/** Растут ли у сил `owner` ветераны: фракция может запретить их данными
 *  (`FactionDef.veterans: false` — Рой). Игрок без фракции или с неизвестной — растут,
 *  как и было до флага. Проверяют ВСЕ места начисления заслуги, иначе у запрещённой
 *  фракции копилась бы одна из двух линий медалей. */
export function earnsMerit(
  state: GameState,
  owner: string | null | undefined,
  data: Pick<GameData, 'factions'>,
): boolean {
  const faction = owner ? state.players[owner]?.faction : undefined;
  return faction === undefined || data.factions[faction]?.veterans !== false;
}

/** Отметить пережитое сражение (VET-2): +1 каждому ЖИВОМУ стеку стороны. Зовётся один
 *  раз на закрытие боя, поэтому «пережил» здесь значит именно то, что написано — стек
 *  дожил до конца, а не «участвовал в раунде». */
export function creditBattle(state: GameState, ref: CombatantRef): void {
  const units = sideUnits(state, ref);
  if (!units) return;
  for (const stack of units) {
    if (stack.count > 0) stack.battles = (stack.battles ?? 0) + 1;
  }
}

/**
 * ALLY-LAND. Союзники ли `a` и `b` — та же дорога, что у {@link isHostile}, только про
 * другой конец шкалы: спрашиваем capability `diplomacy` (D2 владеет проекцией
 * стойка→отношение), а без модуля дипломатии честно читаем D1. Себе игрок не союзник:
 * «свой мир» — отдельное условие у каждого вызывающего, и путать их нельзя.
 *
 * В этой модели `alliance` — это И коалиция (`victory.ts` считает коалицией именно
 * взаимно-союзную клику), И обмен картами (`coverageFor` пулит разведку только по
 * `alliance`). `pact`/`peace` не делят ни того, ни другого, поэтому союзником здесь
 * считается ровно `alliance`.
 */
export function isAllied(h: HandlerContext, a: string, b: string): boolean {
  if (a === b) {
    return false;
  }
  const diplomacy = h.capability<DiplomacyCapability>('diplomacy');
  if (diplomacy) {
    return diplomacy.getRelation(h.state, a, b) === 'ally';
  }
  return getStance(h.state, a, b) === 'alliance';
}

export function mayLand(h: HandlerContext, guest: string, owner: string | null, province: string): boolean {
  return grantsLanding(h.state, owner, guest, province, owner !== null && isAllied(h, guest, owner));
}

export function isHostile(h: HandlerContext, a: string, b: string): boolean {
  if (a === b) {
    return false;
  }
  // The `diplomacy` capability (D2) owns the stance→relation projection; consult
  // it when a diplomacy module is present. Without one, fall back to the D1 read:
  // only an explicit `war` stance is hostile, and the default for an unrecorded
  // pair is `war` (FFA) — the capability's base mapping matches, so behaviour is
  // identical either way (graceful degradation, invariant #3).
  const diplomacy = h.capability<DiplomacyCapability>('diplomacy');
  if (diplomacy) {
    return diplomacy.getRelation(h.state, a, b) === 'hostile';
  }
  return getStance(h.state, a, b) === 'war';
}

// --- damage ------------------------------------------------------------------

/** THE one copy of the damage model's hull accounting, shared with the battle
 *  forecast (`previewBattle`'s `hullPool`): per-ship hull floors at 1 (a
 *  zero-hp def still takes a hit to die), a stack's current pool is its
 *  residual `hp` or full `count × perShip`. Change it here and the live model
 *  and the forecast's denominator move together — they must never drift. */
export function stackHull(
  stack: UnitStack,
  effHp: number | undefined,
): { perShip: number; pool: number } {
  const perShip = effHp !== undefined && effHp > 0 ? effHp : 1;
  return { perShip, pool: stack.hp ?? stack.count * perShip };
}

/**
 * Damage ONE stack: spends `amount` on its shield, then its hull pool, and RETURNS
 * what the stack could not absorb. Whole ships/troops are lost as the pool drops;
 * the residual pool persists on the stack (`hp`).
 */
function damageStack(
  stack: UnitStack,
  amount: number,
  data: GameData,
  deaths: { unit: string; count: number }[],
): number {
  const def = data.units[stack.unit];
  if (!def) {
    return amount;
  }
  let remaining = amount;
  const eff = effectiveStats(def, stack, data);
  const { perShip, pool: startPool } = stackHull(stack, eff.hp);

  // Ablative shield absorbs first (shields-roadmap SH-0.2); only the overflow
  // reaches the hull. A shield never kills — a ship dies only when its hull hits 0.
  const shieldPerShip = eff.shield ?? 0;
  if (shieldPerShip > 0) {
    let shield = stack.shieldHp ?? stack.count * shieldPerShip;
    const shieldAbsorbed = Math.min(remaining, shield);
    shield -= shieldAbsorbed;
    remaining -= shieldAbsorbed;
    stack.shieldHp = shield;
    if (remaining <= 0) {
      return remaining; // shield soaked it all — hull untouched
    }
  }

  let pool = startPool;
  const absorbed = Math.min(remaining, pool);
  pool -= absorbed;
  remaining -= absorbed;

  // Round-off must not leave an immortal fraction of a hull or an extra unit.
  const epsilon = 1e-10 * Math.max(1, startPool, perShip);
  if (pool <= epsilon) pool = 0;
  const newCount = Math.min(stack.count, pool <= 0 ? 0 : Math.ceil((pool - epsilon) / perShip));
  const lost = stack.count - newCount;
  if (lost > 0) {
    deaths.push({ unit: stack.unit, count: lost });
  }
  stack.count = newCount;
  stack.hp = newCount > 0 ? pool : 0;
  // Dead ships take their shields with them: cap the pool at surviving capacity.
  if (shieldPerShip > 0) {
    stack.shieldHp = newCount > 0 ? Math.min(stack.shieldHp ?? 0, newCount * shieldPerShip) : 0;
  }
  return remaining;
}

/** Can this stack be hit by the volley being distributed? Everything alive can:
 *  no hull is exempt from a volley aimed at its side. */
function isTargetable(stack: UnitStack, data: GameData): boolean {
  return stack.count > 0 && !!data.units[stack.unit];
}

/**
 * Split a volley 50/30/20, then equally per living unit within each line.
 * Optional class potency converts an equal volley share to class-specific HP loss.
 * Overkill is redistributed with the same class potency and echelon proportions.
 * Each pass conserves actual damage, including the garrison damage floor.
 *
 * `unspent` — урон, которому не нашлось живого юнита: сторона погибла раньше, чем он
 * кончился (или выжил только род войск, которому этот урон не вредит). Раньше он молча
 * терялся; теперь бой отдаёт его другим целям (`util/overflow.ts`).
 */
export function damageUnits(
  units: UnitStack[],
  totalDamage: number,
  data: GameData,
  weights?: ClassPools,
): { survivors: UnitStack[]; deaths: { unit: string; count: number }[]; unspent: number } {
  const deaths: { unit: string; count: number }[] = [];
  const potency = units.map(s => weights ? Math.max(0, weights[targetClassOf(data.units[s.unit])]) : 1);
  let remaining = Math.max(0, totalDamage);
  while (remaining > 0) {
    const shares = formationShares(units, data);
    const average = shares.reduce((sum, share, i) => sum + share * potency[i]!, 0);
    if (!(average > 0)) break;
    let leftover = 0;
    for (const [i, stack] of units.entries()) {
      if (!(shares[i]! > 0) || !(potency[i]! > 0)) continue;
      const slice = remaining * shares[i]! * potency[i]! / average;
      leftover += damageStack(stack, slice, data, deaths);
    }
    if (leftover >= remaining) break;
    remaining = leftover;
  }
  return { survivors: units.filter(s => s.count > 0), deaths, unspent: Math.max(0, remaining) };
}

/** Recover class potency from the original formation's allocations. */
export function damageByClass(
  units: UnitStack[],
  pools: ClassPools,
  data: GameData,
): { survivors: UnitStack[]; deaths: { unit: string; count: number }[]; unspent: number } {
  const shares = classShares(units, data);
  const power = (cls: keyof ClassPools): number => shares[cls] > 0 ? pools[cls] / shares[cls] : 0;
  return damageUnits(units, poolsTotal(pools), data, {
    infantry: power('infantry'), vehicle: power('vehicle'), other: power('other'),
  });
}

/**
 * Урон ПОРОВНУ на каждого живого юнита стороны, без линий и без очереди по id (ROS-1.6a,
 * заказ владельца 2026-10-24: огонь сверху «равномерно распределяет урон тика по всем
 * наземным юнитам, а не по фокусу»).
 *
 * Формула: на каждого из N живых юнитов приходится `totalDamage / N`, поэтому стек из
 * `count` юнитов получает `totalDamage × count / N` и тратит его на свой щит и запас
 * корпуса так же, как в {@link damageUnits}.
 *
 * `weights` — вес рода войск цели (ROS-1.6b: стрелки бьют пехоту и технику разным уроном).
 * Тогда N считается взвешенно, `Σ count × вес`, и юнит рода с весом `w` получает
 * `totalDamage × w / Σ count × вес`. Род с весом 0 урона не получает. Не передан — у всех
 * вес 1.
 *
 * Стек, которому досталось больше, чем он держит, гибнет, а его остаток делится между
 * выжившими по той же формуле: урон не пропадает. Каждый проход либо тратит всё, либо
 * опустошает хотя бы один стек, поэтому проходов не больше, чем стеков. Мутирует стеки
 * так же; выжившие — в исходном порядке.
 */
export function damageEvenly(
  units: UnitStack[],
  totalDamage: number,
  data: GameData,
  weights?: ClassPools,
): { survivors: UnitStack[]; deaths: { unit: string; count: number }[] } {
  const weightOf = (s: UnitStack): number =>
    weights ? Math.max(0, weights[targetClassOf(data.units[s.unit])]) : 1;
  const deaths: { unit: string; count: number }[] = [];
  let remaining = totalDamage;
  while (remaining > 0) {
    // `> 0` отсекает и вес NaN: такой род не бьётся вовсе, а не ломает деление.
    const live = units.filter((s) => isTargetable(s, data) && weightOf(s) > 0);
    const alive = live.reduce((n, s) => n + s.count * weightOf(s), 0);
    if (!(alive > 0)) {
      break; // nothing left that can be hit
    }
    let allocated = 0;
    let leftover = 0;
    for (const [i, stack] of live.entries()) {
      // Последний стек берёт точный остаток, как последняя линия в `damageUnits`:
      // деление на доли не теряет и не чеканит урон на округлении.
      const slice =
        i === live.length - 1
          ? remaining - allocated
          : (remaining * stack.count * weightOf(stack)) / alive;
      allocated += slice;
      leftover += damageStack(stack, slice, data, deaths);
    }
    if (leftover >= remaining) {
      break; // absorbed nothing — cannot happen with live stacks, but never spin
    }
    remaining = leftover;
  }
  // Стек, задетый в двух проходах, теряет юнитов дважды; наружу — одна строка на юнит,
  // в порядке первой потери.
  const lost = new Map<string, number>();
  for (const d of deaths) lost.set(d.unit, (lost.get(d.unit) ?? 0) + d.count);
  return {
    survivors: units.filter((s) => s.count > 0),
    deaths: [...lost].map(([unit, count]) => ({ unit, count })),
  };
}

/** The bus-facing wrapper over {@link damageUnits}: each loss is announced via
 *  `unit.died` (tagged with `source`), and the surviving stacks are returned. */
export function applyDamage(
  h: HandlerContext,
  units: UnitStack[],
  totalDamage: number,
  data: GameData,
  source: Record<string, unknown>,
): UnitStack[] {
  return applyDamageCounted(h, units, totalDamage, data, source).survivors;
}

/** {@link applyDamage}, который ещё и сообщает урон без цели (`unspent` у {@link damageUnits}). */
function applyDamageCounted(
  h: HandlerContext,
  units: UnitStack[],
  totalDamage: number,
  data: GameData,
  source: Record<string, unknown>,
): { survivors: UnitStack[]; unspent: number } {
  const value = captureCasualtyCost(h.state, units, data);
  const { survivors, deaths, unspent } = damageUnits(units, totalDamage, data);
  const costs = partitionCasualtyCost(deaths, value());
  for (const [index,d] of deaths.entries()) {
    // A missile (SM-3.7b) does not die as a unit: shot down by shuttles it leaves spent,
    // exactly like a point-defense kill — otherwise the expedition tally, loot drops and
    // hero XP would score an interception as a kill.
    if (unitHasTrait(data, d.unit, MISSILE_TRAIT)) continue;
    announceCasualty(h, { unit: d.unit, count: d.count, ...source, lossCost: costs[index] ?? {} });
  }
  return { survivors, unspent };
}

/**
 * Damage that has already been through the `combat.damage` hook (CORE-DMG-2).
 *
 * A compile-time brand, erased at runtime — the value stays the very same `number`,
 * so the hook still fires from the same places, the same number of times, in the same
 * order. What changes is the OTHER end: every sink below takes `HookedDamage` and
 * nothing else, so a firing channel physically cannot apply raw damage. Forgetting the
 * hook stops being a discipline problem (five channels, each remembering on its own)
 * and becomes a type error.
 *
 * Why that matters beyond tidiness: the hook is where technologies, faction passives,
 * hero auras, terrain, planet type and fortifications attach. A channel that skips it
 * silently cancels ALL of them for its share of the damage — no error, no log, just a
 * smaller number. Three channels had drifted out exactly that way before CORE-DMG-1
 * put them back.
 */
export type HookedDamage = number & { readonly __hookedDamage: unique symbol };

/** What every `combat.damage` subscriber reads off the hook's args. `attacker` and
 *  `defender` are the two concrete owners the hit is between — subscribers measure
 *  that relation (whose tech, whose fort), which is why channels call the hook per
 *  PAIR rather than once per volley. `battleId` exists only inside a melee round. */
export interface DamageHookArgs {
  phase: string;
  location: string;
  attacker: string | null;
  defender: string | null;
  battleId?: string;
  /**
   * Флот, НАНОСЯЩИЙ этот удар, когда его наносит флот (CORE-DMG-3). `undefined` —
   * стреляет не флот: планетарное ПВО, перехватчики с мира, гарнизон в бою.
   *
   * Зачем поле, а не вывод по фазе. Потребители из семьи героев (`hero.ts`,
   * `heroEffects.ts`) искали сторону через `battleId`, и это молча делало ауры и
   * пассивы ЧАСТЬЮ БЛИЖНЕГО БОЯ: вне боя `battleId` нет, хук возвращал базу, и
   * обещанные игроку «+8% урона флотам рядом» работали в свалке и молчали на обстреле
   * с орбиты, на челноках и на корабельном ПВО. Таблица «фаза → флот ли это» внутри
   * модуля героев была бы вторым живым описанием боевых каналов рядом с самими
   * каналами — разъехалась бы на первом же новом канале. Канал знает, кто стреляет;
   * он и отвечает.
   */
  attackerFleet?: string;
  /**
   * Флот, ПОЛУЧАЮЩИЙ этот удар, когда удар ложится на флот. `undefined` — бьют не по
   * флоту: по гарнизону, по постройкам, по вылету челноков, по ракете.
   *
   * Зеркало {@link attackerFleet} и по той же причине: пара владельцев не говорит, КАКОЙ
   * из флотов защитника под огнём, а прикрытие бывает у одного флота, а не у владельца.
   * Первый такой случай — орудия космической крепости: их прикрывают постройки крепости
   * (`station`), но не прикрывают обычный флот того же владельца на той же орбите
   * (замечание Codex на #1389).
   */
  defenderFleet?: string;
}

/**
 * Balance cap on pooled mitigation (PERK-2.1): however deep the pool, a defender
 * never takes less than `1 - MITIGATION_CAP` of the incoming damage.
 *
 * The pool's own shape (`1 / (1 + R)`) already approaches zero without reaching it,
 * so this is not a correctness guard — it is the owner's balance ceiling, and it
 * bites only past R = 9, far beyond anything the shipped catalogs reach. The value
 * carries over from the per-building rule that used to own the only cap in the game.
 */
export const MITIGATION_CAP = 0.9;

/** The ONE producer of {@link HookedDamage}: run `amount` through the bonus groups,
 *  then through the pooled mitigation of `combat.mitigation`. Every firing channel
 *  goes through here.
 *
 *  Three groups, because the pieces compose differently (PERK-0.1, formula
 *  `база × (1 + Σ parallel) × Π(sequential)`):
 *
 *  - **parallel** (`combat.damage.parallel`) — the MASS class. Contributions are
 *    POINTS that add up and are spent once, so each further bonus dilutes itself:
 *    an eleventh +10% adds a tenth of base onto an already-doubled total.
 *  - **sequential** (`combat.damage`) — the RARE class. Each contribution multiplies
 *    whatever came before, so its relative worth never decays. This is the older
 *    hook and keeps its name: every subscriber that existed before PERK-1.1 is a
 *    sequential one until PERK-1.2 moves the catalogs deliberately.
 *  - **mitigation** (`combat.mitigation`) — the defender's side, pooled and spent
 *    once (PERK-2.1).
 *
 *  Order between the first two does not matter (multiplication commutes) and order
 *  WITHIN each does not matter either (a sum and a product are both commutative) —
 *  which is what keeps the module manifest (invariant #6) from becoming a balance
 *  lever the moment a non-multiplier appears. */
export function hookedDamage(
  h: HandlerContext,
  amount: number,
  args: DamageHookArgs,
): HookedDamage {
  const sequential = h.hook<number>('combat.damage', amount, args);
  const parallel = h.hook<number>('combat.damage.parallel', 0, args);
  return (sequential * (1 + parallel) * mitigationFactor(h, args)) as HookedDamage;
}

/** What fraction of the incoming damage survives the defender's pooled mitigation.
 *
 *  Points below zero AMPLIFY (a hostile world offers its holder no cover, and that
 *  is how the per-source rules always read a negative `defenseBonus`). A pool at or
 *  past −1 would divide by zero or flip the sign, so it degrades to "no effect" —
 *  fail-secure, mirroring the guards the individual sources carried.
 *
 *  Exported for a channel whose SINK re-spends the damage over a target that changes as
 *  it is hit: the bombardment reports the factor it was cut by, and `construction`
 *  asks again after every felled building (FORT-5.15). */
export function mitigationFactor(h: HandlerContext, args: DamageHookArgs): number {
  return mitigationFromPool(h.hook<number>('combat.mitigation', 0, args));
}

/** The pool → surviving-fraction rule on its own, for a reader that already holds the
 *  pool (the fleet window traces `combat.mitigation` and shows the factor the fight will
 *  apply) — one rule, not a copy of it. */
export function mitigationFromPool(pool: number): number {
  if (!(1 + pool > 0)) {
    return 1;
  }
  return Math.max(1 / (1 + pool), 1 - MITIGATION_CAP);
}

/** Add two already-hooked shares. Arithmetic strips the brand, so the melee round —
 *  which hooks per attacker→defender pair and then applies one total per side — needs
 *  a way to keep the sum marked. Sound by its signature: both addends must themselves
 *  be hooked, so no raw number can enter a total through here. */
export function addHooked(a: HookedDamage, b: HookedDamage): HookedDamage {
  return (a + b) as HookedDamage;
}

/** Cap an already-hooked amount from above (never below zero). Sound for the same reason
 *  as {@link addHooked}: the input must itself be hooked, and lowering it cannot turn raw
 *  damage into hooked damage. The floor of orbital and air fire on troops (ROS-1.6) cuts
 *  what the hook let through, not what went into it. */
export function capHooked(d: HookedDamage, max: number): HookedDamage {
  return Math.min(d, Math.max(0, max)) as HookedDamage;
}

/** Положить уже прошедший хук урон на сторону боя. Возвращает урон, которому на стороне
 *  не нашлось живой цели (0 — лёг весь): залп отдаёт его другим целям (`util/overflow.ts`). */
export function applyDamageToSide(
  h: HandlerContext,
  ref: CombatantRef,
  dmg: HookedDamage,
  data: GameData,
  location: string,
  /** The battle these casualties belong to, when they belong to one. Stamped onto
   *  `unit.died` so a listener can tell a battlefield loss from an orbital AA burst,
   *  a bombardment or a shuttle strike — those kill units outside any battle (EVT-2:
   *  only a battlefield is salvageable). Omitted by exactly those callers. */
  battleId?: string,
  /** Тот же `dmg`, разложенный по роду войск цели (`util/groundTargets.ts`): тогда урон по
   *  пехоте ложится только на пехоту, по технике — только на технику. Не передан — весь
   *  урон одним телом, как всегда. */
  byClass?: ClassPools,
  /** Whose fire killed these units — stamped onto `unit.died` as `killedBy` (PVR-6.20:
   *  the expedition's combat tally credits kills to the seat that made them). The
   *  melee round names the side that landed the most damage on this one; an orbital AA
   *  burst names the world's owner; a shuttle strike names the strike's owner. Omitted
   *  when nobody owns the fire (a neutral garrison). */
  killedBy?: PlayerId | null,
  /** Class potency for orbital/air fire, applied through the same echelons. */
  evenly?: ClassPools,
  damageShares?: Record<string, number>,
): number {
  const units = sideUnits(h.state, ref);
  if (!units) {
    return dmg;
  }
  const site = ref.kind === 'fleet' ? fortressSiteOf(h.state, ref.fleetId) : undefined;
  if (ref.kind === 'fleet') {
    if (site) {
      const routed = divertFortressDamage(site, units, dmg, data);
      dmg = capHooked(dmg, routed.hullInput);
      // A fortress body is one space-domain target, never a ground-class split.
      byClass = undefined;
      evenly = undefined;
      for (const building of routed.destroyed) {
        h.emit('building.destroyed', { planetId: site.id, building: building.type, uid: building.uid, owner: site.owner });
      }
      if (routed.internalDamage > 0) h.emit('station.internal.damaged', {
        planetId: site.id, fleetId: ref.fleetId, damage: routed.internalDamage,
      });
    }
  }
  // Плацдарм адресуется миром, как и гарнизон: флота у него нет (ROS-1.5).
  const onPlanet = ref.kind === 'garrison' || ref.kind === 'beachhead';
  const source: Record<string, unknown> = onPlanet
    ? { at: location, planetId: ref.planetId }
    : { at: location, fleetId: ref.fleetId };
  if (battleId !== undefined) source.battleId = battleId;
  if (damageShares) source.damageShares = damageShares;
  if (killedBy != null) source.killedBy = killedBy;
  // Tag the casualty's owner NOW: a wiped fleet is deleted before the `unit.died`
  // event drains, so listeners (heroes / score) can't re-find it. У плацдарма
  // владелец СВОЙ — он не хозяин мира, он на него высадился.
  const owner =
    ref.kind === 'beachhead'
      ? ref.owner
      : ref.kind === 'garrison'
        ? h.state.planets[ref.planetId]?.owner
        : h.state.fleets[ref.fleetId]?.owner;
  if (owner != null) {
    source.owner = owner;
  }
  // Taking damage stamps `lastDamagedAt` — shields hold their regen for a delay
  // after being hit (shields-roadmap SH-1.1).
  if (ref.kind === 'fleet' && dmg > 0) {
    const f = h.state.fleets[ref.fleetId];
    if (f) {
      f.lastDamagedAt = h.ctx.now;
    }
  }
  const value = captureCasualtyCost(h.state, units, data);
  const laid = evenly
    ? damageUnits(units, dmg, data, evenly)
    : byClass
      ? damageByClass(units, byClass, data)
      : null;
  if (!laid) {
    const { survivors, unspent } = applyDamageCounted(h, units, dmg, data, source);
    setSideUnits(h.state, ref, survivors);
    if (site) for (const body of survivors) refreshFortressBody(site, body, data);
    return unspent;
  }
  const costs = partitionCasualtyCost(laid.deaths, value());
  for (const [index,d] of laid.deaths.entries()) {
    announceCasualty(h, {
      unit: d.unit,
      count: d.count,
      ...source,
      ...(!unitHasTrait(data, d.unit, MISSILE_TRAIT) ? { lossCost: costs[index] ?? {} } : {}),
    });
  }
  setSideUnits(h.state, ref, laid.survivors);
  return laid.unspent;
}

/** Delete a fleet whose LAST ship just died outside a battle (orbital AA or
 *  standoff fire), announcing `fleet.destroyed`. A battle-side wipe goes through
 *  the melee module's own release path instead. */
export function removeIfWiped(h: HandlerContext, fleetId: string): void {
  const after = h.state.fleets[fleetId];
  if (after && after.units.length === 0) {
    h.emit('fleet.destroyed', { fleetId: after.id, owner: after.owner });
    delete h.state.fleets[fleetId];
  }
}

/** Look up a fleet by id treating `fleets` as a plain map — an OWN key only, so a
 *  prototype-chain string (`__proto__` / `constructor` / `toString`) can never
 *  resolve to `Object.prototype` and slip a non-fleet object past validation
 *  (fail-secure: a poisoned id reads as "no such fleet", not a later crash). */
export function ownFleet(state: GameState, id: string): Fleet | undefined {
  return Object.prototype.hasOwnProperty.call(state.fleets, id) ? state.fleets[id] : undefined;
}

// --- lane occupancy (two fleets sharing a lane, GDD §7.4) ---------------------

/** |Δfraction| below which two fleets on a lane count as co-located (a crossing). */
export const INTERCEPT_TOL = 1e-6;

/**
 * A fleet's occupancy of a lane as a linear function of time: its normalized
 * position `s ∈ [0,1]` along the canonical lane (endpoints sorted `lo`→`hi`, so
 * fleets travelling opposite ways share one axis), valid over [`t0`,`t1`]. A
 * moving fleet interpolates s0→s1 across its leg; a parked fleet is constant
 * (s0===s1) over an unbounded window.
 */
export interface LaneOcc {
  lo: PlanetId;
  hi: PlanetId;
  s0: number;
  s1: number;
  t0: number;
  t1: number;
  moving: boolean;
  border?: { at: number; t: number };
}

/** Where a fleet sits on a lane as a time-parametrized segment — or null if it is
 *  at a node / gone (not on a lane). */
export function laneOccupancy(fleet: Fleet): LaneOcc | null {
  const mv = fleet.movement;
  if (mv) {
    if (mv.arrivesAt <= mv.departedAt) {
      return null; // degenerate zero-length leg — no meaningful segment
    }
    const reversed = mv.from > mv.to;
    const startT = mv.startT ?? 0;
    const endT = mv.endT ?? 1;
    return {
      lo: reversed ? mv.to : mv.from,
      hi: reversed ? mv.from : mv.to,
      s0: reversed ? 1 - startT : startT,
      s1: reversed ? 1 - endT : endT,
      t0: mv.departedAt,
      t1: mv.arrivesAt,
      moving: true,
      ...(mv.border ? { border: { at: mv.border.at, t: reversed ? 1 - mv.border.t : mv.border.t } } : {}),
    };
  }
  const e = fleet.edge;
  if (e) {
    const reversed = e.from > e.to;
    const s = reversed ? 1 - e.t : e.t;
    return {
      lo: reversed ? e.to : e.from,
      hi: reversed ? e.from : e.to,
      s0: s,
      s1: s,
      t0: -Infinity,
      t1: Infinity,
      moving: false,
    };
  }
  return null;
}

/** Normalized position of an occupant at time `t` (linear; constant if parked). */
export function posAt(occ: LaneOcc, t: number): number {
  if (!occ.moving) {
    return occ.s0;
  }
  const { border } = occ;
  if (border) {
    return t < border.at
      ? occ.s0 + ((border.t - occ.s0) * (t - occ.t0)) / (border.at - occ.t0)
      : border.t + ((occ.s1 - border.t) * (t - border.at)) / (occ.t1 - border.at);
  }
  return occ.s0 + ((occ.s1 - occ.s0) * (t - occ.t0)) / (occ.t1 - occ.t0);
}

/**
 * A fleet on a TRUNK (ROADS-3): the stretch from a world to its trail's fork, shared by
 * every road on that trail. `s` is the position as a share of the trunk from the world
 * (1 = at the fork). Two fleets on DIFFERENT lanes meet only here — on a trunk they ride
 * the same road, and its end is the fork every bypass touches.
 */
export interface TrunkOcc {
  /** `province#trail` — one key for the trunk, whichever lane it is seen from. */
  key: string;
  /** The province whose trail it is — where a meeting on it is fought. */
  province: PlanetId;
  s0: number;
  s1: number;
  t0: number;
  t1: number;
  moving: boolean;
}

/** Where on trunks a fleet is: its leg's share of each trunk the lane runs on (a window
 *  in time — a single instant for a bypass, which only touches the fork), or the point it
 *  is parked at. Empty when it is at a world or on no trunk. */
export function trunkOccupancies(state: GameState, fleet: Fleet): TrunkOcc[] {
  const out: TrunkOcc[] = [];
  const share = (span: TrunkSpan, t: number): number =>
    Math.min(1, Math.max(0, span.uAt(t) / span.length));
  const mv = fleet.movement;
  if (mv) {
    const a = mv.startT ?? 0;
    const b = mv.endT ?? 1;
    if (!(b > a) || !(mv.arrivesAt >= mv.departedAt)) return out;
    const timeAt = (f: number): number => legTimeAt(mv, f);
    for (const span of laneTrunks(state, mv.from, mv.to)) {
      const lo = Math.max(a, span.t0);
      const hi = Math.min(b, span.t1);
      if (lo > hi + T_EPS || !(span.length > 0)) continue;
      out.push({
        key: span.key,
        province: span.province,
        s0: share(span, lo),
        s1: share(span, Math.max(lo, hi)),
        t0: timeAt(lo),
        t1: timeAt(Math.max(lo, hi)),
        moving: true,
      });
    }
    return out;
  }
  const e = fleet.edge;
  if (e) {
    for (const span of laneTrunks(state, e.from, e.to)) {
      // Rounding: a fleet parked AT the fork from the far end of the lane stands at
      // `1 − t`, which may miss the span's end by an ulp.
      if (e.t < span.t0 - T_EPS || e.t > span.t1 + T_EPS || !(span.length > 0)) continue;
      const s = share(span, e.t);
      out.push({
        key: span.key,
        province: span.province,
        s0: s,
        s1: s,
        t0: -Infinity,
        t1: Infinity,
        moving: false,
      });
    }
  }
  return out;
}

/** Share of the trunk an occupant is at, at time `t` (constant if parked). */
export function trunkPosAt(occ: TrunkOcc, t: number): number {
  if (!occ.moving || occ.t1 <= occ.t0) return occ.s0;
  const k = Math.min(1, Math.max(0, (t - occ.t0) / (occ.t1 - occ.t0)));
  return occ.s0 + (occ.s1 - occ.s0) * k;
}

/** Whether two fleets are on the same lane (moving along it or parked on it), either way
 *  round — where the lane detector, not the trunk one, owns their meeting. */
export function sameLane(a: Fleet, b: Fleet): boolean {
  const la = a.movement ?? a.edge;
  const lb = b.movement ?? b.edge;
  if (!la || !lb) return false;
  return (la.from === lb.from && la.to === lb.to) || (la.from === lb.to && la.to === lb.from);
}
