import type { GameData } from '../data/schemas';
import type { Fleet, GameState } from '../state/gameState';
import type { HandlerContext } from '../kernel/module';
import { hoursToMs } from '../action/types';
import { getStance } from '../state/diplomacy';
import { isHostile } from './combat';
import { isBombarded } from '../state/orbit';
import { cloakBroken } from '../state/cloak';

export function legendary(f: Pick<Fleet, 'units'>, id: string, data: GameData) {
  return f.units.some(
    (u) =>
      u.count > 0 &&
      u.modules?.includes(id) &&
      (u.moduleRarity?.[id] ?? data.modules[id]?.rarity) === 'legendary',
  );
}
export function safeYard(state: GameState, owner: string, id: string, data: GameData) {
  const p = Object.hasOwn(state.planets, id) ? state.planets[id] : undefined;
  return (
    !!p &&
    p.owner === owner &&
    p.buildings.some((b) => b.type === 'shipyard' && b.hp > 0) &&
    !Object.values(state.battles).some((b) => b.location === id) &&
    !isBombarded(state, id, data) &&
    !Object.values(state.fleets).some(
      (f) =>
        getStance(state, owner, f.owner) === 'war' &&
        f.location === id &&
        !f.movement &&
        f.units.some((u) => u.count > 0),
    )
  );
}
export function moduleOrder(h: HandlerContext, owner: string, payload: unknown) {
  const p = payload as { fleetId?: unknown; module?: unknown; target?: unknown };
  if (
    typeof p?.fleetId !== 'string' ||
    typeof p.module !== 'string' ||
    typeof p.target !== 'string'
  )
    return h.reject('E_BAD_PAYLOAD');
  const { fleetId, module, target } = p;
  const f = Object.hasOwn(h.state.fleets, fleetId) ? h.state.fleets[fleetId] : undefined;
  if (!h.state.pve || !f || f.owner !== owner) return h.reject('E_NO_FLEET');
  if (!legendary(f, module, h.ctx.data)) return h.reject('E_NO_MODULE');
  switch (module) {
    case 'repair_tender':
      if (target && !f.units.some((s) => s.unit === target && s.count > 0))
        return h.reject('E_BAD_PAYLOAD');
      if (target) f.repairFocus = target;
      else delete f.repairFocus;
      break;
    case 'siege_platform':
      if (target && !Object.hasOwn(h.ctx.data.buildings, target)) return h.reject('E_BAD_PAYLOAD');
      if (target) f.shellPriority = target;
      else delete f.shellPriority;
      break;
    case 'revival_pod': {
      const hero = Object.values(h.state.heroes ?? {}).find(
        (a) => a.owner === owner && a.alive && a.fleetId === fleetId && a.modules?.includes(module),
      );
      if (!hero) return h.reject('E_NO_HERO');
      if (target && !safeYard(h.state, owner, target, h.ctx.data)) return h.reject('E_BAD_SPAWN');
      if (target) hero.returnYard = target;
      else delete hero.returnYard;
      break;
    }
    case 'tractor_beam': {
      const b = f.battleId && h.state.battles[f.battleId];
      if (!b || b.phase !== 'orbital') return h.reject('E_NOT_IN_BATTLE');
      if (f.beamLock?.battle === b.id) return h.reject('E_COOLDOWN');
      const victim = Object.hasOwn(h.state.fleets, target) ? h.state.fleets[target] : undefined;
      if (
        !victim ||
        victim.battleId !== b.id ||
        !isHostile(h, owner, victim.owner) ||
        !b.sides.some((s) => s.ref.kind === 'fleet' && s.ref.fleetId === target)
      )
        return h.reject('E_NO_FLEET');
      f.beamLock = { battle: b.id, target, until: h.ctx.now + hoursToMs(h.ctx, 0.25) };
      break;
    }
    case 'cloak_field': {
      const hero = Object.values(h.state.heroes ?? {}).find(
        (a) => a.owner === owner && a.alive && a.fleetId === fleetId && a.modules?.includes(module),
      );
      if (!hero) return h.reject('E_NO_HERO');
      if (cloakBroken(h.state, f) || f.assaultLanding) return h.reject('E_FLEET_BUSY');
      if ((hero.cooldowns['module:cloak'] ?? 0) > h.ctx.now) return h.reject('E_COOLDOWN');
      f.silentUntil = h.ctx.now + hoursToMs(h.ctx, 1);
      hero.cooldowns['module:cloak'] = h.ctx.now + hoursToMs(h.ctx, 4);
      break;
    }
    default:
      return h.reject('E_BAD_PAYLOAD');
  }
  const log = h.state.expedition;
  if (log && owner === 'p1') log.orders = (log.orders ?? 0) + 1;
}

export function tethered(state: GameState, fleet: Fleet, data: GameData) {
  const b = fleet.battleId && state.battles[fleet.battleId];
  return (
    !!b &&
    b.sides.some((s) => {
      const f = s.ref.kind === 'fleet' && state.fleets[s.ref.fleetId];
      return (
        !!f &&
        f.battleId === b.id &&
        f.beamLock?.battle === b.id &&
        f.beamLock.target === fleet.id &&
        f.beamLock.until > state.time &&
        legendary(f, 'tractor_beam', data)
      );
    })
  );
}
