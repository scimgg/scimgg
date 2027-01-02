import { playerMoveAutopath } from '../../core/movement';
import type { Coordinate } from '../../types/simulation';
import { SOTETSEG_BOUNDS, SOTETSEG_ROOM, SOTETSEG_SHADOW_ROOM } from './constants';
import { isInShadowRealm, MAZE, MAZE_LAST_Y, mazeRow, tileKey, toArenaTile } from './maze';

/** The clicks that take someone through the maze, each made on the tile the one before ends on. */
export interface MazeRoute {
  readonly clicks: readonly Coordinate[];
  /** How long they take at a run. */
  readonly ticks: number;
  /** By each tile a tick of it starts from, the place in `clicks` of the click that leads on from there. */
  readonly nextClick: ReadonlyMap<string, number>;
}

interface Costed {
  readonly tile: Coordinate;
  readonly cost: number;
}

/** More than the ticks any way through takes, so the wrong tiles count first. */
const WRONG_TILE_COST = 1000;
/** The tiles a tick's run covers. */
const RUN = 2;

/**
 * Plans the way through the maze whose safe tiles are `path`, given where they are: in the arena or in the Shadow
 * Realm. It touches as few wrong tiles as it can, then takes as few ticks, and each click is the one that lasts longest.
 * Every walk is the engine's own: from click to click it picks its tiles anew each tick, and may cut across a wrong one.
 */
export function createMazeRoutePlanner(path: readonly Coordinate[]): (from: Coordinate) => MazeRoute | null {
  const room = isInShadowRealm(path[0]) ? SOTETSEG_SHADOW_ROOM : SOTETSEG_ROOM;
  const pastY = path[0][1] + MAZE.rows;
  const safe = new Set(path.map(tileKey));
  // The column beside the Shadow Realm's maze is no way through it either.
  const isWrong = (tile: Coordinate): boolean => {
    const [, y] = toArenaTile(tile);
    return mazeRow(y) >= 0 && y <= MAZE_LAST_Y && !safe.has(tileKey(tile));
  };
  const runTowards = (from: Coordinate, click: Coordinate): Costed => {
    const { position, stepTiles } = playerMoveAutopath(from, click, true, SOTETSEG_BOUNDS);
    return { tile: position, cost: 1 + WRONG_TILE_COST * stepTiles.filter(isWrong).length };
  };

  /** What the best way out costs from each tile: Dijkstra back from the row past the maze, as far as was asked for. */
  const settled = new Map<string, Costed>();
  const open = new Map<string, Costed>();
  for (let x = room.minX; x <= room.maxX; x++) open.set(tileKey([x, pastY]), { tile: [x, pastY], cost: 0 });
  const settleNext = (): boolean => {
    let next: Costed | undefined;
    for (const candidate of open.values()) if (!next || candidate.cost < next.cost) next = candidate;
    if (!next) return false;
    const [x, y] = next.tile;
    const reached = tileKey(next.tile);
    open.delete(reached);
    settled.set(reached, next);
    for (let fromX = Math.max(room.minX, x - RUN); fromX <= Math.min(room.maxX, x + RUN); fromX++) {
      for (let fromY = Math.max(room.minY, y - RUN); fromY <= Math.min(pastY - 1, y + RUN); fromY++) {
        const from: Coordinate = [fromX, fromY];
        if (settled.has(tileKey(from))) continue;
        const run = runTowards(from, next.tile);
        const cost = run.cost + next.cost;
        if (tileKey(run.tile) === reached && cost < (open.get(tileKey(from))?.cost ?? Number.POSITIVE_INFINITY)) {
          open.set(tileKey(from), { tile: from, cost });
        }
      }
    }
    return true;
  };
  const costFrom = (from: Coordinate): number | null => {
    while (!settled.has(tileKey(from))) if (!settleNext()) return null;
    return settled.get(tileKey(from))!.cost;
  };

  /** The tile each tick of the walk from `from` to `click` ends on, or null if a way out for `best` is lost on it. */
  const walk = (from: Coordinate, click: Coordinate, best: number): readonly Coordinate[] | null => {
    const tiles: Coordinate[] = [];
    let at = from;
    let spent = 0;
    while (tileKey(at) !== tileKey(click)) {
      const run = runTowards(at, click);
      spent += run.cost;
      // What is not settled yet costs more than `best`.
      const left = settled.get(tileKey(run.tile));
      if (!left || spent + left.cost > best) return null;
      at = run.tile;
      tiles.push(at);
    }
    return tiles;
  };

  const plan = (from: Coordinate): MazeRoute | null => {
    const clicks: Coordinate[] = [];
    const nextClick = new Map<string, number>();
    let at = from;
    let ticks = 0;
    while (at[1] < pastY) {
      const best = costFrom(at);
      if (best === null) return null;
      let longest: { readonly click: Coordinate; readonly tiles: readonly Coordinate[] } | undefined;
      for (const { tile: click, cost } of settled.values()) {
        const tiles = cost < best ? walk(at, click, best) : null;
        if (!tiles) continue;
        // Of two that last as long, the one straighter ahead.
        const gain = tiles.length - (longest?.tiles.length ?? 0);
        if (gain > 0 || (gain === 0 && longest && Math.abs(click[0] - at[0]) < Math.abs(longest.click[0] - at[0])))
          longest = { click, tiles };
      }
      if (!longest) return null;
      for (const tile of [at, ...longest.tiles.slice(0, -1)]) nextClick.set(tileKey(tile), clicks.length);
      clicks.push(longest.click);
      ticks += longest.tiles.length;
      at = longest.click;
    }
    return { clicks, ticks, nextClick };
  };

  const plans = new Map<string, MazeRoute | null>();
  return (from) => {
    const key = tileKey(from);
    if (!plans.has(key)) plans.set(key, plan(from));
    return plans.get(key) ?? null;
  };
}
