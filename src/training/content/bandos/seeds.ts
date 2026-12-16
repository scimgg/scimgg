/**
 * The pinned fights the lessons play, chosen on the engine with the game's item stats and proved there
 * (`__tests__/doorAltarLap.test.ts`, `__tests__/sergeants.test.ts`).
 */

/**
 * The door-altar lessons: the sergeants arrive four ticks after Graardor, as in K12's first captured
 * kill, and the lap kills him in its fourth lap, so two whole laps with the sergeants come first.
 */
export const LAP_SEEDS = { encounterSeed: 1, combatSeed: 1 } as const;

/**
 * The Shadow 5:0 lessons (`__tests__/fiveZeroProof.test.ts`). Alone, Graardor dies to the lap in its
 * third lap, so one lap and the next lap's first attack come first. With the sergeants (they arrive
 * one tick after him on this seed), he dies as the fourth lap starts, after the two laps the lesson
 * plays and one more.
 */
export const SHADOW_SEEDS = { encounterSeed: 1, combatSeed: 1 } as const;
export const SHADOW_SERGEANT_SEEDS = { encounterSeed: 3, combatSeed: 3 } as const;

/** The clean-up: the lap kills Graardor early in its third lap, on this tick, all three sergeants alive. */
export const CLEANUP_SEEDS = { encounterSeed: 16, combatSeed: 16 } as const;
export const GRAARDOR_DIES_ON = 65;

/**
 * The off-tick prayer drill plays the clean-up's fight: Steelwill, attacked under Protect from Magic the
 * tick after Graardor dies, as the clean-up's example does, dies on this tick with the other two alive
 * (`__tests__/offtickProof.test.ts`).
 */
export const STEELWILL_DIES_ON = 86;
