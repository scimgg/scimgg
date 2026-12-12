import { describe, expect, it } from 'vitest';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { describeWeaponVerificationGaps } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { getSpellRuneRequirement } from '../spellRunes';

const TWISTED_BOW = 20997;
const WEBWEAVER_BOW = 27655;
const ASCENSION_CROSSBOWS = 34681;

describe('Leviathan loadouts', () => {
  const presets = EQUIPMENT_PRESETS.leviathan;
  const preset = presets.crecket_tbow;

  it('offers the replica first, so it is the default, then the fallback', () => {
    expect(Object.keys(presets)).toEqual(['crecket_tbow', 'naked']);
    expect(getDefaultLoadout('leviathan').equipment.weapon).toBe(TWISTED_BOW);
    expect(preset.supplies?.quiverAmmo).toEqual({ id: 33595 });
  });

  it('has cataloged gear, inventory and supplies, verified weapons, and fits 28 slots', () => {
    expect(preset.inventory).toHaveLength(28);
    for (const [slot, id] of Object.entries(preset.equipment)) {
      expect(findEquipmentCatalogItem(id as number), `equipment ${slot} (${id})`).toBeDefined();
    }
    for (const item of preset.inventory) {
      if (item) expect(findInventoryItem(item.id) ?? findEquipmentCatalogItem(item.id), `${item.id}`).toBeDefined();
    }
    for (const weapon of [TWISTED_BOW, WEBWEAVER_BOW, ASCENSION_CROSSBOWS]) {
      expect(describeWeaponVerificationGaps(weapon)).not.toContain('Attacks as if unarmed.');
    }
    for (const [stat, required] of Object.entries(preset.requirements ?? {})) {
      expect(required, `requires ${required} ${stat}`).toBeLessThanOrEqual(99);
    }
  });

  it('carries the runes for Shadow Rush, the spell that stuns the Leviathan', () => {
    expect(preset.supplies?.spellbook).toBe('ancient');
    expect(preset.supplies?.selectedSpell).toBe('Shadow Rush');
    const pouch = new Set(preset.supplies?.runePouch?.slots.map((slot) => slot?.id));
    for (const rune of getSpellRuneRequirement('Shadow Rush') ?? []) expect(pouch.has(rune)).toBe(true);
  });

  it('keeps the listed layout: potions and both special weapons first, the orb slot empty, utilities last', () => {
    const ids = preset.inventory.map((item) => item?.id ?? null);
    expect(ids.slice(0, 7)).toEqual([3024, 3024, 3024, 12625, 23733, WEBWEAVER_BOW, ASCENSION_CROSSBOWS]);
    expect(ids.slice(24)).toEqual([null, 28327, 13441, 27281]);
    expect(ids.filter((id) => id === 13441)).toHaveLength(10);
    expect(ids.filter((id) => id === 32336)).toHaveLength(8);
  });
});
