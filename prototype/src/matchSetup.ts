import { GRADUATION_MAP } from '../../decisions/academyGraduation';
import { graduationSetup } from './graduationSetup';
import { attachJunctions } from './galaxyGenerator';
import { trainingWorld } from './trainingMap';
import type { GalacticLesson } from '../../decisions/galacticLessons';
import { seedCapitols } from '../../packages/shared-core/src/state/capitol';
/**
 * Match setup — seat/setup config types and `newGame`, the pure builder that
 * turns a `SetupConfig` into a playable `GameState`. Extracted from `game.ts`
 * (REFP-20): depends on `map.ts`/`formations.ts`/`heroes.ts`/
 * `ships.ts`/`economy.ts` (all already extracted) + `gameData.ts` + core
 * shared-core helpers. `player`/`fleet`/`ARCHETYPE_OF_GRADE` were private
 * `game.ts` helpers used only by `newGame` — moved here with it rather than
 * exported from `game.ts` for a single caller. `game.ts` imports the public
 * surface for internal use (`main.ts`'s menu flow, netserver seating) and
 * re-exports it unchanged.
 */
import {
  applyHeroSkillPreset,
  type HeroSkillPresets,
  createInitialState,
  buildStateFromMap,
  matchStart,
  deriveRoads,
  factionStart,
  NEUTRAL_PLANET_MILITIA,
  neutralSector,
  shareRoadNetwork,
  pairKey,
  type DiplomaticStance,
  type GameState,
  type Hero,
  type Planet,
  type Player,
  type Fleet,
  FAVOUR_BASE,
  seedTeamCoalitions,
} from '../../packages/shared-core/src/index';
import { data } from './gameData';
import { botCouncil } from './botCouncil';
import { SECTOR_TYPES, START_CANDIDATES } from './map';
import { fixedSideMode, isFrontier, isCurrentMap, mapPreset, teamForStart, type MapId } from './mapCatalog';
import { DEFAULT_HEROES, heroSlots, type HeroGrade, type HeroLoadout } from './heroes';
import { DEFAULT_SHIP_LOADOUTS, type ShipLoadout } from './ships';
import { hpOfLevel } from './economy';

/** Menu grade → core hero archetype: the four default roster heroes ARE the four
 *  catalog archetypes (Командир/Разрушитель/Авангард/Страж), so the grade doubles as
 *  the archetype key when the roster rides into the match as core hero instances. */
const ARCHETYPE_OF_GRADE: Record<HeroGrade, string> = {
  main: 'commander',
  legendary: 'ravager',
  rare: 'vanguard',
  common: 'warden',
};

function player(
  id: string,
  name: string,
  faction: string,
  resources: Record<string, number>,
  ai = false,
): Player {
  return { id, name, faction, status: 'active', resources, ...(ai ? { ai: true } : {}) };
}

function fleet(
  id: string,
  owner: string,
  location: string,
  units: Array<[string, number]>,
  landing: Array<[string, number]>,
): Fleet {
  return {
    id,
    owner,
    location,
    movement: null,
    units: units.map(([unit, count]) => ({ unit, count })),
    landing: landing.map(([unit, count]) => ({ unit, count })),
    traits: [],
  };
}

/** A seat in a match: who spawns where, and whether the AI drives it. Up to 10. */
export interface SeatConfig {
  id: string;
  name: string;
  faction: string;
  start: string; // a START_CANDIDATES world id
  ai: boolean;
  /** Team side for a team battle (e.g. 'A' / 'B'). Seats sharing a team start ALLIED;
   *  across teams they start at WAR. Absent on every seat ⇒ free-for-all (all pairs
   *  seeded at peace, the classic skirmish). Mirrors the core map's slot `team`. */
  team?: string;
}
export interface SetupConfig {
  trainingLesson?: GalacticLesson;
  mapId?: MapId;
  /** Режим партии (`data.modes`) — «во что играем»: `standard`, `pve_waves`, `duel`,
   *  `team_*`. НЕ путать с `NetworkMatchMode` ниже: тот описывает РАССАДКУ («кто за
   *  столом»), а этот — правила, которые резолвит `resolveMatchConfig`. Пишется в
   *  состояние, потому что пережить рестарт режим обязан вместе с миром (BRW-0).
   *  Отсутствует ⇒ партия без режима: базовые правила, и лента честно молчит. */
  modeId?: string;
  seats: SeatConfig[];
  /** RNG seed of the match. Absent → the historical fixed 'prototype-1'. Self-play
   *  (M4) varies it per run — with the fixed seed an identical setup plays out
   *  identically every time (the determinism the core guarantees). */
  seed?: string;
  layoutSeed?: string;
  /** The human player's chosen research-leader council — up to 2 scientist ids from
   *  `data.scientists`, picked BEFORE the start-point at setup (a start consecration,
   *  GDD §5.2). Absent → the command leader «overseer» by default. */
  scientists?: string[];
  /** The player's hero roster (up to 3 loadouts), composed in the main menu. Absent →
   *  DEFAULT_HEROES. In-match instances / capital / respawn land in a later phase. */
  heroes?: HeroLoadout[];
  heroSkillPresets?: HeroSkillPresets;
  /** The player's ship blueprints — a module loadout per hull class (the "Верфь"
   *  designer). Frozen at session start (GDD §2). Absent → DEFAULT_SHIP_LOADOUTS. */
  ships?: ShipLoadout[];
}

/** Default solo skirmish: you (p1) vs one AI (p2), at two of the start candidates. */
export const DEFAULT_SETUP: SetupConfig = {
  seats: [
    { id: 'p1', name: 'Azure Compact', faction: 'azure', start: START_CANDIDATES[0]!, ai: false },
    { id: 'p2', name: 'Crimson Hegemony', faction: 'crimson', start: START_CANDIDATES[1]!, ai: true },
  ],
};

/**
 * Что раздаёт переменная `TEAMS` прото-хосту — РАСКЛАД КРЕСЕЛ, а не «правила партии».
 *
 * Пять командных форматов (PVE-1.1) описывают ЧИСЛО сторон и людей в них; `ffa` — стол
 * без сторон; `pve` — свой расклад, двое людей против одного сильного бота. Последний
 * назван по цели, а не по форме, и это единственная запись такого рода: волны Роя — это
 * НЕ здесь, а `modeId: 'pve_waves'` из `data/modes.json` (PVE-0.1/4). Две разные вещи с
 * похожим именем: тут «кто за столом», там «во что играем».
 */
export type NetworkMatchMode = 'ffa' | '1v1' | '2v2' | '3v3' | '4v4' | '5v5' | 'pve';

/** Форматы со сторонами: половина кресел за A, половина за B. */
const TEAM_MODES = ['1v1', '2v2', '3v3', '4v4', '5v5'] as const;
type TeamMatchMode = (typeof TEAM_MODES)[number];

/**
 * Стартовые миры по формату, индексами в `START_CANDIDATES`.
 *
 * Каталог обходит периметр ПО ЧАСОВОЙ СТРЕЛКЕ, поэтому соседние индексы — соседние
 * миры, а сдвиг на половину круга (+5 из десяти) — противоположная сторона доски.
 * Отсюда правило: сторона занимает дугу подряд, а вторая — диаметрально ей отвечающую.
 * Союзники стартуют рядом (иначе союз — только подпись, помогать некому), соперники
 * далеко. `2v2` и `5v5` оставлены ровно теми, что были: их расклад уже роздан игрокам.
 */
const TEAM_STARTS: Record<TeamMatchMode, number[]> = {
  '1v1': [9, 4],
  '2v2': [9, 8, 3, 4],
  '3v3': [9, 8, 7, 4, 3, 2],
  '4v4': [9, 8, 7, 6, 4, 3, 2, 1],
  '5v5': START_CANDIDATES.map((_, i) => i),
};

const NETWORK_HOUSES = [
  { name: 'Azure Compact', faction: 'azure' },
  { name: 'Crimson Hegemony', faction: 'crimson' },
  { name: 'Amber Concord', faction: 'amber' },
  { name: 'Violet Ascendancy', faction: 'violet' },
] as const;

/** Дома, которые игра РЕАЛЬНО сажает за стол, в порядке рассадки.
 *  Единственный источник этого факта: до CONV-12b харнес замера (`selfplay.mjs`) брал
 *  набор фракций из `Object.keys(data.factions)`, то есть из КАТАЛОГА. Пока в каталоге
 *  лежали ровно эти четыре, оба списка совпадали и расхождение было невидимым; первая
 *  же фракция, заведённая в данных, но не посаженная за стол, увела бы замер мерить
 *  игру, в которую никто не играет. */
export const PLAYABLE_FACTIONS: readonly string[] = NETWORK_HOUSES.map((h) => h.faction);

/** House of seat `i`: the four houses cycle, later rounds get a numeral (`II`, `III`). */
function networkHouse(i: number): { name: string; faction: string } {
  const house = NETWORK_HOUSES[i % NETWORK_HOUSES.length]!;
  const cycle = Math.floor(i / NETWORK_HOUSES.length) + 1;
  const suffix = cycle === 1 ? '' : cycle === 2 ? ' II' : cycle === 3 ? ' III' : ` ${cycle}`;
  return { name: `${house.name}${suffix}`, faction: house.faction };
}

const NETWORK_MODES: readonly NetworkMatchMode[] = ['ffa', ...TEAM_MODES, 'pve'];

export function parseNetworkMatchMode(value: string | undefined): NetworkMatchMode {
  // Пусто — это «не задано», а не «неизвестный режим»: в `.env` докер-компоуза
  // незаполненная переменная приезжает ПУСТОЙ СТРОКОЙ, и хост отказывался стартовать
  // там, где `deploy/README.md` обещает FFA. Незаданное значение никогда не должно
  // ронять процесс — падать положено на ОШИБОЧНОМ, а его видно по тексту.
  const raw = (value ?? '').trim();
  if (raw === '') return 'ffa';
  const mode = NETWORK_MODES.find((m) => m === raw);
  if (mode) return mode;
  throw new Error(`TEAMS must be one of ${NETWORK_MODES.join(', ')}, got: ${raw}`);
}

/** Claimable human chairs for the game server. Empty chairs are driven by server AI. */
export function networkSeats(mode: NetworkMatchMode = 'ffa', mapId: MapId = 'nexus'): SeatConfig[] {
  const START_CANDIDATES = mapPreset(mapId).starts;
  // Published maps own their capacity and sides; TEAMS applies only to legacy maps.
  if (isCurrentMap(mapId)) {
    return START_CANDIDATES.map((start, i) => ({
      id: `p${i + 1}`,
      ...networkHouse(i),
      start,
      ai: false,
      ...(mapId === 'duel-1' ? { team: i === 0 ? 'A' : 'B' }
        : fixedSideMode(mapId) ? { team: teamForStart(mapId, start) } : {}),
    }));
  }
  if (mode === 'pve') {
    // PvE: 2 human players (team A) vs 1 strong AI (team B).
    // Players start near each other in the centre; the AI starts at the edge.
    return [
      { id: 'p1', name: 'Azure Compact', faction: 'azure', start: START_CANDIDATES[0]!, ai: false, team: 'A' },
      { id: 'p2', name: 'Amber Concord', faction: 'amber', start: START_CANDIDATES[1]!, ai: false, team: 'A' },
      { id: 'p3', name: 'Crimson Hegemony', faction: 'crimson', start: START_CANDIDATES[2]!, ai: true, team: 'B' },
    ];
  }
  const teamStarts = (TEAM_STARTS as Partial<Record<NetworkMatchMode, number[]>>)[mode];
  const startIndexes = teamStarts ?? START_CANDIDATES.map((_, i) => i);
  // Половина мест — сторона A, половина — B; у `ffa` сторон нет вовсе.
  const half = startIndexes.length / 2;
  return startIndexes.map((startIndex, i) => {
    return {
      id: `p${i + 1}`,
      ...networkHouse(i),
      start: START_CANDIDATES[startIndex]!,
      ai: false,
      ...(teamStarts ? { team: i < half ? 'A' : 'B' } : {}),
    };
  });
}

/** Кресла сетевой партии на карте `mapId`. Фронтир всегда FFA, `TEAMS` хоста на него не
 *  действует. Одна запись на создание партии и на расклад мест (`networkStartsOf`) — иначе
 *  они могли бы разойтись. */
export function networkSeatPlan(mode: NetworkMatchMode, mapId: MapId): SeatConfig[] {
  return networkSeats(isFrontier(mapId) ? 'ffa' : mode, mapId);
}

/**
 * Родной мир каждого места — по раскладу, с которым партия СОЗДАНА (карта + режим хоста),
 * а не по живому владению. «Первый мир в порядке карты, которым игрок владеет сейчас»
 * сдвигается с каждым захватом и потерей, и расклад мест (`GET /matches/:id/seats`)
 * пересказывал бы их тому, кто туман в игре не пробивает. `null` — у места нет мира в
 * раскладе или карта больше не известна каталогу.
 */
export function networkLayoutOf(
  state: GameState,
  mode: NetworkMatchMode,
): SeatConfig[] {
  // Режим, с которым партия создана, в состоянии не записан, а `TEAMS` хоста мог смениться
  // после её создания. Поэтому `mode` — только первая догадка, а берётся самый полный
  // расклад, все места которого есть среди игроков партии. Сверяются только id мест: дом
  // игрок выбирает при входе (`seat.claim`), а NPC фронтира (`npc-*`) мест не занимают.
  // Не подошёл ни один — мест без мира.
  let plan: SeatConfig[] = [];
  for (const candidate of [mode, ...NETWORK_MODES.filter((m) => m !== mode)]) {
    let seats: SeatConfig[];
    try {
      seats = networkSeatPlan(candidate, (state.mapId ?? 'nexus') as MapId);
    } catch {
      break; // неизвестная карта: мест без мира честнее, чем выдуманный мир
    }
    if (seats.length > plan.length && seats.every((seat) => seat.id in state.players)) {
      plan = seats;
    }
  }
  return plan;
}

export function networkStartsOf(state: GameState, mode: NetworkMatchMode): Record<string, string | null> {
  const plan = networkLayoutOf(state, mode);
  const starts: Record<string, string | null> = {};
  for (const id of Object.keys(state.players)) {
    starts[id] = plan.find((seat) => seat.id === id)?.start ?? null;
  }
  return starts;
}

function prepareMapRoads(planets: Record<string, Planet>, preset: ReturnType<typeof mapPreset>): void {
  if (preset.junctions) attachJunctions(planets, preset.junctions);
  for (const n of preset.map ? [] : preset.nodes) {
    planets[n.id] = {
      id: n.id,
      owner: null,
      position: { x: n.x, y: n.y },
      links: [...n.links],
      terrain: SECTOR_TYPES[n.sector]?.core ?? 'empty_space',
      kind: n.sector, // planet / asteroid / nebula / … — drives capturable (sectorKinds)
      // relative territory weight — planets are the small sectors, fields/clouds bigger
      size: n.sector === 'nebula' ? 1.5 : n.sector === 'asteroid' ? 1.3 : 1,
      planetType: n.type,
      resources: {},
      buildings: [],
      // BAL-10 (2026-09-28): a neutral PLANET is held by a token militia, so it takes a
      // landing, not a fly-by. Lesser provinces stay open for fleets alone.
      garrison: n.sector === 'planet' ? [{ unit: 'militia', count: NEUTRAL_PLANET_MILITIA }] : [],
      traits: [],
    };
  }
  // ROADS-7: дороги с развилками — и на соло-картах. Правило то же, что у
  // `buildStateFromMap` для карты с АВТОРСКИМИ лейнами: мозаики за ними нет, поэтому
  // дорога пересекает границу в середине между центрами, а сколько троп выходит от
  // планеты, решает её местность (`data.sectors[*].corridors`). Без этого ядро водило бы
  // флоты по дорогам на картах глав и по прямым здесь — два правила движения в одной игре.
  const roads = preset.map ? {} : deriveRoads({
    sectors: Object.fromEntries(
      preset.nodes.map((n) => [n.id, { x: n.x, y: n.y, terrain: planets[n.id]!.terrain }]),
    ),
    lanes: preset.nodes.flatMap((n) => n.links.map((to): [string, string] => [n.id, to])),
    borders: [],
    corridorsOf: (terrain) => (terrain ? data.sectors[terrain]?.corridors : undefined),
  });
  for (const [id, planetRoads] of Object.entries(roads)) planets[id]!.roads = planetRoads;
  // Сеть за партию не меняется — клон ядра делит её, а не копирует (`shareRoadNetwork`):
  // на карте в 831 провинцию копия сети стоила каждому шагу мира около полутора миллисекунд.
  shareRoadNetwork(planets);
}

export function newGame(setup: SetupConfig = DEFAULT_SETUP): GameState {
  // Act X (owner's resolution 2026-12-03): a plain skirmish against the main-match bot,
  // marked as the act by its map id; a plain duel, so the capital ends the act, not the match.
  if (setup.trainingLesson === 'graduation') {
    const duel = newGame({ ...graduationSetup(setup), trainingLesson: undefined });
    return { ...duel, mapId: GRADUATION_MAP, modeId: 'duel' };
  }
  if (setup.trainingLesson) return trainingWorld(setup.trainingLesson, setup.seats[0]!, data);
  const preset = mapPreset(setup.mapId, setup.layoutSeed ?? setup.seed);
  const seed = setup.seed ?? 'prototype-1';
  const inhabitants = new Set(Object.keys(preset.map?.players ?? {}));
  // Load authored geography through the same core path as other JSON maps. The
  // skirmish start kit below belongs to the selected seats, not to fixed slot ids.
  const base = preset.map
    ? buildStateFromMap({
        ...preset.map,
        seed,
        avaEligible: false,
        slots: {},
        fleets: Object.fromEntries(Object.entries(preset.map.fleets)
          .filter(([, fleet]) => inhabitants.has(fleet.owner))),
        sectors: Object.fromEntries(Object.entries(preset.map.sectors).map(([id, sector]) =>
          [id, sector.owner && inhabitants.has(sector.owner) ? sector : neutralSector(sector)])),
      }, data)
    : createInitialState({
        seed,
        version: { data: '0.1.0', manifest: '1' },
      });
  const researchStart = base.techRules?.starting;
  // Every province starts NEUTRAL; the chosen seats below claim + fortify their homeworld.
  const planets: Record<string, Planet> = base.planets;
  prepareMapRoads(planets, preset);
  const players: Record<string, Player> = { ...base.players };
  const fleets: Record<string, Fleet> = { ...base.fleets };
  const heroes: Record<string, Hero> = {};
  for (const seat of setup.seats) {
    const home = planets[seat.start];
    if (!home) continue;
    home.owner = seat.id;
    if (seat.faction === 'swarm') {
      const start = factionStart(data, seat.faction);
      home.buildings = start.buildings;
      home.garrison = start.garrison;
      players[seat.id] = player(seat.id, seat.name, seat.faction, start.resources, seat.ai);
      fleets[`${seat.id}-1`] = {
        id: `${seat.id}-1`, owner: seat.id, location: seat.start, movement: null,
        units: start.fleet, traits: [], orbit: 'near',
      };
      continue; // The Swarm has growth organs, no human hero or scientist council.
    }

    home.buildings = [
      { type: 'mine', level: 1, hp: hpOfLevel('mine', 1) },
      { type: 'radar', level: 1, hp: hpOfLevel('radar', 1) },
      // ORB-1: НИКАКОГО стартового ПКО. Раньше родной мир получал батарею готовой, и
      // «изучается технология, строится здание» не выполнялось дважды: ни технологии не
      // было, ни постройки не требовалось. Теперь это `orbital_defense_grid`
      // (`data/technologies.json`) плюс обычный `building.construct`.
      // A starting SHIPYARD — space-domain hulls need one standing to be laid down at
      // all (enablesShipConstruction); without it, turn-1 fleet-building would be
      // impossible. The SPACEPORT is deliberately NOT here (YARD-1): shuttles are the
      // other half of the split, and their port is the player's first real choice —
      // the same reasoning that took the starting AA battery away in ORB-1.
      // Второй уровень, а не первый — см. тот же довод в `packages/server/src/scenario.ts`:
      // классы корпусов (FORT-5.5) иначе отняли бы у дебюта крейсер.
      { type: 'shipyard', level: 2, hp: hpOfLevel('shipyard', 2) },
    ];
    // Ground defence is what holds a world against capture (an AA battery bleeds a fleet
    // but can't stop a landing — only ground troops do). Seed a starting infantry garrison
    // so the homeworld isn't a free walk-in. Beyond it, ground forces are built like any
    // other unit and travel as a fleet's cargo (armyModule) — H4-REVERT.
    // ТРЕТИЙ ополченец — не усиление, а восстановление ПРЕЖНЕГО запаса (FORT-5.5).
    // С SHU-3.5 пол гарнизона растёт с развитостью мира (`garrisonFloor` =
    // 16 + 4×сумма уровней зданий), и верфь второго уровня выше подняла развитость
    // столицы с 3 до 4 — то есть пол с 28 до 32. Прежние 2+1 давали 36 очков обороны,
    // и над полом оставалось ровно на одного ополченца: этим запасом сильный бот и
    // поднимал десант первым же вылетом (`spareGround`). После правки верфи запас стал
    // 4 очка — дешевле самого дешёвого бойца, — и столица перестала отпускать кого бы то
    // ни было: дебют молча лишился высадки. 44 очка над полом 32 возвращают ровно
    // прежний зазор в одного ополченца, а не добавляют новый.
    home.garrison = [
      { unit: 'militia', count: 3 },
      { unit: 'heavy_infantry', count: 1 },
    ];
    players[seat.id] = player(
      seat.id,
      seat.name,
      seat.faction,
      // Стартовый запас — по ценам партии (`pricing.start`): в основной игре всё дороже,
      // и запас растёт вместе с ценами, но медленнее их (резолюция владельца 2026-10-18).
      matchStart(base.pricing, { credits: 260, metal: 320, food: 120, energy: 90, microelectronics: 40 }),
      seat.ai,
    );
    // Human seats get the research-leader council chosen at setup (before the start-point
    // pick — a start consecration). Default to the command leader «Куратор» so the Steward
    // line stays reachable when unset; the has_scientist + day-15 gates still apply.
    if (!seat.ai) {
      const ids = setup.scientists?.length ? setup.scientists.slice(0, 2) : ['overseer'];
      players[seat.id]!.scientists = ids.map((id) => ({ id, level: 1 }));
    } else {
      // BAL-12: бот тоже посвящает совет. Без этого `state.players.*.scientists` у
      // ботового места оставался `undefined`, и `technologyLock` отбивал КАЖДЫЙ
      // `has_scientist`-узел — в self-play, где ботовые оба места, целый слой дерева не
      // измерялся ни разу. Как и у человека, совет начинает с первого уровня.
      players[seat.id]!.scientists = botCouncil(seed, seat.id, Object.keys(data.scientists)).map(
        (id) => ({ id, level: 1 }),
      );
    }
    if (researchStart) players[seat.id]!.technologies = {
      completed: [...new Set([...researchStart, ...(players[seat.id]!.technologies?.completed ?? [])])],
    };
    fleets[`${seat.id}-1`] = fleet(
      `${seat.id}-1`,
      seat.id,
      seat.start,
      researchStart ? [['scout', 1]] : [
        ['hero', 1], // the commander's projection — flagship of the home fleet
        ['cruiser', 2],
        ['scout', 1],
      ],
      [], // no marine landing troops — mobile ground is via the division system now
    );
    // The roster rides in as CORE hero instances (the HERO-9 model): each menu hero
    // maps onto its archetype (grade → archetype flavour, 1:1 by design). The MAIN one
    // deploys as flagship of the home fleet (named by the commander's nick); the rest
    // seed UNDEPLOYED, mirroring `buildFromMap` — `hero.spawn` raises their ships
    // in-match (active cap 3). All respawn at the capital (`home`, re-designatable).
    const roster = !seat.ai && setup.heroes ? setup.heroes : DEFAULT_HEROES;
    const mainIdx = Math.max(
      0,
      roster.findIndex((x) => x.grade === 'main'),
    );
    const presets = (!seat.ai && setup.heroSkillPresets) || {};
    players[seat.id]!.heroSkillPresets = structuredClone(presets);
    roster.forEach((loadout, i) => {
      const archetype = ARCHETYPE_OF_GRADE[loadout.grade] ?? 'commander';
      const def = data.heroes[archetype];
      // Ability loadout = the menu picks (catalog-known ids) + the archetype's
      // spawn-marker perks (not menu-pickable — they ride with the archetype).
      const picks = loadout.abilities.filter(
        (id): id is string => !!id && !!data.heroAbilities[id],
      );
      const markers = (def?.startAbilities ?? []).filter((id) =>
        data.heroAbilities[id]?.type.startsWith('spawn_'),
      );
      const main = i === mainIdx;
      const heroId = `hero:${seat.id}:${i + 1}`;
      heroes[heroId] = {
        id: heroId,
        owner: seat.id,
        // Имя МЕСТА — только главному (позывной игрока / дом в соло). Ростерному
        // герою имя собирает рендер из архетипа: текст в состоянии не локализуется
        // (AUD-13), а `loadout.name` здесь и был ключом роты, уехавшим в состояние.
        ...(main ? { name: seat.name } : {}),
        location: seat.start,
        cooldowns: {},
        grade: loadout.grade,
        archetype,
        abilities: [...new Set([...picks, ...markers])],
        // HPR-1.2: владеть и НОСИТЬ — разные вещи. `abilities` — пул героя, `equipped` —
        // что стоит в слотах и потому кастуется. Засеиваем явно, а не полагаемся на
        // legacy-откат «надето всё, чем владеешь»: без этого бюджет редкости в новом
        // матче не действовал бы вовсе, пока игрок сам что-нибудь не снимет.
        // Маркеры развёртывания (`spawn_*`) слот НЕ занимают — их читает `hero.spawn`
        // из пула, а не из слотов, и они не кастуются в принципе.
        equipped: picks.slice(0, heroSlots(loadout.grade)),
        passives: [...(def?.startPassives ?? [])],
        home: seat.start,
        ...(main && !researchStart ? { alive: true, fleetId: `${seat.id}-1` } : {}),
      };
      applyHeroSkillPreset(heroes[heroId]!, presets, data);
    });
  }
  // Free-for-all seeds every pair at PEACE (not the core's war default): no marching
  // through another commander's space and no combat until war is declared. A TEAM
  // battle instead seeds by side — same team ALLIED (win together, no friendly fire),
  // across teams at WAR (fight from the first hour). A team alliance is seeded state,
  // so it bypasses the `E_BOT_ALLIANCE` declare-gate — an AI teammate is a real ally
  // (legacy team setups use coalitions; the authored 2v2 below also pins the roster).
  // Inhabitants own bases, not player starts. Their fleets and resources follow
  // the same economic/combat rules as every other faction.
  for (const n of preset.nodes) {
    if (n.sector !== 'pirate_base' && n.sector !== 'neutral_base') continue;
    if (planets[n.id]!.owner && inhabitants.has(planets[n.id]!.owner!)) continue;
    const npc = n.sector === 'pirate_base' ? 'pirate' : 'neutral';
    const id = `npc-${n.id}`;
    players[id] = { ...player(id, npc === 'pirate' ? 'Pirate Base' : 'Neutral AI Base',
      npc === 'pirate' ? 'pirates' : 'violet',
      { credits: 500, metal: 500, food: 200, energy: 200, microelectronics: 100 }, true), npc };
    const home = planets[n.id]!;
    home.owner = id;
    home.buildings = ['spaceport', 'radar', 'power_plant', 'fabricator'].map((type) =>
      ({ type, level: 1, hp: hpOfLevel(type, 1) }));
    const pirateLoadout = data.factions.pirates!.startingLoadout;
    home.garrison = npc === 'pirate'
      ? pirateLoadout.garrison.map((stack) => ({ ...stack }))
      : [{ unit: 'heavy_infantry', count: 3 }];
    const ships: [string, number][] = npc === 'pirate'
      ? pirateLoadout.fleet.map((stack) => [stack.unit, stack.count])
      : [['cruiser', 3], ['scout', 1]];
    fleets[`${id}-1`] = fleet(`${id}-1`, id, n.id, ships, []);
  }
  const fixedMode = fixedSideMode(preset.id);
  const teamOf = new Map(setup.seats.map((seat) => [seat.id,
    fixedMode ? teamForStart(preset.id, seat.start) : seat.team]));
  // Only the authored team maps have fixed sides; legacy setup teams seed diplomacy only.
  if (fixedMode) {
    for (const [id, team] of teamOf) if (players[id] && team !== undefined) players[id]!.team = team;
  }
  const teamed = [...teamOf.values()].some((team) => team !== undefined);
  const diplomacy: Record<string, DiplomaticStance> = {};
  const ids = Object.keys(players);
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const ta = teamOf.get(ids[i]!);
      const tb = teamOf.get(ids[j]!);
      const hostile = [players[ids[i]!]!.npc, players[ids[j]!]!.npc]
        .some((npc) => npc === 'pirate' || npc === 'swarm');
      const neutral = players[ids[i]!]!.npc === 'neutral' || players[ids[j]!]!.npc === 'neutral';
      const stance: DiplomaticStance = hostile ? 'war' : neutral ? 'peace'
        : preset.id === 'duel-1' ? 'war'
        : preset.id === 'ffa-4' || !teamed
        ? 'peace'
        : ta !== undefined && ta === tb
          ? 'alliance'
          : 'war';
      diplomacy[pairKey(ids[i]!, ids[j]!)] = stance;
    }
  // Bots track a favour meter toward every other seat (seeded neutral-friendly). Only a
  // player's aggression lowers it; a bot never wars for expansion (see botDiplomacyModule).
  const approval: Record<string, Record<string, number>> = {};
  for (const seat of Object.values(players)) {
    if (!seat.ai) continue;
    approval[seat.id] = {};
    for (const other of ids) if (other !== seat.id) approval[seat.id]![other] = seat.npc === 'pirate' || seat.npc === 'swarm' ? 0 : FAVOUR_BASE;
  }
  const heroRoster: Record<string, HeroLoadout[]> = {};
  const shipLoadouts: Record<string, ShipLoadout[]> = {};
  const capital: Record<string, string> = {};
  for (const seat of setup.seats) {
    heroRoster[seat.id] = !seat.ai && setup.heroes ? setup.heroes : DEFAULT_HEROES;
    shipLoadouts[seat.id] = !seat.ai && setup.ships ? setup.ships : DEFAULT_SHIP_LOADOUTS;
    capital[seat.id] = seat.start; // capital defaults to the homeworld; re-designatable in-match
  }
  // `heroRoster` / `shipLoadouts` / `approval` extend the shared match state (preserved by
  // deepClone); cast past GameState's shape. The market's own keys are NOT seeded here
  // anymore: с CONV-9 книга — это ядерный `state.market`, и модуль заводит её сам при
  // первой заявке (`??= []`), как и до сведения делало ядро.
  const world = {
    ...base,
    mapId: preset.id,
    ...(preset.junctions ? { mapGeography: { version: 1 as const, seed: preset.map!.seed, regions: preset.map!.regions } } : {}),
    match: { ...base.match, flagshipModules: false, buildingScoreDivisor: data.scoring.buildingDivisor },
    // Режим пишется ТОЛЬКО когда он задан: пустое поле в состоянии и отсутствие поля —
    // разные вещи для ленты браузера, которая молчание читает как «режим неизвестен».
    ...(fixedMode ? { modeId: fixedMode }
      : setup.modeId !== undefined ? { modeId: setup.modeId } : {}),
    players,
    planets,
    fleets,
    heroes,
    diplomacy,
    approval,
    heroRoster,
    shipLoadouts,
    capital,
  } as GameState;
  seedCapitols(world, data);
  // «Команда = коалиция» (2026-11-21): each side of a team mode is one coalition.
  seedTeamCoalitions(world);
  return world;
}
