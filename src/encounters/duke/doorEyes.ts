import type { LocAnchor } from '../../render/environment/locRenderOptions';
import {
  DUKE_ASLEEP_EYE_LOC_IDS,
  DUKE_AWAKE_EYE_LOC_IDS,
  DUKE_DEAD_EYE_LOC_IDS,
  DUKE_DOOR_EYE_SEQS,
} from './constants';
import type { DukeDoorEyes } from './snapshot';

/** One door eye as the scene shows it on a tick (shape 10, rotation in quarter turns). */
export interface DukeDoorEyeLoc {
  /** Stable per eye, so a state change re-bakes that eye only. */
  readonly slot: string;
  readonly locId: number;
  readonly localX: number;
  readonly localY: number;
  readonly rotation: number;
  /** A one-shot LOC animation (wake or death) while the eye plays one, or -1 for the LOC's own idle. */
  readonly seqId: number;
  /**
   * The tick that animation, one-shot or idle, started: fixed by the run and its transitions, so a
   * seek draws the frame continuous playback reaches.
   */
  readonly startTick: number;
}

/**
 * The six eyes, from cache 2772 map square (47, 100). Their level-1 tiles are bridged onto the
 * arena's plane, which is why the captures place them on plane 0. `variant` indexes the eye01-03
 * LOC lists, matching the cache LOC on each tile and the captured awake and dead LOCs.
 */
const EYES = [
  { slot: 'east-south', localX: 41, localY: 41, rotation: 1, variant: 0 },
  { slot: 'east-middle', localX: 41, localY: 45, rotation: 1, variant: 2 },
  { slot: 'east-north', localX: 41, localY: 49, rotation: 1, variant: 1 },
  { slot: 'west-south', localX: 20, localY: 41, rotation: 3, variant: 1 },
  { slot: 'west-middle', localX: 20, localY: 45, rotation: 3, variant: 0 },
  { slot: 'west-north', localX: 20, localY: 49, rotation: 3, variant: 2 },
] as const;

/** The map level the eyes are placed on. */
export const DUKE_DOOR_EYE_LEVEL = 1;

/**
 * How far the eyes' bridged level-1 floor stands above the level-0 ground scene objects stand on, in
 * OSRS height units: -616 against -240 on every corner of each eye (cache 2772, map square 47_100).
 */
export const DUKE_DOOR_EYE_RAISE = 376;

// The awake LOC replaces the waking one a tick after the wake animation starts, and the dead LOC the
// dying one two ticks after the death animation starts (duke-awakened-packet-data-2.txt:432–467 and
// :19329–19352).
const WAKE_TICKS = 1;
const DEATH_TICKS = 2;
/** The `seqId` of an eye running its LOC's own idle (cache 2772: 10184 asleep, 10185 awake, 10191 dead). */
const IDLE = -1;

/** The cache LOCs the eyes replace, which the static scene leaves to the scene controller. */
export const DUKE_DOOR_EYE_STATIC_LOCS: readonly LocAnchor[] = EYES.map(({ localX, localY, variant }) => ({
  localX,
  localY,
  locId: DUKE_ASLEEP_EYE_LOC_IDS[variant],
}));

/**
 * The eyes on `tick`. `awake` is false while Duke sleeps; `transitions` are the recorded wake and
 * death ticks. Pure, so a replay seek lands on the right state. Each LOC's idle runs from the tick
 * the LOC appeared: the run's first tick (0) for the eyes it opens with, asleep or already awake.
 */
export function dukeDoorEyeLocs(awake: boolean, transitions: DukeDoorEyes, tick: number): DukeDoorEyeLoc[] {
  const { wakeTick, deathTick } = transitions;
  return EYES.map(({ slot, localX, localY, rotation, variant }): DukeDoorEyeLoc => {
    const base = { slot, localX, localY, rotation };
    if (deathTick !== undefined && tick >= deathTick) {
      return tick >= deathTick + DEATH_TICKS
        ? { ...base, locId: DUKE_DEAD_EYE_LOC_IDS[variant], seqId: IDLE, startTick: deathTick + DEATH_TICKS }
        : { ...base, locId: DUKE_AWAKE_EYE_LOC_IDS[variant], seqId: DUKE_DOOR_EYE_SEQS.death, startTick: deathTick };
    }
    if (!awake) return { ...base, locId: DUKE_ASLEEP_EYE_LOC_IDS[variant], seqId: IDLE, startTick: 0 };
    if (wakeTick !== undefined && tick < wakeTick + WAKE_TICKS) {
      return { ...base, locId: DUKE_ASLEEP_EYE_LOC_IDS[variant], seqId: DUKE_DOOR_EYE_SEQS.wake, startTick: wakeTick };
    }
    const awakeSince = wakeTick === undefined ? 0 : wakeTick + WAKE_TICKS;
    return { ...base, locId: DUKE_AWAKE_EYE_LOC_IDS[variant], seqId: IDLE, startTick: awakeSince };
  });
}

/** Every LOC and animation the eyes show over a fight: sleeping, waking, awake, dying and dead. */
export function allDukeDoorEyeLocs(): DukeDoorEyeLoc[] {
  return [
    ...dukeDoorEyeLocs(false, {}, 0),
    ...dukeDoorEyeLocs(true, { wakeTick: 0 }, 0),
    ...dukeDoorEyeLocs(true, {}, 0),
    ...dukeDoorEyeLocs(true, { deathTick: 0 }, 0),
    ...dukeDoorEyeLocs(true, { deathTick: 0 }, DEATH_TICKS),
  ];
}
