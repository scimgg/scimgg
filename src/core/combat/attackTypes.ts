export type DamageType = 'melee' | 'range' | 'magic' | 'typeless';

/** Whether range-1 melee also reaches diagonally adjacent tiles. */
export type MeleeReach = 'cardinal' | 'diagonal';

/**
 * Which of a weapon's distinct swings an attack is, where the attack kind cannot tell them apart:
 * the Obligator's Thrust and Smash are both crush, the ascension crossbows alternate a right and a left
 * shot, and Zorya's flow empowers casts of Zorya's tome. Presentation reads it (clip, graphic, sound, projectile flight); an attack without it
 * is the weapon's only swing.
 */
export type WeaponMotion = 'thrust' | 'smash' | 'right' | 'left' | 'empowered';

export type AttackKind =
  | 'melee_slash'
  | 'melee_stab'
  | 'melee_crush'
  | 'range_arrow'
  | 'range_shadow'
  | 'magic_fire'
  | 'magic_shadow'
  | 'magic_air'
  | 'magic_water'
  | 'typeless';
