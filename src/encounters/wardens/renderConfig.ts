import { wardenRemainsClip } from '../../npcs/wardens/actors';
import {
  AMASCUT_PHANTOM_ENRAGE_SEQ_ID,
  AMASCUT_PHANTOM_ENRAGED_NPC_ID,
  AMASCUT_PHANTOM_NPC_ID,
  BABA_PHANTOM_ATTACK_SEQ_ID,
  BABA_PHANTOM_NPC_ID,
  TUMEKENS_WARDEN_NPC_ID,
  WARDEN_REMAINS_NPC_ID,
  WARDEN_REMAINS_SEQ_IDS,
  WARDEN_SEQS,
  WARDENS_PHANTOM_SPOTANIMS,
  ZEBAK_PHANTOM_ATTACK_SEQ_ID,
  ZEBAK_PHANTOM_NPC_ID,
} from '../../npcs/wardens/constants';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { WARDENS_SPOTANIMS } from './constants';
import { WARDENS_FLOOR_LOC_IDS } from './floor';
import { WardensSceneObjectController } from './sceneObjects';

/** Drawn by the common scene: the room from the cache, the actors, and the cues the fight emits. */
export const WARDENS_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: {
    bounds: null,
    // Level 2 holds the templates of the collapsed floor, not scenery.
    levels: [0, 1],
    excludedLocIds: WARDENS_FLOOR_LOC_IDS,
  },
  spotAnimIds: [...Object.values(WARDENS_SPOTANIMS), ...Object.values(WARDENS_PHANTOM_SPOTANIMS).flat()],
  preloadNpcTypes: [
    {
      npcTypeId: TUMEKENS_WARDEN_NPC_ID,
      // The run opens at the enrage or later, so its loop is his standing pose throughout.
      idleSeqId: WARDEN_SEQS.enraged,
      walkSeqId: -1,
      attackClips: { enrage: WARDEN_SEQS.enrage },
    },
    {
      npcTypeId: WARDEN_REMAINS_NPC_ID,
      walkSeqId: -1,
      attackClips: Object.fromEntries(WARDEN_REMAINS_SEQ_IDS.map((seqId, index) => [wardenRemainsClip(index), seqId])),
      holdFinishedClips: true,
    },
    { npcTypeId: AMASCUT_PHANTOM_NPC_ID, walkSeqId: -1, attackClips: { enrage: AMASCUT_PHANTOM_ENRAGE_SEQ_ID } },
    { npcTypeId: AMASCUT_PHANTOM_ENRAGED_NPC_ID, walkSeqId: -1 },
    { npcTypeId: ZEBAK_PHANTOM_NPC_ID, attackClips: { attack: ZEBAK_PHANTOM_ATTACK_SEQ_ID } },
    { npcTypeId: BABA_PHANTOM_NPC_ID, walkSeqId: -1, attackClips: { attack: BABA_PHANTOM_ATTACK_SEQ_ID } },
  ],
  createSceneObjectController: () => new WardensSceneObjectController(),
};
