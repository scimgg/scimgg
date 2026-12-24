import type { EffectOp } from '../../../../data/itemEffects';
import type { Raid } from '../../../../types/raid';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { useSpecialAttack as spendSpecialAttackEnergy } from '../../../timers';
import { specialEnergyCost } from './energyCost';
import { getSpecialAttackDef } from './registry';
import type { SpecialAttackDef } from './types';

/** The game message for a raid-only special used anywhere else (/w/Keris_partisan_of_the_sun, rev 15314679). */
const OUTSIDE_RAID_MESSAGES: Readonly<Record<Raid, string>> = {
  tombs_of_amascut: 'This special attack can only be used within the Tombs of Amascut.',
};

/**
 * Tumeken's Light (/w/Keris_partisan_of_the_sun, rev 15314679; /w/Special_attacks, rev 15421099): heals to
 * full and overheals up to 20% of base Hitpoints, cures poison and venom, and fully restores run energy
 * and every drained stat except Prayer. No immunity is given for the cure, so none is granted.
 */
export const TUMEKENS_LIGHT_EFFECTS: readonly EffectOp[] = [
  { op: 'heal_full', overhealPercent: 0.2, overhealFlat: 0 },
  { op: 'cure_venom', immunitySteps: 0 },
  { op: 'restore_all_stats', formula: 'full' },
  { op: 'restore_run', amount: 10000 },
];

/** What decides whether an instant special goes off, beside the weapon. */
export interface InstantSpecialContext {
  readonly energyCostMultiplier?: number;
  readonly raid?: Raid;
  /** Infinite Prayer: a special's prayer cost is neither needed nor spent. */
  readonly infinitePrayer?: boolean;
}

export type InstantSpecialActivation =
  | {
      readonly activated: true;
      readonly effect: NonNullable<SpecialAttackDef['instantEffect']>;
      readonly specialAttack: PlayerActor['specialAttack'];
      readonly prayerCost: number;
      /** What the player plays, when known. */
      readonly visual?: { readonly spotAnimId: number; readonly sequenceId?: number };
    }
  | { readonly activated: false; readonly specialAttack: PlayerActor['specialAttack']; readonly message?: string };

/**
 * Shared, non-mutating decision for execution and input prediction: null when the weapon has no instant
 * special, otherwise whether the click sets it off and what it costs. A refusal spends nothing.
 */
export function resolveInstantSpecialActivation(
  weaponId: number | undefined,
  player: Pick<PlayerActor, 'specialAttack' | 'activeEffects'> & {
    readonly prayerState: Pick<PlayerActor['prayerState'], 'points'>;
  },
  tick: number,
  context: InstantSpecialContext = {},
): InstantSpecialActivation | null {
  const definition = weaponId === undefined ? undefined : getSpecialAttackDef(weaponId);
  if (definition?.instantEffect === undefined) return null;
  const { specialAttack } = player;
  if (definition.raid !== undefined && definition.raid !== context.raid) {
    return { activated: false, specialAttack, message: OUTSIDE_RAID_MESSAGES[definition.raid] };
  }
  const prayerCost = context.infinitePrayer === true ? 0 : (definition.prayerCost ?? 0);
  if (player.prayerState.points < prayerCost) return { activated: false, specialAttack };
  const spent = spendSpecialAttackEnergy(
    specialAttack,
    specialEnergyCost(definition.energyCost ?? 100, context.energyCostMultiplier, player.activeEffects, tick),
  );
  return spent === null
    ? { activated: false, specialAttack }
    : {
        activated: true,
        effect: definition.instantEffect,
        specialAttack: spent,
        prayerCost,
        ...(definition.graphicId === undefined
          ? {}
          : { visual: { spotAnimId: definition.graphicId, sequenceId: definition.animationId } }),
      };
}

/**
 * Take the special toggle as an instant special's click, spending its energy; null when the weapon has
 * none. The engine applies what reaches past the player's own bar (`SimulationEngine.applySpecialAttackToggle`):
 * the prayer cost, Tumeken's Light and a refusal's message.
 */
export function activateInstantSpecial(
  player: PlayerActor,
  tick: number,
  context: InstantSpecialContext = {},
): InstantSpecialActivation | null {
  const activation = resolveInstantSpecialActivation(player.equipment.weapon, player, tick, context);
  if (activation === null) return null;
  player.isSpecialAttackActive = false;
  player.specialAttack = activation.specialAttack;
  if (activation.activated && activation.effect === 'powerOfDeath') {
    // /w/Staff_of_the_dead#Special_attack: one minute, no attack and no stacking reduction.
    player.powerOfDeathUntilTick = tick + 100;
  }
  return activation;
}

export function hasPowerOfDeathStaff(player: PlayerActor): boolean {
  return (
    player.equipment.weapon !== undefined &&
    getSpecialAttackDef(player.equipment.weapon)?.instantEffect === 'powerOfDeath'
  );
}

export function powerOfDeathMeleeMultiplier(player: PlayerActor, tick: number): number {
  return tick < (player.powerOfDeathUntilTick ?? 0) && hasPowerOfDeathStaff(player) ? 0.5 : 1;
}

export function endPowerOfDeathOnDamage(player: PlayerActor, damage: number): void {
  if (damage > 0 && !hasPowerOfDeathStaff(player)) player.powerOfDeathUntilTick = undefined;
}
