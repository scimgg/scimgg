import { describe, expect, it } from 'vitest';
import { openSpotAnimModelLoader } from '../../../rs/model/__tests__/encounterModelFixtures';
import type { SpotAnimMeshData } from '../../../rs/model/SpotAnimModelLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import { SpotAnimRenderer } from '../SpotAnimRenderer';
import { SUNKEN_FLOOR_DISC_MAX_DEPTH, sunkenFloorDiscDepth } from '../spotAnimRenderPolicy';

type Corner = readonly [number, number, number];

/** A triangle soup in OSRS model space (Y down), one alpha per triangle. */
function mesh(triangles: readonly (readonly [Corner, Corner, Corner])[], alphas?: readonly number[]) {
  return {
    positions: new Float32Array(triangles.flat(2)),
    alphas: new Float32Array(triangles.flatMap((_, index) => [0, 1, 2].map(() => alphas?.[index] ?? 1))),
  };
}

/** Level at model height `y`; in world space (x, z, -y) its normal points up. */
const upFacing = (y: number): [Corner, Corner, Corner] => [
  [0, y, 0],
  [100, y, 0],
  [0, y, 100],
];
/** The same triangle wound the other way: its normal points down, so the floor hides its back. */
const downFacing = (y: number): [Corner, Corner, Corner] => [
  [0, y, 0],
  [0, y, 100],
  [100, y, 0],
];

describe('sunkenFloorDiscDepth', () => {
  it('finds a visible, level, upward-facing face under the origin', () => {
    expect(sunkenFloorDiscDepth([mesh([upFacing(1)])])).toBe(1);
    expect(sunkenFloorDiscDepth([mesh([upFacing(SUNKEN_FLOOR_DISC_MAX_DEPTH)])])).toBe(SUNKEN_FLOOR_DISC_MAX_DEPTH);
  });

  it('takes the deepest such face over every frame', () => {
    expect(sunkenFloorDiscDepth([mesh([upFacing(1)]), mesh([upFacing(3), upFacing(2)]), mesh([])])).toBe(3);
  });

  it.each([
    ['at the origin', mesh([upFacing(0)])],
    ['above the origin', mesh([upFacing(-2)])],
    ['buried deeper than a floor disc', mesh([upFacing(SUNKEN_FLOOR_DISC_MAX_DEPTH + 1)])],
    ['facing down', mesh([downFacing(2)])],
    [
      'tilted',
      mesh([
        [
          [0, 2, 0],
          [100, 3, 0],
          [0, 2, 100],
        ],
      ]),
    ],
    [
      'vertical',
      mesh([
        [
          [0, 0, 0],
          [0, 4, 0],
          [100, 4, 0],
        ],
      ]),
    ],
    [
      'zero-area',
      mesh([
        [
          [0, 2, 0],
          [100, 2, 0],
          [100, 2, 0],
        ],
      ]),
    ],
    ['discarded by the shader (alpha under 0.01)', mesh([upFacing(2)], [0.005])],
  ])('ignores a face %s', (_name, frame) => {
    expect(sunkenFloorDiscDepth([frame])).toBe(0);
  });

  /** An upward-facing level right triangle with legs `size`: twice its area is `size`². */
  const sliver = (y: number, size: number, at = 0): [Corner, Corner, Corner] => [
    [at, y, 0],
    [at + size, y, 0],
    [at, y, size],
  ];
  // 1/64 tile² is 256 units², so legs of 22 (242 units²) fall short and 23 (264.5) reach it.

  it('ignores a disc under 1/64 tile², a stray sliver', () => {
    expect(sunkenFloorDiscDepth([mesh([sliver(2, 22)])])).toBe(0);
    expect(sunkenFloorDiscDepth([mesh([sliver(2, 23)])])).toBe(2);
  });

  it('adds up the triangles of one frame at one depth', () => {
    expect(sunkenFloorDiscDepth([mesh([sliver(2, 16), sliver(2, 16, 100), sliver(2, 16, 200)])])).toBe(2);
  });

  it('does not add up triangles from different frames or depths', () => {
    expect(sunkenFloorDiscDepth([mesh([sliver(2, 20)]), mesh([sliver(2, 20)]), mesh([sliver(2, 20)])])).toBe(0);
    expect(sunkenFloorDiscDepth([mesh([sliver(1, 20), sliver(2, 20), sliver(3, 20)])])).toBe(0);
  });

  it('counts a face the shader keeps', () => {
    expect(sunkenFloorDiscDepth([mesh([upFacing(2)], [0.01])])).toBe(2);
  });
});

/**
 * [sequence height offset, sunken floor disc depth] by spotanim, in OSRS units. Vardorvis's spike
 * (2512) and tendril (2513) are skeletal: their rest poses' floor faces lie 12 and 23 units down.
 * The Elder maul special (2804) and item 33631's (3908) have only stray level slivers below their
 * origins, in one frame each: no disc. The staff impacts (2811-2813) have one a unit down. Verzik's magic
 * impact (1581), blood impact (1592), yellow protection (1597) and tornado hit (1602), and the Leviathan's
 * tornado hit (2507), play on a player.
 */
const FLOOR_EFFECTS: Record<number, [number, number]> = {
  131: [0, 0],
  379: [0, 0],
  659: [0, 0],
  1337: [0, 0],
  1338: [0, 0],
  1356: [6, 0],
  1363: [9, 0],
  1446: [8, 0],
  1447: [8, 0],
  1581: [5, 0],
  1592: [5, 0],
  1597: [0, 0],
  1602: [8, 0],
  1852: [0, 1],
  1854: [0, 1],
  1865: [0, 0],
  1866: [0, 0],
  1867: [0, 0],
  1868: [0, 0],
  1869: [0, 0],
  1870: [0, 0],
  2439: [5, 0],
  2440: [5, 0],
  2441: [5, 0],
  2442: [5, 0],
  2443: [5, 0],
  2473: [0, 0],
  2474: [0, 3],
  2475: [5, 3],
  2476: [5, 3],
  2477: [5, 0],
  2478: [5, 0],
  2479: [5, 0],
  2480: [5, 0],
  2504: [0, 0],
  2507: [8, 0],
  2510: [5, 1],
  2512: [5, 0],
  2513: [0, 0],
  2804: [0, 0],
  2811: [0, 1],
  2812: [0, 1],
  2813: [0, 1],
  2698: [4, 0],
  2713: [5, 0],
  2721: [4, 0],
  2722: [4, 0],
  2724: [4, 0],
  3252: [5, 0],
  3262: [5, 1],
  3288: [0, 1],
  3908: [0, 0],
};

/**
 * Floor effects from the pinned cache: each one's sequence height offset and sunken floor disc. A
 * ground graphic stands on the larger, so its lowest substantial upward-facing floor face clears the
 * floor or lies level with it, where the tie-break bias settles the tie. Leviathan's (2473-2504)
 * add the clearance of the slabs and walls over their placement to the disc (`groundGraphicReceivers`).
 */
describe.skipIf(skipWithoutRealCache('pinned'))('floor effects in the pinned cache', () => {
  it(
    "measures each floor effect's sequence offset and sunken floor disc",
    async () => {
      const { loader, animation } = await openSpotAnimModelLoader('pinned');
      const renderer = new SpotAnimRenderer();
      renderer.setAnimationSystem(animation);
      const measured = Object.fromEntries(
        Object.keys(FLOOR_EFFECTS).map((id) => {
          renderer.loadById(loader, Number(id));
          const entry = renderer['meshCache'].get(Number(id));
          // A skeletal effect's posed geometry is not baked, so it has no disc to lift onto.
          return [id, [entry?.heightOffset, entry?.sunkenFloorDiscDepth ?? 0]];
        }),
      );
      expect(measured).toEqual(FLOOR_EFFECTS);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );

  /**
   * What these hits on a player tie with the floor by: a face exactly at their origin, which only the
   * ground graphic rule separates from it. Their offsets (5 and 8) also clear the raised edges of
   * Verzik's floor tiles, up to 3 units over the floor (floorDepthBias.cache.test.ts).
   */
  it.each([
    [1581, 0.74],
    [1602, 0.746],
    [2507, 0.746],
  ])(
    'finds the floor face of impact %i level with its origin, and nothing visible facing up below it',
    async (id, area) => {
      const { loader } = await openSpotAnimModelLoader('pinned');
      const largest = new Map<number, number>();
      const measure = ({ positions, alphas }: Pick<SpotAnimMeshData, 'positions' | 'alphas'>) => {
        const frame = new Map<number, number>();
        for (let i = 0; i + 8 < positions.length; i += 9) {
          const y = positions[i + 1];
          if (positions[i + 4] !== y || positions[i + 7] !== y || (alphas?.[i / 3] ?? 1) < 0.01) continue;
          const normalY =
            (positions[i + 5] - positions[i + 2]) * (positions[i + 6] - positions[i]) -
            (positions[i + 3] - positions[i]) * (positions[i + 8] - positions[i + 2]);
          if (normalY < 0) frame.set(y, (frame.get(y) ?? 0) - normalY / 2 / (128 * 128));
        }
        for (const [y, tiles] of frame) largest.set(y, Math.max(largest.get(y) ?? 0, tiles));
      };
      for (const frame of loader.loadAnimatedSpotAnim(id, measure)?.frames ?? []) measure(frame);

      expect(largest.get(0)).toBeCloseTo(area, 2);
      expect(Math.max(...largest.keys())).toBe(0);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
