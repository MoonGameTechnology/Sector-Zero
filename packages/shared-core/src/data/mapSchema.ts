import { z } from 'zod';

import { MatchPricingSchema, ResourceBagSchema, TechnologyRulesSchema } from './schemas';

/**
 * Map-as-content (map-roadmap.md M1.1). A **map** is a data-driven match setup:
 * a graph of **sectors** (the atomic unit — a capture point with paths to its
 * neighbours; a planet is just a smaller sector) plus the starting players and
 * fleets. Validated here before it ever reaches the core (OWASP A05/A08), exactly
 * like the game-content bundle.
 *
 * A sector maps almost 1:1 onto the runtime `Planet` (sector) state; the loader
 * `buildStateFromMap` turns this into a `GameState`. The `paths` edge list is the
 * configurable adjacency — see `validateMatchMap` for the neighbour-only rule.
 */

const PositionSchema = z.object({ x: z.number(), y: z.number() });

const MapUnitStackSchema = z.object({
  unit: z.string(),
  count: z.number().int().positive(),
  /** Снаряжение стека (`UnitStack.modules`), как задумал автор карты: матки Роя с
   *  выводковой камерой и т.п. Раньше схема его не знала и zod молча срезал (AUD-28).
   *  Проверяется `validateMatchMap` тем же `validateLoadout`, что и верфь. */
  modules: z.array(z.string()).optional(),
});

/** Старт главы под одну сложность забега (PVR-6.32): что ЗАМЕНИТЬ в объявленной карте.
 *  Гарнизон сектора и состав флота заменяются целиком, а не складываются: автор карты
 *  видит итоговый старт одной строкой, без арифметики поверх базового. */
const MapStartOverrideSchema = z.object({
  /** Сектор → его гарнизон на этой сложности. */
  garrison: z.record(z.string(), z.array(MapUnitStackSchema)).default({}),
  /** Флот → его корабли на этой сложности. */
  fleets: z.record(z.string(), z.array(MapUnitStackSchema)).default({}),
});

const MapBuildingSchema = z.object({
  type: z.string(),
  level: z.number().int().positive().default(1),
});

export const MapSectorSchema = z.object({
  position: PositionSchema,
  /** Province type (planet / asteroid / nebula / void_station / empty …). Projected to
   *  `Planet.kind` by the loader and resolved against game data `sectorKinds` —
   *  capturable / buildable / orbit + the build roster + map appearance. */
  kind: z.string().default('planet'),
  /** Hero rescued by the first human fleet arriving here. Validated against the hero catalog. */
  recruitHero: z.string().min(1).optional(),
  /** Rendezvous with a scripted ally (PVR-7.2): the id of a map inhabitant (`npc: 'neutral'`)
   *  that the first human fleet arriving here allies with. Validated against `players`. */
  rendezvous: z.string().min(1).optional(),
  /** The rendezvous already happened before the match (PVR-8.2, chapter VI: «повторного
   *  знакомства нет»): the loader records the contact for every human seat and seeds the
   *  alliance, so the ally's link, orders and shared view work from minute one. Only next
   *  to `rendezvous` on the same sector (`E_INVALID_RENDEZVOUS` otherwise). */
  contactAtStart: z.boolean().optional(),
  /** Archive holding the data package (PVR-7.3): `hours` of work by a fleet parked here,
   *  then the carrier delivers it to `zone`. At most one per map; validated by the loader. */
  vault: z
    .object({ hours: z.number().positive(), zone: z.string().min(1) })
    .optional(),
  /** Hideout holding the chapter's captive (PVR-9.5, «Голос Единения»): the captive is taken
   *  alive by a ground assault here, loaded onto one fleet and delivered to `zone`. At most one
   *  per map; validated by the loader. */
  captive: z.object({ zone: z.string().min(1) }).optional(),
  /** Terrain id → resolved against game data `sectors` (speed / HP modifiers). */
  terrain: z.string().optional(),
  /** World nature id → game data `planetTypes` (production / defense), if a planet. */
  planetType: z.string().optional(),
  /** Relative size / weight (default 1): how much territory the sector claims —
   *  borders with neighbours sit proportionally to size, so resizing one shifts
   *  the neighbours' borders evenly. */
  size: z.number().positive().default(1),
  /** Starting owner — a declared player id OR a slot id (a slot is resolved to a
   *  concrete player at load by `buildStateFromMap`); null / absent = neutral. */
  owner: z.string().nullable().default(null),
  buildings: z.array(MapBuildingSchema).default([]),
  garrison: z.array(MapUnitStackSchema).default([]),
  /** Признаки провинции (`Planet.traits`) — например `haven` (убежище для беженцев) или
   *  `beacon` (маяк задачи, на который Рой отвечает силами). Заказ владельца 2026-09-24. */
  traits: z.array(z.string()).default([]),
  /** Which pairs of neighbours connect THROUGH this sector (MAP-TRANSIT). Absent =
   *  the sector is a full interchange: arriving by any lane you may leave by any other,
   *  which is how every sector behaved before and how most still do. Present = these
   *  pairs are the ONLY through-connections, so two lanes can cross the same province
   *  without meeting — a fleet running one of them cannot switch to the other in
   *  passing. Order within a pair is irrelevant (lanes are two-way). Validated in
   *  `validateMatchMap`: both ends must be real neighbours, no self-pair, no duplicate,
   *  and the map must stay reachable with the constraint applied. */
  transit: z.array(z.tuple([z.string(), z.string()])).optional(),
});

const MapPlayerSchema = z.object({
  name: z.string(),
  faction: z.string(),
  resources: ResourceBagSchema.default({}),
  /** AI-driven seat (bot). Rules may key off it (e.g. bots are not invitable to
   *  an alliance). Default: human. */
  ai: z.boolean().default(false),
  /** Map inhabitant, excluded from player seats and victory. Independent of `ai`:
   *  an NPC without a field controller holds its starting position and fights normally. */
  npc: z.enum(['pirate', 'neutral', 'swarm']).optional(),
});

/** A player id. `|` is barred: it is the diplomacy pair-key separator — an id
 *  containing it would make `pairKey('a|b','c')` collide with `pairKey('a','b|c')`
 *  and break the participant check that fogs diplomatic offers. */
const playerIdSchema = z.string().min(1).regex(/^[^|]+$/, 'player id must not contain "|"');

const MapFleetSchema = z.object({
  owner: z.string(),
  location: z.string(),
  units: z.array(MapUnitStackSchema).default([]),
  landing: z.array(MapUnitStackSchema).default([]),
  /** Признаки флота (`Fleet.traits`), например `sentinel` — дозорный маяка задачи. */
  traits: z.array(z.string()).default([]),
  /** Флот ждёт на месте невидимым и входит в игру, когда туда ПРИБЫВАЕТ флот его владельца
   *  с живым кораблём (транспорты беженцев в задаче эвакуации, заказ владельца 2026-09-29).
   *  До этого его нет среди флотов матча: загрузчик кладёт его в `Planet.awaitingFleets`. */
  joinsOnArrival: z.boolean().default(false),
});

/** How a slot's home is placed at session creation (read by the server
 *  orchestrator; the deterministic loader works on already-resolved ownership).
 *  `fixed` = the sectors this slot owns in the map; `choice` = player-picked from
 *  candidates; `random` = randomly assigned. */
export const SpawnPolicySchema = z.enum(['fixed', 'choice', 'random']);

/**
 * A team-aware **start slot** (`corporation-wars.md` §4): a start position
 * decoupled from any concrete player. AvA / matchmade maps declare slots instead
 * of baking in specific players; the orchestrator seats real players into slots at
 * session creation (`buildStateFromMap`'s `slots` assignments). A sector or fleet
 * names a slot id as its `owner`.
 */
export const MapSlotSchema = z.object({
  /** Side this slot fights for (e.g. 'A' / 'B'); a free-for-all map gives each slot its own team. */
  team: z.string(),
  /** Home-placement policy at session creation (orchestrator-read). */
  spawn: SpawnPolicySchema.default('fixed'),
  /** Starting resources granted to whoever fills the slot (a symmetric start kit). */
  resources: ResourceBagSchema.default({}),
});

/**
 * ДОПОЛНИТЕЛЬНАЯ ЗАДАЧА КАРТЫ — «миссия», которую игрок может выполнить по дороге
 * (решение владельца 2026-09-22). Объявляется здесь, а ПРОВЕРЯЕТСЯ чистым предикатом в
 * `decisions/missionObjectives.ts`: текущие условия и накопленные модулями ядра
 * `missionFacts` читаются из состояния матча. Отдельной сущности задачи в ядре нет.
 * Тип объявлен ОДИН раз и здесь, потому что это форма ДАННЫХ карты; логика
 * живёт в `/decisions`, которые импортируют его отсюда.
 */
export const MapObjectiveSchema = z.object({
  /** Ключ локализации заголовка: в коде и в данных живёт КЛЮЧ, не текст. */
  id: z.string(),
  kind: z.enum(['control', 'raze', 'scout', 'wave', 'build', 'evac', 'rescue', 'beacon', 'isolate', 'recruit', 'captive']),
  /** `control`, `rescue`, `beacon`, `recruit`, `captive` — id провинций; `raze` и `build` — виды
   *  построек; `scout`/`wave`/`evac` не читают. */
  targets: z.array(z.string()).default([]),
  /** `build` — ГДЕ строить (id провинций; нет — где угодно). Заказ владельца 2026-09-24:
   *  «построить космическую крепость в провинции X». */
  at: z.array(z.string()).optional(),
  /** `scout` — сколько провинций опознать; `wave` — до какой волны дожить; `build` —
   *  сколько построек названных видов держать (PVR-5.3); `evac` — сколько беженцев
   *  довести до убежища; `beacon` — сколько игровых часов удерживать подряд. */
  count: z.number().int().positive().optional(),
  /** Надбавка к награде за забег; складывается с выплатой за волны, а не заменяет её. */
  reward: z.number().nonnegative().default(0),
  /** Место эпизода (провинция с признаком `refuge`), сведения о котором открывают метки
   *  задачи: пока игрок о нём не знает (`missionFacts.found`), меток нет — метка не выдаёт
   *  разведку, которой не было (глава VI §8.4, PVR-8.4). */
  revealedBy: z.string().optional(),
});
export type MapObjective = z.infer<typeof MapObjectiveSchema>;

/**
 * КОНТРАКТ ОПЕРАЦИИ (PVR-8.3, глава VI §8.8): главу выигрывают объявленные результаты
 * вместе — производящие очаги потеряны врагом, главные соединения разгромлены, основная
 * эвакуация доставлена в убежище. Очаги есть у каждого контракта; соединения и эвакуация —
 * если карта их объявила: глава V судится одними очагами (§7.5, PVR-9.3). Перечень явный и
 * конечный: не «все существа Роя», а названные провинции и флоты карты. Есть контракт —
 * волны и удержание главу не выигрывают; загрузчик заводит `state.operation`, судит
 * `operationModule`.
 */
export const MapOperationSchema = z.object({
  /** Производящие очаги — провинции, которые враг должен потерять (кто бы их ни взял). */
  production: z.array(z.string()).min(1),
  /** Главные соединения — флоты карты. Учёт идёт за их слиянием и делением. Пусто —
   *  разгромить нужно некого. */
  forces: z.array(z.string()).default([]),
  /** Соединение разгромлено, когда корпуса в нём осталось не больше этой доли стартового:
   *  последний спрятавшийся разведчик не держит главу (§8.8). */
  breakAt: z.number().min(0).max(1).default(0.2),
  /** Сколько беженцев (юниты с признаком `evacuee`) довести до убежища. Нет поля —
   *  эвакуации в контракте нет. */
  evacuate: z.number().int().positive().optional(),
  /** Последний контрудар (PVR-8.4, §8.7): Рой потерял все провинции `after` — его
   *  сохранившиеся соединения и построенные подкрепления идут к `target`, когда сторона
   *  штурма уже знает это место. Ничего не рождается: идёт то, что уцелело. */
  counterattack: z.object({ after: z.array(z.string()).min(1), target: z.string() }).optional(),
});
export type MapOperation = z.infer<typeof MapOperationSchema>;

export const MatchMapSchema = z.object({
  /** Research progression owned by this map, frozen into its initial state. */
  techRules: TechnologyRulesSchema.optional(),
  /** Цены партии на этой карте, закрепляются в состоянии при создании. Нет поля ⇒ цены
   *  каталога (главы Sector Zero). */
  pricing: MatchPricingSchema.optional(),
  id: z.string(),
  seed: z.string(),
  /** Opts this map into the AvA pool (AVA-5, `corporation-wars.md` S4). The map's
   *  SHAPE — how many sides and slots per side — is deliberately NOT declared
   *  alongside: it is derived from `slots` by {@link avaShape}, so the tag can
   *  never drift out of sync with the actual layout. `validateMatchMap` rejects
   *  an eligible map whose slots are not a symmetric ≥2-side split (`E_AVA_SHAPE`). */
  avaEligible: z.boolean().default(false),
  /** World time the scenario starts at (default 0). */
  time: z.number().default(0),
  /** The mode this map DEFAULTS to being played under — an id from `data.modes`,
   *  resolved by {@link resolveMatchConfig}. It is the map's suggestion, not a lock:
   *  the host may arm a different mode, and a map without one is played under whatever
   *  the host picks (the pre-existing behaviour). Exists so that "which rules does this
   *  map want" is DATA rather than a branch at every call site — a PvE map and the
   *  `pve_waves` mode used to both exist and never be introduced to each other. */
  mode: z.string().optional(),
  /** How the province mosaic ends (`mosaicClip`): absent — the padded bounding rectangle;
   *  `'hull'` — the padded convex hull of the centres, so a rim province ends about as far
   *  out as an inland one instead of stretching to the rectangle (every map but four
   *  story chapters, owner 2026-11-17); `'frame'` — the bounding rectangle padded like the
   *  hull, for generated maps whose provinces fill the whole frame (owner 2026-12-02). It
   *  decides which rim worlds border each other, so it is pinned into the state
   *  (`GameState.mapEdge`). */
  edge: z.enum(['hull', 'frame']).optional(),
  sectors: z.record(z.string(), MapSectorSchema),
  /** Дополнительные задачи забега на этой карте. Пусто — карта без задач, и это
   *  нормальный случай: задачи ДОПОЛНИТЕЛЬНЫЕ, победа от них не зависит. */
  objectives: z.array(MapObjectiveSchema).default([]),
  /** Сколько задач из запаса видно за один забег (PVR-5.3): `base` — с первого захода,
   *  дальше +1 за каждую выполненную задачи этой главы, но не больше `cap`. Нет поля —
   *  3 и 5, резолюция владельца 2026-09-22. */
  objectiveSlots: z
    .object({ base: z.number().int().positive(), cap: z.number().int().positive() })
    .optional(),
  /** Контракт операции (PVR-8.3): нет — исход решают волны, как прежде. */
  operation: MapOperationSchema.optional(),
  /** Undirected adjacency: each pair is a two-way path. Order within a pair is
   *  irrelevant; symmetry, no self-loops and the neighbour-only rule are enforced
   *  in `validateMatchMap`.
   *
   *  **OMIT IT to derive adjacency from the mosaic** (M4.3, the model §0 asks for):
   *  neighbours are then whoever shares a border in the power diagram over the sector
   *  centres, minus what terrain seals (`maxLinks`). That is the only way the drawn
   *  border and the travelable lane cannot disagree — an authored list next to a drawn
   *  mosaic is two graphs, and on every shipped map they diverged. Authored paths stay
   *  supported (fixtures, the legacy prototype graphs) and keep the neighbour-only rule.
   *  An explicit `[]` means a map with no lanes at all, which is NOT the same thing. */
  paths: z.array(z.tuple([z.string(), z.string()])).optional(),
  players: z.record(playerIdSchema, MapPlayerSchema).default({}),
  /** Team-aware start slots (`corporation-wars.md`): start positions decoupled from
   *  concrete players. A sector/fleet `owner` may name a slot id; `buildStateFromMap`
   *  seats real players into slots via its `slots` assignments. */
  slots: z.record(z.string(), MapSlotSchema).default({}),
  fleets: z.record(z.string(), MapFleetSchema).default({}),
  /** Старт по сложности забега (PVR-6.32, решение владельца 2026-09-26): ключ — сложность
   *  клиента (`weak`, `strong`), значение заменяет гарнизоны и флоты карты. Нет ключа —
   *  старт один на все сложности. Применяет {@link mapForDifficulty} до сборки мира;
   *  `buildStateFromMap` этого поля не читает. */
  difficultyStart: z.record(z.string(), MapStartOverrideSchema).default({}),
  /** ПОДПИСИ ОБЛАСТЕЙ (M2.15, решение владельца 2026-09-29): группа провинций, которую
   *  игрок читает одним именем, когда отдаляет карту. Только подпись, не игровая сущность
   *  (`docs/map-terrain-regions-concept.md` §1): у области нет владельца, захвата и бонуса,
   *  `buildStateFromMap` поля не читает, и снятие подписей матч не меняет. Имени в данных
   *  нет: текст живёт в `/localization` по ключу из id карты и области
   *  (`decisions/regionName.ts`). */
  regions: z
    .array(z.object({ id: z.string().min(1), sectors: z.array(z.string()).min(1), group: z.string().optional(), labelKey: z.string().optional() }))
    .default([]),
});

export type MatchMap = z.infer<typeof MatchMapSchema>;
export type MapSector = z.infer<typeof MapSectorSchema>;
export type MapSlot = z.infer<typeof MapSlotSchema>;
export type SpawnPolicy = z.infer<typeof SpawnPolicySchema>;

/** The derived AvA shape of a map: how many sides its slots declare and how many
 *  slots each side holds — `null` when the map has no slots, only one side, or
 *  the sides are uneven (not a symmetric team map). The slots themselves are the
 *  single source of truth (no separate declared numbers to drift out of sync);
 *  the pool (`pickAvaMap`, server/meta) matches this against the requested size. */
export function avaShape(map: MatchMap): { sides: number; slotsPerSide: number } | null {
  const counts = new Map<string, number>();
  for (const slot of Object.values(map.slots)) {
    counts.set(slot.team, (counts.get(slot.team) ?? 0) + 1);
  }
  if (counts.size < 2) return null;
  const sizes = [...counts.values()];
  const per = sizes[0]!;
  if (sizes.some((n) => n !== per)) return null;
  return { sides: counts.size, slotsPerSide: per };
}

/** Militia holding each neutral planet at match start (BAL-10: two break the snowball's
 *  free early grab, and more left ~half the planets neutral all match in self-play). */
export const NEUTRAL_PLANET_MILITIA = 2;

/** A start nobody plays, left on the map neutral: no owner, no buildings, a planet held by
 *  {@link NEUTRAL_PLANET_MILITIA} militia and any other kind open. One rule for a game with
 *  fewer players than starts and for the unused starts of a corporations battle (CORP-8).
 *  Does not mutate the input. */
export function neutralSector(sector: MapSector): MapSector {
  return {
    ...sector,
    owner: null,
    buildings: [],
    garrison: sector.kind === 'planet' ? [{ unit: 'militia', count: NEUTRAL_PLANET_MILITIA }] : [],
  };
}

/** Strict parse — throws on a malformed map (use at trusted boot). */
export function parseMatchMap(raw: unknown): MatchMap {
  return MatchMapSchema.parse(raw);
}

/** Карта под сложность забега (PVR-6.32): гарнизоны и флоты из `difficultyStart` этой
 *  сложности заменяют объявленные. Нет блока для сложности (или сложность не задана) —
 *  та же карта. Цель, которой в карте нет, пропускается: её ловит `validateMatchMap`.
 *  Вход не мутирует. */
export function mapForDifficulty(map: MatchMap, difficulty: string | undefined): MatchMap {
  const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
  if (difficulty === undefined || !own(map.difficultyStart, difficulty)) return map;
  const start = map.difficultyStart[difficulty]!;
  const sectors = { ...map.sectors };
  for (const [id, garrison] of Object.entries(start.garrison)) {
    if (own(sectors, id)) sectors[id] = { ...sectors[id]!, garrison: garrison.map((g) => ({ ...g })) };
  }
  const fleets = { ...map.fleets };
  for (const [id, units] of Object.entries(start.fleets)) {
    if (own(fleets, id)) fleets[id] = { ...fleets[id]!, units: units.map((u) => ({ ...u })) };
  }
  return { ...map, sectors, fleets };
}

/** Non-throwing parse — for validating untrusted input before use (A05/A08). */
export function safeParseMatchMap(raw: unknown): z.ZodSafeParseResult<MatchMap> {
  return MatchMapSchema.safeParse(raw);
}
