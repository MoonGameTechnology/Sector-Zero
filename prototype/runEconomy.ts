/** Reproducible economy scenarios on shipped chapters, using the real host and AI.
 * No premium supply, ads, fabricated resource grants or profile upgrades. */
import { data } from './src/gameData';
import {
  advance,
  order,
  setMatchMode,
  setMatchTravelSpeed,
  setMatchVeteranPower,
  setMatchPveBoss,
} from './src/protoKernel';
import { netIncome } from './src/economy';
import { pveState, pveModeId } from '../packages/client/src/gameData';
import { freshSectorZeroProgress, prepareSectorZeroRun } from '../decisions/sectorZeroProgress';
import { RUN_TRAVEL_SPEED, RUN_SPINE_HOURS, RUN_TAIL_HOURS } from '../decisions/runTempo';
import { buildBuilding, buildUnit, mergeFleet, moveFleet } from '../decisions/actions';
import { initSoloDrivers, localAiSeats } from './src/soloDrivers';
import { runAiSeats } from '../decisions/runAiSeats';
import type { RunDifficulty } from '../decisions/runDifficulty';
import type { Action } from '../packages/shared-core/src/index';

export type EconomyPolicy = 'idle' | 'industry' | 'defense' | 'fleet';
export const ECONOMY_HOUR = 3_600_000;
const copyBag = (bag: Record<string, number>) => ({ ...bag });

export function measureRunEconomy(
  mission: number,
  difficulty: RunDifficulty,
  policy: EconomyPolicy,
  liveAI = true,
  sortie?: { fleetId: string; target: string; hour: number },
  stepsPerHour: 1 | 6 = 1,
  clock: 'historical' | 'campaign' = 'historical',
) {
  setMatchMode(pveModeId(mission));
  setMatchTravelSpeed(RUN_TRAVEL_SPEED);
  setMatchVeteranPower(true);
  setMatchPveBoss(difficulty === 'strong');
  try {
    let state = prepareSectorZeroRun(
      pveState(data, mission, difficulty),
      freshSectorZeroProgress(data, 'economy-probe'),
      data,
    );
    const home = Object.values(state.planets).find(
      (p) => p.owner === 'p1' && p.buildings.some((b) => b.type === 'shipyard'),
    )!;
    const built: Record<string, number> = {};
    const spent: Record<string, number> = {};
    const debtHours: Record<string, number> = {};
    const samples: Array<{
      hour: number;
      resources: Record<string, number>;
      net: Record<string, number>;
      arrears: string[];
    }> = [];
    // Diagnostics for the 6 × 2 × 4 campaign sweep. Count actual orders
    // reaching the host, including rejected ones. Never infer activity from
    // the end roster: combat and fleet merges make that misleading.
    const ai = {
      marketOrders: 0, trades: 0, alliedLoads: 0, rejectedLoads: 0,
      rallies: 0, pairedAttacks: 0, bombardments: 0, sieges: 0, spines: 0, borers: 0, finalGroups: 0,
      nonOrganicBuilds: 0, formationChanges: 0, waves: 0, broods: 0,
    };
    // Two independent moves after a cancelled plan can share a target.
    // Count only accepted orders with ids from the same coordinated strike.
    const pairs = new Map<string, Set<string>>();
    const apply = (action: Action): boolean => {
      const before = state.players.p1!.resources;
      const out = order(state, action, state.time);
      if (action.playerId !== 'p1') {
        if (action.type.startsWith('market.')) ai.marketOrders++;
        if (action.type === 'market.take' && !out.error) ai.trades++;
        if (state.players[action.playerId]?.npc === 'neutral' && action.type === 'army.load') {
          ai.alliedLoads++;
          if (out.error) ai.rejectedLoads++;
        }
        if (action.playerId === state.pve?.npcPlayerId && action.type === 'unit.build') {
          const { unit } = action.payload as { unit: string };
          if (data.units[unit]?.faction !== 'swarm') ai.nonOrganicBuilds++;
        }
        if (action.type === 'swarm.formation' && !out.error) ai.formationChanges++;
      }
      if (out.error) return false;
      if (state.swarmColony?.owner === action.playerId) {
        const p = action.payload as { organ?: string; abilityId?: string };
        if (action.type === 'swarm.rally' && action.payload) ai.rallies++;
        const pending = pairs.get(action.id);
        if (pending) {
          pairs.delete(action.id);
          pending.delete(action.id);
          if (!pending.size) ai.pairedAttacks++;
        }
        if (action.type === 'fleet.bombard') ai.bombardments++;
        if (action.type === 'hero.ability' && p.abilityId === 'devour') ai.sieges++;
        if (action.type === 'swarm.grow' && p.organ === 'swarm_spine') ai.spines++;
        if (action.type === 'swarm.grow' && p.organ === 'swarm_borer') ai.borers++;
      }
      if (action.playerId === 'p1')
        for (const [res, amount] of Object.entries(before)) {
          const cost = amount - (out.state.players.p1!.resources[res] ?? 0);
          if (cost > 0) spent[res] = (spent[res] ?? 0) + cost;
        }
      state = out.state;
      return true;
    };
    // Hold player policy and map setup constant when comparing clock granularity.
    const campaignClock = liveAI && clock === 'campaign';
    const seats = localAiSeats(state, runAiSeats(state, 'p1', difficulty));
    const drivers = initSoloDrivers({
      state: () => state,
      me: () => 'p1',
      aiSeats: () => campaignClock ? seats : runAiSeats(state, 'p1', difficulty),
      applyLocal: apply,
      playerOrder: apply,
      autoAssault: () => false,
      onSwarmPair(left, right) {
        const pending = new Set([left, right]);
        pairs.set(left, pending);
        pairs.set(right, pending);
      },
    });
    if (campaignClock) {
      state = advance(state, 1).state;
      drivers.reset();
    }
    const drive = () => {
      // Preserve the historic hourly benchmark. Actual driver order and finer
      // scheduling have a separate control in campaignSimulation.test.ts.
      drivers.runAI();
      drivers.autoEngage();
      drivers.checkFleetClashes();
    };
    const sample = (hour: number) =>
      samples.push({
        hour,
        resources: copyBag(state.players.p1!.resources),
        net: netIncome(state, 'p1'),
        arrears: [...(state.players.p1!.arrears ?? [])],
      });
    sample(0);
    // Keep a player-selected expedition fleet separate from the home guard.
    let sortieAccepted = false;
    let targetHeld = false;
    if (policy === 'defense') {
      for (const f of Object.values(state.fleets))
        if (f.owner === 'p1' && f.id !== 'sector-zero:flagship' && f.id !== sortie?.fleetId)
          apply(mergeFleet('p1', f.id, 'sector-zero:flagship'));
      apply(buildBuilding('p1', home.id, 'barracks'));
    }
    // Each successful order is placed once; failed affordability/queue checks retry next hour.
    const infrastructure = ['power_plant', 'farm', 'refinery', 'fabricator']
      .filter(id => !home.buildings.some(b => b.type === id));
    let nextBuilding = 0;
    const horizon = RUN_SPINE_HOURS + RUN_TAIL_HOURS;
    const advanceTo = (at: number) => {
      const step = advance(state, at);
      state = step.state;
      for (const event of step.events) {
        if (event.type === 'pve.wave') ai.waves++;
        if (event.type === 'pve.wave.spawned') {
          ai.broods++;
          const wave = event.payload as { wave: number; fleetId: string };
          if (wave.wave === state.pve?.totalWaves) {
            ai.finalGroups = state.fleets[wave.fleetId]?.units
              .filter(u => u.modules?.includes('swarm_brood_chamber'))
              .reduce((n,u) => n + u.count, 0) ?? 0;
          }
        }
        if (event.type === 'unit.built') {
          const p = event.payload as { owner?: string; unit?: string; count?: number };
          if (p.owner === 'p1' && p.unit) built[p.unit] = (built[p.unit] ?? 0) + (p.count ?? 1);
        }
      }
      if (step.error) throw new Error(step.error);
      return true;
    };
    for (let tick = 0; tick <= horizon * stepsPerHour; tick++) {
      const hour = tick / stepsPerHour;
      if (hour > 0) {
        if (campaignClock) drivers.step(hour * ECONOMY_HOUR, advanceTo);
        else advanceTo(hour * ECONOMY_HOUR);
        for (const res of state.players.p1!.arrears ?? [])
          debtHours[res] = (debtHours[res] ?? 0) + 1 / stepsPerHour;
        if ([6, 12, 24, 36, 60, 72].includes(hour) || state.match.status === 'ended') sample(hour);
        if (state.match.status === 'ended') break;
      }
      if (tick % stepsPerHour !== 0) {
        if (liveAI && !campaignClock) drive();
        continue;
      }
      if ((policy === 'industry' || policy === 'fleet') && nextBuilding < infrastructure.length) {
        if (apply(buildBuilding('p1', home.id, infrastructure[nextBuilding]!))) nextBuilding++;
      }
      if (policy === 'defense') {
        const bag = state.players.p1!.resources;
        const flow = netIncome(state, 'p1');
        // Preserve six hours of credit/food maintenance; over-recruiting should have a cost.
        if (
          (bag.credits ?? 0) > Math.max(30, -(flow.credits ?? 0) * 6) &&
          (bag.food ?? 0) > Math.max(10, -(flow.food ?? 0) * 6)
        ) {
          apply(buildUnit('p1', home.id, 'heavy_infantry'));
        }
      }
      if (policy === 'fleet' && hour % 4 === 0) {
        const bag = state.players.p1!.resources;
        const flow = netIncome(state, 'p1');
        if ((bag.credits ?? 0) > Math.max(50, -(flow.credits ?? 0) * 6))
          apply(buildUnit('p1', home.id, 'cruiser'));
      }
      if (sortie) {
        if (hour === sortie.hour)
          sortieAccepted = apply(moveFleet('p1', sortie.fleetId, sortie.target));
        if (sortieAccepted && state.planets[sortie.target]?.owner === 'p1') targetHeld = true;
      }
      if (liveAI && !campaignClock) drive();
    }
    return {
      ai,
      chapter: mission + 1,
      difficulty,
      policy,
      liveAI,
      ...(campaignClock ? { clock } : {}),
      ...(sortie ? { sortieAccepted, targetHeld } : {}),
      built,
      spent,
      debtHours,
      samples,
      result: state.match.reason ?? state.match.status,
      winner: state.match.winner ?? null,
      supplyUsed: state.pve?.supplies?.p1 ?? 0,
    };
  } finally {
    setMatchMode(undefined);
    setMatchTravelSpeed(1);
    setMatchVeteranPower(false);
    setMatchPveBoss(false);
  }
}
