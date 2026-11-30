import type { NpcActor } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import type { TickEvents } from '../../core/events/TickEvents';
import type { GameEvent } from '../../core/events/types';
import type { Coordinate } from '../../types/simulation';

/**
 * Fortis Colosseum NPC moments the server marks with a sound and nothing else the scene draws: a
 * player hit landing on a wave enemy, and the Manticore's death. The audio rules
 * (`solHereditAudioRules.ts`) choose the sound by `npcTypeId`; the emitters only say what happened.
 */
export const COLOSSEUM_NPC_HIT_EVENT = 'colosseum_npc_hit';
export const COLOSSEUM_NPC_DEATH_EVENT = 'colosseum_npc_death';

type ColosseumNpcSoundEventType = typeof COLOSSEUM_NPC_HIT_EVENT | typeof COLOSSEUM_NPC_DEATH_EVENT;

export type ColosseumNpcSoundEvent = GameEvent & {
  readonly type: ColosseumNpcSoundEventType;
  readonly actorId: ActorId;
  readonly npcTypeId: number;
  /** The footprint's centre tile (SW + floor(size / 2)), where the captures centre its `sound_area`. */
  readonly position: Coordinate;
};

export function emitColosseumNpcSound(
  tickEvents: TickEvents,
  type: ColosseumNpcSoundEventType,
  npc: Pick<NpcActor, 'id' | 'npcTypeId' | 'position' | 'size'>,
): void {
  const offset = Math.floor(npc.size / 2);
  tickEvents.emit({
    type,
    actorId: npc.id,
    npcTypeId: npc.npcTypeId,
    position: [npc.position[0] + offset, npc.position[1] + offset],
  } satisfies Omit<ColosseumNpcSoundEvent, 'eventId' | 'tick'>);
}

export function isColosseumNpcSoundEvent(
  event: GameEvent,
  type: ColosseumNpcSoundEventType,
): event is ColosseumNpcSoundEvent {
  const fields = event as Record<string, unknown>;
  const position = fields.position;
  return (
    event.type === type &&
    typeof fields.actorId === 'string' &&
    typeof fields.npcTypeId === 'number' &&
    Array.isArray(position) &&
    typeof position[0] === 'number' &&
    typeof position[1] === 'number'
  );
}
