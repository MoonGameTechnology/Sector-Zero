import type { Fleet, GameData, GameState } from '../../packages/shared-core/src/index';
import { bestFleetStat } from '../../packages/shared-core/src/util/loadout';
import { t } from '../../localization/runtime';
import { esc, gameStamp } from './format';
import { liveTimerHtml } from './liveTimers';

export function fleetRadarRowHtml(f: Fleet, state: GameState, me: string, data: GameData): string {
  if (f.owner !== me || bestFleetStat(f.units, 'radarPulseRange', data) <= 0) return '';
  const readyAt = f.radarPulseReadyAt ?? 0;
  const cooling = readyAt > state.time;
  const button = `<button class="chip" data-act="radarpulse" data-arg="${esc(f.id)}"${cooling || f.battleId ? ' disabled' : ''}>${t('module-cycle.pulse')}${cooling ? ' · ' + liveTimerHtml(readyAt, 'hms') : ''}</button>`;
  const scan = f.radarPulse;
  if (!scan) return `<div class="row">${button}</div>`;
  const contacts = scan.contacts.map((p) =>
    `${t(p.kind === 'missile' ? 'module-cycle.rocket' : 'module-cycle.flight')} (${p.x}, ${p.y})`);
  return `<div class="row">${button}</div><details><summary>${t('module-cycle.last', { n: contacts.length })} · ${esc(gameStamp(scan.at))}</summary>${contacts.join('<br>')}</details>`;
}
