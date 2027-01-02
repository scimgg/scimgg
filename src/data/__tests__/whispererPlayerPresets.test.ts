import { describe, expect, it } from 'vitest';
import { canCastSpell } from '../../core/combat/runeAvailability';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { describeWeaponVerificationGaps } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { BLACKSTONE_FRAGMENT_ITEM_ID } from '../itemIds';
import { EQUIPMENT_PRESETS } from '../playerPresets';

const WEBWEAVER_BOW = 27655;
const ANGLERFISH = 13441;
const SUPER_RESTORE = 3024;

describe('Awakened Whisperer loadout', () => {
  const preset = EQUIPMENT_PRESETS.whisperer.max_shadow;
  const ids = preset.inventory.map((item) => item?.id ?? null);

  it('has cataloged items and weapons that work', () => {
    for (const id of Object.values(preset.equipment)) expect(findEquipmentCatalogItem(id), `${id}`).toBeDefined();
    for (const id of ids) {
      if (id !== null) expect(findInventoryItem(id) ?? findEquipmentCatalogItem(id), `${id}`).toBeDefined();
    }
    for (const id of [27275, WEBWEAVER_BOW]) {
      expect(describeWeaponVerificationGaps(id).join()).not.toMatch(/Attacks as if unarmed|Cannot attack/);
    }
  });

  it('leads with the bow, then 5 restores, food and the utilities in the bottom row', () => {
    expect(ids).toHaveLength(28);
    expect(ids[0]).toBe(WEBWEAVER_BOW);
    expect(ids.flatMap((id, slot) => (id === SUPER_RESTORE ? [slot] : []))).toEqual([3, 6, 7, 10, 11]);
    expect(ids.filter((id) => id === ANGLERFISH)).toHaveLength(18);
    // Saturated heart, Blackstone fragment, Ring of shadows, Divine rune pouch.
    expect(ids.slice(24)).toEqual([27641, BLACKSTONE_FRAGMENT_ITEM_ID, 28327, 27281]);
  });

  it('can cast Ice Barrage on the Ancient spellbook', () => {
    expect(preset.supplies?.spellbook).toBe('ancient');
    expect(
      canCastSpell('Ice Barrage', {
        equipment: preset.equipment,
        inventory: preset.inventory,
        runePouch: preset.supplies?.runePouch ?? null,
        magicLevel: 99,
      }),
    ).toBe(true);
  });
});
