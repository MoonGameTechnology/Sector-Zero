/**
 * The client-side build-queue vocabulary (REFM-4).
 *
 * These types describe how the game client talks about construction orders: the
 * lanes a world builds in parallel (buildings / one per production building), the queued orders waiting
 * behind the active one, and the shape `main.ts` reads back off a scheduled
 * `construction.complete` event. They lived inside `main.ts` until the dossier
 * module needed the same words; a shared home keeps one truth instead of two
 * structurally-identical declarations drifting apart.
 *
 * Types only — the queue itself (`buildQueues`) stays the host's live state.
 */

/** A world builds in parallel lanes — buildings, plus one per production building
 *  (BLD-2.1); each has its own active order + queue. The vocabulary is the core's. */
export type { BuildLane } from '../../packages/shared-core/src/index';

/** What an order does: raise a new building, level an existing one, or train units. */
export type BuildKind = 'building' | 'upgrade' | 'unit';

/** One order waiting in a lane (`count` > 1 only for units). */
export interface QueuedBuild {
  kind: BuildKind;
  id: string;
  count: number;
  /** Боец десантного челнока (SHU-5.2): он едет в заказ и в цену вместе с машиной. */
  troop?: string;
}

/** The payload of a scheduled `construction.complete` event, as the UI reads it —
 *  every field optional because it arrives from state, not from a typed builder. */
export interface ConstructionPayload {
  durationHours?: number;
  troop?: string;
  kind?: 'building' | 'unit' | 'upgrade';
  planetId?: string;
  building?: string;
  unit?: string;
  count?: number;
  level?: number;
}

/** The order currently running in a lane: when it lands, its scheduling seq, payload. */
export interface ActiveBuild {
  at: number;
  seq: number;
  payload: ConstructionPayload;
}
