import type { ActorId } from '../../core/actors/types';

/** What the fight says of a simulated partner. */
export interface VerzikPartnerSnapshot {
  readonly id: ActorId;
  /**
   * Once it has died, the last tick its body is in the room. The scene and the minimap show it for as long
   * (`partnerTimeline.ts`).
   */
  readonly bodyLastTick?: number;
}

export interface VerzikPublicState {
  /**
   * The fight's stage while it is active. A run started in Phase 2 reads 2, then 2.5 once the Reds
   * have started or her HP is at their threshold, until the Phase 3 actor spawns (its transition
   * included); from then on, and for a run started in Phase 3, it reads 3. Absent once the fight is
   * over.
   */
  readonly stage?: 2 | 2.5 | 3;
  /**
   * The tick of the last practice jump. The renderer drops the replaced fight's cues, those issued
   * before it (`VerzikSceneCompositor`). Kept after the kill, so a replay seek still drops them.
   */
  readonly cueCutBeforeTick?: number;
  /** The simulated partners, by slot. Absent in a fight without any. */
  readonly partners?: readonly VerzikPartnerSnapshot[];
  /** The raid scale this fight runs on, whatever is chosen for the next. Beside {@link partners}, for them to go by. */
  readonly raidScale?: number;
}

export type VerzikVisuals = Record<string, never>;
