import type { Coordinate } from '../../types/simulation';
import { SOTETSEG_SHADOW_OFFSET, SOTETSEG_SHADOW_ROOM } from './constants';

const [SHADOW_X, SHADOW_Y] = SOTETSEG_SHADOW_OFFSET;
export const isInShadowRealm = ([x]: readonly [number, number]): boolean => x >= SOTETSEG_SHADOW_ROOM.minX;
/** The arena tile a Shadow Realm tile lies under; an arena tile is its own. */
export const toArenaTile = (tile: readonly [number, number]): Coordinate =>
  isInShadowRealm(tile) ? [tile[0] - SHADOW_X, tile[1] - SHADOW_Y] : [tile[0], tile[1]];
export const toShadowTile = ([x, y]: readonly [number, number]): Coordinate => [x + SHADOW_X, y + SHADOW_Y];

export const tileKey = ([x, y]: readonly [number, number]): string => `${x},${y}`;

/** The maze's 14 × 15 tiles. Row 0 is the southernmost, where everyone starts. */
export const MAZE = { minX: 9, minY: 22, columns: 14, rows: 15 } as const;
export const MAZE_LAST_Y = MAZE.minY + MAZE.rows - 1;

export const mazeRow = (y: number): number => y - MAZE.minY;
export const isOnMaze = ([x, y]: Coordinate): boolean =>
  x >= MAZE.minX && x < MAZE.minX + MAZE.columns && y >= MAZE.minY && y <= MAZE_LAST_Y;

/** The columns from `from` to `to`, both included. */
function run(from: number, to: number): number[] {
  const step = Math.sign(to - from);
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + i * step);
}

/**
 * The safe tiles in walking order. Even rows have one, each at most five columns from the last, and odd rows run
 * between their neighbours' (docs/encounters/sotetseg-facts-spec.md, "The maze"). The chance to go straight on is
 * twice any other column's, as recorded.
 */
export function drawMazePath(random: () => number): Coordinate[] {
  const last = MAZE.columns - 1;
  let column = 1 + Math.floor(random() * last);
  const tile = (x: number, row: number): Coordinate => [MAZE.minX + x, MAZE.minY + row];
  const path = [tile(column, 0)];
  for (let row = 2; row < MAZE.rows; row += 2) {
    const low = Math.max(0, column - 5);
    const drawn = low + Math.floor(random() * (Math.min(last, column + 5) - low + 2));
    // The one draw past the last column goes straight on.
    const next = drawn > Math.min(last, column + 5) ? column : drawn;
    for (const x of run(column, next)) path.push(tile(x, row - 1));
    path.push(tile(next, row));
    column = next;
  }
  return path;
}
