import { describe, expect, it } from 'vitest';
import { canCastSpell } from '../../core/combat/runeAvailability';
import { getDefaultLoadout } from '../../hooks/encounterLoadoutStorage';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { describeWeaponVerificationGaps } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { EQUIPMENT_PRESETS } from '../playerPresets';

// The Doom of Mokhaiotl sets carry the Inventory setups tabs of
// https://oldschool.runescape.wiki/w/Doom_of_Mokhaiotl/Strategies?oldid=15434940, laid out as
// docs/design/loadout-presets.md asks (see playerPresets.ts). Slots are numbered 1 to 28 left to right,
// top to bottom.
const presets = EQUIPMENT_PRESETS.doom!;
const REAL_KEYS = ['max_tbow', 'budget_scorching_bow'] as const;
/** The click order of a switch: down a column, then across. */
const ZIG_ZAG = [1, 5, 2, 6, 3, 7] as const;

const ITEM = {
  emberlight: 29589,
  purgingStaff: 29594,
  scorchingBow: 29591,
  twistedBow: 20997,
  zarytecrossbow: 26374,
  scythe: 22325,
  noxiousHalberd: 29796,
  crystalHalberd: 23987,
  toxicBlowpipe: 12926,
  bookOfTheDead: 25818,
  divineRanging: 23733,
  ranging: 2444,
  anglerfish: 13441,
  brew: 6685,
  restore: 3024,
  antiVenom: 29824,
  pendantOfAtes: 29893,
  runePouch: 27281,
} as const;
/** The page's own pictures, which the simulator does not support and are replaced in place. */
const UNSUPPORTED = { darklight: 6746, slayersStaffE: 21255, holyWater: 732, rosewoodBlowpipe: 31583 } as const;

/** The page's slot `n` (1 to 28). */
const slot = (key: (typeof REAL_KEYS)[number], n: number) => presets[key]!.inventory[n - 1]?.id ?? null;

describe('Doom of Mokhaiotl sets', () => {
  it("offers the Wiki's Max Ranged tab first, as the page does, so it is the default; then Budget and the fallback", () => {
    expect(Object.keys(presets)).toEqual([...REAL_KEYS, 'naked']);
    expect(presets.max_tbow!.name).toBe('Max (Twisted bow)');
    expect(presets.budget_scorching_bow!.name).toBe('Budget (Scorching bow)');
    expect(presets.naked!.isFallback).toBe(true);
    expect(getDefaultLoadout('doom').equipment).toEqual(presets.max_tbow!.equipment);
    expect(getDefaultLoadout('doom').inventory).toEqual(presets.max_tbow!.inventory);
  });

  it.each(REAL_KEYS)('%s has cataloged items and weapons that attack, fills 28 slots and is usable at 99', (key) => {
    const preset = presets[key]!;
    expect(preset.inventory).toHaveLength(28);
    // The worn bow is two-handed and no switch brings an off-hand: nothing drops, so no slot is kept free.
    expect(preset.equipment.shield).toBeUndefined();
    expect(preset.inventory.every((item) => item !== null)).toBe(true);
    for (const [part, id] of Object.entries(preset.equipment)) {
      expect(findEquipmentCatalogItem(id as number), `equipment ${part} (${id})`).toBeDefined();
    }
    for (const item of preset.inventory) {
      if (item) expect(findInventoryItem(item.id) ?? findEquipmentCatalogItem(item.id), `${item.id}`).toBeDefined();
    }
    for (const ammo of [preset.supplies?.equippedAmmo, preset.supplies?.quiverAmmo, preset.supplies?.blowpipe]) {
      if (ammo) expect(findEquipmentCatalogItem(ammo.id), `ammo ${ammo.id}`).toBeDefined();
    }
    const weapons = [preset.equipment.weapon, ...preset.inventory.map((item) => item?.id)].filter(
      (id): id is number => id !== undefined && findEquipmentCatalogItem(id)?.slot === 'weapon',
    );
    for (const weapon of weapons) {
      expect(describeWeaponVerificationGaps(weapon).join(), `weapon ${weapon}`).not.toMatch(
        /Attacks as if unarmed|Cannot attack/,
      );
    }
    for (const id of Object.values(UNSUPPORTED)) expect(weapons.includes(id), `unsupported ${id}`).toBe(false);
    for (const [stat, required] of Object.entries(preset.requirements ?? {})) {
      expect(required, `requires ${required} ${stat}`).toBeLessThanOrEqual(99);
    }
  });

  it.each(REAL_KEYS)("%s carries the tab's supplies in their columns, the demonbane answers and the pouch", (key) => {
    const preset = presets[key]!;
    const slotsOf = (id: number) => Array.from({ length: 28 }, (_, i) => i + 1).filter((n) => slot(key, n) === id);
    const column = (n: number) => ((n - 1) % 4) + 1;
    // The tab's seven brews in columns 1-2 and five restores in columns 3-4, never alternating.
    expect(slotsOf(ITEM.brew)).toHaveLength(7);
    expect(slotsOf(ITEM.restore)).toHaveLength(5);
    expect(slotsOf(ITEM.brew).every((n) => column(n) <= 2)).toBe(true);
    expect(slotsOf(ITEM.restore).every((n) => column(n) >= 3)).toBe(true);
    // The tab's boosts: one divine ranging potion, two ranging potions and the anti-venom, before the supplies.
    const boosts = [...slotsOf(ITEM.divineRanging), ...slotsOf(ITEM.ranging), ...slotsOf(ITEM.antiVenom)];
    expect(boosts).toHaveLength(4);
    expect(Math.max(...boosts)).toBeLessThan(Math.min(...slotsOf(ITEM.brew), ...slotsOf(ITEM.restore)));
    // Utilities bottom-right: the pouch, then the Book of the Dead.
    expect([slot(key, 28), slot(key, 27)]).toEqual([ITEM.runePouch, ITEM.bookOfTheDead]);
    // The page's Darklight and Slayer's staff (e), as Emberlight and the Purging staff.
    expect(slotsOf(ITEM.emberlight)).toHaveLength(1);
    expect(slotsOf(ITEM.purgingStaff)).toHaveLength(1);
    expect(preset.supplies?.spellbook).toBe('arceuus');
    expect(preset.supplies?.selectedSpell).toBe('Superior Demonbane');
    const context = {
      equipment: { ...preset.equipment, weapon: ITEM.purgingStaff },
      inventory: preset.inventory,
      runePouch: preset.supplies?.runePouch ?? null,
      magicLevel: 99,
    };
    expect(canCastSpell('Superior Demonbane', context)).toBe(true);
    expect(canCastSpell('Death Charge', context)).toBe(true);
  });

  it('Max (Twisted bow): the Twisted bow worn for delve 8, each switch one weapon in zig-zag order', () => {
    const preset = presets.max_tbow!;
    expect(preset.equipment).toMatchObject({ weapon: ITEM.twistedBow, ring: 25975, boots: 31097, hands: 26235 });
    expect(preset.supplies).toMatchObject({ equippedAmmo: { id: 33595 }, quiverAmmo: { id: 9242 } });
    // The demonbane weapons for the shield and its larvae, the melee punish, the special, the off-weapon.
    expect(ZIG_ZAG.map((n) => slot('max_tbow', n))).toEqual([
      ITEM.scorchingBow,
      ITEM.emberlight,
      ITEM.purgingStaff,
      ITEM.scythe,
      ITEM.zarytecrossbow,
      ITEM.noxiousHalberd,
    ]);
    // Boosts fill the rest of rows 1-2 and run on into row 3.
    expect([4, 8, 9, 10].map((n) => slot('max_tbow', n))).toEqual([
      ITEM.divineRanging,
      ITEM.ranging,
      ITEM.ranging,
      ITEM.antiVenom,
    ]);
    // The tab's three Anglerfish and one more for the Mokhaiotl waystone, after the restores.
    expect([20, 23, 24, 26].map((n) => slot('max_tbow', n))).toEqual(Array(4).fill(ITEM.anglerfish));
  });

  it('Budget (Scorching bow): the tab as pictured, the Toxic blowpipe standing in for the Rosewood blowpipe', () => {
    const preset = presets.budget_scorching_bow!;
    expect(preset.equipment).toMatchObject({ weapon: ITEM.scorchingBow, head: 11664, cape: 22109, amulet: 19547 });
    expect(preset.supplies).toMatchObject({ equippedAmmo: { id: 21326 }, blowpipe: { id: 25849 } });
    // The worn bow is the demonbane bow, so the switches are the other two styles' weapons, then the
    // melee punish with its special, then the off-weapon.
    expect(ZIG_ZAG.slice(0, 4).map((n) => slot('budget_scorching_bow', n))).toEqual([
      ITEM.emberlight,
      ITEM.purgingStaff,
      ITEM.crystalHalberd,
      ITEM.toxicBlowpipe,
    ]);
    expect([3, 4, 7, 8].map((n) => slot('budget_scorching_bow', n))).toEqual([
      ITEM.divineRanging,
      ITEM.ranging,
      ITEM.ranging,
      ITEM.antiVenom,
    ]);
    // The tab's four Anglerfish and one more for the Teleport to house tablet; the Pendant of Ates beside the
    // other utilities.
    expect([20, 22, 23, 24, 25].map((n) => slot('budget_scorching_bow', n))).toEqual(Array(5).fill(ITEM.anglerfish));
    expect(slot('budget_scorching_bow', 26)).toBe(ITEM.pendantOfAtes);
  });
});
