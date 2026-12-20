import {
  FORCED_MARCH_MULT,
  FORCED_MARCH_WEAR,
  fleetHullSpeed,
  unitFormation,
  type Fleet,
  type GameData,
  type GameState,
} from '../../packages/shared-core/src/index';
import { cloakFacts } from '../../decisions/cloakTag';
import { pctText } from '../../decisions/statModifiers';
import { t, tData } from '../../localization/runtime';
import { countdownHMS } from './format';
import { data } from './gameData';
import type { AuraEffect } from './heroAura';
import { fleetCargo, type FleetCargo } from './fleetCargo';
import { hungerShown } from './fleetEffects';
import { formationSlowsFleet } from './fleetFormationView';
import { fleetPools } from './fleetSummary';

export type GaugeEffect =
  | AuraEffect
  | { kind: 'march' | 'wear' | 'retreat' | 'blackout' | 'hunger' }
  | { kind: 'formation'; pct: number; slows: boolean }
  | { kind: 'slow'; pct: number }
  | { kind: 'cloak'; broken: boolean; pct: number };

export interface FleetGauge extends ReturnType<typeof fleetPools> {
  effects: GaugeEffect[];
  cargo: FleetCargo | null;
}

export function effectText(e: GaugeEffect): string {
  switch (e.kind) {
    case 'aura': {
      const source = e.archetype && data.heroes[e.archetype]?.name;
      const name =
        e.skill === 'rally' ? t('hero.ability.rally.name') : t('hero.ability.bulwark.name');
      const stat = e.skill === 'rally' ? t('tech.fx.damage') : t('div.stat.defense');
      const left = countdownHMS(Math.ceil(e.remaining / 1000) * 1000);
      return (
        name +
        (source ? ' · ' + tData(source) : '') +
        '\n' +
        stat +
        ' ' +
        pctText(e.bonus * 100) +
        ' · ' +
        left
      );
    }
    case 'march':
      return (
        t('effect.forced-march') +
        ' · ' +
        t('side.summary.speed') +
        ' ' +
        pctText((FORCED_MARCH_MULT - 1) * 100)
      );
    case 'wear':
      return t('effect.march-wear', { n: FORCED_MARCH_WEAR * 100 });
    case 'retreat':
      return t('side.summary.retreat-haste') + ' · ' + t('side.summary.speed') + ' ×1.5';
    case 'formation':
      return t(e.slows ? 'fleet.formation.penalty' : 'fleet.formation.fire-penalty', {
        pct: pctText(e.pct),
      });
    case 'slow':
      return t('stat.src.limp') + ' · ' + t('side.summary.speed') + ' ' + pctText(e.pct);
    case 'blackout':
      return t('effect.blackout');
    case 'hunger':
      return t('effect.hunger');
    case 'cloak':
      return e.broken ? t('effect.cloak-broken') : t('effect.cloak', { n: e.pct });
  }
}

/** The mark can reveal cargo. Tactical modifiers remain owner-only. */
export function gaugeFor(
  s: GameState,
  f: Fleet,
  me: string,
  data: GameData,
  detailed: boolean,
): FleetGauge {
  const effects: GaugeEffect[] = [];
  const pools = fleetPools(f, data);
  if (!detailed) return { ...pools, effects, cargo: null };
  if (f.owner !== me) return { ...pools, effects, cargo: fleetCargo(s, f, data, me) };
  if (s.forcedMarch?.[f.id]) effects.push({ kind: 'march' }, { kind: 'wear' });
  if ((f.retreatHasteUntil ?? 0) > s.time) effects.push({ kind: 'retreat' });
  const normal = fleetHullSpeed(f, data, true);
  const speed = fleetHullSpeed(f, data);
  if (speed < normal) effects.push({ kind: 'slow', pct: (speed / normal - 1) * 100 });
  const line = unitFormation(f.units, data);
  if (line.count > line.limit)
    effects.push({
      kind: 'formation',
      pct: (line.efficiency - 1) * 100,
      slows: formationSlowsFleet(f),
    });
  const debt = s.players[me]?.arrears ?? [];
  if (debt.includes('energy')) effects.push({ kind: 'blackout' });
  if (hungerShown(debt, f.landing?.some((st) => st.count > 0) ? 1 : 0))
    effects.push({ kind: 'hunger' });
  const cloak = cloakFacts(s, f, data);
  if (cloak) effects.push({ kind: 'cloak', broken: cloak.broken, pct: cloak.pct });
  return { ...pools, effects, cargo: fleetCargo(s, f, data) };
}

// Snapshot identity bounds the cache. Camera movement should only change the geometry.
const readings = new WeakMap<
  GameState,
  WeakMap<
    Fleet,
    {
      time: number;
      me: string;
      detailed: boolean;
      value: FleetGauge;
    }
  >
>();

export function gaugeReading(
  s: GameState,
  f: Fleet,
  me: string,
  data: GameData,
  detailed: boolean,
): FleetGauge {
  let cache = readings.get(s);
  if (!cache) {
    cache = new WeakMap();
    readings.set(s, cache);
  }
  const last = cache.get(f);
  if (last && last.time === s.time && last.me === me && last.detailed === detailed)
    return last.value;
  const value = gaugeFor(s, f, me, data, detailed);
  cache.set(f, { time: s.time, me, detailed, value });
  return value;
}
