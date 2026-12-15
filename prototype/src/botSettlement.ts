import { sumUnitStat, type Action, type GameState } from '../../packages/shared-core/src/index';
import { orderSpec } from '../../packages/shared-core/src/modules/construction/kit';
import { canAfford } from '../../packages/shared-core/src/util/treasury';
import { buildShip, buildUnit, researchTech } from '../../decisions/actions';
import { spareGround } from '../../decisions/garrisonPolicy';
import { botFrontier } from './botFrontier';
import { data } from './gameData';
import { canOrder } from './protoKernel';

/** A starter scout cannot claim territory. Equip a legal transport and leave the
 * home garrison intact when recruiting its landing party. Rebuild losses through
 * the ordinary research and construction queues. */
export function settlementPreparation(
  state: GameState,
  seat: string,
): { orders: Action[]; reserve: boolean } {
  const yards = Object.values(state.planets).filter(
    (p) =>
      p.owner === seat &&
      p.buildings.some((b) => b.hp > 0 && data.buildings[b.type]?.enablesShipConstruction),
  );
  const fleets = Object.values(state.fleets).filter((f) => f.owner === seat);
  const capacity = fleets.reduce((sum, f) => sum + sumUnitStat(f.units, data, 'cargoCapacity'), 0);
  const minimumLift = 4;
  for (const yard of yards) {
    const probe = fleets.find((f) => f.location === yard.id)?.id;
    if (!botFrontier(state, seat, yard.id, probe).size) continue;
    const queued = (unit: string) =>
      yard.buildQueue?.some((order) => order.kind === 'unit' && order.unit === unit);
    const pending = (unit: string) =>
      queued(unit) ||
      state.scheduled.some((e) => {
        const job = e.payload as { planetId?: string; unit?: string };
        return e.type === 'construction.complete' && job.planetId === yard.id && job.unit === unit;
      });
    const orders: Action[] = [];
    let reserve = false;
    if (capacity < minimumLift && !pending('frigate')) {
      const research = researchTech(seat, 'frigate_design');
      const transport = buildShip(seat, yard.id, 'frigate', 1, ['cargo_bay']);
      const verdict = canOrder(state, transport);
      // Allow the first transport to start before other purchases consume its metal and energy.
      const threatened = Object.values(state.fleets).some(
        (f) => f.owner !== seat && (f.location === yard.id || f.movement?.to === yard.id),
      );
      const budget = orderSpec(state, data, {
        kind: 'unit',
        unit: 'frigate',
        modules: ['cargo_bay'],
        count: 2,
      });
      reserve =
        capacity === 0 &&
        !threatened &&
        !!budget &&
        !canAfford(state.players[seat]!.resources, budget.cost) &&
        (verdict === 'E_INSUFFICIENT' || canOrder(state, research) === null);
      if (verdict === null) orders.push(transport);
      else if (canOrder(state, research) === null) orders.push(research);
      else if (verdict !== 'E_INSUFFICIENT') {
        const bare = buildUnit(seat, yard.id, 'frigate');
        if (canOrder(state, bare) === null) orders.push(bare);
      }
    }
    const available =
      spareGround(yard, data).reduce((n, s) => n + s.count, 0) +
      fleets.reduce((n, f) => n + (f.landing ?? []).reduce((count, s) => count + s.count, 0), 0);
    if (!reserve && available < minimumLift && !pending('militia')) {
      const recruits = buildUnit(seat, yard.id, 'militia', minimumLift - available);
      if (canOrder(state, recruits) === null) orders.push(recruits);
    }
    return { orders, reserve };
  }
  return { orders: [], reserve: false };
}
