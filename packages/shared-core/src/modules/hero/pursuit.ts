import { hoursToMs } from '../../action/types';
import type { ModuleSetupApi } from '../../kernel/module';
import { isMineFleet, isMissileFleet } from '../../state/minefields';
import { pursuitEffect } from '../../state/pursuit';
import { isVisibleTo } from '../../state/visibility';
import { isHostile, ownFleet } from '../../util/combat';
import { pursuitLevel } from '../../util/pursuitSkill';
import type { HeroEffect } from '../hero';

/** Activation and navigation are independent. Only a player-issued attack can move the fleet. */
export const castPursuit: HeroEffect = ({ hero, target }, h) => {
  const level = pursuitLevel(hero.pursuitRank);
  if (!level || !hero.fleetId || !target) return h.reject('E_NO_ABILITY');
  const foe = ownFleet(h.state, target);
  if (!foe || !foe.units.some(s => s.count > 0) || !isHostile(h, hero.owner, foe.owner) ||
      isMineFleet(foe, h.ctx.data) || isMissileFleet(foe, h.ctx.data) ||
      !isVisibleTo({ ...h.state, time: h.ctx.now }, hero.owner, { fleetId: target }, h.ctx.data)) return h.reject('E_NO_FLEET');
  const until = h.ctx.now + hoursToMs(h.ctx, level.hours);
  hero.pursuit = { target, fleetId: hero.fleetId, until };
  if (hero.pursuitRank === 4) {
    for (const s of foe.units) {
      if (s.count > 0) (s.marks ??= []).push({ owner: hero.owner, hero: hero.id, until, start: 0, end: s.count });
    }
  }
  h.schedule(until, 'hero.pursuit.end', { heroId: hero.id, until });
  if (h.state.fleets[hero.fleetId]?.follow?.target === target)
    h.emit('fleet.paceChanged', { fleetId: hero.fleetId });
};

export function registerPursuit(api: ModuleSetupApi) {
  api.hook<number>('fleet.speed', (speed, args, h) => {
    const id = (args as { fleetId?: string } | undefined)?.fleetId;
    const fleet = id && h.state.fleets[id];
    const effect = fleet && pursuitEffect(h.state, fleet, h.ctx.now);
    return effect ? speed * (1 + effect.bonus) : speed;
  });
  api.on('fleet.merged', (event, h) => {
    const { from, into } = event.payload as { from: string; into: string };
    for (const hero of Object.values(h.state.heroes ?? {})) {
      const cast = hero.pursuit;
      if (!cast || cast.until <= h.ctx.now || cast.target !== from) continue;
      // The caster sees this field. Do not expose a new fleet id through fog.
      if (isVisibleTo({ ...h.state, time: h.ctx.now }, hero.owner, { fleetId: into }, h.ctx.data)) cast.target = into;
    }
  });
  api.on('hero.pursuit.end', (event, h) => {
    const { heroId, until } = event.payload as { heroId: string; until: number };
    const hero = h.state.heroes?.[heroId];
    if (hero?.pursuit?.until === until) {
      delete hero.pursuit;
      if (hero.fleetId) h.emit('fleet.paceChanged', { fleetId: hero.fleetId });
    }
    for (const fleet of Object.values(h.state.fleets)) {
      for (const stack of fleet.units) {
        if (!stack.marks) continue;
        stack.marks = stack.marks.filter(m => m.until > h.ctx.now && m.start < stack.count);
        if (!stack.marks.length) delete stack.marks;
      }
    }
  });
}
