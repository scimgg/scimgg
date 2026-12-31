import { isOlmMainFloorTile, OLM_CYCLE_STEP, type OlmHeadDirection } from '../../../encounters/greatOlm/constants';
import { type MoveFacts, moveFactsOf, projectGroundClick, projectNoInput, STILL } from '../../groundClick';
import type {
  BeatContext,
  Comparability,
  CycleContext,
  CycleStudy,
  Goal,
  GroundClickAim,
  GroundClickAnswer,
  Guidance,
  Hazard,
  LapPart,
  LapPlace,
  LapSign,
  OffsetInput,
  Opportunity,
  Outcome,
  Sample,
  Situation,
  TakeInput,
  Tech,
  Tile,
} from '../../model';
import { GROUND_CLICK_REACH } from '../../stepMarks';
import { beforeOffset, beforeTick, decision, walkTo } from '../../tech';
import {
  type AttackReach,
  actHead,
  attackingNow,
  attackPart,
  attackReach,
  clawSpecial,
  clawSpecialHazard,
  type HeadAhead,
  handDefeated,
  headAttacked,
  headAttackHazard,
  headFacing,
  OLM_ACTS_EVERY,
  OLM_PART_IDS,
  OLM_PART_NAMES,
  type OlmWall,
  olm,
  olmState,
  partClickable,
  playerAttack,
  STYLE_INDEX,
  tickOfOffset,
  wallOf,
} from './binding';
import { CAST_PROMPT, castCheck, castUndragged, mageHandFalls, OFF_ROUTE, WALL_NAMES } from './mageCycle';
import { inWords, ORDER_SIGNS, type ShadowTile, shadowPlaces, shadowTile } from './shadowTiles';

/**
 * The solo 5-tick method on the mage hand (facts spec, Solo Tumeken's shadow cycles): a cast every five
 * ticks against Olm's action every four, with a thrall out. West wall 12:0, twelve casts in 60 ticks; East
 * wall 8:1, eight casts in 40 and one attack let through. The wall alone decides which.
 *
 * One lap a wall, counted from its Longrange cast, offset 0, and each lesson is a span of it: the same
 * pinned fight, taken over later. The Longrange cast is ready the tick before Olm acts, with the learner out
 * of his sight: on Accurate it would drag them onto a row he sees. He acts on 1 and every fourth tick after,
 * and reads the tile the learner stood on a tick earlier. `__tests__/shadowCycle.test.ts` proves every cast,
 * tile and turn below on the engine, and `shadowAnswers.test.ts` tries other tiles.
 *
 * A cast from out of Accurate's reach drags the learner in. The turns need that of 2, PULL, 3 and 1 alone
 * (East: 1), which run and cast on one tick. TANK's drag is only the start of the run it is made before. Every
 * other cast is made where the staff already reaches, so no cast on the way back from past the middle drags.
 */

const ACCURATE = STYLE_INDEX.shadow;
/** Two tiles more range than Accurate, 10 against 8 (`getEffectiveCombatParams`). */
const LONGRANGE = 1;
const CAST_EVERY = 5;

/** The words of the two signs (`ORDER_SIGNS`). */
export type PartLabel = 'LR' | '2' | 'PULL' | '3' | '1' | 'TANK';

interface Said {
  readonly offset: number;
  /** What Guided asks, unless the learner's own fight has a better word. */
  readonly prompt: string;
  /** What the example's figure says; null for a cast the learner can see. */
  readonly say: string | null;
}
interface RunStep extends Said {
  readonly kind: 'run';
  readonly to: ShadowTile;
}
interface CastStep extends Said {
  readonly kind: 'cast';
  /** The special cast a part of the lap begins with: the part's word on the sign. */
  readonly part?: PartLabel;
}
interface StyleStep extends Said {
  readonly kind: 'style';
  readonly to: 'Accurate' | 'Longrange';
}
type Step = RunStep | CastStep | StyleStep;

export interface ShadowLap {
  readonly steps: readonly Step[];
  /** The next lap's Longrange cast, which this one ends on. */
  readonly longrange: number;
  /** The attack the method lets through; null for none. */
  readonly attack: number | null;
}

const run = (offset: number, to: ShadowTile, prompt = `Run ${inWords(to)}.`): RunStep => ({
  kind: 'run',
  offset,
  to,
  prompt,
  say: `${inWords(to)[0].toUpperCase()}${inWords(to).slice(1)}.`,
});
/** With nothing over the example's head: another line has the moment. */
const unsaid = (step: RunStep): RunStep => ({ ...step, say: null });
/** To a numbered tile, for the cast that drags the learner in from it. */
const runToDrag = (offset: number, to: '1' | '2' | '3') =>
  run(offset, to, `Run to tile ${to}, then attack the mage hand.`);
/** Past the middle after a drag, where he turns, and back at once: the cast is made on the way. */
const runPastAndBack = (offset: number): RunStep => ({
  ...run(offset, 'Past middle'),
  say: 'Past the middle, then back.',
});
const runBack = (offset: number) => unsaid(run(offset, 'Way back', `Olm turns now. Run ${inWords('Way back')}.`));
const cast = (offset: number, prompt = CAST_PROMPT, say: string | null = null): CastStep => ({
  kind: 'cast',
  offset,
  prompt,
  say,
});

/** The first cast of `part`, named by its word on the sign. */
const special = (
  offset: number,
  part: PartLabel,
  prompt = `${CAST_PROMPT} This is ${part}.`,
  say: string | null = null,
): CastStep => ({ ...cast(offset, prompt, say), part });

export const FIRST_LONGRANGE_PROMPT = 'Switch to Longrange. On Accurate, this cast would drag you into his sight.';
export const ACCURATE_PROMPT = 'Switch back to Accurate for the casts that drag you in.';
/** The cast before the attack the method lets through. */
export const TANK_PROMPT = 'Attack the mage hand. Olm attacks once after this: TANK.';
const toLongrange = (offset: number, prompt = 'Switch to Longrange for LR.'): StyleStep => ({
  kind: 'style',
  offset,
  to: 'Longrange',
  prompt,
  say: 'Longrange for LR.',
});
const toAccurate = (offset: number): StyleStep => ({
  kind: 'style',
  offset,
  to: 'Accurate',
  prompt: ACCURATE_PROMPT,
  say: 'Back to Accurate.',
});

export const SHADOW_LAPS: Readonly<Record<OlmWall, ShadowLap>> = {
  // LR - 2 - PULL - 3 - 1
  west: {
    longrange: 60,
    attack: null,
    steps: [
      toLongrange(-3, FIRST_LONGRANGE_PROMPT),
      special(0, 'LR'),
      unsaid(run(1, 'Past middle')),
      toAccurate(2),
      cast(5),
      run(6, 'Way back'),
      cast(10),
      run(11, 'blank'),
      runToDrag(13, '2'),
      special(15, '2'),
      runPastAndBack(16),
      runBack(17),
      cast(20),
      run(21, 'blank'),
      special(25, 'PULL', undefined, 'PULL.'),
      unsaid(run(26, 'Past middle')),
      cast(30),
      run(31, 'Way back'),
      cast(35),
      unsaid(run(36, 'blank')),
      runToDrag(37, '3'),
      special(40, '3'),
      // No farther yet: from the blank tile he turns straight past the middle on 45, and attacks on 49.
      run(41, 'Way back'),
      cast(45),
      run(46, 'blank'),
      runToDrag(49, '1'),
      special(50, '1'),
      runPastAndBack(51),
      runBack(53),
      cast(55),
      unsaid(run(56, 'blank')),
      toLongrange(58),
      special(60, 'LR'),
    ],
  },
  // 1 - LR - TANK
  east: {
    longrange: 40,
    attack: 17,
    steps: [
      toLongrange(-3, FIRST_LONGRANGE_PROMPT),
      special(0, 'LR'),
      unsaid(run(1, 'Past middle')),
      toAccurate(2),
      cast(5),
      run(6, 'Way back'),
      cast(10),
      run(11, 'LR'),
      special(15, 'TANK', TANK_PROMPT, 'TANK: Olm attacks once.'),
      unsaid(run(16, 'Past middle')),
      cast(20),
      run(21, 'Way back'),
      cast(25),
      run(26, 'LR'),
      runToDrag(29, '1'),
      special(30, '1'),
      runPastAndBack(31),
      runBack(33),
      cast(35),
      unsaid(run(37, 'LR')),
      toLongrange(38),
      special(40, 'LR'),
    ],
  },
};

/** One part of a lap as it is played: its special cast and the ordinary casts after it. */
interface PlayedPart {
  readonly label: PartLabel;
  /** The last run before its special cast, which is made for it. The lap's first part, set up before the lap, has none. */
  readonly setup: number;
  readonly special: number;
  readonly casts: readonly number[];
}

const lastOf = <T>(list: readonly T[], test: (each: T) => boolean): T | undefined => [...list].reverse().find(test);

/** `wall`'s parts in the order they are played, ending on the next lap's first. */
function playedParts(wall: OlmWall): readonly PlayedPart[] {
  const { steps } = SHADOW_LAPS[wall];
  const casts = steps.filter((step): step is CastStep => step.kind === 'cast');
  const specials = casts.flatMap((step) => (step.part === undefined ? [] : [{ label: step.part, at: step.offset }]));
  return specials.map(({ label, at }, index) => ({
    label,
    setup: lastOf(steps, (step) => step.kind === 'run' && step.offset < at)?.offset ?? Number.NEGATIVE_INFINITY,
    special: at,
    casts: casts
      .map((step) => step.offset)
      .filter((offset) => offset >= at && offset < (specials[index + 1]?.at ?? Number.POSITIVE_INFINITY)),
  }));
}
const PLAYED: Readonly<Record<OlmWall, readonly PlayedPart[]>> = {
  west: playedParts('west'),
  east: playedParts('east'),
};

/** The part whose casts `offset` falls among: what goes wrong there came of its latest cast. */
export const partAt = (wall: OlmWall, offset: number): PartLabel =>
  (lastOf(PLAYED[wall], (part) => part.special <= offset) ?? PLAYED[wall][0]).label;

/** Guided holds for what makes a part what it is: its special cast, the run made for it, and each switch of style. */
const heldFor = (wall: OlmWall, step: Step): boolean =>
  step.kind === 'style' || PLAYED[wall].some(({ setup, special: at }) => step.offset === setup || step.offset === at);

/** Olm acts on the tick after the Longrange cast and every fourth from there. */
const actsOn = (offset: number) => offset >= 1 && (offset - 1) % OLM_ACTS_EVERY === 0;

/**
 * The part of `wall`'s lap one lesson plays. `from`: the first tick it shows, with everything before it
 * played for the learner. `until`: the last it judges, an action of his that shows its last cast kept them unseen.
 */
export interface ShadowSpan {
  readonly wall: OlmWall;
  readonly from: number;
  readonly until: number;
}
/** From the setup's last run to his action after the next Longrange cast. */
export const wholeLap = (wall: OlmWall): ShadowSpan => ({
  wall,
  from: SETUP_FROM,
  until: SHADOW_LAPS[wall].longrange + 1,
});

const stepsOf = ({ wall, from, until }: ShadowSpan) =>
  SHADOW_LAPS[wall].steps.filter(({ offset }) => offset > from && offset < until);
const runsOf = (span: ShadowSpan) => stepsOf(span).filter((step): step is RunStep => step.kind === 'run');

/* ------------------------------------------------------------------------------------------------
 * The setup.
 * --------------------------------------------------------------------------------------------- */

/**
 * The setup is one walk, played in the seek and still under way when the learner takes over: from the
 * mage hand's side, out of Olm's sight as he first acts (tick 8), across the room to where the Longrange
 * cast is made, so he has turned to the middle by tick 12. Nothing is asked of the learner before that
 * cast, and nothing Olm does can go against one who waits for it (`shadowCycle.test.ts`, every seed).
 *
 * It is the shortest there is, so the hand has the most health left for the lap. On the East wall the turn
 * on the Longrange cast must be on one of his auto steps, 8 ticks apart from tick 8: from another, the
 * attack let through brings a claw special with it.
 */
const START: Readonly<Record<OlmWall, Tile>> = { west: [30, 38], east: [35, 50] };
const THRALL_ON = 5;
const WALK_ON = 8;
export const LONGRANGE_ON = 15;
/** The setup's walk is still under way: the learner sees it end, and has time to switch before the cast. */
export const SETUP_FROM = -5;

/**
 * The pinned fights, found by an offline search over seeds 1 to 400 with the game's item stats: the hand
 * outlives the lap with the most health to spare. Other seeds play the same lap (`shadowCycle.test.ts`).
 */
export const SHADOW_SEEDS: Readonly<Record<OlmWall, number>> = { west: 387, east: 55 };

/** Lasts 99 ticks at 99 Magic, past the end of the lap. Its hits come every four ticks once the learner attacks. */
const THRALL: TakeInput = { kind: 'action', action: { type: 'castThrall', spellName: 'Resurrect Greater Ghost' } };

const styleClick = (to: StyleStep['to']): TakeInput => ({
  kind: 'action',
  action: { type: 'attackStyleChange', index: to === 'Accurate' ? ACCURATE : LONGRANGE },
});
function inputOf(wall: OlmWall, step: Step): TakeInput {
  if (step.kind === 'run') return walkTo(shadowTile(wall, step.to));
  return step.kind === 'cast' ? attackPart('mage') : styleClick(step.to);
}

/** `span`'s fight, everything up to it played in the seek. `fov`: Olm's field of view is drawn on the floor. */
export function shadowSituation(
  { wall, from }: ShadowSpan,
  options: { readonly seed?: number; readonly fov?: boolean } = {},
): Situation {
  return olm.methodSituation({
    wall,
    style: 'shadow',
    seed: options.seed ?? SHADOW_SEEDS[wall],
    start: START[wall],
    prefix: [
      beforeTick(THRALL_ON, THRALL),
      beforeTick(WALK_ON, walkTo(shadowTile(wall, wall === 'west' ? 'blank' : 'LR'))),
      ...SHADOW_LAPS[wall].steps
        .filter(({ offset }) => offset < from)
        .map((step) => beforeTick(LONGRANGE_ON + step.offset, inputOf(wall, step))),
    ],
    throughTick: LONGRANGE_ON + from - 1,
    ...(options.fov === true ? { fov: true } : {}),
  });
}

/**
 * The first tick `span` shows, whatever the learner does. Never one of its casts: the lap ends on the
 * Longrange cast it began with, and a start seen again settles the cycle.
 */
const spanStarts = ({ from }: ShadowSpan): Opportunity => ({
  name: 'the first tick',
  within: 1,
  matches: (sample) => sample.tick === LONGRANGE_ON + from,
});

/** `span` as the example plays it. Its figure names each place and each switch, and leaves the other casts to be seen. */
export function spanExample(span: ShadowSpan): OffsetInput[] {
  return stepsOf(span).map((step) => ({
    ...decision(step.prompt, beforeOffset(step.offset - span.from, inputOf(span.wall, step)), step.say),
    ...(heldFor(span.wall, step) ? {} : { flow: true as const }),
  }));
}

/* ------------------------------------------------------------------------------------------------
 * The sign, and where the learner is on it.
 * --------------------------------------------------------------------------------------------- */

type PartWords = Pick<LapPart, 'meaning' | 'live'>;
const dragsFrom = (tile: string): PartWords => ({
  meaning: `Cast from tile ${tile}. It drags you in.`,
  live: `The cast from tile ${tile} drags you in.`,
});
const longrangeFrom = (tile: string): PartWords => ({
  meaning: `Longrange from ${tile}. You stay put.`,
  live: `Use Longrange for the first cast, from ${tile}.`,
});
/** What each word of a wall's sign means. */
export const LAP_PARTS: Readonly<Record<OlmWall, Readonly<Partial<Record<PartLabel, PartWords>>>>> = {
  west: {
    LR: longrangeFrom('the blank tile'),
    '2': dragsFrom('2'),
    PULL: {
      meaning: 'Accurate from the blank tile drags you in.',
      live: 'Use Accurate for the first cast. It drags you in.',
    },
    '3': {
      meaning: 'Cast from tile 3. It drags you past the middle.',
      live: 'The cast from tile 3 drags you past the middle.',
    },
    '1': dragsFrom('1'),
  },
  east: {
    '1': dragsFrom('1'),
    LR: longrangeFrom('the LR tile'),
    TANK: {
      meaning: 'Accurate from the LR tile drags you in. Olm attacks once.',
      live: 'Olm attacks once. Keep casting.',
    },
  },
};

export const OFF_TRACK = {
  attacked: 'Olm attacked instead of turning.',
  special: 'Olm used his claw special.',
  late: 'Your cast was late.',
} as const;

/**
 * The sign as `span` plays it: the parts whose special cast it has, and where a learner is in them. They
 * are placed by their own casts and by what Olm does, wherever they stand: on the lap while each cast has
 * left on its tick and he has done nothing but turn, the one attack let through aside. A cast is one that
 * left, whatever it rolled. After anything else no later tick shows for certain which part they are in, as
 * his head can face the example's way again by chance, so they are off track until the fight is set up again.
 */
export function lapSign(span: ShadowSpan): LapSign {
  const { wall, from, until } = span;
  const { longrange, attack } = SHADOW_LAPS[wall];
  const inSpan = PLAYED[wall].filter((part) => part.special > from && part.special < until);
  const played = inSpan.filter((part) => part.special !== longrange);
  const { text } = ORDER_SIGNS[wall];
  const parts = text.split(' - ').flatMap((word): LapPart[] => {
    const part = played.find(({ label }) => label === word);
    const words = part && LAP_PARTS[wall][part.label];
    return words === undefined ? [] : [{ label: word, ...words, casts: part!.casts.length }];
  });
  const indexOf = (part: PlayedPart | undefined) =>
    part === undefined ? null : parts.findIndex(({ label }) => label === part.label);
  const start = indexOf(played[0]) ?? 0;
  const casts = stepsOf(span).flatMap((step) => (step.kind === 'cast' ? [step.offset] : []));

  const placeOn = (offset: number): LapPlace => {
    const now = lastOf(inSpan, (part) => part.setup <= offset) ?? inSpan[0];
    const index = inSpan.indexOf(now);
    const repeats = now.special === longrange;
    const next = repeats ? inSpan[1] : inSpan[index + 1];
    return {
      state: repeats ? 'repeat' : offset < inSpan[0].special ? 'setup' : 'active',
      part: indexOf(now)!,
      done: now.casts.filter((each) => each <= offset).length,
      next: indexOf(next),
    };
  };
  const lostOn = (sample: Sample, offset: number): string | null => {
    if (headAttacked(sample) && offset !== attack) return OFF_TRACK.attacked;
    if (clawSpecial(sample) !== null) return OFF_TRACK.special;
    return casts.includes(offset) && !playerAttack(sample, 'mage', 'magic') ? OFF_TRACK.late : null;
  };
  return {
    text,
    parts,
    start,
    follow: () => {
      let place: LapPlace | null = null;
      return (sample) => {
        const offset = sample.tick - LONGRANGE_ON;
        // The seek's own sample is the example's; a dead hand ends the lap where it stood.
        if (place === null) place = placeOn(offset);
        else if (place.state !== 'off-track' && !handDefeated(sample, 'mage')) {
          const lost = lostOn(sample, offset);
          place = lost === null ? placeOn(offset) : { state: 'off-track', reason: lost };
        }
        return place;
      };
    },
  };
}

/* ------------------------------------------------------------------------------------------------
 * The checks: every cast on its tick and no attack but the one let through, part by part. Never where the
 * learner stood.
 * --------------------------------------------------------------------------------------------- */

export const MAGE_HAND_DOWN = 'The mage hand died early. The fight is set up again.';

const CAST_ADVICE = ' Cast every five ticks.';

export const STAYED_ACCURATE = "You cast on Accurate, which dragged you into Olm's sight. Switch to Longrange first.";
export const STAYED_LONGRANGE =
  "You were still on Longrange, so your cast didn't drag you in. Switch back to Accurate after LR.";
const LONGRANGE_SEEN = 'Olm could see you, so he attacked. Be out of his sight before LR.';

/** A part's two checks, by the names a learner reads: its casts, and Olm's attacks and claw specials during it. */
export const castsCheck = (part: PartLabel) => `${part}: casts on time`;
export const attacksCheck = (part: PartLabel) => `${part}: Olm's attacks`;

/** The lesson that has each part on its own: the lap's first step, or separate practice (`Tech.practiceFor`). */
const PRACTICE: Readonly<Record<OlmWall, Readonly<Partial<Record<PartLabel, string>>>>> = {
  west: {
    LR: 'olm-shadow-west-start',
    '2': 'olm-shadow-west-start',
    PULL: 'olm-shadow-west-pull',
    '3': 'olm-shadow-west-three-one',
    '1': 'olm-shadow-west-three-one',
  },
  east: { LR: 'olm-shadow-east-start', TANK: 'olm-shadow-east-start', '1': 'olm-shadow-east-one' },
};

/** A cast of the lap, as an attack after it reads it. */
interface PastCast {
  readonly offset: number;
  readonly longrange: boolean;
  /** From farther than Accurate reaches: it was on Longrange, and dragged the learner nowhere. */
  readonly undragged: boolean;
}
/** What one cycle has shown so far, for all its checks. */
interface CycleRecord {
  readonly casts: Map<number, PastCast>;
  /** The part the cycle first went wrong in, and the offset it did on. */
  missed: { readonly part: PartLabel; readonly offset: number } | null;
}

/**
 * Every cast of `span` on its tick, and no attack or claw special of Olm's but the one attack let through,
 * each a check of the part it belongs to. After a first miss the fight is off the lap, so whatever follows
 * comes of it: it goes to that part's checks, and no other part is missed or offered for practice.
 */
function partChecks(span: ShadowSpan): Pick<Goal, 'expect' | 'avoid'> {
  const { wall, from } = span;
  const { longrange, attack } = SHADOW_LAPS[wall];
  const casts = stepsOf(span).flatMap((step) => (step.kind === 'cast' ? [step.offset] : []));
  const labels = [...new Set(casts.map((offset) => partAt(wall, offset)))];
  const records = new WeakMap<Sample, CycleRecord>();
  const recordOf = ({ start }: CycleContext): CycleRecord => {
    let record = records.get(start);
    if (record === undefined) {
      record = { casts: new Map(), missed: null };
      records.set(start, record);
    }
    return record;
  };

  const castsOf = (part: PartLabel): Outcome => {
    const own = casts.filter((offset) => partAt(wall, offset) === part);
    return {
      name: castsCheck(part),
      practicedIn: PRACTICE[wall][part],
      observe: (sample, cycle) => {
        const record = recordOf(cycle);
        if (record.missed !== null && record.missed.part !== part) return { passed: true };
        const offset = from + cycle.offset;
        // A cast can't leave on the tick the hand dies: `mageHandFalls` ends the lap there.
        if (!own.includes(offset) || handDefeated(sample, 'mage')) return null;
        const casted = castCheck(sample, CAST_ADVICE);
        if (casted.passed) return offset === own[own.length - 1] ? casted : null;
        record.missed ??= { part, offset };
        return { ...casted, reason: `${part}: ${casted.reason}` };
      },
    };
  };

  const why = (seen: string, offset: number, record: CycleRecord): string => {
    // Not this tick's own cast: he acts before the learner does.
    const last = lastOf([...record.casts.values()], (each) => each.offset < offset);
    // The action after a Longrange cast: what he saw is where that cast left the learner.
    if (last !== undefined && last.offset === offset - 1 && last.offset % longrange === 0) {
      return last.longrange ? LONGRANGE_SEEN : STAYED_ACCURATE;
    }
    if (last !== undefined && last.offset > 0 && last.undragged && offset - last.offset < CAST_EVERY) {
      return STAYED_LONGRANGE;
    }
    const to = lastOf(runsOf(span), (step) => step.offset < offset)?.to;
    return to === undefined ? seen : `${seen} Run ${inWords(to)} sooner.`;
  };
  const seenBy = [headAttackHazard({ permitted: attack === null ? [] : [attack - from] }), clawSpecialHazard];
  const attacksOf = (part: PartLabel): Hazard => ({
    name: attacksCheck(part),
    practicedIn: PRACTICE[wall][part],
    observe: (sample, cycle) => {
      const record = recordOf(cycle);
      const offset = from + cycle.offset;
      if (playerAttack(sample, 'mage', 'magic')) {
        record.casts.set(offset, {
          offset,
          longrange: sample.state.selectedAttackStyleIndex === LONGRANGE,
          undragged: castUndragged(sample),
        });
      }
      if ((record.missed?.part ?? partAt(wall, offset - 1)) !== part) return null;
      const seen = seenBy.map((each) => each.observe(sample, cycle)).find((each) => typeof each === 'string');
      if (typeof seen !== 'string') return null;
      record.missed ??= { part, offset };
      // Only the first is the part's own to put right.
      return record.missed.offset === offset ? `${part}: ${why(seen, offset, record)}` : seen;
    },
  });
  return { expect: labels.map(castsOf), avoid: labels.map(attacksOf) };
}

function spanGoal(span: ShadowSpan): Goal {
  return {
    ...partChecks(span),
    checkpoints: [],
    within: span.until - span.from,
    timeout: 'The casts did not finish.',
  };
}

/* ------------------------------------------------------------------------------------------------
 * Guidance: a run is right when the rest of the span can still be played from where it leaves the learner.
 * --------------------------------------------------------------------------------------------- */

const SEEN_THERE = 'Olm would still see you there.';
const TOO_FAR = 'You would be too far away to cast on time.';
const SEEN_LATER = "Your next cast would leave you in Olm's sight.";
const PORTAL_OUT = "Olm's portal is out. Run onto it and wait there.";
const LATE_LATER = "From there, you'd miss a cast later in the cycle.";
const CTRL_SHORT = "With Ctrl held, your cast won't drag you in far enough.";

/** His head without the learner's hits, which the thrall's stand for ({@link RestOfSpan}). */
type Head = Omit<HeadAhead, 'hit'>;
/** What went against the lap first, and the offset it did on. */
interface Slip {
  readonly kind: 'seen' | 'late';
  readonly offset: number;
}
/** Where a stretch of the lap leaves the learner and Olm; or its slip. */
type Stretch = { readonly tile: Tile; readonly head: Head } | Slip;
const slipped = (stretch: Stretch): stretch is Slip => 'kind' in stretch;

const FLOOR: readonly Tile[] = Array.from(
  { length: 10 * 18 },
  (_, index): Tile => [28 + (index % 10), 35 + Math.floor(index / 10)],
).filter(([x, y]) => isOlmMainFloorTile(x, y));

/**
 * The rest of a span from a run's tell, by the engine's own rules: how Olm's head acts (`actHead`),
 * how a click walks the learner (`projectGroundClick`) and how a cast drags them in (`AttackReach.after`).
 * Its casts and runs are on the lap's own ticks, a run to any tile of the floor.
 *
 * The thrall's hit is taken as made before each action: it attacks every four ticks, as often as he acts.
 * So no roll of the learner's is read or told, and a splash changes nothing here.
 */
class RestOfSpan {
  private readonly runs: readonly RunStep[];
  private readonly slips = new Map<string, Slip | null>();
  private readonly moves = new Map<string, (ticks: number) => Tile>();

  constructor(
    private readonly span: ShadowSpan,
    private readonly facts: MoveFacts,
    private readonly reach: { readonly accurate: AttackReach; readonly longrange: AttackReach },
  ) {
    this.runs = runsOf(span);
  }

  /** The next run after run `index`, or the span's end. */
  private endOf(index: number): number {
    return this.runs[index + 1]?.offset ?? this.span.until;
  }

  /** The cast made after run `index` and before the next, if there is one. */
  castAfter(index: number): number | undefined {
    const from = this.runs[index].offset;
    return stepsOf(this.span).find(
      (step) => step.kind === 'cast' && step.offset > from && step.offset <= this.endOf(index),
    )?.offset;
  }

  /** The last offset run `index` still moves the learner on: the next click takes over after it. */
  lastOffsetOf(index: number): number {
    return Math.min(this.castAfter(index) ?? Number.POSITIVE_INFINITY, this.endOf(index)) - 1;
  }

  /** Olm's action on `offset`, read on `tile`: how he stands after it, and whether it went against the learner. */
  act(head: Head, offset: number, tile: Tile): { readonly head: Head; readonly seen: boolean } {
    const { seen, attacks, head: after } = actHead(this.span.wall, 'mage', { ...head, hit: true }, tile);
    const permitted = offset === SHADOW_LAPS[this.span.wall].attack;
    const special = head.step === OLM_CYCLE_STEP.SPECIAL && seen;
    return { head: after, seen: special || (attacks && !permitted) };
  }

  /**
   * Run `index`, made on offset `began` and moving as `at` says by offset, and the cast after it, up to and
   * with the next run's tell. `ctrl`: that cast's attack was clicked with Ctrl held.
   */
  stretch(
    index: number,
    began: number,
    from: Tile,
    head: Head,
    at: (offset: number) => Tile,
    ctrl = false,
    castOn = this.castAfter(index) ?? Number.POSITIVE_INFINITY,
  ): Stretch {
    const end = this.endOf(index);
    let tile = from;
    let now = head;
    for (let offset = began; offset <= end; offset++) {
      // He acts before the learner moves; the tell's own action is `head`'s already.
      if (offset > began && actsOn(offset)) {
        const acted = this.act(now, offset, tile);
        if (acted.seen) return { kind: 'seen', offset };
        now = acted.head;
      }
      if (offset === end) break;
      if (offset < castOn) tile = at(offset);
      else if (offset === castOn) {
        const reach = offset % SHADOW_LAPS[this.span.wall].longrange === 0 ? this.reach.longrange : this.reach.accurate;
        tile = reach.after(tile, 1, ctrl);
        if (!reach.inReach(tile)) return { kind: 'late', offset };
      }
    }
    return { tile, head: now };
  }

  /** The first slip after the mage hand is clicked for the cast on `castOn`; null when the span can then be finished whole. */
  slipFromCast(castOn: number, from: Tile, head: Head, ctrl: boolean): Slip | null {
    // The last run before it: -1 for a cast the span opens on.
    const index = this.runs.filter(({ offset }) => offset < castOn).length - 1;
    const stretch = this.stretch(index, castOn, from, head, () => from, ctrl, castOn);
    return slipped(stretch) ? stretch : this.slipFrom(index + 1, stretch.tile, stretch.head);
  }

  /** A click on `to` from `from`: where it has the learner so many ticks later. */
  private walk(from: Tile, to: Tile): (ticks: number) => Tile {
    const key = `${from}|${to}`;
    let move = this.moves.get(key);
    if (move === undefined) {
      const projected = projectGroundClick(
        { ...this.facts, tick: 0, from, onward: STILL, walkHeld: false },
        { to },
        [],
        5,
      );
      move = 'unknown' in projected ? () => from : projected.at;
      this.moves.set(key, move);
    }
    return move;
  }

  /**
   * What the span comes to from the tell of run `index`, made on offset `began`, with any click on it and on
   * each run after: null when it can still be finished whole, else the latest its first slip can be put off to.
   */
  slipFrom(index: number, from: Tile, head: Head, began = this.runs[index]?.offset): Slip | null {
    const next = this.runs[index];
    if (next === undefined) return null;
    const key = `${index}|${began}|${from}|${head.direction}|${head.step}|${head.shiftedAuto}`;
    const known = this.slips.get(key);
    if (known !== undefined) return known;
    let latest: Slip | null = null;
    const played = new Set<string>();
    for (const to of [shadowTile(this.span.wall, next.to), ...FLOOR]) {
      const move = this.walk(from, to);
      const stretch = this.stretch(index, began, from, head, (offset) => move(offset - began + 1));
      if (!slipped(stretch)) {
        const { direction, step, shiftedAuto } = stretch.head;
        const place = `${stretch.tile}|${direction}|${step}|${shiftedAuto}`;
        if (played.has(place)) continue;
        played.add(place);
      }
      const slip = slipped(stretch) ? stretch : this.slipFrom(index + 1, stretch.tile, stretch.head);
      if (slip === null) {
        this.slips.set(key, null);
        return null;
      }
      if (latest === null || slip.offset > latest.offset) latest = slip;
    }
    this.slips.set(key, latest);
    return latest;
  }
}

type NotApplicable = { readonly kind: 'not-applicable'; readonly reason: string };

/** The rest of the span as a tell shows it; null when the mage hand can't be attacked. */
function restAt(span: ShadowSpan, { sample, offset }: BeatContext) {
  const state = olmState(sample);
  const accurate = attackReach(sample, 'mage', ACCURATE);
  const longrange = attackReach(sample, 'mage', LONGRANGE);
  if (state === null || accurate === null || longrange === null) return null;
  const on = span.from + offset;
  const facts = moveFactsOf(sample);
  const lap = new RestOfSpan(span, facts, { accurate, longrange });
  const { headDirection, cycleStep, shiftedAuto } = state;
  const read: Head = { direction: headDirection, step: cycleStep, shiftedAuto };
  // His action on the click's own tick reads the tile the learner is on now, whatever they click.
  const own = actsOn(on) ? lap.act(read, on, facts.from) : null;
  return { on, facts, lap, reach: { accurate, longrange }, own, head: own?.head ?? read };
}

/** What a click for run `index` comes to: `move` is where it has the learner by offset, `ctrl` for an attack made with Ctrl held. */
type JudgeRun = (move: (offset: number) => Tile, ctrl?: boolean) => GroundClickAnswer;

function judgeRun({ lap, on, facts, head }: NonNullable<ReturnType<typeof restAt>>, index: number): JudgeRun {
  /** The latest a click here can put the first slip off to; null when one finishes the lap whole. */
  let putOff: Slip | null | undefined;
  return (move, ctrl = false) => {
    const stretch = lap.stretch(index, on, facts.from, head, move, ctrl);
    if (slipped(stretch)) return { accepted: false, reason: stretch.kind === 'late' ? TOO_FAR : SEEN_THERE };
    const slip = lap.slipFrom(index + 1, stretch.tile, stretch.head);
    if (slip === null) return { accepted: true };
    // After a miss the lap may be past finishing whole: then the clicks that keep it whole longest answer.
    if (putOff === undefined) putOff = lap.slipFrom(index, facts.from, head, on);
    if (putOff !== null && slip.offset >= putOff.offset) return { accepted: true };
    return { accepted: false, reason: slip.kind === 'late' ? LATE_LATER : SEEN_LATER };
  };
}

/** The run a beat asks for, by its place in the span's; one that waited (`canWait`) is asked on a later offset than its own. */
const runIndexOf = (span: ShadowSpan, { input }: BeatContext) =>
  runsOf(span).findIndex(({ offset }) => offset === span.from + input.beforeOffset);

function runAim(span: ShadowSpan, beat: BeatContext): GroundClickAim | NotApplicable | undefined {
  const rest = restAt(span, beat);
  if (rest === null) return { kind: 'not-applicable', reason: "The mage hand can't be attacked now." };
  const index = runIndexOf(span, beat);
  const step = runsOf(span)[index];
  if (step === undefined) return undefined;
  // Only after a miss: it takes them off the lap, and nothing they click here makes the next cast.
  if (olmState(beat.sample)!.portals.length > 0) return { kind: 'not-applicable', reason: PORTAL_OUT };
  const { on, facts, lap, own, head } = rest;
  const first = tickOfOffset(beat, -span.from);
  const lastOffset = lap.lastOffsetOf(index);
  // The next run's own marker shows on the tick before it.
  const castOn = lap.castAfter(index);
  const nextRunAsks = castOn === undefined && runsOf(span)[index + 1] !== undefined;
  const judge = judgeRun(rest, index);
  return {
    instruction: step.prompt,
    readsThrough: first + lastOffset,
    // An attack on the click's own tick is for where they stood before it, and no click answers it.
    checks: [
      ...(own?.seen === true ? [] : [on, lastOffset + 1].map((offset) => attacksCheck(partAt(span.wall, offset - 1)))),
      ...(castOn === undefined ? [] : [castsCheck(partAt(span.wall, castOn))]),
    ],
    marks: [shadowTile(span.wall, step.to)],
    marksAt: first + lastOffset - (nextRunAsks ? 1 : 0),
    cutShort: true,
    reach: Math.max(GROUND_CLICK_REACH, 2 * (lastOffset - on + 1)),
    canWait: () => {
      // Nothing else of the lap is due a tick later, and it can still be finished whole from there.
      if (own?.seen === true || lastOffset <= on || stepsOf(span).some(({ offset }) => offset === on + 1)) return false;
      const still = projectNoInput(facts, first + on);
      if ('unknown' in still) return false;
      const tile = still.at(first + on);
      const acted = actsOn(on + 1) ? lap.act(head, on + 1, tile) : { head, seen: false };
      return !acted.seen && lap.slipFrom(index, tile, acted.head, on + 1) === null;
    },
    answeredBy: (move) => judge((offset) => move.at(first + offset)),
  };
}

const styleOf = (input: TakeInput) =>
  input.kind === 'action' && input.action.type === 'attackStyleChange' ? input.action.index : null;
const isMageClick = (input: TakeInput) =>
  input.kind === 'action' && input.action.type === 'attackTarget' && input.action.targetId === OLM_PART_IDS.mage;

/**
 * A click on the mage hand, by what it does to the rest of the span: where a run is asked for, it walks the
 * learner into reach and no farther, and casts from there; where the cast is, with Ctrl held it only drags
 * them in slower. A run never answers for a cast, which has to leave on the tick it is asked for.
 */
function attackAnswer(span: ShadowSpan, beat: BeatContext): ReturnType<NonNullable<Guidance['otherAnswer']>> {
  const rest = restAt(span, beat);
  if (rest === null) return undefined;
  const { on, facts, lap, reach, head } = rest;
  if (isMageClick(beat.resolved)) {
    return (input) => {
      if (!isMageClick(input)) return undefined;
      const slip = lap.slipFromCast(on, facts.from, head, true);
      if (slip === null) return { accepted: true };
      const plain = lap.slipFromCast(on, facts.from, head, false);
      return plain !== null && slip.offset >= plain.offset
        ? { accepted: true }
        : { accepted: false, reason: CTRL_SHORT };
    };
  }
  const index = runIndexOf(span, beat);
  if (index < 0) return undefined;
  const judge = judgeRun(rest, index);
  const styles = stepsOf(span).filter((step): step is StyleStep => step.kind === 'style' && step.offset > on);
  const reachOn = (offset: number) => {
    const switched = lastOf(styles, (step) => step.offset <= offset);
    const longrange = switched ? switched.to === 'Longrange' : beat.sample.state.selectedAttackStyleIndex === LONGRANGE;
    return longrange ? reach.longrange : reach.accurate;
  };
  return (input) => {
    if (!isMageClick(input)) return undefined;
    const ctrl = input.ctrl === true;
    return judge((offset) => {
      let tile = facts.from;
      for (let each = on; each <= offset; each++) tile = reachOn(each).after(tile, 1, ctrl);
      return tile;
    }, ctrl);
  };
}

const shadowGuidance = (span: ShadowSpan): Guidance => ({
  targetName: (input) => (isMageClick(input) ? OLM_PART_NAMES.mage : undefined),
  applies: ({ resolved, sample }) => {
    const chosen = styleOf(resolved);
    if (chosen !== null) {
      if (sample.state.selectedAttackStyleIndex !== chosen) return undefined;
      return { kind: 'satisfied', reason: `You're already on ${chosen === LONGRANGE ? 'Longrange' : 'Accurate'}.` };
    }
    if (!isMageClick(resolved)) return undefined;
    if (!partClickable(sample, 'mage')) {
      return { kind: 'not-applicable', reason: "The mage hand can't be attacked now." };
    }
    if (attackingNow(sample, 'mage')) return { kind: 'satisfied', reason: "You're already attacking the mage hand." };
    return undefined;
  },
  groundClickAim: (beat) => runAim(span, beat),
  otherAnswer: (beat) => attackAnswer(span, beat),
});

/** Where the example has Olm's head on `tick`: round the room, an action at a time, but for the attack let through. */
export function shadowFacing(wall: OlmWall, tick: number): OlmHeadDirection {
  const first = LONGRANGE_ON + 1 - 2 * OLM_ACTS_EVERY;
  if (tick < first) return 'MIDDLE';
  const { attack } = SHADOW_LAPS[wall];
  const stayed = attack !== null && tick >= LONGRANGE_ON + attack ? 1 : 0;
  return (['LEFT', 'MIDDLE', 'RIGHT'] as const)[(Math.floor((tick - first) / OLM_ACTS_EVERY) - stayed) % 3];
}

/** Olm's head follows the learner, so the example's lap is theirs only while his head is where it was. */
const SHADOW_COMPARABILITY: Comparability = {
  diverged: () => null,
  matchAt: ({ sample }) =>
    headFacing(sample) === shadowFacing(wallOf(sample) ?? 'west', sample.tick)
      ? { kind: 'aligned' }
      : { kind: 'reference', reason: OFF_ROUTE },
};

const SHADOW_EVIDENCE = [
  'docs/encounters/great-olm-facts-spec.md#4-tick-cycle--head-turning',
  'docs/encounters/great-olm-facts-spec.md#solo-tumekens-shadow-cycles',
  'docs/encounters/great-olm-open-questions.md',
  'src/core/combat/weaponCombatData.ts',
  'src/data/tilePackPresets.ts',
  'src/data/playerPresets.ts',
  'src/training/content/great-olm/__tests__/shadowCycle.test.ts',
  'src/training/content/great-olm/__tests__/shadowAnswers.test.ts',
] as const;

/** What each part's special cast does differently, said on its mark of a whole lap's example. */
const STUDY_NOTES: Readonly<Record<OlmWall, Readonly<Partial<Record<PartLabel, string>>>>> = {
  west: {
    LR: 'Longrange keeps you on the blank tile. Switch back to Accurate.',
    '2': 'The cast from tile 2 drags you far enough to run past the middle in time.',
    PULL: 'Cast from the same tile as LR, this time on Accurate. The drag gives you time to run past the middle.',
    '3': 'The cast from tile 3 drags you past the middle.',
    '1': 'The cast from tile 1 drags you far enough to run past the middle in time.',
  },
  east: {
    LR: 'Longrange keeps you on the LR tile. Switch back to Accurate.',
    TANK: "Cast from the LR tile on Accurate. You can't get past the middle in time, so Olm attacks once.",
    '1': 'The cast from tile 1 drags you far enough to run past the middle in time.',
  },
};

/** A whole lap for Watch, a mark on each part's special cast and one on the next lap's first. */
export function lapStudy(wall: OlmWall): CycleStudy {
  const { longrange } = SHADOW_LAPS[wall];
  return {
    lengthTicks: longrange,
    marks: PLAYED[wall].map(({ label, special: at }) => {
      const repeat = at === longrange;
      return {
        offset: at - wholeLap(wall).from,
        tag: label,
        label: repeat ? `Repeat: ${label}` : label,
        observation: repeat ? 'The next cycle starts here.' : STUDY_NOTES[wall][label]!,
        ...(repeat ? { repeat: true as const } : {}),
      };
    }),
  };
}

/**
 * What every lesson of the method is, for the part of the lap it plays: its fight, its wall's own tiles and
 * order sign with what its parts mean, its example, its checks and its guidance, and for a whole lap its
 * study. A lesson adds its own words.
 */
export function shadowLesson(
  span: ShadowSpan,
  options: { readonly fov?: boolean } = {},
): Pick<
  Tech,
  | 'purpose'
  | 'evidence'
  | 'situation'
  | 'places'
  | 'placeLabels'
  | 'comparability'
  | 'guidance'
  | 'lap'
  | 'study'
  | 'sections'
  | 'variations'
> {
  const { wall } = span;
  const whole = span.until > SHADOW_LAPS[wall].longrange;
  return {
    purpose: 'method',
    evidence: [...SHADOW_EVIDENCE],
    situation: shadowSituation(span, options),
    ...shadowPlaces(wall),
    comparability: SHADOW_COMPARABILITY,
    guidance: shadowGuidance(span),
    lap: lapSign(span),
    ...(whole ? { study: lapStudy(wall) } : {}),
    // Its one wall: the course's wall filter leaves the lesson out on the other.
    variations: [{ name: WALL_NAMES[wall], setup: wall }],
    sections: [
      {
        id: 'casts',
        name: 'Casts',
        start: spanStarts(span),
        example: spanExample(span),
        goal: spanGoal(span),
        endsWhen: { signal: mageHandFalls, ending: MAGE_HAND_DOWN },
      },
    ],
  };
}
