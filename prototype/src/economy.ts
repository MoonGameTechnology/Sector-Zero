/**
 * Client-side economy readouts — the HUD/observation-pipeline mirror of the
 * core's economy hooks (planetType/tax/economy), read straight off `GameState`
 * without going through a kernel tick. Extracted from `game.ts` (REFP-19):
 * `economySnapshot`/`netIncome`/`hpOfLevel` had no internal deps beyond `data` +
 * shared-core utils + `tax.ts` (REFP-4). `HOUR` stays imported FROM `game.ts` (a
 * plain re-exported constant, read only inside a function body here, so the
 * reverse edge doesn't race module init). `game.ts` imports all three and
 * re-exports them for `main.ts` / `netserver.ts` / tests.
 */
import {
  type GameState,
  type Planet,
  type ScheduledEvent,
  bombardedPlanets,
  buildingLevel,
  BROWNOUT,
  buildProgress,
  thresholdRamp,
  acceptedConstructionHours,
  matchCost,
  matchUnitCost,
  loadoutCost,
  creditsBonusOf,
  pausedUpkeep,
  paidSpies,
  SPY_SALARY,
} from '../../packages/shared-core/src/index';
import {
  isInhabited,
  civicTax,
  controlApplies,
  controlledPlanets,
  CONTROL_LIMIT,
  UNCONTROLLED_OUTPUT,
  controlLimitBonus,
  armyUpkeepSurcharge,
  integrationShare,
} from '../../packages/shared-core/src/index';
import { battleLocations } from '../../packages/shared-core/src/state/battle';
import { data } from './gameData';
import { feedsOnBiomass, isInfected } from '../../packages/shared-core/src/util/infestation';
import { recordValues } from '../../packages/shared-core/src/util/records';
import { HOUR } from './time';

/** Investment represented by a completed unit order, for the economy harness.
 * The event carries the hull, modules, carried troop and quantity; quote the same
 * separate parts as construction rather than treating catalogue hull cost as the
 * money spent. This is completed-work accounting, not payment-time cash flow. */
export function completedUnitSpend(
  state: Pick<GameState, 'pricing'>,
  payload: { unit: string; count?: number; modules?: readonly string[]; troop?: string },
): Record<string, number> {
  const hull = data.units[payload.unit];
  if (!hull) return {};
  const out: Record<string, number> = {};
  const parts = [
    matchUnitCost(state, hull),
    matchCost(state, loadoutCost(payload.modules ?? [], data)),
    payload.troop ? matchUnitCost(state, data.units[payload.troop]) : undefined,
  ];
  for (const part of parts)
    for (const [resource, amount] of Object.entries(part ?? {}))
      out[resource] = (out[resource] ?? 0) + amount * (payload.count ?? 1);
  return out;
}

/** ECON-6: почасовой экономический срез для пайплайна наблюдений хоста — казна /
 *  чистый приток / arrears per player на мировом времени `state.time`. Чистая
 *  функция состояния: кривые пишет JSONL хоста, headline-счётчики — агрегатор. */
export function economySnapshot(state: GameState): {
  kind: 'economy';
  atTime: number;
  players: Record<
    string,
    { resources: Record<string, number>; netPerHour: Record<string, number>; arrears: string[] }
  >;
} {
  const players: Record<
    string,
    { resources: Record<string, number>; netPerHour: Record<string, number>; arrears: string[] }
  > = {};
  for (const [pid, pl] of Object.entries(state.players)) {
    players[pid] = {
      resources: { ...pl.resources },
      netPerHour: netIncome(state, pid),
      arrears: [...(pl.arrears ?? [])],
    };
  }
  return { kind: 'economy', atTime: state.time, players };
}

/** BAL-19: лимит управления места, каким его видит ядро: база `CONTROL_LIMIT` и планеты,
 *  которые добавили его технологии (хук `control.limit` модуля технологий снаружи ядра не
 *  спрашивается). Один на HUD, карточки, досье и бота. */
export function controlLimitOf(state: GameState, playerId: string): number {
  return CONTROL_LIMIT + controlLimitBonus(state.players[playerId], data);
}

/** BAL-19: доля выхода мира по лимиту управления (`controlModule`) — 1 под управлением,
 *  `UNCONTROLLED_OUTPUT` за лимитом, — и по освоению взятой планеты (`integrationModule`) в
 *  миг состояния. `inhabited` — число планет игрока: в пределах лимита под управлением всё,
 *  и обход карты от столицы не нужен. */
function heldShare(
  state: GameState,
  playerId: string,
  inhabited: number,
): (p: Planet) => number {
  const limit = controlLimitOf(state, playerId);
  const controlled =
    inhabited > limit && controlApplies(state, data, state.modeId)
      ? controlledPlanets(state, data, playerId, limit)
      : null;
  const integrated = (p: Planet): number =>
    p.integration ? integrationShare(p.integration, state.time) : 1;
  if (controlled === null) return integrated;
  return (p) =>
    (isInhabited(data, p) && !controlled.has(p.id) ? UNCONTROLLED_OUTPUT : 1) * integrated(p);
}

/** What `playerId` pays their spies per hour, credits — the core's base payroll
 *  (`espionage` → `economy.upkeep`). */
export function spyPayPerHour(state: GameState, playerId: string): number {
  return (paidSpies(state, playerId).length * SPY_SALARY) / 24;
}

/** Net per-hour income for a player: production from owned, un-bombarded worlds
 *  (brownout-dimmed like the core) minus unit/garrison AND building upkeep
 *  (daily ÷ 24). Drives the HUD's `+/h` deltas.
 *
 *  The map is walked ONCE: the HUD asks on every new world, and on 1675 provinces four
 *  walks (two here, plus the province and inhabited-world counts) and a scan of the whole
 *  schedule per owned world were ~5 ms of a weak phone's frame. The sums run in the same
 *  order as before — world by world in map order, then fleets, then garrisons and
 *  beachheads — so the numbers are bit-for-bit the same (the AI reads them too).
 *  `planets` — the worlds of `state.planets` in record order when the caller already
 *  holds them (the frame keeps the list), so the HUD does not walk the record itself. */
export function netIncome(
  state: GameState,
  playerId: string,
  planets: readonly Planet[] = recordValues(state.planets),
  onlyPlanet?: string,
  upkeep?: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = {};
  const arrears = state.players[playerId]?.arrears ?? [];
  // My worlds in map order, the count the bonuses need (`inhabitedWorldCount`) and the
  // garrison/beachhead stacks in the order they are charged.
  const owned: Planet[] = [];
  const stationed: Array<Array<{ unit: string; count: number }>> = [];
  let inhabited = 0; // for the diminishing civic tax
  for (const p of planets) {
    if (p.owner === playerId) {
      owned.push(p);
      if (isInhabited(data, p)) inhabited += 1;
      if (!onlyPlanet || p.id === onlyPlanet) stationed.push(p.garrison);
    }
    // Десант на плацдарме содержит его владелец — как ядро (`economy.upkeepByOwner`).
    for (const b of p.beachheads ?? []) if (b.owner === playerId && (!onlyPlanet || p.id === onlyPlanet)) stationed.push(b.units);
  }
  // BF-35: mirror the faction + tech `economy.production` hooks (factionModule /
  // technologyModule) — the HUD `+/h` used to apply only the planetType bonus, so a
  // production-boosted player (e.g. a +12% faction) saw a low readout from minute one.
  const me = state.players[playerId];
  const factionBonus = me?.faction
    ? (data.factions[me.faction]?.passives?.productionBonus ?? 0)
    : 0;
  let techBonus = 0;
  for (const id of me?.technologies?.completed ?? [])
    techBonus += data.technologies[id]?.effects?.productionBonus ?? 0;
  const bonusMult = (1 + factionBonus) * (1 + techBonus);
  const held = heldShare(state, playerId, inhabited);
  const fighting = battleLocations(state);
  const eatsBiomass = feedsOnBiomass(state, playerId, data);
  const bombarded = owned.length > 0 ? bombardedPlanets(state, data) : new Set<string>();
  // Constructions in progress by world, in schedule order — what the per-world scan of
  // `state.scheduled` used to pick out.
  const sites = new Map<string, ScheduledEvent[]>();
  if (owned.length > 0)
    for (const event of state.scheduled) {
      if (event.type !== 'construction.complete') continue;
      const at = (event.payload as { planetId?: string }).planetId;
      if (at === undefined) continue;
      const list = sites.get(at);
      if (list) list.push(event);
      else sites.set(at, [event]);
    }
  for (const p of owned) {
    if (onlyPlanet && p.id !== onlyPlanet) continue;
    // Bills continue during battles and bombardment, even with no production.
    const charge = (res: string, perDay: number) => {
      const rate = perDay / 24;
      out[res] = (out[res] ?? 0) - rate;
      if (upkeep) upkeep[res] = (upkeep[res] ?? 0) + rate;
    };
    for (const b of p.buildings) {
      const def = data.buildings[b.type];
      if (!def || (!eatsBiomass && isInfected(def))) continue;
      for (const [res, perDay] of Object.entries(buildingLevel(def, b.level).upkeep)) charge(res, perDay);
    }
    for (const [res, perDay] of Object.entries(pausedUpkeep(p, data, eatsBiomass))) charge(res, perDay);
    if (bombarded.has(p.id) || fighting.has(p.id)) continue;
    // BAL-19: лимит управления и освоение — доля всего выхода мира.
    const control = held(p);
    const mult =
      (1 + (p.planetType ? (data.planetTypes[p.planetType]?.productionBonus ?? 0) : 0)) *
      bonusMult *
      control;
    // Credits are settled per-planet so the civic tax + Tax Office boost mirror the
    // core's economy.production pipeline (taxModule); metal accrues straight to `out`.
    let credits = 0;
    // ECON-7: passive per-type base output, mirrored from the core's planetTypeModule
    // (scaled by the world's richness incl. productionByResource; base credits routed
    // through the tax accumulator so a Tax Office boosts them too).
    const ptDef = p.planetType ? data.planetTypes[p.planetType] : undefined;
    const ptByRes = ptDef?.productionByResource ?? {};
    for (const res of Object.keys(ptDef?.baseOutput ?? {})) {
      const v = (ptDef!.baseOutput[res] ?? 0) * mult * (1 + (ptByRes[res] ?? 0));
      if (res === 'credits') credits += v;
      else out[res] = (out[res] ?? 0) + v;
    }
    for (const b of p.buildings) {
      const def = data.buildings[b.type];
      if (!def || (!eatsBiomass && isInfected(def))) continue;
      const level = buildingLevel(def, b.level);
      // Mirror the core's brownout: a building starved of an arrears resource shows
      // its dimmed output, so the top-bar flow matches what actually accrues.
      const starved =
        arrears.length > 0 &&
        Object.keys(level.upkeep).some((r) => (level.upkeep[r] ?? 0) > 0 && arrears.includes(r));
      const bMult = mult * (starved ? BROWNOUT : 1);
      for (const res of Object.keys(level.produces)) {
        const v = (level.produces[res] ?? 0) * bMult * (1 + (ptByRes[res] ?? 0));
        if (res === 'credits') credits += v;
        else out[res] = (out[res] ?? 0) + v;
      }
    }
    // Constructions in progress (≥50% built) chip in a partial/delta share too —
    // mirrors economy.ts's ramp rule (`rampsOn`). Point-evaluated (not
    // integrated) since this is a live HUD rate, not an accrual over a span; no
    // upkeep is charged on an unfinished building either, so no brownout applies here.
    for (const event of sites.get(p.id) ?? []) {
      const cp = event.payload as {
        durationHours?: number;
        kind?: 'building' | 'unit' | 'upgrade';
        building?: string;
        level?: number;
      };
      if (cp.kind === 'building' && typeof cp.building === 'string') {
        const def = data.buildings[cp.building];
        if (!def) continue;
        const level1 = buildingLevel(def, 1);
        const ramp = thresholdRamp(
          buildProgress(state.time, event.at, acceptedConstructionHours(state, data, cp) * HOUR),
        );
        if (ramp <= 0) continue;
        for (const res of Object.keys(level1.produces)) {
          const v = (level1.produces[res] ?? 0) * ramp * mult * (1 + (ptByRes[res] ?? 0));
          if (res === 'credits') credits += v;
          else out[res] = (out[res] ?? 0) + v;
        }
      } else if (
        cp.kind === 'upgrade' &&
        typeof cp.building === 'string' &&
        typeof cp.level === 'number'
      ) {
        const def = data.buildings[cp.building];
        const instance = p.buildings.find((b) => b.type === cp.building);
        if (!def || !instance) continue;
        const current = buildingLevel(def, instance.level);
        const target = buildingLevel(def, cp.level);
        const ramp = thresholdRamp(
          buildProgress(state.time, event.at, acceptedConstructionHours(state, data, cp) * HOUR),
        );
        if (ramp <= 0) continue;
        const resources = new Set([
          ...Object.keys(current.produces),
          ...Object.keys(target.produces),
        ]);
        for (const res of resources) {
          const delta = ((target.produces[res] ?? 0) - (current.produces[res] ?? 0)) * ramp * mult * (1 + (ptByRes[res] ?? 0));
          if (delta === 0) continue;
          if (res === 'credits') credits += delta;
          else out[res] = (out[res] ?? 0) + delta;
        }
      }
    }
    // A PAUSED site keeps its frozen share too — pausing halts further construction,
    // not the share of the building already standing (mirrors economy.ts's
    // `pausedProduction`: same threshold rule, held flat at `site.progress`).
    for (const site of p.pausedConstruction ?? []) {
      const ramp = thresholdRamp(site.progress);
      if (ramp <= 0) continue;
      if (site.kind === 'building' && typeof site.building === 'string') {
        const def = data.buildings[site.building];
        if (!def) continue;
        const level1 = buildingLevel(def, 1);
        for (const res of Object.keys(level1.produces)) {
          const v = (level1.produces[res] ?? 0) * ramp * mult * (1 + (ptByRes[res] ?? 0));
          if (res === 'credits') credits += v;
          else out[res] = (out[res] ?? 0) + v;
        }
      } else if (
        site.kind === 'upgrade' &&
        typeof site.building === 'string' &&
        typeof site.level === 'number'
      ) {
        const def = data.buildings[site.building];
        const instance = p.buildings.find((b) => b.type === site.building);
        if (!def || !instance) continue;
        const current = buildingLevel(def, instance.level);
        const target = buildingLevel(def, site.level);
        const resources = new Set([
          ...Object.keys(current.produces),
          ...Object.keys(target.produces),
        ]);
        for (const res of resources) {
          const delta = ((target.produces[res] ?? 0) - (current.produces[res] ?? 0)) * ramp * mult * (1 + (ptByRes[res] ?? 0));
          if (delta === 0) continue;
          if (res === 'credits') credits += delta;
          else out[res] = (out[res] ?? 0) + delta;
        }
      }
    }
    if (isInhabited(data, p)) {
      credits += civicTax(inhabited) * bonusMult * control; // civic tax is post-tax income → also boosted (BF-35)
      const taxBonus = creditsBonusOf(data, p); // RULES-2: правило из данных здания
      if (taxBonus !== 0) credits *= 1 + taxBonus;
    }
    if (credits !== 0) out.credits = (out.credits ?? 0) + credits;
  }
  // The core's `economy.unitUpkeep` multiplier: research can make the army dearer (BAL-19).
  const unitShare = 1 + armyUpkeepSurcharge(me, data);
  const addUpkeep = (stacks: Array<{ unit: string; count: number }>) => {
    for (const st of stacks) {
      const def = data.units[st.unit];
      if (!def) continue;
      for (const res of Object.keys(def.upkeep)) {
        const spent = ((def.upkeep[res] ?? 0) * st.count * unitShare) / 24;
        out[res] = (out[res] ?? 0) - spent;
        if (upkeep) upkeep[res] = (upkeep[res] ?? 0) + spent;
      }
    }
  };
  for (const f of recordValues(state.fleets))
    if (!onlyPlanet && f.owner === playerId) {
      addUpkeep(f.units);
      if (f.landing) addUpkeep(f.landing);
    }
  for (const stacks of stationed) addUpkeep(stacks);
  // Spies are paid by the whole power, not by a world.
  const pay = onlyPlanet ? 0 : spyPayPerHour(state, playerId);
  if (pay !== 0) {
    out.credits = (out.credits ?? 0) - pay;
    if (upkeep) upkeep.credits = (upkeep.credits ?? 0) + pay;
  }
  return out;
}

/** Per-resource income breakdown: production (gross income), building upkeep,
 *  unit upkeep, spy salaries, and net (production − buildingUpkeep − unitUpkeep − spySalary). Used by the
 *  resource card (RC-1) to show a real split instead of just the sign of `netIncome`. */
export function incomeBreakdown(
  state: GameState,
  playerId: string,
): Record<string, { production: number; buildingUpkeep: number; unitUpkeep: number; spySalary: number; net: number }> {
  const result: Record<string, { production: number; buildingUpkeep: number; unitUpkeep: number; spySalary: number; net: number }> = {};
  const cell = (res: string) => {
    if (!result[res]) result[res] = { production: 0, buildingUpkeep: 0, unitUpkeep: 0, spySalary: 0, net: 0 };
    return result[res]!;
  };
  const me = state.players[playerId];
  const eatsBiomass = feedsOnBiomass(state, playerId, data);
  for (const p of Object.values(state.planets)) {
    if (p.owner !== playerId) continue;
    for (const b of p.buildings) {
      const def = data.buildings[b.type];
      if (!def || (!eatsBiomass && isInfected(def))) continue;
      for (const [res, amount] of Object.entries(buildingLevel(def, b.level).upkeep))
        cell(res).buildingUpkeep += amount / 24;
    }
    for (const [res, amount] of Object.entries(pausedUpkeep(p, data, eatsBiomass)))
      cell(res).buildingUpkeep += amount / 24;
  }
  const unitShare = 1 + armyUpkeepSurcharge(me, data); // как `netIncome`
  const addUnitUpkeep = (stacks: Array<{ unit: string; count: number }>) => {
    for (const st of stacks) {
      const def = data.units[st.unit];
      if (!def) continue;
      for (const res of Object.keys(def.upkeep)) {
        const v = ((def.upkeep[res] ?? 0) * st.count * unitShare) / 24;
        cell(res).unitUpkeep += v;
      }
    }
  };
  for (const f of Object.values(state.fleets))
    if (f.owner === playerId) {
      addUnitUpkeep(f.units);
      if (f.landing) addUnitUpkeep(f.landing);
    }
  for (const p of Object.values(state.planets)) {
    if (p.owner === playerId) addUnitUpkeep(p.garrison);
    for (const b of p.beachheads ?? []) if (b.owner === playerId) addUnitUpkeep(b.units);
  }
  const pay = spyPayPerHour(state, playerId);
  if (pay !== 0) cell('credits').spySalary += pay;
  const rates = netIncome(state, playerId);
  for (const res of new Set([...Object.keys(result), ...Object.keys(rates)])) {
    const c = cell(res);
    c.net = rates[res] ?? 0;
    c.production = c.net + c.buildingUpkeep + c.unitUpkeep + c.spySalary;
  }
  return result;
}

/** Max HP of a building level (mirrors the core's per-level data). */
export function hpOfLevel(type: string, level: number): number {
  const def = data.buildings[type];
  if (!def) return 0;
  if (level <= 1) return def.hp;
  return def.upgrades[level - 2]?.hp ?? def.hp;
}
