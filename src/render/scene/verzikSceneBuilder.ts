import { VERZIK_FIGHT_SPOT_ANIM_IDS } from '../../encounters/verzik/constants';
import type { SimulationState } from '../../types/simulation';
import type { EncounterEffectFilter } from '../effects/NpcProjectileFlights';
import { configureEncounterScene } from './encounterSceneBuilder';
import { SceneCompositor } from './SceneCompositor';
import type { SceneBuilderFactory } from './sceneBuilderFactory';

const FIGHT_SPOT_ANIM_IDS: ReadonlySet<number> = new Set(VERZIK_FIGHT_SPOT_ANIM_IDS);

/** The common scene, which drops the cues of a fight a practice jump replaced. */
export class VerzikSceneCompositor extends SceneCompositor {
  protected override encounterEffectFilter(state: SimulationState): EncounterEffectFilter | undefined {
    if (state.encounter.kind !== 'verzik') return undefined;
    const cut = state.encounter.state.cueCutBeforeTick;
    if (cut === undefined) return undefined;
    return (spotAnimId, tick) => tick >= cut || !FIGHT_SPOT_ANIM_IDS.has(spotAnimId);
  }
}

export const createVerzikSceneBuilder: SceneBuilderFactory = (options) =>
  configureEncounterScene(new VerzikSceneCompositor(), options);
