import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import type { FormulaRatio } from '../playerAttackProfiles';

/**
 * Zorya's flow, Zorya's tome's special attack, per /w/Zorya's_tome § Special attack: +150% accuracy and
 * +60% damage, and a successful hit gives the tome's next three attacks the same increases at 2 ticks
 * each instead of 3. A special cast with attacks stored doubles both increases. At most five are
 * stored, for 30 seconds, through weapon switches; each one used restarts the 30 seconds. The player's
 * own teleports clear them, which no encounter has; being moved to Zuk does not (user-confirmed), so
 * no scripted teleport does.
 *
 * Recorded (the game's own count, varp 5926, through 13 specials and 46 casts): a special spends one
 * of the stored attacks like any other cast, hit or miss, and takes 2 ticks when it does. One that
 * missed with three stored left two, and three that hit with two stored left four. Two
 * that land in a row leave five (user-confirmed).
 * docs/research/fractured-archive-weapons.md.
 */
export const ZORYAS_TOME_ID = 34725;
export const ZORYAS_FLOW_ATTACK_SPEED = 2;
const ATTACKS_PER_HIT = 3;
const MAX_ATTACKS = 5;
/** 30 seconds. */
const DURATION_TICKS = 50;

/** +150% accuracy: the attack roll times 2.5. */
export const ZORYAS_FLOW_ACCURACY: FormulaRatio = { numerator: 5, denominator: 2 };
/** +60% damage: the max hit times 1.6. */
export const ZORYAS_FLOW_DAMAGE: FormulaRatio = { numerator: 8, denominator: 5 };
/** A special cast while empowered: +300% accuracy and +120% damage. */
export const ZORYAS_FLOW_STACKED_ACCURACY: FormulaRatio = { numerator: 4, denominator: 1 };
export const ZORYAS_FLOW_STACKED_DAMAGE: FormulaRatio = { numerator: 11, denominator: 5 };

/** Absent on the player while no empowered attack is stored. */
export interface ZoryasFlowState {
  /** Empowered attacks stored, 1 to 5. */
  readonly attacks: number;
  /** First tick on which they are gone. */
  readonly expiresTick: number;
}

export function isZoryasTome(weaponId: number | undefined): boolean {
  return weaponId !== undefined && getEquipmentCombatBaseId(weaponId) === ZORYAS_TOME_ID;
}

/** Whether an attack with this weapon is empowered. */
export function isZoryasFlowAttack(weaponId: number | undefined, state: ZoryasFlowState | undefined): boolean {
  return state !== undefined && isZoryasTome(weaponId);
}

/**
 * The state after a tome attack on `tick`. Run it after the attack's damage is rolled, so a special
 * never boosts itself. `successful` is an accurate roll, even one that deals 0 (/w/Successful_hit).
 */
export function afterZoryasTomeAttack(
  state: ZoryasFlowState | undefined,
  tick: number,
  attack: { readonly isSpecialAttack: boolean; readonly successful: boolean },
): ZoryasFlowState | undefined {
  const left = Math.max(0, (state?.attacks ?? 0) - 1);
  const attacks = attack.isSpecialAttack && attack.successful ? Math.min(MAX_ATTACKS, left + ATTACKS_PER_HIT) : left;
  return attacks === 0 ? undefined : { attacks, expiresTick: tick + DURATION_TICKS };
}

/** Drops the stored attacks once their 30 seconds are up; run before the tick's attacks. */
export function tickZoryasFlowExpiry(state: ZoryasFlowState | undefined, tick: number): ZoryasFlowState | undefined {
  return state === undefined || tick < state.expiresTick ? state : undefined;
}
