import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hasAttackReach, isUnderNpcRaw } from '../core/combat/distance';
import {
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  getCollisionMap,
  isWalkableTile,
  setArenaConfig,
} from '../core/constants';
import { type Coordinate, findPath, findPathToAnyTile, findPathToNpc } from '../core/pathfinder';
import { CollisionFlag } from '../rs/collision/CollisionFlag';
import type { CollisionMap } from '../rs/collision/WalkabilityAnalyzer';

/**
 * Differential check of the pathfinder's reused search workspace: every route must match the
 * allocate-per-call implementation it replaced, verbatim at the bottom of this file, including
 * across repeated searches, collision changes between searches, a search that throws partway,
 * and a search started from inside another search's collision probe.
 */

/** Deterministic PRNG so a failing case reproduces from its seed. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RANDOM_FLAG_BITS = [
  CollisionFlag.WALL_NORTH_WEST,
  CollisionFlag.WALL_NORTH,
  CollisionFlag.WALL_NORTH_EAST,
  CollisionFlag.WALL_EAST,
  CollisionFlag.WALL_SOUTH_EAST,
  CollisionFlag.WALL_SOUTH,
  CollisionFlag.WALL_SOUTH_WEST,
  CollisionFlag.WALL_WEST,
  CollisionFlag.OBJECT,
  CollisionFlag.OBJECT_PROJECTILE_BLOCKER,
  CollisionFlag.WALL_NORTH_PROJECTILE_BLOCKER,
  CollisionFlag.WALL_EAST_PROJECTILE_BLOCKER,
  CollisionFlag.WALL_SOUTH_PROJECTILE_BLOCKER,
  CollisionFlag.WALL_WEST_PROJECTILE_BLOCKER,
];

interface TestMap extends CollisionMap {
  readonly flags: Int32Array;
  readonly originX: number;
  readonly originY: number;
  /** Called before every probe; lets a case count, re-enter or throw from inside a search. */
  onProbe: (() => void) | null;
}

/** A flag grid covering `originX..originX+size-1` square; tiles outside it carry no flags. */
function createTestMap(originX: number, originY: number, size: number): TestMap {
  const flags = new Int32Array(size * size);
  const index = (x: number, y: number): number => {
    const lx = x - originX;
    const ly = y - originY;
    return lx < 0 || ly < 0 || lx >= size || ly >= size ? -1 : lx + ly * size;
  };
  const getFlag = (x: number, y: number): number => {
    const i = index(x, y);
    return i < 0 ? 0 : flags[i];
  };
  const map: TestMap = {
    sizeX: size,
    sizeY: size,
    flags,
    originX,
    originY,
    onProbe: null,
    getFlag,
    hasFlag: (x, y, flag) => {
      map.onProbe?.();
      return (getFlag(x, y) & flag) !== 0;
    },
    flag(x, y, flag) {
      const i = index(x, y);
      if (i >= 0) flags[i] |= flag;
    },
    unflag(x, y, flag) {
      const i = index(x, y);
      if (i >= 0) flags[i] &= ~flag;
    },
  };
  return map;
}

/** Sets each tile's flags at random: mostly open, some solid objects, some walls and projectile blockers. */
function scatterFlags(map: TestMap, random: () => number, density: number): void {
  map.flags.fill(0);
  for (let i = 0; i < map.flags.length; i++) {
    const roll = random();
    if (roll < density * 0.4) {
      map.flags[i] = CollisionFlag.OBJECT;
    } else if (roll < density) {
      let bits = 0;
      const count = 1 + Math.floor(random() * 3);
      for (let b = 0; b < count; b++) bits |= RANDOM_FLAG_BITS[Math.floor(random() * RANDOM_FLAG_BITS.length)];
      map.flags[i] = bits;
    }
  }
}

function randomTile(random: () => number, originX: number, originY: number, size: number, margin = 0): Coordinate {
  return [
    originX - margin + Math.floor(random() * (size + 2 * margin)),
    originY - margin + Math.floor(random() * (size + 2 * margin)),
  ];
}

/** A walkable set over the map's square minus a random scatter of holes. */
function randomWalkableTiles(random: () => number, originX: number, originY: number, size: number): Set<string> {
  const tiles = new Set<string>();
  for (let x = originX; x < originX + size; x++) {
    for (let y = originY; y < originY + size; y++) {
      if (random() >= 0.08) tiles.add(`${x},${y}`);
    }
  }
  return tiles;
}

type Arena = 'bounded' | 'unbounded';

function installArena(arena: Arena, map: CollisionMap | null, walkable: Set<string> | null): void {
  if (arena === 'bounded') {
    setArenaConfig({ bounds: null, walkableTiles: walkable, collisionMap: map }, false);
  } else {
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: map }, true);
  }
}

describe('pathfinder workspace reuse matches the allocate-per-call search', () => {
  let savedConfig: ReturnType<typeof getArenaConfig>;
  let savedUnbounded: boolean;

  beforeEach(() => {
    savedConfig = getArenaConfig();
    savedUnbounded = getArenaAllowUnboundedFallback();
  });

  afterEach(() => {
    setArenaConfig(savedConfig, savedUnbounded);
  });

  for (const arena of ['bounded', 'unbounded'] as const) {
    it(`walk routes on random ${arena} maps, the collision changing between searches`, () => {
      const random = mulberry32(arena === 'bounded' ? 0x5eed01 : 0x5eed02);
      let compared = 0;
      for (let layout = 0; layout < 12; layout++) {
        const size = 24 + Math.floor(random() * 40);
        const originX = 3000 + Math.floor(random() * 200);
        const originY = 9000 + Math.floor(random() * 200);
        const map = createTestMap(originX, originY, size);
        scatterFlags(map, random, 0.05 + random() * 0.3);
        installArena(arena, map, randomWalkableTiles(random, originX, originY, size));

        for (let search = 0; search < 40; search++) {
          // Change the collision under the next search, as a moving NPC or opened door would.
          if (search % 5 === 4) {
            const [x, y] = randomTile(random, originX, originY, size);
            if (random() < 0.5) map.flag(x, y, CollisionFlag.OBJECT);
            else map.unflag(x, y, CollisionFlag.OBJECT);
          }
          const start = randomTile(random, originX, originY, size);
          // Some ends lie outside the arena, some far outside the 128-tile search window.
          const end =
            random() < 0.05
              ? ([start[0] + 200, start[1] - 150] as Coordinate)
              : randomTile(random, originX, originY, size, 8);
          expect(findPath(start, end), `layout ${layout} search ${search}`).toEqual(referenceFindPath(start, end));
          compared++;
        }
      }
      expect(compared).toBe(480);
    });
  }

  it('routes to enclosed and walled-off destinations through the fallback scan', () => {
    const random = mulberry32(0x5eed03);
    const originX = 100;
    const originY = 100;
    const size = 40;
    const map = createTestMap(originX, originY, size);
    installArena('unbounded', map, null);
    for (let trial = 0; trial < 60; trial++) {
      map.flags.fill(0);
      const [cx, cy] = randomTile(random, originX + 4, originY + 4, size - 8);
      // A ring of objects, or a ring of walls facing inward, around the destination.
      const radius = 1 + Math.floor(random() * 3);
      const walls = random() < 0.5;
      for (let x = cx - radius; x <= cx + radius; x++) {
        for (let y = cy - radius; y <= cy + radius; y++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== radius) continue;
          map.flag(
            x,
            y,
            walls
              ? CollisionFlag.WALL_NORTH | CollisionFlag.WALL_SOUTH | CollisionFlag.WALL_EAST | CollisionFlag.WALL_WEST
              : CollisionFlag.OBJECT,
          );
        }
      }
      for (let search = 0; search < 4; search++) {
        const start = randomTile(random, originX, originY, size);
        expect(findPath(start, [cx, cy]), `trial ${trial}`).toEqual(referenceFindPath(start, [cx, cy]));
      }
    }
  });

  it('breaks ties between equal routes the same way on an open field', () => {
    const map = createTestMap(0, 0, 64);
    installArena('unbounded', map, null);
    for (let dx = -12; dx <= 12; dx++) {
      for (let dy = -12; dy <= 12; dy++) {
        expect(findPath([30, 30], [30 + dx, 30 + dy])).toEqual(referenceFindPath([30, 30], [30 + dx, 30 + dy]));
      }
    }
  });

  it('blocks diagonals by the same wall rules', () => {
    const random = mulberry32(0x5eed04);
    const map = createTestMap(0, 0, 16);
    installArena('unbounded', map, null);
    for (let trial = 0; trial < 300; trial++) {
      // A dense wall-only scatter around a short hop puts a diagonal step's three probes to work.
      map.flags.fill(0);
      for (let i = 0; i < map.flags.length; i++) {
        if (random() < 0.35) map.flags[i] = RANDOM_FLAG_BITS[Math.floor(random() * 8)];
      }
      const start: Coordinate = [4 + Math.floor(random() * 8), 4 + Math.floor(random() * 8)];
      const end: Coordinate = [start[0] + (random() < 0.5 ? -2 : 2), start[1] + (random() < 0.5 ? -2 : 2)];
      expect(findPath(start, end), `trial ${trial}`).toEqual(referenceFindPath(start, end));
    }
  });

  it('fills and resets the whole 128-tile window when nothing stops the search', () => {
    // Unbounded with no collision: the search floods all 16,384 cells and wraps its queue.
    installArena('unbounded', null, null);
    const searches: [Coordinate, Coordinate][] = [
      [
        [5000, 5000],
        [5300, 5300],
      ],
      [
        [5000, 5000],
        [5063, 4936],
      ],
      [
        [5000, 5001],
        [5000, 5070],
      ],
      [
        [5000, 5000],
        [5000, 5000],
      ],
      [
        [4990, 5010],
        [5050, 4950],
      ],
    ];
    for (const [start, end] of searches) {
      expect(findPath(start, end)).toEqual(referenceFindPath(start, end));
    }
  });

  it('ends on the first dequeued of several listed tiles', () => {
    const random = mulberry32(0x5eed05);
    for (let layout = 0; layout < 10; layout++) {
      const originX = 2000;
      const originY = 2000;
      const size = 32;
      const map = createTestMap(originX, originY, size);
      scatterFlags(map, random, 0.25);
      const arena: Arena = layout % 2 === 0 ? 'bounded' : 'unbounded';
      installArena(arena, map, randomWalkableTiles(random, originX, originY, size));
      for (let search = 0; search < 30; search++) {
        const start = randomTile(random, originX, originY, size);
        const count = Math.floor(random() * 6);
        const targets: Coordinate[] = [];
        for (let t = 0; t < count; t++) targets.push(randomTile(random, originX, originY, size, 4));
        if (random() < 0.1) targets.push(start);
        expect(findPathToAnyTile(start, targets), `layout ${layout} search ${search}`).toEqual(
          referenceFindPathToAnyTile(start, targets),
        );
      }
    }
  });

  it('reaches an NPC by the same route, with and without excluding the tiles under it', () => {
    const random = mulberry32(0x5eed06);
    let compared = 0;
    for (let layout = 0; layout < 10; layout++) {
      const originX = 1500;
      const originY = 7000;
      const size = 40;
      const map = createTestMap(originX, originY, size);
      scatterFlags(map, random, 0.05 + random() * 0.25);
      const arena: Arena = layout % 2 === 0 ? 'bounded' : 'unbounded';
      installArena(arena, map, randomWalkableTiles(random, originX, originY, size));
      for (let search = 0; search < 40; search++) {
        if (search % 7 === 6) {
          const [x, y] = randomTile(random, originX, originY, size);
          map.flag(x, y, CollisionFlag.OBJECT_PROJECTILE_BLOCKER);
        }
        const start = randomTile(random, originX, originY, size);
        const npc = randomTile(random, originX, originY, size, 6);
        const npcSize = 1 + Math.floor(random() * 5);
        const range = 1 + Math.floor(random() * 10);
        const exclude = random() < 0.5;
        expect(findPathToNpc(start, npc, npcSize, range, exclude), `layout ${layout} search ${search}`).toEqual(
          referenceFindPathToNpc(start, npc, npcSize, range, exclude),
        );
        compared++;
      }
    }
    expect(compared).toBe(400);
  });

  it('keeps an outer search intact when a collision probe starts another search', () => {
    const random = mulberry32(0x5eed07);
    const originX = 600;
    const originY = 600;
    const size = 36;
    const map = createTestMap(originX, originY, size);
    scatterFlags(map, random, 0.2);
    const walkable = new Set<string>();
    for (let x = originX; x < originX + size; x++) {
      for (let y = originY; y < originY + size; y++) walkable.add(`${x},${y}`);
    }
    installArena('bounded', map, walkable);

    /**
     * Runs `search`; its `triggerAt`th probe starts `nested(1)`, whose own `triggerAt`th probe starts
     * `nested(2)`, so up to three searches are in flight at once. Returns every result in completion order.
     */
    const runReentrant = (
      search: () => Coordinate[],
      nested: (depth: number) => Coordinate[],
      triggerAt: number,
    ): Coordinate[][] => {
      const log: Coordinate[][] = [];
      let depth = 0;
      const probesAtDepth = [0, 0, 0];
      map.onProbe = () => {
        if (depth >= 2 || ++probesAtDepth[depth] !== triggerAt) return;
        depth++;
        try {
          log.push(nested(depth));
        } finally {
          depth--;
        }
      };
      try {
        log.push(search());
      } finally {
        map.onProbe = null;
      }
      return log;
    };

    let threeDeep = 0;
    for (let trial = 0; trial < 40; trial++) {
      const start = randomTile(random, originX, originY, size);
      const end = randomTile(random, originX, originY, size);
      const npc = randomTile(random, originX, originY, size);
      const nestedStart = randomTile(random, originX, originY, size);
      const nestedEnd = randomTile(random, originX, originY, size);
      const triggerAt = 1 + Math.floor(random() * 60);

      const actual = runReentrant(
        () => (trial % 2 === 0 ? findPath(start, end) : findPathToNpc(start, npc, 3, 1, true)),
        (depth) => (depth === 1 ? findPath(nestedStart, nestedEnd) : findPathToNpc(nestedEnd, npc, 2, 4)),
        triggerAt,
      );
      const expected = runReentrant(
        () => (trial % 2 === 0 ? referenceFindPath(start, end) : referenceFindPathToNpc(start, npc, 3, 1, true)),
        (depth) =>
          depth === 1 ? referenceFindPath(nestedStart, nestedEnd) : referenceFindPathToNpc(nestedEnd, npc, 2, 4),
        triggerAt,
      );
      expect(actual, `trial ${trial}`).toEqual(expected);
      if (actual.length === 3) threeDeep++;
    }
    // Most trials must really nest; a boxed-in start can finish before its trigger probe.
    expect(threeDeep).toBeGreaterThan(20);
  });

  it('leaves no stale state behind a search that throws partway', () => {
    const map = createTestMap(0, 0, 48);
    scatterFlags(map, mulberry32(0x5eed08), 0.15);
    installArena('unbounded', map, null);
    for (const throwAt of [1, 40, 700, 3000]) {
      let probes = 0;
      map.onProbe = () => {
        if (++probes === throwAt) throw new Error('probe failed');
      };
      expect(() => findPath([24, 24], [40, 8])).toThrow('probe failed');
      probes = 0;
      expect(() => findPathToNpc([24, 24], [5, 40], 2, 1)).toThrow('probe failed');
      map.onProbe = null;
      // The same start covers every cell the failed search marked.
      expect(findPath([24, 24], [40, 8])).toEqual(referenceFindPath([24, 24], [40, 8]));
      expect(findPathToNpc([24, 24], [5, 40], 2, 1)).toEqual(referenceFindPathToNpc([24, 24], [5, 40], 2, 1));
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Reference: src/core/pathfinder.ts as of 943ca82, before the search workspace was reused.
// Verbatim apart from the renamed entry points; do not "fix" it, it is the oracle.
// ---------------------------------------------------------------------------------------------

function referenceFindPath(start: Coordinate, end: Coordinate): Coordinate[] {
  return referenceFindPathToFirstTile(start, end, null);
}

function referenceFindPathToAnyTile(start: Coordinate, destinations: readonly Coordinate[]): Coordinate[] {
  const [first] = destinations;
  if (!first) return [];
  if (destinations.length === 1) return referenceFindPath(start, first);
  return referenceFindPathToFirstTile(start, first, new Set(destinations.map(([x, y]) => `${x},${y}`)));
}

const DIRECTION_DELTAS: [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

const DIRECTION_FLAG_WEST = 2;
const DIRECTION_FLAG_EAST = 8;
const DIRECTION_FLAG_SOUTH = 1;
const DIRECTION_FLAG_NORTH = 4;

const DIRECTION_START = 99;

const DIRECTION_FLAGS = [
  DIRECTION_FLAG_WEST,
  DIRECTION_FLAG_EAST,
  DIRECTION_FLAG_SOUTH,
  DIRECTION_FLAG_NORTH,
  DIRECTION_FLAG_SOUTH | DIRECTION_FLAG_WEST,
  DIRECTION_FLAG_SOUTH | DIRECTION_FLAG_EAST,
  DIRECTION_FLAG_NORTH | DIRECTION_FLAG_WEST,
  DIRECTION_FLAG_NORTH | DIRECTION_FLAG_EAST,
];

const CARDINAL_BLOCK_FLAGS = [
  CollisionFlag.BLOCK_WEST,
  CollisionFlag.BLOCK_EAST,
  CollisionFlag.BLOCK_SOUTH,
  CollisionFlag.BLOCK_NORTH,
];

const DIAGONAL_BLOCK_FLAGS: [number, number, number][] = [
  [CollisionFlag.BLOCK_SOUTH_WEST, CollisionFlag.BLOCK_WEST, CollisionFlag.BLOCK_SOUTH],
  [CollisionFlag.BLOCK_SOUTH_EAST, CollisionFlag.BLOCK_EAST, CollisionFlag.BLOCK_SOUTH],
  [CollisionFlag.BLOCK_NORTH_WEST, CollisionFlag.BLOCK_WEST, CollisionFlag.BLOCK_NORTH],
  [CollisionFlag.BLOCK_NORTH_EAST, CollisionFlag.BLOCK_EAST, CollisionFlag.BLOCK_NORTH],
];

const FALLBACK_RADIUS = 10;
const MAX_FALLBACK_BFS_DISTANCE = 100;
const UNVISITED_DISTANCE = 99_999_999;

function referenceFindPathToFirstTile(
  start: Coordinate,
  end: Coordinate,
  destinations: ReadonlySet<string> | null,
): Coordinate[] {
  const [startX, startY] = start;
  const [endX, endY] = end;

  if (destinations ? destinations.has(`${startX},${startY}`) : startX === endX && startY === endY) {
    return [];
  }

  const GRID_SIZE = 128;
  const centerX = GRID_SIZE >> 1;
  const centerY = GRID_SIZE >> 1;
  const baseX = startX - centerX;
  const baseY = startY - centerY;

  const distances: number[][] = [];
  const directionGrid: number[][] = [];
  for (let i = 0; i < GRID_SIZE; i++) {
    distances[i] = new Array(GRID_SIZE).fill(UNVISITED_DISTANCE);
    directionGrid[i] = new Array(GRID_SIZE).fill(0);
  }

  const queueSize = nextPow2(GRID_SIZE * GRID_SIZE);
  const queueMask = queueSize - 1;
  const queueX = new Int32Array(queueSize);
  const queueY = new Int32Array(queueSize);

  directionGrid[centerX][centerY] = DIRECTION_START;
  distances[centerX][centerY] = 0;
  let writeIndex = 0;
  let readIndex = 0;
  queueX[writeIndex] = startX;
  queueY[writeIndex] = startY;
  writeIndex = (writeIndex + 1) & queueMask;

  let reached = false;
  let resultX = startX;
  let resultY = startY;

  const collisionMap = getCollisionMap();

  while (readIndex !== writeIndex) {
    const curX = queueX[readIndex];
    const curY = queueY[readIndex];
    readIndex = (readIndex + 1) & queueMask;
    const localX = curX - baseX;
    const localY = curY - baseY;

    if (destinations ? destinations.has(`${curX},${curY}`) : curX === endX && curY === endY) {
      resultX = curX;
      resultY = curY;
      reached = true;
      break;
    }

    const cost = distances[localX][localY] + 1;

    for (let dirIdx = 0; dirIdx < 8; dirIdx++) {
      const [dx, dy] = DIRECTION_DELTAS[dirIdx];
      const nextX = curX + dx;
      const nextY = curY + dy;
      const nextLocalX = nextX - baseX;
      const nextLocalY = nextY - baseY;

      if (nextLocalX < 0 || nextLocalX >= GRID_SIZE || nextLocalY < 0 || nextLocalY >= GRID_SIZE) {
        continue;
      }

      if (directionGrid[nextLocalX][nextLocalY] !== 0) {
        continue;
      }

      if (!isWalkableTile(nextX, nextY)) {
        continue;
      }

      let blocked = false;
      if (collisionMap) {
        if (dirIdx < 4) {
          blocked = collisionMap.hasFlag(nextX, nextY, CARDINAL_BLOCK_FLAGS[dirIdx]);
        } else {
          const diagIdx = dirIdx - 4;
          const [diagFlag, cardXFlag, cardYFlag] = DIAGONAL_BLOCK_FLAGS[diagIdx];
          blocked =
            collisionMap.hasFlag(nextX, nextY, diagFlag) ||
            collisionMap.hasFlag(curX + dx, curY, cardXFlag) ||
            collisionMap.hasFlag(curX, curY + dy, cardYFlag);
        }
      }

      if (blocked) {
        continue;
      }

      directionGrid[nextLocalX][nextLocalY] = DIRECTION_FLAGS[dirIdx];
      distances[nextLocalX][nextLocalY] = cost;
      queueX[writeIndex] = nextX;
      queueY[writeIndex] = nextY;
      writeIndex = (writeIndex + 1) & queueMask;
    }
  }

  if (!reached) {
    let bestDistSq = Infinity;
    let bestBfsDist = Infinity;

    for (let x = endX - FALLBACK_RADIUS; x <= endX + FALLBACK_RADIUS; x++) {
      for (let y = endY - FALLBACK_RADIUS; y <= endY + FALLBACK_RADIUS; y++) {
        const lx = x - baseX;
        const ly = y - baseY;
        if (lx < 0 || ly < 0 || lx >= GRID_SIZE || ly >= GRID_SIZE) {
          continue;
        }
        if (distances[lx][ly] >= MAX_FALLBACK_BFS_DISTANCE) {
          continue;
        }

        const ddx = Math.abs(x - endX);
        const ddy = Math.abs(y - endY);
        const distSq = ddx * ddx + ddy * ddy;

        if (distSq < bestDistSq || (distSq === bestDistSq && distances[lx][ly] < bestBfsDist)) {
          bestDistSq = distSq;
          bestBfsDist = distances[lx][ly];
          resultX = x;
          resultY = y;
        }
      }
    }

    if (bestDistSq === Infinity) {
      return [];
    }
  }

  if (resultX === startX && resultY === startY) {
    return [];
  }

  return reconstructPathFromDirections(directionGrid, baseX, baseY, startX, startY, resultX, resultY);
}

function reconstructPathFromDirections(
  directionGrid: number[][],
  baseX: number,
  baseY: number,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): Coordinate[] {
  const reversePath: Coordinate[] = [];
  let x = endX;
  let y = endY;

  while (x !== startX || y !== startY) {
    reversePath.push([x, y]);
    const dir = directionGrid[x - baseX][y - baseY];

    if (dir === 0 || dir === DIRECTION_START) {
      break;
    }

    if ((dir & DIRECTION_FLAG_WEST) !== 0) {
      x++;
    } else if ((dir & DIRECTION_FLAG_EAST) !== 0) {
      x--;
    }

    if ((dir & DIRECTION_FLAG_SOUTH) !== 0) {
      y++;
    } else if ((dir & DIRECTION_FLAG_NORTH) !== 0) {
      y--;
    }
  }

  reversePath.reverse();
  return reversePath;
}

function referenceFindPathToNpc(
  start: Coordinate,
  npcPos: Coordinate,
  npcSize: number,
  attackRange: number,
  excludeUnderNpc: boolean = false,
): Coordinate[] {
  const [startX, startY] = start;

  // A destination only counts if the player could actually attack from it — range AND
  // the obstruction test for that range. Accepting bare range would strand the player
  // on a line-of-sight-dead tile: in range so the pathfinder stops, unable to see the
  // target so the auto-attack never fires. TzKal-Zuk's alcove has six such tiles.
  if (hasAttackReach(startX, startY, npcPos[0], npcPos[1], npcSize, attackRange)) {
    if (!excludeUnderNpc || !isUnderNpcRaw(startX, startY, npcPos[0], npcPos[1], npcSize)) {
      return [];
    }
  }

  const GRID_SIZE = 128;
  const centerX = GRID_SIZE >> 1;
  const centerY = GRID_SIZE >> 1;
  const baseX = startX - centerX;
  const baseY = startY - centerY;

  const distances: number[][] = [];
  const directionGrid: number[][] = [];
  for (let i = 0; i < GRID_SIZE; i++) {
    distances[i] = new Array(GRID_SIZE).fill(UNVISITED_DISTANCE);
    directionGrid[i] = new Array(GRID_SIZE).fill(0);
  }

  const queueSize = nextPow2(GRID_SIZE * GRID_SIZE);
  const queueMask = queueSize - 1;
  const queueX = new Int32Array(queueSize);
  const queueY = new Int32Array(queueSize);

  directionGrid[centerX][centerY] = DIRECTION_START;
  distances[centerX][centerY] = 0;
  let writeIndex = 0;
  let readIndex = 0;
  queueX[writeIndex] = startX;
  queueY[writeIndex] = startY;
  writeIndex = (writeIndex + 1) & queueMask;

  let reached = false;
  let resultX = startX;
  let resultY = startY;

  const collisionMap = getCollisionMap();

  while (readIndex !== writeIndex) {
    const curX = queueX[readIndex];
    const curY = queueY[readIndex];
    readIndex = (readIndex + 1) & queueMask;
    const localX = curX - baseX;
    const localY = curY - baseY;

    if (hasAttackReach(curX, curY, npcPos[0], npcPos[1], npcSize, attackRange)) {
      if (!excludeUnderNpc || !isUnderNpcRaw(curX, curY, npcPos[0], npcPos[1], npcSize)) {
        resultX = curX;
        resultY = curY;
        reached = true;
        break;
      }
    }

    const cost = distances[localX][localY] + 1;

    for (let dirIdx = 0; dirIdx < 8; dirIdx++) {
      const [dx, dy] = DIRECTION_DELTAS[dirIdx];
      const nextX = curX + dx;
      const nextY = curY + dy;
      const nextLocalX = nextX - baseX;
      const nextLocalY = nextY - baseY;

      if (nextLocalX < 0 || nextLocalX >= GRID_SIZE || nextLocalY < 0 || nextLocalY >= GRID_SIZE) {
        continue;
      }
      if (directionGrid[nextLocalX][nextLocalY] !== 0) {
        continue;
      }
      if (!isWalkableTile(nextX, nextY)) {
        continue;
      }

      let blocked = false;
      if (collisionMap) {
        if (dirIdx < 4) {
          blocked = collisionMap.hasFlag(nextX, nextY, CARDINAL_BLOCK_FLAGS[dirIdx]);
        } else {
          const diagIdx = dirIdx - 4;
          const [diagFlag, cardXFlag, cardYFlag] = DIAGONAL_BLOCK_FLAGS[diagIdx];
          blocked =
            collisionMap.hasFlag(nextX, nextY, diagFlag) ||
            collisionMap.hasFlag(curX + dx, curY, cardXFlag) ||
            collisionMap.hasFlag(curX, curY + dy, cardYFlag);
        }
      }

      if (blocked) continue;

      directionGrid[nextLocalX][nextLocalY] = DIRECTION_FLAGS[dirIdx];
      distances[nextLocalX][nextLocalY] = cost;
      queueX[writeIndex] = nextX;
      queueY[writeIndex] = nextY;
      writeIndex = (writeIndex + 1) & queueMask;
    }
  }

  if (!reached) {
    const npcMaxX = npcPos[0] + npcSize - 1;
    const npcMaxY = npcPos[1] + npcSize - 1;
    let bestDistSq = Infinity;
    let bestBfsDist = Infinity;
    const searchRadius = FALLBACK_RADIUS + npcSize + attackRange;

    for (let x = npcPos[0] - searchRadius; x <= npcMaxX + searchRadius; x++) {
      for (let y = npcPos[1] - searchRadius; y <= npcMaxY + searchRadius; y++) {
        const lx = x - baseX;
        const ly = y - baseY;
        if (lx < 0 || ly < 0 || lx >= GRID_SIZE || ly >= GRID_SIZE) continue;
        if (distances[lx][ly] >= MAX_FALLBACK_BFS_DISTANCE) continue;

        const edgeDx = x < npcPos[0] ? npcPos[0] - x : x > npcMaxX ? x - npcMaxX : 0;
        const edgeDy = y < npcPos[1] ? npcPos[1] - y : y > npcMaxY ? y - npcMaxY : 0;
        const distSq = edgeDx * edgeDx + edgeDy * edgeDy;

        if (distSq < bestDistSq || (distSq === bestDistSq && distances[lx][ly] < bestBfsDist)) {
          bestDistSq = distSq;
          bestBfsDist = distances[lx][ly];
          resultX = x;
          resultY = y;
        }
      }
    }

    if (bestDistSq === Infinity) return [];
  }

  if (resultX === startX && resultY === startY) return [];

  return reconstructPathFromDirections(directionGrid, baseX, baseY, startX, startY, resultX, resultY);
}

function nextPow2(n: number): number {
  let v = Math.max(16, n);
  v--;
  v |= v >> 1;
  v |= v >> 2;
  v |= v >> 4;
  v |= v >> 8;
  v |= v >> 16;
  v++;
  return v;
}
