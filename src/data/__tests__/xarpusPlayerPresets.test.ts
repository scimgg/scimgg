import { describe, expect, it } from 'vitest';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { getEquipmentVerificationStatus } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';

describe('Xarpus loadouts', () => {
  it('opens with Scythe, the Defence specials down column 1 and the blowpipe in column 4', () => {
    expect(Object.keys(EQUIPMENT_PRESETS.xarpus)).toEqual(['max_scythe', 'max_tbow', 'naked']);
    const { equipment, inventory, supplies } = getDefaultLoadout('xarpus');
    expect(equipment.weapon).toBe(22325);
    const ids = inventory.map((item) => item?.id);
    expect(ids).toHaveLength(28);
    expect(ids).not.toContain(undefined);
    expect(ids.slice(0, 8)).toEqual([21003, 13652, 23685, 12926, 11804, 12625, 3024, 3024]);
    expect(ids.slice(26)).toEqual([25818, 27281]);
    expect(supplies.blowpipe?.id).toBe(11230);
    for (const [slot, id] of ids.entries()) {
      if (id === 6685) expect(slot % 4).toBeLessThan(2);
      if (id === 3024) expect(slot % 4).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps that layout for the bow, with ammunition for it and the crossbows', () => {
    const { max_scythe, max_tbow } = EQUIPMENT_PRESETS.xarpus;
    expect(max_tbow.equipment.weapon).toBe(20997);
    const changed = max_tbow.inventory.flatMap((item, slot) =>
      item?.id === max_scythe.inventory[slot]?.id ? [] : [[slot, item?.id]],
    );
    expect(changed).toEqual([
      [2, 23733],
      [3, 34681],
    ]);
    expect(max_tbow.supplies).toMatchObject({ equippedAmmo: { id: 34696 }, quiverAmmo: { id: 33595 } });
  });

  it.each(['max_scythe', 'max_tbow'] as const)('carries only supported items: %s', (preset) => {
    const { equipment, inventory } = EQUIPMENT_PRESETS.xarpus[preset];
    for (const id of [...Object.values(equipment), ...inventory.flatMap((item) => (item ? [item.id] : []))]) {
      const piece = findEquipmentCatalogItem(id);
      expect(piece ?? findInventoryItem(id), `item ${id}`).toBeDefined();
      if (piece?.slot === 'weapon') expect(getEquipmentVerificationStatus(piece)).not.toBe('unverified');
    }
  });
});
