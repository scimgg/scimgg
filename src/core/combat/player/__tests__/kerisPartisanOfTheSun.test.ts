import { describe, expect, it } from 'vitest';
import { YamaEncounter } from '../../../../encounters/yamaP3/YamaEncounter';
import type { Raid } from '../../../../types/raid';
import type { EncounterEngineRules } from '../../../encounters/types';
import { SimulationEngine } from '../../../SimulationEngine';
import { selectPlayerAttackProfile } from '../playerAttackProfileSelection';

const SUN_KERIS = 27291;
const TOMBS: Raid = 'tombs_of_amascut';

class RuledEncounter extends YamaEncounter {
  constructor(private readonly rules: EncounterEngineRules) {
    super();
  }
  override getEngineRules(): EncounterEngineRules {
    return this.rules;
  }
}

function accuracyStages(hp: number, raid: Raid | undefined, weaponId = SUN_KERIS) {
  const profile = selectPlayerAttackProfile({
    weaponId,
    formulaStyle: 'melee_stab',
    targetSize: 5,
    isSpecialAttack: false,
    targetCurrentHp: hp,
    targetMaxHp: 400,
    raid,
  });
  if (profile?.kind !== 'singleHit' || profile.hit.accuracy.kind !== 'standard') throw new Error('unexpected profile');
  return profile.hit.accuracy.attackRollStages ?? [];
}

describe('Keris partisan of the sun', () => {
  it('has 25% more accuracy only in the Tombs, against a target under 25% health', () => {
    expect(accuracyStages(99, TOMBS)).toEqual([{ numerator: 5, denominator: 4 }]);
    expect(accuracyStages(100, TOMBS)).toEqual([]);
    expect(accuracyStages(99, undefined)).toEqual([]);
    expect(accuracyStages(99, TOMBS, 22324)).toEqual([]);
  });

  /** Kills a 1 HP target with a swing that always lands, and returns the player after the hit. */
  function kill(
    rules: EncounterEngineRules,
    { hp, prayer, weapon = SUN_KERIS }: { hp: number; prayer: number; weapon?: number },
  ) {
    const engine = new SimulationEngine({
      encounter: new RuledEncounter({ ...rules, playerAttackAlwaysAccurate: () => true, playerMinimumHit: () => 1 }),
      startPos: [31, 37],
    });
    engine.setMechanicsConfig({ yamaMageRange: false, waves: false, fireballs: false, voidFlares: false });
    engine.setEquipment({ weapon });
    const player = engine['worldState'].getPlayer()!;
    const target = engine['worldState'].getNpcs()[0];
    target.vitals.hp = 1;
    player.position = [target.position[0] - 1, target.position[1]];
    player.vitals.hp = hp;
    player.stats.hitpoints.current = hp;
    player.prayerState.points = prayer;
    player.stats.prayer.current = prayer;
    engine.setAttackTarget(target.id);
    for (let tick = 0; tick < 4 && target.vitals.hp > 0; tick++) engine.advanceTick(player.position);
    expect(target.vitals.hp).toBe(0);
    return { hp: player.vitals.hp, prayer: player.prayerState.points };
  }

  it.each([
    ['heals 12 for 5 prayer', { raid: TOMBS }, { hp: 50, prayer: 60 }, { hp: 62, prayer: 55 }],
    ['overheals to at most 12 above base', { raid: TOMBS }, { hp: 105, prayer: 60 }, { hp: 111, prayer: 55 }],
    ['spends nothing with nothing to heal', { raid: TOMBS }, { hp: 115, prayer: 60 }, { hp: 115, prayer: 60 }],
    ['does nothing under 5 prayer', { raid: TOMBS }, { hp: 50, prayer: 4 }, { hp: 50, prayer: 4 }],
    ['does nothing outside the Tombs', {}, { hp: 50, prayer: 60 }, { hp: 50, prayer: 60 }],
    [
      'does nothing with another weapon',
      { raid: TOMBS },
      { hp: 50, prayer: 60, weapon: 22324 },
      { hp: 50, prayer: 60 },
    ],
  ] as const)('on a kill %s', (_, rules, before, after) => {
    expect(kill(rules, before)).toEqual(after);
  });
});
