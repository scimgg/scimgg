import { afterEach, beforeAll, beforeEach } from 'vitest';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../test/helpers/real-cache';
import { exampleTake, resolveInput, runAttempt, TrainingDriver } from '../driver';
import { NOTHING_ANSWERS, resolveTell, respond, type Tell, type WaitingInputs } from '../guided';
import { type JudgeMode, TechJudge } from '../judge';
import type { Sample, TakeInput, Tech, TickInput } from '../model';
import { beforeTick, sectionCycles, walkTo, worldContextOf } from '../tech';
import { asPlayed } from './lessonFixtures';
import { itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from './testEngine';

/**
 * Trying every click a learner could make at a step of a lesson, on the real engine: what Guided
 * answers it, what a Drill makes of it, and where following Guided from there leads
 * (a course's own `*Answers.test.ts`). What worked is always read off the engine's samples
 * by the test, never asked of the lesson.
 *
 * `TRAINING_ANSWERS=full` tries far more: each test says what.
 */
export const FULL = process.env.TRAINING_ANSWERS === 'full';
/** Long enough for the full run. */
export const PROOF_TIMEOUT_MS = 3_600_000;

export const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;

/** Loads the game's item stats and keeps the arena clean, for the suite that calls it. */
export function setUpProofEngine(): void {
  beforeAll(async () => {
    if (WITH_ITEM_STATS) itemStats = await loadItemStats();
  }, REAL_CACHE_TEST_TIMEOUT_MS);
  let restoreArena = () => {};
  beforeEach(() => {
    restoreArena = saveArena();
  });
  afterEach(() => restoreArena());
}

export interface ProofWorld {
  readonly name: string;
  readonly world: Tech;
  /** The example's inputs by absolute tick, every authored cycle of every section. */
  readonly example: readonly TickInput[];
}

/** `world`'s example by tick, its sections' cycles starting on `starts`. */
export function exampleByTick(world: Tech, starts: Readonly<Record<string, readonly number[]>>): TickInput[] {
  return world.sections.flatMap((section) =>
    starts[section.id]
      .slice(0, sectionCycles(section))
      .flatMap((start) =>
        section.example.map((input) => beforeTick(start + input.beforeOffset, asPlayed(input.input) as TakeInput)),
      ),
  );
}

/**
 * `world`'s example by absolute tick as its own fight plays it: each click on an NPC the cycle produced
 * on the one it produced there, which is the same in every fight that has not gone another way by then.
 */
export function examplePlayed(world: Tech): TickInput[] {
  const take = exampleTake(world);
  const made: TickInput[] = [];
  runAttempt(plainEngineFor(world, itemStats), world, ({ position, spawns, nextTick }) => {
    if (position === null) return [];
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === nextTick - position.startTick)
      .flatMap(({ input }) => {
        const resolved = resolveInput(input, spawns);
        if (resolved === null) return [];
        made.push(beforeTick(nextTick, resolved));
        return [resolved];
      });
  });
  return made;
}

/** `input` with Ctrl held. */
export const withCtrl = (input: TakeInput): TakeInput => ({ ...input, ctrl: true });

export const textOf = (input: TakeInput) => {
  if (input.kind === 'walk') return `${input.ctrl === true ? 'walk' : 'run'} to [${input.to}]`;
  const { action } = input;
  const what = action.type === 'attackTarget' ? 'attack' : action.type === 'locInteraction' ? action.key : action.type;
  return `${what}${input.ctrl === true ? ' with Ctrl' : ''}`;
};

export interface Played {
  readonly samples: readonly Sample[];
  /** The attempt's verdict; null for a fight stopped before it was decided. */
  readonly passed: boolean | null;
  readonly failed: number | null;
  /** What the learner is told of a miss. */
  readonly reason: string | null;
  /** Cut short in practice by the fight's own end fact: neither passed nor missed (`JudgeResult.interrupted`). */
  readonly interrupted: boolean;
}

/** A click on a pile that is no longer there: in the game there is nothing left to click. */
function goneFromFloor(input: TakeInput, sample: Sample): boolean {
  if (input.kind !== 'action' || input.action.type !== 'pickupGroundItem') return false;
  const { groundItemId } = input.action;
  return !sample.state.groundItems.some((pile) => pile.id === groundItemId);
}

/** One fight of `world`, each tick's inputs from `inputsFor`, given what a hold on the sample before it would ask. */
export function play(
  { world }: ProofWorld,
  through: number,
  inputsFor: (tick: number, ask: () => Tell | null) => readonly TakeInput[],
  /** `practice`: judged as a Drill is. */
  mode: JudgeMode = 'bounded',
): Played {
  const driver = new TrainingDriver(plainEngineFor(world, itemStats));
  const seek = driver.applySituation(world);
  const judge = new TechJudge(world, seek.sample.tick, mode);
  const samples: Sample[] = [];
  let before: Sample = seek.sample;
  let waiting: WaitingInputs | null = null;
  for (let tick = before.tick + 1; tick <= through; tick++) {
    const ask = (): Tell | null => {
      const { position } = judge;
      const section = world.sections.find((each) => each.id === position?.sectionId);
      if (position === null || section === undefined) return null;
      const tell = resolveTell({
        example: section.example,
        where: { sectionId: section.id, cycle: position.cycle, offset: tick - position.startTick, tick: tick - 1 },
        sample: before,
        waiting,
        guidance: world.guidance,
        world: worldContextOf(world),
        ...(world.tips === undefined ? {} : { tips: world.tips }),
      });
      waiting = tell.waiting;
      return tell;
    };
    for (const input of inputsFor(tick, ask)) if (!goneFromFloor(input, before)) driver.apply(input);
    const sample = driver.advance();
    if (sample === null) throw new Error(`the fight ended on ${tick}`);
    samples.push({ ...sample, state: { ...sample.state } });
    if (!judge.done) judge.observe(sample);
    before = sample;
  }
  const result = judge.done ? judge.result() : null;
  const interrupted = result?.interrupted === true;
  const verdict = interrupted ? null : (result?.verdict ?? null);
  const missed = verdict?.passed === false ? verdict : null;
  return {
    samples,
    passed: verdict?.passed ?? null,
    failed: missed?.tick ?? null,
    reason: missed?.reason ?? null,
    interrupted,
  };
}

export const scripted = (inputs: readonly TickInput[]) => (tick: number) =>
  inputs.filter((each) => each.beforeTick === tick).map((each) => each.input);

export function sampleOn(samples: readonly Sample[], tick: number): Sample {
  const sample = samples.find((each) => each.tick === tick);
  if (sample === undefined) throw new Error(`no sample of tick ${tick}`);
  return sample;
}

export type Answer = 'taken' | 'costs' | 'refused';

/**
 * What Guided answers each of `clicks` on the hold before `tick`, after `inputs`, as the session asks it
 * (`respond`); and whether it holds at all. Where it does not, `answers` is empty.
 */
export function guidedAnswers(
  world: ProofWorld,
  inputs: readonly TickInput[],
  tick: number,
  clicks: readonly TakeInput[],
): {
  readonly answers: ReadonlyMap<TakeInput, Answer>;
  readonly held: boolean;
  readonly prompt: string | null;
  readonly said: readonly string[];
} {
  const answers = new Map<TakeInput, Answer>();
  let held = false;
  let prompt: string | null = null;
  let said: readonly string[] = [];
  play(world, tick, (on, ask) => {
    if (on === tick) {
      const tell = ask();
      if (tell === null) throw new Error(`${world.name}: nothing is asked on ${tick}`);
      said = reasonsOf(tell);
      const beat = tell.held;
      if (beat !== null) {
        held = true;
        prompt = tell.prompt;
        for (const click of clicks) {
          const answer = respond({ beat, staged: [], next: 0 }, click);
          if (answer.kind === 'decline') throw new Error(answer.reason);
          answers.set(click, answer.kind !== 'stage' ? 'refused' : answer.costs === undefined ? 'taken' : 'costs');
        }
      }
    }
    return scripted(inputs)(on);
  });
  return { answers, held, prompt, said };
}

/** Why the tell skipped what it did, but for a decision already met. */
const reasonsOf = (tell: Tell | null) =>
  (tell?.skipped ?? []).flatMap(({ applicability }) =>
    applicability.kind === 'not-applicable' ? [applicability.reason] : [],
  );

/** Where a run Guided said nothing answers was met: the tick it is clicked before, and every input made by then. */
export interface Stuck {
  readonly tick: number;
  readonly inputs: readonly TickInput[];
}

/** Plays `inputs` through tick `after`, then only what Guided asks, each run by its marker, through `through`. */
export function follow(world: ProofWorld, inputs: readonly TickInput[], after: number, through: number) {
  const said: string[] = [];
  const made: TickInput[] = [];
  const stuck: Stuck[] = [];
  const played = play(world, through, (tick, ask) => {
    const tell = tick <= after ? null : ask();
    for (const reason of reasonsOf(tell)) {
      said.push(`${tick}: ${reason}`);
      if (reason === NOTHING_ANSWERS) stuck.push({ tick, inputs: [...made] });
    }
    const now =
      tick <= after
        ? scripted(inputs)(tick)
        : (tell?.held?.required ?? []).map((input) => {
            if (input.aim === undefined) return input.input;
            if (input.aim.mark === null) throw new Error(`${world.name}: a hold on ${tick} with no marker`);
            return walkTo(input.aim.mark.step);
          });
    made.push(...now.map((input) => beforeTick(tick, input)));
    return now;
  });
  return { ...played, said, made, stuck: stuck[0] ?? null };
}

/** Where a fight leaves the learner: their tile, the walk in force and what they are attacking. */
export function placeAfter(samples: readonly Sample[]): string {
  const { state, walkTarget, attacking } = samples[samples.length - 1];
  return `${state.playerPosition}|${walkTarget}|${state.playerIsRunning}|${attacking && state.attackTarget}`;
}

/** One of `taken` for each different place it leaves the learner. */
export const placesOf = <Click extends { readonly place: string }>(taken: readonly Click[]) => [
  ...new Map(taken.map((each) => [each.place, each])).values(),
];

/** A Drill of `inputs` against `failsOn`, the fight's own first failure: null where the two agree, else both. */
export function drillAgainst(
  world: ProofWorld,
  through: number,
  inputs: readonly TickInput[],
  failsOn: (samples: readonly Sample[]) => number | null,
): { readonly passed: boolean; readonly mismatch: string | null } {
  const { samples, passed, failed } = play(world, through, scripted(inputs));
  const fight = failsOn(samples);
  const agrees = (fight === null) === passed && fight === failed;
  return {
    passed: passed === true,
    mismatch: agrees ? null : `the Drill ${passed === true ? 'passed' : `failed on ${failed}`}, the fight ${fight}`,
  };
}

/** `example` with the input on `tick` made by `inputs` instead. */
export const instead = (example: readonly TickInput[], tick: number, inputs: readonly TickInput[]) => [
  ...example.filter((each) => each.beforeTick !== tick),
  ...inputs,
];
