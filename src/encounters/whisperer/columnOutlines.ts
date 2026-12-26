import { COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID } from '../../npcs/whisperer/adds';
import type { SceneNpcHighlight } from '../../types/npcHighlight';
import type { MechanicsConfig } from '../../types/simulation';
import { WHISPERER_COLUMN_OUTLINES_KEY } from '../../types/whisperer';

/** A muted gray-blue of our own, dimmer than her own outline, so the pillars read against the dark water without standing out. */
export const COLUMN_OUTLINE_COLOR = '#5d7484';

const COLUMN_OUTLINES: readonly SceneNpcHighlight[] = [COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID].map((npcTypeId) => ({
  npcTypeId,
  npcName: 'Floating Column',
  mode: 'trueTile',
  color: COLUMN_OUTLINE_COLOR,
}));

/** The footprint of every standing column, in both realms, while the Pillar outlines option is on or unset (its default). */
export function whispererNpcHighlights(mechanics: Readonly<Partial<MechanicsConfig>>): readonly SceneNpcHighlight[] {
  return mechanics[WHISPERER_COLUMN_OUTLINES_KEY] === false ? [] : COLUMN_OUTLINES;
}
