/**
 * Facts read from third-party recordings of Tumeken's Warden: 31 recordings from 2026-11-25 to
 * 2026-12-22, 27 different kills (four pairs are two players' views of one kill, counted once here). A
 * 28th kill, 2026-12-24 00:57, is used where a constant says so.
 * The recordings are private and stay out of the repository; each is cited by its UTC start.
 *
 * Ticks count from H, the tick the Warden heals as the enrage begins. Tiles are local to map square
 * 61_80: world tile minus (3904, 5120). "Insanity" is the 2026-12-16 19:40 kill (raid level 440).
 * How each number was read, and what it does not settle, is in docs/encounters/wardens-facts-spec.md.
 */

/** `heal` is the splat on H, `endTick` the tick the Warden is removed. A null raid level was not recorded. */
export const WARDENS_KILLS: readonly {
  when: string;
  raidLevel: number | null;
  party: number;
  heal: number;
  endTick: number;
}[] = [
  { when: '2026-11-25 04:18', raidLevel: 305, party: 3, heal: 1094, endTick: 110 },
  { when: '2026-12-10 01:45', raidLevel: 330, party: 2, heal: 776, endTick: 58 },
  { when: '2026-12-12 11:16', raidLevel: 355, party: 2, heal: 810, endTick: 98 },
  { when: '2026-12-12 12:02', raidLevel: 370, party: 2, heal: 830, endTick: 101 },
  { when: '2026-12-13 02:40', raidLevel: 300, party: 3, heal: 1084, endTick: 98 },
  { when: '2026-12-13 03:26', raidLevel: 300, party: 3, heal: 1084, endTick: 127 },
  { when: '2026-12-13 04:21', raidLevel: 300, party: 3, heal: 1084, endTick: 112 },
  { when: '2026-12-13 19:42', raidLevel: 150, party: 3, heal: 788, endTick: 68 },
  { when: '2026-12-13 20:16', raidLevel: 150, party: 3, heal: 788, endTick: 62 },
  { when: '2026-12-13 21:09', raidLevel: 200, party: 3, heal: 888, endTick: 84 },
  { when: '2026-12-14 02:15', raidLevel: 305, party: 2, heal: 742, endTick: 73 },
  { when: '2026-12-14 03:57', raidLevel: 300, party: 2, heal: 736, endTick: 91 },
  { when: '2026-12-15 15:57', raidLevel: 340, party: 1, heal: 416, endTick: 88 },
  { when: '2026-12-16 19:40', raidLevel: 440, party: 1, heal: 486, endTick: 97 },
  { when: '2026-12-17 13:06', raidLevel: 350, party: 1, heal: 422, endTick: 79 },
  { when: '2026-12-17 14:49', raidLevel: 350, party: 1, heal: 422, endTick: 73 },
  { when: '2026-12-18 02:56', raidLevel: 300, party: 3, heal: 1084, endTick: 95 },
  { when: '2026-12-18 03:57', raidLevel: 300, party: 2, heal: 736, endTick: 91 },
  { when: '2026-12-19 04:04', raidLevel: 165, party: 4, heal: 994, endTick: 103 },
  { when: '2026-12-19 04:08', raidLevel: 150, party: 1, heal: 282, endTick: 87 },
  { when: '2026-12-19 04:55', raidLevel: null, party: 3, heal: 818, endTick: 139 },
  { when: '2026-12-20 04:24', raidLevel: 305, party: 2, heal: 742, endTick: 85 },
  { when: '2026-12-20 15:26', raidLevel: 355, party: 1, heal: 426, endTick: 82 },
  { when: '2026-12-21 12:11', raidLevel: 355, party: 1, heal: 426, endTick: 127 },
  { when: '2026-12-21 20:53', raidLevel: 150, party: 2, heal: 536, endTick: 100 },
  { when: '2026-12-21 21:42', raidLevel: 205, party: 2, heal: 608, endTick: 129 },
  { when: '2026-12-22 04:40', raidLevel: 320, party: 3, heal: 1124, endTick: 62 },
];

/** Shadows (graphic 1446) by tile over the first three waves of the 26 kills without Insanity, keyed `x,y`. */
export const WARDENS_FIRST_WAVES_SHADOWS: Readonly<Record<string, number>> = {
  '28,45': 7,
  '29,45': 8,
  '30,45': 4,
  '36,45': 7,
  '37,45': 8,
  '38,45': 6,
  '28,44': 39,
  '29,44': 28,
  '30,44': 26,
  '36,44': 31,
  '37,44': 30,
  '38,44': 28,
  '24,43': 20,
  '25,43': 25,
  '26,43': 24,
  '28,43': 23,
  '29,43': 29,
  '30,43': 34,
  '32,43': 27,
  '33,43': 19,
  '34,43': 23,
  '36,43': 31,
  '37,43': 33,
  '38,43': 34,
  '40,43': 37,
  '41,43': 38,
  '24,42': 25,
  '25,42': 25,
  '26,42': 24,
  '32,42': 23,
  '33,42': 28,
  '34,42': 19,
  '40,42': 36,
  '41,42': 39,
  '24,41': 26,
  '25,41': 19,
  '26,41': 20,
  '30,41': 30,
  '31,41': 34,
  '32,41': 41,
  '33,41': 16,
  '34,41': 21,
  '38,41': 41,
  '39,41': 42,
  '40,41': 40,
  '30,40': 19,
  '31,40': 28,
  '32,40': 20,
  '38,40': 38,
  '39,40': 31,
  '30,39': 15,
  '31,39': 24,
  '32,39': 29,
  '33,39': 19,
  '34,39': 24,
  '38,39': 36,
  '30,38': 33,
  '31,38': 32,
  '32,38': 49,
  '33,38': 22,
  '34,38': 25,
  '30,37': 28,
  '31,37': 38,
  '32,37': 43,
  '33,37': 20,
  '34,37': 28,
};

/**
 * Shadows per tick in the 26 kills without Insanity. One entry a wave: the tick it starts, then for each
 * of its three ticks [kills still going, shadows in all of them, fewest, most].
 */
export const WARDENS_SHADOW_COUNTS: readonly {
  start: number;
  ticks: readonly (readonly [kills: number, total: number, min: number, max: number])[];
}[] = [
  {
    start: 5,
    ticks: [
      [26, 234, 9, 9],
      [26, 194, 4, 9],
      [26, 152, 4, 8],
    ],
  },
  {
    start: 11,
    ticks: [
      [26, 232, 8, 9],
      [26, 198, 5, 9],
      [26, 169, 4, 8],
    ],
  },
  {
    start: 17,
    ticks: [
      [26, 233, 8, 9],
      [26, 193, 6, 9],
      [26, 164, 4, 9],
    ],
  },
  {
    start: 23,
    ticks: [
      [26, 450, 15, 19],
      [26, 378, 9, 18],
      [26, 317, 8, 17],
    ],
  },
  {
    start: 29,
    ticks: [
      [26, 479, 14, 24],
      [26, 348, 9, 18],
      [26, 287, 6, 15],
    ],
  },
  {
    start: 35,
    ticks: [
      [26, 450, 14, 22],
      [26, 342, 7, 19],
      [26, 293, 7, 17],
    ],
  },
  {
    start: 41,
    ticks: [
      [26, 538, 16, 24],
      [26, 409, 10, 19],
      [26, 326, 8, 18],
    ],
  },
  {
    start: 47,
    ticks: [
      [26, 399, 12, 18],
      [26, 315, 8, 16],
      [26, 258, 6, 13],
    ],
  },
  {
    start: 53,
    ticks: [
      [26, 402, 13, 18],
      [26, 330, 9, 16],
      [26, 239, 5, 14],
    ],
  },
  {
    start: 59,
    ticks: [
      [25, 410, 13, 20],
      [25, 314, 7, 16],
      [25, 240, 6, 13],
    ],
  },
  {
    start: 65,
    ticks: [
      [23, 371, 12, 19],
      [23, 236, 7, 13],
      [23, 175, 5, 11],
    ],
  },
  {
    start: 71,
    ticks: [
      [22, 358, 13, 19],
      [22, 230, 6, 13],
      [20, 173, 4, 12],
    ],
  },
  {
    start: 77,
    ticks: [
      [20, 326, 12, 19],
      [20, 211, 7, 13],
      [19, 145, 4, 10],
    ],
  },
  {
    start: 83,
    ticks: [
      [18, 200, 9, 13],
      [17, 140, 6, 10],
      [16, 106, 4, 9],
    ],
  },
  {
    start: 89,
    ticks: [
      [14, 155, 9, 13],
      [14, 104, 4, 10],
      [12, 78, 5, 8],
    ],
  },
  {
    start: 95,
    ticks: [
      [11, 123, 9, 13],
      [11, 91, 6, 11],
      [11, 68, 3, 10],
    ],
  },
  {
    start: 101,
    ticks: [
      [7, 77, 9, 13],
      [7, 40, 3, 7],
      [6, 24, 2, 6],
    ],
  },
  {
    start: 107,
    ticks: [
      [6, 63, 9, 12],
      [6, 39, 4, 7],
      [6, 26, 3, 7],
    ],
  },
  {
    start: 113,
    ticks: [
      [4, 44, 8, 12],
      [4, 21, 4, 6],
      [4, 23, 2, 9],
    ],
  },
  {
    start: 119,
    ticks: [
      [4, 25, 6, 7],
      [4, 16, 3, 5],
      [4, 11, 2, 4],
    ],
  },
  {
    start: 125,
    ticks: [
      [4, 24, 5, 7],
      [4, 19, 4, 5],
      [2, 5, 2, 3],
    ],
  },
  {
    start: 131,
    ticks: [
      [1, 7, 7, 7],
      [1, 2, 2, 2],
      [1, 1, 1, 1],
    ],
  },
  {
    start: 137,
    ticks: [
      [1, 4, 4, 4],
      [1, 4, 4, 4],
    ],
  },
];

/** The same for the Insanity kill: the tick each wave starts and its shadows a tick. */
export const WARDENS_INSANITY_SHADOW_COUNTS: readonly { start: number; counts: readonly number[] }[] = [
  { start: 5, counts: [8, 9, 5] },
  { start: 11, counts: [9, 8, 7] },
  { start: 17, counts: [14, 16, 13] },
  { start: 23, counts: [13, 16, 10] },
  { start: 29, counts: [20, 16, 13] },
  { start: 35, counts: [16, 9, 11] },
  { start: 41, counts: [16, 11, 9] },
  { start: 47, counts: [15, 9, 5] },
  { start: 53, counts: [18, 16, 7] },
  { start: 59, counts: [13, 7, 3] },
  { start: 65, counts: [11, 10, 5] },
  { start: 71, counts: [10, 6, 8] },
  { start: 77, counts: [10, 7, 6] },
  { start: 83, counts: [6, 6, 1] },
  { start: 89, counts: [5, 6, 1] },
  { start: 95, counts: [4, 4] },
];

/**
 * A second Insanity kill, kept out of that work too: H is tick 2342 of the private packet capture
 * `toa-insanity-raid-level-170-full-raid-solo-packet-data.txt` (2026-12-25, solo, raid level 170, Crondis and
 * Apmeken path level 4). One row was left from H + 94, so its last seven waves all struck the last row.
 */
export const WARDENS_SECOND_INSANITY_SHADOW_COUNTS: readonly { start: number; counts: readonly number[] }[] = [
  { start: 5, counts: [9, 8, 8] },
  { start: 11, counts: [9, 7, 7] },
  { start: 17, counts: [18, 15, 11] },
  { start: 23, counts: [19, 12, 12] },
  { start: 29, counts: [20, 15, 13] },
  { start: 35, counts: [14, 15, 8] },
  { start: 41, counts: [15, 12, 8] },
  { start: 47, counts: [17, 13, 6] },
  { start: 53, counts: [17, 13, 10] },
  { start: 59, counts: [12, 11, 5] },
  { start: 65, counts: [10, 10, 6] },
  { start: 71, counts: [9, 4, 5] },
  { start: 77, counts: [9, 6, 7] },
  { start: 83, counts: [7, 2, 2] },
  { start: 89, counts: [6, 4, 2] },
  { start: 95, counts: [6, 3, 0] },
  { start: 101, counts: [7, 1, 0] },
  { start: 107, counts: [5, 2, 1] },
  { start: 113, counts: [6, 3, 0] },
  { start: 119, counts: [7, 1, 0] },
  { start: 125, counts: [6, 2, 1] },
  { start: 131, counts: [7, 0, 1] },
];

/**
 * The player on a tile as it fell, in that kill: the tick after H, the tile, where they were pushed that tick
 * and the damage. Their protection prayers were up each time.
 */
export const WARDENS_FALLING_TILE_PUSHES: readonly {
  tick: number;
  from: readonly [number, number];
  to: readonly [number, number];
  damage: number;
}[] = [
  { tick: 43, from: [31, 42], to: [30, 41], damage: 20 },
  { tick: 54, from: [34, 41], to: [33, 40], damage: 20 },
  { tick: 67, from: [26, 40], to: [26, 39], damage: 23 },
  { tick: 79, from: [34, 39], to: [33, 38], damage: 25 },
];

/** The clip the player played on each of those pushes. */
export const WARDENS_FALLING_TILE_PUSH_CLIP = 1114;

/** What Zebak's phantom threw in that kill, at Crondis path level 4. */
export const WARDENS_PATH_ZEBAK_SHOTS = { magic: 2177, ranged: 2179 } as const;

/**
 * The 2026-12-24 00:57 kill (no Insanity), kept out of the work that found the
 * lightning rule and used to check it: shadows on each tick, by the tick the wave starts.
 */
export const WARDENS_HELD_OUT_SHADOW_COUNTS: readonly { start: number; counts: readonly number[] }[] = [
  { start: 5, counts: [9, 8, 8] },
  { start: 11, counts: [9, 8, 8] },
  { start: 17, counts: [9, 9, 1] },
  { start: 23, counts: [19, 17, 11] },
  { start: 29, counts: [19, 12, 12] },
  { start: 35, counts: [19, 11, 14] },
  { start: 41, counts: [18, 12, 16] },
  { start: 47, counts: [14, 9, 9] },
  { start: 53, counts: [16, 14, 10] },
  { start: 59, counts: [17, 12, 13] },
  { start: 65, counts: [17, 10, 9] },
  { start: 71, counts: [15, 7, 6] },
  { start: 77, counts: [18, 7, 12] },
  { start: 83, counts: [11, 7, 6] },
  { start: 89, counts: [10, 6, 6] },
  { start: 95, counts: [12, 10, 5] },
  { start: 101, counts: [9, 6, 8] },
  { start: 107, counts: [8, 8, 5] },
  { start: 113, counts: [12, 5, 4] },
  { start: 119, counts: [6, 7, 3] },
  { start: 125, counts: [6, 6, 1] },
];

/**
 * How far a wave's first tick strays from the mean for that wave, by row cycle: [cycle, waves, standard
 * deviation], from the 27 kills without Insanity.
 */
export const WARDENS_FIRST_TICK_SPREAD = [
  [0, 81, 0.19],
  [1, 81, 1.75],
  [2, 81, 1.58],
  [3, 73, 1.7],
  [4, 55, 1.45],
  [5, 28, 1.3],
  [6, 15, 1.14],
] as const;

/** Strikes from the second cycle on, in all 28 kills, on the outer corners of the floor's edge zones. */
export const WARDENS_EDGE_CORNER_SHADOWS = {
  '22,43': 45,
  '42,43': 42,
  '24,41': 162,
  '40,41': 167,
  '26,39': 157,
  '38,39': 169,
} as const;

/**
 * The first tick of each wave of 2026-12-19 04:08 from the second cycle on, in the order the game sent the
 * shadows. It sends them by 8x8 block of the map, so the order holds only within each inner list.
 */
export const WARDENS_ORDERED_SHADOWS: readonly {
  tick: number;
  blocks: readonly (readonly (readonly [number, number])[])[];
}[] = [
  {
    tick: 23,
    blocks: [
      [
        [36, 38],
        [36, 37],
        [34, 38],
      ],
      [
        [31, 39],
        [27, 39],
        [30, 38],
      ],
      [
        [42, 44],
        [40, 41],
      ],
      [
        [32, 44],
        [38, 44],
        [35, 41],
        [37, 43],
        [36, 41],
      ],
      [
        [24, 42],
        [28, 41],
        [27, 40],
      ],
      [
        [23, 44],
        [23, 43],
      ],
    ],
  },
  {
    tick: 29,
    blocks: [
      [
        [32, 39],
        [34, 39],
        [35, 38],
        [36, 37],
        [34, 37],
      ],
      [
        [29, 39],
        [27, 38],
        [31, 37],
        [28, 38],
      ],
      [[40, 41]],
      [
        [32, 43],
        [38, 43],
        [32, 41],
        [33, 41],
        [35, 43],
        [36, 41],
      ],
      [
        [28, 43],
        [31, 43],
      ],
      [[23, 43]],
    ],
  },
  {
    tick: 35,
    blocks: [
      [
        [33, 37],
        [36, 38],
        [32, 38],
        [35, 37],
      ],
      [[28, 39]],
      [[40, 43]],
      [
        [32, 43],
        [34, 43],
        [39, 41],
        [32, 40],
        [38, 41],
      ],
      [
        [26, 43],
        [24, 41],
        [28, 43],
        [30, 41],
        [26, 40],
      ],
      [[23, 43]],
    ],
  },
  {
    tick: 41,
    blocks: [
      [
        [34, 37],
        [36, 38],
        [36, 37],
      ],
      [
        [26, 39],
        [27, 39],
        [29, 39],
      ],
      [
        [42, 43],
        [41, 43],
      ],
      [
        [33, 43],
        [36, 43],
        [36, 41],
        [37, 42],
        [33, 41],
        [38, 41],
      ],
      [
        [28, 43],
        [24, 43],
        [28, 42],
        [30, 43],
        [26, 41],
      ],
    ],
  },
  {
    tick: 47,
    blocks: [
      [
        [32, 39],
        [35, 39],
        [36, 39],
        [34, 38],
        [32, 38],
      ],
      [
        [28, 39],
        [31, 38],
        [30, 38],
        [30, 37],
      ],
      [
        [34, 41],
        [38, 41],
        [39, 41],
      ],
      [
        [30, 42],
        [29, 41],
      ],
      [[23, 42]],
    ],
  },
  {
    tick: 53,
    blocks: [
      [
        [34, 39],
        [35, 39],
        [33, 39],
        [32, 38],
        [34, 38],
      ],
      [
        [29, 37],
        [31, 39],
        [30, 37],
      ],
      [[40, 41]],
      [
        [32, 42],
        [36, 41],
        [38, 40],
      ],
      [
        [24, 42],
        [28, 41],
        [26, 41],
        [30, 41],
      ],
    ],
  },
  {
    tick: 59,
    blocks: [
      [
        [33, 37],
        [36, 39],
        [34, 37],
      ],
      [
        [26, 39],
        [27, 39],
        [28, 39],
        [30, 39],
        [29, 37],
        [31, 38],
      ],
      [[41, 42]],
      [
        [34, 42],
        [34, 40],
        [35, 41],
        [39, 41],
      ],
      [
        [24, 41],
        [26, 41],
        [31, 42],
      ],
    ],
  },
  {
    tick: 65,
    blocks: [
      [
        [34, 39],
        [37, 38],
        [32, 37],
        [34, 38],
      ],
      [
        [27, 38],
        [29, 37],
        [30, 38],
      ],
      [[40, 41]],
      [
        [36, 41],
        [32, 40],
        [33, 41],
        [35, 40],
      ],
      [
        [24, 41],
        [26, 41],
        [29, 41],
        [30, 41],
        [27, 40],
      ],
    ],
  },
  {
    tick: 71,
    blocks: [
      [
        [33, 38],
        [36, 38],
      ],
      [
        [28, 38],
        [30, 37],
        [30, 38],
        [28, 37],
      ],
      [[40, 41]],
      [
        [34, 41],
        [36, 41],
        [39, 41],
        [32, 41],
        [33, 41],
        [35, 41],
      ],
      [
        [24, 41],
        [28, 41],
        [31, 41],
        [27, 40],
      ],
    ],
  },
  {
    tick: 77,
    blocks: [
      [
        [34, 39],
        [33, 39],
        [36, 37],
      ],
      [
        [28, 39],
        [30, 38],
      ],
      [
        [32, 41],
        [36, 41],
        [34, 41],
        [38, 40],
      ],
      [
        [24, 41],
        [28, 41],
        [25, 41],
      ],
    ],
  },
  {
    tick: 83,
    blocks: [
      [
        [32, 39],
        [34, 39],
        [38, 39],
        [36, 39],
        [37, 39],
        [34, 37],
      ],
      [
        [26, 39],
        [28, 38],
        [30, 37],
        [29, 37],
      ],
      [[33, 40]],
      [[25, 40]],
    ],
  },
];

/**
 * The only shadows the 31 recordings have with one row left, by x (y is 37). Both kills ended before the
 * wave's third tick. `rowGone` is the last tick a tile of the row behind fell on.
 */
export const WARDENS_LAST_ROW_SHADOWS = [
  {
    when: '2026-12-16 19:40',
    rowGone: 93,
    start: 95,
    xs: [
      [28, 30, 35, 36],
      [29, 32, 33, 34],
    ],
  },
  {
    when: '2026-12-19 04:55',
    rowGone: 135,
    start: 137,
    xs: [
      [30, 32, 35, 36],
      [28, 29, 33, 34],
    ],
  },
] as const;

/** Bolt damage by raid level: hits on a player whose tile as the tick began was struck, no rock landing. */
export const WARDENS_BOLT_HITS: Readonly<Record<number, readonly number[]>> = {
  150: [11, 11, 12, 12, 12, 14, 14, 14, 14, 14, 16, 17],
  165: [11, 11, 11, 11, 11, 11, 13, 13, 14, 14, 16, 16, 16, 16, 16, 18, 18, 18, 18, 18],
  200: [14, 16, 16, 16, 18, 19],
  205: [12, 12, 12, 12, 16, 18, 18, 18, 20, 20],
  300: [
    15, 15, 15, 15, 15, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 19, 19, 19, 19, 22, 22, 22, 22, 22,
    22, 22, 22, 22, 22, 22, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24,
  ],
  305: [15, 15, 15, 15, 19, 19, 19, 19, 22, 22, 22, 22, 24],
  320: [20, 22],
  330: [16, 18, 20],
  340: [16, 16, 18, 25],
  350: [21],
  355: [21, 21, 26],
  370: [17, 17, 24, 27, 27],
  440: [17],
};

/** Ticks since the same player's last damaging bolt, for each later bolt on their tile: [ticks, hit, missed]. */
export const WARDENS_BOLT_REPEATS = [
  [1, 0, 5],
  [2, 0, 4],
  [4, 4, 0],
  [5, 9, 0],
  [6, 5, 0],
  [7, 8, 0],
  [8, 4, 0],
  [11, 6, 0],
] as const;

/** Ba-Ba's rock damage by raid level, all at path level 0 of the Path of Apmeken, no bolt on that tick. */
export const WARDENS_ROCK_HITS: Readonly<Record<number, readonly number[]>> = {
  150: [22, 25, 27, 27, 27],
  165: [21, 23, 23, 24, 28],
  200: [27, 30, 30],
  300: [30, 30, 30, 30, 33, 33, 33, 35, 35, 35, 37],
  305: [33],
};

/**
 * The two rock hits recorded above path level 0 of the Path of Apmeken: the second is from the second Insanity
 * kill (`WARDENS_SECOND_INSANITY_SHADOW_COUNTS`).
 */
export const WARDENS_PATH_ROCK_HITS: readonly { raidLevel: number; pathLevel: number; damage: number }[] = [
  { raidLevel: 320, pathLevel: 2, damage: 38 },
  { raidLevel: 170, pathLevel: 4, damage: 33 },
];

/** Zebak's hits without the right prayer: raid level, Path of Crondis level, style, damage. */
export const WARDENS_ZEBAK_HITS: readonly (readonly [number, number, 'magic' | 'ranged', number])[] = [
  [150, 0, 'magic', 22],
  [150, 0, 'ranged', 20],
  [165, 0, 'magic', 8],
  [165, 0, 'magic', 11],
  [165, 0, 'magic', 24],
  [165, 0, 'ranged', 0],
  [165, 0, 'ranged', 14],
  [165, 0, 'ranged', 14],
  [165, 0, 'ranged', 23],
  [165, 0, 'ranged', 23],
  [165, 0, 'ranged', 26],
  [200, 2, 'magic', 23],
  [200, 2, 'ranged', 19],
  [200, 2, 'ranged', 23],
  [200, 2, 'ranged', 23],
  [205, 0, 'magic', 25],
  [300, 0, 'magic', 0],
  [300, 0, 'magic', 11],
  [300, 0, 'magic', 28],
  [300, 0, 'ranged', 13],
  [300, 0, 'ranged', 28],
  [300, 0, 'ranged', 33],
  [300, 1, 'magic', 17],
  [300, 1, 'magic', 28],
  [300, 1, 'ranged', 17],
  [300, 1, 'ranged', 24],
  [300, 1, 'ranged', 35],
  [300, 2, 'magic', 15],
  [300, 2, 'magic', 33],
  [300, 2, 'ranged', 22],
  [305, 0, 'magic', 0],
  [305, 0, 'magic', 13],
  [305, 0, 'ranged', 33],
  [320, 0, 'magic', 0],
  [320, 0, 'magic', 22],
  [320, 0, 'magic', 36],
  [350, 3, 'magic', 33],
  [355, 2, 'magic', 16],
  [355, 2, 'ranged', 0],
  [355, 4, 'magic', 26],
];

/** How often Zebak changed style after a run of 1, 2, 3, 4, 5 and 6 or more attacks: [changes, chances]. */
export const WARDENS_ZEBAK_STYLE_CHANGES = [
  [41, 207],
  [36, 160],
  [30, 115],
  [24, 84],
  [20, 58],
  [34, 83],
] as const;

/** The phantoms' last attack up to H and first after it, without Insanity: [last, first, kills]. */
export const WARDENS_FIRST_PHANTOM_ATTACKS = {
  zebak: [
    [-6, 2, 5],
    [-5, 3, 2],
    [-4, 4, 3],
    [-3, 5, 4],
    [-2, 6, 3],
    [-1, 7, 4],
    [0, 5, 5],
  ],
  baba: [
    [-6, 2, 5],
    [-5, 3, 2],
    [-4, 4, 3],
    [-3, 5, 4],
    [-2, 6, 3],
    [-1, 7, 4],
    [0, 5, 3],
    [0, 8, 2],
  ],
} as const;
/** The same for the Insanity kill, whose phantoms attacked every 7 (Zebak) and 6 (Ba-Ba) ticks before H. */
export const WARDENS_INSANITY_FIRST_PHANTOM_ATTACKS = { zebak: [-1, 6], baba: [-4, 2] } as const;
/** The second Insanity kill (`WARDENS_SECOND_INSANITY_SHADOW_COUNTS`), at path level 4: the same 7 and 6. */
export const WARDENS_SECOND_INSANITY_FIRST_PHANTOM_ATTACKS = { zebak: [-1, 6], baba: [-4, 2] } as const;

/** Tiles by the tick of their row's four that they fell on, 2,819 in all; the middle column always led. */
export const WARDENS_FALL_BEATS = { all: [830, 790, 708, 491], middleColumn: [147, 0, 0, 0] } as const;

/** Floor object left as a tile falls, west to east: [id, rotation]. */
export const WARDENS_FALLEN_TILE_OBJECTS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  45: [
    [45731, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45730, 1],
    [45732, 1],
  ],
  44: [
    [45736, 0],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45726, 3],
    [45736, 3],
  ],
  43: [
    [45736, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45736, 3],
  ],
  42: [
    [45736, 0],
    [45726, 3],
    [45728, 0],
    [45726, 3],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45736, 3],
  ],
  41: [
    [45736, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45736, 3],
  ],
  40: [
    [45736, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45726, 3],
    [45736, 3],
  ],
  39: [
    [45736, 0],
    [45726, 3],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45736, 3],
  ],
  38: [
    [45734, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45728, 0],
    [45726, 3],
    [45728, 0],
    [45726, 3],
    [45736, 3],
  ],
};
/** What it turns into as the tile south of it falls. The ends of rows 39 to 43 have none and stay, as row 38 does. */
export const WARDENS_OPEN_VOID_OBJECTS: Readonly<Record<string, readonly [number, number]>> = {
  '22,45': [45735, 1],
  '23,45': [45727, 1],
  '24,45': [45727, 1],
  '25,45': [45727, 1],
  '26,45': [45727, 1],
  '27,45': [45727, 1],
  '28,45': [45727, 1],
  '29,45': [45727, 1],
  '30,45': [45727, 1],
  '31,45': [45727, 1],
  '32,45': [45727, 1],
  '33,45': [45727, 1],
  '34,45': [45727, 1],
  '35,45': [45727, 1],
  '36,45': [45727, 1],
  '37,45': [45727, 1],
  '38,45': [45727, 1],
  '39,45': [45727, 1],
  '40,45': [45727, 1],
  '41,45': [45727, 1],
  '42,45': [45737, 1],
  '22,44': [45726, 0],
  '23,44': [45738, 0],
  '24,44': [45738, 0],
  '25,44': [45738, 0],
  '26,44': [45738, 0],
  '27,44': [45738, 0],
  '28,44': [45738, 0],
  '29,44': [45738, 0],
  '30,44': [45738, 0],
  '31,44': [45738, 0],
  '32,44': [45738, 0],
  '33,44': [45738, 0],
  '34,44': [45738, 0],
  '35,44': [45738, 0],
  '36,44': [45738, 0],
  '37,44': [45738, 0],
  '38,44': [45738, 0],
  '39,44': [45738, 0],
  '40,44': [45738, 0],
  '41,44': [45738, 0],
  '42,44': [45726, 2],
  '23,43': [45738, 0],
  '24,43': [45738, 0],
  '25,43': [45738, 0],
  '26,43': [45738, 0],
  '27,43': [45738, 0],
  '28,43': [45738, 0],
  '29,43': [45738, 0],
  '30,43': [45738, 0],
  '31,43': [45738, 0],
  '32,43': [45738, 0],
  '33,43': [45738, 0],
  '34,43': [45738, 0],
  '35,43': [45738, 0],
  '36,43': [45738, 0],
  '37,43': [45738, 0],
  '38,43': [45738, 0],
  '39,43': [45738, 0],
  '40,43': [45738, 0],
  '41,43': [45738, 0],
  '24,42': [45738, 0],
  '25,42': [45738, 0],
  '26,42': [45738, 0],
  '27,42': [45738, 0],
  '28,42': [45738, 0],
  '29,42': [45738, 0],
  '30,42': [45738, 0],
  '31,42': [45738, 0],
  '32,42': [45738, 0],
  '33,42': [45738, 0],
  '34,42': [45738, 0],
  '35,42': [45738, 0],
  '36,42': [45738, 0],
  '37,42': [45738, 0],
  '38,42': [45738, 0],
  '39,42': [45738, 0],
  '40,42': [45738, 0],
  '25,41': [45738, 0],
  '26,41': [45738, 0],
  '27,41': [45738, 0],
  '28,41': [45738, 0],
  '29,41': [45738, 2],
  '30,41': [45738, 0],
  '31,41': [45738, 3],
  '32,41': [45738, 0],
  '33,41': [45738, 0],
  '34,41': [45738, 0],
  '35,41': [45738, 0],
  '36,41': [45738, 1],
  '37,41': [45738, 2],
  '38,41': [45738, 0],
  '39,41': [45738, 2],
  '26,40': [45738, 0],
  '27,40': [45738, 0],
  '28,40': [45738, 0],
  '29,40': [45738, 0],
  '30,40': [45738, 0],
  '31,40': [45738, 0],
  '32,40': [45738, 0],
  '33,40': [45738, 0],
  '34,40': [45738, 0],
  '35,40': [45738, 0],
  '36,40': [45738, 0],
  '37,40': [45738, 0],
  '38,40': [45738, 0],
  '27,39': [45738, 0],
  '28,39': [45738, 0],
  '29,39': [45738, 0],
  '30,39': [45738, 0],
  '31,39': [45738, 0],
  '32,39': [45738, 0],
  '33,39': [45738, 0],
  '34,39': [45738, 0],
  '35,39': [45738, 0],
  '36,39': [45738, 0],
  '37,39': [45738, 0],
};

/** Ambrosia: [Hitpoints level, Prayer level, Hitpoints after, Prayer after, uses], no damage on that tick. */
export const TOA_AMBROSIA_USES = [
  [87, 70, 110, 89, 3],
  [88, 70, 111, 89, 1],
  [88, 70, 112, 89, 5],
  [92, 72, 117, 91, 14],
  [93, 72, 118, 91, 1],
  [99, 85, 125, 107, 1],
  [99, 87, 125, 109, 1],
  [99, 88, 125, 110, 12],
] as const;

/** Tumeken's Light, the Keris partisan of the sun's special: before and after. Energy is out of 1000. */
export const TOA_KERIS_SUN_USES: readonly {
  hitpointsLevel: number;
  hitpoints: readonly [number, number];
  prayer: readonly [number, number];
  energy: readonly [number, number];
  adrenaline?: true;
}[] = [
  { hitpointsLevel: 99, hitpoints: [19, 118], prayer: [70, 20], energy: [1000, 250] },
  { hitpointsLevel: 99, hitpoints: [27, 118], prayer: [79, 28], energy: [1000, 625], adrenaline: true },
  { hitpointsLevel: 99, hitpoints: [124, 124], prayer: [110, 60], energy: [1000, 250] },
  { hitpointsLevel: 99, hitpoints: [42, 118], prayer: [60, 9], energy: [800, 50] },
  { hitpointsLevel: 92, hitpoints: [37, 110], prayer: [69, 19], energy: [1000, 250] },
  { hitpointsLevel: 99, hitpoints: [48, 118], prayer: [87, 37], energy: [1000, 250] },
  { hitpointsLevel: 99, hitpoints: [39, 118], prayer: [86, 36], energy: [1000, 250] },
];
