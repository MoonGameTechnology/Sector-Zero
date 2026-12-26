import type { IntelGrant, Spy } from '../../packages/shared-core/src/index';
import type { SpyFlashKind } from '../../decisions/spyMarks';

export type SpySignal = 'arrive' | 'scan' | 'transfer' | 'strike' | 'guard' | 'alarm' | 'fail';
export type SpyDuty = 'travel' | 'home' | 'wait' | 'recon' | 'counter' | 'transfer' | 'strike' | 'group';

export function spySignal(type: string, p: Record<string, unknown>, flash: SpyFlashKind): SpySignal {
  if (type === 'espionage.detected') return 'alarm';
  if (flash === 'fail') return 'fail';
  if (type === 'espionage.posted' || type === 'espionage.counter.caught') return 'guard';
  if (type === 'intel.stolen' || type === 'intel.deepened') return 'scan';
  if (flash === 'arrive') return 'arrive';
  return p.kind === 'research' || p.kind === 'theft' ? 'transfer' : 'strike';
}

export function spyDuty(spy: Spy): SpyDuty {
  if (spy.state !== 'work' || spy.disembark) return 'wait';
  if (spy.op === 'counter' || spy.op === 'recon') return spy.op;
  return spy.op === 'research' || spy.op === 'theft' ? 'transfer' : 'strike';
}

/** Older posted grants default to the first layer. A temporary report has its own expiry. */
export function intelLayer(g: IntelGrant): number {
  if (g.mission === undefined && g.until !== Number.MAX_SAFE_INTEGER && g.layer === undefined) return 0;
  return Math.max(1, Math.min(4, Math.floor(g.layer || 1)));
}

/** Two agents can hold different layers on the same planet. */
export function spyLayer(spy: Spy, grants: readonly IntelGrant[] | undefined, now: number): number {
  if (!spy.posted || spy.fleetId || spy.op !== 'recon' || spy.mission === undefined) return 0;
  const g = grants?.find((x) => x.mission === spy.mission && x.target === spy.location && x.until > now);
  return g ? intelLayer(g) : 0;
}

/** Resolve these against the actual, visible fleet badges during the draw pass. */
export function carrierSpies(own: readonly Spy[]): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  for (const spy of own) {
    if (!spy.fleetId || (spy.state !== 'wait' && spy.state !== 'work')) continue;
    const ids = groups.get(spy.fleetId) ?? [];
    ids.push(spy.id);
    groups.set(spy.fleetId, ids);
  }
  for (const ids of groups.values()) ids.sort((a, b) => a - b);
  return groups;
}
