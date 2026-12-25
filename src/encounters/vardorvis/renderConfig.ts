import { TENDRIL_THROW_CLIP } from '../../npcs/vardorvis/axe';
import { HEAD_SPOTANIMS } from '../../npcs/vardorvis/head';
import { VARDORVIS_ID, VARDORVIS_NPC_ID, VARDORVIS_SIZE } from '../../npcs/vardorvis/vardorvis';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { HEAD_PROJECTILE_REPLACEMENT_SPOT_ANIM_IDS } from '../../types/vardorvisAdditions';
import { BOSS_SPAWN_TILE, BOUNDS } from './arena';
import { VARDORVIS_NPC_IDS, VARDORVIS_SEQS } from './constants';
import { VardorvisSceneObjectController } from './sceneObjects';
import { DASH_CLIP, SPIKE_SPOTANIMS } from './spikes';
import { STRANGLE_CLIPS, STRANGLE_PLAYER_SPOTANIMS } from './strangle';
import { STRANGLE_INTERFACE_MODELS } from './strangleInterface';
import { TENDRIL_WALL_SPOTANIM_IDS } from './tendrilWall';

/** What a practice phase jump may cut short: the fight's projectiles and graphics, but not the Tendril wall's, which a jump keeps. */
export const VARDORVIS_FIGHT_SPOT_ANIM_IDS: readonly number[] = [
  ...Object.values(HEAD_SPOTANIMS).flatMap(({ projectile, tell, impact }) => [projectile, tell, impact]),
  ...Object.values(STRANGLE_PLAYER_SPOTANIMS),
  // The Darting Spikes' crack warning and spike, on their tiles.
  ...Object.values(SPIKE_SPOTANIMS),
];

// Visuals: the boss model and its melee and death clips come from the cache, the idle clip from the cache's own NPC definition. The arena scenery is the cache map square's own locs. Tendrils and axes are drawn from their cache NPC models with the sequences recorded on them (tendril 10364 on spawn then the 10365 throw, travelling axe 10366, the tendril left on the thrower's tile sinking on 10336); the head (12226) uses its cache NPC model and plays 10348 (rise, scream and sink) once from its spawn, with the recorded projectile, tell and impact spotanims. His dashes play 10341 and the Darting Spikes draw the recorded warning (2510) and spike (2512) graphics on their tiles. The Strangle plays his recorded clips (10342-10344) and the tendril spotanims on the player (2523-2525); the player's own bound pose (10166) is not played. The Tendril wall's locs are drawn by `VardorvisSceneObjectController`, with their recorded rise and fall graphics. Frame sounds play off these clips from the cache; the server-played sounds come from the encounter's audio cues (`audioCues.ts`, docs/architecture/audio-sound-ids.md#8-vardorvis).
export const VARDORVIS_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: { bounds: { ...BOUNDS }, marginTiles: 5, levels: [0] },
  primaryNpc: {
    actorId: VARDORVIS_ID,
    npcTypeId: VARDORVIS_NPC_ID,
    basePosition: [...BOSS_SPAWN_TILE],
    size: VARDORVIS_SIZE,
    deathSeqId: VARDORVIS_SEQS.death,
  },
  preloadNpcTypes: [
    {
      npcTypeId: VARDORVIS_NPC_ID,
      // The Strangle's clips are cued by the encounter: the entangle on his swing, the 30-cycle hold once a tick from the open tick, the release on the tick it resolves.
      attackClips: {
        attack: VARDORVIS_SEQS.melee,
        // Each dash of his Darting Spikes, and his dart to a player he cannot reach.
        [DASH_CLIP]: VARDORVIS_SEQS.dash,
        [STRANGLE_CLIPS.start]: VARDORVIS_SEQS.strangleStart,
        [STRANGLE_CLIPS.hold]: VARDORVIS_SEQS.strangleHold,
        [STRANGLE_CLIPS.end]: VARDORVIS_SEQS.strangleEnd,
      },
      // Cache 2772: the entangle (frameStep 1) holds its last frame and the hold (frameStep 30 of 30) loops whole, each until the next Strangle clip replaces it, as the client plays them: the server sends 10343 once per Strangle (A2 1531, 1705), and its loop outranks the melee clip sent on the hidden swing (10340, priority 3 to its 4; A2 1532, 1706). Played once, each would end on a tick boundary and drop him into his idle while the live view waits for the next tick.
      loopingAttackClips: [STRANGLE_CLIPS.start, STRANGLE_CLIPS.hold],
      deathSeqId: VARDORVIS_SEQS.death,
      spawnSeqId: VARDORVIS_SEQS.rise,
      // Every Vardorvis capture (e.g. vardorvis-normal-packet-data-1.txt).
      headBarType: 19,
    },
    // Cache 2772: 10364 is 30 cycles and 10365 60, so the two fill the tendril's 3 ticks. The throw is cued by the encounter on spawn + 1, as recorded, not looped as an idle. Recorded (A2, 89 of 92): 10364 from 0 to 30, 10365 from 30 to 90, removed at 90 with nothing between. No idle (the cache's is 10363), and the throw's last frame held, so a frame drawn past cycle 90 before the removing snapshot lands never stands the tendril back up.
    {
      npcTypeId: VARDORVIS_NPC_IDS.tendril,
      idleSeqId: -1,
      holdFinishedClips: true,
      spawnSeqId: 10364,
      attackClips: { [TENDRIL_THROW_CLIP]: 10365 },
    },
    // The axe keeps its spin while it moves.
    { npcTypeId: VARDORVIS_NPC_IDS.travellingAxe, idleSeqId: 10366, walkSeqId: -1 },
    // The tendril left on the thrower's tile sinks into the ground: 10336 (cache 2772, 30 cycles) once from spawn, recorded (A2, 91 of 98) from cycle 0 until its removal 30 cycles later. No idle (the cache's is 10334) and the sink's end held, so a frame drawn before the removing snapshot lands never restarts it or stands it back up.
    { npcTypeId: VARDORVIS_NPC_IDS.staticAxe, idleSeqId: -1, spawnSeqId: 10336, holdFinishedClips: true },
    // The head rises, screams and sinks on 10348 (cache 2772, 90 cycles), its cache idle, once over its 3-tick life: recorded (A2 150 to 153) as pose frames 1, 30, 60 and 89 on its four snapshots. Played from its spawn tick, not looped as a free-running idle, so the head is as far risen as recorded when its projectile leaves 15 cycles in, and the end of the sink is held until the snapshot that removes it.
    { npcTypeId: VARDORVIS_NPC_IDS.head, idleSeqId: -1, spawnSeqId: 10348, holdFinishedClips: true },
  ],
  spotAnimIds: [
    ...VARDORVIS_FIGHT_SPOT_ANIM_IDS,
    // Vardorvis Additions' replacement head projectiles, drawn on the head's flights while chosen.
    ...HEAD_PROJECTILE_REPLACEMENT_SPOT_ANIM_IDS,
    ...TENDRIL_WALL_SPOTANIM_IDS,
  ],
  // The Strangle interface's vortex, tendrils and spores, drawn over the view by `StrangleOverlay`.
  animatedModels: STRANGLE_INTERFACE_MODELS,
  // The Tendril wall around the arena, from the encounter snapshot.
  createSceneObjectController: () => new VardorvisSceneObjectController(),
};
