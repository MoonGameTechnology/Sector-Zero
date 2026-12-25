import type { MatchRulesCatalog } from '../../packages/protocol/src/index';
import { FORTRESS_DEPLOY_COST, type Action, type MatchConfig, type ResourceBag } from '../../packages/shared-core/src/index';
let selected: MatchRulesCatalog | undefined;
let actions: Set<string> | undefined;
export function useNetworkRules(rules?: MatchRulesCatalog): void {
  selected = rules && rules.config.formationTravelPenalty === undefined
    ? { ...rules, config: { ...rules.config, formationTravelPenalty: false } }
    : rules;
  actions = rules ? new Set(rules.actions) : undefined;
}
export function fixedResourceCards(): boolean { return !selected || selected.view?.fixedResourceCards === true; }
export function supportsSessionTrade(): boolean { return !selected || selected.view?.sessionTrade === true; }
export function scoutPassageEnabled(): boolean { return !selected || selected.view?.scoutPassage === true; }
export function planetAssaultLandingEnabled(): boolean { return !selected || selected.view?.planetAssaultLanding === true; }
export function networkClockScale(): number { return selected?.clockScale ?? 1; }
export function networkConfig(): MatchConfig | undefined { return selected?.config; }
/** Modern local reducers cannot veto valid commands belonging to another engine. */
export function supportsMatchAction(type: string): boolean { return !actions || actions.has(type); }
export function networkProbe(action: Action): string | null | undefined {
  if (!actions) return undefined;
  return actions.has(action.type) ? null : 'E_UNKNOWN_ACTION';
}
export function sequentialUnitOrders(): boolean {
  return !selected || selected.view?.sequentialUnitOrders === true;
}
export function fleetPursuitEnabled(): boolean { return !selected || selected.view?.fleetPursuit === true; }
export function fleetCombatOrdersEnabled(): boolean { return !selected || selected.view?.fleetCombatOrders === true; }
export function fortressDeployPrice(): ResourceBag {
  return selected?.view?.fortressDeployCost ?? FORTRESS_DEPLOY_COST;
}
