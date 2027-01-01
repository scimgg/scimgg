import { describe, expect, it } from 'vitest';
import { createOlmHeadActor, createOlmLeftClawActor, createOlmRightClawActor } from '../../npcs/olm/actors';
import type { Coordinate } from '../../types/simulation';
import {
  applyMonsterStatOverrideToFormulaStats,
  getMonsterFormulaStats,
  getMonsterName,
  requireMonsterFormulaStats,
} from '../monsterData';
import monsters from '../osrs/monsters.json';

describe('monsterData', () => {
  it.each([
    [7706, 'TzKal-Zuk'],
    [7703, 'Jal-Zek'],
    [7702, 'Jal-Xil'],
    [7704, 'JalTok-Jad'],
    [7705, 'Yt-HurKot'],
    [12166, 'Duke Sucellus'],
    [12191, 'Duke Sucellus'],
    [14176, 'Yama'],
  ])('returns the monster name when NPC id %i is known', (npcId, name) => {
    const result = getMonsterName(npcId);

    expect(result).toBe(name);
  });

  it('returns undefined when the monster name has an unknown NPC id', () => {
    const result = getMonsterName(-1);

    expect(result).toBeUndefined();
  });

  it('selects versioned formula stats explicitly for duplicate NPC ids', () => {
    expect(getMonsterFormulaStats(14176, 'Phase 3')?.defensive).toEqual({
      stab: 135,
      slash: 108,
      crush: 449,
      rangedLight: 449,
      rangedStandard: 297,
      rangedHeavy: 449,
      magic: 81,
    });
  });

  it('applies every ranged defence an encounter override names, keeping the rest from the dataset', () => {
    const base = getMonsterFormulaStats(14176, 'Phase 3');

    const restatted = applyMonsterStatOverrideToFormulaStats(base, {
      defensive: { light: 1, heavy: 3 },
      skills: { def: 247 },
    });

    expect(restatted?.defensive).toEqual({
      stab: 135,
      slash: 108,
      crush: 449,
      rangedLight: 1,
      rangedStandard: 297,
      rangedHeavy: 3,
      magic: 81,
    });
    expect(restatted?.levels.defence).toBe(247);
    expect(applyMonsterStatOverrideToFormulaStats(base, { defensive: { standard: 2 } })?.defensive).toMatchObject({
      rangedLight: 449,
      rangedStandard: 2,
      rangedHeavy: 449,
    });
  });

  it('carries the elemental weakness through an encounter restat, and omits it for a monster without one', () => {
    const restatted = applyMonsterStatOverrideToFormulaStats(getMonsterFormulaStats(14176, 'Phase 3'), {
      skills: { def: 247, magic: 1 },
      defensive: { magic: 0 },
    });

    expect(restatted?.elementalWeakness).toEqual({ element: 'water', percent: 50 });
    expect(getMonsterFormulaStats(12821)).not.toHaveProperty('elementalWeakness');
  });

  // The rows of one id come in no particular order, so a lookup without a version would take any delve's.
  it("carries each Doom of Mokhaiotl form's delve 8 version", () => {
    const row = (id: number) => {
      const { levels, attackSpeed } = monsters.find((m) => m.ids.includes(id) && m.version === 'Delve 8')!;
      return { hitpoints: levels.hitpoints, attackSpeed };
    };
    expect(row(14707)).toEqual({ hitpoints: 675, attackSpeed: 4 });
    expect(row(14708)).toEqual({ hitpoints: 675, attackSpeed: 6 });
    expect(row(14709)).toEqual({ hitpoints: 675, attackSpeed: 6 });
  });

  it('fails on a version the data does not have instead of falling back to another', () => {
    expect(() => requireMonsterFormulaStats(11762, 'Delve 8')).toThrow('NPC 11762 (Delve 8)');
  });

  it('gives Great Olm parts xerician + dragon attributes and 50% earth elemental weakness', () => {
    for (const npcId of [7553, 7554, 7555]) {
      expect(getMonsterFormulaStats(npcId)).toMatchObject({
        attributes: ['dragon', 'xerician'],
        elementalWeakness: { element: 'earth', percent: 50 },
      });
    }
  });

  // Each Olm page lists Normal and Challenge Mode under the same ids, and the head's Challenge
  // Mode row comes first, so the actors must name the Normal version (/w/Great_Olm infoboxes).
  it('builds the Great Olm actors from the Normal rows, not Challenge Mode', () => {
    const options = { position: [32, 44] as Coordinate, facingAngle: 512, addedTick: 0 };
    expect(getMonsterFormulaStats(7554)?.levels.defence).toBe(225);
    expect(createOlmHeadActor(options).formulaStats?.levels).toEqual({
      attack: 250,
      strength: 250,
      defence: 150,
      ranged: 250,
      magic: 250,
    });
    expect(createOlmLeftClawActor(options).formulaStats?.levels).toMatchObject({ defence: 175, magic: 175 });
    expect(createOlmRightClawActor(options).formulaStats?.levels).toMatchObject({ defence: 175, magic: 87 });
  });
});
