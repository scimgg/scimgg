import type { Coordinate } from '../../types/simulation';

/**
 * Recorded means a regular kill recorded on 2026-12-15 (facts in `__tests__/fixtures/whispererCapture.ts`), and
 * recorded in Awakened an attempt of 2026-12-18 that reached the enrage (`__tests__/fixtures/awakenedCapture.ts`). Where
 * the two differ, Awakened's value is in use. Every number marked UNVERIFIED is a placeholder
 * (docs/encounters/whisperer-open-questions.md). Wiki means
 * https://oldschool.runescape.wiki/w/The_Whisperer/Strategies.
 */

/** The sunken cathedral: region 10595 (RuneLite DiscordGameEventType BOSS_THE_WHISPERER, 5d515bc6bc2dc3b1d79629088858ecb48b5a3ae4). */
export const WHISPERER_MAP_SQUARE = { x: 41, y: 99 } as const;
/** South-west tile of her 3×3 (recorded; the Wiki's map pin, 2656,6369, is her centre). */
export const WHISPERER_TILE: Coordinate = [31, 32];
/**
 * Recorded: the nine tentacles across the arena's entrance, each with its rotation, there before the fight and through it, and drawn as another object in the Shadow Realm. None is in the map's own scenery. The object blocks its tile (CACHE).
 */
export const BARRIER_TILES: readonly (readonly [x: number, y: number, rotation: number])[] = [
  [28, 48, 0],
  [29, 48, 1],
  [30, 48, 0],
  [31, 48, 2],
  [32, 48, 3],
  [33, 48, 1],
  [34, 48, 2],
  [35, 48, 0],
  [36, 48, 3],
];
export const BARRIER_LOC_ID = 47584;
export const BARRIER_SHADOW_LOC_ID = 47585;
/** Where disturbing the Odd Figure knocks the player back to, five tiles north of her centre (recorded). */
export const START_TILE: Coordinate = [32, 38];
/** Where the player enters, the Odd Figure still undisturbed (recorded). */
export const ENTRANCE_TILE: Coordinate = [32, 46];
/** Recorded: the player reaches down a tick after walking up to the Odd Figure, and the next tick she rises and throws them back this many tiles. */
export const DISTURB_WAKE_TICKS = 2;
export const KNOCK_BACK_TILES = 3;
/** The player's sequences for the two (recorded). */
export const PLAYER_DISTURB_SEQ = 827;
export const PLAYER_KNOCK_BACK_SEQ = 9799;

/**
 * Sequences, RuneLite gameval AnimationID names (NPC_WHISPERER_01_* and NPC_WHISPERER_TENTACLE_01_*) at the same
 * revision; lengths from pinned cache 2772. The attack clips come in pairs, taken by turns through a volley (recorded).
 */
export const WHISPERER_SEQS = {
  emerge: 10227, // SPAWN_01, 120 cycles
  melee: 10234, // ATTACK_MELEE_01, 60
  rangedA: 10237, // ATTACK_RANGED_03, 60
  rangedB: 10238, // ATTACK_RANGED_04, 60
  magicA: 10243, // ATTACK_MAGIC_03, 60
  magicB: 10244, // ATTACK_MAGIC_04, 60
  death: 10260, // DEATH_01, 180
} as const;
export const TENTACLE_SEQS = {
  rise: 10263, // SPAWN_01, 60
  lash: 10266, // ATTACK_01, 60
} as const;

/** Spotanims, RuneLite gameval SpotanimID names at the same revision. */
export const WHISPERER_SPOTANIMS = {
  ranged: 2444, // PROJ_WHISPERER_01_RANGED_01
  magic: 2445, // PROJ_WHISPERER_01_MAGIC_01
  magicImpact: 2446, // WHISPERER_MAGIC_IMPACT
  tentacleRise: 2452, // SPOTANIM_WHISPERER_TENTACLE_01_SPAWN_01
  tentacleLash: 2454, // SPOTANIM_WHISPERER_TENTACLE_01_ATTACK_02
} as const;
/** SPOTANIM_WATER_SPLASH_01 to _04, one a tile along a tentacle's lash, 5 cycles apart (recorded). */
export const TENTACLE_SPLASHES = [2447, 2448, 2449, 2450] as const;

/** The eight health marks her specials come at, all "~" on the Wiki (Awakened mode). */
export const SPECIAL_HP = [2400, 2120, 1820, 1600, 1310, 1050, 800, 500] as const;

/** Wiki infobox and recorded: 10 ticks a volley, then 8. Recorded in Awakened: from the fifth special on, where the regular fight quickens after two. */
export const VOLLEY_INTERVAL_TICKS = 10;
export const LATE_VOLLEY_INTERVAL_TICKS = 8;
export const LATE_VOLLEY_SPECIALS = 5;
/**
 * Recorded: how long before her next attack a special can start, by what that attack follows. After an unfrozen chase it came 15 ticks after the bind's cast (regular fight, twice, her health already low enough), 4 after a freeze that ended the chase (regular, three of three), 1 after a melee that ended a chase once the hold had run out (regular, twice), and 3 after one inside the hold (Awakened once, regular twice).
 */
export const SPECIAL_LEAD_TICKS = { volley: 1, bind: 2, freeze: 2, melee: 3, holdMelee: 2 } as const;
/** Recorded: she emerges with the Odd Figure's model, and takes her own as the clip ends. */
export const EMERGE_TICKS = 4;
/** Recorded, all in ticks: she holds her facing from emerging to 15 after it, through her teleport, and as the player crosses into the Shadow Realm. */
export const FACING_HOLD_TICKS = { opening: 15, seeds: 10, screech: 1, souls: 1, crossing: 2 } as const;
/** Recorded: from 0 hitpoints to a soul's death clip. Hers goes by the engine's hit queue (`onNpcDefeated`). */
export const DEATH_CLIP_DELAY_TICKS = 1;
/** Recorded: from the knock-back, as she emerges, to her first shot. Every opening time counts from there. */
export const FIRST_VOLLEY_DELAY_TICKS = 8;
/** Recorded: a shot a tick, landing 3 ticks after its launch at every distance seen. */
export const SHOT_IMPACT_TICKS = 3;
/** Recorded: the flight, with heights in raw OSRS units. The slope is 254 of 256, nearly level. */
export const SHOT_PROJECTILE = {
  startDelayCycles: 30,
  endDelayCycles: 90,
  slope: 254,
  startOffset: 128,
  startHeight: 350,
  endHeight: 100,
} as const;
/** Wiki, Awakened mode: unprotected max hits of the regular attacks; the right prayer "fully negates the damage". */
export const SHOT_MAX_HIT = { range: 53, magic: 45 } as const;

/** Wiki, Awakened mode: 50-72 unprotected and 37-52 protected, the second hit the same as the first. */
export const MELEE_DAMAGE = [50, 72] as const;
export const MELEE_PROTECTED_DAMAGE = [37, 52] as const;
/** Recorded in the regular fight: from a melee to her next volley, and from one that ends a chase while the bind would still have held the player (twice). UNVERIFIED in Awakened (question 5). */
export const MELEE_RECOVERY_TICKS = 4;
export const HOLD_MELEE_RECOVERY_TICKS = 5;

/** Recorded in both fights: from a volley's last shot to its tentacles' rise, so that they lash as that shot lands. */
export const TENTACLE_DELAY_TICKS = 2;
/** Recorded in Awakened: from the fourth special on, a volley's tentacles can be three abreast on two opposite sides. They were in 10 of the 25 waves seen, taken as a coin flip. */
export const ROW_TENTACLE_SPECIALS = 4;
/** Wiki, Fight overview: they surface four tiles from the player. */
export const TENTACLE_DISTANCE = 4;
/** Recorded: the lash starts a tick after the rise, its splashes another tick later. */
export const TENTACLE_LASH_DELAY_CYCLES = 30;
export const TENTACLE_SPLASH_DELAY_CYCLES = 60;
export const TENTACLE_LIFE_TICKS = 4;
/** Recorded: the tick the hit lands on, counted from the rise. A step off the lashed tiles by the second saved the player. */
export const TENTACLE_HIT_TICKS = 3;
/** Wiki, Awakened mode: 30, however many reach the player. */
export const TENTACLE_DAMAGE = 30;

/** Recorded, 16 deaths of 16: from the start of her death clip to her going, when the fight is won. */
export const DEATH_TICKS = 5;
/** Recorded, the same 16: the player stays in the Shadow Realm through her death clip, and starts back this long into it, to arrive as she goes. */
export const DEATH_REALM_EXIT_TICKS = 4;

/*
 * The specials, the Shadow Realm and the enrage. OpenScim means the data of its unmerged Whisperer
 * (https://github.com/realkadera/OpenScim/pull/204, MIT or Apache-2.0, 8f7324c5f557157e5ef0dcccccb3b1192d5e7c6e), read
 * from post-quest and quest fights: no Awakened fight stands behind it. The recorded kill agreed with its tiles and
 * most of its timings.
 */

export type SpecialKind = 'screech' | 'souls' | 'seeds';
/** Wiki, Awakened mode: the two rotations, each repeating through the eight marks. */
export const SPECIAL_ROTATIONS: readonly (readonly SpecialKind[])[] = [
  ['screech', 'souls', 'seeds'],
  ['seeds', 'screech', 'souls'],
];
/**
 * Wiki, Special attacks: 70% less damage during a special, 60% less from within the Shadow Realm. Recorded: it goes by the tick a hit is launched, not the one it lands on. A Tumeken's shadow hit fired a tick before her teleport dealt 31 to her 4 ticks into the special, where 30% of its highest hit is 22.
 */
export const SPECIAL_DAMAGE_PERCENT = { outside: 30, shadowRealm: 40 } as const;
/**
 * Recorded in Awakened: the reduction outlasts the special. Tumeken's shadow hits launched 1 to 3 ticks after the end of a Screech or Soul Siphon dealt 9, 8, 8, 18 and 5, where its full hits reached 54 to 65; one launched 4 ticks after Corrupted Seeds' end dealt 57, one 6 after a Screech's 54. Recorded in the regular fight: full again for hits launched 2 ticks after Corrupted Seeds' end (63 and 64) and 4 after Soul Siphon's result (57). UNVERIFIED (question 8): whether Awakened's seeds match, and whether 4 holds after Screech, where nothing telling was launched 4 or 5 ticks after.
 */
export const SPECIAL_DAMAGE_TAIL_TICKS: Readonly<Record<SpecialKind, number>> = { seeds: 2, screech: 4, souls: 4 };
/** Recorded: ticks from her teleport to the fragment's pulse, when the special starts. The message comes a tick after the teleport. */
export const SPECIAL_ACTIVATION_TICKS: Readonly<Record<SpecialKind, number>> = { seeds: 6, screech: 5, souls: 3 };

/** NPC_WHISPERER_01_* sequences of the specials, with the same source as `WHISPERER_SEQS`. */
export const WHISPERER_SPECIAL_SEQS = {
  walk: 10232, // WALK_01
  teleport: 10247, // TELEPORT_01
  appear: 10248, // TELEPORT_02
  screech: 10250, // ATTACK_SCREECH_01_START
  screechHold: 10251, // ATTACK_SCREECH_01 hold
  screechBlast: 10252, // ATTACK_SCREECH_01_END
  bind: 10254, // SUMMON_LEECHES_01
  souls: 10256, // TELEPORT_SUMMON_SOULS_01_START
  soulChant: 10257,
  soulResolve: 10259,
} as const;
export const COLUMN_SEQS = { rise: 10226 } as const;
export const SOUL_SEQS = { spawn: 9047, chant: 5545, fade: 5542 } as const;

export const SPECIAL_SPOTANIMS = {
  columnRise: 2450, // SPOTANIM_WATER_SPLASH_04, on each tile of a column
  leech: 2456, // PROJANIM_WHISPERER_EGG_01_LARVAE_01
  soulAbsorb: 2457, // PROJANIM_WHISPERER_GHOST_SPAWN_01
  soulAbsorbShadow: 2458,
  seedSpawn: 2459,
  seedStomp: 2460,
  // NPC_WHISPERER_EGG_VANISH_ and _HATCH_, _NORMAL then _SHADOW. The names do not say which realm shows them (`specials/seeds.ts`).
  seedVanish: 2461,
  seedHatch: 2462,
  seedStompShadow: 2463,
  seedVanishShadow: 2464,
  seedHatchShadow: 2465,
  bindImpact: 2466, // WHISPERER_ENTANGLE_IMPACT
  bind: 2467, // WHISPERER_ENTANGLE_TRAVEL
  bindCast: 177, // on her as she casts it (recorded)
  screech: 2470, // VFX_WHISPERER_01_ATTACK_SCREECH_01_END
  screechColumn: 2471,
  screechWave: 2451, // SPOTANIM_WATER_SPLASH_05
  soulReward: 2468, // WHISPERER_IMPACT_SOUL_SPOTANIM
  soulRewardShadow: 2469, // WHISPERER_IMPACT_SOUL_SPOTANIM_SHADOW
  soulSpawn: 668,
} as const;

/** Wiki: sanity out of 100; Awakened, 4 sanity and 4 prayer drain in the Shadow Realm and nothing comes back outside. */
export const MAX_SANITY = 100;
export const SHADOW_REALM_DRAIN = 4;
/** Recorded: one clock through the whole fight, not from entering. */
export const SHADOW_REALM_DRAIN_TICKS = 4;
/** Recorded: from the click on the fragment, or the end of a special, to the crossing. */
export const CROSSING_TICKS = 1;
/** Recorded: the first hit 3 ticks after the sanity runs out, 10, then 10 more on every one, 2 ticks apart (Awakened twice to the fourth hit, regular once to the sixth, 60). The Wiki doubles them, from 5 to 160. */
export const INSANITY_FIRST_TICKS = 3;
export const INSANITY_TICKS = 2;
export const INSANITY_STEP_DAMAGE = 10;

/** Recorded in Awakened: from the pulse, as the charge bar counts (the Wiki has 26), for the patterns of 14 and 16 light seeds. A clean finish restores 15 sanity. */
export const SEEDS_TICKS = 27;
/** Recorded in Awakened, once, off the charge bar's pace alone: the pattern of 12 light seeds runs shorter (question 8). */
export const SEEDS_SHORT = { light: 12, ticks: 23 } as const;
/** Wiki, strategy guide (Awakened mode): 60-75. Its Corrupted seed page still has 55-65. */
export const DARK_SEED_DAMAGE = [60, 75] as const;
export const SEEDS_CLEAN_SANITY = 15;
/**
 * Damage and sanity for each leech that hatches, one from every light seed left, and the most they take together. Recorded in Awakened: 15 and 15 for a single seed left. That more seeds add up, to the Wiki's 75, is UNVERIFIED (question 8).
 */
export const LEECH_DAMAGE = 15;
export const SEEDS_FAIL_MAX_DAMAGE = 75;
/** Recorded in Awakened: the hit comes a tick after the timer runs out, ahead of the leech's own flight, and the way out and the bind two ticks later than after a success. */
export const SEEDS_FAIL_HIT_TICKS = 1;
export const SEEDS_FAIL_END_TICKS = { exit: 4, bind: 6 } as const;
/** CACHE objects: a light and a dark seed in the Shadow Realm, one look for both outside it. */
export const LIGHT_SEED_LOC_ID = 47573;
export const DARK_SEED_LOC_ID = 47574;
export const PLAIN_SEED_LOC_ID = 47575;

/** OpenScim: she screeches from this tile, south of the columns. */
export const SCREECH_TILE: Coordinate = [31, 20];
/** OpenScim: the columns' south-west tiles, each 2×2. RuneLite's Awakened tile pack marks the cover behind them. */
export const COLUMN_TILES: readonly Coordinate[] = [
  [22, 29],
  [24, 25],
  [27, 27],
  [30, 28],
  [33, 28],
  [36, 27],
  [39, 25],
  [41, 29],
];
/** Wiki and recorded, Awakened: five blasts of 70 and columns of up to 100 hitpoints, each losing 20 a blast (`COLUMN_LAYOUTS`). */
export const SCREECH_BLASTS = 5;
export const SCREECH_DAMAGE = 70;
/**
 * The columns' hitpoints from the west, as recorded in Awakened: three in the attempt, the last three in RSProx's captures. The first two mirror each other; the fourth, the third's mirror, is UNVERIFIED (question 8), as is whether there are more.
 */
export const COLUMN_LAYOUTS: readonly (readonly number[])[] = [
  [20, 20, 40, 60, 20, 80, 20, 100],
  [100, 20, 80, 20, 60, 40, 20, 20],
  [20, 20, 20, 40, 80, 60, 100, 20],
  [20, 100, 60, 80, 40, 20, 20, 20],
  [20, 20, 20, 40, 80, 60, 100, 40],
  [20, 20, 60, 40, 80, 20, 100, 20],
  [40, 20, 20, 40, 80, 60, 100, 40],
];
export const COLUMN_MAX_HITPOINTS = 100;
export const COLUMN_BLAST_DAMAGE = 20;
/** Recorded: first blast after the pulse, then the gap between blasts. */
export const SCREECH_FIRST_TICKS = 12;
export const SCREECH_EVERY_TICKS = 6;
/**
 * From a blast to the shot at the column that covers the player, read off where they stood as the blast's own tick ended: in all 18 blasts recorded they were behind it by then, once having just arrived, and more than once leaving on the next tick. An uncovered player loses the sanity on the tick of that shot and the health with the columns' hit (regular fight, twice).
 */
export const SCREECH_REACH_TICKS = 1;
/** Recorded twice behind a column and once without cover (regular fight), all 6 tiles from her: the shot leaves with the blast itself, and the rest follows a tick sooner too. The 16 blasts seen from 7 tiles or more all took the usual time, so the line is drawn between the two. */
export const SCREECH_NEAR_TILES = 6;
/** Recorded: from that shot to the columns' hit. */
export const SCREECH_SHOT_TICKS = 1;
/** Recorded: a broken column stands another tick, its bar empty, and blocks its tiles as long. */
export const COLUMN_FALL_TICKS = 1;
/** Recorded: from a blast to her next breath. */
export const SCREECH_BREATH_TICKS = 4;
/** Recorded in Awakened, on all 15 blasts: the height of the blast's graphic on her (the regular fight's is 125). */
export const SCREECH_BLAST_HEIGHT = 140;
/** Recorded: the wave runs over the water up to this many steps from her centre, 3 cycles a step. */
export const SCREECH_WAVE_STEPS = 19;
/** Recorded in Awakened, three times: ticks from her teleport to the fragment closing, one more than in the regular fight. Then from the last blast to the special's end. */
export const SCREECH_FRAGMENT_CLOSES_TICKS = 15;
export const SCREECH_END_TICKS = 8;

/** Recorded in Awakened, three times: 36 ticks from the special's message (the Wiki has 35), and the sixteen tiles. */
export const SOULS_TICKS = 36;
export const SOUL_TILES: readonly Coordinate[] = [
  [26, 39],
  [26, 37],
  [24, 37],
  [36, 39],
  [38, 37],
  [24, 30],
  [26, 28],
  [28, 26],
  [38, 26],
  [38, 28],
  [40, 28],
  [40, 35],
  [42, 31],
  [33, 24],
  [23, 33],
  [31, 40],
];
/**
 * Mors left: the large hit. Recorded in Awakened: 67, 67 and 62 with only the Sanitas souls killed, 63 with only the Vita ones (`AWAKENED_VITA_ONLY_CHANT`). The Wiki's infobox has 75, taken as the most; the least is UNVERIFIED (question 8). Mors deals 50 to her (Wiki).
 */
export const SOULS_FAIL_DAMAGE = [60, 75] as const;
/** Fitted to the four recorded failed chants: each set left has its own effect turned her way ("restore her as normal", Wiki). Vita left, she heals this. */
export const SOULS_FAIL_HEAL = 100;
/** Sanitas left: a second hit, and as much sanity. */
export const SOULS_FAIL_SANITY = 30;
/** Oratio left: this many prayer points. Recorded in Awakened, four times. The drops were 41, 40 and 40, the other drains of the tick included. */
export const SOULS_FAIL_PRAYER = 40;
export const SOULS_REWARD_PERCENT = 20;
export const SOULS_REWARD_SANITY = 15;
export const SOULS_REWARD_DAMAGE = 50;
/** Recorded in Awakened, twice (`AWAKENED_FULL_CLEARS`): with every soul dead, one hit of 75 on her, another source's, a tick after the result. The Wiki has the 75 too. */
export const SOULS_ALL_DAMAGE = 75;
export const SOULS_ALL_HIT_TICKS = 1;
export const SOUL_CHANT_TICKS = 3;
/**
 * Recorded: the colors the server gives each set's souls in the Shadow Realm, in place of the model's own replacements. Vita's keep those, and so does every soul outside it, all in light blue.
 */
export const SOUL_SET_COLORS = {
  oratio: [39746, 39735, 40749, 40720],
  sanitas: [33602, 33591, 33581, 33552],
  mors: [26434, 26423, 26413, 26386],
} as const;
/** Recorded: from the chant's end to what the souls give and take. */
export const SOULS_PAYOUT_TICKS = 3;
/** Recorded: she chants on this long past the chant's end before her next clip. */
export const SOULS_RESOLVE_TICKS = 2;

/** Recorded: how long after a special the player leaves the realm, and when she casts the bind. The souls' count from their payout. */
export const SPECIAL_END_TICKS: Readonly<Record<SpecialKind, { readonly exit: number; readonly bind: number }>> = {
  seeds: { exit: 2, bind: 4 },
  screech: { exit: 0, bind: 2 },
  souls: { exit: 3, bind: 5 },
};

/** Recorded in Awakened, eight times: the bind's flight and landing, a tick sooner than the regular fight's. The next volley of an unfrozen chase is the regular fight's. */
export const BIND_PROJECTILE = {
  startDelayCycles: 80,
  endDelayCycles: 140,
  slope: 16,
  startOffset: 150,
  startHeight: 580,
  endHeight: 0,
} as const;
export const BIND_LAND_TICKS = 5;
/** Recorded: its graphic on the player comes as it takes hold, a little after the flight ends. */
export const BIND_IMPACT_DELAY_CYCLES = BIND_LAND_TICKS * 30;
/** Recorded in the regular fight: from the bind's landing to the first tick the player can walk (one hold ran to its end, and in two a click a tick sooner did nothing). Every unfrozen Awakened chase recorded ended sooner, so its length there is UNVERIFIED (question 9). */
export const BIND_HOLD_TICKS = 7;
export const BIND_NEXT_VOLLEY_TICKS = 17;
/** Recorded in Awakened, eight times: from the cast of a freeze that ends her chase to her next volley. */
export const FREEZE_NEXT_VOLLEY_TICKS = 6;
/** Recorded in Awakened, eight times: she sets out 3 ticks after the cast, a tile a tick. All eight chases ended in a freeze, the longest after 8 tiles, so their length is the regular fight's. No run was seen, which the Wiki has. */
export const CHASE_DELAY_TICKS = 3;
export const CHASE_TICKS = 10;
/** Wiki and recorded (regular fight, nine of nine): after her last special she gives up the chase below this many hitpoints, and her next volley comes this long after. */
export const CHASE_MIN_HP = 100;
export const CHASE_GIVE_UP_VOLLEY_TICKS = 2;

/** Wiki, Enrage phase, and recorded in Awakened: a heal of 250, an attack every 2 ticks, magic first, tentacles with every second one. */
export const ENRAGE_HP = 250;
export const ENRAGE_ATTACK_TICKS = 2;
/** Recorded in Awakened: each wave draws three of the eight directions, and the same one can come twice. */
export const ENRAGE_TENTACLE_DRAWS = 3;
/** Recorded: from her heal, which comes as she reaches 0 hitpoints, to the pull into the Shadow Realm and to her first shot. */
export const ENRAGE_PULL_TICKS = 4;
export const ENRAGE_FIRST_SHOT_TICKS = 7;
/** Recorded, five of five: her heal drops the player's attack, and the next one starts this long after it at the soonest, 2 ticks after the pull. Attack clicks a tick earlier did nothing (regular fight, twice). */
export const ENRAGE_ATTACKABLE_TICKS = 6;

/** Game messages, with OpenScim's text and colors; the recorded kill showed the same text for seven of them. */
export const WHISPERER_MESSAGES = {
  pulse: { text: 'Your blackstone fragment pulses with dark energy...', color: '#ff289d' },
  deplete: { text: 'Your blackstone fragment loses all its energy.', color: '#ff3045' },
  screech: { text: 'The Whisperer prepares to let out a powerful screech...', color: '#a53fff' },
  seeds: { text: 'Leeches begin to grow from the shadows...', color: '#a53fff' },
  seedsPerfect: {
    text: 'You manage to deter all of the shadow leeches perfectly, regaining some sanity.',
    color: '#229628',
  },
  seedsDone: { text: 'You manage to deter all of the shadow leeches.', color: '#229628' },
  seedsFailed: { text: 'Leeches from the shadows hatch, draining your health and mind!', color: '#ff3045' },
  souls: { text: 'The Whisperer begins to call upon the lost...', color: '#a53fff' },
  soulsFull: { text: "You fully disturb the Whisperer's chant.", color: '#229628' },
  soulsFailed: { text: "You fail to disrupt the Whisperer's chant.", color: '#ff3045' },
  soulsPartial: {
    text: "You manipulated the Whisperer's chant, but she takes advantage of the souls you left behind.",
    color: '#ff3045',
  },
  /** A click on the fragment while it is dull (recorded, three times in Awakened and twelve in the regular fight). */
  unresponsive: { text: 'Your blackstone fragment seems unresponsive.' },
  bind: { text: 'The Whisperer binds you in place!', color: '#ff3045' },
  enrage: { text: 'The Whisperer pulls you into the Shadow Realm...', color: '#ff289d' },
  insanity: { text: 'The darkness of the Shadow Realm begins to consume your mind!', color: '#ef1020' },
} as const;
