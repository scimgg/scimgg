import type { TargetHitResolution } from './CombatSystem';
import type { HitBonusSpec, PlannedHit, PlayerDamageApplication } from './playerAttackTypes';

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
 * {@link appliedPlayerHitDamage} after the target's own rule (`PlayerDamageApplication.resolveTargetHit`), in
 * `CombatSystem`'s order, and whether the hit lands a drain that needs damage. A hit absorbed as healing deals 0.
 * Projection and resolution both read it, so a target that takes a third of a hit counts the same in each.
 */
export function landedPlayerHit(
  hit: Pick<PlannedHit, 'style' | 'attackKind' | 'impactDelayTicks' | 'appliedDamage'>,
  accuracySucceeded: boolean,
  rolledDamage: number,
  application: PlayerDamageApplication,
): { readonly damage: number; readonly drains: boolean } {
  const applied = appliedPlayerHitDamage(hit, accuracySucceeded, rolledDamage, application);
  const resolution = application.resolveTargetHit?.({
    style: hit.style,
    attackKind: hit.attackKind,
    impactDelayTicks: hit.impactDelayTicks,
    damage: applied,
    accurate: accuracySucceeded,
  });
  if (resolution === undefined) return { damage: applied, drains: applied > 0 };
  const damage = resolvedHitDamage(resolution);
  return { damage, drains: damage > 0 && !(resolution.kind === 'damage' && resolution.blockStatDrains === true) };
}

/** The damage a target's rule leaves a hit: none when it absorbs the hit as healing. */
export function resolvedHitDamage(resolution: TargetHitResolution): number {
  return resolution.kind === 'heal' ? 0 : nonNegativeDamage(resolution.damage);
}

/** A damage amount as a hit can deal it: whole, and 0 when negative or not finite. */
export function nonNegativeDamage(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Far above a product's floating-point error and far below the finest step a multiplier can give a whole damage. */
const MULTIPLIER_TOLERANCE = 1e-9;

/** `damage * multiplier` floored, where 100 x 1.13 is 113 though it multiplies out to 112.99999999999999. */
function floorScaled(damage: number, multiplier: number): number {
  return Math.max(0, Math.floor(damage * multiplier + MULTIPLIER_TOLERANCE));
}

/**
 * The swing's multipliers on a player hit's damage, as `CombatSystem` lands it: the outgoing
 * multiplier, then the special-attack one, each floored.
 */
export function scalePlayerHitDamage(damage: number, application: PlayerDamageApplication): number {
  return floorScaled(
    floorScaled(damage, application.outgoingDamageMultiplier),
    application.specialAttackDamageMultiplier,
  );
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
