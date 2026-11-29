import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';

/**
 * The Blue Moon spear and the armour that completes its set, by RuneLite gameval ItemID (BSD-2,
 * commit 31bc6440): FROSTMOON_SPEAR, and FROST_MOON_{HELM,CHESTPLATE,TASSETS} with their
 * `_DEGRADED` copies (the catalog's "New" and "Used" versions). The `_BROKEN` pieces are not in the
 * equipment catalog, so they cannot be worn here. docs/research/blue-moon-spear.md.
 */
export const BLUE_MOON_SPEAR_ID = 28988;

/** The pieces the spear's special attack and the Frostweaver set effect need, by slot. */
export const BLUE_MOON_ARMOUR: Readonly<Partial<Record<keyof PlayerEquipment, readonly number[]>>> = {
  head: [29019, 29041],
  body: [29013, 29037],
  legs: [29016, 29039],
};

/** Whether every slot `required` names holds one of the ids it lists. */
export function wearsRequiredEquipment(
  equipment: Readonly<PlayerEquipment>,
  required: Readonly<Partial<Record<keyof PlayerEquipment, readonly number[]>>>,
): boolean {
  return (Object.entries(required) as [keyof PlayerEquipment, readonly number[]][]).every(([slot, ids]) => {
    const worn = equipment[slot];
    return worn !== undefined && ids.includes(worn);
  });
}

/** The spear with the full armour: the Frostweaver set effect (/w/Blue_Moon_armour § Set effect). */
export function wearsFullBlueMoonSet(equipment: Readonly<PlayerEquipment>): boolean {
  return equipment.weapon === BLUE_MOON_SPEAR_ID && wearsRequiredEquipment(equipment, BLUE_MOON_ARMOUR);
}

/**
 * Frostweaver's chance, in percent, of an instant melee attack after a successful cast of this
 * spell (/w/Blue_Moon_armour § Set effect, rev 15347382): 20% after a standard Bind spell or an
 * Ancient Ice spell, 50% after an Arceuus Grasp spell, "even if it does not bind a target".
 * Bind, Snare and Entangle are listed for completeness: the spell catalog cannot cast them yet.
 */
const FROSTWEAVER_CHANCE_PERCENT: Readonly<Record<string, number>> = {
  Bind: 20,
  Snare: 20,
  Entangle: 20,
  'Ice Rush': 20,
  'Ice Burst': 20,
  'Ice Blitz': 20,
  'Ice Barrage': 20,
  'Ghostly Grasp': 50,
  'Skeletal Grasp': 50,
  'Undead Grasp': 50,
};

export function frostweaverChancePercent(spellId: string | undefined): number | undefined {
  return spellId === undefined ? undefined : FROSTWEAVER_CHANCE_PERCENT[spellId];
}
