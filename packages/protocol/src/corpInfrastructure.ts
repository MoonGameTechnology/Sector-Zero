/** Persistent corporation infrastructure, outside the match simulation. */
export interface CorpBuildingLevel {
  cost: number;
  materials?: Record<string, number>;
  durationMs: number;
  headquarters: number;
  influencePerDay: number;
  constructionReduction: number;
  /** Members the corporation needs to order this level, recruits not counted (CORP-6). */
  members?: number;
  /** AvA battles the corporation has played, on either side, to order this level. */
  battles?: number;
  /** The largest AvA battle this level opens, players per side (CORP-7, operations center). */
  maxFormat?: number;
  /** Protected equipment loans per corporation and battle. */
  warehouseItems?: number;
  /** Number of corporation medals in the shared public showcase. */
  showcaseSlots?: number;
  monument?: boolean;
}

export interface CorpPublicFacilities {
  engineeringLevel?: number;
  warehouseItems?: number;
  showcaseSlots?: number;
  showcase?: string[];
  monument?: boolean;
}
export type CorpShowcaseError = 'E_FORBIDDEN' | 'E_CORP_HALL_REQUIRED' | 'E_CORP_MEDAL_NOT_EARNED' | 'E_BAD_SHOWCASE';
export type CorpShowcaseResult = { ok: true } | { ok: false; code: CorpShowcaseError };

/** What the level requirements are checked against (CORP-6). */
export interface CorpStanding {
  members: number;
  battles: number;
}

export interface CorpBuildingDef {
  id: string;
  nameKey: string;
  descriptionKey: string;
  levels: CorpBuildingLevel[];
}

export interface CorpBuildOrder {
  buildingId: string;
  /** Compare-and-swap guard: a retried request cannot buy the following level. */
  expectedLevel: number;
  price?: string;
  requestId?: string;
}

export interface CorpConstruction {
  buildingId: string;
  level: number;
  startedAt: number;
  completesAt: number;
  cost: number;
}

export interface CorpInfrastructureState {
  levels: Record<string, number>;
  construction: CorpConstruction | null;
  accruedAt: number;
  /** Fractional influence numerator, in influence × milliseconds per day. */
  remainder: number;
}

export type CorpBuildError =
  | 'E_FORBIDDEN'
  | 'E_CORP_BUILDING'
  | 'E_CORP_BUILD_BUSY'
  | 'E_CORP_BUILD_LEVEL'
  | 'E_CORP_BUILD_MAX'
  | 'E_CORP_BUILD_REQUIRES'
  | 'E_CORP_BUILD_MEMBERS'
  | 'E_CORP_BUILD_BATTLES'
  | 'E_CORP_MATERIALS'
  | 'E_CORP_PRICE'
  | 'E_CORP_PAYMENT_PENDING'
  | 'E_IDEMPOTENCY_CONFLICT'
  | 'E_INSUFFICIENT';

export interface CorpBuildingView extends CorpBuildingDef {
  level: number;
  next: (CorpBuildingLevel & { actualDurationMs: number; price?: string }) | null;
  blocked: CorpBuildError | null;
}

export interface CorpInfrastructureView extends CorpStanding {
  corpId: string;
  serverNow: number;
  influence: number;
  influencePerDay: number;
  constructionReduction: number;
  canBuild: boolean;
  construction: CorpConstruction | null;
  buildings: CorpBuildingView[];
}

export type CorpInfrastructureResult =
  { ok: true; infrastructure: CorpInfrastructureView } | { ok: false; code: CorpBuildError };

/** Private server-to-server construction ticket. No player identity is retained. */
export interface CorpBuildTicket {
  id: string;
  corpId: string;
  order: CorpBuildOrder;
  materials: Record<string, number>;
}
export type CorpBuildPreparation = { ok: true; ticket: CorpBuildTicket } | { ok: false; code: CorpBuildError };
export type CorpBuildSettlement = { state: 'unknown' } | { state: 'applied' } | { state: 'rejected'; code: CorpBuildError };
export interface CorpMaterialMovement {
  id: string;
  at: number;
  match?: { id: string; login: string };
  kind: 'match' | 'contribution' | 'construction' | 'refund' | 'arsenal';
  amounts: Record<string, number>;
  status: 'pending' | 'spent' | 'refunded' | 'complete';
}
export interface CorpDailyDeposit {
  day: number;
  login: string;
  amounts: Record<string, number>;
}
export interface CorpMaterialBank {
  daily?: CorpDailyDeposit[];
  goal?: string;
  available: Record<string, number>;
  pending?: CorpBuildTicket;
  history: CorpMaterialMovement[];
}
export interface CorpMaterialsView {
  daily?: CorpDailyDeposit[];
  goal?: string;
  corpId: string;
  pending: boolean;
  materials: { id: string; nameKey: string; personal: number; available: number; reserved: number }[];
  history: CorpMaterialMovement[];
}

/** Each production order makes one corporation-owned copy of this combat module. */
export const CORP_POOL = '@battle-stock';
export const MAX_CORP_BATCH = 6;
export interface CorpArsenalRecipe {
  /** The base quote is for three battles. Longer service uses its own signed price. */
  extended?: Array<{ battles: 5 | 7; quote: string; materials: Record<string, number> }>;
  /** Echo on craft so a stale catalogue cannot charge a revised price. */
  quote: string;
  defId: string;
  warehouseLevel: number;
  materials: Record<string, number>;
}

export interface CorpArsenalProductionView {
  engineeringLevel?: number;
  warehouseLevel: number;
  canCraft: boolean;
  available: Record<string, number>;
  recipes: readonly CorpArsenalRecipe[];
}
