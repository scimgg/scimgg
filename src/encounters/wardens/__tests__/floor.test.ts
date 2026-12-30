import { describe, expect, it } from 'vitest';
import type { SceneObjectFrameContext } from '../../../render/graphics/sceneObjectTypes';
import { CollisionFlag } from '../../../rs/collision/CollisionFlag';
import type { SimulationState } from '../../../types/simulation';
import {
  fallenTilesAt,
  INTACT_FLOOR,
  isStandingTile,
  pushedOffTile,
  rowsStanding,
  standingTiles,
  WARDENS_FLOOR_LOC_IDS,
  WARDENS_FLOOR_ROWS,
  WARDENS_VOID_LOC_IDS,
  wardensArena,
} from '../floor';
import { LIGHTNING_ZONES, lightningTiles } from '../lightning';
import { WardensSceneObjectController } from '../sceneObjects';
import { lightningBeat, nextOnCadence, openingClock, rowCycle, rowFallStart } from '../timeline';

const SEED = 1234;
/** The clocks on which some tile falls, by row (0 is the last row), for one seed. */
function fallClocks(insanity: boolean): number[][] {
  const clocks: number[][] = WARDENS_FLOOR_ROWS.map(() => []);
  for (let clock = 0; clock < 200; clock++) {
    const before = fallenTilesAt(clock - 1, insanity, SEED);
    fallenTilesAt(clock, insanity, SEED).forEach((mask, row) => {
      if (mask !== before[row]) clocks[row]!.push(clock);
    });
  }
  return clocks;
}

describe('the collapse', () => {
  it.each([
    { insanity: false, interval: 18 },
    { insanity: true, interval: 12 },
  ])('drops eight rows from the back over four ticks each, $interval apart (Insanity $insanity)', ({
    insanity,
    interval,
  }) => {
    const clocks = fallClocks(insanity);
    // The last row never falls.
    expect(clocks[0]).toEqual([]);
    for (let index = 0; index < 8; index++) {
      const start = 6 + index * interval;
      const row = clocks[8 - index]!;
      expect(row[0], `row ${8 - index}`).toBe(start);
      expect(row.at(-1), `row ${8 - index}`).toBeLessThanOrEqual(start + 3);
      expect(rowsStanding(fallenTilesAt(start + 3, insanity, SEED))).toBe(8 - index);
    }
  });

  it('leaves the nine-wide row in front of the Warden', () => {
    const fallen = fallenTilesAt(1000, false, SEED);
    expect(standingTiles(fallen)).toEqual(Array.from({ length: 9 }, (_, index) => [28 + index, 37]));
    expect(rowsStanding(fallen)).toBe(1);
  });

  it('closes a fallen tile to walking and to cutting its corner, but not to sight', () => {
    const { walkableTiles, bounds, collisionMap } = wardensArena(fallenTilesAt(9, false, SEED));
    expect(walkableTiles?.size).toBe(147 - 21);
    expect(bounds).toMatchObject({ minY: 37, maxY: 44, minX: 22, maxX: 42 });
    expect(walkableTiles?.has('30,45')).toBe(false);
    expect(collisionMap?.hasFlag(30, 45, CollisionFlag.FLOOR_BLOCKED)).toBe(true);
    expect(collisionMap?.hasFlag(30, 45, CollisionFlag.OBJECT_PROJECTILE_BLOCKER)).toBe(false);
    expect(collisionMap?.getFlag(30, 44)).toBe(0);
  });

  it('pushes a tile south-west, or where that is not floor to the tile of the next row nearest it', () => {
    // Every fallen tile, on each tick of its row's fall: never along the falling row.
    for (const [index, { y, minX, maxX }] of WARDENS_FLOOR_ROWS.entries()) {
      if (index === 0) continue;
      const start = rowFallStart(WARDENS_FLOOR_ROWS.length - 1 - index, false);
      for (const clock of [start, start + 1, start + 2, start + 3]) {
        const fallen = fallenTilesAt(clock, false, SEED);
        for (let x = minX; x <= maxX; x++) {
          if (isStandingTile(fallen, [x, y])) continue;
          const westEnd = WARDENS_FLOOR_ROWS[index - 1]!.minX;
          expect(pushedOffTile(fallen, [x, y]), `${x},${y} at ${clock}`).toEqual([Math.max(x - 1, westEnd), y - 1]);
        }
      }
    }
  });

  it('draws one floor object on every tile, from the snapshot alone', () => {
    const draw = (fallenTiles: readonly number[]) =>
      new WardensSceneObjectController().update({
        currentTick: 0,
        interpolatedTick: 0,
        terrainHeights: null,
        state: { encounter: { kind: 'wardens', state: { fallenTiles }, visuals: {} } } as unknown as SimulationState,
      } satisfies SceneObjectFrameContext<SimulationState>);
    const intact = draw(INTACT_FLOOR);
    expect(intact).toHaveLength(147);
    expect(new Set(intact.map(({ id }) => id)).size).toBe(147);
    expect(intact.every(({ data }) => WARDENS_FLOOR_LOC_IDS.includes(data?.locId ?? -1))).toBe(true);
    const lastRow = draw(fallenTilesAt(1000, false, SEED));
    expect(lastRow).toHaveLength(147);
    // Exactly the walkable tiles still look like floor.
    expect(
      lastRow.filter(({ data }) => WARDENS_FLOOR_LOC_IDS.includes(data?.locId ?? -1)).map(({ data }) => data?.localY),
    ).toEqual(Array.from({ length: 9 }, () => 37));
    expect(
      lastRow
        .filter(({ data }) => data?.localY !== 37)
        .every(({ data }) => WARDENS_VOID_LOC_IDS.includes(data?.locId ?? -1)),
    ).toBe(true);
    expect(lastRow.every(({ classification }) => classification === 'sceneMesh')).toBe(true);
  });
});

describe('the enrage clock', () => {
  it('shadows three ticks out of every six from H + 5', () => {
    const on = Array.from({ length: 24 }, (_, clock) => clock).filter((clock) => lightningBeat(clock) !== null);
    expect(on).toEqual([5, 6, 7, 11, 12, 13, 17, 18, 19, 23]);
  });

  it('counts a wave to the row about to fall', () => {
    expect([5, 11, 17, 23, 41, 131].map((start) => rowCycle(start, false))).toEqual([0, 0, 0, 1, 2, 7]);
    expect([5, 11, 17, 29].map((start) => rowCycle(start, true))).toEqual([0, 0, 1, 2]);
  });

  it.each([false, true])('opens every shorter start on whole rows, with a quiet lead-in (Insanity %s)', (insanity) => {
    for (let rows = 1; rows <= 8; rows++) {
      const clock = openingClock(rows, insanity);
      expect(rowsStanding(fallenTilesAt(clock - 1, insanity, SEED)), `${rows} rows`).toBe(rows);
      expect(standingTiles(fallenTilesAt(clock - 1, insanity, SEED))).toHaveLength(
        WARDENS_FLOOR_ROWS.slice(0, rows).reduce((sum, { minX, maxX }) => sum + maxX - minX + 1, 0),
      );
      // The first shadow comes three ticks in, on the fight's own cadence.
      expect([0, 1, 2, 3].map((tick) => lightningBeat(clock + tick)?.beat)).toEqual([
        undefined,
        undefined,
        undefined,
        0,
      ]);
      if (rows > 1) expect(rowFallStart(9 - rows, insanity)).toBeGreaterThan(clock);
    }
  });

  it('continues a cadence from any point on it', () => {
    expect(nextOnCadence(9, 5, -3)).toBe(9);
    expect(nextOnCadence(9, 5, 14)).toBe(14);
    expect(nextOnCadence(9, 5, 15)).toBe(19);
  });
});

describe('lightning tiles', () => {
  /** The three ticks of the wave that starts on `first`, each kept off the tiles before it. */
  const wave = (first: number, seed = SEED): string[][] => {
    const used = new Set<string>();
    return [0, 1, 2].map((beat) => {
      const clock = first + beat;
      const fallen = fallenTilesAt(clock - 1, false, seed);
      const tiles = lightningTiles({ seed, clock, insanity: false, fallen, used }).map(String);
      for (const tile of tiles) used.add(tile);
      return tiles;
    });
  };
  const seeds = Array.from({ length: 300 }, (_, seed) => seed);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

  it('walk 38 zones from the back, in the recorded order', () => {
    expect(LIGHTNING_ZONES).toHaveLength(38);
    expect([LIGHTNING_ZONES[0], LIGHTNING_ZONES[9], LIGHTNING_ZONES[10], LIGHTNING_ZONES[37]]).toEqual([
      [22, 43],
      [40, 43],
      [22, 41],
      [34, 36],
    ]);
  });

  it('start with nine zones, every fourth from index 3, one standing tile in each', () => {
    const zones = LIGHTNING_ZONES.filter((_, index) => index % 4 === 3);
    expect(zones).toHaveLength(9);
    for (const seed of seeds) {
      const [first] = wave(5, seed);
      expect(first!.length).toBeLessThanOrEqual(9);
      for (const tile of first!) {
        const [x, y] = tile.split(',').map(Number) as [number, number];
        expect(zones.some(([zoneX, zoneY]) => x >= zoneX && x < zoneX + 3 && y >= zoneY && y < zoneY + 3)).toBe(true);
      }
    }
    expect(mean(seeds.map((seed) => wave(5, seed)[0]!.length))).toBeGreaterThan(8);
  });

  it('never repeat a tile within a wave, and only strike floor that stands', () => {
    for (const first of [5, 23, 41, 77, 113]) {
      for (const seed of seeds.slice(0, 40)) {
        const tiles = wave(first, seed).flat();
        expect(new Set(tiles).size).toBe(tiles.length);
        const standing = new Set(standingTiles(fallenTilesAt(first - 1, false, seed)).map(String));
        expect(tiles.every((tile) => standing.has(tile))).toBe(true);
      }
    }
  });

  it('come thicker once the second row starts falling, and thin out over a wave', () => {
    const counts = [0, 1, 2].map((beat) => mean(seeds.map((seed) => wave(29, seed)[beat]!.length)));
    expect(counts[0]).toBeGreaterThan(14);
    expect(counts[0]).toBeGreaterThan(counts[1]!);
    expect(counts[1]).toBeGreaterThan(counts[2]!);
  });

  it('are the same for the same seed and tick, and nothing between waves', () => {
    expect(wave(29)).toEqual(wave(29));
    expect(wave(29)).not.toEqual(wave(29, SEED + 1));
    expect(lightningTiles({ seed: SEED, clock: 8, insanity: false, fallen: INTACT_FLOOR, used: new Set() })).toEqual(
      [],
    );
  });
});
