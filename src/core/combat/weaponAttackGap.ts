import { isBlowpipe } from '../../data/blowpipeDarts';
import { findEquipmentCatalogItem } from '../../data/equipmentCatalog';
import { getEquipmentCombatBaseId } from '../../data/equipmentCombatFamilies';
import { findWeaponCategoryKey } from '../../types/attackStyles';
import { hasUnknownAmmunition } from './ammoCompatibility';
import { getPoweredStaffBaseMaxHit } from './poweredStaffData';

/**
 * Why the weapon's own attack is refused, in a player-facing line, or undefined when it attacks. Anything we cannot give
 * the right styles, ammunition or max hit attacks with nothing at all rather than a wrong number. Its manual casts still
 * work. An item the catalog calls Unarmed, or does not have, fights as bare fists do.
 */
export function weaponAttackGap(weaponId: number | undefined): string | undefined {
  if (weaponId === undefined) return undefined;
  const item = findEquipmentCatalogItem(getEquipmentCombatBaseId(weaponId));
  if (item?.slot !== 'weapon' || item.category?.toLowerCase() === 'unarmed') return undefined;
  const category = findWeaponCategoryKey(weaponId);
  if (category === undefined) return 'Cannot attack: attack styles not modeled.';
  const missing = hasUnknownAmmunition(weaponId)
    ? 'ammunition not modeled.'
    : category === 'thrown' && /blowpipe/i.test(item.name) && !isBlowpipe(weaponId)
      ? 'darts not modeled.'
      : category === 'powered_staff' && getPoweredStaffBaseMaxHit(weaponId, 99) === undefined
        ? 'max hit not modeled.'
        : undefined;
  if (missing === undefined) return undefined;
  return `Cannot attack: ${item.version === 'Uncharged' ? 'uncharged weapon not modeled.' : missing}`;
}
