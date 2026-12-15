import { coalitionInviteBlock } from '../../decisions/coalitionCreation';
import { coalitionOf, getOffer, getStance, hasFixedSides, type Coalition, type GameState } from '../../packages/shared-core/src/index';
import type { OfferAffordance } from './offerAffordance';

/** The same reciprocal alliance offer invites an outsider or asks a member to admit you. */
export function membershipLabel(state: GameState, me: string, peer: string, offer: OfferAffordance): string | null {
  if (hasFixedSides(state.modeId) || state.players[peer]?.ai || state.players[peer]?.npc) return null;
  const mine = coalitionOf(state, me);
  const theirs = coalitionOf(state, peer);
  if (!!mine === !!theirs) return null;
  if (mine) return offer === 'accept' ? 'coal.invite.accept' : offer === 'waiting' ? 'coal.invite.waiting' : 'coal.invite';
  return offer === 'accept' ? 'coal.invite.join' : offer === 'waiting' ? 'coal.apply.waiting' : 'coal.apply';
}

/** Fields that change the seat card's diplomacy controls between network snapshots. */
export function seatMembershipStatus(state: GameState, me: string, peer: string): string {
  return JSON.stringify([coalitionOf(state, me)?.id, coalitionOf(state, peer)?.id,
    coalitionInviteBlock(state, me, peer), getOffer(state, me, peer), getOffer(state, peer, me), getStance(state, me, peer)]);
}

/** Prefer an existing conversation with this coalition, then its founder or another available member. */
export function applicationContact(state: GameState, me: string, c: Coalition): string | undefined {
  if (coalitionOf(state, me) || hasFixedSides(state.modeId)) return undefined;
  const members = [c.founder, ...c.members.filter(id => id !== c.founder)];
  const eligible = members.filter(id => !coalitionInviteBlock(state, me, id));
  return eligible.find(id => getOffer(state, id, me) === 'alliance')
    ?? eligible.find(id => getOffer(state, me, id) === 'alliance')
    ?? eligible[0] ?? c.founder;
}
