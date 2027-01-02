import { describe, expect, it } from 'vitest';
import { type AmmunitionFacts, readAmmunitionFacts } from '../../../../scripts/ammunitionParams';
import { BLOWPIPE_DART_IDS } from '../../../data/blowpipeDarts';
import { getEquipmentCatalog } from '../../../data/equipmentCatalog';
import { EQUIPMENT_COMBAT_FAMILIES } from '../../../data/equipmentCombatFamilies';
import { importInventorySetup } from '../../../data/inventorySetupIO';
import equipmentRows from '../../../data/osrs/equipment.json';
import { RUNE } from '../../../data/spellRunes';
import { loadCacheLoaders, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import type { CombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { isAmmoCompatible, isQuiverStorableAmmo, weaponRequiresExternalAmmo } from '../ammoCompatibility';
import { resolveAttackResources } from '../attackResources';
import type { CombatFormulaStyle } from '../formulas';

function supplies(overrides: Partial<CombatSupplies>): CombatSupplies {
  return { ...createEmptyCombatSupplies(), ...overrides };
}

const DIZANAS_QUIVER = 28951;

/** What an attack draws on, with a Dizana's quiver on the back unless `cape` says otherwise. */
function resolve(
  weaponId: number | undefined,
  combatSupplies: CombatSupplies,
  formulaStyle: CombatFormulaStyle,
  cape: number | undefined = DIZANAS_QUIVER,
) {
  return resolveAttackResources({
    weaponId,
    equipment: { weapon: weaponId, cape },
    inventory: createEmptyInventory(),
    formulaStyle,
    supplies: combatSupplies,
  });
}

function inventoryWithRunes(runeIds: readonly number[]) {
  const inventory = createEmptyInventory();
  runeIds.forEach((runeId, index) => {
    inventory[index] = { id: runeId };
  });
  return inventory;
}

/** One of each tier, weakest first, and its type. */
const AMMUNITION = {
  steelArrow: 886,
  mithrilArrow: 888,
  runeArrow: 892,
  amethystArrow: 21326,
  dragonArrow: 11212,
  ironBolts: 9140,
  adamantBolts: 9143,
  runiteBolts: 9144,
  rubyBoltsE: 9242,
  dragonBolts: 21905,
  rubyDragonBoltsE: 21944,
  dragonJavelin: 19484,
  poisonedRuneJavelin: 836,
  boltRack: 4740,
  kebbitBolts: 10158,
  ogreArrow: 2866,
} as const;

describe('what the catalog says a bow or crossbow fires', () => {
  it.each([
    { weaponId: 843, name: 'Oak shortbow', fires: ['steelArrow'] },
    { weaponId: 847, name: 'Willow longbow', fires: ['steelArrow', 'mithrilArrow'] },
    { weaponId: 10282, name: 'Yew comp bow', fires: ['steelArrow', 'mithrilArrow', 'runeArrow'] },
    { weaponId: 859, name: 'Magic longbow', fires: ['steelArrow', 'mithrilArrow', 'runeArrow', 'amethystArrow'] },
    {
      weaponId: 12424,
      name: '3rd Age bow',
      fires: ['steelArrow', 'mithrilArrow', 'runeArrow', 'amethystArrow', 'dragonArrow'],
    },
    { weaponId: 9177, name: 'Iron crossbow', fires: ['ironBolts'] },
    { weaponId: 9183, name: 'Adamant crossbow', fires: ['ironBolts', 'adamantBolts', 'rubyBoltsE'] },
    {
      weaponId: 21902,
      name: 'Dragon crossbow',
      fires: ['ironBolts', 'adamantBolts', 'runiteBolts', 'rubyBoltsE', 'dragonBolts', 'rubyDragonBoltsE'],
    },
    {
      weaponId: 27186,
      name: 'Zaryte crossbow (Last Man Standing)',
      fires: ['ironBolts', 'adamantBolts', 'runiteBolts', 'rubyBoltsE', 'dragonBolts', 'rubyDragonBoltsE'],
    },
    { weaponId: 19481, name: 'Heavy ballista', fires: ['dragonJavelin', 'poisonedRuneJavelin'] },
    { weaponId: 4734, name: "Karil's crossbow", fires: ['boltRack'] },
    { weaponId: 4936, name: "Karil's crossbow 50", fires: ['boltRack'] },
  ])('fires $fires from $name', ({ weaponId, fires }) => {
    const fired = Object.entries(AMMUNITION).filter(([, ammoId]) => isAmmoCompatible(weaponId, ammoId));
    expect(fired.map(([name]) => name)).toEqual(fires);
    const [, ammoId] = fired[0] ?? [];
    expect(resolve(weaponId, supplies({ equippedAmmo: { id: ammoId ?? -1 } }), 'ranged')).toEqual({
      kind: 'ammo',
      source: 'equipped',
      ammoId,
    });
    expect(resolve(weaponId, createEmptyCombatSupplies(), 'ranged')).toEqual({ kind: 'unavailable', source: 'none' });
  });

  it.each([
    [22550, "Craw's bow"],
    [23903, 'Crystal bow (perfected)'],
    [27187, 'Bow of Faerdhinen (c) (Last Man Standing)'],
  ])('fires %i (%s) without ammunition', (weaponId) => {
    expect(resolve(weaponId, createEmptyCombatSupplies(), 'ranged')).toEqual({ kind: 'none', source: 'none' });
  });

  it.each([
    [2883, 'Ogre bow'],
    [10156, "Hunters' crossbow"],
    [22547, "Craw's bow (u)"],
    [23985, 'Crystal bow (inactive)'],
    [27612, 'Venator bow (uncharged)'],
    [31583, 'Rosewood blowpipe'],
    [10148, 'Black salamander'],
    [22335, 'Starter staff'],
    [27277, "Tumeken's shadow (uncharged)"],
  ])('attacks with nothing from %i (%s), whatever is worn, but still casts by hand', (weaponId) => {
    for (const ammoId of Object.values(AMMUNITION)) {
      const combatSupplies = supplies({ equippedAmmo: { id: ammoId }, quiverAmmo: { id: ammoId } });
      for (const formulaStyle of ['ranged', 'magic', 'melee_crush'] as const) {
        expect(resolve(weaponId, combatSupplies, formulaStyle)).toEqual({ kind: 'unavailable', source: 'none' });
      }
    }
    expect(
      resolveAttackResources({
        weaponId,
        equipment: { weapon: weaponId },
        inventory: inventoryWithRunes([RUNE.air, RUNE.mind]),
        formulaStyle: 'magic',
        supplies: createEmptyCombatSupplies(),
        manualCastSpell: 'Wind Strike',
      }),
    ).toMatchObject({ kind: 'spell' });
  });

  it('draws no javelin from the quiver, which holds arrows and bolts', () => {
    const quiverAmmo = { id: AMMUNITION.dragonJavelin };
    expect(resolve(19481, supplies({ quiverAmmo }), 'ranged')).toEqual({ kind: 'unavailable', source: 'none' });
  });

  // `npx tsx scripts/sync-osrs-data.ts --cache-only` rewrites them.
  it.skipIf(skipWithoutRealCache('pinned'))(
    "keeps the pinned cache's ammunition facts in equipment.json",
    async () => {
      const { objTypeLoader } = await loadCacheLoaders('pinned');
      const stale = equipmentRows.filter((row) => {
        const { ammoType, rangedLevel, firesOwnAmmo } = row as AmmunitionFacts;
        const cached = readAmmunitionFacts(row, objTypeLoader.load(row.ids[0] ?? -1).params);
        return (
          cached.ammoType !== ammoType || cached.rangedLevel !== rangedLevel || cached.firesOwnAmmo !== firesOwnAmmo
        );
      });
      expect(stale.map(({ name }) => name)).toEqual([]);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});

describe('resolveAttackResources', () => {
  it.each(EQUIPMENT_COMBAT_FAMILIES)('preserves ammunition routing for family $baseId', ({ baseId, variantIds }) => {
    const combatSupplies = supplies({ equippedAmmo: { id: 9242 }, quiverAmmo: { id: 20389 }, blowpipe: { id: 11230 } });
    const expected = resolve(baseId, combatSupplies, 'ranged');
    for (const variantId of variantIds) {
      expect(resolve(variantId, combatSupplies, 'ranged')).toEqual(expected);
      expect(weaponRequiresExternalAmmo(variantId)).toBe(weaponRequiresExternalAmmo(baseId));
      for (const ammoId of [9242, 21944, 20389, 33553, 28991]) {
        expect(isAmmoCompatible(variantId, ammoId)).toBe(isAmmoCompatible(baseId, ammoId));
      }
    }
  });

  it.each([
    33553, 33559, 33565, 33571, 33577, 33583, 33589, 33595, 33601,
  ])('fires seeking arrow %i from supported bows and stores it in the quiver', (ammoId) => {
    const combatSupplies = supplies({ equippedAmmo: { id: 22947 }, quiverAmmo: { id: ammoId } });

    const results = [11235, 20997, 29591].map((weaponId) => resolve(weaponId, combatSupplies, 'ranged'));

    expect(results).toEqual(Array.from({ length: 3 }, () => ({ kind: 'ammo', source: 'quiver', ammoId })));
    expect(isQuiverStorableAmmo(ammoId)).toBe(true);
    expect([9185, 11785, 26374, 12926, 25865, 4587, 27275].some((weaponId) => isAmmoCompatible(weaponId, ammoId))).toBe(
      false,
    );
  });

  it('uses compatible equipped arrows before Dizana quiver arrows for Twisted bow', () => {
    const combatSupplies = supplies({
      equippedAmmo: { id: 11212 },
      quiverAmmo: { id: 21326 },
    });

    const result = resolve(20997, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'equipped', ammoId: 11212 });
  });

  it('does not let a stored selected spell override a ranged Twisted bow launch', () => {
    const combatSupplies = supplies({
      equippedAmmo: { id: 11212 },
      selectedSpell: 'Fire Surge',
    });

    const result = resolve(20997, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'equipped', ammoId: 11212 });
  });

  it.each([
    {
      weaponId: 9185,
      combatSupplies: supplies({ equippedAmmo: { id: 9242 }, selectedSpell: 'Fire Surge' }),
      expected: { kind: 'ammo', source: 'equipped', ammoId: 9242 },
    },
    {
      weaponId: 29000,
      combatSupplies: supplies({ equippedAmmo: { id: 28991 }, selectedSpell: 'Fire Surge' }),
      expected: { kind: 'ammo', source: 'equipped', ammoId: 28991 },
    },
    {
      weaponId: 12926,
      combatSupplies: supplies({
        blowpipe: { id: 11230 },
        selectedSpell: 'Fire Surge',
      }),
      expected: { kind: 'ammo', source: 'blowpipe', ammoId: 11230 },
    },
  ])('keeps ranged weapon $weaponId ammo-resolved when a selected spell is stored', ({
    weaponId,
    combatSupplies,
    expected,
  }) => {
    const result = resolve(weaponId, combatSupplies, 'ranged');

    expect(result).toEqual(expected);
  });

  it('falls back to compatible Dizana quiver arrows when equipped ammo is incompatible', () => {
    const combatSupplies = supplies({
      equippedAmmo: { id: 9242 },
      quiverAmmo: { id: 11212 },
    });

    const result = resolve(20997, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'quiver', ammoId: 11212 });
  });

  it('falls back to compatible Dizana quiver bolts when the worn ammo slot is empty', () => {
    const combatSupplies = supplies({
      equippedAmmo: null,
      quiverAmmo: { id: 9242 },
    });

    const result = resolve(9185, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'quiver', ammoId: 9242 });
  });

  // /w/Dizana's_quiver (rev 15440855): the quiver "provides an additional ammunition slot". Without it on the back
  // what it holds is out of reach, as when it is carried for a ranged switch.
  it('draws on the quiver only while one is worn', () => {
    const INFERNAL_CAPE = 21295;
    const combatSupplies = supplies({ equippedAmmo: { id: 22947 }, quiverAmmo: { id: 11212 } });
    expect(resolve(20997, combatSupplies, 'ranged', INFERNAL_CAPE)).toEqual({ kind: 'unavailable', source: 'none' });
    for (const cape of [28947, 28955, 28902, 28906]) {
      expect(resolve(20997, combatSupplies, 'ranged', cape)).toEqual({ kind: 'ammo', source: 'quiver', ammoId: 11212 });
    }
    const worn = supplies({ equippedAmmo: { id: 11212 }, quiverAmmo: { id: 11212 } });
    expect(resolve(20997, worn, 'ranged', INFERNAL_CAPE)).toMatchObject({ source: 'equipped' });
  });

  it('requires compatible ammo for a profiled crossbow (Armadyl crossbow)', () => {
    const result = resolve(11785, createEmptyCombatSupplies(), 'ranged');

    expect(result).toEqual({ kind: 'unavailable', source: 'none' });
  });

  it('uses compatible ammo for a profiled crossbow (Armadyl crossbow)', () => {
    const combatSupplies = supplies({ equippedAmmo: { id: 9242 } });

    const result = resolve(11785, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'equipped', ammoId: 9242 });
  });

  it('rejects dragon bolts from a rune crossbow', () => {
    const result = resolve(9185, supplies({ equippedAmmo: { id: 21944 } }), 'ranged');

    expect(result).toEqual({ kind: 'unavailable', source: 'none' });
  });

  it('accepts dragon bolts in an Armadyl crossbow', () => {
    const result = resolve(11785, supplies({ equippedAmmo: { id: 21944 } }), 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'equipped', ammoId: 21944 });
  });

  // /w/Ascension_crossbows (rev 15411492): "only ... ascension bolts and their gem-tipped variants",
  // which no other crossbow fires; Dizana's quiver holds them as it does any bolts.
  it.each([
    34684, 34690, 34696, 34702, 34708,
  ])('fires ascension bolt %i only from the ascension crossbows', (ammoId) => {
    expect(isAmmoCompatible(34681, ammoId)).toBe(true);
    expect([9185, 11785, 21012, 26374].some((weaponId) => isAmmoCompatible(weaponId, ammoId))).toBe(false);
    expect(isQuiverStorableAmmo(ammoId)).toBe(true);
    expect(resolve(34681, supplies({ quiverAmmo: { id: ammoId } }), 'ranged')).toEqual({
      kind: 'ammo',
      source: 'quiver',
      ammoId,
    });
  });

  // A copy with no type takes the typed row of its name (`ammoCompatibility.ts`), so there must be only one answer.
  it('has one ammunition type and level for each name in the catalog', () => {
    const facts = new Map<string, Set<string>>();
    for (const { name, ammoType, rangedLevel } of getEquipmentCatalog()) {
      if (ammoType === undefined) continue;
      facts.set(name, (facts.get(name) ?? new Set()).add(`${ammoType}, level ${rangedLevel}`));
    }
    expect(facts.size).toBeGreaterThan(50);
    expect([...facts].filter(([, known]) => known.size > 1)).toEqual([]);
  });

  it('gives Last Man Standing copies the ammunition of the items they copy', () => {
    const DARK_BOW_LMS = 20408;
    const DRAGON_ARROW_LMS = 20389;
    expect(isAmmoCompatible(DARK_BOW_LMS, 11212)).toBe(true);
    expect(isAmmoCompatible(11235, DRAGON_ARROW_LMS)).toBe(true);
    expect(isAmmoCompatible(861, DRAGON_ARROW_LMS)).toBe(false);
  });

  it('fires nothing from the ascension crossbows without ascension bolts', () => {
    expect(weaponRequiresExternalAmmo(34681)).toBe(true);
    expect([9243, 21946, 21905].some((ammoId) => isAmmoCompatible(34681, ammoId))).toBe(false);
    expect(resolve(34681, supplies({ equippedAmmo: { id: 21946 } }), 'ranged')).toEqual({
      kind: 'unavailable',
      source: 'none',
    });
  });

  it('keeps the Bow of Faerdhinen self-contained', () => {
    expect(weaponRequiresExternalAmmo(25865)).toBe(false);
    expect(resolve(25865, createEmptyCombatSupplies(), 'ranged')).toEqual({ kind: 'none', source: 'none' });
  });

  // /w/Magic_shortbow (rev 15183117): "can fire arrows up to amethyst".
  it.each([861, 12788])('fires arrows up to amethyst from magic shortbow %i, and no dragon arrow', (weaponId) => {
    expect(weaponRequiresExternalAmmo(weaponId)).toBe(true);
    for (const ammoId of [882, 884, 886, 888, 890, 892, 4160, 21326, 21336, 33583, 33589, 33601]) {
      expect(isAmmoCompatible(weaponId, ammoId), String(ammoId)).toBe(true);
    }
    for (const ammoId of [11212, 11227, 20389, 33595, 9242]) {
      expect(isAmmoCompatible(weaponId, ammoId), String(ammoId)).toBe(false);
    }
    const combatSupplies = supplies({ equippedAmmo: { id: 11212 }, quiverAmmo: { id: 21326 } });
    expect(resolve(weaponId, combatSupplies, 'ranged')).toEqual({ kind: 'ammo', source: 'quiver', ammoId: 21326 });
  });

  it.each([
    ['arrows', 30694, 20997],
    ['bolts', 30696, 26374],
  ])('fires no Castle wars %s, worn or in the quiver', (_name, ammoId, weaponId) => {
    expect(isAmmoCompatible(weaponId, ammoId)).toBe(false);
    expect(isQuiverStorableAmmo(ammoId)).toBe(false);
    for (const worn of [{ equippedAmmo: { id: ammoId } }, { quiverAmmo: { id: ammoId } }]) {
      expect(resolve(weaponId, supplies(worn), 'ranged')).toEqual({ kind: 'unavailable', source: 'none' });
    }
  });

  // "Yew or stronger" (/w/Arrows, rev 15402238; /w/Ice_arrows, rev 15397285).
  it.each([
    861, 12788, 11235, 20997, 27610, 29591,
  ])('fires ice arrows from bow %i, worn or in the quiver', (weaponId) => {
    const ammoId = 78;
    expect(resolve(weaponId, supplies({ equippedAmmo: { id: ammoId } }), 'ranged')).toEqual({
      kind: 'ammo',
      source: 'equipped',
      ammoId,
    });
    expect(resolve(weaponId, supplies({ quiverAmmo: { id: ammoId } }), 'ranged')).toEqual({
      kind: 'ammo',
      source: 'quiver',
      ammoId,
    });
  });

  it('stores ice arrows in the quiver but does not fire them from a crossbow', () => {
    expect(isQuiverStorableAmmo(78)).toBe(true);
    expect(resolve(9185, supplies({ equippedAmmo: { id: 78 }, quiverAmmo: { id: 78 } }), 'ranged')).toEqual({
      kind: 'unavailable',
      source: 'none',
    });
  });

  it('recognizes Scorching bow arrows without accepting an ammo-slot blessing', () => {
    expect(isAmmoCompatible(29591, 11212)).toBe(true);
    expect(isAmmoCompatible(29591, 22947)).toBe(false);
  });

  it('requires Eclipse atlatl darts in the equipped ammo slot', () => {
    const combatSupplies = supplies({ quiverAmmo: { id: 28991 } });

    const result = resolve(29000, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'unavailable', source: 'none' });
  });

  it('requires equipped atlatl darts for Eclipse atlatl aliases', () => {
    const combatSupplies = supplies({ equippedAmmo: { id: 28991 } });

    expect(resolve(29851, combatSupplies, 'ranged')).toEqual({
      kind: 'ammo',
      source: 'equipped',
      ammoId: 28991,
    });
  });

  it.each(BLOWPIPE_DART_IDS)('fires the loaded dart %i from the toxic and blazing blowpipes', (dartId) => {
    const combatSupplies = supplies({
      equippedAmmo: { id: 11212 },
      blowpipe: { id: dartId },
    });

    for (const weaponId of [12926, 28688]) {
      expect(resolve(weaponId, combatSupplies, 'ranged')).toEqual({ kind: 'ammo', source: 'blowpipe', ammoId: dartId });
    }
  });

  it.each([
    ['an atlatl dart', 28991],
    ['an arrow', 11212],
    ['an unknown item', 999_999],
  ])('falls back to dragon darts when the blowpipe holds %s', (_label, itemId) => {
    const combatSupplies = supplies({ blowpipe: { id: itemId } });

    for (const weaponId of [12926, 28688]) {
      expect(resolve(weaponId, combatSupplies, 'ranged')).toEqual({ kind: 'ammo', source: 'blowpipe', ammoId: 11230 });
    }
  });

  it('keeps a blowpipe launch available without imported dart metadata', () => {
    const combatSupplies = createEmptyCombatSupplies();

    const result = resolve(12926, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'blowpipe', ammoId: 11230 });
  });

  it('fires the dragon darts an imported blowpipe setup is loaded with', () => {
    const equipment = new Array(14).fill(null);
    equipment[3] = { id: 12926 };
    const imported = importInventorySetup(
      JSON.stringify({ setup: { name: 'Blowpipe', inv: new Array(28).fill(null), eq: equipment }, layout: [] }),
    );
    if (imported.kind !== 'success') {
      throw new Error(imported.message);
    }

    // The export names no dart, so the import loads the default.
    expect(imported.loadout.supplies.blowpipe).toEqual({ id: 11230 });
    expect(
      resolveAttackResources({
        weaponId: imported.loadout.equipment.weapon,
        equipment: imported.loadout.equipment,
        inventory: imported.loadout.inventory,
        formulaStyle: 'ranged',
        supplies: imported.loadout.supplies,
      }),
    ).toEqual({ kind: 'ammo', source: 'blowpipe', ammoId: 11230 });
  });

  it('marks a selected spell unavailable when the runes are not carried', () => {
    const combatSupplies = supplies({ selectedSpell: 'Fire Surge' });

    const result = resolve(21006, combatSupplies, 'magic');

    expect(result).toEqual({ kind: 'unavailable', source: 'none' });
  });

  it('resolves the selected spell without treating it as ammo when the runes are carried', () => {
    const combatSupplies = supplies({ selectedSpell: 'Fire Surge' });

    // Kodai wand supplies water; Fire Surge still needs its fire, air and wrath runes.
    const result = resolveAttackResources({
      weaponId: 21006,
      equipment: { weapon: 21006 },
      inventory: inventoryWithRunes([RUNE.fire, RUNE.air, RUNE.wrath]),
      formulaStyle: 'magic',
      supplies: combatSupplies,
    });

    expect(result.kind).toBe('spell');
    expect(result).toMatchObject({ source: 'none', spellId: 'Fire Surge' });
  });

  it('treats an explicitly null active spell as authoritative when a selected spell is stored', () => {
    const combatSupplies = supplies({ selectedSpell: 'Dark Demonbane' });

    const result = resolveAttackResources({
      weaponId: 27275,
      equipment: { weapon: 27275 },
      inventory: inventoryWithRunes([RUNE.fire, RUNE.soul]),
      formulaStyle: 'magic',
      supplies: combatSupplies,
      activeSpell: null,
    });

    expect(result).toEqual({ kind: 'none', source: 'none' });
  });

  it('falls back to the selected spell when a caller omits activeSpell', () => {
    const combatSupplies = supplies({ selectedSpell: 'Dark Demonbane' });

    const result = resolveAttackResources({
      weaponId: 21006,
      equipment: { weapon: 21006 },
      inventory: inventoryWithRunes([RUNE.fire, RUNE.soul]),
      formulaStyle: 'magic',
      supplies: combatSupplies,
    });

    expect(result).toMatchObject({ kind: 'spell', source: 'none', spellId: 'Dark Demonbane' });
  });

  it('fails closed for a spell with no rune requirement data', () => {
    const combatSupplies = supplies({ selectedSpell: 'Not A Real Spell' });

    const result = resolve(21006, combatSupplies, 'magic');

    expect(result).toEqual({ kind: 'unavailable', source: 'none' });
  });

  it('returns a no-resource result for ordinary melee weapons', () => {
    const result = resolve(4151, createEmptyCombatSupplies(), 'melee_slash');

    expect(result).toEqual({ kind: 'none', source: 'none' });
  });

  it('keeps an unprofiled ranged weapon fail-open', () => {
    const result = resolve(999_999, createEmptyCombatSupplies(), 'ranged');

    expect(result).toEqual({ kind: 'none', source: 'none' });
  });
});

/**
 * Ranged strength is NOT a property of the worn loadout: `PlayerEquipment` has ten
 * worn slots and no ammunition slot, so `computeTotalEquipmentStats` cannot see the
 * arrow, bolt or dart that supplies most of it. It is composed per swing as
 * `wornSlotsTotal + rstr(resolved ammoId)`, which makes WHICH ammo resolves the
 * thing that decides a ranged max hit.
 */
describe('which ammunition supplies ranged strength', () => {
  it('draws only the loaded dart when a blowpipe is equipped, ignoring equipped and quiver ammo', () => {
    const combatSupplies = supplies({
      blowpipe: { id: 811 },
      equippedAmmo: { id: 11212 },
      quiverAmmo: { id: 21326 },
    });

    const result = resolve(12926, combatSupplies, 'ranged');

    expect(result).toEqual({ kind: 'ammo', source: 'blowpipe', ammoId: 811 });
  });

  it('reports no ammunition for a thrown weapon, so its strength is never counted twice', () => {
    // A rune thrownaxe carries its ranged strength in the WEAPON slot, where the worn
    // total already picks it up. Returning an ammo resource here would add it again.
    const combatSupplies = supplies({ equippedAmmo: { id: 11212 }, quiverAmmo: { id: 21326 } });

    const result = resolve(805, combatSupplies, 'ranged');

    expect(result.kind).not.toBe('ammo');
  });
});

describe('infinite ammunition', () => {
  it('resolves the same equipped ammo on every launch and never touches the supplies', () => {
    const combatSupplies = supplies({ equippedAmmo: { id: 11212 } });
    const before = structuredClone(combatSupplies);

    const results = Array.from({ length: 50 }, () => resolve(20997, combatSupplies, 'ranged'));

    for (const result of results) {
      expect(result).toEqual({ kind: 'ammo', source: 'equipped', ammoId: 11212 });
    }
    expect(combatSupplies).toEqual(before);
  });

  it('resolves a blowpipe launch identically every time - darts are modeled as infinite', () => {
    const combatSupplies = supplies({ blowpipe: { id: 11230 } });

    const first = resolve(12926, combatSupplies, 'ranged');
    const second = resolve(12926, combatSupplies, 'ranged');

    expect(first).toEqual({ kind: 'ammo', source: 'blowpipe', ammoId: 11230 });
    expect(second).toEqual(first);
  });
});
