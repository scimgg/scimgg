import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { LEVIATHAN_SIZE } from '../../npcs/leviathan/leviathan';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { createCollisionMap, getBoundsFromRegion } from '../../rs/collision/WalkabilityAnalyzer';
import type { Coordinate } from '../../types/simulation';
import { LEVIATHAN_WOUND_MIN_ANGLE_DEGREES } from './constants';

/**
 * The platform around the pool, as rows `[y, minX, maxX]` local to 32_99: every tile under one of the
 * cache's 1×1 floor slabs (LOCs 49225–49227, model 48891, 185 units up). The cache gives those slabs
 * clip type 2, so a bake from the cache would leave only a ring of tiles at the pool's rim; this
 * authored set is Policy until a recording settles it (open question 7).
 */
const PLATFORM_ROWS: readonly (readonly [number, number, number])[] = [
  [26, 28, 32],
  [27, 25, 34],
  [27, 39, 41],
  [28, 24, 42],
  [29, 24, 42],
  [30, 24, 42],
  [31, 23, 42],
  [32, 23, 29],
  [32, 37, 42],
  [33, 23, 28],
  [33, 38, 43],
  [34, 22, 28],
  [34, 38, 44],
  [35, 22, 28],
  [35, 38, 44],
  [36, 22, 28],
  [36, 38, 44],
  [37, 23, 28],
  [37, 38, 44],
  [38, 23, 28],
  [38, 38, 43],
  [39, 23, 28],
  [39, 38, 43],
  [40, 23, 29],
  [40, 37, 43],
  [41, 23, 42],
  [42, 24, 42],
  [43, 24, 42],
  [44, 24, 42],
  [45, 24, 41],
  [46, 27, 29],
  [46, 35, 40],
  [47, 36, 38],
];

/** The pool's 7×7 gap in the slabs (x 30–36, y 33–39), the Leviathan's footprint. */
export const LEVIATHAN_TILE: Coordinate = [30, 33];
export const LEVIATHAN_CENTER: Coordinate = [
  LEVIATHAN_TILE[0] + (LEVIATHAN_SIZE - 1) / 2,
  LEVIATHAN_TILE[1] + (LEVIATHAN_SIZE - 1) / 2,
];
/** South of the pool, facing it. Policy: the Wiki does not place the climb onto the platform. */
export const START_TILE: Coordinate = [33, 28];

export function platformTiles(): Set<string> {
  const tiles = new Set<string>();
  for (const [y, minX, maxX] of PLATFORM_ROWS) for (let x = minX; x <= maxX; x++) tiles.add(`${x},${y}`);
  return tiles;
}

/**
 * "The tiles right next to the pool, including diagonals" (main page, Fight overview), where it can
 * bite. The pool's rim (x 29 and 37, y 32 and 40) has no slab, so these are the platform tiles within
 * two of the footprint.
 */
export function isBiteTile([x, y]: Coordinate): boolean {
  const [minX, minY] = LEVIATHAN_TILE;
  const maxX = minX + LEVIATHAN_SIZE - 1;
  const maxY = minY + LEVIATHAN_SIZE - 1;
  const dx = Math.max(minX - x, 0, x - maxX);
  const dy = Math.max(minY - y, 0, y - maxY);
  return Math.max(dx, dy) <= 2;
}

/**
 * Whether `from` is behind it, where the wound is: at least `LEVIATHAN_WOUND_MIN_ANGLE_DEGREES` at its
 * centre from `facing`, a vector from the centre towards the player at the stun.
 */
export function isBehind(facing: Coordinate, from: Coordinate): boolean {
  const dx = from[0] - LEVIATHAN_CENTER[0];
  const dy = from[1] - LEVIATHAN_CENTER[1];
  const lengths = Math.hypot(...facing) * Math.hypot(dx, dy);
  if (lengths === 0) return false;
  const cos = (facing[0] * dx + facing[1] * dy) / lengths;
  return cos <= Math.cos((LEVIATHAN_WOUND_MIN_ANGLE_DEGREES * Math.PI) / 180) + 1e-9;
}

/** Tiles (Chebyshev) from a platform tile to the pool, whose four corner tiles are platform. */
export function poolDistance([x, y]: Coordinate): number {
  const toBox = (minX: number, maxX: number, minY: number, maxY: number) =>
    Math.max(minX - x, x - maxX, minY - y, y - maxY, 0);
  return Math.min(toBox(29, 37, 33, 39), toBox(30, 36, 32, 40));
}

/** The platform with each blocked tile removed. */
export function buildArena(blocked: ReadonlySet<string> = new Set()): ArenaConfig {
  const walkableTiles = platformTiles();
  for (const key of blocked) walkableTiles.delete(key);
  // Every other tile is solid, so a diagonal step needs both tiles beside it open, as in the game: the player cannot
  // cut between rubble, or between rubble and the platform's edge.
  const collisionMap = createCollisionMap(MAP_SQUARE_TILES, MAP_SQUARE_TILES);
  for (let x = 0; x < MAP_SQUARE_TILES; x++) {
    for (let y = 0; y < MAP_SQUARE_TILES; y++) {
      if (!walkableTiles.has(`${x},${y}`)) collisionMap.flag(x, y, CollisionFlag.OBJECT);
    }
  }
  // Rubble also blocks line of sight, so an attack walks the player round it until they can see the Leviathan. The pool
  // and the lake around the platform do not.
  for (const key of blocked) {
    const [x, y] = key.split(',').map(Number);
    collisionMap.flag(x, y, CollisionFlag.OBJECT_PROJECTILE_BLOCKER);
  }
  return { bounds: getBoundsFromRegion(platformTiles()), walkableTiles, collisionMap };
}

const MAP_SQUARE_TILES = 64;
