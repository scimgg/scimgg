import { describe, expect, it, vi } from 'vitest';
import { YamaEncounter } from '../../../../encounters/yamaP3/YamaEncounter';
import { SimulationEngine } from '../../../SimulationEngine';
import { getMeleeWeaponPoisonSeverity, MELEE_WEAPON_POISON_CHANCE, rollMeleeWeaponPoison } from '../weaponPoison';

describe('melee weapon poison', () => {
  // /w/Poison § Weapon poisoning: melee severities 20, 25 and 30.
  it.each([
    [1231, 20],
    [5680, 25],
    [5698, 30],
    [8874, 20],
    [8876, 25],
    [8878, 30],
  ])('poisons with weapon %i at severity %i', (weaponId, severity) => {
    expect(getMeleeWeaponPoisonSeverity(weaponId)).toBe(severity);
    expect(rollMeleeWeaponPoison(weaponId, () => 0)).toEqual({ effect: 'poison', severity });
  });

  it('lands one hit in four: a roll below 1/4', () => {
    expect(MELEE_WEAPON_POISON_CHANCE).toBe(1 / 4);
    expect(rollMeleeWeaponPoison(5698, () => 0.249)).toBeDefined();
    expect(rollMeleeWeaponPoison(5698, () => 0.25)).toBeUndefined();
  });

  it('never draws a roll for an unpoisoned weapon', () => {
    const random = vi.fn(() => 0);
    for (const weaponId of [undefined, 1215, 8872, 4151]) {
      expect(rollMeleeWeaponPoison(weaponId, random)).toBeUndefined();
    }
    expect(random).not.toHaveBeenCalled();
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
    for (let tick = 0; tick < 20; tick += 1) engine.advanceTick(engine.getState().playerPosition);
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
