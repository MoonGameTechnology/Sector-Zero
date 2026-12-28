import { afterEach, describe, expect, it } from 'vitest';
import {
  assaultFleet,
  buildBuilding,
  buildUnit,
  extractionStart,
  loadArmy,
  mergeFleet,
  moveFleet,
  orbitFleet,
} from '../../decisions/actions';
import { chapterBlueprint } from '../../decisions/moduleRarity';
import { runAiSeats } from '../../decisions/runAiSeats';
import { parseSealedRunSave, serializeSealedRunSave } from '../../decisions/runSeal';
import { RUN_SAVE_VERSION } from '../../decisions/runSave';
import { RUN_TRAVEL_SPEED } from '../../decisions/runTempo';
import {
  freshSectorZeroProgress,
  prepareSectorZeroRun,
  settleSectorZeroRun,
} from '../../decisions/sectorZeroProgress';
import { drawSortie, installSortie } from '../../decisions/sortie';
import { startFleetMerges } from '../../decisions/startFleets';
import { pveChapter, pveModeId, pveState } from '../../packages/client/src/gameData';
import { operationStatus, type Action, type GameState } from '../../packages/shared-core/src/index';
import { data } from './gameData';
import {
  setMatchMode,
  setMatchPveBoss,
  setMatchTravelSpeed,
  setMatchVeteranPower,
} from './protoKernel';
import { createSoloSim } from './soloSim';

const hour = 3600000;
const me = 'p1';
const routes = {
  4: ['rendezvous', 'archive', 'staging'],
  5: ['focus_west', 'focus_center', 'focus_east'],
  // Escort the convoy first, then return to break the counterattack at the docks.
  6: [
    'west_foundry',
    'north_foundry',
    'complex',
    'quarantine_docks',
    'forward_base',
    'quarantine_docks',
  ],
};
type Chapter = keyof typeof routes;

afterEach(() => {
  setMatchMode(undefined);
  setMatchTravelSpeed(1);
  setMatchVeteranPower(false);
  setMatchPveBoss(false);
});

// No granted troops, edited owners, teleports or forced results. The only input
// after launch is orders. Re-read the flagship after a merge with a convoy.
function commander(chapter: Chapter, home: string, departure: number) {
  let leg = 0;
  return (s: GameState, turn: number, send: (action: Action) => void) => {
    const fleet = Object.values(s.fleets).find(
      (f) => f.owner === me && f.units.some((u) => u.unit === 'hero' && u.count > 0),
    );
    if (!fleet) return;
    const id = fleet.id;
    if (!turn) {
      send(buildBuilding(me, home, 'barracks'));
      if (chapter !== 4) send(loadArmy(me, id, 'militia', 2));
      send(loadArmy(me, id, 'heavy_infantry', 4));
    }
    const base = s.planets[home]!;
    if (base.owner === me) {
      // The yard and barracks only accept orders when free and funded.
      if (turn % 18 === 0) send(buildUnit(me, home, 'cruiser'));
      if (turn >= 24 && turn % 12 === 0) send(buildUnit(me, home, 'heavy_infantry'));
    }
    if (!turn) return;
    if (turn < departure * 6) {
      for (const other of Object.values(s.fleets))
        if (other.owner === me && other.id !== id && other.location === home && !other.movement)
          send(mergeFleet(me, other.id, id));
      if (turn === (departure - 1) * 6) {
        const recruits = base.garrison
          .filter((u) => u.unit === 'heavy_infantry')
          .reduce((n, u) => n + u.count, 0);
        if (recruits) send(loadArmy(me, id, 'heavy_infantry', recruits));
      }
      return;
    }
    const target = routes[chapter][leg];
    if (
      !target ||
      fleet.loading?.length ||
      fleet.movement ||
      fleet.battleId ||
      fleet.assaultLanding
    )
      return;
    if (fleet.location !== target) {
      send(moveFleet(me, id, target));
      return;
    }
    const planet = s.planets[target]!;
    if (
      target === 'rendezvous' ||
      (target === 'quarantine_docks' && fleet.units.some((u) => u.unit === 'evac_transport'))
    ) {
      leg++;
    } else if (planet.owner !== me) {
      if (fleet.orbit !== 'near') send(orbitFleet(me, id));
      send(assaultFleet(me, id));
    } else if (target === 'archive' && !s.extraction?.carrier) {
      if (!s.extraction?.fleetId) send(extractionStart(me, id));
    } else {
      leg++;
      if (chapter === 4 || target === home) return;
      for (const unit of ['heavy_infantry', 'militia']) {
        const count = planet.garrison
          .filter((u) => u.unit === unit)
          .reduce((n, u) => n + u.count, 0);
        if (count) send(loadArmy(me, id, unit, count));
      }
    }
  };
}

function play(chapter: Chapter, restartHour: number, departure = 0, idle = false) {
  const mission = chapter - 1;
  const mode = pveModeId(mission)!;
  setMatchMode(mode);
  setMatchTravelSpeed(RUN_TRAVEL_SPEED);
  setMatchVeteranPower(true);
  setMatchPveBoss(false);
  const profile = freshSectorZeroProgress(data, 'economy-probe');
  const attempt = profile.nextAttempt++;
  const start = prepareSectorZeroRun(pveState(data, mission, 'weak'), profile, data);
  installSortie(start, drawSortie(start, profile.seed, attempt, 'standard'));
  const auto = new Set<string>();
  let ai = runAiSeats(start, me, 'weak');
  let sim = createSoloSim(start, me);
  sim.step(1, false, ai, auto);
  for (const { from, into } of startFleetMerges(sim.state(), me))
    expect(sim.order(mergeFleet(me, from, into)).error).toBeUndefined();
  const home = start.fleets['sector-zero:flagship']!.location!;
  const decide = commander(chapter, home, departure);
  let resumed = false;
  for (let turn = 0; turn < 96 * 6 && sim.state().match.status !== 'ended'; turn += idle ? 6 : 1) {
    if (turn === restartHour * 6) {
      const current = sim.state();
      if (!idle) {
        if (chapter === 4) expect(current.extraction?.doneMs).toBeGreaterThan(0);
        if (chapter === 5) expect(operationStatus(current, data)?.held).not.toContain('focus_west');
        if (chapter === 6)
          expect(
            Object.values(current.fleets).some(
              (f) =>
                f.owner === me && f.movement && f.units.some((u) => u.unit === 'evac_transport'),
            ),
          ).toBe(true);
      }
      const raw = serializeSealedRunSave(
        {
          v: RUN_SAVE_VERSION,
          mode,
          difficulty: 'weak',
          state: current,
          sectorZeroMission: mission,
          sectorZeroAttempt: attempt,
        },
        profile.seed,
      );
      const save = parseSealedRunSave(raw, profile.seed)!;
      expect(save.sectorZeroAttempt).toBe(attempt);
      const world = save.state as GameState;
      sim = createSoloSim(world, me);
      ai = runAiSeats(world, me, 'weak');
      resumed = true;
    }
    if (!idle) decide(sim.state(), turn, (a) => sim.order(a));
    sim.step(((turn + (idle ? 6 : 1)) * hour) / 6, true, ai, auto);
  }
  expect(resumed).toBe(true);
  const end = sim.state();
  const source = { ...pveChapter(mission), blueprint: chapterBlueprint(mission) };
  const result = settleSectorZeroRun(profile, attempt, end, source, data);
  expect(result.settledThrough).toBe(attempt);
  expect(settleSectorZeroRun(result, attempt, end, source, data)).toBe(result);
  expect(result.chaptersWon.includes(source.id)).toBe(end.match.winner === me);
  return end;
}

describe('Late campaign from a new profile, ordinary difficulty, active AI and a cold restart', () => {
  it('IV · resumes extraction, escorts the archive home', () => {
    const end = play(4, 17);
    expect(end.match.reason).toBe('pve-extracted');
    expect(end.extraction?.deliveredAt).toBeDefined();
  }, 45000);
  it('V · reloads mid-operation and takes all three production sites', () => {
    const end = play(5, 24);
    expect(end.match.reason).toBe('pve-operation');
    expect(operationStatus(end, data)?.held).toEqual([]);
  }, 45000);
  it('VI · escorts all four transports and breaks the counterattack', () => {
    const end = play(6, 39, 11);
    expect(end.match.reason).toBe('pve-operation');
    expect(operationStatus(end, data)).toMatchObject({
      held: [],
      delivered: 4,
      forces: 3,
      done: true,
    });
  }, 45000);
  it('VI · an earlier convoy loses too many transports', () => {
    const end = play(6, 39, 10);
    expect(end.match.reason).toBe('pve-evac-lost');
    expect(operationStatus(end, data)?.possible).toBeLessThan(3);
  }, 45000);
  it.each([4, 5, 6] as const)(
    '%i · idling through a restart loses the last world',
    (chapter) => {
      expect(play(chapter, 42, 0, true).match.reason).toBe('pve-failed');
    },
    45000,
  );
});
