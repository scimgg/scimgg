import { COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID, SOUL_NPC_ID, SOUL_SHADOW_NPC_ID } from '../../npcs/whisperer/adds';
import {
  ODD_FIGURE_NPC_ID,
  WHISPERER_ID,
  WHISPERER_NPC_ID,
  WHISPERER_SIZE,
  WHISPERER_TENTACLE_NPC_ID,
} from '../../npcs/whisperer/whisperer';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type { SceneObjectSpec } from '../../render/graphics/sceneObjectTypes';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import { PROJECTILE_REPLACEMENT_SPOT_ANIM_IDS } from '../../types/projectileStyles';
import { WHISPERER_KIND } from '../catalog';
import {
  BARRIER_LOC_ID,
  BARRIER_SHADOW_LOC_ID,
  BARRIER_TILES,
  COLUMN_SEQS,
  DARK_SEED_LOC_ID,
  LIGHT_SEED_LOC_ID,
  PLAIN_SEED_LOC_ID,
  SOUL_SEQS,
  SOUL_SET_COLORS,
  SPECIAL_SPOTANIMS,
  TENTACLE_SEQS,
  TENTACLE_SPLASHES,
  WHISPERER_SEQS,
  WHISPERER_SPECIAL_SEQS,
  WHISPERER_SPOTANIMS,
  WHISPERER_TILE,
} from './constants';

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** An object with its own idle sequence, the one its cache definition names. */
function loc(
  name: string,
  locId: number,
  localX: number,
  localY: number,
  rotation: number,
): SceneObjectSpec<SceneObjectLocData> {
  const id = `whisperer-${name}-${localX}-${localY}-${locId}`;
  return {
    id,
    meshId: id,
    materialId: 'osrs-npc',
    modelMatrix: IDENTITY,
    lifecycle: { kind: 'sync' },
    classification: 'sceneMesh',
    data: { kind: 'loc', locId, modelType: LocModelType.NORMAL, rotation, seqId: -1, localX, localY },
  };
}

export const WHISPERER_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  // The cathedral's walls stand on levels 0 and 1 in the cache.
  locRender: { bounds: { minX: 12, maxX: 52, minY: 10, maxY: 63 }, marginTiles: 0, levels: [0, 1] },
  // Region 9571, the Shadow Realm (recorded): her arena's ground heights with floor colors and scenery of its own.
  alternateArena: {
    mapSquare: { x: 37, y: 99 },
    isShown: (encounter) => encounter.kind === WHISPERER_KIND && encounter.state.shadowRealm,
  },
  primaryNpc: {
    actorId: WHISPERER_ID,
    npcTypeId: WHISPERER_NPC_ID,
    basePosition: [...WHISPERER_TILE],
    size: WHISPERER_SIZE,
    deathSeqId: WHISPERER_SEQS.death,
  },
  // Idles come from the cache's own NPC definitions (10230, and 10264 for a tentacle).
  preloadNpcTypes: [
    {
      npcTypeId: ODD_FIGURE_NPC_ID,
      spawnSeqId: WHISPERER_SEQS.emerge,
      // She crouches with some 3 tiles of her model under the water (recorded bounds).
      sunken: true,
      attackClips: { emerge: WHISPERER_SEQS.emerge },
    },
    {
      npcTypeId: WHISPERER_NPC_ID,
      attackClips: {
        // Played as the Odd Figure, but the scene looks the primary NPC's clips up on this type.
        emerge: WHISPERER_SEQS.emerge,
        melee: WHISPERER_SEQS.melee,
        rangedA: WHISPERER_SEQS.rangedA,
        rangedB: WHISPERER_SEQS.rangedB,
        magicA: WHISPERER_SEQS.magicA,
        magicB: WHISPERER_SEQS.magicB,
        teleport: WHISPERER_SPECIAL_SEQS.teleport,
        appear: WHISPERER_SPECIAL_SEQS.appear,
        screech: WHISPERER_SPECIAL_SEQS.screech,
        screechHold: WHISPERER_SPECIAL_SEQS.screechHold,
        screechBlast: WHISPERER_SPECIAL_SEQS.screechBlast,
        bind: WHISPERER_SPECIAL_SEQS.bind,
        souls: WHISPERER_SPECIAL_SEQS.souls,
        soulChant: WHISPERER_SPECIAL_SEQS.soulChant,
        soulResolve: WHISPERER_SPECIAL_SEQS.soulResolve,
      },
      keepsBasePhase: true,
      // Two loop in the cache; the others hold their last frame there (`frameStep` 1) until her next clip.
      loopingAttackClips: [
        'screechHold',
        'soulChant',
        'teleport',
        'appear',
        'screech',
        'screechBlast',
        'souls',
        'soulResolve',
      ],
      deathSeqId: WHISPERER_SEQS.death,
      // Recorded: 100 wide.
      headBarType: 19,
      bossDeathAnimationEnabled: true,
    },
    {
      npcTypeId: WHISPERER_TENTACLE_NPC_ID,
      spawnSeqId: TENTACLE_SEQS.rise,
      attackClips: { lash: TENTACLE_SEQS.lash },
      // Recorded: it holds the lash's last frame, sunk, until it is gone (`frameStep` 1), and never stands up again.
      loopingAttackClips: ['lash'],
    },
    ...[COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID].map((npcTypeId) => ({
      npcTypeId,
      spawnSeqId: COLUMN_SEQS.rise,
      // Recorded: 40 wide.
      headBarType: 2 as const,
    })),
    ...[SOUL_NPC_ID, SOUL_SHADOW_NPC_ID].map((npcTypeId) => ({
      npcTypeId,
      spawnSeqId: SOUL_SEQS.spawn,
      ...(npcTypeId === SOUL_SHADOW_NPC_ID ? { recolors: SOUL_SET_COLORS } : {}),
      attackClips: { chant: SOUL_SEQS.chant, fade: SOUL_SEQS.fade },
      deathSeqId: SOUL_SEQS.fade,
      // Gone 4 ticks into the clip (recorded).
      deathDurationMs: 2400,
    })),
  ],
  spotAnimIds: [
    ...Object.values(WHISPERER_SPOTANIMS),
    ...Object.values(SPECIAL_SPOTANIMS),
    ...TENTACLE_SPLASHES,
    // Whisperer Additions' replacement shots, drawn on her volley's flights while chosen.
    ...PROJECTILE_REPLACEMENT_SPOT_ANIM_IDS,
  ],
  floorSpotAnimIds: [
    WHISPERER_SPOTANIMS.tentacleRise,
    WHISPERER_SPOTANIMS.tentacleLash,
    ...TENTACLE_SPLASHES,
    SPECIAL_SPOTANIMS.screechWave,
  ],
  createSceneObjectController: () => ({
    consumeEvents() {},
    update({ state }) {
      if (state.encounter.kind !== WHISPERER_KIND) return [];
      const { shadowRealm } = state.encounter.state;
      return [
        ...BARRIER_TILES.map(([x, y, rotation]) =>
          loc('barrier', shadowRealm ? BARRIER_SHADOW_LOC_ID : BARRIER_LOC_ID, x, y, rotation),
        ),
        ...state.encounter.visuals.seeds.map(({ tile: [x, y], light }) =>
          loc('seed', shadowRealm ? (light ? LIGHT_SEED_LOC_ID : DARK_SEED_LOC_ID) : PLAIN_SEED_LOC_ID, x, y, 0),
        ),
      ];
    },
  }),
};
