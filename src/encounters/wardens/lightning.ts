/**
 * Which tiles the lightning strikes. It does not aim at the player: each tick of a wave walks a fixed
 * list of overlapping 3x3 zones, decides for each whether to strike it, and strikes one of its standing
 * tiles. Read from the recordings, with no fitted number (docs/encounters/wardens-facts-spec.md).
 */
import { fmix32, mulberry32 } from '../../core/rng';
import type { Coordinate } from '../../types/simulation';
import { type FallenTiles, INTACT_FLOOR, isStandingTile, WARDENS_FLOOR_TILES } from './floor';
import { lightningBeat, rowCycle } from './timeline';

const LIGHTNING_SALT = 0x4c49_4754;
const ZONE_SIZE = 3;
/** Zones in a row that can all be struck, or all be passed over: the next one goes the other way. */
const LONGEST_STREAK = 3;

/** The 38 zones by south-west tile, in the order they are walked: west to east, from the back. */
export const LIGHTNING_ZONES: readonly Coordinate[] = [
  { y: 43, minX: 22, maxX: 40 },
  { y: 41, minX: 22, maxX: 40 },
  { y: 39, minX: 24, maxX: 38 },
  { y: 37, minX: 26, maxX: 36 },
  { y: 36, minX: 28, maxX: 34 },
].flatMap(({ y, minX, maxX }) =>
  Array.from({ length: (maxX - minX) / 2 + 1 }, (_, index): Coordinate => [minX + index * 2, y]),
);

/**
 * The floor tiles of each zone. Where the floor narrows, the outer corner of the six zones on its edge is
 * never struck from them, though it is floor: the tile of their back row with no floor south of it.
 */
const ZONE_TILES: readonly (readonly Coordinate[])[] = LIGHTNING_ZONES.map(([zoneX, zoneY]) =>
  WARDENS_FLOOR_TILES.filter(([x, y]) => {
    if (x < zoneX || x >= zoneX + ZONE_SIZE || y < zoneY || y >= zoneY + ZONE_SIZE) return false;
    return y < zoneY + ZONE_SIZE - 1 || isStandingTile(INTACT_FLOOR, [x, y - 1]);
  }),
);

/**
 * The tiles shadowed on `clock`, none of them in `used`, the tiles this wave has already shadowed (as
 * `x,y`); a zone whose pick is taken strikes nothing. `fallen` is the floor as the tick begins: a tile
 * falling on it can still be shadowed. Each tick draws from its own stream of the run's
 * seed, so a wave does not depend on how many draws anything before it made.
 */
export function lightningTiles(input: {
  readonly seed: number;
  readonly clock: number;
  readonly insanity: boolean;
  readonly fallen: FallenTiles;
  readonly used: ReadonlySet<string>;
  /** The row cycle to strike by instead of the clock's, on a floor that never falls. */
  readonly heldCycle?: number;
}): Coordinate[] {
  const { seed, clock, insanity, fallen } = input;
  const due = lightningBeat(clock);
  if (due === null) return [];
  const random = mulberry32(fmix32(fmix32(seed ^ LIGHTNING_SALT) ^ clock));
  // 0, 1/2, 2/3, 3/4 and so on: none by chance in the first cycle, so then the streak strikes every fourth.
  const cycle = input.heldCycle ?? rowCycle(clock - due.beat, insanity);
  const chance = cycle / (cycle + 1);
  const used = new Set(input.used);
  const tiles: Coordinate[] = [];
  let struck = false;
  let streak = 0;
  for (const zone of ZONE_TILES) {
    const strikes: boolean = streak === LONGEST_STREAK ? !struck : random() < chance;
    streak = strikes === struck ? streak + 1 : 1;
    struck = strikes;
    if (!strikes) continue;
    const standing = zone.filter((tile) => isStandingTile(fallen, tile));
    const pick = standing[Math.floor(random() * standing.length)];
    if (!pick || used.has(`${pick[0]},${pick[1]}`)) continue;
    used.add(`${pick[0]},${pick[1]}`);
    tiles.push([pick[0], pick[1]]);
  }
  return tiles;
}
