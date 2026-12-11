import {
  OLM_FIRE_WALL_NPC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_HEAD_NPC_ID,
  OLM_LEFT_CLAW_NPC_ID,
  OLM_LEFT_CLAW_REGEN_NPC_ID,
  OLM_RIGHT_CLAW_NPC_ID,
  OLM_RIGHT_CLAW_REGEN_NPC_ID,
  OLM_SIZE,
  OLM_SPOT_ANIM_IDS,
  OLMLET_NPC_ID,
} from '../../npcs/olm/constants';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import type { Coordinate } from '../../types/simulation';
import { OLM_EXCLUDED_STATIC_LOC_IDS, OLM_NPC_SPAWNS } from './constants';
import { OlmSceneObjectController } from './OlmSceneObjectController';

export const GREAT_OLM_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  spotAnimIds: [...OLM_SPOT_ANIM_IDS],
  primaryNpc: {
    actorId: OLM_HEAD_ACTOR_ID,
    npcTypeId: OLM_HEAD_NPC_ID,
    basePosition: [...OLM_NPC_SPAWNS.east.head] satisfies Coordinate,
    size: OLM_SIZE,
    deathSeqId: -1,
  },
  preloadNpcTypes: [
    { npcTypeId: OLM_HEAD_NPC_ID },
    { npcTypeId: OLM_LEFT_CLAW_NPC_ID },
    { npcTypeId: OLM_RIGHT_CLAW_NPC_ID },
    // The regeneration bars over a P3 hand that is down.
    { npcTypeId: OLM_LEFT_CLAW_REGEN_NPC_ID },
    { npcTypeId: OLM_RIGHT_CLAW_REGEN_NPC_ID },
    { npcTypeId: OLM_FIRE_WALL_NPC_ID },
    // Preloaded for the encounter picker BossPortrait (7554 is an invisible clickbox dummy).
    { npcTypeId: OLMLET_NPC_ID },
  ],
  locRender: {
    excludedLocIds: [...OLM_EXCLUDED_STATIC_LOC_IDS],
  },
  createSceneObjectController: () => new OlmSceneObjectController(),
};
