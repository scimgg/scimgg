import { mulberry32 } from '../../core/rng';
import type { Coordinate } from '../../types/simulation';
import { doomFloorTiles, doomSpawnTile, doomSprayTiles, tileKey } from './arena';
import { DOOM_DELVE_8, DOOM_FLOOR, DOOM_SIZE, DOOM_STARTING_ACID } from './constants';
import type { DoomStartingAcid } from './controls';

/** The four sides a delve's acid can be sprayed to, as unit steps. */
const SIDES: readonly Coordinate[] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];

export interface DoomStartingPool {
  readonly tile: Coordinate;
  /** 0 to 3 quarter turns, as a pool laid in the fight is drawn. */
  readonly rotation: number;
}

/** The pool ranges of the delves a start has behind it, in order. */
function delvesBehind(level: DoomStartingAcid): readonly (readonly [number, number])[] {
  if (level === 'none') return [];
  const { earlier, deep, deepDelve } = DOOM_STARTING_ACID;
  const passes = level === 'deep' ? deepDelve - 8 : 0;
  return [earlier, earlier, ...Array.from({ length: passes }, () => deep)];
}

/**
 * The acid a run opens with (simulator policy 23): what the delves behind it left, each laid by the fight's own
 * spray rule (`doomSprayTiles`) on one side of him drawn for that delve, most of it from where delve 8 finds him
 * and the rest from one place he surfaced in. Drawn from the run seed alone, a stream to each delve, so neither
 * the fight's rolls nor what is only drawn depend on it.
 */
export function doomStartingPools(level: DoomStartingAcid, runSeed: number): DoomStartingPool[] {
  const floor = new Set(doomFloorTiles());
  const open = (x: number, y: number): boolean => floor.has(tileKey(x, y));
  const taken = new Set<string>();
  const pools: DoomStartingPool[] = [];

  delvesBehind(level).forEach(([fewest, most], index) => {
    const random = mulberry32((runSeed ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0);
    const side = SIDES[Math.floor(random() * SIDES.length)] ?? [0, 1];
    const count = fewest + Math.floor(random() * (most - fewest + 1));
    const away = Math.round(count * random() * DOOM_STARTING_ACID.awayShare);
    // Anywhere his footprint fits the floor's square: in the game it follows where the player led him.
    const surfaced: Coordinate = [
      DOOM_FLOOR.minX + Math.floor(random() * (DOOM_FLOOR.maxX - DOOM_SIZE + 2 - DOOM_FLOOR.minX)),
      DOOM_FLOOR.minY + Math.floor(random() * (DOOM_FLOOR.maxY - DOOM_SIZE + 2 - DOOM_FLOOR.minY)),
    ];
    // Delves 6 and 7 spray three tiles a hit, delve 8's rules four.
    const perSpray = index < 2 ? DOOM_STARTING_ACID.earlierTiles : DOOM_DELVE_8.acidTiles;
    // Sprays from `from` until `wanted` new pools lie: a spray's tiles often have acid on them already.
    const lay = (from: Coordinate, wanted: number): void => {
      let laid = 0;
      for (let spray = 0; spray < DOOM_STARTING_ACID.spraysPerPlace && laid < wanted; spray++) {
        for (const tile of doomSprayTiles(from, side, perSpray, random, open)) {
          const key = tileKey(tile[0], tile[1]);
          if (laid >= wanted || taken.has(key)) continue;
          taken.add(key);
          pools.push({ tile, rotation: Math.floor(random() * 4) });
          laid += 1;
        }
      }
    };
    lay(doomSpawnTile(), count - away);
    lay(surfaced, away);
  });
  return pools;
}
