import type { Coordinate } from '../../../../types/simulation';

/**
 * Recorded Normal Mode team fights, for `verzikTeam.test.ts`. A case with a `source` is a public Blert.io raid at that
 * Blert tick. The others are from near-packet recordings of 24 raids by three to five players, which are not public.
 * Tiles are world minus (3136,4288), and a player's is the one held before that tick's movement. Players are numbered
 * afresh in every case.
 */
type Players = Readonly<Record<string, Coordinate>>;
interface Case {
  readonly source?: string;
  readonly tick?: number;
}

/** One urnbomb a tile, all with the flight of the player the turn was for. */
export const TEAM_URN_VOLLEYS: readonly (Case & {
  readonly players: Players;
  readonly marks: readonly Coordinate[];
  readonly flightCycles: number;
})[] = [
  {
    players: { p1: [29, 26], p2: [35, 28] },
    marks: [
      [29, 26],
      [35, 28],
    ],
    flightCycles: 39,
  },
  {
    players: { p1: [35, 27], p2: [27, 25], p3: [32, 23] },
    marks: [
      [27, 25],
      [32, 23],
      [35, 27],
    ],
    flightCycles: 39,
  },
  {
    players: { p1: [28, 25], p2: [28, 25], p3: [36, 26] },
    marks: [
      [28, 25],
      [36, 26],
    ],
    flightCycles: 39,
  },
  {
    players: { p1: [29, 26], p2: [28, 27], p3: [35, 27], p4: [35, 24] },
    marks: [
      [28, 27],
      [29, 26],
      [35, 24],
      [35, 27],
    ],
    flightCycles: 39,
  },
  {
    players: { p1: [29, 25], p2: [34, 25], p3: [33, 23], p4: [29, 27], p5: [35, 27] },
    marks: [
      [29, 25],
      [29, 27],
      [33, 23],
      [34, 25],
      [35, 27],
    ],
    flightCycles: 39,
  },
];

/** Turns with someone in reach of her: whom she bounced, or null for a shot at someone out of reach. */
export const TEAM_BOUNCES: readonly (Case & {
  readonly players: Players;
  readonly inRange: readonly string[];
  readonly bounced: string | null;
})[] = [
  {
    players: { p1: [34, 26], p2: [29, 26] },
    inRange: ['p1'],
    bounced: null,
    source: 'https://blert.io/raids/tob/6fb10084-8b61-407a-991b-28fd1d26124d/verzik',
    tick: 397,
  },
  {
    players: { p1: [35, 27], p2: [32, 26] },
    inRange: ['p2'],
    bounced: 'p2',
    source: 'https://blert.io/raids/tob/d54f4307-d1fe-4f0d-90ea-de9ce07f6fd6/verzik',
    tick: 299,
  },
  {
    players: { p1: [30, 27], p2: [34, 27] },
    inRange: ['p1', 'p2'],
    bounced: 'p2',
    source: 'https://blert.io/raids/tob/1e88a008-ca8b-43ab-8bb5-9108c36f1b23/verzik',
    tick: 298,
  },
  {
    players: { p1: [34, 27], p2: [29, 26], p3: [29, 25] },
    inRange: ['p1'],
    bounced: null,
    source: 'https://blert.io/raids/tob/d54f4307-d1fe-4f0d-90ea-de9ce07f6fd6/verzik',
    tick: 255,
  },
  {
    players: { p1: [37, 27], p2: [30, 26], p3: [28, 21] },
    inRange: ['p2'],
    bounced: 'p2',
    source: 'https://blert.io/raids/tob/d54f4307-d1fe-4f0d-90ea-de9ce07f6fd6/verzik',
    tick: 267,
  },
  {
    players: { p1: [34, 27], p2: [29, 26], p3: [31, 24] },
    inRange: ['p1', 'p3'],
    bounced: 'p3',
    source: 'https://blert.io/raids/tob/d54f4307-d1fe-4f0d-90ea-de9ce07f6fd6/verzik',
    tick: 259,
  },
  {
    players: { p1: [34, 27], p2: [30, 27], p3: [32, 23] },
    inRange: ['p1', 'p2'],
    bounced: null,
    source: 'https://blert.io/raids/tob/4e5cf35d-e3d4-46f1-9df2-7e5932971537/verzik',
    tick: 267,
  },
  {
    players: { p1: [28, 29], p2: [34, 25], p3: [35, 27], p4: [28, 29] },
    inRange: ['p2'],
    bounced: null,
    source: 'https://blert.io/raids/tob/6fb10084-8b61-407a-991b-28fd1d26124d/verzik',
    tick: 125,
  },
  {
    players: { p1: [28, 27], p2: [34, 25], p3: [38, 25], p4: [28, 27] },
    inRange: ['p2'],
    bounced: 'p2',
    source: 'https://blert.io/raids/tob/6fb10084-8b61-407a-991b-28fd1d26124d/verzik',
    tick: 133,
  },
  {
    players: { p1: [30, 27], p2: [36, 27], p3: [36, 25], p4: [30, 25] },
    inRange: ['p1', 'p4'],
    bounced: 'p4',
    source: 'https://blert.io/raids/tob/fbfa85bf-7abe-4519-bd3e-6ec80c702736/verzik',
    tick: 356,
  },
  {
    players: { p1: [29, 28], p2: [34, 27], p3: [34, 25], p4: [29, 25] },
    inRange: ['p2', 'p3'],
    bounced: null,
    source: 'https://blert.io/raids/tob/14c79f70-6ec7-4b08-9df8-3dd80bbbeb67/verzik',
    tick: 346,
  },
  {
    players: { p1: [29, 25], p2: [29, 26], p3: [35, 27], p4: [34, 25], p5: [29, 27] },
    inRange: ['p4'],
    bounced: 'p4',
    source: 'https://blert.io/raids/tob/ebafd0c8-a4de-48ff-a754-122c8cd10552/verzik',
    tick: 177,
  },
  {
    players: { p1: [32, 23], p2: [29, 26], p3: [35, 27], p4: [35, 24], p5: [30, 27] },
    inRange: ['p5'],
    bounced: null,
    source: 'https://blert.io/raids/tob/ebafd0c8-a4de-48ff-a754-122c8cd10552/verzik',
    tick: 217,
  },
  {
    players: { p1: [35, 28], p2: [35, 25], p3: [30, 27], p4: [31, 24], p5: [29, 25] },
    inRange: ['p3', 'p4'],
    bounced: 'p3',
    source: 'https://blert.io/raids/tob/69dd7cdc-e26c-408f-9a22-17d91c8ac375/verzik',
    tick: 261,
  },
  {
    players: { p1: [29, 25], p2: [34, 25], p3: [29, 28], p4: [32, 24], p5: [35, 27] },
    inRange: ['p2', 'p4'],
    bounced: null,
    source: 'https://blert.io/raids/tob/9d0c65db-f4a7-48d8-be67-e0c506c219e7/verzik',
    tick: 191,
  },
  {
    players: { p1: [31, 24], p2: [29, 25], p3: [29, 27], p4: [34, 26], p5: [33, 24] },
    inRange: ['p1', 'p4', 'p5'],
    bounced: null,
    source: 'https://blert.io/raids/tob/5508c943-d797-4ee9-a7c5-098bad5f256d/verzik',
    tick: 163,
  },
];

/** Whole bolts, from her windup to where they stop. A leg's players are as it lands. */
export const TEAM_LIGHTNING: readonly (Case & {
  readonly legs: readonly {
    /** Whom it lands on, or 'her'. */
    readonly to: string;
    /** Ticks after her windup. */
    readonly land: number;
    readonly players?: Players;
    readonly tile?: Coordinate;
  }[];
})[] = [
  { legs: [{ to: 'p1', land: 4, players: { p1: [31, 32], p2: [25, 22], p3: [30, 16] } }] },
  {
    legs: [
      { to: 'p1', land: 2, players: { p1: [35, 27], p2: [30, 26], p3: [32, 24] } },
      { to: 'her', land: 3, tile: [33, 25] },
    ],
  },
  {
    legs: [
      { to: 'p1', land: 2, players: { p1: [32, 24], p2: [37, 26], p3: [27, 23] } },
      { to: 'p2', land: 5, players: { p1: [33, 24], p2: [36, 26], p3: [26, 23] } },
    ],
  },
  {
    legs: [
      { to: 'p3', land: 4, players: { p1: [39, 27], p2: [29, 26], p3: [32, 23] } },
      { to: 'p1', land: 8, players: { p1: [35, 27], p2: [30, 26], p3: [31, 22] } },
      { to: 'her', land: 9, tile: [33, 27] },
    ],
  },
  {
    legs: [
      { to: 'p2', land: 2, players: { p1: [38, 30], p2: [30, 26], p3: [34, 20] } },
      { to: 'p3', land: 6, players: { p1: [37, 27], p2: [30, 26], p3: [32, 24] } },
      { to: 'p1', land: 9, players: { p1: [38, 30], p2: [30, 26], p3: [32, 24] } },
      { to: 'her', land: 13, tile: [32, 27] },
    ],
  },
  {
    legs: [
      { to: 'p3', land: 2, players: { p1: [30, 25], p2: [32, 24], p3: [34, 27] } },
      { to: 'her', land: 3, tile: [33, 27] },
    ],
  },
  {
    legs: [
      { to: 'p3', land: 2, players: { p1: [45, 17], p2: [30, 25], p3: [29, 27], p4: [40, 27] } },
      { to: 'p2', land: 3, players: { p1: [45, 19], p2: [29, 26], p3: [29, 27], p4: [41, 26] } },
    ],
  },
  {
    legs: [
      { to: 'p2', land: 2, players: { p1: [30, 25], p2: [32, 24], p3: [34, 27] } },
      { to: 'p1', land: 3, players: { p1: [29, 25], p2: [32, 24], p3: [34, 27] } },
      { to: 'her', land: 4, tile: [31, 25] },
    ],
  },
  {
    legs: [
      { to: 'p4', land: 2, players: { p1: [30, 25], p2: [32, 24], p3: [34, 27], p4: [35, 24] } },
      { to: 'p2', land: 4, players: { p1: [29, 25], p2: [32, 22], p3: [35, 27], p4: [35, 24] } },
      { to: 'p1', land: 6, players: { p1: [30, 25], p2: [32, 24], p3: [34, 27], p4: [35, 25] } },
      { to: 'her', land: 7, tile: [31, 25] },
    ],
  },
  {
    legs: [
      { to: 'p3', land: 2, players: { p1: [35, 24], p2: [31, 24], p3: [30, 27], p4: [35, 28] } },
      { to: 'p2', land: 4, players: { p1: [35, 24], p2: [30, 22], p3: [30, 27], p4: [35, 27] } },
      { to: 'p1', land: 7, players: { p1: [35, 25], p2: [31, 24], p3: [27, 30], p4: [35, 27] } },
      { to: 'p4', land: 8, players: { p1: [34, 25], p2: [31, 22], p3: [27, 30], p4: [36, 27] } },
    ],
  },
  {
    legs: [
      { to: 'p3', land: 2, players: { p1: [32, 24], p2: [30, 26], p3: [34, 27] } },
      { to: 'her', land: 3, tile: [33, 27] },
    ],
  },
  {
    legs: [
      { to: 'p2', land: 6, players: { p1: [30, 25], p2: [36, 22], p3: [33, 24], p4: [30, 27], p5: [34, 27] } },
      { to: 'p5', land: 9, players: { p1: [30, 25], p2: [34, 23], p3: [33, 23], p4: [30, 27], p5: [34, 27] } },
      { to: 'her', land: 10, tile: [33, 27] },
    ],
  },
];

/** The Matomenos of one summon, by how many players were alive. */
export const TEAM_REDS: readonly (Case & { readonly alive: number; readonly tiles: readonly Coordinate[] })[] = [
  {
    alive: 1,
    tiles: [[27, 26]],
    source: 'https://blert.io/raids/tob/befe62c6-f36b-41d3-b9ba-6678963623bf/verzik',
    tick: 582,
  },
  {
    alive: 1,
    tiles: [[27, 26]],
    source: 'https://blert.io/raids/tob/8e07d4af-3aae-40d4-83d3-c11b06fbcaa2/verzik',
    tick: 465,
  },
  {
    alive: 2,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/8e07d4af-3aae-40d4-83d3-c11b06fbcaa2/verzik',
    tick: 289,
  },
  {
    alive: 2,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/0db1bc13-365f-499e-9758-fd11513a006f/verzik',
    tick: 293,
  },
  {
    alive: 3,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/32406f57-7b63-442e-89e9-5e88446ba2b0/verzik',
    tick: 172,
  },
  {
    alive: 1,
    tiles: [[27, 26]],
    source: 'https://blert.io/raids/tob/2c34ca8d-5d63-4092-af0e-00f84d4a8c12/verzik',
    tick: 987,
  },
  {
    alive: 2,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/2c34ca8d-5d63-4092-af0e-00f84d4a8c12/verzik',
    tick: 327,
  },
  {
    alive: 3,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/2c34ca8d-5d63-4092-af0e-00f84d4a8c12/verzik',
    tick: 283,
  },
  {
    alive: 4,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/e144210c-85bf-4b72-9e38-f48c94cd732c/verzik',
    tick: 307,
  },
  {
    alive: 2,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/6fb10084-8b61-407a-991b-28fd1d26124d/verzik',
    tick: 245,
  },
  {
    alive: 3,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/d54f4307-d1fe-4f0d-90ea-de9ce07f6fd6/verzik',
    tick: 275,
  },
  {
    alive: 4,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/8544e3ee-99c9-46fc-9b58-080bff87789f/verzik',
    tick: 357,
  },
  {
    alive: 5,
    tiles: [
      [27, 26],
      [35, 26],
    ],
    source: 'https://blert.io/raids/tob/ebafd0c8-a4de-48ff-a754-122c8cd10552/verzik',
    tick: 181,
  },
];

/** What one player lost to a blast, by raid scale. The Nylocas stands on its southwest tile. */
export const TEAM_NYLOCAS_BLASTS: readonly (Case & {
  readonly scale: number;
  readonly nylocas: Coordinate;
  readonly player: Coordinate;
  readonly hpLost: number;
})[] = [
  {
    scale: 1,
    nylocas: [28, 28],
    player: [28, 26],
    hpLost: 24,
    source: 'https://blert.io/raids/tob/8413d257-e899-4045-bb6d-219955371987/verzik',
    tick: 1001,
  },
  {
    scale: 1,
    nylocas: [28, 32],
    player: [25, 32],
    hpLost: 7,
    source: 'https://blert.io/raids/tob/5d39c435-33b3-45f2-9510-7dfcea0acac6/verzik',
    tick: 344,
  },
  {
    scale: 2,
    nylocas: [30, 28],
    player: [28, 26],
    hpLost: 24,
    source: 'https://blert.io/raids/tob/197c3d5d-2db9-48f7-a0cf-de2ef54f28c4/verzik',
    tick: 158,
  },
  {
    scale: 2,
    nylocas: [31, 23],
    player: [30, 27],
    hpLost: 7,
    source: 'https://blert.io/raids/tob/8e07d4af-3aae-40d4-83d3-c11b06fbcaa2/verzik',
    tick: 267,
  },
  {
    scale: 3,
    nylocas: [33, 23],
    player: [35, 22],
    hpLost: 24,
    source: 'https://blert.io/raids/tob/ee45b760-d107-4f8e-8ac2-b84c27c33b9c/verzik',
    tick: 146,
  },
  {
    scale: 3,
    nylocas: [33, 19],
    player: [30, 18],
    hpLost: 7,
    source: 'https://blert.io/raids/tob/921ff7a2-d801-44b1-bac4-fb81b6384abf/verzik',
    tick: 182,
  },
  {
    scale: 4,
    nylocas: [32, 21],
    player: [34, 22],
    hpLost: 46,
    source: 'https://blert.io/raids/tob/c3b965b3-d54a-49ad-a0eb-7c7fb8c27404/verzik',
    tick: 406,
  },
  {
    scale: 4,
    nylocas: [34, 23],
    player: [36, 22],
    hpLost: 27,
    source: 'https://blert.io/raids/tob/e11f8efe-cca3-40d9-8470-07774f3875d9/verzik',
    tick: 234,
  },
  {
    scale: 4,
    nylocas: [36, 26],
    player: [33, 24],
    hpLost: 8,
    source: 'https://blert.io/raids/tob/32100684-c983-4fd0-aec7-803e0dd2b241/verzik',
    tick: 195,
  },
  {
    scale: 5,
    nylocas: [28, 28],
    player: [30, 28],
    hpLost: 54,
    source: 'https://blert.io/raids/tob/9d0c65db-f4a7-48d8-be67-e0c506c219e7/verzik',
    tick: 288,
  },
  {
    scale: 5,
    nylocas: [32, 23],
    player: [35, 22],
    hpLost: 32,
    source: 'https://blert.io/raids/tob/a9f7aa9c-3dbb-4976-a2d3-2d1491d7052e/verzik',
    tick: 282,
  },
  {
    scale: 5,
    nylocas: [36, 24],
    player: [34, 21],
    hpLost: 10,
    source: 'https://blert.io/raids/tob/beed00d0-07d5-4132-829c-d58f14ff5ed4/verzik',
    tick: 154,
  },
];

/** Projectile basics: each player's own flight ends on its own cycle. */
export const TEAM_PROJECTILE_BASICS: readonly (Case & {
  readonly style: 'magic' | 'range';
  readonly her: Coordinate;
  readonly players: Players;
  readonly endCycle: Readonly<Record<string, number>>;
})[] = [
  { style: 'range', her: [29, 21], players: { p1: [28, 22], p2: [28, 22] }, endCycle: { p1: 122, p2: 122 } },
  { style: 'magic', her: [40, 24], players: { p1: [40, 23], p2: [36, 32] }, endCycle: { p1: 113, p2: 158 } },
  {
    style: 'magic',
    her: [29, 23],
    players: { p1: [37, 27], p2: [28, 25], p3: [32, 22] },
    endCycle: { p1: 128, p2: 113, p3: 113 },
  },
  {
    style: 'range',
    her: [29, 23],
    players: { p1: [36, 28], p2: [28, 25], p3: [32, 22] },
    endCycle: { p1: 122, p2: 122, p3: 122 },
  },
  {
    style: 'range',
    her: [29, 23],
    players: { p1: [25, 27], p2: [28, 27], p3: [36, 26], p4: [38, 22] },
    endCycle: { p1: 167, p2: 122, p3: 122, p4: 152 },
  },
  {
    style: 'magic',
    her: [28, 26],
    players: { p1: [30, 29], p2: [24, 27], p3: [35, 26], p4: [33, 25] },
    endCycle: { p1: 68, p2: 158, p3: 113, p4: 113 },
  },
  {
    style: 'range',
    her: [29, 23],
    players: { p1: [28, 25], p2: [38, 24], p3: [32, 22], p4: [29, 22], p5: [36, 27] },
    endCycle: { p1: 122, p2: 152, p3: 122, p4: 122, p5: 122 },
  },
  {
    style: 'magic',
    her: [28, 22],
    players: { p1: [26, 26], p2: [33, 26], p3: [30, 26], p4: [29, 21], p5: [35, 27] },
    endCycle: { p1: 128, p2: 83, p3: 68, p4: 113, p5: 113 },
  },
];

/** Melees: everyone she hit, blocks included. */
export const TEAM_MELEES: readonly (Case & {
  readonly herBefore: Coordinate;
  readonly her: Coordinate;
  readonly tank: string;
  readonly players: Players;
  readonly hit: readonly string[];
})[] = [
  { herBefore: [31, 27], her: [31, 27], tank: 'p2', players: { p1: [25, 27], p2: [30, 30] }, hit: ['p2'] },
  { herBefore: [27, 22], her: [27, 22], tank: 'p2', players: { p1: [34, 28], p2: [33, 21] }, hit: ['p1', 'p2'] },
  {
    herBefore: [37, 17],
    her: [37, 17],
    tank: 'p2',
    players: { p1: [34, 25], p2: [39, 16], p3: [26, 25] },
    hit: ['p2'],
  },
  {
    herBefore: [22, 28],
    her: [22, 28],
    tank: 'p2',
    players: { p1: [29, 30], p2: [24, 27], p3: [31, 33] },
    hit: ['p1', 'p2'],
  },
  {
    herBefore: [29, 27],
    her: [29, 27],
    tank: 'p2',
    players: { p1: [36, 29], p2: [28, 27], p3: [36, 27] },
    hit: ['p1', 'p2', 'p3'],
  },
  {
    herBefore: [21, 18],
    her: [21, 18],
    tank: 'p1',
    players: { p1: [28, 20], p2: [30, 18], p3: [24, 28], p4: [21, 31] },
    hit: ['p1'],
  },
  {
    herBefore: [29, 26],
    her: [29, 26],
    tank: 'p1',
    players: { p1: [35, 25], p2: [28, 27], p3: [33, 20], p4: [39, 26] },
    hit: ['p1', 'p2'],
  },
  {
    herBefore: [23, 18],
    her: [23, 18],
    tank: 'p1',
    players: { p1: [22, 23], p2: [29, 23], p3: [20, 30], p4: [22, 24] },
    hit: ['p1', 'p2', 'p4'],
  },
];

/** A tank who kept out of reach until she turned to someone else, tick by tick. `her` is after her step. */
export const TEAM_TANK_SWITCHES: readonly (Case & {
  readonly oldTank: string;
  readonly newTank: string;
  readonly switchTick: number;
  readonly candidates: Players;
  readonly trace: readonly {
    readonly tick: number;
    readonly her: Coordinate;
    readonly oldTank: Coordinate;
    readonly target: string;
  }[];
})[] = [
  {
    oldTank: 'p2',
    newTank: 'p1',
    switchTick: 468,
    candidates: { p1: [35, 19], p2: [23, 26], p3: [28, 29] },
    trace: [
      { tick: 457, her: [36, 16], oldTank: [35, 16], target: 'p2' },
      { tick: 458, her: [35, 17], oldTank: [33, 17], target: 'p2' },
      { tick: 459, her: [34, 18], oldTank: [31, 18], target: 'p2' },
      { tick: 460, her: [33, 19], oldTank: [29, 20], target: 'p2' },
      { tick: 461, her: [32, 20], oldTank: [29, 20], target: 'p2' },
      { tick: 462, her: [31, 20], oldTank: [27, 20], target: 'p2' },
      { tick: 463, her: [30, 20], oldTank: [27, 20], target: 'p2' },
      { tick: 464, her: [29, 20], oldTank: [27, 20], target: 'p2' },
      { tick: 465, her: [28, 21], oldTank: [25, 22], target: 'p2' },
      { tick: 466, her: [27, 22], oldTank: [23, 22], target: 'p2' },
      { tick: 467, her: [26, 23], oldTank: [21, 24], target: 'p2' },
      { tick: 468, her: [27, 22], oldTank: [23, 26], target: 'p1' },
    ],
  },
  {
    oldTank: 'p3',
    newTank: 'p1',
    switchTick: 398,
    candidates: { p1: [41, 19], p2: [28, 27], p3: [32, 20] },
    trace: [
      { tick: 387, her: [30, 17], oldTank: [37, 23], target: 'p3' },
      { tick: 388, her: [29, 17], oldTank: [35, 22], target: 'p3' },
      { tick: 389, her: [30, 17], oldTank: [34, 21], target: 'p3' },
      { tick: 390, her: [29, 17], oldTank: [34, 21], target: 'p3' },
      { tick: 391, her: [30, 17], oldTank: [32, 20], target: 'p3' },
      { tick: 392, her: [29, 17], oldTank: [34, 20], target: 'p3' },
      { tick: 393, her: [29, 16], oldTank: [32, 20], target: 'p3' },
      { tick: 394, her: [29, 17], oldTank: [33, 20], target: 'p3' },
      { tick: 395, her: [29, 18], oldTank: [32, 20], target: 'p3' },
      { tick: 396, her: [29, 17], oldTank: [33, 19], target: 'p3' },
      { tick: 397, her: [30, 17], oldTank: [33, 19], target: 'p3' },
      { tick: 398, her: [31, 18], oldTank: [32, 20], target: 'p1' },
    ],
  },
  {
    oldTank: 'p1',
    newTank: 'p3',
    switchTick: 448,
    candidates: { p1: [23, 18], p2: [37, 24], p3: [31, 31] },
    trace: [
      { tick: 437, her: [38, 15], oldTank: [37, 17], target: 'p1' },
      { tick: 438, her: [37, 16], oldTank: [35, 17], target: 'p1' },
      { tick: 439, her: [36, 17], oldTank: [33, 17], target: 'p1' },
      { tick: 440, her: [35, 17], oldTank: [31, 17], target: 'p1' },
      { tick: 441, her: [34, 17], oldTank: [29, 17], target: 'p1' },
      { tick: 442, her: [33, 18], oldTank: [27, 18], target: 'p1' },
      { tick: 443, her: [32, 19], oldTank: [25, 20], target: 'p1' },
      { tick: 444, her: [31, 20], oldTank: [23, 21], target: 'p1' },
      { tick: 445, her: [30, 19], oldTank: [23, 19], target: 'p1' },
      { tick: 446, her: [29, 18], oldTank: [25, 17], target: 'p1' },
      { tick: 447, her: [28, 17], oldTank: [24, 16], target: 'p1' },
      { tick: 448, her: [29, 18], oldTank: [23, 18], target: 'p3' },
    ],
  },
  {
    oldTank: 'p3',
    newTank: 'p2',
    switchTick: 472,
    candidates: { p1: [40, 32], p2: [31, 20], p3: [19, 27] },
    trace: [
      { tick: 461, her: [35, 28], oldTank: [34, 34], target: 'p3' },
      { tick: 462, her: [34, 28], oldTank: [32, 34], target: 'p3' },
      { tick: 463, her: [33, 28], oldTank: [30, 34], target: 'p3' },
      { tick: 464, her: [32, 28], oldTank: [28, 34], target: 'p3' },
      { tick: 465, her: [31, 28], oldTank: [26, 34], target: 'p3' },
      { tick: 466, her: [30, 28], oldTank: [24, 34], target: 'p3' },
      { tick: 467, her: [29, 28], oldTank: [22, 34], target: 'p3' },
      { tick: 468, her: [28, 28], oldTank: [22, 32], target: 'p3' },
      { tick: 469, her: [27, 28], oldTank: [20, 30], target: 'p3' },
      { tick: 470, her: [26, 28], oldTank: [20, 30], target: 'p3' },
      { tick: 471, her: [25, 28], oldTank: [20, 28], target: 'p3' },
      { tick: 472, her: [26, 27], oldTank: [19, 27], target: 'p2' },
    ],
  },
  {
    oldTank: 'p2',
    newTank: 'p1',
    switchTick: 464,
    candidates: { p1: [38, 29], p2: [25, 16] },
    trace: [
      { tick: 453, her: [31, 27], oldTank: [30, 30], target: 'p2' },
      { tick: 454, her: [30, 28], oldTank: [28, 30], target: 'p2' },
      { tick: 455, her: [29, 28], oldTank: [26, 29], target: 'p2' },
      { tick: 456, her: [28, 28], oldTank: [24, 29], target: 'p2' },
      { tick: 457, her: [27, 27], oldTank: [24, 27], target: 'p2' },
      { tick: 458, her: [26, 26], oldTank: [22, 25], target: 'p2' },
      { tick: 459, her: [25, 25], oldTank: [22, 23], target: 'p2' },
      { tick: 460, her: [24, 24], oldTank: [22, 21], target: 'p2' },
      { tick: 461, her: [23, 23], oldTank: [22, 19], target: 'p2' },
      { tick: 462, her: [22, 22], oldTank: [22, 17], target: 'p2' },
      { tick: 463, her: [23, 21], oldTank: [24, 17], target: 'p2' },
      { tick: 464, her: [24, 22], oldTank: [25, 16], target: 'p1' },
    ],
  },
  {
    oldTank: 'p2',
    newTank: 'p1',
    switchTick: 496,
    candidates: { p1: [39, 24], p2: [23, 17] },
    trace: [
      { tick: 485, her: [35, 22], oldTank: [41, 21], target: 'p2' },
      { tick: 486, her: [36, 21], oldTank: [41, 19], target: 'p2' },
      { tick: 487, her: [37, 20], oldTank: [41, 17], target: 'p2' },
      { tick: 488, her: [38, 19], oldTank: [39, 15], target: 'p2' },
      { tick: 489, her: [37, 18], oldTank: [37, 15], target: 'p2' },
      { tick: 490, her: [36, 17], oldTank: [35, 15], target: 'p2' },
      { tick: 491, her: [35, 16], oldTank: [33, 15], target: 'p2' },
      { tick: 492, her: [34, 15], oldTank: [31, 15], target: 'p2' },
      { tick: 493, her: [33, 15], oldTank: [29, 15], target: 'p2' },
      { tick: 494, her: [32, 15], oldTank: [27, 15], target: 'p2' },
      { tick: 495, her: [31, 15], oldTank: [25, 15], target: 'p2' },
      { tick: 496, her: [32, 16], oldTank: [23, 17], target: 'p1' },
    ],
  },
];

/** How many pools a cast made, by the living and by how long ago anyone else had died. */
export const TEAM_YELLOW_POOLS: readonly (Case & {
  readonly alive: number;
  readonly ticksSinceLethalHit: readonly number[];
  readonly pools: number;
})[] = [
  {
    alive: 1,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/befe62c6-f36b-41d3-b9ba-6678963623bf/verzik',
    tick: 1025,
    pools: 1,
  },
  {
    alive: 1,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/9431b907-2d2f-49a4-a5df-d0cc24ff33f0/verzik',
    tick: 534,
    pools: 1,
  },
  {
    alive: 1,
    ticksSinceLethalHit: [8],
    source: 'https://blert.io/raids/tob/2f4c19c0-aa7a-4ce3-a604-95ed57863451/verzik',
    tick: 528,
    pools: 2,
  },
  {
    alive: 2,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/621558c3-a8a7-4ed1-9b8e-827527853dbe/verzik',
    tick: 574,
    pools: 2,
  },
  {
    alive: 1,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/4e5cf35d-e3d4-46f1-9df2-7e5932971537/verzik',
    tick: 427,
    pools: 1,
  },
  {
    alive: 2,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/704d51ac-0ac4-4e17-bbd7-cf13cf6d8028/verzik',
    tick: 489,
    pools: 2,
  },
  {
    alive: 2,
    ticksSinceLethalHit: [3],
    source: 'https://blert.io/raids/tob/9dfdb7fb-edd0-4519-adb4-888cd4b2ddde/verzik',
    tick: 502,
    pools: 3,
  },
  {
    alive: 3,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/63536bda-b412-4d9e-942f-bd5bcd0aea57/verzik',
    tick: 546,
    pools: 3,
  },
  {
    alive: 1,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/e144210c-85bf-4b72-9e38-f48c94cd732c/verzik',
    tick: 779,
    pools: 1,
  },
  {
    alive: 2,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/e144210c-85bf-4b72-9e38-f48c94cd732c/verzik',
    tick: 607,
    pools: 2,
  },
  {
    alive: 3,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/1279f55c-6f00-43f4-9532-26b4cd26677d/verzik',
    tick: 436,
    pools: 3,
  },
  {
    alive: 4,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/c3b965b3-d54a-49ad-a0eb-7c7fb8c27404/verzik',
    tick: 501,
    pools: 4,
  },
  {
    alive: 1,
    ticksSinceLethalHit: [8, 8, 8],
    source: 'https://blert.io/raids/tob/b50cc62b-3881-46c5-ad2f-36f406293d9a/verzik',
    tick: 386,
    pools: 4,
  },
  {
    alive: 1,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/fcb4780b-1188-4a8b-b2d9-31866422c160/verzik',
    tick: 661,
    pools: 1,
  },
  {
    alive: 2,
    ticksSinceLethalHit: [5],
    source: 'https://blert.io/raids/tob/ebafd0c8-a4de-48ff-a754-122c8cd10552/verzik',
    tick: 378,
    pools: 3,
  },
  {
    alive: 2,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/6fb10084-8b61-407a-991b-28fd1d26124d/verzik',
    tick: 734,
    pools: 2,
  },
  {
    alive: 3,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/44403dc9-b345-4296-87f7-3d41cf593c47/verzik',
    tick: 405,
    pools: 3,
  },
  {
    alive: 3,
    ticksSinceLethalHit: [4],
    source: 'https://blert.io/raids/tob/7d9c656e-ec3c-4afd-834a-76bb605efb36/verzik',
    tick: 485,
    pools: 4,
  },
  {
    alive: 4,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/8544e3ee-99c9-46fc-9b58-080bff87789f/verzik',
    tick: 637,
    pools: 4,
  },
  {
    alive: 5,
    ticksSinceLethalHit: [],
    source: 'https://blert.io/raids/tob/9b1fb304-93be-47e8-a6d6-69abfc654996/verzik',
    tick: 417,
    pools: 5,
  },
];

/** Whole green balls, each leg with the players as it lands and whom it hit. */
export const TEAM_GREEN_BALLS: readonly (Case & {
  readonly legs: readonly {
    readonly to: string;
    readonly land: number;
    readonly players: Players;
    readonly hits: readonly string[];
  }[];
})[] = [
  {
    legs: [
      { to: 'p1', land: 8, players: { p1: [31, 23], p2: [32, 23] }, hits: ['p1', 'p2'] },
      { to: 'p2', land: 15, players: { p1: [38, 26], p2: [41, 15] }, hits: ['p2'] },
    ],
  },
  { legs: [{ to: 'p2', land: 8, players: { p1: [30, 23], p2: [31, 15], p3: [32, 23] }, hits: ['p2'] }] },
  { legs: [{ to: 'p3', land: 8, players: { p1: [30, 30], p2: [32, 20] }, hits: [] }] },
  {
    legs: [
      { to: 'p1', land: 8, players: { p1: [32, 30], p2: [33, 30], p3: [24, 15] }, hits: ['p1', 'p2'] },
      { to: 'p2', land: 15, players: { p1: [24, 28], p2: [30, 29], p3: [35, 18] }, hits: ['p2'] },
    ],
  },
  { legs: [{ to: 'p4', land: 8, players: { p1: [24, 30], p2: [35, 28], p3: [29, 25], p4: [26, 22] }, hits: ['p4'] }] },
  {
    legs: [
      { to: 'p2', land: 8, players: { p1: [39, 21], p2: [36, 29], p3: [37, 29] }, hits: ['p2', 'p3'] },
      { to: 'p3', land: 15, players: { p1: [40, 27], p2: [28, 22], p3: [24, 32] }, hits: ['p3'] },
    ],
  },
  {
    legs: [
      { to: 'p1', land: 8, players: { p1: [39, 28], p2: [41, 26], p3: [33, 23], p4: [25, 28] }, hits: ['p1'] },
      { to: 'p2', land: 15, players: { p1: [40, 20], p2: [38, 32], p3: [33, 25], p4: [36, 23] }, hits: ['p2'] },
    ],
  },
];
