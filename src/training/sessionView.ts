import type { NextStep } from '../components/trainingCourses';
import type { AttackStyleOption } from '../types/attackStyles';
import { OSRS_TICK_MS, type PrayerType } from '../types/simulation';
import type { HelpToggles } from './help';
import { DEFAULT_HELP } from './help';
import { type CycleReport, type EntryState, practicesOpenEnded } from './judge';
import type {
  CountBeat,
  CycleStudy,
  LapCheck,
  LapPart,
  LapPlace,
  LapSign,
  LessonMarkers,
  LessonTeaching,
  MethodDetails,
  OffsetInput,
  SetupFilter,
  TakeInput,
  Tech,
  TechPurpose,
  Tile,
  TrainingTopic,
} from './model';
import { loadAllTechProgress, type TechProgress } from './progress';
import { sectionCycles, variationsOf, watchOpensOn } from './tech';

/**
 * What a training UI renders: one immutable snapshot of a {@link TrainingSession}, read through its
 * `subscribe`/`getSnapshot` pair. A new snapshot is published at most once per committed tick, plus
 * once per learner action or finished preparation, never per animation frame. Everything a strip or
 * panel shows is in it; no further lookups are needed.
 *
 * A tick lasts `tickMs` (600 ms, `OSRS_TICK_MS`, in this phase). To animate between ticks, advance
 * from the published `offset` (or transport `position`) at that rate from the moment the snapshot
 * arrived. The ghost and the pointer read the example track instead, which publishes nothing.
 */
export interface TrainingSessionView {
  readonly techId: string;
  readonly title: string;
  readonly mode: TrainingMode;
  readonly phase: TrainingPhase;
  /** What the learner can do right now. */
  readonly actions: TrainingActions;
  /** The decision prompt of the beat on this tick (`now`) or the next one coming; null when none. */
  readonly prompt: PromptView | null;
  /** The latest verdict; it stays until the next replaces it, through re-arms and mode switches. */
  readonly lastVerdict: VerdictView | null;
  /**
   * Why the fight stopped, in one line, whatever the verdict: the last section's `until` ending or its
   * `endsWhen` ending, once its signal ended the attempt or practice, until the fight is set up again.
   * Null otherwise.
   */
  readonly ending: string | null;
  /**
   * A preview: Watch opened beside a menu that shows the lesson (see the session's `preview` option).
   * The cue strip has nothing to add to it.
   */
  readonly preview: boolean;
  /**
   * The step markers to draw, when the mode's toggle is on (`help.stepMarkers`; in Drill
   * `help.drillStepMarkers`): every tell of the run shown so far in Watch, a preview, a drill and
   * Review (the scene's displayed tick picks which show), the held tell only while Guided holds on it.
   */
  readonly stepMarks: readonly StepMarkView[] | null;
  /**
   * The object markers to draw: the same markers as {@link stepMarks}, under the same toggles and on
   * the same tells, for a decision that is a click on a scenery object rather than a ground click.
   */
  readonly objectMarks: readonly ObjectMarkView[] | null;
  /**
   * The latest slip in the learner's open cycle of a live Drill, the first included, said as it
   * happens: a hazard firing, an outcome failing or a checkpoint missed, whether or not it decided
   * the cycle. A new object only when a new slip is observed (the strip can key on it); null when the
   * cycle closes (its report says the rest), on re-arm, and in Guided, Watch, Review and recording.
   * It changes no verdict, count, report, progress or assisted status.
   */
  readonly slip: SlipView | null;
  /**
   * What a live Drill is saying of a required check that went against the learner, as it happens: the
   * slip, for as long as all it shows takes to read ({@link missWords}: the lead, the reason and its
   * tip; `readingTicks`), then null.
   * One at a time, like the note: a miss that comes while another is still being read waits its turn,
   * and is dropped if that does not come soon. When an attempt ends on a miss it is that miss, and it
   * stays through the `verdict` phase, until the next attempt is set up ({@link verdictWaitMs}) or the
   * learner restarts. Null outside a Drill's `live` and `verdict` phases. It changes no verdict, count,
   * report or progress. The session always sets it; optional only so hand-built views compile.
   */
  readonly missed?: SlipView | null;
  /**
   * In a Drill's `verdict` phase, how long that phase lasts before the next attempt is set up, in
   * milliseconds from the verdict: the time its result takes to read, a miss with its tip
   * ({@link missWords}) or a clean one with its ending and next lesson ({@link cleanWords}). Constant
   * while the phase lasts; null otherwise. A restart ends the wait at once. The session always sets it; optional only so hand-built views compile.
   */
  readonly verdictWaitMs?: number | null;
  /**
   * The run is over now and nothing starts by itself: a lesson that rests at its end
   * ({@link drillRepeats} false) does so in a Drill's `verdict` phase or after a Guided run played
   * through, until the learner restarts (`restart`). A lesson that repeats says when in {@link verdictWaitMs}.
   * The session always sets it; optional only so hand-built views compile.
   */
  readonly awaitsRestart?: boolean;
  /** The lesson's own rule ({@link drillRepeats}), whatever the run is doing: its Drill starts again by itself. */
  readonly drillRepeats: boolean;
  /** A paused lesson's feedback stays with the attempt, even if the player continues unscored. */
  readonly attemptEnd?: {
    readonly passed: boolean;
    readonly reason: string | null;
    readonly tip: string | null;
    readonly fight: 'paused' | 'playing' | 'ended';
    /** The player fought on after the attempt, unscored; false while the fight is still the attempt's own. */
    readonly continued: boolean;
    readonly measures: CycleReport['measures'];
  };
  /**
   * The line said between decisions right now, for as long as it takes to read (`readingTicks`), after
   * it happens; see {@link NoteView}.
   */
  readonly note: NoteView | null;
  /**
   * The Drill's latest settled cycles in full, each observed to its end: an open-ended drill's last
   * cycle, or a one-shot attempt's cycles so far. They stay, as `lastVerdict` does, until the next
   * unit settles one, and are the same array until then. Optional only so hand-built views compile.
   */
  readonly reports?: readonly CycleReportView[];
  readonly stats: StatsView;
  /** The latest judged units, oldest first, at most {@link RECENT_RESULTS}. */
  readonly recent: readonly RecentResult[];
  /**
   * The settled results of this session, oldest first, at most {@link RECEIPT_LIMIT}: one per settled
   * unit, see {@link ResultReceipt}. The same array until another unit settles; each receipt is frozen,
   * so one held after it leaves the list stays readable.
   */
  readonly receipts: readonly ResultReceipt[];
  /** The receipt whose miss Review plays now (its frames are kept); null when none can be reviewed. */
  readonly reviewableReceipt: number | null;
  /** The cycle being played (Solo and Watch); null between cycles, before and after an attempt, and in Review. */
  readonly cycle: CycleView | null;
  /**
   * The lesson's lap as its sign's parts, and where the learner is in it (`Tech.lap`): on the frame shown
   * in Watch and Review, and in their own fight in Guided and Drill. Before a run it stands at the start.
   * Null once an attempt is over, and for a lesson whose method has no sign. Optional only so hand-built
   * views compile.
   */
  readonly lap?: LapView | null;
  /**
   * Whether the learner's lap is a good one, in words, for a Tech that reads it (`Tech.check`), on the same frames
   * as `lap`. Null once an attempt is over and for a lesson that has none. Optional only so hand-built views compile.
   */
  readonly check?: LapCheck | null;
  /** While an attempt waits for a start (a section's, or the entry's): its name, for "waiting for <it>". */
  readonly waitingFor: string | null;
  /** Finding the rhythm, in cycle or lost; null for a Tech without an entry. */
  readonly entry: EntryState | null;
  /** The miss Review replays: the most recent failure in Solo. Null when there is nothing to review. */
  readonly review: ReviewAnchor | null;
  /** Watch and Review playback; null in Solo. */
  readonly transport: TransportView | null;
  readonly help: HelpToggles;
  /** Set in the `error` phase only. */
  readonly error: ErrorView | null;
  /** The committed tick the view reflects, or the tick of the frame shown in Watch and Review; null before any. */
  readonly tick: number | null;
  /**
   * The count (`Tech.count`) running on `tick`, which the Tick Counter shows ({@link countNumber}): the
   * displayed frame's in Watch and Review, else the learner's own fight's. Null while none runs: before
   * the first start, past its last number and once the last judged tick has passed. Undefined where the
   * lesson keeps no count: it has none, or its fight is over or handed back. The same object while one
   * count runs.
   */
  readonly count?: CountView | null;
  /** Guided's state; null in every other mode. */
  readonly guided: GuidedView | null;
  /**
   * The example no longer matches the learner's world (Drill, Guided, and the frame shown in Review),
   * so the ghost and the pointer show nothing until it does again, or the ghost plays it only as a
   * reference (`OutOfSyncView.reference`); null while it matches.
   */
  readonly outOfSync: OutOfSyncView | null;
  /**
   * Why the ghost plays the example only (a reference's reason), for the rail of a live Drill or
   * Guided run with the ghost on: set only on a tick the rail's line is free of everything before it
   * (`railNote`: a miss, a skip, a note; a hold replaces the rail), on while the reference lasts and
   * after it for the rest of its reading time in ticks shown. A reference that ends before its turn
   * is never said. Null otherwise. The session always sets it; optional only so hand-built views
   * compile.
   */
  readonly referenceNote?: string | null;
  /**
   * The drill's unit in progress counts as assisted, as it will be stored: the ghost was on in it, or is
   * on while its result can still change. Before a run, whether the ghost is on. Shown, never stored.
   * Drill only.
   */
  readonly assisted: boolean;
  /** How long one tick lasts now, in ms: animate between ticks at this rate. */
  readonly tickMs: number;
  /**
   * Recording a take by playing (development builds only); null where the session cannot record.
   * Optional only so hand-built views compile.
   */
  readonly authoring?: AuthoringView | null;
  /**
   * Which world of a Tech with variations is shown: in Watch (each viewing the next), in Review (the
   * one that was played) and while recording. Null in a drill, which never says before the fight
   * shows it, and for a Tech without variations. Optional only so hand-built views compile.
   */
  readonly variation?: VariationView | null;
  /**
   * The Tech's sections that have a name for the learner, by section id; see {@link cycleName}. Optional
   * only so hand-built views compile.
   */
  readonly sectionNames?: SectionNames;
  /**
   * Watch as a study activity: its held opening, playback state, the variation's authored teaching
   * and the inspectable cycle marks. Null outside Watch. Optional only so hand-built views compile.
   */
  readonly watch?: WatchView | null;
  /**
   * What Guided and Drill may say of the lesson before the fight shows which world it deals: the
   * Tech's own teaching, never a variation's override (which can name an outcome the learner must
   * read). Null outside Guided and Drill, and for a Tech without teaching. Watch says its own world's
   * (`WatchView.teaching`). Optional only so hand-built views compile.
   */
  readonly practiceTeaching?: LessonTeaching | null;
  /**
   * The static markers of the world shown (`Variation.markers`, else the Tech's own), the authored
   * object itself: only that world's wall, say. Worlds of one setup and arrangement
   * mark the same tiles (`tech()` checks), so they never tell a recognition outcome apart.
   */
  readonly markers: LessonMarkers;
  /**
   * No attempt is recorded on any lesson yet (`hasRecordedAttempt`): the rule for what counts is
   * still to be said before practice. In every mode and state, until one is recorded. Optional only
   * so hand-built views compile.
   */
  readonly practiceRuleDue?: boolean;
  /**
   * The latest judged unit's receipt (a clean pass or a miss, assisted or not), from {@link receipts}:
   * it stays through retries, re-arms and mode switches until another unit settles. Null before any.
   * Optional only so hand-built views compile.
   */
  readonly latestJudged?: ResultReceipt | null;
  /**
   * Where to go next in the lesson's course (`nextStep`): read when the session opens, on its first
   * deliberate Guided or Drill start, and again after each recorded attempt. Null when the course has
   * nothing to suggest or the session has no course. Optional only so hand-built views compile.
   */
  readonly next?: NextStep | null;
  /**
   * The unit running now, as its receipt will number it: in a Drill, the judged unit in play (`unit`
   * of the receipt it will settle into); in Guided, the session's Guided run (Guided files no numbered
   * receipt). Null when nothing runs: ready, a verdict, Watch, an error, Review. Optional only so
   * hand-built views compile.
   */
  readonly runningAttempt?: number | null;
  /**
   * While Review holds the session (`closeReview`), what Back returns to: the mode held, and its
   * attempt (`runningAttempt` when one runs; in a Drill's verdict the attempt just settled; otherwise
   * the one Back leads to next). Null at all other times. Optional only so hand-built views compile.
   */
  readonly reviewReturn?: { readonly attempt: number; readonly mode: TrainingMode } | null;
}

/**
 * What Watch shows beside its transport. Derived from the session's playback; never a second clock.
 * The layout around it must not move between states: `opening` and `ended` are held frames, and
 * seeking to the first frame is `paused`, not `opening`.
 */
export interface WatchView {
  /** `opening`: the settled first frame before the learner presses Play; nothing has moved yet. */
  readonly state: 'opening' | 'playing' | 'paused' | 'ended';
  /** The world shown, as an index into the Tech's variations (0 without variations). */
  readonly variation: number;
  /**
   * The shown world's resolved teaching: its `opening`, if any, and `focus` before and during play, its
   * `ending`, if any, once ended.
   */
  readonly teaching: Partial<LessonTeaching>;
  /** The Tech's cycle study mapped onto this playback; null when the Tech declares none. */
  readonly study: StudyView | null;
}

export interface StudyView {
  /** The repeating cycle's length in ticks. */
  readonly lengthTicks: number;
  readonly marks: readonly StudyMarkView[];
  /** Index into `marks` of the latest mark at or before the shown frame; null before the first. */
  readonly current: number | null;
}

export interface StudyMarkView {
  /** Ticks from the cycle's start sample. */
  readonly offset: number;
  /** The opponent's action (drawn below the transport line); false for the learner's (above it). */
  readonly opponent: boolean;
  /** The few characters drawn on the transport ("1", "Repeat"). */
  readonly tag: string;
  /** The inspection heading: the action ("Second swing: run now"). */
  readonly label: string;
  readonly observation: string;
  /** The study's `emphasis` names this mark: the part this lesson teaches. */
  readonly emphasis: boolean;
  /** The next cycle's first action (`StudyMark.repeat`): draw it apart, as the pattern starting over. */
  readonly repeat: boolean;
  /**
   * The transport position (frame index) of this mark's sample, for seeking to it; null when the
   * mark lies outside this example's playable span and is shown as context only.
   */
  readonly frame: number | null;
}

/**
 * `study` on a playback of `frames` (one per committed tick, in order): each mark's frame is the one
 * whose tick is the mark's sample, `startTick + offset`, where `startTick` is the sample of the study
 * cycle's offset 0 (the played cycle's start less `CycleStudy.clipStartOffset`); null where no frame
 * has it, and for every mark while `startTick` is null (nothing played yet, or no cycle opened). The
 * current mark is the latest whose sample is at or before `shownTick`, the learner's own where two
 * share it.
 */
export function studyView(
  study: CycleStudy,
  frames: readonly { readonly tick: number }[],
  startTick: number | null,
  shownTick: number | null,
): StudyView {
  const firstTick = frames[0]?.tick ?? 0;
  const frameOf = (tick: number): number | null => {
    const index = tick - firstTick;
    return frames[index]?.tick === tick ? index : null;
  };
  const emphasis = new Set(study.emphasis ?? []);
  const marks = study.marks.map(
    (mark, index): StudyMarkView => ({
      offset: mark.offset,
      opponent: mark.by === 'opponent',
      tag: mark.tag,
      label: mark.label,
      observation: mark.observation,
      emphasis: emphasis.has(index),
      repeat: mark.repeat === true,
      frame: startTick === null ? null : frameOf(startTick + mark.offset),
    }),
  );
  let current: number | null = null;
  if (startTick !== null && shownTick !== null) {
    for (const [index, mark] of study.marks.entries()) {
      const tick = startTick + mark.offset;
      if (tick > shownTick) continue;
      const best = current === null ? null : study.marks[current];
      const later = best === null || mark.offset > best.offset;
      const learnersOnSame =
        best !== null && mark.offset === best.offset && best.by === 'opponent' && mark.by !== 'opponent';
      if (later || learnersOnSame) current = index;
    }
  }
  return { lengthTicks: study.lengthTicks, marks, current };
}

/** A section's name for the learner (`Section.name`), and whether it plays more than once. */
export interface SectionNameView {
  readonly name: string;
  readonly repeats: boolean;
}

export type SectionNames = Readonly<Record<string, SectionNameView>>;

/**
 * A cycle as the learner calls it: a named section that plays once by its name alone ("Opening"), a
 * repeating one with the cycle's number ("Cycle 5"). Null for a section without a name (and `entry`),
 * which the caller words as it always has.
 */
export function cycleName(names: SectionNames | undefined, sectionId: string, cycle: number): string | null {
  const section = names?.[sectionId];
  if (section === undefined) return null;
  return section.repeats ? `${section.name} ${cycle}` : section.name;
}

/** The names of a Tech's named sections, for {@link TrainingSessionView.sectionNames}. */
export function sectionNamesOf(tech: Tech): SectionNames {
  return deepFreeze(
    Object.fromEntries(
      tech.sections.flatMap((section) =>
        section.name === undefined ? [] : [[section.id, { name: section.name, repeats: sectionCycles(section) > 1 }]],
      ),
    ),
  );
}

/** A settled cycle's report (see `CycleReport`), and which cycle it is. */
export interface CycleReportView extends CycleReport {
  readonly sectionId: string;
  /** 1-based. */
  readonly cycle: number;
}

/** One world of a Tech's variations, by name. */
export interface VariationView {
  readonly name: string;
  /** 0-based, in the Tech's `variations` order. */
  readonly index: number;
  readonly count: number;
}

/**
 * Authoring by playing. `recording`: the author plays the prepared situation as a drill (`mode` is
 * `solo`, the verdicts show in `lastVerdict`, nothing is counted) and every input is kept as it reaches
 * the engine; it ends when the attempt does, or on stop. `done`: the recording is over; `take` follows
 * once the take is extracted and certified.
 */
export interface AuthoringView {
  readonly state: 'idle' | 'recording' | 'done';
  /** Inputs kept so far (`recording`) or in the finished recording (`done`). */
  readonly inputs: number;
  /** The result of the finished recording; null until it is ready. */
  readonly take: AuthoredTake | null;
  /**
   * The Tech's variations an author can record, by name, in `record(index)` order; empty for a Tech
   * without variations. Optional only so hand-built views compile.
   */
  readonly variations?: readonly string[];
}

/** A finished recording as a take: its source text and its certification. */
export interface AuthoredTake {
  /**
   * TypeScript for the Tech file: each span's `example`, with no decision marked. Null when something
   * recorded cannot be part of a take (`rejected`): no almost-correct take is ever offered.
   */
  readonly snippet: string | null;
  /** The take passes its goal and reproduces what was played, frame for frame: ready to paste. */
  readonly usable: boolean;
  /** Recorded inputs a take cannot hold, in order. */
  readonly rejected: readonly RejectedInput[];
  /** Spans played more than once whose cycles differ from the one extracted (the first). */
  readonly disagreements: readonly CycleDisagreement[];
  /** The take performed quietly against the Tech's goal; null when it was not performed (`rejected`). */
  readonly goal:
    | { readonly passed: true }
    | { readonly passed: false; readonly tick: number; readonly reason: string }
    | null;
  /** Where the take's frames first differ from the played ones; null when they match or were not compared. */
  readonly firstDifference: FrameDifference | null;
  /** Everything above as lines, for a plain display or the console. */
  readonly report: readonly string[];
}

export interface RejectedInput {
  /** Applied before advancing this tick. */
  readonly tick: number;
  /** The input's kind or action type (`walk`, `protectionPrayer`, `interfaceClick`). */
  readonly type: string;
  readonly reason: string;
}

export interface CycleDisagreement {
  /** The section id, or `entry`. */
  readonly spanId: string;
  readonly cycle: number;
  /** Inputs, as the snippet writes them, that only the first cycle or only this one had. */
  readonly onlyFirst: readonly string[];
  readonly onlyThis: readonly string[];
  /** Offsets where both made the same inputs, in another order: each cycle's, as the snippet writes them. */
  readonly reordered: readonly {
    readonly offset: number;
    readonly first: readonly string[];
    readonly played: readonly string[];
  }[];
}

export interface FrameDifference {
  readonly tick: number;
  /** The player frame's field (`tile`, `prayers`, `intents`...), or `recording` when the play ended first. */
  readonly field: string;
  readonly take: string;
  readonly played: string;
}

/**
 * The learner-facing modes: Drill (`solo`, judged), Guided (the fight holds on each decision beat
 * until the learner answers with the real control; never scored), Watch and Review. The ghost is a
 * help toggle, not a mode.
 */
export type TrainingMode = 'solo' | 'guided' | 'watch' | 'review';

/**
 * - `preparing`: applying the situation (or pre-rolling the example); the fight clock is held.
 * - `ready`: Solo (or Guided) is set up and waits for the learner to start the first attempt.
 * - `live`: a Solo attempt is running. Misses show in `lastVerdict` and play continues. In Guided,
 *   the fight runs between beats at the learner's own pace; see `guided` for its state.
 * - `holding`: Guided holds the fight on a decision beat until the learner answers; see `guided.hold`.
 * - `verdict`: a one-shot attempt (or an open-ended drill that ran out) has ended; the verdict shows
 *   briefly and the session re-arms the situation on its own.
 * - `watching`: the demonstration plays on the learner's character; `paused`: it is paused or ended.
 * - `reviewing`: Review is showing the learner's own frames of the miss.
 * - `error`: the drill could not be set up or stopped on an internal error; see `error`.
 */
export type TrainingPhase =
  | 'preparing'
  | 'ready'
  | 'live'
  | 'holding'
  | 'verdict'
  | 'watching'
  | 'paused'
  | 'reviewing'
  | 'error';

/** Availability flags; a disabled action is a no-op if called anyway. */
export interface TrainingActions {
  /** Start the first Solo attempt (in `ready`). */
  readonly start: boolean;
  /** Re-arm the situation now (Solo and Guided, also mid-preparation and to retry after an error); never counts as a miss. */
  readonly restart: boolean;
  /** Switch to Solo, from a fresh ready state. */
  readonly solo: boolean;
  /** Switch to Guided, from a fresh ready state. */
  readonly guided: boolean;
  /** Show the demonstration. */
  readonly watch: boolean;
  /** Open Review on the most recent miss. */
  readonly review: boolean;
  readonly exit: boolean;
}

export interface PromptView {
  readonly text: string;
  /** The beat's input offset in its cycle: the input lands before advancing that tick of the cycle. */
  readonly offset: number;
  /** True on the sample that shows the tell, the last before the input must land. */
  readonly now: boolean;
}

/** One running count: `startTick` is its 1, and it shows through `startTick + length - 1`. */
export interface CountView {
  readonly startTick: number;
  readonly length: number;
  /** The number to click on, where the lesson is that one (`TickCount.beat`): the rail draws the count too. */
  readonly beat?: CountBeat;
}

/** The number `view`'s count is on: the tick a click made now is made during. Null while none runs. */
export function countNumber({ count, tick }: Pick<TrainingSessionView, 'count' | 'tick'>): number | null {
  return count == null || tick === null ? null : tick - count.startTick + 1;
}

export interface VerdictView {
  readonly passed: boolean;
  readonly tick: number;
  /** The section (or `entry`) and the 1-based cycle; both null for a whole attempt's pass. */
  readonly sectionId: string | null;
  readonly cycle: number | null;
  /** What failed (a hazard, outcome or checkpoint name); null for a pass. */
  readonly evidence: string | null;
  /** Why, in words the learner can act on; null for a pass. */
  readonly reason: string | null;
}

/** What is counted: cycles in open-ended practice, otherwise whole attempts. */
export type JudgedUnit = 'cycle' | 'attempt';

/** Facts only: there is no target, goal-reached state or mastery. */
export interface StatsView {
  readonly unit: JudgedUnit;
  /** Stored, for the Tech's current goal version. */
  readonly attempts: number;
  readonly cleanPasses: number;
}

/** The most settled results a session keeps; the oldest goes first. */
export const RECEIPT_LIMIT = 50;
/** The most distinct slips a receipt keeps, in the order they happened. */
export const RECEIPT_SLIPS = 8;

/**
 * What a settled unit came to. `interrupted`: closed with no verdict by the fight itself (the boss
 * defeated, the fight's end, an `until` signal); a unit the learner left by switching or restarting
 * settles nothing.
 */
export type ReceiptOutcome = 'clean' | 'miss' | 'interrupted';

/**
 * One settled unit, as it stood when it settled: a Drill attempt (one-shot Tech) or loop (open-ended
 * practice), or the ending that stopped a run. Small and immutable; nothing in it changes afterward.
 */
export interface ResultReceipt extends MissHelp {
  /** Unique in the session, increasing: a stable key. */
  readonly id: number;
  /** The counted unit's `RecentResult.id`; null for one not counted (interrupted, or an ending alone). */
  readonly unit: number | null;
  readonly techId: string;
  /** Drill settles units; Guided, never judged, files only the ending that stopped it. */
  readonly mode: 'solo' | 'guided';
  /** Null only on an ending receipt with no unit of its own: nothing was open when the run ended. */
  readonly outcome: ReceiptOutcome | null;
  /** The loop in open-ended practice; both null for a whole one-shot attempt or an ending alone. */
  readonly sectionId: string | null;
  readonly cycle: number | null;
  /** The tick it settled on. */
  readonly tick: number;
  /** Played with the ghost (shown, never stored). */
  readonly assisted: boolean;
  /** A miss's evidence and reason, as `lastVerdict` words them; null otherwise. */
  readonly evidence: string | null;
  readonly reason: string | null;
  /** The tip for the check a miss failed on (`Tip`), as its advice; null for none. Optional only so hand-built receipts compile. */
  readonly tip?: string | null;
  /** The distinct slips (name and reason) it showed, in order, at most {@link RECEIPT_SLIPS}. */
  readonly slips: readonly SlipView[];
  /** Its settled cycle reports: a loop's own, a one-shot attempt's every cycle. */
  readonly reports: readonly CycleReportView[];
  /**
   * The aids a Drill unit was played with: each that was on at any point while its result could still
   * change (the rule that makes it `assisted`), fixed when it settled. Absent on an ending alone.
   */
  readonly aids?: ReceiptAids;
  /** The ending that stopped the run, when this unit carried it. */
  readonly ending: string | null;
  /**
   * For a miss: the lessons that practice alone what it missed, one entry per required check it
   * missed that names one (`practicedIn`), in the order missed; never this lesson itself, never for a
   * reminder. An offer to show, nothing more: see {@link practiceOffers} for their titles. The session
   * always sets it, empty when there is none; optional only so hand-built receipts compile.
   */
  readonly practice?: readonly PracticeRef[];
}

/** Where a miss can go next. */
export interface MissHelp {
  /** The lessons that practice what it missed; {@link practiceOffers} titles them. */
  readonly practice?: readonly PracticeRef[];
  /** The setup it was played on (`Variation.setup`), which is seen from the start; absent without one. */
  readonly setup?: string;
  /**
   * In a lesson with several cases: the example of the case it was, once the fight had shown the learner
   * which (`caseTell`). Absent until then, so nothing names a case early.
   */
  readonly matching?: MatchingExample;
}

/** The example of the very world a miss was played on. */
export interface MatchingExample {
  /** Its index in the lesson's variations. */
  readonly variation: number;
  /** It shows the way back from a mistake or a wait (`Tech.recovery`), not the case played clean. */
  readonly recovery: boolean;
}

/** A Drill's two aids: the ghost (`HelpToggles.ghost`) and its step markers (`HelpToggles.drillStepMarkers`). */
export interface ReceiptAids {
  readonly ghost: boolean;
  readonly stepMarkers: boolean;
}

/** The lead a Drill's miss is said under, as it happens and in its verdict. */
export const MISS_LEAD = 'Missed.';
const CLEAN_LEAD = 'Clean.';

/**
 * Everything a Drill shows for one miss, as the words it is timed by: the lead, the reason, and the
 * tip when the check has one. The session times `missed` and the wait after a miss on these
 * (`readingTicks`), so a presenter that shows all three needs no timer of its own.
 */
export function missWords(slip: Pick<SlipView, 'reason' | 'tip'>): string {
  return [MISS_LEAD, slip.reason, ...(slip.tip ? [slip.tip] : [])].join(' ');
}

/**
 * What a clean result shows, as the words its wait is timed by: the lesson, that it was clean, why an
 * assisted one was not recorded, why the fight stopped, and the lesson it offers next.
 */
export function cleanWords(result: {
  readonly title: string;
  readonly unrecorded: string | null;
  readonly ending: string | null;
  readonly next: string | null;
}): string {
  return [result.title, CLEAN_LEAD, result.unrecorded, result.ending, result.next].filter(Boolean).join(' ');
}

/** The lead a reference's reason is said under (`referenceNote`, `OutOfSyncView.reference`): the ghost is not hidden. */
export const REFERENCE_LEAD = 'Example only.';

/** A missed required check and the Tech that practices its mechanic on its own. */
export interface PracticeRef {
  /** The check's name, as the receipt's `evidence` and `slips` name it. */
  readonly check: string;
  readonly techId: string;
  /** The world to open it on (`Outcome.practicedOn`), and the setup the miss was made on; absent, its usual example. */
  readonly on?: { readonly arrangement: string; readonly setup?: string };
}

/** A lesson to offer after a miss: starting it is choosing it in the chooser, by its id. */
export interface PracticeOffer {
  readonly techId: string;
  readonly title: string;
  /** The missed checks it practices, by name. */
  readonly checks: readonly string[];
  /** The world its example opens on, by index in its variations; absent, its usual one. */
  readonly variation?: number;
  /** The setup the miss was made on, where the lesson has a world there: it opens on that one. */
  readonly setup?: string;
  /** Separate practice in no list (`Tech.practiceFor`): it has no page to open, so the offer starts it. */
  readonly unlisted?: true;
}

/**
 * The lessons a result offers, with their titles from `techs` (the catalog), one per lesson in the
 * order missed. A reference to a Tech not in `techs` offers nothing.
 */
export function practiceOffers(receipt: MissHelp | null, techs: readonly Tech[]): readonly PracticeOffer[] {
  const offers: (Omit<PracticeOffer, 'checks'> & { checks: string[] })[] = [];
  for (const { check, techId, on } of receipt?.practice ?? []) {
    const tech = techs.find((candidate) => candidate.id === techId);
    if (tech === undefined) continue;
    const variation = on === undefined ? -1 : arrangedWorld(tech, on);
    const offer = offers.find((each) => each.techId === techId);
    if (offer === undefined) {
      offers.push({
        techId,
        title: tech.title,
        checks: [check],
        ...(variation < 0 ? {} : { variation }),
        ...(receipt?.setup !== undefined && tech.variations?.some(({ setup }) => setup === receipt.setup)
          ? { setup: receipt.setup }
          : {}),
        ...(tech.practiceFor === undefined ? {} : { unlisted: true }),
      });
    } else if (!offer.checks.includes(check)) offer.checks.push(check);
  }
  return deepFreeze(offers);
}

/** The first world of `tech` in `arrangement`, on `setup` where it has one there; -1 for none. */
function arrangedWorld(tech: Tech, { arrangement, setup }: NonNullable<PracticeRef['on']>): number {
  const worlds = tech.variations ?? [];
  const same = worlds.findIndex((world) => world.arrangement === arrangement && world.setup === setup);
  return same >= 0 ? same : worlds.findIndex((world) => world.arrangement === arrangement);
}

/** The lesson that practices a check alone, and its arrangement for it (`Outcome.practicedIn`, `practicedOn`). */
export interface PracticedIn {
  readonly techId: string;
  readonly arrangement?: string;
}

/**
 * Each required check of `tech` that names the Tech practicing it alone, by section and then by the
 * check's name: two sections may judge a check of the same name and send its miss to different lessons.
 */
export function practiceRefsOf(tech: Tech): ReadonlyMap<string, ReadonlyMap<string, PracticedIn>> {
  const refs = new Map<string, Map<string, PracticedIn>>();
  for (const { id, goal } of tech.sections) {
    const section = new Map<string, PracticedIn>();
    for (const check of [...goal.avoid, ...goal.expect, ...goal.checkpoints]) {
      if (check.practicedIn === undefined || check.reminder !== undefined) continue;
      const arrangement = 'practicedOn' in check ? check.practicedOn : undefined;
      section.set(check.name, { techId: check.practicedIn, ...(arrangement === undefined ? {} : { arrangement }) });
    }
    refs.set(id, section);
  }
  return refs;
}

/**
 * The lessons a miss offers, from what it settled with: the verdict's own check first (missed in
 * `section`), then every required check each settled cycle report has against it, in order (its
 * hazards that fired, its outcomes and checkpoints not met), each resolved in its report's own
 * section and listed once. Read from the reports, not from the slips kept for display: the judge
 * names one slip a sample and a receipt keeps only a few. Never `own`, the lesson itself.
 */
export function practiceRefsFor(
  refs: ReadonlyMap<string, ReadonlyMap<string, PracticedIn>>,
  own: string,
  miss: {
    readonly evidence: string | null;
    readonly section: string | null;
    readonly reports: readonly CycleReportView[];
  },
  /** The setup of the world the miss was made in. */
  setup?: string,
): PracticeRef[] {
  const missed: { readonly sectionId: string; readonly check: string }[] = [];
  const primary = miss.section ?? miss.reports.find((report) => !report.passed)?.sectionId ?? null;
  if (miss.evidence !== null && primary !== null) missed.push({ sectionId: primary, check: miss.evidence });
  for (const report of miss.reports) {
    for (const hazard of report.hazards) {
      if (hazard.count > 0) missed.push({ sectionId: report.sectionId, check: hazard.name });
    }
    for (const evidence of report.missed) missed.push({ sectionId: report.sectionId, check: evidence.name });
  }
  const offered: PracticeRef[] = [];
  for (const { sectionId, check } of missed) {
    const practiced = refs.get(sectionId)?.get(check);
    if (practiced === undefined || practiced.techId === own) continue;
    const { techId, arrangement } = practiced;
    if (offered.some((ref) => ref.check === check && ref.techId === techId)) continue;
    const on = arrangement === undefined ? {} : { on: { arrangement, ...(setup === undefined ? {} : { setup }) } };
    offered.push({ check, techId, ...on });
  }
  return offered;
}

export interface RecentResult {
  /** The unit's 1-based number in this session; a stable list key. */
  readonly id: number;
  readonly passed: boolean;
  /** Present on a unit played with the ghost: shown, but never stored. */
  readonly assisted?: true;
}

/**
 * Guided holds every decision of the run, from the first to the last, whatever the learner did
 * before; a miss or a reminder never stops it (see {@link NoteView}).
 * - `between`: the fight runs to the next beat at the learner's pace, their input allowed; the
 *   example's supporting inputs are theirs to make.
 * - `holding`: held on a beat's tell sample, fight audio suspended, until the learner answers with
 *   the real control; see `hold`.
 * - `done`: the run is over. At its authored end the fight is set up again and waits for the
 *   learner (`playedThrough`); ended early, it is set up again and guided from the start (a
 *   `restarted` note says why).
 */
export interface GuidedView {
  readonly state: 'between' | 'holding' | 'done';
  readonly hold: HoldView | null;
  /**
   * The latest beat (or part of one) Guided did not hold for, because the Tech's binding said it asked
   * nothing of the learner then (a Tech with no guidance never skips); it gives way to the next beat.
   * The session always sets it, null when there is none; optional only so hand-built views compile.
   */
  readonly skipped?: SkippedBeatView | null;
  /**
   * What Guided asks for while the fight runs on (`OffsetInput.flow`): `now`, the click due before the next
   * tick, with the latest wrong answer to it; otherwise the next one coming. When a due click has not been
   * made by its tick the fight is held for it, and it is the `hold`. Null when the next decision holds
   * anyway. The session always sets it; optional only so hand-built views compile.
   */
  readonly flow?: { readonly text: string; readonly now: boolean; readonly wrong: string | null } | null;
  /**
   * The Guided run just ended for good (a one-attempt drill played through, or practice the boss's
   * death ended): from the end through the ready state the fight is then set up on, until the learner
   * starts anything or switches mode. Guided waits there rather than running again by itself. The
   * session always sets it; optional only so hand-built views compile.
   */
  readonly playedThrough?: boolean;
  /**
   * Played through to an ending the fight goes on after (`EndsWhen.fightGoesOn`): the fight is the
   * learner's, still running, and `ending` says so, until it ends too or is set up again. Optional
   * only so hand-built views compile.
   */
  readonly handedOver?: boolean;
}

/**
 * One slip, as the judge observed it: `name` is the hazard, outcome or checkpoint (a verdict's
 * `evidence`), `reason` its words. Of several on one tick, the first in the judge's order (hazards,
 * outcomes, checkpoints), so the slip that decides a cycle is the verdict's own failure.
 */
export interface SlipView {
  readonly tick: number;
  readonly sectionId: string;
  readonly cycle: number;
  readonly name: string;
  readonly reason: string;
  /**
   * The tip for the check that slipped (`Tip`): the advice to show with the miss. Null when the check
   * has none. The session always sets it; optional only so hand-built slips compile.
   */
  readonly tip?: string | null;
  /**
   * On a live miss of open-ended practice ({@link TrainingSessionView.missed}), whose fight goes on: what its
   * receipt will offer for this check, as no result is shown for it. A one-shot attempt waits for its verdict.
   */
  readonly help?: MissHelp;
}

/**
 * One line said between decisions as something happens, never during a hold, in neutral ink (never
 * a miss's), for a few ticks:
 * - `reminder`: a reminder check went against the learner (Drill and Guided): its advice, once per
 *   occurrence. In Guided, too, what a click that answered its step costs the next one
 *   (`GroundClickAnswer.costs`). Never a miss.
 * - `miss`: Guided only: a required check went against the learner, in its own words. Guided goes
 *   on holding every decision after it.
 * - `unguided`: Guided only: a decision it could not hold (its click cannot be judged or made), and
 *   why. The next one holds as usual.
 * - `restarted`: Guided only: the run ended before its authored end, so the fight was set up again
 *   and is guided from its first decision.
 */
export interface NoteView {
  readonly kind: 'reminder' | 'miss' | 'unguided' | 'restarted';
  readonly text: string;
}

/** A decision beat (or the part of one) Guided did not hold for, and why, in one line. */
export interface SkippedBeatView {
  /** The tell it would have held on. */
  readonly tick: number;
  /** The prompt of each input not held for, in order. */
  readonly prompt: string;
  /** `satisfied`: its purpose is already met; `not-applicable`: the decision does not arise now. */
  readonly kind: 'satisfied' | 'not-applicable';
  /** In player terms, from the Tech's binding ("Protect from Missiles is already on."). */
  readonly reason: string;
}

export interface HoldView {
  readonly sectionId: string;
  /** 1-based; for `entry`, the candidate cycle. */
  readonly cycle: number;
  /** The answer lands before advancing this offset of the cycle. */
  readonly offset: number;
  /** The committed sample held on: the one showing the tell. */
  readonly tick: number;
  /** The beat's prompt (each input's, in order, for a beat of several). */
  readonly prompt: string;
  /** What is expected, in words, one step per input of the answer, in the order they are taken. */
  readonly steps: readonly { readonly text: string; readonly done: boolean }[];
  /** The latest wrong answer's short explanation on this hold; null until one. Never a miss. */
  readonly wrong: string | null;
  /**
   * The tip for the decision held on (`Tip`): a certified rule of thumb to show with the hold. For a
   * beat of several inputs, the tip of the next one to answer. Null when it has none. The session
   * always sets it; optional only so hand-built views compile.
   */
  readonly tip?: string | null;
  /**
   * What the next step to answer clicks, for showing where it is (a prayer's panel and icon): read
   * from the held input itself, never from its words. Null for an input with nothing to identify
   * (a ground or NPC click, turning prayers off). Identification only: nothing is opened or clicked
   * for the learner. The session always sets it; optional only so hand-built views compile.
   */
  readonly target?: GuidedTarget | null;
}

/**
 * A control a Guided hold asks the learner to click: `prayer`, the prayer's own icon; `attack-style`, the
 * button of a style of the weapon they wear, by its name and its icon (`AttackStyleOption`).
 */
export type GuidedTarget =
  | { readonly kind: 'prayer'; readonly prayer: PrayerType }
  | { readonly kind: 'attack-style'; readonly name: string; readonly icon?: string };

/**
 * The control `input` clicks, when it is one a hold can point out (`HoldView.target`); else null.
 * `style`: what an attack-style click chooses on the weapon worn (`BeatInput.style`).
 */
export function guidedTarget(input: TakeInput, style?: AttackStyleOption): GuidedTarget | null {
  if (input.kind !== 'action') return null;
  const { action } = input;
  switch (action.type) {
    case 'protectionPrayer':
    case 'offensivePrayer':
    case 'independentPrayer':
      return action.prayer === null ? null : { kind: 'prayer', prayer: action.prayer };
    case 'attackStyleChange':
      return style === undefined
        ? null
        : { kind: 'attack-style', name: style.name, ...(style.icon === undefined ? {} : { icon: style.icon }) };
    default:
      return null;
  }
}

export interface OutOfSyncView {
  /** One line, in player terms. */
  readonly reason: string;
  /**
   * The ghost still plays the example, as a reference only (`ExampleMatch` `reference`): nothing of it
   * is hidden, but nothing is coached from it. Absent: the example is hidden.
   */
  readonly reference?: true;
}

/** The parts of a lap's sign this lesson plays, and where the learner is ({@link LapSign}, `LapPlace`). */
export interface LapView {
  /** The whole sign, as players write it. */
  readonly sign: string;
  /** The same introduction in the chooser and when looking up the sign during practice. */
  readonly intro?: string;
  /** In the sign's order, which need not be the order they are played in. */
  readonly parts: readonly LapPartView[];
  /** Index into `parts` of the one the lesson starts at. */
  readonly start: number;
  readonly state: LapPlace['state'];
  /** Index into `parts` of the part the learner is in; null off track. */
  readonly current: number | null;
  /** Index into `parts` of the part after it; null off track, and where the lesson ends. */
  readonly next: number | null;
  /** Off track: why, in one line. */
  readonly reason: string | null;
}

export interface LapPartView extends LapPart {
  /** Its casts made this lap, for its marks: all of them once it is behind the learner; 0 off track. */
  readonly done: number;
}

/** `tech`'s lap with the learner at `place`; at its start when there is none before a run. */
export function lapView(tech: Tech, phase: TrainingPhase, place: LapPlace | null): LapView | null {
  const { lap } = tech;
  if (lap === undefined) return null;
  const { text: sign, parts, start } = lap;
  const intro = [tech.teaching?.opening, tech.teaching?.focus].filter(Boolean).join(' ');
  if (place?.state === 'off-track') {
    const none = parts.map((part) => ({ ...part, done: 0 }));
    return { sign, intro, parts: none, start, state: 'off-track', current: null, next: null, reason: place.reason };
  }
  if (place === null && phase !== 'ready' && phase !== 'preparing') return null;
  const at = place ?? { state: 'setup', part: start, done: 0, next: null };
  // The parts are played in the sign's order, round from the start.
  const order = (part: number) => (part - start + parts.length) % parts.length;
  const done = (part: number, casts: number) => {
    if (part === at.part) return at.done;
    return at.state === 'active' && order(part) < order(at.part) ? casts : 0;
  };
  return {
    sign,
    intro,
    parts: parts.map((part, index) => ({ ...part, done: done(index, part.casts) })),
    start,
    state: at.state,
    current: at.part,
    next: at.next,
    reason: null,
  };
}

/** `tech`'s reading of the lap as `check` has it; the one it starts from while there is none before a run. */
export function checkView(tech: Tech, phase: TrainingPhase, check: LapCheck | null): LapCheck | null {
  if (tech.check === undefined) return null;
  return check ?? (phase === 'ready' || phase === 'preparing' ? tech.check.before : null);
}

export interface CycleView {
  readonly sectionId: string;
  /** 1-based; for `entry`, the candidate cycle. */
  readonly number: number;
  /** Ticks since the cycle's start sample (0 on the start sample). */
  readonly offset: number;
  /** The cycle's length in ticks: offsets run 0..length. */
  readonly length: number;
  /** The decision beats in this cycle, by input offset. */
  readonly beats: readonly BeatView[];
  /** Whether the section repeats (draw a rhythm bar) or is one decision (draw its answer window). */
  readonly repeating: boolean;
  /** Whether this cycle already has its verdict; its window still runs. */
  readonly decided: boolean;
}

export interface BeatView {
  /** Input offset: the tell shows on the sample at `offset - 1`. */
  readonly offset: number;
  readonly prompt: string;
}

export interface ReviewAnchor {
  readonly tick: number;
  readonly sectionId: string;
  readonly cycle: number;
  readonly evidence: string;
  readonly reason: string;
}

export interface TransportView {
  /** Index of the frame shown, 0-based. */
  readonly position: number;
  /** Frames that can be shown: Watch and Review have every frame before showing the first, so it equals `length`. */
  readonly captured: number;
  /** The whole playback's length in frames. */
  readonly length: number;
  readonly playing: boolean;
  /** The playback reached its end; `play` starts it again. */
  readonly ended: boolean;
}

export interface ErrorView {
  /** For the learner. */
  readonly message: string;
  /** The underlying problem, for a details disclosure or a bug report. */
  readonly detail: string;
}

/** The most judged units kept in `recent`. */
export const RECENT_RESULTS = 10;

export function judgedUnit(tech: Tech): JudgedUnit {
  return practicesOpenEnded(tech) ? 'cycle' : 'attempt';
}

/** A span's decision beats, by input offset. */
export function beatsOf(example: readonly OffsetInput[]): readonly BeatView[] {
  return example.flatMap((input) =>
    input.decision === undefined ? [] : [{ offset: input.beforeOffset, prompt: input.decision }],
  );
}

/** A deep-frozen view: fields of `overrides` replace the defaults (a Solo drill, ready to start). For tests and UI harnesses. */
export function fakeTrainingView(overrides: Partial<TrainingSessionView> = {}): TrainingSessionView {
  const view: TrainingSessionView = {
    techId: 'example-drill',
    title: 'Example drill',
    mode: 'solo',
    phase: 'ready',
    actions: { start: true, restart: true, solo: true, guided: true, watch: true, review: false, exit: true },
    prompt: { text: 'Switch now.', offset: 1, now: false },
    lastVerdict: null,
    ending: null,
    preview: false,
    stepMarks: null,
    objectMarks: null,
    slip: null,
    missed: null,
    verdictWaitMs: null,
    awaitsRestart: false,
    drillRepeats: true,
    note: null,
    stats: { unit: 'attempt', attempts: 0, cleanPasses: 0 },
    recent: [],
    receipts: [],
    reviewableReceipt: null,
    cycle: null,
    waitingFor: null,
    entry: null,
    review: null,
    transport: null,
    help: DEFAULT_HELP,
    error: null,
    tick: null,
    guided: null,
    outOfSync: null,
    assisted: false,
    tickMs: OSRS_TICK_MS,
    authoring: null,
    variation: null,
    markers: { places: [] },
    reports: [],
    ...overrides,
  };
  return deepFreeze(view);
}

/**
 * Whether a lesson's Drill starts again by itself. A whole fight and a lesson that pauses after its
 * attempt rest at their end instead, in Drill and in Guided, until the learner restarts.
 */
export function drillRepeats(lesson: Pick<Tech, 'purpose' | 'pauseAfterAttempt'>): boolean {
  return lesson.purpose !== 'fight' && lesson.pauseAfterAttempt !== true;
}

/** One row of the Tech picker. */
export interface TechListing {
  readonly id: string;
  /** The sign is readable before a session is started, even over a protected fight. */
  readonly lap?: LapView | null;
  /**
   * Its exact encounter kind (`Situation.encounter`), not the base fight: a contract's method is
   * another path than the base fight's method of the same topic.
   */
  readonly encounter: string;
  readonly title: string;
  readonly unit: JudgedUnit;
  /** Stored facts for the Tech's current goal version; null when it has none. */
  readonly progress: TechProgress | null;
  /** What the player wants from it, its picker group; null when it has none. */
  readonly purpose: TechPurpose | null;
  /** Whether its Drill starts again by itself, as the running lesson's view says it. */
  readonly drillRepeats: boolean;
  /** The mechanic or style it is about, one short label; null when it names none. */
  readonly topic: string | null;
  /**
   * What its own encounter binding says of `topic` (`Situation.trainingMenu.topics`): what it gets the
   * player, when to use it, and which of its lessons are alternatives. Null when the binding does not list it.
   */
  readonly topicInfo: TrainingTopic | null;
  /** One line: what this exercise has the learner do. */
  readonly about: string | null;
  /** The id of the Tech it adds to: a path to show, never a lock. */
  readonly buildsOn: string | null;
  /*
   * Course metadata. `listTechs` always sets these; optional only so hand-built listings compile.
   */
  /**
   * What the world Watch opens on (`watchOpensOn`) teaches, resolved over its variation
   * (`Tech.teaching`); null without a `focus`.
   */
  readonly teaching?: LessonTeaching | null;
  /** Other words a learner searches it by (`Tech.aliases`). */
  readonly aliases?: readonly string[];
  /** The exercises it is listed with (`Tech.exerciseGroup`); null when none. */
  readonly exerciseGroup?: string | null;
  /** `'phase'` for a stand-alone practice of a phase (`Tech.presentation`); null otherwise. */
  readonly presentation?: 'phase' | null;
  /** On a `method` Tech, its binding's details for the method (`TrainingMenu.methods`); null otherwise. */
  readonly method?: MethodDetails | null;
  /** On the course's start-here lesson only (`TrainingMenu.startHere`), the terms that mean it; null otherwise. */
  readonly startHere?: readonly string[] | null;
  /**
   * The course's setup filter, when this lesson has its dimension (its variations name a `setup`);
   * null when it has none and the filter never restricts it.
   */
  readonly filter?: SetupFilter | null;
  /** Its worlds in `variations` order (index is the canonical one); empty for a Tech without variations. */
  readonly variations?: readonly VariationListing[];
}

/** One world of a listed lesson. */
export interface VariationListing {
  /** Its index in `variations`. */
  readonly index: number;
  readonly name: string;
  /** Its choice of the course's setup filter; null when it names none. */
  readonly setup: string | null;
  readonly aliases: readonly string[];
  /** Its resolved teaching; null without a `focus`. */
  readonly teaching: LessonTeaching | null;
  /** Watch opens on it among the worlds of its setup (`Variation.watchFirst`): find it with `watchOpensOn`. */
  readonly watchFirst: boolean;
}

/** The Techs for an encounter kind, in the given order, with their stored progress. */
export function listTechs(techs: readonly Tech[], encounterKind: string): readonly TechListing[] {
  const forKind = techs.filter((tech) => tech.situation.encounter === encounterKind);
  const progress = loadAllTechProgress(new Map(forKind.map((tech) => [tech.id, tech.goalVersion])));
  return deepFreeze(
    forKind.map((tech): TechListing => {
      const menu = tech.situation.trainingMenu;
      const worlds = variationsOf(tech);
      const variations = (tech.variations ?? []).map(
        (variation, index): VariationListing => ({
          index,
          name: variation.name,
          setup: variation.setup ?? null,
          aliases: variation.aliases ?? [],
          teaching: worlds[index].teaching ?? null,
          watchFirst: variation.watchFirst === true,
        }),
      );
      return {
        id: tech.id,
        lap: lapView(tech, 'ready', null),
        encounter: tech.situation.encounter,
        title: tech.title,
        unit: judgedUnit(tech),
        progress: progress.get(tech.id) ?? null,
        purpose: tech.purpose ?? null,
        drillRepeats: drillRepeats(tech),
        topic: tech.topic ?? null,
        topicInfo: (tech.topic && menu?.topics[tech.topic]) || null,
        about: tech.about ?? null,
        buildsOn: tech.buildsOn ?? null,
        teaching: worlds[watchOpensOn(variations)?.index ?? 0].teaching ?? null,
        aliases: tech.aliases ?? [],
        exerciseGroup: tech.exerciseGroup ?? null,
        presentation: tech.presentation ?? null,
        method: (tech.purpose === 'method' && tech.topic && menu?.methods?.[tech.topic]) || null,
        startHere: menu?.startHere?.techId === tech.id ? menu.startHere.terms : null,
        filter: variations.some((variation) => variation.setup !== null) ? (menu?.filter ?? null) : null,
        variations,
      };
    }),
  );
}

/**
 * The topics of an encounter's Techs in the order to list them: the order its binding declares them
 * in (`Situation.trainingMenu.topics`, the fight's teaching order), then any topic a Tech uses that
 * no menu lists, in catalog order. The encounter's own fact, so a chooser never orders by file name.
 */
export function topicOrder(techs: readonly Tech[], encounterKind: string): readonly string[] {
  const forKind = techs.filter((tech) => tech.situation.encounter === encounterKind);
  const order: string[] = [];
  const add = (topic: string | undefined) => {
    if (topic !== undefined && !order.includes(topic)) order.push(topic);
  };
  for (const tech of forKind) for (const topic of Object.keys(tech.situation.trainingMenu?.topics ?? {})) add(topic);
  for (const tech of forKind) add(tech.topic);
  return Object.freeze(order);
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const entry of Object.values(value)) deepFreeze(entry);
    Object.freeze(value);
  }
  return value;
}

/**
 * One tell's step marker (`stepMarks.ts`), in the tick space of the run it was seen in, which is the
 * one the scene shows: the live fight, or that run's frames in Watch and Review.
 */
export interface StepMarkView {
  /** Unique within the session: a new one for each run and tell. */
  readonly id: string;
  readonly tellTick: number;
  readonly readTick: number;
  /** Where the example's click stands the player on the read tick. */
  readonly step: Tile;
  /** Review only: the tile the learner stood on at the read tick; null everywhere else. */
  readonly stood: Tile | null;
}

/**
 * One tell's marker on what the decision asks the learner to click rather than a floor tile, in the
 * tick space of the run it was seen in: a scenery object, named by the encounter's key for it
 * (`EncounterLocInteractionTarget.key`; the presenter finds its footprint), or a pile to take, with
 * the tile it lay on on the tell (kept, so Review shows it where it was). Nothing is recorded of
 * where the learner stood.
 */
export type ObjectMarkView = {
  /** Unique within the session, among step and object marks alike. */
  readonly id: string;
  readonly tellTick: number;
  /** The tick the click lands on: the tick after the tell. */
  readonly readTick: number;
} & (
  | { readonly object: string; readonly groundItem?: never }
  | { readonly groundItem: { readonly id: string; readonly tile: Tile }; readonly object?: never }
);
