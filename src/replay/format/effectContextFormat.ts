import type { ReplayEffectContextFrame, ReplayEffectSourceState } from '../../render/core/replayEffectContext';
import type { NpcSnapshot } from '../../types/simulation';

/**
 * The NPC fields a clip's opening context keeps: the ones the effect, actor and primary-cue indexes
 * read. Anything added here becomes part of every clip, so add only what playback reads.
 */
export type ReplayEffectContextNpc = Pick<
  NpcSnapshot,
  | 'id'
  | 'npcTypeId'
  | 'archetypeId'
  | 'role'
  | 'alive'
  | 'position'
  | 'previousPosition'
  | 'movementPath'
  | 'crawlMovement'
  | 'facingAngle'
  | 'lockedFacing'
  | 'actionFacing'
  | 'combatTargetId'
  | 'size'
  | 'hp'
  | 'maxHp'
  | 'spawnTick'
  | 'despawnTick'
  | 'outline'
>;

/** One frame of a clip's opening context as the clip stores it: its NPCs hold only {@link ReplayEffectContextNpc}. */
export interface StoredReplayEffectContextFrame extends Omit<ReplayEffectContextFrame, 'state'> {
  readonly state: Omit<ReplayEffectSourceState, 'npcs'> & { readonly npcs: readonly ReplayEffectContextNpc[] };
}
