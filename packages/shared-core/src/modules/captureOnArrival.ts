import type { GameModule, HandlerContext } from '../kernel/module';
import { getStance } from '../state/diplomacy';
import { isCapturable, requiresAssaultLanding } from '../state/sectorKind';
import { isMineFleet } from '../state/minefields';
import { isReconFleet } from '../state/recon';

/**
 * Capture-on-arrival (map-roadmap.md M2.2). A fleet that reaches an undefended,
 * uncontested **capturable** sector it doesn't own takes it on the spot — the
 * "walk-in" capture. This was a client-only convenience in the prototype
 * (`seizeSector`), so it never happened in multiplayer; as a kernel rule it now
 * runs server-side and applies identically in single-player and online.
 *
 * Skipped (these need a real assault — the combat module — or can't be owned):
 *   - defended: the sector has a live garrison (≥1 unit → assault only);
 *   - contested: an enemy fleet with units is also present;
 *   - not capturable: empty space (sector kind `capturable: false`);
 *   - owned by a non-hostile player: an ally's / at-peace world can't be seized
 *     for free — that needs a declared war first (same `war`-only gate combat's
 *     `isHostile` uses). Only a NEUTRAL (unowned) or an at-WAR world walks in.
 *
 * Planets always require an ordered troop landing, including empty neutral planets.
 * Other capturable provinces can still change hands when a fleet crosses them.
 *
 * Ordered AFTER combat in the module list, so a contested arrival starts its
 * battle first and the guards below then decline to capture.
 *
 * ROADS (owner decision 2026-09-23, `roads-roadmap.md` §0.2): a province is taken only
 * at its CAPTURE POINT — the world: arriving at it or passing through it. A fleet going
 * round the world by a side road (through the fork of its trail) does not take it — no
 * `fleet.transit` fires there — and neither does a fleet that stops on the province's
 * roads, at the fork included (`fleet.parked` is deliberately NOT listened to).
 *
 * RECON (owner decision 2026-10-16): a fleet of scouts only (`isReconFleet`) takes
 * nothing on arrival, whatever its hold carries. On duel-1 cheap scout runners decided
 * the match by walking into every empty province; a landing force aboard takes the world
 * by an assault landing instead (`combat.ts`, `assaultPlanet`).
 */

function tryCapture(h: HandlerContext, payload: unknown): void {
  const { fleetId, at } = (payload ?? {}) as { fleetId?: string; at?: string };
  if (typeof fleetId !== 'string' || typeof at !== 'string') return;
  const fleet = h.state.fleets[fleetId];
  const planet = h.state.planets[at];
  if (!fleet || !planet || planet.owner === fleet.owner) return;
  if (requiresAssaultLanding(planet) || !isCapturable(h.ctx.data, planet)) return;
  if (planet.owner !== null && getStance(h.state, fleet.owner, planet.owner) !== 'war') return;
  if (planet.garrison.some((s) => s.count > 0)) return; // ≥1 garrison unit → assault only
  if (isReconFleet(fleet, h.ctx.data)) return; // разведчик провинцию не берёт
  // Мина захвату не мешает (решение владельца 2026-09-30): она не гарнизон, а ловушка.
  const contested = Object.values(h.state.fleets).some(
    (g) => g.owner !== fleet.owner && g.location === at && g.units.some((u) => u.count > 0) &&
      !isMineFleet(g, h.ctx.data),
  );
  if (contested) return;
  const from = planet.owner;
  planet.owner = fleet.owner;
  // `from` — как у захвата в бою: память фактов (`missionFacts`) по нему знает, что мир
  // был потерян прежним владельцем, а не просто занят с нуля.
  h.emit('planet.captured', { planetId: at, owner: fleet.owner, from, via: 'arrival' });
}

export const captureOnArrivalModule: GameModule = {
  id: 'capture-on-arrival',
  // 0.3.0: мина захвату не мешает (SM-3.6).
  // 0.4.0: флот из одних разведчиков прилётом не берёт.
  version: '0.5.0',
  setup(api) {
    api.on('fleet.arrived', (event, h) => tryCapture(h, event.payload));
    api.on('fleet.transit', (event, h) => tryCapture(h, event.payload));
  },
};
