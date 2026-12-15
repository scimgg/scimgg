// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ArenaConfig } from '../../../../core/arena/ArenaConfig';
import { setResolvedArenaConfig } from '../../../../core/constants';
import { bakeZulrahArena } from '../../../../encounters/zulrah/__tests__/fixtures/zulrahBake';
import { skipWithoutRealCache } from '../../../../test/helpers/real-cache';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { Take, Tech, Tile } from '../../../model';
import { beforeOffset, variationName, variationsOf, walkTo } from '../../../tech';
import { NE_TIP, plannedClouds, TAIL_DODGE, zulrah } from '../binding';
import startAndTail from '../start-and-tail.tech';

/**
 * The lessons on the island as the app plays it: the pinned cache's collision, with the two pillars
 * that block Zulrah's line of sight (the contract's engines have the island's tiles and no pillars).
 * Each example still passes: Zulrah on the east spot sees the north-east tip, and the Jad lesson's
 * tile is seen from both Jad spots (its example's ten attacks are all made). What the lessons do with
 * a learner out of sight runs without the cache, on the pillars alone (`zulrahSight.test.ts`).
 */

describe.skipIf(skipWithoutRealCache('pinned'))("the Zulrah lessons on the pinned cache's island", () => {
  let arena: ArenaConfig | null = null;
  beforeAll(async () => {
    arena = await bakeZulrahArena();
  }, 120_000);

  let restoreArena: () => void = () => {};
  beforeEach(() => {
    restoreArena = saveArena();
    if (arena === null) throw new Error('The bake produced no arena');
    setResolvedArenaConfig('zulrah', arena);
  });
  afterEach(() => restoreArena());

  const play = (world: Tech, take = exampleTake(world)) =>
    runAttempt(engineFor(world), world, scriptedPerformer(take, world));

  const worlds = TECHS.filter((lesson) => lesson.situation.encounter === 'zulrah').flatMap((lesson) =>
    variationsOf(lesson).map((world) => [`${lesson.id}, ${variationName(world) ?? 'its world'}`, world] as const),
  );

  it("leaves five tiles clear of the opening's clouds, four of them at the north-east tip", () => {
    const opening = plannedClouds({ rotation: null, index: 0 }, 1)!;
    const tiles = [...(arena!.walkableTiles ?? [])].map((key): Tile => {
      const [x, y] = key.split(',').map(Number);
      return [x, y];
    });
    expect(tiles).toHaveLength(69);
    const clear = tiles.filter(
      ([x, y]) => !opening.some((cloud) => Math.max(Math.abs(x - cloud.center[0]), Math.abs(y - cloud.center[1])) <= 1),
    );
    expect(clear.sort()).toEqual([[24, 70], NE_TIP, [32, 69], [33, 69], [34, 69]].sort());
  });

  it.each(worlds)('plays %s as the example passes', (_name, world) => {
    expect(play(world).verdict).toMatchObject({ passed: true });
  });

  /**
   * A run straight to the tip's east tile, which Guided takes for the opening too: its attack on Zulrah
   * from there is in range on the game's item stats (without them the player walks into the clouds to
   * get in range), then the stares are dodged to the tip and back.
   */
  it.skipIf(!itemStatsAvailable())(
    "plays the opening from the east tile of the tip on the game's item stats",
    async () => {
      const take: Take = {
        opening: [beforeOffset(1, walkTo(TAIL_DODGE)), beforeOffset(8, zulrah.attackZulrah)],
        'first-stare': [beforeOffset(1, walkTo(NE_TIP))],
        'second-stare': [beforeOffset(1, walkTo(TAIL_DODGE))],
      };
      const attempt = runAttempt(
        engineFor(startAndTail, await loadItemStats()),
        startAndTail,
        scriptedPerformer(take, startAndTail),
      );
      expect(attempt.verdict).toMatchObject({ passed: true });
    },
  );
});
