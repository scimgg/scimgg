// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import type { TakeInput, TickInput } from '../../../model';
import { TrainingSession } from '../../../session';
import type { TrainingSessionView } from '../../../sessionView';
import { walkTo } from '../../../tech';
import { GRAARDOR } from '../binding';
import doorAltar from '../door-altar.tech';
import { APPEARS_ON, LAP, LAP_TICKS, lapsThrough, MISSILES_PROMPT, STOPS } from '../doorAltar';
import shadow from '../shadow.tech';

/**
 * The door-altar method practiced open-ended in a Drill: lap after lap from Graardor's appearance
 * until he dies. A lap with a miss is counted as one and practice goes on; the lap he dies in is
 * neither passed nor counted, and nothing asks for a shot at him after.
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const ENDING = 'Graardor is dead. The sergeants are still fighting.';

/** A Drill of the method with the learner clicking `script`, ticked until Graardor dies. */
async function practice(script: readonly TickInput[]) {
  const host = new FakeHost(engineFor(doorAltar, itemStats));
  for (const { beforeTick, input } of script) {
    host.learnerScript.set(beforeTick, [...(host.learnerScript.get(beforeTick) ?? []), input]);
  }
  const session = new TrainingSession<FakeFrame>(doorAltar, host, 'solo');
  const views: TrainingSessionView[] = [];
  session.subscribe(() => views.push(session.getSnapshot()));
  const view = () => session.getSnapshot();
  let died: number | null = null;
  host.subscribe((event) => {
    if (event.type !== 'tick') return;
    if (event.sample.events.some((each) => each.type === 'actor_died' && each.actorId === GRAARDOR)) {
      died ??= event.sample.tick;
    }
  });
  await host.settle();
  session.start();
  host.tickUntil(() => died !== null, 400);
  host.tickUntil(() => view().phase === 'verdict', 40);
  return { view, views, died: died as number | null };
}

/** The lap played round and round, as the lesson's example plays it, the preparation included. */
const LAPS = lapsThrough(APPEARS_ON + 6 * LAP_TICKS);

describe.skipIf(!WITH_ITEM_STATS)('the door-altar method, practiced until Graardor dies', () => {
  it('counts each whole lap, leaves the lap he dies in uncounted, and asks for nothing after', async () => {
    const { view, views, died } = await practice(LAPS);
    // He dies in the fourth lap (`doorAltarLap.test.ts`).
    expect(died).not.toBeNull();
    const lapOfDeath = Math.floor((died! - APPEARS_ON) / LAP_TICKS) + 1;
    expect(lapOfDeath).toBe(4);
    expect(view().ending).toBe(ENDING);
    // The preparation and three laps: four units, every one clean.
    expect(view().recent.map((unit) => unit.passed)).toEqual([true, true, true, true]);
    // Not one prompt to shoot him once he is dead.
    const after = views.filter((shown) => (shown.tick ?? 0) > died!);
    expect(after.filter((shown) => shown.prompt?.text === 'Attack Graardor.')).toEqual([]);
  });

  it('goes on after a missed lap, judging each lap after it from his appearance rhythm', async () => {
    // In lap two only, the floor click after the first A tile goes to a D tile instead of the second A.
    const misclick = APPEARS_ON + LAP_TICKS + LAP[1].moveOffset;
    const script = LAPS.map(
      (input): TickInput =>
        input.beforeTick === misclick ? { beforeTick: misclick, input: walkTo(STOPS[4].tile) as TakeInput } : input,
    );
    const { view, views, died } = await practice(script);
    const slips = views.flatMap((shown) => (shown.slip === null ? [] : [shown.slip]));
    expect(slips[0]).toMatchObject({
      sectionId: 'lap',
      cycle: 2,
      name: "Graardor's attack",
      tick: misclick + 3,
      reason: 'Graardor attacked you.',
    });
    // Out of step with him, the same clicks do not bring the clean lap back (the encounter's case A):
    // every later lap is still opened on his rhythm and judged, until he dies.
    const laps = Math.floor((died! - APPEARS_ON) / LAP_TICKS);
    // The preparation, each whole lap, and the lap he dies in, which had already missed: a miss is kept.
    expect(view().recent).toHaveLength(1 + laps + 1);
    expect(view().recent.at(-1)?.passed).toBe(false);
    expect(
      view()
        .recent.slice(0, 3)
        .map((unit) => unit.passed),
    ).toEqual([true, true, false]);
    expect(new Set(slips.map((slip) => slip.cycle))).toEqual(
      new Set(Array.from({ length: laps }, (_, lap) => lap + 2)),
    );
    expect(view().ending).toBe(ENDING);
  });
});

it.skipIf(!WITH_ITEM_STATS).each([doorAltar, shadow])(
  'tells a learner who starts $id in Guided what the prayer does not block',
  async (lesson) => {
    const host = new FakeHost(engineFor(lesson, itemStats));
    const session = new TrainingSession<FakeFrame>(lesson, host, 'guided');
    await host.settle();
    session.start();
    host.tickUntil(() => session.getSnapshot().phase === 'holding');
    expect(session.getSnapshot().guided?.hold).toMatchObject({
      prompt: MISSILES_PROMPT,
      tip: 'Protect from Missiles blocks Grimspike. The other two sergeants can still hurt you.',
    });
    session.exit();
  },
);
