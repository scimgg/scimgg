import type { Coordinate } from '../../types/simulation';
import type { LeviathanSpecial } from './specials';

/** A boulder: its shadow shows from `thrownTick` and it lands on `landTick`. */
export interface LeviathanDebris {
  readonly tile: Coordinate;
  readonly thrownTick: number;
  readonly landTick: number;
  /** It stays as a blocker once landed. */
  readonly permanent: boolean;
}

export interface LeviathanState {
  /** Zero-based step of the volley sequence. */
  readonly volleyStep: number;
  readonly stunnedUntilTick: number;
  readonly enraged: boolean;
  /** The special every wound of this run starts, where its setup chose one. Absent, they alternate. */
  readonly forcedSpecial?: LeviathanSpecial;
}

export interface LeviathanVisuals {
  /** Boulders still falling. */
  readonly debris: readonly LeviathanDebris[];
  /** Tiles a landed boulder now blocks. */
  readonly blockers: readonly Coordinate[];
  /** The `blockers` a Smoke Blast spit left; the rest are a roar's. Visual only: they are drawn unturned. */
  readonly spitBlockers: readonly Coordinate[];
}
