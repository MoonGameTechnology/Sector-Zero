import type { ArsenalItem } from '@void/shared-core';
import type { MaterialSource } from './metaEconomy';
import type { MedalRewardGrant } from './playerProfile';

/** Main-game economy wire model. No Sector Zero balances or client-awarded value. */
export interface MetaMaterialView {
  id: string;
  nameKey: string;
  tradable: number;
  soulbound: number;
  /** A card (TEC-5): applied in a match for `hours` of speed-up or of a resource. */
  card?: { kind: 'speedup' | 'resources'; hours: number; units?: number; resource?: string };
}

export interface MetaIngredientView {
  materialId: string;
  required: number;
  tradable: number;
  soulbound: number;
}

export interface MetaRecipeView {
  id: string;
  defId: string;
  ingredients: MetaIngredientView[];
  canCraft: boolean;
  requiresSoulbound: boolean;
  salvage: Array<{ materialId: string; quantity: number }>;
}

/** What one cell of the season track grants, as the catalog says (2026-11-26): the season
 *  screen draws its icon and amount from it. */
export interface MetaSeasonRewardView {
  labelKey: string;
  materials?: Record<string, number>;
  module?: string;
  choices?: string[];
  cosmetic?: string;
  goalMaterials?: boolean;
  warrants?: number;
  /** A degree of the season medal: 3 = III, 2 = II, 1 = I. */
  medal?: 1 | 2 | 3;
}

export interface MetaSeasonView {
  id: string;
  nameKey: string;
  startsAt: number;
  endsAt: number;
  levels: number;
  xpPerLevel: number;
  /** Season XP for each UTC day with the player's own orders in a match. */
  dailyXp?: number;
  xp: number;
  level: number;
  premium: boolean;
  active: boolean;
  started: boolean;
  archived: boolean;
  contracts: Array<{
    id: string;
    metric: string;
    target: number;
    progress: number;
    xp: number;
    available: boolean;
    completed: boolean;
  }>;
  milestones: Array<{
    level: number;
    free: string;
    premium: string;
    freeClaimed: boolean;
    premiumClaimed: boolean;
    choices: string[];
    /** The module a free reward grants outright (not a choice); absent otherwise. */
    module?: string;
    /** The full grant of each track; absent from a server before 2026-11-26. */
    freeReward?: MetaSeasonRewardView;
    premiumReward?: MetaSeasonRewardView;
  }>;
  /** Past the last level: a crate per `xp` of season XP; `crates` granted, `progress` toward
   *  the next one. Absent when the season has no overflow. */
  overflow?: { xp: number; reward: MetaSeasonRewardView; crates: number; progress: number };
}

/** The end-of-match drop tables as the server rolls them, so the arsenal can disclose
 *  the odds instead of keeping a copy that could drift from the server's file. */
export interface MetaDropOddsView {
  /** A drop is guaranteed on the `pityAfter`-th dry match; 0 disables that guarantee. */
  pityAfter: number;
  /** Chance by final place, ascending `maxPlace`: the first row with `place <= maxPlace`. */
  byPlace: Array<{ maxPlace: number; chance: number }>;
  pool: Array<{ kind: 'hull' | 'module'; defId: string; weight: number }>;
}

/** One shelf of the Sovereign store, priced for THIS account (owned modules leave the price). */
export interface MetaStoreOfferView {
  id: string;
  category: 'premium' | 'modules' | 'materials' | 'styles';
  /** Sovereigns to pay now. */
  price: number;
  /** Price before the pack discount, when a discount applies. */
  fullPrice?: number;
  addon?: 'founder' | 'matchHost';
  addonUntil?: number;
  premiumDays?: number;
  premiumSeason?: string;
  modules?: Array<{ defId: string; owned: boolean }>;
  materials?: Record<string, number>;
  /** A corporation base style (CORP-14). Bought by the head for the corporation through
   *  `/meta-economy/corp-style/buy`, so `blocked` never covers it: the caller's corporation
   *  is in `GET /meta-economy/corp-style`. */
  corpStyle?: string;
  /** A corporation backdrop (CORP-15): bought and applied like a base style. */
  corpBackdrop?: string;
  /** Lifetime purchases allowed per account; absent = unlimited. */
  limit?: number;
  bought: number;
  /** `owned` — every module or the season track is already open; `limit` — bought out;
   *  `season` — the season is not running. Absent while the offer can be bought. */
  blocked?: 'owned' | 'limit' | 'season' | 'premium';
}

export interface ModuleUpgradeQuote {
  itemId: string;
  mode: 'stars' | 'rarity';
  grade: number;
  rarity: string;
  next: number | string | null;
  cap: number;
  chance: number;
  misses: number;
  pity: number;
  warrants: number;
  ingredientIds: string[];
  blueprint?: string;
  blueprintOwned?: number;
  binds: boolean;
  reason: string | null;
}
export interface ModuleUpgradeCommand {
  requestId: string;
  itemId: string;
  mode: 'stars' | 'rarity';
  grade: number;
  rarity: string;
  ingredientIds: string[];
  allowSoulbound: boolean;
}
export interface MetaEconomyView {
  /** Account progress towards permanent hero flagship hulls. */
  hullShards?: Record<string, number>;
  moduleUpgrades?: ModuleUpgradeQuote[];
  moduleBlueprintOdds?: { first: number; other: number };
  warrants?: number;
  moduleBlueprints?: Record<string, number>;
  catalogVersion: string;
  materials: MetaMaterialView[];
  recipes: MetaRecipeView[];
  supplyGoal: string | null;
  items: ArsenalItem[];
  salvageableItemIds: string[];
  seasons: MetaSeasonView[];
  cosmetics: string[];
  /** Absent from a server that predates the arsenal's odds disclosure. */
  drops?: MetaDropOddsView;
  /** Sovereigns ◆ on the account. Absent from a server without the store. */
  sovereigns?: number;
  /** Premium account expiry (epoch ms), or null without premium. */
  premiumUntil?: number | null;
  cardWheel?: import('./cardWheel').CardWheelView;
  store?: MetaStoreOfferView[];
  /** What premium gives, from the catalogue: shown before it is bought. */
  premiumPerks?: { dailySovereigns: number; extraDailyAds: number };
  /** Today's daily Sovereigns of a running premium; null without premium. */
  premiumDaily?: { amount: number; claimed: boolean } | null;
  /** Rewarded-ad supplies taken today (UTC) and today's limit (premium adds to it). */
  ads?: { used: number; limit: number };
  /** Act X's reward choice (ONB-28): offered once the act is recorded, until it is taken.
   *  `shards` — what each scientist would get (exactly what unlocks them). Absent when
   *  there is nothing to choose. */
  graduation?: { modules: string[]; scientists: Array<{ id: string; shards: number }> };
}

export interface MetaCommandReceipt {
  corpUnassigned?: boolean;
  treasury?: { name: string; amounts: Record<string, number> };
  /** Final match calculation, including a durable zero-award eligibility decision. */
  matchReward?: {
    collectionReward?: import('./accountMail').MatchCollectionReward;
    heroTokens?: { hero: string; count: number };
    version: number;
    reason: 'active' | 'eliminated' | 'inactive' | 'no-contribution';
    score: number;
    scoreDivisor: number;
    /** Per-match Sovereign ceiling applied after the division. */
    maxSovereigns: number;
    kills: number;
    killsPerWarrant: number;
    baseWarrants: number;
    killWarrants: number;
    baseMaterials: number;
    veteranPoints: number;
    veteranMaterials: number;
    moduleChance: number;
  };
  id: string;
  kind: string;
  at: number;
  materials?: Array<{ materialId: string; quantity: number; soulbound: boolean }>;
  itemIds?: string[];
  /** Act X's chosen reward (ONB-28). */
  graduation?: { module: string; scientist: string; scientistShards: number };
  seasonXp?: number;
  warrants?: number;
  /** Sovereigns paid for a store offer. */
  sovereignsSpent?: number;
  /** Premium account expiry after the purchase. */
  premiumUntil?: number;
  /** Sovereigns credited by match/medal rewards or the premium daily claim. */
  sovereignsGranted?: number;
  /** The corporation base style or backdrop bought or applied. */
  corpStyle?: string;
  /** Medal degrees this command paid for, each once per account. */
  medals?: MedalRewardGrant[];
  soulbound?: boolean;
  drop?: { kind: 'hull' | 'module'; defId: string; forced: boolean } | null;
  dropOdds?: { chance: number; pity: number; forced: boolean; tablesHash: string };
  spentMaterials?: Array<{
    materialId: string;
    quantity: number;
    soulbound: boolean;
    lotId: string;
    source: MaterialSource;
    sourceId: string;
  }>;
  consumedItem?: {
    itemId: string;
    defId: string;
    origin: ArsenalItem['origin'];
    soulbound: boolean;
    sourceId?: string;
  };
  moduleUpgrade?: { itemId: string; mode: 'stars' | 'rarity'; success: boolean; from: number | string; to: number | string; chance: number; seed: string; consumedIds: string[]; consumedItems: ArsenalItem[]; warrants: number };
  moduleBlueprint?: string;
  moduleBlueprintRoll?: { seed: string; chance: number; policy: string };
  goalElapsedMs?: number;
  firstSelectedCraft?: boolean;
  seasonCompleted?: boolean;
}

export type MetaCommandResult =
  { ok: true; receipt: MetaCommandReceipt } | { ok: false; code: string };

export interface MetaMatchRewardsView {
  receipts: MetaCommandReceipt[];
  /** False while no successful final settlement receipt has been committed. */
  finalReady: boolean;
}

export interface MetaCraftCommand {
  requestId: string;
  recipeId: string;
  allowSoulbound: boolean;
}
export interface MetaSupplyGoalCommand {
  requestId: string;
  recipeId: string | null;
}
export interface MetaSalvageCommand {
  requestId: string;
  itemId: string;
}
export interface MetaSelectPassCommand {
  requestId: string;
  seasonId: string;
}
/** Act X's reward choice (ONB-28): a blueprint and a scientist, once per account. */
export interface MetaGraduationCommand {
  requestId: string;
  module: string;
  scientist: string;
}
export interface MetaSeasonChoiceCommand {
  requestId: string;
  seasonId: string;
  level: number;
  defId: string;
}
export interface MetaPremiumDailyCommand {
  requestId: string;
}
export interface MetaStoreBuyCommand {
  requestId: string;
  offerId: string;
}
