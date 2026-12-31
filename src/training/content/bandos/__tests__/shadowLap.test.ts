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
/** The tick of the lap before the fourth attack: the learner on the fourth tile, the run under him to come. */
const BEFORE_RUN = 15;
const NOT_ACTIVE = 'Click the anglerfish itself to run under Graardor.';
const STOPPED = 'You stopped going for the fish too early. Wait until you pass Graardor before clicking again.';

/** `lesson` played as its example, with section `section` played as `inputs` instead. */
function missOf(lesson: typeof shadowLap, section: string, inputs: readonly OffsetInput[]) {
  const played = { ...exampleTake(lesson), [section]: inputs };
  const { verdict } = performTake(engineFor(lesson, itemStats), lesson, played);
  return verdict.passed ? null : { evidence: verdict.evidence, tick: verdict.tick, reason: verdict.reason };
}

describe.skipIf(!WITH_ITEM_STATS)("the Shadow lap's misses say what the fight shows", () => {
  const lap = exampleTake(shadowLap).lap;

  it('no Take in force as the run should start, whatever was clicked instead', () => {
    // Nothing, and a floor click onto the fish: the same fact, and the same words.
    for (const inputs of [changed(lap, 17, null), changed(lap, 17, walkTo(FIFTH))]) {
      expect(missOf(shadowLap, 'lap', inputs)).toEqual({
        evidence: 'run under Graardor',
        tick: 27,
        reason: NOT_ACTIVE,
      });
    }
  });

  it('the Take ending while under him', () => {
    expect(missOf(shadowLap, 'lap', added(lap, 18, walkTo(FIFTH)))).toEqual({
      evidence: 'run under Graardor',
      tick: 28,
      reason: STOPPED,
    });
  });

  it('straight to the fourth tile: he follows them and attacks as the run under him starts', () => {
    const straight = changed(
      lap.filter((input) => !(input.input.kind === 'walk' && (input.beforeOffset === 13 || input.beforeOffset === 14))),
      12,
      walkTo(ATTACK_TILES[3]),
    );
    expect(missOf(shadowLap, 'lap', straight)).toEqual({
      evidence: "Graardor's attack",
      tick: APPEARS_ON + 17,
      reason: 'Graardor attacked you.',
    });
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the run under Graardor, judged tick by tick', () => {
  /**
   * The lap lesson's run under him, after the lap up to it played as the example plays it, each input of
   * `inputs` on its tick of the lap: every sample with its offset from the lap's start, and the start sample.
   */
  function samples(
    inputs: readonly OffsetInput[],
    each: (sample: Sample, offset: number, start: Sample) => void,
  ): void {
    const driver = new TrainingDriver(plainEngineFor(shadowLap, itemStats));
    driver.applySituation(shadowLap);
    const opening = lapInputs(0).filter((input) => input.beforeTick <= APPEARS_ON + BEFORE_RUN);
    let sample = driver.advance()!;
    let start = sample;
    while (sample.tick < APPEARS_ON + BEFORE_RUN) {
      for (const input of opening) if (input.beforeTick === sample.tick + 1) driver.apply(input.input);
      sample = driver.advance()!;
      if (sample.tick === APPEARS_ON) start = sample;
    }
    for (let offset = BEFORE_RUN + 1; offset <= 21; offset++) {
      for (const input of inputs) if (input.beforeOffset === offset) driver.apply(input.input as TakeInput);
      each(driver.advance()!, offset, start);
    }
  }
  const check = (): Outcome =>
    routeChecks({ from: 16, to: 21, startsOn: 0 }).find((outcome) => outcome.name === 'run under Graardor')!;

  it("reads each tick's own sample: a Take gone on the second tick is a miss there, seen afresh", () => {
    const lap = exampleTake(shadowLap).lap;
    const said = new Map<number, unknown>();
    samples(added(lap, 18, walkTo(FIFTH)), (sample, offset, start) => {
      // A fresh check for each sample: nothing it saw before decides this one.
      said.set(offset, check().observe(sample, { start, offset }));
    });
    expect(said.get(17)).toBeNull();
    expect(said.get(18)).toEqual({ passed: false, reason: STOPPED });
  });

  it('passes on the last tick of the run with the Take still in force', () => {
    const lap = exampleTake(shadowLap).lap;
    const outcome = check();
    const said: unknown[] = [];
    samples(lap, (sample, offset, start) => said.push(outcome.observe(sample, { start, offset })));
    expect(said.slice(1, 4)).toEqual([null, null, { passed: true }]);
  });
});
