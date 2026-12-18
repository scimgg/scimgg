// Private Normal Mode captures E, 20261207-183752-Verzik-Vitur_4.jsonl, t473–476,
// and F, 20261207-191105-Verzik-Vitur_5.jsonl, t315–319.
// Applying the matching overhead on the splat tick allows damage above the protected cap.
export const PHASE_THREE_LATE_PRAYER = [
  { style: 'magic', cast: 473, prayed: 476, splat: 476, harm: 29 },
  { style: 'range', cast: 315, prayed: 319, splat: 319, harm: 27 },
] as const;

// B:t325–330, F:t389–393, F:t501–506 and I:t392–397. The recorder puts up
// the matching overhead one tick before the splat for both styles.
export const PHASE_THREE_TIMELY_PRAYERS = [
  { style: 'range', enraged: false, cast: 325, prayed: 329, splat: 330, harm: 8 },
  { style: 'magic', enraged: false, cast: 389, prayed: 392, splat: 393, harm: 2 },
  { style: 'range', enraged: true, cast: 501, prayed: 505, splat: 506, harm: 12 },
  { style: 'magic', enraged: true, cast: 392, prayed: 396, splat: 397, harm: 12 },
] as const;

// F, 20261207-191105-Verzik-Vitur_5.jsonl, t294–297. The recorder is one
// tile from the source center. Ranged releases at +62 and arrives at +77 cycles.
export const PHASE_THREE_CLOSE_RANGED = { windup: 294, release: 62, arrival: 77, splat: 297 } as const;

// Blert H13:t414–421. The solo player is still on the tile at the start of
// +5, moves away that tick, and has no HP loss through +7.
export const SOLO_LONG_URN_DODGE = {
  windup: 414,
  movesAway: 419,
  mark: [21, 33],
  destination: [21, 31],
} as const;

// A:t136–138. Verzik faces the teammate at (29,25), and the recorder is
// standing on a separate mark. The recorder takes 18 on the shared arrival.
export const PHASE_TWO_PARTY_URN = {
  windup: 136,
  damage: 138,
  recorder: [37, 22],
  teammates: [
    { id: 'teammate-1', tile: [29, 25] },
    { id: 'teammate-2', tile: [28, 29] },
    { id: 'teammate-3', tile: [35, 28] },
  ],
  teammatesAfterWindup: [
    { id: 'teammate-1', tile: [30, 25] },
    { id: 'teammate-2', tile: [30, 27] },
    { id: 'teammate-3', tile: [35, 27] },
  ],
  primary: 'teammate-1',
  marks: [
    [35, 28],
    [28, 29],
    [29, 25],
    [37, 22],
  ],
} as const;

// H:t420–429. The recorder is the sole survivor. The first enraged ranged
// attack is still in flight when the second winds up.
export const PHASE_THREE_SOLE_SURVIVOR_RANGED = {
  hp: 32,
  protectRange: 425,
  shots: [
    { windup: 421, bossBefore: [40, 18], playerBefore: [43, 27], arrival: 152, splat: 427, damage: 0 },
    { windup: 426, bossBefore: [40, 20], playerBefore: [43, 24], arrival: 77, splat: 429, damage: 17 },
  ],
} as const;

// C, 20261207-172737-Verzik-Vitur_2.jsonl, t318–324. The restore takes
// effect one tick before the active Phase 3 form appears.
export const PHASE_THREE_TRANSITION_RESTORE = {
  defeat: 318,
  restore: 323,
  itemId: 3026,
  prayerLevel: 95,
  before: 14,
  after: 45,
} as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t484–490. Two pending magic
// attacks land at +5 and +6, after the 8128 death animation begins at +4.
export const PHASE_THREE_FLIGHT_AFTER_DEATH = { cast: 484, death: 488, splats: [489, 490] } as const;

// G, 20261207-193926-Verzik-Vitur_6.jsonl, t422–428. A windup before death sends
// bolts due on the morph tick and one tick later. Only the former hits its living recipient.
export const PHASE_THREE_DEATH_MORPH = { cast: 422, death: 423, morph: 427, canceledImpact: 428 } as const;

// K, 20261213-113058-Verzik-Vitur_10.jsonl, t251–296. Enrage starts during
// webs. Verzik stays at the web anchor after the spin and attacks before dying.
export const PHASE_THREE_WEB_ANCHOR_MORPH = {
  spin: 251,
  enrage: 268,
  cast: 291,
  death: 292,
  morph: 294,
  firstCanceledImpact: 295,
  anchor: [29, 21],
} as const;

// K:t187–215 and N:t301–350. Both stretches repeat the projectile
// style across multiple ordinary attacks before changing it.
export const PHASE_THREE_PROJECTILE_STREAKS = [
  ['magic', 'magic', 'magic', 'magic', 'range'],
  ['range', 'range', 'range', 'range', 'range', 'range', 'range', 'magic'],
] as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t380–410. Verzik resumes
// movement on the last volley, whose three projectiles start at (32.5, 24.5).
export const WEB_SPIN_FINAL_VOLLEY = { spin: 380, launch: 410, source: [32.5, 24.5] } as const;

// H, 20261207-200534-Verzik-Vitur_7.jsonl, t273–323. The enrage yell,
// tornado spawn and the first basic after web recovery share a tick.
export const ENRAGE_ON_WEB_RECOVERY = { spin: 273, enrage: 313, basics: [313, 318, 323] } as const;

// Blert S1 and S10 in verzik-facts-spec.md. Ticks measured from the active Phase 3 form.
export const ENRAGE_AFTER_WEB_SPIN = [
  { run: 'S1', spin: 269, enrage: 300, basics: [305, 310, 315, 320], yellow: 325 },
  { run: 'S10', spin: 268, enrage: 304, basics: [309, 314, 319, 324], yellow: 329 },
] as const;

// Blert S1:t880–888, H2:t958–966 and H3:t974–982 in the facts spec.
// Each landing consumes Redemption. The end-of-tick snapshots record HP and prayer.
export const SOLO_GREEN_REDEMPTION = [
  { run: 'S1', windup: 880, impact: 888, windupHp: 15, hpBeforeImpact: 1, hpAfterImpact: 24 },
  { run: 'H2', windup: 958, impact: 966, windupHp: 13, hpBeforeImpact: 3, hpAfterImpact: 22 },
  { run: 'H3', windup: 974, impact: 982, windupHp: 1, hpBeforeImpact: 2, hpAfterImpact: 23 },
] as const;

// C:t507–515, 20261207-172737-Verzik-Vitur_2.jsonl. The recorder is
// alone at impact and dies at 38 HP with a 38 splat.
export const GREEN_BALL_LETHAL = { windup: 507, impact: 515, playerHp: 38, splat: 38 } as const;

// G:t391–405, 20261207-193926-Verzik-Vitur_6.jsonl. The recorder starts
// the landing tick off the pool with 52 HP, takes 52, and plays graphic 140.
export const YELLOW_BLAST_HIT = { windup: 391, impact: 405, hp: 52, splat: 52, tile: [41, 32] } as const;

// J:t332–334 loses its Attack target before the next walk click. D:t506–521
// shows the first Scythe swing on the blast tick, with its hits on the next tick.
export const YELLOW_ATTACK_OPENING = { windup: 506, swing: 520, hit: 521 } as const;

// F:t409–410, 20261207-191105-Verzik-Vitur_5.jsonl. All three Scythe splats
// from the previous tick arrive on windup. D:t506–521 records damage again at +15.
export const YELLOW_DAMAGE_WINDOW = { swing: 409, windup: 410, hits: [11, 23, 1], release: 15 } as const;

// Blert H8:t1143–1158 in the facts spec. The player covers the yellow blast,
// but the tornado occupies the same tile at the start of the impact tick.
export const YELLOW_TORNADO_CONTACT = {
  bossTile: [29, 21],
  tornadoBeforeWindup: [35, 23],
  playerBeforeWindup: [35, 20],
  pool: [25, 18],
  routeToPool: [
    [35, 20],
    [37, 20],
    [35, 20],
    [33, 20],
    [31, 20],
    [29, 20],
    [27, 20],
    [25, 18],
  ],
  stepOff: [27, 16],
  playerHp: 27,
  playerHpAfter: 14,
  bossHp: 139,
  bossHpAfter: 178,
} as const;

// C:t395, F:t342 and H:t273. Animation 1114 pushes from underneath to
// the middle of the nearest edge. The footprint reopens thirty ticks later.
export const WEB_PUSH_CAPTURES = [
  { from: [32, 21], to: [32, 20], sequenceId: 1114, hold: 30 },
  { from: [33, 23], to: [36, 24], sequenceId: 1114, hold: 30 },
  { from: [34, 22], to: [36, 24], sequenceId: 1114, hold: 30 },
] as const;

// A:t376–384, C:t392–399, O:t257–266 and K:t249–255 show the first-spin opening.
// D:t628–631 shows a second spin with its first near-player volley at +3.
export const WEB_OPENINGS = [
  { previousSpins: 0, from: [31, 22], facing: 512, opening: -1 },
  { previousSpins: 0, from: [25, 20], facing: 1536, opening: 1 },
  { previousSpins: 0, from: [30, 22], facing: 256, opening: null },
  { previousSpins: 1, from: [23, 21], facing: 1536, opening: 0 },
] as const;

export const WEB_WALK_CAPTURE = {
  from: [31, 18],
  steps: [
    [30, 19],
    [29, 20],
    [29, 21],
    [29, 21],
  ],
  spinFacing: 1024,
} as const;

// P:t244–252. The player clicks during the final approach step and again on the tick of 8127 and the Scythe swing.
export const WEB_ATTACK_OPENING_CAPTURE = {
  from: [35, 22],
  playerTile: [32, 20],
  walkStart: 245,
  lastStep: 250,
  spin: 251,
} as const;

// B, 20261206-180327-Verzik-Vitur_1.jsonl. Two webs coexist on the tile
// and both disappear fourteen ticks after the first arrived.
export const WEB_OVERLAP_CAPTURE = { arrivals: [287, 288], expiry: 301, tile: [27, 24] } as const;

// O, 20261213-130908-Verzik-Vitur_14.jsonl: the player is bound at (28,22)
// before Verzik dies and takes 37 as the web expires during the death form.
export const WEB_SNAP_AFTER_DEFEAT = {
  land: 287,
  defeat: 298,
  morph: 300,
  snap: 301,
  tile: [28, 22],
  damage: 37,
} as const;

// C, 20261207-172737-Verzik-Vitur_2.jsonl, t409–410. Two runners leave
// (36,26) on the landing tick and finish their run at (36,24).
export const WEB_STEP_OFF_ON_LANDING = { tile: [36, 26], to: [36, 24] } as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t403–414. A teammate's ranged hit
// breaks the web at t413, and the trapped player moves away the next tick.
export const WEB_BREAK_RELEASE = { land: 403, broken: 413, move: 414, tile: [27, 25], to: [26, 26] } as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t386–400. The player runs onto
// the still-active web one tick before it expires and takes the snap.
export const WEB_LAST_TICK_ENTRY = {
  land: 386,
  enter: 399,
  snap: 400,
  from: [34, 20],
  tile: [32, 20],
  damage: 55,
} as const;

// E, 20261207-183752-Verzik-Vitur_4.jsonl, t414–428. A teammate hits the web
// for 4 at t423. Its health bar shows one half remaining when it snaps for 26.
export const WEB_PARTIAL_BREAK = { land: 414, hit: 423, snap: 428, tile: [27, 28], damage: 26 } as const;

// C, 20261207-172737-Verzik-Vitur_2.jsonl, t571–601. The three
// death-tick projectiles produce web actors two and three ticks later.
export const WEB_DEATH_VOLLEY = {
  spin: 571,
  defeat: 593,
  morph: 595,
  end: 601,
  playerTile: [32, 20],
  shots: [
    { tile: [31, 18], startDelayCycles: 0, endDelayCycles: 90 },
    { tile: [31, 20], startDelayCycles: 2, endDelayCycles: 60 },
    { tile: [34, 18], startDelayCycles: 4, endDelayCycles: 90 },
  ],
} as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t28–37. The ground graphic
// starts on the same client cycle the five-tile projectile reaches its target.
// The add spawns facing 768 and turns to the boss center (731) by t38.
export const PURPLE_IMPACT = {
  spotAnimId: 1589,
  cast: 28,
  landed: 37,
  tile: [37, 22],
  spawnFacing: 768,
  facingBoss: 731,
} as const;

// F, 20261207-191105-Verzik-Vitur_5.jsonl, t13–30. The west-side player
// moves back before Verzik looks for a target and steps in after the check.
export const PHASE_TWO_SCYTHE_WALK = {
  back: [29, 25],
  melee: [30, 25],
  stepOut: [15, 19, 23, 27],
  stepIn: [14, 17, 20, 24, 28],
  urns: [16, 20, 24, 28],
  swings: [14, 20, 25, 30],
} as const;

// M:t172–174 shows a three-point prayer drain at windup, then a protected zero
// and 5 HP healed. P:t120–122 shows an unprotected 21 and 10 HP healed, with
// only normal prayer upkeep. Both schedule 1592 for the flight's end.
export const BLOOD_IMPACTS = [
  { protectedAtCast: true, damage: 0, healing: 5, prayerDrain: 3 },
  { protectedAtCast: false, damage: 21, healing: 10, prayerDrain: 0 },
] as const;
export const BLOOD_IMPACT_GRAPHIC = { spotAnimId: 1592, delayCycles: 60, height: 0 } as const;

// J, 20261207-205543-Verzik-Vitur_9.jsonl, t140–142. Blood still flies,
// but the recorder receives a magic splash and Verzik gains no HP.
export const BLOOD_SPLASH_CAPTURE = {
  cast: 140,
  impact: 142,
  graphic: { spotAnimId: 85, delayCycles: 60, height: 96 },
  damage: 0,
} as const;

// Public solo Normal Mode recordings S1, S4 and S6, cited in the facts spec.
// The launch tile is read from the frame before windup. The target moves before
// impact, and its HP drops by the shown amount with regular melee boots equipped.
export const SOLO_LIGHTNING_DAMAGE = [
  { cast: 315, impact: 317, target: [31, 29], impactTile: [31, 28], damage: 10 },
  { cast: 321, impact: 323, target: [31, 29], impactTile: [31, 28], damage: 11 },
  { cast: 361, impact: 363, target: [31, 30], impactTile: [31, 28], damage: 12 },
  { cast: 301, impact: 303, target: [31, 30], impactTile: [31, 28], damage: 13 },
  { cast: 351, impact: 357, target: [22, 29], impactTile: [24, 33], damage: 14 },
] as const;

// S11:t370–392. The player is on the same tile for the t378 and t382 urn
// turns. The t386 attack label is absent. The 12-HP loss at t392 fits a
// lightning launched at t386, six ticks from (23,32).
export const SOLO_LIGHTNING_AFTER_MISSED_MARK = {
  turns: [
    { tick: 370, tile: [21, 28], projectile: 1583 },
    { tick: 374, tile: [21, 30], projectile: 1583 },
    { tick: 378, tile: [21, 32], projectile: 1583 },
    { tick: 382, tile: [21, 32], projectile: null },
    { tick: 386, tile: [23, 32], projectile: 1585 },
  ],
  impact: 392,
  damage: 12,
} as const;

// Solo Normal Mode footage, https://www.youtube.com/watch?v=eKdMB_QJMGo&t=3038s
// Room-clock ticks 939–1055 (50:39–51:50 in the video). Four urns are visible
// between blue bolts across three red summons. Two blood casts follow the
// fourth urn, at t1027, before the next red and lightning.
export const SOLO_POST_RED_LIGHTNING_ROTATION = {
  previousRed: 911,
  turns: [
    [939, 'lightning'],
    [943, 'blood'],
    [947, 'blood'],
    [955, 'reds'],
    [967, 'blood'],
    [971, 'blood'],
    [975, 'urn'],
    [979, 'urn'],
    [983, 'blood'],
    [987, 'urn'],
    [991, 'blood'],
    [999, 'reds'],
    [1011, 'blood'],
    [1015, 'blood'],
    [1019, 'blood'],
    [1023, 'blood'],
    [1027, 'urn'],
    [1031, 'blood'],
    [1035, 'blood'],
    [1043, 'reds'],
    [1055, 'lightning'],
  ],
} as const;

// E:t473–476 (magic), A:t462 (yellow protection), N:t488 (green),
// and B:t358 (tornado). Heights are above the recipient.
export const PHASE_THREE_IMPACT_GRAPHICS = {
  magic: { spotAnimId: 1581, height: 0 },
  yellow: { spotAnimId: 1597, height: 0 },
  yellowHit: { spotAnimId: 140, height: 120 }, // G:t405.
  green: { spotAnimId: 1600, height: 100 },
  tornado: { spotAnimId: 1602, height: 0 },
} as const;
