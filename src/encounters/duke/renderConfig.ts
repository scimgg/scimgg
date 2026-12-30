import { DUKE_ASLEEP_NPC_ID, DUKE_NPC_ID, WARDEN_ID, WARDEN_SIZE } from '../../npcs/duke/duke';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { WARDEN_TILE } from './arena';
import { DUKE_DOOR_EYE_SEQS, DUKE_GAZE_OVERLAY, DUKE_ORB_NPC_ID, DUKE_SEQS, DUKE_SPOT_ANIMS } from './constants';
import { DUKE_DOOR_EYE_STATIC_LOCS } from './doorEyes';
import { DukeSceneObjectController } from './sceneObjects';

// Pinned cache 2772, model 49194: the posed top (927) is the static alcove on bone 253, not Duke.
// His bone-driven body peaks at 454–488 asleep (seq 10174) and 447–457 awake (10175); attacks reach
// 634–754 only briefly. A fixed height keeps the bar as steady as the alcove top kept it.
const DUKE_BODY_HEIGHT = 488;

export const DUKE_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: {
    bounds: { minX: 19, maxX: 43, minY: 33, maxY: 62 },
    marginTiles: 0,
    levels: [0, 1],
    // The scene controller draws the door eyes, which change when Duke wakes and dies.
    excludedLocs: DUKE_DOOR_EYE_STATIC_LOCS,
  },
  primaryNpc: {
    actorId: WARDEN_ID,
    npcTypeId: DUKE_NPC_ID,
    basePosition: [...WARDEN_TILE],
    size: WARDEN_SIZE,
    deathSeqId: DUKE_SEQS.death,
  },
  preloadNpcTypes: [
    {
      npcTypeId: DUKE_ASLEEP_NPC_ID,
      idleSeqId: DUKE_SEQS.asleep,
      attackClips: { wake: DUKE_SEQS.wake },
      deathSeqId: DUKE_SEQS.death,
      bossDeathAnimationEnabled: true,
      healthBarModelHeight: DUKE_BODY_HEIGHT,
    },
    {
      npcTypeId: DUKE_NPC_ID,
      idleSeqId: DUKE_SEQS.awake,
      // He stays slumped where he died (duke-awakened-packet-data-2.txt:19326–19327, never removed
      // after), and a dead boss stays in the snapshot, so his corpse holds the death clip's last frame.
      holdDeathUntilRemoved: true,
      healthBarModelHeight: DUKE_BODY_HEIGHT,
      // duke-awakened-packet-data-1(incomplete).txt and -2.txt. Asleep (12167) he is sent only a type 62 bar
      // that fills as he wakes, not a health bar, so his asleep type keeps the default.
      headBarType: 22,
      attackClips: {
        wake: DUKE_SEQS.wake,
        slam: DUKE_SEQS.slam,
        magic: DUKE_SEQS.magic,
        fastMagic: DUKE_SEQS.fastMagic,
        gaze: DUKE_SEQS.gaze,
        bile: DUKE_SEQS.fastMagic,
      },
    },
    { npcTypeId: DUKE_ORB_NPC_ID },
  ],
  spotAnimIds: Object.values(DUKE_SPOT_ANIMS),
  animatedModels: [DUKE_GAZE_OVERLAY],
  // The door eyes' wake and death carry frame sounds 7212 and 7185 (cache 2772). The sleeping idle's
  // (10184: 7220 and 7209) stay silent, as they were while the static scene drew the eyes.
  locFrameSoundSeqIds: [DUKE_DOOR_EYE_SEQS.wake, DUKE_DOOR_EYE_SEQS.death],
  createSceneObjectController: () => new DukeSceneObjectController(),
};
