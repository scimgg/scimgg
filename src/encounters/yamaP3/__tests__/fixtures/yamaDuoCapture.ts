/**
 * Facts extracted from private recordings of the base fight with two players, cited by fight id. Selected
 * cases, the ones that disagree included; `docs/encounters/yama-facts-spec.md` §6 has the size of each sample.
 *
 * A is the player whose client recorded the fight and B the other. A client is sent both players' tiles and
 * splats, but only its own Shadow Crash. Ticks are sim ticks (0 = control) except in `DUO_AXE_REACH`, T is the
 * tick his attack starts, and tiles are sim tiles, Yama's his south-west one.
 */
import type { Coordinate } from '../../../../types/simulation';
import type { FireballAngle } from '../../constants';

export type DuoPlayer = 'A' | 'B';

/** Phase 3 attacks, by where both stood on T-2, T-1 and T. Yama stays on (29, 28). */
export interface RecordedSwing {
  readonly fight: string;
  readonly tick: number;
  readonly faced: DuoPlayer;
  readonly A: readonly [Coordinate, Coordinate, Coordinate];
  readonly B: readonly [Coordinate, Coordinate, Coordinate];
  /** Whom he turned to or kept, and everyone with a splat on T+1; null when he did not swing. */
  readonly swing: { readonly at: DuoPlayer; readonly splats: Partial<Record<DuoPlayer, number>> } | null;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const DUO_SWINGS: readonly RecordedSwing[] = [
  // He steps in on T-1.
  { fight: '8azUXZSS', tick: 61, faced: 'B', A: [[27, 29], [25, 31], [27, 31]], B: [[29, 34], [29, 33], [29, 33]], swing: { at: 'B', splats: { B: 0 } } },
  // He steps out on T, too late.
  { fight: 'QJiGbcta', tick: 47, faced: 'B', A: [[32, 33], [32, 33], [32, 35]], B: [[30, 36], [30, 36], [30, 36]], swing: { at: 'A', splats: { A: 0 } } },
  // Touching only his corner, with the other three tiles from them.
  { fight: '30hqdjEG', tick: 19, faced: 'B', A: [[27, 33], [25, 31], [27, 31]], B: [[30, 33], [28, 33], [29, 35]], swing: { at: 'B', splats: { B: 37 } } },
  // Under him.
  { fight: 'PuMCkHFa', tick: 19, faced: 'B', A: [[27, 33], [25, 31], [27, 31]], B: [[31, 28], [31, 30], [31, 32]], swing: { at: 'B', splats: { B: 0 } } },
  // The other two tiles from the one struck, and beside him a tick late.
  { fight: 'LdVRAdeb', tick: 33, faced: 'B', A: [[38, 31], [36, 31], [34, 31]], B: [[36, 31], [34, 31], [34, 31]], swing: { at: 'B', splats: { B: 0 } } },
  // The one he faced has just stepped out, so he turns.
  { fight: 'P_9FOTxu', tick: 47, faced: 'A', A: [[32, 33], [32, 35], [33, 36]], B: [[29, 33], [29, 33], [29, 33]], swing: { at: 'B', splats: { B: 11 } } },
  // The only one with both beside him. He turned away from the one he faced.
  { fight: 'K5FlqjmT', tick: 26, faced: 'B', A: [[32, 33], [32, 33], [32, 35]], B: [[32, 33], [32, 33], [32, 35]], swing: { at: 'A', splats: { A: 34, B: 0 } } },
  // Beside him on T alone, on T-2 alone, and on both but not on T-1.
  { fight: 'PuMCkHFa', tick: 12, faced: 'B', A: [[38, 31], [36, 31], [34, 31]], B: [[37, 32], [38, 31], [36, 31]], swing: null },
  { fight: 'yRvsra55', tick: 47, faced: 'A', A: [[32, 33], [32, 35], [33, 36]], B: [[30, 36], [30, 36], [30, 36]], swing: null },
  { fight: 'u12TXFyR', tick: 47, faced: 'A', A: [[32, 33], [32, 35], [32, 33]], B: [[30, 36], [30, 36], [30, 36]], swing: null },
];

/**
 * Swings of phases 1 and 2 with both players near him: the tiles on T-1, and the splat the other one took on
 * T+1, if any. `tick` counts from the start of the recording.
 */
export interface RecordedAxeReach {
  readonly fight: string;
  readonly tick: number;
  readonly yama: Coordinate;
  readonly target: Coordinate;
  readonly other: Coordinate;
  readonly splat: number | null;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const DUO_AXE_REACH: readonly RecordedAxeReach[] = [
  { fight: 'PuMCkHFa', tick: 744, yama: [29, 28], target: [28, 30], other: [28, 30], splat: 42 },
  { fight: '-SITfuSe', tick: 54, yama: [29, 28], target: [30, 33], other: [31, 33], splat: 34 },
  { fight: 'CFYT0p5h', tick: 191, yama: [29, 30], target: [30, 33], other: [30, 35], splat: 0 },
  { fight: '30hqdjEG', tick: 116, yama: [29, 28], target: [28, 30], other: [31, 27], splat: 38 },
  // Beside him, but four tiles from the target.
  { fight: '-EdzDadS', tick: 41, yama: [29, 28], target: [28, 30], other: [32, 33], splat: null },
  { fight: 'g0HfanRD', tick: 36, yama: [28, 28], target: [28, 31], other: [32, 33], splat: null },
  // Near the target, but not beside him.
  { fight: 'REfuCmP0', tick: 50, yama: [29, 28], target: [30, 33], other: [31, 34], splat: null },
  { fight: 'x64Ge_gL', tick: 226, yama: [29, 28], target: [28, 30], other: [25, 28], splat: null },
];

/** Two that disagree with three tiles: a splat from six away, and none on one who had landed five ticks before. */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const DUO_AXE_REACH_EXCEPTIONS: readonly RecordedAxeReach[] = [
  { fight: 'CFYT0p5h', tick: 271, yama: [29, 28], target: [28, 28], other: [34, 28], splat: 20 },
  { fight: 'MPBisLdV', tick: 184, yama: [29, 30], target: [28, 32], other: [30, 35], splat: null },
];

/**
 * Void flares that reached their fuse: the splats on each player (T+1) and the heals on Yama (T), and what the
 * flare had left of its 71 hitpoints. Two on one tick are one row: which splat belongs to which is not shown.
 */
export interface RecordedExplosion {
  readonly fight: string;
  readonly tick: number;
  readonly A: readonly number[];
  readonly B: readonly number[];
  /** Whose Shadow Crash has the NE-SW diagonal: read off A's own sets, so for B it follows from A's being NW-SE. */
  readonly neSw: DuoPlayer;
  readonly heals: readonly number[];
  readonly flareHp: number;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const DUO_EXPLOSIONS: readonly RecordedExplosion[] = [
  { fight: 'kaS3CmDx', tick: 86, A: [10], B: [12], neSw: 'A', heals: [13], flareHp: 14 },
  { fight: 'PuMCkHFa', tick: 36, A: [13], B: [16], neSw: 'A', heals: [17], flareHp: 32 },
  { fight: 'JiyltXsJ', tick: 86, A: [27], B: [24], neSw: 'A', heals: [36], flareHp: 71 },
  { fight: 'LdVRAdeb', tick: 50, A: [23], B: [27], neSw: 'A', heals: [30], flareHp: 71 },
  { fight: 'ZRQYkUCz', tick: 78, A: [26], B: [23], neSw: 'A', heals: [34], flareHp: 71 },
  { fight: 'hDr1fETz', tick: 43, A: [27], B: [27], neSw: 'A', heals: [36], flareHp: 71 },
  { fight: 'f2CnG7Py', tick: 86, A: [24], B: [25], neSw: 'B', heals: [33], flareHp: 71 },
  { fight: 'Vg2brmxW', tick: 86, A: [8], B: [10], neSw: 'B', heals: [13], flareHp: 2 },
  // B took 12 from something else on the same tick.
  { fight: 'xkHSOYGu', tick: 86, A: [10], B: [6], neSw: 'B', heals: [8], flareHp: 2 },
  { fight: 'LE7KBufz', tick: 86, A: [27, 24], B: [26, 25], neSw: 'A', heals: [36, 32], flareHp: 71 },
  { fight: '_FYd9QV-', tick: 86, A: [25, 25], B: [23, 27], neSw: 'B', heals: [30, 36], flareHp: 71 },
];

/** The same with one player there: B had died or left, or never was. */
// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const LONE_EXPLOSIONS: readonly (Pick<RecordedExplosion, 'fight' | 'tick' | 'A' | 'heals' | 'flareHp'> & { readonly B: 'died' | 'left' | 'none' })[] = [
  { fight: '4KqnftAE', tick: 86, B: 'died', A: [26, 27], heals: [69, 72], flareHp: 71 },
  { fight: 'jsKl0imv', tick: 156, B: 'died', A: [23], heals: [61], flareHp: 68 },
  { fight: 'PuMCkHFa', tick: 86, B: 'left', A: [10], heals: [26], flareHp: 15 },
  { fight: 'LdZudOgj', tick: 226, B: 'none', A: [27, 26], heals: [72, 69], flareHp: 71 },
];

/**
 * Every readable roll of a base flare's explosion, by the hitpoints the flare had left and how many players
 * were there: the splats, each confirmed by the heal or alone on its tick. Those of phase 3, where a flare
 * spawns on 71 hitpoints, and those of phases 1 and 2, where it spawns on 140.
 */
export interface RecordedFlareRolls {
  readonly flareHp: number;
  readonly players: 1 | 2;
  readonly rolls: readonly number[];
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const PHASE_3_FLARE_ROLLS: readonly RecordedFlareRolls[] = [
  { flareHp: 2, players: 2, rolls: [6, 8, 10, 10] },
  { flareHp: 14, players: 2, rolls: [10, 12] },
  { flareHp: 15, players: 1, rolls: [10] },
  { flareHp: 30, players: 2, rolls: [14, 15, 16, 17] },
  { flareHp: 32, players: 2, rolls: [13, 14, 16, 17] },
  { flareHp: 68, players: 1, rolls: [23] },
  // Four of these six are from solo fights; the other lone rolls are a survivor's.
  { flareHp: 71, players: 1, rolls: [23, 23, 26, 26, 27, 27] },
  { flareHp: 71, players: 2, rolls: [
    23, 23, 23, 23, 23, 23, 23, 24, 24, 24, 24, 24, 24, 24, 24, 24, 25, 25, 25, 25,
    25, 25, 25, 25, 25, 26, 26, 26, 26, 27, 27, 27, 27, 27, 27, 27, 27, 27, 27, 27,
  ] },
];

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const EARLIER_PHASE_FLARE_ROLLS: readonly RecordedFlareRolls[] = [
  { flareHp: 2, players: 2, rolls: [6, 7] },
  { flareHp: 26, players: 2, rolls: [13, 14] },
  { flareHp: 53, players: 1, rolls: [20] },
  { flareHp: 55, players: 1, rolls: [20, 22, 22] },
  { flareHp: 56, players: 1, rolls: [20, 21, 23, 23, 24] },
  { flareHp: 56, players: 2, rolls: [22, 22] },
  { flareHp: 60, players: 1, rolls: [20] },
  { flareHp: 60, players: 2, rolls: [22, 22, 24, 24] },
  { flareHp: 62, players: 2, rolls: [21, 22] },
  { flareHp: 140, players: 2, rolls: [41, 41, 41, 42, 43, 43, 43, 44, 44, 44, 45, 45] },
];

/** This one killed A, whose splat stops at the 6 hitpoints they had: the heal is a roll of 20. */
export const CAPPED_LONE_EXPLOSION = { fight: 'CokkEhnJ', tick: 134, B: 'died', A: 6, heal: 53, flareHp: 44 } as const;

/**
 * Whole Shadow Crash bursts seen from both sides, one for each way the two can open. `paths` are the tiles at
 * the end of T-1 to T+12; `struck`, the ticks after T on which a set hurt its player. A's splat on T+8 in
 * `kgg9gKdV` is left out: his axe landed on that tick.
 */
export interface RecordedBurst {
  readonly fight: string;
  readonly tick: number;
  readonly lines: Readonly<Record<DuoPlayer, readonly [FireballAngle, FireballAngle, FireballAngle]>>;
  /** Where each set was centered. */
  readonly centers: Readonly<Record<DuoPlayer, readonly [Coordinate, Coordinate, Coordinate]>>;
  readonly paths: Readonly<Record<DuoPlayer, readonly Coordinate[]>>;
  readonly struck: Readonly<Record<DuoPlayer, readonly number[]>>;
}

// biome-ignore format: a path a line keeps the fixture reviewable
export const DUO_BURSTS: readonly RecordedBurst[] = [
  {
    fight: 'Is-Rjrfa', tick: 96,
    lines: { A: ['vertical', 'diagonal-alt', 'horizontal'], B: ['horizontal', 'diagonal', 'vertical'] },
    centers: { A: [[30, 38], [30, 36], [29, 37]], B: [[30, 35], [30, 34], [32, 35]] },
    paths: {
      A: [[30, 38], [30, 38], [30, 38], [30, 38], [30, 36], [30, 36], [31, 35], [31, 35], [29, 37], [29, 37], [29, 37], [29, 36], [29, 36], [29, 36]],
      B: [[30, 35], [30, 33], [30, 35], [30, 33], [30, 33], [30, 34], [30, 34], [30, 34], [32, 35], [31, 35], [31, 35], [31, 34], [31, 34], [31, 33]],
    },
    struck: { A: [6], B: [12] },
  },
  {
    fight: '5ADOz-F2', tick: 26,
    lines: { A: ['horizontal', 'diagonal-alt', 'vertical'], B: ['vertical', 'diagonal', 'horizontal'] },
    centers: { A: [[30, 37], [30, 36], [29, 37]], B: [[30, 33], [29, 33], [30, 34]] },
    paths: {
      A: [[30, 37], [30, 37], [30, 37], [30, 37], [30, 37], [30, 36], [30, 36], [30, 36], [29, 37], [29, 37], [30, 37], [30, 37], [30, 37], [30, 38]],
      B: [[30, 35], [30, 33], [30, 33], [30, 33], [30, 33], [29, 33], [29, 33], [30, 34], [30, 34], [30, 33], [30, 33], [30, 33], [30, 33], [30, 33]],
    },
    struck: { A: [], B: [9] },
  },
  {
    fight: 'kgg9gKdV', tick: 5,
    lines: { A: ['vertical', 'diagonal', 'horizontal'], B: ['horizontal', 'diagonal-alt', 'vertical'] },
    centers: { A: [[30, 33], [30, 33], [30, 34]], B: [[30, 37], [30, 36], [29, 38]] },
    paths: {
      A: [[30, 35], [30, 35], [30, 33], [30, 35], [30, 33], [30, 33], [29, 33], [29, 33], [30, 34], [30, 35], [30, 35], [30, 35], [30, 35], [30, 35]],
      B: [[30, 37], [30, 37], [30, 37], [30, 37], [30, 37], [30, 36], [30, 36], [30, 36], [29, 38], [29, 38], [28, 38], [28, 38], [28, 38], [30, 37]],
    },
    struck: { A: [5, 9], B: [] },
  },
  {
    fight: 'K5Omdc4P', tick: 26,
    lines: { A: ['horizontal', 'diagonal', 'vertical'], B: ['vertical', 'diagonal-alt', 'horizontal'] },
    centers: { A: [[30, 33], [30, 34], [30, 33]], B: [[30, 38], [29, 38], [30, 37]] },
    paths: {
      A: [[30, 34], [30, 33], [30, 33], [30, 33], [30, 34], [30, 34], [30, 34], [30, 34], [30, 33], [29, 33], [29, 33], [29, 33], [29, 33], [29, 33]],
      B: [[30, 38], [30, 38], [30, 38], [30, 38], [30, 38], [29, 38], [29, 38], [29, 38], [30, 37], [30, 35], [30, 35], [30, 37], [30, 37], [30, 37]],
    },
    struck: { A: [], B: [11, 12] },
  },
];

/**
 * Sets of other fights, seen from A's side alone. B's own set is not shown, so this is its line told by its
 * hits: A's line in the same place, B's tile the tick before the set (`aim`) and as it explodes (`at`), and
 * whether that explosion hurt them. The tiles are ones that A's line and the one crossing it do not share.
 */
export interface RecordedUnseenSet {
  readonly fight: string;
  readonly tick: number;
  readonly lineOfA: FireballAngle;
  readonly aim: Coordinate;
  readonly at: Coordinate;
  readonly struck: boolean;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const DUO_UNSEEN_SETS: readonly RecordedUnseenSet[] = [
  { fight: '4mI3USkd', tick: 62, lineOfA: 'horizontal', aim: [30, 35], at: [30, 33], struck: true },
  { fight: 'DnMkkG9V', tick: 62, lineOfA: 'vertical', aim: [32, 37], at: [31, 37], struck: true },
  { fight: 'U2firuPF', tick: 10, lineOfA: 'diagonal-alt', aim: [29, 36], at: [30, 35], struck: true },
  { fight: 'nm27B2Rz', tick: 10, lineOfA: 'diagonal', aim: [30, 38], at: [32, 39], struck: true },
  { fight: 'np3Gb_VP', tick: 77, lineOfA: 'horizontal', aim: [30, 38], at: [28, 38], struck: false },
  { fight: 'F50_rdL8', tick: 98, lineOfA: 'vertical', aim: [30, 38], at: [30, 36], struck: false },
  { fight: 'kaS3CmDx', tick: 59, lineOfA: 'diagonal-alt', aim: [29, 33], at: [28, 31], struck: false },
  { fight: 'TSkPT-y0', tick: 80, lineOfA: 'diagonal', aim: [30, 35], at: [29, 36], struck: false },
];

/** The only one of 2,421 that disagrees. */
export const DUO_UNSEEN_SET_EXCEPTION: RecordedUnseenSet = {
  fight: 'XnQxthgx',
  tick: 98,
  lineOfA: 'horizontal',
  aim: [30, 38],
  at: [31, 40],
  struck: false,
};

/** Every attack from control on, with both players' tiles on T-1. */
export interface RecordedDuoFight {
  readonly fight: string;
  readonly attacks: readonly {
    readonly tick: number;
    readonly kind: 'magic' | 'range' | 'melee' | 'crash';
    /** Whom he faces on T. */
    readonly faces: DuoPlayer;
    readonly A: Coordinate;
    readonly B: Coordinate | null;
    /** A cast's splats on T+3. */
    readonly splats?: Partial<Record<DuoPlayer, number>>;
    /** Whether A was thrown a Shadow Crash on this beat. */
    readonly crash?: true;
  }[];
  /** The corners filled, in no order within a tick, and when the players killed them where it made room for more. */
  readonly flares: readonly {
    readonly tick: number;
    readonly corners: readonly Coordinate[];
    readonly killedOn?: number;
  }[];
  /** The tick B died on. */
  readonly deathOfB?: number;
}

// biome-ignore format: one extracted record per line keeps the fixture reviewable
export const DUO_FIGHTS: readonly RecordedDuoFight[] = [
  // A swing on a crash beat, a death, a swing after it, and a later-cycle beat (96) with a cast and a crash.
  {
    fight: 'CokkEhnJ',
    attacks: [
      { tick: 5, kind: 'crash', faces: 'A', A: [33, 36], B: [32, 37], crash: true },
      { tick: 12, kind: 'magic', faces: 'A', A: [36, 31], B: [36, 31], splats: { A: 3, B: 0 } },
      { tick: 19, kind: 'range', faces: 'A', A: [25, 31], B: [25, 31], splats: { A: 0, B: 2 } },
      { tick: 26, kind: 'melee', faces: 'B', A: [32, 35], B: [28, 33] },
      { tick: 33, kind: 'magic', faces: 'B', A: [36, 31], B: [30, 36], splats: { A: 0, B: 0 } },
      { tick: 40, kind: 'range', faces: 'B', A: [25, 31], B: [30, 36], splats: { A: 0, B: 0 } },
      { tick: 47, kind: 'magic', faces: 'B', A: [32, 35], B: [30, 36], splats: { A: 0, B: 2 } },
      { tick: 54, kind: 'crash', faces: 'B', A: [36, 31], B: [30, 36], crash: true },
      { tick: 61, kind: 'range', faces: 'B', A: [25, 31], B: [31, 36], splats: { A: 3, B: 1 } },
      { tick: 68, kind: 'magic', faces: 'B', A: [32, 35], B: [30, 36], splats: { A: 0, B: 2 } },
      { tick: 75, kind: 'crash', faces: 'B', A: [36, 31], B: [30, 36], crash: true },
      { tick: 82, kind: 'range', faces: 'B', A: [25, 31], B: [31, 36], splats: { A: 0, B: 18 } },
      { tick: 89, kind: 'magic', faces: 'A', A: [32, 35], B: null, splats: { A: 0 } },
      { tick: 96, kind: 'range', faces: 'A', A: [36, 31], B: null, splats: { A: 2 }, crash: true },
      { tick: 103, kind: 'magic', faces: 'A', A: [25, 31], B: null, splats: { A: 2 } },
      { tick: 110, kind: 'range', faces: 'A', A: [32, 35], B: null, splats: { A: 2 } },
      { tick: 117, kind: 'melee', faces: 'A', A: [34, 31], B: null },
      { tick: 124, kind: 'crash', faces: 'A', A: [25, 31], B: null, crash: true },
      { tick: 131, kind: 'magic', faces: 'A', A: [26, 34], B: null, splats: { A: 0 } },
    ],
    flares: [
      { tick: 26, corners: [[35, 25]] },
      { tick: 61, corners: [[38, 33], [26, 25]] },
      { tick: 117, corners: [[23, 33]] },
      { tick: 131, corners: [[38, 33], [35, 25]] },
    ],
    deathOfB: 85,
  },
  // Swings on a crash beat, on the flare pair's own beat, and on the beat after.
  {
    fight: 'ZRQYkUCz',
    attacks: [
      { tick: 5, kind: 'crash', faces: 'B', A: [33, 36], B: [33, 36], crash: true },
      { tick: 12, kind: 'magic', faces: 'B', A: [36, 31], B: [36, 31], splats: { A: 0, B: 0 } },
      { tick: 19, kind: 'range', faces: 'B', A: [25, 31], B: [25, 31], splats: { A: 2, B: 3 } },
      { tick: 26, kind: 'crash', faces: 'B', A: [32, 35], B: [32, 35], crash: true },
      { tick: 33, kind: 'magic', faces: 'B', A: [36, 31], B: [36, 31], splats: { A: 0, B: 0 } },
      { tick: 40, kind: 'range', faces: 'B', A: [27, 33], B: [30, 35], splats: { A: 0, B: 2 } },
      { tick: 47, kind: 'magic', faces: 'B', A: [30, 36], B: [31, 35], splats: { A: 2, B: 0 } },
      { tick: 54, kind: 'melee', faces: 'B', A: [30, 36], B: [31, 33] },
      { tick: 61, kind: 'melee', faces: 'B', A: [30, 36], B: [31, 33] },
      { tick: 68, kind: 'melee', faces: 'B', A: [30, 36], B: [31, 33] },
    ],
    flares: [
      { tick: 54, corners: [[26, 25]], killedOn: 65 },
      { tick: 61, corners: [[38, 33], [35, 25], [23, 33]] },
      { tick: 68, corners: [[26, 25]] },
    ],
  },
];

/** Where both players of all 259 fights landed, and how many on each tile. */
// biome-ignore format: a row a line, as the square lies from north to south
export const DUO_LANDINGS: readonly (readonly [Coordinate, number])[] = [
  [[30, 39], 60], [[31, 39], 49], [[32, 39], 46],
  [[30, 38], 57], [[31, 38], 57], [[32, 38], 66],
  [[30, 37], 59], [[31, 37], 55], [[32, 37], 69],
];
