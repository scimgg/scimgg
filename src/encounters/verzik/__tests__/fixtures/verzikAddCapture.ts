// Private Normal Mode Phase 2 captures. B, 20261206-180327-Verzik-Vitur_1.jsonl,
// t34–36 shows the Athanatos spawn, first heal and heal projectile geometry.
export const ATHANATOS_HEAL_CAPTURE = {
  spawnSequence: 8079,
  spawnTick: 34,
  healTick: 36,
  projectile: { spotAnimId: 1587, startHeight: 20, endHeight: 280, slope: 2, startOffset: 0 },
} as const;

// Public solo Normal Mode recordings cited in the facts spec, S1 and S11.
// S1 spawns its first common Nylocas at t331, long after the opener at t291.
// S11 has 20 attacks between its common Nylocas spawns at t418 and t502.
export const SOLO_PURPLE_OPENER = { firstAttack: 291, purple: 331 } as const;
export const SOLO_PURPLE_REPEAT = { purple: 418, nextPurple: 502, interval: 4 } as const;

// S11:t418–502. The player holds (23,32) from t494 through the t498 windup,
// then moves off the mark. A second attack at t502 spawns a common Nylocas.
export const SOLO_PURPLE_REPEAT_WITH_URN_SKIP = {
  purple: 418,
  marked: 494,
  skipped: 498,
  nextPurple: 502,
  tile: [23, 32],
} as const;

// D, 20261207-175733-Verzik-Vitur_3.jsonl, t46–49. The three-player
// Athanatos takes a scythe's 2, 2, 1 and its 30-unit bar rises from 28 to 29
// the next tick. The damage assertions use simulator rolls, which the capture omits.
export const ATHANATOS_DIRECT_HIT = {
  spawnTick: 46,
  hitTick: 48,
  recoveryTick: 49,
  hits: [2, 2, 1],
  bars: [28, 29],
} as const;

// H, 20261207-200534-Verzik-Vitur_7.jsonl, t24–31. A tentacle hit marks on the
// boss attack tick. The aura waits until the following attack before it transfers.
export const ATHANATOS_POISON_CAPTURE = {
  mark: 24,
  transfer: 28,
  exitAnimation: 29,
  removal: 31,
  aura: { spotAnimId: 1590, height: 64 },
} as const;

// M, 20261213-122032-Verzik-Vitur_12.jsonl, t38–43. The blowpipe starts
// the aura on launch, before its own projectile hits two ticks later.
export const ATHANATOS_BLOWPIPE_CAPTURE = { launched: 38, dartHit: 40, transfer: 40 } as const;

// G, 20261207-193926-Verzik-Vitur_6.jsonl, t16–29. A Walk here input brings
// the player inside the active add's 3×3 footprint.
export const ATHANATOS_WALK_UNDER_CAPTURE = {
  mark: [29, 25],
  position: [28, 24],
  from: [27, 23],
  to: [28, 25],
} as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t152–164 and t192–194.
export const MATOMENOS_CAPTURE = {
  spawnSequence: 8098,
  // C, 20261207-172737-Verzik-Vitur_2.jsonl, t232–272. Damage plus absorb heal.
  trioHp: 146 + 4,
  spawnTick: 152,
  firstStepTick: 155,
  nextVerzikAttack: 164,
  absorbTick: 192,
  despawnTick: 194,
  nextSpawnTick: 196,
  projectile: { spotAnimId: 1587, startDelayCycles: 0, endDelayCycles: 30, slope: 8 },
} as const;

// C, 20261207-172737-Verzik-Vitur_2.jsonl, t232–272. The west red lives on
// 4 HP after the last hit at t242 and Verzik absorbs those 4 HP at t272.
export const MATOMENOS_LOW_HP_CAPTURE = { spawn: 232, lastHit: 242, totalDamage: 146, healed: 4 } as const;

// E, 20261207-183752-Verzik-Vitur_4.jsonl, t131–136. Verzik takes damage
// under the threshold on her bounce tick and summons reds on the next slot.
export const MATOMENOS_THRESHOLD_CAPTURE = { bounce: 132, red: 136 } as const;

// I, 20261207-202936-Verzik-Vitur_8.jsonl, t200–211. The t200 damage
// precedes 8117. The heal splats include 9 on t210, and damage resumes on t211.
export const MATOMENOS_HEALING_WINDOW = {
  spawn: 200,
  impacts: [
    { tick: 200, amount: 19, hpDelta: -19 },
    { tick: 210, amount: 9, hpDelta: 9 },
    { tick: 211, amount: 26, hpDelta: -26 },
  ],
} as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t240–284. Both transfers launch
// before either add starts sequence 8097. The east add moved on t279.
export const MATOMENOS_MOVING_ABSORPTION = {
  spawn: 240,
  lastStep: 279,
  transfer: 280,
  animation: 282,
  removal: 284,
} as const;

// B, 20261206-180327-Verzik-Vitur_1.jsonl, t179–184. The red Nylocas
// takes lethal damage on its last step and leaves without a healing transfer.
export const MATOMENOS_KILL = { lethal: 179, lastStep: 179, animation: 182, removal: 184 } as const;

// G, 20261207-193926-Verzik-Vitur_6.jsonl, t251–253. Both living red
// Nylocas start 8097 on the boss's defeat tick and leave without healing her.
export const MATOMENOS_PHASE_END = { defeat: 251, animation: 251, removal: 253 } as const;

// B t28, D t128 and H t16, all Phase 2. The same spawn tile supports
// different styles. All three hold the tile for three ticks. Each of the 36
// Phase 2 waves in S1–S11 and all 47 Phase 3 waves in S1–S11 and H1–H14
// also spawn here. See the public recording links in the facts spec.
export const NYLO_NORTH_SPAWN = {
  position: [31, 32],
  approachDelay: 3,
  npcTypeIds: [8381, 8382, 8383],
} as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t30–31. Both Nylocas take a
// diagonal toward the visible target's southwest-coordinate destination.
export const NYLO_PURSUIT_CAPTURE = [
  { from: [41, 31], target: [30, 25], to: [40, 30] },
  { from: [21, 27], target: [35, 28], to: [22, 28] },
  // A:t35–36 and C:t142–143. Already diagonally adjacent, the add takes
  // one horizontal step into cardinal contact on the tick it begins the fuse.
  { from: [36, 26], target: [35, 25], to: [35, 26] },
  { from: [25, 28], target: [27, 30], to: [26, 28] },
] as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t470–472.
// Both steps pursue the target's pre-movement true tile.
export const TORNADO_PURSUIT_CAPTURE = [
  { from: [36, 29], target: [40, 24], to: [37, 28] },
  { from: [37, 28], target: [38, 24], to: [37, 27] },
  // A:t476, t480 and t483 distinguish the directions exactly on a 2:1 boundary.
  { from: [38, 23], target: [36, 19], to: [37, 22] },
  { from: [36, 19], target: [32, 17], to: [35, 19] },
  { from: [33, 18], target: [31, 19], to: [32, 19] },
  // B, 20261206-180327-Verzik-Vitur_1.jsonl, t348.
  { from: [33, 26], target: [32, 28], to: [33, 27] },
] as const;

// H12:t1238 in the facts spec. The spawn is eight tiles from the pre-move
// player tile and six tiles away after the player steps west.
export const SOLO_TORNADO_OUTER_SPAWN = {
  playerBefore: [32, 28],
  playerAfter: [30, 28],
  position: [24, 25],
} as const;

// A, 20261206-173933-Verzik-Vitur.jsonl, t348–353. The NPC completes its
// approach on 348, stays put during the fuse, explodes on 350 and leaves on 353.
export const NYLO_FUSE_CAPTURE = {
  spawnTick: 342,
  approachTick: 348,
  explosionTick: 350,
  despawnTick: 353,
  position: [36, 29],
} as const;

// G, 20261207-193926-Verzik-Vitur_6.jsonl, t121–125. A single hit kills an Ischyros on its last
// step; ordinary death 8005 starts two ticks later and the NPC is removed two ticks after that.
export const NYLO_DIRECT_KILL = { lastStep: 121, lethal: 121, animation: 123, removal: 125 } as const;

// tob-hmt-5-packet-data-2.txt (Hard Mode), t9251–9255, magic Nylocas index 37744. It takes its last
// step at t9251 and the lethal hit at t9252; magic death 7991 starts at t9253, with no explosion, and
// it is removed at t9255.
export const NYLO_KILL_AFTER_LAST_STEP = { lastStep: 9251, lethal: 9252, animation: 9253, removal: 9255 } as const;

// N:t53–55. A 2×2 Nylocas starts its fuse beside a player before they
// move north. The player is two tiles from its footprint when it hits for 24.
export const NYLO_TWO_TILE_HIT = {
  spawnTick: 40,
  approachTick: 53,
  npcTypeId: 8383,
  from: [31, 28],
  target: [31, 31],
  position: [32, 28],
  damage: 24,
} as const;

// S6:t1044–1073 in the facts spec. The Phase 3 add arms on its 24th tick.
// The player reaches four tiles from the footprint before the blast.
export const PHASE_THREE_NYLO_LATE_FUSE = {
  spawn: 1044,
  armed: 1068,
  explosion: 1070,
  removal: 1073,
  npcTypeId: 8381,
  position: [30, 19],
  adjacent: [30, 18],
  escape: [
    [28, 18],
    [26, 18],
  ],
} as const;

// S10:t502–515. It reaches the player at t505 but resumes chasing at t507.
// It stops after reaching them at t510 and despawns at t515. No HP loss at t512.
export const SOLO_NYLO_EARLY_CONTACT = {
  beforeByTick: [
    [32, 30],
    [30, 30],
    [30, 30],
    [30, 30],
    [30, 30],
    [29, 28],
    [29, 26],
    [29, 26],
    [29, 26],
    [28, 24],
    [28, 22],
  ],
  explosionOffset: 10,
  explosionTile: [29, 27],
} as const;

// S8:t474–484. Diagonal contact at t475 does not stop the pursuit. After
// cardinal contact at t479, the add holds until it despawns at t484.
export const SOLO_NYLO_DIAGONAL_CONTACT = {
  from: [27, 31],
  beforeByTick: [
    [25, 29],
    [25, 27],
    [25, 25],
    [25, 25],
    [26, 25],
    [26, 23],
    [26, 21],
  ],
  explosionTile: [26, 26],
} as const;
