import type { Coordinate } from '../../types/simulation';

export type WardenHazardKind = 'spikes' | 'slam' | 'gaze' | 'magic' | 'vent' | 'bile';

export interface DukePose {
  readonly clip: 'wake' | 'slam' | 'magic' | 'fastMagic' | 'gaze' | 'bile';
  readonly startTick: number;
  /**
   * Bile only: the player's tile when Duke spat, which the spit's flight time depends on. Absent in
   * Duke replay version 1 recordings, whose saved frames still play back.
   */
  readonly target?: Coordinate;
}

interface WardenHazardTiming {
  readonly tiles: readonly Coordinate[];
  readonly windupTick?: number;
  readonly missed?: boolean;
  readonly impactTick: number;
  readonly expiresTick: number;
}

/** A grate flare: the spit lands on `landingTick` and its smoke damages from `impactTick`. */
export interface WardenVentHazard extends WardenHazardTiming {
  readonly kind: 'vent';
  readonly windupTick: number;
  readonly landingTick: number;
}

export type WardenHazard =
  | WardenVentHazard
  | (WardenHazardTiming & { readonly kind: Exclude<WardenHazardKind, 'vent'> });

export interface DukeState {
  readonly poisonToleranceFilled?: number;
  readonly bileTicksRemaining: number;
  readonly enraged: boolean;
  readonly perfectKillEligible: boolean;
}

/** A ground graphic that starts on `tick` at `tile`. */
export interface DukeTileGraphic {
  readonly tile: Coordinate;
  readonly tick: number;
}

/** When the prison-door eyes changed with Duke. */
export interface DukeDoorEyes {
  /** The tick Duke woke with his wake sequence; absent if he never played it (a phase start). */
  readonly wakeTick?: number;
  /** The tick Duke's death sequence started. */
  readonly deathTick?: number;
}

export interface DukeVisuals {
  readonly hazards: readonly WardenHazard[];
  readonly orbTile: Coordinate | null;
  /** Previous tile of the same orb, available while it is moving. */
  readonly orbPreviousTile?: Coordinate;
  readonly orbBursts?: readonly DukeTileGraphic[];
  /** Graphic 382 on the next orb's spawn tile, from three ticks before it spawns. */
  readonly orbWarnings?: readonly DukeTileGraphic[];
  readonly pose?: DukePose;
  /** Expired damage areas whose impact or fade graphic is still playing. */
  readonly fadingEffects?: readonly WardenHazard[];
  /** Absent until Duke wakes with his wake sequence or dies. */
  readonly doorEyes?: DukeDoorEyes;
}
