import type { ActorFrameState } from '../../audio/FrameSoundTracker';
import { VERZIK_DEATH_FORM_SEQ_ID, VERZIK_FIGHT_SPOT_ANIM_IDS } from '../../encounters/verzik/constants';
import type { SeqType } from '../../rs/config/seqtype/SeqType';
import type { SimulationState } from '../../types/simulation';
import type { EncounterEffectFilter } from '../effects/NpcProjectileFlights';
import { cueCutFilter } from './cueCutSceneBuilder';
import { configureEncounterScene } from './encounterSceneBuilder';
import { SceneCompositor } from './SceneCompositor';
import type { SceneBuilderFactory } from './sceneBuilderFactory';

const FIGHT_SPOT_ANIM_IDS: ReadonlySet<number> = new Set(VERZIK_FIGHT_SPOT_ANIM_IDS);
/**
 * The death bat's cry on frame 1 of 8129. The recordings have the bat's 4012 flaps but never this
 * cry, for a reason not yet known (facts spec, Sound audit across A–P), so it is left out to match them.
 */
const DEATH_BAT_CRY = 3948;

/**
 * The common scene, which drops the cues of a fight a practice jump replaced, and the death bat's
 * cry the recordings lack.
 */
export class VerzikSceneCompositor extends SceneCompositor {
  /** The cache's 8129 for each loaded copy, with its frame sounds less the cry; the original is left whole. */
  private readonly quietDeathBats = new WeakMap<SeqType, SeqType>();

  protected override frameAudioStates(): ActorFrameState[] {
    return this.collectActorFrameStates().map((state) =>
      state.seqId === VERZIK_DEATH_FORM_SEQ_ID && state.seqType
        ? { ...state, seqType: this.quietDeathBat(state.seqType) }
        : state,
    );
  }

  private quietDeathBat(seqType: SeqType): SeqType {
    let quiet = this.quietDeathBats.get(seqType);
    if (!quiet) {
      const frameSounds = new Map(
        [...(seqType.frameSounds ?? [])].flatMap(([frame, sounds]) => {
          const kept = sounds.filter(({ id }) => id !== DEATH_BAT_CRY);
          return kept.length > 0 ? [[frame, kept] as const] : [];
        }),
      );
      // Reads every other field (frames, lengths, loop step) through the cache's own sequence.
      quiet = Object.assign(Object.create(seqType) as SeqType, { frameSounds });
      this.quietDeathBats.set(seqType, quiet);
    }
    return quiet;
  }

  protected override encounterEffectFilter(state: SimulationState): EncounterEffectFilter | undefined {
    if (state.encounter.kind !== 'verzik') return undefined;
    return cueCutFilter(FIGHT_SPOT_ANIM_IDS, state.encounter.state.cueCutBeforeTick);
  }
}

export const createVerzikSceneBuilder: SceneBuilderFactory = (options) =>
  configureEncounterScene(new VerzikSceneCompositor(), options);
