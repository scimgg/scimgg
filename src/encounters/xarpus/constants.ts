import type { NpcFormulaStats } from '../../core/actors/types';
import type { Coordinate } from '../../types/simulation';

/**
 * Normal Mode Xarpus. Every timing, id and tile here is sourced in
 * docs/encounters/xarpus-facts-spec.md; the simulator's own choices are in xarpus-policy.md.
 */
export const XARPUS_KIND = 'xarpus';
export const XARPUS_MAP_SQUARE = { x: 49, y: 68 } as const;
export const XARPUS_MAP_LEVEL = 1;
export const XARPUS_ROOM = { minX: 27, maxX: 41, minY: 28, maxY: 42 } as const;
export const XARPUS_PLAYER_START: Coordinate = [34, 29];

export const XARPUS_ID = 'xarpus';
export const XARPUS_FEEDING_ID = 'xarpus-feeding';
export const XARPUS_DEATH_FORM_ID = 'xarpus-death-form';
export const XARPUS_FEEDING_NPC_ID = 8339;
export const XARPUS_NPC_ID = 8340;
export const XARPUS_DEATH_FORM_NPC_ID = 8341;
export const XARPUS_FEEDING_TILE: Coordinate = [33, 34];
export const XARPUS_FEEDING_SIZE = 3;
export const XARPUS_TILE: Coordinate = [32, 33];
export const XARPUS_SIZE = 5;
/** His centre tile: every flight starts here and every distance is measured from it. */
export const XARPUS_CENTER: Coordinate = [34, 35];

export const XARPUS_SEQS = {
  feeding: 8060,
  flyUp: 8061,
  idle: 8058,
  spit: 8059,
  death: 8062,
  deathForm: 8063,
  pool: 8068,
} as const;
export const XARPUS_POOL_LOC_ID = 32744;
export const XARPUS_SPOTS = {
  /** Plus the pool's rotation. */
  poolEnd: 1551,
  spit: 1555,
  splash: 1556,
  guano: 1557,
} as const;
export const XARPUS_SPOT_ANIM_IDS: readonly number[] = [1551, 1552, 1553, 1554, 1555, 1556, 1557];

/** The largest raid the Theatre of Blood takes. */
export const XARPUS_MAX_RAID_SCALE = 5;
/**
 * By raid scale, from 1. The feeding health bar's maximum is his start and every orb the exhumed could heal
 * him for.
 */
export const XARPUS_HP_BY_SCALE: readonly { readonly start: number; readonly feedingMax: number }[] = [
  { start: 3750, feedingMax: 4870 },
  { start: 3750, feedingMax: 4902 },
  { start: 3750, feedingMax: 4902 },
  { start: 4375, feedingMax: 5455 },
  { start: 5000, feedingMax: 6152 },
];

/** Policy: ticks a base start leaves before he gets up, and an enrage start before he screeches. */
export const XARPUS_LEAD_IN_TICKS = 8;

export const XARPUS_FIRST_SPIT = 9;
export const XARPUS_SPIT_INTERVAL = 4;
/** The first tick after he gets up on which he drops guano, on a player who ended the one before under him. */
export const XARPUS_FIRST_GUANO = 7;
/**
 * He screeches at or below this share of his phase 2 start, which recorded rooms put between 33.262% and 33.265%.
 * In the game the hitpoints it comes to rise with every orb that heals him first; here none does.
 */
const SCREECH_SHARE = 0.33263;
export const xarpusScreechHp = (start: number): number => Math.floor(start * SCREECH_SHARE);
/** Blert's solo Normal rooms (facts spec, "Splatters"). */
export const XARPUS_TWO_SPLATTERS_CHANCE = 0.49;
/** Policy: the severity whose first hit is the Wiki's 2. */
export const XARPUS_POISON_SEVERITY = 10;
export const XARPUS_ACID_DAMAGE: readonly [number, number] = [4, 8];
/** Acid landing on the player's own tile, and beside them. */
export const XARPUS_DIRECT_SPLASH_DAMAGE: readonly [number, number] = [5, 9];
export const XARPUS_SPLASH_DAMAGE: readonly [number, number] = [3, 6];
/** The same for acid landing on a tile that already had a pool. The first is policy. */
export const XARPUS_DIRECT_SPLASH_ON_POOL_DAMAGE: readonly [number, number] = [7, 11];
export const XARPUS_SPLASH_ON_POOL_DAMAGE: readonly [number, number] = [5, 8];
/** One range per dropping, in order. */
export const XARPUS_GUANO_DAMAGE: readonly (readonly [number, number])[] = [
  [4, 7],
  [3, 6],
];
export const XARPUS_POOL_HIT_DELAY = 2;

export const XARPUS_STARE_INTERVAL = 8;
export const XARPUS_RETALIATION_DAMAGE: readonly [number, number] = [50, 75];

export const XARPUS_DEATH_REMOVE_TICKS = 3;

export const XARPUS_SOUND_EVENT = 'xarpus_sound';
export const XARPUS_SOUNDS = {
  pool: { id: 4005, range: 7 },
  splash: { id: 3944, range: 7 },
  screech: { id: 4007, range: 15 },
  retaliation: { id: 604, range: 8 },
  guano: { id: 2285, range: 4, delayCycles: 20 },
  /** The server's cue on the killing tick; his death form's own clip plays it again a tick later. */
  death: { id: 3549, range: 10 },
} as const;
export type XarpusSound = keyof typeof XARPUS_SOUNDS;
/** Played to the attacker alone, at full volume, for each hitsplat on him, misses included. */
export const XARPUS_HIT_SOUND = 4018;
export const XARPUS_HIT_SOUND_EVENT = 'xarpus_hit_sound';

// https://oldschool.runescape.wiki/w/Xarpus?oldid=15315550, Normal Mode
export const XARPUS_STATS: NpcFormulaStats = {
  levels: { attack: 1, strength: 1, defence: 250, ranged: 100, magic: 220 },
  offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
  defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 160, rangedStandard: 160, rangedHeavy: 160, magic: 0 },
  elementalWeakness: { element: 'air', percent: 50 },
  poisonResistance: 100,
};
