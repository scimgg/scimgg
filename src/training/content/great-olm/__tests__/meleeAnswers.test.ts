// @vitest-environment node

import { afterAll, describe, expect, it } from 'vitest';
import type { OlmHeadDirection } from '../../../../encounters/greatOlm/constants';
import {
  type Answer,
  drillAgainst,
  exampleByTick,
  examplePlayed,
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
  withCtrl,
} from '../../../__tests__/answersProof';
import type { Sample, TakeInput, TickInput } from '../../../model';
import { beforeTick, variationName, variationsOf, walkTo } from '../../../tech';
import { acidHit, SPECIAL_LAP, STEP_OUT } from '../acid';
import acid from '../acid.tech';
import { attackPart, attackReach, clawSpecial, type OlmWall, playerAttack } from '../binding';
import { burstHit } from '../drills';
import flameWall from '../flame-wall.tech';
import { FLAME_WORLDS, flameBurned, flameRow, opensOn, WAY_BACK } from '../flameWall';
import meleeCycle from '../melee-cycle.tech';
import meleeRecover from '../melee-recover.tech';
import meleeSetup from '../melee-setup.tech';
import meleeSpecial from '../melee-special.tech';
import meleeTurn from '../melee-turn.tech';
import { BACK_WORLDS, type BackCase, opensOn as backOpensOn, endsOn } from '../meleeBack';
import { standardTile } from '../standardTiles';
import teleportPortal from '../teleport-portal.tech';
import { PORTAL_SHOWS_ON, PORTAL_WORLDS } from '../teleportPortal';
import { GROUND_CLICKS, headOn } from './olmProof';

/**
 * Every click a learner could make at each step of the 4:1 lessons, on both walls, against the real fight
 * (`answersProof.ts`): every floor tile and the melee hand itself, on every run and every attack the
 * lessons ask for, two laps of the setup lesson included. The engine alone says what worked (`REQUIRED`,
 * read off its own samples); then
 * - Guided takes a click on a run if and only if Olm then does what the step needs (turns, or makes his
 *   one attack with the lance back in reach), and says what it costs if and only if what comes next is
 *   then late or out of reach; it takes a click on an attack if and only if the lance swings on time;
 * - it asks for nothing exactly where making no click already does it all;
 * - a Drill passes if and only if every swing left on its tick, every turn came, Olm attacked when he
 *   should and never again, and his claw cast nothing; and it says a learner swings from too far back
 *   for the next turn if and only if no click then turns him (`Place`);
 * - from everywhere a taken click leaves the learner, what Guided then asks carries them through.
 *
 * `TRAINING_ANSWERS=full` also walks to every tile, clicks late, tries every click of each run again from
 * everywhere the run before it can leave the learner, and prints the counts.
 */
setUpProofEngine();
const ATTACK = attackPart('melee');
const CLICKS: readonly TakeInput[] = [...GROUND_CLICKS, ATTACK, withCtrl(ATTACK)];
/** On an attack a ground click never swings: tried on every tile in full, else on a few. */
const ATTACK_CLICKS = FULL ? CLICKS : CLICKS.filter((click, index) => click.kind !== 'walk' || index % 20 === 0);
const counts = {
  runClicks: 0,
  attackClicks: 0,
  taken: 0,
  costs: 0,
  refused: 0,
  idle: 0,
  places: 0,
  stuck: 0,
  drill: 0,
  drillPassed: 0,
};
afterAll(() => {
  if (FULL) process.stdout.write(`melee ${JSON.stringify(counts)}\n`);
});

/** Swinging on `swing`, the learner has to stand where some click for tick `click` still turns Olm on `acts`. */
interface Place {
  readonly swing: number;
  readonly click: number;
  readonly acts: number;
}

/**
 * One run of the lap, by tick: made on `click`, read by Olm as he acts on `acts`. The next swing is
 * clicked for `swingClick` and due on `swing`. `next`: for the run before his attack, where it has to leave
 * the learner.
 */
interface Run {
  readonly click: number;
  readonly acts: number;
  readonly swingClick: number;
  readonly swing: number;
  readonly next?: Place;
  /** Where he has to go on facing on `acts`, for a run that is to change nothing of his. */
  readonly holds?: OlmHeadDirection;
}

/** What a lesson needs of the fight, by tick; written out here, not read from the route. */
interface Required {
  readonly swings: readonly number[];
  /** Olm's intended attacks. */
  readonly attacks: readonly number[];
  readonly faces: Readonly<Record<number, OlmHeadDirection>>;
  readonly runs: readonly Run[];
  readonly places: readonly Place[];
  /** The clicks on the hand the lessons ask for, and when each should swing. */
  readonly attackClicks: readonly { readonly click: number; readonly swing: number }[];
  readonly from: number;
  readonly through: number;
  /** Set where a wrong try costs time alone: a Drill of one miss is not lost, and is not compared here. */
  readonly triesAgain?: true;
  /**
   * The first swings after Olm's attack that are judged as they come: one missed from the hand is late, or never
   * came, by the next swing's tick (`repeatedLapGoal`).
   */
  readonly judgedAsTheyCome?: readonly number[];
  /** What the lesson is about going against the learner on this sample: acid between the swings, a Flame Wall. */
  readonly hurts?: (sample: Sample) => boolean;
  /** The runs that stand for them all without the full run, by index: the first and the sixth by default. */
  readonly quick?: readonly number[];
}

const placeIn = (start: number): Place => ({ swing: start + 9, click: start + 10, acts: start + 12 });
/** A lap whose special step was on `start`. */
const lapFrom = (start: number) => ({
  swings: [start + 1, start + 5, start + 9, start + 13],
  attacks: [start + 4],
  faces: { [start + 12]: 'MIDDLE', [start + 16]: 'RIGHT' } as Record<number, OlmHeadDirection>,
  runs: [
    {
      click: start + 2,
      acts: start + 4,
      swingClick: start + 5,
      swing: start + 5,
      next: placeIn(start),
    },
    { click: start + 10, acts: start + 12, swingClick: start + 12, swing: start + 13 },
    { click: start + 14, acts: start + 16, swingClick: start + 17, swing: start + 17 },
  ] as Run[],
  places: [placeIn(start)],
  attackClicks: [
    { click: start + 1, swing: start + 1 },
    { click: start + 5, swing: start + 5 },
    { click: start + 12, swing: start + 13 },
  ],
});
const first = lapFrom(19);
const second = lapFrom(35);

/** The second half ends on the next lap's first swing at the hand, and has to leave the learner there for its turn. */
const rejoined: Place = { ...placeIn(35), swing: 40 };

const REQUIRED: Readonly<Record<'turn' | 'special' | 'cycle' | 'setup', Required>> = {
  turn: {
    swings: [24, 28, 32],
    attacks: [],
    faces: { 31: 'MIDDLE' },
    runs: [first.runs[1]],
    places: [],
    attackClicks: first.attackClicks.slice(1),
    from: 24,
    through: 32,
  },
  special: {
    swings: [36, 40],
    attacks: [39],
    faces: { 35: 'RIGHT' },
    runs: [first.runs[2], { ...second.runs[0], next: rejoined }],
    places: [rejoined],
    attackClicks: second.attackClicks.slice(0, 2),
    from: 33,
    through: 40,
  },
  cycle: { ...first, from: 20, through: 35 },
  setup: {
    swings: [12, 16, ...first.swings, ...second.swings],
    attacks: [15, ...first.attacks, ...second.attacks],
    faces: { 11: 'MIDDLE', 19: 'RIGHT', ...first.faces, ...second.faces },
    runs: [{ click: 17, acts: 19, swingClick: 20, swing: 20 }, ...first.runs, ...second.runs],
    places: [...first.places, ...second.places],
    attackClicks: [{ click: 11, swing: 12 }, ...first.attackClicks, ...second.attackClicks],
    from: 11,
    through: 51,
    judgedAsTheyCome: [24, 40],
  },
};

const special = lapFrom(SPECIAL_LAP);
/** Between the swings he acts quietly, and has to go on facing the hand; the second swing then has to leave the learner there for its turn. */
const betweenSwings: Run = {
  click: SPECIAL_LAP + STEP_OUT,
  acts: SPECIAL_LAP + 8,
  swingClick: SPECIAL_LAP + 8,
  swing: SPECIAL_LAP + 9,
  next: placeIn(SPECIAL_LAP),
  holds: 'RIGHT',
};
const secondSwing = { click: betweenSwings.swingClick, swing: betweenSwings.swing };
/** Acid Drip on the lap's attack: out of it and back between the swings, then the turn. */
const ACID: Required = {
  ...special,
  swings: special.swings.slice(1),
  attacks: [],
  runs: [betweenSwings, special.runs[1]],
  attackClicks: [special.attackClicks[1], secondSwing, special.attackClicks[2]],
  hurts: (sample) => sample.tick > betweenSwings.click && sample.tick <= betweenSwings.swing && acidHit(sample),
  from: SPECIAL_LAP + 5,
  through: SPECIAL_LAP + 13,
};
/** The lap's attack taken where no Flame Wall fits, and back for the second swing. */
const SKIPPED: Required = {
  ...special,
  swings: special.swings.slice(0, 3),
  faces: {},
  runs: [{ ...special.runs[0], next: undefined }, betweenSwings],
  attackClicks: [...special.attackClicks.slice(0, 2), secondSwing],
  hurts: (sample) => sample.tick >= SPECIAL_LAP + 4 && flameRow(sample) !== null,
  from: SPECIAL_LAP + 1,
  through: SPECIAL_LAP + 9,
};

/** Back in step with him, from his first attack on `from`: every swing, attack and turn of its example's laps. */
const backInStep = (each: BackCase, from: number): Required => {
  const lap = (start: number) => lapFrom(from + start);
  const all = (key: 'swings' | 'attacks', ...laps: ReturnType<typeof lapFrom>[]) => laps.flatMap((one) => one[key]);
  if (each === 'special') {
    // His special comes 4 ticks after the first attack, and a new lap is played from it.
    const [again, steady] = [lap(4), lap(20)];
    const stepsOff: Run = { ...again.runs[0], click: from + 6, swingClick: from + 9 };
    return {
      swings: [from + 1, from + 5, ...again.swings.slice(1), ...steady.swings.slice(0, 2)],
      // His special is one of his attacks here (`headOn`).
      attacks: [from, from + 4, ...all('attacks', again, steady)],
      faces: again.faces,
      runs: [stepsOff, ...again.runs.slice(1), steady.runs[0]],
      places: again.places,
      attackClicks: [
        { click: from + 1, swing: from + 1 },
        ...again.attackClicks.slice(1),
        ...steady.attackClicks.slice(0, 2),
      ],
      from: from + 1,
      through: from + endsOn(each),
      hurts: burstHit,
      triesAgain: true,
      quick: [0, 3],
    };
  }
  // The first lap is an action late: he attacks in the place of his rest. The next has one swing at the hand.
  const [late, short, steady] = [lap(-4), lap(12), lap(24)];
  const sooner = lap(8);
  return {
    swings: [...late.swings.slice(1), ...short.swings.slice(0, 2), sooner.swings[3], ...steady.swings.slice(0, 2)],
    attacks: [from, from + 4, ...all('attacks', short, steady)],
    faces: { ...late.faces, ...sooner.faces },
    runs: [
      ...late.runs.slice(1),
      { ...short.runs[0], next: { swing: from + 17, click: from + 18, acts: from + 20 } },
      ...sooner.runs.slice(1),
      steady.runs[0],
    ],
    places: [{ swing: from + 17, click: from + 18, acts: from + 20 }],
    attackClicks: [
      ...late.attackClicks.slice(1),
      ...short.attackClicks.slice(0, 2),
      sooner.attackClicks[2],
      ...steady.attackClicks.slice(0, 2),
    ],
    from: from + 1,
    through: from + endsOn(each),
    triesAgain: true,
    quick: [2, 3],
  };
};

/** The way back in on the claw special of tick `cue`: the run to the hand, then the rest of a lap from there. */
const wayIn = (cue: number): Required => {
  const lap = lapFrom(cue);
  return {
    ...lap,
    swings: lap.swings.slice(1),
    runs: [{ ...lap.runs[0], click: cue + 1 }, ...lap.runs.slice(1)],
    attackClicks: lap.attackClicks.slice(1),
    from: cue + 1,
    through: cue + 16,
    triesAgain: true,
  };
};

interface World extends ProofWorld {
  readonly required: Required;
}
const STARTS = { turn: [23], special: [32], setup: [10], cycle: [19, 35] };
const WORLDS: readonly World[] = (
  [
    [meleeTurn, 'turn'],
    [meleeSpecial, 'special'],
    [meleeCycle, 'cycle'],
    [meleeSetup, 'setup'],
  ] as const
).flatMap(([lesson, kind]) =>
  variationsOf(lesson).map((world) => ({
    name: `${lesson.id}, ${variationName(world)}`,
    world,
    required: REQUIRED[kind],
    example: exampleByTick(world, STARTS),
  })),
);
const SPECIALS: readonly World[] = [
  ...variationsOf(acid).map((world) => ({
    world,
    required: ACID,
    example: exampleByTick(world, { acid: [SPECIAL_LAP + 4] }),
  })),
  ...variationsOf(flameWall)
    .filter((_, index) => FLAME_WORLDS[index].way === 'skip')
    .map((world) => ({ world, required: SKIPPED, example: exampleByTick(world, { flames: [opensOn('skip')] }) })),
].map((each) => ({ ...each, name: `${each.world.id}, ${variationName(each.world)}` }));
const BACK: readonly World[] = variationsOf(meleeRecover).map((world, index) => {
  const { case: each } = BACK_WORLDS[index];
  const from = backOpensOn(each);
  return {
    name: `${meleeRecover.id}, ${variationName(world)}`,
    world,
    required: backInStep(each, from),
    example: exampleByTick(world, { back: [from] }),
  };
});
/** The lessons that end on the way back in: when its claw special comes, and the run back to the start, where one is asked. */
const RETURNS: readonly (World & { readonly cue: number; readonly backOn: number; readonly wall: OlmWall })[] = [
  ...variationsOf(teleportPortal).map((world, index) => {
    const { wall, cueOn } = PORTAL_WORLDS[index];
    const example = exampleByTick(world, { portal: [PORTAL_SHOWS_ON] });
    return { world, wall, cue: PORTAL_SHOWS_ON + cueOn, backOn: example[1].beforeTick, example };
  }),
  ...variationsOf(flameWall).flatMap((world, index) => {
    const { wall, way } = FLAME_WORLDS[index];
    if (way === 'skip') return [];
    const example = examplePlayed(world);
    return [{ world, wall, cue: opensOn(way) + WAY_BACK.cueOn, backOn: example[1].beforeTick, example }];
  }),
].map((each) => ({
  ...each,
  name: `${each.world.id}, ${variationName(each.world)}`,
  required: wayIn(each.cue),
}));

const swung = (sample: Sample) => playerAttack(sample, 'melee', 'melee');

/** What {@link turnsFrom} found, by the tile the click is made from: nothing else moves. */
const turnable = new Map<string, boolean>();

/** Whether some click on `place.click`, after `inputs` and nothing more of the learner's, turns Olm on `place.acts`. */
function turnsFrom(world: World, { click, acts }: Place, inputs: readonly TickInput[]): boolean {
  const from = sampleOn(play(world, click - 1, scripted(inputs)).samples, click - 1).state.playerPosition;
  const key = `${world.name} ${click} ${from}`;
  let possible = turnable.get(key);
  if (possible === undefined) {
    possible = GROUND_CLICKS.some((next) => {
      const head = headOn(sampleOn(play(world, acts, scripted([...inputs, beforeTick(click, next)])).samples, acts));
      return !head.attacked && head.faces === 'MIDDLE';
    });
    turnable.set(key, possible);
  }
  return possible;
}

/** The first failure of what `world` asks in the fight `inputs` have, by the engine's samples; null when it did it all. */
const failsOn =
  (world: World, inputs: readonly TickInput[]) =>
  (samples: readonly Sample[]): number | null => {
    const { required } = world;
    for (const sample of samples) {
      const { tick } = sample;
      if (tick < required.from || tick > required.through) continue;
      if (required.hurts?.(sample)) return tick;
      const { attacked, faces } = headOn(sample);
      if (attacked !== required.attacks.includes(tick)) return tick;
      if (required.swings.includes(tick) && !swung(sample)) return tick;
      if (required.faces[tick] !== undefined && faces !== required.faces[tick]) return tick;
      const place = required.places.find((each) => each.swing === tick);
      if (
        place !== undefined &&
        !turnsFrom(
          world,
          place,
          inputs.filter((each) => each.beforeTick <= tick),
        )
      ) {
        return tick;
      }
    }
    return null;
  };

/** `inputs`, then the next swing's click if the learner is not attacking the hand already. */
function throughSwing(world: World, inputs: readonly TickInput[], run: Run, through = run.swing) {
  const before = play(world, run.swingClick - 1, scripted(inputs)).samples;
  const { attacking, state } = before[before.length - 1];
  const onIt = attacking && state.attackTarget === 'olm-left-claw';
  const script = onIt ? inputs : [...inputs, beforeTick(run.swingClick, ATTACK)];
  return { script, samples: play(world, through, scripted(script)).samples };
}

interface Fought {
  readonly answer: Answer;
  readonly place: string;
  /** Set where Olm's lightning held up the swing after the run. */
  readonly held?: boolean;
}

/** What the fight did with the run: what the step needs, and whether what follows it can still be on time. */
function outcomeOf(world: World, run: Run, inputs: readonly TickInput[]): Fought {
  const { script, samples } = throughSwing(world, inputs, run);
  const { attacked, faces } = headOn(sampleOn(samples, run.acts));
  const onTime = swung(sampleOn(samples, run.swing));
  const place = placeAfter(samples);
  const { attacks, faces: due, hurts } = world.required;
  if (samples.some((sample) => hurts?.(sample))) return { answer: 'refused', place };
  if (run.next === undefined && !attacks.includes(run.acts)) {
    if (attacked || faces !== due[run.acts]) return { answer: 'refused', place };
    // Lightning, where it lands, holds the swing up from any tile: his roll, which no answer to the click can know.
    const held = samples.some((sample) => sample.tick >= run.acts && sample.walkHeld);
    return { answer: onTime ? 'taken' : 'costs', place, held };
  }
  const asked = attacks.includes(run.acts) ? attacked : !attacked && faces === run.holds;
  // Still on the crystals as they grow, the swing is made, at a price no lap pays.
  if (!asked || !onTime || samples.some(burstHit)) return { answer: 'refused', place };
  if (run.next === undefined) return { answer: 'taken', place };
  return { answer: turnsFrom(world, run.next, script) ? 'taken' : 'costs', place };
}

/** Guided's answer to every click on `run` after `inputs`, against the fight each click then has. */
function compareRun(world: World, inputs: readonly TickInput[], run: Run, where: string, mismatches: string[]) {
  const { answers, held } = guidedAnswers(world, inputs, run.click, CLICKS);
  const alone = outcomeOf(world, run, inputs).answer;
  if (!held) counts.idle += 1;
  if (held !== (alone !== 'taken')) mismatches.push(`${where}, no click ${alone}: Guided holds ${held}`);
  const taken: { click: TakeInput; place: string; costs: boolean }[] = [];
  for (const [click, answer] of answers) {
    const fought = outcomeOf(world, run, [...inputs, beforeTick(run.click, click)]);
    const { place } = fought;
    const right = fought.held && fought.answer !== 'refused' && answer !== 'refused' ? answer : fought.answer;
    counts.runClicks += 1;
    counts[right] += 1;
    if (answer !== right) mismatches.push(`${where}, ${textOf(click)}: Guided ${answer}, the fight ${right}`);
    if (right !== 'refused') taken.push({ click, place, costs: right === 'costs' });
  }
  return taken;
}

/** The clicks that make Olm turn after all on a run Guided said nothing answers. */
function stuckAnswers(world: World, { tick, inputs }: Stuck): string[] {
  const run = world.required.runs.find((each) => each.click === tick);
  if (run === undefined) return [`a run Guided asks on ${tick}`];
  return CLICKS.filter(
    (click) => click.ctrl !== true && outcomeOf(world, run, [...inputs, beforeTick(tick, click)]).answer !== 'refused',
  ).map(textOf);
}

/** The tick a Drill of `world` says the fight's first failure on. */
const judgedOn =
  (world: World, inputs: readonly TickInput[]) =>
  (samples: readonly Sample[]): number | null => {
    const failed = failsOn(world, inputs)(samples);
    if (failed === null || !world.required.judgedAsTheyCome?.includes(failed)) return failed;
    const then = sampleOn(samples, failed);
    if (attackReach(then, 'melee')?.inReach(then.state.playerPosition) !== true) return failed;
    return samples.find(({ tick }) => tick === failed + 4 || (tick > failed && swung(sampleOn(samples, tick))))!.tick;
  };

describe.skipIf(!WITH_ITEM_STATS)('every click on every step of the 4:1 lessons, against the fight', () => {
  for (const world of [...WORLDS, ...BACK, ...SPECIALS, ...RETURNS]) {
    const { required, example, name } = world;
    // The setup lesson's first lap is the cycle lesson's: without the full run, its setup and one later run stand for it.
    const quick =
      required.runs.length <= 3 ? required.runs : (required.quick ?? [0, 5]).map((index) => required.runs[index]);
    const before = (tick: number) => example.filter((each) => each.beforeTick < tick);

    it(
      `${name}: Guided takes what works on every run, refuses only what fails, and carries on from there`,
      () => {
        const mismatches: string[] = [];
        for (const [index, run] of required.runs.entries()) {
          if (!FULL && !quick.includes(run)) continue;
          const taken = compareRun(world, before(run.click), run, `run on ${run.click}`, mismatches);
          // Few tiles in reach have no room for a Flame Wall.
          expect(taken.length).toBeGreaterThan(required === SKIPPED ? 2 : 10);
          for (const { click, costs } of placesOf(taken)) {
            counts.places += 1;
            const what = `after ${textOf(click)} on ${run.click}`;
            const inputs = [...before(run.click), beforeTick(run.click, click)];
            const { samples, passed, said, made: all, stuck } = follow(world, inputs, run.click, required.through);
            const failed = failsOn(world, all)(samples);
            if (costs) {
              // Said as the click was taken: the place for the next turn, or the next swing, is what fails, and nothing before it.
              const due = run.next?.swing ?? run.swing;
              if (failed !== (due > required.through ? null : due)) {
                mismatches.push(`${what}: failed on ${failed}, not on ${due}`);
              }
            } else if (stuck !== null) {
              counts.stuck += 1;
              const works = stuckAnswers(world, stuck);
              if (works.length > 0) mismatches.push(`${what}: nothing asked on ${stuck.tick}, but ${works[0]} works`);
            } else if (failed !== null || passed !== true || said.length > 0) {
              mismatches.push(`${what}: failed on ${failed} ${said.join('; ')}`);
            }
            const next = required.runs[index + 1];
            if (!FULL || next === undefined || costs || stuck?.tick === next.click) continue;
            const made = throughNext(world, inputs, run.click, next.click);
            compareRun(world, made, next, `${what}, run on ${next.click}`, mismatches);
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );

    it(
      `${name}: Guided takes a click on every attack that swings on time, and asks for none that is not needed`,
      () => {
        const mismatches: string[] = [];
        for (const { click: tick, swing } of required.attackClicks) {
          // As the example has it, and with the hand clicked a tick early.
          for (const early of [false, true]) {
            const inputs = early ? [...before(tick - 1), beforeTick(tick - 1, ATTACK)] : before(tick);
            const does = (script: readonly TickInput[]) =>
              swung(sampleOn(play(world, swing, scripted(script)).samples, swing));
            const alone = does(inputs);
            const where = `attack on ${tick}${early ? ', clicked early' : ''}`;
            const { answers, held } = guidedAnswers(world, inputs, tick, ATTACK_CLICKS);
            // Not held for either where no click helps: the lance has swung early, and is not ready again.
            const needed =
              !alone && [ATTACK, withCtrl(ATTACK)].some((click) => does([...inputs, beforeTick(tick, click)]));
            if (held !== needed) mismatches.push(`${where}, no click ${alone}: Guided holds ${held}`);
            for (const [click, answer] of answers) {
              const right = does([...inputs, beforeTick(tick, click)]) ? 'taken' : 'refused';
              counts.attackClicks += 1;
              if (answer !== right) mismatches.push(`${where}, ${textOf(click)}: Guided ${answer}, the fight ${right}`);
            }
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );

    it.skipIf(required.triesAgain)(
      `${name}: a Drill passes what works and fails only what does not`,
      () => {
        const mismatches: string[] = [];
        const drill = (inputs: readonly TickInput[], what: string) => {
          const { passed, mismatch } = drillAgainst(world, required.through, inputs, judgedOn(world, inputs));
          counts.drill += 1;
          if (passed) counts.drillPassed += 1;
          if (mismatch !== null) mismatches.push(`${what}: ${mismatch}`);
        };
        drill([], 'nothing');
        for (const run of FULL ? required.runs : quick) {
          drill(instead(example, run.click, []), `no run on ${run.click}`);
          for (let click = run.click; click < (FULL ? run.acts : run.click + 1); click++) {
            for (const input of CLICKS) {
              drill(instead(example, run.click, [beforeTick(click, input)]), `${textOf(input)} on ${click}`);
            }
          }
        }
        // Each attack left out, or clicked up to three ticks early or late: only when the lance swings counts.
        for (const { click } of required.attackClicks) {
          drill(instead(example, click, []), `no attack on ${click}`);
          for (const by of [-3, -2, -1, 0, 1, 2, 3]) {
            for (const input of [ATTACK, withCtrl(ATTACK)]) {
              const at = click + by;
              if (at <= world.world.situation.throughTick) continue;
              drill(instead(example, click, [beforeTick(at, input)]), `${textOf(input)} on ${at} for ${click}`);
            }
          }
        }
        expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
      },
      PROOF_TIMEOUT_MS,
    );
  }
});

/**
 * The run back to the start, before Olm's claw special: it works where he then casts it on the learner, and none
 * sooner, near enough to be back at the hand in time. From the tile the lap is swung from his crystals are in the way, and from farther off than the start the
 * run to the hand is longer: Guided says so and takes it.
 */
const NEAR_THE_HAND = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const));
/** Whether Olm's lightning holds the learner on the way in from his claw special on `cue`. */
const heldUp = (world: World, cue: number, inputs: readonly TickInput[]) =>
  play(world, cue + 5, scripted(inputs)).samples.some((sample) => sample.tick > cue && sample.walkHeld);

describe.skipIf(!WITH_ITEM_STATS)('every click on the run back to the start, against the fight', () => {
  it.each(RETURNS)(
    '$name: Guided takes what brings his claw special on, and finishes the lap from there',
    (world) => {
      const { cue, wall, example, backOn } = world;
      const before = example.filter((each) => each.beforeTick < backOn);
      const [tx, ty] = standardTile(wall, 'Thumb');
      const mismatches: string[] = [];
      const { answers, held } = guidedAnswers(world, before, backOn, GROUND_CLICKS);
      expect(held).toBe(true);
      const taken: { click: TakeInput; place: string }[] = [];
      /** By where the special finds them, whether the run to the hand on the tick after it is in time. */
      const inTime = new Map<string, boolean | 'lightning'>();
      for (const [click, answer] of answers) {
        const inputs = [...before, beforeTick(backOn, click)];
        const { samples } = play(world, cue, scripted(inputs));
        const cast = samples.find((sample) => sample.tick >= backOn && clawSpecial(sample) !== null)?.tick;
        const [x, y] = sampleOn(samples, cue - 1).state.playerPosition;
        const away = Math.max(Math.abs(x - tx), Math.abs(y - ty));
        const found = placeAfter(samples);
        if (cast === cue && !inTime.has(found)) {
          const [run] = world.required.runs;
          // The hand's own tile; from on it, with his crystals under them, one beside it.
          const to = away === 0 ? NEAR_THE_HAND : [[0, 0] as const];
          const runs = to.map(([dx, dy]) => [...inputs, beforeTick(run.click, walkTo([tx + dx, ty + dy]))]);
          // Where his lightning lands is his roll, and no answer to this click could know it.
          if (runs.every((made) => heldUp(world, cue, made))) inTime.set(found, 'lightning');
          else
            inTime.set(
              found,
              runs.some((made) => outcomeOf(world, run, made).answer === 'taken'),
            );
        }
        if (inTime.get(found) === 'lightning') continue;
        const right: Answer =
          cast !== cue || samples.some(flameBurned) || !inTime.get(found)
            ? 'refused'
            : away === 0 || away > 4
              ? 'costs'
              : 'taken';
        if (answer !== right) mismatches.push(`${textOf(click)}: Guided ${answer}, the fight ${right}`);
        if (right !== 'refused') taken.push({ click, place: found });
      }
      expect(taken.length).toBeGreaterThan(10);
      for (const { click } of placesOf(taken)) {
        const { passed } = follow(world, [...before, beforeTick(backOn, click)], backOn, cue + 16);
        if (passed !== true) mismatches.push(`after ${textOf(click)}: ${passed}`);
      }
      const marked = follow(world, before, backOn - 1, cue + 16);
      expect({ passed: marked.passed, said: marked.said }).toEqual({ passed: true, said: [] });
      expect(marked.made).toContainEqual(beforeTick(backOn, walkTo(standardTile(wall, 'Pinky'))));
      expect(mismatches.slice(0, 40), `${mismatches.length} mismatches`).toEqual([]);
    },
    PROOF_TIMEOUT_MS,
  );
});

/** Every input made by following Guided from `inputs` (through tick `after`) up to the hold before `until`. */
function throughNext(world: World, inputs: readonly TickInput[], after: number, until: number): TickInput[] {
  return [...follow(world, inputs, after, until - 1).made];
}
