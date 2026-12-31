// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  drillAgainst,
  examplePlayed,
  FULL,
  follow,
  guidedAnswers,
  instead,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  placeAfter,
  play,
  scripted,
  setUpProofEngine,
  textOf,
  WITH_ITEM_STATS,
  withCtrl,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, Tech, TickInput } from '../../../model';
import { beforeTick } from '../../../tech';
import { attackPart, clawSpecial, headAttacked, type OlmWall, olmState, playerAttack } from '../binding';
import { LONGRANGE_ON } from '../shadowCycle';
import { GROUND_CLICKS } from './olmProof';
import { SHADOW_LESSONS, spanOf } from './shadowLessons';

/**
 * Every click a learner could make on each run of the 5-tick mage hand's lessons, against the real fight
 * (`answersProof.ts`): every floor tile and the mage hand itself. The engine alone says what worked: a cast
 * left on every fifth tick, and Olm never attacked but for the 8:1's one attack. Then, in each step,
 * - Guided takes a click if what follows can still be finished, and following what Guided asks from
 *   everywhere a taken click leaves the learner finishes it;
 * - a Drill passes if and only if the casts did.
 *
 * An attack answers for a run too, wherever the lap can still be finished from it, and the attack asked for
 * may be clicked with Ctrl held where the shorter drag is still enough: both in every lesson, the laps too.
 *
 * The runs are the example's until the click that is tried. What follows it is played from a third of the
 * places the clicks lead to, and a refused click that has not failed yet is tried with a thirtieth of the
 * clicks after it. `TRAINING_ANSWERS=full` plays all of both, and the whole laps too. Neither tries every
 * click from every place that earlier clicks away from the example can lead to.
 */
setUpProofEngine();
const ATTACK = attackPart('mage');
const RUN_CLICKS: readonly TakeInput[] = [...GROUND_CLICKS, ATTACK, withCtrl(ATTACK)];

/** The casts a click with Ctrl held still makes, by offset: not those whose whole drag the lap needs. */
const CTRL_CASTS: Readonly<Record<string, readonly number[]>> = {
  'olm-shadow-west-start': [0, 5, 10, 20],
  'olm-shadow-west-lap': [0, 5, 10, 20, 25, 30, 35, 45, 55, 60],
  'olm-shadow-west-pull': [25, 30, 35],
  'olm-shadow-west-three-one': [35, 45, 55],
  'olm-shadow-east-start': [0, 5, 10, 15, 20, 25],
  'olm-shadow-east-lap': [0, 5, 10, 15, 20, 25, 35, 40],
  'olm-shadow-east-one': [25, 35],
};

/** Every thirtieth of `clicks`, others for each `turn`; all with `TRAINING_ANSWERS=full`. */
const some = (clicks: readonly TakeInput[], turn: number) => clicks.filter((_, at) => FULL || at % 30 === turn % 30);

interface World extends ProofWorld {
  readonly wall: OlmWall;
  /** The ticks of its runs, in order. */
  readonly runs: readonly number[];
  readonly casts: readonly number[];
  readonly end: number;
}

const worlds = new Map<string, World>();
function worldOf(lesson: Tech): World {
  let made = worlds.get(lesson.id);
  if (made === undefined) {
    const example = examplePlayed(lesson);
    const ticks = (test: (input: TakeInput) => boolean) =>
      example.filter(({ input }) => test(input)).map((each) => each.beforeTick);
    const { wall, until } = spanOf(lesson);
    made = {
      name: lesson.id,
      wall,
      world: lesson,
      example,
      runs: ticks((input) => input.kind === 'walk'),
      casts: ticks((input) => input.kind === 'action' && input.action.type === 'attackTarget'),
      end: LONGRANGE_ON + until,
    };
    worlds.set(lesson.id, made);
  }
  return made;
}
const LESSONS = SHADOW_LESSONS.filter((lesson) => FULL || !lesson.id.endsWith('-lap')).map(
  (lesson) => [lesson.id, lesson] as const,
);

/** The fight's first failure through what `samples` show, by its own events; null while the lap is whole. */
const failsOn =
  ({ wall, casts }: World) =>
  (samples: readonly Sample[]): number | null => {
    for (const sample of samples) {
      const offset = sample.tick - LONGRANGE_ON;
      if (headAttacked(sample) && !(wall === 'east' && offset === 17)) return sample.tick;
      if (clawSpecial(sample) !== null) return sample.tick;
      if (casts.includes(sample.tick) && !playerAttack(sample, 'mage', 'magic')) return sample.tick;
    }
    return null;
  };

/** Everything but the runs: the casts and the switches, on their ticks. */
const notRuns = ({ example }: World) => example.filter(({ input }) => input.kind !== 'walk');
/**
 * {@link notRuns} from `on`, after `click` for the run there. An attack is left to go on to the next cast, as
 * Guided leaves it: clicked again there, one made with Ctrl held would run again.
 */
const restAfter = (world: World, on: number, click: TakeInput) => {
  const rest = notRuns(world).filter((each) => each.beforeTick >= on);
  const cast = click.kind === 'walk' ? undefined : world.casts.find((each) => each > on);
  return rest.filter((each) => each.beforeTick !== cast);
};
/** What Olm and the learner are on the last sample, for what can still happen. */
const placeOf = (samples: readonly Sample[]) => {
  const olm = olmState(samples[samples.length - 1]);
  return `${placeAfter(samples)}|${olm?.headDirection}|${olm?.cycleStep}|${olm?.shiftedAuto}`;
};

describe.skipIf(!WITH_ITEM_STATS)('every click on every run of the 5-tick mage hand, against the fight', () => {
  it.each(LESSONS)(
    '%s: Guided takes what works and refuses only what fails, then carries on from there',
    (_id, lesson) => {
      const world = worldOf(lesson);
      const mismatches: string[] = [];
      for (const [index, on] of world.runs.entries()) {
        const before = world.example.filter((each) => each.beforeTick < on);
        const { answers, held } = guidedAnswers(world, before, on, RUN_CLICKS);
        const next = world.runs[index + 1] ?? world.end + 1;
        if (!held) {
          // Asked of nobody: then making no click has to finish the lap from there.
          const { samples } = play(world, world.end, scripted(world.example.filter((each) => each.beforeTick !== on)));
          if (failsOn(world)(samples) !== null) mismatches.push(`run on ${on}: not asked`);
          continue;
        }
        const places = new Map<string, { click: TakeInput; taken: boolean }>();
        for (const [click, answer] of answers) {
          const { samples } = play(
            world,
            next - 1,
            scripted([...before, ...restAfter(world, on, click), beforeTick(on, click)]),
          );
          const failed = failsOn(world)(samples);
          const what = `run on ${on}, ${textOf(click)}`;
          if (answer !== 'refused' && failed !== null) mismatches.push(`${what}: taken, but failed on ${failed}`);
          if (failed !== null) continue;
          const place = placeOf(samples);
          const known = places.get(place);
          if (known === undefined) places.set(place, { click, taken: answer !== 'refused' });
          else if (known.taken !== (answer !== 'refused')) mismatches.push(`${what}: not as ${textOf(known.click)}`);
        }
        expect([...places.values()].filter((each) => each.taken).length, `run on ${on}`).toBeGreaterThan(0);
        for (const [at, { click, taken }] of [...places.values()].entries()) {
          if (!FULL && at % 3 !== index % 3) continue;
          const what = `after ${textOf(click)} on ${on}`;
          const inputs = [...before, beforeTick(on, click)];
          if (taken) {
            const { samples, passed, said } = follow(world, inputs, on, world.end);
            const failed = failsOn(world)(samples);
            if (failed !== null || passed !== true || said.length > 0) {
              mismatches.push(`${what}: failed on ${failed} ${said.join('; ')}`);
            }
            continue;
          }
          // Refused though nothing has gone wrong yet: then no next run finishes the lap either.
          const after = world.runs[index + 1];
          if (after === undefined) {
            mismatches.push(`${what}: refused, but the lap was finished`);
            continue;
          }
          for (const again of RUN_CLICKS.filter((_, each) => FULL || each % 30 === at % 30)) {
            const tried = [
              ...inputs,
              ...restAfter(world, on, click),
              beforeTick(after, again),
              ...world.example.filter((each) => each.input.kind === 'walk' && each.beforeTick > after),
            ];
            if (failsOn(world)(play(world, world.end, scripted(tried)).samples) === null) {
              mismatches.push(`${what}: refused, but then ${textOf(again)} on ${after} finishes the lap`);
            }
          }
        }
      }
      expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
    },
    PROOF_TIMEOUT_MS,
  );

  it.each(SHADOW_LESSONS.map((lesson) => [lesson.id, lesson] as const))(
    '%s: Guided takes the mage hand clicked for a run whenever the lap can still be finished',
    (_id, lesson) => {
      const world = worldOf(lesson);
      const mismatches: string[] = [];
      const taken: string[] = [];
      for (const [index, on] of world.runs.entries()) {
        const earlier = world.runs[index - 1];
        // On the example's way, and from the places the clicks on the run before leave a learner on the lap.
        const starts = new Map<string, readonly TickInput[]>();
        for (const click of [null, ...(earlier === undefined ? [] : some(RUN_CLICKS, index))]) {
          const inputs = world.example
            .filter((each) => each.beforeTick < on)
            .map((each) => (click !== null && each.beforeTick === earlier ? beforeTick(earlier, click) : each));
          const { samples } = play(world, on - 1, scripted(inputs));
          if (failsOn(world)(samples) === null && !starts.has(placeOf(samples))) starts.set(placeOf(samples), inputs);
        }
        for (const [at, before] of [...starts.values()].entries()) {
          const { answers, held } = guidedAnswers(world, before, on, [ATTACK, withCtrl(ATTACK)]);
          if (!held) continue;
          const next = world.runs[index + 1];
          for (const [click, answer] of answers) {
            const what = `${textOf(click)} on ${on}, from place ${at}`;
            const inputs = [...before, beforeTick(on, click)];
            if (answer !== 'refused') {
              if (at === 0) taken.push(`${on - LONGRANGE_ON}${click.ctrl === true ? ' with Ctrl' : ''}`);
              const { samples, passed } = follow(world, inputs, on, world.end);
              const failed = failsOn(world)(samples);
              // Past finishing whole already, the clicks that keep it whole longest are taken.
              const anyway = failed === null ? null : failsOn(world)(follow(world, before, on - 1, world.end).samples);
              if (failed !== null && (anyway === null || anyway > failed))
                mismatches.push(`${what}: taken, but failed on ${failed}`);
              if (failed === null && passed !== true) mismatches.push(`${what}: not passed`);
              continue;
            }
            const rest = restAfter(world, on, click);
            const until = next === undefined ? world.end : next - 1;
            if (failsOn(world)(play(world, until, scripted([...inputs, ...rest])).samples) !== null) continue;
            const later = world.example.filter(
              (each) => next !== undefined && each.beforeTick > next && each.input.kind === 'walk',
            );
            for (const again of next === undefined ? [null] : some(RUN_CLICKS, at)) {
              const tried = [...inputs, ...rest, ...later, ...(again === null ? [] : [beforeTick(next, again)])];
              if (failsOn(world)(play(world, world.end, scripted(tried)).samples) === null) {
                mismatches.push(`${what}: refused, but the lap can be finished`);
                break;
              }
            }
          }
        }
      }
      expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      // None on the example's own way: wherever an attack would do for a run, so does staying put, and none is asked for.
      expect(taken).toEqual([]);
    },
    PROOF_TIMEOUT_MS,
  );

  it.each(SHADOW_LESSONS.map((lesson) => [lesson.id, lesson] as const))(
    '%s: no run stands in for a cast, and Ctrl on one is taken where the drag is still enough',
    (_id, lesson) => {
      const world = worldOf(lesson);
      const mismatches: string[] = [];
      const taken: number[] = [];
      for (const on of world.casts) {
        const before = world.example.filter((each) => each.beforeTick < on);
        const ctrl = withCtrl(ATTACK);
        const { answers } = guidedAnswers(world, before, on, [...GROUND_CLICKS, ctrl]);
        for (const click of some(GROUND_CLICKS, on)) {
          const { samples } = play(world, on, scripted([...before, beforeTick(on, click)]));
          if (failsOn(world)(samples) === null) mismatches.push(`${textOf(click)} on ${on} works`);
          if (answers.get(click) !== 'refused') mismatches.push(`${textOf(click)} on ${on} is not refused`);
        }
        const inputs = [...before, beforeTick(on, ctrl)];
        if (answers.get(ctrl) !== 'refused') {
          taken.push(on - LONGRANGE_ON);
          const failed = failsOn(world)(follow(world, inputs, on, world.end).samples);
          if (failed !== null) mismatches.push(`Ctrl on ${on}: taken, but failed on ${failed}`);
          continue;
        }
        const next = world.runs.find((run) => run > on);
        for (const again of next === undefined ? [null] : RUN_CLICKS) {
          const rest = world.example
            .filter((each) => each.beforeTick > on)
            .map((each) => (again !== null && each.beforeTick === next ? beforeTick(next, again) : each));
          if (failsOn(world)(play(world, world.end, scripted([...inputs, ...rest])).samples) === null) {
            mismatches.push(`Ctrl on ${on}: refused, but the lap can be finished`);
            break;
          }
        }
      }
      expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      expect(taken).toEqual(CTRL_CASTS[lesson.id]);
    },
    PROOF_TIMEOUT_MS,
  );

  it.each(LESSONS)(
    '%s: a Drill passes what works and fails only what does not',
    (_id, lesson) => {
      const world = worldOf(lesson);
      const mismatches: string[] = [];
      let passes = 0;
      for (const on of world.runs) {
        for (const click of [null, ...RUN_CLICKS]) {
          const inputs = instead(world.example, on, click === null ? [] : [beforeTick(on, click)]);
          const { passed, mismatch } = drillAgainst(world, world.end, inputs, failsOn(world));
          if (passed) passes += 1;
          if (mismatch !== null) mismatches.push(`${click === null ? 'no run' : textOf(click)} on ${on}: ${mismatch}`);
        }
      }
      // More than the marked tiles pass.
      expect(passes).toBeGreaterThan(world.runs.length);
      expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
    },
    PROOF_TIMEOUT_MS,
  );
});
