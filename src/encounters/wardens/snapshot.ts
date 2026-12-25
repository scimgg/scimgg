import type { WardensSetup } from './controls';
import type { FallenTiles } from './floor';

/** The Warden's public per-tick payload: plain, `structuredClone`-safe data the recorder copies every frame. */
export interface WardensPublicState
  extends Omit<WardensSetup, 'rowsStanding' | 'fallingFloor' | 'zebakPathLevel' | 'babaPathLevel'> {
  /** Absent only in a recording from before path levels, which was fought at level 0. */
  readonly zebakPathLevel?: number;
  readonly babaPathLevel?: number;
  readonly stage: 'enrage' | 'defeated';
  /** Ticks since the Warden healed; negative before it. It stops on the killing tick. */
  readonly clock: number;
  /** Rows standing now, not as the run opened (`start`). */
  readonly rowsStanding: number;
  /** The collapse as it stands, which the floor is drawn from. */
  readonly fallenTiles: FallenTiles;
  /** Set on a run whose rows never fall (`WARDENS_FALLING_FLOOR_KEY`). */
  readonly floorHeld?: true;
}

export type WardensVisuals = Record<string, never>;
