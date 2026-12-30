import { DOOM_EARTHEN_SHIELD_NPC_ID } from '../../npcs/doom/actors';
import type { SceneNpcHighlight } from '../../types/npcHighlight';
import type { MechanicsConfig } from '../../types/simulation';
import { DOOM_SHIELD_TRUE_TILE_KEY } from './controls';

/** A bright green, our own choice: the shield is the safe place, and it reads against the floor and the acid. */
export const SHIELD_TRUE_TILE_COLOR = '#3fd06a';

/**
 * The earthen shield's 3 by 3 where the server has it: what covers the player from a shockwave, while its model
 * is drawn between tiles as it moves. The Wiki's Plugins section suggests it (W-S: Better NPC Highlight, True
 * Tile IDs, 14715). The name is a panel label only.
 */
const SHIELD_TRUE_TILE: readonly SceneNpcHighlight[] = [
  { npcTypeId: DOOM_EARTHEN_SHIELD_NPC_ID, npcName: 'Earthen shield', mode: 'trueTile', color: SHIELD_TRUE_TILE_COLOR },
];

/** The true tiles the Earthen shield tiles option draws: on or unset (its default) the shield's, off none. */
export function doomNpcHighlights(mechanics: Readonly<Partial<MechanicsConfig>>): readonly SceneNpcHighlight[] {
  return mechanics[DOOM_SHIELD_TRUE_TILE_KEY] === false ? [] : SHIELD_TRUE_TILE;
}
