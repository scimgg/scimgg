// Reduced observations from solo outside.wiki Chambers of Xeric recordings (private; cited by fight id).
// NPC ids: 7553 Mage Hand (Right Claw), 7554 head, 7555 Melee Hand (Left Claw); 29881 the head LOC.

/**
 * Scythe of vitur swings (player seq 8056) on the Melee Hand whose first hitsplat is a 0 while a later
 * one deals damage, each followed by the head turning toward the Melee Hand (`OeNrkmq8`).
 */
export const OLM_SCYTHE_SPLIT_SWINGS = [
  { fight: 'OeNrkmq8', swingTick: 3811, splatTick: 3812, splats: [0, 14, 0], turnTick: 3815, turnSeq: 7377 },
  { fight: 'OeNrkmq8', swingTick: 3641, splatTick: 3642, splats: [0, 5, 11], turnTick: 3647, turnSeq: 7341 },
  // Two swings before one free slot: either may have set the turn.
  { fight: 'OeNrkmq8', swingTick: 3721, splatTick: 3722, splats: [0, 21, 3], turnTick: 3727, turnSeq: 7377 },
  { fight: 'OeNrkmq8', swingTick: 3726, splatTick: 3727, splats: [0, 9, 6], turnTick: 3727, turnSeq: 7377 },
] as const;

/**
 * Isolated greater ghost thrall hits (projectile 1907, NPC 10880, max hit 3) by the splat they landed
 * as, outside Auto-Heal: counts of 0, 1, 2 and 3. On the Mage Hand, on-style, the roll lands whole;
 * on the Melee Hand and the head it lands as floor(roll / 3).
 */
export const OLM_GHOST_THRALL_SPLATS = {
  mageHand: [68, 73, 61, 56],
  meleeHand: [226, 86, 0, 0],
  head: [23, 9, 0, 0],
} as const;

/**
 * Ghost thrall hits on the Melee Hand inside an Auto-Heal window (`ByLHHnoS`, cast 4573): 15 isolated
 * arrivals, 13 of them 0 and 2 heals of 1, none dealing damage. The two heals follow projectiles
 * launched at 4581 and 4585.
 */
export const OLM_GHOST_THRALL_AUTO_HEAL = {
  fight: 'ByLHHnoS',
  castTick: 4573,
  arrivals: 15,
  zeros: 13,
  heals: [
    { projectileTick: 4581, healTick: 4582, amount: 1 },
    { projectileTick: 4585, healTick: 4586, amount: 1 },
  ],
} as const;

/**
 * Thrall attacks on the Melee Hand on the two ticks where attacking and landing fall either side of an Auto-Heal
 * window: on the cast tick, landing a tick later as damage, and 16 ticks after it, landing on the 17th as a heal.
 * All three raids are one recorder's. The ghost's hits are off-style, the zombie's (NPC 10886, seq 13681) on-style.
 */
export const OLM_THRALL_AUTO_HEAL_EDGES = [
  // Beside a player's swing on the same tick, which lands with it as a heal of 14.
  { fight: 'ByLHHnoS', castTick: 4573, attackTick: 4573, thrall: 'ghost', splatTick: 4574, splat: 'damage', amount: 1 },
  {
    fight: 'gUS5-fHs',
    castTick: 4853,
    attackTick: 4853,
    thrall: 'zombie',
    splatTick: 4854,
    splat: 'damage',
    amount: 2,
  },
  // Beside a player's swing on the same tick, which lands with it as damage of 11.
  { fight: 'ByLHHnoS', castTick: 4573, attackTick: 4589, thrall: 'ghost', splatTick: 4590, splat: 'heal', amount: 1 },
  { fight: 'kyaBh0bd', castTick: 8564, attackTick: 8580, thrall: 'zombie', splatTick: 8581, splat: 'heal', amount: 1 },
] as const;
