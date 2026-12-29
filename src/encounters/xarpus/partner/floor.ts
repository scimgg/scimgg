import { sameTile, type Tile } from '../../../core/partners/view';
import { isUnderXarpus } from '../arena';
import { XARPUS_CENTER, XARPUS_ROOM, XARPUS_SIZE } from '../constants';

/** Tiles and ways to walk between them, on a floor that fills up with pools. */

const { minX, maxX, minY, maxY } = XARPUS_ROOM;
const [CENTER_X, CENTER_Y] = XARPUS_CENTER;
const ROWS = maxY - minY + 1;
const indexOf = (tile: Tile): number => (tile[0] - minX) * ROWS + tile[1] - minY;
const tileAt = (index: number): Tile => [minX + Math.floor(index / ROWS), minY + (index % ROWS)];
const TILES: readonly Tile[] = Array.from({ length: (maxX - minX + 1) * ROWS }, (_, index) => tileAt(index));

/** Read by index: a search asks this too often to take each tile apart as a list. */
export const distance = (a: Tile, b: Tile): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
/** Tiles from his centre: 3 is beside him. */
export const ring = (tile: Tile): number => distance(tile, [CENTER_X, CENTER_Y]);

const REACH = (XARPUS_SIZE + 1) / 2;
/** Where a melee weapon reaches him from: beside him, but not at his corners. */
export const CLOSE_TILES: readonly Tile[] = TILES.filter(
  (tile) => ring(tile) === REACH && !(Math.abs(tile[0] - CENTER_X) === REACH && Math.abs(tile[1] - CENTER_Y) === REACH),
);

const NEIGHBOURS: readonly (readonly number[])[] = TILES.map((tile, index) =>
  isUnderXarpus([tile[0], tile[1]])
    ? []
    : TILES.flatMap((other, to) =>
        to !== index && distance(tile, other) === 1 && !isUnderXarpus([other[0], other[1]]) ? [to] : [],
      ),
);

/** Further than any way around: a way over one more pool is taken only where there is none over fewer. */
const POOL_STEPS = 100;

/** How far each tile is from the nearest of some goals on foot, by a way that keeps off pools and out from under him. */
export class Walk {
  private readonly steps: Float64Array;
  private readonly pools: Uint8Array;

  constructor(goals: readonly Tile[], pools: readonly Tile[]) {
    this.steps = new Float64Array(TILES.length).fill(Number.POSITIVE_INFINITY);
    this.pools = new Uint8Array(TILES.length);
    for (const pool of pools) this.pools[indexOf(pool)] = 1;
    let edge = goals.map(indexOf);
    for (const goal of edge) this.steps[goal] = 0;
    while (edge.length > 0) {
      const next: number[] = [];
      for (const to of edge) {
        const cost = this.steps[to] + 1 + this.pools[to] * POOL_STEPS;
        for (const from of NEIGHBOURS[to]) {
          if (cost >= this.steps[from]) continue;
          this.steps[from] = cost;
          next.push(from);
        }
      }
      edge = next;
    }
  }

  /** Steps from `tile`, each pool on the way counting as very many; infinite from under him. */
  from(tile: Tile): number {
    return this.steps[indexOf(tile)];
  }

  /** The pools that have to be crossed from `tile`, if there is no way around them. */
  poolsOnTheWay(tile: Tile): readonly Tile[] {
    const crossed: Tile[] = [];
    let at = indexOf(tile);
    if (this.steps[at] < POOL_STEPS || this.steps[at] === Number.POSITIVE_INFINITY) return crossed;
    while (this.steps[at] > 0) {
      at = NEIGHBOURS[at].reduce((best, next) => (this.cost(next) < this.cost(best) ? next : best));
      if (this.pools[at] === 1) crossed.push(tileAt(at));
    }
    return crossed;
  }

  private cost(index: number): number {
    return this.steps[index] + this.pools[index] * POOL_STEPS;
  }
}

export const isOneOf = (tile: Tile, tiles: readonly Tile[]): boolean => tiles.some((other) => sameTile(other, tile));
