// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { examplePlayed } from '../../../__tests__/answersProof';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import type { Tech } from '../../../model';
import { loadTechProgress } from '../../../progress';
import { TrainingSession } from '../../../session';
import { variationsOf } from '../../../tech';
import westLap from '../shadow-west-lap.tech';
import { LONGRANGE_ON, MAGE_HAND_DOWN, shadowSituation, wholeLap } from '../shadowCycle';

let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (itemStatsAvailable()) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

/**
 * A Drill of the West lap, played as the example is but for the clicks on `without`, to its end. The learner's
 * own fight is `seed`'s, as other clicks make it another; the example keeps its pinned one.
 */
async function drill(seed: number, without: readonly number[] = []) {
  const [world] = variationsOf(westLap);
  const host = new FakeHost(engineFor(world, itemStats));
  const theirs: Tech = { ...world, situation: shadowSituation(wholeLap('west'), { seed }) };
  vi.spyOn(host, 'prepare').mockImplementation(() => FakeHost.prototype.prepare.call(host, theirs));
  for (const { beforeTick: tick, input } of examplePlayed(world)) {
    if (without.includes(tick - LONGRANGE_ON)) continue;
    host.learnerScript.set(tick, [...(host.learnerScript.get(tick) ?? []), input]);
  }
  const session = new TrainingSession<FakeFrame>(westLap, host, 'solo');
  await host.settle();
  session.start();
  host.tickUntil(() => session.getSnapshot().phase === 'verdict', 100);
  return session.getSnapshot();
}

describe.skipIf(!itemStatsAvailable())('a Drill of the Shadow lap whose hand dies early', () => {
  // Four ticks before the last cast.
  it.each([92, 313])('on seed %i counts nothing, and says why the fight starts again', async (seed) => {
    const view = await drill(seed);
    expect(view).toMatchObject({ ending: MAGE_HAND_DOWN, lastVerdict: null, missed: null, slip: null, recent: [] });
    expect(view.receipts).toMatchObject([{ outcome: 'interrupted', unit: null }]);
    expect(loadTechProgress(westLap.id, westLap.goalVersion)).toBeNull();
  });

  it('keeps a miss made before it', async () => {
    // Without the run after PULL, Olm attacks.
    const view = await drill(92, [26]);
    expect(view).toMatchObject({ lastVerdict: { passed: false }, recent: [{ passed: false }] });
  });
});
