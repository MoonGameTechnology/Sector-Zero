/** Local, text-free concept portraits. Build embeds WebP into the offline HTML/APK.
 * Never import this module into a map renderer: maps use shipShapes' native vectors.
 */
import type { GameData } from '../../packages/shared-core/src/index';
import { UNIT_SHAPE, type ShipShapeId } from '../../packages/client/src/shipShapes';
import { unitShape } from '../../packages/client/src/shipGlyphs';
import cruiseMissile from '../art/ships/cruise-missile.webp';
import shardMissile from '../art/ships/shard-missile.webp';
import nuclearMissile from '../art/ships/nuclear-missile.webp';
import fighter from '../art/ships/fighter.webp';
import scoutDrone from '../art/ships/scout-drone.webp';
import strikeCraft from '../art/ships/strike-craft.webp';
import frigate from '../art/ships/frigate.webp';
import cruiser from '../art/ships/cruiser.webp';
import flagshipCommand from '../art/ships/flagship-command.webp';
import flagshipAssault from '../art/ships/flagship-assault.webp';
import flagshipBastion from '../art/ships/flagship-bastion.webp';
import flagshipRaider from '../art/ships/flagship-raider.webp';
import dreadnought from '../art/ships/dreadnought.webp';
import transport from '../art/ships/transport.webp';
import dropship from '../art/ships/dropship.webp';
import station from '../art/ships/station.webp';
import scout from '../art/ships/scout.webp';
import heavyStriker from '../art/ships/heavy-striker.webp';
import picketFrigate from '../art/ships/picket-frigate.webp';
import heavyCruiser from '../art/ships/heavy-cruiser.webp';
import swarmScout from '../art/ships/swarm-scout.webp';
import swarmFlock from '../art/ships/swarm-flock.webp';
import swarmHunter from '../art/ships/swarm-hunter.webp';
import swarmDevourer from '../art/ships/swarm-devourer.webp';
import swarmSporeCarrier from '../art/ships/swarm-spore-carrier.webp';
import swarmDestroyer from '../art/ships/swarm-destroyer.webp';
import swarmMatriarch from '../art/ships/swarm-matriarch.webp';
import swarmLeviathan from '../art/ships/swarm-leviathan.webp';
import militia from '../art/units/militia.webp';
import dropInfantry from '../art/units/drop-infantry.webp';
import heavyInfantry from '../art/units/heavy-infantry.webp';
import specialForces from '../art/units/special-forces.webp';
import airborneIfv from '../art/units/airborne-ifv.webp';
import tank from '../art/units/tank.webp';
import garrison from '../art/units/garrison.webp';
import swarmLander from '../art/units/swarm-lander.webp';
import pirateSkiff from '../art/units/pirate-skiff.webp';
import pirateFrigate from '../art/units/pirate-frigate.webp';
import pirateCruiser from '../art/units/pirate-cruiser.webp';
import pirateBoarder from '../art/units/pirate-boarder.webp';
import pirateMarauder from '../art/units/pirate-marauder.webp';
import pirateTank from '../art/units/pirate-tank.webp';
import roadMine from '../art/units/road-mine.webp';

const PORTRAITS: Partial<Record<ShipShapeId, string>> = {
  fighter,
  strikeCraft,
  frigate,
  cruiser,
  dreadnought,
  flagshipCommand,
  flagshipAssault,
  flagshipBastion,
  flagshipRaider,
  transport,
  dropship,
  station,
  scout,
  heavyStriker,
  picketFrigate,
  heavyCruiser,
  swarmScout,
  swarmFlock,
  swarmHunter,
  swarmDevourer,
  swarmSporeCarrier,
  swarmDestroyer,
  swarmMatriarch,
  swarmLeviathan,
  pirateSkiff,
  pirateFrigate,
  pirateCruiser,
};

const MISSILE_PORTRAITS: Readonly<Record<string, string>> = {
  cruise_missile: cruiseMissile,
  shard_missile: shardMissile,
  nuclear_missile: nuclearMissile,
};

const GROUND_PORTRAITS: Readonly<Record<string, string>> = {
  militia,
  drop_infantry: dropInfantry,
  heavy_infantry: heavyInfantry,
  special_forces: specialForces,
  tank,
  airborne_ifv: airborneIfv,
  garrison,
  swarm_lander: swarmLander,
  pirate_boarder: pirateBoarder,
  pirate_marauder: pirateMarauder,
  pirate_tank: pirateTank,
};

/** The catalogue portrait of an entry, or '' when it has no picture (`portraitArt`). */
export function catalogPortraitHtml(
  kind: 'b' | 'u' | 'md',
  id: string,
  data: GameData,
  size: 'thumb' | 'portrait' = 'portrait',
  ownerFaction?: string,
): string {
  const art = portraitArt(kind, id, data, ownerFaction);
  if (!art) return '';
  // The adjacent localized title identifies the unit; the artwork adds no duplicate
  // screen-reader label and contains no language baked into its pixels.
  return `<span class="ship-art ship-art--${size}" data-ship-art="${art.key}" aria-hidden="true"><img src="${art.src}" alt="" width="768" height="512" loading="lazy" decoding="async" draggable="false"></span>`;
}

/** Which picture a catalogue entry shows: its key (`data-ship-art`, also the key of the
 * slot points in `decisions/slotCallouts.ts`) and source; undefined when it has none.
 * Orbital station art belongs to orbital buildings, never a new mobile unit.
 * The owner's faction picks the family, as on the map (`unitShape`): a Swarm-owned
 * cruiser is the Hunter; a catalog entry without an owner falls back to `def.faction`.
 */
export function portraitArt(
  kind: 'b' | 'u' | 'md',
  id: string,
  data: GameData,
  ownerFaction?: string,
): { key: string; src: string } | undefined {
  // The minelayer is equipment, not the metal-mine building or a mobile hull.
  // Until its catalogue entry is shipped, unknown module pages stay empty.
  const mine = kind === 'md' && (id === 'mine_layer' || id === 'rocket_mine_layer') && !!data.modules[id];
  const def = kind === 'u' ? data.units[id] : undefined;
  if (def?.warhead && MISSILE_PORTRAITS[id]) return { key: id, src: MISSILE_PORTRAITS[id] };
  // The unmanned drone has its own portrait; Swarm owners keep their faction art.
  if (def?.domain === 'space' && id === 'scout_drone' && (ownerFaction ?? def.faction) !== 'swarm') {
    return { key: 'scoutDrone', src: scoutDrone };
  }
  const shape = def
    ? def.domain !== 'space'
      ? undefined
      : (ownerFaction ?? def.faction) === 'swarm'
        ? unitShape(def, id, 'swarm')
        : UNIT_SHAPE[id]
    : kind === 'b' && data.buildings[id] && (id === 'metal_station' || id === 'starfort')
      ? 'station'
      : undefined;
  const ground = def?.domain === 'ground';
  const src = mine ? roadMine : ground ? GROUND_PORTRAITS[id] : shape && PORTRAITS[shape];
  if (!src) return undefined;
  return { key: mine ? 'roadMine' : ground ? id : shape!, src };
}
