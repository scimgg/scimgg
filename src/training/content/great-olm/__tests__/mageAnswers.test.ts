// @vitest-environment node

import { afterAll, describe, expect, it } from 'vitest';
import type { OlmHeadDirection } from '../../../../encounters/greatOlm/constants';
import {
  type Answer,
  drillAgainst,
  exampleByTick,
  FULL,
  follow,
  guidedAnswers,
  instead,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  placeAfter,
  placesOf,
  play,
  type Stuck,
  sampleOn,
  scripted,
  setUpProofEngine,
  textOf,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, TickInput } from '../../../model';
import { beforeTick, variationName, variationsOf } from '../../../tech';
import { attackPart, playerAttack } from '../binding';
import mageCycle from '../mage-cycle.tech';
import mageDrag from '../mage-drag.tech';
import mageRecover from '../mage-recover.tech';
import mageRepeat from '../mage-repeat.tech';
import mageSplash from '../mage-splash.tech';
import { FIRST_CAST_ON, TAKEOVER_ON } from '../mageRecover';
import { GROUND_CLICKS, headOn } from './olmProof';

/**
 * Every click a learner could make on each run of the 3:0 lessons, on both walls and both ways the first
 * cast can go, against the real fight (`answersProof.ts`): every floor tile, however far past the marked
 * one, and the mage hand itself. The engine alone says what worked (`REQUIRED`, read off its own
 * samples); then
 * - Guided takes a click if and only if Olm then turns as the step needs, and says it costs the next
 *   cast if and only if that cast then leaves late;
 * - a Drill passes if and only if every cast left on its tick, every turn came and Olm never attacked;
 * - from everywhere a taken click leaves the learner, what Guided then asks carries them through.
 *
 * `TRAINING_ANSWERS=full` also walks to every tile, clicks late, tries every click of each run again from
 * everywhere the run before it can leave the learner (over a hundred thousand fights), and prints the counts.
 */
setUpProofEngine();
const ATTACK = attackPart('mage');
const RUN_CLICKS: readonly TakeInput[] = [...GROUND_CLICKS, ATTACK];
const counts = {
  guided: 0,
  drill: 0,
  drillPassed: 0,
  taken: 0,
  costs: 0,
  refused: 0,
  idle: 0,
  places: 0,
  stuck: 0,
  ways: 0,
};
afterAll(() => {
  if (FULL) process.stdout.write(`mage ${JSON.stringify(counts)}\n`);
});

/** What one way through a lesson needs of the fight, by tick; written out here, not read from the routes. */
interface Required {
  /** The spells that leave at the mage hand. */
  readonly casts: readonly number[];
  /** Where Olm faces after he acts. */
  readonly faces: Readonly<Record<number, readonly OlmHeadDirection[]>>;
  /** The run made on `click`, read by Olm as he acts on `acts`. `cast`: a spell should leave with the turn. */
  readonly runs: readonly { readonly click: number; readonly acts: number; readonly cast: boolean }[];
  readonly from: number;
  readonly through: number;
  /** When a missed lap is given up, where that is after `through`: a Drill fails only then, on the tick of its miss. */
  readonly settled?: number;
}

const DRAG: Required = {
  casts: [8, 12],
  faces: { 8: ['RIGHT'], 12: ['LEFT'] },
  runs: [{ click: 9, acts: 12, cast: true }],
  from: 8,
  through: 12,
};
const REQUIRED: Readonly<Record<'drag' | 'cycle' | 'splash' | 'laps' | 'splashedLaps', Required>> = {
  drag: DRAG,
  cycle: {
    casts: [8, 12, 16, 20],
    faces: { ...DRAG.faces, 16: ['MIDDLE'], 20: ['RIGHT'] },
    runs: [...DRAG.runs, { click: 13, acts: 16, cast: true }, { click: 17, acts: 20, cast: true }],
    from: 8,
    through: 20,
  },
  splash: {
    casts: [8, 12, 20, 24],
    faces: { 8: ['RIGHT'], 12: ['MIDDLE'], 16: ['LEFT'], 20: ['MIDDLE'], 24: ['RIGHT'] },
    runs: [
      ...DRAG.runs,
      { click: 13, acts: 16, cast: false },
      { click: 16, acts: 20, cast: true },
      { click: 21, acts: 24, cast: true },
    ],
    from: 8,
    through: 24,
  },
  // The three laps of the example, with the runs of the first two and the one into the third: every click of a lap, from wherever one left them.
  laps: {
    casts: [8, 12, 16, 20, 24, 28, 32, 36, 40],
    faces: {
      ...DRAG.faces,
      ...{ 16: ['MIDDLE'], 20: ['RIGHT'], 24: ['LEFT'], 28: ['MIDDLE'], 32: ['RIGHT'], 36: ['LEFT'], 40: ['MIDDLE'] },
    },
    runs: [
      ...DRAG.runs,
      { click: 13, acts: 16, cast: true },
      { click: 17, acts: 20, cast: true },
      { click: 21, acts: 24, cast: true },
      { click: 25, acts: 28, cast: true },
      { click: 29, acts: 32, cast: true },
    ],
    from: 8,
    through: 40,
    settled: 110,
  },
  splashedLaps: {
    casts: [8, 12, 20, 24, 28, 32, 36, 40, 44],
    faces: {
      ...{ 8: ['RIGHT'], 12: ['MIDDLE'], 16: ['LEFT'], 20: ['MIDDLE'] },
      ...{ 24: ['RIGHT'], 28: ['LEFT'], 32: ['MIDDLE'], 36: ['RIGHT'], 40: ['LEFT'], 44: ['MIDDLE'] },
    },
    runs: [
      ...DRAG.runs,
      { click: 13, acts: 16, cast: false },
      { click: 16, acts: 20, cast: true },
      { click: 21, acts: 24, cast: true },
      { click: 25, acts: 28, cast: true },
      { click: 29, acts: 32, cast: true },
      { click: 33, acts: 36, cast: true },
    ],
    from: 8,
    through: 44,
    settled: 114,
  },
};

interface World extends ProofWorld {
  readonly required: Required;
}

/** The opening lessons start on 7, and each repeated lap as the one before ends. */
const startsOf = (required: Required) => ({
  opening: [7],
  cycle: [7],
  splash: [7],
  lap: required === REQUIRED.laps ? [16, 28] : [20, 32],
});

const WORLDS: readonly World[] = (
  [
    [mageDrag, () => 'drag' as const],
    [mageCycle, () => 'cycle' as const],
    [mageSplash, () => 'splash' as const],
    [mageRepeat, (name: string) => (name.endsWith('misses') ? ('splashedLaps' as const) : ('laps' as const))],
  ] as const
).flatMap(([lesson, wayOf]) =>
  variationsOf(lesson).map((world) => {
    const required = REQUIRED[wayOf(variationName(world) ?? '')];
    return {
      name: `${lesson.id}, ${variationName(world)}`,
      world,
      required,
      example: exampleByTick(world, startsOf(required)),
    };
  }),
);

/** The lap started again, from its first cast. Its Drill lets a missed lap be tried again, so only Guided is compared. */
const RESTARTED: Required = {
  casts: [20, 24, 28],
  faces: { 20: ['RIGHT'], 24: ['LEFT'], 28: ['MIDDLE'] },
  runs: [
    { click: 21, acts: 24, cast: true },
    { click: 25, acts: 28, cast: true },
  ],
  from: TAKEOVER_ON + FIRST_CAST_ON,
  through: 28,
};
const RESTARTS: readonly World[] = variationsOf(mageRecover).map((world) => ({
  name: `${mageRecover.id}, ${variationName(world)}`,
  world,
  required: RESTARTED,
  example: exampleByTick(world, { back: [TAKEOVER_ON] }),
}));

/** The fight's first failure of what `required` asks, by the engine's samples; null when it did it all. */
const failsOn =
  (required: Required) =>
  (samples: readonly Sample[]): number | null => {
    for (const sample of samples) {
      const { tick } = sample;
      if (tick < required.from || tick > required.through) continue;
      const { attacked, faces } = headOn(sample);
      if (attacked) return tick;
      if (required.casts.includes(tick) && !playerAttack(sample, 'mage', 'magic')) return tick;
      if (required.faces[tick]?.includes(faces) === false) return tick;
    }
    return null;
  };

type Run = Required['runs'][number];

/** What the fight did with the run on `run` as Olm acted: the turn the step needs, and the spell with it. */
function outcomeOf({ required }: World, run: Run, samples: readonly Sample[]): Answer {
  const sample = sampleOn(samples, run.acts);
  const { attacked, faces } = headOn(sample);
  if (attacked || !required.faces[run.acts].includes(faces)) return 'refused';
  return run.cast && !playerAttack(sample, 'mage', 'magic') ? 'costs' : 'taken';
}

/** Guided's answer to every click on `run` after `inputs`, against the fight each click then has. */
function compareGuided(
  world: World,
  inputs: readonly TickInput[],
  run: Run,
  where: string,
  mismatches: string[],
): { readonly click: TakeInput; readonly place: string; readonly costs: boolean }[] {
  const cast = run.cast ? [beforeTick(run.acts, ATTACK)] : [];
  const earlier = inputs.filter((each) => each.beforeTick < run.acts);
  const { answers, held } = guidedAnswers(world, earlier, run.click, RUN_CLICKS);
  // Asked for nothing exactly where making no click does it all.
  const alone = outcomeOf(world, run, play(world, run.acts, scripted([...earlier, ...cast])).samples);
  if (!held) counts.idle += 1;
  if (held !== (alone !== 'taken')) mismatches.push(`${where}, no click ${alone}: Guided holds ${held}`);
  const taken: { click: TakeInput; place: string; costs: boolean }[] = [];
  for (const [click, answer] of answers) {
    const { samples } = play(world, run.acts, scripted([...earlier, beforeTick(run.click, click), ...cast]));
    const right = outcomeOf(world, run, samples);
    counts.guided += 1;
    counts[right] += 1;
    if (answer !== right) mismatches.push(`${where}, ${textOf(click)}: Guided ${answer}, the fight ${right}`);
    if (right !== 'refused') taken.push({ click, place: placeAfter(samples), costs: right === 'costs' });
  }
  return taken;
}

/** The clicks that make Olm turn after all on a run Guided said nothing answers. */
function stuckAnswers(world: World, { tick, inputs }: Stuck): string[] {
  const run = world.required.runs.find((each) => each.click === tick);
  if (run === undefined) return [`a run Guided asks on ${tick}`];
  return RUN_CLICKS.filter(
    (click) =>
      click.ctrl !== true &&
      outcomeOf(world, run, play(world, run.acts, scripted([...inputs, beforeTick(tick, click)])).samples) !==
        'refused',
  ).map(textOf);
}

describe.skipIf(!WITH_ITEM_STATS)('every click on every run of the 3:0 lessons, against the fight', () => {
  for (const world of [...WORLDS, ...RESTARTS]) {
    const { required, example, name } = world;

    it(
      `${name}: Guided takes what works and refuses only what fails, then carries on from there`,
      () => {
        const mismatches: string[] = [];
        for (const [index, run] of required.runs.entries()) {
          const before = example.filter((each) => each.beforeTick < run.click);
          const taken = compareGuided(world, before, run, `run on ${run.click}`, mismatches);
          expect(taken.length).toBeGreaterThan(20);
          for (const { click, costs } of placesOf(taken)) {
            counts.places += 1;
            const inputs = [...before, beforeTick(run.click, click)];
            const { samples, passed, said, stuck } = follow(world, inputs, run.click, required.through);
            const failed = failsOn(required)(samples);
            const what = `after ${textOf(click)} on ${run.click}`;
            if (costs) {
              // Said as the click was taken: that cast is late, and nothing before it goes wrong.
              if (failed !== run.acts) mismatches.push(`${what}: failed on ${failed}, not the cast on ${run.acts}`);
            } else if (stuck !== null) {
              // The cast itself can pull a learner across the floor too far for the run after it. Guided
              // says so there rather than ask, and the fight must agree that no click made it.
              counts.stuck += 1;
              const works = stuckAnswers(world, stuck);
              if (works.length > 0) mismatches.push(`${what}: nothing asked on ${stuck.tick}, but ${works[0]} works`);
            } else if (failed !== null || passed !== true || said.length > 0) {
              mismatches.push(`${what}: failed on ${failed} ${said.join('; ')}`);
            }
            const next = required.runs[index + 1];
            if (!FULL || next === undefined || costs || stuck?.tick === next.click) continue;
            const cast = run.cast ? [beforeTick(run.acts, ATTACK)] : [];
            compareGuided(world, [...inputs, ...cast], next, `${what}, run on ${next.click}`, mismatches);
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );

    if (required === RESTARTED) continue;
    it(
      `${name}: a Drill passes what works and fails only what does not`,
      () => {
        const mismatches: string[] = [];
        const drill = (inputs: readonly TickInput[], what: string) => {
          const { passed, mismatch } = drillAgainst(
            world,
            required.settled ?? required.through,
            inputs,
            failsOn(required),
          );
          counts.drill += 1;
          if (passed) counts.drillPassed += 1;
          if (mismatch !== null) mismatches.push(`${what}: ${mismatch}`);
        };
        // A lesson of several laps takes long to give one up, and asks for the same runs again in each.
        const clicks = required.settled === undefined || FULL ? RUN_CLICKS : RUN_CLICKS.filter((_, at) => at % 4 === 0);
        for (const run of required.runs) {
          drill(instead(example, run.click, []), `no run on ${run.click}`);
          // On time, and every tick later that Olm could still read it.
          for (let click = run.click; click < (FULL ? run.acts : run.click + 1); click++) {
            for (const input of clicks) {
              drill(instead(example, run.click, [beforeTick(click, input)]), `${textOf(input)} on ${click}`);
            }
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }

  // The routes rest on it: Guided and the goals take the world's way after the second cast as the fight's own.
  it(
    'only the first cast decides which way Olm turns on 12, whatever the learner clicks before it',
    () => {
      const mismatches: string[] = [];
      for (const world of WORLDS) {
        const from = Math.max(9, world.world.situation.throughTick + 1);
        for (let click = from; click <= (FULL ? 12 : from); click++) {
          for (const input of GROUND_CLICKS) {
            const inputs = [...world.example.filter((each) => each.beforeTick < click), beforeTick(click, input)];
            const { attacked, faces } = headOn(sampleOn(play(world, 12, scripted(inputs)).samples, 12));
            counts.ways += 1;
            if (attacked ? faces !== 'RIGHT' : !world.required.faces[12].includes(faces)) {
              mismatches.push(`${world.name}, ${textOf(input)} on ${click}: ${attacked ? 'attacked, ' : ''}${faces}`);
            }
          }
        }
      }
      expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
    },
    PROOF_TIMEOUT_MS,
  );
});
