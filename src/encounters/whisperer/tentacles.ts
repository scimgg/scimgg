import type { Coordinate } from '../../types/simulation';
import { TENTACLE_DISTANCE } from './constants';

export interface TentacleWave {
  readonly spawnTick: number;
  /** The tile they converge on: the player's as they rise. */
  readonly target: Coordinate;
  readonly ids: readonly string[];
  /** Every tile a tentacle of the wave lashes across. */
  readonly tiles: ReadonlySet<string>;
}

const COMPASS: readonly Coordinate[] = [
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, 1],
];

export interface TentacleSpot {
  readonly center: Coordinate;
  /** OSRS angle towards the tile it converges on. */
  readonly facing: number;
  /** The tiles of its lash, from beside it to the tile it converges on. */
  readonly path: readonly Coordinate[];
}

/**
 * An Awakened "X": tentacles round the player's tile on all but one of the eight compass directions (Wiki: "all but one
 * random area"; recorded, with any of them left out). One that is blocked is the one left out (fitted to three recorded
 * openings), and only with none blocked is it the random one, which is drawn either way to keep the later rolls in place.
 */
export function tentacleSpots(
  target: Coordinate,
  random: () => number,
  isBlocked: (center: Coordinate) => boolean,
): TentacleSpot[] {
  const spots = spotsOn(
    target,
    COMPASS.map((_, index) => index),
  );
  const leftOut = Math.floor(random() * spots.length);
  const open = spots.filter(({ center }) => !isBlocked(center));
  return open.length < spots.length ? open : spots.filter((_, index) => index !== leftOut);
}

/** The enrage's: `draws` directions at random, one drawn twice counting once. */
export function scatteredSpots(target: Coordinate, random: () => number, draws: number): TentacleSpot[] {
  const drawn = Array.from({ length: draws }, () => Math.floor(random() * COMPASS.length));
  return spotsOn(target, [...new Set(drawn)]);
}

/**
 * The other Awakened formation (recorded): three abreast on two opposite sides of the player, each turned to the player
 * but lashing straight down its own lane, so the tiles beside the player are hit too.
 */
export function rowSpots([x, y]: Coordinate, northSouth: boolean): TentacleSpot[] {
  return [1, -1].flatMap((side) =>
    [0, -1, 1].map((lane) => {
      const at = (distance: number): Coordinate =>
        northSouth ? [x + lane, y + side * distance] : [x + side * distance, y + lane];
      const center = at(TENTACLE_DISTANCE);
      const turn = Math.round((Math.atan2(center[0] - x, center[1] - y) * 1024) / Math.PI);
      return {
        center,
        facing: (turn + 2048) % 2048,
        path: Array.from({ length: TENTACLE_DISTANCE }, (_, step) => at(TENTACLE_DISTANCE - 1 - step)),
      };
    }),
  );
}

function spotsOn([x, y]: Coordinate, directions: readonly number[]): TentacleSpot[] {
  return directions.map((index) => {
    const [dx, dy] = COMPASS[index];
    return {
      center: [x + dx * TENTACLE_DISTANCE, y + dy * TENTACLE_DISTANCE],
      // Compass points run clockwise from north in eighths; OSRS angles clockwise from south in 2048ths.
      facing: (index * 256) % 2048,
      path: Array.from({ length: TENTACLE_DISTANCE }, (_, step): Coordinate => {
        const left = TENTACLE_DISTANCE - 1 - step;
        return [x + dx * left, y + dy * left];
      }),
    };
  });
}
