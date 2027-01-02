import type { EquipmentStats } from '../../types/equipmentStats';
import type { PlayerActor } from '../actors/PlayerActor';
import type { AttackKind } from './attackTypes';

export const ELYSIAN_SPIRIT_SHIELD_ID = 12817;
/** Justiciar faceguard, chestguard and legguards. */
export const JUSTICIAR_SET = { head: 22326, body: 22327, legs: 22328 } as const;

const ELYSIAN_PROC_CHANCE = 0.7;
/** Reductions are counted in 3,000ths, the Justiciar set's own scale. */
const WHOLE_HIT = 3000;
const ELYSIAN_REDUCTION = WHOLE_HIT / 4;

/**
 * What an NPC's hit deals through the Elysian spirit shield and the Justiciar set, which add up.
 *
 * Justiciar (/w/Justiciar_armour, full set only): "If the enemy was using a crush-based attack and the player has a
 * crush defence bonus of +450, then 15% of the damage (450/3,000) is reduced", by at least 1. Typeless damage is not
 * reduced, and a negative bonus does not add damage. Simulator choices: the damage left is floored, as the Elysian's
 * is, which takes at least 1 off; and a bonus of 0 or less takes nothing off.
 *
 * `defenceKind` names the defence bonus the attack meets. `random` is drawn from for an Elysian only.
 */
export function reduceDamageByWornGear(
  damage: number,
  player: Pick<PlayerActor, 'equipment' | 'equipmentStats'>,
  defenceKind: AttackKind,
  random: () => number,
): number {
  if (damage <= 0) return damage;
  const elysian = player.equipment.shield === ELYSIAN_SPIRIT_SHIELD_ID && random() < ELYSIAN_PROC_CHANCE;
  const reduction = (elysian ? ELYSIAN_REDUCTION : 0) + justiciarReduction(player, defenceKind);
  return Math.floor((damage * Math.max(0, WHOLE_HIT - reduction)) / WHOLE_HIT);
}

function justiciarReduction(
  { equipment, equipmentStats }: Pick<PlayerActor, 'equipment' | 'equipmentStats'>,
  defenceKind: AttackKind,
): number {
  const { head, body, legs } = JUSTICIAR_SET;
  if (equipment.head !== head || equipment.body !== body || equipment.legs !== legs) return 0;
  return Math.max(0, defenceBonusAgainst(defenceKind, equipmentStats));
}

function defenceBonusAgainst(kind: AttackKind, stats: Readonly<EquipmentStats>): number {
  switch (kind) {
    case 'melee_stab':
      return stats.defenceStab;
    case 'melee_slash':
      return stats.defenceSlash;
    case 'melee_crush':
      return stats.defenceCrush;
    case 'range_arrow':
    case 'range_shadow':
      return stats.defenceRanged;
    case 'magic_fire':
    case 'magic_shadow':
    case 'magic_air':
    case 'magic_water':
      return stats.defenceMagic;
    case 'typeless':
      return 0;
    default:
      return kind satisfies never;
  }
}
