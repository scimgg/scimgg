import type { SeqType } from '../../rs/config/seqtype/SeqType';
import type { FrameTween } from '../../rs/model/seq/tweenSeqFrame';
import type { AnimationSequence } from './animation';

/**
 * Animation Smoothing: draws a frame-based sequence part of the way from its frame to the next one
 * on every client cycle, as RuneLite's plugin does, instead of holding each frame for its length.
 *
 * Which sequences are left alone, and that the plugin has no options, is RuneLite's (BSD-2-Clause)
 * `AnimationSmoothingPlugin.java` at 133ef297847e01144bf3e8223a9c7c2b5fb1d4c8; the names below are its
 * gameval `AnimationID`s at that commit. How a frame is tweened is behavior read from the last
 * public client patch, `runelite-mixins` at d7a1e510413ce6625eb29ea831d7640519ca9b7c:
 * - `RSSequenceMixin`: the tween runs over whole client cycles; the last frame of a sequence that
 *   ends holds; an action layered over a moving pose by its masks is not tweened at all.
 * - `RSPlayerMixin`, `RSNPCMixin`, `RSDynamicObjectMixin`: it applies to players, NPCs, the graphics
 *   playing on them, and animated objects. Projectiles and graphics on a tile are not tweened.
 * - `RSModelMixin.interpolateFrames`: see `tweenSeqFrame`.
 * Two things came after that version:
 * - A loop is tweened from its last frame to the one it goes back to, idles and walks included (its
 *   maintainer on runelite/runelite#14141, 2022-01-26, about the Phoenix pet's).
 * - Skeletal sequences are left alone. They pose on every cycle already, and `AnimationController.java`
 *   (runelite-api, at the first commit above) passes on no progress between their frames.
 */

/** Sequences whose consecutive frames are not steps of one motion, so tweening them breaks them. */
const NOT_INTERPOLATABLE: ReadonlySet<number> = new Set([
  6566, // DOG_UPDATE_JACKAL_DEFEND
  8266, // WYRM_WALK
  8267, // WYRM_READY
  8270, // WYRM_ATTACK_MELEE
  8271, // WYRM_ATTACK_MAGIC
  4652, // GIANT_UPDATE_BASIC_ATTACK
  5530, // GHOST_UPDATE_NORMAL_READY
  5531, // GHOST_UPDATE_NORMAL_WALK
  5583, // ZOMBIE_UPDATE_SIGN_WALK
  6818, // DUCK_REWORK_UNDERWATER_READY_AND_EXTRA
  244, // WILD_CAVE_CHAINMACE_READY
  1051, // ELEMENTAL_WHEEL_SPIN
  5857, // BRAIN_MILL_SAIL_ROTATE
  6495, // FAI_VARROCK_MILLSAIL
  7898, // DS2_LITHKREN_GENERATOR_WHEEL
  9450, // WATERWHEEL_CHUTE
  8977, // HUMAN_SPELLCAST_DEMONBANE
  367, // POH_NEXUS
  3558, // BURGH_BUCKET_DRIP
  4519, // KEYKEEPER
  9493, // TOA_SOT_CAST_B
  15305, // TOA_SOT_CAST_B_FEMALE
  8499, // BASILISK_KNIGHT_MELEE
  11291, // WGS_HEROIC_CLIMB_SUCCESS_TWO
]);

/**
 * The tween `cycles` client cycles after `sequence`'s frame `frame` came up, or null when that frame
 * shows as it is: at its first cycle, on the last frame of a sequence that ends, and for a sequence
 * that is not interpolatable. `loopFrame` is the frame shown after the last, when there is one. Only
 * call it with smoothing on.
 */
export function resolveFrameTween(
  sequence: Pick<AnimationSequence, 'id' | 'frameIds' | 'frameLengths'>,
  frame: number,
  cycles: number,
  loopFrame?: number,
): FrameTween | null {
  const intervalCount = sequence.frameLengths[frame];
  // Elapsed time reaches here as a float, which can stop just short of the whole cycle it stands for.
  const interval = Math.min(Math.floor(cycles + 1e-6), intervalCount);
  const nextFrame = frame + 1 < sequence.frameIds.length ? frame + 1 : loopFrame;
  if (!(interval > 0) || nextFrame === undefined || nextFrame === frame) return null;
  if (NOT_INTERPOLATABLE.has(sequence.id)) return null;
  return { nextFrameId: sequence.frameIds[nextFrame], interval, intervalCount };
}

/** The `loopFrame` of a sequence that loops as its `frameStep` says: back over that many frames, or not at all. */
export function frameStepLoopFrame({
  frameIds,
  frameStep,
}: Pick<SeqType, 'frameIds' | 'frameStep'>): number | undefined {
  return frameStep > 0 ? Math.max(0, frameIds.length - frameStep) : undefined;
}
