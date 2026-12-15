/** Persistent main-game economy; Sector Zero keeps its independent run economy. */
export type MaterialSource = 'match' | 'craft' | 'salvage' | 'season' | 'commerce' | 'ad' | 'academy';

export interface MaterialLot {
  lotId: string;
  materialId: string;
  quantity: number;
  soulbound: boolean;
  source: MaterialSource;
  sourceId: string;
  acquiredAt: number;
}

export interface MetaSeasonState {
  xp: number;
  premium: boolean;
  startedAt: number;
  claimed: string[];
  choices: Record<string, string>;
  contracts: Record<string, number>;
  /** Season XP earned past the last level; each `overflow.xp` of it is one supply crate. */
  overflowXp?: number;
}

export interface MetaOperationState {
  materials: Record<string, number>;
  seasonXp: number;
  finalized: boolean;
  metrics: Record<string, number>;
  budget?: Record<string, number>;
  policyVersion?: string;
  seasonXpBudget?: number;
}

export interface MetaEconomyAccount {
  skillRanks?: import('@void/shared-core').HeroCardRanks;
  pursuitRank?: number;
  mailbox?: import('./accountMail').AccountMail[];
  heroCollection?: Record<string, import('./commanderCollection').HeroCollectionEntry>;
  scientistShards?: Record<string, number>;
  /** Shards toward each flagship hull (HPR-1.7.3); the hull is assembled at its threshold. */
  hullShards?: Record<string, number>;
  premiumAddons?: Partial<Record<'founder' | 'matchHost', number>>;
  heroProgress?: Record<string, { stars: number; tokens: number }>;
  moduleBlueprints?: Record<string, number>;
  materials: MaterialLot[];
  /** Sovereigns ◆: credited by verified Commerce and authoritative game rewards.
   *  Absent on accounts that never held any. */
  sovereigns?: number;
  /** Premium account expiry (epoch ms); absent or past = no premium. */
  premiumUntil?: number;
  supplyGoal?: string;
  season: Record<string, MetaSeasonState>;
  activeSeasonId?: string;
  /** Cosmetic unlocks; on a corporation's record (`corp:<id>`), the base styles and
   *  backdrops it bought (CORP-14, CORP-15). */
  cosmetics: string[];
  /** On a corporation's record: the applied base style; absent = `standard`. */
  corpStyle?: string;
  corpMaterials?: import('./corpInfrastructure').CorpMaterialBank;
  /** On a corporation's record: the applied backdrop; absent = `orbit`. */
  corpBackdrop?: string;
  counters: Record<string, number>;
  operations: Record<string, MetaOperationState>;
  itemSources: Record<string, { source: MaterialSource; sourceId: string }>;
}

export interface MetaEconomyReceipt {
  fingerprint: string;
  response: unknown;
}

export interface MetaMaterialListing {
  id: string;
  sellerId: string;
  sellerLogin: string;
  materialId: string;
  quantity: number;
  price: number;
  createdAt: number;
}

export interface MetaMarketPurchase {
  balance: number;
  tradeId: string;
}
