import { isCoreEvent } from '../../../core/events/types';
import { OLM_CYCLE_STEP, type OlmCycleStep } from '../../../encounters/greatOlm/constants';
import type {
  BeatContext,
  Comparability,
  CycleContext,
  Goal,
  GroundClickAim,
  Guidance,
  Hazard,
  MissReason,
  OffsetInput,
  Opportunity,
  Outcome,
  Sample,
  Situation,
  TakeInput,
  TickCount,
  WorldContext,
} from '../../model';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import {
  attackingNow,
  attackPart,
  clawSpecialHazard,
  HEAD_ATTACK_CHECK,
  headAttackHazard,
  headFacing,
  headTurnAim,
  headTurned,
  OFF_ROUTE_HOLD,
  OLM_ACTS_EVERY,
  OLM_PART_IDS,
  OLM_PART_NAMES,
  type OlmHand,
  type OlmWall,
  olm,
  olmCount,
  olmState,
  partClickable,
  playerAttack,
  tickOfOffset,
  turnInstruction,
  wallOf,
} from './binding';
import { CLAWS_RISE_ON, castUndragged, facingOn, MAGE_SEEDS, NO_DRAG, SECOND_CAST_ON } from './mageCycle';
import { cleanFacing, FIRST_LAP_TICK, LAP, meleeSituation } from './meleeCycle';
import { runTo, standardPlaces, standardTile } from './standardTiles';

/**
 * Attacking on the tick Olm acts, alone: a run out of his sight, then one click on the hand. He reads
 * where the learner stood a tick earlier and turns; the click drags them back to the hand on that same
 * tick (facts spec, 4-Tick Cycle & Head Turning). It lands a tick after it is made, so it is made on 3 of
 * his count of 4. The two clicks of the solo methods where a tick early gets them seen: the 3:0's cast
 * from the start, and the 4:1's swing from the Turn Olm tile.
 *
 * Offsets count from the action before the turn: the cycle's start is a 4, and the turn is the next 4.
 * `__tests__/turnTiming.test.ts` plays the click on every tick around it, on both hands and both walls.
 */

/** The turn the click is timed on, one count after the cycle's start. */
export const TURN_ON = OLM_ACTS_EVERY;
/** The click's own count. */
export const CLICK_ON = OLM_ACTS_EVERY - 1;

export const OLM_COUNT: TickCount = {
  length: OLM_ACTS_EVERY,
  starts: olmCount,
  beat: { clickOn: CLICK_ON, acts: 'Olm acts' },
};

interface HandTiming {
  /** The run out of his sight: the offset it lands on, and the tile the example runs to. */
  readonly run: { readonly offset: number; readonly prompt: string };
  readonly tile: 'Pinky' | 'Mage Mid / Turn';
  readonly from: 'MIDDLE' | 'RIGHT';
  readonly to: 'RIGHT' | 'MIDDLE';
  /** Ticks after the turn the attack leaves: the staff's on it, the lance's once back beside the hand. */
  readonly leavesAfter: number;
  readonly style: 'magic' | 'melee';
  /** Where the action before the turn leaves Olm's cycle: the cycle's start. */
  readonly countedFrom: OlmCycleStep;
}

const sentence = (words: string) => `${words[0].toUpperCase()}${words.slice(1)}.`;

export const HAND_TIMING: Readonly<Record<OlmHand, HandTiming>> = {
  mage: {
    run: { offset: 1, prompt: sentence(runTo('mage', 'Pinky')) },
    tile: 'Pinky',
    from: 'MIDDLE',
    to: 'RIGHT',
    leavesAfter: 0,
    style: 'magic',
    countedFrom: OLM_CYCLE_STEP.SPECIAL,
  },
  melee: {
    // A tick later: the lap's second swing comes on 1.
    run: { offset: 2, prompt: sentence(runTo('melee', 'Mage Mid / Turn')) },
    tile: 'Mage Mid / Turn',
    from: 'RIGHT',
    to: 'MIDDLE',
    leavesAfter: 1,
    style: 'melee',
    countedFrom: OLM_CYCLE_STEP.AUTO_2,
  },
};

/** The last tick a cycle is judged to: the later hand's attack. */
export const TIMING_TICKS = TURN_ON + 1;

/* ------------------------------------------------------------------------------------------------
 * The worlds.
 * --------------------------------------------------------------------------------------------- */

export interface TimingWorld {
  readonly name: string;
  readonly wall: OlmWall;
  readonly hand: OlmHand;
}

/** Each wall with each hand, the mage hand first: the first a solo player attacks. */
export const TIMING_WORLDS: readonly TimingWorld[] = [
  { name: 'East wall, mage hand', wall: 'east', hand: 'mage' },
  { name: 'East wall, melee hand', wall: 'east', hand: 'melee' },
  { name: 'West wall, mage hand', wall: 'west', hand: 'mage' },
  { name: 'West wall, melee hand', wall: 'west', hand: 'melee' },
];

export function timingWorldOf(context: WorldContext): TimingWorld {
  return TIMING_WORLDS.find((world) => world.name === context.variation?.name) ?? TIMING_WORLDS[0];
}

/**
 * The 3:0 up to the first tile out of his sight after the second cast: the learner waits there, a count of 1, for a
 * whole count before they run. From nearer the start, a run a tick late would do as well.
 */
const MAGE_THROUGH = SECOND_CAST_ON + 1;
/** The 4:1 up to the first swing after Olm's attack, a count of 1 too. */
const MELEE_THROUGH = FIRST_LAP_TICK + LAP.thumbAttack;

/** The tick of the turn in each hand's world, as `turnTiming.test.ts` pins it. */
export const TURN_TICK: Readonly<Record<OlmHand, number>> = {
  mage: SECOND_CAST_ON + 2 * OLM_ACTS_EVERY,
  melee: FIRST_LAP_TICK + LAP.turnAttack,
};

export function timingSituation({ wall, hand }: TimingWorld): Situation {
  if (hand === 'melee') return meleeSituation(wall, { throughTick: MELEE_THROUGH, fov: true });
  return olm.methodSituation({
    wall,
    style: 'mage',
    seed: MAGE_SEEDS.hits,
    throughTick: MAGE_THROUGH,
    fov: true,
    prefix: [
      beforeTick(CLAWS_RISE_ON + 1, attackPart('mage')),
      beforeTick(CLAWS_RISE_ON + 2, walkTo(standardTile(wall, 'Mage Mid / Turn'))),
      beforeTick(SECOND_CAST_ON, attackPart('mage')),
      beforeTick(MAGE_THROUGH, walkTo(standardTile(wall, 'Mage Back'))),
    ],
  });
}

export function timingPlaces({ wall, hand }: TimingWorld) {
  return hand === 'mage' ? standardPlaces('mage', ['Pinky'], wall) : standardPlaces('melee', ['Mage Mid / Turn'], wall);
}

/** The click's own prompt, here and where a lap is started again on the same count. */
export const CLICK_PROMPT: Readonly<Record<OlmHand, string>> = {
  mage: 'Click the mage hand now, on 3.',
  melee: 'Click the melee hand now, on 3.',
};

export function timingExample({ wall, hand }: TimingWorld): OffsetInput[] {
  const { run, tile } = HAND_TIMING[hand];
  return [
    decision(run.prompt, beforeOffset(run.offset, walkTo(standardTile(wall, tile))), 'Run.'),
    decision(CLICK_PROMPT[hand], beforeOffset(TURN_ON, attackPart(hand)), 'Click now.'),
  ];
}

/* ------------------------------------------------------------------------------------------------
 * The checks.
 * --------------------------------------------------------------------------------------------- */

/** Which hand the learner's fight is set up for: the one still up decides it (the 4:1 starts with the mage hand down). */
const handOf = (sample: Sample): OlmHand => (partClickable(sample, 'mage') ? 'mage' : 'melee');

/** Olm's action a whole count before the turn, by the step of his cycle it leaves: the learner sees that 4 first. */
export const actionBefore: Opportunity = {
  name: "Olm's next action",
  within: OLM_ACTS_EVERY,
  matches: (sample) =>
    olmCount(sample) === OLM_ACTS_EVERY && olmState(sample)?.cycleStep === HAND_TIMING[handOf(sample)].countedFrom,
};

export const EARLY = 'You clicked too early. Olm could still see you. Click on 3.';
export const LATE = 'You clicked too late. Click on 3.';
export const LATE_RUN = 'Olm could still see you. Run sooner.';
export const EARLY_RUN = 'You ran too early, so Olm had already turned. Wait for 4, then run.';
const TOO_FAR = 'Your click was on time, but you were too far from the hand.';

export const TURN_CHECK = "Olm's turn";
export const ATTACK_CHECK = 'attack timing';

/** What a cycle has shown of the learner's run and click, by the cycle's own start sample. */
interface Seen {
  /** They ran: they have been on the move with no attack under way. */
  ran: boolean;
  /** Their click on the hand was in force on the sample before he acted. */
  early: boolean;
  /** Their click was in force as he acted. */
  onTime: boolean;
}

/** The goal's memory of each cycle, filled by its first check on every sample: see {@link timingGoal}. */
function watcher() {
  const cycles = new WeakMap<Sample, Seen>();
  return (sample: Sample, cycle: CycleContext): Seen => {
    let seen = cycles.get(cycle.start);
    if (seen === undefined) {
      seen = { ran: false, early: false, onTime: false };
      cycles.set(cycle.start, seen);
    }
    const attacking = attackingNow(sample, handOf(sample));
    if (cycle.offset > 0 && cycle.offset < TURN_ON && !attacking && ranOn(sample)) seen.ran = true;
    if (cycle.offset === CLICK_ON) seen.early = seen.ran && attacking;
    if (cycle.offset === TURN_ON) seen.onTime = attacking;
    return seen;
  };
}

const ranOn = (sample: Sample) =>
  sample.walkTarget !== null ||
  sample.events.some((event) => isCoreEvent(event, 'movement') && event.actorId === 'player');

/**
 * The timing's goal: Olm turns on his next action, neither attacking nor using a special, and the
 * attack leaves on time, which from out of his sight only a click for that very tick does. Any tile and
 * any run that does both passes.
 */
export function timingGoal(): Goal {
  const watch = watcher();
  /** Why he could see them: he had turned to them before the count, or their click or run was not in time. */
  const seenReason = (sample: Sample, cycle: CycleContext) => {
    if (headFacing(cycle.start) !== HAND_TIMING[handOf(sample)].from) return EARLY_RUN;
    return watch(sample, cycle).early ? EARLY : LATE_RUN;
  };
  /** Each of Olm's answers to a learner he can see, in this lesson's words. */
  const explained = (hazard: Hazard): Hazard => ({
    ...hazard,
    observe: (sample, cycle): string | MissReason | null => {
      watch(sample, cycle);
      return hazard.observe(sample, cycle) === null ? null : seenReason(sample, cycle);
    },
  });
  const turn: Outcome = {
    name: TURN_CHECK,
    observe: (sample, cycle) => {
      if (cycle.offset !== TURN_ON) return null;
      return headTurned(sample) === null ? { passed: false, reason: seenReason(sample, cycle) } : { passed: true };
    },
  };
  const attack: Outcome = {
    name: ATTACK_CHECK,
    observe: (sample, cycle) => {
      const hand = handOf(sample);
      const { leavesAfter, style } = HAND_TIMING[hand];
      if (cycle.offset < TURN_ON) return null;
      const seen = watch(sample, cycle);
      if (cycle.offset === TURN_ON) {
        if (headTurned(sample) === null) return { passed: false, reason: seenReason(sample, cycle) };
        if (!seen.onTime) return { passed: false, reason: LATE };
      }
      if (cycle.offset !== TURN_ON + leavesAfter) return null;
      if (!playerAttack(sample, hand, style)) return { passed: false, reason: TOO_FAR };
      // On Longrange the staff reaches the hand from there, and nothing moves the learner.
      return castUndragged(sample) ? { passed: false, reason: NO_DRAG } : { passed: true };
    },
  };
  return {
    expect: [turn, attack],
    avoid: [explained(headAttackHazard()), explained(clawSpecialHazard)],
    checkpoints: [],
    within: TIMING_TICKS,
    timeout: 'The turn did not come.',
  };
}

/* ------------------------------------------------------------------------------------------------
 * Guidance and comparability.
 * --------------------------------------------------------------------------------------------- */

const isClickOn = (input: TakeInput, hand: OlmHand) =>
  input.kind === 'action' && input.action.type === 'attackTarget' && input.action.targetId === OLM_PART_IDS[hand];

/** Guided's say: the run judged by what it has Olm do on his next action, any tile; the click asked for on 3. */
export const TIMING_GUIDANCE: Guidance = {
  targetName: (input) =>
    (['mage', 'melee'] as const).flatMap((hand) => (isClickOn(input, hand) ? [OLM_PART_NAMES[hand]] : []))[0],
  applies: ({ resolved, sample, variation }) => {
    const { hand } = timingWorldOf({ variation });
    if (!isClickOn(resolved, hand)) return undefined;
    if (!partClickable(sample, hand)) {
      return { kind: 'not-applicable', reason: `You can't attack ${OLM_PART_NAMES[hand]} now.` };
    }
    if (attackingNow(sample, hand)) {
      return { kind: 'satisfied', reason: `You're already attacking ${OLM_PART_NAMES[hand]}.` };
    }
    return undefined;
  },
  groundClickAim: (beat: BeatContext): ReturnType<NonNullable<Guidance['groundClickAim']>> => {
    const { hand } = timingWorldOf(beat);
    const { run, tile, from, to, leavesAfter } = HAND_TIMING[hand];
    const wall = wallOf(beat.sample);
    if (beat.offset !== run.offset || wall === null) return undefined;
    if (headFacing(beat.sample) !== from) return { kind: 'not-applicable', reason: OFF_ROUTE_HOLD };
    const acts = tickOfOffset(beat, TURN_ON);
    const aim: GroundClickAim | { readonly kind: 'not-applicable'; readonly reason: string } = headTurnAim(
      beat.sample,
      {
        acts: [acts],
        to: [to],
        instruction: turnInstruction(from, to),
        checks: [TURN_CHECK, HEAD_ATTACK_CHECK],
        marks: [standardTile(wall, tile)],
        hand,
        next: { clickOn: acts, leavesOn: acts + leavesAfter },
      },
    );
    return aim;
  },
};

/** Where the example has Olm's head on `tick`, on either hand's fight. */
const exampleFacing = (hand: OlmHand, tick: number) => (hand === 'mage' ? facingOn('across', tick) : cleanFacing(tick));

export const TIMING_COMPARABILITY: Comparability = {
  diverged: () => null,
  matchAt: (context) => {
    const { hand } = timingWorldOf(context);
    return headFacing(context.sample) === exampleFacing(hand, context.sample.tick)
      ? { kind: 'aligned' }
      : { kind: 'reference', reason: 'Olm is facing a different direction than in the example.' };
  },
};

export const TIMING_EVIDENCE: readonly string[] = [
  'docs/encounters/great-olm-facts-spec.md#4-tick-cycle--head-turning',
  'docs/encounters/great-olm-policy.md',
  'docs/research/sanguinesti-staff.md',
  'src/encounters/greatOlm/__tests__/soloMethods.test.ts',
  'src/encounters/greatOlm/__tests__/cycleAndTurning.test.ts',
  'src/data/tilePackPresets.ts',
  'src/training/content/great-olm/__tests__/turnTiming.test.ts',
];
