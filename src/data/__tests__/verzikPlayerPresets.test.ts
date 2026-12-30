import { describe, expect, it } from 'vitest';
import { getMeleeWeaponPoisonSeverity } from '../../core/combat/player/weaponPoison';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { getEquipmentVerificationStatus } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { COMBINATION_RUNE, RUNE } from '../spellRunes';

describe('Verzik loadouts', () => {
  it('opens with Scythe and carries the Phase 2 switches and raid supplies', () => {
    expect(Object.keys(EQUIPMENT_PRESETS.verzik)).toEqual(['max_scythe', 'naked']);
    const { equipment, inventory, supplies } = getDefaultLoadout('verzik');
    expect(equipment).toMatchObject({ weapon: 22325, head: 28254, body: 30779, legs: 30781, amulet: 29801 });
    expect(equipment.boots).toBe(31097);
    expect(equipment.shield).toBeUndefined();
    expect(inventory).toHaveLength(28);
    const ids = inventory.map((item) => item?.id);
    // The worn Scythe is two-handed and no switch carries an off-hand, so nothing drops: no free slot.
    expect(ids.filter((id) => id === undefined)).toEqual([]);
    // The specials zig-zag down column 1 (slots 1 and 5); the boosts fill the rest of row 1.
    expect(ids.slice(0, 8)).toEqual([5698, 23685, 12695, 12625, 13652, 6685, 3024, 3024]);
    expect(ids).not.toContain(7159);
    expect(getMeleeWeaponPoisonSeverity(ids[0])).toBeDefined();
    expect(ids.slice(25)).toEqual([22081, 25818, 27281]);
    expect(supplies.equippedAmmo?.id).toBe(22947);
    expect(supplies.spellbook).toBe('arceuus');
    expect(supplies.runePouch?.slots.map((slot) => slot?.id)).toEqual([
      RUNE.death,
      RUNE.fire,
      RUNE.blood,
      COMBINATION_RUNE.aether,
    ]);

    expect(ids.filter((id) => id === 6685)).toHaveLength(9);
    expect(ids.filter((id) => id === 3024)).toHaveLength(6);
    expect(ids.filter((id) => id === 13441)).toHaveLength(5);
    for (const [slot, id] of ids.entries()) {
      if (id === 6685) expect(slot % 4).toBeLessThan(2);
      if (id === 3024) expect(slot % 4).toBeGreaterThanOrEqual(2);
    }
  });

  it('uses supported equipment and supplies within the skill cap', () => {
    const preset = EQUIPMENT_PRESETS.verzik.max_scythe;
    for (const id of [
      ...Object.values(preset.equipment),
      ...preset.inventory.flatMap((item) => (item ? [item.id] : [])),
      preset.supplies?.equippedAmmo?.id,
      ...(preset.supplies?.runePouch?.slots.map((slot) => slot?.id) ?? []),
    ]) {
      expect(id).toBeDefined();
      const piece = id === undefined ? undefined : findEquipmentCatalogItem(id);
      expect(piece ?? (id === undefined ? undefined : findInventoryItem(id)), `item ${id}`).toBeDefined();
      if (piece?.slot === 'weapon') expect(getEquipmentVerificationStatus(piece)).not.toBe('unverified');
    }
    for (const level of Object.values(preset.requirements ?? {})) expect(level).toBeLessThanOrEqual(99);
  });
});
