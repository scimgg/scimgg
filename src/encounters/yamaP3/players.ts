import type { ActorId } from '../../core/actors/types';
import type { EncounterCommandContext, EncounterPartyMember } from '../../core/encounters/types';
import { isPartner, PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import { isYamaDuoSide, type YamaDuoSide } from './constants';
import type { FireballBurstLines } from './fireball';

/**
 * The base fight with a simulated partner in it: who the mechanics reach and whose Shadow Crash
 * runs which way. Evidence and policies: `docs/encounters/yama-facts-spec.md`, "Two characters".
 */

/** The most simulated partners the base fight holds beside the user: it is a duo at most. */
export const YAMA_MAX_PARTNERS = 1;

export type YamaPlayer = Pick<EncounterPartyMember, 'id' | 'actor' | 'position'>;

/**
 * Everyone Yama's mechanics can reach: the user's character first, whatever its state, then each living
 * partner. One can die after its hook's context was made, so that is read again here.
 */
export function yamaPlayersIn({ party }: { readonly party: readonly YamaPlayer[] }): readonly YamaPlayer[] {
  return party.filter(({ id, actor }) => id === PLAYER_ACTOR_ID || actor.alive);
}

/** The same party for a practice command, whose context has none. */
export function yamaPartyOnCommand(ctx: Pick<EncounterCommandContext, 'world' | 'playerPos'>): readonly YamaPlayer[] {
  const user = ctx.world.getPlayer();
  return [
    ...(user === null ? [] : [{ id: user.id, actor: user, position: ctx.playerPos }]),
    ...ctx.world
      .getPlayers()
      .filter(isPartner)
      .map((actor) => ({ id: actor.id, actor, position: actor.position })),
  ];
}

/** The side the user practices as, which only the base fight lets them choose. */
export function yamaPracticeSide({ duoSide }: Readonly<Partial<MechanicsConfig>>): YamaDuoSide {
  return isYamaDuoSide(duoSide) ? duoSide : 'player1';
}

/** The side whose Shadow Crash diagonal `playerId` gets: the user's as they practice, a partner's the other. */
export function yamaDuoSideOf(playerId: ActorId, practiceAs: YamaDuoSide): YamaDuoSide {
  if (playerId === PLAYER_ACTOR_ID) return practiceAs;
  return practiceAs === 'player1' ? 'player2' : 'player1';
}

/** `playerId`'s lines of a burst that has these for the user: a partner's open on the other axis. */
export function yamaBurstLinesOf(playerId: ActorId, users: FireballBurstLines): FireballBurstLines {
  if (playerId === PLAYER_ACTOR_ID) return users;
  return {
    start: users.start === 'vertical' ? 'horizontal' : 'vertical',
    side: yamaDuoSideOf(playerId, users.side),
  };
}

/**
 * Where the partner stands when a run opens: in the square both players of a duo land in, and not the user's
 * default start. The user can land on it too; players may share a tile.
 */
export const YAMA_PARTNER_START: Readonly<Coordinate> = [32, 38];
