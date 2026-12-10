import { describe, expect, it } from 'vitest';
import {
  combatSuppliesEqual,
  createEmptyCombatSupplies,
  type EncounterLoadout,
  normalizeCombatSupplies,
  type RunePouch,
  runePouchEqual,
  withBlowpipeDart,
  withRunePouchSlot,
} from '../encounterLoadout';
import { createEmptyInventory } from '../inventory';

describe('normalizeCombatSupplies', () => {
  it('preserves four independently typed slots for a divine rune pouch', () => {
    const runePouch = {
      kind: 'divine',
      slots: [{ id: 555 }, { id: 565 }, { id: 560 }, { id: 9075 }],
    };

    expect(normalizeCombatSupplies({ runePouch }).runePouch).toEqual(runePouch);
  });

  it('keeps only the item ids of stored supplies', () => {
    const stored = {
      equippedAmmo: { id: 11212, quantity: 5000 },
      quiverAmmo: { id: 9242, quantity: 807 },
      runePouch: {
        kind: 'standard',
        slots: [{ id: 555, quantity: 8000 }, { id: 565, quantity: 8000 }, null],
      },
      blowpipe: { id: 11230, quantity: 3000 },
      selectedSpell: null,
      spellbook: 'arceuus',
    };

    const normalized = normalizeCombatSupplies(stored);

    expect(normalized.equippedAmmo).toEqual({ id: 11212 });
    expect(normalized.quiverAmmo).toEqual({ id: 9242 });
    expect(normalized.runePouch).toEqual({ kind: 'standard', slots: [{ id: 555 }, { id: 565 }, null] });
    expect(normalized.blowpipe).toEqual({ id: 11230 });
  });

  it('uses empty fields when the stored supplies value is not an object', () => {
    expect(normalizeCombatSupplies('malformed')).toEqual({
      equippedAmmo: null,
      quiverAmmo: null,
      runePouch: null,
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'arceuus',
    });
  });
});

const STANDARD: RunePouch = { kind: 'standard', slots: [{ id: 560 }, { id: 554 }, null] };
const DIVINE: RunePouch = { kind: 'divine', slots: [{ id: 560 }, { id: 554 }, { id: 565 }, { id: 30843 }] };

describe('runePouchEqual', () => {
  it('holds for two pouches carrying the same runes in the same order', () => {
    expect(runePouchEqual(STANDARD, { kind: 'standard', slots: [{ id: 560 }, { id: 554 }, null] })).toBe(true);
    expect(runePouchEqual(null, null)).toBe(true);
  });

  it('separates a pouch from no pouch at all', () => {
    expect(runePouchEqual(STANDARD, null)).toBe(false);
    expect(runePouchEqual(null, DIVINE)).toBe(false);
  });

  it('separates the two pouch kinds even when the first three runes agree', () => {
    expect(
      runePouchEqual(
        { kind: 'standard', slots: [{ id: 560 }, { id: 554 }, { id: 565 }] },
        { kind: 'divine', slots: [{ id: 560 }, { id: 554 }, { id: 565 }, null] },
      ),
    ).toBe(false);
  });

  it('separates pouches that differ in one slot, empty included', () => {
    expect(runePouchEqual(STANDARD, { kind: 'standard', slots: [{ id: 560 }, { id: 555 }, null] })).toBe(false);
    expect(runePouchEqual(STANDARD, { kind: 'standard', slots: [{ id: 560 }, { id: 554 }, { id: 565 }] })).toBe(false);
    expect(runePouchEqual(DIVINE, { kind: 'divine', slots: [{ id: 560 }, { id: 554 }, { id: 565 }, null] })).toBe(
      false,
    );
  });

  it('is the rule combatSuppliesEqual applies to the pouch', () => {
    const base = createEmptyCombatSupplies();

    expect(combatSuppliesEqual({ ...base, runePouch: STANDARD }, { ...base, runePouch: STANDARD })).toBe(true);
    expect(combatSuppliesEqual({ ...base, runePouch: STANDARD }, { ...base, runePouch: DIVINE })).toBe(false);
    expect(combatSuppliesEqual({ ...base, runePouch: STANDARD }, base)).toBe(false);
  });
});

describe('withRunePouchSlot', () => {
  it('replaces one rune and leaves the other slots alone', () => {
    expect(withRunePouchSlot(STANDARD, 1, { id: 565 })).toEqual({
      kind: 'standard',
      slots: [{ id: 560 }, { id: 565 }, null],
    });
  });

  it('clears a slot without collapsing the pouch', () => {
    expect(withRunePouchSlot(DIVINE, 3, null)).toEqual({
      kind: 'divine',
      slots: [{ id: 560 }, { id: 554 }, { id: 565 }, null],
    });
  });

  it('keeps each kind at its own slot count', () => {
    expect(withRunePouchSlot(STANDARD, 0, { id: 566 }).slots).toHaveLength(3);
    expect(withRunePouchSlot(DIVINE, 0, { id: 566 }).slots).toHaveLength(4);
  });

  it('leaves the pouch unchanged for an index it does not have', () => {
    expect(withRunePouchSlot(STANDARD, 3, { id: 566 })).toEqual(STANDARD);
  });

  it('returns a new pouch rather than editing the one it was given', () => {
    const edited = withRunePouchSlot(STANDARD, 0, { id: 566 });

    expect(edited).not.toBe(STANDARD);
    expect(STANDARD.slots[0]).toEqual({ id: 560 });
  });
});

describe('withBlowpipeDart', () => {
  const TOXIC_BLOWPIPE = 12926;
  const BLAZING_BLOWPIPE = 28688;

  function loadout(
    blowpipe: EncounterLoadout['supplies']['blowpipe'],
    where: { weapon?: number; carried?: number },
  ): EncounterLoadout {
    const inventory = createEmptyInventory();
    if (where.carried !== undefined) inventory[5] = { id: where.carried };
    return {
      equipment: where.weapon === undefined ? {} : { weapon: where.weapon },
      inventory,
      supplies: { ...createEmptyCombatSupplies(), equippedAmmo: { id: 22947 }, blowpipe },
    };
  }

  it.each([
    ['a worn toxic blowpipe', { weapon: TOXIC_BLOWPIPE }],
    ['a worn blazing blowpipe', { weapon: BLAZING_BLOWPIPE }],
    ['a carried toxic blowpipe', { carried: TOXIC_BLOWPIPE }],
    ['a carried blazing blowpipe', { carried: BLAZING_BLOWPIPE }],
  ])('loads dragon darts into %s that names no dart', (_label, where) => {
    const result = withBlowpipeDart(loadout(null, where));

    expect(result.supplies).toEqual({ ...loadout(null, where).supplies, blowpipe: { id: 11230 } });
    expect(result.equipment).toEqual(loadout(null, where).equipment);
    expect(result.inventory).toEqual(loadout(null, where).inventory);
  });

  it.each([
    ['an atlatl dart', 28991],
    ['an arrow', 11212],
  ])('replaces %s, which no blowpipe loads, with dragon darts', (_label, itemId) => {
    expect(withBlowpipeDart(loadout({ id: itemId }, { weapon: TOXIC_BLOWPIPE })).supplies.blowpipe).toEqual({
      id: 11230,
    });
  });

  it('keeps a loadable dart, returning the loadout unchanged', () => {
    const loaded = loadout({ id: 25849 }, { carried: TOXIC_BLOWPIPE });

    expect(withBlowpipeDart(loaded)).toBe(loaded);
  });

  it.each([null, { id: 25849 }, { id: 28991 }])('leaves dart %o alone without a blowpipe', (blowpipe) => {
    const unloaded = loadout(blowpipe, { weapon: 20997, carried: 11230 });

    expect(withBlowpipeDart(unloaded)).toBe(unloaded);
  });

  it('does not edit the loadout it was given', () => {
    const original = loadout(null, { weapon: TOXIC_BLOWPIPE });

    withBlowpipeDart(original);

    expect(original.supplies.blowpipe).toBeNull();
  });
});
