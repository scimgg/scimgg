import type { AutocastSpellInfo } from '../../../types/attackStyles';
import type { PlayerActor } from '../../actors/PlayerActor';
import type { WeaponMotion } from '../../events/types';
import type { CombatFormulaStyle } from '../formulas';
import { calculateHitDelay, calculateProjectileEndTime, hitDelayFromEndTime, PROJ_ANIM_TIMINGS } from '../hitDelay';
import { getHitDelayModel, getProjectileTiming } from '../weaponCombatData';
import { isAscensionCrossbows, nextAscensionCrossbowSide } from './ascensionCrossbows';
import { obligatorMotion } from './obligator';
import type { SpecialAttackDef } from './specialAttacks/types';
import { isZoryasFlowAttack } from './zoryasFlow';

/** The motion of the weapon's next attack, for the weapons that alternate or have more than one; not a manual cast's. */
export function weaponAttackMotion(
  player: Pick<PlayerActor, 'equipment' | 'selectedAttackStyleIndex' | 'ascensionCrossbowSide' | 'zoryasFlow'>,
  formulaStyle: CombatFormulaStyle,
  isSpecialAttack: boolean,
): WeaponMotion | undefined {
  if (isAscensionCrossbows(player.equipment.weapon) && formulaStyle === 'ranged') {
    return nextAscensionCrossbowSide(player.ascensionCrossbowSide);
  }
  if (formulaStyle.startsWith('melee_')) {
    return obligatorMotion(player.equipment.weapon, player.selectedAttackStyleIndex);
  }
  return !isSpecialAttack && isZoryasFlowAttack(player.equipment.weapon, player.zoryasFlow) ? 'empowered' : undefined;
}

export interface PlayerAttackImpact {
  readonly impactDelayTicks: number;
  /** When the weapon's own projectile lands, for a ricochet; absent for a spell or an attack without one. */
  readonly projectileEndCycles?: number;
}

/**
 * When an attack launched now lands. The attack and the DPS projection both read it, so a rule that depends on the
 * tick a hit lands on (`EncounterEngineRules.resolveTargetHitDamage`) says the same of each.
 */
export function playerAttackImpact(input: {
  readonly weaponId: number | undefined;
  readonly formulaStyle: CombatFormulaStyle;
  /** Chebyshev tiles to the target's nearest tile. */
  readonly distance: number;
  /** The spell cast, whose own timing replaces the weapon's. */
  readonly timingSpell: Pick<AutocastSpellInfo, 'fixedHitDelay'> | null;
  readonly weaponMotion: WeaponMotion | undefined;
  /** The special that fires, if any. */
  readonly special?: Pick<SpecialAttackDef, 'hitDelayTicks'>;
}): PlayerAttackImpact {
  const { weaponId, distance, timingSpell, special } = input;
  if (timingSpell !== null) {
    return {
      impactDelayTicks:
        timingSpell.fixedHitDelay ??
        hitDelayFromEndTime(calculateProjectileEndTime(PROJ_ANIM_TIMINGS.magic_spell, distance)),
    };
  }
  if (special?.hitDelayTicks !== undefined) return { impactDelayTicks: special.hitDelayTicks };
  const timing = getProjectileTiming(weaponId, special !== undefined, input.weaponMotion);
  if (timing === undefined) {
    return { impactDelayTicks: calculateHitDelay(getHitDelayModel(weaponId, input.formulaStyle), distance) };
  }
  const projectileEndCycles = calculateProjectileEndTime(timing, distance);
  return { impactDelayTicks: hitDelayFromEndTime(projectileEndCycles), projectileEndCycles };
}
