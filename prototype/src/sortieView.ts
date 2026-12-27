import type { Trial } from '../../decisions/sortie';
import type { GameState } from '../../packages/shared-core/src/index';
import { SORTIE_STOCK, SORTIE_WAVE, type Sortie } from '../../packages/shared-core/src/util/sortie';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { worldName } from './planetName';

const labels = {
  standard: 'sortie.standard',
  scarcity: 'sortie.scarcity',
  cadets: 'sortie.cadets',
  survey: 'sortie.survey',
  rescue: 'sortie.rescue',
  intercept: 'sortie.intercept',
} as const;
const details = {
  standard: 'sortie.standard.more',
  scarcity: 'sortie.scarcity.more',
  cadets: 'sortie.cadets.more',
  survey: 'sortie.survey.more',
  rescue: 'sortie.rescue.more',
  intercept: 'sortie.intercept.more',
} as const;
export const trialName = (rule: Trial) => t(labels[rule]);
export const trialDetails = (rule: Trial) => t(details[rule]);
const title = (job: Sortie) => t(labels[job.kind]);
const stock = () => t('sortie.stock', SORTIE_STOCK);
function status(job: Sortie) {
  return job.status === 'paid'
    ? t('sortie.paid', { stock: stock() })
    : job.status === 'failed'
      ? t('hud.missions.failed')
      : t('sortie.unfinished');
}

export function sortieGoal(s: GameState): string | undefined {
  const job = s.sortie;
  if (job?.status === 'open') return job.target;
  if (job?.status !== 'returning') return undefined;
  return Object.values(s.planets).find(
    (p) => p.owner === 'p1' && p.buildings.some((b) => b.type === 'shipyard' && b.hp > 0),
  )?.id;
}

export function sortieHtml(s: GameState, fleet: (id: string) => string): string {
  const job = s.sortie;
  if (!job) return '';
  const done = job.status === 'paid' || job.status === 'failed';
  const goal = sortieGoal(s);
  const wave = SORTIE_WAVE[job.kind];
  const description = done
    ? status(job)
    : job.status === 'returning'
      ? t('sortie.return', { fleet: fleet(job.carrier ?? ''), wave })
      : t(details[job.kind], { wave });
  const button =
    !done && goal && s.planets[goal]
      ? '<button type="button" class="mp-row" data-chain-go="' +
        esc(goal) +
        '"><span class="mp-name">' +
        esc(worldName(s, goal)) +
        '</span><span class="mp-go">' +
        esc(t('hud.missions.show')) +
        '</span></button>'
      : '';
  return (
    '<section class="mp-signal ' +
    job.status +
    '"><b>' +
    esc(title(job)) +
    '</b><small>' +
    esc(job.rule === 'standard' ? t('sortie.optional') : trialName(job.rule)) +
    '</small><p>' +
    esc(description) +
    '</p>' +
    button +
    (done ? '' : '<em>' + esc(stock()) + '</em>') +
    '</section>'
  );
}

export function sortieSummary(s?: GameState): string {
  const job = s?.sortie;
  if (!job) return '';
  const won = s.match.winner === 'p1' || s.match.winners?.includes('p1');
  const trial =
    job.rule === 'standard' ? '' : '<b>' + (won ? '✓ ' : '') + esc(trialName(job.rule)) + '</b>';
  return (
    '<div class="es-signal">' +
    trial +
    '<p>' +
    esc(title(job)) +
    ' · ' +
    esc(status(job)) +
    '</p></div>'
  );
}

/** One calm notification per change. Leave the initial briefing and loading notes alone. */
export function createSortieNotice(note: (message: string) => void) {
  let last = '';
  return (s: GameState, attempt: number): void => {
    const job = s.sortie;
    if (
      !job ||
      !s.pve ||
      s.match.status === 'ended' ||
      (!s.pve.waveNumber && job.status === 'open')
    )
      return;
    const key = [s.mapId, attempt, job.kind, job.status].join('/');
    if (key === last) return;
    last = key;
    note(
      title(job) +
        ' · ' +
        (job.status === 'paid' || job.status === 'failed' ? status(job) : t('sortie.notice')),
    );
  };
}
