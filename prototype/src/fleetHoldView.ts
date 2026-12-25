import type { Fleet, GameData, GameState } from '../../packages/shared-core/src/index';
import { fleetHolds, type FleetHold } from '../../decisions/fleetHolds';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { livePctHtml } from './liveTimers';
import { cargoColors, fleetCargo, type FleetCargo } from './fleetCargo';

const number = (n: number): string => String(Math.round(n * 10) / 10);

/** Percentages in these windows change live, without rebuilding the orders under the pointer. */
export function liftNotes(meters: readonly FleetHold[]): string {
  return meters
    .map((m) => {
      if (!m.reserved && !m.unloading) return '';
      const name = m.kind === 'hangar' ? t('cargo.meter.hangar') : t('cargo.meter.troops');
      const loading = m.reserved
        ? t('cargo.meter.loading', { n: number(m.reserved), p: livePctHtml(m.loadingWindows) })
        : '';
      const unloading = m.unloading
        ? t('cargo.meter.unloading', { n: number(m.unloading), p: livePctHtml(m.unloadingWindows) })
        : '';
      return `<div class="holdmeter-note">${esc(name)} · ${[loading, unloading].filter(Boolean).join(' · ')}</div>`;
    })
    .join('');
}

export function cargoTable(c: FleetCargo): string {
  const { capacity, used, reserved, aloft, free, over } = c;
  const labels = {
    missiles: t('cargo.table.missiles'),
    aircraft: t('cargo.table.aircraft'),
    ground: t('cargo.table.ground'),
  };
  const percent = (n: number) => (capacity ? Math.round((n / capacity) * 100) + '%' : '—');
  const row = (label: string, count: number | null, places: number, ink?: string) =>
    `<tr><th scope="row"><i style="background:${ink ?? '#425a6b'}"></i>${esc(label)}</th>` +
    `<td>${count ?? '—'}</td><td>${number(places)}</td><td>${percent(places)}</td></tr>`;
  // If a carrier was lost, show the excess explicitly and keep every segment inside the bar.
  const span = Math.max(1, capacity, used + reserved + aloft);
  const sectors = c.rows
    .map(
      (r) => `<i style="background:${cargoColors[r.kind]};width:${(100 * r.places) / span}%"></i>`,
    )
    .join('');
  const pending = reserved + aloft;
  const status = over
    ? t('cargo.meter.over', { n: number(over) })
    : t('cargo.meter.free', { n: number(free) });
  return (
    `<div class="holdmeter${over ? ' over' : ''}"><div class="holdmeter-head">${esc(t('side.summary.cargo'))}<b>${number(used)} / ${number(capacity)}</b></div>` +
    `<div class="holdmeter-track" aria-hidden="true">${sectors}<i class="reserved" style="--hold-color:#a6bbc9;width:${(100 * pending) / span}%"></i></div>` +
    `<table class="fleet-cargo" aria-label="${esc(status)}"><thead><tr>` +
    [t('cargo.table.load'), t('cargo.table.units'), t('cargo.table.slots'), t('cargo.table.share')]
      .map((label) => `<th scope="col">${esc(label)}</th>`)
      .join('') +
    '</tr></thead><tbody>' +
    c.rows.map((r) => row(labels[r.kind], r.count, r.places, cargoColors[r.kind])).join('') +
    (aloft ? row(t('cargo.table.flying'), null, aloft, '#a6bbc9') : '') +
    (reserved ? row(t('cargo.table.reserved'), null, reserved, '#a6bbc9') : '') +
    row(t('cargo.table.free'), null, free) +
    '</tbody></table>' +
    (over ? `<div class="holdmeter-note">${esc(status)}</div>` : '') +
    '</div>'
  );
}

export function fleetHoldsHtml(s: GameState, f: Fleet, data: GameData, me: string): string {
  const c = fleetCargo(s, f, data, me);
  if (!c) return '';
  const notes = f.owner === me ? liftNotes(fleetHolds(f, data, c.aloft)) : '';
  return `<div class="holdmeters">${cargoTable(c)}${notes}</div>`;
}
