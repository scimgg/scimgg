import { isInOlmFov, lateralOffset, type OlmHeadDirection } from '../../../encounters/greatOlm/constants';
import { moveFactsOf } from '../../groundClick';
import type {
  BeatApplicability,
  Comparability,
  CycleContext,
  CycleStudy,
  Goal,
  Guidance,
  Hazard,
  OffsetInput,
  Opportunity,
  Outcome,
  OutcomeObservation,
  Sample,
  Signal,
  Situation,
  TakeInput,
  TellContext,
  Tip,
} from '../../model';
import { someTileAnswers } from '../../stepMarks';
import { beforeOffset, decision, walkTo } from '../../tech';
import {
  attackingNow,
  attackPart,
  attackReach,
  clawSpecialHazard,
  HEAD_ATTACK_CHECK,
  HEAD_FACING,
  handDefeated,
  headAttacked,
  headAttackHazard,
  headFacing,
  headTurnAim,
  headTurned,
  OFF_ROUTE_HOLD,
  OLM_ACTS_EVERY,
  OLM_PART_IDS,
  OLM_PART_NAMES,
  type OlmWall,
  olm,
  partClickable,
  playerAttack,
  STYLE_INDEX,
  tickOfOffset,
  turnInstruction,
  wallOf,
} from './binding';
import { type MethodTile, runTo, standardTile } from './standardTiles';

/**
 * The solo 3:0 mage hand method, as the OSRS Wiki's Solo Standard tiles lay it out and the engine
 * plays it (facts spec, 4-Tick Cycle & Head Turning): a Sanguinesti staff cast at the mage hand on
 * each of Olm's actions, from Pinky (the hand's attack range pulls the player two tiles in), Mage Mid /
 * Turn, on the way back and from Pinky again, so his head turns every time instead of attacking. A first cast
 * that splashes leaves him facing the middle, and the next run goes by Mage Far. The tiles' third cast is from
 * Mage Back, the first out of his sight; ours is from farther on (`Third cast` in `standardTiles.ts`).
 *
 * Declared once here; the three lessons are made from it. `__tests__/mageCycle.test.ts` proves every
 * tick, tile, launch and turn below on the engine with the game's item stats, on both walls.
 */

/**
 * The pinned fights, found by an offline search over seeds 1 to 200 on both walls with the game's
 * item stats and pinned in `mageCycle.test.ts`: on 3002 the first cast (tick 8) hits on both walls,
 * so Olm turns across to the mage hand on tick 12; on 4 it splashes on both, so he stops in the middle.
 * The prefix is the same until then, so nothing the learner does before tick 8 changes the roll.
 */
export const MAGE_SEEDS = { hits: 3002, splashes: 4 } as const;

/** The first tick the claws can be clicked in Phase 1, and Olm's first action the tick after (binding test). */
export const CLAWS_RISE_ON = 7;
/** The second cast, from Mage Mid / Turn, and Olm's turn that shows whether the first one splashed. */
export const SECOND_CAST_ON = 12;

export const CAST_PROMPT = 'Attack the mage hand.';

/** A tile the method stands on, and what its lessons call it (`standardTiles.ts`). */
export type MageTile = MethodTile<'mage'>;
/** The casts a lesson judges, by the name a learner sees: which cast it is, never where it is made from. */
export const CASTS = {
  first: 'first cast',
  second: 'second cast',
  third: 'third cast',
  nextFirst: "next cycle's first cast",
  nextSecond: "next cycle's second cast",
} as const;
export const runOnto = (tile: MageTile) => runTo('mage', tile);
const sentence = (words: string) => `${words[0].toUpperCase()}${words.slice(1)}.`;
export const RUN_PROMPT = (tile: MageTile) => sentence(runOnto(tile));

export interface CastStep {
  readonly kind: 'cast';
  /** The spell leaves on this offset, wherever it is cast from. */
  readonly offset: number;
  readonly name: string;
  /** Its own prompt, where {@link CAST_PROMPT} would not say enough. */
  readonly prompt?: string;
  readonly practicedIn?: string;
  readonly practicedOn?: string;
}

/**
 * A run between casts. What it must do is have Olm turn as he next acts, on the offset after `by`
 * (`MageRoute.turns`); the example does it on `to`, one of many tiles that do.
 */
export interface MoveStep {
  readonly kind: 'move';
  readonly offset: number;
  readonly to: MageTile;
  /** The offset whose sample Olm reads the learner's tile from: the one before he acts. */
  readonly by: number;
  readonly prompt: string;
  /** The figure's line where the prompt is too long to stay up for its reading time. */
  readonly say?: string;
}

export interface TurnStep {
  readonly offset: number;
  readonly from: OlmHeadDirection;
  /** Null: any turn away from `from` (a turn that depends on whether the cast before it splashed). */
  readonly to: OlmHeadDirection | null;
  readonly name: string;
  /**
   * The turn across that a non-splash hit earns: if the learner's own cast splashed, Olm stopping in
   * the middle is the fight, not a miss.
   */
  readonly middleOnSplash?: true;
  readonly practicedIn?: string;
  readonly practicedOn?: string;
}

export interface MageRoute {
  readonly steps: readonly (CastStep | MoveStep)[];
  readonly turns: readonly TurnStep[];
}

/* ------------------------------------------------------------------------------------------------
 * The routes. Offsets count from each section's start sample.
 * --------------------------------------------------------------------------------------------- */

export const TO_MELEE = "Olm's turn toward the melee hand";
const TO_MAGE = "Olm's turn toward the mage hand";

/** From the claws rising (tick 7): the first cast from Pinky, the run to Mage Mid / Turn, the second cast. */
export const DRAG_ROUTE: MageRoute = {
  steps: [
    { kind: 'cast', offset: 1, name: CASTS.first },
    { kind: 'move', offset: 2, to: 'Mage Mid / Turn', by: 4, prompt: RUN_PROMPT('Mage Mid / Turn') },
    { kind: 'cast', offset: 5, name: CASTS.second },
  ],
  turns: [
    { offset: 1, from: 'MIDDLE', to: 'RIGHT', name: TO_MELEE },
    { offset: 5, from: 'RIGHT', to: 'LEFT', name: TO_MAGE, middleOnSplash: true },
  ],
};

export const DRAG_ID = 'olm-mage-drag';
/** The cast back at the start, dragged in as he turns: its timing alone, on the mage hand. */
export const TIMED = { practicedIn: 'olm-turn-timing', practicedOn: 'mage' } as const;
const practiced = <Step extends { readonly name: string }>(step: Step): Step => ({ ...step, practicedIn: DRAG_ID });

/** A whole cycle from the claws rising: four casts on Olm's four actions, the fourth the next cycle's first. */
export const CYCLE_ROUTE: MageRoute = {
  steps: [
    ...DRAG_ROUTE.steps.map((step) => (step.kind === 'cast' ? practiced(step) : step)),
    { kind: 'move', offset: 6, to: 'Third cast', by: 8, prompt: RUN_PROMPT('Third cast') },
    { kind: 'cast', offset: 9, name: CASTS.third },
    { kind: 'move', offset: 10, to: 'Pinky', by: 12, prompt: RUN_PROMPT('Pinky') },
    { kind: 'cast', offset: 13, name: CASTS.nextFirst, ...TIMED },
  ],
  turns: [
    ...DRAG_ROUTE.turns.map(practiced),
    { offset: 9, from: 'LEFT', to: 'MIDDLE', name: "Olm's turn back to the middle" },
    { offset: 13, from: 'MIDDLE', to: 'RIGHT', name: "Olm's next turn toward the melee hand", ...TIMED },
  ],
};

/**
 * The whole 3:0 cycle to study in the cycle lesson's Watch: one mark for each cast, on `CYCLE_ROUTE`'s
 * offsets. Olm turns on the tick of every cast, so the cast's mark says that too. Twelve ticks a cycle;
 * the cast on 13 is the next one's first (`mageCycle.test.ts` pins every cast, tile and turn on both walls).
 */
export const CYCLE_STUDY: CycleStudy = {
  lengthTicks: 12,
  marks: [
    {
      offset: 1,
      tag: 'Cast & run',
      label: 'First cast, from the start',
      observation: `Your cast drags you closer. Olm turns toward the melee hand. ${RUN_PROMPT('Mage Mid / Turn')}`,
    },
    {
      offset: 5,
      tag: 'Cast & run',
      label: 'Second cast',
      observation: `Olm turns toward the mage hand. ${RUN_PROMPT('Third cast')}`,
    },
    {
      offset: 9,
      tag: 'Cast & run',
      label: 'Third cast',
      observation: `Olm turns to the middle. ${RUN_PROMPT('Pinky')}`,
    },
    {
      offset: 13,
      tag: 'Repeat',
      label: 'Repeat: first cast',
      observation: 'Olm turns toward the melee hand again. Start another cycle.',
      repeat: true,
    },
  ],
};

/** Where Olm faced after the second cast: across to the mage hand (the first cast hit), or the middle (it splashed). */
export type ReadBranch = 'across' | 'middle';

const BACK_TO_MIDDLE = "Olm's turn back to the middle";
/** The read's prompt after a splash: what the turn showed, then the run it asks for. */
const MAGE_FAR_PROMPT = `Your spell splashed. ${RUN_PROMPT('Mage Far')}`;

/**
 * From Olm's turn on the second cast (tick 12), each way to the same next cast on tick 24. Across: the
 * rest of the cycle and the next cycle's second cast. Middle: Mage Far makes him turn to the mage hand,
 * the run back toward Pinky then turns him to the middle while you cast on the way, and Pinky turns him to
 * the melee hand.
 */
export const READ_ROUTES: Readonly<Record<ReadBranch, MageRoute>> = {
  across: {
    steps: [
      {
        kind: 'move',
        offset: 1,
        to: 'Third cast',
        by: 3,
        prompt: 'Your spell hit. Run back toward the start and cast on the way.',
        say: 'Your first spell hit. Keep going.',
      },
      { kind: 'cast', offset: 4, name: CASTS.third },
      { kind: 'move', offset: 5, to: 'Pinky', by: 7, prompt: RUN_PROMPT('Pinky') },
      { kind: 'cast', offset: 8, name: CASTS.nextFirst },
      {
        kind: 'move',
        offset: 9,
        to: 'Mage Mid / Turn',
        by: 11,
        prompt: RUN_PROMPT('Mage Mid / Turn'),
      },
      { kind: 'cast', offset: 12, name: CASTS.nextSecond },
    ],
    turns: [
      { offset: 4, from: 'LEFT', to: 'MIDDLE', name: BACK_TO_MIDDLE },
      { offset: 8, from: 'MIDDLE', to: 'RIGHT', name: TO_MELEE },
      // Across or to the middle, as the cast from Pinky hit or splashed: either keeps him from attacking.
      { offset: 12, from: 'RIGHT', to: null, name: "Olm's turn away from the melee hand" },
    ],
  },
  middle: {
    steps: [
      {
        kind: 'move',
        offset: 1,
        to: 'Mage Far',
        by: 3,
        prompt: MAGE_FAR_PROMPT,
        say: 'Your first spell splashed. Run farther.',
      },
      {
        kind: 'move',
        offset: 4,
        to: 'Third cast',
        by: 7,
        prompt: 'Skip this cast. Run back toward the start, then cast.',
        say: 'Skip this cast. Run back.',
      },
      { kind: 'cast', offset: 8, name: CASTS.third },
      { kind: 'move', offset: 9, to: 'Pinky', by: 11, prompt: RUN_PROMPT('Pinky') },
      { kind: 'cast', offset: 12, name: CASTS.nextFirst },
    ],
    turns: [
      { offset: 4, from: 'MIDDLE', to: 'LEFT', name: TO_MAGE },
      { offset: 8, from: 'LEFT', to: 'MIDDLE', name: BACK_TO_MIDDLE },
      { offset: 12, from: 'MIDDLE', to: 'RIGHT', name: "Olm's next turn toward the melee hand" },
    ],
  },
};

type Step = MageRoute['steps'][number];
const later = <Each extends Step | TurnStep>(each: Each, by: number): Each =>
  'by' in each
    ? { ...each, offset: each.offset + by, by: each.by + by }
    : ({ ...each, offset: each.offset + by } as Each);
/** `route`, `by` offsets later (earlier when negative). */
export const shiftedRoute = ({ steps, turns }: MageRoute, by: number): MageRoute => ({
  steps: steps.map((step) => later(step, by)),
  turns: turns.map((turn) => later(turn, by)),
});

export const CYCLE_ID = 'olm-mage-cycle';
const AFTER_SPLASH = shiftedRoute(READ_ROUTES.middle, SECOND_CAST_ON - CLAWS_RISE_ON);
/**
 * The lap whose first cast splashes, from the claws rising: the opening, Olm stopping in the middle because nothing
 * hurt the hand, and the way round by Mage Far to the next lap's first cast.
 */
export const SPLASH_ROUTE: MageRoute = {
  steps: [
    ...DRAG_ROUTE.steps.map((step) => (step.kind === 'cast' ? practiced(step) : step)),
    ...AFTER_SPLASH.steps.map((step) => (step.kind === 'cast' ? { ...step, practicedIn: CYCLE_ID } : step)),
  ],
  turns: [
    practiced(DRAG_ROUTE.turns[0]),
    practiced({ offset: 5, from: 'RIGHT', to: 'MIDDLE', name: 'Olm stopping in the middle' }),
    ...AFTER_SPLASH.turns,
  ],
};
/** Olm's action the run farther is for: he attacks on it whoever stayed in his sight. */
const RAN_FARTHER_ON = SPLASH_ROUTE.turns[2].offset;

/** Where the head faces from the second cast on, four ticks at a time (`facingOn`). */
const READ_FACINGS: Readonly<Record<ReadBranch, readonly OlmHeadDirection[]>> = {
  across: ['LEFT', 'MIDDLE', 'RIGHT'],
  middle: ['MIDDLE', 'LEFT', 'MIDDLE'],
};

/* ------------------------------------------------------------------------------------------------
 * The examples.
 * --------------------------------------------------------------------------------------------- */

/**
 * `route` on `wall` as the example plays it: every input a decision. A cast and the run a tick after
 * it are too close for two lines over the figure's head, so the cast's line names both, or leaves it to the run's own
 * where that has one: what Olm's turn on the cast showed.
 */
export function routeExample(route: MageRoute, wall: OlmWall): OffsetInput[] {
  return route.steps.map((step, index) => {
    if (step.kind === 'cast') {
      const { prompt = CAST_PROMPT } = step;
      const next = route.steps[index + 1];
      const both = next?.kind === 'move' && next.offset === step.offset + 1;
      if (both && next.say !== undefined) return decision(prompt, beforeOffset(step.offset, attackPart('mage')), null);
      return both
        ? decision(prompt, beforeOffset(step.offset, attackPart('mage')), 'Click the mage hand. Run as you cast.')
        : decision(prompt, beforeOffset(step.offset, attackPart('mage')));
    }
    const previous = route.steps[index - 1];
    const input = beforeOffset(step.offset, walkTo(standardTile(wall, step.to)));
    return step.say === undefined && previous?.kind === 'cast' && previous.offset === step.offset - 1
      ? decision(step.prompt, input, null)
      : decision(step.prompt, input, step.say);
  });
}

/* ------------------------------------------------------------------------------------------------
 * The situations and worlds.
 * --------------------------------------------------------------------------------------------- */

/** Phase 1 on `wall` from the run's start, the learner at the start, with the first cast's roll a hit or a splash. */
export function openingSituation(
  wall: OlmWall,
  { fov = false, firstCast = 'hits' }: { readonly fov?: boolean; readonly firstCast?: keyof typeof MAGE_SEEDS } = {},
): Situation {
  return olm.methodSituation({ wall, style: 'mage', seed: MAGE_SEEDS[firstCast], throughTick: 3, fov });
}

export const WALL_NAMES: Readonly<Record<OlmWall, string>> = { east: 'East wall', west: 'West wall' };

/** The Sanguinesti staff's range, 7 tiles, and the 2 more every weapon gets on Longrange (`getEffectiveCombatParams`). */
const STAFF_RANGE_SOURCE = 'docs/research/sanguinesti-staff.md';

/** The committed facts every 3:0 lesson relies on. */
export const MAGE_EVIDENCE = [
  STAFF_RANGE_SOURCE,
  'src/core/combat/weaponCombatData.ts',
  'docs/encounters/great-olm-facts-spec.md#4-tick-cycle--head-turning',
  'docs/encounters/great-olm-facts-spec.md#combat-specials--phases',
  'docs/encounters/great-olm-policy.md',
  'src/encounters/greatOlm/__tests__/soloMethods.test.ts',
  'src/encounters/greatOlm/__tests__/cycleAndTurning.test.ts',
  'src/encounters/greatOlm/__tests__/runStartSetup.test.ts',
  'src/data/tilePackPresets.ts',
  'src/data/playerPresets.ts',
  'src/training/content/great-olm/__tests__/mageCycle.test.ts',
] as const;

/* ------------------------------------------------------------------------------------------------
 * Starts.
 * --------------------------------------------------------------------------------------------- */

/** The mage hand rising: the first sample it can be clicked. */
export const handRises: Opportunity = olm.partBecomesClickable('mage', 5);

/** The mage hand dying: there is nothing left to cast at, so a lap it cuts short is neither a pass nor a miss. */
export const mageHandFalls: Signal = {
  name: 'the mage hand falling',
  matches: (sample) => handDefeated(sample, 'mage'),
};

/* ------------------------------------------------------------------------------------------------
 * Checks.
 * --------------------------------------------------------------------------------------------- */

const PASS: OutcomeObservation = { passed: true };
/** A Magic attack launched at the mage hand on the cast's offset, wherever it was made from. A splash is a cast. */
export function castCheck(sample: Sample, advice: string): OutcomeObservation {
  if (playerAttack(sample, 'mage', 'magic')) return PASS;
  const other = (['melee', 'head'] as const).find((part) => playerAttack(sample, part));
  if (other !== undefined) {
    return { passed: false, reason: `Click the mage hand, not ${OLM_PART_NAMES[other]}.`, untipped: true };
  }
  const { playerPosition } = sample.state;
  if (attackingNow(sample, 'mage') && attackReach(sample, 'mage')?.inReach(playerPosition) === false) {
    return {
      passed: false,
      reason: 'You were too far away to cast on time. Stay closer to the mage hand.',
      untipped: true,
    };
  }
  return { passed: false, reason: `You didn't cast on time.${advice}` };
}

/** The lesson a step's check is practiced in alone, where it names one. */
const practiceOf = ({ practicedIn, practicedOn }: Pick<CastStep, 'practicedIn' | 'practicedOn'>) => ({
  ...(practicedIn === undefined ? {} : { practicedIn }),
  ...(practicedOn === undefined ? {} : { practicedOn }),
});

function castOutcome(step: CastStep, advice: string): Outcome {
  return {
    name: step.name,
    ...practiceOf(step),
    observe: (sample, cycle) => (cycle.offset === step.offset ? castCheck(sample, advice) : null),
  };
}

/** What a missed cast says to do where no tip of the lesson's does. */
export const CAST_ADVICE = ' Click the mage hand every four ticks.';

/**
 * The learner's own cast at the mage hand splashed since the cycle began: a 0 from their attack, which a
 * hit never deals (an accurate roll of 0 is raised to 1). Read on the turn's live sample: the first
 * cast lands on the tick Olm turns (`mageCycle.test.ts`).
 */
function castSplashedSince(sample: Sample, cycle: CycleContext): boolean {
  return sample.state.damageHistory.some(
    (hit) =>
      hit.source === 'PlayerAttack' &&
      hit.targetId === OLM_PART_IDS.mage &&
      hit.effectiveDamage === 0 &&
      hit.tick > cycle.start.tick &&
      hit.tick <= sample.tick,
  );
}

export function turnCheck(
  turn: Pick<TurnStep, 'from' | 'to' | 'middleOnSplash'>,
  sample: Sample,
  cycle: CycleContext,
): OutcomeObservation {
  const turned = headTurned(sample);
  if (turned !== null && turned.from === turn.from) {
    if (turn.to === null ? turned.to !== turn.from : turned.to === turn.to) return PASS;
    if (turn.middleOnSplash === true && turned.to === 'MIDDLE' && castSplashedSince(sample, cycle)) return PASS;
  }
  if (headAttacked(sample)) return { passed: false, reason: 'Olm attacked instead of turning.' };
  if (turned !== null) return { passed: false, reason: `Olm turned ${HEAD_FACING[turned.to].words} instead.` };
  return {
    passed: false,
    reason: turn.to === null ? "Olm didn't turn." : `Olm didn't turn ${HEAD_FACING[turn.to].words}.`,
  };
}

function turnOutcome(turn: TurnStep): Outcome {
  return {
    name: turn.name,
    ...practiceOf(turn),
    observe: (sample, cycle) => (cycle.offset === turn.offset ? turnCheck(turn, sample, cycle) : null),
  };
}

/**
 * A cast on this sample from further than the staff reaches on Accurate: it was on Longrange, which reached
 * the hand from there, so the cast did not drag the learner in as the method needs.
 */
export function castUndragged(sample: Sample): boolean {
  if (!playerAttack(sample, 'mage', 'magic')) return false;
  return attackReach(sample, 'mage', STYLE_INDEX.mage)?.inReach(sample.state.playerPosition) === false;
}

export const NO_DRAG = "On Longrange, your cast didn't drag you closer. Keep your staff on Accurate.";
/** Olm acts, and a cast leaves, every four ticks. */
const CAST_TICKS = 4;

/** Olm's attacks, which only a lesson whose tip answers them says with it (`tipped`). */
function attackHazard(tipped: (sample: Sample, cycle: CycleContext) => boolean = () => false): Hazard {
  const hazard = headAttackHazard();
  /** The offset of each cycle's latest cast that did not drag the learner in, by the cycle's own start sample. */
  const undragged = new WeakMap<Sample, number>();
  return {
    ...hazard,
    observe: (sample, cycle) => {
      if (castUndragged(sample)) undragged.set(cycle.start, cycle.offset);
      const seen = hazard.observe(sample, cycle);
      // The run after that cast started two tiles short.
      if (typeof seen === 'string' && undragged.get(cycle.start) === cycle.offset - CAST_TICKS) {
        return { reason: `${seen} ${NO_DRAG}`, untipped: true };
      }
      if (typeof seen !== 'string' || tipped(sample, cycle)) return seen;
      return { reason: seen, untipped: true };
    },
  };
}

/**
 * `route`'s goal through `within` ticks: each cast on its tick, each turn, and no attack or special from
 * Olm. Nothing asks where the learner stood: his turns say whether that worked. `castAdvice`: the lesson
 * has no tip for a cast missed, so the miss says what to do.
 */
export function routeGoal(
  route: MageRoute,
  options: {
    readonly within: number;
    readonly timeout: string;
    readonly castAdvice?: true;
    /** Which of Olm's attacks the lesson's tip answers. */
    readonly tipped?: (sample: Sample, cycle: CycleContext) => boolean;
  },
): Goal {
  const advice = options.castAdvice === true ? CAST_ADVICE : '';
  return {
    expect: [
      ...route.steps.flatMap((step) => (step.kind === 'cast' ? [castOutcome(step, advice)] : [])),
      ...route.turns.map(turnOutcome),
    ],
    avoid: [attackHazard(options.tipped), clawSpecialHazard],
    checkpoints: [],
    within: options.within,
    timeout: options.timeout,
  };
}

const castsOf = (route: MageRoute) => route.steps.filter((step): step is CastStep => step.kind === 'cast');

/** The splash lesson's goal: its tip is about the run farther, so it answers the attack on whoever did not make it. */
export const splashGoal = (): Goal =>
  routeGoal(SPLASH_ROUTE, {
    within: SPLASH_ROUTE.turns[SPLASH_ROUTE.turns.length - 1].offset,
    timeout: 'The cycle did not finish.',
    castAdvice: true,
    tipped: (_sample, { offset }) => offset === RAN_FARTHER_ON,
  });

/* ------------------------------------------------------------------------------------------------
 * Tips.
 * --------------------------------------------------------------------------------------------- */

/** The runs after each cast, in the cycle's order. */
const RUN_ORDER: readonly MageTile[] = ['Mage Mid / Turn', 'Third cast', 'Pinky'];

/**
 * The cast rhythm as a rule, for the opening and the cycle: counted from the tick the mage hand can
 * first be clicked (its own `targetableFromTick`, fixed by the rise), click it then and every four
 * ticks after, and click the next tile of the cycle the tick after each cast lands. Nothing of what
 * Olm does is read.
 */
export const CAST_RHYTHM_TIP: Tip = {
  text: 'Cast every four ticks. Run right after each cast.',
  checks: castsOf(CYCLE_ROUTE).map((step) => step.name),
  decisions: [CAST_PROMPT, ...CYCLE_ROUTE.steps.flatMap((step) => (step.kind === 'move' ? [step.prompt] : []))],
  follow: (sample) => {
    const wall = wallOf(sample);
    const rise = sample.state.npcs.find((npc) => npc.id === OLM_PART_IDS.mage)?.targetableFromTick;
    if (wall === null || rise === undefined) return [];
    const since = sample.tick - rise;
    if (since < 0) return [];
    if (since % 4 === 0) return [attackPart('mage')];
    if (since % 4 === 1) return [walkTo(standardTile(wall, RUN_ORDER[Math.floor(since / 4) % RUN_ORDER.length]))];
    return [];
  },
};

/** The read as a rule: past the middle from the second cast and seen by Olm as he faces the middle, run to Mage Far. */
export const MAGE_FAR_TIP: Tip = {
  text: 'If Olm stops in the middle, your first spell splashed. Run farther.',
  checks: [HEAD_ATTACK_CHECK],
  decisions: [MAGE_FAR_PROMPT],
  follow: (sample) => {
    const wall = wallOf(sample);
    if (wall === null || headFacing(sample) !== 'MIDDLE') return [];
    const { playerPosition } = sample.state;
    if (lateralOffset(wall, playerPosition[1]) >= 0 || !isInOlmFov('MIDDLE', wall, playerPosition)) return [];
    return [walkTo(standardTile(wall, 'Mage Far'))];
  },
};

/* ------------------------------------------------------------------------------------------------
 * Guidance and comparability.
 * --------------------------------------------------------------------------------------------- */

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;
type MageAim = ReturnType<typeof headTurnAim>;

/**
 * Each section's route, by offsets from its start. A lesson of set worlds reads the world; one whose own rolls
 * decide the way reads the tell, and its route may then differ from the example's.
 */
export type MageRouteOf = (sectionId: string, tell: TellContext) => MageRoute;

/** Each section's route in a world of the lesson, and the way that world goes after the second cast. */
export interface MageWorldRoutes {
  readonly routeOf: MageRouteOf;
  readonly branch: ReadBranch;
}

/** The route for a beat, or why it does not fit the learner's fight: his head is not where his next turn is from. */
function routeFor(routeOf: MageRouteOf, beat: TellContext): MageRoute | NotApplicable {
  const route = routeOf(beat.sectionId, beat);
  const next = route.turns.find(({ offset }) => offset >= beat.offset);
  if (next !== undefined && next.offset < beat.offset + OLM_ACTS_EVERY && headFacing(beat.sample) !== next.from) {
    return { kind: 'not-applicable', reason: OFF_ROUTE_HOLD };
  }
  return route;
}

const isMageClick = (input: TakeInput) =>
  input.kind === 'action' && input.action.type === 'attackTarget' && input.action.targetId === OLM_PART_IDS.mage;

/** Said where Olm acts once more, on where the learner already stands, before the turn this run is for: no cast comes first. */
const SKIP_CAST = 'Skip this cast. Run back toward the start while Olm faces the mage hand.';
/** The run after a splash: why he stopped there, and what to do about it. */
const RUN_FARTHER = 'Your first spell splashed, so Olm stopped in the middle. Run farther, out of his sight.';
/** The run the third cast is made on. */
const CAST_ON_THE_WAY = "Olm can't see back past the middle. Run toward the start and cast on the way.";

/** Every way `turn` may end: any but the way he faces, or across, or the middle where a splash stops him there. */
function endsOf(turn: TurnStep): readonly OlmHeadDirection[] {
  if (turn.to === null) return (['LEFT', 'MIDDLE', 'RIGHT'] as const).filter((each) => each !== turn.from);
  return turn.middleOnSplash === true ? [turn.to, 'MIDDLE'] : [turn.to];
}

/**
 * Guided's say on the 3:0 lessons. Before each decision the tell must show Olm's head where the
 * route has it, and where it does not, Guided says so rather than ask for a run that no longer keeps him
 * from attacking. A cast is not asked of a learner already attacking the mage hand. A run is judged by
 * what it has Olm do as he next acts, by his own rule (`headTurnAim`): any tile he turns for answers, and
 * the route's is the one marked. Where the learner's route is not the example's (their own cast splashed),
 * a cast waits for the offset it is due on and a run the example does not make is asked for all the same.
 */
export function mageGuidance(routeOf: MageRouteOf): Guidance {
  const runAim = (
    tell: TellContext,
  ): { readonly step: MoveStep; readonly aim: MageAim } | NotApplicable | undefined => {
    const route = routeFor(routeOf, tell);
    if ('kind' in route) return route;
    const step = route.steps.find((each): each is MoveStep => each.kind === 'move' && each.offset === tell.offset);
    const wall = wallOf(tell.sample);
    if (step === undefined || wall === null) return undefined;
    const acts = route.turns.filter((each) => each.offset >= tell.offset && each.offset <= step.by + 1);
    const turn = acts[acts.length - 1];
    const turnsOn = tickOfOffset(tell, turn.offset);
    const instruction =
      step.to === 'Third cast'
        ? CAST_ON_THE_WAY
        : step.to === 'Mage Far'
          ? RUN_FARTHER
          : turnInstruction(turn.from, turn.to);
    const aim = headTurnAim(tell.sample, {
      acts: acts.map((each) => tickOfOffset(tell, each.offset)),
      to: endsOf(turn),
      instruction: acts.length > 1 ? SKIP_CAST : instruction,
      checks: [turn.name],
      marks: [standardTile(wall, step.to)],
      hand: 'mage',
      // The cast that comes with the turn, where the route makes one.
      ...(route.steps.some((each) => each.kind === 'cast' && each.offset === turn.offset)
        ? { next: { clickOn: turnsOn, leavesOn: turnsOn } }
        : {}),
    });
    // The cast can come before the run is over: the marker stays on the tile named, not where they are by then.
    if (!('kind' in aim) && step.to === 'Third cast') return { step, aim: { ...aim, cutShort: true } };
    // Nothing in reach turns him, and the cast that should have brought them nearer is why.
    if (!('kind' in aim) && castUndragged(tell.sample) && !someTileAnswers(moveFactsOf(tell.sample), aim)) {
      return { kind: 'not-applicable', reason: NO_DRAG };
    }
    return { step, aim };
  };
  return {
    targetName: (input) => (isMageClick(input) ? OLM_PART_NAMES.mage : undefined),
    applies: (beat) => {
      if (!isMageClick(beat.resolved)) return undefined;
      const { sample } = beat;
      if (!partClickable(sample, 'mage'))
        return { kind: 'not-applicable', reason: "The mage hand can't be attacked now." };
      const route = routeFor(routeOf, beat);
      if ('kind' in route) return route;
      if (!route.steps.some((step) => step.kind === 'cast' && step.offset === beat.offset)) return { kind: 'later' };
      if (attackingNow(sample, 'mage')) return { kind: 'satisfied', reason: "You're already attacking the mage hand." };
      return undefined;
    },
    groundClickAim: (beat) => {
      const run = runAim(beat);
      // A run the learner's own route has not: they went the other way round from the example's.
      if (run === undefined) return { kind: 'not-applicable', reason: OFF_ROUTE_HOLD };
      return 'kind' in run ? run : run.aim;
    },
    unmarkedGroundClick: (tell) => {
      const run = runAim(tell);
      return run === undefined || 'kind' in run ? undefined : { prompt: run.step.prompt, aim: run.aim };
    },
  };
}

/** A lesson's one route on either wall, and the way its first cast has Olm go. */
export function openingRoutes(route: MageRoute, branch: ReadBranch = 'across'): MageWorldRoutes {
  return { routeOf: () => route, branch };
}

/**
 * Where the head faces on `tick` in a fight that plays `branch` from the second cast: the middle until
 * the first action (tick 8), the melee hand until the second cast, then each way's turns. The across
 * way's turn on tick 24 is the pinned seed's (its cast from Pinky hits).
 */
export function facingOn(branch: ReadBranch, tick: number): OlmHeadDirection {
  if (tick < CLAWS_RISE_ON + 1) return 'MIDDLE';
  if (tick < SECOND_CAST_ON) return 'RIGHT';
  const third = Math.floor((tick - SECOND_CAST_ON) / 4);
  return third < 3 ? READ_FACINGS[branch][third] : branch === 'across' ? 'LEFT' : 'RIGHT';
}

export const OFF_ROUTE = 'Olm is facing a different direction than in the example.';

/**
 * The ghost beside the learner's fight: Olm's head follows the player, so the example's route is the
 * learner's only while his head faces where it faced in the example. Read afresh on every sample.
 */
export function facingComparability(routes: MageWorldRoutes): Comparability {
  return {
    diverged: () => null,
    matchAt: (context) =>
      headFacing(context.sample) === facingOn(routes.branch, context.sample.tick)
        ? { kind: 'aligned' }
        : { kind: 'reference', reason: OFF_ROUTE },
  };
}

/* ------------------------------------------------------------------------------------------------
 * Takes for the controls: a world's example edited by step (its offset and whether it is a cast or a
 * run), never by a prompt's words.
 * --------------------------------------------------------------------------------------------- */

type Which = 'cast' | 'move';
const kindOf = (input: OffsetInput): Which => (input.input.kind === 'walk' ? 'move' : 'cast');

/** `inputs` with the `which` input at `offset` made `by` ticks later. */
export function retimed(inputs: readonly OffsetInput[], offset: number, which: Which, by = 1): OffsetInput[] {
  return inputs.map((each) =>
    each.beforeOffset === offset && kindOf(each) === which ? { ...each, beforeOffset: offset + by } : each,
  );
}

/** `inputs` with the `which` input at `offset` replaced by `input`, or dropped for null. */
export function replaced(
  inputs: readonly OffsetInput[],
  offset: number,
  which: Which,
  input: TakeInput | null,
): OffsetInput[] {
  return inputs.flatMap((each) => {
    if (each.beforeOffset !== offset || kindOf(each) !== which) return [each];
    return input === null ? [] : [{ ...each, input }];
  });
}

/** `inputs` with `input` added at `offset`, after what is there. */
export function added(inputs: readonly OffsetInput[], offset: number, input: TakeInput): OffsetInput[] {
  return [
    ...inputs.filter((each) => each.beforeOffset <= offset),
    beforeOffset(offset, input),
    ...inputs.filter((each) => each.beforeOffset > offset),
  ];
}
