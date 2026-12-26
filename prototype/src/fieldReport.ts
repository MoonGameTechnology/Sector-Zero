import type { GameState } from '../../packages/shared-core/src/index';
import { t } from '../../localization/runtime';

import { spineDossierHtml } from './swarmDossier';
import { worldName } from './planetName';
import { eventLogHtml } from './eventLogView';

export function fieldReport(log: GameState['expedition'], final = false, state?: GameState) {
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
  const capture =
    state &&
    log.lostAt !== undefined &&
    log.lostWorld &&
    Object.hasOwn(state.planets, log.lostWorld)
      ? eventLogHtml([
          {
            time: log.lostAt,
            msg: t('log.capture', {
              who: t('data.the-swarm'),
              at: worldName(state, log.lostWorld),
            }),
          },
        ])
      : '';
  const loss =
    log.lostAt === undefined
      ? ''
      : `<p>${t('kit.loss', { m: Math.floor(log.lostAt / 60000) })}</p>` +
        (capture ? `<details><summary>${t('win.log.title')}</summary>${capture}</details>` : '');
  return `<section class="sz-drills"><b>${t('kit.drills')}</b>${rows}${final || count || log.orders || log.scans || log.intercept ? '<p>' + stats + '</p>' : ''}${spines}${loss}</section>`;
}
