import { describe, expect, it } from 'vitest';
import { buildOlmArenaConfig, GREAT_OLM_KIND } from '../../encounters/greatOlm/constants';
import { tileMarkerKey } from '../../types/tileMarkers';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { isVerifiedEquipmentPiece } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { getPresetsForEncounter } from '../tilePackPresets';

const OLM_KEYS = ['max_sang_tbow', 'max_shadow_tbow', 'bowfa_ayak', 'minimum_trident'] as const;
type OlmKey = (typeof OLM_KEYS)[number];

const preset = (key: OlmKey) => EQUIPMENT_PRESETS[GREAT_OLM_KIND][key];

function itemName(id: number): string | undefined {
  return findInventoryItem(id)?.name ?? findEquipmentCatalogItem(id)?.name;
}

function inventoryNames(key: OlmKey, slots: readonly number[]): (string | undefined)[] {
  return slots.map((slot) => {
    const item = preset(key).inventory[slot];
    return item ? itemName(item.id) : undefined;
  });
}

/** Zig-zag click order for a two-row switch: down column 1, across to row 1 of column 2, down again. */
const ZIG_ZAG = [0, 4, 1, 5, 2, 6, 3, 7] as const;
const ROWS_3_4 = ZIG_ZAG.map((slot) => slot + 8);

const SARADOMIN_BREW = 6685;
const SUPER_RESTORE = 3024;
const XERICS_AID = 20984;
const REVITALISATION = 20960;
const PRAYER_ENHANCE = 20972;
const SANFEW = 10925;
const OVERLOAD = 20996;
const STAMINA = 12625;
const BOOST_POTIONS = [OVERLOAD, STAMINA, PRAYER_ENHANCE];
const ELDER_MAUL = 21003;
const SCYTHE = 22325; // Scythe of Vitur (charged)
const MASORI_MASK = 27235; // Masori mask (f)
const BANDOS_GODSWORD = 11804;
/**
 * The melee switch: the main melee weapon over its defender (if any), in the next free column of rows
 * 3-4 after the ranged switch: column 4, or column 3 after a three-piece ranged switch.
 */
const MELEE_SWITCH = [11, 15] as const;
const MELEE_SWITCH_AFTER_SHORT_RANGED = [10, 14] as const;

describe('Great Olm loadout presets', () => {
  it('offers the four sets, Max (Sanguinesti) first, then the fallback', () => {
    expect(Object.keys(EQUIPMENT_PRESETS[GREAT_OLM_KIND])).toEqual([...OLM_KEYS, 'naked']);
    expect(EQUIPMENT_PRESETS[GREAT_OLM_KIND].naked.isFallback).toBe(true);
    expect(OLM_KEYS.map((key) => preset(key).name)).toEqual([
      'Max (Sanguinesti)',
      'Max (Shadow)',
      'Bowfa (Eye of Ayak)',
      'Minimum (Trident)',
    ]);
  });

  it.each(OLM_KEYS)('%s has cataloged gear and supplies, fits in 28 slots, and is usable at 99', (key) => {
    const { equipment, inventory, supplies, requirements } = preset(key);
    expect(inventory).toHaveLength(28);
    expect(equipment.weapon).toBeDefined();
    for (const [slot, id] of Object.entries(equipment)) {
      const item = findEquipmentCatalogItem(id as number);
      expect(item, `${key} equipment ${slot} (${id})`).toBeDefined();
      if (item) expect(isVerifiedEquipmentPiece(item), `${key} worn ${item.name}`).toBe(true);
    }
    for (const entry of inventory) {
      if (!entry) continue;
      expect(itemName(entry.id), `${key} inventory item ${entry.id}`).toBeDefined();
      // An unverified weapon attacks as if unarmed, so every carried weapon must pass verification.
      const gear = findEquipmentCatalogItem(entry.id);
      if (gear) expect(isVerifiedEquipmentPiece(gear), `${key} carried ${gear.name}`).toBe(true);
    }
    for (const supply of [
      supplies?.equippedAmmo,
      supplies?.quiverAmmo,
      supplies?.blowpipe,
      ...(supplies?.runePouch?.slots ?? []),
    ]) {
      if (supply) expect(itemName(supply.id), `${key} supply ${supply.id}`).toBeDefined();
    }
    for (const [stat, required] of Object.entries(requirements ?? {})) {
      expect(required, `${key} requires ${required} ${stat}`).toBeLessThanOrEqual(99);
    }
  });

  // Every set opens in melee armor holding its Defence-reducing special weapon; the mage hand, the
  // melee hand and the head each need a switch, and the room's damage, prayer drain, acid and
  // running need supplies.
  it.each([
    ['max_sang_tbow', ELDER_MAUL, 26384, 22323, 22978, 20997],
    ['max_shadow_tbow', ELDER_MAUL, 26384, 27275, SCYTHE, 20997],
    ['bowfa_ayak', BANDOS_GODSWORD, 11832, 31113, 22978, 25865],
    ['minimum_trident', BANDOS_GODSWORD, 10551, 12899, 12006, 9185],
  ] as const)('%s wears melee with its special weapon and carries an answer to each part of the fight', (key, special, meleeBody, magic, melee, ranged) => {
    const { equipment, inventory } = preset(key);
    const carried = inventory.map((item) => item?.id);
    expect(equipment.weapon).toBe(special);
    expect(findEquipmentCatalogItem(special)?.isTwoHanded).toBe(true);
    expect(equipment.shield).toBeUndefined();
    expect(equipment.body).toBe(meleeBody);
    expect(carried).not.toContain(special);
    expect(carried).toContain(magic);
    expect(carried).toContain(melee);
    expect(carried).toContain(ranged);
    for (const supply of [...BOOST_POTIONS, XERICS_AID, REVITALISATION]) expect(carried).toContain(supply);
    expect(carried.filter((id) => id === STAMINA)).toHaveLength(1);
  });

  // The column's Sanfew serum is a Revitalisation (+), and the Max sets' Masori mask a Xeric's aid (+).
  it.each([
    ['max_sang_tbow', 5, 2],
    ['max_shadow_tbow', 7, 2],
    ['bowfa_ayak', 7, 3],
    ['minimum_trident', 8, 6],
  ] as const)('%s carries %i brews and %i restores, and no Sanfew serum', (key, brews, restores) => {
    const carried = preset(key).inventory.map((item) => item?.id);
    expect(carried.filter((id) => id === XERICS_AID)).toHaveLength(brews);
    expect(carried.filter((id) => id === REVITALISATION)).toHaveLength(restores);
    expect(carried).not.toContain(SANFEW);
    expect(carried).not.toContain(MASORI_MASK);
  });

  // By Olm the raid's own potions have taken the outside brews' and restores' place.
  it.each(OLM_KEYS)('%s carries the Chambers of Xeric potions as cataloged potions', (key) => {
    const carried = preset(key).inventory.map((item) => item?.id);
    expect(carried).not.toContain(SARADOMIN_BREW);
    expect(carried).not.toContain(SUPER_RESTORE);
    expect(carried.filter((id) => id === PRAYER_ENHANCE)).toHaveLength(1);
    expect(findInventoryItem(XERICS_AID)).toMatchObject({ name: "Xeric's aid (+)(4)", category: 'potions' });
    expect(findInventoryItem(REVITALISATION)).toMatchObject({ name: 'Revitalisation (+)(4)', category: 'potions' });
    expect(findInventoryItem(PRAYER_ENHANCE)).toMatchObject({ name: 'Prayer enhance (+)(4)', category: 'potions' });
  });

  it('lays out both Max sets as a magic switch, a ranged switch and a melee switch', () => {
    const ancestral = [
      'Confliction gauntlets',
      'Occult necklace',
      'Ancestral robe top',
      'Ancestral robe bottom',
      'Imbued Saradomin cape',
      'Ancestral hat',
    ];
    expect(inventoryNames('max_sang_tbow', ZIG_ZAG)).toEqual(['Sanguinesti staff', ...ancestral, "Elidinis' ward (f)"]);
    expect(inventoryNames('max_shadow_tbow', ZIG_ZAG.slice(0, 7))).toEqual(["Tumeken's shadow", ...ancestral]);
    for (const key of ['max_sang_tbow', 'max_shadow_tbow'] as const) {
      expect(inventoryNames(key, ROWS_3_4.slice(0, 6))).toEqual([
        'Twisted bow',
        'Necklace of rupture',
        'Masori body (f)',
        'Masori chaps (f)',
        "Blessed Dizana's quiver",
        'Zaryte vambraces',
      ]);
      expect(preset(key).supplies?.equippedAmmo).toEqual({ id: 33595 });
      expect(preset(key).supplies?.quiverAmmo).toBeNull();
    }
    expect(inventoryNames('max_sang_tbow', MELEE_SWITCH)).toEqual(['Dragon hunter lance', 'Avernic defender']);
    // The two-handed scythe has no defender; a boost takes the slot below it.
    expect(inventoryNames('max_shadow_tbow', MELEE_SWITCH)).toEqual(['Scythe of Vitur', 'Stamina potion(4)']);
    expect(findEquipmentCatalogItem(SCYTHE)?.isTwoHanded).toBe(true);
  });

  it('lays out Bowfa (Eye of Ayak) as the Ayak switch, the bow switch and the lance over its defender', () => {
    expect(inventoryNames('bowfa_ayak', ZIG_ZAG.slice(0, 7))).toEqual([
      'Eye of Ayak',
      'Tormented bracelet',
      'Occult necklace',
      "Ahrim's robetop",
      "Ahrim's robeskirt",
      'Imbued Saradomin cape',
      "Elidinis' ward",
    ]);
    expect(inventoryNames('bowfa_ayak', ROWS_3_4.slice(0, 5))).toEqual([
      'Bow of Faerdhinen',
      'Crystal body',
      'Necklace of anguish',
      'Crystal helm',
      "Ava's assembler",
    ]);
    expect(inventoryNames('bowfa_ayak', MELEE_SWITCH)).toEqual(['Dragon hunter lance', 'Dragon defender']);
    expect(preset('bowfa_ayak').equipment.legs).toBe(23979); // Crystal legs serve melee and ranged
    expect(preset('bowfa_ayak').supplies?.equippedAmmo).toEqual({ id: 22947 });
  });

  it('lays out Minimum (Trident) as the trident switch, the crossbow switch and the tentacle over its defender', () => {
    expect(inventoryNames('minimum_trident', ZIG_ZAG.slice(0, 5))).toEqual([
      'Trident of the Swamp',
      'Occult necklace',
      'Imbued Saradomin cape',
      'Mystic robe top',
      'Mystic robe bottom',
    ]);
    expect(inventoryNames('minimum_trident', ROWS_3_4.slice(0, 3))).toEqual([
      'Rune crossbow',
      "Black d'hide body",
      "Ava's accumulator",
    ]);
    expect(inventoryNames('minimum_trident', MELEE_SWITCH_AFTER_SHORT_RANGED)).toEqual([
      'Abyssal tentacle',
      'Dragon defender',
    ]);
    expect(preset('minimum_trident').supplies?.equippedAmmo).toEqual({ id: 9242 });
  });

  // Switch clusters at the top: every carried piece of gear sits in rows 1-4, so supplies fill the rest.
  it.each(OLM_KEYS)('%s keeps every switch in rows 1-4', (key) => {
    const gearSlots = preset(key).inventory.flatMap((item, slot) =>
      item && findEquipmentCatalogItem(item.id) && item.id !== 27281 && item.id !== 12791 && item.id !== 25818
        ? [slot]
        : [],
    );
    expect(Math.max(...gearSlots)).toBeLessThan(16);
  });

  // No off-hand is worn at load (the special weapon is two-handed), and an off-hand's own slot
  // empties when it is worn, so a two-handed weapon always drops it into the one free slot.
  it.each(OLM_KEYS)('%s leaves no slot free', (key) => {
    expect(preset(key).inventory.every((item) => item !== null)).toBe(true);
  });

  it.each(OLM_KEYS)('%s keeps utilities bottom-right, brews on the left and restores on the right', (key) => {
    const { inventory } = preset(key);
    const ids = inventory.map((item) => item?.id);
    expect(ids[27]).toBe(key === 'minimum_trident' ? 12791 : 27281);
    if (key.startsWith('max_')) expect(ids[26]).toBe(25818); // Book of the dead

    const indexesOf = (id: number) => ids.flatMap((item, index) => (item === id ? [index] : []));
    const brews = indexesOf(XERICS_AID);
    const restores = indexesOf(REVITALISATION);
    for (const index of restores) expect(index % 4, `${key} restore at ${index}`).toBeGreaterThanOrEqual(2);
    // Boost potions come first, so the Prayer enhance sits with the overload and stamina potion.
    const lastBoost = Math.max(...BOOST_POTIONS.flatMap(indexesOf));
    expect(lastBoost, `${key} boost potions before brews and restores`).toBeLessThan(Math.min(...brews, ...restores));
    // Brews fill every columns 1-2 slot the switches leave after the boosts, so one sits in columns
    // 3-4 only when those are full, and then beside a row of brews.
    for (const index of ids.keys()) {
      const id = ids[index];
      if (index <= lastBoost || index % 4 >= 2 || id === undefined || findEquipmentCatalogItem(id)) continue;
      expect(id, `${key} brew column slot ${index}`).toBe(XERICS_AID);
    }
    for (const index of brews.filter((slot) => slot % 4 >= 2)) {
      const rowStart = index - (index % 4);
      expect([ids[rowStart], ids[rowStart + 1]], `${key} overflow brew at ${index}`).toEqual([XERICS_AID, XERICS_AID]);
    }
  });
});

describe('Great Olm tile packs', () => {
  const packs = getPresetsForEncounter(GREAT_OLM_KIND);

  it('lists the RuneLite Tile Packs Olm packs, then the authored packs, with one default', () => {
    expect(packs.map((pack) => pack.id)).toEqual([
      'great_olm_runelite_standard',
      'great_olm_runelite_4_1_melee',
      'great_olm_runelite_3_tick_mage',
      'great_olm_runelite_3_tick_mage_old',
      'great_olm_runelite_5_tick_mage',
      'great_olm_runelite_5_1_head',
      'great_olm_standard_east',
      'great_olm_standard_west',
      'great_olm_shadow',
    ]);
    expect(packs.filter((pack) => pack.defaultActive).map((pack) => pack.id)).toEqual(['great_olm_runelite_standard']);
    for (const pack of packs) expect(pack.link, `${pack.id} link`).toMatch(/^https:\/\//);
  });

  it('keeps the RuneLite Standard pack in its Java colors: white tiles and black thumb tiles', () => {
    const standard = packs.find((pack) => pack.id === 'great_olm_runelite_standard');
    expect(standard?.markers).toHaveLength(10);
    expect(standard?.markers.every((marker) => marker.opacity === 1 && marker.label === undefined)).toBe(true);
    expect(standard?.markers.filter((marker) => marker.color === '#000000').map(({ x, y }) => [x, y])).toEqual([
      [37, 41],
      [28, 47],
    ]);
  });

  it('puts every marker on the floor, the alcove tiles only with Olm on the opposite wall', () => {
    const baseArena = buildOlmArenaConfig(null);
    expect(baseArena.walkableTiles?.size).toBe(297); // 183 combat floor + 114 anteroom tiles
    expect(baseArena.walkableTiles?.has('37,52')).toBe(false); // NE crystal rock
    expect(baseArena.walkableTiles?.has('32,33')).toBe(false); // Mystical barrier blocks direct walking
    expect(baseArena.walkableTiles?.has('32,32')).toBe(true); // Anteroom barrier approach
    expect(baseArena.walkableTiles?.has('32,31')).toBe(true); // P1 start tile outside barrier
    expect(baseArena.walkableTiles?.has('32,34')).toBe(true); // Mystical barrier entrance inside chamber

    const east = buildOlmArenaConfig('east').walkableTiles;
    const west = buildOlmArenaConfig('west').walkableTiles;
    const oneSided: string[] = [];
    for (const pack of packs) {
      // The authored Standard packs are for one wall each; the others cover both.
      const sides = pack.id.endsWith('_east') ? [east] : pack.id.endsWith('_west') ? [west] : [east, west];
      for (const { x, y } of pack.markers) {
        const key = tileMarkerKey(x, y);
        const walkableOn = sides.filter((side) => side?.has(key)).length;
        expect(walkableOn, `${pack.id} marker (${key}) is not walkable`).toBeGreaterThan(0);
        if (walkableOn < sides.length) oneSided.push(`${pack.id} ${key}`);
      }
    }
    expect(oneSided).toEqual([
      'great_olm_runelite_5_tick_mage 27,40',
      'great_olm_runelite_5_tick_mage 38,48',
      'great_olm_shadow 27,40',
      'great_olm_shadow 38,48',
    ]);
  });

  it('names the Shadow cycle on the first numbered tile and keeps the step orders in the alcoves', () => {
    const shadow = packs.find((pack) => pack.id === 'great_olm_shadow');
    expect(shadow?.description).toBe(
      '12:0 with Olm west, 8:1 with Olm east. The grey alcove labels show the order of the steps, not where to stand.',
    );
    const markers = shadow?.markers ?? [];
    expect(new Set(markers.map(({ x, y }) => tileMarkerKey(x, y))).size).toBe(markers.length);
    expect(markers.map(({ x, y, label }) => [x, y, label])).toEqual([
      [37, 50, '8:1 Far'],
      [37, 45, '8:1 Mid'],
      [27, 40, 'LR-2-PULL-3-1'],
      [30, 39, '8:1 1'],
      [31, 38, '8:1 LR'],
      [28, 38, '12:0 Far'],
      [28, 43, '12:0 Mid'],
      [38, 48, '1-LR-TANK'],
      [33, 50, '12:0 Turn'],
      [35, 49, '12:0 1'],
      [35, 47, '2'],
      [35, 45, '3'],
    ]);
  });
});
