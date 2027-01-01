import { describe, expect, it } from 'vitest';
import { getCanonicalEquipmentItemId } from '../equipmentCatalog';
import { getItemVariantGroupId } from '../itemVariants';

describe('getItemVariantGroupId', () => {
  const groups = (...ids: number[]) => new Set(ids.map(getItemVariantGroupId)).size;

  it('groups the doses of a potion, but not the vial it leaves or another potion', () => {
    expect(groups(3024, 3026, 3028, 3030)).toBe(1);
    expect(groups(3030, 229)).toBe(2);
    expect(groups(3024, 6685)).toBe(2);
  });

  it('groups the bites of a food, but not foods that leave the same dish', () => {
    expect(groups(7218, 7220)).toBe(1); // Summer pie, half a summer pie
    expect(groups(1891, 1893, 1895)).toBe(1); // Cake
    expect(groups(7220, 7210)).toBe(2); // Half a summer pie, half a wild pie
    expect(groups(2003, 2011)).toBe(2); // Stew and curry, each leaving a bowl
  });

  it('groups equipment copies under their catalog item', () => {
    expect(getCanonicalEquipmentItemId(89)).toBe(88);
    expect(groups(89, 88)).toBe(1);
    expect(groups(4151, 11832)).toBe(2);
  });
});
