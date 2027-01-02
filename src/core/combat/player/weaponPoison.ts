import { isBlowpipe } from '../../../data/blowpipeDarts';
import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import type { NpcActor } from '../../actors/NpcActor';
import { VENOM_THRESHOLD } from '../../poison';
import { turnsVenomIntoPoison } from '../npcPoison';
import type { SpecialAttackEffect } from './specialAttacks/types';

/**
 * Weapon poison on a melee hit (/w/Poison § Weapon poisoning, rev 15409179): "The chances of
 * inflicting poison are 1/4 for melee", not material-dependent, and "Damage must be non-zero" (Mod
 * Ash, cited there). The post-hit effect it returns rides the hit, so `CombatSystem` lays it only on
 * a hit that deals damage, through the NPC poison owner (`npcPoison.ts`).
 */
export const MELEE_WEAPON_POISON_CHANCE = 1 / 4;

/** The table's melee severities: weapon poison 20, (+) 25, (++) 30, starting at 4, 5 and 6 damage. */
const POISON = 20;
const POISON_PLUS = 25;
const POISON_PLUS_PLUS = 30;

/**
 * Poisoned melee weapons, by combat family base id (RuneLite gameval ItemID, commit 31bc6440): DRAGON_DAGGER_P,
 * _P_, _P__, DTTD_BONE_DAGGER_P, _P_, _P__ and ABYSSAL_DAGGER_P, _P_, _P__. Each poison is its own item, so
 * none is a family alias. The abyssal tentacle poisons by itself: "a 25% chance of inflicting
 * poison starting at 4" (/w/Poison, rev 15445661).
 */
const MELEE_WEAPON_POISON_SEVERITY: ReadonlyMap<number, number> = new Map([
  [1231, POISON],
  [5680, POISON_PLUS],
  [5698, POISON_PLUS_PLUS],
  [8874, POISON],
  [8876, POISON_PLUS],
  [8878, POISON_PLUS_PLUS],
  [13267, POISON],
  [13269, POISON_PLUS],
  [13271, POISON_PLUS_PLUS],
  [12006, POISON],
]);

const SERPENTINE_HELM = 12931;

/**
 * The blowpipe's chance to envenom on a hit. "Players using the blowpipe have a 25% chance of inflicting venom on
 * their opponent with attacks or manually-cast combat spells. However, if the opponent is an NPC and the
 * serpentine helm is worn in conjunction with the blowpipe, there is a 100% chance" (/w/Toxic_blowpipe, rev
 * 15421761).
 *
 * Without the helm, a target that turns venom into poison takes it less often. Observed in game (community
 * encounter recordings): 14 first poisonings in about 145 damaging hits on two such NPCs. With it, all 48 pulses
 * recorded on one fit every hit laying it.
 */
const BLOWPIPE_VENOM_CHANCE = {
  venom: 0.25,
  turnedIntoPoison: 0.1,
  withSerpentineHelm: 1,
} as const;

export function getMeleeWeaponPoisonSeverity(weaponId: number | undefined): number | undefined {
  return weaponId === undefined ? undefined : MELEE_WEAPON_POISON_SEVERITY.get(getEquipmentCombatBaseId(weaponId));
}

export interface WeaponPoisonRollInput {
  readonly equipment: Readonly<Pick<PlayerEquipment, 'weapon' | 'head'>>;
  readonly target: Readonly<Pick<NpcActor, 'formulaStats'>>;
  /** The hit is a melee one: a poisoned melee weapon lays nothing on a spell cast with it in hand. */
  readonly melee: boolean;
  readonly random: () => number;
}

/**
 * One hitsplat's poison or venom roll, made at launch off the seeded stream like Smoke's. Draws from
 * `random` only for a weapon that rolls, so no other weapon's rolls move. Like poison, venom rides only
 * a hit that deals damage, which the wiki does not say of the blowpipe.
 */
export function rollWeaponPoison(input: WeaponPoisonRollInput): SpecialAttackEffect | undefined {
  const { weapon, head } = input.equipment;
  if (isBlowpipe(weapon)) {
    return input.random() < blowpipeVenomChance(head, input.target)
      ? { effect: 'poison', severity: VENOM_THRESHOLD }
      : undefined;
  }
  const severity = input.melee ? getMeleeWeaponPoisonSeverity(weapon) : undefined;
  if (severity === undefined || input.random() >= MELEE_WEAPON_POISON_CHANCE) return undefined;
  return { effect: 'poison', severity };
}

function blowpipeVenomChance(head: number | undefined, target: WeaponPoisonRollInput['target']): number {
  if (head !== undefined && getEquipmentCombatBaseId(head) === SERPENTINE_HELM) {
    return BLOWPIPE_VENOM_CHANCE.withSerpentineHelm;
  }
  return turnsVenomIntoPoison(target) ? BLOWPIPE_VENOM_CHANCE.turnedIntoPoison : BLOWPIPE_VENOM_CHANCE.venom;
}
