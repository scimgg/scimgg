/**
 * The floor and its collapse. `FallenTiles` is the one state behind both what the player can walk on
 * (`wardensArena`) and what is drawn (`floorTileLocs`), so the two cannot disagree. It is
 * published in the snapshot, which makes a replay seek exact.
 */
import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { fmix32, mulberry32 } from '../../core/rng';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { createCollisionMap, getBoundsFromRegion } from '../../rs/collision/WalkabilityAnalyzer';
import type { Coordinate } from '../../types/simulation';
import { ROW_FALL_FIRST_COLUMN, ROW_FALL_NEXT_BEAT, ROW_FALL_TICKS, WARDENS_ROW_COUNT } from './constants';
import { rowFallStart } from './timeline';

interface WardensFloorRow {
  readonly y: number;
  readonly minX: number;
  readonly maxX: number;
}

/** The nine rows, from the one in front of the Warden back (map square 61_80, level 1). */
export const WARDENS_FLOOR_ROWS: readonly WardensFloorRow[] = [
  { y: 37, minX: 28, maxX: 36 },
  { y: 38, minX: 27, maxX: 37 },
  { y: 39, minX: 26, maxX: 38 },
  { y: 40, minX: 25, maxX: 39 },
  { y: 41, minX: 24, maxX: 40 },
  { y: 42, minX: 23, maxX: 41 },
  { y: 43, minX: 22, maxX: 42 },
  { y: 44, minX: 22, maxX: 42 },
  { y: 45, minX: 22, maxX: 42 },
];

/** One bit mask per row of `WARDENS_FLOOR_ROWS`: bit `x - minX` is set once that tile has fallen. */
export type FallenTiles = readonly number[];

export const INTACT_FLOOR: FallenTiles = WARDENS_FLOOR_ROWS.map(() => 0);

const MAP_SQUARE_TILES = 64;
const FALL_ORDER_SALT = 0x57a2_de45;

/** Which of the four falling ticks each tile of a row goes on, west to east, drawn from the run's seed. */
function rowFallBeats({ y, minX, maxX }: WardensFloorRow, seed: number): number[] {
  const random = mulberry32(fmix32(fmix32(seed ^ FALL_ORDER_SALT) ^ y));
  const beats: number[] = Array.from({ length: maxX - minX + 1 }, () => 0);
  for (const outward of [-1, 1]) {
    let beat = Math.floor(random() * ROW_FALL_TICKS);
    beats[ROW_FALL_FIRST_COLUMN + outward - minX] = beat;
    for (let x = ROW_FALL_FIRST_COLUMN + 2 * outward; x >= minX && x <= maxX; x += outward) {
      let roll = random();
      const next = ROW_FALL_NEXT_BEAT[beat]!.findIndex((chance) => {
        roll -= chance;
        return roll < 0;
      });
      beat = next < 0 ? ROW_FALL_TICKS - 1 : next;
      beats[x - minX] = beat;
    }
  }
  return beats;
}

/** The tiles that have fallen by the end of `clock`. */
export function fallenTilesAt(clock: number, insanity: boolean, seed: number): FallenTiles {
  return WARDENS_FLOOR_ROWS.map((row, index) => {
    const falling = clock - rowFallStart(WARDENS_ROW_COUNT - 1 - index, insanity);
    if (index === 0 || falling < 0) return 0;
    if (falling >= ROW_FALL_TICKS - 1) return 2 ** (row.maxX - row.minX + 1) - 1;
    return rowFallBeats(row, seed).reduce((mask, beat, tile) => (beat <= falling ? mask | (1 << tile) : mask), 0);
  });
}

export const WARDENS_FLOOR_TILES: readonly Coordinate[] = WARDENS_FLOOR_ROWS.flatMap(({ y, minX, maxX }) =>
  Array.from({ length: maxX - minX + 1 }, (_, index): Coordinate => [minX + index, y]),
);

function isFloor(x: number, y: number): boolean {
  const bounds = WARDENS_FLOOR_ROWS[y - WARDENS_FLOOR_ROWS[0]!.y];
  return bounds !== undefined && x >= bounds.minX && x <= bounds.maxX;
}

export function isStandingTile(fallen: FallenTiles, [x, y]: Readonly<Coordinate>): boolean {
  if (!isFloor(x, y)) return false;
  const row = y - WARDENS_FLOOR_ROWS[0]!.y;
  return ((fallen[row]! >> (x - WARDENS_FLOOR_ROWS[row]!.minX)) & 1) === 0;
}

export function standingTiles(fallen: FallenTiles): Coordinate[] {
  return WARDENS_FLOOR_TILES.filter((tile) => isStandingTile(fallen, tile)).map(([x, y]) => [x, y]);
}

/** Rows with no fallen tile. */
export function rowsStanding(fallen: FallenTiles): number {
  return fallen.filter((mask) => mask === 0).length;
}

export function newlyFallenTiles(before: FallenTiles, after: FallenTiles): Coordinate[] {
  return standingTiles(before).filter((tile) => !isStandingTile(after, tile));
}

/** The standing tile nearest `from`: the least diagonal distance, then the straightest, then the westmost. */
function nearestStandingTile(fallen: FallenTiles, from: Readonly<Coordinate>): Coordinate {
  const cost = ([x, y]: Coordinate): number => {
    const dx = Math.abs(x - from[0]);
    const dy = Math.abs(y - from[1]);
    return Math.max(dx, dy) * 100 + Math.min(dx, dy);
  };
  return standingTiles(fallen).reduce((best, tile) => (cost(tile) < cost(best) ? tile : best));
}

/**
 * Where a falling tile puts whoever is on it: a tile south-west, or the standing tile nearest that one where it is
 * not floor. Measured from there, not from the falling tile, it is never along the row, whose next tile may be about
 * to fall too.
 */
export function pushedOffTile(fallen: FallenTiles, [x, y]: Readonly<Coordinate>): Coordinate {
  return nearestStandingTile(fallen, [x - 1, y - 1]);
}

/**
 * The arena with the floor as it stands. Everything else is blocked as the game blocks it, the "Void"
 * floor objects on fallen tiles included: to walking, so a diagonal step cannot cut a corner of the
 * drop, but not to sight or attacks.
 *
 * The encounter supplies this itself (`collision: { mode: 'custom' }`). The floor's tiles have an
 * overlay and no underlay, and the generic bake floods underlays, so it would find no floor here.
 */
export function wardensArena(fallen: FallenTiles): ArenaConfig {
  const walkableTiles = new Set(standingTiles(fallen).map(([x, y]) => `${x},${y}`));
  const collisionMap = createCollisionMap(MAP_SQUARE_TILES, MAP_SQUARE_TILES);
  for (let x = 0; x < MAP_SQUARE_TILES; x++) {
    for (let y = 0; y < MAP_SQUARE_TILES; y++) {
      if (!walkableTiles.has(`${x},${y}`)) collisionMap.flag(x, y, CollisionFlag.FLOOR);
    }
  }
  return { bounds: getBoundsFromRegion(walkableTiles), walkableTiles, collisionMap };
}

// ---- What is drawn ----

/** The floor's own tiles: a plain slab and two cracked ones. */
export const WARDENS_FLOOR_LOC_IDS = [45646, 45647, 45648];
/** The "Void" objects a fallen tile is replaced by. The array also keeps them in the trimmed cache. */
export const WARDENS_VOID_LOC_IDS = [45726, 45727, 45728, 45730, 45731, 45732, 45734, 45735, 45736, 45737, 45738];
const [EDGE_A, BACK, EDGE_C, LONE, LONE_WEST, LONE_EAST, TIP_WEST, BACK_WEST, CORNER, BACK_EAST, OPEN] =
  WARDENS_VOID_LOC_IDS as [number, number, number, number, number, number, number, number, number, number, number];

/** The slabs that are not plain, by `x,y` (map square 61_80, level 1). */
const CRACKED_TILES: ReadonlyMap<string, number> = new Map([
  ...['26,44', '30,45', '31,37', '32,41', '35,45', '36,39', '37,41', '41,43'].map((key) => [key, 45647] as const),
  ...['23,44', '26,41', '28,39', '31,42', '32,38', '34,42', '36,37', '39,41', '40,45', '42,44'].map(
    (key) => [key, 45648] as const,
  ),
]);
const FLOOR_ROTATION = 2;
/** The open-void tiles the game turns, by `x,y`; the rest have rotation 0. */
const TURNED_VOIDS: ReadonlyMap<string, number> = new Map([
  ['29,41', 2],
  ['31,41', 3],
  ['36,41', 1],
  ['37,41', 2],
  ['39,41', 2],
]);

/**
 * The rock face left where the floor now ends, by row, west to east between the two corners: `a` is
 * 45726 and `c` 45728. The game keeps one finished template of each stage of the collapse in the same
 * map square, on level 2 (y 42 to 63), and these are its rows.
 */
const EDGE_PATTERNS: Readonly<Record<number, string>> = {
  38: 'cacaccaca',
  39: 'acacccaccac',
  40: 'caccacccaccaa',
  41: 'caccaccaccaacca',
  42: 'acaacccaccaccacca',
  43: 'acccaacccaccaccaacc',
  44: 'aaaaaaaaaaaaaaaaaaa',
};

export interface FloorTileLoc {
  readonly locId: number;
  readonly rotation: number;
  readonly x: number;
  readonly y: number;
}

/**
 * What stands on a fallen tile, following the game's templates: rock face where the tile to its south
 * still stands, open void behind that, and the far edge on the back row.
 */
function voidLoc(fallen: FallenTiles, x: number, y: number): FloorTileLoc {
  const { minX, maxX } = WARDENS_FLOOR_ROWS[y - WARDENS_FLOOR_ROWS[0]!.y]!;
  const west = x === minX;
  const east = x === maxX;
  const backRow = y === WARDENS_FLOOR_ROWS[WARDENS_ROW_COUNT - 1]!.y;
  const place = (locId: number, rotation: number): FloorTileLoc => ({ locId, rotation, x, y });
  if (isStandingTile(fallen, [x, y - 1]) || !isFloor(x, y - 1)) {
    if (backRow) return place(west ? LONE_WEST : east ? LONE_EAST : LONE, 1);
    if (west) return y === 38 ? place(TIP_WEST, 0) : place(CORNER, 0);
    if (east) return place(CORNER, 3);
    return EDGE_PATTERNS[y]?.[x - minX - 1] === 'a' ? place(EDGE_A, 3) : place(EDGE_C, 0);
  }
  if (backRow) return place(west ? BACK_WEST : east ? BACK_EAST : BACK, 1);
  // Row 44 is as wide as row 43, so its ends turn a straight face, not a corner.
  if (west) return y === 44 ? place(EDGE_A, 0) : place(CORNER, 0);
  if (east) return y === 44 ? place(EDGE_A, 2) : place(CORNER, 3);
  return place(OPEN, TURNED_VOIDS.get(`${x},${y}`) ?? 0);
}

/** The floor object on every tile. */
export function floorTileLocs(fallen: FallenTiles): FloorTileLoc[] {
  return WARDENS_FLOOR_TILES.map(([x, y]) =>
    isStandingTile(fallen, [x, y])
      ? { locId: CRACKED_TILES.get(`${x},${y}`) ?? 45646, rotation: FLOOR_ROTATION, x, y }
      : voidLoc(fallen, x, y),
  );
}
