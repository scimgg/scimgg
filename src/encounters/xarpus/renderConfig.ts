import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import {
  XARPUS_DEATH_FORM_NPC_ID,
  XARPUS_FEEDING_NPC_ID,
  XARPUS_MAP_LEVEL,
  XARPUS_NPC_ID,
  XARPUS_ROOM,
  XARPUS_SEQS,
  XARPUS_SPOT_ANIM_IDS,
} from './constants';
import { XarpusSceneObjectController } from './sceneObjects';

const depthBias = GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS;

export const XARPUS_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: { bounds: { ...XARPUS_ROOM }, marginTiles: 8, levels: [XARPUS_MAP_LEVEL] },
  createSceneObjectController: () => new XarpusSceneObjectController(),
  spotAnimIds: XARPUS_SPOT_ANIM_IDS,
  preloadNpcTypes: [
    { npcTypeId: XARPUS_FEEDING_NPC_ID, idleSeqId: XARPUS_SEQS.feeding, depthBias },
    {
      npcTypeId: XARPUS_NPC_ID,
      idleSeqId: XARPUS_SEQS.idle,
      spawnSeqId: XARPUS_SEQS.flyUp,
      attackClips: { spit: XARPUS_SEQS.spit },
      deathSeqId: XARPUS_SEQS.death,
      bossDeathAnimationEnabled: true,
      holdDeathUntilRemoved: true,
      depthBias,
    },
    {
      npcTypeId: XARPUS_DEATH_FORM_NPC_ID,
      spawnSeqId: XARPUS_SEQS.deathForm,
      holdFinishedClips: true,
      depthBias,
    },
  ],
};
