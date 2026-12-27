import { describe, it, expect } from 'vitest';
import { createSoloSim } from './soloSim';
import { data } from './gameData';
import { netIncome } from './economy';
import { pveState, pveModeId, pveChapter } from '../../packages/client/src/gameData';
import { runAiSeats } from '../../decisions/runAiSeats';
import {
  freshSectorZeroProgress,
  prepareSectorZeroRun,
  settleSectorZeroRun,
} from '../../decisions/sectorZeroProgress';
import { chapterBlueprint } from '../../decisions/moduleRarity';
import {
  setMatchMode,
  setMatchPveBoss,
  setMatchTravelSpeed,
  setMatchVeteranPower,
} from './protoKernel';
import { startFleetMerges } from '../../decisions/startFleets';
import { buildBuilding, mergeFleet, moveFleet, buildUnit, splitFleet } from '../../decisions/actions';
import { RUN_TRAVEL_SPEED } from '../../decisions/runTempo';
function sample(departure: number) {
  const diff = 'weak',
    steps = 6,
    chapter = 1,
    homePlayer = 'p1',
    ship = 'p1_1',
    target = 'dust_reach';
  setMatchMode(pveModeId(chapter));
  setMatchPveBoss(false);
  setMatchTravelSpeed(RUN_TRAVEL_SPEED);
  setMatchVeteranPower(true);
  const profile = { ...freshSectorZeroProgress(data, 'economy-probe'), nextAttempt: 2 };
  const state = prepareSectorZeroRun(pveState(data, chapter, diff), profile, data),
    sim = createSoloSim(state, homePlayer);
  const home = Object.values(state.planets).find(
    (p) => p.owner === homePlayer && p.buildings.some((b) => b.type === 'shipyard'),
  )!.id;
  const seats = runAiSeats(state, homePlayer, diff),
    auto = new Set<string>();
  let accepted = false,
    held = false,
    inf = 0;
  for (const f of Object.values(state.fleets))
    if (f.owner === homePlayer && f.id !== 'sector-zero:flagship' && f.id !== ship)
      sim.order(mergeFleet(homePlayer, f.id, 'sector-zero:flagship'));
  sim.order(buildBuilding(homePlayer, home, 'barracks'));
  for (let i = 0; i < 72 * steps; i++) {
    const curr = sim.state();
    if (curr.match.status === 'ended') break;
    if (i % steps === 0) {
      const b = curr.players.p1!.resources,
        flow = netIncome(curr, homePlayer);
      if (
        (b.credits ?? 0) > Math.max(30, -(flow.credits ?? 0) * 6) &&
        (b.food ?? 0) > Math.max(10, -(flow.food ?? 0) * 6)
      ) {
        if (!sim.order(buildUnit(homePlayer, home, 'heavy_infantry')).error) inf++;
      }
      if (departure > 0 && i === departure * steps)
        accepted = !sim.order(moveFleet(homePlayer, ship, target)).error;
    }
    sim.step(((i + 1) * 3600000) / steps, true, seats, auto);
    if (accepted && sim.state().planets[target]!.owner === homePlayer) held = true;
  }
  const end = sim.state(),
    src = { ...pveChapter(chapter), blueprint: chapterBlueprint(chapter) },
    g = settleSectorZeroRun(profile, 1, end, src, data);
  return {
    accepted,
    held,
    inf,
    result: end.match.reason,
    summary: g.lastRun,
    repeat: settleSectorZeroRun(g, 1, end, src, data) === g,
  };
}
describe('Chapter II via the player simulation, 10-minute decisions', () => {
  it('can split the loaded sortie from the combined starting fleet in the game', () => {
    setMatchMode(pveModeId(1));
    setMatchPveBoss(false);
    const start = prepareSectorZeroRun(
      pveState(data, 1, 'weak'),
      freshSectorZeroProgress(data, 'economy-probe'),
      data,
    );
    const sim = createSoloSim(start, 'p1');
    // Match the first tick and automatic merges in startPvEMatch.
    sim.step(1, false, new Map(), new Set());
    for (const { from, into } of startFleetMerges(sim.state(), 'p1'))
      expect(sim.order(mergeFleet('p1', from, into)).error).toBeUndefined();
    const flagship = 'sector-zero:flagship';
    const wing = start.fleets.p1_1!;
    const split = sim.order(splitFleet('p1', flagship, wing.units, wing.landing));
    expect(split.error).toBeUndefined();
    const event = split.events.find((e) => e.type === 'fleet.split');
    const { to } = event!.payload as { to: string };
    expect(sim.state().fleets[to]!.landing).toMatchObject([{ unit: 'militia', count: 1 }]);
    expect(sim.order(moveFleet('p1', to, 'dust_reach')).error).toBeUndefined();
    expect(sim.state().fleets[flagship]!.units).toContainEqual(
      expect.objectContaining({ unit: 'cruiser', count: 2 }),
    );
  });

  it('defending without a sortie still loses the last world', () => {
    const run = sample(0);
    expect(run.accepted || run.held).toBe(false);
    expect(run.inf).toBeGreaterThan(0);
    expect(run.result).toBe('pve-failed');
    expect(run.summary?.report?.lostWorld).toBe('landing');
  });

  it.each([
    [8, 'pve-cleared'],
    [16, 'pve-cleared'],
    [20, 'pve-cleared'],
    [24, 'pve-failed'],
  ] as const)('departure at hour %i', (departure, reason) => {
    const run = sample(departure);
    expect(run.accepted && run.held).toBe(true);
    expect(run.inf).toBeGreaterThan(0);
    expect(run.result).toBe(reason);
    expect(run.summary?.report?.escort).toBe(1);
    expect(run.repeat).toBe(true);
    if (reason === 'pve-failed') {
      expect(run.summary?.report?.lostAt).toBeGreaterThan(0);
      expect(run.summary?.report?.lostWorld).toBeTruthy();
    }
  });
});
