import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import {
  VERZIK_ATHANATOS_NPC_ID,
  VERZIK_ATHANATOS_SPAWN_SEQ_ID,
  VERZIK_DEATH_FORM_NPC_ID,
  VERZIK_DEATH_FORM_SEQ_ID,
  VERZIK_FIGHT_SPOT_ANIM_IDS,
  VERZIK_IDLE_SEQ_ID,
  VERZIK_MATOMENOS_ABSORB_SEQ_ID,
  VERZIK_MATOMENOS_NPC_ID,
  VERZIK_MATOMENOS_SPAWN_SEQ_ID,
  VERZIK_NYLOCAS,
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_NPC_ID,
  VERZIK_PHASE_THREE_POSITION,
  VERZIK_PHASE_THREE_SEQS,
  VERZIK_PHASE_THREE_SIZE,
  VERZIK_PHASE_TWO_NPC_ID,
  VERZIK_PHASE_TWO_SEQS,
  VERZIK_TORNADO_NPC_ID,
  VERZIK_TRANSITION_NPC_ID,
  VERZIK_URNBOMB_SEQ_ID,
  VERZIK_WEB_NPC_ID,
} from './constants';
import {
  VERZIK_FALLING_PILLAR,
  VERZIK_P2_OPENING_LINE,
  VERZIK_PILLAR_RUBBLE,
  VERZIK_THRONE,
  VERZIK_THRONE_BRIDGE_HEIGHT,
  VERZIK_THRONE_DEPARTURE,
} from './phaseTwoOpening';
import { VerzikSceneObjectController } from './sceneObjects';

/**
 * Verzik's forms and her Nylocas lay a translucent shadow level with their feet, where it ties with
 * the room's floor tiles; the tie-break settles that (floorDepthBias.cache.test.ts). The throne,
 * standing at bridge height, and the pillars take none.
 */
const floorFace = GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS;

export const VERZIK_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: { bounds: { minX: 21, maxX: 43, minY: 12, maxY: 39 }, levels: [0] },
  createSceneObjectController: () => new VerzikSceneObjectController(),
  openingNpcDialogue: { actorId: VERZIK_THRONE_DEPARTURE.id, text: VERZIK_P2_OPENING_LINE },
  primaryNpc: {
    actorId: VERZIK_PHASE_THREE_ID,
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    basePosition: VERZIK_PHASE_THREE_POSITION,
    size: VERZIK_PHASE_THREE_SIZE,
    deathSeqId: VERZIK_PHASE_THREE_SEQS.death,
    snapshotOnly: true,
  },
  preloadNpcTypes: [
    {
      npcTypeId: VERZIK_THRONE_DEPARTURE.npcTypeId,
      // A–P:t0–12 show one continuous pose through takeoff, flight and arrival.
      idleSeqId: VERZIK_THRONE_DEPARTURE.pose,
      walkSeqId: -1,
      idlePlayMode: 'loopFrameStep',
      // Timed from the fight: a fight-start countdown hold must not run it ahead.
      scriptedIdle: true,
      depthBias: floorFace,
    },
    { npcTypeId: VERZIK_THRONE.npcTypeId, heightOffset: VERZIK_THRONE_BRIDGE_HEIGHT },
    { npcTypeId: VERZIK_FALLING_PILLAR.npcTypeId, spawnSeqId: VERZIK_FALLING_PILLAR.sequenceId },
    { npcTypeId: VERZIK_PILLAR_RUBBLE.npcTypeId, spawnSeqId: VERZIK_PILLAR_RUBBLE.sequenceId },
    {
      npcTypeId: VERZIK_PHASE_TWO_NPC_ID,
      idleSeqId: VERZIK_IDLE_SEQ_ID,
      attackClips: {
        urnbomb: VERZIK_URNBOMB_SEQ_ID,
        bounce: VERZIK_PHASE_TWO_SEQS.bounce,
        reds: VERZIK_PHASE_TWO_SEQS.reds,
      },
      deathSeqId: VERZIK_PHASE_TWO_SEQS.death,
      deathDurationMs: 1200,
      bossDeathAnimationEnabled: true,
      depthBias: floorFace,
      // tob-normal-mage-packet-data-1.txt and the three tob-hmt-5 captures give both her Phase 2 and
      // Phase 3 forms head bar type 20 (Phase 1 has 11); her adds and the pillars have type 0.
      headBarType: 20,
    },
    {
      npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
      idleSeqId: VERZIK_PHASE_THREE_SEQS.idle,
      walkSeqId: VERZIK_PHASE_THREE_SEQS.walk,
      attackClips: {
        melee: VERZIK_PHASE_THREE_SEQS.melee,
        magic: VERZIK_PHASE_THREE_SEQS.magic,
        range: VERZIK_PHASE_THREE_SEQS.range,
        yellow: VERZIK_PHASE_THREE_SEQS.yellow,
        web: VERZIK_PHASE_THREE_SEQS.web,
      },
      deathSeqId: VERZIK_PHASE_THREE_SEQS.death,
      holdDeathUntilRemoved: true,
      depthBias: floorFace,
      headBarType: 20,
    },
    { npcTypeId: VERZIK_TORNADO_NPC_ID, depthBias: floorFace },
    { npcTypeId: VERZIK_WEB_NPC_ID },
    { npcTypeId: VERZIK_DEATH_FORM_NPC_ID, idleSeqId: VERZIK_DEATH_FORM_SEQ_ID, depthBias: floorFace },
    { npcTypeId: VERZIK_TRANSITION_NPC_ID, spawnSeqId: VERZIK_PHASE_TWO_SEQS.transition, depthBias: floorFace },
    // The Nylocas exit sequences have a one-frame loop tail in cache 2772. Keep that pose until despawn.
    {
      npcTypeId: VERZIK_ATHANATOS_NPC_ID,
      spawnSeqId: VERZIK_ATHANATOS_SPAWN_SEQ_ID,
      attackClips: { poison: 8078 },
      loopingAttackClips: ['poison'],
      depthBias: floorFace,
    },
    {
      npcTypeId: VERZIK_MATOMENOS_NPC_ID,
      spawnSeqId: VERZIK_MATOMENOS_SPAWN_SEQ_ID,
      attackClips: { absorb: VERZIK_MATOMENOS_ABSORB_SEQ_ID },
      loopingAttackClips: ['absorb'],
      deathSeqId: VERZIK_MATOMENOS_ABSORB_SEQ_ID,
      deathDurationMs: 1200,
      depthBias: floorFace,
    },
    ...VERZIK_NYLOCAS.map(({ npcTypeId, explodeSeqId, deathSeqId }) => ({
      npcTypeId,
      attackClips: { explode: explodeSeqId },
      loopingAttackClips: ['explode'],
      // A direct kill's clip, held until the encounter removes it two ticks in.
      deathSeqId,
      holdDeathUntilRemoved: true,
      depthBias: floorFace,
    })),
  ],
  spotAnimIds: [...VERZIK_FIGHT_SPOT_ANIM_IDS],
};
