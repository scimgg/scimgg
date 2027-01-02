import { getEquipmentCombatBaseId } from '../../data/equipmentCombatFamilies';

export function getPoweredStaffBaseMaxHit(weaponId: number | undefined, magicLevel: number): number | undefined {
  switch (weaponId === undefined ? undefined : getEquipmentCombatBaseId(weaponId)) {
    case 11905:
    case 11907:
    case 22288:
      return Math.max(1, Math.floor(magicLevel / 3) - 5);
    case 12899:
    case 22292:
    // The Dawnbringer's is the Trident of the swamp's, which its attack profile halves last.
    case 22516:
      return Math.max(1, Math.floor(magicLevel / 3) - 2);
    case 22323:
      return Math.max(6, Math.floor(magicLevel / 3));
    case 27275:
    case 28547:
      return Math.max(1, Math.floor(magicLevel / 3) + 1);
    // Warped sceptre: 16 at 62 Magic, 24 at 99 (/w/Maximum_magic_hit, rev 15414371; /w/Warped_sceptre
    // § Maximum hit, rev 15400310).
    case 28585:
      return Math.floor((8 * magicLevel + 96) / 37);
    // The least 1 of the two sceptres is the wiki's DPS calculator's, compared as a black box on 1 January 2027.
    case 22555:
      return Math.max(1, Math.floor(magicLevel / 3) - 8);
    case 27665:
      return Math.max(1, Math.floor(magicLevel / 3) - 6);
    case 28796:
      return Math.floor(magicLevel / 3) + 5;
    case 23898:
      return 23;
    case 23899:
      return 31;
    case 23900:
      return 39;
    case 31113:
      return Math.max(1, Math.floor(magicLevel / 3) - 6);
    // Zorya's tome: 18 at its 85 Magic requirement (/w/Zorya's_tome § Maximum hit). The formula goes
    // negative below 30 Magic; stopping at 0 there is an assumption.
    case 34725:
      return Math.max(0, Math.floor(magicLevel / 3) - 10);
    default:
      return undefined;
  }
}
