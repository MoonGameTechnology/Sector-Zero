import {special} from './moduleReadout';
import { seesDetails } from './mapFog';
import { getStance } from '../../packages/shared-core/src/state/diplomacy';
import { legendary, safeYard, tethered } from '../../packages/shared-core/src/util/moduleOrders';
import type { Fleet, GameState, GameData } from '../../packages/shared-core/src/index';
import { t, tData } from '../../localization/runtime';
import { esc, displayUnit } from './format';
import { worldName } from './planetName';

export function departure(s: GameState, f: Fleet, seen: (f: Fleet) => boolean) {
  if (!s.pve || !f.location || f.movement || f.battleId) return '';
  const port = s.planets[f.location];
  if (!port || port.owner !== f.owner) return '';
  let ships = 0,
    eta = Infinity;
  for (const other of Object.values(s.fleets)) {
    if (
      other.owner === f.owner &&
      other.id !== f.id &&
      !other.movement &&
      other.location === port.id
    )
      ships += other.units.reduce((n, u) => n + u.count, 0);
    if (other.owner === s.pve.npcPlayerId && other.movement?.to === port.id && seen(other))
      eta = Math.min(eta, other.movement.arrivesAt);
  }
  const troops = port.garrison.reduce((n, u) => n + u.count, 0);
  const warning = isFinite(eta)
    ? ' · ' + t('kit.threat', { m: Math.max(0, Math.ceil((eta - s.time) / 60000)) })
    : '';
  return (
    '<div class="sz-guard' +
    (warning || !ships ? ' risk' : '') +
    '">' +
    esc(t('kit.guard', { n: ships, g: troops }) + warning) +
    '</div>'
  );
}
export function tacticalPanel(
  s: GameState,
  f: Fleet,
  data: GameData,
  seen: (fleet: Fleet) => boolean,
) {
  if (!s.pve) return '';
  let html = departure(s, f, seen);
  if (tethered(s, f, data)) html += '<p class="sz-guard risk">' + t('kit.locked') + '</p>';
  if (legendary(f, 'radar_module', data) && f.radarPulse && s.time - f.radarPulse.at < 900000) {
    const sites = Object.values(s.planets).filter(
      (p) =>
        p.owner === s.pve?.npcPlayerId &&
        seesDetails(p) &&
        p.buildings.some((b) => b.hp > 0 && /hive|synapse|biomass/.test(b.type)),
    );
    html +=
      '<div class="sz-kit-panel">' +
      t('kit.scan') +
      sites
        .map(
          (p) =>
            '<button class="chip" data-kit="locate" data-dest="' +
            esc(p.id) +
            '">' +
            esc(worldName(s, p.id)) +
            '</button>',
        )
        .join('') +
      '</div>';
  }
  const hero = Object.values(s.heroes ?? {}).find((a) => a.owner === f.owner && a.fleetId === f.id);
  for (const id of [
    'repair_tender',
    'revival_pod',
    'siege_platform',
    'tractor_beam',
    'cloak_field',
  ]) {
    if (!legendary(f, id, data)) continue;
    const control = (target: string, label: string, active = false, off = false) =>
      '<button class="chip" data-kit="' +
      id +
      '" data-source="' +
      esc(f.id) +
      '" data-dest="' +
      esc(target) +
      '" aria-pressed="' +
      active +
      '" ' +
      (off ? 'disabled' : '') +
      '>' +
      esc(label) +
      '</button>';
    let buttons = '';
    if (id === 'repair_tender') {
      buttons = control('', t('kit.default'), !f.repairFocus);
      for (const unit of new Set(f.units.map((x) => x.unit)))
        buttons += control(unit, displayUnit(unit), f.repairFocus === unit);
    }
    if (id === 'revival_pod' && hero) {
      buttons = control('', t('kit.default'), !hero.returnYard);
      for (const key of Object.keys(s.planets).sort())
        if (safeYard(s, f.owner, key, data))
          buttons += control(key, worldName(s, key), hero.returnYard === key);
    }
    if (id === 'siege_platform' && f.location) {
      const site = s.planets[f.location];
      if (site && seesDetails(site) && site.owner !== f.owner && !f.movement) {
        buttons = control('', t('kit.default'), !f.shellPriority);
        for (const typ of new Set(site.buildings.filter((b) => b.hp > 0).map((x) => x.type))) {
          const def = data.buildings[typ];
          if (def) buttons += control(typ, tData(def.name), f.shellPriority === typ);
        }
      }
    }
    if (id === 'tractor_beam' && f.battleId) {
      for (const x of Object.values(s.fleets))
        if (
          x.battleId === f.battleId &&
          x.owner !== f.owner &&
          getStance(s, f.owner, x.owner) === 'war' &&
          seen(x)
        ) {
          const used = f.beamLock?.battle === f.battleId;
          buttons += control(
            x.id,
            x.units
              .filter((u) => u.count > 0)
              .map((u) => displayUnit(u.unit) + ' ×' + u.count)
              .join(' · '),
            used && f.beamLock?.target === x.id,
            used,
          );
        }
    }
    if (id === 'cloak_field' && hero) {
      const active = (f.silentUntil ?? 0) > s.time;
      const cd = hero.cooldowns['module:cloak'] ?? 0;
      buttons = control(
        '',
        active
          ? t('kit.active')
          : cd > s.time
            ? t('module-cycle.minutes', { n: Math.ceil((cd - s.time) / 60000) })
            : tData(data.modules[id]!.name),
        active,
        cd > s.time || !!f.battleId || !!f.bombarding || (f.cloakBrokenUntil ?? 0) > s.time,
      );
    }
    if (buttons)
      html +=
        '<div class="sz-kit-panel"><b>★ ' +
        esc(tData(data.modules[id]!.name)) +
        '</b><p>' +
        esc(t(special[id]!)) +
        '</p>' +
        buttons +
        '</div>';
  }
  return html;
}
