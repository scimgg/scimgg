import type { ActorId } from '../../../core/actors/types';
import type { Tile } from '../../../core/partners/view';
import { XARPUS_OPEN_TILES } from '../arena';
import { XARPUS_CENTER } from '../constants';
import { CLOSE_TILES, distance, isOneOf, ring, Walk } from './floor';

/**
 * Where the partners take his spits. He spits at the tile his target holds as he aims, and splatters to the next
 * players' tiles, but not to one the spit has just hit. So all of the partners he is about to reach meet on one tile,
 * as real pairs do, and three pools become one. Every partner sees the same floor and works out the same tile.
 */

/** The back two rows, where a pool is in nobody's way. */
export const BACK_RING = 6;
/** One tick's run. */
const CLOSE_STEPS = 2;
/**
 * The first row where a pool neither splashes the tiles beside him as it lands nor stands in the way around him. The
 * free tiles at his own corners are the next best: nobody attacks from there, but they are the short way round.
 */
const CLOSE_DROP_RING = 5;
const IN_THE_WAY = 5;
/** What a clear tile more is worth, in the same tiles to walk. */
const SPARES_A_POOL = 4;
/** Acid reaches a tile around it, and the user needs one more to stand on. */
const USER_SPACE = 3;

interface Standing {
  readonly id: ActorId;
  readonly tile: Tile;
}

export interface Floor {
  /** Pools, and tiles that will be one by then. */
  readonly taken: readonly Tile[];
  /** Tiles that will be one, but only after they have met there and left. */
  readonly due: readonly Tile[];
  /** The partners who will meet there. */
  readonly members: readonly Standing[];
  /** Everyone else alive. */
  readonly others: readonly Standing[];
  readonly user: Standing | null;
  readonly shooting: readonly ActorId[];
}

export function isDropLeft(tile: Tile, { taken, user }: Floor): boolean {
  return !isOneOf(tile, taken) && (user === null || distance(user.tile, tile) >= USER_SPACE);
}

export function chooseDrop(floor: Floor): Tile | null {
  const { members, others, user, shooting, taken, due } = floor;
  if (members.length === 0) return null;
  // Someone who fights beside him has to be back there on the next tick.
  const fights = members.some(({ id }) => !shooting.includes(id));
  const back = fights ? new Walk(closeTilesLeft(taken, user), taken) : null;
  const ways = members.map(({ tile }) => new Walk([tile], taken));
  let best: Tile | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (const [x, y] of XARPUS_OPEN_TILES) {
    const tile: Tile = [x, y];
    const away = ring(tile);
    if (isOneOf(tile, CLOSE_TILES) || !isDropLeft(tile, floor)) continue;
    let cost =
      back === null
        ? 4 * Math.max(0, BACK_RING - away)
        : (away < CLOSE_DROP_RING ? IN_THE_WAY : 0) + 3 * over(back.from(tile), CLOSE_STEPS);
    for (const way of ways) cost += over(way.from(tile), CLOSE_STEPS);
    for (const other of others) if (distance(other.tile, tile) <= 1) cost += 3;
    if (user !== null && isBetween(user.tile, tile)) cost += 6;
    // The same pool twice.
    if (isOneOf(tile, due)) cost -= SPARES_A_POOL;
    // Beside another pool rather than out on its own, so that the clear floor stays in one piece.
    if (!taken.some((pool) => distance(pool, tile) === 1)) cost += 0.5;
    if (cost < least) [least, best] = [cost, tile];
  }
  return best;
}

const over = (steps: number, free: number): number => Math.max(0, steps - free);

/** The tiles beside him a partner can swing from: clear, and not the user's. */
export const closeTilesLeft = (taken: readonly Tile[], user: Standing | null): readonly Tile[] =>
  CLOSE_TILES.filter((tile) => !isOneOf(tile, taken) && (user === null || distance(user.tile, tile) > 0));

/** On the way from `from` in to him, a tile either side included. */
function isBetween(from: Tile, tile: Tile): boolean {
  const out = ring(from);
  const at = ring(tile);
  if (at >= out || out === 0) return false;
  const [centerX, centerY] = XARPUS_CENTER;
  const along = at / out;
  const x = centerX + (from[0] - centerX) * along;
  const y = centerY + (from[1] - centerY) * along;
  return Math.max(Math.abs(tile[0] - x), Math.abs(tile[1] - y)) <= 1.5;
}
