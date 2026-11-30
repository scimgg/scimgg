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
 * Poisoned melee weapons, by exact id (RuneLite gameval ItemID, commit 31bc6440): DRAGON_DAGGER_P,
 * _P_, _P__ and DTTD_BONE_DAGGER_P, _P_, _P__. Each poison is its own item, so none is a family alias.
 */
const MELEE_WEAPON_POISON_SEVERITY: ReadonlyMap<number, number> = new Map([
  [1231, POISON],
  [5680, POISON_PLUS],
  [5698, POISON_PLUS_PLUS],
  [8874, POISON],
  [8876, POISON_PLUS],
  [8878, POISON_PLUS_PLUS],
]);

export function getMeleeWeaponPoisonSeverity(weaponId: number | undefined): number | undefined {
  return weaponId === undefined ? undefined : MELEE_WEAPON_POISON_SEVERITY.get(weaponId);
}

/**
 * One hitsplat's poison roll, made at launch off the seeded stream like Smoke's. Draws from `random`
 * only for a poisoned weapon, so no other weapon's rolls move.
 */
export function rollMeleeWeaponPoison(
  weaponId: number | undefined,
  random: () => number,
): SpecialAttackEffect | undefined {
  const severity = getMeleeWeaponPoisonSeverity(weaponId);
  if (severity === undefined || random() >= MELEE_WEAPON_POISON_CHANCE) return undefined;
  return { effect: 'poison', severity };
}
