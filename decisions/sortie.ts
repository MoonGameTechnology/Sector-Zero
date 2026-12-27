import { isProvinceSite, planRoute, type GameState } from '../packages/shared-core/src/index';
import type { Sortie } from '../packages/shared-core/src/util/sortie';
import { hashUnit } from './sectorZeroForge';

export type Trial = Sortie['rule'];
export const TRIALS = ['standard', 'scarcity', 'cadets'] as const;
export type SortieSave = Pick<Sortie, 'rule' | 'kind' | 'target' | 'status'>;

export function parseSortie(value: unknown): SortieSave | undefined {
  if (typeof value !== 'object' || value === null) return;
  const { kind, rule, target, status } = value as Partial<Sortie>;
  if (
    !rule ||
    !TRIALS.includes(rule) ||
    (kind !== 'rescue' && kind !== 'survey' && kind !== 'intercept')
  )
    return;
  if (status !== 'open' && status !== 'returning' && status !== 'paid' && status !== 'failed')
    return;
  if (status === 'returning' && kind !== 'rescue') return;
  if (kind === 'intercept') return { kind, rule, status };
  if (typeof target === 'string' && target.length > 0 && target.length <= 120)
    return { kind, rule, target, status };
  return undefined;
}

/** Pick a nearby neutral stop, not an enemy coordinate or a route junction. */
function signalWorld(state: GameState, index: number): string | undefined {
  const base = Object.values(state.planets).find(
    (p) => p.owner === 'p1' && p.buildings.some((b) => b.type === 'shipyard'),
  );
  if (!base) return;
  const origin = base.position;
  const sites = Object.values(state.planets)
    .filter((p) => !p.owner && isProvinceSite(p))
    .sort(
      (a, b) =>
        distance(a.position) - distance(b.position) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  function distance(p: { x: number; y: number }): number {
    return (p.x - origin.x) ** 2 + (p.y - origin.y) ** 2;
  }
  // Validate the default path the order actually follows, in both directions.
  // A hypothetical detour is not enough if the first order hits an ambush.
  const occupied = new Set(
    Object.values(state.fleets)
      .filter((f) => f.owner !== 'p1')
      .map((f) => f.location),
  );
  const clear = (from: string, to: string) => {
    const route = planRoute(state, from, to);
    return (
      route?.length &&
      route.every((id) => {
        const owner = state.planets[id]?.owner;
        return !occupied.has(id) && (!owner || owner === 'p1');
      })
    );
  };
  const options: string[] = [];
  for (const site of sites) {
    if (clear(base.id, site.id) && clear(site.id, base.id)) options.push(site.id);
    if (options.length === 3) break;
  }
  return options.length ? options[index % options.length] : undefined;
}

/** A shuffled starting point per profile and chapter, rotating on each attempt. */
export function drawSortie(state: GameState, seed: string, attempt: number, rule: Trial): Sortie {
  const key = seed + '/signal/' + state.mapId;
  const deck = ['rescue', 'survey', 'intercept'] as const;
  const position = Math.floor(hashUnit(key) * deck.length) + attempt - 1;
  const kind = deck[position % deck.length]!;
  if (kind !== 'intercept') {
    // Interception has no destination. Advance the location only for the two travel jobs.
    const start = Math.floor(hashUnit(key + '/site') * 3);
    const target = signalWorld(state, start + position - Math.floor(position / deck.length));
    if (target) return { kind, rule, target, status: 'open' };
  }
  return { kind: 'intercept', rule, status: 'open' };
}

/** Only for fresh, private copies of the world. Exact restores already carry the rules.
 * A compact restore rebuilds the ships, so a group in transit must be picked up again. */
export function installSortie(state: GameState, choice: SortieSave): void {
  if (state.sortie || !state.players.p1 || !state.expedition) return;
  const job: Sortie = { ...choice, status: choice.status === 'returning' ? 'open' : choice.status };
  if (job.target && !Object.hasOwn(state.planets, job.target)) job.status = 'failed';
  state.sortie = job;
  if (job.rule === 'scarcity') {
    const bag = state.players.p1.resources;
    for (const id of ['metal', 'microelectronics']) bag[id] = Math.floor((bag[id] ?? 0) / 2);
  }
  if (job.rule === 'cadets') {
    for (const p of Object.values(state.planets)) {
      if (p.owner === 'p1') for (const u of p.garrison) u.count = Math.ceil(u.count / 2);
    }
  }
}
