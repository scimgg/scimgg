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

  // The infobox's `assigned by` (/w/Slayer_task): the masters who assign a task covering it. /w/Boss_Slayer
  // (rev 15412874) names the Doom of Mokhaiotl, Sol Heredit, Yama and all raids as never covered.
  it.each([
    ['Zulrah', [2042, 2043, 2044], true],
    ['Snakeling', [2045, 2046], undefined],
    ['General Graardor (Bosses) and his sergeants (Goblins)', [2215, 2216, 2217, 2218], true],
    ['the Inferno (TzHaar)', [7691, 7692, 7693, 7694, 7695, 7696, 7697, 7702, 7703, 7704, 7705, 7706, 7708], true],
    ['Great Olm', [7553, 7554, 7555], undefined],
    ['the Theatre of Blood', [8340, 8388, 8372, 8374, 8381, 8382, 8383, 8384, 8385], undefined],
    ["Tumeken's Warden", [11762], undefined],
    ['the Fortis Colosseum', [12810, 12811, 12812, 12814, 12815, 12816, 12817, 12818, 12819, 12821], undefined],
    ['Yama and his void flares', [14176, 14179], undefined],
    ['the Doom of Mokhaiotl', [14707, 14708, 14709], undefined],
  ])('gives %s its Slayer task eligibility', (_name, npcIds, eligible) => {
    for (const npcId of npcIds) expect(requireMonsterFormulaStats(npcId).slayerTaskEligible).toBe(eligible);
  });

  it('names every monster immune to thralls', () => {
    const immune = monsters.filter((monster) => monster.immunities.thrall).map((monster) => monster.name);
    expect(new Set(immune)).toEqual(new Set(['Duke Sucellus', 'Sol Heredit', 'Doom of Mokhaiotl (Shielded)']));
    expect(requireMonsterFormulaStats(12821).immuneToThralls).toBe(true);
    expect(requireMonsterFormulaStats(14176)).not.toHaveProperty('immuneToThralls');
  });

  // A sync that reads the wiki's "Poison" as 0 would let these take venom.
  it('keeps the NPCs that turn venom into poison apart from those without resistance', () => {
    const converts = (stats: ReturnType<typeof getMonsterFormulaStats>) => stats?.venomResistance;
    expect(converts(getMonsterFormulaStats(12191, { hitpoints: 1697 }))).toBe('Poison'); // Awakened Duke
    expect(converts(getMonsterFormulaStats(12214, 'Awakened'))).toBe('Poison'); // the Leviathan
    for (const npcId of [14707, 14709]) expect(converts(getMonsterFormulaStats(npcId, 'Delve 8'))).toBe('Poison');
    expect(converts(getMonsterFormulaStats(14708, 'Delve 8'))).toBe(100);
    expect(converts(getMonsterFormulaStats(2216))).toBe(0);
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
