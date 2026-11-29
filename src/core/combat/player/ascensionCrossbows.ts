import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';

/**
 * The ascension crossbows fire the right and the left crossbow in turn: "It'll remember what side you
 * fired with last and always alternate, even after swapping npcs!" (Mod Hend, cited in
 * /w/Ascension_crossbows § Trivia, rev 15411492). Observed in game (community encounter recordings):
 * the local player's first shot is the right one in all 8 recordings that show it. The side is kept on
 * the player, so a target or weapon switch does not reset it.
 */
export const ASCENSION_CROSSBOWS_ID = 34681;

export type AscensionCrossbowSide = 'right' | 'left';

export function isAscensionCrossbows(weaponId: number | undefined): boolean {
  return weaponId !== undefined && getEquipmentCombatBaseId(weaponId) === ASCENSION_CROSSBOWS_ID;
}

/** The side the next shot fires from, given the last one fired (none yet: the right). */
export function nextAscensionCrossbowSide(lastSide: AscensionCrossbowSide | undefined): AscensionCrossbowSide {
  return lastSide === 'right' ? 'left' : 'right';
}
