import {
  RARITIES,
  SHIP_SLOT_TYPES,
  type GameData,
  type ModuleDef,
  type ShipSlots,
  type ShipSlotType,
  type UnitDef,
  type ResourceBag,
} from '../data/schemas';
import type { UnitStack } from '../state/gameState';
import { canInstall, validateInstalled, type FittingSpec, type InstallFailure } from './fitting';

// Existing stacks can carry corporate gear. Installation still uses only the
// caller's scoped catalogue in shipSpec, never this read-only lookup.
function installedModule(data: GameData, id: string): ModuleDef | undefined {
  return data.modules[id] ?? data.corporateModules?.[id];
}

/**
 * Ship-module (loadout) helpers. Pure & deterministic — no Date/random, fixed
 * iteration order (the `modules[]` array order). The single source of truth for
 * how installed modules change a hull's numbers is {@link effectiveStats}; every
 * consumer that must see module-modified stats routes through it rather than
 * reading raw `def.stats` (ship-modules-roadmap.md invariant).
 *
 * The loadout is chosen at build time and locked onto the built stack — there is
 * no refit action — so these helpers are read-only queries over a fixed loadout.
 */

/** Slot occupancy per category (a concrete shape, not a `Record`, so callers can
 *  index by a `ShipSlotType` variable without an undefined check). */
export interface SlotCounts {
  weapon: number;
  defense: number;
  utility: number;
}

/**
 * Корпус со слотами, открытыми звёздами корабля (Sector Zero, решение владельца
 * 2026-09-26): к слотам корпуса из каталога прибавляются лишние слоты этого места
 * (`PlayerArsenal.slots`). Нет прибавки — тот же объект каталога. Звёзды открывают
 * только типизированные слоты, а универсальные корпуса остаются при нём: без них
 * усиленный крейсер со звездой потерял бы все четыре отсека.
 */
export function withBonusSlots(def: UnitDef, bonus: Partial<SlotCounts> | undefined): UnitDef {
  if (!bonus) return def;
  return {
    ...def,
    slots: {
      ...def.slots,
      weapon: (def.slots.weapon ?? 0) + (bonus.weapon ?? 0),
      defense: (def.slots.defense ?? 0) + (bonus.defense ?? 0),
      utility: (def.slots.utility ?? 0) + (bonus.utility ?? 0),
    },
  };
}

/** Характеристики-МЕСТА: трюм считает места под десант и шаттлы (общий с SHU-5.1), и
 *  «11,9 места» не бывает (владелец 2026-09-24: «трюм не может быть в нецельных
 *  числах»). Звезда модуля множит его прибавку (+6 × 1,1 = 6,6), поэтому итог корпуса
 *  округляется до целого — итог, а не вклад: так звезда даёт целое место на своём пороге,
 *  а сумма не зависит от порядка модулей. Прочие характеристики остаются дробными — урон
 *  и прочность считаются долями и округляются на экране. */
const WHOLE_STATS = ['cargoCapacity'] as const;

/** Множитель вклада модуля на звезде `star` (SZE-1.1): `1 + Σ bonus` первых `star`
 *  ступеней лестницы `data.sectorZeroStars`. Звёзды сверх лестницы дальше не растут —
 *  потолок держат данные, а не вызывающий.
 *
 *  Пустая лестница (обычный матч, где `sectorZeroStars` — дефолт схемы) даёт ровно `1`,
 *  то есть ось выключается ДАННЫМИ, без флага в коде. Сложение идёт в фиксированном
 *  порядке массива, поэтому результат детерминирован. */
export function moduleStarMultiplier(star: number, data: GameData): number {
  const steps = data.sectorZeroStars.steps;
  const upTo = Math.min(Math.max(0, Math.floor(star)), steps.length);
  let mult = 1;
  for (let i = 0; i < upTo; i++) mult += steps[i]!.bonus;
  return mult;
}

const CYCLE_POWER_STATS = new Set(['pointDefense', 'missileDefense', 'siegeDamage', 'shield', 'hullRepair', 'radarPulseRange']);
export function statStarMultiplier(key: string, multiplier: number): number {
  if (key === 'mineCharge') return 1;
  return CYCLE_POWER_STATS.has(key) ? 1 + Math.min(0.30, (multiplier - 1) / 2) : multiplier;
}
/** Вклад модуля на звезде `star` и ступени `rarity` — базовые дельты и параметры
 *  редкости (SZE-5.1), помноженные на множитель звезды: тот же счёт, что в `effectiveStats`. */
export function moduleContribution(
  id: string,
  star: number,
  data: GameData,
  rarity?: string,
): Record<string, number> {
  const mult = moduleStarMultiplier(star, data);
  const def = installedModule(data, id);
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(def?.effects.stats ?? {})) out[key] = value * statStarMultiplier(key, mult);
  if (def && rarity)
    for (const [key, value] of Object.entries(moduleRarityBonus(def, rarity)))
      out[key] = (out[key] ?? 0) + value * statStarMultiplier(key, mult);
  return out;
}

const STATION_COMBAT_STATS = new Set([
  'hp', 'shield', 'attack', 'defense', 'attackVsInfantry', 'attackVsVehicle',
  'defenseVsInfantry', 'defenseVsVehicle', 'aaDamage', 'siegeDamage', 'pointDefense', 'missileDefense',
]);

function stationStat(value: number | undefined, key: string, scale: number | undefined): number | undefined {
  if (value === undefined || scale === undefined || !STATION_COMBAT_STATS.has(key)) return value;
  const result = value * Math.max(0, scale);
  return result;
}

function stationStats(stats: Record<string, number>, scale: number | undefined): Record<string, number> {
  if (scale === undefined) return stats;
  for (const key of Object.keys(stats)) stats[key] = stationStat(stats[key], key, scale)!;
  return stats;
}

function stationModuleScale(key: string, scale: number | undefined): number {
  return scale !== undefined && STATION_COMBAT_STATS.has(key) ? Math.min(1, Math.max(0, scale)) : 1;
}

function stationFrame(stats: Record<string, number>, scale: number | undefined, immobile: boolean): Record<string, number> {
  if (scale !== undefined) stats.hp = Math.max(1, stats.hp ?? 0);
  if (immobile) stats.speed = 0;
  return stats;
}

/** Effective per-ship stats = base `def.stats` + Σ flat additive deltas from each
 *  installed module. Unknown module ids are skipped (base-default, never crash),
 *  exactly as `sumUnitStat` skips unknown units. No modules (undefined/empty) →
 *  a fresh copy of `def.stats`, byte-for-byte the base.
 *
 *  Звёздность модуля (`stack.moduleStars`, SZE-1.1) множит ВКЛАД САМОГО МОДУЛЯ, а не
 *  характеристику корпуса: ★ на пушке усиливает пушку, а голый корабль остаётся голым.
 *  ★0 / отсутствующая карта звёзд → прежняя сумма байт-в-байт. */
export function effectiveStats(
  def: UnitDef,
  stack: Pick<UnitStack, 'modules' | 'moduleStars' | 'moduleRarity' | 'stationScale'>,
  data: GameData,
): Record<string, number> {
  const out: Record<string, number> = stationStats({ ...def.stats }, stack.stationScale);
  if (out.missileDefense === undefined && (out.pointDefense ?? 0) > 0) out.missileDefense = out.pointDefense!;
  const mods = stack.modules;
  if (!mods) return stationFrame(out, stack.stationScale, def.traits?.includes('immobile') ?? false);
  const stars = stack.moduleStars;
  for (const id of mods) {
    const m = installedModule(data, id);
    if (!m) continue;
    const star = stars?.[id] ?? 0;
    const mult = star > 0 ? moduleStarMultiplier(star, data) : 1;
    for (const [k, v] of Object.entries(m.effects.stats)) {
      out[k] = (out[k] ?? 0) + v * statStarMultiplier(k, mult) * stationModuleScale(k, stack.stationScale);
    }
    // Параметры редкости (SZE-5.1) — такой же вклад модуля, поэтому и звезда их множит:
    // «редкость даёт параметр, звёздность усиливает параметры».
    const rarity = stack.moduleRarity?.[id];
    if (rarity !== undefined)
      for (const [k, v] of Object.entries(moduleRarityBonus(m, rarity))) {
        out[k] = (out[k] ?? 0) + v * statStarMultiplier(k, mult) * stationModuleScale(k, stack.stationScale);
      }
  }
  for (const k of WHOLE_STATS) if (out[k] !== undefined) out[k] = Math.round(out[k]);
  return stationFrame(out, stack.stationScale, def.traits?.includes('immobile') ?? false);
}

/** Одна характеристика из {@link effectiveStats} — то же число теми же сложениями в том же
 *  порядке, но без мешка всех характеристик на каждый стек. Ход мира спрашивает так радар,
 *  прочность и ремонт каждого флота на каждом отрезке времени, и мешки на FFA-50 стоили
 *  ~6 мс кадра на ×10. */
export function effectiveStat(
  def: UnitDef,
  stack: Pick<UnitStack, 'modules' | 'moduleStars' | 'moduleRarity' | 'stationScale'>,
  data: GameData,
  key: string,
): number | undefined {
  if (key === 'speed' && def.traits?.includes('immobile')) return 0;
  let value = stationStat(ownStat(def.stats, key), key, stack.stationScale);
  if (key === 'missileDefense' && value === undefined && def.stats.pointDefense > 0)
    value = stationStat(def.stats.pointDefense, key, stack.stationScale);
  const mods = stack.modules;
  if (!mods) return key === 'hp' && stack.stationScale !== undefined ? Math.max(1, value ?? 0) : value;
  const stars = stack.moduleStars;
  for (const id of mods) {
    const m = installedModule(data, id);
    if (!m) continue;
    const star = stars?.[id] ?? 0;
    const mult = star > 0 ? statStarMultiplier(key, moduleStarMultiplier(star, data)) : 1;
    const v = ownStat(m.effects.stats, key);
    if (v !== undefined) value = (value ?? 0) + v * mult * stationModuleScale(key, stack.stationScale);
    const rarity = stack.moduleRarity?.[id];
    if (rarity !== undefined) {
      const bonus = ownStat(moduleRarityBonus(m, rarity), key);
      if (bonus !== undefined) value = (value ?? 0) + bonus * mult * stationModuleScale(key, stack.stationScale);
    }
  }
  if (value !== undefined && (WHOLE_STATS as readonly string[]).includes(key))
    value = Math.round(value);
  return key === 'hp' && stack.stationScale !== undefined ? Math.max(1, value ?? 0) : value;
}

/** Значение собственного перечислимого ключа — то, что `{ ...bag }` и `Object.entries`
 *  видят в {@link effectiveStats}. */
function ownStat(bag: Record<string, number>, key: string): number | undefined {
  return Object.prototype.propertyIsEnumerable.call(bag, key) ? bag[key] : undefined;
}

/** Прибавка редкости модуля на ступени `rarity` (SZE-5.1): сумма `rarityBonus` всех
 *  ступеней выше базовой и не выше `rarity`, в порядке лестницы — детерминированно.
 *  Ступень не выше базовой, неизвестная ступень или модуль без таблицы — пустая прибавка. */
export function moduleRarityBonus(m: ModuleDef, rarity: string): Record<string, number> {
  const out: Record<string, number> = {};
  const base = RARITIES.indexOf(m.rarity ?? 'simple');
  const top = RARITIES.indexOf(rarity as (typeof RARITIES)[number]);
  if (!m.rarityBonus || top <= base) return out;
  for (let i = base + 1; i <= top; i++) {
    const step = RARITIES[i]!;
    if (step === 'simple') continue;
    for (const [k, v] of Object.entries(m.rarityBonus[step] ?? {})) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

/** How many slots of each category a loadout occupies (one module = one slot of
 *  its own category). Unknown module ids are skipped. Counts by module TYPE: on a hull
 *  with universal bays a module may sit in one of those — {@link loadoutBays} says where. */
export function slotUsage(modules: readonly string[], data: GameData): SlotCounts {
  const use: SlotCounts = { weapon: 0, defense: 0, utility: 0 };
  for (const id of modules) {
    const m = installedModule(data, id);
    if (m) use[m.slot] += 1;
  }
  return use;
}

/** Does hull `def` (unit id `unit`) satisfy a module's `allowed` predicate? All
 *  present fields must hold (domain match, ALL required traits, NONE of the excluded
 *  traits, id in the list). */
export function moduleAllowed(unit: string, def: UnitDef, m: ModuleDef): boolean {
  const a = m.allowed;
  if (!a) return true;
  if (a.domain && def.domain !== a.domain) return false;
  if (a.traits.length > 0 && !a.traits.every((t) => def.traits.includes(t))) return false;
  if (a.excludeTraits.some((t) => def.traits.includes(t))) return false;
  if (a.units.length > 0 && !a.units.includes(unit)) return false;
  return true;
}

/** The ship-module fitting system expressed on the generic gate (`util/fitting.ts`):
 *  catalog = `data.modules`, category = the module's typed slot, capacity = the
 *  hull's BASE `slots` (a module can't expand its own capacity), the hull's universal
 *  bays as the gate's wildcard, `allowed` predicate. */
function shipSpec(unit: string, def: UnitDef, data: GameData): FittingSpec<ModuleDef> {
  return {
    item: (id) => data.modules[id],
    category: (m) => m.slot,
    capacity: (category) => def.slots[category as ShipSlotType],
    wildcard: def.slots.universal ?? 0,
    allowed: (m) => moduleAllowed(unit, def, m),
  };
}
/** Generic refusal → the ship loadout's stable codes (the public error surface). */
const SHIP_CODES: Record<InstallFailure, string> = {
  unknown: 'E_UNKNOWN_MODULE',
  duplicate: 'E_DUP_MODULE',
  not_allowed: 'E_NOT_ALLOWED',
  no_slot: 'E_NO_SLOT',
};

/** Whether `moduleId` can be added to the `current` loadout of hull `def`: the
 *  module exists, isn't already installed (one instance per id per stack), the
 *  hull has a free slot of the module's category, and `allowed` holds. Fail-secure
 *  stable codes. */
export function canEquip(
  unit: string,
  def: UnitDef,
  current: readonly string[],
  moduleId: string,
  data: GameData,
): { ok: true } | { ok: false; code: string } {
  const check = canInstall(shipSpec(unit, def, data), current, moduleId);
  return check.ok ? check : { ok: false, code: SHIP_CODES[check.reason] };
}

/** Validate a whole loadout for a hull: every module installs legally on top of
 *  the ones before it (existence, no duplicate, a free slot of its category, and
 *  the `allowed` predicate). Returns the first failure's stable code — the same
 *  gate the build action uses so a client and the server agree on legality. */
export function validateLoadout(
  unit: string,
  def: UnitDef,
  modules: readonly string[],
  data: GameData,
): { ok: true } | { ok: false; code: string } {
  const check = validateInstalled(shipSpec(unit, def, data), modules);
  return check.ok ? check : { ok: false, code: SHIP_CODES[check.reason] };
}

/** Total resource cost of a loadout (Σ module costs). Unknown ids are skipped. */
export function loadoutCost(modules: readonly string[], data: GameData): ResourceBag {
  const bag: ResourceBag = {};
  for (const id of modules) {
    const m = installedModule(data, id);
    if (!m) continue;
    for (const [res, amt] of Object.entries(m.cost)) {
      bag[res] = (bag[res] ?? 0) + amt;
    }
  }
  return bag;
}

/** A hull bay's kind: one of the typed module slots, or `universal` — a bay that takes
 *  a module of any type (`ShipSlots.universal`). */
export type ShipBayType = ShipSlotType | 'universal';

/** One bay of a hull and what sits in it. */
export interface LoadoutBay {
  type: ShipBayType;
  /** The installed module; `null` — the bay is empty. */
  module: string | null;
  /** A module beyond the hull's capacity: the stack was built under an older rule and
   *  still carries it, so a screen shows it rather than hide a module that works. */
  extra?: true;
}

/** Which bay each installed module sits in — the layout twin of the fitting gate, so a
 *  screen never draws a loadout differently from how the core counted it: a module takes
 *  a bay of its own type first and spills into a universal bay only when its type is
 *  full. Order: weapon, defense, utility bays, then the universal ones, then anything
 *  over capacity. Within a type the loadout's own order decides; the universal bays take
 *  the spill in bay-type order, so the layout does not depend on the order the modules
 *  were installed in. Unknown module ids are skipped. */
export function loadoutBays(slots: ShipSlots, modules: readonly string[], data: GameData): LoadoutBay[] {
  const byType: Record<ShipSlotType, string[]> = { weapon: [], defense: [], utility: [] };
  for (const id of modules) {
    const m = installedModule(data, id);
    if (m) byType[m.slot].push(id);
  }
  const bays: LoadoutBay[] = [];
  const spill: string[] = [];
  for (const type of SHIP_SLOT_TYPES) {
    const fitted = byType[type];
    for (let i = 0; i < slots[type]; i++) bays.push({ type, module: fitted[i] ?? null });
    spill.push(...fitted.slice(slots[type]));
  }
  const universal = slots.universal ?? 0;
  for (let i = 0; i < universal; i++) bays.push({ type: 'universal', module: spill[i] ?? null });
  for (const id of spill.slice(universal)) {
    bays.push({ type: installedModule(data, id)!.slot, module: id, extra: true });
  }
  return bays;
}

/** Лучшее значение стата `stat` среди живых стеков флота — с оснащением
 *  (`effectiveStats`). Модуль с механикой (фаза 3 `ship-modules-roadmap.md`) действует
 *  по ЛУЧШЕМУ носителю во флоте, а не суммой: второй такой же модуль механику не
 *  удваивает (то же правило, что у ремонтного ангара, `fleetHangarRepairRate`).
 *  Нет носителя — 0. */
export function bestFleetStat(
  stacks: readonly Pick<UnitStack, 'unit' | 'count' | 'modules' | 'moduleStars' | 'moduleRarity'>[],
  stat: string,
  data: GameData,
): number {
  let best = 0;
  for (const st of stacks) {
    const def = data.units[st.unit];
    if (!def || !(st.count > 0)) continue;
    const v = effectiveStat(def, st, data, stat) ?? 0;
    if (v > best) best = v;
  }
  return best;
}
