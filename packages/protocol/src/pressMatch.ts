export interface PressPoint {
  x: number;
  y: number;
}
export interface PressMap {
  mapId: string;
  nodes: Array<PressPoint & { id: string; kind: string }>;
  lanes: PressPoint[][];
}
export interface PressFrame {
  preparationRemainingMs?: number;
  time: number;
  startedAt: number;
  status: 'ongoing' | 'ended';
  running: boolean;
  winner: string | null;
  players: Array<{ id: string; name?: string; score: number }>;
  owners: Record<string, string | null>;
  fleets: Array<PressPoint & { id: string; owner: string; units: number }>;
  battles: Array<{ location: string; phase: 'orbital' | 'ground'; round: number }>;
  map?: PressMap;
}
