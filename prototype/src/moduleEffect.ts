/**
 * Эффект модуля чипом — одинаково на верфи (`shipyard.ts`) и в арсенале хаба
 * (`arsenalScreen.ts`): игрок, выбравший модуль в арсенале за «+4 атака», находит его на
 * верфи под той же подписью.
 */
import { MODULE_CYCLE_MINUTES, moduleCycleSeconds } from '../../packages/shared-core/src/util/moduleCycles';
import type { GameData, ModuleDef } from '../../packages/shared-core/src/data/schemas';
import { t } from '../../localization/runtime';
import { isPercentStat, isPerHourShare, perHourPercent, roundedModuleStat } from '../../decisions/perHourShare';

// Short stat labels for module-effect chips («+4 атака», «+15 щит»). Нет ключа — `t()`
// отдаёт его как есть («+8 pointDefense»), поэтому сторож в `shipyard.test.ts` сверяет
// словарь со всеми статами модулей из `data/` (UIX-5.1).
export const STAT_KEY: Record<string, string> = {
  attack: 'div.stat.attack',
  defense: 'div.stat.defense',
  hp: 'stat.hp',
  shield: 'stat.shield',
  speed: 'stat.speed',
  cargoCapacity: 'stat.cargo',
  radarRange: 'stat.radar',
  sightRange: 'stat.sight',
  missileDefense: 'module-cycle.missile',
  radarPulseRange: 'module-cycle.range',
  pointDefense: 'stat.point-defense',
  siegeDamage: 'stat.siege',
  heavyAttack: 'stat.attack-heavy',
  shuttleDamage: 'stat.air-damage',
  cloak: 'stat.cloak',
  heroRespawnCut: 'stat.respawn-cut',
  // Доли за игровой час (`perHourShare.ts`): без подписи чип читался бы «+0.05 hullRepair».
  shieldRegen: 'stat.shield-regen',
  hullRepair: 'stat.hull-repair',
  retreatPull: 'stat.retreat-pull',
  salvageBonus: 'stat.salvage',
  fleetHullRepair: 'stat.fleet-repair',
  mineCharge: 'stat.mine-charge',
  mineHit: 'stat.mine-hit',
};

/** Число стата без знака: доля в час — процентом («5%/ч»), прочее — до сотых. */
const statAmount = (k: string, v: number): string | number =>
  isPerHourShare(k)
    ? t('loadout.stat.share-per-hour', { n: perHourPercent(v) })
    : isPercentStat(k)
      ? t('loadout.stat.percent', { n: perHourPercent(v) })
      : roundedModuleStat(v);

/** Чип эффекта модуля: доля в час — процентом («+5%/ч»), прочее — как есть. */
export const effectChip = (k: string, v: number): string =>
  `+${statAmount(k, v)} ${t(STAT_KEY[k] ?? k)}`;

/** Изменение стата со знаком («−2 атака», «+6 корпус») — плитка модуля в окне оснащения. */
export const deltaChip = (k: string, v: number): string =>
  `${v < 0 ? '−' : '+'}${statAmount(k, Math.abs(v))} ${t(STAT_KEY[k] ?? k)}`;

export const CYCLE_LABEL = {
  pointDefense: 'module-cycle.pd-time', siegeDamage: 'module-cycle.siege-time',
  hullRepair: 'module-cycle.repair-time', radarPulseRange: 'module-cycle.pulse-time',
  shield: 'module-cycle.shield-time', mineCharge: 'module-cycle.mine-time',
} as const;

export function formatCycleSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder ? t('module-cycle.min-sec', { m: minutes, s: remainder }) : t('module-cycle.minutes', { n: minutes });
}

export function moduleCycleChips(def: ModuleDef, data: GameData, stars: number, next?: number): string[] {
  const lines: string[] = [];
  for (const stat of Object.keys(CYCLE_LABEL) as (keyof typeof CYCLE_LABEL)[]) {
    if ((def.effects.stats[stat] ?? 0) <= 0) continue;
    const duration = (level: number) => formatCycleSeconds(moduleCycleSeconds(MODULE_CYCLE_MINUTES[stat], level, data));
    const value = next === undefined ? duration(stars) : `${duration(stars)} → ${duration(next)}`;
    lines.push(`${t(CYCLE_LABEL[stat])} · ${value}`);
  }
  return lines;
}
