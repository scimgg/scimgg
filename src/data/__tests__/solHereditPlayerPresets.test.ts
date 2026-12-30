import { describe, expect, it } from 'vitest';
import { findEquipmentCatalogItem } from '../equipmentCatalog';
import { passesWeaponCapabilityChecks } from '../equipmentSupport';
import { findInventoryItem } from '../inventoryItemCatalog';
import { importInventorySetup } from '../inventorySetupIO';
import { COLOSSEUM_DEFAULT_PRESETS, COLOSSEUM_PRESET_SECTIONS, EQUIPMENT_PRESETS } from '../playerPresets';
import { COMBINATION_RUNE, RUNE } from '../spellRunes';

const SOL_KEYS = ['max', 'mid', 'budget', 'ironman'] as const;
const COLOSSEUM_KEYS = [...SOL_KEYS, 'waves_max'] as const;

function inventoryName(key: (typeof SOL_KEYS)[number], slot: number): string | undefined {
  const item = EQUIPMENT_PRESETS.sol_heredit[key].inventory[slot];
  return item ? (findInventoryItem(item.id)?.name ?? findEquipmentCatalogItem(item.id)?.name) : undefined;
}

describe('Sol Heredit loadouts', () => {
  it('offers four Sol sets, one waves set, and the automatic fallback, Max (Scythe) first', () => {
    expect(Object.keys(EQUIPMENT_PRESETS.sol_heredit)).toEqual([
      'max',
      'mid',
      'budget',
      'ironman',
      'waves_max',
      'naked',
    ]);
    expect(EQUIPMENT_PRESETS.sol_heredit.naked.isFallback).toBe(true);
  });

  it('lists the Sol sets under Sol Heredit and the full-run set under Waves', () => {
    for (const key of SOL_KEYS) expect(EQUIPMENT_PRESETS.sol_heredit[key].section).toBe(COLOSSEUM_PRESET_SECTIONS.sol);
    expect(EQUIPMENT_PRESETS.sol_heredit.waves_max.section).toBe(COLOSSEUM_PRESET_SECTIONS.waves);
    expect(EQUIPMENT_PRESETS.sol_heredit.naked.section).toBeUndefined();
  });

  it("names each start's default from its own section, the Sol default being the first preset", () => {
    for (const start of ['waves', 'sol'] as const) {
      expect(EQUIPMENT_PRESETS.sol_heredit[COLOSSEUM_DEFAULT_PRESETS[start]]?.section).toBe(
        COLOSSEUM_PRESET_SECTIONS[start],
      );
    }
    expect(Object.keys(EQUIPMENT_PRESETS.sol_heredit)[0]).toBe(COLOSSEUM_DEFAULT_PRESETS.sol);
  });

  it.each(COLOSSEUM_KEYS)('%s has cataloged gear and inventory, fits in 28 slots, and is usable at 99', (key) => {
    const preset = EQUIPMENT_PRESETS.sol_heredit[key];
    expect(preset.inventory).toHaveLength(28);
    expect(preset.inventory.filter(Boolean).length).toBeLessThanOrEqual(28);
    expect(preset.equipment.weapon).toBeDefined();
    for (const [slot, id] of Object.entries(preset.equipment)) {
      expect(findEquipmentCatalogItem(id as number), `${key} equipment ${slot} (${id})`).toBeDefined();
    }
    for (const item of preset.inventory) {
      if (!item) continue;
      expect(
        findInventoryItem(item.id) ?? findEquipmentCatalogItem(item.id),
        `${key} inventory item ${item.id}`,
      ).toBeDefined();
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
      expect(required, `${key} requires ${required} ${stat}`).toBeLessThanOrEqual(99);
    }
  });

  /** Zig-zag click order for a two-row switch: down column 1, across to row 1 of column 2, down again. */
  const ZIG_ZAG = [0, 4, 1, 5, 2, 6, 3, 7] as const;
  const names = (key: (typeof SOL_KEYS)[number], slots: readonly number[]) =>
    slots.map((slot) => inventoryName(key, slot));

  it('max wears the chosen melee gear and lays the twisted bow switch out in zig-zag order', () => {
    const preset = EQUIPMENT_PRESETS.sol_heredit.max;
    expect(preset.equipment).toMatchObject({
      head: 28254,
      cape: 21295,
      amulet: 29804,
      weapon: 22325,
      body: 30779,
      legs: 30781,
      hands: 22981,
      boots: 31097,
      ring: 28307,
    });
    expect(names('max', ZIG_ZAG.slice(0, 6))).toEqual([
      'Twisted bow',
      'Necklace of rupture',
      'Masori body (f)',
      'Masori chaps (f)',
      "Dizana's quiver",
      'Zaryte vambraces',
    ]);
    // Row 3: the specials, Defence reduction first, then the blood fury swap beside them.
    expect(names('max', [8, 9, 10, 11])).toEqual([
      'Elder maul',
      'Dragon claws',
      'Saradomin godsword',
      'Amulet of blood fury',
    ]);
    expect(preset.supplies?.equippedAmmo).toEqual({ id: 33595 });
    expect(preset.supplies?.quiverAmmo).toEqual({ id: 33595 });
  });

  it('mid lays the Bow of Faerdhinen switch out in zig-zag order, the specials in the slots after it', () => {
    const preset = EQUIPMENT_PRESETS.sol_heredit.mid;
    expect(preset.equipment).toMatchObject({ weapon: 28338, ring: 28307, boots: 13239 });
    expect(names('mid', ZIG_ZAG.slice(0, 5))).toEqual([
      'Bow of Faerdhinen',
      'Crystal body',
      'Crystal legs',
      'Necklace of anguish',
      'Crystal helm',
    ]);
    // No off-hand drops (the Soulreaper axe is two-handed), so no slot is kept free: the specials
    // start in slot 7, the one slot the five-piece switch leaves, and run into row 3.
    expect(preset.inventory).not.toContain(null);
    expect(names('mid', [6, 8, 9])).toEqual(['Dragon warhammer', 'Dragon claws', 'Saradomin godsword']);
    expect(preset.supplies?.equippedAmmo).toEqual({ id: 22947 });
    expect(preset.supplies?.blowpipe).toEqual({ id: 11230 });
  });

  it('budget leads with the Bowfa, keeps the defender slot directly under it, and zig-zags the armour on', () => {
    const preset = EQUIPMENT_PRESETS.sol_heredit.budget;
    expect(names('budget', [0])).toEqual(['Bow of Faerdhinen']);
    // The two-handed bow drops the dragon defender into the one free slot, directly under the bow,
    // so swapping back is the tentacle then the defender below it; the armour zig-zags on from slot 2.
    expect(preset.inventory.indexOf(null)).toBe(4);
    expect(preset.inventory.filter((item) => item === null)).toHaveLength(1);
    expect(names('budget', ZIG_ZAG.slice(2, 6))).toEqual([
      'Crystal body',
      'Crystal legs',
      'Necklace of anguish',
      'Crystal helm',
    ]);
    expect(preset.equipment).toMatchObject({ shield: 12954, boots: 11840, weapon: 12006 });
    expect(names('budget', [8, 9, 10, 11])).toEqual([
      'Dragon warhammer',
      "Osmumten's fang",
      'Dragon claws',
      'Saradomin godsword',
    ]);
    expect(preset.supplies?.blowpipe).toEqual({ id: 11230 });
  });

  it('ironman leads with the Bowfa without zenyte jewellery, keeping the defender slot directly under it', () => {
    const preset = EQUIPMENT_PRESETS.sol_heredit.ironman;
    expect(names('ironman', [0])).toEqual(['Bow of Faerdhinen']);
    // The two-handed bow drops the dragon defender into the one free slot, directly under the bow;
    // the armour zig-zags on from slot 2.
    expect(preset.inventory.indexOf(null)).toBe(4);
    expect(preset.inventory.filter((item) => item === null)).toHaveLength(1);
    expect(names('ironman', ZIG_ZAG.slice(2, 5))).toEqual(['Crystal body', 'Crystal legs', 'Crystal helm']);
    // The specials start in slot 7, the one slot left in rows 1-2, and run into row 3.
    expect(names('ironman', [6, 8, 9])).toEqual(['Dragon warhammer', 'Burning claws', 'Saradomin godsword']);
    expect(preset.equipment).toMatchObject({ shield: 12954, boots: 11840, weapon: 28810, cape: 6570, amulet: 1712 });
    const ids = [...preset.inventory.map((item) => item?.id), ...Object.values(preset.equipment)];
    // Ironman tier: no blood fury (irons are "limited on blood shards"), no late-game fang, and no
    // zenyte jewellery (98 Crafting): the worn Amulet of glory serves every style.
    for (const lateGame of [24780, 26219, 19547, 19553, 19544, 19550, 29804]) expect(ids).not.toContain(lateGame);
    expect(preset.supplies?.blowpipe).toEqual({ id: 11230 });
    expect(preset.supplies?.equippedAmmo).toEqual({ id: 22945 });
  });

  it('keeps the off-weapons in column 4 in every Sol set: the magic switch in slot 4, the ranged one in slot 8', () => {
    expect(SOL_KEYS.map((key) => names(key, [3, 7]))).toEqual([
      ['Eye of Ayak', 'Venator bow'],
      ['Eye of Ayak', 'Toxic blowpipe'],
      ['Trident of the Swamp', 'Toxic blowpipe'],
      ['Trident of the Swamp', 'Toxic blowpipe'],
    ]);
  });

  it('keeps brews in columns 1-2 and restores in columns 3-4 in every Sol set', () => {
    for (const key of SOL_KEYS) {
      const inventory = EQUIPMENT_PRESETS.sol_heredit[key].inventory;
      inventory.forEach((item, slot) => {
        if (item?.id === 6685) expect(slot % 4, `${key} brew in slot ${slot + 1}`).toBeLessThan(2);
        if (item?.id === 3024 && slot % 4 < 2) {
          // Only a last odd restore may share the bottom row with the last odd brew, beside it.
          expect([slot, inventory[slot - 1]?.id], `${key} restore in slot ${slot + 1}`).toEqual([25, 6685]);
        }
      });
    }
  });

  it('puts the rune pouch bottom-right, Sanfew before it, and supplies below the switches', () => {
    for (const key of SOL_KEYS) {
      const preset = EQUIPMENT_PRESETS.sol_heredit[key];
      expect(preset.inventory[27]?.id).toBe(key === 'ironman' ? 12791 : 27281);
      expect(preset.inventory[26]?.id).toBe(10925);
      const firstSupply = preset.inventory.findIndex((item) => item?.id === 6685 || item?.id === 3024);
      expect(firstSupply).toBeGreaterThanOrEqual(12);
      expect(preset.supplies?.spellbook).toBe('arceuus');
      expect(preset.supplies?.runePouch?.kind).toBe(key === 'ironman' ? 'standard' : 'divine');
    }
  });
});

/** The maintainers' original RuneLite Inventory Setups export for the Waves set. */
const MAINTAINER_COLOSSEUM_EXPORT = JSON.stringify({
  setup: {
    inv: [
      { id: 22324 },
      { id: 28307 },
      { id: 30779 },
      { id: 21295 },
      { id: 29804 },
      { id: 22981 },
      { id: 30781 },
      { id: 28254 },
      { id: 27610 },
      { id: 26235 },
      { id: 24780 },
      { id: 25736 },
      { id: 33639 },
      { id: 27235 },
      { id: 13652 },
      { id: 20997 },
      { id: 6685 },
      { id: 25818 },
      { id: 27641 },
      { id: 13441 },
      { id: 13441 },
      { id: 10925 },
      { id: 30875 },
      { id: 23733 },
      { id: 21003 },
      { id: 23685 },
      { id: 12695 },
      { id: 27281 },
    ],
    eq: [
      { id: 21018 },
      { id: 28955 },
      { id: 12002 },
      { id: 27275 },
      { id: 27238 },
      null,
      null,
      { id: 27241 },
      null,
      { id: 31106 },
      { id: 31097 },
      null,
      { id: 28310 },
      { id: 33595, q: 100000 },
    ],
    rp: [
      { id: 560, q: 100000 },
      { id: 554, q: 100000 },
      { id: 565, q: 100000 },
      { id: 30843, q: 100000 },
    ],
    name: 'Max',
    hc: '#FFFF0000',
    sb: 3,
  },
  layout: [],
});

describe('Colosseum waves loadout (maintainer setup)', () => {
  const preset = EQUIPMENT_PRESETS.sol_heredit.waves_max;

  it('is the export slot for slot apart from the requested Sanfew swaps', () => {
    const imported = importInventorySetup(MAINTAINER_COLOSSEUM_EXPORT);
    if (imported.kind !== 'success') throw new Error(imported.message);
    expect(imported.verificationIssues).toEqual([]);
    expect(imported.unsupportedEquipmentIds).toEqual([]);

    expect(preset.equipment).toEqual(imported.loadout.equipment);
    // The maintainer requested Sanfew serum(4) in place of the heart and both anglerfish (slots 19–21).
    expect(preset.inventory).toEqual(
      imported.loadout.inventory.map((item, index) => (index >= 18 && index <= 20 ? { id: 10925 } : item)),
    );
    expect(preset.supplies).toEqual(imported.loadout.supplies);
  });

  it('wears Tumeken’s shadow with no shield, arrows in the ammo slot, an empty quiver, and the Arceuus pouch', () => {
    expect(preset.name).toBe('Max (Shadow)');
    expect(preset.equipment).toMatchObject({ weapon: 27275, cape: 28955 });
    expect(preset.equipment.shield).toBeUndefined();
    expect(preset.supplies?.equippedAmmo).toEqual({ id: 33595 });
    expect(preset.supplies?.quiverAmmo).toBeNull();
    expect(preset.supplies?.spellbook).toBe('arceuus');
    expect(preset.supplies?.runePouch).toEqual({
      kind: 'divine',
      slots: [{ id: RUNE.death }, { id: RUNE.fire }, { id: RUNE.blood }, { id: COMBINATION_RUNE.aether }],
    });
    expect(preset.inventory[27]?.id).toBe(27281); // Divine rune pouch
  });

  it('carries only weapons that attack in the simulator', () => {
    // Tumeken's shadow (worn); Ghrazi rapier, Venator bow, Holy Scythe of Vitur, Dragon claws,
    // Twisted bow and Elder maul (carried).
    const weapons = [27275, 22324, 27610, 25736, 13652, 20997, 21003];
    const carried = preset.inventory.map((item) => item?.id);
    for (const id of weapons.slice(1)) expect(carried).toContain(id);
    for (const id of weapons) expect(passesWeaponCapabilityChecks(id), `weapon ${id}`).toBe(true);
  });
});
