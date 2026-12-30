import { fmix32 } from '../../core/rng';
import type { OlmPresentationState } from './presentationState';

const CYCLES_PER_TICK = 30;

/**
 * The falling-crystal waves shake the camera (RSProx `sub-820`, `sub-843`, `sub-3282`, `sub-3285`,
 * `sub-3389`: 428/428 wave ticks, and no shake without a wave). On every wave tick the game sends
 * `cam_shake` on axes 0-2 (east, height, north), each with a fresh random 2-5, amplitude 0 and rate 0,
 * which holds until `cam_reset`: on the rise's tick, the last wave's, and on the head's death. Axes 0-2
 * move the camera, not its angles. Presentation only: the shake follows the waves' crystals in the
 * snapshot, so a seek lands on the same shake.
 */
export const OLM_WAVE_SHAKE = { minRandom: 2, maxRandom: 5 } as const;

/**
 * A targeted crystal lands 2 ticks after its drop and a wave's 4, so only a wave's crystal has more than 2
 * to go; with a wave every 2 ticks, one always has from a wave's tick until the next.
 */
const TARGETED_CRYSTAL_MAX_TICKS_REMAINING = 2;

/**
 * This client cycle's shake of the camera at `presentationTick` (the shown tick `currentTick` plus its
 * progress), in OSRS units (east, height, north), or null without one: while a transition's or the Head
 * Phase's waves fall. A rise ends the transition on its last wave's tick, as its `cam_reset` does.
 */
export function olmCameraShake(
  state: OlmPresentationState,
  currentTick: number,
  presentationTick: number,
): readonly [number, number, number] | null {
  if (state.transitionTicks <= 0 && state.phase !== 'head') return null;
  let newestLanding = Number.NEGATIVE_INFINITY;
  for (const crystal of state.fallingCrystals) {
    if (crystal.ticksRemaining > TARGETED_CRYSTAL_MAX_TICKS_REMAINING) {
      newestLanding = Math.max(newestLanding, currentTick + crystal.ticksRemaining);
    }
  }
  if (newestLanding === Number.NEGATIVE_INFINITY) return null;
  // Each wave draws its axes' randoms (keyed by its crystals' landing tick), and each client cycle a
  // fresh offset within them, hashed (salted apart from the other shakes) so a replay draws the same.
  const { minRandom, maxRandom } = OLM_WAVE_SHAKE;
  const cycle = Math.floor(presentationTick * CYCLES_PER_TICK);
  const jitter = (axis: 0 | 1 | 2) => {
    const random = minRandom + (fmix32((newestLanding * 3 + axis) ^ RANDOM_SALT) % (maxRandom - minRandom + 1));
    const unit = fmix32((cycle * 3 + axis) ^ OFFSET_SALT) / 0x100000000;
    return Math.round((unit * 2 - 1) * random);
  };
  return [jitter(0), jitter(1), jitter(2)];
}

const RANDOM_SALT = 0x01a3c0;
const OFFSET_SALT = 0x01a3c1;
