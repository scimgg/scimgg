import { describe, expect, it } from 'vitest';
import { npcDisplayName } from '../npcDisplayName';

describe('npcDisplayName', () => {
  it.each([
    ["Tumeken's Warden", "Tumeken's Warden"],
    ['ancestral_glyph', 'Ancestral Glyph'],
    ['voidFlare', 'Void Flare'],
  ])('spells out the archetype id %s of an NPC with no monster entry', (archetypeId, name) => {
    expect(npcDisplayName({ npcTypeId: -1, archetypeId })).toBe(name);
  });
});
