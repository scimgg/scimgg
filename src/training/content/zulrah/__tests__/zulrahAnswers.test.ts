// @vitest-environment node

import { afterAll, describe, expect, it } from 'vitest';
import { zulrahIslandTiles } from '../../../../encounters/zulrah/constants';
import {
  type Answer,
  exampleByTick,
  FULL,
  follow,
  guidedAnswers,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  play,
  sampleOn,
  scripted,
  setUpProofEngine,
  textOf,
  WITH_ITEM_STATS,
  withCtrl,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, TickInput, Tile } from '../../../model';
import { beforeTick, walkTo } from '../../../tech';
import { NE_TIP, WEST_SIDE } from '../binding';
import startAndTail from '../start-and-tail.tech';
import stepsTogether from '../steps-together.tech';
import venomClouds from '../venom-clouds.tech';

/**
 * Every click a learner could make on Zulrah's two runs, walked and run to every tile of the island,
 * against the real fight (`answersProof.ts`):
 * - the opening's: Guided takes a click if and only if no cloud then hits the learner before red
 *   Zulrah's first stare, and says it costs them if and only if the two tail slams cannot both be dodged
 *   from where it leaves them;
 * - the crossing's: Guided takes a click if and only if the Drill passes the run it makes;
 * - from everywhere a taken click leaves the learner, what Guided then asks carries them through, the
 *   attack on Zulrah included, which it asks in time even of a learner who is still moving.
 *
 * `TRAINING_ANSWERS=full` also makes the crossing from each other tile the stares can leave a learner on.
 */
setUpProofEngine();
const TILES: readonly Tile[] = [...zulrahIslandTiles()].map((key): Tile => {
  const [x, y] = key.split(',').map(Number);
  return [x, y];
});
const CLICKS: readonly TakeInput[] = TILES.flatMap((tile) => [walkTo(tile), withCtrl(walkTo(tile))]);
const counts = { opening: 0, crossing: 0, taken: 0, costs: 0, refused: 0, followed: 0, moving: 0 };
afterAll(() => {
  if (FULL) process.stdout.write(`zulrah ${JSON.stringify(counts)}\n`);
});

/** Rotation 2, by tick: the opening from 1, the stares from 31 and 38, blue from 49, green in the west from 67. */
const STARTS = { opening: [1], 'first-stare': [31], 'second-stare': [38], prayer: [49], crossing: [67] };
const worldOf = (world: typeof startAndTail): ProofWorld => ({
  name: world.id,
  world,
  example: exampleByTick(world, STARTS),
});
const LESSON_1 = worldOf(startAndTail);
const LESSON_3 = worldOf(stepsTogether);
const DRILL = worldOf(venomClouds);
/** What passes the crossing in both lessons is read on this tick. */
const CROSSED_ON = 81;

const hitBy = (sample: Sample, source: string) =>
  sample.state.damageHistory.some(
    (hit) => hit.tick === sample.tick && hit.targetId === 'player' && hit.source === source,
  );
const hitBetween = (samples: readonly Sample[], source: string, from: number, through: number) =>
  samples.some((sample) => sample.tick >= from && sample.tick <= through && hitBy(sample, source));
const CLOUD = 'Zulrah venom cloud';
const TAIL = 'Zulrah tail';
const tileOn = (samples: readonly Sample[], tick: number): Tile => {
  const [x, y] = sampleOn(samples, tick).state.playerPosition;
  return [x, y];
};

/** Both of red Zulrah's slams can be dodged, by one click on each stare, by a learner the opening leaves on `tile`. */
const dodgeable = new Map<string, boolean>();
function canDodgeFrom(tile: Tile, inputs: readonly TickInput[]): boolean {
  let known = dodgeable.get(`${tile}`);
  if (known === undefined) {
    const clean = (samples: readonly Sample[], from: number, through: number) =>
      !hitBetween(samples, CLOUD, from, through) && !hitBetween(samples, TAIL, from, through);
    known = CLICKS.some((first) => {
      const dodge = [...inputs, beforeTick(32, first)];
      // Both stares, the slower of each: the first slam by 37, the second by 45.
      if (!clean(play(LESSON_1, 37, scripted(dodge)).samples, 32, 37)) return false;
      return [39, 40].some((tick) =>
        CLICKS.some((second) =>
          clean(play(LESSON_1, 45, scripted([...dodge, beforeTick(tick, second)])).samples, 32, 45),
        ),
      );
    });
    dodgeable.set(`${tile}`, known);
  }
  return known;
}

describe.skipIf(!WITH_ITEM_STATS)("every click on Zulrah's runs, against the fight", () => {
  for (const world of [LESSON_1, LESSON_3]) {
    it(
      `${world.name}: the opening takes every run the clouds miss, and says where the learner has to move on`,
      () => {
        const mismatches: string[] = [];
        const { answers } = guidedAnswers(world, [], 2, CLICKS);
        const taken = new Map<string, { readonly click: TakeInput; readonly costs: boolean }>();
        for (const [click, answer] of answers) {
          const { samples } = play(world, 31, scripted([beforeTick(2, click)]));
          const lands = tileOn(samples, 30);
          const right: Answer = hitBetween(samples, CLOUD, 1, 31)
            ? 'refused'
            : canDodgeFrom(lands, [beforeTick(2, click)])
              ? 'taken'
              : 'costs';
          counts.opening += 1;
          counts[right] += 1;
          if (answer !== right) mismatches.push(`${textOf(click)}: Guided ${answer}, the fight ${right}`);
          if (right !== 'refused') taken.set(textOf(click), { click, costs: right === 'costs' });
        }
        // The five tiles the clouds leave, some walked to as well.
        expect(taken.size).toBeGreaterThan(5);
        for (const [text, { click }] of taken) {
          counts.followed += 1;
          const end = world === LESSON_1 ? 45 : CROSSED_ON;
          const { passed, failed, said } = follow(world, [beforeTick(2, click)], 2, end);
          if (passed === true && said.length === 0) continue;
          // Not carried through: then Guided said why, and no click on any later tick gets them out.
          const out = Array.from({ length: 28 }, (_, tick) => tick + 3).some((tick) => {
            const { samples } = play(world, 31, scripted([beforeTick(2, click), beforeTick(tick, walkTo(NE_TIP))]));
            const arrived = tileOn(play(world, 31, scripted([beforeTick(2, click)])).samples, tick - 1);
            const standing =
              `${arrived}` === `${tileOn(samples, tick - 1)}` && `${arrived}` === `${(click as { to: Tile }).to}`;
            return standing && !hitBetween(samples, CLOUD, 1, 31) && `${tileOn(samples, 30)}` === `${NE_TIP}`;
          });
          if (out || said.length === 0)
            mismatches.push(`after ${text}: failed on ${failed}, said ${said.join('; ')}, out ${out}`);
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }

  /** The crossing as each lesson reaches it, and in full from the other tiles the stares can leave the learner on. */
  const FROM: readonly (readonly [string, ProofWorld, readonly TickInput[]])[] = [
    ['the drill, from the tip', DRILL, []],
    ['the fight, from the tip', LESSON_3, LESSON_3.example.filter((each) => each.beforeTick < 68)],
    ...(FULL
      ? (
          [
            [32, 69],
            [34, 69],
          ] as const
        ).map(
          (tile) =>
            [
              `the fight, from [${tile}]`,
              LESSON_3,
              [...LESSON_3.example.filter((each) => each.beforeTick < 68), beforeTick(63, walkTo(tile))],
            ] as const,
        )
      : []),
  ];
  for (const [name, world, before] of FROM) {
    it(
      `${name}: the crossing takes exactly the runs the Drill passes, and the attack after it comes in time`,
      () => {
        const mismatches: string[] = [];
        const { answers } = guidedAnswers(world, before, 68, CLICKS);
        for (const [click, answer] of answers) {
          const inputs = [...before, beforeTick(68, click)];
          const { samples, passed } = play(world, CROSSED_ON, scripted(inputs));
          const crossed = !hitBetween(samples, CLOUD, 68, CROSSED_ON) && tileOn(samples, CROSSED_ON)[0] <= WEST_SIDE[0];
          counts.crossing += 1;
          counts[crossed ? 'taken' : 'refused'] += 1;
          if (answer !== (crossed ? 'taken' : 'refused')) {
            mismatches.push(`${textOf(click)}: Guided ${answer}, the fight ${crossed}`);
          }
          // The drill asks for the run alone: its verdict is the crossing's.
          if (world === DRILL && passed !== crossed) mismatches.push(`${textOf(click)}: the Drill ${passed}`);
          if (!crossed) continue;
          counts.followed += 1;
          const then = follow(world, inputs, 68, CROSSED_ON);
          if (then.passed !== true || then.said.length > 0) {
            mismatches.push(`after ${textOf(click)}: failed on ${then.failed} ${then.said.join('; ')}`);
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }

  it(
    'the attack after the crossing is asked in time of a learner still moving, wherever they go next',
    () => {
      const mismatches: string[] = [];
      const passes = (inputs: readonly TickInput[]) => play(LESSON_3, CROSSED_ON, scripted(inputs)).passed === true;
      const crossed = LESSON_3.example.filter((each) => each.beforeTick <= 68);
      for (const click of CLICKS) {
        // Across since 75, they click somewhere else on the tick before Guided's first ask.
        const inputs = [...crossed, beforeTick(76, click)];
        const possible = [77, 78, 79, 80, 81].some((tick) =>
          passes([
            ...inputs,
            beforeTick(tick, { kind: 'action', action: { type: 'attackTarget', targetId: 'zulrah' } }),
          ]),
        );
        const { passed } = follow(LESSON_3, inputs, 76, CROSSED_ON);
        counts.moving += 1;
        if (passed !== possible) mismatches.push(`${textOf(click)}: Guided ${passed}, possible ${possible}`);
      }
      expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
    },
    PROOF_TIMEOUT_MS,
  );
});
