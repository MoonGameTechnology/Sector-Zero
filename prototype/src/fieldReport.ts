import { operationStatus, type GameState } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';
import { linkedAlly } from '../../decisions/chapterChain';

import { spineDossierHtml } from './swarmDossier';
import { worldName } from './planetName';
import type { LogEntry } from './eventLogView';
import { esc } from './format';
import { data } from './gameData';
import { HOUR } from './time';

export function fieldReport(report: GameState['expedition'], final = false, state?: GameState) {
  const log = report ?? state?.expedition;
  if (!log) return '';
  const count = Math.floor(log.tenderHp ?? 0);
  const completed = {
    recon: 'kit.recon',
    escort: 'kit.escort',
    intercept: 'kit.intercept',
  } as const;
  const rows = (Object.keys(completed) as (keyof typeof completed)[])
    .map((k) => `<p class="${log[k] ? 'done' : ''}">${log[k] ? '✓' : '○'} ${t(completed[k])}</p>`)
    .join('');
  const stats = t('kit.stats', {
    r: log.scans ?? 0,
    h: count,
    n: log.orders ?? 0,
    i: log.intercept ?? 0,
  });
  const comparison =
    log.heavyPercent !== undefined && log.escortedPercent !== undefined
      ? `<p>${t('kit.mix', { a: log.heavyPercent, b: log.escortedPercent })}</p>`
      : '';
  const spines =
    log.spinesWave === undefined
      ? ''
      : `<p>${t('kit.spines', { w: log.spinesWave, n: log.heavy ?? 0 })}</p>` +
        `<details><summary>${t('swarm.intel.title')}</summary>${spineDossierHtml()}${comparison}</details>`;
  return `<section class="sz-drills"><b>${t('kit.drills')}</b>${rows}${final || count || log.orders || log.scans || log.intercept ? '<p>' + stats + '</p>' : ''}${spines}</section>`;
}

/** Прошедшее игровое время от начала экспедиции, без перехода через сутки. */
function elapsed(state: GameState, at: number): string {
  const ms = at - (state.startedAt ?? 0);
  return t('kit.loss.time', { h: Math.floor(ms / HOUR), m: Math.floor((ms % HOUR) / 60_000) });
}

interface Defeat {
  at: number;
  outcome: string;
  detail: string;
  tip: string;
  world?: string;
}

/** Причину выбирает судья матча. Журнал и задания только уточняют её. */
function defeat(state: GameState): Defeat | null {
  const { match, pve, expedition: log, extraction, operation } = state;
  if (!pve || match.status !== 'ended' || match.winner !== pve.npcPlayerId) return null;
  switch (match.reason) {
    case 'pve-failed': {
      // Этим же вердиктом кончается добровольный выход, пока миры ещё у игрока.
      if (log?.lostAt === undefined) return null;
      const world = log.lostWorld && Object.hasOwn(state.planets, log.lostWorld)
        ? log.lostWorld : undefined;
      return {
        at: log.lostAt,
        world,
        outcome: world ? `${t('kit.loss')} · ${worldName(state, world)}` : t('kit.loss'),
        detail: t('kit.loss.defense', {
          wave: pve.waveNumber, total: pve.totalWaves, wins: log.intercept ?? 0,
        }),
        tip: log.intercept ? t('kit.loss.garrison') : t('kit.loss.orbit'),
      };
    }
    case 'pve-carrier-lost': {
      if (extraction?.lostAt === undefined) return null;
      const linked = linkedAlly(state, 'p1') !== null;
      const extracted = extraction.extractedAt;
      const facts = [];
      if (extracted !== undefined && extracted >= (state.startedAt ?? 0) && extracted <= extraction.lostAt)
        facts.push(t('kit.loss.extracted', { time: elapsed(state, extracted) }));
      facts.push(linked ? t('kit.loss.linked') : t('kit.loss.unlinked'));
      return {
        at: extraction.lostAt,
        outcome: t('kit.loss.carrier'),
        detail: facts.join(' '),
        tip: linked ? t('kit.loss.guard') : t('kit.loss.contact'),
      };
    }
    case 'pve-evac-lost': {
      if (operation?.lostAt === undefined) return null;
      // Тот же расчёт, что у судьи, включая ждущие в доках транспорты.
      const status = operationStatus(state, data);
      if (!status?.lost) return null;
      return {
        at: operation.lostAt,
        outcome: t('kit.loss.evac'),
        detail: t('kit.loss.transports', {
          delivered: status.delivered, need: status.need, possible: status.possible,
        }),
        tip: t('kit.loss.route'),
      };
    }
    default:
      return null;
  }
}

/** Только доступные игроку записи текущего матча. Не привязываем чужой бой к
 *  гибели носителя и не выдаём соседние по времени события за причину. */
export function defeatReportHtml(state: GameState, journal: readonly LogEntry[] = []): string {
  const loss = defeat(state);
  const start = state.startedAt ?? 0;
  if (!loss || loss.at < start || loss.at > (state.match.endedAt ?? state.time)) return '';
  const events = journal
    .filter((e) => e.time >= start && e.time <= loss.at && e.at && (!loss.world || e.at === loss.world))
    .slice(-3)
    .map((e) => `<p><time>${esc(elapsed(state, e.time))}</time> · ${esc(e.msg)}</p>`)
    .join('');
  return (
    `<section class="sz-drills es-debrief"><h3 class="es-kick">${t('kit.loss.title')}</h3>` +
    `<p><b><time>${esc(elapsed(state, loss.at))}</time> · ${esc(loss.outcome)}</b></p>` +
    `<p>${esc(loss.detail)}</p>` +
    (events ? `<details><summary>${t('kit.loss.events')}</summary>${events}</details>` : '') +
    `<p><b>${t('kit.loss.next')}</b> · ${esc(loss.tip)}</p></section>`
  );
}
