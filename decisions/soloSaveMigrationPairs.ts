/**
 * Пары релизов, между которыми соло-сохранение читается миграцией, — ДАННЫЕ правила, а не
 * его логика. Логика (как читать и как переносить) — `soloSaveMigration.ts`, он же
 * реэкспортирует всё отсюда, поэтому потребители импортируют, как раньше.
 *
 * Вынесено из `soloSaveMigration.ts`, когда список перерос сторож размеров (SLIM-1): каждая
 * правка правил добавляет сюда пару, а логика от этого не меняется.
 *
 * Старшие пары (каталоги 0.1.66 → 0.1.80) — в закрытом архиве
 * `soloSaveMigrationPairsArchive.ts`; новая пара — в конец этого файла.
 */
import type { SoloMigration } from './soloSaveMigration';
import {
  ARCHIVED_SOLO_MIGRATIONS,
  CONTROL_TECH_SOLO_MIGRATION,
} from './soloSaveMigrationPairsArchive';

export * from './soloSaveMigrationPairsArchive';

/** Catalogue + rules pair: the viceroy (BAL-19), a branchless scientist whose own line of three
 *  main-game nodes raises the control limit 10 → 12 → 14 → 16 at +10% army upkeep each.
 *  `economy` 1.4.0 multiplies unit upkeep through the `economy.unitUpkeep` hook, `technology`
 *  1.7.0 adds `armyUpkeep` to it and knows a scientist by id in `has_scientist`. No saved
 *  council holds the viceroy, and nothing new is stored, so a save of the previous release
 *  reads as is. */
export const VICEROY_SOLO_MIGRATION = {
  fromRules: CONTROL_TECH_SOLO_MIGRATION.toRules,
  fromData: CONTROL_TECH_SOLO_MIGRATION.toData,
  fromDataHash: CONTROL_TECH_SOLO_MIGRATION.toDataHash,
  toRules: '0294e673859e48',
  toData: '0.1.81',
  toDataHash: '086a8a70acb1f4',
} as const;

/** Research catalogue prices ×10. Keep the world, treasury, host price multipliers,
 *  already-paid research and its completion time; new starts use the new catalogue. */
export const TECHNOLOGY_PRICES_SOLO_MIGRATION = {
  fromRules: VICEROY_SOLO_MIGRATION.toRules,
  fromData: VICEROY_SOLO_MIGRATION.toData,
  fromDataHash: VICEROY_SOLO_MIGRATION.toDataHash,
  toRules: '0a6f76b86a4d0a',
  toData: '0.1.82',
  toDataHash: '0f70af91e21327',
} as const;

/** Rules-only patch: fleet-ops 1.14.1 and auto-merge 1.0.1 preserve enabled
 * bombardment/auto-assault on fusion. Saved fleets, cargo and clocks retain their
 * shape; only future merges use the new inheritance rule. */
export const FLEET_MERGE_ORDERS_SOLO_MIGRATION = {
  fromRules: TECHNOLOGY_PRICES_SOLO_MIGRATION.toRules,
  fromData: TECHNOLOGY_PRICES_SOLO_MIGRATION.toData,
  fromDataHash: TECHNOLOGY_PRICES_SOLO_MIGRATION.toDataHash,
  toRules: '08565a49533ff1',
  toData: TECHNOLOGY_PRICES_SOLO_MIGRATION.toData,
  toDataHash: TECHNOLOGY_PRICES_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only price change: station 1.4.1 charges 480 metal for new deployments.
 *  Existing worlds, already-paid assembly/repair orders and their clocks are retained. */
export const FORTRESS_PRICE_SOLO_MIGRATION = {
  fromRules: FLEET_MERGE_ORDERS_SOLO_MIGRATION.toRules,
  fromData: FLEET_MERGE_ORDERS_SOLO_MIGRATION.toData,
  fromDataHash: FLEET_MERGE_ORDERS_SOLO_MIGRATION.toDataHash,
  toRules: '199d8dd397071e',
  toData: FLEET_MERGE_ORDERS_SOLO_MIGRATION.toData,
  toDataHash: FLEET_MERGE_ORDERS_SOLO_MIGRATION.toDataHash,
} as const;

/** Long-range optics: a new utility module (+20 fleet direct sight). The catalogue
 *  only GAINS an entry; saved fleets, loadouts and clocks keep their shape. */
export const LONG_RANGE_OPTICS_SOLO_MIGRATION = {
  fromRules: FORTRESS_PRICE_SOLO_MIGRATION.toRules,
  fromData: FORTRESS_PRICE_SOLO_MIGRATION.toData,
  fromDataHash: FORTRESS_PRICE_SOLO_MIGRATION.toDataHash,
  toRules: '0c2693b7ff4f82',
  toData: '0.1.83',
  toDataHash: '134b32679b2ec3',
} as const;

/** Shared mobilization and selectable flagships. Existing paid jobs and clocks remain;
 * legacy parallel ground jobs finish before another mobilization starts. New fields are optional. */
export const PRODUCTION_WORKBENCH_SOLO_MIGRATION = {
  fromRules: LONG_RANGE_OPTICS_SOLO_MIGRATION.toRules,
  fromData: LONG_RANGE_OPTICS_SOLO_MIGRATION.toData,
  fromDataHash: LONG_RANGE_OPTICS_SOLO_MIGRATION.toDataHash,
  toRules: '1de9e10c071afd',
  toData: LONG_RANGE_OPTICS_SOLO_MIGRATION.toData,
  toDataHash: LONG_RANGE_OPTICS_SOLO_MIGRATION.toDataHash,
} as const;

/** Category timing for new main-game maps after shared mobilization. Campaign and
 * saved pricing, accepted work and paid repair budgets retain their original terms. */
export const BUILD_PRODUCTION_TIMES_SOLO_MIGRATION = {
  fromRules: PRODUCTION_WORKBENCH_SOLO_MIGRATION.toRules,
  fromData: PRODUCTION_WORKBENCH_SOLO_MIGRATION.toData,
  fromDataHash: PRODUCTION_WORKBENCH_SOLO_MIGRATION.toDataHash,
  toRules: '1633b24f2a883e',
  toData: PRODUCTION_WORKBENCH_SOLO_MIGRATION.toData,
  toDataHash: PRODUCTION_WORKBENCH_SOLO_MIGRATION.toDataHash,
} as const;

/** Data 0.1.84: research catalogue ×3 of the original (was ×10) and new main maps build ×2
 *  (was ×3). Saved pricing, paid research and accepted work keep their terms. */
export const PACE_RELIEF_SOLO_MIGRATION = {
  fromRules: BUILD_PRODUCTION_TIMES_SOLO_MIGRATION.toRules,
  fromData: BUILD_PRODUCTION_TIMES_SOLO_MIGRATION.toData,
  fromDataHash: BUILD_PRODUCTION_TIMES_SOLO_MIGRATION.toDataHash,
  toRules: '0d0fe0f3664984',
  toData: '0.1.84',
  toDataHash: '0d3235ac256571',
} as const;

/** Rules-only patch: fleet-ops 1.15.1 and auto-merge 1.0.2 carry a fleet's clocks (shield
 * delay, point-defense reload, cloak break) through split and merge, and keep the LATER of
 * two bombardment deadlines. Saved fleets keep their shape; only future splits and merges
 * use the new rule. */
export const FLEET_CLOCKS_SOLO_MIGRATION = {
  fromRules: PACE_RELIEF_SOLO_MIGRATION.toRules,
  fromData: PACE_RELIEF_SOLO_MIGRATION.toData,
  fromDataHash: PACE_RELIEF_SOLO_MIGRATION.toDataHash,
  toRules: '0789174782bba3',
  toData: PACE_RELIEF_SOLO_MIGRATION.toData,
  toDataHash: PACE_RELIEF_SOLO_MIGRATION.toDataHash,
} as const;

/** Data 0.1.85 + missiles 1.0.0, rocketMines 3.4.0: a buildable cruise missile kept in the
 *  hangar like a squadron and launched by `missile.launch`; every missile homes on its target
 *  and misses only when the target leaves its range from the launch point. A saved missile
 *  without guidance still flies to its point, as before. */
export const MISSILES_SOLO_MIGRATION = {
  fromRules: FLEET_CLOCKS_SOLO_MIGRATION.toRules,
  fromData: FLEET_CLOCKS_SOLO_MIGRATION.toData,
  fromDataHash: FLEET_CLOCKS_SOLO_MIGRATION.toDataHash,
  toRules: '029c750e7d056f',
  toData: '0.1.85',
  toDataHash: '02451de143b4e0',
} as const;

/** hero 4.12.2: «Аннигиляция» отказывает по миру игрока, с которым нет войны. Мир сохранения
 *  не меняется: прежде такой удар просто проходил. */
export const ANNIHILATE_PEACE_SOLO_MIGRATION = {
  fromRules: MISSILES_SOLO_MIGRATION.toRules,
  fromData: MISSILES_SOLO_MIGRATION.toData,
  fromDataHash: MISSILES_SOLO_MIGRATION.toDataHash,
  toRules: '093b4c8af2ade6',
  toData: MISSILES_SOLO_MIGRATION.toData,
  toDataHash: MISSILES_SOLO_MIGRATION.toDataHash,
} as const;

/** Приостановленная постройка держит место в крепости (construction 1.15.2): мир сейва
 *  не меняется, меняется только счёт мест на следующем заказе. */
export const PAUSED_SLOTS_SOLO_MIGRATION = {
  fromRules: ANNIHILATE_PEACE_SOLO_MIGRATION.toRules,
  fromData: ANNIHILATE_PEACE_SOLO_MIGRATION.toData,
  fromDataHash: ANNIHILATE_PEACE_SOLO_MIGRATION.toDataHash,
  toRules: '03f991eb289f8d',
  toData: ANNIHILATE_PEACE_SOLO_MIGRATION.toData,
  toDataHash: ANNIHILATE_PEACE_SOLO_MIGRATION.toDataHash,
} as const;

/** Приостановленная стройка платит содержание за свою долю (economy 1.4.2): мир сейва
 *  не меняется, меняется только счёт содержания со следующего шага часов. */
export const PAUSED_UPKEEP_SOLO_MIGRATION = {
  fromRules: PAUSED_SLOTS_SOLO_MIGRATION.toRules,
  fromData: PAUSED_SLOTS_SOLO_MIGRATION.toData,
  fromDataHash: PAUSED_SLOTS_SOLO_MIGRATION.toDataHash,
  toRules: '11840548fb0fdf',
  toData: PAUSED_SLOTS_SOLO_MIGRATION.toData,
  toDataHash: PAUSED_SLOTS_SOLO_MIGRATION.toDataHash,
} as const;

/** Data 0.1.86: a new province kind, the accretion disk round the Abyss black hole of
 *  `ffa-50`. A saved world keeps its map and provinces: the kind only appears in new matches
 *  on that map. */
export const ACCRETION_DISK_SOLO_MIGRATION = {
  fromRules: PAUSED_UPKEEP_SOLO_MIGRATION.toRules,
  fromData: PAUSED_UPKEEP_SOLO_MIGRATION.toData,
  fromDataHash: PAUSED_UPKEEP_SOLO_MIGRATION.toDataHash,
  toRules: '18ddffcbbefbff',
  toData: '0.1.86',
  toDataHash: '0ab210564da766',
} as const;

/** Rules-only pair: espionage 2.0.0 — named spies fly to their world, wait there for orders
 *  and come home to the capital (SPY-23). The catalogue is unchanged; a saved world's
 *  anonymous agents (`spyAgents`) are all home at its first tick, their posts closed. */
export const SPY_TRAVEL_SOLO_MIGRATION = {
  fromRules: ACCRETION_DISK_SOLO_MIGRATION.toRules,
  fromData: ACCRETION_DISK_SOLO_MIGRATION.toData,
  fromDataHash: ACCRETION_DISK_SOLO_MIGRATION.toDataHash,
  toRules: '17b676831d1377',
  toData: ACCRETION_DISK_SOLO_MIGRATION.toData,
  toDataHash: ACCRETION_DISK_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: `spy-levels` 1.0.0 joins right after `espionage` — spies earn
 *  experience and levels that bend the espionage odds, deeds and speed. The catalogue is
 *  unchanged; a saved world's spies start without experience. */
export const SPY_LEVELS_SOLO_MIGRATION = {
  fromRules: SPY_TRAVEL_SOLO_MIGRATION.toRules,
  fromData: SPY_TRAVEL_SOLO_MIGRATION.toData,
  fromDataHash: SPY_TRAVEL_SOLO_MIGRATION.toDataHash,
  toRules: '0e16aa5f86099a',
  toData: SPY_TRAVEL_SOLO_MIGRATION.toData,
  toDataHash: SPY_TRAVEL_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: `economy` 1.5.0 and `espionage` 2.1.0 — spies are paid a salary in
 *  credits with the daily upkeep. The catalogue is unchanged; a saved world's spies go on
 *  the payroll from the first settlement after loading. */
export const SPY_SALARY_SOLO_MIGRATION = {
  fromRules: SPY_LEVELS_SOLO_MIGRATION.toRules,
  fromData: SPY_LEVELS_SOLO_MIGRATION.toData,
  fromDataHash: SPY_LEVELS_SOLO_MIGRATION.toDataHash,
  toRules: '1bff113e714514',
  toData: SPY_LEVELS_SOLO_MIGRATION.toData,
  toDataHash: SPY_LEVELS_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: espionage 2.2.0 checks a spy order against what the player knows of the
 *  world and lets recon look at unclaimed worlds (SPY-24). The catalogue is unchanged; a saved
 *  world has no spy records yet (`scouted`): a fogged world takes deeds once a spy gets there. */
export const SPY_FOG_SOLO_MIGRATION = {
  fromRules: SPY_SALARY_SOLO_MIGRATION.toRules,
  fromData: SPY_SALARY_SOLO_MIGRATION.toData,
  fromDataHash: SPY_SALARY_SOLO_MIGRATION.toDataHash,
  toRules: '010f60df85806f',
  toData: SPY_LEVELS_SOLO_MIGRATION.toData,
  toDataHash: SPY_LEVELS_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: forcedMarch 1.2.0 + movement 1.9.0 — a forced march switched on or off
 *  in flight re-times the current leg at once. The catalogue is unchanged; a saved fleet keeps
 *  its leg as it was, and only a later switch re-times it. */
export const FORCED_MARCH_PACE_SOLO_MIGRATION = {
  fromRules: SPY_FOG_SOLO_MIGRATION.toRules,
  fromData: SPY_FOG_SOLO_MIGRATION.toData,
  fromDataHash: SPY_FOG_SOLO_MIGRATION.toDataHash,
  toRules: '1ed425397264f6',
  toData: SPY_FOG_SOLO_MIGRATION.toData,
  toDataHash: SPY_FOG_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: fleetBrood 1.3.0 — onboard brood measures the hold shared with shuttles in
 *  the hangar and out on a strike (SHU-5.1). The catalogue is unchanged; organisms already
 *  aboard stay, and only later cycles see the shuttles. */
export const BROOD_HOLD_SOLO_MIGRATION = {
  fromRules: FORCED_MARCH_PACE_SOLO_MIGRATION.toRules,
  fromData: FORCED_MARCH_PACE_SOLO_MIGRATION.toData,
  fromDataHash: FORCED_MARCH_PACE_SOLO_MIGRATION.toDataHash,
  toRules: '0b513e5c40130b',
  toData: FORCED_MARCH_PACE_SOLO_MIGRATION.toData,
  toDataHash: FORCED_MARCH_PACE_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: effects 0.3.0 — scheduled dark events inside one span fire in time order
 *  (then by rule id), so an offline catch-up lands what the same hours stepped one by one would.
 *  The catalogue is unchanged. */
export const SCHEDULE_ORDER_SOLO_MIGRATION = {
  fromRules: BROOD_HOLD_SOLO_MIGRATION.toRules,
  fromData: BROOD_HOLD_SOLO_MIGRATION.toData,
  fromDataHash: BROOD_HOLD_SOLO_MIGRATION.toDataHash,
  toRules: '03926c569ac068',
  toData: BROOD_HOLD_SOLO_MIGRATION.toData,
  toDataHash: BROOD_HOLD_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: `auto-rally` 1.4.0 and `movement` 1.10.0 — a rally point may aim at any
 *  world except visibly closed territory, and its ships stop at such a border on the way.
 *  The catalogue is unchanged and a saved point keeps its shape, so a saved world reads as is. */
export const RALLY_ANY_WORLD_SOLO_MIGRATION = {
  fromRules: SCHEDULE_ORDER_SOLO_MIGRATION.toRules,
  fromData: SCHEDULE_ORDER_SOLO_MIGRATION.toData,
  fromDataHash: SCHEDULE_ORDER_SOLO_MIGRATION.toDataHash,
  toRules: '1b563be4dcc083',
  toData: SCHEDULE_ORDER_SOLO_MIGRATION.toData,
  toDataHash: SCHEDULE_ORDER_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: espionage 2.3.0 — a turned agent asks its catcher to take it in (for
 *  good) or flees, instead of serving it for a day. The catalogue is unchanged; a saved
 *  world's turned agent (`turnedUntil`) serves out its term. */
export const SPY_DEFECTOR_SOLO_MIGRATION = {
  fromRules: RALLY_ANY_WORLD_SOLO_MIGRATION.toRules,
  fromData: RALLY_ANY_WORLD_SOLO_MIGRATION.toData,
  fromDataHash: RALLY_ANY_WORLD_SOLO_MIGRATION.toDataHash,
  toRules: '1f5a277badc3ab',
  toData: SPY_LEVELS_SOLO_MIGRATION.toData,
  toDataHash: SPY_LEVELS_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: captive 1.3.0 — an immobile fleet (mine, missile, fortress guns) does
 *  not take the captive aboard (`E_NO_SHIPS`). The catalogue is unchanged; a captive already
 *  aboard such a fleet stays where it is. */
export const CAPTIVE_CARRIER_SOLO_MIGRATION = {
  fromRules: SPY_DEFECTOR_SOLO_MIGRATION.toRules,
  fromData: SPY_DEFECTOR_SOLO_MIGRATION.toData,
  fromDataHash: SPY_DEFECTOR_SOLO_MIGRATION.toDataHash,
  toRules: '1f9e1d06b0cbfa',
  toData: SPY_DEFECTOR_SOLO_MIGRATION.toData,
  toDataHash: SPY_DEFECTOR_SOLO_MIGRATION.toDataHash,
} as const;

/** Catalogue 0.1.87 + shuttle 2.1.0: the base's shared sortie pool is gone; a squadron that
 *  lands refuels for `refuelMinutes` (owner's decision 2026-11-17). A saved `sortie` counter
 *  is left in place and ignored; squadrons already parked carry no `readyAt` and are ready. */
export const SQUADRON_REFUEL_SOLO_MIGRATION = {
  fromRules: CAPTIVE_CARRIER_SOLO_MIGRATION.toRules,
  fromData: CAPTIVE_CARRIER_SOLO_MIGRATION.toData,
  fromDataHash: CAPTIVE_CARRIER_SOLO_MIGRATION.toDataHash,
  toRules: '12281b71e968af',
  toData: '0.1.87',
  toDataHash: '0f85efc1673abe',
} as const;

/** Rules-only pair: orbital 1.8.0 — the world's flak and a fleet's bombardment land in the
 *  order of time however the span is cut, and a flak volley stamps `lastDamagedAt` with its
 *  own instant (FORT-5.17). The catalogue is unchanged and so is the saved shape: a saved
 *  world reads as is, only later spans interleave the two fires. */
export const ORBITAL_TIME_ORDER_SOLO_MIGRATION = {
  fromRules: SQUADRON_REFUEL_SOLO_MIGRATION.toRules,
  fromData: SQUADRON_REFUEL_SOLO_MIGRATION.toData,
  fromDataHash: SQUADRON_REFUEL_SOLO_MIGRATION.toDataHash,
  toRules: '1e9665469708f6',
  toData: SQUADRON_REFUEL_SOLO_MIGRATION.toData,
  toDataHash: SQUADRON_REFUEL_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: shuttle 2.2.0 — a patrol dives on a target in its circle with a full
 *  strike and flies home to refuel; `patrol.radar` picks any radar blip over identified
 *  targets only; a held patrol that dove keeps its point in `rejoin`; the patrol circle is a
 *  radar, not eyes (SHU-6.18). The catalogue is unchanged and so is the saved shape: a saved
 *  patrol has no `radar` and reads as «identified only», the owner's default. */
export const PATROL_DIVE_SOLO_MIGRATION = {
  fromRules: ORBITAL_TIME_ORDER_SOLO_MIGRATION.toRules,
  fromData: ORBITAL_TIME_ORDER_SOLO_MIGRATION.toData,
  fromDataHash: ORBITAL_TIME_ORDER_SOLO_MIGRATION.toDataHash,
  toRules: '00a22acf381e46',
  toData: ORBITAL_TIME_ORDER_SOLO_MIGRATION.toData,
  toDataHash: ORBITAL_TIME_ORDER_SOLO_MIGRATION.toDataHash,
} as const;

/** Data 0.1.88: a new province kind, the star, and its six classes (owner 2026-11-17: a
 *  star stands in its own province with a ring its class makes). A saved world keeps its map
 *  and provinces: stars only appear in new matches. */
export const STAR_PROVINCE_SOLO_MIGRATION = {
  fromRules: PATROL_DIVE_SOLO_MIGRATION.toRules,
  fromData: PATROL_DIVE_SOLO_MIGRATION.toData,
  fromDataHash: PATROL_DIVE_SOLO_MIGRATION.toDataHash,
  toRules: '092a2fe87e2178',
  toData: '0.1.88',
  toDataHash: '1dc3f007dd5f9e',
} as const;

/** Rules-only pair: combat 4.1.0 — what a volley leaves unspent on a fallen side goes to the
 *  shooter's living enemies, and a fleet keeps what found no target as a charge for five game
 *  minutes (`Fleet.overcharge`, MSB-10). The catalogue is unchanged; a saved world has no
 *  charge and reads as is. */
export const VOLLEY_OVERFLOW_SOLO_MIGRATION = {
  fromRules: STAR_PROVINCE_SOLO_MIGRATION.toRules,
  fromData: STAR_PROVINCE_SOLO_MIGRATION.toData,
  fromDataHash: STAR_PROVINCE_SOLO_MIGRATION.toDataHash,
  toRules: '1bea1871c0f6b4',
  toData: STAR_PROVINCE_SOLO_MIGRATION.toData,
  toDataHash: STAR_PROVINCE_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: combat 4.2.0 — one battle line per power: N in `min(1, L/N)` counts every
 *  living unit the owner has in the battle, not one fleet's (MSB-11). The catalogue and the
 *  saved shape are unchanged. */
export const LINE_PER_POWER_SOLO_MIGRATION = {
  fromRules: VOLLEY_OVERFLOW_SOLO_MIGRATION.toRules,
  fromData: VOLLEY_OVERFLOW_SOLO_MIGRATION.toData,
  fromDataHash: VOLLEY_OVERFLOW_SOLO_MIGRATION.toDataHash,
  toRules: '0ed98354e9290d',
  toData: VOLLEY_OVERFLOW_SOLO_MIGRATION.toData,
  toDataHash: VOLLEY_OVERFLOW_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: economy 1.6.0 — a power falls into arrears at the instant its treasury
 *  runs dry, not at the end of the advanced span, so one long span equals many short ones
 *  (PE-2.2). The catalogue and the saved shape are unchanged. */
export const ARREARS_INSTANT_SOLO_MIGRATION = {
  fromRules: LINE_PER_POWER_SOLO_MIGRATION.toRules,
  fromData: LINE_PER_POWER_SOLO_MIGRATION.toData,
  fromDataHash: LINE_PER_POWER_SOLO_MIGRATION.toDataHash,
  toRules: '126c8ad2a73c74',
  toData: LINE_PER_POWER_SOLO_MIGRATION.toData,
  toDataHash: LINE_PER_POWER_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: visibility 2.7.0 — fog memory of a fleet is taken at the instant it leaves
 *  sight and a province survey is stamped at the instant the border is crossed, not at the end
 *  of the advanced span. The catalogue and the saved shape are unchanged. */
export const FOG_INSTANT_SOLO_MIGRATION = {
  fromRules: ARREARS_INSTANT_SOLO_MIGRATION.toRules,
  fromData: ARREARS_INSTANT_SOLO_MIGRATION.toData,
  fromDataHash: ARREARS_INSTANT_SOLO_MIGRATION.toDataHash,
  toRules: '1bc313c4745206',
  toData: ARREARS_INSTANT_SOLO_MIGRATION.toData,
  toDataHash: ARREARS_INSTANT_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: bot-diplomacy 0.3.0 — favour thresholds allow 1e-9 of float dust, and a
 *  bot that a caught spy sinks under the war line declares war at once, checked again at a
 *  span's start before healing. How time is cut no longer decides it (PE-2.2). */
export const BOT_FAVOUR_LINE_SOLO_MIGRATION = {
  fromRules: FOG_INSTANT_SOLO_MIGRATION.toRules,
  fromData: FOG_INSTANT_SOLO_MIGRATION.toData,
  fromDataHash: FOG_INSTANT_SOLO_MIGRATION.toDataHash,
  toRules: '1b05ec284f4729',
  toData: FOG_INSTANT_SOLO_MIGRATION.toData,
  toDataHash: FOG_INSTANT_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: orbital 1.9.0 — every flak and bombardment volley is a world step of
 *  its own (`time.stop` → `time.stopped`), landing after the span before it has been
 *  accrued, repairs included. The catalogue and the saved shape are unchanged. */
export const VOLLEY_STEP_SOLO_MIGRATION = {
  fromRules: BOT_FAVOUR_LINE_SOLO_MIGRATION.toRules,
  fromData: BOT_FAVOUR_LINE_SOLO_MIGRATION.toData,
  fromDataHash: BOT_FAVOUR_LINE_SOLO_MIGRATION.toDataHash,
  toRules: '0884e1e2622619',
  toData: BOT_FAVOUR_LINE_SOLO_MIGRATION.toData,
  toDataHash: BOT_FAVOUR_LINE_SOLO_MIGRATION.toDataHash,
} as const;

/** Rules-only pair: combat 4.3.0 — the battle line counts fleets, not ships: N in
 *  `min(1, L/N)` is one fleet's own units again, and past five fleets of one power each fires
 *  at 5/M (MSB-13). The catalogue and the saved shape are unchanged. */
export const FLEET_LINE_SOLO_MIGRATION = {
  fromRules: VOLLEY_STEP_SOLO_MIGRATION.toRules,
  fromData: VOLLEY_STEP_SOLO_MIGRATION.toData,
  fromDataHash: VOLLEY_STEP_SOLO_MIGRATION.toDataHash,
  toRules: '03ce0ec8268cc3',
  toData: VOLLEY_STEP_SOLO_MIGRATION.toData,
  toDataHash: VOLLEY_STEP_SOLO_MIGRATION.toDataHash,
} as const;

/** Data 0.1.89 + shuttle 2.3.0, missiles 1.1.0: the closed sky (owner 2026-11-19). A province
 *  kind with `overflight: false` — the star, the black hole, the accretion disk — closes the
 *  sky above it: no strike, patrol, ferry or missile flies over it (`E_SKY_CLOSED`). The saved
 *  shape is unchanged; a flight already in the air flies on, only new orders are checked. */
export const CLOSED_SKY_SOLO_MIGRATION = {
  fromRules: FLEET_LINE_SOLO_MIGRATION.toRules,
  fromData: FLEET_LINE_SOLO_MIGRATION.toData,
  fromDataHash: FLEET_LINE_SOLO_MIGRATION.toDataHash,
  toRules: '11ce709e7a74d5',
  toData: '0.1.89',
  toDataHash: '0c94b5782dc447',
} as const;

/** A pair from where `prev` ends; `to` names only the pins that moved (TEC-3). */
const after = (prev: SoloMigration, to: Partial<SoloMigration> & { toRules: string }): SoloMigration => ({
  fromRules: prev.toRules, fromData: prev.toData, fromDataHash: prev.toDataHash, toData: prev.toData, toDataHash: prev.toDataHash, ...to });

/** Data 0.1.90: the time matrix (TEC-1, owner 2026-11-19) — the `timeValue` fragment. No
 *  rule reads it yet, so a saved world plays on unchanged; only the catalogue pin moves. */
export const TIME_VALUE_SOLO_MIGRATION = after(CLOSED_SKY_SOLO_MIGRATION, {
  toRules: '0c1bb362ecae00', toData: '0.1.90', toDataHash: '03a2caa630fe0d',
});

/** Data 0.1.91 + `speedup` 1.0.0 (TEC-3): hurrying a queue. A saved world has no speed-up
 *  record and reads as one that never hurried; queues and their timings are untouched. */
export const SPEEDUP_SOLO_MIGRATION = after(TIME_VALUE_SOLO_MIGRATION, {
  toRules: '014cda3b66c91d', toData: '0.1.91', toDataHash: '18512a1ab58092',
});

/** Data 0.1.92: the rings round the bodies (owner 2026-11-18/19). Six ring kinds — corona,
 *  dust shell, stellar wind, planetary nebula, pulsar wind, circumbinary disk — join the
 *  catalogue, impassable and closed to aviation like the accretion disk. A save keeps the map
 *  it was dealt; the saved shape is unchanged. */
export const CELESTIAL_RINGS_SOLO_MIGRATION = after(SPEEDUP_SOLO_MIGRATION, {
  toRules: '034650f6d786f9', toData: '0.1.92', toDataHash: '05bcf6dbb76099',
});

/** TEC-4: rules only — `speedup` 1.1.0 sells resources for ◆ (`resources.buy`, host-only). */
export const RESOURCE_PURCHASE_SOLO_MIGRATION = after(CELESTIAL_RINGS_SOLO_MIGRATION, { toRules: '0f558d0bf17afc' });

/** Rules only — `shuttle` 2.3.1 and `missiles` 1.1.1: a fortress site is no cell of the closed
 *  sky, and a squadron whose way home lies over it lands at the nearest open base. A saved
 *  world plays on unchanged until such a flight. */
export const FORTRESS_SKY_SOLO_MIGRATION = after(RESOURCE_PURCHASE_SOLO_MIGRATION, { toRules: '1b308c299ad835' });

/** Rules only — `victory` 1.12.0: a capital match also ends on the share of the map its map
 *  or mode names (the duel, 90%). A saved duel short of that share plays on unchanged. */
export const CAPITAL_SHARE_SOLO_MIGRATION = after(FORTRESS_SKY_SOLO_MIGRATION, { toRules: '1aa681c64bbe8f' });

/** Rules only — `espionage` 2.4.0 keeps a spy's way with the time of each world (`Spy.way`,
 *  SPM-1). A saved spy on its way has none and flies on unchanged; the map draws it straight. */
export const SPY_WAY_SOLO_MIGRATION = after(CAPITAL_SHARE_SOLO_MIGRATION, { toRules: '0dfad1b06af520' });

/** `station` 1.5.0: a fork fortress obeys its province kind — none in a province with a planet. */
export const FORK_PLANET_SOLO_MIGRATION = after(SPY_WAY_SOLO_MIGRATION, { toRules: '0d65479baac99c' });

/** `espionage` 2.5.0 (SPM-10): missions cost ten times the first prices, a move costs 500, and the
 *  attacking operations take microelectronics too. Prices only — a saved spy flies on unchanged. */
export const SPY_FEE_TENFOLD_SOLO_MIGRATION = after(FORK_PLANET_SOLO_MIGRATION, { toRules: '1f71774d03d3dd' });

/** `hero` 4.13.0: a hero's mobilization pays its flagship's price at the start (optional
 *  `mobilization.paid`, refunded without a ship); landing at an allied world takes no line.
 *  A saved preparation without `paid` finishes as before. */
export const HERO_PRICE_SOLO_MIGRATION = after(SPY_FEE_TENFOLD_SOLO_MIGRATION, { toRules: '000e49ff722a60' });

/** Existing journeys finish their paid order. New deeds require a stationed agent. */
export const SPY_FOOTHOLD_SOLO_MIGRATION = after(HERO_PRICE_SOLO_MIGRATION, { toRules: '0a81aeb705e9be' });

/** `spy-levels` 2.0.0 and `espionage` 3.1.0 (SPM-2): experience by four lines (`Spy.lines`) with
 *  five ranks each; the rank of a deed's line bends its chance, detection, time and price. A saved
 *  spy's old pool (`Spy.xp`) belongs to its saved operation's line (or to recon at rest). */
export const SPY_LINES_SOLO_MIGRATION = after(SPY_FOOTHOLD_SOLO_MIGRATION, { toRules: '1889f8bc1dafd5' });

/** Open orders keep their original escrow. The unit price floor applies when placing a new order. */
export const MARKET_PRICE_FLOORS_SOLO_MIGRATION = after(SPY_LINES_SOLO_MIGRATION, {
  toRules: '08fb372cc1522a', toData: '0.1.93', toDataHash: '00eb4c0e61b23d',
});

/** Old matches keep their implicit three agents before the first order and their stored roster thereafter. */
export const ZERO_STARTING_SPIES_SOLO_MIGRATION = after(MARKET_PRICE_FLOORS_SOLO_MIGRATION, { toRules: '19fa1107a604ae' });

/** Existing stocks and research IDs carry forward; new variants start unresearched. */
export const MISSILE_RESEARCH_SOLO_MIGRATION = after(ZERO_STARTING_SPIES_SOLO_MIGRATION, {
  toRules: '1f4d77d7d4b32c', toData: '0.1.94', toDataHash: '151a1005abc09f',
});

/** Rules-only update. Older saves recover existing contacts from their own fog memory. */
export const FACTION_CONTACT_SOLO_MIGRATION = after(MISSILE_RESEARCH_SOLO_MIGRATION, {
  toRules: '06d392f8c9b650', toData: MISSILE_RESEARCH_SOLO_MIGRATION.toData,
  toDataHash: MISSILE_RESEARCH_SOLO_MIGRATION.toDataHash,
});

/** TEC-6: rules only — `speedup` 1.2.0 applies account cards (`card.speedup`, `card.resources`). */
export const CARDS_SOLO_MIGRATION = after(FACTION_CONTACT_SOLO_MIGRATION, { toRules: '00788c2d5669fa' });

export const BUILD_QUEUE_SOLO_MIGRATION = after(CARDS_SOLO_MIGRATION, { toRules: '189adf09fc2dd1' });

/** Data 0.1.95 (TEC-1.1, owner 2026-11-24): energy weighs 0.16 in the value of time, metal 0.54 —
 *  energy bought for ◆ no longer beats the session market's floor. Prices only: a saved world
 *  plays on unchanged until its next purchase for ◆ or a resource card. */
export const ENERGY_WEIGHT_SOLO_MIGRATION = after(BUILD_QUEUE_SOLO_MIGRATION, {
  toRules: '0e50c65aaec581', toData: '0.1.95', toDataHash: '0adc74c8372392',
});

/** Existing research, paid construction and hangar stock carry over. New missile orders need silos. */
export const MISSILE_SILOS_SOLO_MIGRATION = after(ENERGY_WEIGHT_SOLO_MIGRATION, {
  toRules: '1317b684199803', toData: '0.1.96', toDataHash: '1e8f7e8675a8fd',
});

/** Data 0.1.97 (owner 2026-11-25): the `siege_lance` hull is gone from the catalogue, its
 *  unlock in `siege_doctrine`, the starter arsenal, the salvage table and the proving ground.
 *  No solo save holds one: the production roster never offered it and the proving ground is
 *  not saved, so a save of the previous release reads as is. */
export const SIEGE_LANCE_SOLO_MIGRATION = after(MISSILE_SILOS_SOLO_MIGRATION, {
  toRules: '0c4c7a54ca10d0', toData: '0.1.97', toDataHash: '14465cc1a21c7c',
});

/** Data 0.1.98 restricts new optics fittings to scouts. Existing stacks and queued
 *  builds keep their modules and sight bonus when a solo save resumes. */
export const SCOUT_OPTICS_SOLO_MIGRATION = after(SIEGE_LANCE_SOLO_MIGRATION, {
  toRules: '1f4c51c2b49262', toData: '0.1.98', toDataHash: '144eee8eaf5dae',
});

/** Lower starting cruise missile damage. Existing stock uses the new catalogue on launch.
 * Missiles already in flight carry the warhead recorded when they were fired. */
export const CRUISE_DAMAGE_SOLO_MIGRATION = after(SCOUT_OPTICS_SOLO_MIGRATION, {
  toRules: '13cc383a9fcac8', toData: '0.1.99', toDataHash: '1836a4b31eb580',
});

/** Only new shuttle orders use the restricted payload list. Old cargo stays aboard. */
export const AIRBORNE_PAYLOAD_SOLO_MIGRATION = after(CRUISE_DAMAGE_SOLO_MIGRATION, {
  toRules: '17a84da112e5e4', toData: '0.1.100', toDataHash: '12e3a7f9ab43be',
});

/** Aircraft boarding adds optional claims and a scheduled completion. Old saves have
 *  no in-flight boarding orders; squadrons already aboard retain their existing base. */
export const AIRCRAFT_LOADING_SOLO_MIGRATION = after(AIRBORNE_PAYLOAD_SOLO_MIGRATION, {
  toRules: '0b1e03b25fc919', toData: '0.1.100', toDataHash: '12e3a7f9ab43be',
});

/** Existing saves learn political owners on their next observation. */
export const PROVINCE_SIGHT_SOLO_MIGRATION = after(AIRCRAFT_LOADING_SOLO_MIGRATION, { toRules: '06ca7efdbf578c' });

/** Parked agents ignore old exposure timers. Established saved colonies can build the new seat. */
export const CAPITOL_SOLO_MIGRATION = after(PROVINCE_SIGHT_SOLO_MIGRATION, {
  toData: '0.1.101', toDataHash: '1f8ef600280275', toRules: '11778e9d8b1db9',
});

export const SPY_RETRY_SOLO_MIGRATION = after(CAPITOL_SOLO_MIGRATION, { toRules: '19654d1c93b1d4' });

/** Account stars apply only to new Galactic War matches. Existing heroes keep their saved slots. */
export const HERO_RESERVE_SOLO_MIGRATION = after(SPY_RETRY_SOLO_MIGRATION, { toRules: '1d8827c6ce26ec' });


// Fleet clocks and the last radar scan are optional. Existing volleys keep their deadlines.
export const MODULE_CYCLES_SOLO_MIGRATION = after(HERO_RESERVE_SOLO_MIGRATION, {
  toData: '0.1.102', toDataHash: '19c7f31f927244', toRules: '1025448a9e5407',
});

// Only star bonuses change. Equipped items, their grades and existing deadlines stay valid.
export const PROGRESSIVE_STARS_SOLO_MIGRATION = after(MODULE_CYCLES_SOLO_MIGRATION, {
  toData: '0.1.103', toDataHash: '138c633cf55de6', toRules: '0f1452ff1c3ccb',
});

// The catalog now permits optics on a second hull. Saved fleets and build queues already fit.
export const PICKET_OPTICS_SOLO_MIGRATION = after(PROGRESSIVE_STARS_SOLO_MIGRATION, {
  toData: '0.1.104', toDataHash: '0c658822c7bc46', toRules: '07ac53f58eb3e5',
});

// Paid fleet landings and live auras from the old rules keep their cast-time terms.
export const TACTICAL_BALANCE_SOLO_MIGRATION = after(PICKET_OPTICS_SOLO_MIGRATION, {
  toData: '0.1.105', toDataHash: '10fe72aa603531', toRules: '012ae772347c25',
});

/** Treaty ledgers are optional. Existing solo games begin with their current diplomatic relations. */
export const PROVINCE_TREATIES_SOLO_MIGRATION = after(TACTICAL_BALANCE_SOLO_MIGRATION, { toRules: '0dcf104bdf189e' });

/** Withdrawal uses the existing offer ledger and needs no world changes. */
export const WITHDRAW_OFFER_SOLO_MIGRATION = after(PROVINCE_TREATIES_SOLO_MIGRATION, {
  toRules: '0c85daf3bbbabf',
});

/** Optional trade terms and a fill log start empty on older worlds. */
export const SESSION_TRADE_SOLO_MIGRATION = after(WITHDRAW_OFFER_SOLO_MIGRATION, {
  toRules: '09bdf072caf673',
});
/** Scout movement reads the existing fleet composition and saved route. */
export const SCOUT_PASSAGE_SOLO_MIGRATION = after(SESSION_TRADE_SOLO_MIGRATION, { toRules: '0aa32826a045b4' });

// Both the post-battle destination and the ground production receiver are optional.
export const FLEET_ORDERS_SOLO_MIGRATION = after(SCOUT_PASSAGE_SOLO_MIGRATION, {
  toRules: '1034d79d181321',
});

/** Compatible combination of the production, scout passage and fleet order rules. */
export const COMBINED_FLEET_RULES_MIGRATION = after(FLEET_ORDERS_SOLO_MIGRATION, {
  toRules: '02d7cbcca598cd',
});

/** Local skirmishes keep their fleets and queues. The next step disarms scout-only shelling orders. */
export const SCOUT_BOMBARDMENT_SOLO_MIGRATION = after(COMBINED_FLEET_RULES_MIGRATION, {
  toData: '0.1.106', toDataHash: '1bdb3c9761c623', toRules: '1fbd36a71d326e',
});

/** Pursuit is optional on previously saved heroes and requires an earned card. */
export const PURSUIT_SOLO_MIGRATION = after(SCOUT_BOMBARDMENT_SOLO_MIGRATION, {
  toData: '0.1.107', toDataHash: '1ecd480945aaf2', toRules: '1c027ab55b62d9',
});

/** A saved hero has only its original casts and pursuit rank; account cards are opt-in
 * at a new online seat claim. No active effects, presets or cooldowns need rewriting. */
export const HERO_CARDS_SOLO_MIGRATION = after(PURSUIT_SOLO_MIGRATION, { toRules: '0f2b89057099a9' });

/** Keep in-flight arrival times. Newly scheduled legs use the fleet's current formation. */
export const FORMATION_SPEED_SOLO_MIGRATION = after(HERO_CARDS_SOLO_MIGRATION, { toRules: '07b8e4b526ccec' });
export const CAPTURE_COLOUR_SOLO_MIGRATION = after(FORMATION_SPEED_SOLO_MIGRATION, { toRules: '066a4397ef6eee' });

/** Ownership is preserved. Future landings follow the new assault rule. */
export const PLANET_ASSAULT_SOLO_MIGRATION = after(CAPTURE_COLOUR_SOLO_MIGRATION, { toRules: '0976194262a505' });

/** The match skill tree is gone (HPR-1.7.1): saved heroes drop their bought nodes and the
 *  passives only the tree granted. Abilities, cards, cooldowns and live effects stay. */
export const HERO_TREE_SOLO_MIGRATION = after(PLANET_ASSAULT_SOLO_MIGRATION, {
  toData: '0.1.108', toDataHash: '12580840215e9d', toRules: '1cfd0fe0cbef15',
});
/** HPR-1.7.2/1.7.3/1.7.5: three flagship hulls with shard thresholds join the data, hero
 *  modules are marked by the `hero` trait instead of the `hero` hull;
 *  `hero.flagship` offers only arsenal flagships, and a skill may require a hull.
 *  An old solo hull choice stays as it was. */
export const FLAGSHIP_HULLS_SOLO_MIGRATION = after(HERO_TREE_SOLO_MIGRATION, {
  toData: '0.1.109', toDataHash: '1f4c6834f8bcd0', toRules: '0a0d297efbe323',
});
/** BAL-3: food joins the price of ground troops, energy the price of ships, research and
 *  heavy buildings; PvE home worlds start with a farm. An order already paid for keeps its
 *  old bill: the price is charged when ordered, never again. */
export const RESOURCE_PRICES_SOLO_MIGRATION = after(FLAGSHIP_HULLS_SOLO_MIGRATION, {
  toData: '0.1.110', toDataHash: '1dfd328b59e6a6', toRules: '07e6d43c6abd26',
});

/** TT-5.1/TT-5.2: research may carry its own match price multiplier (`pricing.researchCost`),
 *  and the industry capstone opens the Star Forge, a wonder limited to one per player
 *  (`maxPerPlayer`). A solo save keeps its pricing: maps only gain the field in new matches. */
export const STAR_FORGE_SOLO_MIGRATION = after(RESOURCE_PRICES_SOLO_MIGRATION, {
  toData: '0.1.111', toDataHash: '16f274c0317540', toRules: '1901ff910dbee4',
});

// Patrols already aloft keep the radius stored in their orders.
export const PATROL_RADIUS_SOLO_MIGRATION = after(STAR_FORGE_SOLO_MIGRATION, {
  toData: '0.1.112', toDataHash: '15cad21e6de601', toRules: '043eebc7faba7c',
});

// In-flight orders retain their recorded radius. Older dives without a station finish their old route.
export const PATROL_STATION_SOLO_MIGRATION = after(PATROL_RADIUS_SOLO_MIGRATION, {
  toData: '0.1.113', toDataHash: '10b1fe38c1d5dd', toRules: '0bae6ac710bbe0',
});

export const PATROL_ORBIT_SOLO_MIGRATION = after(PATROL_STATION_SOLO_MIGRATION, {
  toData: '0.1.114', toDataHash: '053e6ca3c8fe36', toRules: '0c14958e7d74db',
});

export const PATROL_PD_SOLO_MIGRATION = after(PATROL_ORBIT_SOLO_MIGRATION, { toRules: '1cd64ee6ee9a49' });

// A pre-existing campaign has no flagshipModules flag and keeps its hardware and orders.
export const FLAGSHIP_MODULES_SOLO_MIGRATION = after(PATROL_PD_SOLO_MIGRATION, { toRules: '0afe3d49e7305c' });

// Corporate stock is exclusive to AvA. Existing solo fleets and orders stay untouched.
export const CORPORATE_MODULES_SOLO_MIGRATION = after(FLAGSHIP_MODULES_SOLO_MIGRATION, {
  toData: '0.1.115', toDataHash: '024a077d7ba301', toRules: '0a9196d5604088',
});

export const ATTACK_PATH_SOLO_MIGRATION = after(CORPORATE_MODULES_SOLO_MIGRATION, { toRules: '1277718c9d3263' });

/** The audited pairs, oldest first; each starts where the one before it ends, so a save
 *  of any listed release reaches a later one pair by pair. Nothing else is migrated. */
export const SOLO_MIGRATIONS: readonly SoloMigration[] = [
  ...ARCHIVED_SOLO_MIGRATIONS,
  VICEROY_SOLO_MIGRATION,
  TECHNOLOGY_PRICES_SOLO_MIGRATION,
  FLEET_MERGE_ORDERS_SOLO_MIGRATION,
  FORTRESS_PRICE_SOLO_MIGRATION,
  LONG_RANGE_OPTICS_SOLO_MIGRATION,
  PRODUCTION_WORKBENCH_SOLO_MIGRATION,
  BUILD_PRODUCTION_TIMES_SOLO_MIGRATION,
  PACE_RELIEF_SOLO_MIGRATION,
  FLEET_CLOCKS_SOLO_MIGRATION,
  MISSILES_SOLO_MIGRATION,
  ANNIHILATE_PEACE_SOLO_MIGRATION,
  PAUSED_SLOTS_SOLO_MIGRATION,
  PAUSED_UPKEEP_SOLO_MIGRATION,
  ACCRETION_DISK_SOLO_MIGRATION,
  SPY_TRAVEL_SOLO_MIGRATION,
  SPY_LEVELS_SOLO_MIGRATION,
  SPY_SALARY_SOLO_MIGRATION,
  SPY_FOG_SOLO_MIGRATION,
  FORCED_MARCH_PACE_SOLO_MIGRATION,
  BROOD_HOLD_SOLO_MIGRATION,
  SCHEDULE_ORDER_SOLO_MIGRATION,
  RALLY_ANY_WORLD_SOLO_MIGRATION,
  SPY_DEFECTOR_SOLO_MIGRATION,
  CAPTIVE_CARRIER_SOLO_MIGRATION,
  SQUADRON_REFUEL_SOLO_MIGRATION,
  ORBITAL_TIME_ORDER_SOLO_MIGRATION,
  PATROL_DIVE_SOLO_MIGRATION,
  STAR_PROVINCE_SOLO_MIGRATION,
  VOLLEY_OVERFLOW_SOLO_MIGRATION,
  LINE_PER_POWER_SOLO_MIGRATION,
  ARREARS_INSTANT_SOLO_MIGRATION,
  FOG_INSTANT_SOLO_MIGRATION,
  BOT_FAVOUR_LINE_SOLO_MIGRATION,
  VOLLEY_STEP_SOLO_MIGRATION,
  FLEET_LINE_SOLO_MIGRATION,
  CLOSED_SKY_SOLO_MIGRATION,
  TIME_VALUE_SOLO_MIGRATION,
  SPEEDUP_SOLO_MIGRATION,
  CELESTIAL_RINGS_SOLO_MIGRATION,
  RESOURCE_PURCHASE_SOLO_MIGRATION,
  FORTRESS_SKY_SOLO_MIGRATION,
  CAPITAL_SHARE_SOLO_MIGRATION,
  SPY_WAY_SOLO_MIGRATION,
  FORK_PLANET_SOLO_MIGRATION,
  SPY_FEE_TENFOLD_SOLO_MIGRATION,
  HERO_PRICE_SOLO_MIGRATION,
  SPY_FOOTHOLD_SOLO_MIGRATION,
  SPY_LINES_SOLO_MIGRATION,
  MARKET_PRICE_FLOORS_SOLO_MIGRATION,
  ZERO_STARTING_SPIES_SOLO_MIGRATION,
  MISSILE_RESEARCH_SOLO_MIGRATION,
  FACTION_CONTACT_SOLO_MIGRATION,
  CARDS_SOLO_MIGRATION,
  BUILD_QUEUE_SOLO_MIGRATION,
  ENERGY_WEIGHT_SOLO_MIGRATION,
  MISSILE_SILOS_SOLO_MIGRATION,
  SIEGE_LANCE_SOLO_MIGRATION,
  SCOUT_OPTICS_SOLO_MIGRATION,
  CRUISE_DAMAGE_SOLO_MIGRATION,
  AIRBORNE_PAYLOAD_SOLO_MIGRATION,
  AIRCRAFT_LOADING_SOLO_MIGRATION,
  PROVINCE_SIGHT_SOLO_MIGRATION,
  CAPITOL_SOLO_MIGRATION,
  SPY_RETRY_SOLO_MIGRATION,
  HERO_RESERVE_SOLO_MIGRATION,
  MODULE_CYCLES_SOLO_MIGRATION,
  PROGRESSIVE_STARS_SOLO_MIGRATION,
  PICKET_OPTICS_SOLO_MIGRATION,
  TACTICAL_BALANCE_SOLO_MIGRATION,
  PROVINCE_TREATIES_SOLO_MIGRATION,
  WITHDRAW_OFFER_SOLO_MIGRATION,
  SESSION_TRADE_SOLO_MIGRATION,
  SCOUT_PASSAGE_SOLO_MIGRATION,
  FLEET_ORDERS_SOLO_MIGRATION,
  COMBINED_FLEET_RULES_MIGRATION,
  SCOUT_BOMBARDMENT_SOLO_MIGRATION,
  PURSUIT_SOLO_MIGRATION,
  HERO_CARDS_SOLO_MIGRATION,
  FORMATION_SPEED_SOLO_MIGRATION,
  CAPTURE_COLOUR_SOLO_MIGRATION,
  PLANET_ASSAULT_SOLO_MIGRATION,
  HERO_TREE_SOLO_MIGRATION,
  FLAGSHIP_HULLS_SOLO_MIGRATION,
  RESOURCE_PRICES_SOLO_MIGRATION,
  STAR_FORGE_SOLO_MIGRATION,
  PATROL_RADIUS_SOLO_MIGRATION,
  PATROL_STATION_SOLO_MIGRATION,
  PATROL_ORBIT_SOLO_MIGRATION,
  PATROL_PD_SOLO_MIGRATION,
  FLAGSHIP_MODULES_SOLO_MIGRATION,
  CORPORATE_MODULES_SOLO_MIGRATION,
  ATTACK_PATH_SOLO_MIGRATION,
];
