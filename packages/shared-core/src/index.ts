export * from './util/heroSkillPreset';
export * from './util/heroCardSkills';
export { terminalCasualties } from './util/terminalCasualties';
export { playablePlayerIds } from './state/playableSeats';
/**
 * @void/shared-core — the deterministic, data-driven simulation core.
 *
 * The same package runs on the server (authority) and the client (preview):
 * docs/architecture.md §3. It depends on no server, database or network.
 */

// Determinism
export { Rng, seedRng, type RngState } from './rng/rng';

// Цены партии (основная игра дороже каталога, резолюция владельца 2026-10-18)
export { matchCost, matchResearchCost, matchUnitCost, matchHours, matchBuildingHours, matchUnitHours, matchStart } from './util/pricing';

// State model
export {
  createInitialState,
  scientistsOf,
  type GameState,
  type GameVersion,
  type Player,
  type Planet,
  type PlanetSnapshot,
  type FogMemory,
  type ProvinceSurvey,
  type SightRules,
  type TechRules,
  type MatchPricing,
  type Hero,
  type HeroSiege,
  type TempLane,
  type MarketOrder,
  type MarketSide,
  type TraderRate,
  type AllyOperation,
  type ExtractionState,
  type OperationForce,
  type OperationState,
  type Fleet,
  type FleetMovement,
  type FleetEdge,
  type FleetFlight,
  type FleetResume,
  type PlanetRoads,
  type RoadPoint,
  type RoadTrail,
  type ForkAnchor,
  type Battle,
  type MinelayingJob,
  type MinefieldState,
  type BattleSide,
  type CombatantRef,
  type ScheduledEvent,
  type Squadron,
  // Остаток SHU-3.1: карта рисует ЛЕТЯЩИЕ вылеты, а значит читает их форму.
  type ShuttleStrike,
  type StrikeBase,
  // SHU-6.10: чужой висящий патруль, каким его видит наблюдатель.
  type SeenPatrol,
  type UnitStack,
  type BuildingInstance,
  type FortressState,
  type RepairWork,
  type PausedConstructionSite,
  type QueuedConstruction,
  type ActiveResearch,
  type PlayerTechnologyState,
  type StewardState,
  type StewardLogEntry,
  type ResourceBag,
  type PlayerId,
  type PlanetId,
  type FleetId,
  type BattleId,
  type ResourceId,
  type UnitId,
  type ModuleId,
  type BuildingId,
  type TechnologyId,
  type TraitId,
  type MatchStatus,
  type MatchEndReason,
  type MatchScore,
  type PveState,
  type PveTally,
  type PveBoss,
  type MatchState,
  type PlayerArsenal,
  type PlayerReward,
  type DiplomaticStance,
  type IntelGrant,
  type Spy,
  type SpyState,
  type SpyOp,
  type SpyLine,
  type SpyWayPoint,
} from './state/gameState';
export {
  buildStateFromMap,
  validateMatchMap,
  type BuildFromMapOptions,
  type SlotAssignment,
} from './state/buildFromMap';
export {
  matchMapEdges,
  type MapEdges,
} from './state/buildFromMap';
export {
  BOUNDARY,
  MIN_BORDER,
  SEED_WEIGHT,
  CLIP_PAD_MIN,
  CLIP_PAD_RATIO,
  clampPowerWeights,
  clipHalfPlaneTagged,
  mosaicBorderSegments,
  mosaicBorders,
  mosaicClip,
  mosaicFrame,
  mosaicOutline,
  OUTLINE_PAD_RATIO,
  sealPlan,
  type MapEdge,
  type MosaicBorder,
  type MosaicBorderSegment,
  type MosaicSeed,
  type SealPlan,
} from './state/mosaic';
export { provinceSight } from './state/provinceSight';
export { blocksTreatyOrder } from './state/treaties';
export { closedSky, crossesClosedSky, type ClosedSky } from './state/closedSky';
export { isLandmark } from './state/landmarks';
export {
  FORK_AT,
  FORK_DETOUR,
  FORK_SNAP,
  THROUGH_WORLD,
  bypassFork,
  crossingT,
  deriveRoads,
  forkAt,
  forkTAtEnd,
  forkTAtStart,
  forkToward,
  halfRoadLength,
  laneRoad,
  laneRoadLength,
  laneTrunks,
  legEndT,
  passRoadLength,
  pointAlong,
  polylineLength,
  roadAhead,
  shareRoadNetwork,
  snapToFork,
  subPolyline,
  type RoadInput,
  type TrunkSpan,
} from './state/roads';
export { forkPoint, forkSiteEdge, forkSiteId, forkSiteInBattle, isForkSite, isProvinceSite, isRouteJunction } from './state/forkSite';
export {
  FORTRESS_CORE, FORTRESS_BODY, FORTRESS_DEPLOY_COST, FORTRESS_FLEET_PREFIX,
  stationSiteId, fortressFleetId, fortressSiteOf, stationBerth, fleetAtStation,
  serviceSitesForFleet, repairQuote, buildingRepairQuote, fortressRepairQuote,
  fortressLoadoutHull, issuedFortressModule, refreshFortressBody, type RepairQuote,
} from './state/fortress';
export {
  sectorKindDef,
  provinceScore,
  provinceBuildingScore,
  isCapturable,
  isStationable,
  isBuildable,
  hasOrbit,
  allowedBuildings,
} from './state/sectorKind';
export {
  DEVELOPMENT_COST_PER_POINT,
  developmentOfLevel,
  buildingDevelopment,
  planetDevelopment,
} from './state/development';
export { factionStart, type FactionStart } from './state/factionStart';
export {
  planRoute,
  routeDistance,
  fleetBaseSpeed,
  fleetHullSpeed,
  formationAffectsTravel,
  fleetTravelSpeed,
  estimateTravelHours,
  journeyDestination,
  journeyEtaMs,
  remainingRouteTravelLength,
} from './state/route';
export { fleetProvincePace, laneTravel } from './state/territoryTravel';
export { isBombarded, bombardedPlanets, isActivelyBombarding, bombardersOf } from './state/orbit';
export { sidesOf, attackerOf, defenderOf, shipsEngaged, landingBattleOf } from './state/battle';
// MSB-2: правило деления залпа между врагами — одно на живой бой и на прогноз.
export { volleyShare, splitVolley, type VolleyShare, type VolleyTarget } from './util/volley';
export { fleetPositionAt, fleetNodeAt, flightPointAt, legT } from './state/fleetPosition';
export {
  DEFAULT_STANCE,
  STANCE_RANK,
  pairKey,
  pairHas,
  getStance,
  setStance,
  isBotPair,
  offerKey,
  offerInvolves,
  getOffer,
  setOffer,
  clearOffers,
  hasMapShare,
  setMapShare,
  hasMapShareOffer,
  setMapShareOffer,
  clearMapShareOffers,
  stanceToRelation,
  type DiplomaticRelation,
  type DiplomacyCapability,
} from './state/diplomacy';
export {
  COALITION_EMBLEMS,
  COALITION_DESC_MAX,
  COALITION_DEPARTURE_MS,
  COALITION_JOIN_COOLDOWN_MS,
  coalitionCapacity,
  coalitionWallNow,
  coalitionGameTime,
  coalitionOf,
  seedTeamCoalitions,
  type Coalition,
  type CoalitionClock,
  type CoalitionDeparture,
} from './state/coalition';
export { diffState, applyDelta, type StateDelta } from './state/delta';
export {
  visibleState,
  visibleView,
  viewCoverage,
  identifiedNodes,
  sensorCoverage,
  radarSignatures,
  isVisibleTo,
  engagementOf,
  inVisionBloc,
  flashBattles,
  fleetRadarRange,
  stackRadarRange,
  BLACKOUT_MULT,
  DEFAULT_SIGHT,
  sightRulesOf,
  worldSightOf,
  sightCircles,
  // SHU-6.7: кого зритель опознаёт по позиции — в круге мины или висящего патруля.
  fleetsSeenByPosition,
  // SHU-6.10: чужие висящие патрули, которые видит зритель (соло считает их сам).
  patrolsSeenBy,
  // Чужие эскадры в полёте в обзоре зрителя (соло считает их сам, сеть — из проекции).
  sortiesSeenBy,
  worldRadarReach,
  fleetRadarReach,
  // SM-4.3: маскировочное поле — опознанный мир не выдаёт флот под полем.
  seenAtNode,
} from './state/visibility';
export { inVeil, isBlindVeil, isGravityLens, lensFactor, pointInVeil } from './state/exploration';
export { CLOAK_BREAK_MS, CLOAK_CAP, cloakBroken, fleetCloak, fleetCloakRating } from './state/cloak';
// FOG-LEAK: чей мир в глазах игрока — право прохода и окно войны судят по нему.
export { knownOwner } from './state/knownOwner';
export { knownClosed } from './state/rightOfWay';
export type { SeenSortie } from './state/aircraftSight';
export { signatureSize, fleetSignalStrength, radarThreshold, SIG_MEDIUM, SIG_LARGE, SIGNAL_CLUSTER_RADIUS } from './state/radarSignals';
export { projectSessionFactions } from './state/sessionFactions';
export { viewSightCircles, sharedRadarSources, type SensorView, type RadarFootprint } from './state/sensorView';
export type {
  Coverage,
  Engagement,
  SightCircle,
  VisibleState,
  VisibleView,
  SignatureContact,
  SignatureSize,
} from './state/visibility';
export { hashJson, hashJsonJob, hashState, hashStateJob } from './state/hash';
export type { HashJob } from './state/hash';

// Deterministic replay (RPL-1): self-contained log + pure runner — the CI harness
// and the future audit tooling (GI-1.3) both build on this.
export { runReplay } from './replay/replay';
export type { ReplayLog, ReplayStep, ReplayRejection, ReplayResult } from './replay/replay';
export {
  medalsOf,
  medalGrade,
  veteranXp,
  MEDAL_LINES,
  type MedalAward,
  type MedalLine,
} from './state/medals';
// PERK-3.3: правило надбавки ветерана — ОДНО на редьюсер и на окно боя (см. шапку файла).
export { servedPerUnit, veteranFactor, veteranHull } from './state/veterancy';
export {
  previewBattle,
  previewSides,
  previewLossCount,
  hullPool,
  type BattlePreview,
  type BattlePreviewSide,
  type MultiBattlePreview,
  type PreviewSideInput,
  type PreviewClock,
} from './state/previewBattle';
export {
  COMBAT_WIDTH as GROUND_COMBAT_WIDTH,
  GROUND_ROSTER,
  makeSide as makeGroundSide,
  activeUnits as groundActiveUnits,
  damageBuckets as groundDamageBuckets,
  groundTick,
  resolveGround,
  type DamageTable as GroundDamageTable,
  type GroundProfile,
  type GroundRoster,
  type GroundStack,
  type GroundTick,
  type GroundOutcome,
  OFFICERS,
  type Officer,
} from './state/groundCombat';
export { scanNodeThreats, type NodeThreat } from './state/threat';
export {
  shuttleTake,
  fleetHasShuttle,
  // SHU-3.1: интерфейс показывает ангар (порт мира и трюм носителя) и обязан считать
  // вместимость ТОЙ ЖЕ функцией, что и ядро, — своя копия разъехалась бы на первой правке.
  shuttleBayAt,
  // SHU-6.6: порог подбитого порта — им же Хранитель решает, поставит ли ядро патруль.
  portDisabled,
  fleetShuttleBay,
  hangarUsed,
  // SHU-5.1: трюм общий с десантом, место меряется `cargoSize`, а не штуками.
  hangarSize,
  stacksSize,
  fleetHoldFree,
  // SHU-4.2: ангар — список ЭСКАДР, и «просто машины» из него достаёт одна функция на
  // всех читателей; своя развёртка у каждого разъехалась бы с этой.
  hangarMachines,
  // Ракеты стоят в ангаре эскадрами, но не вылетают (missiles-roadmap).
  hasMissiles,
  isMissileStack,
  squadronSize,
  aircraftLoadingCarrier,
  aircraftLoadingPlaces,
  trimCargo,
  squadronCargoUsed,
  // Остаток SHU-3.1: круг взведённого прицела рисуется ТОЙ ЖЕ дальностью, по которой
  // ядро отбивает `E_OUT_OF_RANGE`.
  squadronReach,
  shuttleStrikeRange,
  withinRange,
  shuttleReaches,
  // SHU-6.2: часы и круг патруля считаются по слабому звену — той же функцией, по которой
  // ядро отбивает `E_CANNOT_PATROL`.
  squadronPatrol,
  // SHU-6.4: дальность перелёта — два радиуса удара; ей же меряется посадка без базы.
  squadronFerryRange,
  squadronRefueling,
  squadronRefuelMinutes,
} from './state/shuttle';
export {
  BUILD_LANES,
  UNIT_LANES,
  isBuildLane,
  orderLane,
  unitLane,
  type BuildLane,
} from './state/buildLane';
export { chaseRadius, chaseStep, type ChasePoint, type ChaseStep } from './state/chase';
// SHU-6.2: по кому бьёт тик патруля — ближайший контакт в круге, правило перехвата.
export { patrolTarget, type PatrolContact, type PatrolPoint } from './state/patrol';
export {
  fleetIdle,
  validateChainSteps,
  MAX_CHAIN_STEPS,
  MAX_CHAIN_WAIT_HOURS,
  type ChainStep,
  type FleetChain,
} from './state/chain';

// Action contract
export {
  Rejection,
  parseActionId,
  timeScaleOf,
  travelSpeedFactorOf,
  hoursToMs,
  type Action,
  type Context,
  type MatchConfig,
  type VictoryConfig,
  type DomainEvent,
  type ApplyResult,
  type AdvanceResult,
  type AdvanceFailure,
  type ActionIdParts,
} from './action/types';
export { resolveMatchConfig, hasFixedSides, FIXED_SIDE_MODES, type ModeResolution } from './action/matchMode';
export { MAP_SCORE_LIMITS, mapVictoryRules } from './action/mapVictory';
// AUD-6: the schema map and the catalog of legal client action types are public now —
// the boolean alone forced anyone writing a client to deep-import a test-only file.
export {
  actionPayloadSchemas,
  isValidActionPayload,
  CLIENT_ACTION_TYPES,
} from './actions/payloadSchemas';
// AUD-5: the shared "chain partial advances until `ctx.now`" loop.
export {
  runUntil,
  E_ADVANCE_STUCK,
  E_ADVANCE_BUDGET,
  type RunUntilOptions,
  type RunUntilResult,
} from './kernel/runUntil';

// Microkernel
export { Kernel, createKernel } from './kernel/kernel';
export type {
  GameModule,
  ModuleSetupApi,
  HandlerContext,
  ActionHandler,
  EventHandler,
  HookFn,
  HookQuery,
  HookTrace,
  HookTraceStep,
  ModuleManifest,
  ModuleManifestEntry,
} from './kernel/module';

// Arsenal — the persistent meta-inventory contract (ARS-1; ownership lives on the
// server, the core only speaks the item shape for snapshots/validation)
export {
  ArsenalItemSchema,
  ArsenalItemKindSchema,
  ArsenalItemFormSchema,
  ArsenalOriginSchema,
  parseArsenalItem,
  safeParseArsenalItem,
  validateArsenalItem,
  type ArsenalItem,
  type ArsenalItemKind,
  type ArsenalItemForm,
  type ArsenalOrigin,
} from './data/arsenalSchema';

// Map-as-content (data-driven match setup)
export {
  MatchMapSchema,
  MapSectorSchema,
  MapSlotSchema,
  SpawnPolicySchema,
  avaShape,
  MapObjectiveSchema,
  type MapObjective,
  MapOperationSchema,
  type MapOperation,
  parseMatchMap,
  mapForDifficulty,
  NEUTRAL_PLANET_MILITIA,
  neutralSector,
  safeParseMatchMap,
  type MatchMap,
  type MapSector,
  type MapSlot,
  type SpawnPolicy,
} from './data/mapSchema';

// Data-driven content
export {
  parseGameData,
  safeParseGameData,
  buildingLevel,
  buildingMaxLevel,
  BASE_BUILDING_DEFENSE,
  GameDataSchema,
  UnitDefSchema,
  FactionDefSchema,
  BuildingDefSchema,
  BuildingLevelSchema,
  EffectRuleSchema,
  SectorTypeDefSchema,
  SectorKindDefSchema,
  PlanetTypeDefSchema,
  TechnologyDefSchema,
  TechnologyConditionSchema,
  ScientistDefSchema,
  HeroArchetypeDefSchema,
  HeroAbilityDefSchema,
  HeroPassiveDefSchema,
  HeroBranchSchema,
  TechnologyEffectsSchema,
  TechnologyUnlocksSchema,
  ResearchBoostDefSchema,
  ResourceBagSchema,
  RewardsDefSchema,
  UnitStatsSchema,
  ModuleDefSchema,
  ModuleEffectsSchema,
  ModuleAllowedSchema,
  ShipSlotsSchema,
  ShipSlotTypeSchema,
  SHIP_SLOT_TYPES,
  RARITIES,
  RaritySchema,
  type Rarity,
  GameModeDefSchema,
  ModeVictorySchema,
  ModePveSchema,
  TeamFormatSchema,
  TEAM_FORMATS,
  type GameData,
  type UnitDef,
  type ModuleDef,
  type ModuleEffects,
  type ShipSlots,
  type ShipSlotType,
  type FactionDef,
  type FactionLoadout,
  type FactionPassives,
  type StartingStack,
  type BuildingDef,
  type BuildingLevel,
  type EffectRule,
  type SectorTypeDef,
  type SectorKindDef,
  type SectorKindAppearance,
  type PlanetTypeDef,
  type TechnologyDef,
  type TechnologyCondition,
  type ScientistDef,
  type HeroArchetypeDef,
  type HeroAbilityDef,
  type HeroPassiveDef,
  type HeroShip,
  type HeroBranch,
  type TechnologyEffects,
  type TechnologyUnlocks,
  type UnitStats,
  type RewardsDef,
  type ResearchBoostDef,
  type GameModeDef,
  type ModeVictory,
  type ModePve,
  type ModeTrader,
  type TeamFormat,
} from './data/schemas';
export {
  composeGameDataBundle,
  hashGameDataBundle,
  loadGameData,
  type JsonReader,
} from './data/loadGameData';

// Utilities
export { deepClone, deepFreeze, shareImmutable } from './util/clone';
export { MS_PER_HOUR, MS_PER_DAY } from './util/time';
export {
  unitTier,
  lineShares,
  LINE_SHARE,
  MITIGATION_CAP,
  TIER_ORDER,
  mitigationFromPool,
  type Tier,
} from './util/combat';
export {
  targetClassOf,
  statVs,
  classShares,
  targetedVolley,
  hasGroundTargets,
  TARGET_CLASSES,
  type TargetClass,
  type ClassPools,
  type FireRole,
} from './util/groundTargets';
export {
  SHIP_GROUND_FRACTION,
  SHUTTLE_GROUND_FRACTION,
  shipGroundDamage,
  shuttleGroundDamage,
} from './util/groundFire';
export {
  findHealthyStack,
  unitCount,
  addUnits,
  sumUnitStat,
  cappedUnitStat,
  COMBAT_UNIT_CAP,
  GROUND_COMBAT_UNIT_CAP,
  combatEfficiency,
  unitFormation,
  loadoutKey,
  moduleValueKey,
  starsOf,
  rarityOf,
  takeFromStacks,
  mergeStacks,
  serviceKey,
  SERVICE_MERGE_CAP,
} from './util/stacks';
export { auctionStartFloor } from './util/auctionPricing';
export { buildModuleCopies, constructionModuleSnapshot } from './util/arsenalLoadout';
export {
  effectiveStats,
  moduleStarMultiplier,
  moduleContribution,
  statStarMultiplier,
  moduleRarityBonus,
  slotUsage,
  moduleAllowed,
  canEquip,
  validateLoadout,
  withBonusSlots,
  loadoutCost,
  loadoutBays,
  bestFleetStat,
  type LoadoutBay,
  type ShipBayType,
  type SlotCounts,
} from './util/loadout';
export {
  canInstall,
  validateInstalled,
  type FittingSpec,
  type InstallFailure,
} from './util/fitting';
export { requireOwnedIdleFleet, nextFleetSeq, type IdleFleet, type FleetSeqState } from './util/fleet';
export { buildProgress, thresholdRamp, acceptedConstructionHours } from './util/construction';
export {
  buildRecap,
  isHighEvent,
  type Recap,
  type RecapEvent,
  type RecapItem,
} from './util/recap';

// Base modules (plugins) — opt-in via the manifest passed to createKernel.
export { economyModule, BROWNOUT, pausedUpkeep } from './modules/economy';
export { courseBlockers, movementModule } from './modules/movement';
export { combatModule } from './modules/combat';
export { orbitalModule, BOMBARD_FRACTION } from './modules/orbital';
export { interceptModule } from './modules/intercept';
export { captureOnArrivalModule } from './modules/captureOnArrival';
export { sectorModule } from './modules/sector';
export { planetTypeModule } from './modules/planetType';
export { pveModule } from './modules/pve';
export { swarmMemoryModule, STRIKE_KIND } from './modules/swarmMemory';
export { recalled } from './state/swarmRecall';
export {
  swarmAdaptModule,
  swarmAdaptDue,
  swarmKnownLevel,
  swarmModuleLevel,
  MIN_SIGNAL,
  SWARM_MEMORY_WINDOW,
  type SwarmAdaptOrder,
} from './modules/swarmAdapt';
export { swarmJournalModule } from './modules/swarmJournal';
export { swarmNetModule } from './modules/swarmNet';
export {
  swarmNet,
  swarmNodes,
  poweredNodes,
  partsOf,
  linked,
  knowledgeOf,
  planetHolder,
  fleetHolder,
  NET_ENERGY,
  type HolderId,
  type NetNode,
  type SwarmNetView,
  type SwarmKnown,
} from './util/swarmNet';
export {
  missionFactsModule,
  HAVEN_TRAIT,
  EVACUEE_TRAIT,
  REFUGE_TRAIT,
} from './modules/missionFacts';
export {
  beaconCallouts,
  beaconSentinels,
  BEACON_TRAIT,
  SENTINEL_TRAIT,
  type BeaconCallout,
} from './util/beacon';
export { counterattackDue, counterattackPlan, type CounterattackPlan } from './util/counterattack';
export { fleetBroodModule } from './modules/fleetBrood';
export {
  taxModule,
  civicTax,
  isInhabited,
  inhabitedWorldCount,
  TAX_PER_HOUR,
  creditsBonusOf,
  TAX_DIMINISH,
} from './modules/tax';
export {
  BASE_RESEARCH_SLOTS,
  MAX_RESEARCH_SLOTS,
  clampResearchSlots,
  controlLimitBonus,
  armyUpkeepSurcharge,
} from './modules/technology';
export { constructionModule, hasShipyard, orderSpec, unitBuildSiteBlocker, unitYardLevelBlocker } from './modules/construction';
export { coverPoints, worldDamageReduction } from './util/worldCover';
export { arsenalSyncModule } from './modules/arsenalSync';
export { stationModule, STATION_COST, STATION_CORE } from './modules/station';
export { seatClaimModule } from './modules/seatClaim';
export {
  technologyModule,
  technologyLock,
  conditionMet,
  technologiesUnlocking,
  techRulesOf,
  techInMatch,
  DEFAULT_TECH_RULES,
  MAX_RESEARCH_QUEUE,
  researchQueueView,
  researchQueueOrderOk,
  researchQueueCascade,
  queueableTechnology,
} from './modules/technology';
export type { ResearchQueueWait, ResearchQueueEntry } from './modules/technology';
export { scientistModule, scientistSlotBonus } from './modules/scientist';
export { scientistResearchHours } from './util/scientistResearch';
export { factionModule } from './modules/faction';
export {
  controlModule,
  controlApplies,
  controlledPlanets,
  uncontrolledPlanets,
  CONTROL_LIMIT,
  UNCONTROLLED_OUTPUT,
} from './modules/control';
export {
  integrationModule,
  integrationShare,
  isIntegrating,
  INTEGRATION_HOURS,
  INTEGRATION_START_OUTPUT,
} from './modules/integration';
export { veteranModule } from './modules/veteran';
export { promotionModule } from './modules/promotion';
export { armyModule, type LoadFirst } from './modules/army';
export { fleetOpsModule } from './modules/fleetOps';
export { autoRallyModule } from './modules/autoRally';
export { rallyPointOf } from './state/rallyPoint';
export { autoMergeModule } from './modules/autoMerge';
export { shuttleModule } from './modules/shuttle';
export { capitalModule, capitalsOf, capitalOf } from './modules/capital';
export { capitalVictoryStatus, type CapitalObjectives } from './state/capitalVictory';
export { standingOrdersModule } from './modules/standingOrders';
export {
  instantRepairCost,
  missingHull,
  fleetAtOwnDock,
  INSTANT_REPAIR_CREDITS_PER_HP,
} from './util/repair';
export { instantRepairModule } from './modules/instantRepair';
export { forcedMarchModule, FORCED_MARCH_MULT, FORCED_MARCH_WEAR } from './modules/forcedMarch';
export { victoryModule, effectiveVictoryRules, type VictoryRules } from './modules/victory';
export { visibilityModule } from './modules/visibility';
export {
  heroModule,
  abilityRange,
  heroModuleSlots,
  canDemobilizeHero,
  HERO_ACTIVE_CAP,
  cooldownKey as heroCooldownKey,
  equippedOf as heroEquipped,
} from './modules/hero';
export type { HeroEffect, HeroEffectArgs } from './modules/hero';
export { heroEffectsModule } from './modules/heroEffects';
export { heroActiveCap, activeHeroCount } from './state/heroDeployment';
export { HERO_RESPAWN_HOURS, heroRespawnCut, heroRespawnHours } from './util/heroRespawn';
export { heroRefitMode, heroRefitRule, heroWithPendingKit, type HeroRefitMode } from './state/heroRefit';
export {
  stewardModule,
  stewardActive,
  stewardUnlocked,
  STEWARD_POSTURES,
  STEWARD_LOSS_LIMIT,
  MAX_STEWARD_LOG,
  MAX_STEWARD_HOLD_POINTS,
  type StewardPosture,
} from './modules/steward';
export { effectsModule, type EffectImpl, type EffectOccurrence } from './modules/effects';
export { salvageModule, SALVAGE_SHARE } from './modules/salvage';
export {
  loadoutEffectsModule,
  RETREAT_PULL_STAT,
  SALVAGE_BONUS_STAT,
} from './modules/loadoutEffects';
export { rendezvousModule, contactedAllies } from './modules/rendezvous';
export { extractionModule, extractionNeedMs, extractionRunning } from './modules/extraction';
export { canCarryCaptive, captiveModule, captiveSide } from './modules/captive';
export {
  operationModule,
  operationStatus,
  forceHp,
  type OperationStatus,
} from './modules/operation';
export {
  minefieldModule,
  MINE_CHARGE_STAT,
  MINE_HIT_STAT,
  MINEFIELD_MAX_CHARGE,
  MINE_HIT_MAX,
  MINE_COOLDOWN_HOURS,
} from './modules/minefield';
export { isReconFleet, RECON_TRAIT } from './state/recon';
export {
  isMineFleet,
  mineFleetVisible,
  mineDetectionRange,
  MINE_UNIT,
  MINE_TRAIT,
  MINE_DETECTION_RANGE,
} from './state/minefields';
export { autoRetreatDue, type AutoRetreatDue } from './state/autoRetreat';
export { RETREAT_THRESHOLDS, type RetreatThreshold } from './modules/standingOrders';
export { hullFraction, maxHull } from './util/repair';
export { defHasTrait, unitHasTrait, stacksHaveTrait } from './data/traits';
export {
  marketModule,
  isTradable,
  marketMinUnitPrice,
  MARKET_COMMISSION,
  type MarketEmbargoCapability,
} from './modules/market';
export {
  traderModule,
  traderOf,
  traderShift,
  traderBuyCost,
  traderSellValue,
  traderShiftAfter,
  traderAffordable,
  TRADER_MAX_UNITS,
} from './modules/trader';
export { spyLevelsModule } from './modules/spyLevels';
export {
  SPY_LINES,
  SPY_RANK_THRESHOLDS,
  SPY_MAX_RANK,
  SPY_XP,
  SPY_RECON_XP_HOURS,
  SPY_RANK_STEP,
  SPY_GUARD_RANK_BONUS,
  spyLineOf,
  spyLineXp,
  spyRank,
  spyRanks,
  spyRankSum,
  spyOpRank,
  spyRankFee,
  spyRankTime,
  splitGuardXp,
} from './state/spyLevel';
export {
  espionageModule,
  BASE_SPY_AGENTS,
  COUNTER_POSTED,
  MISSION_HOURS,
  RECON_LAYERS,
  SPY_OP_COST,
  SPY_OP_MICRO,
  spyOpFee,
  BASE_CHANCE as SPY_BASE_CHANCE,
  CHANCE_MIN as SPY_CHANCE_MIN,
  CHANCE_MAX as SPY_CHANCE_MAX,
  BASE_DETECT_SUCCESS as SPY_DETECT_SUCCESS,
  BASE_DETECT_FAILED as SPY_DETECT_FAILED,
  CREW_BONUS as SPY_CREW_BONUS,
  DEVELOPMENT_CHANCE_BONUS as SPY_DEVELOPMENT_BONUS,
  MAX_AGENTS_PER_WORLD,
  TURNED_HOURS,
  MAX_SPY_ROSTER,
  counterIntelOf,
  SPY_SALARY,
  paidSpies,
} from './modules/espionage';
export {
  spyPath,
  spyRoute,
  spyTravelMs,
  spyJourneyMs,
  spyRoster,
  spyHome,
  spyStandsAt,
  spyTerritoryFactor,
  spyTurnBack,
  spyWay,
  spyWayAt,
  SPY_SPEED,
  SPY_NEUTRAL_FACTOR,
  SPY_ENEMY_FACTOR,
} from './state/spyTravel';
export { spyKnownOwner } from './state/spyKnowledge';
export { diplomacyModule } from './modules/diplomacy';
export { botDiplomacyModule } from './modules/botDiplomacy';
export {
  botFavour,
  botEmbargoes,
  favourBelow,
  approvalView,
  FAVOUR_BASE,
  FAVOUR_EMBARGO,
  FAVOUR_WAR,
  FAVOUR_PEACE_ACCEPT,
  FAVOUR_PACT_ACCEPT,
  FAVOUR_WAR_DECLARED_HIT,
  FAVOUR_SPY_CAUGHT_HIT,
  FAVOUR_WAR_DECAY_PER_DAY,
  FAVOUR_HEAL_PER_DAY,
  type ApprovalLedger,
} from './state/botFavour';
export { hungerModule, HUNGER_MULT } from './modules/hunger';
export { GAME_MODULES } from './gameModules';

export type { SwarmRepelRecord, MissionFacts } from './state/gameState';
export { swarmNetPlan, RELAY_POST_TRAIT, type SwarmNetPlan } from './util/swarmNetTactics';
export {
  campaignWaveId,
  waveStagingWorld,
  producedForcesAt,
  isProducedForce,
  musterPlan,
  RALLY_TRAIT,
  type MusterPlan,
} from './util/pveStaging';

export { rocketMinesModule } from './modules/rocketMines';
export {
  rocketMinelayer,
  rocketMineModule,
  isRocketMineFleet,
  isMissileFleet,
  isOrdnanceFleet,
  missileModule,
  missileWarhead,
  ROCKET_MINE_UNIT,
  ROCKET_MINE_TRAIT,
  MISSILE_UNIT,
  MISSILE_TRAIT,
  MISSILE_SALVO,
} from './state/ordnance';
export type {
  RocketMineControl,
  MineInstallation,
  RocketMineMode,
  OrdnanceState,
} from './state/ordnance';

export { attacks, combatantKey } from './state/battle';
export { inspectBattle, type BattleReadout, type BattleModifier } from './state/battleReadout';
// The value of time (TEC-1) and paid queue speed-ups (TEC-3): the host prices a speed-up with
// the same functions the core checks the price with (TEC-3.1).
export { hasTimeValue, resourceCardHours, resourceForHours } from './util/timeValue';
export { finishesFree, speedupLeftHours, speedupPrice, type QueueRef } from './util/speedup';
