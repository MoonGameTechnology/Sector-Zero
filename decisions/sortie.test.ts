import { describe, expect, it } from 'vitest';
import { pveChapter, pveModeId, pveState } from '../packages/client/src/gameData';
import { data } from '../prototype/src/gameData';
import {
  advance,
  order,
  setMatchMode,
  setMatchPveBoss,
  setMatchTravelSpeed,
} from '../prototype/src/protoKernel';
import {
  createSortieNotice,
  sortieGoal,
  sortieHtml,
  sortieSummary,
} from '../prototype/src/sortieView';
import {
  sortieArrival,
  sortieCombat,
  sortieWave,
  SORTIE_STOCK,
} from '../packages/shared-core/src/util/sortie';
import { mergeFleet, moveFleet } from './actions';
import { describeRun, parsePortableRun, serializePortableRun } from './portableRun';
import { RUN_TRAVEL_SPEED } from './runTempo';
import {
  freshSectorZeroProgress,
  parseSectorZeroProgress,
  prepareSectorZeroRun,
  settleSectorZeroRun,
} from './sectorZeroProgress';
import { drawSortie, installSortie, parseSortie } from './sortie';

const flag = 'sector-zero:flagship';
const profile = { ...freshSectorZeroProgress(data, 'signal'), nextAttempt: 2 };
function ready(n = 0) {
  setMatchMode(pveModeId(n));
  setMatchTravelSpeed(RUN_TRAVEL_SPEED);
  setMatchPveBoss(false);
  return prepareSectorZeroRun(pveState(data, n, 'weak'), profile, data);
}
function tick(s: ReturnType<typeof ready>, hours: number) {
  const result = advance(s, s.time + hours * 3600000);
  expect(result.error).toBeUndefined();
  return result.state;
}
function move(s: ReturnType<typeof ready>, destination: string) {
  const result = order(s, moveFleet('p1', flag, destination), s.time);
  expect(result.error).toBeUndefined();
  return tick(result.state, 5);
}
const rescue = { kind: 'rescue', target: 'drift', rule: 'standard', status: 'open' } as const;

describe('Optional signals in new campaign attempts', () => {
  it.each([0, 1, 2, 3, 4, 5])(
    'draws all three jobs deterministically for chapter index %i',
    (n) => {
      const s = ready(n);
      const jobs = [1, 2, 3].map((attempt) => drawSortie(s, profile.seed, attempt, 'standard'));
      expect(jobs.map((j) => j.kind).sort()).toEqual(['intercept', 'rescue', 'survey']);
      expect(drawSortie(s, profile.seed, 1, 'standard')).toEqual(jobs[0]);
      for (const j of jobs)
        if (j.kind !== 'intercept') {
          expect(s.planets[j.target!]).toBeDefined();
          expect(s.planets[j.target!]!.owner).toBeFalsy();
        }
      const rotation = Array.from({ length: 9 }, (_, i) =>
        drawSortie(s, profile.seed, i + 1, 'standard'),
      );
      for (const kind of ['rescue', 'survey']) {
        const sites = new Set(rotation.filter((j) => j.kind === kind).map((j) => j.target));
        expect(sites.size).toBe(3);
        if (n === 1) expect(sites.has('hollow')).toBe(false); // ambush at cold_shoal
      }
      expect(s.sortie).toBeUndefined();
    },
  );

  it('survivors ride the same fleet across a full save and pay only on returning to a friendly yard', () => {
    const s = ready();
    installSortie(s, rescue);
    expect(sortieGoal(s)).toBe('drift');
    const pickup = move(tick(s, 1 / 3600), 'drift');
    expect(pickup.sortie).toMatchObject({ status: 'returning', carrier: flag });
    expect(sortieGoal(pickup)).toBe('home_a');
    const copy = JSON.parse(JSON.stringify(pickup)) as typeof pickup;
    sortieArrival(copy, 'p1_1', 'home_a');
    expect(copy.sortie?.status).toBe('returning');
    const baseline = structuredClone(copy);
    delete baseline.sortie;
    const returned = move(copy, 'home_a');
    const bag = returned.players.p1!.resources;
    const ordinary = move(baseline, 'home_a').players.p1!.resources;
    expect(returned.sortie?.status).toBe('paid');
    sortieArrival(returned, flag, 'home_a');
    sortieWave(returned, 6);
    for (const [id, n] of Object.entries(SORTIE_STOCK))
      expect(bag[id]).toBeCloseTo(ordinary[id]! + n);
    expect(sortieGoal(returned)).toBeUndefined();
  });

  it('transfers survivors during a merge, losing the new carrier ends the task', () => {
    const s = ready();
    const pickup = tick(s, 1 / 3600);
    installSortie(pickup, rescue);
    const wing = pickup.fleets.p1_1!;
    wing.location = 'drift';
    pickup.fleets[flag]!.location = 'drift';
    sortieArrival(pickup, wing.id, 'drift');
    expect(pickup.sortie?.carrier).toBe(wing.id);
    const joined = order(pickup, mergeFleet('p1', wing.id, flag), pickup.time);
    expect(joined.error).toBeUndefined();
    expect(joined.state.sortie?.carrier).toBe(flag);
    delete joined.state.fleets[flag];
    expect(tick(joined.state, 1).sortie?.status).toBe('failed');
  });

  it('judges survey presence on the wave and never rewards a missed or lost signal', () => {
    const s = ready();
    installSortie(s, { ...rescue, kind: 'survey' });
    const empty = structuredClone(s);
    const parked = move(tick(s, 1 / 3600), 'drift');
    expect(parked.sortie?.status).toBe('open');
    expect(tick(parked, 21).sortie?.status).toBe('paid');
    const missed = tick(empty, 26);
    expect(missed.sortie?.status).toBe('failed');
    missed.fleets[flag]!.location = 'drift';
    sortieWave(missed, 4);
    expect(missed.sortie?.status).toBe('failed');
  });

  it('stops accepting trips and victories at their respective deadlines', () => {
    for (const [kind, wave] of [
      ['rescue', 6],
      ['intercept', 8],
    ] as const) {
      const s = ready();
      installSortie(s, { ...rescue, kind });
      sortieWave(s, wave - 1);
      expect(s.sortie?.status).toBe('open');
      sortieWave(s, wave);
      sortieArrival(s, flag, 'drift');
      sortieCombat(s);
      expect(s.sortie?.status).toBe('failed');
    }
  });

  it('announces a new phase once, escapes fleet labels and drops the map link after delivery', () => {
    const s = tick(ready(), 7);
    expect(sortieHtml(s, String)).toBe('');
    installSortie(s, rescue);
    const messages: string[] = [];
    const note = createSortieNotice((text) => messages.push(text));
    note(s, 1);
    note(s, 1);
    expect(messages).toHaveLength(1);
    sortieArrival(s, flag, 'drift');
    note(s, 1);
    expect(messages).toHaveLength(2);
    expect(sortieHtml(s, () => '<i>')).toContain('&lt;i&gt;');
    sortieArrival(s, flag, 'home_a');
    expect(sortieHtml(s, String)).not.toContain('data-chain-go');
    expect(sortieSummary(s)).toContain('+20');
  });
});

describe('Replay trials', () => {
  it('applies each restriction once and does not change hostile worlds', () => {
    const s = ready(),
      plain = structuredClone(s);
    installSortie(s, { ...rescue, rule: 'scarcity' });
    installSortie(s, { ...rescue, rule: 'scarcity' });
    for (const id of ['metal', 'microelectronics'])
      expect(s.players.p1!.resources[id]).toBe(Math.floor(plain.players.p1!.resources[id]! / 2));
    expect(s.planets).toEqual(plain.planets);
    const cadets = ready();
    installSortie(cadets, { ...rescue, rule: 'cadets' });
    for (const p of Object.values(plain.planets)) {
      expect(cadets.planets[p.id]!.garrison).toEqual(
        p.owner === 'p1'
          ? p.garrison.map((u) => ({ ...u, count: Math.ceil(u.count / 2) }))
          : p.garrison,
      );
    }
    expect(cadets.planets.home_a!.garrison).not.toEqual(plain.planets.home_a!.garrison);
    expect(cadets.players).toEqual(plain.players);
  });

  it('records only a repeat victory and restores the check mark from the profile', () => {
    const s = tick(ready(), 1);
    installSortie(s, { ...rescue, rule: 'cadets' });
    s.match.status = 'ended';
    const old = { ...profile, chaptersWon: ['pve-1'] };
    const chapter = pveChapter(0);
    expect(settleSectorZeroRun(old, 1, s, chapter, data).trialsWon).toBeUndefined();
    s.match.winner = 'p1';
    expect(settleSectorZeroRun(profile, 1, s, chapter, data).trialsWon).toBeUndefined();
    const won = settleSectorZeroRun(old, 1, s, chapter, data);
    expect(parseSectorZeroProgress(JSON.stringify(won), data).trialsWon).toEqual(['pve-1/cadets']);
    expect(settleSectorZeroRun(won, 1, s, chapter, data)).toBe(won);
  });

  it('compact fallback preserves conditions without copying fleet IDs or duplicating resources', () => {
    const s = ready();
    const mode = pveModeId(0);
    if (!mode) throw new Error('Missing first campaign mode');
    const compact = () =>
      parsePortableRun(
        serializePortableRun(
          describeRun(s, 'p1', () => false, { mode, difficulty: 'weak', attempt: 1 }),
        ),
      )!;
    expect(compact().sortie).toBeUndefined();
    installSortie(s, { ...rescue, rule: 'scarcity' });
    sortieArrival(s, flag, 'drift');
    const saved = compact().sortie!;
    expect(saved).not.toHaveProperty('carrier');
    const fresh = ready();
    installSortie(fresh, saved);
    expect(fresh.sortie).toMatchObject({ rule: 'scarcity', status: 'open', target: 'drift' });
    sortieArrival(s, flag, 'home_a');
    const paid = ready();
    installSortie(paid, compact().sortie!);
    expect(paid.sortie?.status).toBe('paid');
    expect(paid.players.p1!.resources).toEqual(fresh.players.p1!.resources);
    expect(parseSortie({ ...rescue, rule: 'other' })).toBeUndefined();
    expect(parseSortie({ ...rescue, kind: 'survey', status: 'returning' })).toBeUndefined();
  });
});
