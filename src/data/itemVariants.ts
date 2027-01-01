import { getCanonicalEquipmentItemId } from './equipmentCatalog';
import { ITEM_ACTIONS } from './itemEffects';

/** The next dose or bite of a consumable, or undefined when using it up leaves nothing, or only its container. */
function nextDoseId(itemId: number): number | undefined {
  const consume = ITEM_ACTIONS[itemId]?.consume;
  if (consume?.type !== 'replace') return undefined;
  const next = ITEM_ACTIONS[consume.withId];
  // An empty vial has an entry of its own, which uses nothing up.
  return next && next.consume.type !== 'none' ? consume.withId : undefined;
}

/**
 * One id shared by all the versions of an item a player thinks of as the same: a potion's doses, a pie
 * and its half, an item's recolored or charged copies. It names the group and need not be a whole item.
 */
export function getItemVariantGroupId(itemId: number): number {
  let id = itemId;
  for (let next = nextDoseId(id); next !== undefined; next = nextDoseId(id)) id = next;
  return getCanonicalEquipmentItemId(id);
}
