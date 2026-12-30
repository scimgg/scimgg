import type { Coordinate } from '../../types/simulation';

export type XarpusQuadrant = 'nw' | 'ne' | 'sw' | 'se';

export interface XarpusPublicState {
  /** 1 while he feeds, 2 while he spits, 3 from the screech. Absent once he is dead. */
  readonly stage?: 1 | 2 | 3;
  /** The quadrant he stares at, from the first stare on. */
  readonly stare?: XarpusQuadrant;
  /** The last practice jump's tick: the renderer drops the replaced fight's earlier cues. */
  readonly cueCutBeforeTick?: number;
}

export interface XarpusVisuals {
  readonly pools: readonly { readonly tile: Coordinate; readonly spawnTick: number; readonly rotation: number }[];
}
