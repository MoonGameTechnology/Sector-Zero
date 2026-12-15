import {
  pctText,
  toneOf,
  type StatBreakdown,
  type StatSource,
} from '../../decisions/statModifiers';
import { t } from '../../localization/runtime';
import { battleLineShare } from '../../packages/shared-core/src/util/battleLine';
import {
  formationAffectsTravel,
  type Fleet,
  type GameState,
} from '../../packages/shared-core/src/index';
import type { FleetSummary } from './fleetSummary';
import { networkConfig } from './matchRulesCatalog';

export const formationSlowsFleet = (fleet: Fleet): boolean =>
  formationAffectsTravel(fleet, networkConfig()?.formationTravelPenalty);

export function formationLabel({ count, limit, efficiency }: FleetSummary['formation']): string {
  return `${count}/${limit} · ${Math.round(efficiency * 100)}%`;
}

export function formationWarning(
  { count, limit, efficiency }: FleetSummary['formation'],
  fleet: Fleet,
): string {
  if (count <= limit) return '';
  const key = formationSlowsFleet(fleet)
    ? 'fleet.formation.penalty'
    : 'fleet.formation.fire-penalty';
  return `<div class="formation-warning">${t(key, { pct: pctText((efficiency - 1) * 100) })}</div>`;
}

export function currentBattleLine(state: GameState, fleet: Fleet): number {
  const battle = fleet.battleId && state.battles[fleet.battleId];
  if (!battle) return 1;
  const side = battle.sides.find((s) => s.ref.kind === 'fleet' && s.ref.fleetId === fleet.id);
  return side ? battleLineShare(state, battle, side) : 1;
}

/** 'current' already includes hull HP and formation in the shared combat calculation. */
export function fleetFireStat(
  base: number,
  current: number,
  formation: number,
  battleLine: number,
  hooks?: StatBreakdown,
): StatBreakdown {
  const value = current * battleLine * (hooks?.factor ?? 1);
  const sources: StatSource[] = [];
  const hull = base * formation > 0 ? current / (base * formation) : 1;
  for (const [source, factor] of [
    ['limp', hull],
    ['formation', formation],
    ['battleLine', battleLine],
  ] as const) {
    if (base > 0 && factor < 1 - 1e-9) sources.push({ source, pct: (factor - 1) * 100 });
  }
  const factor = base > 0 ? (current / base) * battleLine * (hooks?.factor ?? 1) : 1;
  return {
    base,
    value,
    factor,
    tone: toneOf(factor),
    sources: [...sources, ...(hooks?.sources ?? [])],
  };
}

export function fleetFireStats(sm: FleetSummary, line: number, hooks?: StatBreakdown) {
  const efficiency = sm.formation.efficiency;
  return {
    atk: fleetFireStat(sm.attack.total, sm.attack.capped, efficiency, line, hooks),
    def: fleetFireStat(sm.defenseTotal, sm.defense, efficiency, line, hooks),
  };
}
