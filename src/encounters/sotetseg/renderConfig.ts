import type { AuthoredEncounterRenderConfig, PlayerCounter } from '../../render/scene/encounterRenderConfig';
import type { SimulationState } from '../../types/simulation';
import { SOTETSEG_REPLACEMENT_SPOT_ANIM_IDS } from '../../types/sotetsegAdditions';
import {
  SOTETSEG_NPC_ID,
  SOTETSEG_ROOM,
  SOTETSEG_ROOM_CYCLE,
  SOTETSEG_SEQS,
  SOTETSEG_SHADOW_ROOM,
  SOTETSEG_SPOTS,
  SOTETSEG_TORNADO_NPC_ID,
} from './constants';
import { SotetsegSceneObjectController } from './sceneObjects';
import { sotetsegRoomTick } from './snapshot';

export const SOTETSEG_SPOT_ANIM_IDS: readonly number[] = Object.values(SOTETSEG_SPOTS);

/**
 * The room's clock beside the user during a maze, as the ToB QoL plugin shows it (damencs/tob-qol at 1dcf3174,
 * BSD-2-Clause, `RoomSceneOverlay.java`): 0 to 3, green on 3. Whether the maze is over is looked at on 0.
 */
export function sotetsegInstanceTimer({ encounter, currentTick }: SimulationState): PlayerCounter | null {
  if (encounter.kind !== 'sotetseg' || encounter.state.maze === undefined) return null;
  const tick = sotetsegRoomTick(currentTick, encounter.state.roomOffset) % SOTETSEG_ROOM_CYCLE;
  return { text: String(tick), color: tick === SOTETSEG_ROOM_CYCLE - 1 ? '#00ff00' : '#ff0000' };
}

export const SOTETSEG_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  locRender: { bounds: { ...SOTETSEG_ROOM, maxX: SOTETSEG_SHADOW_ROOM.maxX }, marginTiles: 8, levels: [0] },
  // The Shadow Realm's maze tiles are the map's. Ground Object Hider hides nothing in this room either
  // (BSD-2, dey0/pluginhub-plugins 49ec9440, `ObjectHiderPlugin.tryHideGroundObjectOnTile`).
  keepsGroundObjects: true,
  createSceneObjectController: () => new SotetsegSceneObjectController(),
  playerCounter: sotetsegInstanceTimer,
  // Sotetseg Additions' replacements are drawn on his projectiles' flights while chosen.
  spotAnimIds: [...SOTETSEG_SPOT_ANIM_IDS, ...SOTETSEG_REPLACEMENT_SPOT_ANIM_IDS],
  preloadNpcTypes: [
    {
      npcTypeId: SOTETSEG_NPC_ID,
      idleSeqId: SOTETSEG_SEQS.idle,
      attackClips: { melee: SOTETSEG_SEQS.melee, magic: SOTETSEG_SEQS.magic },
      deathSeqId: SOTETSEG_SEQS.death,
      bossDeathAnimationEnabled: true,
      holdDeathUntilRemoved: true,
    },
    { npcTypeId: SOTETSEG_TORNADO_NPC_ID, idleSeqId: SOTETSEG_SEQS.tornado },
  ],
};
