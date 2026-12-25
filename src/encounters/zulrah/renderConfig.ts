import {
  PLAYER_STUNNED_SPOTANIM_ID,
  SNAKELING_MAGIC_NPC_ID,
  SNAKELING_MAGIC_SPOTANIM_ID,
  SNAKELING_MELEE_NPC_ID,
  SNAKELING_SEQS,
  ZULRAH_CLOUD_ORB_SPOTANIM_ID,
  ZULRAH_MAGIC_NPC_ID,
  ZULRAH_MAGIC_SPOTANIM_ID,
  ZULRAH_MELEE_NPC_ID,
  ZULRAH_RANGED_NPC_ID,
  ZULRAH_RANGED_SPOTANIM_ID,
  ZULRAH_SEQS,
  ZULRAH_SNAKELING_ORB_SPOTANIM_ID,
} from '../../npcs/zulrah/constants';
import { FULL_MAP_SQUARE_ALL_LEVELS } from '../../render/environment/locRenderOptions';
import type {
  AuthoredEncounterRenderConfig,
  EncounterNpcTypeRenderConfig,
} from '../../render/scene/encounterRenderConfig';
import { ZulrahSceneObjectController } from './ZulrahSceneObjectController';

const formType = (npcTypeId: number): EncounterNpcTypeRenderConfig => ({
  npcTypeId,
  idleSeqId: ZULRAH_SEQS.idle,
  // Every form change surfaces with EMERGEFAST; the fight's opening rise (`spawn`), `dive`, `attack`
  // and the tails are cued through `encounter_visual`.
  spawnSeqId: ZULRAH_SEQS.emerge,
  attackClips: {
    attack: ZULRAH_SEQS.attack,
    spawn: ZULRAH_SEQS.spawn,
    dive: ZULRAH_SEQS.dive,
    tailLeft: ZULRAH_SEQS.tailLeft,
    tailRight: ZULRAH_SEQS.tailRight,
  },
  // A dead boss stays in the snapshot, so its death clip is opted in, as Zuk's is; the corpse lasts
  // the clip's own length. Seq and timing UNVERIFIED: neither capture has a kill.
  deathSeqId: ZULRAH_SEQS.death,
  bossDeathAnimationEnabled: true,
  // Every form, in zulrah-packet-data-1.txt to -4.txt; the snakelings have type 0.
  headBarType: 20,
});

const snakelingType = (npcTypeId: number) => ({
  npcTypeId,
  idleSeqId: SNAKELING_SEQS.idle,
  walkSeqId: SNAKELING_SEQS.walk,
  spawnSeqId: SNAKELING_SEQS.spawn,
  attackClips: { attack: SNAKELING_SEQS.attack },
  deathSeqId: SNAKELING_SEQS.death,
});

/** The fight's `encounter_visual` projectiles, which a practice phase chip cuts short. */
export const ZULRAH_FIGHT_SPOT_ANIM_IDS: readonly number[] = [
  ZULRAH_RANGED_SPOTANIM_ID,
  ZULRAH_MAGIC_SPOTANIM_ID,
  ZULRAH_CLOUD_ORB_SPOTANIM_ID,
  ZULRAH_SNAKELING_ORB_SPOTANIM_ID,
  SNAKELING_MAGIC_SPOTANIM_ID,
];

/**
 * Drawn by the common scene from `encounter_visual` cues: every Zulrah form is a preloaded type, and no
 * primary NPC, since the one actor changes type between forms. The map footprint (35_47 and the
 * island's north arms in 35_48) is the encounter descriptor's (`mapSquareOffsets` in `modules.ts`).
 */
export const ZULRAH_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: FULL_MAP_SQUARE_ALL_LEVELS,
  // The stun is a player graphic (`player_graphic_applied`), not a cue.
  spotAnimIds: [...ZULRAH_FIGHT_SPOT_ANIM_IDS, PLAYER_STUNNED_SPOTANIM_ID],
  preloadNpcTypes: [
    formType(ZULRAH_RANGED_NPC_ID),
    formType(ZULRAH_MELEE_NPC_ID),
    formType(ZULRAH_MAGIC_NPC_ID),
    snakelingType(SNAKELING_MELEE_NPC_ID),
    snakelingType(SNAKELING_MAGIC_NPC_ID),
  ],
  // The venom clouds.
  createSceneObjectController: () => new ZulrahSceneObjectController(),
};
