import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { createCollisionMap, overlayCollisionMap } from '../../rs/collision/WalkabilityAnalyzer';
import type { Coordinate } from '../../types/simulation';
import {
  DOOM_ACID_SPRAY,
  DOOM_ARENA_CUTS,
  DOOM_ARRIVAL_TILE,
  DOOM_FLOOR,
  DOOM_SIZE,
  DOOM_SPAWN_TILE,
} from './constants';

export const tileKey = (x: number, y: number): string => `${x},${y}`;

/** The Doom's south-west tile as delve 8 opens. */
export function doomSpawnTile(): Coordinate {
  return [...DOOM_SPAWN_TILE] as Coordinate;
}

/** Where the player lands on delve 8. */
export function doomArrivalTile(): Coordinate {
  return [...DOOM_ARRIVAL_TILE] as Coordinate;
}

/** Whether a tile is delve 8's floor: the arena rectangle less its cut corner. */
export function isDoomFloor(x: number, y: number): boolean {
  if (x < DOOM_FLOOR.minX || x > DOOM_FLOOR.maxX || y < DOOM_FLOOR.minY || y > DOOM_FLOOR.maxY) return false;
  return !DOOM_ARENA_CUTS.some((cut) => cut[0] === x && cut[1] === y);
}

/** Every tile of that floor, 623, west to east and each column south to north: seeded draws index into it. */
export const DOOM_FLOOR_TILES: readonly Readonly<Coordinate>[] = (() => {
  const tiles: Coordinate[] = [];
  for (let x = DOOM_FLOOR.minX; x <= DOOM_FLOOR.maxX; x++)
    for (let y = DOOM_FLOOR.minY; y <= DOOM_FLOOR.maxY; y++) if (isDoomFloor(x, y)) tiles.push([x, y]);
  return tiles;
})();

let placeholder: ArenaConfig | null = null;

/**
 * The arena before the cache bake replaces it, and the one every cache-free test runs on: the floor
 * with no interior collision, which is what the bake of 55_100 yields (`doomArena.cache.test.ts`
 * compares them when the pinned cache is present).
 */
export function doomPlaceholderArena(): ArenaConfig {
  if (placeholder) return placeholder;
  const { minX, maxX, minY, maxY } = DOOM_FLOOR;
  placeholder = {
    bounds: { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
    walkableTiles: new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y))),
    collisionMap: null,
  };
  return placeholder;
}

/** Cache 2772: loc 57286 `DOM_ROCK` blocks walking (clip type 1) and not projectiles. */
const ROCK_FLAGS = CollisionFlag.OBJECT;
const COLLISION_MAP_SIZE = 64;

/**
 * `base` with the standing rocks blocked. A null walkable set stays null, and a base with no
 * collision map and no rocks is returned as it is, as the Inferno's pillars do.
 */
export function composeDoomArena(base: ArenaConfig, rocks: readonly Coordinate[]): ArenaConfig {
  if (rocks.length === 0) return base;
  const collisionMap = base.collisionMap
    ? overlayCollisionMap(base.collisionMap)
    : createCollisionMap(COLLISION_MAP_SIZE, COLLISION_MAP_SIZE);
  const walkableTiles = base.walkableTiles ? new Set(base.walkableTiles) : null;
  for (const [x, y] of rocks) {
    if (base.collisionMap) collisionMap.flag(x, y, ROCK_FLAGS);
    walkableTiles?.delete(tileKey(x, y));
  }
  return { bounds: base.bounds, walkableTiles, collisionMap: base.collisionMap ? collisionMap : null };
}

/**
 * The tiles one spray of acid lands on, in order (`DOOM_ACID_SPRAY`): the first just outside his edge on the
 * delve's `side`, each next drawn from around the tile one further out than the last. `open` says whether acid
 * can land on a tile: off the floor and under a rock it cannot. Where the first tile is not open nothing lands
 * there and the chain goes on from it (RSP: 20 of 20 sprays against a wall); each later landing is drawn among
 * the open tiles in its reach (RSP: 51 of 52 draws reaching past a wall landed on the floor; none landed on a
 * rock where 3.6 would have by chance), and one with none ends the spray (simulator policy 6). `avoid` is the
 * tile the player stood on as the tick began: no draw lands on it (RSP: 0 of the 528 draws that had it in reach,
 * where an even draw would put 22 there), though the first tile, which is not drawn, does (50 of 1,999 sprays).
 * One rule for the fight's sprays and the acid a run opens with, which has no player to avoid.
 */
export function doomSprayTiles(
  boss: Coordinate,
  side: Coordinate,
  count: number,
  random: () => number,
  open: (x: number, y: number) => boolean,
  avoid: Coordinate | null = null,
): Coordinate[] {
  const { anchorFromCentre, reach } = DOOM_ACID_SPRAY;
  const half = Math.floor(DOOM_SIZE / 2);
  let last: Coordinate = [boss[0] + half + side[0] * anchorFromCentre, boss[1] + half + side[1] * anchorFromCentre];
  const tiles: Coordinate[] = [];
  if (count > 0 && open(last[0], last[1])) tiles.push(last);
  for (let index = 1; index < count; index++) {
    const around: Coordinate = [last[0] + side[0], last[1] + side[1]];
    const within: Coordinate[] = [];
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        const x = around[0] + dx;
        const y = around[1] + dy;
        if (dx === 0 && dy === 0) continue;
        if (avoid && avoid[0] === x && avoid[1] === y) continue;
        if (open(x, y)) within.push([x, y]);
      }
    }
    const next = within[Math.floor(random() * within.length)];
    if (!next) break;
    tiles.push(next);
    last = next;
  }
  return tiles;
}

/**
 * Whether a rock stands on the straight line from `from` to `to`, short of `to`: the cover a Car Slam
 * respects (W-S: rocks shielded by another rock survive it, and so does a player behind one). The
 * line visits one tile per step of the longer axis, rounding the other. Simulator policy 10.
 */
export function isCoveredByRock(from: Coordinate, to: Coordinate, rocks: ReadonlySet<string>): boolean {
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  for (let step = 1; step < steps; step++) {
    const x = Math.round(from[0] + ((to[0] - from[0]) * step) / steps);
    const y = Math.round(from[1] + ((to[1] - from[1]) * step) / steps);
    if (rocks.has(tileKey(x, y))) return true;
  }
  return false;
}
