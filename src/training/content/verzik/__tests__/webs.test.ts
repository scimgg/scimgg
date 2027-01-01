import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  VERZIK_PHASE_THREE_ID,
  VERZIK_TORNADO_NPC_ID,
  VERZIK_WEB_NPC_ID,
} from '../../../../encounters/verzik/constants';
import { runTile } from '../../../../encounters/verzik/partner/webRun';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { placesOf } from '../../../__tests__/floorLabels';
import { itemStatsAvailable, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { Tech, Tile } from '../../../model';
import { beforeOffset, walkTo } from '../../../tech';
import { swung } from '../binding';
import lesson from '../p3-webs.tech';
import { SPIN } from '../webs';
import { clicksTaken, followGuided, loadRoom, playExample, roomClicks } from './room';

let restore: () => void;
beforeEach(() => {
  restore = saveArena();
});
afterEach(() => restore());

it(
  "runs the team's lap round the webs before the tornadoes come out",
  async () => {
    if (!itemStatsAvailable()) return;
    const engine = plainEngineFor(lesson, await loadRoom());
    let webs = 0;
    const { verdict } = runAttempt(engine, lesson, scriptedPerformer(exampleTake(lesson), lesson), ({ sample }) => {
      const { npcs, playerPosition } = sample.state;
      expect(playerPosition, `tick ${sample.tick}`).toEqual(runTile(SPIN, sample.tick));
      expect(npcs.some(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID)).toBe(false);
      webs += npcs.filter(({ npcTypeId }) => npcTypeId === VERZIK_WEB_NPC_ID).length;
    });
    expect(verdict).toMatchObject({ passed: true });
    expect(webs).toBeGreaterThan(0);
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'swings from the middle of each side, turns the marked corners, and pauses only after the first swing',
  async () => {
    if (!itemStatsAvailable()) return;
    const { frames } = playExample(lesson, await loadRoom());
    const swings = frames.filter(({ sample }) => swung(sample, VERZIK_PHASE_THREE_ID));
    // Clockwise from the south: the middle of a side, then the corner after it.
    const { places, placeLabels } = placesOf(lesson);
    const [sides, corners] = [0, 1].map((side) => places.filter((_, index) => index % 2 === side));
    expect(placeLabels).toEqual(['South', 'SW', 'West', 'NW', 'North', 'NE', 'East', 'SE']);
    const swungFrom = swings.map(({ sample }) => sample.state.playerPosition);
    expect(swungFrom).toHaveLength(6);
    expect(swungFrom).toEqual([...sides, ...sides.slice(0, 2)]);
    const runs = roomClicks(frames).filter(({ on }) => on !== 'boss');
    // From the south, round the whole circuit and on to the west again.
    const circuit = [...places.slice(1), places[0]];
    expect(runs.map(({ on }) => on)).toEqual([...circuit, ...circuit.slice(0, 2)]);
    const turns = runs.filter(({ on }) => corners.some((tile) => String(tile) === String(on)));
    expect(turns.map(({ tick }, index) => tick - swings[index].tick)).toEqual([1, 0, 0, 0, 0]);
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it(
  'keeps a learner on any tile Guided takes clear of the webs, wherever they fall, and not one who cuts a corner short',
  async () => {
    if (!itemStatsAvailable()) return;
    const stats = await loadRoom();
    /** The lesson with its webs falling another way. */
    const seeded = (turn: number): Tech => {
      const { situation } = lesson;
      const combatSeed = Math.imul(turn, 0x9e3779b1) >>> 1;
      return { ...lesson, situation: { ...situation, baseline: { ...situation.baseline, combatSeed } } };
    };
    /** Whether a web catches the example with one click of it on another tile. */
    const webbed = (world: Tech, offset: number, tile: Tile) => {
      const webs = exampleTake(world).webs.map((input) =>
        input.beforeOffset === offset ? beforeOffset(offset, walkTo(tile)) : input,
      );
      const { verdict } = runAttempt(plainEngineFor(world, stats), world, scriptedPerformer({ webs }, world));
      return !verdict.passed && verdict.evidence === 'Web';
    };
    let short = 0;
    for (let turn = 1; turn <= 20; turn++) {
      const world = seeded(turn);
      const { verdict } = followGuided(world, stats, (hold) => {
        const taken = clicksTaken(hold);
        return taken[(turn * hold.tick) % taken.length];
      });
      expect(verdict, `seed ${world.situation.baseline.combatSeed}`).toMatchObject({ passed: true });
      if (webbed(world, 8, [28, 27])) short += 1;
      // No corner comes after the last one, so it has others that are as safe.
      for (const tile of [
        [28, 19],
        [29, 18],
        [30, 18],
      ] as const)
        expect(webbed(world, 23, tile), String(tile)).toBe(false);
    }
    expect(short).toBeGreaterThan(0);
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);
