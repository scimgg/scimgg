import type { Raid } from '../../../types/raid';
import type { FormulaRatio } from '../playerAttackProfiles';
import type { OnKillEffect } from './specialAttacks/types';

/**
 * The Keris partisan of the sun's two passives, which "only apply within the Tombs of Amascut"
 * (/w/Keris_partisan_of_the_sun, rev 15314679). Its special is Tumeken's Light (`instantSpecial.ts`).
 */
export const KERIS_PARTISAN_OF_THE_SUN_ID = 27291;
const RAID: Raid = 'tombs_of_amascut';

/** "a 25% increase to accuracy for targets with less than 25% health". */
const LOW_HEALTH_ACCURACY: FormulaRatio = { numerator: 5, denominator: 4 };

/**
 * "healing the player for 12 Hitpoints upon killing a target at the cost of 5 prayer points; this effect
 * can overheal players up to 12 Hitpoints above their base Hitpoints level".
 */
const KILL_HEAL: OnKillEffect = { heal: { amount: 12, maxOverheal: 12, prayerCost: 5 } };

export function kerisSunLowHealthAccuracy(attack: {
  readonly weaponId: number | undefined;
  readonly raid?: Raid | undefined;
  readonly targetCurrentHp?: number | undefined;
  readonly targetMaxHp?: number | undefined;
}): FormulaRatio | null {
  const { targetCurrentHp, targetMaxHp } = attack;
  if (attack.weaponId !== KERIS_PARTISAN_OF_THE_SUN_ID || attack.raid !== RAID) return null;
  if (targetCurrentHp === undefined || targetMaxHp === undefined) return null;
  return targetCurrentHp * 4 < targetMaxHp ? LOW_HEALTH_ACCURACY : null;
}

export function kerisSunKillHeal(weaponId: number | undefined, raid: Raid | undefined): OnKillEffect | undefined {
  return weaponId === KERIS_PARTISAN_OF_THE_SUN_ID && raid === RAID ? KILL_HEAL : undefined;
}
