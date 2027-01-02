import { describe, expect, it, vi } from 'vitest';
import { createEmptyStats } from '../../../types/equipmentStats';
import type { AttackKind } from '../attackTypes';
import { ELYSIAN_SPIRIT_SHIELD_ID, JUSTICIAR_SET, reduceDamageByWornGear } from '../wornDamageReduction';

const bonuses = {
  ...createEmptyStats(),
  defenceStab: 300,
  defenceSlash: 600,
  defenceCrush: 450,
  defenceMagic: -30,
  defenceRanged: 750,
};

describe('reduceDamageByWornGear', () => {
  it.each([
    { damage: 8, roll: 0.699_999, expected: 6 },
    { damage: 8, roll: 0.7, expected: 8 },
    { damage: 1, roll: 0, expected: 0 },
  ])('leaves $expected of $damage behind an Elysian on a roll of $roll', ({ damage, roll, expected }) => {
    const player = { equipment: { shield: ELYSIAN_SPIRIT_SHIELD_ID }, equipmentStats: bonuses };
    expect(reduceDamageByWornGear(damage, player, 'magic_fire', () => roll)).toBe(expected);
  });

  // /w/Justiciar_armour: "crush defence bonus of +450, then 15% of the damage (450/3,000) is reduced".
  it.each<{ kind: AttackKind; damage: number; expected: number }>([
    { kind: 'melee_crush', damage: 40, expected: 34 },
    { kind: 'melee_stab', damage: 40, expected: 36 },
    { kind: 'melee_slash', damage: 40, expected: 32 },
    { kind: 'range_arrow', damage: 40, expected: 30 },
    { kind: 'melee_crush', damage: 1, expected: 0 }, // at least 1
    { kind: 'magic_fire', damage: 40, expected: 40 }, // a negative bonus adds nothing
    { kind: 'typeless', damage: 40, expected: 40 },
    { kind: 'melee_crush', damage: 0, expected: 0 },
  ])('leaves $expected of a $damage $kind hit behind the full Justiciar set', ({ kind, damage, expected }) => {
    const random = vi.fn(() => 0);
    expect(reduceDamageByWornGear(damage, { equipment: JUSTICIAR_SET, equipmentStats: bonuses }, kind, random)).toBe(
      expected,
    );
    expect(random).not.toHaveBeenCalled();
  });

  it('needs all three Justiciar pieces', () => {
    for (const missing of ['head', 'body', 'legs'] as const) {
      const equipment = { ...JUSTICIAR_SET, [missing]: 1 };
      expect(reduceDamageByWornGear(40, { equipment, equipmentStats: bonuses }, 'melee_crush', () => 0)).toBe(40);
    }
  });

  it('adds the Elysian reduction to the Justiciar one', () => {
    const player = { equipment: { ...JUSTICIAR_SET, shield: ELYSIAN_SPIRIT_SHIELD_ID }, equipmentStats: bonuses };
    // 15% and 25%: 40% off, not 0.85 x 0.75.
    expect(reduceDamageByWornGear(100, player, 'melee_crush', () => 0)).toBe(60);
    expect(reduceDamageByWornGear(100, player, 'melee_crush', () => 0.7)).toBe(85);
  });
});
