import type { ActorId } from '../../core/actors/types';
import type { FireballState } from '../../types/simulation';
import type { ResolvedYamaEncounterConfig } from './contractConfig';

/**
 * Yama's public per-tick payload: what the renderer, UI and replay may read.
 *
 * Lives beside the encounter rather than in core because the encounter is the producer and owns
 * the shape. `core/encounters/snapshot.ts` only assembles the union.
 *
 * Everything here must be plain, readonly, `structuredClone`-safe data — the replay recorder
 * clones the whole simulation state every frame.
 */
export interface YamaPublicState {
  readonly contractId: string | null;
  readonly firstRangeMageType: 'magic' | 'range';
  readonly lastAttackKind: string | null;
  readonly lastAttackTick: number | null;
  readonly waveConfig: ResolvedYamaEncounterConfig['waves'];
  readonly attackPattern: ResolvedYamaEncounterConfig['attackPattern'];
}

/** One Shadow Crash set in the air. */
export interface YamaCrashSet extends FireballState {
  /**
   * The simulated partner it is aimed at, the only one it can hurt; absent for the user's own. A partner's
   * `phaseIndex` counts as the user's does (three to a burst, scheduled ones up from a multiple of three
   * and the practice button's down) from a start of its own, so that no two sets share one.
   */
  readonly targetId?: ActorId;
}

export interface YamaVisuals {
  /** The first active fireball, or an inactive sentinel. Kept for single-fireball consumers. */
  readonly fireballState: YamaCrashSet;
  /** The user's sets first, then a partner's. */
  readonly fireballStates: readonly YamaCrashSet[];
}
