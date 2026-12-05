import type { Coordinate } from '../../types/simulation';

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
}

export interface LeviathanVisuals {
  /** Boulders still falling. */
  readonly debris: readonly LeviathanDebris[];
  /** Tiles a landed boulder now blocks. */
  readonly blockers: readonly Coordinate[];
}
