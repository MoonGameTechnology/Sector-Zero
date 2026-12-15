import type { CorpEmblemId } from './corpIdentity';

export type BoardKind = 'players' | 'corps';

export interface BoardIdentity {
  corpId?: string;
  emblemId?: CorpEmblemId;
  corpName?: string;
  portrait?: number;
  seasonPortrait?: boolean;
  /** Positive is up. Absent when there is no observation seven UTC days ago. */
  change?: number;
}

export interface BoardRow extends BoardIdentity {
  rank: number;
  name: string;
  score: number;
  members?: number;
  me?: boolean;
}

export interface BoardView {
  rows: BoardRow[];
  me: BoardIdentity & { rank: number | null; score: number; name: string | null };
  total: number;
}
