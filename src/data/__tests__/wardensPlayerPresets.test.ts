import { describe, expect, it } from 'vitest';
import { hasRune } from '../../core/combat/runeAvailability';
import { WARDENS_KIND } from '../../encounters/catalog';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { isVerifiedEquipmentPiece } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { ITEM_ACTIONS, isItemForbidden } from '../itemEffects';
import { EQUIPMENT_PRESETS } from '../playerPresets';
import { RUNE } from '../spellRunes';

const KEYS = ['max', 'mid', 'budget', 'melee', 'dehydration'] as const;
type WardensKey = (typeof KEYS)[number];
const HEALED_BY_AMBROSIA = ['max', 'mid', 'budget', 'melee'] as const;

const AMBROSIA = 27347;
const LIQUID_ADRENALINE = 27339;
const SMELLING_SALTS = 27343;
const TEARS_OF_ELIDINIS = 27327;
const BLESSED_CRYSTAL_SCARAB = 27335;
const NECTAR = 27315;
const SUN_KERIS = 27291;
const LIGHTBEARER = 25975;
const BOOK_OF_THE_DEAD = 25818;
const RUNE_POUCHES = [12791, 27281];

/** Zig-zag click order for a two-row switch: down column 1, across to row 1 of column 2, down again. */
const ZIG_ZAG = [0, 4, 1, 5, 2, 6, 3, 7] as const;

const presets = EQUIPMENT_PRESETS[WARDENS_KIND];
const idsOf = (key: WardensKey) => presets[key].inventory.map((item) => item?.id ?? null);
const slotsOf = (key: WardensKey, id: number) => idsOf(key).flatMap((carried, slot) => (carried === id ? [slot] : []));
const nameOf = (id: number | null) =>
  id === null ? null : (findInventoryItem(id)?.name ?? findEquipmentCatalogItem(id)?.name);
const namesAt = (key: WardensKey, slots: readonly number[]) => slots.map((slot) => nameOf(idsOf(key)[slot]));

describe("Tumeken's Warden loadouts", () => {
  it('offers the five sets, Max (Shadow) first so it is the default, then the fallback', () => {
    expect(Object.keys(presets)).toEqual([...KEYS, 'naked']);
    expect(presets.naked.isFallback).toBe(true);
    expect(KEYS.map((key) => presets[key].name)).toEqual([
      'Max (Shadow)',
      'Mid (Bow of Faerdhinen)',
      'Budget (Rune Crossbow)',
      "Max Melee (Osmumten's Fang)",
      'Dehydration (Sun Keris)',
    ]);
    expect(getDefaultLoadout(WARDENS_KIND).equipment).toEqual(presets.max.equipment);
  });

  it.each(KEYS)('%s has cataloged items, supported weapons, fits 28 slots and is usable at 99', (key) => {
    const { equipment, inventory, supplies, requirements } = presets[key];
    expect(inventory).toHaveLength(28);
    for (const id of [...Object.values(equipment), ...idsOf(key)]) {
      if (typeof id !== 'number') continue;
      expect(nameOf(id), `item ${id}`).toBeDefined();
      const gear = findEquipmentCatalogItem(id);
      // An unsupported weapon attacks as if unarmed.
      if (gear) expect(isVerifiedEquipmentPiece(gear), gear.name).toBe(true);
    }
    for (const ammo of [supplies?.equippedAmmo, supplies?.quiverAmmo]) {
      if (ammo) expect(findEquipmentCatalogItem(ammo.id)?.slot, `ammo ${ammo.id}`).toBe('ammo');
    }
    for (const [stat, required] of Object.entries(requirements ?? {})) {
      expect(required, stat).toBeLessThanOrEqual(99);
    }
  });

  it.each([
    ['max', 27275, undefined, 21944],
    ['mid', 25865, undefined, 22947],
    ['budget', 9185, 21000, 9242],
    ['melee', 26219, 22322, null],
    ['dehydration', 27275, undefined, null],
  ] as const)('%s wears its main weapon and the Lightbearer', (key, weapon, shield, ammo) => {
    const { equipment, supplies } = presets[key];
    expect(equipment.weapon).toBe(weapon);
    expect(equipment.shield).toBe(shield);
    expect(equipment.ring).toBe(LIGHTBEARER);
    expect(supplies?.equippedAmmo?.id ?? null).toBe(ammo);
  });

  it('gives Max arrows in the quiver for the bow, beside its crossbow bolts', () => {
    expect(presets.max.supplies?.quiverAmmo).toEqual({ id: 33595 }); // Seeking dragon arrow
  });

  it.each(KEYS)('%s carries the book and the runes for a greater thrall', (key) => {
    const { equipment, inventory, supplies } = presets[key];
    const ctx = { equipment, inventory, runePouch: supplies?.runePouch ?? null };
    expect(supplies?.spellbook).toBe('arceuus');
    for (const rune of [RUNE.fire, RUNE.blood, RUNE.cosmic]) expect(hasRune(rune, ctx)).toBe(true);
    expect(idsOf(key)[26]).toBe(BOOK_OF_THE_DEAD);
    expect(RUNE_POUCHES).toContain(idsOf(key)[27]);
  });
});

describe("Tumeken's Warden healing", () => {
  it.each([
    ['max', 5, 4, 8],
    ['mid', 4, 3, 6],
    ['budget', 6, 5, 11],
    ['melee', 5, 5, 10],
  ] as const)("%s carries the raid's ambrosias, nectars and Tears of Elidinis", (key, ambrosias, nectars, tears) => {
    expect(slotsOf(key, AMBROSIA)).toHaveLength(ambrosias);
    expect(slotsOf(key, NECTAR)).toHaveLength(nectars);
    expect(slotsOf(key, TEARS_OF_ELIDINIS)).toHaveLength(tears);
  });

  it('heals with the Sun Keris under Dehydration, on several adrenalines and prayer restores', () => {
    expect(slotsOf('dehydration', SUN_KERIS)).toEqual([0]);
    expect(slotsOf('dehydration', LIQUID_ADRENALINE)).toHaveLength(4);
    expect(slotsOf('dehydration', BLESSED_CRYSTAL_SCARAB)).toHaveLength(2);
    expect(slotsOf('dehydration', TEARS_OF_ELIDINIS)).toHaveLength(18);
  });

  it('carries nothing Dehydration blocks in its set, while it blocks the other sets’ ambrosia and nectar', () => {
    const rules = { raid: 'tombs_of_amascut', blockHealingPotions: true } as const;
    const blocked = (key: WardensKey) => [
      ...new Set(
        idsOf(key).filter((id) => {
          const action = id === null ? undefined : ITEM_ACTIONS[id];
          return action !== undefined && isItemForbidden(action, rules);
        }),
      ),
    ];
    expect(blocked('dehydration')).toEqual([]);
    for (const key of HEALED_BY_AMBROSIA) expect(new Set(blocked(key)), key).toEqual(new Set([AMBROSIA, NECTAR]));
  });
});

describe("Tumeken's Warden inventory layout", () => {
  it('leads Max with the Zaryte crossbow and its armour, then the Sun Keris, the bow in column 4', () => {
    expect(namesAt('max', ZIG_ZAG)).toEqual([
      'Zaryte crossbow',
      'Necklace of rupture',
      'Masori body (f)',
      'Masori chaps (f)',
      "Dizana's quiver",
      'Keris partisan of the sun',
      'Twisted bow',
      'Smelling salts (2)',
    ]);
  });

  it('leads Mid with the Eye of Ayak switch, then the specials with the godsword first', () => {
    expect(namesAt('mid', ZIG_ZAG)).toEqual([
      'Eye of Ayak',
      'Confliction gauntlets',
      'Occult necklace',
      'Virtus robe top',
      'Virtus robe bottom',
      'Imbued Saradomin cape',
      'Virtus mask',
      "Mage's book",
    ]);
    expect(namesAt('mid', [8, 12, 9])).toEqual(['Bandos godsword', 'Voidwaker', 'Keris partisan of the sun']);
  });

  it('leads Budget and Melee with the two-handed special over the one free slot', () => {
    expect(namesAt('budget', [0, 4])).toEqual(['Bandos godsword', null]);
    expect(namesAt('melee', [0, 4, 1, 5])).toEqual(['Elder maul', null, 'Voidwaker', 'Keris partisan of the sun']);
  });

  it.each(KEYS)('%s keeps a slot free only where an off-hand drops', (key) => {
    const free = idsOf(key).flatMap((id, slot) => (id === null ? [slot] : []));
    expect(free).toEqual(presets[key].equipment.shield === undefined ? [] : [4]);
  });

  it.each(
    HEALED_BY_AMBROSIA,
  )('%s puts the boosts before its heals in columns 1-2 and restores in columns 3-4', (key) => {
    const heals = [...slotsOf(key, AMBROSIA), ...slotsOf(key, NECTAR)];
    const restores = slotsOf(key, TEARS_OF_ELIDINIS);
    expect(slotsOf(key, SMELLING_SALTS)).toHaveLength(1);
    expect(slotsOf(key, LIQUID_ADRENALINE).length).toBeGreaterThanOrEqual(1);
    for (const slot of heals) expect(slot % 4, `heal at ${slot}`).toBeLessThan(2);
    for (const slot of restores) expect(slot % 4, `restore at ${slot}`).toBeGreaterThanOrEqual(2);
    const lastBoost = Math.max(...slotsOf(key, SMELLING_SALTS), ...slotsOf(key, LIQUID_ADRENALINE));
    expect(lastBoost).toBeLessThan(Math.min(...heals));
  });
});
