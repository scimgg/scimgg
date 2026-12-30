import type { ActorBase } from '../actors/ActorBase';
import type { ActorId } from '../actors/types';
import type { GameEvent, PlayerEventOwner } from '../events/types';

/** The character the user plays, whoever else is in the fight. */
export const PLAYER_ACTOR_ID: ActorId = 'player';

/** The actor id of the simulated partner in `slot` (1 and up), for the whole run and whatever role plays it. */
export function partnerActorId(slot: number): ActorId {
  return `partner:${slot}`;
}

/** Whether `id` is a simulated partner's actor, for a reader that has only the id. */
export function isPartnerActorId(id: ActorId): boolean {
  return /^partner:\d+$/.test(id);
}

/** Whether `actor` is a simulated partner's character rather than the user's or an NPC. */
export function isPartner(actor: Pick<ActorBase, 'id' | 'kind'>): boolean {
  return actor.kind === 'player' && actor.id !== PLAYER_ACTOR_ID;
}

/** Whose a player event is: only a simulated partner's names anyone. {@link eventPlayerActorId} reads it. */
export function eventOwner(playerId: ActorId): PlayerEventOwner {
  return playerId === PLAYER_ACTOR_ID ? {} : { actorId: playerId };
}

/**
 * Whose player event this is (eating, a self-cast, a shove, a graphic on the player). Such an event
 * names an actor only when it is a simulated partner's (`PlayerEventOwner`); without one it is the user's, as
 * in every recording made before partners.
 */
export function eventPlayerActorId(event: GameEvent): ActorId {
  const { actorId } = event as { readonly actorId?: unknown };
  return typeof actorId === 'string' ? actorId : PLAYER_ACTOR_ID;
}
