// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, runAttempt, sampleOf, scriptedPerformer } from '../../../driver';
import type { Sample, Tech } from '../../../model';
import { retainSample } from '../../../sample';
import { TrainingSession } from '../../../session';
import type { StudyMarkView } from '../../../sessionView';
import { techVariation } from '../../../tech';
import { headAttacked, headTurned, playerAttack } from '../binding';
import mageCycle from '../mage-cycle.tech';
import meleeCycle from '../melee-cycle.tech';
import meleeSpecial from '../melee-special.tech';
import meleeTurn from '../melee-turn.tech';
import { LAP, LAP_TICKS, SPECIAL_SPAN, TURN_SPAN, WALLS } from '../meleeCycle';

/**
 * The cycle study of the Olm methods on the engine the app plays, with the game's item stats, on both
 * walls: Watch's whole demonstration is replayed before it is shown, and every mark it can seek to
 * lands on the committed action it names. The 4:1 cycle's Watch plays on to the next cycle's first
 * swing, which its judged lap never reaches.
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

/** A test host that keeps, by tick, the committed sample of every display frame taken. */
class SamplingHost extends FakeHost {
  readonly samples = new Map<number, Sample>();
  override captureFrame(): FakeFrame {
    this.samples.set(
      this.engine.currentTick,
      retainSample(sampleOf(this.engine, this.engine.getLastTickEvents(), null)),
    );
    return super.captureFrame();
  }
}

async function watchOpened(lesson: Tech, variation: number) {
  const host = new SamplingHost(engineFor(lesson, itemStats));
  const session = new TrainingSession<FakeFrame>(lesson, host, 'watch', { watch: 'open', variation });
  await host.settle();
  const view = () => session.getSnapshot();
  const marks = view().watch?.study?.marks ?? [];
  const openingTick = view().tick!;
  /** The committed sample a mark's frame shows, by seeking to it as the transport would. */
  const sampleAt = (mark: StudyMarkView): Sample => {
    expect(mark.frame, mark.label).not.toBeNull();
    session.seek(mark.frame!);
    const tick = view().tick!;
    const sample = host.samples.get(tick);
    if (sample === undefined) throw new Error(`no sample for tick ${tick}`);
    return sample;
  };
  return { host, session, view, marks, sampleAt, openingTick };
}

describe.skipIf(!WITH_ITEM_STATS)('the Olm cycle studies on the engine, with the game item stats', () => {
  for (const [index, wall] of WALLS.entries()) {
    describe(`${wall} wall`, () => {
      it(
        '3:0: one mark for the cast and the turn on each of 1, 5 and 9, and the repeat’s on 13',
        async () => {
          const { view, marks, sampleAt } = await watchOpened(mageCycle, index);
          expect(view().watch).toMatchObject({ state: 'opening', variation: index });
          expect(view().transport).toMatchObject({ position: 0, captured: view().transport!.length });
          expect(marks.map((mark) => [mark.offset, mark.opponent, mark.repeat])).toEqual([
            [1, false, false],
            [5, false, false],
            [9, false, false],
            [13, false, true],
          ]);
          for (const mark of marks) {
            const sample = sampleAt(mark);
            // The cast's mark speaks for Olm's turn too: both are committed on its frame, and no attack is.
            expect(playerAttack(sample, 'mage', 'magic'), mark.label).toBe(true);
            expect(headTurned(sample), mark.label).not.toBeNull();
            expect(headAttacked(sample), mark.label).toBe(false);
          }
          // Offsets count from one cycle start: the frames are as far apart as the marks.
          const first = marks[0].frame!;
          expect(marks.map((mark) => mark.frame! - first)).toEqual([0, 4, 8, 12]);
          // The next cycle's cast is the demonstration's last frame.
          expect(marks[3].frame).toBe(view().transport!.length - 1);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        '4:1: swings on 1, 5, 9 and 13, Olm’s one attack on 4, and Watch plays on to the next swing on 17',
        async () => {
          const { view, marks, sampleAt } = await watchOpened(meleeCycle, index);
          expect(marks.map((mark) => mark.offset)).toEqual([
            LAP.pinkyAttack,
            LAP.olmAttack,
            LAP.thumbAttack,
            LAP.secondThumbAttack,
            LAP.dragAttack,
            LAP_TICKS + LAP.pinkyAttack,
          ]);
          for (const mark of marks) {
            const sample = sampleAt(mark);
            if (mark.opponent) expect(headAttacked(sample), mark.label).toBe(true);
            else expect(playerAttack(sample, 'melee', 'melee'), mark.label).toBe(true);
          }
          const first = marks[0].frame!;
          expect(marks.map((mark) => mark.frame! - first)).toEqual([0, 3, 4, 8, 12, 16]);
          expect(marks.at(-1)!.frame).toBe(view().transport!.length - 1);
          expect(marks.every((mark) => !mark.emphasis)).toBe(true);
          expect(marks.map((mark) => mark.repeat)).toEqual([false, false, false, false, false, true]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        '4:1, first half: the clip from Olm’s attack to the swing on the way back, about its two swings at the hand',
        async () => {
          const { view, marks, sampleAt, openingTick } = await watchOpened(meleeTurn, index);
          const [swing1, olmAttack, swing2, swing3, swing4, next1] = marks;
          // On the opening, before the clip's cycle starts, the current mark is swing 1, already done.
          expect(view().watch?.study?.current).toBe(0);
          expect(swing1).toMatchObject({ offset: LAP.pinkyAttack, frame: null, emphasis: false });
          // The clip's cycle starts on Olm's attack at Thumb, the sample after the seek.
          expect(olmAttack.frame).toBe(1);
          expect(headAttacked(sampleAt(olmAttack))).toBe(true);
          for (const swing of [swing2, swing3, swing4]) {
            expect(playerAttack(sampleAt(swing), 'melee', 'melee'), swing.label).toBe(true);
            expect(swing.frame! - olmAttack.frame!).toBe(swing.offset - TURN_SPAN.from);
          }
          expect(marks.map((mark) => mark.emphasis)).toEqual([false, false, true, true, false, false]);
          expect(swing4.frame).toBe(view().transport!.length - 1);
          expect(view().watch?.study?.current).toBe(4);
          // The next lap is the other half's.
          expect(next1.frame).toBeNull();
          expect(openingTick).toBe(meleeTurn.situation.throughTick);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        '4:1, second half: leads into the lap and ends on its first swing at the hand, about the swing from the start',
        async () => {
          const { view, marks, sampleAt, openingTick } = await watchOpened(meleeSpecial, index);
          const [start, olmAttack, atHand, ...context] = marks;
          expect(openingTick).toBe(meleeSpecial.situation.throughTick);
          // Nothing of the lap has come yet on the opening.
          expect(view().watch?.study?.current).toBeNull();
          for (const swing of [start, atHand]) {
            expect(playerAttack(sampleAt(swing), 'melee', 'melee'), swing.label).toBe(true);
          }
          expect(headAttacked(sampleAt(olmAttack))).toBe(true);
          // The clip's cycle starts on the sample after the seek, the end of the lap before.
          for (const mark of [start, olmAttack, atHand]) {
            expect(mark.frame! - 1, mark.label).toBe(LAP_TICKS + mark.offset - SPECIAL_SPAN.from);
          }
          expect(atHand.frame).toBe(view().transport!.length - 1);
          expect(context.map((mark) => mark.frame)).toEqual([null, null, null]);
          expect(marks.filter((mark) => mark.emphasis)).toEqual([expect.objectContaining({ label: start.label })]);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );

      it(
        '4:1: the next swing is Watch’s alone: the judged lap still ends on 16 and its example is untouched',
        async () => {
          const world = techVariation(meleeCycle, index);
          const attempt = runAttempt(
            engineFor(meleeCycle, itemStats),
            world,
            scriptedPerformer(exampleTake(world), world),
          );
          expect(attempt.verdict.passed).toBe(true);
          expect(world.sections[0].goal.within).toBe(LAP_TICKS);
          expect(Math.max(...world.sections[0].example.map((input) => input.beforeOffset))).toBeLessThan(LAP_TICKS);
          const { host, session, view } = await watchOpened(meleeCycle, index);
          // The demonstration is one frame past the attempt's end: the next swing.
          expect(view().watch?.study?.marks.at(-1)?.frame).toBe(attempt.endTick + 1 - view().tick!);
          // Played live, it goes through every frame replayed and feeds the next swing's click.
          session.watch();
          host.tickUntil(() => view().watch?.state === 'ended');
          expect(view()).toMatchObject({ phase: 'paused', error: null, tick: attempt.endTick + 1 });
          expect(host.fedLog.at(-1)?.beforeTick).toBe(attempt.endTick + 1);
          expect(view().receipts).toEqual([]);
          expect(view().stats.attempts).toBe(0);
        },
        REAL_CACHE_TEST_TIMEOUT_MS,
      );
    });
  }
});
