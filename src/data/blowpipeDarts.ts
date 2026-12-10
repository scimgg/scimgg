import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import type { Inventory } from '../types/inventory';
import { getEquipmentCombatBaseId } from './equipmentCombatFamilies';

/**
 * Darts a toxic or blazing blowpipe can be loaded with, weakest first. The blowpipe adds the loaded
 * dart's ranged strength; atlatl darts are not loadable.
 * Source: OSRS Wiki, "Toxic blowpipe" (Ammunition) and "Blazing blowpipe".
 */
export const BLOWPIPE_DART_IDS: readonly number[] = [
  806, // Bronze dart
  807, // Iron dart
  808, // Steel dart
  3093, // Black dart
  809, // Mithril dart
  810, // Adamant dart
  811, // Rune dart
  25849, // Amethyst dart
  11230, // Dragon dart
];

/** Loaded when a loadout names no dart, matching the simulator's behavior before darts were selectable. */
export const DEFAULT_BLOWPIPE_DART_ID = 11230;

const BLOWPIPE_DART_ID_SET: ReadonlySet<number> = new Set(BLOWPIPE_DART_IDS);

export function isBlowpipeDart(itemId: number | undefined): boolean {
  return itemId !== undefined && BLOWPIPE_DART_ID_SET.has(itemId);
}

/** The dart a blowpipe fires: the loadout's dart when loadable, otherwise dragon darts. */
export function resolveBlowpipeDartId(itemId: number | undefined): number {
  return isBlowpipeDart(itemId) ? (itemId as number) : DEFAULT_BLOWPIPE_DART_ID;
}

/** The toxic blowpipe; its combat family (`equipmentCombatFamilies`) covers the blazing one. */
const TOXIC_BLOWPIPE_ID = 12926;

export function isBlowpipe(itemId: number | undefined): boolean {
  return itemId !== undefined && getEquipmentCombatBaseId(itemId) === TOXIC_BLOWPIPE_ID;
}

/** Whether a kit carries a blowpipe, worn or in the inventory: then it must name a loadable dart. */
export function carriesBlowpipe(equipment: PlayerEquipment, inventory: Inventory | undefined): boolean {
  return isBlowpipe(equipment.weapon) || (inventory?.some((slot) => isBlowpipe(slot?.id)) ?? false);
}
