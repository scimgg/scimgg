// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { engineFor, itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, TrainingDriver } from '../../../driver';
import type { OffsetInput, Outcome, Sample, TakeInput } from '../../../model';
import { performTake } from '../../../performance';
import { walkTo } from '../../../tech';
import { added, changed } from '../lapControls';
import crossingLesson from '../shadow-crossing.tech';
import shadowLap from '../shadow-lap.tech';
import { APPEARS_ON, ATTACK_TILES, lapInputs, routeChecks } from '../shadowLap';

/**
 * What the Shadow lap's checks say when they miss, on the engine with the game's item stats: what the
 * fight shows, never a guess at which input the learner made (Guided names a wrong click as it is made).
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

const FIFTH = ATTACK_TILES[4];
/** The run under him opens 15 ticks after Graardor appears. */
const RUN_STARTS_ON = APPEARS_ON + 15;
const NOT_ACTIVE = 'The Take on the anglerfish was not active.';
const STOPPED = 'The Take on the anglerfish stopped before you got past Graardor.';

/** `lesson` played as its example, with section `section` played as `inputs` instead. */
function missOf(lesson: typeof shadowLap, section: string, inputs: readonly OffsetInput[]) {
  const played = { ...exampleTake(lesson), [section]: inputs };
  const { verdict } = performTake(engineFor(lesson, itemStats), lesson, played);
  return verdict.passed ? null : { evidence: verdict.evidence, tick: verdict.tick, reason: verdict.reason };
}

describe.skipIf(!WITH_ITEM_STATS)("the Shadow lap's misses say what the fight shows", () => {
  const crossing = exampleTake(crossingLesson).crossing;
  const lap = exampleTake(shadowLap).lap;

  it('no Take in force as the run should start, whatever was clicked instead', () => {
    // Nothing, and a floor click onto the fish: the same fact, and the same words.
    for (const inputs of [changed(crossing, 2, null), changed(crossing, 2, walkTo(FIFTH))]) {
      expect(missOf(crossingLesson, 'crossing', inputs)).toEqual({
        evidence: 'run under Graardor',
        tick: 27,
        reason: NOT_ACTIVE,
      });
    }
  });

  it('the Take ending while under him', () => {
    expect(missOf(crossingLesson, 'crossing', added(crossing, 3, walkTo(FIFTH)))).toEqual({
      evidence: 'run under Graardor',
      tick: 28,
      reason: STOPPED,
    });
  });

  it('off the detour two ticks after the third attack', () => {
    const straight = changed(
      lap.filter((input) => !(input.input.kind === 'walk' && (input.beforeOffset === 13 || input.beforeOffset === 14))),
      12,
      walkTo(ATTACK_TILES[3]),
    );
    expect(missOf(shadowLap, 'lap', straight)).toEqual({
      evidence: 'detour',
      tick: APPEARS_ON + 13,
      reason: 'You missed the detour tile two ticks after the third attack.',
    });
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the run under Graardor, judged tick by tick', () => {
  /**
   * The crossing lesson's run under him from its start (tick 25, offset 0), after its opening played as
   * the example plays it, each input of `inputs` on its offset: every sample with its offset, and the
   * start sample.
   */
  function samples(
    inputs: readonly OffsetInput[],
    each: (sample: Sample, offset: number, start: Sample) => void,
  ): void {
    const driver = new TrainingDriver(plainEngineFor(crossingLesson, itemStats));
    driver.applySituation(crossingLesson);
    const opening = lapInputs(0).filter((input) => input.beforeTick <= RUN_STARTS_ON);
    let start = driver.advance()!;
    while (start.tick < RUN_STARTS_ON) {
      for (const input of opening) if (input.beforeTick === start.tick + 1) driver.apply(input.input);
      start = driver.advance()!;
    }
    for (let offset = 1; offset <= 6; offset++) {
      for (const input of inputs) if (input.beforeOffset === offset) driver.apply(input.input as TakeInput);
      each(driver.advance()!, offset, start);
    }
  }
  const check = (): Outcome =>
    routeChecks({ from: 16, to: 21, startsOn: 15 }).find((outcome) => outcome.name === 'run under Graardor')!;

  it("reads each tick's own sample: a Take gone on the second tick is a miss there, seen afresh", () => {
    const crossing = exampleTake(crossingLesson).crossing;
    const said = new Map<number, unknown>();
    samples(added(crossing, 3, walkTo(FIFTH)), (sample, offset, start) => {
      // A fresh check for each sample: nothing it saw before decides this one.
      said.set(offset, check().observe(sample, { start, offset }));
    });
    expect(said.get(2)).toBeNull();
    expect(said.get(3)).toEqual({ passed: false, reason: STOPPED });
  });

  it('passes on the last tick of the run with the Take still in force', () => {
    const crossing = exampleTake(crossingLesson).crossing;
    const outcome = check();
    const said: unknown[] = [];
    samples(crossing, (sample, offset, start) => said.push(outcome.observe(sample, { start, offset })));
    expect(said.slice(1, 4)).toEqual([null, null, { passed: true }]);
  });
});
