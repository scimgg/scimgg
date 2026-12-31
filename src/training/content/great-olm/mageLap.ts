import { lateralOffset, type OlmHeadDirection } from '../../../encounters/greatOlm/constants';
import type {
  Comparability,
  CycleContext,
  Goal,
  OffsetInput,
  Opportunity,
  Outcome,
  OutcomeObservation,
  Sample,
  Signal,
  Situation,
  Tip,
} from '../../model';
import {
  clawSpecialHazard,
  handDefeated,
  headAttackHazard,
  headFacing,
  headTurned,
  OLM_ACTS_EVERY,
  type OlmWall,
  olm,
  playerAttack,
  wallOf,
} from './binding';
import {
  CAST_ADVICE,
  CASTS,
  CLAWS_RISE_ON,
  CYCLE_ID,
  castCheck,
  castUndragged,
  DRAG_ID,
  DRAG_ROUTE,
  handRises,
  MAGE_FAR_TIP,
  type MageRoute,
  type MageRouteOf,
  type MoveStep,
  mageHandFalls,
  NO_DRAG,
  OFF_ROUTE,
  READ_ROUTES,
  type ReadBranch,
  routeExample,
  shiftedRoute,
  TIMED,
  TO_MELEE,
  type TurnStep,
  turnCheck,
} from './mageCycle';

/**
 * The 3:0 as a lap that goes round again, whatever the learner's own casts roll. It is counted from the
 * action of Olm's that ends the lap before: his turn from the mage hand back to the middle, as the third
 * cast leaves. From there: run back to the start (+1), cast (+4), run past the middle (+5), cast (+8), then
 * by the way he turned on that cast, run on and cast a third time on +12, or, after a splash, on +16 by way
 * of Mage Far. That third cast ends the lap and starts the next one.
 *
 * Its steps are the cycle's own (`mageCycle.ts`), joined at the seam. Two lessons play it: lap after lap
 * until the hand falls, and the lap a learner starts again after one went wrong (`mageRecover.ts`), waiting on
 * the start for its first cast. `__tests__/mageLap.test.ts` plays it to the hand's death on both walls.
 */

/** The first cast's lap offset; the hand's rise is the tick before it. */
const FIRST_CAST = OLM_ACTS_EVERY;
/** The offsets a section that opens as the hand rises is behind the lap's. */
export const RISE_OPENS = FIRST_CAST - 1;
/** Olm's turn that shows whether the first cast splashed, on the second. */
const READ_ON = 2 * OLM_ACTS_EVERY;
/** The third cast, by the way that turn went. */
const LAP_ENDS: Readonly<Record<ReadBranch, number>> = { across: 12, middle: 16 };

const RUN_BACK: MoveStep = READ_ROUTES.across.steps.find(
  (step): step is MoveStep => step.kind === 'move' && step.to === 'Pinky',
)!;
const TO_START: MoveStep = { ...RUN_BACK, offset: 1, by: FIRST_CAST - 1 };

/** The checks a lap has beside its casts, by the names a learner reads. */
export const LAP_CHECKS = {
  melee: TO_MELEE,
  away: "Olm's turn away from the melee hand",
  stopped: 'run when Olm stops in the middle',
  back: "Olm's turn back to the middle",
  restart: 'getting back into the cycle',
} as const;
/** The check of each of Olm's actions in the lap, by the way round. */
const TURN_CHECKS: Readonly<Record<ReadBranch, readonly string[]>> = {
  across: [LAP_CHECKS.melee, LAP_CHECKS.away, LAP_CHECKS.back],
  middle: [LAP_CHECKS.melee, LAP_CHECKS.away, LAP_CHECKS.stopped, LAP_CHECKS.back],
};

/** Each way round: the start and the drag, then the read's own steps through the third cast. */
function lapRoute(branch: ReadBranch): MageRoute {
  const open = shiftedRoute(DRAG_ROUTE, RISE_OPENS);
  const read = shiftedRoute(READ_ROUTES[branch], READ_ON);
  const within = ({ offset }: { readonly offset: number }) => offset <= LAP_ENDS[branch];
  return {
    steps: [TO_START, ...open.steps, ...read.steps.filter(within)],
    turns: [...open.turns, ...read.turns.filter(within)].map((turn, index) => ({
      ...turn,
      name: TURN_CHECKS[branch][index],
    })),
  };
}
export const LAP_ROUTES: Readonly<Record<ReadBranch, MageRoute>> = {
  across: lapRoute('across'),
  middle: lapRoute('middle'),
};

/** Where the head faces at each action of the lap, from the one it is counted from. */
const LAP_FACINGS: Readonly<Record<ReadBranch, readonly OlmHeadDirection[]>> = {
  across: ['MIDDLE', 'RIGHT', 'LEFT', 'MIDDLE'],
  middle: ['MIDDLE', 'RIGHT', 'MIDDLE', 'LEFT', 'MIDDLE'],
};
const lapFacing = (branch: ReadBranch, at: number): OlmHeadDirection =>
  LAP_FACINGS[branch][Math.min(Math.floor(at / OLM_ACTS_EVERY), LAP_FACINGS[branch].length - 1)];

/**
 * The learner's own way round on a tell at lap offset `at`, from Olm's head: the splash's once he faces the
 * middle after the second cast, and still while he then faces the mage hand past a clean lap's end.
 */
export function branchAt(sample: Sample, at: number): ReadBranch {
  return at > LAP_ENDS.across || (at > READ_ON && headFacing(sample) === 'MIDDLE') ? 'middle' : 'across';
}

/** The learner's own lap as Guided follows it, for a section that opens on lap offset `opens`. */
function lapRouteOf(opens: (sectionId: string) => number): MageRouteOf {
  return (sectionId, { sample, offset }) => {
    const from = opens(sectionId);
    return shiftedRoute(LAP_ROUTES[branchAt(sample, offset + from)], -from);
  };
}

/** The lap as an example: `branch`'s way round on `wall`, for a section that opens on lap offset `opens`. */
export function lapExample(wall: OlmWall, branch: ReadBranch, opens = 0): OffsetInput[] {
  const { steps, turns } = shiftedRoute(LAP_ROUTES[branch], -opens);
  const read = READ_ON - opens;
  return routeExample({ steps: steps.filter((step) => step.offset > 0), turns }, wall).map((input) =>
    // What the lesson is about is held for: the run after Olm's turn on the second cast, and what follows a splash.
    input.beforeOffset > read && input.input.kind === 'walk' ? input : { ...input, flow: true as const },
  );
}

/* ------------------------------------------------------------------------------------------------
 * Its start, end and checks.
 * --------------------------------------------------------------------------------------------- */

/** Tiles toward the melee side of Olm's center row the learner stood as the tick began, which is what he reads. */
function meleeSideOf(sample: Sample): number {
  return lateralOffset(wallOf(sample) ?? 'east', sample.state.playerPreviousPosition[1]);
}

/**
 * A lap's third cast, leaving as Olm turns from the mage hand back to the middle: one lap's end and the next
 * one's start. He only looks at the mage hand for a learner past the middle, and turns back from it only for
 * one who has left his sight again (or on a free step, from one he still sees, which ends no lap). Without the
 * cast it is the same turn he makes behind a learner leaving a lap that went wrong, and they are in none then.
 */
export const lapEnds: Signal = {
  name: "Olm's turn back to the middle",
  matches: (sample) => {
    const turn = headTurned(sample);
    return (
      turn?.from === 'LEFT' && turn.to === 'MIDDLE' && meleeSideOf(sample) > 0 && playerAttack(sample, 'mage', 'magic')
    );
  },
};

/** How long a missed lap waits for the learner to be back: a lap spoiled at its end, and a way back that lightning or a portal spoils once (`mageRecover.test.ts`). */
const BACK_WITHIN = 64;
export const nextLap: Opportunity = {
  name: 'the next cycle',
  within: BACK_WITHIN,
  matches: (sample) => lapEnds.matches(sample) && !handDefeated(sample, 'mage'),
};

export const RECOVER_ID = 'olm-mage-recover';
export const NOT_PAST = "You weren't past the middle in time, so Olm could still see you.";
export const NOT_BACK = "You didn't get back into the cycle in time.";

const PASS: OutcomeObservation = { passed: true };
const SEEN_BY = [clawSpecialHazard, headAttackHazard()];

/** What one lap has shown so far, by its start sample. */
interface LapRecord {
  /** Something of it was missed: what follows comes of that, and is not a miss of its own. */
  missed: boolean;
  /** The learner's last cast left from too far for Accurate, and dragged them nowhere. */
  undragged: boolean;
}

/**
 * One lap's goal, on a section that opens on lap offset `opens`: each cast as Olm acts, and a turn for each
 * action. Nothing asks where the learner stood. The lap is over with its third cast, whose turn opens the
 * next one, so what it judges of a splash is the way the learner's own cast went. A lap reports its first
 * miss alone, beside whether the learner then got back into the lap.
 */
export function lapGoal(opens = 0): Goal {
  const records = new WeakMap<Sample, LapRecord>();
  const recordOf = ({ start }: CycleContext): LapRecord => {
    let record = records.get(start);
    if (record === undefined) {
      record = { missed: false, undragged: false };
      records.set(start, record);
    }
    return record;
  };
  const check = (
    name: string,
    practice: Pick<Outcome, 'practicedIn' | 'practicedOn'>,
    observe: (sample: Sample, at: number, cycle: CycleContext) => OutcomeObservation | null,
  ): Outcome => ({
    name,
    ...practice,
    observe: (sample, cycle) => {
      const record = recordOf(cycle);
      if (record.missed) return PASS;
      // No cast leaves on the tick the hand dies, and there is no lap left to play.
      if (handDefeated(sample, 'mage')) return null;
      const seen = observe(sample, cycle.offset + opens, cycle);
      if (seen?.passed === false) record.missed = true;
      return seen;
    },
  });
  /** Olm's action: turning as the lap needs, rather than attacking a learner he sees. */
  const turned = (turn: Pick<TurnStep, 'from' | 'to'>, sample: Sample, cycle: CycleContext): OutcomeObservation => {
    const seen = SEEN_BY.map((hazard) => hazard.observe(sample, cycle)).find((each) => typeof each === 'string');
    return typeof seen === 'string' ? { passed: false, reason: seen } : turnCheck(turn, sample, cycle);
  };
  /** The way the lap went, as Olm acts on +12: from where he faced until then. */
  const facedBefore = (sample: Sample) => headTurned(sample)?.from ?? headFacing(sample);
  const third = (sample: Sample, at: number) =>
    at === LAP_ENDS.middle || (at === LAP_ENDS.across && facedBefore(sample) !== 'MIDDLE');
  const cast = (sample: Sample) => castCheck(sample, CAST_ADVICE);

  return {
    expect: [
      check(LAP_CHECKS.melee, TIMED, (sample, at, cycle) =>
        at === FIRST_CAST ? turned({ from: 'MIDDLE', to: 'RIGHT' }, sample, cycle) : null,
      ),
      check(CASTS.first, TIMED, (sample, at) => (at === FIRST_CAST ? cast(sample) : null)),
      check(LAP_CHECKS.away, { practicedIn: DRAG_ID }, (sample, at, cycle) => {
        const record = recordOf(cycle);
        if (at < READ_ON) {
          if (castUndragged(sample)) record.undragged = true;
          return null;
        }
        const seen = turned({ from: 'RIGHT', to: null }, sample, cycle);
        // On a free step he lets a slow run by, but he then looks to the middle, which nothing gets out of in time.
        if (seen.passed && headFacing(sample) === 'MIDDLE' && meleeSideOf(sample) >= 0) {
          return { passed: false, reason: NOT_PAST };
        }
        return !seen.passed && record.undragged ? { ...seen, reason: `${seen.reason} ${NO_DRAG}` } : seen;
      }),
      check(CASTS.second, { practicedIn: DRAG_ID }, (sample, at) => (at === READ_ON ? cast(sample) : null)),
      check(LAP_CHECKS.stopped, { practicedIn: 'olm-mage-splash' }, (sample, at, cycle) => {
        if (at !== LAP_ENDS.across) return null;
        return facedBefore(sample) === 'MIDDLE' ? turned({ from: 'MIDDLE', to: 'LEFT' }, sample, cycle) : PASS;
      }),
      check(LAP_CHECKS.back, { practicedIn: CYCLE_ID }, (sample, at, cycle) =>
        third(sample, at) ? turned({ from: 'LEFT', to: 'MIDDLE' }, sample, cycle) : null,
      ),
      check(CASTS.third, { practicedIn: CYCLE_ID }, (sample, at) => (third(sample, at) ? cast(sample) : null)),
      {
        name: LAP_CHECKS.restart,
        practicedIn: RECOVER_ID,
        observe: (sample, { offset }) => {
          if (lapEnds.matches(sample)) return PASS;
          return offset < BACK_WITHIN || handDefeated(sample, 'mage') ? null : { passed: false, reason: NOT_BACK };
        },
      },
    ],
    avoid: [],
    checkpoints: [],
    within: BACK_WITHIN,
    timeout: 'The cycle did not finish.',
  };
}

/* ------------------------------------------------------------------------------------------------
 * Lap after lap until the hand falls.
 * --------------------------------------------------------------------------------------------- */

/**
 * The pinned fights: the first cast hits on 5 and splashes on 30, and the two laps after it hit on both, which
 * is what the example's one lap needs. Later laps splash too (the fourth on 5, the seventh on both), so the
 * learner reads real ones. The same on both walls (`mageLap.test.ts`).
 */
export const REPEAT_SEEDS: Readonly<Record<ReadBranch, number>> = { across: 5, middle: 30 };

/** Phase 1 from the start, before the hand rises. */
export const repeatSituation = (wall: OlmWall, branch: ReadBranch): Situation =>
  olm.methodSituation({ wall, style: 'mage', seed: REPEAT_SEEDS[branch], throughTick: CLAWS_RISE_ON - 4 });

/** The first lap opens as the hand rises; every one after it on Olm's own turn. */
export const OPENING = 'opening';
const opensOf = (sectionId: string) => (sectionId === OPENING ? RISE_OPENS : 0);
export const repeatRouteOf = lapRouteOf(opensOf);

export const openingLap = {
  id: OPENING,
  name: 'Opening',
  start: handRises,
  goal: lapGoal(RISE_OPENS),
  // Over with its third cast, or with the time a missed one has to get back.
  until: { signal: lapEnds, within: handRises.within + BACK_WITHIN, onTimeout: { passed: true } },
} as const;
export const repeatedLap = {
  id: 'lap',
  name: 'Cycle',
  count: 2,
  start: nextLap,
  goal: lapGoal(),
  endsWhen: { signal: mageHandFalls, ending: 'The mage hand is down. In a raid, the melee hand is next.' },
} as const;

/** The read's tip, as the lap's own check of it too. */
export const LAP_TIP: Tip = { ...MAGE_FAR_TIP, checks: [LAP_CHECKS.stopped] };

/** The ghost beside the learner's fight: theirs while Olm's head is where the example's lap has it. */
export function lapComparability(
  /** The way round of the example on a section, and the lap offset it is at. */
  exampleAt: (
    position: { readonly sectionId: string; readonly offset: number },
    world: number,
  ) => { readonly branch: ReadBranch; readonly at: number },
): Comparability {
  return {
    diverged: () => null,
    matchAt: ({ sample, position, variation }) => {
      if (handDefeated(sample, 'mage')) return { kind: 'hidden', reason: 'The mage hand is down.' };
      // Before the fight's first lap there is nothing of his head to compare.
      if (position === null) return { kind: 'aligned' };
      const { branch, at } = exampleAt(position, variation?.index ?? 0);
      return headFacing(sample) === lapFacing(branch, at)
        ? { kind: 'aligned' }
        : { kind: 'reference', reason: OFF_ROUTE };
    },
  };
}
export const repeatComparability = (branches: readonly ReadBranch[]): Comparability =>
  lapComparability(({ sectionId, offset }, world) => ({
    branch: sectionId === OPENING ? branches[world] : 'across',
    at: offset + opensOf(sectionId),
  }));
