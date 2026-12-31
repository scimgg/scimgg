import { lateralOffset } from '../../../encounters/greatOlm/constants';
import type {
  Comparability,
  Goal,
  Guidance,
  OffsetInput,
  Outcome,
  Sample,
  Signal,
  Situation,
  WorldContext,
} from '../../model';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import { clawSpecial, headAttacked, type OlmWall, olm, wallOf } from './binding';
import {
  attackThenRun,
  CYCLE_ID,
  decisions,
  FIRST_LAP_TICK,
  LAP,
  LAP_TICKS,
  type LapRun,
  lapAt,
  lapEnds,
  type MeleePlan,
  meleeLapComparability,
  planGuidance,
  quietUntil,
  type RouteInput,
  RUN_PROMPT,
  runLater,
  TO_PINKY,
  TO_THUMB,
  TO_TURN,
  WALL_NAMES,
  WALLS,
} from './meleeCycle';
import { type StandardLabel, specialTile, specialTileName, standardTile } from './standardTiles';

/**
 * Back in step with Olm: what a 4:1 learner whose lap has fallen behind his four actions does about it, by what he
 * does while they are at the hand.
 *
 * His actions and the lap both come round every 16 ticks, so a lap that is an action late stays late. One action
 * late, he attacks twice at the hand. A lap with one swing there instead of two is 12 ticks long, three of his
 * actions, and so an action sooner: it puts them back. Two or three late, his claw special comes at the hand. The
 * special is the step a lap starts on, so his next attack is a new lap's one attack.
 *
 * Players know the short lap as a 3:1. No recording shows either way back. `__tests__/meleeBack.test.ts` plays the
 * rule alone out of every tick of a lap (`docs/encounters/great-olm-policy.md`).
 */

/* ------------------------------------------------------------------------------------------------
 * The worlds.
 * --------------------------------------------------------------------------------------------- */

export type BackCase = 'twice' | 'special';
export interface BackWorld {
  readonly name: string;
  readonly wall: OlmWall;
  readonly case: BackCase;
}
const CASE_NAMES: Readonly<Record<BackCase, string>> = { twice: 'hit twice', special: 'claw special' };
export const BACK_WORLDS: readonly BackWorld[] = WALLS.flatMap((wall) =>
  (['twice', 'special'] as const).map((each) => ({
    name: `${WALL_NAMES[wall]}, ${CASE_NAMES[each]}`,
    wall,
    case: each,
  })),
);
const caseOf = ({ variation }: WorldContext): BackCase => BACK_WORLDS[variation?.index ?? 0].case;

/** Olm's rolls and the player's (`meleeBack.test.ts` says what they are pinned for). */
export const BACK_SEEDS: Readonly<Record<BackCase, { readonly seed: number; readonly combatSeed: number }>> = {
  twice: { seed: 19, combatSeed: 9 },
  special: { seed: 3, combatSeed: 9 },
};
/**
 * The special step each fight falls behind him from, chosen so that the first special he then gets off is Crystal
 * Burst, and how long after it his next attack at the hand comes: on his quiet step, one owed from a turn, or on his
 * second auto.
 */
const FROM: Readonly<Record<BackCase, number>> = {
  twice: FIRST_LAP_TICK + LAP_TICKS,
  special: FIRST_LAP_TICK + 2 * LAP_TICKS,
};
const ATTACK_AFTER: Readonly<Record<BackCase, number>> = { twice: 24, special: 12 };
/** The tick of that attack, the learner's first. */
export const opensOn = (each: BackCase) => FROM[each] + ATTACK_AFTER[each];

/**
 * The fight up to the tick before his attack, the hand left alone: the learner stands still at the hand, two ticks
 * after running in, with nothing of his on its way to them.
 */
export function backSituation(
  { wall, case: each }: Pick<BackWorld, 'wall' | 'case'>,
  { seed, combatSeed } = BACK_SEEDS[each],
): Situation {
  const run = (after: number, to: StandardLabel) => beforeTick(FROM[each] + after, walkTo(standardTile(wall, to)));
  const arrives = run(ATTACK_AFTER[each] - 3, 'Thumb');
  return olm.methodSituation({
    wall,
    style: 'melee',
    seed,
    combatSeed,
    prefix: [
      ...quietUntil(wall, FROM[each]),
      // An action late, they turn him on his special step, and again from the start on his first auto. Two late, they
      // are still at the start through both actions after it.
      ...(each === 'twice' ? [run(12, 'Mage Mid / Turn'), run(16, 'Pinky')] : []),
      arrives,
    ],
    throughTick: opensOn(each) - 1,
  });
}

/* ------------------------------------------------------------------------------------------------
 * The route. Offsets count from his first attack: that lap started `LAP.olmAttack` ticks before it.
 * --------------------------------------------------------------------------------------------- */

const OPENING_LAP = -LAP.olmAttack;
/** The short lap's start, and the ticks its one swing at the hand saves. */
const SHORT_LAP = OPENING_LAP + LAP_TICKS;
const ONE_SWING = LAP.secondThumbAttack - LAP.thumbAttack;
/** His claw special, which the new lap starts on. */
const SPECIAL_ON = LAP_TICKS / 4;
/** The first lap back in step, by the case. */
const STEADY_LAP: Readonly<Record<BackCase, number>> = {
  twice: SHORT_LAP + LAP_TICKS - ONE_SWING,
  special: SPECIAL_ON + LAP_TICKS,
};
/** He rests in it, and the example is over. */
export const endsOn = (each: BackCase) => STEADY_LAP[each] + 2 * LAP.olmAttack;

const CLICK: RouteInput = { offset: LAP.thumbAttack, prompt: 'Click the melee hand once.' };
const TURN: RouteInput = { offset: LAP.toTurn, run: 'Mage Mid / Turn' };
const RETURN: RouteInput = { offset: LAP.turnAttack, say: 'Click the hand to return.' };
const HOME: RouteInput = { offset: LAP.toPinky, run: 'Pinky', say: 'After the swing, run back.' };
const OPENING: RouteInput = { offset: LAP.pinkyAttack };
const IN: RouteInput = { offset: LAP.toThumb, run: 'Thumb' };

/** A click or a run of the lap that starts on offset `start`. */
const inLap = (start: number, step: RouteInput, own: Partial<RouteInput> = {}): RouteInput => ({
  ...step,
  ...own,
  offset: step.offset + start,
});
/** From the start to his attack, then the click that is to show he rests after it. */
const steadyLap = (start: number): RouteInput[] => [
  inLap(start, OPENING),
  inLap(start, IN),
  inLap(start, CLICK, { say: "Just one hit? You're back in." }),
];

const STEP_OFF_ON = SPECIAL_ON + 2;
const STEP_OFF_PROMPT = `Run to the ${specialTileName('stepOff')} tile.`;

export function backExample({ wall, case: each }: BackWorld): OffsetInput[] {
  const says = attackThenRun(STEADY_LAP[each] + LAP.pinkyAttack);
  const first = inLap(OPENING_LAP, CLICK, { say: 'He attacked. Click the hand once.' });
  if (each === 'special') {
    return [
      ...decisions(wall, [first], 0),
      decision(
        STEP_OFF_PROMPT,
        beforeOffset(STEP_OFF_ON, walkTo(specialTile(wall, 'stepOff'))),
        'Claw special! Step off the crystals.',
      ),
      ...decisions(
        wall,
        [
          inLap(SPECIAL_ON, CLICK, {
            prompt: 'Olm attacked. Click the melee hand once.',
            say: 'New cycle. Back to two hits.',
          }),
          inLap(SPECIAL_ON, TURN, { say: 'Second swing. Run now.' }),
          inLap(SPECIAL_ON, RETURN),
          inLap(SPECIAL_ON, HOME),
          ...steadyLap(STEADY_LAP.special),
        ],
        0,
        says,
      ),
    ];
  }
  const afterShort = SHORT_LAP - ONE_SWING;
  return decisions(
    wall,
    [
      first,
      inLap(OPENING_LAP, TURN, { say: 'He hit you twice. Turn him.' }),
      inLap(OPENING_LAP, RETURN),
      inLap(OPENING_LAP, HOME, { say: 'Next cycle, skip a hit.' }),
      inLap(SHORT_LAP, OPENING),
      inLap(SHORT_LAP, IN),
      inLap(SHORT_LAP, CLICK, { say: 'Hit once, then run.' }),
      inLap(afterShort, TURN, { prompt: `Skip the second hit. ${RUN_PROMPT('Mage Mid / Turn')}`, say: null }),
      inLap(afterShort, RETURN),
      inLap(afterShort, HOME),
      ...steadyLap(STEADY_LAP.twice),
    ],
    0,
    { ...attackThenRun(SHORT_LAP + LAP.pinkyAttack), ...says },
  );
}

/* ------------------------------------------------------------------------------------------------
 * The checks: a lap finished on time, then one that he attacks once in and rests. Any way there counts.
 * --------------------------------------------------------------------------------------------- */

export const BACK_CHECKS = { back: 'back in the cycle', lap: 'staying in the cycle' } as const;
/**
 * Room for one more lap than either example takes, for a learner who reads it a lap late, plays the short lap twice
 * after a special, stays at the hand until he rests, or goes back to the start and waits for his special.
 */
export const BACK_WITHIN = 3 * LAP_TICKS;

/**
 * He rests at the hand in a lap in step with him: after the lap's first swing, made on its tick, behind a learner
 * who was past the middle at the end of the lap before.
 */
export const restsInStep: Signal = {
  name: 'Olm resting after one attack',
  matches: (sample) => {
    const wall = wallOf(sample);
    if (wall === null || lapAt(sample) !== 2 * LAP.olmAttack) return false;
    if (headAttacked(sample) || clawSpecial(sample) !== null) return false;
    const { playerHistory, playerNextAttackTick, playerPreviousPosition } = sample.state;
    const turned = playerHistory.get(sample.tick - 2 * LAP.olmAttack - (LAP.nextLap - LAP.onTurn));
    return (
      turned !== undefined &&
      lateralOffset(wall, turned[1]) < 0 &&
      lateralOffset(wall, playerPreviousPosition[1]) >= 0 &&
      playerNextAttackTick === sample.tick + 1
    );
  },
};

const OUT_OF_STEP =
  "You didn't get back into the cycle. If he hits you twice, skip a hit. After a claw special, start again on his next attack.";
const LOST_AGAIN = 'You got back in, but the next cycle went wrong.';

export function backGoal(): Goal {
  const back = new WeakSet<Sample>();
  const expect: Outcome[] = [
    {
      name: BACK_CHECKS.back,
      observe: (sample, { start, offset }) => {
        if (lapEnds.matches(sample) || restsInStep.matches(sample)) {
          back.add(start);
          return { passed: true };
        }
        return offset < BACK_WITHIN ? null : { passed: false, reason: OUT_OF_STEP };
      },
    },
    {
      name: BACK_CHECKS.lap,
      practicedIn: CYCLE_ID,
      observe: (sample, { start, offset }) => {
        if (restsInStep.matches(sample)) return { passed: true };
        if (offset < BACK_WITHIN) return null;
        // Never back in step, there was no lap to lose: only that is missed.
        return back.has(start) ? { passed: false, reason: LOST_AGAIN } : { passed: true };
      },
    },
  ];
  return { expect, avoid: [], checkpoints: [], within: BACK_WITHIN, timeout: OUT_OF_STEP };
}

export const untilInStep = {
  signal: restsInStep,
  // The section waits one tick for its start.
  within: BACK_WITHIN + 1,
  onTimeout: { passed: true },
  ending: "Olm only hit you once. You're back in the cycle.",
} as const;

/* ------------------------------------------------------------------------------------------------
 * Guided and the ghost.
 * --------------------------------------------------------------------------------------------- */

const checked = (run: LapRun, by: number, own: Partial<Pick<LapRun, 'instruction'>> = {}): LapRun => ({
  ...runLater(run, by),
  checks: Object.values(BACK_CHECKS),
  ...own,
});
const HOME_RUN = TO_PINKY(LAP.toPinky, LAP.nextLap);
const IN_RUN = TO_THUMB(0) as Extract<LapRun, { kind: 'stand' }>;

const PLANS: Readonly<Record<BackCase, MeleePlan>> = {
  twice: {
    runs: [
      checked(TO_TURN, OPENING_LAP),
      checked(HOME_RUN, OPENING_LAP),
      // One swing at the hand, so the run past the middle comes that much sooner.
      checked(
        { ...IN_RUN, next: { offset: IN_RUN.next.offset - ONE_SWING, acts: IN_RUN.next.acts - ONE_SWING } },
        SHORT_LAP,
      ),
      checked(TO_TURN, SHORT_LAP - ONE_SWING, { instruction: 'Skip the second hit. Run past the middle.' }),
      checked(HOME_RUN, SHORT_LAP - ONE_SWING),
      checked(IN_RUN, STEADY_LAP.twice),
    ],
    shift: 0,
    walksBack: [OPENING_LAP + LAP.turnAttack, SHORT_LAP - ONE_SWING + LAP.turnAttack],
  },
  special: {
    runs: [
      {
        ...checked({ ...IN_RUN, mark: 'stepOff' }, SPECIAL_ON, {
          instruction: 'Step off the crystals, toward the middle.',
        }),
        offset: STEP_OFF_ON,
      },
      checked(TO_TURN, SPECIAL_ON),
      checked(HOME_RUN, SPECIAL_ON),
      checked(IN_RUN, STEADY_LAP.special),
    ],
    shift: 0,
    walksBack: [SPECIAL_ON + LAP.turnAttack],
  },
};
export const BACK_GUIDANCE: Guidance = planGuidance((beat) => PLANS[caseOf(beat)]);

/** Where `offset` is in the example's own lap, which his facing follows. */
export function exampleLapAt(each: BackCase, offset: number): number {
  if (offset >= STEADY_LAP[each]) return offset - STEADY_LAP[each];
  if (each === 'special') return offset < SPECIAL_ON ? offset - OPENING_LAP : offset - SPECIAL_ON;
  if (offset < SHORT_LAP) return offset - OPENING_LAP;
  const at = offset - SHORT_LAP;
  return at < LAP.turnAttack - ONE_SWING ? at : at + ONE_SWING;
}
export const BACK_COMPARABILITY: Comparability = meleeLapComparability((offset, world) =>
  exampleLapAt(BACK_WORLDS[world].case, offset),
);
