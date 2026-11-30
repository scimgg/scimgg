import { SIMULATION_START_TICK } from '../../core/constants';
import { fmix32 } from '../../core/rng';
import { SOL_ARRIVAL } from './constants';

const CYCLES_PER_TICK = 30;
/** OSRS angle units (JAU) per full turn. */
const JAU_PER_TURN = 2048;

/**
 * Wave 12's arrival after wave 11, relative to control C (Sol's add), as all five captures that reach
 * it record it (A:4970-4980, K:3992-4002, M:8267-8277, N:7296-7306, L:3445-3455). Presentation only:
 * the ticks the simulation keeps are `SOL_ARRIVAL`.
 *
 * - Fade (the `fade_overlay` ClientScript, args from color, from trans, to color, to trans, cycles;
 *   linear): black from clear to opaque over 50 cycles at C-5, and from opaque back to clear over 50
 *   cycles at C, as Sol lands.
 * - Camera: `cam_forceangle(181, 0)` at C-1 (pitch 181, yaw 0 = north, in JAU; the compass's "Look
 *   North" is yaw 0), under the black. It turns the player's own camera, not a scripted one, and sets
 *   no zoom, so the player's zoom stays and their control resumes from that angle.
 * - Shake: `cam_shake` random 5, amplitude 0, on axes 0-2 (east, height, north) from C+1, until
 *   `cam_reset` at C+4. Axes 0-2 move the camera, not its angles.
 *
 * Not reproduced: the hidden minimap (C-4..C), the hidden HP bar, the music change at C-6 (a
 * `music_now_playing_text` refresh) and the player's one-tick plane-2 hop at C-2, all under the black.
 */
export const SOL_ARRIVAL_CUTSCENE = {
  fadeOut: { offset: SOL_ARRIVAL.jumpMessage, cycles: 50 },
  fadeIn: { offset: 0, cycles: 50 },
  forcedAngle: { offset: SOL_ARRIVAL.throne, pitchJau: 181, yawJau: 0 },
  shake: { from: 1, until: 4, random: [5, 5, 5] as const },
} as const;

/** The orbit angle the forced view sets, in the orbit camera's degrees (`OrbitCameraState`). */
export const SOL_ARRIVAL_ORBIT_ANGLE = {
  yaw: (SOL_ARRIVAL_CUTSCENE.forcedAngle.yawJau * 360) / JAU_PER_TURN,
  pitch: (-SOL_ARRIVAL_CUTSCENE.forcedAngle.pitchJau * 360) / JAU_PER_TURN,
} as const;

export interface SolArrivalFrame {
  /** Opacity of the black fade over the scene, 0 (clear) to 1 (black). */
  readonly fadeOpacity: number;
  /** The angle the player's own camera is turned to this frame (degrees), or null. */
  readonly orbitAngle: { readonly yaw: number; readonly pitch: number } | null;
  /** This client cycle's shake of the camera, in OSRS units (east, height, north), or null. */
  readonly shake: readonly [number, number, number] | null;
}

/**
 * The arrival's presentation at `presentationTick` (the tick being shown plus its progress), or null
 * outside C-5..C+4. A pure function of the run's control tick, so live play, a replay and a seek agree.
 * A direct start (C = 0, or none yet) plays none of it: Sol simply stands in his arena.
 */
export function solArrivalFrame(controlTick: number | null, presentationTick: number): SolArrivalFrame | null {
  if (controlTick === null || controlTick <= SIMULATION_START_TICK) return null;
  const offset = presentationTick - controlTick;
  const { fadeOut, fadeIn, forcedAngle, shake } = SOL_ARRIVAL_CUTSCENE;
  if (offset < fadeOut.offset || offset >= shake.until) return null;
  const fadeOpacity =
    offset < fadeIn.offset
      ? Math.min(1, ((offset - fadeOut.offset) * CYCLES_PER_TICK) / fadeOut.cycles)
      : Math.max(0, 1 - ((offset - fadeIn.offset) * CYCLES_PER_TICK) / fadeIn.cycles);
  const orbitAngle = offset >= forcedAngle.offset && offset < 0 ? SOL_ARRIVAL_ORBIT_ANGLE : null;
  if (offset < shake.from) return { fadeOpacity, orbitAngle, shake: null };
  // A fresh offset each client cycle, hashed from the cycle (salted apart from Zuk's intro) so a
  // replay draws the same one.
  const cycle = Math.floor(presentationTick * CYCLES_PER_TICK);
  const jitter = (axis: 0 | 1 | 2) => {
    const unit = fmix32((cycle * 3 + axis) ^ SHAKE_SALT) / 0x100000000;
    return Math.round((unit * 2 - 1) * shake.random[axis]);
  };
  return { fadeOpacity, orbitAngle, shake: [jitter(0), jitter(1), jitter(2)] };
}

const SHAKE_SALT = 0x501a7e;

/**
 * Whether the seated Sol is on his throne on `tick`: through waves 1-11 and every wave-12 choice
 * (C not yet fixed), and from wave 12's start until he leaves at C-2 (A:4974, K:3996, M:8271,
 * N:7300, L:3449). A direct start (C = 0) has no seated Sol.
 */
export function solSeatedOnThrone(controlTick: number | null, tick: number): boolean {
  if (controlTick === null) return true;
  return controlTick > SIMULATION_START_TICK && tick < controlTick + SOL_ARRIVAL.relocate;
}

/** The tick the seated Sol jumps (wave 12's start, C-6), once C is fixed; null before and on a direct start. */
export function solSeatedJumpTick(controlTick: number | null): number | null {
  return controlTick === null || controlTick <= SIMULATION_START_TICK ? null : controlTick + SOL_ARRIVAL.jump;
}

/**
 * Whether the empty throne LOC stands on `tick`: whenever the seated Sol (whose model carries the
 * throne) is not there, from C-1 on, the tick after he leaves (A:4975, K:3997, M:8272, N:7301,
 * L:3450), and throughout a direct start.
 */
export function solThroneShown(controlTick: number | null, tick: number): boolean {
  if (controlTick === null) return false;
  return controlTick <= SIMULATION_START_TICK || tick >= controlTick + SOL_ARRIVAL.throne;
}
