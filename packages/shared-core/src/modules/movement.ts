import { acquire, follow, registerFollow } from './movement/follow';
import type { RadarAddress } from '../state/radarGoal';
import type { GameModule, HandlerContext, ModuleSetupApi } from '../kernel/module';
import type {
  Fleet,
  FleetEdge,
  FleetResume,
  GameState,
  PlayerId,
  PlanetId,
  PlanetRoads,
} from '../state/gameState';
import { type Context, hoursToMs } from '../action/types';
import { legT } from '../state/fleetPosition';
import { fleetTravelSpeed, planRoute, routeDistance } from '../state/route';
import { fleetProvincePace, laneTravel, routeTravelLength, type ProvincePace } from '../state/territoryTravel';
import { forkAt, forkTAtStart, laneRoadLength, legEndT, snapToFork } from '../state/roads';
import { corridorVeto, isCorridorEdge } from '../state/corridor';
import { knownOwner } from '../state/knownOwner';
import type { GameData } from '../data/schemas';
import { isReconFleet } from '../state/recon';
import { knownClosed } from '../state/rightOfWay';

/**
 * Контракт возможности `fleet.course` (RETR-1): «дай этому флоту курс на узел».
 * Предоставляет модуль движения, потребляет модуль боя — так отступление уводит флот,
 * не заводя второй маршрутизатор. Возвращает код отказа строкой или `null` при успехе;
 * владение флотом проверяется внутри, потому что вызывающий приходит со своей дверью.
 *
 * ROADS-8: цель — те же две формы, что у `fleet.move` (`FleetResume`): узел или точка на
 * дороге. Вторую зовёт бой, возвращая флоту прерванный марш, — приказ «встать на дороге»
 * после выигранной встречи должен довести флот до той же точки, а не до узла рядом.
 */
export type FleetCourse = (
  args: { fleetId: string; playerId: PlayerId; stopAtBorder?: boolean } & FleetResume,
  h: HandlerContext,
) => string | null;
// `stopAtBorder` (RALLY-2, заказ владельца 2026-11-12): обхода закрытой ВИДИМОЙ границы нет —
// флот летит своим кратчайшим путём до последнего мира перед ней и встаёт там, вместо отказа.
// Граница прямо у старта — отказ, как без флага: лететь некуда.

/** A target a `fleet.move` can aim at: a node, or a continuous point on a lane. */
interface MovePayload {
  follow?: string | RadarAddress;
  attackApproach?: true;
  fleetId: string;
  /** Destination node. */
  to?: string;
  /** Destination point ON a lane (continuous position) — the army stops partway
   *  down the road, Bytro-style, instead of at a node. */
  toEdge?: { from: string; to: string; t: number };
}

/** Freeze a moving fleet at its current position before stopping or changing course. */
function parkOnLeg(fleet: Fleet, mv: NonNullable<Fleet['movement']>, now: number): FleetEdge {
  const t = Math.min(1 - EPS, Math.max(EPS, legT(mv, now)));
  const edge = { from: mv.from, to: mv.to, t };
  fleet.movement = null;
  fleet.location = null;
  fleet.edge = edge;
  return edge;
}

/** A planned journey, ready for `beginLeg`: the first leg runs `fromId`→`hops[0]`
 *  (starting at fraction `startT`), then each hop in turn; the LAST leg parks at
 *  `parkT` (<1) instead of reaching its node. */
interface Journey {
  fromId: PlanetId;
  hops: PlanetId[];
  startT: number;
  parkT: number;
}

/** Below this, a fraction is treated as a node (avoids degenerate parked edges). */
const EPS = 1e-4;

/**
 * Lazily-built route cache. The map topology (planet positions + links) is mostly
 * static, so each (from, to) node pair is computed once with Dijkstra and served
 * from the cache — keyed by `state.topology` so a hero temp lane (which mutates
 * `links`) bumps the version and invalidates stale routes.
 */
class RouteCache {
  private readonly byOriginRoads = new WeakMap<PlanetRoads, Map<string, PlanetId[] | null>>();

  lookup(state: GameState, from: PlanetId, to: PlanetId): PlanetId[] | null {
    // A client kernel can drive several maps with the same node IDs. The immutable
    // road layout belongs to one map and survives world ticks. Legacy maps without
    // road geometry still use their own graph for every query.
    const roads = state.planets[from]?.roads;
    if (!roads) return planRoute(state, from, to);
    let cache = this.byOriginRoads.get(roads);
    if (!cache) this.byOriginRoads.set(roads, (cache = new Map()));
    const key = `${state.topology ?? 0}\0${from}\0${to}`;
    if (cache.has(key)) {
      const cached = cache.get(key)!;
      return cached ? [...cached] : null;
    }
    const result = planRoute(state, from, to);
    cache.set(key, result);
    return result ? [...result] : null;
  }
}

/** Scouts need passage only where the actual flight touches a planet's orbit. */
function closedHop(state: GameState, owner: PlayerId, id: PlanetId, recon: boolean, endT = 1): boolean {
  return knownClosed(state, owner, id) && (!recon || (endT >= 1 && (state.planets[id]?.kind ?? 'planet') === 'planet'));
}

function blockedHops(state: GameState, owner: PlayerId, plan: Journey, recon = false): PlanetId[] {
  let from = plan.fromId;
  let startT = plan.startT;
  return plan.hops.filter((to, i) => {
    const after = plan.hops[i + 1];
    const endT = recon ? legEndT(state, from, to, after, startT, plan.parkT) : 1;
    const closed = closedHop(state, owner, to, recon, endT);
    startT = endT < 1 && after ? forkTAtStart(state, to, after) : 0;
    from = to;
    return closed;
  });
}

/** Stop only at a discovered closed border. Unseen ownership cannot cancel a course;
 * visibility reconciles the flight when real sensors identify the territory. */
function haltAtBorder(
  h: HandlerContext,
  fleet: Fleet,
  at: PlanetId | null,
  next: PlanetId,
  endT: number,
): boolean {
  if (!closedHop(h.state, fleet.owner, next, isReconFleet(fleet, h.ctx.data), endT)) return false;
  h.emit('fleet.halted', {
    fleetId: fleet.id,
    owner: fleet.owner,
    at,
    blocked: next,
    blocker: h.state.planets[next]!.owner,
  });
  return true;
}

/** Euclidean length of the lane between two nodes (0 if either is missing). */
/** Length of the lane's ROAD (ROADS-2) — forks and the crossing included; the straight
 *  line where the lane has no road. Every fraction a leg carries (`startT`, `endT`, a
 *  parked `t`) is a share of THIS length, so time, position and interception agree. */
function laneLength(state: GameState, a: PlanetId, b: PlanetId): number {
  return laneRoadLength(state, a, b);
}

/**
 * Starts a leg of a journey: the fleet travels `fromId`→`hops[0]` along the
 * sub-segment [`startT`, endT] of that lane, where endT = `parkT` when this is
 * the final hop (so the journey ends at a point on the lane) else 1. Schedules
 * the leg's arrival. Returns false if the leg cannot start (no nodes, or speed 0).
 */
function beginLeg(
  h: HandlerContext,
  fleet: Fleet,
  fromId: PlanetId,
  hops: PlanetId[],
  startT: number,
  parkT: number,
  attackApproach = false,
): boolean {
  const nextHop = hops[0];
  const origin = h.state.planets[fromId];
  const dest = nextHop ? h.state.planets[nextHop] : undefined;
  if (!nextHop || !origin || !dest) {
    return false;
  }
  // Where this leg stops: the park point on the last hop; on the way, the fork of the
  // next province when the way on shares its trail (ROADS-2) — the fleet goes round the
  // world, not through it. A fleet that set off from a point already past that fork
  // (parked on the trunk) goes on to the world instead of turning back.
  const endT = legEndT(h.state, fromId, nextHop, hops[1], startT, parkT);
  const span = endT - startT;
  if (span <= 0) {
    return false;
  }
  // The match's travel factor (Sector Zero ×5) rides the base, not a hook: every
  // `fleet.speed` contribution multiplies, so the order is immaterial, and the
  // estimates (`estimateTravelHours`, `journeyEtaMs`) read the very same base.
  const speed = h.hook<number>('fleet.speed', fleetTravelSpeed(fleet, h.ctx), {
    fleetId: fleet.id,
    from: fromId,
    to: nextHop,
  });
  if (speed <= 0) {
    return false;
  }
  // Distance covered = the fraction [startT,endT] of the lane's road.
  const travel = laneTravel(h.state, fromId, nextHop, startT, endT, fleetProvincePace(h.state, fleet.owner, h.ctx.config));
  const legMs = hoursToMs(h.ctx, travel.length / speed);
  const border = travel.borderT === undefined || travel.beforeBorder === undefined ? undefined
    : { t: travel.borderT, at: h.ctx.now + hoursToMs(h.ctx, travel.beforeBorder / speed) };
  fleet.movement = {
    ...(attackApproach && { attackApproach: true }),
    from: fromId,
    to: nextHop,
    departedAt: h.ctx.now,
    arrivesAt: h.ctx.now + legMs,
    ...(border ? { border } : {}),
    path: hops.slice(1),
    destination: hops[hops.length - 1],
    ...(startT > 0 ? { startT } : {}),
    ...(endT < 1 ? { endT } : {}),
    ...(parkT < 1 ? { parkT } : {}),
  };
  fleet.location = null;
  fleet.edge = null;
  h.schedule(fleet.movement.arrivesAt, 'fleet.arrival', {
    fleetId: fleet.id,
    departedAt: h.ctx.now,
    arrivesAt: fleet.movement.arrivesAt,
  });
  // A leg just started: the fleet now occupies the lane (`from`,`to`) over a known
  // window. Announced for EVERY leg (journey start AND each intermediate hop, which
  // `fleet.departed` does not cover) so collision modules can compute lane-crossing
  // intercepts. Carries no journey context — listeners read `fleet.movement`.
  h.emit('fleet.leg', { fleetId: fleet.id });
  return true;
}

/**
 * Re-times the CURRENT leg of a fleet whose make-up just changed under way (a split):
 * the fleet keeps its lane, its point on it and the rest of its path, but covers what
 * is left of the leg at its OWN speed now. Without this both halves of a split kept the
 * old leg's timing — the slowest hull that had just left still set the pace to the next
 * node (owner's report 2026-09-29: «после разделения должна обновиться скорость флота»).
 * A corridor is a jump with no middle and keeps its timing. A leg whose timing does not
 * change is left as it is — no fresh arrival, no `fleet.leg` for interception to re-read.
 */
function retimeLeg(h: HandlerContext, fleet: Fleet | undefined): void {
  const mv = fleet?.movement;
  if (!fleet || !mv || fleet.battleId) return;
  if (isCorridorEdge(h.state, mv.from, mv.to)) return;
  const t = legT(mv, h.ctx.now);
  const endT = mv.endT ?? 1;
  if (t >= endT) return;
  const speed = h.hook<number>('fleet.speed', fleetTravelSpeed(fleet, h.ctx), {
    fleetId: fleet.id,
    from: mv.from,
    to: mv.to,
  });
  if (speed <= 0) return;
  const travel = laneTravel(h.state, mv.from, mv.to, t, endT, fleetProvincePace(h.state, fleet.owner, h.ctx.config));
  const arrivesAt = h.ctx.now + hoursToMs(h.ctx, travel.length / speed);
  const border = travel.borderT === undefined || travel.beforeBorder === undefined ? undefined
    : { t: travel.borderT, at: h.ctx.now + hoursToMs(h.ctx, travel.beforeBorder / speed) };
  if (Math.abs(arrivesAt - mv.arrivesAt) < 1 && (!border && (!mv.border || mv.border.at <= h.ctx.now)
    || border && mv.border && Math.abs(border.at - mv.border.at) < 1)) return;
  const updated = { ...mv, departedAt: h.ctx.now, arrivesAt, ...(t > 0 ? { startT: t } : {}) };
  if (border) updated.border = border;
  else delete updated.border;
  fleet.movement = updated;
  // The old leg's arrival stays in the timeline and is ignored (its times no longer match).
  h.schedule(arrivesAt, 'fleet.arrival', { fleetId: fleet.id, departedAt: h.ctx.now, arrivesAt });
  h.emit('fleet.leg', { fleetId: fleet.id });
}

/** Origin candidate: where a leg can start from (a node, or one end of the lane
 *  a parked fleet sits on). `lead` is the node(s) the first leg traverses to
 *  reach `routingNode`; `cost` is that lead's distance. */
interface Origin {
  fromId: PlanetId;
  routingNode: PlanetId;
  lead: PlanetId[];
  startT: number;
  cost: number;
}

/** Target candidate: the node Dijkstra routes to, plus an optional final partial
 *  leg into a lane (so the journey ends at a point), with its park fraction. */
interface Target {
  routeTo: PlanetId;
  final: PlanetId[];
  parkT: number;
  cost: number;
}

/**
 * The lanes a parked fleet can set off along. On a lane: that one. At a FORK (ROADS-3):
 * every lane of the fork's trail, each seen from the fork — it is one point on all of them,
 * so a fleet waiting there leaves by the road it needs rather than via the world and back.
 */
function anchorsOf(state: GameState, e: FleetEdge): FleetEdge[] {
  const fork = forkAt(state, e.from, e.to, e.t);
  if (!fork) {
    return [e];
  }
  return fork.exits.map((x) => ({
    from: fork.province,
    to: x,
    t: forkTAtStart(state, fork.province, x),
  }));
}

/** The places a fleet can begin a journey from. At a node: just that node. Parked
 *  on a lane: either end (the cheaper one wins after routing) — of every lane its
 *  point lies on (`anchorsOf`). */
function originsOf(state: GameState, fleet: Fleet): Origin[] {
  if (fleet.location) {
    return [{ fromId: fleet.location, routingNode: fleet.location, lead: [], startT: 0, cost: 0 }];
  }
  const e = fleet.edge;
  if (!e) {
    return [];
  }
  return anchorsOf(state, e).flatMap((a) => {
    const len = laneLength(state, a.from, a.to);
    return [
      // forward to `to`
      { fromId: a.from, routingNode: a.to, lead: [a.to], startT: a.t, cost: len * (1 - a.t) },
      // back to `from`
      { fromId: a.to, routingNode: a.from, lead: [a.from], startT: 1 - a.t, cost: len * a.t },
    ];
  });
}

/** The node(s) a journey can route toward. A node target: that node. An
 *  edge-point target: route to either endpoint, then a final partial leg parks. */
function targetsOf(state: GameState, payload: MovePayload): Target[] | { error: string } {
  if (payload.toEdge) {
    const { from, to, t } = payload.toEdge;
    if (typeof from !== 'string' || typeof to !== 'string' || typeof t !== 'number') {
      return { error: 'E_BAD_PAYLOAD' };
    }
    const a = state.planets[from];
    const b = state.planets[to];
    if (!a || !b) {
      return { error: 'E_NO_DESTINATION' };
    }
    if (!a.links?.includes(to) || !b.links?.includes(from)) {
      return { error: 'E_NOT_A_LANE' }; // a point can only sit on a real lane
    }
    // HERO-CORRIDOR: встать ПОСРЕДИ коридора нельзя — это прыжок, середины у него нет.
    // Иначе флот, припарковавшийся на коридорном ребре, после закрытия коридора остался
    // бы стоять на ребре, которого в графе больше нет.
    if (isCorridorEdge(state, from, to)) {
      return { error: 'E_NOT_A_LANE' };
    }
    // Near a node → just go to that node (no degenerate parked edge).
    if (t <= EPS) {
      return [{ routeTo: from, final: [], parkT: 1, cost: 0 }];
    }
    if (t >= 1 - EPS) {
      return [{ routeTo: to, final: [], parkT: 1, cost: 0 }];
    }
    const len = laneLength(state, from, to);
    return [
      { routeTo: from, final: [to], parkT: t, cost: len * t },
      { routeTo: to, final: [from], parkT: 1 - t, cost: len * (1 - t) },
    ];
  }
  if (typeof payload.to === 'string') {
    if (!state.planets[payload.to]) {
      return { error: 'E_NO_DESTINATION' };
    }
    return [{ routeTo: payload.to, final: [], parkT: 1, cost: 0 }];
  }
  return { error: 'E_BAD_PAYLOAD' };
}

/** D2 right of way for a planned journey: a route through a VISIBLE closed border is
 *  replanned around it; with no clean detour the order is refused — or, with
 *  `stopAtBorder` (RALLY-2), cut to the last world before that border (`shortOf`). */
function rightOfWayPlan(
  state: GameState,
  routes: RouteCache,
  fleet: Fleet,
  payload: MovePayload,
  playerId: PlayerId,
  plan: Journey,
  stopAtBorder: boolean,
  pace?: ProvincePace,
  recon = false,
): { plan: Journey; shortOf: boolean } | 'E_NO_RIGHT_OF_WAY' {
  const blocked = blockedHops(state, playerId, plan, recon);
  if (!blocked.length) return { plan, shortOf: false };
  const detour = planJourney(state, routes, fleet, payload, (id) => closedHop(state, playerId, id, recon), pace);
  // Re-check the detour: the veto exempts the DESTINATION node on purpose
  // (landing on a peace-locked world must reject as right-of-way, so the
  // client can offer the war declaration — not as a bogus «no route»).
  if (detour !== null && !('error' in detour) && !blockedHops(state, playerId, detour, recon).length) {
    return { plan: detour, shortOf: false };
  }
  const open = plan.hops.indexOf(blocked[0]!);
  if (!stopAtBorder || open <= 0) return 'E_NO_RIGHT_OF_WAY';
  return { plan: { ...plan, hops: plan.hops.slice(0, open), parkT: 1 }, shortOf: true };
}

/**
 * Plans the shortest journey for `fleet` to a node or a point on a lane,
 * considering every origin/target endpoint pairing (so a parked fleet may reverse
 * down its road and a lane-point may be approached from either end). Pure; ties
 * broken deterministically by the hop string. Returns null if nowhere is reachable.
 */
function planJourney(
  state: GameState,
  routes: RouteCache,
  fleet: Fleet,
  payload: MovePayload,
  // Diplomacy-aware replan (D2): with a veto predicate the mid-route is computed
  // DIRECTLY, bypassing RouteCache — a diplomatic route depends on owners and
  // stances, which change without bumping `state.topology`, so caching it would
  // serve stale detours. The cheap cached topology-only plan stays the fast path;
  // this parameter is only passed after that plan tripped the right-of-way gate.
  blocked?: (id: PlanetId) => boolean,
  pace?: ProvincePace,
): Journey | { error: string } | null {
  // HERO-CORRIDOR: чужой ЛИЧНЫЙ коридор — не дорога. Вето по ребру зависит от ФЛОТА
  // (право прохода у того, кто несёт героя), а `RouteCache` ключуется только
  // топологией, поэтому при живом личном коридоре кэш обходится — та же причина, по
  // которой его обходит дипломатическое вето. Нет личных коридоров → `undefined`, и
  // быстрый кэшированный путь остаётся нетронутым.
  const edgeVeto = corridorVeto(state, fleet.id);
  // ROADS-3: a stop ordered near a fork is a stop AT it — the one point on a trail that
  // sees every road of it (`snapToFork`). Once, here, so both paths below aim the same.
  const te0 = payload.toEdge;
  const aim: MovePayload =
    te0 && typeof te0.from === 'string' && typeof te0.to === 'string' && typeof te0.t === 'number'
      ? { ...payload, toEdge: { ...te0, t: snapToFork(state, te0.from, te0.to, te0.t) } }
      : payload;
  const targets = targetsOf(state, aim);
  if ('error' in targets) {
    return targets;
  }
  const origins = originsOf(state, fleet);
  if (origins.length === 0) {
    return { error: 'E_FLEET_BUSY' }; // in transit / no anchor
  }

  // Fast path: repositioning ALONG the lane the fleet is already parked on — a
  // single direct leg, no detour to an endpoint (Bytro "drag the army down the
  // road"). Only when the target point is interior; node-ish targets fall through.
  // A fleet at a fork stands on every lane of its trail, so each of them counts.
  const e = fleet.edge;
  if (e && aim.toEdge) {
    const te = aim.toEdge;
    for (const a of anchorsOf(state, e)) {
      const same = (te.from === a.from && te.to === a.to) || (te.from === a.to && te.to === a.from);
      const q = te.from === a.from ? te.t : 1 - te.t; // target fraction along (a.from,a.to)
      if (same && q > EPS && q < 1 - EPS) {
        if (Math.abs(q - a.t) <= EPS) {
          return { error: 'E_SAME_LOCATION' };
        }
        return q > a.t
          ? { fromId: a.from, hops: [a.to], startT: a.t, parkT: q }
          : { fromId: a.to, hops: [a.from], startT: 1 - a.t, parkT: 1 - q };
      }
    }
  }

  let best: Journey | null = null;
  let bestCost = Infinity;
  let bestKey = '';
  for (const o of origins) {
    for (const t of targets) {
      const mid =
        blocked === undefined && edgeVeto === undefined && pace === undefined
          ? routes.lookup(state, o.routingNode, t.routeTo)
          : planRoute(state, o.routingNode, t.routeTo, blocked, edgeVeto, pace);
      if (mid === null) {
        continue; // unreachable by lanes from this origin endpoint
      }
      const hops = [...o.lead, ...mid, ...t.final];
      // The fleet has not reached its routing origin yet: its lead is a real leg.
      // Dijkstra exempts its origin, so filter the complete candidate before ranking.
      if (blocked && hops.some(blocked)) continue;
      if (hops.length === 0) {
        continue; // already there
      }
      const cost = pace ? routeTravelLength(state, o.fromId, hops, pace, o.startT, t.parkT)
        : o.cost + routeDistance(state, o.routingNode, mid) + t.cost;
      const key = hops.join('\0');
      if (cost < bestCost - 1e-9 || (Math.abs(cost - bestCost) <= 1e-9 && key < bestKey)) {
        best = { fromId: o.fromId, hops, startT: o.startT, parkT: t.parkT };
        bestCost = cost;
        bestKey = key;
      }
    }
  }
  return best;
}

/** Name the visible border owners only when the same course has no legal detour. */
export function courseBlockers(
  state: GameState, fleetId: string, target: Pick<MovePayload, 'to' | 'toEdge'>, config?: Context['config'], data?: GameData,
): string[] {
  let fleet = state.fleets[fleetId];
  if (!fleet || (target.to !== undefined && fleet.location === target.to)) return [];
  const mv = fleet.movement;
  if (mv) {
    if (isCorridorEdge(state, mv.from, mv.to)) return [];
    fleet = { ...fleet, location: null, movement: null, edge: {
      from: mv.from, to: mv.to, t: Math.min(1 - EPS, Math.max(EPS, legT(mv, state.time))),
    } };
  }
  const routes = new RouteCache();
  const payload = { fleetId, ...target };
  const pace = fleetProvincePace(state, fleet.owner, config);
  const plan = planJourney(state, routes, fleet, payload, undefined, pace);
  const recon = !!data && isReconFleet(fleet, data);
  if (!plan || 'error' in plan || rightOfWayPlan(state, routes, fleet, payload, fleet.owner, plan, false, pace, recon) !== 'E_NO_RIGHT_OF_WAY') return [];
  const owners = new Set<string>();
  for (const id of blockedHops(state, fleet.owner, plan, recon)) {
    owners.add(knownOwner(state, fleet.owner, id)!);
  }
  return [...owners];
}

function registerStop(api: ModuleSetupApi): void {
  api.onAction('fleet.stop', (action, h) => {
    const { fleetId } = action.payload as { fleetId?: string };
    if (typeof fleetId !== 'string') {
      return h.reject('E_BAD_PAYLOAD');
    }
    const fleet = h.state.fleets[fleetId];
    // Absent OR not-yours → one opaque code, so a client can't enumerate ids to
    // confirm fog-hidden enemy fleets exist (A06 — reject-code side-channel).
    if (!fleet || fleet.owner !== action.playerId) {
      return h.reject('E_NO_FLEET');
    }
    delete fleet.follow;
    delete fleet.mergeInto;
    const mv = fleet.movement;
    if (fleet.battleId && fleet.resume?.ordered) {
      delete fleet.resume;
      return;
    }
    if (!mv || fleet.battleId) {
      return h.reject('E_FLEET_BUSY'); // not under way (or in a battle) → nothing to halt
    }
    // HERO-CORRIDOR: остановка ПОСРЕДИ коридора запрещена тем же правилом, что и
    // парковка цели «Курса» (targetsOf): коридор — прыжок, середины у него нет, а
    // флот, вставший на коридорном ребре, после закрытия коридора остался бы стоять
    // на ребре, которого в графе больше нет. Код тот же — с точки зрения игрока
    // «здесь дороги нет»; вошёл в коридор — доезжай.
    if (isCorridorEdge(h.state, mv.from, mv.to)) {
      return h.reject('E_NOT_A_LANE');
    }
    // Park the fleet at its CURRENT continuous position on the lane — not at the
    // next node: the shared leg interpolation, clamped to the lane interior.
    const edge = parkOnLeg(fleet, mv, h.ctx.now);
    // The leg's scheduled arrival is now stale; the arrival handler ignores it
    // (its `departedAt` no longer matches this fleet's movement).
    h.emit('fleet.parked', { fleetId, edge });
  });
}

/**
 * Movement — a base module (docs/modulesystem.md). Turns the intent `fleet.move`
 * into a real-time journey along the lane graph: it routes with Dijkstra and
 * travels hop by hop, scheduling each arrival. A fleet's position is continuous —
 * it can march to a node OR to any point ON a lane (`toEdge`), `fleet.stop` parks
 * it wherever it is, and a parked fleet re-routes from there (Bytro-style). At
 * each node it announces `fleet.transit` (intermediate) or `fleet.arrived` (final)
 * for collision checks; a mid-lane park announces `fleet.parked`, and every leg
 * start announces `fleet.leg` (so collision modules can intercept two hostile
 * fleets crossing ON a lane, not only at a node). Speed runs through the
 * `fleet.speed` hook (terrain).
 */
export const movementModule: GameModule = {
  id: 'movement',
  // 1.6.0 — unknown territory is explored in flight; only discovered borders halt it.
  // 1.7.0 — a fleet mid-landing may take a course; leaving cancels the landing.
  // 1.9.0 — `fleet.paceChanged` re-times the current leg (forced march switched in flight).
  // 1.10.0 — RALLY-2: `fleet.course` may stop at a known closed border (`stopAtBorder`).
  version: '1.19.0',
  setup(api) {
    // Closure-scoped cache, shared across actions; keyed by `state.topology` so a
    // hero temp lane mutating `links` invalidates stale routes (see RouteCache).
    const routes = new RouteCache();

    /**
     * RETR-1 — постановка курса ОДНОЙ функцией, общей для приказа и для шва.
     *
     * Здесь живёт всё, что делает курс курсом: перепланирование уже идущего флота,
     * маршрут по графу, право прохода (дипломатия) и объявление вылета. Отступление с
     * точкой отхода обязано ходить ТЕМ ЖЕ путём — иначе у одного правила («куда флот
     * вправе лететь») стало бы две реализации, и вторая неизбежно отстала бы от первой.
     *
     * Возвращает код отказа строкой либо `null` при успехе: вызывающий сам решает, что
     * это — отказ игроку (`fleet.move`) или отказ всего составного приказа (отступление).
     * Владение флотом и форму payload проверяет ВЫЗЫВАЮЩИЙ: у приказа и у шва разные
     * двери, и подменять чужую проверку своей эта функция не должна.
     */
    const setCourse = (
      h: HandlerContext,
      fleet: Fleet,
      payload: MovePayload,
      playerId: PlayerId,
      stopAtBorder = false,
      allowAfterBattle = false,
      correction = false,
    ): string | null => {
      // A player can queue a course while pinned in battle. A landing does not hold the fleet (owner,
      // 2026-11-01: «отмена высадки — так же, как с погрузкой»): departure is the cancel
      // button, and `combat` drops the landing on `fleet.departed`, troops still aboard.
      if (fleet.battleId && (!allowAfterBattle || fleet.movement || !h.state.battles[fleet.battleId])) return 'E_FLEET_BUSY';
      if (fleet.movement) {
        // RETASK: a NEW course to a fleet already under way is legal — halt it at its
        // current continuous position (the exact `fleet.stop` parking) and replan from
        // there. This is the composition stop→move the player could already issue as
        // two taps, collapsed into one order; no invariant can hold for one form and
        // not the other. Two deliberate asymmetries with a real stop:
        //  · no `fleet.parked` is emitted — the fleet never RESTS here (perimeter
        //    interception reacts to parked fleets, and this one is gone in the same
        //    instant);
        //  · if the replan below rejects (no route / right of way), the kernel drops
        //    the whole draft — so a FAILED re-task leaves the old course running
        //    instead of stranding the fleet mid-lane.
        // The abandoned leg's scheduled arrival stays in the timeline; the arrival
        // handler ignores it (its departedAt/arrivesAt no longer match).
        //
        // …but re-tasking INSIDE a corridor is refused, by the same rule and the same
        // code as `fleet.stop` (HERO-CORRIDOR / CMD-VIS): a corridor is a jump with no
        // middle, and a fleet parked on a corridor edge would be left standing on an
        // edge the graph loses when the corridor closes. The re-task parks the fleet
        // EXACTLY like a stop does, so the ban has to hold at both doors — otherwise
        // «Курс» becomes a second way to do the thing «Стоп» refuses.
        if (isCorridorEdge(h.state, fleet.movement.from, fleet.movement.to)) {
          return 'E_NOT_A_LANE';
        }
        parkOnLeg(fleet, fleet.movement, h.ctx.now);
      } else if (fleet.location === null && !fleet.edge) {
        return 'E_FLEET_BUSY'; // no anchor at all → nothing to route from
      }
      if (payload.to !== undefined && payload.to === fleet.location) {
        return 'E_SAME_LOCATION';
      }
      const pace = fleetProvincePace(h.state, fleet.owner, h.ctx.config);
      let plan = planJourney(h.state, routes, fleet, payload as MovePayload, undefined, pace);
      if (plan === null) {
        return 'E_NO_ROUTE'; // not connected by lanes
      }
      if ('error' in plan) {
        return plan.error;
      }
      // Diplomacy gate (D2 — right of way): a fleet may not enter a node owned by a
      // player it's at PEACE with (must declare war first). Neutral, own, and
      // war/pact/alliance territory is passable. Checked on every hop, not just the
      // destination — passing THROUGH peace-locked territory is also forbidden.
      //
      // The gate does NOT get the last word over the ROUTE, only over the move: the
      // cached plan is topology-shortest, so when it trips the gate we REPLAN with a
      // diplomacy veto and take a legal detour if one exists. Vetoing the shortest
      // path outright (the pre-fix behaviour) cut fleets off from the entire map as
      // soon as bots' walk-in captures peppered the lanes — one peace-owned node on
      // the unique shortest path read as «no route anywhere», even to own worlds.
      const legal = rightOfWayPlan(h.state, routes, fleet, payload as MovePayload, playerId, plan, stopAtBorder, pace, isReconFleet(fleet, h.ctx.data));
      if (typeof legal === 'string') return legal;
      if (fleet.battleId) {
        const edge = payload.toEdge;
        fleet.resume = edge
          ? { toEdge: { from: edge.from, to: edge.to, t: edge.t }, ordered: true }
          : { to: payload.to!, ordered: true };
        if (payload.attackApproach === true) fleet.resume.attackApproach = true;
        return null;
      }
      plan = legal.plan;
      const shortOf = legal.shortOf; // RALLY-2: the course ends at the border, not at `payload.to`
      const origin = fleet.location ?? fleet.edge?.from ?? null;
      // A known border may have closed while a course was being retasked. Unknown
      // territory is explored in flight; visibility owns that discovery.
      if (haltAtBorder(h, fleet, fleet.location, plan.hops[0]!, legEndT(h.state, plan.fromId, plan.hops[0]!, plan.hops[1], plan.startT, plan.parkT))) {
        if (fleet.edge) h.emit('fleet.parked', { fleetId: fleet.id, edge: fleet.edge });
        return null;
      }
      if (!beginLeg(h, fleet, plan.fromId, plan.hops, plan.startT, plan.parkT, payload.attackApproach === true)) {
        return 'E_FLEET_IMMOBILE';
      }
      if (!fleet.movement) return null; // discovery at departure may already cancel the order
      if (correction) return null; // Same order. Only fleet.leg needs a fresh collision window.
      h.emit('fleet.departed', {
        fleetId: fleet.id,
        from: origin,
        to: shortOf ? plan.hops[plan.hops.length - 1] : (payload.to ?? plan.hops[plan.hops.length - 1]),
        path: plan.hops,
      });
      return null;
    };

    /**
     * Шов для отступления с точкой отхода (RETR-1): модуль боя не импортирует модуль
     * движения (инвариант №3), поэтому курс он получает через реестр возможностей.
     * Нет модуля движения — возможности нет, и отступление просто расцепляет бой:
     * деградация к базовому поведению, а не падение.
     */
    api.provideCapability<FleetCourse>('fleet.course', (args, h) => {
      const { fleetId, playerId } = args;
      const fleet = h.state.fleets[fleetId];
      if (!fleet || fleet.owner !== playerId) return 'E_NO_FLEET';
      const previous = fleet.follow;
      if (!args.attackApproach) delete fleet.follow;
      const error = setCourse(h, fleet, args, playerId, args.stopAtBorder === true);
      if (error && previous) fleet.follow = previous;
      return error;
    });

    registerFollow(api, (h, hunter, goal) => {
      // Only a branching signal needs comparison. Measure reachable lane length
      // from the hunter's current point, including any required diplomatic detour.
      const copy = { ...hunter };
      if (copy.movement) parkOnLeg(copy, copy.movement, h.ctx.now);
      const aim = { fleetId: copy.id, ...goal };
      if ('to' in goal && copy.location === goal.to) return 0;
      const plan = planJourney(h.state, routes, copy, aim);
      if (!plan) return Infinity;
      if ('error' in plan) return plan.error === 'E_SAME_LOCATION' ? 0 : Infinity;
      const legal = rightOfWayPlan(h.state, routes, copy, aim, copy.owner, plan, false, undefined, isReconFleet(copy, h.ctx.data));
      if (typeof legal === 'string') return Infinity;
      const { fromId, hops, startT, parkT } = legal.plan;
      return routeTravelLength(h.state, fromId, hops, undefined, startT, parkT);
    }, (h, f, goal) => setCourse(h, f, { fleetId: f.id, ...goal, attackApproach: true }, f.owner, false, false, true));

    api.onAction('fleet.move', (action, h) => {
      const payload = action.payload as Partial<MovePayload>;
      if (typeof payload?.fleetId !== 'string' || (payload.to === undefined && !payload.toEdge)) {
        return h.reject('E_BAD_PAYLOAD');
      }
      const fleet = h.state.fleets[payload.fleetId];
      // Absent OR not-yours → one opaque code, so a client can't enumerate ids to
      // confirm fog-hidden enemy fleets exist (A06 — reject-code side-channel).
      if (!fleet || fleet.owner !== action.playerId) {
        return h.reject('E_NO_FLEET');
      }
      delete fleet.follow;
      delete fleet.mergeInto;
      let aim = payload as MovePayload;
      if (payload.follow !== undefined) {
        if (payload.attackApproach !== true) return h.reject('E_BAD_PAYLOAD');
        const contact = acquire(h, fleet, payload.follow);
        if (!contact) return h.reject('E_NO_FLEET');
        // A forged or stale waypoint cannot steer a boosted fleet elsewhere.
        aim = { fleetId: fleet.id, ...contact.goal, attackApproach: true };
        follow(h, fleet, contact);
      }
      const err = setCourse(h, fleet, aim, action.playerId, false, true);
      if (err !== null) return h.reject(err);
    });

    registerStop(api);

    // Split under way: each half flies the rest of its leg at its own speed.
    api.on('fleet.split', (event, h) => {
      const { from, to } = event.payload as { from?: string; to?: string };
      for (const id of [from, to]) {
        if (typeof id === 'string') retimeLeg(h, h.state.fleets[id]);
      }
    });
    // A speed modifier switched under way (forced march): the rest of the leg at the new pace.
    api.on('fleet.paceChanged', (event, h) => {
      const id = (event.payload as { fleetId?: unknown }).fleetId;
      if (typeof id === 'string') retimeLeg(h, h.state.fleets[id]);
    });

    // Visibility owns discovery; movement reacts after its memory is committed. The
    // position is the ship's current point, never its departure node or destination.
    const reconcileVisibility = (h: HandlerContext): void => {
      for (const fleet of Object.values(h.state.fleets)) {
        const mv = fleet.movement;
        if (
          !mv ||
          fleet.battleId ||
          isCorridorEdge(h.state, mv.from, mv.to) ||
          !closedHop(h.state, fleet.owner, mv.to, isReconFleet(fleet, h.ctx.data), mv.endT)
        )
          continue;
        const t = Math.min(1 - EPS, Math.max(EPS, legT(mv, h.ctx.now)));
        fleet.edge = { from: mv.from, to: mv.to, t };
        fleet.location = null;
        fleet.movement = null;
        haltAtBorder(h, fleet, null, mv.to, mv.endT ?? 1);
        h.emit('fleet.parked', { fleetId: fleet.id, edge: fleet.edge });
      }
    };
    api.provideCapability('fleet.reconcileVisibility', reconcileVisibility);
    api.on('diplomacy.treaty.changed', (event, h) => {
      const { op } = event.payload as { op: string };
      if (op === 'end' || op === 'accept') reconcileVisibility(h);
    });
    api.on('diplomacy.changed', (_event, h) => reconcileVisibility(h));

    api.on('fleet.arrival', (event, h) => {
      const { fleetId, departedAt, arrivesAt } = event.payload as {
        fleetId: string;
        departedAt?: number;
        arrivesAt?: number;
      };
      const fleet = h.state.fleets[fleetId];
      const mv = fleet?.movement;
      if (!fleet || !mv || fleet.battleId) {
        return; // fleet gone, stale leg, or pulled into a battle → journey ends
      }
      // Stale arrival from a leg this fleet has since abandoned (stop/re-route). The
      // departure instant alone is NOT a unique leg id: a stop+reroute handled within
      // the same instant stamps both legs with the same `departedAt`, so we also match
      // the scheduled arrival time. (When two legs share BOTH, firing either at that
      // shared instant yields the correct result for the live movement.)
      if (
        (departedAt !== undefined && mv.departedAt !== departedAt) ||
        (arrivesAt !== undefined && mv.arrivesAt !== arrivesAt)
      ) {
        return;
      }
      const at = mv.to;
      const remaining = mv.path ?? [];
      const parkT = mv.parkT ?? 1;
      if (mv.endT !== undefined && mv.endT < 1) {
        // Final leg ends at a point ON the lane → park there (no node arrival).
        if (remaining.length === 0) {
          const edge: FleetEdge = { from: mv.from, to: mv.to, t: mv.endT };
          fleet.movement = null;
          fleet.location = null;
          fleet.edge = edge;
          h.emit('fleet.parked', { fleetId, edge });
          return;
        }
        // A FORK on the way (ROADS-2): the road goes on without visiting this world. The
        // owner's rule — the fleets stationed at the planet do not meet it, an empty
        // province is not taken — is kept by what does NOT fire here: no `fleet.transit`.
        // `fleet.fork` is its own event (a hero rides along into the province; ROADS-3
        // hangs the ambush on it).
        const next = remaining[0]!;
        fleet.movement = null;
        fleet.location = null;
        fleet.edge = null;
        h.emit('fleet.fork', { fleetId, at, from: mv.from, to: next });
        if (fleet.battleId) return;
        const startT = forkTAtStart(h.state, at, next);
        // A closed border ahead stops the fleet at the fork, as a stop ordered there would.
        if (
          haltAtBorder(h, fleet, null, next, legEndT(h.state, at, next, remaining[1], startT, parkT)) ||
          !beginLeg(h, fleet, at, remaining, startT, parkT, mv.attackApproach)
        ) {
          // Nothing left to fly — the journey ends AT this fork (a stop ordered there,
          // ROADS-3) — or it cannot go on (speed 0 / a node gone): stop at the fork, on the
          // road ahead.
          const edge: FleetEdge = { from: at, to: next, t: startT };
          fleet.edge = edge;
          h.emit('fleet.parked', { fleetId, edge });
        }
        return;
      }
      fleet.location = at;
      fleet.edge = null;
      fleet.movement = null;

      if (remaining.length === 0) {
        h.emit('fleet.arrived', { fleetId, at, from: mv.from }); // final destination (a node)
      } else if (haltAtBorder(h, fleet, at, remaining[0]!, legEndT(h.state, at, remaining[0]!, remaining[1], 0, parkT))) {
        // FOG-LEAK: the road on crosses a closed border — the journey ends HERE, so this
        // world is an arrival (collisions, capture, merges), not a transit.
        h.emit('fleet.arrived', { fleetId, at, from: mv.from });
      } else {
        // Intermediate hop: announce for collision checks, then continue. If a
        // collision starts a battle, it nulls this fleet's movement and this
        // next leg's scheduled arrival is ignored.
        h.emit('fleet.transit', { fleetId, at, from: mv.from });
        if (!fleet.battleId && !beginLeg(h, fleet, at, remaining, 0, parkT, mv.attackApproach)) {
          h.emit('fleet.stranded', { fleetId, at });
        }
      }
    });
  },
};
