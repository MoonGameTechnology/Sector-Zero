import { z } from 'zod';
import type { GameState } from './gameState';
import { getStance, hasMapShare, offerKey, offerInvolves, pairHas, pairKey } from './diplomacy';

const id = z.string().min(1).max(128);
const revision = z.number().int().positive().safe();
const side = z.object({
  territory: id.optional(),
  passage: z
    .object({ provinces: z.array(id).min(1).max(128).nullable(), landing: z.boolean() })
    .optional(),
  shares: z
    .array(z.object({ resource: id, percent: z.number().int().min(1).max(100) }))
    .min(1)
    .max(64)
    .optional(),
  // Historical receipts may contain payments. New offers and their acceptance reject them.
  payment: z.object({ resource: id, amount: revision }).optional(),
});
export const treatySchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('offer'),
    target: id,
    replaces: revision.optional(),
    give: side,
    request: side,
  }),
  z.object({ op: z.enum(['accept', 'decline', 'withdraw', 'end']), target: id, id: revision }),
]);
const embargoModeSchema = z.enum(['off', 'buy', 'sell', 'both']);
export const embargoSchema = z.object({
  target: id,
  changes: z
    .array(z.object({ resource: id, mode: embargoModeSchema }))
    .min(1)
    .max(64),
});
export type TreatyCommand = z.infer<typeof treatySchema>;
export type EmbargoChange = z.infer<typeof embargoSchema>['changes'][number];
export type TreatySide = z.infer<typeof side>;
// A live host can still be running a game's pinned, older diplomacy reducer.
export function blocksTreatyOrder(state: GameState, actor: string, payload: unknown): boolean {
  const result = treatySchema.safeParse(payload);
  if (!result.success) return true;
  const command = result.data;
  const terms =
    command.op === 'offer'
      ? command
      : command.op === 'accept'
        ? treatyHistory(state, actor, command.target).find((row) => row.id === command.id)
        : undefined;
  return !!(terms?.give.payment || terms?.request.payment);
}
export type EmbargoMode = z.infer<typeof embargoModeSchema>;
export interface Treaty {
  id: number;
  at: number;
  from: string;
  to: string;
  give: TreatySide;
  request: TreatySide;
  rates?: Partial<Record<'give' | 'request', Record<string, number>>>;
  status: 'pending' | 'active' | 'declined' | 'withdrawn' | 'ended' | 'replaced' | 'completed';
}
export function projectTreaties(
  view: Pick<GameState, 'treaties' | 'resourceEmbargoes'>,
  viewer: string,
): void {
  if (view.treaties) {
    for (const key of Object.keys(view.treaties))
      if (!pairHas(key, viewer)) delete view.treaties[key];
    if (!Object.keys(view.treaties).length) delete view.treaties;
  }
  if (view.resourceEmbargoes) {
    for (const key of Object.keys(view.resourceEmbargoes))
      if (!offerInvolves(key, viewer)) delete view.resourceEmbargoes[key];
    if (!Object.keys(view.resourceEmbargoes).length) delete view.resourceEmbargoes;
  }
}
export function treatyHistory(state: GameState, a: string, b: string): readonly Treaty[] {
  return state.treaties?.[pairKey(a, b)] ?? [];
}

export function grantsPassage(
  state: GameState,
  owner: string | null,
  guest: string,
  province: string,
  landing = false,
): boolean {
  if (!owner) return false;
  const current = treatyHistory(state, owner, guest).find(
    (row) => row.status === 'active' && (row.give.passage || row.request.passage),
  );
  const grant = (current?.from === owner ? current.give : current?.request)?.passage;
  return (
    !!grant &&
    (!landing || grant.landing) &&
    (!grant.provinces || grant.provinces.includes(province))
  );
}
export function grantsLanding(
  state: GameState,
  owner: string | null,
  guest: string,
  province: string,
  allied = owner !== null && getStance(state, owner, guest) === 'alliance',
): boolean {
  return (
    owner !== null &&
    (owner === guest ||
      allied ||
      hasMapShare(state, owner, guest) ||
      grantsPassage(state, owner, guest, province, true))
  );
}
export function embargoMode(
  state: GameState,
  from: string,
  to: string,
  resource: string,
): EmbargoMode {
  return state.resourceEmbargoes?.[offerKey(from, to)]?.[resource] ?? 'off';
}
export function goodsBlocked(
  state: GameState,
  seller: string,
  buyer: string,
  resource: string,
): boolean {
  const sale = embargoMode(state, seller, buyer, resource);
  const purchase = embargoMode(state, buyer, seller, resource);
  return sale === 'both' || sale === 'sell' || purchase === 'both' || purchase === 'buy';
}
