import type { Coordinate } from '../../../../types/simulation';

// Facts extracted from one recording of the AWAKENED Whisperer made with the Scim recorder (schema 8): 20261218-172813-manual.jsonl, an attempt on 2026-12-18 through all eight specials that ended in the enrage. The recording is private and stays out of the repository.
// Ticks are the recorder's, less 450: the tick of her emerge clip and the knock-back. Tiles are local to the map square, as in whispererCapture.ts.

/** Each volley's first shot, by the specials begun by then, with its styles. The first after a special follows a freeze; the last of all was cut short by her 0 hitpoints. */
export const AWAKENED_VOLLEYS: readonly {
  readonly specials: number;
  readonly ticks: readonly number[];
  readonly styles: readonly string[];
}[] = [
  { specials: 0, ticks: [8, 18, 28, 38, 48], styles: ['MMRRR', 'MMRRR', 'RRMMM', 'RRMMM', 'RRMMM'] },
  { specials: 1, ticks: [122, 132, 142], styles: ['MMRRR', 'MMRRR', 'RRMMM'] },
  { specials: 2, ticks: [208, 218, 228, 238], styles: ['MRRMM', 'MRRMM', 'MRRMM', 'RMMRR'] },
  { specials: 3, ticks: [298, 308, 318], styles: ['MRRMM', 'MRRMM', 'RMMRR'] },
  { specials: 4, ticks: [390, 400, 410, 420], styles: ['MRRMM', 'RMMRR', 'MRRMM', 'RMMRR'] },
  { specials: 5, ticks: [487, 495, 503, 511, 519], styles: ['MRRMM', 'RMMRR', 'MRRMM', 'MRRMM', 'MRRMM'] },
  { specials: 6, ticks: [572, 580, 588, 596], styles: ['RMMRR', 'RMMRR', 'RMMRR', 'MRRMM'] },
  { specials: 7, ticks: [669, 677], styles: ['MRMRM', 'MRMRM'] },
  {
    specials: 8,
    ticks: [745, 753, 761, 769, 777, 785, 793, 801, 809, 817],
    styles: ['MRMRM', 'MRMRM', 'MRMRM', 'RMRMR', 'RMRMR', 'RMRMR', 'MRMRM', 'RMRMR', 'RMRMR', 'MRMRM'],
  },
];

/** From a volley's first shot to its tentacles' rise, the same for every wave. */
export const AWAKENED_TENTACLE_RISE = 6;

/** Waves of three tentacles abreast on two sides: the player's tile and her south-west one as they rise, each tentacle's centre and angle, and the tiles of their lashes, 5 cycles apart. Never before the fourth special, then 10 waves of 25: these two, and eight more like the first. */
export const AWAKENED_ROWS: readonly {
  readonly player: Coordinate;
  readonly boss: Coordinate;
  readonly tentacles: readonly (readonly [x: number, y: number, angle: number])[];
  readonly lanes: readonly Coordinate[];
}[] = [
  {
    player: [37, 29],
    boss: [31, 24],
    tentacles: [
      [37, 33, 0],
      [36, 33, 1969],
      [38, 33, 79],
      [37, 25, 1024],
      [36, 25, 1104],
      [38, 25, 944],
    ],
    lanes: [
      [36, 29],
      [37, 29],
      [38, 29],
    ],
  },
  {
    player: [37, 29],
    boss: [36, 32],
    tentacles: [
      [41, 29, 512],
      [41, 30, 432],
      [41, 28, 591],
      [33, 29, 1536],
      [33, 30, 1616],
      [33, 28, 1457],
    ],
    lanes: [
      [37, 28],
      [37, 29],
      [37, 30],
    ],
  },
];

/** The number of different tentacles in each wave of the enrage, three drawn every time. */
export const AWAKENED_ENRAGE_TENTACLES: readonly number[] = [3, 3, 3, 2, 3, 2, 3, 2, 3, 2, 2, 3, 3];

/** Each special from her teleport, all eight in order. `end` is the result message, or the screech's last tick, and `chantEnd` the souls' return to her. */
export const AWAKENED_SPECIALS = [
  { kind: 'screech', teleport: 57, pulse: 62, blasts: [74, 80, 86, 92, 98], end: 106, bind: 108 },
  { kind: 'souls', teleport: 151, pulse: 154, chantEnd: 188, end: 191, bind: 196 },
  { kind: 'seeds', teleport: 247, pulse: 253, end: 280, bind: 286, seedsLeft: 1 },
  { kind: 'screech', teleport: 327, pulse: 332, blasts: [344, 350, 356, 362, 368], end: 376, bind: 378 },
  { kind: 'souls', teleport: 429, pulse: 432, chantEnd: 466, end: 469, bind: 474 },
  { kind: 'seeds', teleport: 526, pulse: 532, end: 556, bind: 560, seedsLeft: 0 },
  { kind: 'screech', teleport: 603, pulse: 608, blasts: [620, 626, 632, 638, 644], end: 652, bind: 654 },
  { kind: 'souls', teleport: 684, pulse: 687, chantEnd: 721, end: 724, bind: 729 },
] as const;

/** Each bind from its cast: the tick of the player's freeze on her, and of her next volley. All landed after 5 ticks, and she set out after 3. */
export const AWAKENED_BINDS = {
  land: 5,
  chase: 3,
  freezes: [
    [8, 14],
    [6, 12],
    [6, 12],
    [6, 12],
    [7, 13],
    [6, 12],
    [9, 15],
    [10, 16],
  ],
} as const;

/** Every Screech blast: the player's server tile as the tick before it ended, as its own did and as the next did, the south-west tile of the column that took it, and the tick of the shot at that column. The columns' hit came a tick after the shot, and the broken ones went a tick after that, with the object that blocks their tiles. */
export const AWAKENED_COVER: readonly {
  readonly before: Coordinate;
  readonly blast: Coordinate;
  readonly next: Coordinate;
  readonly column: Coordinate;
  readonly shot: number;
}[] = [
  { before: [33, 30], blast: [33, 30], next: [33, 30], column: [33, 28], shot: 1 },
  { before: [28, 29], blast: [28, 29], next: [29, 28], column: [27, 27], shot: 1 },
  { before: [31, 30], blast: [31, 30], next: [32, 29], column: [30, 28], shot: 1 },
  { before: [37, 29], blast: [37, 29], next: [35, 29], column: [36, 27], shot: 1 },
  { before: [41, 31], blast: [41, 31], next: [40, 30], column: [41, 29], shot: 1 },
  { before: [29, 30], blast: [28, 29], next: [28, 29], column: [27, 27], shot: 1 },
  { before: [31, 30], blast: [31, 30], next: [31, 30], column: [30, 28], shot: 1 },
  { before: [36, 29], blast: [36, 29], next: [34, 30], column: [36, 27], shot: 1 },
  { before: [34, 30], blast: [34, 30], next: [35, 29], column: [33, 28], shot: 1 },
  { before: [39, 27], blast: [39, 27], next: [39, 27], column: [39, 25], shot: 0 },
  { before: [39, 27], blast: [39, 27], next: [38, 29], column: [39, 25], shot: 0 },
  { before: [36, 29], blast: [36, 29], next: [34, 30], column: [36, 27], shot: 1 },
  { before: [33, 30], blast: [33, 30], next: [32, 29], column: [33, 28], shot: 1 },
  { before: [27, 29], blast: [27, 29], next: [26, 28], column: [27, 27], shot: 1 },
  { before: [22, 31], blast: [22, 31], next: [22, 31], column: [22, 29], shot: 1 },
];

/** Ticks from each Screech's teleport to the fragment closing. */
export const AWAKENED_SCREECH_CLOSES: readonly number[] = [15, 15, 15];

/** The columns' hitpoints from the west, in each Screech. */
export const AWAKENED_COLUMNS: readonly (readonly number[])[] = [
  [20, 20, 40, 60, 20, 80, 20, 100],
  [20, 20, 20, 40, 80, 60, 100, 20],
  [100, 20, 80, 20, 60, 40, 20, 20],
];

/** The player's server tile at each tick of the three Screeches from the pulse, and the ticks their attack on her was newly clicked, from up to 10 tiles away (Longrange). From behind a standing column it walked them to the first tile with a clear line to her, and fired there: the shot from [27, 29] had still not left after a step to [26, 28]. */
export const AWAKENED_SCREECH_ATTACKS: readonly {
  readonly attacks: readonly number[];
  /** Those that did not fire on their own tick: at 31 the column was still in the way, at 41 the weapon was not ready. */
  readonly waited: readonly number[];
  readonly tiles: readonly Coordinate[];
}[] = [
  {
    attacks: [9, 19, 25, 31, 37, 41],
    waited: [41],
    tiles: [
      [32, 29],
      [32, 29],
      [32, 29],
      [32, 29],
      [32, 29],
      [32, 29],
      [32, 29],
      [33, 31],
      [33, 30],
      [32, 29],
      [33, 30],
      [33, 30],
      [33, 30],
      [33, 30],
      [31, 30],
      [29, 30],
      [28, 29],
      [28, 29],
      [28, 29],
      [29, 28],
      [29, 30],
      [31, 30],
      [31, 30],
      [31, 30],
      [31, 30],
      [32, 29],
      [34, 29],
      [36, 29],
      [37, 29],
      [37, 29],
      [37, 29],
      [35, 29],
      [37, 29],
      [39, 30],
      [41, 31],
      [41, 31],
      [41, 31],
      [40, 30],
      [40, 30],
      [38, 30],
      [37, 32],
      [37, 32],
      [37, 32],
    ],
  },
  {
    attacks: [1, 31, 37, 41],
    waited: [41],
    tiles: [
      [35, 30],
      [35, 28],
      [35, 28],
      [35, 28],
      [35, 28],
      [35, 28],
      [35, 28],
      [35, 28],
      [35, 30],
      [33, 30],
      [31, 30],
      [29, 30],
      [28, 29],
      [28, 29],
      [30, 30],
      [31, 30],
      [31, 30],
      [31, 30],
      [31, 30],
      [31, 30],
      [31, 30],
      [33, 30],
      [35, 30],
      [36, 29],
      [36, 29],
      [34, 30],
      [34, 30],
      [34, 30],
      [34, 30],
      [34, 30],
      [34, 30],
      [35, 29],
      [37, 29],
      [39, 27],
      [39, 27],
      [39, 27],
      [39, 27],
      [39, 27],
      [37, 29],
      [35, 31],
      [34, 32],
      [34, 32],
      [34, 32],
    ],
  },
  {
    attacks: [9, 20, 25, 31, 40],
    waited: [31],
    tiles: [
      [38, 29],
      [36, 31],
      [36, 31],
      [36, 31],
      [36, 31],
      [36, 31],
      [36, 31],
      [38, 29],
      [39, 27],
      [39, 27],
      [38, 27],
      [39, 27],
      [39, 27],
      [38, 29],
      [36, 29],
      [36, 29],
      [36, 29],
      [36, 29],
      [36, 29],
      [34, 30],
      [35, 29],
      [34, 31],
      [33, 30],
      [33, 30],
      [33, 30],
      [32, 29],
      [30, 29],
      [28, 29],
      [27, 29],
      [27, 29],
      [27, 29],
      [26, 28],
      [25, 30],
      [23, 31],
      [22, 31],
      [22, 31],
      [22, 31],
      [22, 31],
      [22, 31],
      [22, 31],
      [22, 31],
      [24, 32],
      [26, 32],
    ],
  },
];

/** The souls' tiles, the same in all three Soul Siphons. */
export const AWAKENED_SOUL_TILES: readonly Coordinate[] = [
  [23, 33],
  [24, 30],
  [24, 37],
  [26, 28],
  [26, 37],
  [26, 39],
  [28, 26],
  [31, 40],
  [33, 24],
  [36, 39],
  [38, 26],
  [38, 28],
  [38, 37],
  [40, 28],
  [40, 35],
  [42, 31],
];

/** Damage from each Soul Siphon, the Sanitas souls killed and the rest left. */
export const AWAKENED_SOULS_DAMAGE: readonly number[] = [67, 67, 62];

/** The prayer points each took, the tick's other drains included. */
export const AWAKENED_SOULS_PRAYER: readonly number[] = [41, 40, 40];

/** The damage and sanity one light seed left cost, and the hit's tick counted from the end. */
export const AWAKENED_LEECH = { damage: 15, sanity: 15, hitTicks: 1 } as const;

/** The charge bar's fill in 80ths on the tick it was first seen and those after it, with its whole length in ticks. */
export const AWAKENED_CHARGE = {
  seeds: {
    total: 27,
    left: 26,
    fills: [77, 74, 71, 68, 65, 62, 59, 56, 53, 50, 47, 44, 41, 39, 36, 33, 30, 27, 24, 21, 18, 15, 12, 9, 6, 3],
  },
  souls: {
    total: 33,
    left: 32,
    fills: [
      77, 75, 72, 70, 68, 65, 63, 60, 58, 56, 53, 51, 48, 46, 44, 41, 39, 36, 34, 32, 29, 27, 24, 22, 20, 17, 15, 12,
      10, 8, 5, 3,
    ],
  },
} as const;

/** The two seed patterns seen, as drawn by their light and dark tiles. */
export const AWAKENED_SEEDS: readonly {
  readonly light: readonly Coordinate[];
  readonly dark: readonly Coordinate[];
}[] = [
  {
    light: [
      [28, 31],
      [28, 33],
      [28, 35],
      [30, 29],
      [30, 33],
      [30, 37],
      [32, 29],
      [32, 31],
      [32, 35],
      [32, 37],
      [34, 29],
      [34, 33],
      [34, 37],
      [36, 31],
      [36, 33],
      [36, 35],
    ],
    dark: [
      [29, 30],
      [29, 32],
      [30, 31],
      [31, 30],
      [33, 36],
      [34, 35],
      [35, 34],
      [35, 36],
    ],
  },
  {
    light: [
      [27, 33],
      [29, 31],
      [29, 35],
      [31, 27],
      [31, 29],
      [31, 37],
      [31, 39],
      [33, 27],
      [33, 29],
      [33, 37],
      [33, 39],
      [35, 31],
      [35, 35],
      [37, 33],
    ],
    dark: [
      [26, 33],
      [27, 31],
      [27, 35],
      [28, 33],
      [29, 33],
      [32, 27],
      [32, 29],
      [32, 37],
      [32, 39],
      [35, 33],
      [36, 33],
      [37, 31],
      [37, 35],
      [38, 33],
    ],
  },
];

/** From her 0 hitpoints: the heal, the pull, her shots' styles every 2 ticks, and the waves with every second one. */
export const AWAKENED_ENRAGE = { heal: 1, pull: 5, firstShot: 8, shotEvery: 2, firstWave: 10, waveEvery: 4 } as const;

/** No sanity left, from the tick it ran out: each hit's tick and damage. The player died on the next. */
export const AWAKENED_INSANITY: readonly (readonly [tick: number, damage: number])[] = [
  [3, 10],
  [5, 20],
];

type ClipFrames = readonly (readonly [seq: number, frame: number] | null)[];

/** Her clip and its frame at the start of each tick, or null in her base pose, from failed seeds' end through the bind. */
export const AWAKENED_FAILED_SEEDS_FRAMES: ClipFrames = [
  [10252, 1],
  [10252, 31],
  [10252, 61],
  [10252, 91],
  [10252, 119],
  [10252, 119],
  [10254, 1],
  [10254, 31],
  [10254, 61],
  [10254, 91],
  [10254, 121],
  null,
  null,
];

/** The same from the first shot of a volley of each mix, to the next one's. */
export const AWAKENED_VOLLEY_FRAMES: Readonly<Record<string, ClipFrames>> = {
  MMRRR: [[10243, 1], [10244, 1], [10237, 1], [10238, 1], [10237, 1], [10237, 31], null, null, null, null],
  RRMMM: [[10237, 1], [10238, 1], [10243, 1], [10244, 1], [10243, 1], [10243, 31], null, null, null, null],
  MRRMM: [[10243, 1], [10238, 1], [10237, 1], [10244, 1], [10243, 1], [10243, 31], null, null],
  RMMRR: [[10237, 1], [10244, 1], [10243, 1], [10238, 1], [10237, 1], [10237, 31], null, null],
  MRMRM: [[10243, 1], [10238, 1], [10243, 1], [10238, 1], [10243, 1], [10243, 31], null, null],
  RMRMR: [[10237, 1], [10244, 1], [10237, 1], [10244, 1], [10237, 1], [10237, 31], null, null],
};

/** The same from the enrage's pull. */
export const AWAKENED_ENRAGE_FRAMES: ClipFrames = [
  [10248, 1],
  [10248, 33],
  [10248, 59],
  [10243, 1],
  [10243, 31],
  [10238, 1],
  [10238, 31],
  [10243, 1],
  [10243, 31],
  [10238, 1],
  [10238, 30],
  [10243, 1],
  [10243, 31],
  [10238, 1],
  [10238, 31],
  [10243, 1],
  [10243, 31],
  [10238, 1],
  [10238, 31],
  [10243, 1],
  [10243, 31],
  [10238, 1],
];
