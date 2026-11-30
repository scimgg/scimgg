import { describe, expect, it } from 'vitest';
import type { Coordinate } from '../../../../types/simulation';
import {
  COLOSSEUM_MOLTEN_POOL_SOURCE,
  ColosseumMoltenPools,
  type MoltenPoolPlacement,
  REENTRY_EXTRA_POOL_DELAY_TICKS,
} from '../moltenPools';

const open: MoltenPoolPlacement = { isFloor: () => true };
const noDraw = (): number => {
  throw new Error('drew on the ordinary path');
};

/** Lands one artillery on `target` at `tick` and advances through its extra pools. */
function land(pools: ColosseumMoltenPools, target: Coordinate, tier: number, placement = open, random = noDraw) {
  const tick = 100;
  pools.landArtillery(target, tick, tier, placement);
  const after: Coordinate[][] = [pools.tiles()];
  for (let step = 1; step <= 3; step++) {
    pools.advance(tick + step * REENTRY_EXTRA_POOL_DELAY_TICKS, random, placement);
    after.push(pools.tiles());
  }
  return after;
}

describe('Reentry pools', () => {
  it('I: the target tile only, on the landing tick', () => {
    expect(land(new ColosseumMoltenPools(), [30, 30], 1)).toEqual([[[30, 30]], [[30, 30]], [[30, 30]], [[30, 30]]]);
  });

  it('II: the south-west tile a tick later; III: the tile west of that one a tick after', () => {
    expect(land(new ColosseumMoltenPools(), [30, 30], 2)).toEqual([
      [[30, 30]],
      [
        [30, 30],
        [29, 29],
      ],
      [
        [30, 30],
        [29, 29],
      ],
      [
        [30, 30],
        [29, 29],
      ],
    ]);
    expect(land(new ColosseumMoltenPools(), [30, 30], 3).at(-1)).toEqual([
      [30, 30],
      [29, 29],
      [28, 29],
    ]);
  });

  it('moves a blocked or covered extra tile to a random free neighbour of its anchor, drawing once', () => {
    const pillar: MoltenPoolPlacement = { isFloor: ([x, y]) => !(x === 29 && y === 29) };
    let draws = 0;
    const random = () => {
      draws++;
      return 0;
    };
    // Neighbours in fixed order (SW, S, SE, W, E, NW, N, NE) minus the pillar: the first is S.
    expect(land(new ColosseumMoltenPools(), [30, 30], 2, pillar, random).at(-1)).toEqual([
      [30, 30],
      [30, 29],
    ]);
    expect(draws).toBe(1);
    const covered = new ColosseumMoltenPools();
    covered.add([29, 29]);
    draws = 0;
    expect(land(covered, [30, 30], 2, open, () => 0.99).at(-1)).toEqual([
      [29, 29],
      [30, 30],
      [31, 31],
    ]);
    // Sol's sand counts as covered too, and with every neighbour taken nothing is added.
    const sealed = new ColosseumMoltenPools();
    expect(land(sealed, [30, 30], 2, { isFloor: () => true, isCoveredElsewhere: () => true }, random).at(-1)).toEqual(
      [],
    );
  });

  it('adds nothing on a tile that already has a pool', () => {
    const pools = new ColosseumMoltenPools();
    expect(pools.add([5, 5])).toBe(true);
    expect(pools.add([5, 5])).toBe(false);
    expect(pools.add([6, 5], { isCoveredElsewhere: () => true })).toBe(false);
    expect(pools.tiles()).toEqual([[5, 5]]);
  });
});

describe('pool lifetime and damage', () => {
  it('goes at the wave end without Reentry II/III and stays with it; fence tiles are taken', () => {
    for (const [tier, kept] of [
      [0, false],
      [1, false],
      [2, true],
      [3, true],
    ] as const) {
      const pools = new ColosseumMoltenPools();
      pools.add([1, 1]);
      pools.completeWave(tier);
      expect([tier, pools.tiles()]).toEqual([tier, kept ? [[1, 1]] : []]);
    }
    const pools = new ColosseumMoltenPools();
    pools.add([1, 1]);
    pools.add([2, 2]);
    pools.removeTiles([[2, 2]]);
    expect(pools.tiles()).toEqual([[1, 1]]);
  });

  it('burns a player starting the tick on a pool 1-15, at most every other tick', () => {
    const pools = new ColosseumMoltenPools();
    pools.add([4, 4]);
    pools.add([5, 4]);
    const hits = [10, 11, 12, 13, 15].map((tick) => [tick, pools.resolve(tick === 15 ? [9, 9] : [4, 4], tick).length]);
    expect(hits).toEqual([
      [10, 1],
      [11, 0],
      [12, 1],
      [13, 0],
      [15, 0],
    ]);
    // Moving to another pool does not reset the cadence.
    expect(pools.resolve([5, 4], 13)).toEqual([]);
    expect(pools.resolve([5, 4], 14)).toEqual([
      { baseDamage: [1, 15], attackType: 'typeless', source: COLOSSEUM_MOLTEN_POOL_SOURCE, playerPosition: [5, 4] },
    ]);
  });
});
