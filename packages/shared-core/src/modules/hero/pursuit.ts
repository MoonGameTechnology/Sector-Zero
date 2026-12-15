import { hoursToMs } from '../../action/types';
import type { HandlerContext, ModuleSetupApi } from '../../kernel/module';
import { legT } from '../../state/fleetPosition';
import type { FleetResume, Hero } from '../../state/gameState';
import { isMissileFleet } from '../../state/ordnance';
import { isVisibleTo } from '../../state/visibility';
import { isHostile } from '../../util/combat';
import { pursuitLevel } from '../../util/pursuitSkill';
import type { HeroEffect } from '../hero';
import type { FleetCourse } from '../movement';

function visibleGoal(h: HandlerContext, hero: Hero, id: string): FleetResume | undefined {
  const target = h.state.fleets[id];
  if (!target || !target.units.some(stack => stack.count > 0) || !isVisibleTo(h.state, hero.owner, { fleetId: id }, h.ctx.data)
      || !isHostile(h, hero.owner, target.owner) || isMissileFleet(target, h.ctx.data)) return;
  if (target.movement) {
    const { from, to } = target.movement;
    const t = legT(target.movement, h.ctx.now);
    if (t <= 0 || t >= 1) return { to: t <= 0 ? from : to };
    return { toEdge: { from, to, t } };
  }
  if (target.edge) return { toEdge: { ...target.edge } };
  if (target.location) return { to: target.location };
  return undefined;
}

function sameGoal(previous: FleetResume, next: FleetResume): boolean {
  if ('to' in next) return 'to' in previous && next.to === previous.to;
  if ('to' in previous) return false;
  const a = previous.toEdge;
  const b = next.toEdge;
  return a.from === b.from && a.to === b.to && a.t === b.t;
}

function route(h: HandlerContext, hero: Hero, goal: FleetResume): string | null {
  const fleet = hero.fleetId && h.state.fleets[hero.fleetId];
  const course = h.capability<FleetCourse>('fleet.course');
  if (!fleet || !course) return 'E_NO_FLEET';
  const { location, movement, edge } = fleet;
  const error = course({ fleetId: fleet.id, playerId: hero.owner, ...goal }, h);
  // A scheduled retask has no action rollback. Keep the existing leg on rejection.
  if (error) Object.assign(fleet, { location, movement, edge });
  return error;
}

function schedule(h: HandlerContext, hero: Hero) {
  const { until } = hero.pursuit!;
  const at = Math.min(until, h.ctx.now + Math.max(1, hoursToMs(h.ctx, 1 / 12)));
  h.schedule(at, 'hero.pursuit.tick', { heroId: hero.id, until });
}

export const castPursuit: HeroEffect = ({ hero, target }, h) => {
  const level = pursuitLevel(hero.pursuitRank);
  if (!level || !hero.fleetId || !target) return h.reject('E_NO_ABILITY');
  const goal = visibleGoal(h, hero, target);
  if (!goal) return h.reject('E_NO_FLEET');
  hero.pursuit = { target, fleetId: hero.fleetId, until: h.ctx.now + hoursToMs(h.ctx, level.hours), goal };
  const error = route(h, hero, goal);
  if (error) return h.reject(error);
  schedule(h, hero);
};

export function registerPursuit(api: ModuleSetupApi) {
  api.hook<number>('fleet.speed', (speed, args, h) => {
    const fleetId = (args as { fleetId?: string } | undefined)?.fleetId;
    if (!fleetId) return speed;
    for (const hero of Object.values(h.state.heroes ?? {})) {
      if (hero.fleetId === fleetId && hero.pursuit?.fleetId === fleetId && hero.pursuit.until > h.ctx.now)
        return speed * (1 + (pursuitLevel(hero.pursuitRank)?.speedBonus ?? 0));
    }
    return speed;
  });
  api.on('hero.pursuit.tick', (event, h) => {
    const { heroId, until } = event.payload as { heroId: string; until: number };
    const hero = h.state.heroes?.[heroId];
    const chase = hero?.pursuit;
    if (!hero || !chase || chase.until !== until) return;
    const fleet = h.state.fleets[chase.fleetId];
    if (!fleet || hero.fleetId !== chase.fleetId || fleet.battleId || hero.alive === false) {
      delete hero.pursuit;
      return;
    }
    const goal = until > h.ctx.now ? visibleGoal(h, hero, chase.target) : undefined;
    if (!goal) {
      delete hero.pursuit;
      if (fleet.movement) route(h, hero, chase.goal);
      return;
    }
    if (!sameGoal(chase.goal, goal) && !route(h, hero, goal)) chase.goal = goal;
    schedule(h, hero);
  });
}
