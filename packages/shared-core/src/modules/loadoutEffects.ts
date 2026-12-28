/**
 * Модули кораблей со СВОЕЙ механикой (фаза 3 `docs/ship-modules-roadmap.md`).
 *
 * Fleet equipment supplies combat hooks and the active, owner-only radar pulse.
 *
 * Действует ЛУЧШИЙ носитель (`bestFleetStat`), а не сумма: два одинаковых модуля механику
 * не удваивают.
 */
import {moduleOrder} from '../util/moduleOrders';
import { pointInVeil } from '../state/exploration';
import { fleetPositionAt } from '../state/fleetPosition';
import type { Fleet } from '../state/gameState';
import { strikePosition } from '../state/strikePosition';
import { inRadius, isMissileFleet } from '../state/ordnance';
import { requireOwnedUnengagedFleet } from '../util/fleet';
import { fittedCycleMs } from '../util/moduleCycles';
import type { GameModule, HandlerContext } from '../kernel/module';
import { bestFleetStat } from '../util/loadout';
import { isAllied, isHostile } from '../util/combat';

/** SM-3.1 «Тяговый луч»: прибавка к цене отступления (`combat.retreatToll`), доля единицы. */
export const RETREAT_PULL_STAT = 'retreatPull';
/** SM-3.2 «Сборщик обломков»: прибавка к доле трофеев (`salvage.share`), доля единицы. */
export const SALVAGE_BONUS_STAT = 'salvageBonus';

/** Лучший `stat` среди флотов `owner`, стоящих на узле `node`. */
function bestAt(h: HandlerContext, owner: string, node: string, stat: string): number {
  let best = 0;
  for (const f of Object.values(h.state.fleets)) {
    if (f.owner !== owner || f.location !== node) continue;
    const v = bestFleetStat(f.units, stat, h.ctx.data);
    if (v > best) best = v;
  }
  return best;
}

export const loadoutEffectsModule: GameModule = {
  id: 'loadoutEffects',
  version: '1.1.0',
  setup(api) {
    api.onAction('fleet.moduleOrder',(a,h)=>moduleOrder(h,a.playerId,a.payload));
    api.onAction('fleet.radarPulse', (action, h) => {
      const fleetId = (action.payload as { fleetId?: unknown } | null)?.fleetId;
      if (typeof fleetId !== 'string') return h.reject('E_BAD_PAYLOAD');
      const fleet = requireOwnedUnengagedFleet(h, fleetId, action.playerId);
      const range = bestFleetStat(fleet.units, 'radarPulseRange', h.ctx.data);
      if (range <= 0) return h.reject('E_NO_MODULE');
      if ((fleet.radarPulseReadyAt ?? 0) > h.ctx.now) return h.reject('E_COOLDOWN');
      const origin = fleetPositionAt(h.state, fleet, h.ctx.now);
      if (!origin) return h.reject('E_FLEET_BUSY');
      const contacts: NonNullable<Fleet['radarPulse']>['contacts'] = [];
      const record = (kind: 'missile' | 'shuttle', at: { x: number; y: number } | null) => {
        if (at && inRadius(origin, at, range) && !pointInVeil(h.state, at)) contacts.push({ kind, x: Math.round(at.x), y: Math.round(at.y) });
      };
      for (const target of Object.values(h.state.fleets)) {
        if (isMissileFleet(target, h.ctx.data) && isHostile(h, fleet.owner, target.owner))
          record('missile', fleetPositionAt(h.state, target, h.ctx.now));
      }
      for (const strike of h.state.strikes ?? []) {
        if (strike.units.length > 0 && isHostile(h, fleet.owner, strike.owner))
          record('shuttle', strikePosition(strike, h.state, h.ctx.now));
      }
      contacts.sort((a, b) => a.x - b.x || a.y - b.y || (a.kind === b.kind ? 0 : a.kind === 'missile' ? -1 : 1));
      fleet.radarPulse = { at: h.ctx.now, contacts };
      const log=h.state.expedition;
      if(log&&fleet.owner==='p1') log.scans=(log.scans??0)+1;
      fleet.radarPulseReadyAt = h.ctx.now + fittedCycleMs(fleet.units, 'radarPulseRange', h.ctx);
    });

    // SM-3.1. Отступающий из боя флот платит дороже, если среди ВРАЖДЕБНЫХ ему сторон
    // этого боя есть корабль с тяговым лучом. Считаются только стороны, что ещё в бою:
    // носитель, отступивший раньше, из списка сторон уже ушёл. Союзник и сам отступающий
    // не цепляют. Потолок доли держит `combat.ts` (`RETREAT_TOLL_MAX`).
    api.hook<number>('combat.retreatToll', (base, args, h) => {
      const { fleetId, battleId } = (args ?? {}) as { fleetId?: unknown; battleId?: unknown };
      if (typeof fleetId !== 'string' || typeof battleId !== 'string') return base;
      const battle = h.state.battles[battleId];
      const me = h.state.fleets[fleetId];
      if (!battle || !me) return base;
      let pull = 0;
      for (const side of battle.sides) {
        if (side.ref.kind !== 'fleet' || side.ref.fleetId === fleetId) continue;
        const f = h.state.fleets[side.ref.fleetId];
        if (!f || f.owner === me.owner || isAllied(h, f.owner, me.owner)) continue;
        const v = bestFleetStat(f.units, RETREAT_PULL_STAT, h.ctx.data);
        if (v > pull) pull = v;
      }
      return pull > 0 ? base + pull : base;
    });

    // SM-3.2. Доля трофеев победителя растёт, если на поле боя стоял его корабль со
    // сборщиком. Прибавка СКЛАДЫВАЕТСЯ с базой, как у героя (EVT-3): база — сама доля (5%).
    // Участие не считаем отдельно: узел боя и есть поле, на котором флот дрался. Погибший
    // носитель на узле уже не стоит и прибавки не даёт — сборщик собирает, пока цел.
    api.hook<number>('salvage.share', (base, args, h) => {
      const { playerId, location } = (args ?? {}) as { playerId?: unknown; location?: unknown };
      if (typeof playerId !== 'string' || typeof location !== 'string') return base;
      const bonus = bestAt(h, playerId, location, SALVAGE_BONUS_STAT);
      return bonus > 0 ? base + bonus : base;
    });
  },
};
