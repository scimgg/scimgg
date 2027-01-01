import { describe, expect, it } from 'vitest';
import type { SpellCastContext } from '../../../core/combat/runeAvailability';
import { THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import { getAutocastableSpells } from '../../../data/spellCatalog';
import { RUNE } from '../../../data/spellRunes';
import { createEmptyInventory } from '../../../types/inventory';
import type { SpellCategory, SpellFilterOptions } from '../../../types/panelFilters';
import { ALL_SPELL_CATEGORIES, SPELL_FILTER_DEFAULTS } from '../../../types/panelFilters';
import {
  ANCIENT_GRID,
  ARCEUUS_GRID,
  calculateSpellbookLayout,
  filterSpellGrid,
  isSpellSimulated,
  isSpellSlotEnabled,
  LUNAR_GRID,
  passesSpellFilter,
  SELECTABLE_SPELLBOOKS,
  SPELLBOOKS,
  type SpellbookCastContext,
  STANDARD_GRID,
  sortSpellGrid,
  spellIconOpacity,
} from '../spellbookFilterUtils';

const allShown: SpellFilterOptions = SPELL_FILTER_DEFAULTS;

describe('sortSpellGrid', () => {
  it('returns original array when order is null', () => {
    const result = sortSpellGrid(null, ARCEUUS_GRID);
    expect(result).toBe(ARCEUUS_GRID);
  });

  it('sorts according to custom order', () => {
    const grid = ARCEUUS_GRID.slice(0, 6);
    const result = sortSpellGrid(['basic_reanimation', 'battlefront_teleport'], grid);
    expect(result.map((slot) => slot.icon)).toEqual([
      'basic_reanimation',
      'battlefront_teleport',
      'home_teleport',
      'minigame_teleport',
      'arceuus_library_teleport',
      'draynor_manor_teleport',
    ]);
  });
});

describe('filterSpellGrid', () => {
  const allCategories = new Set<SpellCategory>(['combat', 'teleport', 'utility']);

  it('returns everything in reorder mode', () => {
    const result = filterSpellGrid(
      ARCEUUS_GRID,
      new Set(['ghostly_grasp', 'barrows_teleport']),
      new Set<SpellCategory>(['combat']),
      allShown,
      true,
      true,
    );
    expect(result).toBe(ARCEUUS_GRID);
    expect(result).toHaveLength(ARCEUUS_GRID.length);
  });

  it('hides icons in hidden set', () => {
    const result = filterSpellGrid(
      ARCEUUS_GRID,
      new Set(['ghostly_grasp', 'barrows_teleport']),
      allCategories,
      allShown,
      false,
      false,
    );
    expect(result.some((slot) => slot.icon === 'ghostly_grasp')).toBe(false);
    expect(result.some((slot) => slot.icon === 'barrows_teleport')).toBe(false);
  });

  it('does not apply category filters when filtering is disabled', () => {
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), new Set<SpellCategory>(['combat']), allShown, false, false);
    expect(result).toHaveLength(ARCEUUS_GRID.length);
  });

  it('applies category filters when filtering is enabled', () => {
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), new Set<SpellCategory>(['utility']), allShown, true, false);
    expect(result.every((slot) => slot.category === 'utility')).toBe(true);
    expect(result).toHaveLength(ARCEUUS_GRID.filter((s) => s.category === 'utility').length);
  });

  it('returns only combat spells when only combat is active', () => {
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), new Set<SpellCategory>(['combat']), allShown, true, false);
    const expectedCombat = ARCEUUS_GRID.filter((s) => s.category === 'combat');
    expect(result).toHaveLength(expectedCombat.length);
    expect(result.every((slot) => slot.category === 'combat')).toBe(true);
    expect(result.map((slot) => slot.icon)).toContain('ghostly_grasp');
    expect(result.map((slot) => slot.icon)).toContain('greater_corruption');
  });

  it('supports multiple active categories', () => {
    const result = filterSpellGrid(
      ARCEUUS_GRID,
      new Set(),
      new Set<SpellCategory>(['combat', 'teleport']),
      allShown,
      true,
      false,
    );
    const expected = ARCEUUS_GRID.filter((s) => s.category === 'combat' || s.category === 'teleport');
    expect(result).toHaveLength(expected.length);
    expect(result.every((slot) => slot.category === 'combat' || slot.category === 'teleport')).toBe(true);
  });

  it('returns nothing with empty category set when filtering is enabled', () => {
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), new Set<SpellCategory>(), allShown, true, false);
    expect(result).toHaveLength(0);
  });

  it('hides spells above both the base and the boosted Magic level when showLackLevel is off', () => {
    const options: SpellFilterOptions = { ...allShown, showLackLevel: false };
    const runeContext = { magicLevel: 62 } as SpellCastContext;
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 60,
      runeContext,
    });
    const kept = new Set(result.map((slot) => slot.icon));
    // Ghostly Grasp is 35 Magic, Undead Grasp 79.
    expect(kept.has('ghostly_grasp')).toBe(true);
    expect(kept.has('undead_grasp')).toBe(false);
  });

  it('passes a spell the boost reaches even when the base level does not', () => {
    const options: SpellFilterOptions = { ...allShown, showLackLevel: false };
    const boosted = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 70,
      runeContext: { magicLevel: 82 } as SpellCastContext,
    });
    const drained = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 82,
      runeContext: { magicLevel: 70 } as SpellCastContext,
    });
    // Undead Grasp is 79 Magic: reachable by the boost in one and by the base in the other.
    expect(boosted.map((slot) => slot.icon)).toContain('undead_grasp');
    expect(drained.map((slot) => slot.icon)).toContain('undead_grasp');
  });

  it('leaves the level row inert without stats to judge against', () => {
    const options: SpellFilterOptions = { ...allShown, showLackLevel: false };
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false);
    expect(result).toHaveLength(ARCEUUS_GRID.length);
  });

  it('classifies every authored Arceuus spell for the level filter', () => {
    const options: SpellFilterOptions = { ...allShown, showLackLevel: false };
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 1,
      runeContext: { equipment: {}, inventory: createEmptyInventory(), runePouch: null, magicLevel: 1 },
    });
    expect(result.map((slot) => slot.icon)).toEqual(['home_teleport', 'minigame_teleport']);
  });

  it('classifies every authored spell for the rune filter', () => {
    const options: SpellFilterOptions = { ...allShown, showLackRunes: false };
    const emptyRunes: SpellCastContext = {
      equipment: {},
      inventory: createEmptyInventory(),
      runePouch: null,
      magicLevel: 99,
    };
    const arceuus = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 99,
      runeContext: emptyRunes,
    });
    const ancient = filterSpellGrid(ANCIENT_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 99,
      runeContext: emptyRunes,
    });
    const standard = filterSpellGrid(STANDARD_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 99,
      runeContext: emptyRunes,
    });
    expect(arceuus.map((slot) => slot.icon)).toEqual(['home_teleport', 'minigame_teleport']);
    expect(ancient.map((slot) => slot.icon)).toEqual(['home_teleport', 'minigame_teleport']);
    expect(standard.map((slot) => slot.icon)).toEqual(['home_teleport', 'minigame_teleport']);
  });

  it('leaves the requirements row inert while no spell is gated', () => {
    const options: SpellFilterOptions = { ...allShown, showLackRequirements: false };
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false);
    expect(result).toHaveLength(ARCEUUS_GRID.length);
  });

  it('keeps only spells the engine can resolve when showUnsimulated is off', () => {
    const options: SpellFilterOptions = { ...allShown, showUnsimulated: false };
    const result = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false);
    expect(result.every((slot) => isSpellSimulated(slot))).toBe(true);
    expect(result.map((slot) => slot.icon)).toEqual(expect.arrayContaining(['home_teleport', 'death_charge']));
    expect(result.map((slot) => slot.icon)).not.toContain('degrime');
    expect(result.length).toBeLessThan(ARCEUUS_GRID.length);
  });

  it('leaves the coverage row independent of level and rune state', () => {
    const options: SpellFilterOptions = { ...allShown, showUnsimulated: false };
    const starved = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false, {
      baseMagicLevel: 1,
      runeContext: { equipment: {}, inventory: createEmptyInventory(), runePouch: null, magicLevel: 1 },
    });
    const maxed = filterSpellGrid(ARCEUUS_GRID, new Set(), allCategories, options, true, false);
    expect(starved.map((slot) => slot.icon)).toEqual(maxed.map((slot) => slot.icon));
  });
});

describe('ANCIENT_GRID', () => {
  // The live Ancient book opens with Edgeville Home Teleport; omitting it shifted
  // every later spell one slot early (https://oldschool.runescape.wiki/w/Ancient_Magicks).
  it('opens with Edgeville Home Teleport, force-enabled like the other books home teleport', () => {
    expect(ANCIENT_GRID[0]).toMatchObject({
      icon: 'home_teleport',
      label: 'Edgeville Home Teleport',
      category: 'teleport',
      level: 1,
      supported: true,
    });
    expect(ANCIENT_GRID).toHaveLength(27);
  });

  it('matches all 27 slots in the Wiki spell summary and reference grid', () => {
    // https://oldschool.runescape.wiki/w/Ancient_Magicks#Spell_summary
    expect(ANCIENT_GRID.map((slot) => slot.icon)).toEqual([
      'home_teleport',
      'minigame_teleport',
      'smoke_rush',
      'shadow_rush',
      'paddewwa_teleport',
      'blood_rush',
      'ice_rush',
      'senntisten_teleport',
      'smoke_burst',
      'shadow_burst',
      'kharyrll_teleport',
      'blood_burst',
      'ice_burst',
      'lassar_teleport',
      'smoke_blitz',
      'shadow_blitz',
      'dareeyak_teleport',
      'blood_blitz',
      'ice_blitz',
      'carrallangar_teleport',
      'teleport_to_target',
      'smoke_barrage',
      'shadow_barrage',
      'annakarl_teleport',
      'blood_barrage',
      'ice_barrage',
      'ghorrock_teleport',
    ]);
    const levels = ANCIENT_GRID.map((slot) => slot.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('keeps both added teleports visible by default without making them castable', () => {
    const result = filterSpellGrid(
      ANCIENT_GRID,
      new Set(),
      new Set<SpellCategory>(['combat', 'teleport', 'utility']),
      SPELL_FILTER_DEFAULTS,
      true,
      false,
    );
    const minigame = result.find((slot) => slot.icon === 'minigame_teleport');
    const target = result.find((slot) => slot.icon === 'teleport_to_target');

    expect(minigame).toMatchObject({ label: 'Minigame Teleport', category: 'teleport', level: 1, runeTypes: [] });
    expect(target).toMatchObject({
      label: 'Teleport to Target',
      category: 'teleport',
      level: 85,
      runeTypes: [RUNE.law, RUNE.chaos, RUNE.death],
    });
    if (!minigame || !target) throw new Error('Missing teleport slots');
    expect(isSpellSimulated(minigame)).toBe(false);
    expect(isSpellSimulated(target)).toBe(false);
  });
});

describe('STANDARD_GRID', () => {
  it('matches the live book: level order, ties in interface component order', () => {
    // https://oldschool.runescape.wiki/w/Standard_spellbook for the levels; RuneLite
    // gameval/InterfaceID.MagicSpellbook for the order of equal levels.
    expect(STANDARD_GRID.map((slot) => slot.icon)).toEqual([
      'home_teleport',
      'minigame_teleport',
      'wind_strike',
      'confuse',
      'enchant_crossbow_bolt',
      'water_strike',
      'enchant_jewellery',
      'earth_strike',
      'weaken',
      'fire_strike',
      'bones_to_bananas',
      'wind_bolt',
      'curse',
      'bind',
      'low_level_alchemy',
      'water_bolt',
      'varrock_teleport',
      'earth_bolt',
      'lumbridge_teleport',
      'telekinetic_grab',
      'fire_bolt',
      'falador_teleport',
      'crumble_undead',
      'teleport_to_house',
      'wind_blast',
      'monster_inspect',
      'superheat_item',
      'camelot_teleport',
      'water_blast',
      'teleport_to_kourend',
      'iban_blast',
      'snare',
      'magic_dart',
      'ardougne_teleport',
      'earth_blast',
      'civitas_illa_fortis_teleport',
      'high_level_alchemy',
      'charge_water_orb',
      'teleport_boat_to_me',
      'watchtower_teleport',
      'fire_blast',
      'charge_earth_orb',
      'bones_to_peaches',
      'saradomin_strike',
      'claws_of_guthix',
      'flames_of_zamorak',
      'trollheim_teleport',
      'wind_wave',
      'charge_fire_orb',
      'teleport_to_ape_atoll',
      'water_wave',
      'charge_air_orb',
      'vulnerability',
      'teleport_me_to_boat',
      'earth_wave',
      'enfeeble',
      'teleother_lumbridge',
      'fire_wave',
      'entangle',
      'stun',
      'charge',
      'wind_surge',
      'teleother_falador',
      'water_surge',
      'tele_block',
      'teleport_to_bounty_target',
      'teleother_camelot',
      'earth_surge',
      'fire_surge',
    ]);
    const levels = STANDARD_GRID.map((slot) => slot.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('draws every standard combat spell the simulator casts, castable from the panel', () => {
    const autocastable = getAutocastableSpells('standard').map((spell) => spell.name);
    expect(autocastable.length).toBeGreaterThan(0);
    for (const name of autocastable) {
      const slot = STANDARD_GRID.find((candidate) => candidate.label === name);
      expect(slot, name).toBeDefined();
      if (!slot) continue;
      expect(slot.category).toBe('combat');
      expect(isSpellSimulated(slot)).toBe(true);
      expect(isSpellSlotEnabled(slot)).toBe(true);
    }
  });

  it('enables Entangle, which is cast by hand, with its runes and level 79 Magic', () => {
    const slot = STANDARD_GRID.find((candidate) => candidate.label === 'Entangle');
    expect(slot).toMatchObject({ level: 79, runeTypes: [RUNE.nature, RUNE.earth, RUNE.water] });
    expect(slot && isSpellSlotEnabled(slot)).toBe(true);
  });

  it('draws the rest, curses and Charge included, without simulating them; Home Teleport keeps its action', () => {
    const simulated = STANDARD_GRID.filter((slot) => isSpellSimulated(slot)).map((slot) => slot.label);
    expect(simulated.sort()).toEqual(
      ['Lumbridge Home Teleport', 'Entangle', ...getAutocastableSpells('standard').map((s) => s.name)].sort(),
    );
    expect(STANDARD_GRID[0]).toMatchObject({ icon: 'home_teleport', supported: true });
    for (const label of ['Confuse', 'Tele Block', 'Charge']) {
      expect(STANDARD_GRID.find((slot) => slot.label === label)?.category).toBe('combat');
    }
  });

  it.each([
    'Iban Blast',
    'Magic Dart',
    'Saradomin Strike',
    'Claws of Guthix',
    'Flames of Zamorak',
    'Crumble Undead',
  ])('draws %s disabled and offers it nowhere, since its staff or target rule is not modeled', (label) => {
    const slot = STANDARD_GRID.find((candidate) => candidate.label === label);
    expect(slot).toMatchObject({ category: 'combat' });
    if (!slot) return;
    expect(isSpellSlotEnabled(slot)).toBe(false);
    expect(getAutocastableSpells('standard').map((spell) => spell.name)).not.toContain(label);
  });

  it('is a selectable book', () => {
    expect(SPELLBOOKS.standard.grid).toBe(STANDARD_GRID);
    expect(SELECTABLE_SPELLBOOKS).toContain('standard');
  });
});

describe('a spell on cooldown', () => {
  const paid: SpellbookCastContext = {
    equipment: {},
    inventory: Object.values(RUNE).map((id) => ({ id })),
    runePouch: null,
    magicLevel: 99,
  };
  const everyCooldown = { vengeanceCooldownTicks: 1, deathChargeCooldownTicks: 1, resurrectCooldownTicks: 1 };
  const castable = [...ARCEUUS_GRID, ...LUNAR_GRID].filter((slot) => isSpellSlotEnabled(slot, paid));

  it('fades Vengeance, Death Charge and the nine Resurrect spells alone, each by its own cooldown', () => {
    const fadedBy = (cooldown: Partial<SpellbookCastContext>) =>
      castable.filter((slot) => spellIconOpacity(slot, { ...paid, ...cooldown }) < 1).map(({ label }) => label);
    expect(fadedBy({})).toEqual([]);
    expect(fadedBy({ vengeanceCooldownTicks: 1 })).toEqual(['Vengeance']);
    expect(fadedBy({ deathChargeCooldownTicks: 1 })).toEqual(['Death Charge']);
    expect(fadedBy({ resurrectCooldownTicks: 1 }).sort()).toEqual(
      THRALL_VARIANTS.map(({ spellName }) => spellName).sort(),
    );
    // The game sends no cooldown for it to follow.
    expect(castable.map(({ label }) => label)).toContain('Mark of Darkness');
  });

  it('can still be used, and no filter hides it', () => {
    const context = { ...paid, ...everyCooldown };
    expect(castable.filter((slot) => !isSpellSlotEnabled(slot, context))).toEqual([]);
    const hideAll = { ...SPELL_FILTER_DEFAULTS, showLackLevel: false, showLackRunes: false };
    const visible = (runeContext: SpellbookCastContext) =>
      castable.filter((slot) =>
        passesSpellFilter(slot, new Set(ALL_SPELL_CATEGORIES), hideAll, { baseMagicLevel: 99, runeContext }),
      );
    expect(visible(context)).toEqual(visible(paid));
    expect(visible(context).map(({ label }) => label)).toContain('Death Charge');
  });

  it('is inert, with the dark icon unfaded, without its runes or level, cooldown or not', () => {
    const deathCharge = ARCEUUS_GRID.find((slot) => slot.label === 'Death Charge')!;
    for (const lacking of [{ inventory: [] }, { magicLevel: 79 }]) {
      for (const cooldown of [{}, everyCooldown]) {
        const context = { ...paid, ...lacking, ...cooldown };
        expect(isSpellSlotEnabled(deathCharge, context)).toBe(false);
        expect(spellIconOpacity(deathCharge, context)).toBe(1);
      }
    }
  });
});

describe('LUNAR_GRID', () => {
  it('is a selectable book of the 46 spells on the Wiki page', () => {
    expect(SPELLBOOKS.lunar.grid).toBe(LUNAR_GRID);
    expect(SELECTABLE_SPELLBOOKS).toContain('lunar');
    expect(LUNAR_GRID).toHaveLength(46);
    expect(new Set(LUNAR_GRID.map((slot) => slot.icon)).size).toBe(46);
  });

  // "placed at the bottom of the spellbook rather than in level order to preserve the position of the
  // vengeance spell" (https://oldschool.runescape.wiki/w/Lunar_spellbook, 15 October 2015).
  it('runs in level order but for Geomancy, which is last', () => {
    expect(LUNAR_GRID.at(-1)?.label).toBe('Geomancy');
    const levels = LUNAR_GRID.slice(0, -1).map((slot) => slot.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('simulates only the lobby teleport and the spells the engine casts', () => {
    expect(LUNAR_GRID.filter(isSpellSimulated).map((slot) => slot.label)).toEqual([
      'Lunar Home Teleport',
      'Cure Me',
      'Vengeance',
      'Spellbook Swap',
    ]);
  });
});

describe('calculateSpellbookLayout', () => {
  // Classic layout: each book's authored grid and offsets.
  it('lays arceuus out on its authored 6-column grid when filtering is off', () => {
    expect(calculateSpellbookLayout(false, ARCEUUS_GRID.length, 'arceuus')).toEqual({
      slotSize: 24,
      startX: 7,
      startY: 7,
      gapX: 9,
      gapY: 7,
      cols: 6,
    });
  });

  it('lays ancients out on its authored 4-column grid when filtering is off', () => {
    expect(calculateSpellbookLayout(false, ANCIENT_GRID.length, 'ancient')).toEqual({
      slotSize: 24,
      startX: 26,
      startY: 15,
      gapX: 20,
      gapY: 4,
      cols: 4,
    });
  });

  it('lays standard and lunar out on their authored grids', () => {
    expect(calculateSpellbookLayout(false, 70, 'standard')).toEqual({
      slotSize: 24,
      startX: 19,
      startY: 22,
      gapX: 0,
      gapY: 0,
      cols: 7,
    });
    expect(calculateSpellbookLayout(false, 48, 'lunar')).toEqual({
      slotSize: 24,
      startX: 15,
      startY: 15,
      gapX: 6,
      gapY: 5,
      cols: 6,
    });
  });

  it('never reflows the classic grid as spells are hidden', () => {
    expect(calculateSpellbookLayout(false, 3, 'arceuus')).toEqual(calculateSpellbookLayout(false, 44, 'arceuus'));
  });

  // Filtering layout, inside the 184x240 box the filter button leaves behind.
  it('uses 3 columns at 40px for count <= 15', () => {
    expect(calculateSpellbookLayout(true, 15, 'arceuus')).toEqual({
      slotSize: 40,
      startX: 14,
      startY: 7,
      gapX: 28,
      gapY: 10,
      cols: 3,
    });
  });

  it('uses 4 columns at 40px for count 16-20', () => {
    expect(calculateSpellbookLayout(true, 16, 'arceuus')).toEqual({
      slotSize: 40,
      startX: 10,
      startY: 35,
      gapX: 8,
      gapY: 8,
      cols: 4,
    });
  });

  it('uses 24px slots and clamped columns for count >= 21', () => {
    expect(calculateSpellbookLayout(true, 44, 'arceuus')).toEqual({
      slotSize: 24,
      startX: 10,
      startY: 7,
      gapX: 16,
      gapY: 3,
      cols: 5,
    });
    expect(calculateSpellbookLayout(true, 21, 'arceuus').cols).toBe(4);
    expect(calculateSpellbookLayout(true, 63, 'arceuus').cols).toBe(7);
  });

  it('caps the horizontal gap at scale(5, 7, slotSize) and the vertical gap at the horizontal one', () => {
    for (const count of [1, 15, 16, 20, 21, 44, 70]) {
      const layout = calculateSpellbookLayout(true, count, 'arceuus');
      expect(layout.gapX).toBeLessThanOrEqual(Math.trunc((5 * layout.slotSize) / 7));
      expect(layout.gapY).toBeLessThanOrEqual(layout.gapX);
    }
  });

  it('centers the filtered grid inside the 184x240 content box', () => {
    for (const count of [1, 15, 16, 20, 21, 44, 70]) {
      const layout = calculateSpellbookLayout(true, count, 'arceuus');
      const rows = Math.max(1, Math.ceil(count / layout.cols));
      const gridWidth = layout.cols * layout.slotSize + (layout.cols - 1) * layout.gapX;
      const gridHeight = rows * layout.slotSize + (rows - 1) * layout.gapY;
      expect(gridWidth).toBeLessThanOrEqual(184);
      expect(gridHeight).toBeLessThanOrEqual(240);
      expect(layout.startX).toBe(10 + Math.trunc((184 - gridWidth) / 2));
      expect(layout.startY).toBe(7 + Math.trunc((240 - gridHeight) / 2));
    }
  });

  // Blocked resizing.
  it('holds 24px slots in four columns when icon resizing is off', () => {
    for (const count of [1, 15, 16, 20, 28]) {
      const layout = calculateSpellbookLayout(true, count, 'arceuus', false);
      expect(layout.slotSize).toBe(24);
      expect(layout.cols).toBe(4);
    }
    expect(calculateSpellbookLayout(true, 44, 'arceuus', false).cols).toBe(5);
  });

  it('pins a short blocked-resizing grid to the top rather than centering it', () => {
    // The layer is floored at contentH - 30, so its top sits 15 below the content box's.
    expect(calculateSpellbookLayout(true, 4, 'arceuus', false).startY).toBe(7 + 15);
  });

  it('caps the blocked-resizing horizontal gap at the slot size', () => {
    for (const count of [1, 15, 21, 44, 70]) {
      const layout = calculateSpellbookLayout(true, count, 'arceuus', false);
      expect(layout.gapX).toBeLessThanOrEqual(layout.slotSize);
      expect(layout.gapY).toBeLessThanOrEqual(layout.gapX);
    }
  });
});
