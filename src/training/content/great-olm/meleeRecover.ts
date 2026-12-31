import {
  isInOlmFov,
  lateralOffset,
  OLM_CLAW_SPECIAL,
  OLM_CYCLE_STEP,
  type OlmClawSpecial,
  type OlmHeadDirection,
} from '../../../encounters/greatOlm/constants';
import type {
  BeatApplicability,
  Comparability,
  CycleContext,
  GroundClickAim,
  Guidance,
  Hazard,
  OffsetInput,
  Outcome,
  Sample,
  Tile,
  Tip,
  WorldContext,
} from '../../model';
import { beforeOffset, decision, walkTo } from '../../tech';
import {
  actHead,
  attackingNow,
  clawSpecial,
  type HeadAhead,
  headAttacked,
  headTurned,
  OLM_ACTS_EVERY,
  type OlmWall,
  olmCount,
  olmState,
  partClickable,
  playerAttack,
  wallOf,
} from './binding';
import {
  ATTACK,
  CHECKS,
  CYCLE_ID,
  canStartFrom,
  canTurnNext,
  LAP,
  lapAt,
  lapEnds,
  type MeleePlan,
  meleeLapComparability,
  planGuidance,
  restOfLap,
  TO_PINKY,
  TO_THUMB,
  TO_TURN,
} from './meleeCycle';
import { standardTile } from './standardTiles';

/**
 * The way back into the 4:1 from the start, for a learner sent away from the hand by a portal or a Flame Wall: wait
 * there until Olm uses his claw special, run to the hand, and click it when he next attacks. A lap starts on the step
 * of his cycle the special belongs to, so his next attack is the lap's one attack and the click after it is the lap's
 * own (`meleeCycle.ts`). His other actions do not tell his step apart: he attacks twice a cycle, and turns on any step.
 * A learner still at the hand has a shorter way (`meleeBack.ts`).
 *
 * Waiting at the start and running from there keeps the crystals off the tile the lap is swung from. No
 * recording shows this way back. `__tests__/meleeRecover.test.ts` plays the rule alone out of every tick of a
 * lap, after every kind of slip, on both walls, and says how often it fails and why
 * (`docs/encounters/great-olm-policy.md`).
 */

/* ------------------------------------------------------------------------------------------------
 * The route: back to the start, in on the claw special, then the lap.
 * --------------------------------------------------------------------------------------------- */

const START_PROMPT = 'Run back to the start and wait.';
const CUE_PROMPT = 'Claw special! Run to the Swing here tile.';
const HIT_PROMPT = 'Olm attacked. Click the melee hand once. Let your lance swing twice.';

/** One way back in, by the offsets of its section. */
export interface WayBack {
  /** The run back to the start. */
  readonly backOn: number;
  readonly cueOn: number;
}
export function wayBackExample(wall: OlmWall, { backOn, cueOn }: WayBack): OffsetInput[] {
  return [
    decision(START_PROMPT, beforeOffset(backOn, walkTo(standardTile(wall, 'Pinky'))), 'Back to the start.'),
    decision(CUE_PROMPT, beforeOffset(cueOn + 1, walkTo(standardTile(wall, 'Thumb'))), 'Claw special. Run now.'),
    ...restOfLap(wall, cueOn, HIT_PROMPT, 'Olm attacked. Click the hand once.'),
  ];
}

/* ------------------------------------------------------------------------------------------------
 * The checks: the swing that starts a lap, then a lap finished. Any way there counts.
 * --------------------------------------------------------------------------------------------- */

export const RECOVER_CHECKS = { first: CHECKS.thumbAttack, lap: 'full cycle' } as const;

/** The swing right after the lap's one attack, from where Olm can still be made to turn on time. */
const startsLap = (sample: Sample) =>
  playerAttack(sample, 'melee', 'melee') && lapAt(sample) === LAP.thumbAttack && canTurnNext(sample);

/**
 * Back in the lap within `within` ticks: the swing that starts one, then one finished. A lap finished some
 * other way (a late swing made up for) counts for both. A wrong try costs time and nothing else.
 */
export function backInLap(within: number): Outcome[] {
  const started = new WeakSet<Sample>();
  return [
    {
      name: RECOVER_CHECKS.first,
      observe: (sample, { start, offset }) => {
        if (startsLap(sample) || lapEnds.matches(sample)) {
          started.add(start);
          return { passed: true };
        }
        return offset < within ? null : { passed: false, reason: "You didn't get the melee cycle started." };
      },
    },
    {
      name: RECOVER_CHECKS.lap,
      practicedIn: CYCLE_ID,
      observe: (sample, { start, offset }) => {
        if (lapEnds.matches(sample)) return { passed: true };
        if (offset < within) return null;
        // With no lap started there was none to finish: only that is missed.
        return started.has(start)
          ? { passed: false, reason: "You started the cycle again, but you didn't finish it." }
          : { passed: true };
      },
    },
  ];
}

/** Rows from the center line the learner stands within once they are at the hand, short of the start. */
const AT_HAND_ROWS = 4;

/**
 * A lap they had started again and Olm just broke: he turned to the middle on his quiet step, after a swing
 * that did no damage, or attacked when he should have turned. His next claw special is the way back.
 */
const broken: Hazard = {
  name: 'broken cycle',
  observe: (sample, { start, offset }: CycleContext) => {
    const wall = wallOf(sample);
    // The lance's last swing is the learner's own, not one played for them.
    if (wall === null || offset === 0 || sample.state.playerNextAttackTick - OLM_ACTS_EVERY <= start.tick) return null;
    if (lateralOffset(wall, sample.state.playerPosition[1]) > AT_HAND_ROWS) return null;
    const at = lapAt(sample);
    if (at === 2 * OLM_ACTS_EVERY && headTurned(sample)?.to === 'MIDDLE') return 'Olm turned to the middle early.';
    return at === LAP.turnAttack && headAttacked(sample) ? 'Olm could still see you, so he attacked.' : null;
  },
  reminder: { advice: "Run back to the start and wait for Olm's claw special." },
};
export const wayBackReminders: readonly Hazard[] = [broken];

/** The lap's last turn ends the lesson. */
export const untilBack = (within: number) =>
  ({
    signal: lapEnds,
    // The section waits one tick for its start.
    within: within + 1,
    onTimeout: { passed: true },
    ending: "You're back in the cycle.",
  }) as const;

/* ------------------------------------------------------------------------------------------------
 * The rule as tips, and Guided.
 * --------------------------------------------------------------------------------------------- */

/** A claw special that starts the lap: any but the portal, which has to be stood on first. */
function startsAgain(sample: Sample): boolean {
  const special: OlmClawSpecial | null = clawSpecial(sample);
  return special !== null && special !== OLM_CLAW_SPECIAL.TELEPORT_PORTALS;
}
const standsAt = (sample: Sample, [x, y]: Tile) =>
  sample.state.playerPosition[0] === x && sample.state.playerPosition[1] === y;

/** The way back in as two rules, read from what Olm does and the tile the learner is on. */
export const WAY_BACK_TIPS: readonly Tip[] = [
  {
    text: 'When Olm uses his claw special, run to the Swing here tile.',
    checks: [RECOVER_CHECKS.first],
    decisions: [CUE_PROMPT],
    follow: (sample) => {
      const wall = wallOf(sample);
      return wall !== null && startsAgain(sample) ? [walkTo(standardTile(wall, 'Thumb'))] : [];
    },
  },
  {
    text: 'When he attacks next, click the melee hand once.',
    checks: [],
    decisions: [HIT_PROMPT],
    follow: (sample) => {
      const wall = wallOf(sample);
      const ready = wall !== null && standsAt(sample, standardTile(wall, 'Thumb')) && !attackingNow(sample, 'melee');
      return ready && headAttacked(sample) ? [ATTACK] : [];
    },
  },
];

const OUT_OF_SIGHT = "Olm won't see you there, so he won't use his claw special.";
const TOO_SOON = "He'd see you there and use his claw special too soon. Go back to the start.";
const UNDER_CRYSTALS = 'That works, but crystals can land there. Keep the Swing here tile clear.';

const LONG_RUN = "That works, but you'll have farther to run when he uses his claw special.";
const TOO_FAR = "That's too far away. You couldn't get back to the hand in time.";
/** Tiles of a run to the hand as short, in ticks, as the one from the start. */
const RUN_IN = 4;
export const tilesApart = ([x, y]: Tile, [tx, ty]: Tile) => Math.max(Math.abs(x - tx), Math.abs(y - ty));

/**
 * The run back: anywhere Olm sees them on the special step that is the cue, which is when he casts, and on none
 * before it. One that brings his special sooner would do in a fight, but no step after it is on this clock.
 */
export function startAim(
  sample: Sample,
  wall: OlmWall,
  cueOn: number,
  /** Whether the run to the hand from there is in time, on the floor as it is on the tell. */
  startsFrom = (from: Tile, facing: OlmHeadDirection) => canStartFrom(sample, wall, from, cueOn, facing),
): GroundClickAim | Extract<BeatApplicability, { readonly kind: 'not-applicable' }> {
  const state = olmState(sample);
  const count = olmCount(sample);
  if (state === null || count === null) return { kind: 'not-applicable', reason: 'Olm is not here.' };
  const { headDirection: direction, cycleStep: step, shiftedAuto } = state;
  const next = sample.tick + OLM_ACTS_EVERY - (count % OLM_ACTS_EVERY);
  const acts = Array.from({ length: (cueOn - next) / OLM_ACTS_EVERY + 1 }, (_, index) => next + index * OLM_ACTS_EVERY);
  /** By where his special finds them, whether the run to the hand is in time. */
  const starts = new Map<string, boolean>();
  const aim: GroundClickAim = {
    instruction: START_PROMPT,
    readsThrough: cueOn,
    checks: [RECOVER_CHECKS.first],
    marks: [standardTile(wall, 'Pinky')],
    // His claw special can come while they are still on the way.
    cutShort: true,
    answeredBy: (move) => {
      // Whether their last swing damaged the hand is not theirs to know: refused only where neither works.
      const casts = [false, true].map((hit) => {
        let head: HeadAhead = { direction, step, shiftedAuto, hit };
        for (const tick of acts) {
          const at = move.at(tick - 1);
          if (head.step === OLM_CYCLE_STEP.SPECIAL && isInOlmFov(head.direction, wall, [...at])) {
            return { tick, facing: head.direction };
          }
          ({ head } = actHead(wall, 'melee', head, at));
        }
        return null;
      });
      const cast = casts.find((each) => each?.tick === cueOn);
      if (cast == null) {
        return { accepted: false, reason: casts.some((each) => each !== null) ? TOO_SOON : OUT_OF_SIGHT };
      }
      const hand = standardTile(wall, 'Thumb');
      const from = move.at(cueOn);
      const key = `${from} ${cast.facing}`;
      const inTime = starts.get(key) ?? startsFrom(from, cast.facing);
      starts.set(key, inTime);
      if (!inTime) return { accepted: false, reason: TOO_FAR };
      const away = tilesApart(move.at(cueOn - 1), hand);
      if (away === 0) return { accepted: true, costs: UNDER_CRYSTALS };
      return away > RUN_IN ? { accepted: true, costs: LONG_RUN } : { accepted: true };
    },
  };
  return aim;
}

/** The lap from the claw special on, by its own guidance: the run to the hand is a tick earlier than from a swing. */
const planFrom = (cueOn: number): MeleePlan => ({
  runs: [
    { ...TO_THUMB(0), offset: LAP.pinkyAttack, instruction: CUE_PROMPT, checks: Object.values(RECOVER_CHECKS) },
    { ...TO_TURN, checks: [RECOVER_CHECKS.lap] },
    { ...TO_PINKY(LAP.toPinky, LAP.nextLap), checks: [RECOVER_CHECKS.lap] },
  ],
  shift: -cueOn,
  walksBack: [LAP.turnAttack],
});

/** Guided's say on the way back in, `wayOf` the world's own offsets. */
export function wayBackGuidance(wayOf: (world: WorldContext) => WayBack): Guidance {
  const lap = planGuidance((beat) => planFrom(wayOf(beat).cueOn));
  return {
    ...lap,
    groundClickAim: (beat) => {
      const { backOn, cueOn } = wayOf(beat);
      const wall = wallOf(beat.sample);
      if (beat.offset !== backOn || wall === null) return lap.groundClickAim?.(beat);
      if (!partClickable(beat.sample, 'melee')) return { kind: 'not-applicable', reason: 'The melee hand is down.' };
      return startAim(beat.sample, wall, beat.sample.tick - beat.offset + 1 + cueOn);
    },
  };
}

/** The ghost is the learner's until the lap begins: before that his head follows wherever each waited. */
export const wayBackComparability = (cueOf: (world: number) => number): Comparability =>
  meleeLapComparability((offset, world) => {
    const at = offset - cueOf(world);
    return at < LAP.olmAttack ? null : at;
  });
