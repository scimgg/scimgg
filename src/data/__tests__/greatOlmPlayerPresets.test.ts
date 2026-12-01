import { describe, expect, it } from 'vitest';
import { buildOlmArenaConfig, GREAT_OLM_KIND } from '../../encounters/greatOlm/constants';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { getPresetsForEncounter } from '../tilePackPresets';

describe('Great Olm loadout presets and tile packs', () => {
  it('registers the solo Great Olm loadout presets with Sanguinesti staff default and Overload (+)', () => {
    const presets = EQUIPMENT_PRESETS[GREAT_OLM_KIND];
    expect(presets).toBeDefined();
    expect(Object.keys(presets)).toEqual([
      'max_sang_tbow',
      'max_shadow_tbow',
      'standard_dhl_ayak',
      'budget_trident_rcb',
      'naked',
    ]);

    for (const id of ['max_sang_tbow', 'max_shadow_tbow', 'standard_dhl_ayak', 'budget_trident_rcb']) {
      const preset = presets[id];
      expect(preset, id).toBeDefined();
      expect(
        preset?.inventory.some((slot) => slot?.id === 20996),
        `${id} missing Overload (+)(4)`,
      ).toBe(true);
    }

    const defaultPreset = presets.max_sang_tbow;
    expect(defaultPreset?.equipment.weapon).toBe(22323); // Sanguinesti staff
    expect(defaultPreset?.equipment.shield).toBe(27251); // Elidinis' ward (f)
    expect(defaultPreset?.inventory.some((slot) => slot === null)).toBe(true); // Free slot for 2H switches
    expect(defaultPreset?.inventory.some((slot) => slot?.id === 22978)).toBe(true); // Dragon hunter lance
    expect(defaultPreset?.inventory.some((slot) => slot?.id === 20997)).toBe(true); // Twisted bow
    expect(defaultPreset?.inventory.some((slot) => slot?.id === 21003)).toBe(true); // Elder maul

    const shadowPreset = presets.max_shadow_tbow;
    expect(shadowPreset?.equipment.weapon).toBe(27275); // Tumeken's shadow
  });

  it('registers all four solo Great Olm tile packs and authentic 183-tile floor walkability', () => {
    const packs = getPresetsForEncounter(GREAT_OLM_KIND);
    expect(packs.map((pack) => pack.id)).toEqual([
      'great_olm_standard_east',
      'great_olm_standard_west',
      'great_olm_shadow_12_0_east',
      'great_olm_shadow_8_1_west',
    ]);

    const baseArena = buildOlmArenaConfig(null);
    expect(baseArena.walkableTiles?.size).toBe(183);
    // Floor tiles right of East Pinky [37, 38] and left of Mage Far [37, 50] are walkable.
    expect(baseArena.walkableTiles?.has('37,37')).toBe(true);
    expect(baseArena.walkableTiles?.has('37,36')).toBe(true);
    expect(baseArena.walkableTiles?.has('37,35')).toBe(true);
    expect(baseArena.walkableTiles?.has('37,51')).toBe(true);
    expect(baseArena.walkableTiles?.has('36,52')).toBe(true);
    expect(baseArena.walkableTiles?.has('37,52')).toBe(false); // NE crystal rock
    expect(baseArena.walkableTiles?.has('32,34')).toBe(true); // Mystical barrier entrance

    const eastArena = buildOlmArenaConfig('east');
    const westArena = buildOlmArenaConfig('west');

    for (const pack of packs) {
      const walkable = pack.id.includes('west') ? westArena.walkableTiles : eastArena.walkableTiles;
      expect(pack.markers.length).toBeGreaterThan(0);
      for (const marker of pack.markers) {
        const key = `${marker.x},${marker.y}`;
        expect(walkable?.has(key), `${pack.id} marker (${key}) not walkable`).toBe(true);
      }
    }
  });
});
