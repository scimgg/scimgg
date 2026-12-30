import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import type { Coordinate } from '../../types/simulation';
import { XARPUS_CENTER, XARPUS_ROOM } from './constants';
import type { XarpusQuadrant } from './snapshot';

const { minX, maxX, minY, maxY } = XARPUS_ROOM;
const [CENTER_X, CENTER_Y] = XARPUS_CENTER;

const FLOOR: readonly Coordinate[] = Array.from({ length: maxX - minX + 1 }, (_, i) =>
  Array.from({ length: maxY - minY + 1 }, (_, j): Coordinate => [minX + i, minY + j]),
).flat();

export const tileKey = ([x, y]: Coordinate): string => `${x},${y}`;

/** Under his 5 × 5. Its four corners are open floor: pools land there. */
export function isUnderXarpus([x, y]: Coordinate): boolean {
  const dx = Math.abs(x - CENTER_X);
  const dy = Math.abs(y - CENTER_Y);
  return Math.max(dx, dy) <= 2 && !(dx === 2 && dy === 2);
}

/** Every tile acid can land on. */
export const XARPUS_OPEN_TILES: readonly Coordinate[] = FLOOR.filter((tile) => !isUnderXarpus(tile));

/** The pool object's rotation, and its end graphic's: 0 SE, 1 SW, 2 NW, 3 NE of his centre. */
export function poolRotation([x, y]: Coordinate): number {
  // His own row turns with the north to his east and with the south to his west.
  if (x >= CENTER_X) return y >= CENTER_Y ? 3 : 0;
  return y > CENTER_Y ? 2 : 1;
}

/** The quadrants include his centre row and column, which belong to both neighbours. */
export function isInQuadrant([x, y]: Coordinate, quadrant: XarpusQuadrant): boolean {
  const vertical = quadrant[0] === 'n' ? y >= CENTER_Y : y <= CENTER_Y;
  const horizontal = quadrant[1] === 'e' ? x >= CENTER_X : x <= CENTER_X;
  return vertical && horizontal;
}

/** The floor before the cache bake, and in cache-free tests: the bake yields the same 225 tiles. */
export function xarpusPlaceholderArena(): ArenaConfig {
  return {
    bounds: { ...XARPUS_ROOM, width: maxX - minX + 1, height: maxY - minY + 1 },
    walkableTiles: new Set(FLOOR.map(tileKey)),
    collisionMap: null,
  };
}
