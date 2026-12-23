/**
 * What the game was observed to do on delve 8, for the tests to compare the simulator against.
 * Sanitized: numbers only, no player, account or run identifiers. Each entry names its source keys
 * from docs/encounters/doom-facts-spec.md: BL is the 27 distinct delve 8 recordings (BL-A, BL-B, one
 * BL-F and the 24 BL-N; tick deltas read from their event streams), RSP-* are packet transcripts and
 * W-* Wiki pages. Where a delve 8 number rests on other delves too, the note says so.
 *
 * Kept apart from `constants.ts` on purpose: a test that compared the simulator with its own
 * constants could not fail when a constant was wrong.
 */
export const DOOM_OBSERVED = {
  /** W-D infobox, delve 8 version. */
  hitpoints: 675,
  /** BL: ticks from a standard attack to his next turn, 83 of 83 outside the shockwave windows. */
  attackInterval: 4,
  /** BL-A, BL-B orb start to end on delves 5 to 8; RSP packet end time 145 cycles. */
  standardFlight: 5,
  /** BL: ticks from T0 to his first attack, 26 of 27 (the other had the player beside him); RSP-3343. */
  firstAttackAfterT0: 6,
  /** BL-A, BL-B: ticks from the throw to the shatter, where prayers go off, on delves 5 to 8. */
  rockPrayerOff: 6,
  /** BL-A, BL-B: ticks from the throw to the solid rock and debris, on delves 5 to 8. */
  rockLand: 9,
  /** BL-A, BL-B: ticks from the throw to each of the rock's own projectiles' impacts. */
  rockProjectileImpacts: [10, 11, 12],
  /** BL-A: the second rock of a delve 8 throw, three ticks behind the first. */
  secondRockDelay: 3,
  /** BL: a Rock Throw with no charge to his next turn, 12 ticks in 15 of 18 (open question 1 for the rest). */
  rockThrowTurns: 3,
  /**
   * RSP-1168: a double Rock Throw with no charge, his standard attack's clip 12 ticks after it and its projectile
   * landing 17 after it, two ticks after the second rock's last; BL: that standard attack 12 ticks after 15 of
   * the 19 such throws away from a shockwave volley.
   */
  standardAfterPlainThrowLands: 17,
  /** W-S: the tongue's most, halved by Protect from Melee. */
  tongueMaxHit: 40,
  /** RSP-3340: the charge's head bar and clip two ticks after its throw; BL logs it a tick later, 33 of 33. */
  chargeAfterThrow: 2,
  /** RSP-3285, RSP-3340, RSP-1164: the melee charge's bar, 390 cycles, on every delve. */
  meleeChargeTicks: 13,
  /** W-S; BL: the player's punishing swing to his next attack, 21 of 22. */
  punishDelay: 6,
  /** W-S: from delve 6. */
  beamDamage: 99,
  /** RSP-1164: his next attack ten ticks after the beam fires. */
  attackAfterBeam: 10,
  /** BL-A, BL-B; BL-N: his form changes two ticks after the turn that brings the shield (9 of 9 measured). */
  shieldTransition: 2,
  /** BL: the shield's form change to its first larva, 27 of 27. */
  shieldFirstLarva: 5,
  /** BL: ticks between shield larvae, 168 gaps of 4, 5 or 6. */
  shieldLarvaSpacing: [4, 6],
  /**
   * BL: 287 of 287 shield-phase larvae dropped 6 to 12 tiles from his centre, 37 of them in the 6 phases he
   * stood off the arena's centre for; RSP: 238 of 238.
   */
  shieldLarvaDistance: [6, 12],
  /**
   * RSP: of 358 larvae none outlasted 30 ticks from being added, and 31 were removed on exactly that tick with no
   * death clip; BL: 23 of the 27 that went with their health whole and away from his centre.
   */
  larvaLifetime: 30,
  /** RSP: 36 of 36 burrows after a fired shield beam, the fire clip to the burrow clip. */
  burrowAfterShieldBeam: 2,
  /**
   * RSP: 38 of 38, the burrow clip to the burrowed form; BL: the shield's health at zero to the form, 24 of 24.
   * Through those ticks the overlay is the shield's (RSP: 38 of 38), and after a break no attack starts on him
   * (BL: none in 24 breaks; RSP-1164) and acid spares the player (BL: no health lost on a pool on the break's
   * tick or the three after it, 5 of 5).
   */
  burrowedForm: 5,
  /** RSP: the eye's graphics three ticks before his first step, 60 of 60; BL: the way he runs is read then, 66 of 66 runs. */
  eyeBeforeRun: 3,
  /** BL: the burrowed form to his first run, 23 of 23. */
  burrowToFirstRun: 6,
  /** BL: runs a burrow, 21 of 21 complete burrows. */
  runsPerBurrow: 3,
  /** BL: tiles a tick he covers on delve 8 (66 runs). */
  dashSpeed: 8,
  /** BL; RSP: the slam seven ticks after his last step of a run. */
  runEndToSlam: 7,
  /** BL: the slam to his next run, 26 of 27. */
  slamToNextRun: 7,
  /** BL: rocks falling as he burrows on delve 8, 14 to 16 (21 burrows). */
  burrowRocks: [14, 16],
  /** BL: 21 of 21 delve 8 surfacings; RSP-1164, RSP-1168, RSP-3285: 13 of 13. */
  attackAfterSurfacing: 5,
  /** BL: the volatile earth six ticks after he surfaces, 21 of 21. */
  earthAfterSurfacing: 6,
  /**
   * RSP-1164, RSP-3285; BL: the earthen shield the tick after a node's hit lands, once two nodes have been
   * attacked (5 of 5 volleys with the second attacked before the first hit; 12 of 15 with it attacked after).
   */
  earthenShieldAfterHit: 1,
  /** BL: nodes a volley, 14 to 27 (22 volleys). */
  earthCount: [14, 27],
  /** BL: the earth to the first wave, 16 of 16 delve 8 volleys. */
  shockwaveAfterEarth: 21,
  /** BL-A, BL-B, BL-N: 16 of 16 delve 8 volleys, an attack 10 ticks before the first wave and none 6 before. */
  quietBeforeWaves: 6,
  /** BL: 58 of 58 gaps. */
  shockwaveSpacing: 2,
  /**
   * RSP-1164, 2 of 2 volleys and 6 of 6 waves: his charge clip this many ticks before the first wave lands, its loop,
   * and the slam with its spotanim before every wave; his return to idle on the last wave's tick.
   */
  shockwaveClipLeads: { charge: 6, loop: 4, slam: 2 },
  /** W-S; BL: waves in a complete delve 8 volley, 8 of 8. */
  shockwaves: 5,
  /** RSP-3343: kill to burrow hole, and to the Doom's removal. */
  holeAfterKill: 5,
  removedAfterKill: 7,
  /**
   * RSP: the Doom added five ticks after the landing at the soonest (117 of 182 delves, none sooner), three after
   * the first tick a landed player moved on (60 of those 117, none sooner): the fourth tick of a run here.
   */
  appearAfterLanding: 4,
  /** RSP, delve 8 and deeper: blood projectiles a damage instance, 527 of 527 sprays. */
  acidTilesPerSpray: 4,
  /** RSP, delves 3 to 8 and deeper: a spray's first projectile lands this far from his centre, on the delve's side, 1,999 of 1,999. */
  acidAnchorFromCentre: 3,
  /** RSP: each later one lands within this many tiles of the tile one further out than the last, never on it, 4,129 of 4,129. */
  acidChainReach: 2,
} as const;
