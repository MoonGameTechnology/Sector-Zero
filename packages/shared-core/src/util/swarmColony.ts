import type { GameData } from '../data/schemas';
import type { GameState, Planet, ResourceBag, UnitStack } from '../state/gameState';
import { recalled } from '../state/swarmRecall';
import { fleetHolder, knowledgeOf, planetHolder, swarmNet, type SwarmNetView } from './swarmNet';
import { canAfford, payCost } from './treasury';

type Colony = NonNullable<GameState['swarmColony']>;

function alive(world: Planet | undefined, type: string): boolean {
  return !!world?.buildings.some((b) => b.type === type && b.hp > 0);
}

/** Snapshot the map's original industrial sites on a new campaign, never on restore. */
export function seedColony(state: GameState, data: GameData): void {
  if (!/^pve-[1-6]$/.test(state.mapId ?? '') || state.swarmColony) return;
  const owner = Object.keys(state.players).sort().find((id) => state.players[id]?.faction === 'swarm');
  if (!owner) return;
  const sites = (type: string): string[] => Object.keys(state.planets).sort()
    .filter((id) => state.planets[id]?.owner === owner && alive(state.planets[id], type));
  // The introductory chapter has a single nursery instead of a mature hive.
  const heart = sites(state.mapId === 'pve-1' ? 'biomass_pit' : 'swarm_hive')[0];
  if (!heart) return;
  state.swarmColony = { owner, heart, pits: sites('biomass_pit'), synapses: sites('swarm_synapse') };
  const organic = (st: UnitStack): UnitStack => {
    if (data.units[st.unit]?.faction === 'swarm') return st;
    const unit = data.units[st.unit]?.domain === 'ground' ? 'swarm_lander'
      : st.unit === 'scout_drone' ? 'swarm_relay_small'
      : st.unit === 'cruiser' ? 'swarm_brood_mother' : 'swarm_hunter';
    return { unit, count: st.count };
  };
  for (const f of Object.values(state.fleets)) {
    if (f.owner !== owner) continue;
    f.units = f.units.map(organic);
    if (f.landing) f.landing = f.landing.map(organic);
  }
  for (const p of Object.values(state.planets)) {
    if (p.owner === owner) p.garrison = p.garrison.map(organic);
  }
}

function heartAlive(state: GameState, colony: Colony): boolean {
  const p = state.planets[colony.heart];
  return p?.owner === colony.owner && alive(p, state.mapId === 'pve-1' ? 'biomass_pit' : 'swarm_hive');
}

/** Per hour. Divide by original sites so losing one cannot improve the others.
 * Economy settlement still handles elapsed time, bombardment and surface battles. */
export function colonyIncome(state: GameState, planetId: string, base: ResourceBag): ResourceBag {
  const c = state.swarmColony;
  const p = state.planets[planetId];
  if (!c || !p || p.owner !== c.owner) return base;
  const heart = planetId === c.heart && heartAlive(state, c);
  const pit = c.pits.includes(planetId) && alive(p, 'biomass_pit') ? 1 / c.pits.length : 0;
  const synapse = c.synapses.length === 0 ? Number(heart)
    : c.synapses.includes(planetId) && alive(p, 'swarm_synapse') ? 1 / c.synapses.length : 0;
  return {
    biomass: (heart ? 32 : 0) + 174 * pit,
    metal: (heart ? 30 : 0) + 80 * pit + 40 * synapse,
    microelectronics: (heart ? 6 : 0) + 26 * synapse,
    energy: (heart ? 12 : 0) + 4 * synapse,
  };
}

export function nursery(state: GameState, c: Colony): string | undefined {
  // An established pit with its own data center can launch locally. Loss of
  // the primary hive still halves its throughput. Never use a captured rock.
  const forward = c.pits.find((id) => {
    const p = state.planets[id];
    return p?.owner === c.owner && alive(p, 'biomass_pit') && alive(p, 'swarm_datacenter');
  });
  if (forward) return forward;
  if (heartAlive(state, c)) return c.heart;
  return c.pits.find((id) =>
    state.planets[id]?.owner === c.owner && alive(state.planets[id], 'biomass_pit'));
}

/** Stockpiling doesn't make a hive immune to interdiction during incubation. */
function capacity(state: GameState, c: Colony, view: SwarmNetView, site: string, wave: number): number {
  const working = (ids: string[], type: string): number => ids.length === 0 ? 1 :
    ids.filter((id) => state.planets[id]?.owner === c.owner && alive(state.planets[id], type)).length / ids.length;
  const supply = Math.min(working(c.pits, 'biomass_pit'), working(c.synapses, 'swarm_synapse'));
  const center = planetHolder(site);
  const linked = Object.values(state.fleets).some((f) =>
    f.owner === c.owner && f.units.some((u) => u.unit === 'swarm_relay' && u.count > 0)
    && view.powered.has(fleetHolder(f.id)) && view.partOf.get(fleetHolder(f.id)) === view.partOf.get(center));
  // An isolated relay next to the nursery cannot substitute for a broken
  // link to the hive. After its destruction, surviving pits coordinate locally.
  const hive = heartAlive(state, c);
  const connected = !hive || view.partOf.get(center) === view.partOf.get(planetHolder(c.heart));
  const command = !view.powered.has(center) ? 0.5 : linked && connected ? 1 : 0.75;
  return Math.floor(wave * (hive ? 1 : 0.5) * (0.5 + 0.5 * supply) * command);
}

function formation(armored: boolean, n: number, landers: number, spines = false): { units: UnitStack[]; landing: UnitStack[] } {
  // Heavy contacts shift escort biomass into a second high-attack matriarch.
  const units: UnitStack[] = [{ unit: 'swarm_brood_mother', count: n, modules: ['swarm_brood_chamber'] }];
  units.push(armored ? { unit: 'swarm_brood_mother', count: n, ...(spines ? { modules: ['swarm_spine'] } : {}) } : { unit: 'swarm_hunter', count: 2 * n });
  return { units, landing: [{ unit: 'swarm_lander', count: landers * n }] };
}

function bill(data: GameData, units: UnitStack[]): ResourceBag {
  const cost: ResourceBag = {};
  for (const st of units) {
    for (const bag of [data.units[st.unit]!.cost, ...(st.modules ?? []).map((id) => data.modules[id]!.cost)]) {
      for (const [res, amount] of Object.entries(bag)) cost[res] = (cost[res] ?? 0) + amount * st.count;
    }
  }
  return cost;
}

const escort = (): UnitStack => ({ unit: 'swarm_relay_small', count: 1 });

/** Both the driver and reducer check local evidence. Only the driver sets
 * a recall window. A disconnected component cannot lend its observations. */
export function heavyContacts(state: GameState, data: GameData, site: string, window: number | null, now = state.time): boolean {
  const c = state.swarmColony;
  if (!c || !state.swarmNet || !state.swarmMemory) return false;
  const { known } = knowledgeOf(state, data, c.owner, planetHolder(site), now);
  return recalled(state.swarmMemory, 'heavy', window, known) >= 2;
}

/** Protect up to three groups from on-board growth in the final four
 * cycles. The money remains in the same purse. A lost nursery releases it. */
export function broodReserve(state: GameState, data: GameData, now: number): number {
  const c = state.swarmColony;
  const p = state.pve;
  if (!c || !p || p.waveNumber < p.totalWaves - 4 || p.waveNumber >= p.totalWaves ||
      c.brood?.wave === p.totalWaves) return 0;
  const site = nursery(state, c);
  if (!site) return 0;
  const n = Math.min(3, capacity(state, c, swarmNet(state, data, c.owner, now), site, p.totalWaves));
  if (!n) return 0;
  const armored = c.armoredSite === site;
  const group = formation(armored, n, 2, armored && !!data.modules.swarm_spine);
  return bill(data, [...group.units, ...group.landing, escort()]).biomass ?? 0;
}

/** A single paid cohort at a specific site. No debt, no future income, no refunds. */
export function incubate(state: GameState, data: GameData, wave: number, fullStrength: boolean, now: number): void {
  const c = state.swarmColony;
  if (!c || c.brood) return;
  const site = nursery(state, c);
  if (!site) return;
  const view = swarmNet(state, data, c.owner, now);
  // Same prices and sources. The regular colony commits fewer groups.
  const planned = fullStrength ? wave : Math.ceil(wave * 0.75);
  const limit = capacity(state, c, view, site, planned);
  const armored = c.armoredSite === site && heavyContacts(state, data, site, null, now);
  const purse = state.players[c.owner]!.resources;
  // The introductory nursery sends a smaller initial landing party on
  // regular difficulty. Its chambers can still grow reinforcements en route.
  const landers = !fullStrength && state.mapId === 'pve-1' ? 1 : 2;
  const spines = armored && !!data.modules.swarm_spine;
  const { units, landing } = formation(armored, 1, landers, spines);
  const group = [...units, ...landing];
  const first = bill(data, [...group, escort()]);
  if (!limit || !canAfford(purse, first)) return;
  payCost(purse, first);
  const extra = bill(data, group);
  let groups = 1;
  while (groups < limit && canAfford(purse, extra)) {
    payCost(purse, extra);
    groups++;
  }
  c.brood = { wave, site, groups, planned, armored, landers, ...(spines ? { spines } : {}) };
}

export function hatch(state: GameState, data: GameData, wave: number, now: number) {
  const c = state.swarmColony;
  const batch = c?.brood;
  if (!c || !batch || batch.wave !== wave) return;
  delete c.brood;
  // Site preference only applies when paying. Recheck this site and its
  // capacity, even if a different nursery has become preferable since then.
  const site = state.planets[batch.site];
  const pit = c.pits.includes(batch.site) && site?.owner === c.owner && alive(site, 'biomass_pit');
  if (!pit && !(batch.site === c.heart && heartAlive(state, c))) return;
  const net = swarmNet(state, data, c.owner, now);
  const groups = Math.min(batch.groups, capacity(state, c, net, batch.site, batch.planned));
  if (groups === 0) return;
  const { units, landing } = formation(batch.armored, groups, batch.landers, batch.spines);
  units.push(escort());
  return { site: batch.site, units, landing };
}
