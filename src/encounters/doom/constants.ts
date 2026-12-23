/**
 * Doom of Mokhaiotl, delve 8: where things are and the numbers delve 8 uses.
 *
 * Every constant cites its source by the keys of docs/encounters/doom-facts-spec.md:
 * - C: the pinned game cache (OpenRS2 2772), asserted by `doomArena.cache.test.ts` after `npm run setup`
 * - RL: RuneLite gameval names at e30376689bfe344d0cbc0e97cc1ba03a644f9de9 (BSD-2-Clause)
 * - W-D, W-S, W-L, W-A, W-E, W-V: the OSRS Wiki pages (pinned revisions in the facts spec)
 * - J-2025-08-06, J-2026-05-06: the two Jagex posts
 * - BL: the 27 distinct delve 8 Blert recordings: BL-A and BL-B (normal-mode runs of delves 1 to 8,
 *   2026-07-03 and 2026-08-21), BL-F (failed runs, listed 2026-12-15) and BL-N1 to BL-N24 (2026-12-13 to 15)
 * - RLG: one RuneLogs combat log of a normal-mode run (2026-05-10)
 * - RSP-3343, RSP-3340, RSP-1164 and the other RSProx archive captures: Grid Master (revisions 234,
 *   235) and Leagues VI (revision 237) packet transcripts. Limited modes: their ids, graphics and
 *   timers are used; their damage and kill speeds are not.
 *
 * Where a delve 8 number rests on what other delves show of a mechanic they share, its source says so.
 *
 * Coordinates are simulation tiles: region-local tiles of map square 55_100, whose south-west tile
 * is (0, 0).
 */
import type { Coordinate } from '../../types/simulation';

export { DOOM_KIND } from '../catalog';

/** The one delve this simulator covers. The 8+ loop that follows it in the game is out of scope. */
export const DOOM_DELVE = 8;

/**
 * Delve 8's arena, map square 55_100, where delves 6 to 8 are fought (C: one of the three squares that
 * place the `TONALI_BOSS0n_DUGUPSOIL` locs, RL names; BL-A, BL-B and RSP-3343: the boss's south-west
 * tile is world (3549, 6435) on delves 6 to 8).
 */
export const DOOM_MAP_SQUARE = { x: 55, y: 100 } as const;

/** The arena floor's rectangle, inclusive (C: collision bake, level 0). */
export const DOOM_FLOOR = { minX: 19, maxX: 43, minY: 25, maxY: 49 } as const;

/**
 * The tiles of that rectangle that are not floor, which leaves 623 (C: the level 0 collision bake of
 * 55_100, which `doomArena.cache.test.ts` compares with this list).
 */
export const DOOM_ARENA_CUTS: readonly Coordinate[] = [
  [19, 25],
  [19, 26],
];

/**
 * The Doom's south-west tile, (29, 35), so his 5 by 5 footprint is centred on the floor's centre tile
 * (31, 37). BL, 27 of 27; RSP-3343, 9 of 9.
 */
export const DOOM_SPAWN_TILE: Coordinate = [29, 35];
export const DOOM_SIZE = 5;

/** The Doom's NPC id in the simulation: one boss a run. */
export const DOOM_BOSS_ID = 'doom-boss';

/**
 * Where delve 8 opens: the tile the descent lands on, facing north, five tiles south of the Doom
 * (RSP-3343: world (3551, 6430) on entering delves 6 to 8, and the same local tile on the others).
 */
export const DOOM_ARRIVAL_TILE: Coordinate = [31, 30];

/**
 * The tick of a run the Doom appears on. In the game he is added five ticks after the descent lands the
 * player at the soonest (RSP: 117 of 182 delves, never sooner), and the first tick a landed player can move
 * on is the second after the landing (60 of those 117 moved then, none before): three ticks before he
 * appears. A run's first tick is the first the player can act on, so he appears on its fourth.
 * Simulator policy 2: the entry prompt counts as dismissed at once.
 */
export const DOOM_APPEAR_DELAY_TICKS = 4;
/** His first attack is six ticks after he appears (BL, 26 of 27: open question 2 for the other; RSP-3343). */
export const DOOM_FIRST_ATTACK_DELAY_TICKS = 6;

/** Delve 8's numbers. */
export interface DoomDelveConfig {
  /** W-D infobox, delve 8 version. */
  readonly hitpoints: number;
  /** W-D infobox `attack speed`; BL: 83 of 83 gaps after a standard attack. */
  readonly attackSpeed: number;
  /**
   * Ticks from a standard attack's launch to its impact, where its prayer is checked (W-S: "calculate
   * damage on impact"). BL-A, BL-B orb records: 5 on delves 5 to 8. RSP packets: end time 145 client
   * cycles.
   */
  readonly standardFlightTicks: number;
  /** The standard attack's max hit (W-D infobox). */
  readonly standardMaxHit: number;
  /** Projectiles a thrown rock fires (W-S table; BL-A, BL-B orb counts). */
  readonly rockProjectiles: 1 | 2 | 3;
  /** Rocks thrown per Rock Throw (W-S: two at delve 8). */
  readonly rocksPerThrow: 1 | 2;
  /**
   * His attack turns a Rock Throw with no melee charge takes: three on delve 8, 12 ticks (BL: 15 of 18;
   * open question 1 for the rest), where delves 1 to 7 take two (BL-A, BL-B, BL-F: 24 of 24).
   */
  readonly rockThrowTurns: 2 | 3;
  /** Ticks from the throw to the tick protection prayers are switched off (BL-A: 6 on delves 5 to 8). */
  readonly rockPrayerOffTicks: number;
  /** Ticks from the throw to the solid rock and debris landing (BL-A, BL-B: 9 on delves 5 to 8). */
  readonly rockLandTicks: number;
  /** Ticks from the throw to each rock projectile's impact (BL-A, BL-B orb end ticks). */
  readonly rockProjectileImpactTicks: readonly number[];
  /** Shockwaves per volley, two ticks apart (W-S; BL-A: 5 on delve 8). */
  readonly shockwaves: number;
  /** Beam damage (W-S: 99 from delve 6). */
  readonly beamDamage: number;
  /** Ticks the Doom's next attack is delayed after a melee punish (W-S: 6 on delves 7 and 8). */
  readonly punishDelayTicks: number;
  /** Tiles one damage instance sprays (W-S: 4 at delve 8; RSP: 4 projectiles a spray, 527 of 527 at delve 8 and deeper). */
  readonly acidTiles: number;
  /** Larvae per spawn outside the shield phase (W-S: a giant at 8). */
  readonly larvaePerSpawn: 1 | 2;
  /** Burrow runs (W-S: three from delve 6). */
  readonly dashes: number;
  /** Tiles the burrowed Doom covers per tick (BL-A, BL-B: 8 on delve 8). */
  readonly dashSpeed: number;
  /** W-S: 40 at delve 8. */
  readonly trampleDamage: number;
  /** The burrowed projectiles' max hit (W-D burrowed infobox: 58 at delve 8). */
  readonly carMaxHit: number;
}

export const DOOM_DELVE_8: DoomDelveConfig = {
  hitpoints: 675,
  attackSpeed: 4,
  standardFlightTicks: 5,
  standardMaxHit: 65,
  rockProjectiles: 3,
  rocksPerThrow: 2,
  rockThrowTurns: 3,
  rockPrayerOffTicks: 6,
  rockLandTicks: 9,
  rockProjectileImpactTicks: [10, 11, 12],
  shockwaves: 5,
  beamDamage: 99,
  punishDelayTicks: 6,
  acidTiles: 4,
  larvaePerSpawn: 1,
  dashes: 3,
  dashSpeed: 8,
  trampleDamage: 40,
  carMaxHit: 58,
};

/** A second rock of a delve 8 Rock Throw follows the first by three ticks (BL-A: orb sets end 20-22 and 23-25). */
export const DOOM_SECOND_ROCK_DELAY_TICKS = 3;
/** Debris and the solid rock hit for up to 21 (W-S). */
export const DOOM_ROCK_MAX_HIT = 21;
/** The debris field around the marked tile is 9 by 9 (W-S, Rockblock: "outside of the 9x9 debris field"). */
export const DOOM_DEBRIS_RADIUS = 4;
/**
 * Debris picks per rock beside the solid rock's tile: 20 to 25 tiles of the 9 by 9, a pick off the floor, under a
 * standing rock or on a tile the throw's other rock marked dropped. RSP: every debris shadow within 4 tiles of the
 * solid rock's (20 of 20 delve 8 splits); a throw's first rock marks 22 to 26 tiles in open floor (5 of 5; 21 to 24
 * past delve 8), its second 15 to 20, sharing 0 to 2 with the first. Simulator policy 4 draws the count evenly.
 */
export const DOOM_DEBRIS_PICKS: readonly [number, number] = [20, 25];

/** The tongue: up to 40 beside him, halved by Protect from Melee (W-S). */
export const DOOM_TONGUE_MAX_HIT = 40;

/**
 * Charge bar lengths, from the bar's own packet (head bar 81, end time in client cycles): 390 for the
 * melee charge on every delve, 510 for the shield charge and 600 burrowed. RSP-1164, RSP-1168,
 * RSP-3285, RSP-3340, RSP-3342 and RSP-3343: 46, 197 and 426 bars with no other value. Normal mode,
 * BL-F delve 7: prayers on at 55, beam at 68.
 */
export const DOOM_MELEE_CHARGE_TICKS = 13;
export const DOOM_SHIELD_CHARGE_TICKS = 17;
export const DOOM_BURROW_CHARGE_TICKS = 20;
/** The melee charge starts two ticks after its Rock Throw (RSP-3340; BL logs it a tick later, 33 of 33). */
export const DOOM_CHARGE_AFTER_THROW_TICKS = 2;
/** The beam's hit lands the tick after it fires (RSP-3340: impact graphic one tick after `dom_beam_fire`). */
export const DOOM_BEAM_IMPACT_TICKS = 1;
/** His next attack after firing a melee-charge beam (RSP-3340, delve 4: fired 3016, attacked 3026). */
export const DOOM_AFTER_BEAM_ATTACK_TICKS = 10;

/** W-S: 500 shield health; an exploding larva takes 100 of it (RLG: three 100 hitsplats). */
export const DOOM_SHIELD_HP = 500;
export const DOOM_LARVA_SHIELD_DAMAGE = 100;
/** W-S: the shield phase starts at or under 75% health, after at least two attacks. */
export const DOOM_SHIELD_HP_FRACTION = 0.75;
export const DOOM_SHIELD_MIN_ATTACKS = 2;
/** His form changes two ticks after the attack turn that triggers the shield (BL-A, BL-B). */
export const DOOM_SHIELD_TRANSITION_TICKS = 2;
/** The first shield-phase larva drops five ticks after the form change (BL: 27 of 27 shield phases). */
export const DOOM_SHIELD_FIRST_LARVA_TICKS = 5;

/**
 * Volatile earth is seen 21 ticks before the first shockwave lands, and each later wave lands two
 * ticks after the one before (BL: 16 of 16 delve 8 volleys and 58 of 58 gaps, the Doom's slam and
 * the wave's graphics on the same tick). The wave hits on that tick: RSP-1164 shows the player's 35, 27 and 32 in the
 * same tick's update as the slam and the area graphics.
 */
export const DOOM_SHOCKWAVE_AFTER_EARTH_TICKS = 21;
export const DOOM_SHOCKWAVE_SPACING_TICKS = 2;
/**
 * His clips for a volley, in ticks before a wave lands (RSP-1164: 2 of 2 volleys, 6 of 6 waves): the charge
 * (12412) 6 before the first wave and its loop (12413) 4 before it; the slam (12414) and its spotanim (3370) 2
 * before every wave, so with the wave before; and his return to idle (12415) as the last wave lands. None is
 * sent as the volatile earth appears. C: 60, 30, 60 and 30 cycles, so each runs until the next is due.
 */
export const DOOM_SHOCKWAVE_CLIP_LEAD_TICKS = { charge: 6, loop: 4, slam: 2 } as const;
/**
 * The earthen shield stays one tick after it reaches its destination and goes the tick after (RSP-1164:
 * arrives on one tick, idle on the next, deleted on the one after).
 */
export const DOOM_EARTHEN_SHIELD_LINGER_TICKS = 2;
/**
 * The earthen shield's cover outlasts the tick it is given on by one: "The protective effects offered by the
 * earthen shield will now last one tick longer" (W-E, the 24 July 2025 hotfix). On each of its turns but the one
 * it is removed on after arriving, a player who began the tick under it, where it stood before its step, is
 * covered for that tick and the next. BL-D, normal mode: 77 of 77 waves with a shield near (cover on the wave's
 * tick alone fits 73); stepping under it on the wave's own tick is hit (4 of 4). RSP: on those turns the player
 * is sent a tint, white (hue 0, saturation 0, lightness 106, weight 112, for 30 cycles) if they began under it
 * (4 of 4) and cleared if not (20 of 20), and none on the tick it is added (3) or removed (3).
 */
export const DOOM_EARTHEN_SHIELD_COVER_LASTS_TICKS = 1;
/**
 * The volatile earth left standing goes two ticks after its clip: with the earthen shield, its death clip the
 * tick after the shield rises and gone two ticks later (RSP-1164: 12 of 12; BL: 30 volleys, the rest gone two
 * or three ticks after the shield); with him, its despawn clip on the tick he dies and gone two ticks later
 * (RSP: 11 of 11). Both clips last exactly two ticks (60 cycles).
 */
export const DOOM_EARTH_CLIP_TO_GONE_TICKS = 2;
/** W-S: 30 to 42 per shockwave. */
export const DOOM_SHOCKWAVE_MIN_HIT = 30;
export const DOOM_SHOCKWAVE_MAX_HIT = 42;
/**
 * Volatile earth nodes per volley: 14 to 27 in 22 delve 8 volleys (BL). Simulator policy 5
 * draws the count uniformly from that range.
 */
export const DOOM_VOLATILE_EARTH_COUNT: readonly [number, number] = [14, 27];
/**
 * His next attack comes five ticks after he surfaces from the burrow (BL: 21 of 21 delve 8
 * surfacings; RSP-1164, RSP-1168, RSP-3285: 13 of 13, the form change to his next attack clip).
 */
export const DOOM_ATTACK_AFTER_SURFACING_TICKS = 5;
/**
 * Ticks between larva drops in the shield phase: 4, 5 or 6 (BL: 168 gaps in 27 delve 8 shield
 * phases, 59, 55 and 54 of each, in no order). Simulator policy 7 draws one of the three.
 */
export const DOOM_SHIELD_LARVA_SPACING: readonly [number, number] = [4, 6];
/**
 * How near his centre a shield-phase larva drops, at the least: 6 tiles, and 12 at the most (BL: 287 of 287,
 * 37 of them in the 6 shield phases he stood off the arena's centre for; RSP: 238 of 238).
 */
export const DOOM_SHIELD_LARVA_MIN_DISTANCE = 6;
/**
 * Rocks that fall as he burrows on delve 8: 16 in 12 of 21 burrows, 15 in 8 and 14 in one (BL).
 * Simulator policy 10 drops 15 or 16, evenly.
 */
export const DOOM_BURROW_ROCKS: readonly [number, number] = [15, 16];
/**
 * The burrow's opening. He starts to burrow (the burrow clip and the rocks' fall) on the tick the shield
 * breaks, or two ticks after a full shield charge fires its beam; his burrowed form appears five ticks after
 * he starts, and the fallen rocks stand the tick after that. RSP-1164, -1168, -3285, -3340, -3342: 38 of 38
 * burrows for the clip to the form and the form to the rocks; 36 after a fired beam, all two ticks on, and 1
 * after a break, on its tick. BL-A, BL-B: the shield's health at zero to the burrowed form, 5 (2 of 2).
 */
export const DOOM_BURROW_AFTER_SHIELD_BEAM_TICKS = 2;
export const DOOM_BURROWED_FORM_TICKS = 5;
/**
 * A broken shield costs him health: one hit `afterTicks` after the shield's health runs out (two ticks after his
 * burrowed form appears), of `base` plus one for every `ticksPerPoint` ticks his shielded form had stood when it
 * broke. BL-D, normal mode: 8 of the 10 shields broken at delves 4 to 8 (17 to 24 after 26 to 40 ticks), the
 * other two 6 and 8 higher, a larva's blast's worth; none after a shield that ended with his beam (3 of 3).
 * RSP-1164 delve 5: 29 after 51 ticks, a hitsplat that is not the player's, with the sound of his being struck.
 */
export const DOOM_SHIELD_BREAK_HIT = { afterTicks: 7, base: 4, ticksPerPoint: 2 } as const;
export const DOOM_BURROW_ROCKS_STAND_TICKS = 1;
/**
 * How often a turn is a Rock Throw (simulator policy 3, from the delve 8 recordings outside the shockwave
 * windows): after a standard attack 44 of 85 turns, after a Rock Throw 4 of 45.
 */
export const DOOM_ROCK_CHANCE = 0.5;
export const DOOM_ROCK_AFTER_ROCK_CHANCE = 0.09;
/**
 * No attack starts this close to the first wave of a volley (BL: 16 of 16 delve 8 volleys
 * attacked 10 ticks before it and never 6 before; the ticks between are simulator policy 14).
 */
export const DOOM_QUIET_BEFORE_WAVES_TICKS = 6;
/** The volatile earth appears six ticks after he surfaces (BL: 21 of 21). */
export const DOOM_VOLATILE_EARTH_AFTER_BURROW_TICKS = 6;

/** Larvae: 2 hitpoints, 4 for a giant; one tile every two ticks (W-L; BL-A, BL-B: 0.5 tiles a tick, 60 of 78 tracks). */
export const DOOM_LARVA_HP = 2;
export const DOOM_GIANT_LARVA_HP = 4;
export const DOOM_LARVA_TICKS_PER_TILE = 2;
/**
 * A larva that has neither reached him nor died is gone 30 ticks after it drops, with no blast and no heal: it
 * is simply removed (W-S: "Larvae will despawn after ~20 or so seconds have passed after spawning"). RSP: of 358 larvae none lasted longer, and 31 were removed exactly 30 ticks after they were
 * added, with no death clip, 28 of them 2 or more tiles from his centre. BL: 23 of the 27 that went with their
 * health whole and away from his centre went on that tick (the others at 24, 24, 28 and 29), and none of the
 * rest outlived it. It is why the larvae of a shield phase do not follow him through a burrow for long.
 */
export const DOOM_LARVA_LIFETIME_TICKS = 30;
/**
 * How long the player holds fire on a larva whose killing hit is in flight (simulator policy 21): longer than any
 * hit's flight and the tick it explodes on, so the hold outlasts the larva.
 */
export const DOOM_LARVA_KILL_HOLD_TICKS = 10;
/**
 * W-S: a larva reaching the centre heals 10 and hits the player for 1, each plus the Demonic Charge stacks. A
 * giant counts for three: 30 and 3 plus the stacks, and three stacks (RSP: 4 of 4 giant leaks).
 */
export const DOOM_LARVA_HEAL = 10;
export const DOOM_LARVA_LEAK_DAMAGE = 1;
/** W-S: an exploding larva hits up to 21 in a 3 by 3 (4 by 4 for a giant), or the Doom for 5 to 10 instead. */
export const DOOM_LARVA_EXPLOSION_MAX_HIT = 21;
export const DOOM_LARVA_DOOM_DAMAGE: readonly [number, number] = [5, 10];
/** Attack turns between larva spawns outside the shield phase. Simulator policy 7 (BL-A, BL-B: 3 to 4). */
export const DOOM_LARVA_SPAWN_TURNS = 4;

/**
 * Acid blood: up to 7 (W-S, W-A), and venom. RSP-1164, -1168, -3285, -3340, -3342, -3343: 59 hits on players
 * touching acid, all 3 to 7 (3: 8, 4: 9, 5: 21, 6: 19, 7: 2), as venom hitsplats.
 */
export const DOOM_ACID_MIN_HIT = 3;
export const DOOM_ACID_MAX_HIT = 7;
/**
 * Each spray's acid lands the tick after the hit: its pool is added then whatever the projectile's flight
 * (RSP: 2,489 new pools, every one the tick after its projectile, flights of 18 to 51 cycles). The
 * projectile flies 15 cycles plus 3 a tile from his centre (5,871 of 5,871).
 */
export const DOOM_ACID_LAND_TICKS = 1;
export const DOOM_ACID_PROJECTILE = { baseCycles: 15, cyclesPerTile: 3, startHeight: 100, endHeight: 0 } as const;
/**
 * Where a spray's acid lands: a chain. The first lands on the tile `anchorFromCentre` from his centre toward the
 * delve's side, just outside his edge; each next lands within `reach` tiles of the tile one further out than
 * the last, never on that tile itself, each of the 24 as likely as another. RSP, delves 3 to 8 and deeper: 1,999
 * sprays, every first landing on that tile; 4,129 chained landings, none outside the rule, spread evenly
 * (chi-square 17.2 on 23 degrees of freedom).
 */
export const DOOM_ACID_SPRAY = { anchorFromCentre: 3, reach: 2 } as const;

/**
 * The acid a run opens with (simulator policy 23). W-A: acid carries over between delves and the floor is
 * cleared once, on reaching delve 6, so delve 8 opens on what delves 6 and 7 left.
 *
 * `earlier`: the new pools one of delves 6 and 7 leaves. BL (normal mode): delve 6 left 9, 18, 21 and 26, delve
 * 7 added 10 and 27, and delve 8 opened on 19, 34, 40 and 53. RSP (Leagues and Grid Master, faster kills): 21 to
 * 89 as delve 8 opened, 13 runs, and none as delve 6 did, 15 of 15.
 * `deep`: the new pools one pass of delve 8's rules leaves. BL: 16 and 17 over a whole delve 8.
 * `awayShare`: the most of a delve's pools laid after he surfaced from his burrow somewhere else. BL: 0 to 15 of
 * a delve's 8 to 28 new pools, 10 delves.
 * `deepDelve`: the delve the "deep" start opens on: delves 6 and 7, then delve 8's rules four times.
 * `earlierTiles`: the tiles a spray lands on in delves 6 and 7. RSP: 3 projectiles a spray, 444 of 444.
 */
export const DOOM_STARTING_ACID = {
  earlier: [9, 27],
  deep: [12, 20],
  awayShare: 0.5,
  deepDelve: 12,
  earlierTiles: 3,
  /** Sprays from one place before the pools still wanted are given up: its reach may be full, or off the floor. */
  spraysPerPlace: 200,
} as const;

/**
 * The Car Slam's hit: 25 to 39 in 22 hits on players with no damage reduction (RSP-1164, RSP-1168, delves 6
 * to 8; RSP-3285 and RSP-3340 cut every hit by 15%, as their trample hits of 34 against 40 show).
 * Open question 16 for the bounds.
 */
export const DOOM_CAR_SLAM_MIN_HIT = 25;
export const DOOM_CAR_SLAM_MAX_HIT = 39;

/**
 * The ground the Car Slam and the shockwave throw up (spotanims 3405 to 3407, one at random per tile): every
 * floor tile within 15 tiles of his centre whose squared distance from it is at most 250, each delayed by
 * its distance less 2 cycles (RSP: 37 Car Slams and 6 waves, 12,839 of 12,839 delays; no tile farther out).
 * A Car Slam skips the rocks and what they cover from his centre (98% of tiles agree with the cover the hit
 * uses), a wave the rocks and the earthen shield's 3 by 3. The hit is not limited to it (RSP-1168: a player
 * 21 tiles away was hit).
 */
export const DOOM_RIPPLE_REACH_SQUARED = 250;

/** RSP: the camera shakes (random 5 on all three axes) for 5 ticks as he burrows and 3 for each Car Slam. */
export const DOOM_SHAKE = { random: 5, burrowTicks: 5, slamTicks: 3, waveTicks: 1, lastWaveTicks: 3 } as const;

/**
 * The run's end: the explosion clip and its spotanim are sent the tick after his last step, 4 ticks
 * delayed, so they play two ticks before the Car Slam (RSP: 42 of 42, the ground 6 ticks after the clip).
 */
export const DOOM_EXPLOSION_CLIP_DELAY_CYCLES = 120;

/** The rocks falling as he burrows start 20 cycles late (RSP: every `dt2_guardian_rock_fall`). */
export const DOOM_FALLING_ROCK_DELAY_CYCLES = 20;

/** The eye's telegraph follows its spawn graphic by 60 cycles, on the same tile (RSP: 69 of 69). */
export const DOOM_EYE_TELEGRAPH_DELAY_CYCLES = 60;

/**
 * The beam: a head, three middle segments and an end, all flat at height 100 (RSP-3340: start 0, 1, 1, 1 and
 * 2; end 25, 26, 27, 28 and 29).
 */
export const DOOM_BEAM_SEGMENTS: readonly {
  readonly part: 'head' | 'middle' | 'end';
  readonly start: number;
  readonly end: number;
}[] = [
  { part: 'head', start: 0, end: 25 },
  { part: 'middle', start: 1, end: 26 },
  { part: 'middle', start: 1, end: 27 },
  { part: 'middle', start: 1, end: 28 },
  { part: 'end', start: 2, end: 29 },
];

/**
 * A shattering rock's debris: one projectile to each marked tile from 500 above the rock (one of eight
 * models at random), landing 60 cycles plus 3 a tile later; each tile's impact graphic is sent the tick
 * before the debris lands, delayed 3 cycles a tile (RSP: every Rock Throw). The split graphic stands 244 up.
 */
export const DOOM_DEBRIS_PROJECTILE = { baseCycles: 60, cyclesPerTile: 3, startHeight: 500, endHeight: 0 } as const;
export const DOOM_ROCK_SPLIT_HEIGHT = 244;

/**
 * Burrow timings: his burrowed form to the first run (BL: 23 of 23), a run's last step to its slam (RSP-1164: the
 * explosion clip the tick after the last step, the next run 13 ticks after it), the slam to the next run (BL: 26 of 27).
 */
export const DOOM_BURROW_TO_DASH_TICKS = 6;
export const DOOM_DASH_TO_SLAM_TICKS = 7;
export const DOOM_SLAM_TO_DASH_TICKS = 7;
/** The eye sits four tiles past the player (W-S). */
export const DOOM_DASH_OVERSHOOT_TILES = 4;
/** Burrowed projectiles: one every second tick of a dash, three ticks in flight (BL-A; RSP packets: end time 90). */
export const DOOM_CAR_PROJECTILE_FLIGHT_TICKS = 3;
/** W-S: a Car Slam destroys every unprotected rock within 15 tiles of his centre. */
export const DOOM_SLAM_RADIUS = 15;

/** Kill to burrow hole and to the Doom's removal (RSP-3343: despawn clip on 205, hole on 210, removed on 212). */
export const DOOM_HOLE_AFTER_KILL_TICKS = 5;
export const DOOM_REMOVE_AFTER_KILL_TICKS = 7;
/** Ticks from the delve 8 kill to the victory screen. Simulator policy, as the other bosses'. */
export const DOOM_VICTORY_DELAY_TICKS = 8;

/**
 * Killing him during a melee punish restores up to 32 Hitpoints, 24 Prayer and 25% special attack
 * energy, and the water clears acid in 3 by 3 areas (J-2025-08-06; W-S gives 28 and 14 instead: open
 * question 9). RSP-1164, RSP-3342: seven holy water projectiles leave his centre on the kill (start 0, end 30
 * to 210 a tick apart, angle 10, heights 600 to 0), each onto a tile within 4 of his centre with a shadow,
 * splashing one a tick; prayer rises 3 or so with each splash, about 24 in all.
 */
export const DOOM_HOLY_WATER = {
  hitpoints: 32,
  prayer: 24,
  specialEnergy: 25,
  splashes: 7,
  reach: 4,
  startHeight: 600,
  slope: 10,
} as const;

/** NPC ids (C, RL): the three forms, the larvae, the volatile earth and the earthen shield. */
export const DOOM_NPC_IDS = {
  doom: 14707,
  shielded: 14708,
  burrowed: 14709,
  larva: 14710,
  rangeLarva: 14711,
  magicLarva: 14712,
  meleeLarva: 14713,
  volatileEarth: 14714,
  earthenShield: 14715,
  giantRangeLarva: 14788,
  giantMagicLarva: 14789,
} as const;

/** Sequences (RL names; RSP-3340 for which is sent when). */
export const DOOM_SEQS = {
  idle: 12405,
  standardAttack: 12406,
  rockThrow: 12407,
  beamCharge: 12408,
  beamChargeLoop: 12409,
  beamCancel: 12410,
  beamFire: 12411,
  areaCharge: 12412,
  areaChargeLoop: 12413,
  areaSlam: 12414,
  areaSlamReturn: 12415,
  melee: 12416,
  burrowedMovement: 12417,
  emerge: 12418,
  burrowedExplosion: 12419,
  burrow: 12420,
  burrowIdle: 12421,
  despawn: 12422,
  earthIdle: 12431,
  earthSpawn: 12432,
  /** A node going with the rest as the earthen shield rises (RSP: two ticks before it goes). */
  earthDeath: 12433,
  /** A node the player destroys (RSP: 3 of 3, the tick after the hit). */
  earthPop: 12434,
  /** A node going with him as he dies (`npc_colosseum_crystal_despawn_01`; RSP: 11 of 11 deaths). */
  earthDespawn: 10800,
  shieldIdle: 12435,
  shieldSpawn: 12436,
  shieldDeath: 12437,
  larvaIdle: 12456,
  larvaSpawn: 12458,
  larvaDeath: 12459,
} as const;

/** Spot animations (RL names; RSP-3340 and RSP-3343 for which is sent when, and the projectile shapes). */
export const DOOM_SPOTANIMS = {
  projectileMelee: 3378,
  projectileMagic: 3379,
  projectileRange: 3380,
  impactMelee: 3381,
  impactMagic: 3382,
  impactRange: 3383,
  rockLaunchRange: 3384,
  rockLaunchMagic: 3385,
  rockSplitRange: 3386,
  rockSplitMagic: 3387,
  rockDebris: 3388,
  rockDebris2: 3389,
  rockDebris3: 3390,
  rockDebris4: 3391,
  rockDebris5: 3392,
  rockDebris6: 3393,
  rockDebris7: 3394,
  rockDebris8: 3395,
  rockImpact: 3404,
  areaSlamBoss: 3370,
  areaSlam: 3405,
  areaSlam2: 3406,
  areaSlam3: 3407,
  beamHead: 3409,
  beamMiddle: 3410,
  beamEnd: 3411,
  beamChargeUp: 3412,
  beamImpact: 3413,
  beamChargeUpBurrowed: 3414,
  dashTelegraph: 3415,
  dashTelegraphSpawn: 3416,
  larvaSpawn: 3417,
  larvaPlayerImpact: 3426,
  bloodSplatNorth: 3429,
  bloodSplatEast: 3430,
  bloodSplatSouth: 3431,
  bloodSplatWest: 3432,
  acidProjectile: 3445,
  rockCrumble: 2699,
  holyWater: 192,
  holyWaterShadow: 1446,
  holyWaterSplash: 68,
  emerge: 3372,
  burrowedMovement: 3371,
  burrowedExplosion: 3373,
  burrowedExplosionAoe: 3374,
  burrow: 3375,
  despawn: 3377,
  debrisShadow: 2380,
  fallingRock: 2529,
} as const;

/** The ground thrown up by a Car Slam or a wave, one of three per tile (RSP: 4,434, 4,332 and 4,406 uses). */
export const DOOM_RIPPLE_SPOTANIMS: readonly number[] = [
  DOOM_SPOTANIMS.areaSlam,
  DOOM_SPOTANIMS.areaSlam2,
  DOOM_SPOTANIMS.areaSlam3,
];
/** The eight debris models a shattering rock throws (RSP: each used, at random). */
export const DOOM_DEBRIS_SPOTANIMS: readonly number[] = [
  DOOM_SPOTANIMS.rockDebris,
  DOOM_SPOTANIMS.rockDebris2,
  DOOM_SPOTANIMS.rockDebris3,
  DOOM_SPOTANIMS.rockDebris4,
  DOOM_SPOTANIMS.rockDebris5,
  DOOM_SPOTANIMS.rockDebris6,
  DOOM_SPOTANIMS.rockDebris7,
  DOOM_SPOTANIMS.rockDebris8,
];
/** Acid's splash where its projectile lands, one of four at random (RSP: 1,563 to 1,574 uses each). */
export const DOOM_BLOOD_SPLAT_SPOTANIMS: readonly number[] = [
  DOOM_SPOTANIMS.bloodSplatNorth,
  DOOM_SPOTANIMS.bloodSplatEast,
  DOOM_SPOTANIMS.bloodSplatSouth,
  DOOM_SPOTANIMS.bloodSplatWest,
];

/** Scenery (C, RL): acid blood, the solid rock, and the burrow hole he leaves. */
// One const each, by the name pattern the cache trim reads (scripts/discoverCacheUsage.ts), so the
// trimmed cache keeps the models of the locs the scene draws itself.
export const DOOM_ACID_LOC_ID = 57283;
export const DOOM_ROCK_LOC_ID = 57286;
export const DOOM_HOLE_LOC_ID = 57285;
export const DOOM_LOCS = { acid: DOOM_ACID_LOC_ID, rock: DOOM_ROCK_LOC_ID, hole: DOOM_HOLE_LOC_ID } as const;

/**
 * The standard projectile as its packet describes it (RSP-3343, RSP-3340: start 55, angle 30,
 * progress 147, heights 387 to 100; the end time is the delve's flight).
 */
export const DOOM_STANDARD_PROJECTILE = {
  startCycles: 55,
  slope: 30,
  startOffset: 147,
  startHeight: 387,
  endHeight: 100,
} as const;
/** A rock's own projectiles and the burrowed ones (RSP-3340: start 0, angle 0, heights 100 to 100). */
export const DOOM_FLAT_PROJECTILE = {
  startCycles: 0,
  slope: 0,
  startOffset: 0,
  startHeight: 100,
  endHeight: 100,
} as const;
/** The thrown rock (RSP-3340: start 60, end 210, angle 50, progress 124, heights 340 to 500). */
export const DOOM_ROCK_LAUNCH_PROJECTILE = {
  startCycles: 60,
  endCycles: 210,
  slope: 50,
  startOffset: 124,
  startHeight: 340,
  endHeight: 500,
} as const;

/**
 * The sounds the server sends from the fight itself, beside the clips' own frame sounds (which play from the
 * cache). From the six RSP captures:
 * - area sounds: his being struck (10345 from his centre tile, range 9, once on each tick a block or damage
 *   splat lands on him: 3,076 of 3,076 ticks); a debris impact (10297 on each impact tile, range 1, with the
 *   impact graphic's delay: one per 3404); a rock splitting (10331 on the split tile, range 10: 138 of 138);
 *   a larva's blast (163 on the larva's own tile, range 7: one per blast, 100 of 100);
 * - sounds to the player alone: the beam firing (10344, with the beam's head: 62 of 64 beams), striking
 *   (10295, with its impact: 64 of 64), a larva's leak striking (5036, with its impact: 122 of 122), and the
 *   burrow's rumble (10303 at once, 10301 45 cycles on and 10372 160 on), sent once for each batch of up to
 *   four falling rocks (four at delve 8: 7 of 7 burrows; eight at delve 5, six at 6 and 7, three past 8). Its
 *   10303 is sent with `loops=5` and plays once here, as the Leviathan's rumble does: the audio player has no
 *   looping;
 * - and, to the player alone, each orb of his as it leaves him, by its style, timed to the orb's own start:
 *   55 cycles on for a standard attack's (215 of 215) and at once for a burrowed shot's (77 of 77). The orbs
 *   that leave a landed rock have none (0 of 260);
 * - and, to the player alone, an orb's impact on the tick it lands, by its style: the Leviathan's orb impacts
 *   (7026 ranged, 7023 magic, 7025 melee). An orb of his own attack or of his burrowed form has it only when it
 *   hurts (23 of 23 that did; none of 203 that a prayer blocked); an orb from a landed rock has it on every
 *   landing, blocked or not (242 of 242).
 */
export const DOOM_SOUNDS = {
  struck: { id: 10345, range: 9 },
  debrisImpact: { id: 10297, range: 1 },
  rockSplit: { id: 10331, range: 10 },
  larvaBlast: { id: 163, range: 7 },
  beamFire: 10344,
  beamImpact: 10295,
  larvaLeak: 5036,
  burrowRumble: [
    { id: 10303, delayCycles: 0 },
    { id: 10301, delayCycles: 45 },
    { id: 10372, delayCycles: 160 },
  ],
  /** Falling rocks to each sending of the rumble. */
  burrowRocksPerRumble: 4,
  orb: { range: 10341, magic: 10375, melee: 10367 },
  orbImpact: { range: 7026, magic: 7023, melee: 7025 },
} as const;
/** A semantic event for his being struck, with where the sound comes from: his centre. */
export const DOOM_STRUCK_EVENT = 'doom_struck';
/** A semantic event for an orb of his own leaving him: its style and the cycles until it starts to fly. */
export const DOOM_ORB_EVENT = 'doom_orb';
/** A semantic event for an orb landing on the player with its impact sound: its style. */
export const DOOM_ORB_IMPACT_EVENT = 'doom_orb_impact';

/** Chat lines (RSP-3340, RSP-3343, with their colours). */
export const DOOM_MESSAGES = {
  shieldResists: 'The demonic shield resists your attack!',
  larvaResists: 'The demonic larva seems resistant to your attack.',
} as const;
export const DOOM_PURPLE = '#a53fff';
export const DOOM_RED = '#ff3045';
