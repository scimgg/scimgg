/**
 * The render-owned input for step markers: at a decision where the player must step, the tile to
 * step to, marked as a tile marker with an arrow floating over it; at a decision where the player
 * must click a scenery object or take a pile, the arrow alone over it. A sibling of the ghost and drawn
 * only: it never enters simulation state, input, picking, hover, audio, the camera or a recording.
 * Produced by an app adapter (training's step markers); the scene knows nothing of where the tile
 * or the object came from.
 */
export interface StepMarksInput {
  readonly marks: readonly GroundStepMark[];
  /** Object markers, shown on the same ticks rule as {@link marks}; absent for none. */
  readonly objects?: readonly ObjectStepMark[];
}

export type GroundStepTile = readonly [number, number];

/** One decision's marker, in the ticks of the scene's displayed run. */
export interface GroundStepMark {
  /** Stable for the mark's life. */
  readonly id: string;
  /** The first displayed tick it shows on. */
  readonly tellTick: number;
  /** The last displayed tick it shows on. */
  readonly readTick: number;
  /** The tile to step to: marked, with the arrow over it. */
  readonly step: GroundStepTile;
  /** Where the player stood when it was read (reviewing a miss), outlined in red; null for none. */
  readonly stood: GroundStepTile | null;
}

/**
 * One decision's marker on a scenery object to click, or a pile on the ground to take (a 1x1
 * footprint): the arrow over the centre of the footprint, with no tile marker (the object or the
 * pile is the target, not a floor tile) and no outline of where the learner stood.
 */
export interface ObjectStepMark {
  readonly id: string;
  readonly tellTick: number;
  readonly readTick: number;
  /** The object's footprint: its south-west tile and its size in tiles. */
  readonly footprint: {
    readonly tile: GroundStepTile;
    readonly sizeX: number;
    readonly sizeY: number;
  };
}
