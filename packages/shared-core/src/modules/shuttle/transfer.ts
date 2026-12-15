/** Dockside transfers between a port and a carrier's shared hold. */
import { hoursToMs } from '../../action/types';
import type { HandlerContext, ModuleSetupApi } from '../../kernel/module';
import { serviceSitesForFleet } from '../../state/fortress';
import type { Fleet, Planet, Squadron } from '../../state/gameState';
import {
  AIRCRAFT_LOAD_HOURS,
  aircraftLoadingCarrier,
  fleetHoldFree,
  hasMissiles,
  shuttleBayAt,
  squadronSize,
  stacksSize,
} from '../../state/shuttle';
import { requireOwnedStationaryFleet } from '../../util/fleet';

export function startAircraftLoading(
  h: HandlerContext,
  fleet: Fleet,
  port: Planet,
  squad: Squadron,
): void {
  if (fleet.battleId || fleet.assaultLanding || aircraftLoadingCarrier(h.state, port.id, squad.id))
    return h.reject('E_FLEET_BUSY');
  const count = squadronSize(squad);
  const volume = stacksSize(squad.units, h.ctx.data);
  if (volume > fleetHoldFree(h.state, fleet, h.ctx.data)) return h.reject('E_NO_CAPACITY');
  const doneAt = h.ctx.now + hoursToMs(h.ctx, AIRCRAFT_LOAD_HOURS);
  delete squad.hold;
  (fleet.aircraftLoading ??= []).push({
    from: port.id,
    squadronId: squad.id,
    count,
    volume,
    startAt: h.ctx.now,
    doneAt,
  });
  // The port and squadron survive a carrier merge. The claim follows the ships.
  h.schedule(doneAt, 'shuttle.load.done', { portId: port.id, squadronId: squad.id, owner: fleet.owner });
}

function moveSquadron(from: Fleet | Planet, to: Fleet | Planet, squad: Squadron): void {
  from.hangar = from.hangar!.filter((entry) => entry.id !== squad.id);
  delete squad.hold;
  (to.hangar ??= []).push(squad);
}

function board(h: HandlerContext, fleet: Fleet, port: Planet, squad: Squadron): void {
  moveSquadron(port, fleet, squad);
  h.emit('shuttle.loaded', {
    fleetId: fleet.id,
    planetId: port.id,
    squadronId: squad.id,
    count: squadronSize(squad),
    owner: fleet.owner,
  });
}

export function registerTransfers(api: ModuleSetupApi): void {
  const transfer = (
    action: { playerId: string; payload: unknown },
    h: HandlerContext,
  ): { fleet: Fleet; planet: Planet; squadronId: string } => {
    const p = action.payload as { fleetId?: string; squadronId?: string; planetId?: string };
    if (typeof p?.fleetId !== 'string' || typeof p?.squadronId !== 'string') {
      return h.reject('E_BAD_PAYLOAD');
    }
    const fleet = requireOwnedStationaryFleet(h, p.fleetId, action.playerId);
    const ports = serviceSitesForFleet(h.state, fleet).filter(
      (site) => site.owner === action.playerId,
    );
    if (!p.planetId && fleet.location && h.state.planets[fleet.location]?.owner !== action.playerId)
      return h.reject('E_FORBIDDEN');
    const planet = p.planetId
      ? ports.find((site) => site.id === p.planetId)
      : (ports.find((site) => site.id === fleet.location) ??
        ports.find((site) => shuttleBayAt(site, h.ctx.data) > 0));
    if (!planet) return h.reject('E_NO_PLANET');
    if (planet.owner !== action.playerId) return h.reject('E_FORBIDDEN');
    return { fleet, planet, squadronId: p.squadronId };
  };

  api.onAction('shuttle.load', (action, h) => {
    const { fleet, planet, squadronId } = transfer(action, h);
    const squad = planet.hangar?.find((entry) => entry.id === squadronId);
    if (!squad) return h.reject('E_NO_SQUADRON');
    if (!hasMissiles(squad, h.ctx.data)) return startAircraftLoading(h, fleet, planet, squad);
    if (stacksSize(squad.units, h.ctx.data) > fleetHoldFree(h.state, fleet, h.ctx.data))
      return h.reject('E_NO_CAPACITY');
    board(h, fleet, planet, squad);
  });

  api.on('shuttle.load.done', (event, h) => {
    const { portId, squadronId } = event.payload as { portId: string; squadronId: string };
    const fleet = aircraftLoadingCarrier(h.state, portId, squadronId);
    if (!fleet?.aircraftLoading?.length) return;
    const due = fleet.aircraftLoading.filter((claim) => claim.doneAt <= h.ctx.now);
    if (!due.length) return;
    fleet.aircraftLoading = fleet.aircraftLoading.filter((claim) => claim.doneAt > h.ctx.now);
    if (!fleet.aircraftLoading.length) delete fleet.aircraftLoading;
    if (fleet.movement || fleet.battleId || fleet.assaultLanding) return;
    const ports = serviceSitesForFleet(h.state, fleet);
    for (const claim of due) {
      const port = ports.find((site) => site.id === claim.from && site.owner === fleet.owner);
      const squad = port?.hangar?.find((entry) => entry.id === claim.squadronId);
      if (
        port &&
        squad &&
        stacksSize(squad.units, h.ctx.data) <= fleetHoldFree(h.state, fleet, h.ctx.data)
      )
        board(h, fleet, port, squad);
    }
  });

  api.on('fleet.departed', (event, h) => {
    const { fleetId } = event.payload as { fleetId: string };
    const fleet = h.state.fleets[fleetId];
    if (fleet) delete fleet.aircraftLoading;
  });

  api.onAction('shuttle.unload', (action, h) => {
    const { fleet, planet, squadronId } = transfer(action, h);
    const squad = fleet.hangar?.find((entry) => entry.id === squadronId);
    if (!squad) return h.reject('E_NO_SQUADRON');
    if (shuttleBayAt(planet, h.ctx.data) <= 0) return h.reject('E_NO_CAPACITY');
    moveSquadron(fleet, planet, squad);
    h.emit('shuttle.unloaded', {
      fleetId: fleet.id,
      planetId: planet.id,
      squadronId,
      count: squadronSize(squad),
      owner: fleet.owner,
    });
  });
}
