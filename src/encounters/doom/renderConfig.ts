import {
  DOOM_BURROWED_NPC_ID,
  DOOM_EARTHEN_SHIELD_NPC_ID,
  DOOM_GIANT_MAGIC_LARVA_NPC_ID,
  DOOM_GIANT_RANGE_LARVA_NPC_ID,
  DOOM_MAGIC_LARVA_NPC_ID,
  DOOM_MELEE_LARVA_NPC_ID,
  DOOM_NPC_ID,
  DOOM_RANGE_LARVA_NPC_ID,
  DOOM_SHIELDED_NPC_ID,
  DOOM_VOLATILE_EARTH_NPC_ID,
} from '../../npcs/doom/actors';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { doomCameraShake } from './cameraShake';
import { DOOM_BLOOD_SPLAT_SPOTANIMS, DOOM_FLOOR, DOOM_SEQS, DOOM_SPOTANIMS } from './constants';
import { DOOM_CLIPS } from './DoomEncounter';
import { DoomSceneObjectController } from './sceneObjects';

/** The Doom's clips by the keys the encounter cues (RL names; RSP-3340 for which is sent when). */
const DOOM_ATTACK_CLIPS = {
  [DOOM_CLIPS.standard]: DOOM_SEQS.standardAttack,
  [DOOM_CLIPS.rock]: DOOM_SEQS.rockThrow,
  [DOOM_CLIPS.melee]: DOOM_SEQS.melee,
  [DOOM_CLIPS.charge]: DOOM_SEQS.beamCharge,
  [DOOM_CLIPS.chargeLoop]: DOOM_SEQS.beamChargeLoop,
  [DOOM_CLIPS.chargeCancel]: DOOM_SEQS.beamCancel,
  [DOOM_CLIPS.beam]: DOOM_SEQS.beamFire,
  [DOOM_CLIPS.earth]: DOOM_SEQS.areaCharge,
  [DOOM_CLIPS.earthLoop]: DOOM_SEQS.areaChargeLoop,
  [DOOM_CLIPS.slam]: DOOM_SEQS.areaSlam,
  [DOOM_CLIPS.slamReturn]: DOOM_SEQS.areaSlamReturn,
  [DOOM_CLIPS.burrow]: DOOM_SEQS.burrow,
  [DOOM_CLIPS.dash]: DOOM_SEQS.burrowedMovement,
  [DOOM_CLIPS.emerge]: DOOM_SEQS.emerge,
  [DOOM_CLIPS.explode]: DOOM_SEQS.burrowedExplosion,
};

/** His clips that run until the next is sent, as their cache sequences loop them (see `doomForm`). */
const DOOM_LOOPING_CLIPS = [DOOM_CLIPS.chargeLoop, DOOM_CLIPS.earth, DOOM_CLIPS.earthLoop, DOOM_CLIPS.slam];

/** RSP: head bar 20 (120 px) on his own and his burrowed form, 11 (the shield's) while he is shielded. */
const doomForm = (npcTypeId: number, idleSeqId: number, headBarType: 11 | 20) => ({
  npcTypeId,
  idleSeqId,
  headBarType,
  attackClips: DOOM_ATTACK_CLIPS,
  // RSP: the charge loop is sent on every tick of a charge (1,367 of 1,367 a tick apart). It is one tick long and
  // loops itself (C: 30 cycles, frameStep 30, reply mode 2); as a one-play clip here it dropped to his idle
  // whenever a tick ran late.
  // His clips for a volley of shockwaves each run until the next is sent: the charge holds its last frame, its
  // loop and the slam repeat whole (C: frameStep 1 of 60 cycles, 30 of 30 and 60 of 60), and the slam is sent
  // again with each wave. The return to idle that ends them plays once.
  loopingAttackClips: DOOM_LOOPING_CLIPS,
  // Each is sent again while it runs (the charge loop every tick, the slam with each wave). That it then plays on
  // is simulator playback policy (`PrimarySpec.continues`).
  resentAttackClipsPlayOn: DOOM_LOOPING_CLIPS,
  // A dead Doom stays in the snapshot until he is removed, so his despawn clip is opted in.
  deathSeqId: DOOM_SEQS.despawn,
  bossDeathAnimationEnabled: true,
});

const larva = (npcTypeId: number) => ({
  npcTypeId,
  idleSeqId: DOOM_SEQS.larvaIdle,
  walkSeqId: DOOM_SEQS.larvaIdle,
  spawnSeqId: DOOM_SEQS.larvaSpawn,
  deathSeqId: DOOM_SEQS.larvaDeath,
});

/**
 * Drawn by the common scene from the cache: both arenas' own terrain and locs, the Doom's three
 * forms, the larvae, the volatile earth and the earthen shield, and the cues the encounter emits as
 * `encounter_visual`. Acid, rocks and the burrow hole are scene objects; the camera shakes from the
 * snapshot (`cameraShake.ts`). Nothing here is original art. The map squares are the descriptor's
 * (`modules.ts`).
 */
export const DOOM_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: {
    bounds: { ...DOOM_FLOOR },
    marginTiles: 6,
    levels: [0],
  },
  spotAnimIds: Object.values(DOOM_SPOTANIMS),
  floorSpotAnimIds: [
    DOOM_SPOTANIMS.debrisShadow,
    DOOM_SPOTANIMS.dashTelegraph,
    DOOM_SPOTANIMS.dashTelegraphSpawn,
    ...DOOM_BLOOD_SPLAT_SPOTANIMS,
  ],
  preloadNpcTypes: [
    doomForm(DOOM_NPC_ID, DOOM_SEQS.idle, 20),
    doomForm(DOOM_SHIELDED_NPC_ID, DOOM_SEQS.idle, 11),
    doomForm(DOOM_BURROWED_NPC_ID, DOOM_SEQS.burrowIdle, 20),
    larva(DOOM_RANGE_LARVA_NPC_ID),
    larva(DOOM_MAGIC_LARVA_NPC_ID),
    larva(DOOM_MELEE_LARVA_NPC_ID),
    larva(DOOM_GIANT_RANGE_LARVA_NPC_ID),
    larva(DOOM_GIANT_MAGIC_LARVA_NPC_ID),
    {
      npcTypeId: DOOM_VOLATILE_EARTH_NPC_ID,
      idleSeqId: DOOM_SEQS.earthIdle,
      spawnSeqId: DOOM_SEQS.earthSpawn,
      // RSP: a node the player destroys pops; the rest die with the shield's rise or despawn with him.
      deathSeqId: DOOM_SEQS.earthPop,
      attackClips: { [DOOM_CLIPS.earthDeath]: DOOM_SEQS.earthDeath, [DOOM_CLIPS.earthDespawn]: DOOM_SEQS.earthDespawn },
    },
    {
      npcTypeId: DOOM_EARTHEN_SHIELD_NPC_ID,
      idleSeqId: DOOM_SEQS.shieldIdle,
      walkSeqId: DOOM_SEQS.shieldIdle,
      spawnSeqId: DOOM_SEQS.shieldSpawn,
      // RSP-1164: its death clip on its last tick (2 of 2).
      attackClips: { [DOOM_CLIPS.shieldDeath]: DOOM_SEQS.shieldDeath },
    },
  ],
  createSceneObjectController: () => new DoomSceneObjectController(),
  cutsceneFrame: doomCameraShake,
};
