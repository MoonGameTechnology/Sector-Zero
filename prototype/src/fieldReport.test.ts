import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { abandonRun } from '../../decisions/actions';
import { freshSectorZeroProgress, settleSectorZeroRun } from '../../decisions/sectorZeroProgress';
import { setLocale, t } from '../../localization/runtime';
import { pveChapter, pveModeId, pveState } from '../../packages/client/src/gameData';
import { endScreenHtml } from './endScreen';
import { defeatReportHtml } from './fieldReport';
import { data } from './gameData';
import { initMatchEnd } from './matchEnd';
import { matchJournal } from './matchJournal';
import { worldName } from './planetName';
import { advance, order, setMatchMode } from './protoKernel';
import { HOUR } from './time';

beforeAll(() => setLocale('ru'));
afterEach(() => {
  matchJournal.reset();
  setMatchMode(undefined);
});

function start(chapter: number) {
  setMatchMode(pveModeId(chapter));
  return advance(pveState(data, chapter), 1).state;
}

function worldLost() {
  const s = start(1);
  s.startedAt = 10 * HOUR;
  s.time = s.startedAt + 53 * HOUR + 17 * 60_000;
  s.pve!.waveNumber = 6;
  s.expedition = { lostAt: s.time, lostWorld: 'landing', intercept: 2 };
  s.match = { ...s.match, status: 'ended', winner: 'swarm', reason: 'pve-failed', endedAt: s.time };
  return s;
}

describe('разбор поражения', () => {
  it('снимок журнала при расчёте → итоги. Только три последних события у потерянного мира', () => {
    const s = worldLost();
    const at = 'landing';
    for (const [i, msg] of ['oldest', 'first', '<second>', 'third'].entries())
      matchJournal.record({ at, time: s.time - (3 - i) * HOUR, msg });
    matchJournal.record({ time: s.time, msg: 'unrelated notice' });
    matchJournal.record({ at: 'elsewhere', time: s.time, msg: 'unrelated world' });
    matchJournal.record({ at, time: s.time + 1, msg: 'future' });
    const profile = { ...freshSectorZeroProgress(data, 'debrief'), nextAttempt: 2 };
    const summary = settleSectorZeroRun(profile, 1, s, pveChapter(1), data).lastRun!;
    const watch = initMatchEnd({
      state: () => s, me: () => 'p1', nick: () => '', endShown: () => false,
      readMarker: () => null, writeMarker: () => {}, saveMeta: () => {},
      loadMeta: () => { throw new Error('unexpected career award'); },
      runAward: () => summary.total, runSummary: () => summary,
    });
    const end = watch.check()!;
    matchJournal.reset();
    matchJournal.record({ at, time: s.time, msg: 'different run' });
    const view = { net: false, worldsFallback: 0, fmtStamp: () => '' };
    const html = endScreenHtml(s, 'p1', end, view);
    expect(html).toContain(t('kit.loss.title'));
    expect(html).toContain(worldName(s, at));
    expect(html).toContain('53 ч 17 мин');
    expect(html).toContain('51 ч 17 мин');
    expect(html).not.toContain('3197');
    expect(html).toContain(t('kit.loss.defense', { wave: 6, total: s.pve!.totalWaves, wins: 2 }));
    expect(html).toContain(t('kit.loss.garrison'));
    expect(html).toContain('first');
    expect(html).toContain('&lt;second&gt;');
    expect(html.indexOf('first')).toBeLessThan(html.indexOf('&lt;second&gt;'));
    expect(html).toContain('third');
    expect(html).not.toMatch(/oldest|<second>|unrelated|future|different run/);
    expect(endScreenHtml(s, 'p1', end, { ...view, net: true })).not.toContain('es-debrief');
    expect(watch.check()).toBeNull();
    expect(summary).not.toHaveProperty('runEvents');
  });

  it('без записей не сочиняет захват, советует перехват при отсутствии побед на орбите', () => {
    const s = worldLost();
    s.expedition = { lostAt: s.time };
    const html = defeatReportHtml(s);
    expect(html).toContain(t('kit.loss.orbit'));
    expect(html).not.toContain('details');
    expect(html).not.toContain('захват ·');
    expect(html).not.toContain(worldName(s, 'landing'));
  });

  it('досрочный выход с живого мира не выдаёт за захват', () => {
    const s = start(1);
    const out = order(s, abandonRun('p1'), s.time);
    expect(out.state.match.reason).toBe('pve-failed');
    expect(defeatReportHtml(out.state)).toBe('');
  });

  it.each([true, false])('IV · утрата носителя, связь с союзником %s', (linked) => {
    const s = start(3);
    s.extraction = { ...s.extraction!, owner: 'p1', carrier: 'lost', extractedAt: s.time };
    if (linked) s.missionFacts = { ...s.missionFacts, contacted: { p1: ['rendezvous'] } };
    const end = advance(s, s.time + HOUR).state;
    expect(end.match.reason).toBe('pve-carrier-lost');
    const html = defeatReportHtml(end);
    expect(html).toContain(t('kit.loss.carrier'));
    expect(html).toContain(t('kit.loss.extracted', { time: '0 ч 0 мин' }));
    expect(html).toContain(linked ? t('kit.loss.guard') : t('kit.loss.contact'));
    expect(html).not.toContain(t('kit.loss'));
  });

  it('VI · порог эвакуации учитывает и доставленные, и ждущие транспорты', () => {
    const s = start(5);
    const waiting = s.planets.quarantine_docks!.awaitingFleets!.find((f) => f.id === 'p1_evac')!;
    waiting.units = [{ unit: 'evac_transport', count: 1 }];
    s.missionFacts = { ...s.missionFacts, evacuated: { p1: 1 } };
    const end = advance(s, s.time + HOUR).state;
    expect(end.match.reason).toBe('pve-evac-lost');
    const html = defeatReportHtml(end);
    expect(html).toContain(t('kit.loss.transports', { delivered: 1, need: 3, possible: 2 }));
    expect(html).toContain(t('kit.loss.route'));
    expect(html).not.toContain(t('kit.loss.carrier'));
  });

  it('не использует устаревшие факты при победе или пока матч ещё идёт', () => {
    const s = worldLost();
    s.match.status = 'ongoing';
    expect(defeatReportHtml(s)).toBe('');
    s.match = { ...s.match, status: 'ended', reason: 'pve-cleared', winner: 'p1' };
    expect(defeatReportHtml(s)).toBe('');
  });
});
