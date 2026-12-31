import { isCoreEvent } from '../../../core/events/types';
import {
  isInOlmFov,
  lateralOffset,
  OLM_CYCLE_STEP,
  type OlmHeadDirection,
} from '../../../encounters/greatOlm/constants';
import { type MoveFacts, moveFactsOf, projectGroundClick, STILL } from '../../groundClick';
import type {
  BeatApplicability,
  BeatContext,
  Comparability,
  CycleStudy,
  ExampleMatch,
  Goal,
  GroundClickAim,
  Guidance,
  OffsetInput,
  Opportunity,
  Outcome,
  Sample,
  Signal,
  Situation,
  TakeInput,
  TickInput,
  Tile,
} from '../../model';
import { someTileAnswers } from '../../stepMarks';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import {
  actHead,
  attackingNow,
  attackPart,
  attackReach,
  clawSpecial,
  clawSpecialHazard,
  HEAD_FACING,
  handDefeated,
  headAttacked,
  headAttackHazard,
  headFacing,
  headTurnAim,
  headTurned,
  type NextAttack,
  OFF_ROUTE_HOLD,
  OLM_ACTS_EVERY,
  OLM_PART_IDS,
  OLM_PART_NAMES,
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
import { pendingBurst } from './drills';
import {
  type MethodTile,
  runTo,
  type SpecialTile,
  type StandardLabel,
  specialTile,
  specialTileName,
  standardPlaces,
  standardTile,
} from './standardTiles';

/**
 * The solo 4:1 melee hand method from the Start 4:1 setup (the mage hand already down, Olm risen),
 * as the Solo Standard tiles lay it out: one route, declared once, that the 4:1 lessons are
 * made from. Olm acts every four ticks and turns instead of acting when the player is out of his
 * head's sight (facts spec, 4-Tick Cycle & Head Turning).
 *
 * - Setup: run from Pinky to Mage Mid / Turn as Olm turns toward the melee hand (tick 7, arriving on
 *   10); attack the melee hand from there, so Olm turns to the middle while the attack walks the
 *   player back to Thumb (swing on 12); take his attack on Thumb (15), attack again (16), and run to
 *   Pinky (17, arriving on 18) so his special step turns him toward the melee hand instead (19).
 * - Lap, from that special step and every 16 ticks after: attack from Pinky (+1), run to Thumb (+2,
 *   arriving +3), take Olm's one attack (+4), attack twice (+5, +9), run to Mage Mid / Turn (+10,
 *   arriving +11), attack from there (+12: Olm turns to the middle, the attack walks the player to
 *   Thumb and swings on +13), run to Pinky (+14, arriving +15): his special step turns him again (+16).
 *
 * The lap is learned in two halves that meet on the swing of +13: the turn (`TURN_SPAN`), from Olm's
 * attack, and the claw special (`SPECIAL_SPAN`), which runs on into the next lap to the swing that starts
 * the other half again. A miss in a whole lap offers the half it was made in.
 *
 * Four lance attacks for one head attack and no claw special a lap. Nothing in the lap reads a roll:
 * every turn follows from the tiles, so the seed only decides when the hand dies.
 * `__tests__/meleeCycle.test.ts` proves it on both walls with the game's item stats.
 */

/** The pinned fight of every 4:1 lesson, both walls: the route never meets a roll, and the melee hand dies on tick 113. */
export const MELEE_SEED = 4101;

export const WALLS: readonly OlmWall[] = ['east', 'west'];
export const WALL_NAMES: Readonly<Record<OlmWall, string>> = { east: 'East wall', west: 'West wall' };

/** Start 4:1's first head action (`olm.methodSituation`), then one every four ticks. */
export const FIRST_ACTION_TICK = 7;
/** A lap: four head actions, from one special step to the next. */
export const LAP_TICKS = 16;
/** The setup's run lands on Mage Mid / Turn on this tick. */
export const SETUP_ARRIVAL_TICK = 10;
/** The first lap starts on Olm's first special step after the setup. */
export const FIRST_LAP_TICK = 19;

/** The lap's beats, in ticks after its start (Olm's special step). */
export const LAP = {
  pinkyAttack: 1,
  toThumb: 2,
  onThumb: 3,
  olmAttack: 4,
  thumbAttack: 5,
  secondThumbAttack: 9,
  toTurn: 10,
  onTurn: 11,
  turnAttack: 12,
  dragAttack: 13,
  toPinky: 14,
  onPinky: 15,
  nextLap: 16,
} as const;

/** The setup's beats, in ticks after the run lands on Mage Mid / Turn (tick 10). */
export const SETUP = {
  turnAttack: 1,
  dragAttack: 2,
  olmAttack: 5,
  secondThumbAttack: 6,
  toPinky: 7,
  onPinky: 8,
  firstLap: 9,
} as const;

export const ATTACK = attackPart('melee');
const walkOnto = (wall: OlmWall, label: StandardLabel): TakeInput => walkTo(standardTile(wall, label));

const ATTACK_PROMPT = 'Attack the melee hand.';
/** A tile the method stands on, and what its lessons call it (`standardTiles.ts`). */
type MeleeTile = MethodTile<'melee'>;
const sentence = (words: string) => `${words[0].toUpperCase()}${words.slice(1)}.`;
export const RUN_PROMPT = (tile: MeleeTile) => sentence(runTo('melee', tile));

/**
 * One input of the route: an attack on the melee hand or a run to a labeled tile, at an offset, with
 * its own prompt and figure's line where the plain ones would not say enough.
 */
export interface RouteInput {
  readonly offset: number;
  readonly run?: MeleeTile;
  readonly prompt?: string;
  readonly say?: string | null;
}

/**
 * One click at Thumb makes both attacks there: the lance's next swing comes by itself, and it is the cue
 * to run. The hold names the target and says so; the figure says the same words.
 */
const THUMB_ATTACK: Pick<RouteInput, 'prompt'> = { prompt: 'Click the melee hand once. Let your lance swing twice.' };

/** The run back to Pinky comes after the lance's swing at Thumb, which the figure says. */
const RUN_TO_PINKY: RouteInput['say'] = 'After the swing, run back.';

const SETUP_INPUTS: readonly RouteInput[] = [
  { offset: SETUP.turnAttack, say: 'Click once. Wait for two swings.' },
  { offset: SETUP.toPinky, run: 'Pinky', say: RUN_TO_PINKY },
];
const LAP_INPUTS: readonly RouteInput[] = [
  { offset: LAP.pinkyAttack },
  { offset: LAP.toThumb, run: 'Thumb' },
  { offset: LAP.thumbAttack, ...THUMB_ATTACK },
  { offset: LAP.toTurn, run: 'Mage Mid / Turn', say: 'Second swing. Run now.' },
  // The click from Mage Mid / Turn turns Olm and walks the player back to Thumb.
  { offset: LAP.turnAttack, prompt: 'Click the melee hand.', say: 'Click the hand to return.' },
  { offset: LAP.toPinky, run: 'Pinky', say: RUN_TO_PINKY },
];

/** A beat of the lap as the next one has it. */
const nextLap = <Beat extends { readonly offset: number }>(beat: Beat): Beat => ({
  ...beat,
  offset: beat.offset + LAP_TICKS,
});

/** A half of the lap: the lap offsets its lesson opens on and is judged through. */
interface Span {
  readonly from: number;
  readonly through: number;
}
/** From Olm's attack at Thumb, the cue for the click, to the swing back there once he has turned. */
export const TURN_SPAN: Span = { from: LAP.olmAttack, through: LAP.dragAttack };
/** From that swing to the next lap's first at Thumb, where the other half starts over. */
export const SPECIAL_SPAN: Span = { from: LAP.dragAttack, through: LAP_TICKS + LAP.thumbAttack };

const beatsIn = <Beat extends { readonly offset: number }>({ from, through }: Span, beats: readonly Beat[]) =>
  [...beats, ...beats.map(nextLap)].filter(({ offset }) => offset > from && offset <= through);

const inputOf = (wall: OlmWall, step: RouteInput): TakeInput =>
  step.run === undefined ? ATTACK : walkOnto(wall, step.run);

/** The run to Mage Mid / Turn that opens the setup, as Olm first acts. */
const SETUP_RUN = (wall: OlmWall): TickInput => beforeTick(FIRST_ACTION_TICK, walkOnto(wall, 'Mage Mid / Turn'));

/** The whole route on `wall` by absolute tick: the setup, then `laps` laps. For seeks and proofs. */
export function routeInputs(wall: OlmWall, laps: number): TickInput[] {
  return [
    SETUP_RUN(wall),
    ...SETUP_INPUTS.map((step) => beforeTick(SETUP_ARRIVAL_TICK + step.offset, inputOf(wall, step))),
    ...Array.from({ length: laps }, (_, lap) =>
      LAP_INPUTS.map((step) => beforeTick(FIRST_LAP_TICK + LAP_TICKS * lap + step.offset, inputOf(wall, step))),
    ).flat(),
  ];
}

/**
 * The clock run on to the lap that starts on tick `start` with the hand left alone, on `wall`: Olm turns as in
 * any lap and casts no special, seeing the player only on Pinky and, once in the setup, at Thumb.
 */
export function quietUntil(wall: OlmWall, start: number): TickInput[] {
  const run = (tick: number, to: StandardLabel) => beforeTick(tick, walkOnto(wall, to));
  const laps = (start - FIRST_LAP_TICK) / LAP_TICKS;
  return [
    SETUP_RUN(wall),
    run(SETUP_ARRIVAL_TICK + SETUP.turnAttack, 'Thumb'),
    run(SETUP_ARRIVAL_TICK + SETUP.toPinky, 'Pinky'),
    ...Array.from({ length: laps }, (_, lap) => FIRST_LAP_TICK + LAP_TICKS * lap).flatMap((from) => [
      // All the way from Pinky, which takes four ticks: from Thumb he would look away without a hit to hold him.
      run(from + LAP.turnAttack - 4, 'Mage Mid / Turn'),
      run(from + LAP.turnAttack, 'Pinky'),
    ]),
  ];
}

/** The route up to `throughTick`, for a lesson that opens later in it. */
function routeThrough(wall: OlmWall, throughTick: number): TickInput[] {
  const laps = Math.max(0, Math.ceil((throughTick - FIRST_LAP_TICK) / LAP_TICKS));
  return routeInputs(wall, laps).filter((input) => input.beforeTick <= throughTick);
}

/** A 4:1 lesson's fight on `wall`: Start 4:1 with the route played quietly through `throughTick`. */
export function meleeSituation(
  wall: OlmWall,
  options: { readonly throughTick: number; readonly fov?: boolean },
): Situation {
  return olm.methodSituation({
    wall,
    style: 'melee',
    seed: MELEE_SEED,
    prefix: routeThrough(wall, options.throughTick),
    throughTick: options.throughTick,
    ...(options.fov === undefined ? {} : { fov: options.fov }),
  });
}

/** A lesson's places on `wall`: `tiles` there, and the `own` tile of a lesson that has one. */
export function meleePlaces(tiles: readonly MeleeTile[], wall: OlmWall, own?: SpecialTile) {
  const { places, placeLabels } = standardPlaces('melee', tiles, wall);
  if (own === undefined) return { places, placeLabels };
  return { places: [...places, specialTile(wall, own)], placeLabels: [...placeLabels, specialTileName(own)] };
}

/* ------------------------------------------------------------------------------------------------
 * Examples.
 * --------------------------------------------------------------------------------------------- */

/**
 * `steps` as decisions, `shift` ticks earlier; `says` gives the figure's line for an offset, by its new
 * offset, over the step's own.
 */
export function decisions(
  wall: OlmWall,
  steps: readonly RouteInput[],
  shift: number,
  says: Readonly<Record<number, string | null>> = {},
): OffsetInput[] {
  return steps.map((step) => {
    const offset = step.offset - shift;
    const prompt = step.prompt ?? (step.run === undefined ? ATTACK_PROMPT : RUN_PROMPT(step.run));
    const say = offset in says ? says[offset] : step.say;
    return say === undefined
      ? decision(prompt, beforeOffset(offset, inputOf(wall, step)))
      : decision(prompt, beforeOffset(offset, inputOf(wall, step)), say);
  });
}

/** The attack from Pinky and the run to Thumb are a tick apart, too close for two lines: the attack's names both. */
export const attackThenRun = (attack: number): Readonly<Record<number, string | null>> => ({
  [attack]: 'Attack the melee hand, then run.',
  [attack + LAP.toThumb - LAP.pinkyAttack]: null,
});

/**
 * The lap from its click at Thumb to the turn that ends it, for a section whose lap started on offset `start`:
 * what every way back into the lap goes on with. `clickPrompt`, `clickSay`: that first click's own words.
 */
export function restOfLap(wall: OlmWall, start: number, clickPrompt: string, clickSay: string): OffsetInput[] {
  const steps = LAP_INPUTS.filter(({ offset }) => offset >= LAP.thumbAttack).map((step) =>
    step.offset === LAP.thumbAttack ? { ...step, prompt: clickPrompt, say: clickSay } : step,
  );
  return decisions(wall, steps, -start);
}

/** A whole lap. */
export function lapExample(wall: OlmWall): OffsetInput[] {
  return decisions(wall, LAP_INPUTS, 0, attackThenRun(LAP.pinkyAttack));
}

/** The first half: two attacks at Thumb, the second the lance's own and the cue to run, then the click that turns Olm. */
export function turnExample(wall: OlmWall): OffsetInput[] {
  return decisions(wall, beatsIn(TURN_SPAN, LAP_INPUTS), TURN_SPAN.from);
}

/** The second half: the run back to Pinky, the attack as Olm turns there, and the way back to Thumb for his attack. */
export function specialExample(wall: OlmWall): OffsetInput[] {
  const { from, through } = SPECIAL_SPAN;
  const steps = beatsIn(SPECIAL_SPAN, LAP_INPUTS).map((step) =>
    // The lesson ends on this click's first swing, so it promises no second one.
    step.offset === through ? { ...step, prompt: 'Click the melee hand once.' } : step,
  );
  return decisions(wall, steps, from, attackThenRun(LAP_TICKS + LAP.pinkyAttack - from));
}

/**
 * The whole 4:1 lap to study in Watch, by `LAP`'s offsets from Olm's special step: the four swings,
 * Olm's one attack at Thumb, and the next lap's first swing (`meleeCycle.test.ts` pins each on both
 * walls). That last mark is the repeat, past the lap's 16 ticks: the cycle lesson's Watch plays on to it,
 * its judge does not.
 */
export const LAP_STUDY: CycleStudy = {
  lengthTicks: LAP_TICKS,
  marks: [
    {
      offset: LAP.pinkyAttack,
      tag: 'Swing',
      label: 'Swing from the start',
      observation: RUN_PROMPT('Thumb'),
    },
    {
      offset: LAP.olmAttack,
      by: 'opponent',
      tag: 'Olm attacks',
      label: 'Olm attacks',
      observation: 'This is the only attack you should take. Click the melee hand once.',
    },
    {
      offset: LAP.thumbAttack,
      tag: 'Swing',
      label: 'First swing after Olm attacks',
      observation: "Don't click again. Wait for your second swing.",
    },
    {
      offset: LAP.secondThumbAttack,
      tag: 'Swing & run',
      label: 'Second swing: run now',
      observation: RUN_PROMPT('Mage Mid / Turn'),
    },
    {
      offset: LAP.dragAttack,
      tag: 'Swing',
      label: 'Swing on the way back',
      observation: `Olm turned instead of attacking. ${RUN_PROMPT('Pinky')}`,
    },
    {
      offset: LAP_TICKS + LAP.pinkyAttack,
      tag: 'Repeat',
      label: 'Repeat: swing from the start',
      observation: 'Olm turned instead of using his claw special. Start another cycle.',
      repeat: true,
    },
  ],
};

const marksAt = (...offsets: readonly number[]) =>
  offsets.map((offset) => LAP_STUDY.marks.findIndex((mark) => mark.offset === offset));

/** The turn lesson's study: the whole lap, its clip from Olm's attack at Thumb, about the two swings there. */
export const TURN_STUDY: CycleStudy = {
  ...LAP_STUDY,
  clipStartOffset: TURN_SPAN.from,
  emphasis: marksAt(LAP.thumbAttack, LAP.secondThumbAttack),
};

/**
 * The claw special lesson's: its clip is the end of one lap and the start of the next, so it leads into the
 * lap studied, and is about that lap's swing from the start.
 */
export const SPECIAL_STUDY: CycleStudy = {
  ...LAP_STUDY,
  clipStartOffset: SPECIAL_SPAN.from - LAP_TICKS,
  emphasis: marksAt(LAP.pinkyAttack),
};

/** The setup from the arrival on Mage Mid / Turn. */
export function setupExample(wall: OlmWall): OffsetInput[] {
  return decisions(wall, SETUP_INPUTS, 0);
}

/* ------------------------------------------------------------------------------------------------
 * Starts and ends.
 * --------------------------------------------------------------------------------------------- */

/**
 * Olm's special step, the start of every lap: the sample his special step acted on (his cycle is past
 * it, and his head turned or attacked or his claw cast). On his own fixed clock, whatever the learner
 * did, so a missed lap never stops the next one being judged.
 */
export function lapStart(within: number): Opportunity {
  return {
    name: 'the next cycle',
    within,
    matches: (sample) => {
      const state = olmState(sample);
      if (state === null || handDefeated(sample, 'melee')) return false;
      return (
        state.cycleStep === OLM_CYCLE_STEP.AUTO_1 &&
        (headTurned(sample) !== null || headAttacked(sample) || clawSpecial(sample) !== null)
      );
    },
  };
}

/**
 * The setup's first tell: Olm's head coming to rest facing the melee hand, three ticks after he turned
 * and the tick before he acts again. Read from his head alone, wherever the played run has the learner.
 */
export function olmRestsOnMelee(within: number): Opportunity {
  return {
    name: 'Olm facing the melee hand',
    within,
    matches: (sample) => {
      const state = olmState(sample);
      return (
        state?.headDirection === 'RIGHT' &&
        state.head.seqStartTick === sample.tick &&
        headTurned(sample) === null &&
        !headAttacked(sample)
      );
    },
  };
}

/** The lap's one head attack (+4), made facing the melee hand; the setup's comes while he faces the middle. */
export function olmAttacks(within: number): Opportunity {
  return {
    name: CHECKS.olmAttack,
    within,
    matches: (sample) => headAttacked(sample) && headFacing(sample) === 'RIGHT',
  };
}

/**
 * The tick after Olm turns to the middle, when the lance swings on the way back. Read from his head alone:
 * a learner who runs before that swing starts the lesson all the same.
 */
export function swingAfterTurn(within: number): Opportunity {
  return {
    name: `the ${CHECKS.dragAttack}`,
    within,
    matches: (sample) => headTurned(sample, LAP.dragAttack - LAP.turnAttack)?.to === 'MIDDLE',
  };
}

/**
 * Where `sample` stands in the lap, 0 to 15: ticks since Olm's special step, by his own cycle. Null while he is
 * not up.
 */
export function lapAt(sample: Sample): number | null {
  const count = olmCount(sample);
  const state = olmState(sample);
  return count === null || state === null
    ? null
    : (state.cycleStep * OLM_ACTS_EVERY + (count % OLM_ACTS_EVERY)) % LAP_TICKS;
}

/**
 * A lap finished on time, wherever it was joined: on his special step Olm turns from the middle back to the
 * melee hand, behind a learner who was past the middle as he acted before it, swung on the way back and has
 * the lance ready for the next lap's first swing. Olm turning toward someone who only walked back is not one.
 */
export const lapEnds: Signal = {
  name: "Olm's turn back to the melee hand",
  matches: (sample) => {
    const turn = headTurned(sample);
    const wall = wallOf(sample);
    if (wall === null || turn?.from !== 'MIDDLE' || turn.to !== 'RIGHT' || lapAt(sample) !== 0) return false;
    const { playerHistory, playerNextAttackTick } = sample.state;
    const past = playerHistory.get(sample.tick - (LAP.nextLap - LAP.onTurn));
    return (
      past !== undefined &&
      lateralOffset(wall, past[1]) < 0 &&
      playerNextAttackTick === sample.tick + LAP.pinkyAttack &&
      !handDefeated(sample, 'melee')
    );
  },
};

/** The melee hand dying: Phase 1 is over. */
export const meleeHandFalls: Signal = {
  name: 'the melee hand falling',
  matches: (sample) =>
    handDefeated(sample, 'melee') &&
    sample.events.some((event) => isCoreEvent(event, 'actor_died') && event.actorId === OLM_PART_IDS.melee),
};

/** Both hands down ends Phase 1; the parts rise on the opposite wall (facts spec, Combat, Specials & Phases). */
export const MELEE_HAND_DOWN = 'Both hands are down. The next phase starts on the opposite wall.';

/* ------------------------------------------------------------------------------------------------
 * Checks.
 * --------------------------------------------------------------------------------------------- */

/**
 * `none`: what a swing never made says, where nothing plainer explains it. The run to Thumb has two checks
 * of its own, so a miss it causes is not put on the swings and the turn after it: `at-hand`, in reach of the
 * hand on the swing's tick; `in-place`, swinging from where the next turn, clicked for `run` ticks later, can
 * still be made. Neither fails a lap that the swing or the turn would not fail as well.
 */
type Check = { readonly name: string; readonly offset: number } & (
  | { readonly kind: 'swing'; readonly none: string }
  | { readonly kind: 'turn'; readonly to: OlmHeadDirection }
  | { readonly kind: 'olm-attack' }
  | { readonly kind: 'at-hand' }
  | { readonly kind: 'in-place'; readonly run: number }
);

/** Each check by the name a learner sees: a swing by when it comes in the lap, never by a tile. */
export const CHECKS = {
  pinkyAttack: 'opening swing',
  olmAttack: "Olm's attack",
  thumbAttack: 'first swing after Olm attacks',
  secondThumbAttack: 'second swing after Olm attacks',
  setupAttack: 'swing after Olm attacks',
  turnToMiddle: "Olm's turn to the middle",
  dragAttack: 'swing after Olm turns',
  turnToMelee: "Olm's turn toward the melee hand",
  /** The opening swing, in the lesson that comes to it from the lap before. */
  swingAsHeTurnsBack: 'swing after Olm turns back',
  atHand: 'return to the melee hand',
  inPlace: 'position for the next turn',
  /** In the lesson of lap after lap: a lap that opened on his claw special, the one before it lost. */
  restart: 'getting back into the cycle',
  /** There too, where the first swing after Olm's attack still came. */
  late: 'first swing on time',
} as const;

const swing = (name: string, offset: number, none: string): Check => ({ kind: 'swing', name, offset, none });
export const TURN_TO_MIDDLE = (offset: number): Check => ({
  kind: 'turn',
  name: CHECKS.turnToMiddle,
  offset,
  to: 'MIDDLE',
});
export const TURN_TO_MELEE = (offset: number): Check => ({
  kind: 'turn',
  name: CHECKS.turnToMelee,
  offset,
  to: 'RIGHT',
});
export const DRAG_ATTACK = (offset: number): Check =>
  swing(CHECKS.dragAttack, offset, 'You missed the swing after Olm turned. Click the melee hand as he turns.');
const AT_HAND = (offset: number): Check => ({ kind: 'at-hand', name: CHECKS.atHand, offset });
const IN_PLACE = (offset: number): Check => ({
  kind: 'in-place',
  name: CHECKS.inPlace,
  offset,
  run: (LAP.toTurn - offset + LAP_TICKS) % LAP_TICKS,
});
const OLM_ATTACK = (offset: number): Check => ({ kind: 'olm-attack', name: CHECKS.olmAttack, offset });

const SETUP_CHECKS: readonly Check[] = [
  TURN_TO_MIDDLE(SETUP.turnAttack),
  DRAG_ATTACK(SETUP.dragAttack),
  OLM_ATTACK(SETUP.olmAttack),
  swing(
    CHECKS.setupAttack,
    SETUP.secondThumbAttack,
    'You missed the swing after Olm attacked. Let your lance swing again before you run.',
  ),
  TURN_TO_MELEE(SETUP.firstLap),
];

const MISSED_FIRST_SWING = 'You missed the first swing after Olm attacked. Click the melee hand as he attacks.';
export const LAP_CHECKS: readonly Check[] = [
  swing(
    CHECKS.pinkyAttack,
    LAP.pinkyAttack,
    'You missed the opening swing. Click the melee hand as soon as Olm turns toward it.',
  ),
  OLM_ATTACK(LAP.olmAttack),
  AT_HAND(LAP.thumbAttack),
  swing(CHECKS.thumbAttack, LAP.thumbAttack, MISSED_FIRST_SWING),
  swing(
    CHECKS.secondThumbAttack,
    LAP.secondThumbAttack,
    'You missed the second swing after Olm attacked. Let your lance swing again before you run.',
  ),
  IN_PLACE(LAP.secondThumbAttack),
  TURN_TO_MIDDLE(LAP.turnAttack),
  DRAG_ATTACK(LAP.dragAttack),
  TURN_TO_MELEE(LAP.nextLap),
];

export const shifted = (check: Check, by: number): Check => ({ ...check, offset: check.offset - by });

const NOT_BACK = "You weren't back at the melee hand in time. Click it sooner, or stay closer.";

/** A melee attack launched at the hand on the check's offset, wherever it was made from and whatever click began it. */
function swingOutcome(check: Extract<Check, { kind: 'swing' }>): Outcome {
  return {
    name: check.name,
    observe: (sample, cycle) => {
      if (cycle.offset !== check.offset) return null;
      if (playerAttack(sample, 'melee', 'melee')) return { passed: true };
      const reach = attackReach(sample, 'melee');
      // Still on the way to it: clicked too late, or from too far off. The sample cannot tell the two apart.
      if (attackingNow(sample, 'melee') && reach?.inReach(sample.state.playerPosition) === false) {
        return { passed: false, reason: NOT_BACK };
      }
      return { passed: false, reason: check.none };
    },
  };
}

function turnOutcome(check: Extract<Check, { kind: 'turn' }>): Outcome {
  const words = HEAD_FACING[check.to].words;
  return {
    name: check.name,
    observe: (sample, cycle) => {
      if (cycle.offset !== check.offset) return null;
      const turn = headTurned(sample);
      if (turn?.to === check.to) return { passed: true };
      if (turn !== null) {
        return { passed: false, reason: `Olm turned ${HEAD_FACING[turn.to].words}, not ${words}.` };
      }
      return { passed: false, reason: `Olm didn't turn ${words}.` };
    },
  };
}

/** Olm's one attack of the lap: required, so the permitted beat is the lap's own. */
function olmAttackOutcome(check: Extract<Check, { kind: 'olm-attack' }>): Outcome {
  return {
    name: check.name,
    observe: (sample, cycle) => {
      if (cycle.offset !== check.offset) return null;
      return headAttacked(sample)
        ? { passed: true }
        : { passed: false, reason: 'Olm turned instead of attacking. Stay where he can see you until he attacks.' };
    },
  };
}

function atHandOutcome(check: Extract<Check, { kind: 'at-hand' }>): Outcome {
  return {
    name: check.name,
    observe: (sample, cycle) => {
      if (cycle.offset !== check.offset) return null;
      return attackReach(sample, 'melee')?.inReach(sample.state.playerPosition) === false
        ? { passed: false, reason: NOT_BACK }
        : { passed: true };
    },
  };
}

function inPlaceOutcome(check: Extract<Check, { kind: 'in-place' }>): Outcome {
  return {
    name: check.name,
    observe: (sample, cycle) => {
      if (cycle.offset !== check.offset) return null;
      const state = olmState(sample);
      const [x, y] = sample.state.playerPosition;
      const run = sample.tick + check.run;
      const acts = run + LAP.turnAttack - LAP.toTurn;
      return state !== null && canTurnFrom(moveFactsOf(sample), state.side, [x, y], run, acts)
        ? { passed: true }
        : {
            passed: false,
            reason: "You're too far back to make Olm turn. Run along the melee hand toward the middle.",
          };
    },
  };
}

function outcomeOf(check: Check): Outcome {
  switch (check.kind) {
    case 'swing':
      return swingOutcome(check);
    case 'turn':
      return turnOutcome(check);
    case 'olm-attack':
      return olmAttackOutcome(check);
    case 'at-hand':
      return atHandOutcome(check);
    case 'in-place':
      return inPlaceOutcome(check);
  }
}

/** The lesson that practices a check alone. */
type Practice = Pick<Outcome, 'practicedIn' | 'practicedOn'>;
const TURN_LESSON: Practice = { practicedIn: 'olm-melee-turn' };
export const SPECIAL_LESSON: Practice = { practicedIn: 'olm-melee-special' };
/** The one click that turns Olm and swings on the way back. */
export const TIMING_LESSON: Practice = { practicedIn: 'olm-turn-timing', practicedOn: 'melee' };

export const CYCLE_ID = 'olm-melee-cycle';
export const SETUP_ID = 'olm-melee-setup';
export const RECOVER_ID = 'olm-melee-recover';

/** Every check of a lap, for a lesson after whose miss the lap is lost: the way back into it. */
export const LAP_LOST: Readonly<Record<string, Practice>> = Object.fromEntries(
  Object.values(CHECKS).map((name) => [name, { practicedIn: RECOVER_ID }]),
);

/** The half that has each check of a whole lap. */
const HALVES: Readonly<Record<string, Practice>> = {
  [CHECKS.pinkyAttack]: SPECIAL_LESSON,
  [CHECKS.olmAttack]: SPECIAL_LESSON,
  [CHECKS.atHand]: SPECIAL_LESSON,
  [CHECKS.inPlace]: SPECIAL_LESSON,
  [CHECKS.thumbAttack]: TURN_LESSON,
  [CHECKS.secondThumbAttack]: TURN_LESSON,
  [CHECKS.turnToMiddle]: TURN_LESSON,
  [CHECKS.dragAttack]: TURN_LESSON,
  [CHECKS.turnToMelee]: SPECIAL_LESSON,
};

/**
 * After a first miss the fight is off the route (Olm faces another way, the lance is late), so what
 * follows can come of it: a check another lesson practices is not missed as well, and the result offers
 * the lesson of the first alone.
 */
function firstMissOnly(outcomes: readonly Outcome[]): Outcome[] {
  const missed = new WeakMap<Sample, string>();
  return outcomes.map((outcome) => {
    const { practicedIn, observe } = outcome;
    if (practicedIn === undefined) return outcome;
    return {
      ...outcome,
      observe: (sample, cycle) => {
        const first = missed.get(cycle.start);
        if (first !== undefined && first !== practicedIn) return { passed: true };
        const observed = observe(sample, cycle);
        if (observed?.passed === false) missed.set(cycle.start, practicedIn);
        return observed;
      },
    };
  });
}

export function goalOf(
  checks: readonly Check[],
  options: {
    readonly within: number;
    readonly timeout: string;
    readonly practice?: Readonly<Record<string, Practice>>;
  },
): Goal {
  // The head attacks the checks let through: Olm's one attack of the lap.
  const permitted = checks.flatMap((check) => (check.kind === 'olm-attack' ? [check.offset] : []));
  const { within, timeout, practice = {} } = options;
  // On his special step he may do both at once: the one the method is there to skip is said.
  const special = checks.some((check) => check.name === CHECKS.turnToMelee) ? [clawSpecialHazard] : [];
  return {
    expect: firstMissOnly(checks.map((check) => ({ ...outcomeOf(check), ...practice[check.name] }))),
    avoid: [...special, headAttackHazard({ permitted })],
    checkpoints: [],
    within,
    timeout,
  };
}

/** The setup's goal, from the tick before Olm acts to his first special step. */
export function setupGoal(): Goal {
  return goalOf(SETUP_CHECKS, {
    within: SETUP.firstLap,
    timeout: 'The setup did not finish.',
    practice: {
      [CHECKS.turnToMiddle]: TIMING_LESSON,
      [CHECKS.dragAttack]: TIMING_LESSON,
      [CHECKS.setupAttack]: TURN_LESSON,
      [CHECKS.turnToMelee]: SPECIAL_LESSON,
    },
  });
}

/** A whole lap's goal: a miss offers the half of the lap it was made in. */
export function lapGoal(): Goal {
  return goalOf(LAP_CHECKS, { within: LAP_TICKS, timeout: 'The cycle did not finish.', practice: HALVES });
}

/**
 * The opening swing missed in a lap that opened on Olm's claw special: the lap before it was already lost, and
 * the way back in is what to practice, not the swing. It fails nothing the opening swing would not.
 */
const lostBefore: Outcome = {
  name: CHECKS.restart,
  practicedIn: RECOVER_ID,
  observe: (sample, { start, offset }) => {
    if (offset !== LAP.pinkyAttack) return null;
    return clawSpecial(start) === null || playerAttack(sample, 'melee', 'melee')
      ? { passed: true }
      : { passed: false, reason: 'Olm used his claw special, so the cycle was already lost.' };
  },
};

/**
 * The first swing after Olm's attack in a lap among laps, told apart up to the second one's tick: late, it has its
 * own fix to practice, and only one that never comes is missed. Its own check fails either way.
 */
function firstSwing(name: string, late: boolean, practice: Practice, reason: string): Outcome {
  return {
    name,
    ...practice,
    observe: (sample, { offset }) => {
      if (offset < LAP.thumbAttack) return null;
      if (offset === LAP.secondThumbAttack) return late ? { passed: true } : { passed: false, reason };
      if (!playerAttack(sample, 'melee', 'melee')) return null;
      return late && offset > LAP.thumbAttack ? { passed: false, reason } : { passed: true };
    },
  };
}

/** A lap's goal among laps that go on: the same, but a lap already lost offers the way back, and so does a late swing. */
export function repeatedLapGoal(): Goal {
  const goal = lapGoal();
  const expect = goal.expect.flatMap((check) =>
    check.name === CHECKS.thumbAttack
      ? [
          firstSwing(CHECKS.thumbAttack, false, TURN_LESSON, MISSED_FIRST_SWING),
          firstSwing(CHECKS.late, true, { practicedIn: RECOVER_ID }, "Your first swing after Olm's attack was late."),
        ]
      : [check],
  );
  return { ...goal, expect: firstMissOnly([lostBefore, ...expect]) };
}

/** The first half's goal: both swings at Thumb, the turn, and the swing on the way back. */
export function turnGoal(): Goal {
  const { from, through } = TURN_SPAN;
  return goalOf(
    beatsIn(TURN_SPAN, LAP_CHECKS)
      // The run to Thumb is over as it opens.
      .filter((check) => check.kind !== 'at-hand' && check.kind !== 'in-place')
      .map((check) => shifted(check, from)),
    {
      within: through - from,
      timeout: 'The turn did not finish.',
      practice: { [CHECKS.turnToMiddle]: TIMING_LESSON, [CHECKS.dragAttack]: TIMING_LESSON },
    },
  );
}

/**
 * The second half's goal: Olm turns on his special step, the swing as he does, and the learner back at the
 * hand for his attack and the next swing, where they can go on from.
 */
export function specialGoal(): Goal {
  const { from, through } = SPECIAL_SPAN;
  const checks = beatsIn(SPECIAL_SPAN, LAP_CHECKS).map((check) =>
    check.name === CHECKS.pinkyAttack
      ? swing(
          CHECKS.swingAsHeTurnsBack,
          check.offset,
          'You missed the swing after Olm turned back. Click the melee hand as soon as he turns.',
        )
      : check,
  );
  return goalOf(
    [...checks, IN_PLACE(through)].map((check) => shifted(check, from)),
    {
      within: through - from,
      timeout: 'The run back did not finish.',
    },
  );
}

/* ------------------------------------------------------------------------------------------------
 * Guidance.
 * --------------------------------------------------------------------------------------------- */

/**
 * A run a section asks for, by offsets from its start: what it must do for the fight, and the tile the
 * example does it on, one of several that do. `swing`: the next attack, clicked and due.
 * - `stand`: be seen by Olm as he acts on `acts`, so he makes the lap's one attack, and back in reach for
 *   the swing after it. `turn`: the run that comes next, for whether it can still be made from there.
 * - `turn`: be out of his sight as he acts on `acts`, facing `from`, so he turns `to` instead.
 */
export type LapRun = {
  readonly offset: number;
  readonly onto: MeleeTile;
  readonly acts: number;
  readonly swing: NextAttack;
  readonly checks: readonly string[];
  /** What the hold asks, where the lesson says it its own way. */
  readonly instruction?: string;
  /** The tile marked for it, where it is none of the method's own. */
  readonly mark?: SpecialTile;
} & (
  | { readonly kind: 'stand'; readonly next: { readonly offset: number; readonly acts: number } }
  | { readonly kind: 'turn'; readonly from: OlmHeadDirection; readonly to: OlmHeadDirection }
);
/** A run with a purpose of its lesson's own, judged by its own `aim`; `tickOf` gives a section offset's tick. */
interface AimedRun {
  readonly kind: 'aimed';
  readonly offset: number;
  readonly aim: (sample: Sample, wall: OlmWall, tickOf: (offset: number) => number) => GroundClickAim | NotApplicable;
}
export type Run = LapRun | AimedRun;

export const TO_PINKY = (offset: number, acts: number): LapRun => ({
  kind: 'turn',
  offset,
  onto: 'Pinky',
  acts,
  from: 'MIDDLE',
  to: 'RIGHT',
  // The next lap's opening swing.
  swing: { clickOn: acts + LAP.pinkyAttack, leavesOn: acts + LAP.pinkyAttack },
  checks: [CHECKS.turnToMelee],
});
const SETUP_RUNS: readonly Run[] = [TO_PINKY(SETUP.toPinky, SETUP.firstLap)];
export const TO_THUMB = (lap: number): LapRun => ({
  kind: 'stand',
  offset: lap + LAP.toThumb,
  onto: 'Thumb',
  acts: lap + LAP.olmAttack,
  swing: { clickOn: lap + LAP.thumbAttack, leavesOn: lap + LAP.thumbAttack },
  next: { offset: lap + LAP.toTurn, acts: lap + LAP.turnAttack },
  checks: [CHECKS.olmAttack, CHECKS.atHand, CHECKS.thumbAttack, CHECKS.inPlace],
});
export const TO_TURN: LapRun = {
  kind: 'turn',
  offset: LAP.toTurn,
  onto: 'Mage Mid / Turn',
  acts: LAP.turnAttack,
  from: 'RIGHT',
  to: 'MIDDLE',
  swing: { clickOn: LAP.turnAttack, leavesOn: LAP.dragAttack },
  checks: [CHECKS.turnToMiddle],
};

/** `run` in a lap that starts `by` ticks later. */
export const runLater = <Each extends LapRun>(run: Each, by: number): Each => ({
  ...run,
  offset: run.offset + by,
  acts: run.acts + by,
  swing: { clickOn: run.swing.clickOn + by, leavesOn: run.swing.leavesOn + by },
  ...(run.kind === 'stand' ? { next: { offset: run.next.offset + by, acts: run.next.acts + by } } : {}),
});

export type SectionKind = 'setup' | 'lap' | 'turn' | 'special';
/**
 * A section's runs, how many ticks earlier than the lap's its offsets count, and the attacks that walk
 * the player back to the hand, by the lap's offsets: each swings a tick after its click.
 */
export interface MeleePlan {
  readonly runs: readonly Run[];
  readonly shift: number;
  readonly walksBack?: readonly number[];
}
const SECTIONS: Readonly<Record<SectionKind, MeleePlan>> = {
  setup: { runs: SETUP_RUNS, shift: 0, walksBack: [SETUP.turnAttack] },
  lap: {
    runs: [TO_THUMB(0), TO_TURN, TO_PINKY(LAP.toPinky, LAP.nextLap)],
    shift: 0,
    walksBack: [LAP.turnAttack],
  },
  turn: { runs: [TO_TURN], shift: TURN_SPAN.from, walksBack: [LAP.turnAttack] },
  special: {
    runs: [TO_PINKY(LAP.toPinky, LAP.nextLap), TO_THUMB(LAP_TICKS)],
    shift: SPECIAL_SPAN.from,
  },
};

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;

const STAND_INSTRUCTION = 'Olm attacks next. Run along his hand toward the middle.';
export const TOO_FAR_TO_SWING = "You'd be too far from the melee hand to swing on time.";
/** Said of a click that is good for the swings, but from where the run after them cannot be made. */
export const TOO_FAR_TO_TURN = 'You can swing from there. Stand nearer the middle to make Olm turn next.';

const ON_CRYSTALS = "You'd still be on the crystals when they grow.";

const isMeleeAttack = (input: TakeInput) =>
  input.kind === 'action' && input.action.type === 'attackTarget' && input.action.targetId === OLM_PART_IDS.melee;

/**
 * Standing at the hand on `from`, some click for tick `run` gets the player out of Olm's sight, facing the
 * melee hand, before he acts on `acts`.
 */
export function canTurnFrom(facts: MoveFacts, wall: OlmWall, from: Tile, run: number, acts: number): boolean {
  const there: MoveFacts = { ...facts, tick: run - 1, from, walkHeld: false, onward: STILL };
  return someTileAnswers(there, {
    instruction: '',
    readsThrough: acts - 1,
    answeredBy: (move) => {
      const [x, y] = move.at(acts - 1);
      return isInOlmFov('RIGHT', wall, [x, y]) ? { accepted: false, reason: '' } : { accepted: true };
    },
  });
}

/** From where the learner stands at the lap's first swing after Olm's attack, a run on time can still turn him. */
export function canTurnNext(sample: Sample): boolean {
  const state = olmState(sample);
  const [x, y] = sample.state.playerPosition;
  const run = sample.tick + LAP.toTurn - LAP.thumbAttack;
  return state !== null && canTurnFrom(moveFactsOf(sample), state.side, [x, y], run, run + LAP.turnAttack - LAP.toTurn);
}

/**
 * Whether a learner on `from` as Olm, facing `facing`, uses his claw special on tick `cue` can still start a lap by running to the
 * hand on the tick after: seen as he attacks, in reach for the swing after it, and near enough to turn him next.
 */
export function canStartFrom(
  sample: Sample,
  wall: OlmWall,
  from: Tile,
  cue: number,
  facing: OlmHeadDirection,
): boolean {
  const reach = attackReach(sample, 'melee');
  if (reach === null) return false;
  const there: MoveFacts = { ...moveFactsOf(sample), tick: cue, from, walkHeld: false, onward: STILL };
  const swing = cue + LAP.thumbAttack;
  const move = projectGroundClick(there, { to: standardTile(wall, 'Thumb') }, [], swing - 1);
  if ('unknown' in move) return false;
  const [x, y] = move.at(cue + LAP.olmAttack - 1);
  const stand = move.at(swing - 1);
  return (
    isInOlmFov(facing, wall, [x, y]) &&
    reach.leavesFrom(stand, 1) &&
    canTurnFrom(there, wall, reach.after(stand, 1), cue + LAP.toTurn, cue + LAP.turnAttack)
  );
}

/** The run before Olm's one attack: seen by him as he acts, then back in reach for the swing after it. */
function standAim(
  sample: Sample,
  run: Extract<LapRun, { kind: 'stand' }>,
  tickOf: (offset: number) => number,
): GroundClickAim | undefined {
  const state = olmState(sample);
  const reach = attackReach(sample, 'melee');
  const wall = wallOf(sample);
  if (state === null || reach === null || wall === null) return undefined;
  const { side, headDirection: direction, cycleStep: step, shiftedAuto } = state;
  const facts = moveFactsOf(sample);
  const acts = tickOf(run.acts);
  const burst = pendingBurst(sample);
  const grows = sample.tick + (burst?.ticksRemaining ?? 0);
  const swing = { clickOn: tickOf(run.swing.clickOn), ticks: run.swing.leavesOn - run.swing.clickOn + 1 };
  const known = new Map<string, boolean>();
  return {
    instruction: run.instruction ?? STAND_INSTRUCTION,
    readsThrough: swing.clickOn - 1,
    checks: run.checks,
    marks: [run.mark === undefined ? standardTile(wall, run.onto) : specialTile(wall, run.mark)],
    answeredBy: (move) => {
      if (burst !== null && grows <= swing.clickOn) {
        const [x, y] = move.at(grows - 1);
        if (x === burst.x && y === burst.y) return { accepted: false, reason: ON_CRYSTALS };
      }
      // No attack is lost to a turn whichever way the last swing went: an auto reads no hit.
      if (!actHead(side, 'melee', { direction, step, shiftedAuto, hit: false }, move.at(acts - 1)).attacks) {
        return { accepted: false, reason: "Olm can't see you there. He'd turn instead of attacking." };
      }
      const from = move.at(swing.clickOn - 1);
      if (!reach.leavesFrom(from, swing.ticks)) {
        return { accepted: false, reason: TOO_FAR_TO_SWING };
      }
      const stand = reach.after(from, swing.ticks);
      const key = `${stand[0]},${stand[1]}`;
      const turnable =
        known.get(key) ?? canTurnFrom(facts, side, stand, tickOf(run.next.offset), tickOf(run.next.acts));
      known.set(key, turnable);
      return turnable ? { accepted: true } : { accepted: true, costs: TOO_FAR_TO_TURN };
    },
  };
}

/**
 * Guided's say on a 4:1 lesson, whose sections are each a setup, a lap or one of its halves (`sections`, by id):
 * an attack on the melee hand is not asked of a learner already attacking it, nor once it is down. A run
 * is judged by what Olm and the lance then do, by the encounter's and the engine's own rules: any click
 * that does it answers, an attack on the hand included, and the route's tile is the one marked.
 */
export function meleeGuidance(sections: Readonly<Record<string, SectionKind>>): Guidance {
  return planGuidance(({ sectionId }) => (sectionId in sections ? SECTIONS[sections[sectionId]] : undefined));
}

/** {@link meleeGuidance} for a lesson whose worlds have their steps on other offsets: `planOf` the beat's own. */
export function planGuidance(planOf: (beat: BeatContext) => MeleePlan | undefined): Guidance {
  const aimOf = (beat: BeatContext): GroundClickAim | NotApplicable | undefined => {
    const plan = planOf(beat);
    if (plan === undefined) return undefined;
    const { runs, shift } = plan;
    const run = runs.find((each) => each.offset - shift === beat.offset);
    const wall = wallOf(beat.sample);
    if (run === undefined || wall === null) return undefined;
    if (handDefeated(beat.sample, 'melee')) return { kind: 'not-applicable', reason: 'The melee hand is down.' };
    const tickOf = (offset: number) => tickOfOffset(beat, offset - shift);
    if (run.kind === 'aimed') return run.aim(beat.sample, wall, tickOf);
    if (run.kind === 'stand') return standAim(beat.sample, run, tickOf);
    if (headFacing(beat.sample) !== run.from) return { kind: 'not-applicable', reason: OFF_ROUTE_HOLD };
    // A run made well before the turn it is for leaves him another action first.
    const last = tickOf(run.acts);
    const between = Math.ceil((last - beat.sample.tick) / OLM_ACTS_EVERY) - 1;
    return headTurnAim(beat.sample, {
      acts: Array.from({ length: between + 1 }, (_, index) => last - (between - index) * OLM_ACTS_EVERY),
      to: [run.to],
      instruction: run.instruction ?? turnInstruction(run.from, run.to),
      checks: run.checks,
      marks: [standardTile(wall, run.onto)],
      hand: 'melee',
      next: { clickOn: tickOf(run.swing.clickOn), leavesOn: tickOf(run.swing.leavesOn) },
    });
  };
  return {
    targetName: (input) => (isMeleeAttack(input) ? OLM_PART_NAMES.melee : undefined),
    applies: ({ resolved, sample }) => {
      if (!isMeleeAttack(resolved)) return undefined;
      if (!partClickable(sample, 'melee')) return { kind: 'not-applicable', reason: 'The melee hand is down.' };
      if (attackingNow(sample, 'melee'))
        return { kind: 'satisfied', reason: "You're already attacking the melee hand." };
      return undefined;
    },
    groundClickAim: aimOf,
    otherAnswer: (beat) => {
      const { sample, resolved, offset } = beat;
      const plan = planOf(beat);
      const reach = attackReach(sample, 'melee');
      if (plan === undefined || reach === null) return undefined;
      const [x, y] = sample.state.playerPosition;
      const from: Tile = [x, y];
      if (isMeleeAttack(resolved)) {
        // The attack asked for, clicked with Ctrl held, only walks the player there slower.
        const { shift, walksBack } = plan;
        const ticks = walksBack?.includes(offset + shift) ? 2 : 1;
        return (input) => {
          if (!isMeleeAttack(input) || input.ctrl !== true) return undefined;
          return reach.leavesFrom(from, ticks, true)
            ? { accepted: true }
            : { accepted: false, reason: "With Ctrl held, you won't be back in time to swing." };
        };
      }
      const aim = aimOf(beat);
      if (aim === undefined || 'kind' in aim) return undefined;
      return (input) => {
        if (!isMeleeAttack(input)) return undefined;
        // An attack walks the player into the lance's reach and no farther.
        const at = (tick: number) => reach.after(from, tick - sample.tick, input.ctrl === true);
        return aim.answeredBy({ tellTick: sample.tick, from, to: from, ticks: [], at });
      };
    },
  };
}

/* ------------------------------------------------------------------------------------------------
 * Comparability.
 * --------------------------------------------------------------------------------------------- */

/** Where a lap has Olm's head facing, `at` ticks after the special step it starts on. */
export const lapFacing = (at: number): OlmHeadDirection =>
  ((at % LAP_TICKS) + LAP_TICKS) % LAP_TICKS < LAP.turnAttack ? 'RIGHT' : 'MIDDLE';

/** The ghost beside a learner on the way back into a lap: theirs while Olm faces as in the example's, `lapOffset` ticks into it. */
export function meleeLapComparability(
  /** Null before the example's lap has begun: his head follows wherever each of them waited. */
  lapOffset: (offset: number, world: number) => number | null,
): Comparability {
  return {
    diverged: () => null,
    matchAt: ({ sample, position, variation }) => {
      if (handDefeated(sample, 'melee')) return { kind: 'hidden', reason: 'The melee hand is down.' };
      const at = position === null ? null : lapOffset(position.offset, variation?.index ?? 0);
      return at === null || headFacing(sample) === lapFacing(at)
        ? { kind: 'aligned' }
        : { kind: 'reference', reason: OTHER_WAY };
    },
  };
}
const OTHER_WAY = 'Olm is facing a different direction than in the example.';

/** Where the clean route has Olm's head facing on the sample of `tick`. */
export function cleanFacing(tick: number): OlmHeadDirection {
  if (tick < FIRST_ACTION_TICK) return 'MIDDLE';
  if (tick < SETUP_ARRIVAL_TICK + SETUP.turnAttack) return 'RIGHT';
  if (tick < FIRST_LAP_TICK) return 'MIDDLE';
  return lapFacing(tick - FIRST_LAP_TICK);
}

/** The clean route swings its lance on the sample of `tick`. */
export function cleanSwing(tick: number): boolean {
  const setup = [SETUP.dragAttack, SETUP.secondThumbAttack].map((offset) => SETUP_ARRIVAL_TICK + offset);
  if (tick < FIRST_LAP_TICK) return setup.includes(tick);
  const lap = (tick - FIRST_LAP_TICK) % LAP_TICKS;
  return [LAP.pinkyAttack, LAP.thumbAttack, LAP.secondThumbAttack, LAP.dragAttack].includes(lap as 1 | 5 | 9 | 13);
}

/** Tiles two running ticks cover. */
const NEAR = 4;

/**
 * What the ghost shows of the clean route beside the learner's fight, read afresh on every sample. Olm's
 * facing is the method's rhythm: where it is not the route's, the example plays on as a reference only
 * until his head is back in step. Off the route for now (too far from where the example stands, or the
 * lance not ready for one of the route's attacks), it is hidden.
 */
export function meleeMatch(sample: Sample, aligned: { readonly tile: Tile } | null): ExampleMatch {
  if (handDefeated(sample, 'melee')) return { kind: 'hidden', reason: 'The melee hand is down.' };
  const facing = headFacing(sample);
  if (facing !== null && facing !== cleanFacing(sample.tick)) {
    return { kind: 'reference', reason: OTHER_WAY };
  }
  if (aligned !== null) {
    const [x, y] = sample.state.playerPosition;
    if (Math.max(Math.abs(x - aligned.tile[0]), Math.abs(y - aligned.tile[1])) > NEAR) {
      return { kind: 'hidden', reason: "You're too far from the example's tile." };
    }
  }
  if (cleanSwing(sample.tick + 1) && sample.state.playerNextAttackTick > sample.tick + 1) {
    return { kind: 'hidden', reason: "Your lance isn't ready for this attack." };
  }
  return { kind: 'aligned' };
}

export const MELEE_COMPARABILITY: Comparability = {
  diverged: () => null,
  matchAt: ({ sample, aligned }) => meleeMatch(sample, aligned),
};

/* ------------------------------------------------------------------------------------------------
 * Evidence.
 * --------------------------------------------------------------------------------------------- */

export const MELEE_EVIDENCE: readonly string[] = [
  'docs/encounters/great-olm-facts-spec.md#4-tick-cycle--head-turning',
  'docs/encounters/great-olm-facts-spec.md#combat-specials--phases',
  'docs/encounters/great-olm-policy.md',
  'src/encounters/greatOlm/controls.ts',
  'src/encounters/greatOlm/__tests__/soloMethods.test.ts',
  'src/data/tilePackPresets.ts',
  'src/training/content/great-olm/__tests__/meleeCycle.test.ts',
];
