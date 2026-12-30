import { fmix32 } from '../../core/rng';
import type { SceneCutsceneFrame } from '../../render/scene/types';
import type { SimulationState } from '../../types/simulation';
import { DOOM_KIND, DOOM_SHAKE } from './constants';

const CYCLES_PER_TICK = 30;
/** Keeps the Doom's jitter apart from the other shakes' (Sol's arrival, Zuk's intro). */
const SHAKE_SALT = 0xd0011a;

/**
 * The camera shake the game sends as he burrows, at each Car Slam and with each wave (`cam_shake` random 5 on
 * axes 0 to 2, amplitude 0, then `cam_reset`): a fresh offset of up to 5 units on each axis every client
 * cycle while the snapshot's shake runs. Hashed from the cycle, so live play, a replay and a seek agree.
 */
export function doomCameraShake(state: SimulationState, interpolatedTick: number): SceneCutsceneFrame | null {
  const snapshot = state.encounter;
  if (snapshot.kind !== DOOM_KIND) return null;
  const shake = snapshot.visuals.shake;
  if (!shake || interpolatedTick < shake.from || interpolatedTick >= shake.until) return null;
  const cycle = Math.floor(interpolatedTick * CYCLES_PER_TICK);
  const jitter = (axis: 0 | 1 | 2) => {
    const unit = fmix32((cycle * 3 + axis) ^ SHAKE_SALT) / 0x100000000;
    return Math.round((unit * 2 - 1) * DOOM_SHAKE.random);
  };
  // OSRS axes 0 to 2 are east, height (negative up) and north; the scene's units are tiles of 128.
  return {
    fadeOpacity: 0,
    camera: null,
    orbitShake: { x: jitter(0) / 128, y: jitter(2) / 128, z: -jitter(1) / 128 },
  };
}
