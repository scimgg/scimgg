import type { HitBonusSpec, PlayerDamageApplication } from './playerAttackTypes';

/**
 * What a resolved player hit deals once its swing's multipliers apply, as `CombatSystem` applies it:
 * an accurate hit deals at least 1, then the outgoing and special-attack multipliers, each floored.
 * A miss deals what it resolved to, 0 but for an opal or pearl bolt's bonus, with no minimum. An
 * `appliedDamage` hit's damage is already dealt, so the multipliers skip it.
 * Projection and resolution both read it, so a damping encounter's floored-to-0 hit counts the same
 * in each.
 */
export function appliedPlayerHitDamage(
  hit: { readonly appliedDamage?: true },
  accuracySucceeded: boolean,
  rolledDamage: number,
  application: PlayerDamageApplication,
): number {
  const damage = accuracySucceeded ? Math.max(1, rolledDamage) : rolledDamage;
  return hit.appliedDamage === true ? damage : scalePlayerHitDamage(damage, application);
}

/**
 * The swing's multipliers on a player hit's damage, as `CombatSystem` lands it: the outgoing
 * multiplier, then the special-attack one, each floored.
 */
export function scalePlayerHitDamage(damage: number, application: PlayerDamageApplication): number {
  const outgoing = Math.max(0, Math.floor(damage * application.outgoingDamageMultiplier));
  return Math.max(0, Math.floor(outgoing * application.specialAttackDamageMultiplier));
}

/**
 * An accurate hit's damage once its bonus is decided: the roll, with the bonus added when it
 * activates, floored by that outcome's own minimum. Resolution and projection both read it.
 */
export function hitBonusDamage(bonus: HitBonusSpec, rolledDamage: number, activated: boolean): number {
  return activated
    ? Math.max(bonus.minimumDamage?.boosted ?? 0, rolledDamage + bonus.damage)
    : Math.max(bonus.minimumDamage?.plain ?? 0, rolledDamage);
}
