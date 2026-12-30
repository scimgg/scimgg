import { DOOM_KIND } from '../../encounters/doom/constants';
import type { SimulationState } from '../../types/simulation';
import type { ColorOverride } from '../player/colorOverride';
import { configureEncounterScene } from './encounterSceneBuilder';
import { SceneCompositor } from './SceneCompositor';
import type { SceneBuilderFactory } from './sceneBuilderFactory';

/**
 * The white tint on a player the earthen shield covers. Recorded (RSP-1164): the player's colour override
 * [0, 0, 106, 112], sent for 30 cycles on each tick the player began under the shield (4 of 4) and cleared on the
 * shield's other turns (20 of 20). Which ticks those are is the encounter's (`DoomVisuals.shieldGlow`).
 */
export const DOOM_SHIELD_GLOW: ColorOverride = [0, 0, 106, 112];

/** The common scene plus the earthen shield's glow on the player. */
export class DoomSceneCompositor extends SceneCompositor {
  protected override playerColorOverride(simulationState: SimulationState): ColorOverride | null {
    return doomShieldGlow(simulationState);
  }
}

/** The glow on the player for the tick drawn: on while the snapshot says the shield covered them on it. */
export function doomShieldGlow(state: Pick<SimulationState, 'encounter'>): ColorOverride | null {
  const snapshot = state.encounter;
  return snapshot.kind === DOOM_KIND && snapshot.visuals.shieldGlow === true ? DOOM_SHIELD_GLOW : null;
}

export const createDoomSceneBuilder: SceneBuilderFactory = (options) =>
  configureEncounterScene(new DoomSceneCompositor(), options);
