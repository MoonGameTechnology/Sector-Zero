import { airGroups, airGroupId, raidWing } from '../../decisions/academyAviation';
import {
  FAVOUR_BASE,
  buildStateFromMap,
  parseMatchMap,
  type GameData,
} from '../../packages/shared-core/src/index';
import type { AcademyAct } from '../../packages/protocol/src/training';
import { GUIDE_ASSAULT, GUIDE_TARGET } from '../../decisions/firstMatchGuide';
import {
  LANDING_TROOPS,
  LESSON_FLEET,
  LESSON_HOME,
  LESSON_RELAY,
} from '../../decisions/galacticLessons';
import type { SeatConfig } from './matchSetup';
import { TRADE_RIVAL, TRADE_START, tradeScenario } from '../../decisions/academyTrade';
import { EMPIRE_COLONIES, EMPIRE_GARRISON, EMPIRE_TROOPS } from '../../decisions/academyEmpire';
import {
  PIRATE_FLEET,
  RIVAL,
  RIVAL_FLEET,
  THIRD_OWN,
  THIRD_PIRATES,
  THIRD_RIVAL,
} from '../../decisions/academyThirdSide';
import {
  SPACE_FLEET_SIZE,
  SPACE_GUARD,
  SPACE_GUARD_SHIPS,
  SPACE_RAID,
  SPACE_RAID_SHIPS,
} from '../../decisions/academySpaceBattle';
import {
  SPIES_CREDITS,
  SPIES_FRIGATES,
  SPIES_GARRISON,
  SPIES_HOME_TROOPS,
  SPIES_SEED,
  SPY_ID,
} from '../../decisions/academySpies';

/** One map per operation. Only its opening stock is supplied; every subsequent change
 *  is made by the normal production, transport, combat or hero command. */
export function academyWorld(act: AcademyAct, seat: SeatConfig, data: GameData) {
  const landing = act === 'first-landing';
  const defense = act === 'hold-yard';
  const air = act === 'air-operation';
  const hero = act === 'flagship-support';
  const space = act === 'space-battle';
  const third = act === 'third-side';
  const spies = act === 'spies';
  const trade = act === 'trade';
  const empire = act === 'empire';
  const map = parseMatchMap({
    id: 'training-' + act,
    seed: spies ? SPIES_SEED : 'academy-' + act,
    edge: 'hull',
    techRules: {
      ruleset: 'main',
      starting: [
        'scout_design',
        ...(defense ? ['orbital_defense_grid', 'area_interception'] : []),
        ...(hero ? ['signal_corps', 'flagship_command'] : []),
        ...(trade ? ['frigate_design'] : []),
      ],
      exclude: [],
      dayGates: true,
    },
    slots: {
      pilot: {
        team: 'A',
        resources: trade
          ? TRADE_START
          : {
              credits: spies ? SPIES_CREDITS : 1800,
              metal: 1100,
              energy: 400,
              food: 200,
              microelectronics: 150,
            },
      },
    },
    players: {
      patrol: { name: 'Pirates', faction: 'pirates', npc: 'pirate' },
      ...(third ? { [RIVAL]: { name: 'Vega', faction: 'crimson' } } : {}),
      ...(trade ? { [TRADE_RIVAL]: { name: 'Vega', faction: 'crimson' } } : {}),
    },
    sectors: {
      ...(landing
        ? {
            [GUIDE_TARGET]: {
              position: { x: -3, y: 1 },
              kind: 'asteroid',
              terrain: 'asteroid_field',
              owner: null,
              garrison: [],
            },
          }
        : {}),
      [LESSON_HOME]: {
        position: { x: -58, y: 28 },
        kind: 'planet',
        planetType: 'terran',
        owner: 'pilot',
        buildings: [
          ...(air ? [{ type: 'spaceport' }] : []),
          { type: 'radar', level: defense ? 3 : 1 },
          { type: 'shipyard', level: 2 },
        ],
        garrison: [{ unit: 'militia', count: spies ? SPIES_HOME_TROOPS : LANDING_TROOPS }],
      },
      // ONB-25: four colonies round the capital (ids sort after the home world: the first one by id seeds the capital)
      // — with it, the five planets under control.
      ...(empire
        ? Object.fromEntries(
            EMPIRE_COLONIES.map((id, i) => [
              id,
              {
                position: [
                  { x: -110, y: -20 },
                  { x: -120, y: 70 },
                  { x: -60, y: 100 },
                  { x: -15, y: -30 },
                ][i]!,
                kind: 'planet',
                planetType: 'terran',
                owner: 'pilot',
                buildings: [],
                garrison: [],
              },
            ]),
          )
        : {}),
      [GUIDE_ASSAULT]: {
        position: air ? { x: 24, y: 3 } : defense ? { x: 72, y: -37 } : { x: 55, y: -32 },
        kind: 'planet',
        planetType: 'terran',
        owner: hero ? 'pilot' : 'patrol',
        buildings: defense || air ? [{ type: 'spaceport' }] : [],
        garrison: spies
          ? [{ unit: 'militia', count: SPIES_GARRISON }]
          : empire
            ? [{ unit: 'militia', count: EMPIRE_GARRISON }]
            : landing || air || third
              ? [{ unit: 'militia', count: 1 }]
              : [],
      },
      [LESSON_RELAY]: {
        position: air ? { x: 118, y: 116 } : { x: 34, y: 142 },
        buildings: air ? [{ type: 'radar' }] : [],
        kind: 'planet',
        planetType: 'terran',
        owner: defense || empire ? 'pilot' : third ? RIVAL : trade ? TRADE_RIVAL : 'patrol',
        garrison: act === 'first-landing' ? [{ unit: 'militia', count: 1 }] : [],
      },
    },
    fleets: empire
      ? {
          // ONB-25: the landing fleet waits at the outpost by the pirate border.
          [LESSON_FLEET]: {
            owner: 'pilot',
            location: LESSON_RELAY,
            units: [{ unit: 'frigate', count: 3, modules: ['cargo_bay'] }],
            landing: [{ unit: 'militia', count: EMPIRE_TROOPS }],
          },
        }
      : spies
        ? {
            // ONB-23: an empty landing fleet at home; the troops wait in the home garrison
            // until recon tells how many the pirate world needs.
            [LESSON_FLEET]: {
              owner: 'pilot',
              location: LESSON_HOME,
              units: [{ unit: 'frigate', count: SPIES_FRIGATES, modules: ['cargo_bay'] }],
            },
          }
        : third
          ? {
              // ONB-22: the pirates hold the world, Vega sets out against them at once, and the
              // player's landing fleet waits at home — at war with both until a peace is made.
              [LESSON_FLEET]: {
                owner: 'pilot',
                location: LESSON_HOME,
                units: [{ unit: 'frigate', count: THIRD_OWN, modules: ['cargo_bay'] }],
                landing: [{ unit: 'militia', count: LANDING_TROOPS }],
              },
              [PIRATE_FLEET]: {
                owner: 'patrol',
                location: GUIDE_ASSAULT,
                units: [{ unit: 'pirate_cruiser', count: THIRD_PIRATES }],
              },
              [RIVAL_FLEET]: {
                owner: RIVAL,
                location: LESSON_RELAY,
                units: [{ unit: 'frigate', count: THIRD_RIVAL }],
              },
            }
          : space
            ? {
                // ONB-21: one fleet over the limit of ten; the raid comes once it is split, the
                // guard waits at the pirate base for the counterattack.
                [LESSON_FLEET]: {
                  owner: 'pilot',
                  location: LESSON_HOME,
                  units: [{ unit: 'frigate', count: SPACE_FLEET_SIZE }],
                },
                [SPACE_RAID]: {
                  owner: 'patrol',
                  location: GUIDE_ASSAULT,
                  units: [{ unit: 'pirate_frigate', count: SPACE_RAID_SHIPS }],
                },
                [SPACE_GUARD]: {
                  owner: 'patrol',
                  location: GUIDE_ASSAULT,
                  units: [{ unit: 'pirate_cruiser', count: SPACE_GUARD_SHIPS }],
                },
              }
            : defense
              ? {
                  [LESSON_FLEET]: {
                    owner: 'pilot',
                    location: LESSON_RELAY,
                    units: [{ unit: 'frigate', count: 5, modules: ['point_defense_array'] }],
                  },
                }
              : hero
                ? {
                    [LESSON_FLEET]: {
                      owner: 'pilot',
                      location: GUIDE_ASSAULT,
                      units: [{ unit: 'frigate', count: 3 }],
                    },
                  }
                : {},
  });
  const s = buildStateFromMap(map, data, {
    slots: {
      pilot: {
        playerId: seat.id,
        name: seat.name,
        faction: seat.faction,
        heroes: hero ? ['commander'] : [],
      },
    },
  });
  s.mapId = map.id;
  // ONB-23: the pirate world stays in the fog — what its garrison is, the spy finds out.
  if (!spies)
    s.intel = {
      [seat.id]: [GUIDE_ASSAULT, LESSON_RELAY].map((target) => ({
        kind: 'planet',
        target,
        until: s.time + 7 * 86400000,
      })),
    };
  if (air) {
    s.planets[GUIDE_ASSAULT]!.hangar = [{ id: raidWing, units: [{ unit: 'bomber', count: 1 }] }];
    s.planets[LESSON_HOME]!.hangar = airGroups.map((unit) => ({
      id: airGroupId(unit),
      units: [{ unit, count: 1 }],
      ...(unit === 'landing_shuttle' ? { cargo: [{ unit: 'drop_infantry', count: 1 }] } : {}),
    }));
  }
  if (defense) {
    // The raid starts inside the outer radar ring, beyond visual identification.
    s.sight = { world: 50, fleet: 40, radarScale: 0.4 };
    s.planets[GUIDE_ASSAULT]!.hangar = [
      { id: 'academy-raid', units: [{ unit: 'bomber', count: 1 }] },
      { id: 'academy-salvo', units: [{ unit: 'cruise_missile', count: 3 }] },
    ];
  }
  if (third) {
    // Everyone is at war with everyone (the default pair stance); Vega, a bot, tracks
    // its favour toward the player, so an offered peace is accepted on the spot.
    (s as { approval?: Record<string, Record<string, number>> }).approval = {
      [RIVAL]: { [seat.id]: FAVOUR_BASE, patrol: 0 },
    };
  }
  if (spies) {
    // One spy resting in the capital: the roster is otherwise created on the first order.
    s.capital = { ...s.capital, [seat.id]: LESSON_HOME };
    s.spies = {
      ...s.spies,
      [seat.id]: [{ id: SPY_ID, gen: 1, state: 'rest', location: LESSON_HOME }],
    };
  }
  if (trade) return tradeScenario(s, seat.id);
  if (hero) {
    const commander = Object.values(s.heroes!)[0]!;
    commander.grade = 'main';
  }
  return s;
}
