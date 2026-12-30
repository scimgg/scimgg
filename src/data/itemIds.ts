export const EMPTY_VIAL_ID = 229;
export const HALIBUT_ITEM_ID = 32336;

// Stackable in pinned cache 2772 (https://oldschool.runescape.wiki/w/Arder-musca_poison).
export const ARDER_MUSCA_POISON_ITEM_ID = 28351;

// Dull, and glowing while it can be used (https://oldschool.runescape.wiki/w/Blackstone_fragment; RuneLite gameval ItemID `BLACKSTONE_FRAGMENT` and `BLACKSTONE_FRAGMENT_ACTIVE` at 5d515bc).
export const BLACKSTONE_FRAGMENT_ITEM_ID = 28357;
export const GLOWING_BLACKSTONE_FRAGMENT_ITEM_ID = 28356;
// Water vessels a Great Olm Fire's Douse can use (encounters/greatOlm/douse.ts), with what each leaves.
// Names and ids: RuneLite gameval ItemID (WATERING_CAN_0..8, ZEAH_WATERINGCAN, VIAL_WATER,
// RAIDS_VIAL_WATER, RAIDS_VIAL_EMPTY).
export const WATERING_CAN_EMPTY_ITEM_ID = 5331;
/** Watering can(1) to Watering can(8): the can with `n` doses is at index `n - 1`. */
export const WATERING_CAN_DOSE_ITEM_IDS = [5333, 5334, 5335, 5336, 5337, 5338, 5339, 5340] as const;
export const GRICOLLERS_CAN_ITEM_ID = 13353;
export const VIAL_OF_WATER_ITEM_ID = 227;
export const WATER_FILLED_GOURD_VIAL_ITEM_ID = 20801;
export const EMPTY_GOURD_VIAL_ITEM_ID = 20800;
