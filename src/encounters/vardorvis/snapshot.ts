import type { Coordinate } from '../../types/simulation';

export interface VardorvisState {
  /** `waiting` until he is first attacked, then `fighting`. */
  readonly phase: 'waiting' | 'fighting';
  readonly bossHp: number;
  /** Tick of the next Large Tendril wave, null until his first swing is known. */
  readonly nextAxeWaveTick: number | null;
  /** Bleed hits still to come from the last axe hit. */
  readonly bleedHitsLeft: number;
  /** While the last axe wave carries a head volley still to launch, the first tick his swing may launch it: the last volley's tick plus the gap for his health (`headGapTicks`), which may already have passed. Null before his first volley and while no volley is due; in his enrage no wave carries one, so it stays null although pairs ride his swings. */
  readonly nextHeadTick: number | null;
  readonly headsInFlight: number;
  /** The exit rock's loc: `EXIT_ROCK.fighting` (no "Leave") while the fight runs. */
  readonly exitRockLocId: number;
  /**
   * The open Strangle interface, from its open tick until it closes (the tick after it resolves); null otherwise. Spores are in component order, at their panel positions (`STRANGLE_PANEL`); `destroyedCycle` is the client cycle (tick × 30) of the tick the click on it landed, null while it stands. `resolvedTick` is the tick it was cleared or failed, left out until then so a snapshot recorded before the field existed still matches a reconstruction of an unresolved Strangle (read a missing one as null); the frame plays its closing sequence from it.
   */
  readonly strangle: {
    readonly openTick: number;
    readonly resolvedTick?: number;
    readonly spores: readonly { readonly x: number; readonly y: number; readonly destroyedCycle: number | null }[];
  } | null;
  /**
   * The first tick after the last practice phase jump: cues issued before it are the replaced fight's, for the renderer to drop. Left out until a jump, and kept after his death, so a replay seek still drops them.
   */
  readonly cueCutBeforeTick?: number;
}

export interface VardorvisVisuals {
  /** The Tendrils standing around the arena this tick, arena-local tiles. */
  readonly tendrilWall: readonly { readonly tile: Coordinate; readonly locId: number }[];
}
