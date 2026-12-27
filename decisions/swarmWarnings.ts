import {
  getStance,
  type Fleet,
  type GameData,
  type GameState,
} from '../packages/shared-core/src/index';
import { isActivelyBombarding } from '../packages/shared-core/src/state/orbit';
import { isProvinceSite } from '../packages/shared-core/src/state/forkSite';

const priority = { landing: -1, shelling: 0, converging: 1, incoming: 2, spines: 3, border: 4 };
export type SwarmWarning = {
  kind: keyof typeof priority;
  node: string;
  /** First arrival on an observed leg, or completion of a visible landing. */
  at?: number;
  spines: boolean;
};

/**
 * The local solo state also holds the AI's plans. Only use identified hulls
 * and visible legs, never cargo, orders, network memory or the brood queue.
 * Convergence is an observation, not a claim that the wings share a plan.
 */
export function swarmWarnings(
  state: GameState,
  me: string,
  data: GameData,
  identified: (f: Fleet) => boolean,
  known: (node: string) => boolean,
): SwarmWarning[] {
  const enemy = state.pve?.npcPlayerId;
  if (
    !enemy ||
    enemy === me ||
    state.match.status === 'ended' ||
    state.players[me]?.status !== 'active' ||
    state.players[enemy]?.faction !== 'swarm' ||
    getStance(state, me, enemy) !== 'war'
  )
    return [];

  const own = new Set<string>();
  const border = new Set<string>();
  for (const p of Object.values(state.planets)) {
    if (p.owner !== me || !isProvinceSite(p)) continue;
    own.add(p.id);
    for (const id of p.links ?? []) border.add(id);
  }
  const lines = new Map<string, Set<string>>();
  const notices = new Map<string, SwarmWarning>();
  const record = (notice: SwarmWarning) => {
    const current = notices.get(notice.node);
    if (!current) notices.set(notice.node, notice);
    else {
      current.spines ||= notice.spines;
      // A landing deadline must never inherit an incoming fleet's ETA.
      const approaching = (kind: SwarmWarning['kind']) =>
        kind === 'incoming' || kind === 'converging';
      if (current.kind === notice.kind || (approaching(current.kind) && approaching(notice.kind))) {
        if (notice.at !== undefined) current.at = Math.min(current.at ?? Infinity, notice.at);
        if (notice.kind === 'converging') current.kind = notice.kind;
      } else if (priority[notice.kind] < priority[current.kind]) {
        notices.set(notice.node, { ...notice, spines: current.spines });
      }
    }
  };
  for (const f of Object.values(state.fleets)) {
    if (f.owner !== enemy || !identified(f)) continue;
    const mothers = f.units.filter((u) => u.count > 0 && u.unit === 'swarm_brood_mother');
    const spines = mothers.some((u) => u.modules?.includes('swarm_spine'));
    const leg = f.movement;
    const landing = f.assaultLanding;
    if (
      landing &&
      !leg &&
      !f.battleId &&
      f.location === landing.planetId &&
      own.has(f.location) &&
      landing.startAt <= state.time &&
      landing.doneAt > state.time
    ) {
      record({ kind: 'landing', node: f.location, at: landing.doneAt, spines });
      continue;
    }
    if (!mothers.length && !f.units.some((u) => u.count > 0 && u.unit === 'swarm_leviathan'))
      continue;
    if (leg) {
      if (
        f.battleId ||
        !own.has(leg.to) ||
        leg.from === leg.to ||
        (leg.endT ?? 1) < 1 ||
        leg.departedAt > state.time ||
        leg.arrivesAt <= state.time
      )
        continue;
      const routes = lines.get(leg.to) ?? new Set<string>();
      routes.add(leg.from);
      lines.set(leg.to, routes);
      record({
        kind: routes.size > 1 ? 'converging' : 'incoming',
        node: leg.to,
        at: leg.arrivesAt,
        spines,
      });
      continue;
    }
    const node = f.location;
    if (!node || (!own.has(node) && !known(node))) continue;
    if (
      own.has(node) &&
      isActivelyBombarding(state, f, (a, b) => getStance(state, a, b) === 'war', data)
    ) {
      record({ kind: 'shelling', node, spines });
    } else if (spines) {
      record({ kind: 'spines', node, spines });
    } else if (
      mothers.length &&
      !f.battleId &&
      !f.bombarding &&
      !f.assaultLanding &&
      !own.has(node) &&
      border.has(node)
    ) {
      record({ kind: 'border', node, spines });
    }
  }
  return [...notices.values()].sort(
    (a, b) =>
      priority[a.kind] - priority[b.kind] ||
      (a.at ?? 0) - (b.at ?? 0) ||
      (a.node < b.node ? -1 : a.node > b.node ? 1 : 0),
  );
}
