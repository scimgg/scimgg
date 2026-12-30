import type { Coordinate } from '../../../../types/simulation';

// Facts extracted from one recording of the REGULAR Whisperer (not Awakened) made with the Scim recorder (schema 8): 20261215-170108-manual.jsonl, a full kill on 2026-12-15, region 10595 and its Shadow Realm twin 9571. The recording is private and stays out of the repository.
// Ticks are the recorder's, less 183: the tick of her emerge clip and the knock-back. Tiles are local to the map square: template tile minus (2624, 6336), or minus (2368, 6336) in the Shadow Realm.

/** Her south-west tile, the player's after the knock-back, and the screech's. */
export const CAPTURE_TILES: Readonly<Record<'boss' | 'start' | 'screech', Coordinate>> = {
  boss: [31, 32],
  start: [32, 38],
  screech: [31, 20],
};

/** The first shot of each volley before the enrage, with the specials begun by then. */
export const CAPTURE_VOLLEYS: readonly { readonly tick: number; readonly specials: number }[] = [
  { tick: 8, specials: 0 },
  { tick: 18, specials: 0 },
  { tick: 28, specials: 0 },
  { tick: 38, specials: 0 },
  { tick: 153, specials: 2 },
  { tick: 161, specials: 2 },
  { tick: 169, specials: 2 },
  { tick: 222, specials: 3 },
];

/** A regular volley's shots, one a tick. */
export const CAPTURE_VOLLEY_SHOTS = 3;

/** The tick of each tentacle wave's rise, in the order of the volleys above. */
export const CAPTURE_TENTACLE_RISES: readonly number[] = [12, 22, 32, 42, 157, 165, 173, 226];

/** A wave's later steps, counted from its rise: cycles for what is drawn, ticks for what hits. */
export const CAPTURE_TENTACLE = {
  lashDelayCycles: 30,
  splashDelayCycles: [65, 70, 75, 80],
  hitTicks: 3,
  despawnTicks: 4,
} as const;

/** Each special from her teleport. `end` is the result message, or the screech's last tick. */
export const CAPTURE_SPECIALS = {
  seeds: { teleport: 47, message: 48, pulse: 53, end: 77, bind: 81, nextVolley: null },
  screech: { teleport: 97, message: 98, pulse: 102, blasts: [114, 120, 126], end: 134, bind: 136, nextVolley: 153 },
  souls: { teleport: 176, message: 177, pulse: 179, chantEnd: 197, end: 200, bind: 205, nextVolley: 222 },
} as const;

/** Each click on the fragment that crossed, and the tick the player stood in the other realm. */
export const CAPTURE_CROSSINGS: readonly (readonly [click: number, crossed: number])[] = [
  [56, 57],
  [59, 60],
  [108, 109],
  [181, 182],
];

/** From her 0 hitpoints. */
export const CAPTURE_ENRAGE = { heal: 1, pull: 5, firstShot: 8, shotEvery: 2 } as const;

/** The charge bar of each regular special: its whole length in ticks, the ticks left when first seen, and its fill in 80ths on that tick and those after it. The client rounds, so each is within one. */
export const CAPTURE_CHARGE = {
  seeds: { total: 40, left: 39, fills: [78, 76, 74, 72, 70, 68] },
  screech: { total: 11, left: 10, fills: [72, 65, 58, 51, 44, 36, 29, 22, 15, 8] },
  souls: { total: 17, left: 16, fills: [75, 70, 66, 61, 56, 52, 47, 42, 38, 33, 28, 24, 19, 14, 10, 5] },
} as const;

/** The bind from its cast: its landing, her first step, and the steps after both binds seen, each of one tile. */
export const CAPTURE_BIND = { land: 6, chase: 5, steps: 10 } as const;

/** The player's server tile as the tick of each screech blast ended and as the next one did, with the south-west tile of the column that took it. */
export const CAPTURE_COVER: readonly {
  readonly blast: Coordinate;
  readonly next: Coordinate;
  readonly column: Coordinate;
}[] = [
  { blast: [36, 29], next: [36, 29], column: [36, 27] },
  { blast: [27, 29], next: [26, 28], column: [27, 27] },
  { blast: [23, 31], next: [24, 30], column: [22, 29] },
];

// The four below come from three more regular kills on 2026-12-23 (schema 8): A 20261223-145314-region-10595.jsonl, B 20261223-145605-Odd-Figure.jsonl and C 20261223-145901-Odd-Figure.jsonl.

/** Screech blasts taken without cover: the player's server tile as the tick before the blast, the blast's own and the next ended, and the ticks from the blast to the sanity and the health lost, 45 each. B, then C. */
export const CAPTURE_UNCOVERED: readonly {
  readonly before: Coordinate;
  readonly blast: Coordinate;
  readonly next: Coordinate;
  readonly sanity: number;
  readonly damage: number;
}[] = [
  { before: [31, 30], blast: [32, 29], next: [32, 29], sanity: 1, damage: 2 },
  { before: [29, 28], blast: [28, 29], next: [28, 29], sanity: 0, damage: 1 },
];

/** C, a player who stepped beside her during the first volley: ticks from the melee, whose volley lost its last shot and its tentacles. */
export const CAPTURE_MELEE = { secondHit: 1, nextVolley: 4 } as const;

/** Hits launched after a special's end that dealt full damage: ticks from the end, and the damage. A and B after the seeds, B after the souls. */
export const CAPTURE_FULL_DAMAGE = {
  seeds: [
    { launched: 2, damage: 63 },
    { launched: 2, damage: 64 },
  ],
  souls: [{ launched: 4, damage: 57 }],
} as const;

/** Specials her health was already low enough for: from the bind's cast after an unfrozen chase (B, C), and from the melee that ended a chase (C). */
export const CAPTURE_NEXT_SPECIAL = { bind: [15, 15], melee: [1] } as const;

/** The light seeds of the one pattern seen, as they were stepped on. */
export const CAPTURE_LIGHT_SEEDS: readonly Coordinate[] = [
  [33, 37],
  [31, 37],
  [29, 35],
  [27, 35],
  [27, 33],
  [27, 31],
  [29, 31],
  [31, 29],
  [33, 29],
  [35, 31],
  [37, 31],
  [37, 33],
  [37, 35],
  [35, 35],
];

/** Cycles from a blast to its wave graphic, on tiles north of her centre (32, 21) and one column over. */
export const CAPTURE_WAVE_DELAYS: readonly { readonly tile: Coordinate; readonly delay: number }[] = [
  { tile: [32, 21], delay: 5 },
  { tile: [32, 23], delay: 5 },
  { tile: [31, 23], delay: 8 },
  { tile: [32, 24], delay: 8 },
  { tile: [24, 28], delay: 44 },
  { tile: [43, 29], delay: 56 },
  { tile: [32, 40], delay: 56 },
];

/**
 * Her clip and its frame at the start of each tick, or null in her base pose. `from` names the tick the list starts on:
 * her teleport, the cast that ends the special, or a volley's first shot. The recorder reads a frame 1 to 3 cycles late.
 */
export const CAPTURE_CLIP_FRAMES: readonly {
  readonly special: 'seeds' | 'screech' | 'souls' | 'enrage';
  readonly from: 'teleport' | 'end' | 'pull';
  readonly frames: readonly (readonly [seq: number, frame: number] | null)[];
}[] = [
  {
    special: 'seeds',
    from: 'teleport',
    frames: [
      [10247, 1],
      [10248, 1],
      [10248, 31],
      [10254, 1],
      [10254, 30],
      [10254, 61],
      [10254, 91],
      [10254, 121],
      [10250, 1],
      [10250, 30],
      [10251, 2],
      [10251, 33],
      [10251, 61],
      [10251, 2],
      [10251, 31],
      [10251, 61],
      [10251, 1],
      [10251, 31],
      [10251, 61],
      [10251, 1],
      [10251, 31],
      [10251, 61],
      [10251, 1],
      [10251, 31],
      [10251, 61],
    ],
  },
  {
    special: 'seeds',
    from: 'end',
    frames: [
      [10252, 1],
      [10252, 31],
      [10252, 61],
      [10252, 91],
      [10254, 1],
      [10254, 31],
      [10254, 61],
      [10254, 91],
      [10254, 121],
      null,
    ],
  },
  {
    special: 'screech',
    from: 'teleport',
    frames: [
      [10247, 1],
      [10248, 1],
      [10248, 31],
      [10250, 1],
      [10250, 31],
      [10251, 1],
      [10251, 31],
      [10251, 60],
      [10251, 1],
      [10251, 31],
      [10251, 61],
      [10251, 2],
      [10251, 32],
      [10251, 61],
      [10251, 1],
      [10251, 31],
      [10251, 61],
      [10252, 1],
      [10252, 31],
      [10252, 61],
      [10252, 91],
      [10250, 1],
      [10250, 31],
    ],
  },
  {
    special: 'screech',
    from: 'end',
    frames: [
      [10252, 1],
      [10252, 31],
      [10252, 61],
      [10252, 91],
      [10254, 1],
      [10254, 32],
      [10254, 62],
      [10254, 92],
      [10254, 122],
      null,
      [10254, 1],
      [10254, 32],
      [10254, 61],
      [10254, 91],
      [10254, 121],
      null,
    ],
  },
  {
    special: 'souls',
    from: 'teleport',
    frames: [
      [10247, 1],
      [10256, 1],
      [10256, 31],
      [10257, 1],
      [10257, 31],
      [10257, 61],
      [10257, 2],
      [10257, 31],
      [10257, 61],
      [10257, 1],
      [10257, 31],
      [10257, 61],
      [10257, 1],
      [10257, 31],
      [10257, 61],
      [10257, 2],
      [10257, 31],
      [10257, 61],
      [10257, 2],
      [10257, 32],
      [10257, 62],
    ],
  },
  {
    special: 'souls',
    from: 'end',
    frames: [
      [10259, 0],
      [10259, 0],
      [10259, 1],
      [10259, 31],
      [10259, 61],
      [10259, 92],
      [10259, 119],
      [10259, 119],
      [10254, 1],
      [10254, 30],
      [10254, 61],
      [10254, 91],
      [10254, 121],
      null,
    ],
  },
  {
    special: 'enrage',
    from: 'pull',
    frames: [
      [10248, 1],
      [10248, 32],
      [10248, 59],
    ],
  },
];
