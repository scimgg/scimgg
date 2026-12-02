import {
  THRALL_ATTACK_CLIP,
  THRALL_KIND_VISUALS,
  THRALL_VARIANTS,
  type ThrallKindVisuals,
} from '../../core/thralls/thrallData';
import type { AuthoredEncounterRenderConfig, EncounterNpcTypeRenderConfig } from './encounterRenderConfig';

/**
 * The player's thralls, which any scene can hold, so every scene loads them (`SceneCompositor`) and the cache collectors declare them (`src/encounters/renderConfigs.ts`) beside the encounters' own configs. Idle and walk are each type's cache defaults.
 */

/** One entry per NPC type: its kind's spawn seq, played from the snapshot's `spawnTick`, and its attack clip. */
export const THRALL_NPC_RENDER_TYPES: readonly EncounterNpcTypeRenderConfig[] = THRALL_VARIANTS.map(
  ({ npcTypeId, kind }) => ({
    npcTypeId,
    spawnSeqId: THRALL_KIND_VISUALS[kind].spawnSeqId,
    attackClips: { [THRALL_ATTACK_CLIP]: THRALL_KIND_VISUALS[kind].attackSeqId },
  }),
);

export const THRALL_NPC_TYPE_IDS: ReadonlySet<number> = new Set(THRALL_NPC_RENDER_TYPES.map((type) => type.npcTypeId));

/** Every thrall graphic: the player's cast spotanims, the spawn spotanims, the projectiles and the impact. */
export const THRALL_SPOT_ANIM_IDS: readonly number[] = [
  ...new Set(
    Object.values(THRALL_KIND_VISUALS).flatMap((visuals: ThrallKindVisuals) =>
      [visuals.playerCastSpotAnimId, visuals.spawnSpotAnimId, visuals.projectileId, visuals.impactSpotAnimId].filter(
        (id): id is number => id !== null,
      ),
    ),
  ),
].sort((a, b) => a - b);

/** The thralls as a render config, for the collectors that read configs. */
export const THRALL_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  preloadNpcTypes: [...THRALL_NPC_RENDER_TYPES],
  spotAnimIds: THRALL_SPOT_ANIM_IDS,
};
