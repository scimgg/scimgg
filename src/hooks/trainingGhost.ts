import {
  type GhostActorInput,
  type GhostFrame,
  type GhostTile,
  ghostAnimationCues,
} from '../render/ghost/ghostActorInput';
import type { SpeechLine } from '../render/overlay/overheadSpeech';
import type { ActorFrame } from '../training/performance';
import { type ExampleTrack, exampleOver, upcomingFootprints } from '../training/track';
import { promptSpeech } from './trainingSpeech';

/**
 * The name drawn with the ghost: the learner's word for it, as the strip uses it (the Ghost toggle,
 * "Ghost on · not recorded", "the ghost is hidden"). "Example" names what it plays, not the figure.
 */
export const GHOST_LABEL = 'Ghost';
/** The ghost's name while it plays the example as a reference only (`ExampleTrack.reference`). */
export const GHOST_REFERENCE_LABEL = 'Ghost: example only';
/** How translucent the ghost is drawn. */
export const GHOST_OPACITY = 0.5;

const NO_FOOTPRINTS: readonly GhostTile[] = Object.freeze([]);
const NO_SPEECH: readonly SpeechLine[] = Object.freeze([]);

/** Mapped once per performance's frames: a track keeps the same frames array while its performance stands. */
const FRAMES = new WeakMap<readonly ActorFrame[], readonly GhostFrame[]>();

export function ghostFrames(frames: readonly ActorFrame[]): readonly GhostFrame[] {
  let mapped = FRAMES.get(frames);
  if (mapped === undefined) {
    mapped = Object.freeze(frames.map(ghostFrame));
    FRAMES.set(frames, mapped);
  }
  return mapped;
}

/** One example frame as the renderer draws it: the same facts the live player is drawn from. */
export function ghostFrame(frame: ActorFrame): GhostFrame {
  return {
    tick: frame.tick,
    previousTile: frame.previousTile,
    tile: frame.tile,
    path: frame.path,
    ...(frame.forcedMove ? { forcedMove: frame.forcedMove } : {}),
    facing: frame.facing,
    running: frame.running,
    attackTarget: frame.target,
    equipment: frame.equipment,
    // The live player's overhead is its protection prayer's (`UIOverlayRenderer`): the same here.
    overheadPrayer: frame.prayers.protection,
    cues: ghostAnimationCues(frame.cues, frame.equipment),
    // Ground clicks draw the ghost's click cross; other inputs name no tile of their own.
    clicks: frame.intents.flatMap((intent) => (intent.kind === 'walk' ? [{ tile: intent.to }] : [])),
  };
}

/**
 * The renderer's ghost from a session's example track, one object while nothing in it changes, so the
 * scene never rebuilds the ghost between changes. One per session: `scope` keeps its identities apart
 * from another session's, whose attempts count from the same start.
 *
 * - `identity`: the scope and the track's attempt, so a re-arm, a mode switch or a replaced performance
 *   rebuilds the body, pose and cues.
 * - `tickOffset`: the alignment's, so the ghost is on the example's tick for whatever tick the scene
 *   presents (the live fight's, or Review's frame).
 * - `visible`: the track wants the ghost (the toggle is on in a drill, Guided or Review; never in Watch,
 *   where the learner's own character is the demonstrator), the example still matches or is shown as
 *   a reference, and it has a frame left for the shown tick (`exampleOver`): a ghost is never held on
 *   the last one.
 * - `footprints`: the example's next steps after the displayed tick; only while it matches.
 * - `speech`: the decision prompts (`promptSpeech`); only while it matches and is drawn.
 * - `label`: {@link GHOST_LABEL}, or {@link GHOST_REFERENCE_LABEL} for a reference.
 * - `clickCrosses`: false for a reference, drawn as its body alone.
 */
export class GhostInputSource {
  private last: GhostActorInput | null = null;

  constructor(private readonly scope: string) {}

  /** For `track` at displayed whole tick `tick` (null before any). */
  next(track: ExampleTrack | null, tick: number | null): GhostActorInput | null {
    if (track === null) {
      this.last = null;
      return null;
    }
    // Drawn and coached from are apart: a reference is drawn, but nothing is coached from it.
    const drawn = track.comparable || track.reference === true;
    const visible = track.ghost && drawn && !(tick !== null && exampleOver(track, tick));
    const coached = visible && track.comparable;
    const identity = `${this.scope}:${track.attempt}`;
    const tickOffset = track.alignment.exampleTick - track.alignment.learnerTick;
    const footprints = coached && tick !== null ? upcomingFootprints(track, tick) : NO_FOOTPRINTS;
    const speech = coached ? promptSpeech(track.cues) : NO_SPEECH;
    const reference = visible && !track.comparable;
    const label = reference ? GHOST_REFERENCE_LABEL : GHOST_LABEL;
    const last = this.last;
    if (
      last !== null &&
      last.identity === identity &&
      last.tickOffset === tickOffset &&
      last.visible === visible &&
      last.label === label &&
      (last.clickCrosses === false) === reference &&
      last.speech === speech &&
      sameTiles(last.footprints ?? NO_FOOTPRINTS, footprints)
    ) {
      return last;
    }
    this.last = Object.freeze({
      identity,
      frames: ghostFrames(track.frames),
      tickOffset,
      visible,
      opacity: GHOST_OPACITY,
      label,
      footprints: footprints.length === 0 ? NO_FOOTPRINTS : footprints,
      speech,
      // A reference is the body alone: nothing in it is there to copy.
      ...(reference ? { clickCrosses: false as const } : {}),
    });
    return this.last;
  }
}

function sameTiles(a: readonly GhostTile[], b: readonly GhostTile[]): boolean {
  return a.length === b.length && a.every((tile, index) => tile[0] === b[index][0] && tile[1] === b[index][1]);
}
