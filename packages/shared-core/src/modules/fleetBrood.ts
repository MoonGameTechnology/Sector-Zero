import type { GameModule, HandlerContext } from '../kernel/module';
import type { Fleet } from '../state/gameState';
import { hoursToMs } from '../action/types';
import { moduleAllowed } from '../util/loadout';
import { addUnits } from '../util/stacks';
import { fleetHoldFree } from '../state/shuttle';

import { broodReserve } from '../util/swarmColony';

const CYCLE = 'fleet.brood.cycle';
interface Cycle {
  fleetId: string;
  owner: string;
  moduleId: string;
  hulls: number;
}

/** Only living, correctly fitted hulls of the owner's faction can grow its forms. */
function producers(fleet: Fleet, moduleId: string, h: HandlerContext): number {
  const module = h.ctx.data.modules[moduleId];
  const player = h.state.players[fleet.owner];
  if (player?.status !== 'active') return 0;
  const faction = player.faction;
  if (!module?.brood || h.ctx.data.units[module.brood.unit]?.faction !== faction) return 0;
  return fleet.units.reduce((n, stack) => {
    const hull = h.ctx.data.units[stack.unit];
    return (
      n +
      (hull &&
      stack.count > 0 &&
      hull.domain === 'space' &&
      hull.faction === faction &&
      stack.modules?.includes(moduleId) &&
      moduleAllowed(stack.unit, hull, module)
        ? stack.count
        : 0)
    );
  }, 0);
}

function arm(fleet: Fleet, moduleId: string, h: HandlerContext): void {
  const brood = h.ctx.data.modules[moduleId]?.brood;
  const hulls = producers(fleet, moduleId, h);
  if (!brood || hulls <= 0) return;
  h.schedule(h.ctx.now + hoursToMs(h.ctx, brood.intervalHours), CYCLE, {
    fleetId: fleet.id,
    owner: fleet.owner,
    moduleId,
    hulls,
  } satisfies Cycle);
}

/** Seed restored/starting/newly split fleets; the schedule itself is the clock.
 * No per-frame resource creation and no mutable client-owned incubation timer. */
function seed(h: HandlerContext): void {
  const pending = new Set(
    h.state.scheduled
      .filter((e) => e.type === CYCLE)
      .map((e) => {
        const p = e.payload as Cycle;
        return JSON.stringify([p.fleetId, p.moduleId]);
      }),
  );
  // Only a growth organ (`brood`) is ever armed, so only fleets fitted with one are walked,
  // in the same id order: the list of all fleets was sorted and every module of every
  // fleet checked on each time span, though almost none of them grow anything.
  const growing: string[] = [];
  for (const fleetId of Object.keys(h.state.fleets)) {
    const fleet = h.state.fleets[fleetId]!;
    if (fleet.units.some((s) => s.modules?.some((m) => h.ctx.data.modules[m]?.brood)))
      growing.push(fleetId);
  }
  for (const fleetId of growing.sort()) {
    const fleet = h.state.fleets[fleetId]!;
    const modules = [...new Set(fleet.units.flatMap((s) => s.modules ?? []))].sort();
    for (const moduleId of modules) {
      if (!h.ctx.data.modules[moduleId]?.brood) continue;
      if (!pending.has(JSON.stringify([fleetId, moduleId]))) arm(fleet, moduleId, h);
    }
  }
}

/** Data-driven growth organs: `brood.count` organisms per fitted hull and cycle (one for
 * the Brood Mother's chamber, a litter for the Leviathan's brood — PVR-4.7). A completed
 * cycle consumes the real treasury; empty resources, combat, an assault landing or a full
 * hold yield no organisms and no charge. The landing freezes the hold: its claim counts the
 * landing party, and a newborn merged into a claimed stack would dilute the merit that goes
 * ashore (Codex review on #1409). The next cycle takes its full duration, so
 * splitting/merging cannot speed growth. */
export const fleetBroodModule: GameModule = {
  id: 'fleetBrood',
  // 1.1.0 — PVR-4.7: `brood.count` — organisms per hull and cycle.
  // 1.2.0 — no growth while the fleet is landing an assault (Codex review on #1409).
  // 1.3.0 — the hold is shared with shuttles in the hangar and out on a strike (SHU-5.1).
  version: '1.4.0',
  setup(api) {
    api.on('time.advanced', (_event, h) => seed(h));
    api.on('pve.wave.spawned', (_event, h) => seed(h));
    api.on('fleet.launched', (_event, h) => seed(h));
    api.on(CYCLE, (event, h) => {
      const p = event.payload as Cycle;
      const fleet = h.state.fleets[p.fleetId];
      const brood = h.ctx.data.modules[p.moduleId]?.brood;
      if (!fleet || fleet.owner !== p.owner || !brood) return;
      const hulls = Math.min(p.hulls, producers(fleet, p.moduleId, h));
      const unit = h.ctx.data.units[brood.unit];
      const player = h.state.players[fleet.owner];
      if (hulls <= 0 || !unit || unit.domain !== 'ground' || !player) return;
      if (!fleet.battleId && !fleet.assaultLanding && player.status === 'active') {
        // Трюм один на десант, заявки погрузки и шаттлы — в ангаре и в вылете (SHU-5.1):
        // то же число, которым меряют погрузку десанта и шаттлов.
        const free = fleetHoldFree(h.state, fleet, h.ctx.data);
        let count = Math.max(
          0,
          Math.min(hulls * brood.count, Math.floor(free / Math.max(1, unit.stats.cargoSize ?? 1))),
        );
        for (const [resource, amount] of Object.entries(unit.cost)) {
          if (amount < 0 || !Number.isFinite(amount)) {
            count = 0;
            break;
          }
          if (amount > 0)
            count = Math.min(
              count,
              Math.max(0, Math.floor((player.resources[resource] ?? 0) / amount)),
            );
        }
        const cost = unit.cost.biomass ?? 0;
        if (count > 0 && cost > 0 && h.state.swarmColony?.owner === fleet.owner && h.ctx.config?.pveBoss) {
          const freeBiomass = (player.resources.biomass ?? 0) - broodReserve(h.state, h.ctx.data, h.ctx.now);
          count = Math.min(count, Math.max(0, Math.floor(freeBiomass / cost)));
        }
        if (count > 0) {
          for (const [resource, amount] of Object.entries(unit.cost)) {
            if (amount > 0)
              player.resources[resource] = (player.resources[resource] ?? 0) - amount * count;
          }
          addUnits((fleet.landing ??= []), brood.unit, count);
          h.emit('fleet.brood.grown', {
            fleetId: fleet.id,
            owner: fleet.owner,
            ...(fleet.location ? { location: fleet.location } : {}),
            unit: brood.unit,
            count,
          });
        }
      }
      arm(fleet, p.moduleId, h);
    });
  },
};
