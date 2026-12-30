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
} from '../../npcs/olm/constants';
import type { AuthoredEncounterRenderConfig } from '../../render/scene/encounterRenderConfig';
import type { Coordinate } from '../../types/simulation';
import { OLM_EXCLUDED_STATIC_LOC_IDS, OLM_NPC_SPAWNS } from './constants';
import { DOUSE_SPOT_ANIM_IDS } from './douse';
import { OlmSceneObjectController } from './OlmSceneObjectController';

export const GREAT_OLM_RENDER_CONFIG: AuthoredEncounterRenderConfig = {
  // A Douse casts the player's water and ice spells' graphics and projectiles as Olm cues.
  spotAnimIds: [...new Set([...OLM_SPOT_ANIM_IDS, ...DOUSE_SPOT_ANIM_IDS])],
  primaryNpc: {
    actorId: OLM_HEAD_ACTOR_ID,
    npcTypeId: OLM_HEAD_NPC_ID,
    basePosition: [...OLM_NPC_SPAWNS.east.head] satisfies Coordinate,
    size: OLM_SIZE,
    deathSeqId: -1,
  },
  // Head bar types from RSProx sub-820, sub-843, sub-3282, sub-3285 and sub-3389: every head and hand
  // bar is type 20, and each downed hand's bar NPC gets type 8, filling 0 to 120 over 900 cycles.
  preloadNpcTypes: [
    { npcTypeId: OLM_HEAD_NPC_ID, headBarType: 20 },
    { npcTypeId: OLM_LEFT_CLAW_NPC_ID, headBarType: 20 },
    { npcTypeId: OLM_RIGHT_CLAW_NPC_ID, headBarType: 20 },
    // The regeneration bars over a P3 hand that is down.
    { npcTypeId: OLM_LEFT_CLAW_REGEN_NPC_ID, headBarType: 8 },
    { npcTypeId: OLM_RIGHT_CLAW_REGEN_NPC_ID, headBarType: 8 },
    { npcTypeId: OLM_FIRE_WALL_NPC_ID },
  ],
  locRender: {
    excludedLocIds: [...OLM_EXCLUDED_STATIC_LOC_IDS],
  },
  // Decorative scenery with cache options that do nothing in the simulator:
  // Rope (29996), Tiny storage units (29769), and north exit Steps (29778).
  nonInteractiveLocIds: [29996, 29769, 29778],
  createSceneObjectController: () => new OlmSceneObjectController(),
};
