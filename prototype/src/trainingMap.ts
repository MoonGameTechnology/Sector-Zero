import { isAcademyAct } from '../../packages/protocol/src/training';
import { academyWorld } from './academyMap';
import {
  buildStateFromMap,
  parseMatchMap,
  type GameData,
} from '../../packages/shared-core/src/index';
import { GUIDE_TARGET, GUIDE_ASSAULT } from '../../decisions/firstMatchGuide';
import { LESSON_FLEET, LESSON_HOME, type GalacticLesson } from '../../decisions/galacticLessons';
import type { SeatConfig } from './matchSetup';

const layouts = {
  navigation: [
    [-90, 45],
    [76, -55],
    [82, 135],
  ],
  mining: [
    [-85, 88],
    [40, -35],
    [-125, -130],
  ],
  science: [
    [0, 0],
    [140, -82],
    [-120, -106],
  ],
  shipyard: [
    [0, 0],
    [135, 60],
    [-65, 150],
  ],
  combat: [
    [-75, 60],
    [82, -60],
    [-100, -128],
  ],
  docking: [
    [-95, -32],
    [74, 49],
    [90, -136],
  ],
  sortie: [
    [-48, 25],
    [48, -27],
    [80, 120],
  ],
  missile: [
    [-65, 25],
    [86, -62],
    [268, 100],
  ],
  transport: [
    [-100, 42],
    [92, -40],
    [55, 152],
  ],
  assault: [
    [-105, -50],
    [60, 42],
    [-105, 120],
  ],
} as const;
const militia = (count: number) => [{ unit: 'militia', count }];

export function trainingWorld(id: GalacticLesson, seat: SeatConfig, data: GameData) {
  if (isAcademyAct(id)) return academyWorld(id, seat, data);
  const [base, objective, landmark] = layouts[id];
  const pos = ([x, y]: readonly [number, number]) => ({ x, y });
  const asteroid = id === 'navigation' || id === 'mining';
  const airbase = id === 'sortie' || id === 'missile';
  const hostile = airbase || id === 'combat' || id === 'assault';
  const carrier = id === 'transport' || id === 'assault';
  const target = asteroid ? GUIDE_TARGET : GUIDE_ASSAULT;
  const home = LESSON_HOME;
  const start = id === 'docking' || id === 'assault' ? target : home;
  const yard = id === 'docking' || id === 'shipyard';
  const techs = ['scout_design', ...(id === 'shipyard' ? ['frigate_design'] : [])];
  const map = parseMatchMap({
    id: 'training-' + id,
    seed: 'training-' + id,
    edge: 'hull',
    techRules: { ruleset: 'main', starting: techs, exclude: [], dayGates: true },
    slots: {
      pilot: {
        team: 'A',
        resources: { credits: 600, metal: 500, energy: 120, food: 100, microelectronics: 100 },
      },
    },
    players: hostile ? { patrol: { name: 'Pirates', faction: 'pirates', npc: 'pirate' } } : {},
    sectors: {
      [home]: {
        position: pos(base),
        kind: 'planet',
        planetType: 'terran',
        owner: 'pilot',
        buildings: [
          { type: 'radar' },
          ...(yard ? [{ type: 'shipyard', level: 2 }] : []),
          ...(airbase ? [{ type: 'spaceport' }] : []),
        ],
        garrison: militia(carrier ? 12 : 3),
      },
      [target]: {
        position: pos(objective),
        kind: asteroid ? 'asteroid' : 'planet',
        ...(asteroid ? { terrain: 'asteroid_field' } : { planetType: 'terran' }),
        owner: hostile
          ? 'patrol'
          : ['mining', 'transport', 'docking'].includes(id)
            ? 'pilot'
            : null,
        buildings: id === 'missile' ? [{ type: 'radar' }] : [],
        garrison: id === 'sortie' || id === 'assault' ? militia(2) : [],
      },
      relay: {
        position: pos(landmark),
        kind: id === 'missile' ? 'planet' : 'nebula',
        ...(id === 'missile'
          ? { owner: 'patrol', planetType: 'terran', buildings: [{ type: 'radar' }] }
          : { terrain: 'nebula' }),
      },
    },
    fleets: {
      ...(carrier || ['navigation', 'combat', 'docking'].includes(id)
        ? {
            [LESSON_FLEET]: {
              owner: 'pilot',
              location: start,
              units: [
                {
                  unit: carrier ? 'shuttle_carrier' : 'frigate',
                  count: id === 'combat' || id === 'docking' ? 4 : 1,
                },
              ],
              landing: id === 'assault' ? militia(8) : [],
            },
          }
        : {}),
      ...(id === 'combat'
        ? {
            lesson_patrol: {
              owner: 'patrol',
              location: target,
              units: [{ unit: 'scout', count: 1 }],
            },
          }
        : {}),
    },
  });
  const s = buildStateFromMap(map, data, {
    slots: { pilot: { playerId: seat.id, name: seat.name, faction: seat.faction } },
  });
  s.mapId = map.id;
  // The exercise briefing identifies its objectives through the normal intel projection.
  const contacts = id === 'missile' ? [target, 'relay'] : [target];
  s.intel = {
    [seat.id]: contacts.map((target) => ({
      kind: 'planet',
      target,
      until: s.time + 7 * 86_400_000,
    })),
  };
  if (id === 'docking') s.fleets[LESSON_FLEET]!.units[0]!.hp = data.units.frigate!.stats.hp! * 3;
  if (airbase)
    s.planets[home]!.hangar =
      id === 'sortie'
        ? [{ id: 'lesson-wing', units: [{ unit: 'bomber', count: 2 }] }]
        : [{ id: 'lesson-missile', units: [{ unit: 'cruise_missile', count: 2 }] }];
  return s;
}
