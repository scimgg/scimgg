import { describe, expect, it, vi } from 'vitest';
import { requireMonsterFormulaStats } from '../../../../data/monsterData';
import { YamaEncounter } from '../../../../encounters/yamaP3/YamaEncounter';
import type { NpcFormulaStats } from '../../../actors/types';
import { VENOM_THRESHOLD } from '../../../poison';
import { SimulationEngine } from '../../../SimulationEngine';
import { getMeleeWeaponPoisonSeverity, MELEE_WEAPON_POISON_CHANCE, rollWeaponPoison } from '../weaponPoison';

function targetWith(venomResistance: NpcFormulaStats['venomResistance']) {
  return { formulaStats: { ...requireMonsterFormulaStats(2216), venomResistance } };
}

function rollWith(weapon: number | undefined, melee: boolean, random: () => number) {
  return rollWeaponPoison({ equipment: { weapon }, target: targetWith(0), melee, random });
}

describe('weapon poison', () => {
  // /w/Poison § Weapon poisoning: melee severities 20, 25 and 30.
  it.each([
    [1231, 20],
    [5680, 25],
    [5698, 30],
    [8874, 20],
    [8876, 25],
    [8878, 30],
    [13267, 20],
    [13269, 25],
    [13271, 30],
    // The abyssal tentacle, "a 25% chance of inflicting poison starting at 4".
    [12006, 20],
    [26484, 20],
  ])('poisons with weapon %i at severity %i', (weaponId, severity) => {
    expect(getMeleeWeaponPoisonSeverity(weaponId)).toBe(severity);
    expect(rollWith(weaponId, true, () => 0)).toEqual({ effect: 'poison', severity });
  });

  it('lands one hit in four: a roll below 1/4', () => {
    expect(MELEE_WEAPON_POISON_CHANCE).toBe(1 / 4);
    expect(rollWith(5698, true, () => 0.249)).toBeDefined();
    expect(rollWith(5698, true, () => 0.25)).toBeUndefined();
  });

  it('never draws a roll for an unpoisoned weapon', () => {
    const random = vi.fn(() => 0);
    for (const weaponId of [undefined, 1215, 8872, 4151]) {
      expect(rollWith(weaponId, true, random)).toBeUndefined();
    }
    // A manual cast with a poisoned dagger in hand is not its hit.
    expect(rollWith(5698, false, random)).toBeUndefined();
    expect(random).not.toHaveBeenCalled();
  });

  // /w/Toxic_blowpipe: 25% "with attacks or manually-cast combat spells", 100% with a serpentine helm. Recorded
  // without one where venom turns into poison: about one damaging hit in ten.
  it.each([
    { target: 'takes venom', venomResistance: 0, chance: 0.25 },
    { target: 'turns venom into poison', venomResistance: 'Poison', chance: 0.1 },
  ] as const)('envenoms a target that $target at $chance, and always with a serpentine helm', (row) => {
    const target = targetWith(row.venomResistance);
    for (const weapon of [12926, 28688]) {
      const roll = (random: number, head?: number) =>
        rollWeaponPoison({ equipment: { weapon, head }, target, melee: false, random: () => random });
      const venom = { effect: 'poison', severity: VENOM_THRESHOLD };
      expect(roll(row.chance - 0.001)).toEqual(venom);
      expect(roll(row.chance)).toBeUndefined();
      for (const head of [12931, 13197, 13199]) expect(roll(0.999, head)).toEqual(venom);
    }
  });
});

describe('a poisoned dagger in combat', () => {
  function fight(weapon: number) {
    // Every roll 0: each hit lands for the minimum 1, and each poison roll succeeds.
    const engine = new SimulationEngine({
      encounter: new YamaEncounter(),
      startPos: [31, 37],
      combatRandom: () => 0,
    });
    engine.setMechanicsConfig({
      yamaMageRange: false,
      yamaMelee: false,
      waves: false,
      fireballs: false,
      voidFlares: false,
      infiniteHealth: true,
    });
    const target = engine['worldState'].getNpcs()[0];
    if (target?.formulaStats === undefined) throw new Error('Expected the fixture NPC');
    // Yama is poison-immune in the shipped data; the poison itself is what is under test here.
    target.formulaStats = { ...target.formulaStats, poisonResistance: 0 };
    engine.setEquipment({ weapon });
    engine.setAttackTarget(target.id);
    for (let tick = 0; tick < 20; tick += 1) engine.advanceTick(engine.playerPosition);
    return target;
  }

  it('poisons the target on a damaging hit, at the weapon poison(++) severity', () => {
    const target = fight(5698);
    expect(target.lastDamagedBy).toBe('player');
    expect(target.poison).toMatchObject({ sourceId: 'player' });
    expect(target.poison?.severity).toBeGreaterThan(25);
    expect(target.poison?.severity).toBeLessThanOrEqual(30);
  });

  it('leaves the unpoisoned dagger without poison', () => {
    const target = fight(1215);
    expect(target.lastDamagedBy).toBe('player');
    expect(target.poison).toBeUndefined();
  });
});
