import { beforeAll, describe, expect, it } from 'vitest';
import { hasAttackReach } from '../../core/combat/distance';
import { ZULRAH_SPOTS } from '../../encounters/zulrah/rotation';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { ZULRAH_SIZE } from '../../npcs/zulrah/constants';
import { loadCacheLoaders, skipWithoutRealCache } from '../../test/helpers/real-cache';
import { loadItemStats } from '../../types/equipmentStats';
import type { Coordinate } from '../../types/simulation';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { describeWeaponVerificationGaps } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { RUNE } from '../spellRunes';

const NOXIOUS_HALBERD = 29796;
const RING_OF_SUFFERING_RI = 20657;
const ANGLERFISH = 13441;
const KARAMBWAN = 3144;
const PRAYER_POTION = 2434;
const EXTENDED_ANTI_VENOM = 29824;
const TOXIC_BLOWPIPE = 12926;
const BOOK_OF_THE_DEAD = 25818;
const RUNE_POUCH = 12791;
const DIVINE_RUNE_POUCH = 27281;

/** Zig-zag click order for a two-row switch: down column 1, across to row 1 of column 2, down again. */
const ZIG_ZAG = [0, 4, 1, 5, 2, 6, 3, 7] as const;

/** Island tiles from the cache geometry (`rotation.ts`): base y 60-63, arms x 22-24 and 32-34 up to y 70. */
function islandTiles(): Coordinate[] {
  const tiles: Coordinate[] = [];
  for (let x = 22; x <= 34; x++) for (let y = 60; y <= 63; y++) tiles.push([x, y]);
  for (const [minX, maxX] of [
    [22, 24],
    [32, 34],
  ])
    for (let x = minX; x <= maxX; x++) for (let y = 64; y <= 70; y++) tiles.push([x, y]);
  return tiles;
}

describe('Zulrah loadouts', () => {
  const presets = EQUIPMENT_PRESETS.zulrah;

  const REAL_KEYS = ['max_noxious', 'max_hybrid', 'void_hybrid', 'magic_only', 'ranged_bowfa', 'ranged_tbow'] as const;

  it('offers the wiki loadouts, the noxious halberd set first so it is the default, then the fallback', () => {
    expect(Object.keys(presets)).toEqual([...REAL_KEYS, 'naked']);
    expect(getDefaultLoadout('zulrah').equipment.weapon).toBe(NOXIOUS_HALBERD);
  });

  it.each(REAL_KEYS)('%s has cataloged gear, inventory and supplies, a verified weapon, and fits 28 slots', (key) => {
    const preset = presets[key];
    expect(preset.inventory).toHaveLength(28);
    const weapon = preset.equipment.weapon;
    if (weapon === undefined) throw new Error('No weapon');
    expect(describeWeaponVerificationGaps(weapon).filter((gap) => /unarmed|Not checked/.test(gap))).toEqual([]);
    for (const [slot, id] of Object.entries(preset.equipment)) {
      expect(findEquipmentCatalogItem(id as number), `equipment ${slot} (${id})`).toBeDefined();
    }
    for (const item of preset.inventory) {
      if (item) expect(findInventoryItem(item.id) ?? findEquipmentCatalogItem(item.id), `${item.id}`).toBeDefined();
    }
    for (const supply of [
      preset.supplies?.equippedAmmo,
      preset.supplies?.quiverAmmo,
      preset.supplies?.blowpipe,
      ...(preset.supplies?.runePouch?.slots ?? []),
    ]) {
      if (supply) expect(findInventoryItem(supply.id) ?? findEquipmentCatalogItem(supply.id)).toBeDefined();
    }
    for (const [stat, required] of Object.entries(preset.requirements ?? {})) {
      expect(required, `requires ${required} ${stat}`).toBeLessThanOrEqual(99);
    }
  });

  it('wears the ring of suffering in the melee set, with the Bellator ring carried', () => {
    expect(presets.max_noxious.equipment.ring).toBe(RING_OF_SUFFERING_RI);
    expect(presets.max_noxious.inventory.some((slot) => slot?.id === 28316)).toBe(true);
  });

  describe('inventory layout', () => {
    const ids = (key: (typeof REAL_KEYS)[number]) => presets[key].inventory.map((item) => item?.id ?? null);
    const slotsOf = (key: (typeof REAL_KEYS)[number], id: number | null) =>
      ids(key).flatMap((item, slot) => (item === id ? [slot] : []));

    it.each(REAL_KEYS)('%s puts the prayer potions in columns 3-4 and each karambwan under an Anglerfish', (key) => {
      expect(slotsOf(key, PRAYER_POTION).every((slot) => slot % 4 >= 2)).toBe(true);
      for (const slot of slotsOf(key, KARAMBWAN).filter((slot) => slot >= 4)) {
        expect(ids(key)[slot - 4], `karambwan at ${slot}`).toBe(ANGLERFISH);
      }
    });

    it('melee leads with the halberd special and the Bellator ring swap, then the boosts', () => {
      expect(ids('max_noxious').slice(0, 4)).toEqual([3204, 28316, 23685, EXTENDED_ANTI_VENOM]);
      expect(slotsOf('max_noxious', PRAYER_POTION)).toEqual([7, 10, 11]);
      // The worn halberd is two-handed, so nothing drops and no slot is free: the two teleports the
      // catalog lacks are each one more Anglerfish, beside the utilities.
      expect(slotsOf('max_noxious', null)).toEqual([]);
      expect(ids('max_noxious').slice(24)).toEqual([ANGLERFISH, ANGLERFISH, BOOK_OF_THE_DEAD, DIVINE_RUNE_POUCH]);
    });

    it('max hybrid leads with the Twisted bow, keeps the ward slot directly under it, and zig-zags on', () => {
      expect(presets.max_hybrid.equipment.shield).toBe(27251); // Elidinis' ward (f)
      expect(ids('max_hybrid')[0]).toBe(20997); // Twisted bow
      // The two-handed bow drops the ward into the one free slot, directly under it.
      expect(slotsOf('max_hybrid', null)).toEqual([4]);
      expect(ZIG_ZAG.slice(2).map((slot) => ids('max_hybrid')[slot])).toEqual([
        27238, // Masori body (f)
        27241, // Masori chaps (f)
        33639, // Necklace of rupture
        28951, // Dizana's quiver
        27235, // Masori mask (f)
        26235, // Zaryte vambraces
      ]);
      expect(ids('max_hybrid').slice(8, 12)).toEqual([23733, EXTENDED_ANTI_VENOM, PRAYER_POTION, TOXIC_BLOWPIPE]);
      expect(ids('max_hybrid').slice(25)).toEqual([27641, BOOK_OF_THE_DEAD, DIVINE_RUNE_POUCH]);
    });

    it('void hybrid leads with the blowpipe, keeps the ward slot directly under it, and zig-zags on', () => {
      expect(presets.void_hybrid.equipment.shield).toBe(11924); // Malediction ward
      expect(ids('void_hybrid')[0]).toBe(TOXIC_BLOWPIPE);
      expect(slotsOf('void_hybrid', null)).toEqual([4]);
      expect(ZIG_ZAG.slice(2, 5).map((slot) => ids('void_hybrid')[slot])).toEqual([
        11664, // Void ranger helm
        19547, // Necklace of anguish
        22109, // Ava's assembler
      ]);
      expect([3, 6, 7].map((slot) => ids('void_hybrid')[slot])).toEqual([23733, 27629, EXTENDED_ANTI_VENOM]);
      expect(slotsOf('void_hybrid', PRAYER_POTION)).toEqual([11, 14, 15]);
      expect(ids('void_hybrid').slice(26)).toEqual([2552, RUNE_POUCH]);
    });

    it('magic only leads with the anti-venom and fills the teleport slot with an Anglerfish', () => {
      expect(ids('magic_only').slice(0, 4)).toEqual([EXTENDED_ANTI_VENOM, KARAMBWAN, PRAYER_POTION, PRAYER_POTION]);
      expect(slotsOf('magic_only', null)).toEqual([]);
      expect(ids('magic_only').slice(24)).toEqual([ANGLERFISH, 2552, 27641, RUNE_POUCH]);
    });

    it.each([
      'ranged_bowfa',
      'ranged_tbow',
    ] as const)('%s keeps the blowpipe off-weapon in column 4 of row 1', (key) => {
      expect(ids(key).slice(0, 4)).toEqual([23733, EXTENDED_ANTI_VENOM, PRAYER_POTION, TOXIC_BLOWPIPE]);
      expect(slotsOf(key, PRAYER_POTION)).toEqual([2, 6, 7]);
      // The worn bow is two-handed, so no slot is free: the teleport's slot is one more Anglerfish.
      expect(slotsOf(key, null)).toEqual([]);
      expect(ids(key).slice(23)).toEqual([ANGLERFISH, 2552, RUNE.death, BOOK_OF_THE_DEAD, DIVINE_RUNE_POUCH]);
    });
  });

  describe.skipIf(skipWithoutRealCache('pinned'))('against the pinned cache', () => {
    let range = 0;
    beforeAll(async () => {
      range = loadItemStats(NOXIOUS_HALBERD, (await loadCacheLoaders('pinned')).objTypeLoader).attackRange;
    }, 120_000);

    it('reaches Zulrah at every spot from the island with the halberd', () => {
      expect(range).toBe(2);
      // Line of sight ignores floor-blocked water, so reach over it is pure distance.
      for (const [spot, position] of Object.entries(ZULRAH_SPOTS)) {
        const reachable = islandTiles().some(([x, y]) =>
          hasAttackReach(x, y, position[0], position[1], ZULRAH_SIZE, range),
        );
        expect(reachable, spot).toBe(true);
      }
    });
  });
});
