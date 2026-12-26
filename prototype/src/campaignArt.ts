/** Artwork for plot locations with no economic planet class. Only resolve a skin
 * after identification. Artwork never changes movement, resources or classification. */
const skins: Record<string, string> = {
  relay: 'crystalline',
  biopit: 'gas_giant',
  brood_yard: 'infected_system',
  nest: 'infected_system',
  north_gate: 'fortress_world',
  quarantine: 'irradiated',
  biofarm_w: 'infected_system',
  biofarm_e: 'infected_system',
  beachhead: 'barren',
  hive: 'infected_system',
  south_camp: 'barren',
  west_colony: 'oceanic',
  covenant_hold: 'fortress_world',
  spire: 'relic_world',
  hollow: 'gas_giant',
  spore_gate: 'infected_system',
  bridge_w: 'crystalline',
  ally_base: 'oceanic',
  focus_west: 'infected_system',
  focus_east: 'infected_system',
  focus_center: 'infected_system',
  hideout: 'gas_giant',
  free_colony: 'oceanic',
  ally_camp: 'terran',
  north_foundry: 'volcanic',
  west_foundry: 'irradiated',
  rampart: 'fortress_world',
  complex: 'relic_world',
};
export const campaignMap = (id: string | undefined) => /^pve-[1-6]$/.test(id ?? '');
export function campaignSurface(map: string | undefined, id: string, type: string | undefined) {
  return type ?? (campaignMap(map) ? skins[id] : undefined);
}
export function campaignLandmarks(
  map: string | undefined,
  nodes: readonly { id: string }[],
  seeds: readonly { kind?: string }[],
) {
  if (!campaignMap(map)) return [];
  const marks: { at: string; labelKey: string }[] = [];
  for (const [i, n] of nodes.entries()) {
    const kind = seeds[i]?.kind;
    if (kind === 'dead_world' && !marks.some((m) => m.labelKey === 'data.shard-crown'))
      marks.push({ at: n.id, labelKey: 'data.shard-crown' });
    if (kind === 'rift' && !marks.some((m) => m.labelKey === 'data.spatial-scar'))
      marks.push({ at: n.id, labelKey: 'data.spatial-scar' });
  }
  return marks;
}
