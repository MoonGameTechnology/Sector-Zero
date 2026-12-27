/**
 * СТОРОЖ ТУМАНА — инвентаризация полей `GameState` / `Player`.
 *
 * Фог-проекция (`project` в `visibility.ts`) — ЧЁРНЫЙ СПИСОК: она клонирует состояние
 * и удаляет из копии то, что перечислено поимённо. Значит новое поле `GameState`
 * ПУБЛИЧНО ПО УМОЛЧАНИЮ: добавил модуль поле — и оно уехало каждому клиенту, молча и
 * без единого красного теста. Так утекли дивизии, `player.scientists` и `state.capital`.
 *
 * Этот файл — не ещё один тест поведения (оно проверяется по полям в
 * `visibility.test.ts`), а ГЕЙТ НА РЕШЕНИЕ. Карты ниже типизированы как
 * `Record<keyof GameState, …>` / `Record<keyof Player, …>`, поэтому новое поле роняет
 * ТИПИЗАЦИЮ, пока автор не впишет его сюда и не выберет:
 *
 *   public   — уходит клиенту как есть (публичный факт: карта, дипломатия, стакан);
 *   stripped — не уходит вообще (внутреннее серверное состояние);
 *   filtered — уходит обрезанным до того, что зритель вправе видеть.
 *
 * И три проверки, которые не дают отделаться припиской в карте:
 *   • `stripped` — ключа в проекции нет;
 *   • `public`   — значение дошло бит в бит;
 *   • `filtered` — значение ОТЛИЧАЕТСЯ от исходного (полю, помеченному «фильтруется»,
 *     но забытому в `project()`, здесь конец).
 *
 * Плюс ловушка на канарейку: всё, что принадлежит сопернику, засеяно строками
 * `CANARY_*`, и готовая проекция целиком сканируется на них. Эта проверка ловит утечку
 * даже там, где структурная карта её пропустила бы, — потому что смотрит не на имена
 * полей, а на сам факт «секрет соперника доехал до зрителя».
 */
import { describe, expect, it } from 'vitest';
import { parseGameData, type GameData } from '../data/schemas';
import { offerKey, pairKey } from './diplomacy';
import {
  createInitialState,
  type Fleet,
  type GameState,
  type Planet,
  type Player,
} from './gameState';
import { visibleState } from './visibility';

/** Как поле `GameState` ведёт себя на границе тумана. */
type Exposure = 'public' | 'stripped' | 'filtered';

/**
 * ПОЛНАЯ опись `GameState`. Новое поле → красная типизация здесь → автор обязан
 * решить, что с ним делает проекция. Это и есть весь смысл файла.
 */
const GAME_STATE_EXPOSURE: Record<keyof GameState, Exposure> = {
  // PVE-3: волны — общий враг и общая угроза. Скрывать «идёт волна 3 из 10, следующая
  // через N» не от кого: в кооп-режиме это ровно тот факт, вокруг которого игроки
  // сговариваются, а NPC-место и так публично (оно сидит за столом). Приватного тут
  // нет — состав будущей волны в поле не лежит, он выводится из контента.
  pve: 'public',
  version: 'public',
  mapId: 'public', // правила матча — общий факт
  mapGeography: 'public',
  mapEdge: 'public', // форма края карты — геометрия, которую и так видит каждый
  // BRW-0: режим — тот же класс факта, что и карта, и прятать его не от кого. Он уже
  // публичен ДО входа: строка браузера партий показывает его каждому, кто смотрит ленту
  // (`MatchSummary.modeId`), — снимать его в проекции значило бы скрыть от игрока за
  // столом то, что он видел, пока выбирал стол.
  modeId: 'public',
  // Радиусы зрения матча — правила стола, одинаковые для всех (приходят из режима), а не
  // чья-то разведка: клиент рисует по ним свою границу обзора.
  sight: 'public',
  // PVR-6.17: дерево технологий матча — тоже правила стола из режима; окно технологий
  // каждого игрока рисует по ним, какие узлы есть и заперты ли дни.
  techRules: 'public',
  // Цены партии — тоже правила стола: окно стройки каждого игрока показывает по ним цену.
  pricing: 'public',
  time: 'public',
  startedAt: 'public',
  match: 'filtered', // статус/победитель публичны, чужие строки счёта — нет
  rng: 'stripped', // кости мира: держащий поток предсказывает будущие броски
  expedition: 'stripped',
  sortie: 'stripped',
  swarmColony: 'stripped', // Industrial sites and paid broods are private.
  swarmMemory: 'stripped', // PVR-4.2: вывод Роя игрок читает журналом, не состоянием
  swarmAdapts: 'stripped', // PVR-4.3: идущий проект — не разведан, пока не проявился
  swarmRecipes: 'stripped', // AUD-20: законченный проект — тоже не разведан, игрок видит его в бою
  swarmNet: 'stripped', // сеть Роя: знание его частей — память Роя, узлы видны туманом
  swarmJournal: 'filtered', // PVR-4.5: свой журнал видно, чужой — нет
  missionFacts: 'filtered', // факты задач: свои удержания/потери/беженцы — да, чужие — нет
  players: 'filtered', // см. PLAYER_EXPOSURE ниже
  planets: 'filtered', // топология публична, содержимое неопознанного мира — нет
  fleets: 'filtered', // чужой флот виден только опознанным (иначе — засветка)
  battles: 'filtered',
  // Счётчики id растут от каждой новой сущности где угодно, и от скрытой тоже: прирост
  // без нового в обзоре выдал бы бой, налёт, эскадру или героя в тумане.
  battleSeq: 'stripped',
  // SHU-1.2: свои челночные удары в полёте видны, чужие сняты целиком — иначе игрок
  // заранее знает о налёте, и внезапность, ради которой челнок и летит мимо линий,
  // исчезает. Перехвату (SHU-1.3) проекция не нужна: ПВО реагирует на сервере.
  strikes: 'filtered',
  // SHU-6.10: поле ТОЛЬКО ПРОЕКЦИИ — её пишет сама проекция (чужой висящий патруль в обзоре
  // зрителя: круг и состав), в живом состоянии его не бывает. Что бы там ни лежало, оно
  // не доезжает: проекция пишет своё.
  seenPatrols: 'filtered',
  // Та же природа у чужих вылетов в полёте: точка, скорость и состав, проекция пишет своё.
  seenSorties: 'filtered',
  sensorView: 'filtered', // проекция заново считает геометрию только для своего зрителя
  strikeSeq: 'stripped', // чужие вылеты сняты целиком — их счётчик выдал бы налёт
  squadronSeq: 'stripped', // эскадра (SHU-4.2) рождается в чужом ангаре за туманом
  // Счётчик id флотов растёт от любого нового флота, и от скрытого пуска ракеты тоже:
  // прирост без нового флота в обзоре выдал бы пуск слепой цели (Codex на #1503).
  fleetSeq: 'stripped',
 // счётчик, не факт о мире
  scheduled: 'filtered', // чужие таймеры — это будущие намерения
  // Счётчик таймеров растёт от любого `schedule`, и от чужих скрытых тоже: пуск и
  // поминутный полёт ракеты выдали бы себя слепой цели регулярным приростом (Codex на #1503).
  scheduleSeq: 'stripped',
  swarmIntel: 'filtered', // only the viewer's observed Swarm composition
  fog: 'stripped', // память тумана — серверная кухня
  provinceOwners: 'filtered',
  surveyed: 'filtered', // свои обследованные провинции — да; чужие выдали бы, где летал сосед
  // EVT-2: котёл трофеев ключуется узлом и считается по тому, кто там погиб, — то есть
  // рассказал бы про цену боя на мирах, которых зритель не видит. Своё начисление игрок
  // узнаёт адресным `salvage.paid`, а не состоянием.
  salvage: 'stripped',
  // SM-3.4: мины, видные врагу, мины не работают — своё поле и своя перезарядка, чужое снято.
  minefields: 'filtered',
  heroes: 'filtered', // только свои
  tempLanes: 'filtered', // свои и общие коридоры; чужой личный вместе с его ребром снят
  topology: 'filtered', // отпечаток видимых коридоров, а не счётчик всех открытий
  heroSeq: 'stripped', // его поднимает и коридор, и корабль героя, вставший в тумане
  diplomacy: 'public', // кто с кем воюет — открытое знание
  diplomacyOffers: 'filtered', // а кто с кем ТОРГУЕТСЯ — дело двоих
  treaties: 'filtered',
  resourceEmbargoes: 'filtered',
  mapShares: 'public', // кто с кем делится картой — тоже открытое знание (MAPSHARE-1)
  mapShareOffers: 'filtered', // предложение обмена — переговоры двоих
  coalitions: 'public', // список коалиций, состав, эмблема и описание — открытые (COAL-1)
  coalitionSeq: 'public',
  coalitionClock: 'public', // clock rate is a public session rule
  coalitionJoinAfter: 'public', // membership eligibility is public, like the coalition roster
  intel: 'filtered', // кто за кем шпионит — секрет самого шпиона
  spies: 'filtered', // сеть шпионов (SPY-6/22) — тот же секрет шпиона, и кто кого перевербовал
  spyOffers: 'filtered', // перебежчики ждут ответа — кто кого перевербовал
  scouted: 'filtered', // что нашли свои шпионы (SPY-24) — да; чужая запись выдала бы, кого разведывал сосед
  market: 'public', // сессионный стакан публичен по замыслу
  marketHistory: 'filtered',
  marketSeq: 'public',
  trader: 'public', // курс торговца экспедиции — цена рынка, одна на всех
  extraction: 'public', // накопитель главы IV — сценарий PvE, у Роя нет «тайны» носителя: он его не ищет
  allyOps: 'public', // приказ союзнику главы IV — сценарий PvE; бот Роя его не читает
  operation: 'filtered', // контракт главы VI: правила публичны, флоты соединений — только видимые
  captive: 'public', // пленный главы V — сценарий PvE: укрытие и носитель Рой не ищет
  capital: 'filtered', // чужая столица — точка респавна героя, наводка
  rallyPoints: 'filtered', // чужая точка сбора — куда пойдут его подкрепления (RALLY-1)
  autoAssault: 'filtered', // всё это — постоянные приказы, будущие намерения
  autoRetreat: 'filtered', // RETR-2: порог отхода и точка — намерение хозяина флота
  orders: 'filtered',
  forcedMarch: 'filtered',
  ordnance: 'filtered',
};

/** Как поле `Player` ведёт себя в ЧУЖОЙ карточке (своя доезжает целиком). */
const PLAYER_EXPOSURE: Record<keyof Player, 'public' | 'owner-private' | 'filtered'> = {
  id: 'public',
  name: 'filtered', // A seat label derived from its house stays hidden before contact.
  faction: 'filtered', // NPC factions are public; playable rivals require a sighting.
  knownFactions: 'owner-private',
  status: 'public', // выбыл или играет — видно всем
  ai: 'public',
  npc: 'public',
  team: 'public',
  // Заявка на место и её подтверждение (ENTRY-3). Публично по существу: занятость
  // мест и так видна в ленте матчей и на экране входа — прятать нечего.
  claimedAt: 'public',
  seated: 'public',
  // Когда кресло освободилось — тоже публично, и по той же причине: свободные места
  // видны и в ленте матчей, и на экране входа. Прятать нечего.
  freedAt: 'public',
  resources: 'owner-private', // казна (кроме украденного окна `intel`)
  arrears: 'owner-private', // долги читаются как состояние казны
  technologies: 'owner-private',
  scientists: 'owner-private',
  scientist: 'owner-private',
  steward: 'owner-private', // «спит — можно бить»
  stewardLog: 'owner-private',
  stewardHoldPoints: 'owner-private', // якоря обороны — наводка
  accountCollections: 'public',
  heroSkillPresets: 'owner-private',
  arsenal: 'owner-private', // что соперник МОЖЕТ построить
  speedup: 'owner-private', // сколько соперник заплатил за ускорение (TEC-3)
  territoryTransferReadyAt: 'owner-private',
};

/** Ключи, которых нет в `GameState`, — их ДОБАВЛЯЕТ сама проекция. */
const PROJECTION_EXTRAS = ['signatures', 'remembered'];

const data: GameData = parseGameData({
  version: '0.1.0',
  resources: ['metal', 'credits'],
  units: {
    // Ни у кого нет radarRange: зритель опознаёт только свой узел, соперник — тьма.
    scout: { faction: 'x', stats: { attack: 2, defense: 2, speed: 9, hp: 8 } },
    CANARY_unit: { faction: 'x', stats: { attack: 1, defense: 1, speed: 1, hp: 1 } },
  },
  factions: { x: { name: 'X', passives: {} } },
  buildings: { CANARY_building: { name: 'Canary' } },
  technologies: { own_tech: { name: 'Own tech', effects: {} } },
  events: {},
});

const VIEWER = 'p1';
const RIVAL = 'p2';

function planet(id: string, owner: string | null, extra: Partial<Planet> = {}): Planet {
  return {
    id,
    owner,
    position: { x: id === 'A' ? 0 : 9000, y: 0 },
    links: [], // граф без рёбер: опознание на 1 прыжок не выходит за свой мир
    resources: {},
    buildings: [],
    garrison: [],
    traits: [],
    ...extra,
  };
}
function fleet(id: string, owner: string, location: string, unit: string): Fleet {
  return { id, owner, location, movement: null, units: [{ unit, count: 2 }], traits: [] };
}

/**
 * Состояние, в котором ЗАПОЛНЕНО КАЖДОЕ поле `GameState` и `Player` — иначе опись
 * проверяла бы пустоту. Всё, что принадлежит сопернику, помечено `CANARY_`.
 *
 * Карта: зритель `p1` держит мир `A`, соперник `p2` — мир `Z`. Рёбер нет, радаров нет,
 * поэтому опознание зрителя = `{A}`, а весь `Z` лежит за туманом.
 */
function maximalState(): GameState {
  const base = createInitialState({
    seed: 'fog-inventory',
    version: { data: '0.1.0', manifest: '1', dataHash: 'abc123' },
    time: 100,
  });
  return {
    ...base,
    mapId: 'frontier-100',
    mapGeography: { version: 1, seed: 'atlas', regions: [] },
    mapEdge: 'hull',
    modeId: 'pve_waves',
    sight: { world: 330, fleet: 90, radarScale: 2.5 },
    techRules: { dayGates: false, exclude: ['ai_stewardship'] },
    pricing: { cost: { metal: 1.5 }, hours: 2, start: { metal: 1.5 } },
    startedAt: 0,
    match: {
      status: 'ongoing',
      winner: null,
      scores: {
        [VIEWER]: { controlledPlanets: 1, fleets: 1, units: 2, total: 10 },
        [RIVAL]: { controlledPlanets: 1, fleets: 1, units: 2, total: 20 },
      },
    },
    players: {
      // Зритель: те же поля, но обычными значениями — они ОБЯЗАНЫ доехать.
      [VIEWER]: {
        id: VIEWER,
        name: 'Viewer',
        faction: 'x',
        status: 'active',
        ai: false,
        npc: 'neutral',
        knownFactions: { p2: 'x' },
        team: 'A',
        claimedAt: 0,
        seated: true,
        freedAt: 0,
        resources: { metal: 10, credits: 20 },
        arrears: ['metal'],
        technologies: { completed: ['own_tech'], active: [] },
        scientists: [{ id: 'own_council', level: 1 }],
        scientist: { id: 'own_leader', level: 1 },
        steward: { posture: 'defend', until: 500 },
        stewardLog: [{ at: 50, kind: 'hold', node: 'A' }],
        stewardHoldPoints: ['A'],
        accountCollections: true,
        heroSkillPresets: { commander: ['rally'] },
        arsenal: { hulls: ['scout'], modules: [] },
        speedup: { usedHours: 2, day: 1, dayHours: 2 },
        territoryTransferReadyAt: 1234,
      },
      // Соперник: те же поля, засеянные канарейками.
      [RIVAL]: {
        id: RIVAL,
        name: 'Rival',
        faction: 'x',
        status: 'active',
        ai: true,
        npc: 'pirate',
        knownFactions: { rival: 'CANARY_faction_report' },
        team: 'B',
        claimedAt: 0,
        seated: true,
        freedAt: 0,
        resources: { metal: 777, credits: 888 },
        arrears: ['CANARY_arrear'],
        technologies: { completed: ['CANARY_completed'], active: [] },
        scientists: [{ id: 'CANARY_council', level: 3 }],
        scientist: { id: 'CANARY_leader', level: 3 },
        steward: { posture: 'CANARY_posture', until: 900 },
        stewardLog: [{ at: 60, kind: 'evac', node: 'CANARY_node' }],
        stewardHoldPoints: ['CANARY_hold'],
        accountCollections: true,
        heroSkillPresets: { commander: ['CANARY_skill'] },
        arsenal: { hulls: ['CANARY_hull'], modules: [] },
        speedup: { usedHours: 77, day: 7, dayHours: 7 },
        territoryTransferReadyAt: 5678,
      },
    },
    planets: {
      A: planet('A', VIEWER, { garrison: [{ unit: 'scout', count: 1 }] }),
      // Живое содержимое мира за туманом — целиком канареечное.
      Z: planet('Z', RIVAL, {
        garrison: [{ unit: 'CANARY_unit', count: 3 }],
        buildings: [{ type: 'CANARY_building', level: 1, hp: 5 }],
        resources: { CANARY_resource: 5 },
        terrain: 'CANARY_terrain',
        planetType: 'CANARY_ptype',
        kind: 'CANARY_kind',
        // ROS-1.5: плацдарм на чужом мире за туманом — это И факт вторжения, И место,
        // куда зритель не смотрит. Утечь он не должен ни одним из двух.
        beachheads: [{ owner: 'CANARY_invader', units: [{ unit: 'CANARY_unit', count: 2 }] }],
      }),
    },
    fleets: {
      mine: fleet('mine', VIEWER, 'A', 'scout'),
      CANARY_fleet: fleet('CANARY_fleet', RIVAL, 'Z', 'CANARY_unit'),
      // Опознанный чужой флот (только что ушёл с `A`): сам он виден, а его намерения —
      // оставшиеся прыжки, конечная цель, стоянка в её конце и путь после боя — нет.
      seen_rival: {
        ...fleet('seen_rival', RIVAL, 'A', 'scout'),
        location: null,
        movement: {
          from: 'A',
          to: 'Z',
          departedAt: 100,
          arrivesAt: 200,
          path: ['CANARY_hop'],
          destination: 'CANARY_destination',
          parkT: 0.5,
        },
        resume: { to: 'CANARY_resume' },
      },
    },
    battles: {
      mine_battle: {
        id: 'mine_battle',
        location: 'A',
        phase: 'orbital',
        sides: [
          { ref: { kind: 'fleet', fleetId: 'mine' }, owner: VIEWER, role: 'attacker' as const },
          { ref: { kind: 'garrison', planetId: 'A' }, owner: VIEWER, role: 'defender' as const },
        ],
        round: 1,
      },
      CANARY_battle: {
        id: 'CANARY_battle',
        location: 'Z',
        phase: 'ground',
        sides: [
          { ref: { kind: 'landing', fleetId: 'CANARY_fleet' }, owner: RIVAL, role: 'attacker' as const },
          { ref: { kind: 'garrison', planetId: 'Z' }, owner: RIVAL, role: 'defender' as const },
        ],
        round: 7,
      },
    },
    battleSeq: 2,
    // SHU-1.2: свой вылет виден, чужой (канареечный) обязан быть снят целиком.
    strikes: [
      {
        id: 'mine_strike',
        owner: VIEWER,
        base: { kind: 'planet', id: 'A' },
        squadronId: 'sq:fog',
        units: [{ unit: 'interceptor', count: 1 }],
        // Целится в мир, а не в канареечный флот: id цели едет в проекции вместе со
        // своим ударом (я в неё целюсь — значит знаю о ней), и канареечная строка
        // утекла бы законным путём, обманув сторожа.
        target: { kind: 'planet', id: 'Z' },
        to: { x: 10, y: 0 },
        departedAt: 0,
        arrivesAt: 100,
        leg: 'out',
      },
      {
        id: 'CANARY_strike',
        owner: RIVAL,
        base: { kind: 'planet', id: 'Z' },
        squadronId: 'sq:fog',
        units: [{ unit: 'interceptor', count: 3 }],
        target: { kind: 'planet', id: 'A' },
        to: { x: 0, y: 0 },
        departedAt: 0,
        arrivesAt: 100,
        leg: 'out',
      },
      // SHU-6.10: чужой патруль висит в обзоре зрителя — его круг и состав доезжают
      // (`seenPatrols`), а база, эскадра, удержание и срок — нет: канарейки там.
      {
        id: 'CANARY_patrol',
        owner: RIVAL,
        base: { kind: 'fleet', id: 'CANARY_carrier' },
        squadronId: 'CANARY_squadron',
        units: [{ unit: 'interceptor', count: 2, modules: ['CANARY_module'], hp: 7 }],
        target: { kind: 'point' },
        to: { x: 40, y: 0 },
        departedAt: 0,
        arrivesAt: 100,
        leg: 'patrol',
        patrol: { hours: 4, radius: 60, hold: true },
      },
    ],
    // Канарейка, которой в живом состоянии не бывает: проекция обязана её переписать.
    sensorView: { viewerId: 'CANARY_viewer', circles: [], sharedRadars: [] },
    seenPatrols: [{ owner: 'CANARY_seer', at: { x: 0, y: 0 }, radius: 1, units: [] }],
    seenSorties: [{ owner: 'CANARY_flyer', at: { x: 0, y: 0 }, velocity: { x: 0, y: 0 }, leg: 'out', units: [] }],
    strikeSeq: 3,
    squadronSeq: 3,
    fleetSeq: 7,
    scheduled: [
      { id: 'evt:1', at: 200, type: 'own.timer', payload: { owner: VIEWER }, seq: 0 },
      { id: 'evt:2', at: 300, type: 'CANARY_type', payload: { owner: RIVAL }, seq: 1 },
    ],
    scheduleSeq: 2,
    // Память зрителя о `Z` — ОБЫЧНАЯ, не канареечная: проекция обязана показать именно
    // её (устаревший снимок), а не живую правду мира за туманом.
    swarmIntel: {
      [VIEWER]: { seen: { owner: RIVAL, location: 'Z', at: 50, units: [] } },
      [RIVAL]: { CANARY_contact: { owner: VIEWER, location: 'A', at: 60, units: [] } },
    },
    fog: {
      [VIEWER]: {
        Z: { owner: RIVAL, garrison: [{ unit: 'scout', count: 1 }], buildings: [], at: 50 },
      },
    },
    provinceOwners: { [VIEWER]: { A: VIEWER }, [RIVAL]: { CANARY_province: RIVAL } },
    surveyed: {
      [VIEWER]: { Z: { kind: 'planet', at: 40 } },
      [RIVAL]: { A: { kind: 'CANARY_surveyed', at: 60 } },
    },
    heroes: {
      mine_hero: { id: 'mine_hero', owner: VIEWER, location: 'A', cooldowns: {}, alive: true },
      CANARY_hero: {
        id: 'CANARY_hero',
        owner: RIVAL,
        name: 'CANARY_heroname',
        location: 'Z',
        cooldowns: {},
        alive: true,
      },
    },
    tempLanes: [
      // Свой коридор виден, чужой личный (ступень 1) снят целиком.
      {
        id: 'lane1',
        owner: VIEWER,
        from: 'A',
        to: 'Z',
        speedBonus: 0.5,
        expiresAt: 900,
        addedLink: false,
        tier: 1,
        heroId: 'mine_hero',
      },
      {
        id: 'CANARY_lane',
        owner: RIVAL,
        from: 'Z',
        to: 'A',
        speedBonus: 0.5,
        expiresAt: 900,
        addedLink: true,
        tier: 1,
        heroId: 'CANARY_hero',
      },
    ],
    topology: 3,
    heroSeq: 1,
    diplomacy: { [pairKey(VIEWER, RIVAL)]: 'war' },
    treaties: { [pairKey(RIVAL, 'CANARY_third')]: [{ id: 1, at: 0, from: RIVAL, to: 'CANARY_third', give: { passage: { provinces: null, landing: false } }, request: {}, status: 'active' }] },
    resourceEmbargoes: { [offerKey(RIVAL, 'CANARY_third')]: { metal: 'both' }, [offerKey(VIEWER, RIVAL)]: { metal: 'buy' } },
    diplomacyOffers: {
      [offerKey(VIEWER, RIVAL)]: 'peace', // зритель — сторона сделки, увидит
      [offerKey(RIVAL, 'CANARY_third')]: 'pact', // чужие переговоры
    },
    // MAPSHARE-1: сам договор публичен (как стойка), предложение — дело двоих.
    // Договор ПУБЛИЧЕН (как стойка), поэтому канареек в нём быть не должно; и он
    // намеренно между третьими лицами — договор со зрителем открыл бы ему карту
    // соперника по-настоящему (в этом и смысл механики) и снял бы туман фикстуры.
    mapShares: { [pairKey('bystanderA', 'bystanderB')]: true },
    mapShareOffers: {
      [offerKey(VIEWER, RIVAL)]: true, // зритель — сторона, увидит
      [offerKey(RIVAL, 'CANARY_third')]: true, // чужие переговоры — вырезаются
    },
    coalitions: {
      c1: {
        id: 'c1',
        founder: 'bystanderA',
        members: ['bystanderA', 'bystanderB'],
        emblem: 'star',
        description: '',
      },
    },
    coalitionSeq: 1,
    coalitionClock: { wallTime: 0, gameTime: 0, timeScale: 24 },
    coalitionJoinAfter: { bystanderA: 900 },
    intel: {
      // Своё окно — безобидное (свой же мир), чтобы оно не пробило туман само.
      [VIEWER]: [{ kind: 'planet', target: 'A', until: 900 }],
      [RIVAL]: [{ kind: 'planet', target: 'CANARY_target', until: 900 }],
    },
    spies: {
      [VIEWER]: [{ id: 1, gen: 1, state: 'rest', location: 'n1' }],
      [RIVAL]: [{ id: 1, gen: 1, state: 'travel', location: 'n1', op: 'recon', mission: 1 }],
    },
    spyOffers: {
      [VIEWER]: [{ id: 1, from: 'bystanderA', planetId: 'A', kind: 'theft', at: 0, until: 900 }],
      [RIVAL]: [{ id: 1, from: 'CANARY_spy', planetId: 'CANARY_target', kind: 'theft', at: 0, until: 900 }],
    },
    scouted: {
      [VIEWER]: { Z: { owner: RIVAL, at: 50 } },
      [RIVAL]: { CANARY_scouted: { owner: VIEWER, at: 60 } },
    },
    market: [{ id: 'm1', side: 'sell', owner: RIVAL, resource: 'metal', amount: 5, price: 3 }],
    marketHistory: [{ at: 0, buyer: RIVAL, seller: 'CANARY_third', resource: 'metal', amount: 5, price: 3, fee: 2.25 }],
    marketSeq: 1,
    trader: { metal: { shift: 0.1, at: 0 } },
    extraction: { vault: 'a', zone: 'b', hours: 4, doneMs: 0 },
    allyOps: { ally: { by: 'p1', kind: 'scout', planet: 'x', issuedAt: 0 } },
    // Учёт соединения идёт и за частями в тумане: их id вырезаются, видимые остаются.
    operation: {
      production: ['Z'],
      forces: { host: { fleets: ['mine', 'CANARY_fleet'], hp: 100, brokenAt: 5 } },
      breakAt: 0.2,
      evacuate: 3,
      counterattack: { after: ['CANARY_after'], target: 'CANARY_target' },
    },
    captive: { hideout: 'a', zone: 'b' },
    capital: { [VIEWER]: 'A', [RIVAL]: 'Z' },
    rallyPoints: { [VIEWER]: { A: 'B' }, [RIVAL]: { Z: 'CANARY_target' } },
    autoAssault: { mine: true, CANARY_fleet: true },
    autoRetreat: { mine: { at: 0.3, to: 'A' }, CANARY_fleet: { at: 0.3, to: 'CANARY_target' } },
    orders: {
      mine: { steps: [{ kind: 'move', to: 'A' }] },
      CANARY_fleet: { steps: [{ kind: 'move', to: 'CANARY_dest' }] },
    },
    forcedMarch: { mine: true, CANARY_fleet: true },
    // SM-3.7a/b: стоящая мина и летящая ракета — отряды во `fleets`; здесь только управление
    // мины и боевая часть ракеты.
    ordnance: {
      serials: { [RIVAL]: 7 },
      cooldowns: { [RIVAL]: 900 },
      installations: [],
      controls: { CANARY_fleet: { mode: 'any', nextScanAt: 9, damage: 80 } },
      warheads: { CANARY_fleet: 80 },
    },
    // EVT-2: котёл трофеев. Канарейка на чужом узле — вырезаться обязано ВСЁ поле
    // целиком, так что своей записи тут не нужно: она снимется вместе с чужой.
    salvage: { CANARY_target: { pool: { metal: 100 }, winners: ['CANARY_third'] } },
    // SM-3.6: сами мины — отряды во `fleets`; здесь только перезарядки и установки.
    minefields: {
      readyAt: { mine: 5, CANARY_fleet: 9 },
      installations: {
        CANARY_fleet: { owner: RIVAL, readyAt: 9, location: 'CANARY_node', stack: { unit: 'mine', count: 1 } },
      },
    },
    // Ни одной канарейки: волны публичны целиком (см. опись), и подсадить сюда чужой
    // секрет было бы неправдой о поле — оно его не носит.
    pve: { waveNumber: 3, totalWaves: 10, npcPlayerId: 'swarm', nextWaveAt: 7 },
    expedition: { orders: 23 },
    sortie: { kind: 'rescue', rule: 'standard', target: 'b', status: 'returning', carrier: 'f1' },
    swarmColony: { owner: 'CANARY_swarm', heart: 'CANARY_nest', pits: [], synapses: [] },
    swarmMemory: { engagements: 1, observations: [{ ordinal: 1, kind: 'strike', engagement: 'strike:s1' }] },
    swarmAdapts: [
      { id: 'CANARY_project', moduleId: 'swarm_intercept_veil', level: 1, fleetId: 'CANARY_fleet', dueAt: 9 },
    ],
    swarmRecipes: { CANARY_recipe: 2 },
    swarmNet: { holders: { 'fleet:CANARY_holder': { known: [1], recipes: { CANARY_net: 1 } } } },
    swarmJournal: { mine: { firstAt: 1, lastAt: 5, sorties: 2, firstDamage: 3, lastDamage: 9 }, CANARY_player: { firstAt: 1, lastAt: 1, sorties: 1, firstDamage: 1, lastDamage: 1 } },
    missionFacts: {
      held: { a: { owner: 'mine', since: 1 }, CANARY_held: { owner: 'CANARY_player', since: 2 } },
      longest: { a: { mine: 5, CANARY_player: 7 } },
      fallen: { mine: ['a'], CANARY_player: ['CANARY_fallen'] },
      evacuated: { mine: 2, CANARY_player: 9 },
      found: { mine: ['a'], CANARY_player: ['CANARY_found'] },
    },
  };
}

const stateKeys = Object.keys(GAME_STATE_EXPOSURE) as (keyof GameState)[];
const playerKeys = Object.keys(PLAYER_EXPOSURE) as (keyof Player)[];

/** Значение, из которого зритель ничего не узнаёт: нет вовсе, либо вычищено досуха
 *  (проекция обнуляет чужую казну до `{}`, а не удаляет ключ). */
function carriesNoData(value: unknown): boolean {
  if (value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (value !== null && typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

describe('сторож тумана — опись полей GameState', () => {
  const source = maximalState();
  const view = visibleState(source, VIEWER, data);

  it('фикстура действительно заполняет КАЖДОЕ поле — иначе опись проверяет пустоту', () => {
    const empty = stateKeys.filter((k) => source[k] === undefined);
    expect(empty).toEqual([]);
  });

  it('в проекции нет ни одного неописанного ключа', () => {
    const unknown = Object.keys(view).filter(
      (k) => !(k in GAME_STATE_EXPOSURE) && !PROJECTION_EXTRAS.includes(k),
    );
    expect(unknown).toEqual([]);
  });

  it('«stripped» — поля нет в проекции вообще', () => {
    const leaked = stateKeys.filter(
      (k) => GAME_STATE_EXPOSURE[k] === 'stripped' && view[k] !== undefined,
    );
    expect(leaked).toEqual([]);
  });

  it('«public» — значение доехало бит в бит', () => {
    for (const key of stateKeys) {
      if (GAME_STATE_EXPOSURE[key] !== 'public') continue;
      expect(view[key], `публичное поле ${key} изменилось в проекции`).toEqual(source[key]);
    }
  });

  it('«filtered» — значение ОТЛИЧАЕТСЯ от исходного (поле реально обрезано)', () => {
    const untouched = stateKeys.filter(
      (k) => GAME_STATE_EXPOSURE[k] === 'filtered' && deepSame(view[k], source[k]),
    );
    expect(untouched).toEqual([]);
  });
});

describe('сторож тумана — опись полей Player', () => {
  const source = maximalState();
  const view = visibleState(source, VIEWER, data);
  const mine = view.players[VIEWER]!;
  const theirs = view.players[RIVAL]!;

  it('фикстура заполняет КАЖДОЕ поле у обоих игроков', () => {
    for (const seat of [source.players[VIEWER]!, source.players[RIVAL]!]) {
      expect(playerKeys.filter((k) => seat[k] === undefined)).toEqual([]);
    }
  });

  it('в карточках игроков нет ни одного неописанного ключа', () => {
    for (const seat of Object.values(view.players)) {
      expect(Object.keys(seat).filter((k) => !(k in PLAYER_EXPOSURE))).toEqual([]);
    }
  });

  it('«owner-private» — в карточке соперника не осталось данных', () => {
    const leaked = playerKeys.filter(
      (k) => PLAYER_EXPOSURE[k] === 'owner-private' && !carriesNoData(theirs[k]),
    );
    expect(leaked).toEqual([]);
  });

  it('своя карточка доезжает целиком — приватность не должна слепить зрителя', () => {
    for (const key of playerKeys) {
      expect(mine[key], `своё поле ${key} потерялось`).toEqual(source.players[VIEWER]![key]);
    }
  });

  it('«public» — публичное поле соперника доехало', () => {
    for (const key of playerKeys) {
      if (PLAYER_EXPOSURE[key] !== 'public') continue;
      expect(theirs[key]).toEqual(source.players[RIVAL]![key]);
    }
  });
});

describe('сторож тумана — канарейка', () => {
  it('ни одна CANARY_-строка соперника не доехала до зрителя', () => {
    const source = maximalState();
    const view = visibleState(source, VIEWER, data);
    // Сначала убеждаемся, что канарейки в исходнике ЕСТЬ — иначе тест зелен впустую.
    expect(JSON.stringify(source)).toContain('CANARY_');
    const found = [...JSON.stringify(view).matchAll(/CANARY_[A-Za-z_]+/g)].map((m) => m[0]);
    expect([...new Set(found)]).toEqual([]);
  });

  it('вместо живой правды мира за туманом зритель видит СВОЮ память о нём', () => {
    const source = maximalState();
    const view = visibleState(source, VIEWER, data);
    expect(view.remembered).toEqual(['Z']);
    // Память зрителя: один разведчик и ни одного здания — не живой гарнизон `Z`.
    expect(view.planets.Z!.garrison).toEqual([{ unit: 'scout', count: 1 }]);
    expect(view.planets.Z!.buildings).toEqual([]);
  });
});

/** Структурное равенство «как в JSON» — та же семантика, что у `hashState`. */
function deepSame(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
