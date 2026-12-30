import type { Tile } from './model';
import type { ActorFrame } from './performance';
import type { PointerCue } from './pointer';

/** How many ticks ahead of the ghost its upcoming footprints are marked. */
export const GHOST_LEAD_TICKS = 2;

/**
 * Where the example stands for a displayed tick: from `learnerTick` on, the example's tick is
 * `exampleTick + (tick - learnerTick)`. Re-anchored at each cycle (and entry candidate) start of the
 * learner's run onto the same cycle of the example, so a learner who is early or late inside a cycle
 * never drags the ghost; between starts it runs on from the last one. A Tech that matches per sample
 * (`Comparability.matchAt`) may instead place it on another moment of the example for a sample.
 */
export interface TrackAlignment {
  readonly learnerTick: number;
  readonly exampleTick: number;
  /** The cycle anchored, or null for the anchor at the seek boundary (both worlds' seek tick). */
  readonly sectionId: string | null;
  readonly cycle: number | null;
  /**
   * The last example tick shown under a per-sample match (`Comparability.matchAt`): the frame before
   * the example's next cycle starts, so neither the ghost nor its footprints run on into a part of the
   * example the learner's fight has not reached. Absent, the example's frames run to their end.
   */
  readonly through?: number;
}

/**
 * The example as a viewport draws it beside the learner (the ghost) or points at its controls (the
 * pointer), read through `TrainingSession.getExampleTrack()` as often as every animation frame. It is
 * not part of the tick-rate view and publishes nothing: the object keeps its identity until one of
 * its fields changes, so a consumer compares identity to know when to rebuild.
 *
 * Feed it the tick being displayed: the live fight's committed tick, or in Watch and Review the tick
 * of the frame shown.
 */
export interface ExampleTrack {
  /** Changes on every re-arm, mode switch and replaced performance: drop whatever was drawn for another. */
  readonly attempt: number;
  /** The example's actor frames, one per committed tick in tick order. */
  readonly frames: readonly ActorFrame[];
  /** Every example input as a pointer cue, in the example's ticks. */
  readonly cues: readonly PointerCue[];
  readonly alignment: TrackAlignment;
  /** Ticks ahead of the ghost whose footprints are marked. */
  readonly leadTicks: number;
  /**
   * Whether the example still matches the learner's world. Only then is it coached from: its
   * footprints, its lines and the pointer. While false it is drawn only as a `reference`.
   */
  readonly comparable: boolean;
  /**
   * Not comparable, but the ghost's body still plays the example, labeled as a reference only, on
   * the ordinary cycle alignment (`ExampleMatch` `reference`). Absent: nothing of it is drawn.
   */
  readonly reference?: true;
  /** One line, while not comparable. */
  readonly reason: string | null;
  /** The learner wants the ghost drawn now: the toggle is on in Drill, Guided or Review. */
  readonly ghost: boolean;
  /** The learner wants the pointer drawn now: the toggle is on in Watch. */
  readonly pointer: boolean;
}

/** The example's tick for displayed tick `tick`. */
export function exampleTickAt(track: ExampleTrack, tick: number): number {
  return track.alignment.exampleTick + (tick - track.alignment.learnerTick);
}

/** The example's frame for displayed tick `tick`; null outside the example, or while it is neither comparable nor a reference. */
export function exampleFrameAt(track: ExampleTrack, tick: number): ActorFrame | null {
  if (!track.comparable && track.reference !== true) return null;
  return frameAtExampleTick(track, exampleTickAt(track, tick));
}

/**
 * The tiles the example steps onto after displayed tick `tick`, up to `leadTicks` ahead, without
 * repeats; never past the alignment's `through`.
 */
export function upcomingFootprints(track: ExampleTrack, tick: number): readonly Tile[] {
  if (!track.comparable) return [];
  const from = exampleTickAt(track, tick);
  const tiles: Tile[] = [];
  let last = frameAtExampleTick(track, from)?.tile ?? null;
  for (let ahead = 1; ahead <= track.leadTicks; ahead++) {
    const frame = frameAtExampleTick(track, from + ahead);
    if (frame === null) break;
    for (const step of [...frame.path, frame.tile]) {
      if (last !== null && step[0] === last[0] && step[1] === last[1]) continue;
      tiles.push(step);
      last = step;
    }
  }
  return tiles;
}

/** The pointer cues whose tell is shown from displayed tick `tick` up to `leadTicks` ahead, in order. */
export function cuesAround(track: ExampleTrack, tick: number): readonly PointerCue[] {
  if (!track.comparable) return [];
  const from = exampleTickAt(track, tick);
  return track.cues.filter((cue) => cue.tellTick >= from && cue.tellTick <= from + track.leadTicks);
}

/**
 * Whether the example has nothing left to show at displayed tick `tick`: its tick is past the last
 * frame, or past the alignment's `through`. Its ghost is then hidden rather than held on its last
 * frame. Before its first frame, or with none, it is not over: it has not begun.
 */
export function exampleOver(track: ExampleTrack, tick: number): boolean {
  const last = track.frames[track.frames.length - 1];
  if (last === undefined) return false;
  const exampleTick = exampleTickAt(track, tick);
  return exampleTick > last.tick || exampleTick > (track.alignment.through ?? Number.POSITIVE_INFINITY);
}

function frameAtExampleTick(track: ExampleTrack, exampleTick: number): ActorFrame | null {
  const first = track.frames[0];
  if (first === undefined || exampleTick > (track.alignment.through ?? Number.POSITIVE_INFINITY)) return null;
  return track.frames[exampleTick - first.tick] ?? null;
}
