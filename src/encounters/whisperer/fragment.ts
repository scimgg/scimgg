import type { EncounterSetupNoteRule } from '../../core/encounters/setupNotes';
import { BLACKSTONE_FRAGMENT_ITEM_ID, GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID } from '../../data/itemIds';
import type { Inventory } from '../../types/inventory';

export function isFragment(itemId: number): boolean {
  return itemId === BLACKSTONE_FRAGMENT_ITEM_ID || itemId === GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID;
}

/**
 * The inventory with a dull fragment in it: "Without the fragment, the player will refuse to fight her"
 * (https://oldschool.runescape.wiki/w/Blackstone_fragment). One that lacks it gets it in its last free slot, where
 * utilities sit. In a full one it takes the last slot whose item has a double (a piece of food, say), or else the last
 * slot, for the run alone (`WHISPERER_SETUP_NOTES` says so beforehand).
 */
export function withFragment(inventory: Inventory): Inventory {
  if (inventory.some((item) => item !== null && isFragment(item.id))) {
    return inventory.map((item) =>
      item?.id === GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID ? { ...item, id: BLACKSTONE_FRAGMENT_ITEM_ID } : item,
    );
  }
  const free = inventory.lastIndexOf(null);
  const ids = inventory.map((item) => item?.id);
  const doubles = ids.flatMap((id, slot) => (ids.indexOf(id) !== ids.lastIndexOf(id) ? [slot] : []));
  const taken = free >= 0 ? free : (doubles.at(-1) ?? inventory.length - 1);
  return inventory.map((item, slot) => (slot === taken ? { id: BLACKSTONE_FRAGMENT_ITEM_ID } : item));
}

export const WHISPERER_SETUP_NOTES: readonly EncounterSetupNoteRule[] = [
  {
    id: 'no-room-for-fragment',
    message:
      'Your inventory is full, so the Blackstone fragment will take the place of one item. Her specials need it.',
    applies: ({ inventory }) => inventory?.every((item) => item !== null && !isFragment(item.id)) === true,
  },
];
