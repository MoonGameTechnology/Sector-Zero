// Explicit atlas coordinates, in row order. Reordering the game catalog must not change faces.
const atlases = {
  corporate: { columns: 4, rows: 3, ids: [
    'corp_barrier', 'corp_impulse', 'corp_prism', 'corp_vector',
    'corp_beacon', 'corp_cascade', 'corp_carapace', 'corp_orion',
    'corp_flux', 'corp_echo', 'corp_sphere', 'corp_zenith',
  ] },
  material: { columns: 4, rows: 2, ids: [
    'ferroalloys', 'technical_composites', 'control_circuits', 'energy_cells',
    'technology_archives', 'construction_blocks', 'engineering_kits', 'command_cores',
  ] },
  module: { columns: 6, rows: 5, ids: [
    'cargo_bay', 'repair_bay', 'radar_module', 'compact_radar', 'long_range_optics', 'ion_engine',
    'targeting_array', 'intercept_turret', 'ablative_plating', 'shield_booster', 'point_defense_array', 'void_shield_i',
    'void_shield_ii', 'void_shield_iii', 'swarm_brood_chamber', 'leviathan_brood', 'swarm_intercept_veil', 'siege_platform',
    'tractor_beam', 'salvage_rig', 'repair_tender', 'mine_layer', 'rocket_mine_layer', 'cloak_field',
    'station_battery_1', 'station_battery_2', 'station_battery_3',
  ] },
  skill: { columns: 7, rows: 7, ids: [
    'pursuit', 'corridor', 'annihilate', 'rally', 'scan', 'recall', 'bulwark',
    'boarding_translocation', 'diplomatic_landing', 'warp_jump', 'decoy_signal', 'hive_call', 'devour', 'vanguard_impulse',
    'rally_beacon', 'convoy_impulse', 'wreck_optics', 'wreck_guns', 'wreck_cutters', 'wreck_barrels', 'wreck_mastery_salvage',
    'wreck_mastery_guns', 'asteroid_pilot', 'field_lab', 'ballistic_model', 'swarm_instinct', 'neural_lace', 'overclocked_helm',
    'corridor_sustained', 'corridor_open', 'void_attunement', 'psi_veil', 'psi_weak_points', 'psi_evasion', 'fleet_uplink',
    'void_translocator', 'false_echo', 'wreck_rig', 'wreck_battery', 'wreck_shears', 'wreck_foundry', 'wreck_mastery',
    'command_relay', 'command_grid', 'asteroid_navigation',
  ] },
  scientist: { columns: 4, rows: 2, ids: [
    'void_admiral', 'polymath', 'overseer', 'bastion_marshal',
    'wing_commodore', 'ordnance_savant', 'industrial_architect', 'viceroy',
  ] },
};

export function collectionArt(kind: keyof typeof atlases, id: string): string {
  const { columns, rows, ids } = atlases[kind];
  const index = ids.indexOf(id);
  if (index < 0) return '';
  const x = 100 * (index % columns) / (columns - 1);
  const y = 100 * Math.floor(index / columns) / (rows - 1);
  return `<span aria-hidden="true" class="collection-art art-${kind}" style="background-size:${columns * 100}% ${rows * 100}%;background-position:${x}% ${y}%"></span>`;
}

/** Rows keep their localized names when an older client has no art for a new material. */
export const materialArt = (id: string): string => collectionArt('material', id);
