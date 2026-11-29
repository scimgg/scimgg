import type { Coordinate } from '../../types/simulation';

export type WardenHazardKind = 'spikes' | 'slam' | 'gaze' | 'magic' | 'vent' | 'bile';

export interface DukePose {
  readonly clip: 'wake' | 'slam' | 'magic' | 'fastMagic' | 'gaze' | 'bile';
  readonly startTick: number;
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

export interface DukeOrbBurst {
  readonly tile: Coordinate;
  readonly tick: number;
}

export interface DukeVisuals {
  readonly hazards: readonly WardenHazard[];
  readonly orbTile: Coordinate | null;
  /** Previous tile of the same orb, available while it is moving. */
  readonly orbPreviousTile?: Coordinate;
  readonly orbBursts?: readonly DukeOrbBurst[];
  readonly pose?: DukePose;
  /** Expired damage areas whose impact or fade graphic is still playing. */
  readonly fadingEffects?: readonly WardenHazard[];
}
