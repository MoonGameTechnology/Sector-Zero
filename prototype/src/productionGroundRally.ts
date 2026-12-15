import { setGroundRally } from '../../decisions/actions';
import { t } from '../../localization/runtime';
import type { GameState } from '../../packages/shared-core/src/index';
import { fleetCallsign } from './fleetName';
import { esc } from './format';
import type { YardHost } from './shipyard';

export function groundRallyHtml(state: GameState, me: string, world: string): string {
  const target = state.planets[world]?.groundRally;
  const fleets = Object.values(state.fleets).filter(
    (f) => f.owner === me && f.location === world && !f.movement,
  );
  const options = fleets.map(
    (f) =>
      `<option value="${esc(f.id)}"${f.id === target?.fleetId ? ' selected' : ''}>${esc(fleetCallsign(f.id))}</option>`,
  );
  const receiverPresent = target ? fleets.some((f) => f.id === target.fleetId) : fleets.length > 0;
  if (target && !receiverPresent)
    options.unshift(
      `<option selected disabled value="${esc(target.fleetId)}">${esc(fleetCallsign(target.fleetId))} · ${t('production.rally.away')}</option>`,
    );
  if (!options.length) options.push(`<option value="">${t('production.rally.none')}</option>`);
  return `<div class="pw-ground-rally"><button type="button" class="btn-second" data-ground-auto aria-pressed="${!!target?.enabled}"${!receiverPresent && !target?.enabled ? ' disabled' : ''}>${target?.enabled ? '✓ ' : ''}${t('production.rally.auto')}</button><span class="pw-fleet-field"><select id="cn-ground-fleet" class="cn-plan" data-ground-fleet aria-label="${t('production.rally.fleet')}"${!fleets.length ? ' disabled' : ''}>${options.join('')}</select></span></div>`;
}

export function updateGroundRally(
  host: YardHost,
  world: string,
  toggle: boolean,
  paint: () => void,
): void {
  const fleet = host.root().querySelector<HTMLSelectElement>('[data-ground-fleet]')?.value;
  if (!fleet) return;
  const enabled = host.state().planets[world]?.groundRally?.enabled ?? false;
  host.order(setGroundRally(host.me(), world, fleet, toggle ? !enabled : enabled));
  paint();
}
