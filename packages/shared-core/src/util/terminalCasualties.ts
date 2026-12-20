import type { DomainEvent } from '../action/types';

/** Pair before filtering so an earlier, visible hit cannot stand in for a hidden
 * final one. The caller must still check visibility of the exact casualty. */
export function terminalCasualties(events: readonly DomainEvent[]): ReadonlySet<DomainEvent> {
  const pending = new Map<string, string>();
  const final = new Set<DomainEvent>();
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.type !== 'fleet.destroyed' && event.type !== 'unit.died') continue;
    const p = event.payload as { owner?: string; fleetId?: string; spent?: boolean };
    if (!p?.fleetId || !p.owner) continue;
    if (event.type === 'fleet.destroyed') {
      if (!p.spent) pending.set(p.fleetId, p.owner);
    } else if (pending.get(p.fleetId) === p.owner) {
      final.add(event);
      pending.delete(p.fleetId);
    }
  }
  return final;
}
