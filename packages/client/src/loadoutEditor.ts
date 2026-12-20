/**
 * Ship-loadout editor — the framework-agnostic view-model behind the "Оснащение
 * корабля" menu. The player arranges modules into a hull's typed slots BEFORE
 * building; the built ship is locked (no refit). This is the screen's *logic*:
 * a render-ready model + a pure reducer (equip / unequip / count) + a resolver
 * that turns the confirmed loadout into a `unit.build` intent carrying `modules`.
 *
 * Invariants (mirror the core): pure + deterministic (no Date/random), outputs
 * JSON-serialisable, fail-secure — a bad action yields `{ ok: false, code }` with
 * a stable code only, never a throw. All stat maths route through the core's
 * `effectiveStats` so the preview matches what the built ship will actually carry.
 */
import type {
  GameData,
  MatchPricing,
  Rarity,
  ResourceBag,
  ShipBayType,
  ShipSlotType,
  SlotCounts,
  UnitDef,
} from '@void/shared-core';
import {
  canEquip,
  effectiveStats,
  stackRadarRange,
  loadoutBays,
  loadoutCost,
  matchCost,
  matchUnitCost,
  moduleContribution,
  RARITIES,
  withBonusSlots,
} from '@void/shared-core';
import { t } from '../../../localization/core';

/** One capacity slot on the hull — its category and the module in it (if any).
 *  `universal` is a bay that takes a module of any type once its own type is full. */
export interface LoadoutSlotView {
  type: ShipBayType;
  moduleId?: string;
  moduleName?: string;
  /** The fitted module's rarity and stars (see {@link LoadoutOption.rarity}). */
  rarity?: Rarity;
  star?: number;
  /** The bay is one of the seat's extra hull slots (Sector Zero ship stars), not the
   *  catalog's. Extra bays come last within their type, as the core lays them out. */
  bonus?: true;
}

/** A module offered in the palette, with whether it can go on this hull right now. */
export interface LoadoutOption {
  id: string;
  name: string;
  slot: ShipSlotType;
  tag: 'horizontal' | 'vertical';
  /** Flat additive stat deltas the module applies (per ship) — with its stars and raised
   *  rarity (SZE-1.1/5.1) when the editor was given them, i.e. what the built ship carries. */
  effect: Record<string, number>;
  /** The module's rarity: the catalog one, or the seat's raised one when higher. */
  rarity: Rarity;
  /** The seat's stars on this module (0 = none / no star snapshot). */
  star: number;
  cost: ResourceBag;
  installable: boolean;
  /** Why it can't be installed, when `installable` is false (stable code). */
  code?: string;
}

/** One row of the live stat preview: base hull stat → with-modules value. */
export interface LoadoutStatLine {
  /** Canonical stat key (e.g. `attack`, `defense`). */
  stat: string;
  /** Localised display label (e.g. "Урон в атаке" / "Урон в защите"). */
  label: string;
  base: number;
  effective: number;
  delta: number;
}

/** The render-ready description of the loadout menu for one hull + draft loadout. */
export interface LoadoutModel {
  /** Unit id being fitted (the renderer resolves it to a display name). */
  unit: string;
  /** Whether this hull exposes any slots at all (false ⇒ carries no modules). */
  hasSlots: boolean;
  /** Every capacity slot, filled or empty, grouped by category order. */
  slots: LoadoutSlotView[];
  /** The flat installed loadout — exactly what a `unit.build` carries. */
  modules: string[];
  /** Modules to choose from, each flagged installable for the current draft.
   *  Narrowed to `ownedModules` when the caller passed one (ARS-5) — an unowned
   *  module isn't offered at all, not merely greyed out. */
  palette: LoadoutOption[];
  /** ARS-5: the ownership filter this model was built with (carried through the
   *  reducer so `applyLoadoutAction` re-applies the same narrowing). `undefined`
   *  means no arsenal snapshot was available — the palette stays unrestricted
   *  (graceful degradation, mirroring the core build gate). */
  ownedModules?: string[];
  /** The seat's module stars and raised rarity this model was built with (the match's
   *  `Player.arsenal` snapshot), carried through the reducer like `ownedModules`. Absent =
   *  ★0 and catalog rarity for every module (regular matches). */
  moduleStars?: Record<string, number>;
  moduleRarity?: Record<string, string>;
  /** The seat's extra slots on this hull (`Player.arsenal.slots[unit]`), carried through the
   *  reducer like `ownedModules`. Absent = the catalog's slots (regular matches). */
  bonusSlots?: Partial<SlotCounts>;
  /** Цены партии (`GameState.pricing`), с которыми построена модель, — несутся через
   *  редьюсер, как `ownedModules`. Нет поля — цены каталога (Sector Zero). */
  pricing?: MatchPricing;
  /** Live per-ship stats: base vs with the current modules. */
  preview: LoadoutStatLine[];
  /** Per-order costs (×count): hull, modules, and their sum. */
  hullCost: ResourceBag;
  modulesCost: ResourceBag;
  totalCost: ResourceBag;
  /** How many ships this order builds (the whole stack shares one loadout). */
  count: number;
  /** Whether the ordering player can pay `totalCost`. */
  affordable: boolean;
}

export type LoadoutEditorResult = ({ ok: true } & LoadoutModel) | { ok: false; code: string };

/** Stats worth previewing for a ship, in display order. A line shows only when the
 *  base is non-zero or a module changes it (keeps the panel free of dead rows) —
 *  except the two combat numbers, which always show. */
const PREVIEW_STATS = [
  'attack',
  'defense',
  'hp',
  'shield',
  'speed',
  'cargoCapacity',
  'radarRange',
  'sightRange',
] as const;

/** Display labels, from `/localization` (LOC-3). `attack` and `defense` are the
 *  ship's two combat numbers — its damage when ATTACKING and its return-fire when
 *  DEFENDING. */
const STAT_LABELS: Record<string, string> = {
  attack: t('loadout.stat.attack'),
  defense: t('loadout.stat.defense'),
  hp: t('loadout.stat.hp'),
  shield: t('loadout.stat.shield'),
  speed: t('loadout.stat.speed'),
  cargoCapacity: t('loadout.stat.cargo'),
  radarRange: t('loadout.stat.radar'),
  sightRange: t('loadout.stat.sight'),
  siegeDamage: t('loadout.stat.siege'),
};

/** Always shown, even at 0 — a ship's attack and defence are its combat identity. */
const ALWAYS_SHOWN = new Set<string>(['attack', 'defense']);

function scaleBag(bag: ResourceBag, n: number): ResourceBag {
  const out: ResourceBag = {};
  for (const [res, amt] of Object.entries(bag)) out[res] = amt * n;
  return out;
}

function addBags(a: ResourceBag, b: ResourceBag): ResourceBag {
  const out: ResourceBag = { ...a };
  for (const [res, amt] of Object.entries(b)) out[res] = (out[res] ?? 0) + amt;
  return out;
}

/** Stars and raised rarity of the seat's modules (`Player.arsenal.stars` / `.rarity`) and
 *  its extra slots on the hull being fitted (`Player.arsenal.slots[unit]`) — the same
 *  slots the core's build gate counts, so a bought slot can be filled here too. */
export interface ModuleBoosts {
  moduleStars?: Readonly<Record<string, number>>;
  moduleRarity?: Readonly<Record<string, string>>;
  bonusSlots?: Readonly<Partial<SlotCounts>>;
}

/** Only the boosts the caller actually passed — absent keys stay absent in the model. */
function boostsOf(src: ModuleBoosts | undefined): ModuleBoosts {
  return {
    ...(src?.moduleStars ? { moduleStars: src.moduleStars } : {}),
    ...(src?.moduleRarity ? { moduleRarity: src.moduleRarity } : {}),
    ...(src?.bonusSlots ? { bonusSlots: src.bonusSlots } : {}),
  };
}

/** A module's rarity on this seat: the raised one when it outranks the catalog one. */
function rarityOn(id: string, data: GameData, boosts: ModuleBoosts): Rarity {
  const base: Rarity = data.modules[id]?.rarity ?? 'simple';
  const raised = boosts.moduleRarity?.[id] as Rarity | undefined;
  return raised !== undefined && RARITIES.indexOf(raised) > RARITIES.indexOf(base) ? raised : base;
}

function affordable(cost: ResourceBag, resources: ResourceBag): boolean {
  return Object.entries(cost).every(([res, amt]) => (resources[res] ?? 0) >= amt);
}

/** Pure builder — the model is a function of (unit, modules, count) + data +
 *  purse. Returns null only when the unit id is unknown (the factory maps that to
 *  a fail-secure code). */
function buildModel(
  unit: string,
  modules: string[],
  count: number,
  data: GameData,
  resources: ResourceBag,
  ownedModules?: ReadonlySet<string>,
  boosts: ModuleBoosts = {},
  pricing?: MatchPricing,
): LoadoutModel | null {
  const match = pricing ? { pricing } : {};
  const def: UnitDef | undefined = data.units[unit];
  if (!def) return null;
  // The hull as the build gate sees it on this seat: catalog slots plus the bought ones.
  const hull = withBonusSlots(def, boosts.bonusSlots);
  const starOf = (id: string): number => boosts.moduleStars?.[id] ?? 0;

  // One slot view per capacity, laid out by the core's `loadoutBays` — the same count the
  // build gate makes: a module fills a bay of its own type, and a universal bay takes the
  // overflow. The editor can't assemble anything over capacity, so extras never show here.
  // Bought bays come after the catalog ones of their type, so the n-th bay of a type is
  // bought once n reaches the catalog's count.
  const slots: LoadoutSlotView[] = [];
  const seen: Partial<Record<ShipBayType, number>> = {};
  for (const bay of loadoutBays(hull.slots, modules, data)) {
    if (bay.extra) continue;
    const nth = (seen[bay.type] = (seen[bay.type] ?? -1) + 1);
    const bonus = bay.type !== 'universal' && nth >= (def.slots[bay.type] ?? 0) ? { bonus: true as const } : {};
    const m = bay.module ? data.modules[bay.module] : undefined;
    slots.push(
      bay.module && m
        ? {
            type: bay.type,
            moduleId: bay.module,
            moduleName: m.name,
            rarity: rarityOn(bay.module, data, boosts),
            star: starOf(bay.module),
            ...bonus,
          }
        : { type: bay.type, ...bonus },
    );
  }

  const palette: LoadoutOption[] = Object.entries(data.modules)
    // Battery equipment is issued by fortress buildings, never picked by a player.
    .filter(([id]) => !id.startsWith('station_battery_') && (!ownedModules || ownedModules.has(id)))
    .map(([id, m]) => {
      const check = canEquip(unit, hull, modules, id, data);
      return {
        id,
        name: m.name,
        slot: m.slot,
        tag: m.tag,
        effect: moduleContribution(id, starOf(id), data, boosts.moduleRarity?.[id]),
        rarity: rarityOn(id, data, boosts),
        star: starOf(id),
        cost: matchCost(match, m.cost),
        installable: check.ok,
        ...(check.ok ? {} : { code: check.code }),
      };
    });

  const base = effectiveStats(def, {}, data);
  // Stars and raised rarity multiply the modules' own contribution, exactly as on the built
  // stack (the core stamps the same snapshot on it), so the preview is what the ship carries.
  const stack = {
    modules,
    ...(boosts.moduleStars ? { moduleStars: { ...boosts.moduleStars } } : {}),
    ...(boosts.moduleRarity ? { moduleRarity: { ...boosts.moduleRarity } } : {}),
  };
  const eff = effectiveStats(def, stack, data);
  const preview: LoadoutStatLine[] = [];
  for (const stat of PREVIEW_STATS) {
    if (def.domain === 'ground' && stat === 'speed') continue;
    const b = stat === 'radarRange' ? stackRadarRange(def, {}, data) : base[stat] ?? 0;
    const e = stat === 'radarRange' ? stackRadarRange(def, stack, data) : eff[stat] ?? 0;
    if (ALWAYS_SHOWN.has(stat) || b !== 0 || e !== b) {
      preview.push({ stat, label: STAT_LABELS[stat] ?? stat, base: b, effective: e, delta: e - b });
    }
  }

  // Цена партии по частям, как у ядра (`orderSpec`): корпус и модули отдельно.
  const hullCost = scaleBag(matchUnitCost(match, def), count);
  const modulesCost = scaleBag(matchCost(match, loadoutCost(modules, data)), count);
  const totalCost = addBags(hullCost, modulesCost);

  return {
    unit,
    hasSlots: slots.length > 0,
    slots,
    modules,
    palette,
    preview,
    hullCost,
    modulesCost,
    totalCost,
    count,
    affordable: affordable(totalCost, resources),
    ...(ownedModules ? { ownedModules: [...ownedModules] } : {}),
    ...(boosts.moduleStars ? { moduleStars: { ...boosts.moduleStars } } : {}),
    ...(boosts.moduleRarity ? { moduleRarity: { ...boosts.moduleRarity } } : {}),
    ...(boosts.bonusSlots ? { bonusSlots: { ...boosts.bonusSlots } } : {}),
    ...(pricing ? { pricing } : {}),
  };
}

/** Open the editor for a hull. `opts.modules` seeds a draft loadout (default
 *  empty), `opts.count` the order size (default 1); `moduleStars`/`moduleRarity`/`bonusSlots`
 *  are the seat's arsenal snapshot (Sector Zero runs). Fail-secure on an unknown unit. */
export function createLoadoutEditor(
  unit: string,
  data: GameData,
  resources: ResourceBag,
  opts?: {
    modules?: string[];
    count?: number;
    ownedModules?: ReadonlySet<string>;
    pricing?: MatchPricing;
  } & ModuleBoosts,
): LoadoutEditorResult {
  const model = buildModel(
    unit,
    opts?.modules ?? [],
    opts?.count ?? 1,
    data,
    resources,
    opts?.ownedModules,
    boostsOf(opts),
    opts?.pricing,
  );
  if (!model) return { ok: false, code: 'E_UNKNOWN_UNIT' };
  return { ok: true, ...model };
}

/** What the player did in the editor. */
export type LoadoutEditorAction =
  | { kind: 'equip'; moduleId: string }
  | { kind: 'unequip'; moduleId: string }
  | { kind: 'setCount'; count: number };

/** Pure reducer: apply an editor action, returning a fresh model or a stable
 *  rejection. Equip goes through the core's `canEquip` (slot type, capacity,
 *  `allowed`, no duplicates) so the menu can never assemble an illegal loadout. */
export function applyLoadoutAction(
  action: LoadoutEditorAction,
  model: LoadoutModel,
  data: GameData,
  resources: ResourceBag,
): LoadoutEditorResult {
  const def = data.units[model.unit];
  if (!def) return { ok: false, code: 'E_UNKNOWN_UNIT' };

  let modules = model.modules;
  let count = model.count;
  switch (action.kind) {
    case 'equip': {
      if (model.ownedModules && !model.ownedModules.includes(action.moduleId)) {
        return { ok: false, code: 'E_NOT_OWNED' };
      }
      const check = canEquip(model.unit, withBonusSlots(def, model.bonusSlots), model.modules, action.moduleId, data);
      if (!check.ok) return { ok: false, code: check.code };
      modules = [...model.modules, action.moduleId];
      break;
    }
    case 'unequip': {
      if (!model.modules.includes(action.moduleId)) return { ok: false, code: 'E_NOT_INSTALLED' };
      modules = model.modules.filter((id) => id !== action.moduleId);
      break;
    }
    case 'setCount': {
      if (!Number.isSafeInteger(action.count) || action.count <= 0) {
        return { ok: false, code: 'E_BAD_COUNT' };
      }
      count = action.count;
      break;
    }
  }
  const next = buildModel(
    model.unit,
    modules,
    count,
    data,
    resources,
    model.ownedModules ? new Set(model.ownedModules) : undefined,
    boostsOf(model),
    model.pricing,
  );
  if (!next) return { ok: false, code: 'E_UNKNOWN_UNIT' };
  return { ok: true, ...next };
}

/** The `unit.build` intent a confirmed loadout emits — the loadout rides in the
 *  payload as `modules`, to be stamped onto the built stack (locked thereafter). */
export interface BuildIntent {
  type: 'unit.build';
  payload: { planetId: string; unit: string; count: number; modules: string[] };
}

/** Resolve the "Построить" action: emit a build intent, or a stable rejection if
 *  no planet is chosen or the player can't pay. Fail-secure. */
export function resolveLoadoutBuild(
  model: LoadoutModel,
  planetId: string,
): { ok: true; action: BuildIntent } | { ok: false; code: string } {
  if (!planetId.trim()) return { ok: false, code: 'E_NO_PLANET' };
  if (!model.affordable) return { ok: false, code: 'E_INSUFFICIENT' };
  return {
    ok: true,
    action: {
      type: 'unit.build',
      payload: { planetId, unit: model.unit, count: model.count, modules: model.modules },
    },
  };
}
