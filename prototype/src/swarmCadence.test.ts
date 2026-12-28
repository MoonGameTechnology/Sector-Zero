import { afterEach, expect, it } from 'vitest';
import { buildBuilding, buildUnit, mergeFleet } from '../../decisions/actions';
import { runAiSeats } from '../../decisions/runAiSeats';
import { RUN_SAVE_VERSION } from '../../decisions/runSave';
import { parseSealedRunSave, serializeSealedRunSave } from '../../decisions/runSeal';
import { RUN_SPEED_FAST, RUN_SPEED_NORMAL, RUN_TRAVEL_SPEED } from '../../decisions/runTempo';
import { freshSectorZeroProgress, prepareSectorZeroRun } from '../../decisions/sectorZeroProgress';
import { advanceTarget } from '../../decisions/simClock';
import { drawSortie, installSortie } from '../../decisions/sortie';
import { startFleetMerges } from '../../decisions/startFleets';
import { pveModeId, pveState } from '../../packages/client/src/gameData';
import type { DomainEvent, GameState } from '../../packages/shared-core/src/index';
import { netIncome } from './economy';
import { data } from './gameData';
import {
  setMatchMode,
  setMatchPveBoss,
  setMatchTravelSpeed,
  setMatchVeteranPower,
} from './protoKernel';
import { localAiSeats } from './soloDrivers';
import { createSoloSim, type SoloSim } from './soloSim';
import { HOUR } from './time';

const chapter = 4;
const mode = pveModeId(chapter)!;
const difficulty = 'strong';
const profile = freshSectorZeroProgress(data, 'economy-probe');
const auto = new Set<string>();

afterEach(() => {
  setMatchMode(undefined);
  setMatchPveBoss(false);
  setMatchVeteranPower(false);
  setMatchTravelSpeed(1);
});

function restore(state: GameState) {
  const blob = serializeSealedRunSave(
    {
      v: RUN_SAVE_VERSION,
      mode,
      difficulty,
      state,
      sectorZeroAttempt: 1,
      sectorZeroMission: chapter,
    },
    profile.seed,
  );
  const loaded = parseSealedRunSave(blob, profile.seed)!;
  return createSoloSim(loaded.state as GameState, 'p1');
}

// Play chapter V from its initial map. Let the player hold at home, leaving
// the colony enough time to organise a strike and the boss to join wave 10.
function defendHome() {
  setMatchMode(mode);
  setMatchPveBoss(true);
  setMatchVeteranPower(true);
  setMatchTravelSpeed(RUN_TRAVEL_SPEED);
  const initial = prepareSectorZeroRun(pveState(data, chapter, difficulty), profile, data);
  installSortie(initial, drawSortie(initial, profile.seed, 1, 'standard'));
  const seats = localAiSeats(initial, runAiSeats(initial, 'p1', difficulty));
  expect(seats.get('ally')).toBe('weak');
  expect(seats.get('swarm')).toBe('strong');
  const sim = createSoloSim(initial, 'p1');
  sim.step(1, false, seats, auto);
  for (const { from, into } of startFleetMerges(sim.state(), 'p1'))
    expect(sim.order(mergeFleet('p1', from, into)).error).toBeUndefined();
  expect(sim.order(buildBuilding('p1', 'staging', 'barracks')).error).toBeUndefined();
  for (let hour = 0; hour < 70; hour++) {
    const bag = sim.state().players.p1!.resources;
    const flow = netIncome(sim.state(), 'p1');
    if (
      (bag.credits ?? 0) > Math.max(30, -(flow.credits ?? 0) * 6) &&
      (bag.food ?? 0) > Math.max(10, -(flow.food ?? 0) * 6)
    )
      sim.order(buildUnit('p1', 'staging', 'heavy_infantry'));
    sim.step((hour + 1) * HOUR - (hour === 69 ? 40_123 : 0), true, seats, auto);
  }
  return { sim, seats };
}

it('keeps the two wings and Leviathan on the same game clock at both player speeds and after Continue', () => {
  const { sim, seats } = defendHome();
  const saved = sim.state();
  const op = saved.swarmColony!.operation!;
  expect(op.target).toBe('staging');
  for (const [speed, fps] of [
    [RUN_SPEED_NORMAL, 60],
    [RUN_SPEED_FAST, 15],
  ] as const) {
    // One uninterrupted play-through and one real save before each deadline.
    const resume = (s: SoloSim) => (speed === RUN_SPEED_FAST ? restore(s.state()) : s);
    let run = speed === RUN_SPEED_FAST ? restore(saved) : sim;
    const cross = (deadline: number) => {
      const events: DomainEvent[] = [];
      while (run.state().time < deadline && run.state().match.status !== 'ended') {
        const at = advanceTarget(run.state().time, 1000 / fps, speed / 3600, HOUR);
        const old = run.state().time;
        events.push(...run.step(at, true, seats, auto).events);
        expect(run.state().time).toBeGreaterThan(old);
      }
      return events;
    };
    const strike = cross(70 * HOUR).filter((e) => e.type === 'fleet.departed');
    for (const id of [op.left, op.right]) {
      expect(strike.filter((e) => (e.payload as { fleetId: string }).fleetId === id)).toMatchObject(
        [{ payload: { to: op.target } }],
      );
      expect(run.state().fleets[id]!.movement?.departedAt).toBe(70 * HOUR);
    }
    run.step(72 * HOUR - 40_123, true, seats, auto);
    run = resume(run);
    expect(cross(72 * HOUR).filter((e) => e.type === 'hero.siege.started')).toHaveLength(1);
    const hero = run.state().pve!.boss!.heroId;
    expect(run.state().heroes![hero]!.siege).toMatchObject({
      target: 'staging',
      since: 72 * HOUR,
      until: 76 * HOUR,
    });
    run.step(76 * HOUR - 40_123, true, seats, auto);
    run = resume(run);
    expect(cross(76 * HOUR).filter((e) => e.type === 'hero.siege.done')).toHaveLength(1);
    expect(run.state().planets.staging!.kind).toBe('dead_world');
    expect(run.state().match.reason).toBe('pve-failed');
  }
}, 30_000);

it('retries both interrupted landings at the same instant even with an extra frame in flight', () => {
  setMatchMode(pveModeId(3));
  setMatchTravelSpeed(RUN_TRAVEL_SPEED);
  setMatchVeteranPower(true);
  const initial = prepareSectorZeroRun(pveState(data, 3, 'weak'), profile, data);
  const seats = localAiSeats(initial, runAiSeats(initial, 'p1', 'weak'));
  const sim = createSoloSim(initial, 'p1');
  sim.step(1, false, seats, auto);
  for (let hour = 1; hour <= 44; hour++) sim.step(hour * HOUR, true, seats, auto);
  // An allied scout finishes construction at 44:20. It interrupts two
  // landings and is destroyed during the first round, clearing the orbit.
  const before = sim.state();
  const scout = 44 * HOUR + HOUR / 3;
  for (const extraFrame of [false, true]) {
    const run = createSoloSim(before, 'p1');
    if (extraFrame) run.step(scout - HOUR / 6, true, seats, auto);
    const events = run.step(scout + 123, true, seats, auto).events;
    expect(events.filter((e) => e.type === 'assault.interrupted')).toHaveLength(2);
    for (const id of ['pve:wave:5', 'pve:wave:6']) {
      expect(run.state().fleets[id]!.assaultLanding).toMatchObject({
        planetId: 'ally_base',
        startAt: scout,
      });
    }
  }
}, 30_000);
