import type { DamageType } from '../../actors/types';

export const AMULET_OF_BLOOD_FURY = 24780;

export const BLOOD_FURY_PROC_CHANCE = 0.2;

export const BLOOD_FURY_HEAL_FRACTION = 0.3;

/**
 * The proc graphic, played once on the TARGET on the swing tick whenever any of the swing's hits
 * procs, whether or not it heals: `spotanim id=sanguinesti_staff_heal (1542), height=92` in the
 * target NPC's block on all 49 captured procs across the three Sol captures (e.g. N 7572).
 */
export const BLOOD_FURY_SPOTANIM = { spotAnimId: 1542, height: 92 } as const;

export interface BloodFuryHit {
  readonly amuletId: number | undefined;
  readonly attackType: DamageType;
  readonly damage: number;
  readonly roll: () => number;
}

/**
 * Rolls one hitsplat: "a passive 20% chance to heal 30% of the damage dealt on any hit"
 * (/w/Amulet_of_blood_fury, rev 15318464). Returns the heal when it procs, or null. A proc on a
 * small hit still procs, even though its heal floors to 0.
 *
 * Multi-hit weapons roll each hitsplat independently. All 49 captured procs heal exactly the sum
 * of floor(30%) over some subset of the swing's hitsplats, e.g. N 7630: 46-11-6 heals 16 = 13 + 3.
 */
export function rollBloodFury(hit: BloodFuryHit): number | null {
  if (hit.amuletId !== AMULET_OF_BLOOD_FURY) return null;
  if (hit.attackType !== 'melee') return null;
  if (hit.damage <= 0) return null;
  if (hit.roll() >= BLOOD_FURY_PROC_CHANCE) return null;
  return Math.floor(hit.damage * BLOOD_FURY_HEAL_FRACTION);
}

/** The charged Sanguinesti staff; the holy one (25731) is in its combat family. */
export const SANGUINESTI_STAFF = 22323;

/**
 * Life leech (/w/Sanguinesti_staff § Passive effect, rev 15394295): "Successful hits with the spell
 * have a 1/5 (20%) chance of dealing 8 additional damage and healing the user half the amount of
 * hitpoints dealt to a target", 1/5 and the +8 since 22 July 2026 (§ Changes).
 */
export const SANGUINESTI_PROC_CHANCE = 0.2;
export const SANGUINESTI_PROC_DAMAGE = 8;

/**
 * The "upwards spiral" on the target, the graphic Blood fury shares: observed in game (community
 * encounter recordings) on the cast tick of every proc, at height 92, delayed to the projectile's
 * arrival (21 of 22 procs; docs/research/sanguinesti-staff.md).
 */
export const SANGUINESTI_HEAL_SPOTANIM = { spotAnimId: 1542, height: 92 } as const;

export interface SanguinestiCast {
  /** The equipped weapon's combat family base. */
  readonly weaponBaseId: number | undefined;
  /** Only the staff's own built-in spell leeches, not a spellbook cast made while holding it. */
  readonly builtInSpell: boolean;
  /** Whether the cast's accuracy roll succeeded and the encounter let it land. */
  readonly landed: boolean;
  readonly rolledDamage: number;
  readonly roll: () => number;
}

/**
 * Rolls the leech for one cast, at launch. Returns the cast's damage with the +8 when it procs, or
 * null. The heal is half of that damage, the +8 included: the wiki's healing-efficiency formula,
 * `1/10 × (MaxHit/2 + 8) / (MaxHit/2 + 1.6)`, heals half of the boosted hit on one cast in five.
 */
export function rollSanguinestiLeech(cast: SanguinestiCast): number | null {
  if (cast.weaponBaseId !== SANGUINESTI_STAFF || !cast.builtInSpell || !cast.landed) return null;
  if (cast.roll() >= SANGUINESTI_PROC_CHANCE) return null;
  return cast.rolledDamage + SANGUINESTI_PROC_DAMAGE;
}
