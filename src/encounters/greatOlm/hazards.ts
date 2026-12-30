import type { OlmPhase } from './constants';

/**
 * How hard Olm's attacks hit and when: the numbers the fight (`GreatOlmEncounter`) and whoever plans around it
 * (`partners/ground.ts`, `partners/view.ts`) both go by. What only the fight needs stays there.
 */

/** An acid pool stands this many ticks from its LOC add to its delete: 15 for a drip pool, 14 for a spray pool (RSProx). */
export const OLM_ACID_DRIP_POOL_TICKS = 15;
export const OLM_ACID_SPRAY_POOL_TICKS = 14;

/** An acid pool hits for 3–6 on the poison splat and poisons at severity 10 (RSProx; Wiki). */
export const OLM_ACID_POOL_DAMAGE = { min: 3, max: 6 } as const;

/** Lightning bolt damage, typeless: 5–15 in P1/P2, 5–16 (floor(15 * 1.08)) in P3 (90 solo/group Normal RuneLogs single hits). */
export const OLM_LIGHTNING_MIN_DAMAGE = 5;
export const OLM_LIGHTNING_MAX_DAMAGE_P1_P2 = 15;
export const OLM_LIGHTNING_MAX_DAMAGE_P3 = 16;

/** A lightning hit refuses protection prayers while `tick < hitTick + 8` (solo RuneLogs: 0 at +7, 16 at +8; RSProx `sub-820@5484`). */
export const OLM_LIGHTNING_PRAYER_LOCKOUT_TICKS = 8;

/** Crystal Burst damage, typeless: 20–40 (RSProx 17–34 under 15% DR; main-game solo Normal RuneLogs up to 40). */
export const OLM_CRYSTAL_BURST_DAMAGE = { min: 20, max: 40 } as const;

/**
 * A falling crystal lands (shatter 1358 and damage) 4 ticks after its wave, the timing the simulator
 * keeps throughout (great-olm-policy.md); recorded group stretches also land at + 3.
 */
export const OLM_FALLING_CRYSTAL_LAND_TICKS = 4;

/**
 * A falling crystal hits 15–25 typeless on its own tile (live kills: 62 isolated on-tile hits span
 * 15–25, at raid scales 1 to 23 with no trend) and 10–16 on the 8 around it.
 */
export const OLM_FALLING_CRYSTAL_DAMAGE = { min: 15, max: 25 } as const;
export const OLM_FALLING_CRYSTAL_SPLASH_DAMAGE = { min: 10, max: 16 } as const;

/** `15 * (4 - d)` typeless within 3 tiles of a bomb; the 60 on its own tile is extrapolated (open question 34). */
export const OLM_CRYSTAL_BOMB_DAMAGE_PER_RING = 15;
export const OLM_CRYSTAL_BOMB_RADIUS = 3;

/** Targeted Falling Crystals: 11 drops, from cast + 2 every 2 ticks, in the later delayed-action timing. */
export const OLM_TARGETED_CRYSTAL_DROPS = 11;
export const OLM_TARGETED_CRYSTAL_FIRST_DROP_TICKS = 2;
export const OLM_TARGETED_CRYSTAL_INTERVAL_TICKS = 2;
/** A targeted crystal (`1352`, 60 cycles) shatters 2 ticks after its launch. */
export const OLM_TARGETED_CRYSTAL_LAND_TICKS = 2;
/** A targeted crystal hits its own tile only, for 10–20 typeless (open question 34). */
export const OLM_TARGETED_CRYSTAL_DAMAGE = { min: 10, max: 20 } as const;

/**
 * Flame Wall timing in the later delayed-action timing (great-olm-policy.md): the blocking and any leap
 * at cast + 2, the Fire NPCs at + 4, expiry (and the scorch) at + 11. The other timing is + 1, + 3, + 10.
 */
export const FLAME_WALL_BLOCK_TICKS = 2;
export const FLAME_WALL_EXPIRY_TICKS = 11;
/** Typeless damage of a leap off a wall tile and of the scorch at expiry: group-raid ranges, kept for scale 1 (open question 32). */
export const FLAME_WALL_LEAP_DAMAGE = { min: 5, max: 10 } as const;
export const FLAME_WALL_SCORCH_DAMAGE = { min: 41, max: 65 } as const;

/** Deep Burn's pulses (`GreatOlmEncounter.stepDeepBurns`). */
export const DEEP_BURN_PULSES = 6;
export const DEEP_BURN_PULSE_INTERVAL_TICKS = 8;
export const DEEP_BURN_DAMAGE = 5;

/** Deterministic solo/group portal warp damage: `5 * d` in P1/P2, `floor(5.4 * d)` in empowered P3 (207/207 RuneLogs warps). */
export function olmPortalDamage(phase: OlmPhase, distance: number): number {
  return phase === 3 || phase === 'head' ? Math.floor((27 * distance) / 5) : 5 * distance;
}

/** Life Siphon's damage to whoever is off both pools: `floor(HP / 5) + 1` (provisional fit). */
export const olmLifeSiphonDamage = (hp: number): number => Math.floor(hp / 5) + 1;
