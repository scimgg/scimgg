/**
 * Tumeken's Warden and the phantoms of the enrage: cache ids, stats and attack timing.
 *
 * Ids, sizes and clip lengths are pinned cache 2772. Observed values are described in
 * docs/encounters/wardens-facts-spec.md, and the simulator's own choices in wardens-policy.md.
 */
import type { NpcFormulaStats } from '../../core/actors/types';

export const TUMEKENS_WARDEN_NPC_ID = 11762;
/** The five actors that take the Warden's place as he dies. */
export const WARDEN_REMAINS_NPC_ID = 11765;
/** The figure behind the Warden, before and from the first enrage attack. */
export const AMASCUT_PHANTOM_NPC_ID = 11767;
export const AMASCUT_PHANTOM_ENRAGED_NPC_ID = 11768;
export const ZEBAK_PHANTOM_NPC_ID = 11774;
export const BABA_PHANTOM_NPC_ID = 11775;

export const WARDEN_SIZE = 5;
export const PHANTOM_SIZE = 5;
export const AMASCUT_PHANTOM_SIZE = 8;

export const WARDEN_SEQS = {
  /** The heal. */
  enrage: 9684,
  /** Loops for the rest of the fight. */
  enraged: 9685,
} as const;
/** The remains' clips, by actor from where he stood back to the phantom behind him. */
export const WARDEN_REMAINS_SEQ_IDS = [9691, 9692, 9693, 9694, 9695] as const;
export const AMASCUT_PHANTOM_ENRAGE_SEQ_ID = 9718;
export const ZEBAK_PHANTOM_ATTACK_SEQ_ID = 9626;
export const BABA_PHANTOM_ATTACK_SEQ_ID = 9743;

export const WARDENS_PHANTOM_SPOTANIMS = {
  zebakMagic: 2176,
  zebakRanged: 2178,
  /** The same from Crondis path level 2 (`ZEBAK_SECOND_GRAPHIC_LEVEL`). */
  zebakMagicSecond: 2177,
  zebakRangedSecond: 2179,
  /** Where his shot bursts over the floor. */
  zebakMagicBurst: 2186,
  zebakRangedBurst: 2185,
  /** What it splits into, one for each player; a ranged one is any of four. */
  zebakMagicSplit: 2181,
  zebakRangedSplits: [2187, 2188, 2189, 2190],
  zebakMagicImpact: 131,
  zebakRangedImpact: 1103,
  babaRock: 2250,
  /** Insanity's. */
  babaFastRock: 2251,
} as const;

/** https://oldschool.runescape.wiki/w/Tumeken%27s_Warden: solo Hitpoints at raid level 0. */
export const WARDEN_BASE_HP = 880;
/** The wiki's Defence, which the enrage restores, and the lowest a drain takes it. */
const WARDEN_BASE_DEFENCE = 180;
export const WARDEN_DEFENCE_FLOOR = 120;

/**
 * The Warden's infobox stats at raid level 0 (https://oldschool.runescape.wiki/w/Tumeken%27s_Warden).
 * Kept here until the Wiki sync adds NPC 11762 to `monsters.json` (`AWAITING_MONSTER_DATA_SYNC`).
 */
export const WARDEN_BASE_STATS: NpcFormulaStats = {
  freezeResistance: 100,
  poisonResistance: 100,
  elementalWeakness: { element: 'earth', percent: 50 },
  levels: { attack: 150, strength: 150, defence: WARDEN_BASE_DEFENCE, ranged: 150, magic: 150 },
  offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
  defensive: { stab: 40, slash: 40, crush: 20, rangedLight: 20, rangedStandard: 20, rangedHeavy: 20, magic: 20 },
};

/**
 * Ba-Ba's rock: it lands this many ticks after the attack, on the tile the player began that tick on,
 * for `floor(roll x damage multiplier)` whatever they pray (docs/encounters/wardens-facts-spec.md). The
 * Apmeken path level is part of that multiplier and changes nothing else here.
 */
export const BABA_ROCK_IMPACT_TICKS = 6;
export const BABA_FAST_ROCK_IMPACT_TICKS = 4;
export const BABA_ROCK_ROLL: [number, number] = [13, 17];
export const BABA_ROCK_DELAY_CYCLES = 20;

/** The Crondis path levels from which Zebak throws his second pair of projectiles, and from which they fly faster. */
export const ZEBAK_SECOND_GRAPHIC_LEVEL = 2;
export const ZEBAK_FAST_SHOT_LEVEL = 4;
/**
 * When Zebak's shot bursts over the floor, in client cycles from the attack, how long what it splits into
 * then flies, and the tick after the attack it hits on (docs/encounters/wardens-facts-spec.md).
 */
export const ZEBAK_SHOT_TIMING = { burstCycles: 120, splitCycles: 90, impactTicks: 8 } as const;
export const ZEBAK_FAST_SHOT_TIMING = { burstCycles: 90, splitCycles: 60, impactTicks: 6 } as const;
/** Its first flight: the tiles it leaves and reaches, and the client cycle it leaves on. */
export const ZEBAK_SHOT = {
  from: [39, 36],
  to: [37, 39],
  startCycles: 30,
  startHeight: 200,
  burstHeight: 500,
  slope: 20,
} as const;
export const ZEBAK_SPLIT = { endHeight: 90, slope: 127 } as const;

/** FITTED: the chance that he changes style after one to six or more attacks in a row in it. */
export const ZEBAK_STYLE_CHANGE_CHANCES = [0.2, 0.23, 0.26, 0.29, 0.34, 0.41] as const;
/** FITTED: his highest hit without the right prayer, before the damage multiplier. */
export const ZEBAK_BASE_MAX_HIT = 16;

/**
 * Simulator policy: Zebak's magic and ranged level and attack bonus, for the accuracy roll the recordings
 * imply. His own are not known; these miss a geared player about one time in ten, as his recorded zeros
 * suggest.
 */
export const ZEBAK_ACCURACY_LEVEL = 150;
export const ZEBAK_ACCURACY_BONUS = 150;
