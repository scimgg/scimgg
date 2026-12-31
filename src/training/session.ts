import type { NextStep } from '../components/trainingCourses';
import { OSRS_TICK_MS } from '../types/simulation';
import type { Authoring, TakeRecorder } from './authoring';
import { canonicalJson } from './canonicalJson';
import { railNote, unrecordedReason } from './components/stripModel';
import {
  clickedName,
  exampleTake,
  type Performer,
  type SeekBoundary,
  scriptedPerformer,
  unclickableText,
} from './driver';
import {
  type Beat,
  type BeatAnswer,
  type BeatInput,
  beatPrompt,
  type CycleOrder,
  type ExampleTiles,
  promptOf,
  resolveTell,
  respond,
  type SkippedInput,
  sameInput,
  type Tell,
  type WaitingInputs,
} from './guided';
import { type HelpToggle, type HelpToggles, loadHelpToggles, saveHelpToggles } from './help';
import type { ClockPace, HostEvent, IntentDecision, LearnerInputPolicy, LearnerIntent, TrainingHost } from './host';
import {
  type CyclePosition,
  type CycleResult,
  type CycleSpawns,
  type EntryState,
  type JudgeUpdate,
  practicesOpenEnded,
  type Slip,
  TechJudge,
} from './judge';
import {
  type ActiveSetupFilter,
  type Comparability,
  type Decision,
  EVERY_SETUP,
  type LapCheck,
  type LapPlace,
  type LessonMarkers,
  type OffsetInput,
  type Sample,
  type TakeInput,
  type Tech,
  type Tile,
  type Verdict,
  type WorldContext,
} from './model';
import type { ActorFrame, ExampleCycle, Performance } from './performance';
import { lastOf, type PointerCue, pointerCues } from './pointer';
import { hasRecordedAttempt, loadTechProgress, recordSoloVerdict, type TechProgress } from './progress';
import { MIN_READ_TICKS, readingTicks } from './reading';
import {
  type AuthoredTake,
  type AuthoringView,
  type BeatView,
  beatsOf,
  type CountView,
  type CycleReportView,
  type CycleView,
  checkView,
  cleanWords,
  deepFreeze,
  drillRepeats,
  type ErrorView,
  type GuidedView,
  guidedTarget,
  judgedUnit,
  lapView,
  type MissHelp,
  missWords,
  type NoteView,
  type ObjectMarkView,
  type PromptView,
  practiceRefsFor,
  practiceRefsOf,
  RECEIPT_LIMIT,
  RECEIPT_SLIPS,
  RECENT_RESULTS,
  REFERENCE_LEAD,
  type ReceiptAids,
  type RecentResult,
  type ResultReceipt,
  type ReviewAnchor,
  type SectionNames,
  type SkippedBeatView,
  type SlipView,
  type StepMarkView,
  sectionNamesOf,
  studyView,
  type TrainingMode,
  type TrainingPhase,
  type TrainingSessionView,
  type TransportView,
  type VariationView,
  type VerdictView,
  type WatchView,
} from './sessionView';
import { Spoken } from './spoken';
import {
  type CaseTell,
  caseTell,
  launchWorlds,
  markersOf,
  resolvedTeaching,
  TrainingError,
  techVariation,
  variationName,
  variationsOf,
  watchOpensOn,
  worldContextOf,
} from './tech';
import { tipForCheck, tipForDecision } from './tips';
import { type ExampleTrack, GHOST_LEAD_TICKS, type TrackAlignment } from './track';

/**
 * The session methods a training UI may call. `authoring` is present only where the session can
 * record takes (development builds; `view.authoring` is then not null).
 */
export type TrainingControls = Pick<
  TrainingSession,
  | 'start'
  | 'startDrill'
  | 'startGuided'
  | 'restart'
  | 'solo'
  | 'guided'
  | 'watch'
  | 'openExample'
  | 'review'
  | 'closeReview'
  | 'retryUnaided'
  | 'canReview'
  | 'play'
  | 'pause'
  | 'step'
  | 'seek'
  | 'replay'
  | 'setHelp'
  | 'exit'
> & { readonly authoring?: AuthoringControls; readonly keepFighting?: () => void };

/** Recording a take by playing: see `TrainingSession.record`. */
export type AuthoringControls = Pick<TrainingSession, 'record' | 'stopRecording' | 'discardRecording'>;

/**
 * The usual pause before the session sets the situation up again, where nothing waits to be read. A
 * Drill's result stays longer: see {@link resultWaitMs}.
 */
export const REARM_DELAY_MS = 1500;

/**
 * How long a Drill shows a result before its next attempt: the reading time of `words`, everything the
 * result shows (`readingTicks`, at the normal tick length), clean or missed alike. A restart is never
 * made to wait.
 */
export function resultWaitMs(words: string): number {
  return readingTicks(words) * OSRS_TICK_MS;
}

/** The wait after an attempt that ended on `miss`, for the lead, the reason and its tip (`missWords`). */
export function rearmDelayMs(miss: Pick<SlipView, 'reason' | 'tip'>): number {
  return resultWaitMs(missWords(miss));
}

/**
 * The fewest ticks a note (`TrainingSessionView.note`) is said for: a longer one stays as long as it
 * takes to read (`readingTicks`).
 */
export const NOTE_TICKS = MIN_READ_TICKS;

/**
 * How long a note may wait behind one still being read before it is dropped instead: said later than
 * this, it would no longer be about what the learner is looking at.
 */
export const NOTE_WAIT_TICKS = 8;

const SETUP_FAILED = 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.';

/**
 * Said when a per-sample match names a moment the example has no frame for: past the end of the
 * example's cycle, or a part of it the example never played.
 */
export const NO_EXAMPLE_MOMENT = 'The example has no moment like this one to show.';

/** Two alignments that show the same example tick for every learner tick, over the same frames. */
function sameAlignment(a: TrackAlignment, b: TrackAlignment): boolean {
  return (
    a.exampleTick - a.learnerTick === b.exampleTick - b.learnerTick &&
    a.sectionId === b.sectionId &&
    a.cycle === b.cycle &&
    a.through === b.through
  );
}

/** Frame `index` kept within `count` frames, never past the first or the last. */
function clampFrame(index: number, count: number): number {
  return Math.min(Math.max(index, 0), Math.max(count - 1, 0));
}

/** The most learner frames kept for Review: a minute of play. */
export const REVIEW_FRAME_LIMIT = 100;

/** A frame and what the strip shows with it, as it stood when the frame was captured. */
interface Captured<Frame> {
  readonly tick: number;
  readonly frame: Frame;
  /** Whether the rhythm was found after this sample; null for a Tech without an entry. */
  readonly entry: EntryState | null;
  /** Why the example no longer matched the learner's world on this sample; null while it did. */
  readonly diverged: string | null;
  /** While it did not match, the ghost still played it as a reference only (`ExampleMatch` `reference`). */
  readonly reference: boolean;
  /** Where the example stood beside this sample, as the live ghost showed it: Review shows it the same. */
  readonly alignment: TrackAlignment;
  /** The lesson's count as it ran on this sample (`TrainingSessionView.count`). */
  readonly count: CountView | null;
  /** Where the learner was in the lesson's lap on this sample (`Tech.lap`). */
  readonly place: LapPlace | null;
  /** How the lap stood by this sample, where the lesson reads it (`Tech.check`). */
  readonly check: LapCheck | null;
}

/** Where the demonstration stood on a frame: what the cue, cycle and prompt show while it is displayed. */
interface Cue {
  /** The open cycle or entry candidate; null while waiting for a start, or once done. */
  readonly position: CyclePosition | null;
  /** The span being played or waited in; null once the demonstration is done. */
  readonly spanId: string | null;
}

interface WatchFrame<Frame> extends Captured<Frame> {
  readonly cue: Cue;
}

/** One attempt (Solo or Guided) or one demonstration (Watch) on the live fight. */
interface Run {
  /** `record`: an author's play being recorded as a take (development builds; see `record`). */
  readonly kind: 'solo' | 'guided' | 'watch' | 'record';
  readonly generation: number;
  readonly judge: TechJudge;
  readonly seekTick: number;
  lastTick: number;
  /** Only a settled, paused lesson can hand its live fight back to the player. */
  fight: 'paused' | 'playing' | 'ended';
  /** The player took it back (`keepFighting`): what follows, its end included, is not the attempt's. */
  continued: boolean;
  /** The lesson's lap, followed from this run's seek (`LapSign.follow`); null for a lesson that has none. */
  readonly follow: ((sample: Sample) => LapPlace) | null;
  /** Where the learner is in it on the latest sample. */
  place: LapPlace | null;
  /** The same for the lesson's reading of the lap (`LapReading.follow`). */
  readonly followCheck: ((sample: Sample) => LapCheck) | null;
  check: LapCheck | null;
  update: JudgeUpdate | null;
  /** The lesson's count running on the latest sample (`TrainingSessionView.count`). */
  count: CountView | null;
  /** Each opened cycle's start tick, by `sectionId:cycle`, for Review's range. */
  readonly starts: Map<string, number>;
  /** Watch: the first cycle the demonstration opened, which its cycle study is aligned on. */
  firstCycle: CyclePosition | null;
  /** A one-shot attempt reviews its first failure. */
  anchored: boolean;
  /** Solo: the ghost was on at some point of the attempt (a one-shot Tech's unit) before its result was final. */
  assisted: boolean;
  /** The judge's last `final`: the attempt's result can no longer change. */
  final: boolean;
  /** Solo: by when the fight shows which case of the lesson it is; null where nothing says so. */
  readonly caseTell: CaseTell | null;
  /** Solo: it has. */
  caseShown: boolean;
  /** Solo: the cycles the ghost was on in, by `sectionId:cycle` (open-ended practice's units). */
  readonly assistedCycles: Set<string>;
  /** Solo: which aids made the one-shot attempt {@link assisted}; null while none has. */
  aids: ReceiptAids | null;
  /** Solo: which aids made each cycle of {@link assistedCycles} assisted, by the same key. */
  readonly cycleAids: Map<string, ReceiptAids>;
  /** Solo: a cycle of this run has settled its report, so `reports` holds this run's. */
  reported: boolean;
  /** Solo: the distinct slips each cycle showed, by `sectionId:cycle`, for its receipt. */
  readonly slips: Map<string, SlipView[]>;
  /** Solo: a one-shot attempt's settled cycle reports, in order, for its receipt; empty in an open-ended run. */
  readonly cycleReports: CycleReportView[];
  /** Solo and Watch: the step or object marker of every tell seen so far, a new array on each change. */
  marks: readonly MarkView[];
  /** Solo: where the learner stood on each marked tell's read tick, by mark id, for Review alone. */
  readonly stood: Map<string, Tile>;
  /**
   * Solo: the latest tell and what the learner's own fight asks there, as Guided would ask it
   * (`applicableBeat`): the prompts of the inputs that apply, or null when none does.
   */
  told: { readonly tick: number; readonly prompt: string | null } | null;
  /** Solo: the cycle's decisions whose moment has not come in the learner's fight (`tellBeat`). */
  waiting: WaitingInputs | null;
}

/** One tell's marker: a step marker, or a marker on an object to click. The view carries them apart. */
type MarkView = StepMarkView | ObjectMarkView;

function isObjectMark(mark: MarkView): mark is ObjectMarkView {
  return !('step' in mark);
}

/** Guided's hold on the current run. */
interface Guide {
  /** The beat held on, or asked for while the fight runs on (`OffsetInput.flow`), and the answer staged so far. */
  hold: BeatAnswer | null;
  /** The beat just answered, whose inputs land on the next tick: a repeat of them is ignored until then. */
  answered: BeatAnswer | null;
  wrong: string | null;
  /** The attempt has finished: nothing more is guided. */
  done: boolean;
  /** The latest beat (or part) not held for, until the next beat. */
  skipped: SkippedBeatView | null;
  /**
   * The latest tell Guided decided on and the prompt it gives there: the prompts of the inputs it
   * holds for, or null when the binding declined them all (the skip note is then the word for it).
   */
  told: { readonly tick: number; readonly prompt: string | null } | null;
  /** The cycle being guided and the example inputs the learner's order has swapped in it (see `respond`). */
  order: { readonly sectionId: string; readonly cycle: number; readonly swaps: CycleOrder['swaps'] } | null;
  /** The marker of the hold's ground click with an aim, or of its click on an object, while it holds on one. */
  stepMark: MarkView | null;
  /** The cycle's decisions whose moment has not come in the learner's fight (`tellBeat`). */
  waiting: WaitingInputs | null;
}

interface Transport {
  position: number;
  playing: boolean;
  ended: boolean;
}

type Failure = Extract<Decision, { passed: false }>;

/** The modes the session runs in; Review opens over one of them. */
type HeldMode = Exclude<TrainingMode, 'review'>;

/** A unit played with no aid on. */
const NO_AIDS: ReceiptAids = Object.freeze({ ghost: false, stepMarkers: false });

/** The aids of `before` and `on` together: each that was on at either time. */
function withAids(before: ReceiptAids | null, on: ReceiptAids): ReceiptAids {
  return { ghost: (before?.ghost ?? false) || on.ghost, stepMarkers: (before?.stepMarkers ?? false) || on.stepMarkers };
}

/** A session timer: stopped while Review holds the session, and started again in full once it closes. */
interface SessionTimer {
  readonly delayMs: number;
  readonly task: () => void;
  /** The host timer counting it down; null while Review holds it. */
  cancel: (() => void) | null;
}

/**
 * Review open over whatever the session was doing (`review`): the kept miss's frames shown on their
 * own playhead, while the attempt underneath is held as it stood (`closeReview`).
 */
interface ReviewHold {
  readonly transport: Transport;
  /** The playback timer stepping {@link transport}, while it plays. */
  playback: (() => void) | null;
}

/**
 * The lesson's place in its course, as whoever starts it knows it (`useTraining`); a session without
 * one (a test's, a tour's) records no path and suggests nothing.
 */
export interface PracticeLinks {
  /**
   * The learner deliberately started Guided or a Drill of this lesson and its setup succeeded: it
   * records the lesson's practice path (`recordPracticeStart`) when it is on one. Called once per
   * session, never for Watch, a preview, a recording or a retry.
   */
  readonly started: () => void;
  /** The course's next step (`nextStep`) as progress stands now. */
  readonly next: () => NextStep | null;
}

/** A finished recording's result, kept until it is discarded or another recording starts. */
interface Authored {
  readonly state: 'idle' | 'done';
  readonly inputs: number;
  readonly take: AuthoredTake | null;
}

const NOTHING_AUTHORED: Authored = Object.freeze({ state: 'idle', inputs: 0, take: null });

/** A span the learner plays: a section, or the entry while finding the rhythm. */
interface Span {
  readonly example: readonly OffsetInput[];
  readonly length: number;
  readonly repeating: boolean;
  readonly startName: string;
}

/**
 * One learner's time with one Tech, over the mounted fight through a {@link TrainingHost}. Modes:
 * Solo (judged attempts), Guided and Watch (the take played on the learner's character, never
 * scored: replayed quietly in full first, then shown from its opening). Review (the learner's own
 * frames of the latest miss) opens over any of them and holds it, returning to it as it was
 * (`review`, `closeReview`). Any mode can be entered at any time.
 *
 * - Solo prepares the situation and waits in `ready` until the learner starts. From then on nothing
 *   waits: a one-shot Tech shows its verdict for as long as it takes to read and re-arms through the
 *   baseline; an open-ended Tech runs the judge's practice mode through passes and misses. A miss
 *   never pauses and never opens Review.
 * - Units are counted, and progress written, only in Solo: each closed cycle with a verdict in
 *   open-ended practice, otherwise each finished attempt. Restarting, switching or leaving is not a miss.
 * - Every attempt, mode switch and exit takes a new generation; ticks, timers, deferred re-arms and
 *   preparations from an older one are ignored.
 *
 * The UI reads {@link TrainingSessionView} through `subscribe`/`getSnapshot`.
 */
export class TrainingSession<Frame = unknown> {
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeHost: () => void;
  private readonly openEnded: boolean;
  /** See `TrainingSessionView.preview`. */
  private readonly preview: boolean;
  /** The sections' names for the learner; every world shares the lesson's sections. */
  private readonly sectionNames: SectionNames;
  /** The Tech the lesson builds on, for which of the example's lines are said (`pointerCues`). */
  private readonly builtOn: Tech | null;
  /** The lesson's required checks that name the Tech practicing them alone (`practicedIn`), by section. */
  private readonly practiceRefs: ReturnType<typeof practiceRefsOf>;
  /** The world being played or shown: the lesson itself, or one of its variations. */
  private tech: Tech;
  /** The example's performer for `tech`'s world. */
  private performer: Performer;
  private readonly pickVariation: (count: number) => number;
  /**
   * The worlds this session may play, by index in the lesson's variations: every one, or the launch's
   * setup filter's (`launchWorlds`), fixed for the session's life. Watch shows one of them; Solo and
   * Guided pick among those {@link dealt}. Review and a recording keep their exact world.
   */
  private readonly worlds: readonly number[];
  /** The learner asked for every setup mixed (`EVERY_SETUP`): see {@link dealt}. */
  private readonly mixesSetups: boolean;
  /** The static markers of the world `tech` is (`TrainingSessionView.markers`), one object per world. */
  private shownMarkers: LessonMarkers;
  /** See `TrainingSessionView.practiceRuleDue`. */
  private practiceRuleDue: boolean;
  /**
   * The world Watch shows, by index: the one it opens on (`watchOpensOn`), or the example the learner was
   * shown before this session, until a caller asks for another (`openExample`, `watch`). Replay and a
   * return to Watch keep it; nothing rotates it. Solo and Guided play its setup ({@link dealt}).
   */
  private watchWorld = 0;
  private snapshot: TrainingSessionView;
  private generation = 0;
  /** What the session is doing; Review is a hold over it (`reviewHold`), never a mode of its own. */
  private mode: HeldMode = 'solo';
  private phase: TrainingPhase = 'preparing';
  private exited = false;
  /** Preparations run one after another, so host calls never overlap. */
  private preparations: Promise<void> = Promise.resolve();
  /** Re-arms, ending holds and the like: suspended while Review holds the session. */
  private readonly timers = new Set<SessionTimer>();
  /** Review open over the session; null otherwise. See {@link review}. */
  private reviewHold: ReviewHold | null = null;
  /**
   * What the session last asked of the host's clock (null: held), learner input and display (null:
   * the live fight). Under a Review hold it is only kept, and applied once Review closes.
   */
  private readonly asked: { clock: ClockPace | null; input: LearnerInputPolicy; shown: Frame | null } = {
    clock: null,
    input: 'blocked',
    shown: null,
  };
  /** See {@link PracticeLinks}; whether this session has reported its deliberate start. */
  private readonly practice: PracticeLinks | null;
  private practiceStarted = false;
  /** See `TrainingSessionView.next`. */
  private next: NextStep | null = null;
  /** See `TrainingSessionView.latestJudged`. */
  private latestJudged: ResultReceipt | null = null;
  /** Guided runs begun in this session: `TrainingSessionView.runningAttempt` in Guided. */
  private guidedRuns = 0;
  private performance: Performance | null = null;
  private exampleBroken = false;
  /** Where Solo's prepared situation stopped, while `ready`. */
  private boundary: SeekBoundary | null = null;
  /** Whether the learner started an attempt since entering Solo; a re-arm then goes straight to live. */
  private started = false;
  private run: Run | null = null;
  private soloFrames: Captured<Frame>[] = [];
  /**
   * Watch's whole demonstration, replayed quietly before it is shown (`replayWatch`): frame 0 is the
   * held opening, the seek's last sample; the last is its held ending. Empty outside a ready Watch.
   */
  private watchFrames: WatchFrame<Frame>[] = [];
  /** The step and object markers of every tell of {@link watchFrames}; the scene shows each on its own ticks. */
  private watchMarks: readonly MarkView[] = [];
  /** The tick of the sample the cycle study's offset 0 is (`CycleStudy`); null without a study or a cycle. */
  private studyStartTick: number | null = null;
  /**
   * The frame of {@link watchFrames} the live engine stands on, with the Watch run's judge observed
   * through it; null while it stands on none (a replay to play from is being set up).
   */
  private liveAt: number | null = null;
  /** The example's inputs for the tick after {@link liveAt}, not yet fed: fed when the clock is released. */
  private pendingInputs: readonly TakeInput[] | null = null;
  /** Watch's cursor follows the live fight with the clock running. */
  private following = false;
  /** Watch rests on its opening as it was prepared: nothing played, stepped or sought since. */
  private atOpening = false;
  /** Watch plays once its preparation is done (`watch`), rather than rest on its opening (`openExample`). */
  private playOnReady = false;
  private transport: Transport | null = null;
  private reviewable: {
    readonly anchor: ReviewAnchor;
    /** The run and (in open-ended practice) the cycle whose miss it is, to pair it with its receipt. */
    readonly generation: number;
    readonly key: string | null;
    /** The miss's receipt, once it has settled. */
    receiptId: number | null;
    readonly frames: readonly Captured<Frame>[];
    /** The example aligned on the reviewed cycle's start. */
    readonly alignment: TrackAlignment;
    /** The world that was played, and its example. */
    readonly world: Tech;
    readonly performance: Performance | null;
    /** The missed run's markers over those frames, with where the learner stood on each step marker. */
    readonly marks: readonly MarkView[];
  } | null = null;
  private lastVerdict: VerdictView | null = null;
  /** The last marks the view split into step and object markers (`markViews`), and the two lists. */
  private splitMarks: {
    readonly of: readonly MarkView[];
    readonly stepMarks: readonly StepMarkView[];
    readonly objectMarks: readonly ObjectMarkView[];
  } | null = null;
  /** See `TrainingSessionView.ending`: set when the judge's ending signal stopped the run, cleared when the next begins. */
  private ending: string | null = null;
  /** See `GuidedView.playedThrough`: set when a Guided run is over, cleared by the learner's next start or switch. */
  private guidedPlayedThrough = false;
  /** The live Drill's latest slip in its open cycle (`TrainingSessionView.slip`). */
  private slip: SlipView | null = null;
  /** See `TrainingSessionView.note`: said until the run's tick passes `until` (null: until its run starts). */
  /** The note between decisions: one at a time, each for as long as it takes to read. A miss is not displaced by advice. */
  private readonly notes = new Spoken<NoteView>({
    words: (note) => note.text,
    same: (a, b) => a.kind === b.kind && a.text === b.text,
    patience: NOTE_WAIT_TICKS,
    displaces: (next, waiting) => !(waiting.kind === 'miss' && next.kind !== 'miss'),
  });
  /**
   * Why the ghost is a reference, as the rail says it (`TrainingSessionView.referenceNote`): its reason,
   * the ticks it has been on the rail, and the last of them. See {@link explained}.
   */
  private explanation: { readonly reason: string; shown: number; lastTick: number | null } | null = null;
  /** What a Drill says of a required check going against the learner, timed the same way (`TrainingSessionView.missed`). */
  /** How long the verdict showing now waits before the next attempt (`TrainingSessionView.verdictWaitMs`). */
  private verdictWaitMs: number | null = REARM_DELAY_MS;
  /**
   * Whole fights and lessons that ask for a pause rest at the end of their scored window.
   * Only the latter can hand control back to the learner without restarting.
   */
  private readonly restsAtEnd: boolean;
  /** The tip the latest failing verdict is shown with (`failed`); read only while `lastVerdict` is that miss. */
  private missTip: string | null = null;
  private readonly misses = new Spoken<SlipView>({
    words: missWords,
    same: (a, b) => a.name === b.name && a.reason === b.reason,
    patience: NOTE_WAIT_TICKS,
    // The first to wait keeps its turn: it is the earlier cause.
    displaces: () => false,
  });
  /** The Drill's latest settled cycle reports; see `TrainingSessionView.reports`. */
  private reports: readonly CycleReportView[] = [];
  private units = 0;
  private recent: RecentResult[] = [];
  /** See `TrainingSessionView.receipts`: a new frozen array only when a unit settles. */
  private receipts: readonly ResultReceipt[] = Object.freeze([]);
  private receiptCount = 0;
  private progress: TechProgress | null;
  private help: HelpToggles;
  private error: ErrorView | null = null;
  private guide: Guide | null = null;
  /** Whether the host's fight audio is suspended (a Guided hold); every suspend is paired with a resume. */
  private audioSuspended = false;
  /** Why the example stopped matching the live run's world (`Comparability.diverged`); null while it matches. */
  private divergence: string | null = null;
  /** The live run's example alignment, re-anchored at each cycle start. */
  private anchor: TrackAlignment = { learnerTick: 0, exampleTick: 0, sectionId: null, cycle: null };
  /**
   * The latest sample's per-sample match (`Comparability.matchAt`): what the example shows beside it,
   * and why nothing is shown, or null. Null with no per-sample matching, or before the run's first sample.
   */
  private matched: {
    readonly alignment: TrackAlignment;
    readonly reason: string | null;
    /** With `reason`: the example is drawn as a reference only, not hidden. */
    readonly reference: boolean;
  } | null = null;
  private trackAttempt = 0;
  private track: ExampleTrack | null = null;
  private trackKey = '';
  private cues: { readonly performance: Performance; readonly cues: readonly PointerCue[] } | null = null;
  /** Development builds: recording a take (see `record`). Absent, the session cannot record. */
  private readonly authoring: Authoring | undefined;
  /** The recording in progress, if any. */
  private recorder: TakeRecorder | null = null;
  private authored: Authored = NOTHING_AUTHORED;
  /** From `record()` until the recording is over: the old example coaches nothing meanwhile. */
  private recording = false;

  constructor(
    private readonly lesson: Tech,
    private readonly host: TrainingHost<Frame>,
    mode: 'solo' | 'guided' | 'watch' = 'solo',
    options: {
      readonly authoring?: Authoring;
      /**
       * Which of the `count` worlds a Solo or Guided attempt may deal it plays, as an index among them
       * (those on the example's setup, or every one the launch keeps under `EVERY_SETUP`); each attempt
       * asks anew.
       * Default: a uniform pick from the platform's crypto source, never the engine's randomness.
       */
      readonly pickVariation?: (count: number) => number;
      /**
       * Solo or Guided only: start that mode as soon as its preparation succeeds (see
       * {@link startDrill}), rather than wait in `ready` for the learner's Start.
       */
      readonly start?: boolean;
      /**
       * Watch only: a preview, for a menu showing the lesson beside the fight. It opens and plays as
       * `watch` says, like any Watch (a deliberate Play by default), and never loops. Like any Watch it
       * scores, counts and stores nothing.
       */
      readonly preview?: boolean;
      /**
       * Watch only: `play` (the default) opens the example and plays it ({@link watch}); `open` rests
       * on its held opening and never plays until asked ({@link openExample}).
       */
      readonly watch?: 'open' | 'play';
      /**
       * Watch with `watch: 'open'` only: restores a paused example, held paused on this frame instead of
       * on the opening ({@link openExample}).
       */
      readonly resumeAt?: number;
      /**
       * The example's world, by index in the lesson's variations, one `filter` keeps. Watch shows it;
       * Solo and Guided play its setup, never told which of that setup's worlds it was. Absent, the one
       * Watch opens on among those kept (`watchOpensOn`).
       */
      readonly variation?: number;
      /**
       * The course's setup filter, as the launch snapshotted it: every attempt, re-arm and retry picks
       * among its worlds only, and Watch shows one of them. `EVERY_SETUP` mixes every setup; absent,
       * attempts keep to the example's. A filter the lesson's encounter does not declare, or one none of
       * its worlds is on, refuses the session (it throws).
       */
      readonly filter?: ActiveSetupFilter;
      /**
       * The Tech this lesson builds on (`buildsOn`), whose decisions the learner has met: the example's
       * figure says this lesson's new decisions in preference to them (`spokenLines`). Whoever starts
       * the lesson finds it in the catalog it lists lessons from (`useTraining`); absent or null, none.
       */
      readonly builtOn?: Tech | null;
      /** The lesson's place in its course: see {@link PracticeLinks}. Absent, none. */
      readonly practice?: PracticeLinks;
    } = {},
  ) {
    this.worlds = launchWorlds(lesson, options.filter);
    const kept = this.worlds.map((index) => ({ index, watchFirst: lesson.variations?.[index]?.watchFirst }));
    this.watchWorld = watchOpensOn(kept)?.index ?? 0;
    this.mixesSetups = options.filter?.choice === EVERY_SETUP;
    if (options.variation !== undefined) {
      this.assertKept(options.variation);
      this.watchWorld = options.variation;
    }
    this.authoring = options.authoring;
    this.preview = options.preview === true;
    this.pickVariation = options.pickVariation ?? randomVariation;
    this.tech = variationsOf(lesson)[this.worlds[0]];
    this.shownMarkers = markersOf(this.tech);
    this.practiceRuleDue = !hasRecordedAttempt();
    this.practice = options.practice ?? null;
    this.next = this.practice?.next() ?? null;
    this.openEnded = practicesOpenEnded(lesson);
    this.builtOn = options.builtOn ?? null;
    this.sectionNames = sectionNamesOf(lesson);
    this.restsAtEnd = !drillRepeats(lesson);
    this.practiceRefs = practiceRefsOf(lesson);
    this.performer = scriptedPerformer(exampleTake(this.tech), this.tech);
    this.progress = loadTechProgress(lesson.id, lesson.goalVersion);
    this.help = loadHelpToggles();
    this.unsubscribeHost = host.subscribe((event) => this.onHostEvent(event));
    this.snapshot = this.build();
    if (mode === 'watch') {
      if (options.watch === 'open') this.openExample(options.variation, options.resumeAt);
      else this.watch(options.variation);
    } else if (options.start === true) this.startIn(mode);
    else if (mode === 'guided') this.guided();
    else this.solo();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): TrainingSessionView => this.snapshot;

  /**
   * The example for the ghost and the pointer, for a viewport to read every animation frame: the
   * same object until something in it changes. Null until the example has been performed.
   */
  readonly getExampleTrack = (): ExampleTrack | null => this.track;

  /** The world the example shows, by index in the lesson's variations: Solo and Guided play its setup. */
  get exampleWorld(): number {
    return this.watchWorld;
  }

  /** Switches to Solo from a fresh ready state. */
  solo(): void {
    this.readyIn('solo');
  }

  /**
   * Switches to Guided from a fresh ready state. Guided runs the learner's own fight, holds it on the
   * tell of each decision beat until they answer with the real control, and never scores.
   */
  guided(): void {
    this.readyIn('guided');
  }

  /**
   * Prepares Drill and starts it, once, as soon as the preparation succeeds: the learner's one press.
   * A newer intent, a mode switch, a restart or exit cancels it; on a setup error the clock stays held.
   */
  startDrill(): void {
    this.startIn('solo');
  }

  /** As {@link startDrill}, for Guided. */
  startGuided(): void {
    this.startIn('guided');
  }

  /** Starts the first Solo or Guided attempt from `ready`. */
  start(): void {
    if (this.exited || this.phase !== 'ready' || this.boundary === null) return;
    this.closeReview();
    const { mode } = this;
    if (mode !== 'solo' && mode !== 'guided') return;
    if (this.performance === null) {
      // Ready after a recording, prepared without the example: the drill is prepared as any drill is
      // (the example performed, a world picked) before a scored attempt starts.
      this.prepare(mode, (boundary) => {
        this.started = true;
        this.beginLive(mode, boundary);
      });
      return;
    }
    this.started = true;
    this.beginLive(mode, this.boundary);
  }

  /**
   * Restarts what the learner is doing. Solo and Guided re-arm now, also mid-preparation (which it
   * supersedes): straight to a live attempt once one was started, otherwise (and after an error) to
   * `ready`. Watch plays the same world again from the start ({@link replay}). Review has nothing to
   * restart.
   */
  restart(): void {
    // Review restarts nothing: it holds the attempt Back returns to.
    if (this.exited || this.reviewHold !== null) return;
    if (this.mode === 'watch') {
      if (this.transport === null) this.openWatch(this.watchWorld, true);
      else this.replayDemonstration();
    } else if (!this.started || this.phase === 'error') this.readyIn(this.mode);
    else this.rearm();
  }

  /** Resume the current fight without reopening the judge or filing another result. */
  keepFighting(): void {
    const run = this.run;
    if (this.exited || run === null || this.snapshot.attemptEnd?.fight !== 'paused') return;
    run.fight = 'playing';
    run.continued = true;
    this.setLearnerInput('allowed');
    this.releaseClock('player');
    this.publish();
  }

  /**
   * Watch's deliberate Play, learner input blocked throughout. From another mode, an error or a
   * Watch of another world: Watch on world `variation` (absent: the one Watch shows, at first the one
   * it opens on, `watchOpensOn`), its held opening shown while it is prepared, then played. In a Watch being
   * prepared, it plays once ready; resting on its opening or paused, it plays from the frame shown;
   * ended, it plays the same world again from the start.
   */
  watch(variation?: number): void {
    if (this.exited || this.exampleBroken) return;
    const world = variation ?? this.watchWorld;
    this.assertKept(world);
    // A deliberate Play: Review gives way to it.
    this.closeReview();
    if (this.mode !== 'watch' || this.phase === 'error' || world !== this.watchWorld) {
      this.openWatch(world, true);
      return;
    }
    if (this.transport === null) {
      this.playOnReady = true;
      return;
    }
    if (this.transport.ended) this.replayDemonstration();
    else this.playWatch();
  }

  /**
   * Opens Watch on world `variation` (absent: the one Watch shows, at first the one it opens on,
   * `watchOpensOn`) and rests on its held opening: the demonstration is replayed quietly to its end for
   * the transport, then the fight is set on its opening, the clock held and nothing fed. Only the
   * learner's Play ({@link watch}, {@link play}) moves it. Also from Watch itself, which it opens afresh.
   *
   * With `position`, it restores a paused example there instead: the fight is reconstructed quietly
   * to that frame, as Play from a seek is, and only that frame is shown, paused (`watch.state`
   * `paused`), with its cue and markers. Nothing is heard, clicked, said, judged or stored on the way.
   * A position the demonstration has no paused frame for (out of range, or its last, the held ending)
   * or a reconstruction that does not land on it falls back to the held opening.
   */
  openExample(variation?: number, position?: number): void {
    if (this.exited || this.exampleBroken) return;
    const world = variation ?? this.watchWorld;
    this.assertKept(world);
    this.openWatch(world, false, position ?? null);
  }

  /** Refuses (throws) a world this session's filter does not keep, or no world of the lesson at all. */
  private assertKept(world: number): void {
    techVariation(this.lesson, world);
    if (!this.worlds.includes(world)) {
      throw new TrainingError(
        this.lesson.id,
        'Watch',
        `expected one of the launch filter's worlds ${this.worlds.join(', ')}, got ${world}`,
        'the caller: a world the filter excludes is not shown',
      );
    }
  }

  /**
   * Whether Review can play exactly the miss of receipt `receiptId`: it is the most recent reviewable
   * miss and its frames are kept. An older miss's receipt stays readable but is not reviewable.
   */
  canReview(receiptId: number): boolean {
    return !this.exited && this.reviewableReceipt() === receiptId;
  }

  private reviewableReceipt(): number | null {
    return reviewableReceiptOf(this.reviewable);
  }

  /**
   * Opens Review on the most recent miss, in the world it was played in; a no-op when there is none.
   * With `receiptId`, only on that receipt's miss ({@link canReview}), never on another.
   *
   * Review holds whatever the session was doing, never ending it: the clock stopped, learner input
   * blocked, timers stopped where they stood (a re-arm's wait starts again in full afterwards), and
   * the run, its judge, the world and any preparation under way kept. Nothing is counted, picked or
   * restarted. The kept frames play on Review's own playhead over the held fight; {@link closeReview}
   * returns to the same attempt. Opened again while open, it plays from the start.
   */
  review(receiptId?: number): void {
    const reviewable = this.reviewable;
    if (this.exited || reviewable === null) return;
    if (receiptId !== undefined && !this.canReview(receiptId)) return;
    let hold = this.reviewHold;
    if (hold === null) {
      for (const timer of this.timers) {
        timer.cancel?.();
        timer.cancel = null;
      }
      this.host.holdClock();
      this.host.setLearnerInput('blocked');
      hold = this.reviewHold = { transport: { position: 0, playing: false, ended: false }, playback: null };
    }
    this.stopReviewPlayback(hold);
    this.trackAttempt += 1;
    this.showReviewFrame(0);
    this.playReview(hold);
    this.publish();
  }

  /**
   * Closes Review and returns to what it held, as it was: the same attempt, world, judge position and
   * mode, the learner's input and the clock as the session had them, and every held timer started
   * again. A no-op when Review is not open.
   */
  closeReview(): void {
    if (this.exited || this.reviewHold === null) return;
    this.dropReview();
    const { clock, input, shown } = this.asked;
    if (shown === null) this.host.presentLive();
    else this.host.presentFrame(shown);
    this.host.setLearnerInput(input);
    if (clock !== null) this.host.releaseClock(clock);
    for (const timer of this.timers) if (timer.cancel === null) this.startTimer(timer);
    this.trackAttempt += 1;
    this.publish();
  }

  /** Ends Review's hold without applying anything to the host: whatever comes next sets it. */
  private dropReview(): void {
    const hold = this.reviewHold;
    if (hold === null) return;
    this.stopReviewPlayback(hold);
    this.reviewHold = null;
  }

  /**
   * Retry with both aids off: the ghost and the drill's step markers are turned off (and stay off,
   * as any toggle does), then exactly one new Drill attempt starts on a world the launch's filter
   * keeps, as {@link startDrill} starts one. The unit in progress keeps the status it had.
   */
  retryUnaided(): void {
    if (this.exited) return;
    this.setHelp('ghost', false);
    this.setHelp('drillStepMarkers', false);
    this.startDrill();
  }

  play(): void {
    if (this.exited) return;
    const hold = this.reviewHold;
    if (hold !== null) {
      if (hold.transport.playing) return;
      if (hold.transport.ended) this.showReviewFrame(0);
      this.playReview(hold);
      this.publish();
      return;
    }
    this.playWatch();
  }

  /** Watch plays on: from another frame than the engine stands on, replayed there quietly first. */
  private playWatch(): void {
    const transport = this.transport;
    if (this.exited || transport === null) return;
    // Every frame is there already: the live fight plays on from the one shown, at the normal tick,
    // set there quietly first when it stands on another.
    if (transport.ended) {
      this.replayDemonstration();
      return;
    }
    if (transport.playing) return;
    this.halt();
    this.atOpening = false;
    transport.playing = true;
    this.phase = 'watching';
    if (this.liveAt === transport.position) this.followLive();
    else this.playFrom(transport.position);
    this.publish();
  }

  pause(): void {
    if (this.exited) return;
    if (this.reviewHold !== null) {
      this.stopReviewPlayback(this.reviewHold);
      this.publish();
      return;
    }
    if (this.transport === null) return;
    this.halt();
    this.publish();
  }

  /** One frame back or forward, paused, never past the first or the last. */
  step(delta: -1 | 1): void {
    if (this.exited) return;
    const hold = this.reviewHold;
    if (hold !== null) {
      this.stopReviewPlayback(hold);
      this.showReviewFrame(clampFrame(hold.transport.position + delta, this.reviewFrames().length));
      this.publish();
      return;
    }
    const transport = this.transport;
    if (transport === null) return;
    this.halt();
    this.atOpening = false;
    this.showFrame(clampFrame(transport.position + delta, this.watchFrames.length));
    this.publish();
  }

  /** Shows frame `position`, paused: in Watch the first is a paused frame, the last the held ending. */
  seek(position: number): void {
    if (this.exited) return;
    const hold = this.reviewHold;
    if (hold !== null) {
      this.stopReviewPlayback(hold);
      this.showReviewFrame(clampFrame(Math.round(position), this.reviewFrames().length));
      this.publish();
      return;
    }
    const transport = this.transport;
    if (transport === null) return;
    this.halt();
    this.atOpening = false;
    this.showFrame(clampFrame(Math.round(position), this.watchFrames.length));
    this.publish();
  }

  /** Plays Watch or Review again from the start: Watch the same world, nothing picked anew. */
  replay(): void {
    if (this.exited) return;
    const hold = this.reviewHold;
    if (hold !== null) {
      this.stopReviewPlayback(hold);
      this.showReviewFrame(0);
      if (this.reviewFrames().length > 1) this.playReview(hold);
      this.publish();
      return;
    }
    this.replayDemonstration();
  }

  /** Watch from its first frame again, played. */
  private replayDemonstration(): void {
    if (this.transport === null) return;
    this.halt();
    this.atOpening = false;
    this.showFrame(0);
    // A demonstration of one frame has nothing to play.
    if (this.watchFrames.length > 1) this.playWatch();
    else this.publish();
  }

  setHelp(toggle: HelpToggle, on: boolean): void {
    if (this.exited || this.help[toggle] === on) return;
    this.help = Object.freeze({ ...this.help, [toggle]: on });
    saveHelpToggles(this.help);
    // The unit in progress has now been played with the ghost or the step markers.
    if (toggle === 'ghost' || toggle === 'drillStepMarkers') this.markAssisted(this.run);
    this.publish();
  }

  /**
   * Development builds only: records a take by playing. The situation is prepared as a drill's (the
   * example need not exist or pass), and the author plays it as a drill, with the judge in the
   * example's own bounded mode: verdicts show in `lastVerdict`, nothing is counted or stored. Every
   * input is kept as it reaches the engine. The recording ends with the attempt, or on
   * {@link stopRecording}; then the take is extracted and certified (`authoring.take`) and the
   * situation is prepared again. Leaving the recording any other way (a mode switch, a restart)
   * discards it.
   */
  record(variation = 0): void {
    if (!import.meta.env.DEV || this.authoring === undefined || this.exited) return;
    // The author's choice of world: its index in the lesson's variations.
    techVariation(this.lesson, variation);
    this.authored = NOTHING_AUTHORED;
    this.prepare('solo', (boundary) => this.beginRecording(boundary), {
      example: false,
      recording: true,
      world: variation,
    });
  }

  /** Ends the recording in progress here, as if its attempt had ended; see {@link record}. */
  stopRecording(): void {
    if (!import.meta.env.DEV || this.exited) return;
    const run = this.run;
    if (run?.kind === 'record' && this.recorder !== null) this.finishRecording(run);
  }

  /** Drops the recording in progress or the finished take, and prepares the situation again. */
  discardRecording(): void {
    if (!import.meta.env.DEV || this.authoring === undefined || this.exited) return;
    if (this.recorder === null && this.authored.state === 'idle') return;
    this.recorder = null;
    this.authored = NOTHING_AUTHORED;
    this.readyFor('solo', { example: false });
  }

  /** Leaves training. Safe at any point, including mid-preparation; later calls do nothing. */
  exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.generation += 1;
    this.dropReview();
    this.cancelTimers();
    this.closeRun();
    this.endGuide();
    this.transport = null;
    this.unsubscribeHost();
    this.presentLive();
    this.host.leave();
    this.publish();
    this.listeners.clear();
  }

  private startIn(mode: 'solo' | 'guided'): void {
    if (this.exited) return;
    // `prepare` takes a new generation: anything older, a pending intent included, no longer runs.
    this.prepare(mode, (boundary) => {
      this.started = true;
      this.beginLive(mode, boundary);
    });
  }

  private readyIn(mode: 'solo' | 'guided'): void {
    if (this.exited) return;
    this.readyFor(mode);
  }

  /** Prepares `mode`'s ready state; `playedThrough` keeps Guided's handoff on it (see `GuidedView.playedThrough`). */
  private readyFor(mode: 'solo' | 'guided', steps?: PreparationSteps, playedThrough = false): void {
    this.started = false;
    this.prepare(
      mode,
      (boundary) => {
        this.boundary = boundary;
        this.anchorAtSeek(boundary);
        this.phase = 'ready';
        this.publish();
      },
      steps,
    );
    if (playedThrough) {
      this.guidedPlayedThrough = true;
      this.publish();
    }
  }

  private prepare(mode: 'solo' | 'guided', then: (boundary: SeekBoundary) => void, steps: PreparationSteps = {}): void {
    const generation = this.supersede(mode);
    this.enterWorld(this.worldFor(steps));
    this.recording = steps.recording === true;
    this.phase = 'preparing';
    this.publish();
    this.queue(generation, async (stale) => {
      if (steps.example !== false && !(await this.performed(stale))) return;
      steps.rehearse?.();
      const boundary = await this.host.prepare(this.tech);
      if (stale()) return;
      then(boundary);
      if (steps.recording !== true) this.startedPractice();
    });
  }

  /**
   * A Guided or Drill setup succeeded: the first in this session is the learner's deliberate start of
   * the lesson, which selects its practice path (`PracticeLinks.started`). Later ones (retries, re-arms,
   * switching between the two) select nothing more.
   */
  private startedPractice(): void {
    if (this.practiceStarted || this.practice === null) return;
    this.practiceStarted = true;
    this.practice.started();
    this.next = this.practice.next();
    this.publish();
  }

  /**
   * Runs `work` once the current dispatch has unwound, after every preparation queued before it, so
   * host calls never overlap; unless generation `generation` is over by then. A failure of `work` is
   * a setup failure, unless something newer superseded it meanwhile.
   */
  private queue(generation: number, work: (stale: () => boolean) => Promise<void>): void {
    const stale = (): boolean => generation !== this.generation;
    this.host.defer(() => {
      if (stale()) return;
      this.preparations = this.preparations.then(async () => {
        if (stale()) return;
        try {
          await work(stale);
        } catch (error) {
          if (!stale()) this.fail(SETUP_FAILED, error);
        }
      });
    });
  }

  /** The example's performance for the world played, pre-rolled once; false when stale or it failed. */
  private async performed(stale: () => boolean): Promise<boolean> {
    if (this.performance !== null) return true;
    try {
      const performance = await this.host.performance(this.tech);
      if (stale()) return false;
      this.performance = performance;
      this.trackAttempt += 1;
      // An earlier failure was transient: the example is there to watch again.
      this.exampleBroken = false;
      return true;
    } catch (error) {
      if (stale()) return false;
      // The example could not be performed: there is nothing to watch either.
      this.exampleBroken = true;
      this.fail(SETUP_FAILED, error);
      return false;
    }
  }

  /**
   * The world a Solo, Guided or recording preparation plays: the author's choice for a recording,
   * and a fresh pick among those {@link dealt} for every Solo or Guided attempt, so the previous
   * attempts never tell which. Watch shows its own world (`watchWorld`).
   */
  private worldFor(steps: PreparationSteps): Tech {
    if (steps.world !== undefined) return techVariation(this.lesson, steps.world);
    const worlds = this.dealt();
    if (worlds.length === 1) return techVariation(this.lesson, worlds[0]);
    const picked = this.pickVariation(worlds.length);
    if (!Number.isInteger(picked) || picked < 0 || picked >= worlds.length) {
      throw new RangeError(`pickVariation returned ${picked} for ${worlds.length} variations`);
    }
    // Picked among the worlds dealt, played as the lesson's own world of that index.
    return techVariation(this.lesson, worlds[picked]);
  }

  /**
   * The worlds a Solo or Guided attempt picks among: those kept on the setup of the example the learner
   * was shown (`watchWorld`), so they practice what they just saw, or every setup kept once they asked
   * for them mixed; always in the example's arrangement (`Variation.arrangement`), which mixing the setups
   * leaves alone. Only those follow the example: the outcomes dealt on them, which the learner must read,
   * are all still in. A lesson with neither deals every world.
   */
  private dealt(): readonly number[] {
    const { variations } = this.lesson;
    if (variations === undefined) return this.worlds;
    const { setup, arrangement } = variations[this.watchWorld];
    return this.worlds.filter(
      (index) =>
        variations[index].arrangement === arrangement && (this.mixesSetups || variations[index].setup === setup),
    );
  }

  /** Plays `world` from now: its example is performed afresh when it is another world. */
  private enterWorld(world: Tech): void {
    if (world === this.tech) return;
    this.tech = world;
    this.shownMarkers = markersOf(world);
    this.performance = null;
    this.performer = scriptedPerformer(exampleTake(world), world);
  }

  /** Ends whatever ran: a new generation, the clock held, learner input blocked and the live view shown. */
  private supersede(mode: HeldMode): number {
    // A recording left any way but its own end or stop is discarded.
    if (import.meta.env.DEV && this.recorder !== null) {
      this.recorder = null;
      this.authored = NOTHING_AUTHORED;
    }
    this.recording = false;
    // Anything that starts afresh closes Review: the hold had nothing left to return to.
    this.dropReview();
    this.generation += 1;
    this.trackAttempt += 1;
    this.cancelTimers();
    this.closeRun();
    this.endGuide();
    this.divergence = null;
    this.matched = null;
    this.mode = mode;
    this.boundary = null;
    this.transport = null;
    this.following = false;
    this.watchFrames = [];
    this.watchMarks = [];
    this.studyStartTick = null;
    this.liveAt = null;
    this.pendingInputs = null;
    this.atOpening = false;
    this.playOnReady = false;
    this.error = null;
    this.ending = null;
    this.guidedPlayedThrough = false;
    this.notes.clear();
    this.misses.clear();
    this.explanation = null;
    this.holdClock();
    this.setLearnerInput('blocked');
    this.presentLive();
    return this.generation;
  }

  /** A Solo or Guided attempt on the prepared situation, at the learner's own pace. */
  private beginLive(kind: 'solo' | 'guided', boundary: SeekBoundary): void {
    this.generation += 1;
    this.trackAttempt += 1;
    this.cancelTimers();
    this.boundary = null;
    this.run = this.newRun(kind, boundary);
    this.slip = null;
    this.ending = null;
    this.guidedPlayedThrough = false;
    if (kind === 'solo') this.soloFrames = [];
    else this.guidedRuns += 1;
    this.guide =
      kind === 'guided'
        ? {
            hold: null,
            answered: null,
            wrong: null,
            done: false,
            skipped: null,
            told: null,
            order: null,
            stepMark: null,
            waiting: null,
          }
        : null;
    this.divergence = null;
    this.matched = null;
    // A restart's note is said into the run it set up.
    this.notes.begin(boundary.sample.tick);
    this.misses.clear();
    this.explanation = null;
    this.anchorAtSeek(boundary);
    this.phase = 'live';
    this.markAssisted(this.run);
    this.presentLive();
    this.setLearnerInput('allowed');
    // Solo and Guided advance as the player's own play does: their auto-advance, or their stepping.
    this.releaseClock('player');
    this.publish();
  }

  /** The author's play from the prepared situation, every input kept as it reaches the engine. */
  private beginRecording(boundary: SeekBoundary): void {
    if (!import.meta.env.DEV) return;
    this.generation += 1;
    this.trackAttempt += 1;
    this.cancelTimers();
    this.boundary = null;
    const run = this.newRun('record', boundary);
    const recorder = this.authoring!.recorder();
    this.run = run;
    this.recorder = recorder;
    this.anchorAtSeek(boundary);
    this.phase = 'live';
    this.presentLive();
    this.setLearnerInput({
      decide: () => 'pass',
      // Before the advance it lands on: the judge's position is that advance's cycle.
      applied: (intent, beforeTick) => {
        if (this.run === run && this.recorder === recorder)
          recorder.applied(intent, beforeTick, run.judge.position, run.judge.spawns);
      },
    });
    this.releaseClock('player');
    this.publish();
  }

  /**
   * The recording is over: its take is extracted and certified by a quiet performance, then the
   * situation is prepared again, ready to drill or record anew.
   */
  private finishRecording(run: Run): void {
    if (!import.meta.env.DEV) return;
    const recording = this.recorder!.finish(run.judge.done);
    this.recorder = null;
    this.authored = { state: 'done', inputs: recording.inputs.length, take: null };
    const authoring = this.authoring!;
    // Certified in the world it was recorded in, whatever the next attempt picks.
    const recorded = this.tech;
    this.readyFor('solo', {
      example: false,
      rehearse: () => {
        this.authored = { ...this.authored, take: authoring.author(recorded, recording) };
      },
    });
  }

  private onRecordUpdate(run: Run, update: JudgeUpdate): void {
    if (!import.meta.env.DEV) return;
    const { decided } = update;
    if (decided !== null) {
      this.lastVerdict = decided.passed
        ? {
            passed: true,
            tick: decided.tick,
            sectionId: decided.sectionId,
            cycle: decided.cycle,
            evidence: null,
            reason: null,
          }
        : this.failed(decided);
    }
    if (update.done) this.finishRecording(run);
  }

  /**
   * Watch on world `world`: the demonstration replayed quietly to its end for the transport
   * ({@link replayWatch}), then the fight set on its opening and held there, nothing fed. With
   * `play`, it plays once ready (unless something newer came first).
   */
  private openWatch(world: number, play: boolean, resumeAt: number | null = null): void {
    if (this.exited || this.exampleBroken) return;
    const tech = techVariation(this.lesson, world);
    const generation = this.supersede('watch');
    this.watchWorld = world;
    this.enterWorld(tech);
    this.playOnReady = play;
    this.phase = 'preparing';
    this.publish();
    this.queue(generation, async (stale) => {
      if (!(await this.performed(stale))) return;
      const demonstration = await this.replayWatch(generation, null);
      if (stale()) return;
      // The fight back on its opening, as a live Watch starts from it.
      const boundary = await this.host.prepare(this.tech);
      if (stale()) return;
      const run = this.newRun('watch', boundary);
      this.anchorAtSeek(boundary);
      this.run = run;
      this.watchFrames = demonstration.frames;
      this.watchMarks = demonstration.run.marks;
      const first = demonstration.run.firstCycle;
      this.studyStartTick =
        first === null || this.tech.study === undefined
          ? null
          : first.startTick - (this.tech.study.clipStartOffset ?? 0);
      this.liveAt = 0;
      this.pendingInputs = this.watchInputs(run, boundary.sample);
      this.transport = { position: 0, playing: false, ended: this.watchFrames.length <= 1 };
      this.phase = 'paused';
      if (resumeAt !== null && (await this.resumeWatch(generation, resumeAt))) {
        if (stale()) return;
        this.publish();
        return;
      }
      if (stale()) return;
      this.atOpening = true;
      this.presentLive();
      this.publish();
      if (this.playOnReady) this.playWatch();
    });
  }

  /**
   * Restores Watch, ready on its opening, paused on frame `position`: the fight reconstructed quietly
   * there ({@link replayWatch}) and followed from it, as Play from a seek is, so the live fight stands on
   * it with its next inputs pending. False, leaving the opening as it is, for a position with no paused
   * frame (the held ending, or out of range), a reconstruction that does not land on it, or a stale
   * generation.
   */
  private async resumeWatch(generation: number, position: number): Promise<boolean> {
    const last = this.watchFrames.length - 1;
    if (!Number.isInteger(position) || position < 0 || position >= last) return false;
    if (position > 0) {
      let replayed: Awaited<ReturnType<TrainingSession['replayWatch']>> | null;
      // As in `playFrom`: the engine stands on no frame of the transport until the replay lands.
      this.liveAt = null;
      try {
        replayed = await this.replayWatch(generation, position);
      } catch {
        replayed = null;
      }
      if (generation !== this.generation) return false;
      if (replayed === null || replayed.boundary.sample.tick !== this.watchFrames[position].tick) {
        // The engine stands on no frame now: set on the opening again, which the fallback shows.
        const boundary = await this.host.prepare(this.tech);
        if (generation !== this.generation) return false;
        this.run = this.newRun('watch', boundary);
        this.anchorAtSeek(boundary);
        this.pendingInputs = this.watchInputs(this.run, boundary.sample);
        this.liveAt = 0;
        return false;
      }
      this.run = replayed.run;
      this.liveAt = position;
      this.pendingInputs = this.watchInputs(replayed.run, replayed.boundary.sample);
    }
    this.atOpening = false;
    this.showFrame(position);
    return true;
  }

  /**
   * The quiet reconstruction every Watch position comes from: the world's situation applied again
   * from tick zero (`TrainingHost.reconstruct`), its example played on each sample as live Watch
   * plays it, a fresh judge observing, until frame `stopAt` (0: the opening) or, with null, the
   * demonstration's end, every frame and marker kept. Nothing is shown, heard or scored meanwhile;
   * the engine is left on the last frame replayed. Stale once generation `generation` is over: it
   * stops early, and the caller drops it.
   */
  private async replayWatch(
    generation: number,
    stopAt: number | null,
  ): Promise<{ readonly run: Run; readonly frames: WatchFrame<Frame>[]; readonly boundary: SeekBoundary }> {
    // Assigned in the callback: declared wide, so the checks after it are not narrowed away.
    let run = null as Run | null;
    const frames: WatchFrame<Frame>[] = [];
    let index = -1;
    let endTick: number | null = null;
    const boundary = await this.host.reconstruct(this.tech, (sample, frame) => {
      if (generation !== this.generation) return null;
      index += 1;
      if (run === null) {
        run = this.newRun('watch', { sample, walkTarget: sample.walkTarget });
        if (stopAt === null) this.anchorAtSeek({ sample, walkTarget: null });
      } else this.observeWatch(run, sample, stopAt === null);
      if (stopAt === null) frames.push(this.watchFrameOf(run, sample.tick, frame()));
      else if (index >= stopAt) return null;
      if (run.judge.done) {
        endTick ??= Math.max(sample.tick, this.continuationEnd(run));
        if (sample.tick >= endTick) return null;
      }
      return this.watchInputs(run, sample);
    });
    if (run === null) throw new Error('The demonstration was not replayed.');
    return { run, frames, boundary };
  }

  /** One committed sample of a Watch run: judged, its first cycle kept, and (`marks`) its markers found. */
  private observeWatch(run: Run, sample: Sample, marks: boolean): void {
    const update = run.judge.observe(sample);
    run.lastTick = sample.tick;
    run.count = this.countOn(sample, run.count);
    run.place = run.follow?.(sample) ?? null;
    run.check = run.followCheck?.(sample) ?? null;
    run.update = update;
    run.final = update.final;
    if (marks) this.observeStepMarks(run, sample);
    if (update.opened) {
      run.starts.set(spanKey(update.opened.sectionId, update.opened.cycle), update.opened.startTick);
      run.firstCycle ??= update.opened;
    }
  }

  private watchFrameOf(run: Run, tick: number, frame: Frame): WatchFrame<Frame> {
    return {
      tick,
      frame,
      entry: run.judge.entry,
      diverged: null,
      reference: false,
      alignment: this.anchor,
      count: run.count,
      place: run.place,
      check: run.check,
      cue: this.cueOf(run),
    };
  }

  /**
   * The example's inputs for the tick after `sample` of a Watch run: its own take while the judge
   * plays, then the study's continuation ({@link continuationOf}); null once there is nothing more.
   */
  private watchInputs(run: Run, sample: Sample): readonly TakeInput[] | null {
    const nextTick = sample.tick + 1;
    if (!run.judge.done) {
      return this.performer({ sample, position: run.judge.position, spawns: run.judge.spawns, nextTick });
    }
    const next = this.continuationOf(run);
    return next === null ? null : this.performer({ sample, position: next, spawns: {}, nextTick });
  }

  /**
   * Where a Watch goes on past its judged end, to show the cycle study's marks beyond it (the next
   * cycle's first action): the first cycle's own example again, `CycleStudy.lengthTicks` after it
   * started, as the fight repeats it. Only for a study of the section's whole cycle (no clip) whose
   * example clicks nothing the next cycle would have to produce; null otherwise. Watch alone plays it:
   * the judge, Guided and Drill never see it.
   */
  private continuationOf(run: Run): CyclePosition | null {
    const { study } = this.tech;
    const first = run.firstCycle;
    if (study === undefined || first === null || (study.clipStartOffset ?? 0) !== 0) return null;
    if (this.span(first.sectionId).example.some(({ input }) => input.kind === 'spawned')) return null;
    return {
      sectionId: first.sectionId,
      cycle: first.cycle + 1,
      startTick: first.startTick + study.lengthTicks,
      decided: false,
    };
  }

  /** The last tick a Watch run's continuation plays to: its study's last mark; -Infinity without one. */
  private continuationEnd(run: Run): number {
    const next = this.continuationOf(run);
    const { study } = this.tech;
    if (next === null || study === undefined || run.firstCycle === null) return Number.NEGATIVE_INFINITY;
    return run.firstCycle.startTick + Math.max(...study.marks.map((mark) => mark.offset));
  }

  /**
   * Plays Watch from frame `position`, where the live engine does not stand: the fight replayed
   * quietly to it ({@link replayWatch}) while the frame is shown, then played on live from there.
   * Anything newer (a pause, a seek, a switch) drops it.
   */
  private playFrom(position: number): void {
    this.generation += 1;
    const { generation } = this;
    this.cancelTimers();
    this.run = null;
    this.liveAt = null;
    this.pendingInputs = null;
    this.holdClock();
    this.presentFrame(this.watchFrames[position].frame);
    this.queue(generation, async (stale) => {
      const replayed = await this.replayWatch(generation, position);
      if (stale()) return;
      const reached = replayed.boundary.sample.tick;
      if (reached !== this.watchFrames[position].tick) {
        throw new Error(`Watch's replay stopped on tick ${reached}, not on frame ${position}'s.`);
      }
      this.run = replayed.run;
      this.liveAt = position;
      this.pendingInputs = this.watchInputs(replayed.run, replayed.boundary.sample);
      this.followLive();
      this.publish();
    });
  }

  private newRun(kind: Run['kind'], boundary: SeekBoundary): Run {
    const seekTick = boundary.sample.tick;
    const { variation } = this.tech;
    const follow = this.tech.lap?.follow() ?? null;
    const followCheck = this.tech.check?.follow() ?? null;
    return {
      kind,
      generation: this.generation,
      // Solo and Guided always judge as practice: for a one-shot Tech that is the bounded judge.
      // A recording is judged as the example is, so its take covers the cycles the example plays.
      judge: new TechJudge(this.tech, seekTick, kind === 'solo' || kind === 'guided' ? 'practice' : 'bounded'),
      seekTick,
      lastTick: seekTick,
      fight: 'paused',
      continued: false,
      follow,
      place: follow?.(boundary.sample) ?? null,
      followCheck,
      check: followCheck?.(boundary.sample) ?? null,
      update: null,
      count: this.countOn(boundary.sample, null),
      starts: new Map(),
      firstCycle: null,
      anchored: false,
      assisted: false,
      final: false,
      caseTell: kind === 'solo' && variation !== undefined ? caseTell(this.lesson, variation) : null,
      caseShown: false,
      assistedCycles: new Set(),
      aids: null,
      cycleAids: new Map(),
      reported: false,
      slips: new Map(),
      cycleReports: [],
      marks: [],
      stood: new Map(),
      told: null,
      waiting: null,
    };
  }

  /** Prepares the situation again and starts the next live attempt; `restarted` is said meanwhile and into it. */
  private rearm(restarted: string | null = null): void {
    const mode = this.mode === 'guided' ? 'guided' : 'solo';
    this.prepare(mode, (boundary) => this.beginLive(mode, boundary));
    if (restarted !== null) {
      // The run it was said in is over: the restart's word replaces whatever was showing or waiting.
      this.notes.announce({ kind: 'restarted', text: restarted });
      this.publish();
    }
  }

  private onHostEvent(event: HostEvent): void {
    const run = this.run;
    if (this.exited || run === null || run.generation !== this.generation) return;
    try {
      this.observe(run, event);
      // The tick the fight ended on: judged first, then the end, and published once.
      if (event.type === 'tick' && event.fightEnded && this.run === run) {
        this.observe(run, { type: 'fight-ended', tick: event.sample.tick });
      }
    } catch (error) {
      this.fail('This lesson stopped because of an internal error. Nothing more was counted.', error);
      return;
    }
    this.publish();
  }

  private observe(run: Run, event: HostEvent): void {
    if (event.type === 'fight-ended' || (event.type === 'tick' && event.fightEnded)) run.fight = 'ended';
    // Past the last judged tick (or the fight's end) there is nothing left to time.
    if (event.type === 'fight-ended' || run.judge.done) run.count = null;
    if (run.judge.done && this.lesson.pauseAfterAttempt && (run.kind === 'solo' || run.kind === 'guided')) {
      if (event.type === 'tick') run.lastTick = event.sample.tick;
      if (event.type === 'fight-ended') this.holdAtEnd(run.generation);
      return;
    }
    // After a one-shot verdict the fight runs on until the re-arm; nothing more is judged.
    if (run.kind === 'solo' && this.phase !== 'live') return;
    // After Guided's attempt finished, likewise.
    if (run.kind === 'guided' && this.guide?.done !== false) {
      if (this.guide?.done === true && this.fightGoesOn()) this.observeHandedOver(run, event);
      return;
    }
    if (run.kind === 'record' && this.recorder === null) return;
    if (run.kind === 'watch') {
      this.onWatchEvent(run, event);
      return;
    }
    let update: JudgeUpdate;
    if (event.type === 'tick') {
      this.notes.turn(event.sample.tick);
      this.misses.turn(event.sample.tick);
      const frame = run.kind === 'solo' ? this.host.captureFrame() : null;
      // The cycle this sample belongs to was played with the ghost on.
      this.markAssisted(run);
      update = run.judge.observe(event.sample);
      run.lastTick = event.sample.tick;
      run.count = this.countOn(event.sample, run.count);
      run.place = run.follow?.(event.sample) ?? null;
      run.check = run.followCheck?.(event.sample) ?? null;
      run.update = update;
      run.final = update.final;
      // Before the mode's own handling, so a miss on a read tick keeps where the learner stood for Review.
      if (run.kind === 'solo') this.observeStepMarks(run, event.sample);
      if (run.kind === 'solo') this.observeCase(run);
      if (run.kind === 'record') this.recorder!.observe(event.sample, update);
      this.followWorld(update, event.sample, run.judge.position);
      if (frame !== null) {
        this.soloFrames.push({
          tick: event.sample.tick,
          frame,
          entry: run.judge.entry,
          diverged: this.liveDivergence(),
          reference: this.liveReference(),
          alignment: this.liveAlignment(),
          count: run.count,
          place: run.place,
          check: run.check,
        });
        if (this.soloFrames.length > REVIEW_FRAME_LIMIT) this.soloFrames.shift();
      }
      // A cycle opened on this sample is played from here.
      this.markAssisted(run);
    } else {
      update = run.judge.fightEnded(event.tick);
      run.update = update;
      run.final = update.final;
    }
    if (update.opened) run.starts.set(spanKey(update.opened.sectionId, update.opened.cycle), update.opened.startTick);
    if (run.kind === 'solo') this.onSoloUpdate(run, update);
    else if (run.kind === 'guided') this.onGuidedUpdate(run, update, event);
    else this.onRecordUpdate(run, update);
  }

  /** Whether the fight has by now shown which case of the lesson this attempt is; it stays shown. */
  private observeCase(run: Run): void {
    const tell = run.caseTell;
    if (run.caseShown || tell === null) return;
    const { position } = run.judge;
    if (tell === 'takeover' || position === null) {
      run.caseShown = tell === 'takeover';
      return;
    }
    const spans = ['entry', ...this.tech.sections.map((section) => section.id)];
    const past = spans.indexOf(position.sectionId) - spans.indexOf(tell.spanId);
    run.caseShown = past > 0 || (past === 0 && run.lastTick >= position.startTick + tell.offset);
  }

  /** The count running on `sample`: a new one where it starts, else `running` until its last number. */
  private countOn(sample: Sample, running: CountView | null): CountView | null {
    const { count } = this.tech;
    if (count === undefined) return null;
    const starts = count.starts(sample);
    if (starts === null) return null;
    if (starts !== false) {
      const startTick = sample.tick - (starts === true ? 1 : starts) + 1;
      if (running?.startTick === startTick) return running;
      return { startTick, length: count.length, ...(count.beat && { beat: count.beat }) };
    }
    return running !== null && sample.tick < running.startTick + running.length ? running : null;
  }

  /** The count of what is on screen: the displayed frame's, or the live fight's until the lesson is done with it. */
  private shownCount(shown: Captured<Frame> | undefined): CountView | null | undefined {
    if (this.tech.count === undefined || this.exited) return undefined;
    if (this.reviewHold !== null) return shown?.count ?? null;
    if (this.phase === 'error' || this.awaitsRestart() || this.handedOver()) return undefined;
    return (shown ?? this.run)?.count ?? null;
  }

  /** A whole fight or a paused lesson rests on its end, until the learner restarts it or plays on. */
  private awaitsRestart(): boolean {
    return (
      this.restsAtEnd &&
      ((this.mode === 'solo' && this.phase === 'verdict') ||
        (this.mode === 'guided' && this.guide?.done === true && this.guidedPlayedThrough))
    );
  }

  /** Guided's fight goes on as the learner's own (`GuidedView.handedOver`). */
  private handedOver(): boolean {
    return this.mode === 'guided' && this.guidedPlayedThrough && this.guide?.done === true && this.fightGoesOn();
  }

  /**
   * The learner's own world against the example's: the ghost re-aligns at each cycle start, and the
   * Tech's comparability decides when the example stops matching and which start brings it back; a
   * Tech that matches per sample is asked again on every sample, hidden or not.
   */
  private followWorld(update: JudgeUpdate, sample: Sample, position: CyclePosition | null): void {
    const { comparability } = this.tech;
    if (update.opened) {
      const { sectionId, cycle, startTick } = update.opened;
      this.anchor = this.alignmentAt(sectionId, cycle, startTick) ?? this.anchor;
      const world = this.worldContext();
      if (this.divergence !== null && (comparability?.realigns?.({ sectionId, cycle, sample, ...world }) ?? true)) {
        this.divergence = null;
      }
    }
    if (this.divergence === null) this.divergence = comparability?.diverged(sample, this.worldContext()) ?? null;
    if (comparability?.matchAt !== undefined) this.matchSample(comparability.matchAt, sample, position);
  }

  /**
   * Asks the Tech's per-sample match what the example shows beside `sample`, and keeps the answer for
   * this sample alone. The ordinary cycle anchor is left as it is, so `aligned` always means it. An
   * alignment equal to the one shown is kept as it is, so the track is not rebuilt for nothing.
   */
  private matchSample(
    matchAt: NonNullable<Comparability['matchAt']>,
    sample: Sample,
    position: CyclePosition | null,
  ): void {
    const aligned = this.bounded(this.anchor);
    const match = matchAt({
      sample,
      position:
        position === null
          ? null
          : { sectionId: position.sectionId, cycle: position.cycle, offset: sample.tick - position.startTick },
      aligned: this.frameOn(aligned, sample.tick),
      ...this.worldContext(),
    });
    const previous = this.matched?.alignment ?? aligned;
    const kept = (alignment: TrackAlignment) => (sameAlignment(alignment, previous) ? previous : alignment);
    if (match.kind === 'hidden') {
      this.matched = { alignment: previous, reason: match.reason, reference: false };
    } else if (match.kind === 'reference') {
      // The clean example on the ordinary cycle anchor, on across its own cycle starts to its end.
      const shown = this.frameOn(this.anchor, sample.tick) !== null;
      this.matched = { alignment: shown ? kept(this.anchor) : previous, reason: match.reason, reference: shown };
    } else {
      const alignment = match.kind === 'aligned' ? aligned : this.matchedMoment(match, sample.tick);
      this.matched =
        alignment === null || this.frameOn(alignment, sample.tick) === null
          ? { alignment: previous, reason: NO_EXAMPLE_MOMENT, reference: false }
          : { alignment: kept(alignment), reason: null, reference: false };
    }
  }

  /**
   * The example's moment `offset` ticks into its cycle `cycle` of `sectionId` (or that section's last
   * recorded cycle), from `tick` on, bounded by that cycle; null for a section it never played, or an
   * offset that is not a whole number of ticks from 0.
   */
  private matchedMoment(
    at: { readonly sectionId: string; readonly cycle: number; readonly offset: number },
    tick: number,
  ): TrackAlignment | null {
    if (!Number.isInteger(at.offset) || at.offset < 0) return null;
    const alignment = this.alignmentAt(at.sectionId, at.cycle, tick - at.offset);
    return alignment === null ? null : this.bounded(alignment);
  }

  /**
   * `alignment` under per-sample matching: shown through the frame before the example's next cycle
   * (or entry candidate) starts, or its last frame, so it never runs on into a part of the example
   * the learner's fight has not reached.
   */
  private bounded(alignment: TrackAlignment): TrackAlignment {
    const performance = this.performance;
    if (performance === null) return alignment;
    const next = performance.cycles.find((cycle) => cycle.startTick > alignment.exampleTick);
    const last = performance.frames[performance.frames.length - 1]?.tick ?? alignment.exampleTick;
    return { ...alignment, through: next === undefined ? last : next.startTick - 1 };
  }

  /** The example's frame `alignment` shows beside learner tick `tick`; null outside its frames or past its `through`. */
  private frameOn(alignment: TrackAlignment, tick: number): ActorFrame | null {
    const frames = this.performance?.frames ?? [];
    const exampleTick = alignment.exampleTick + (tick - alignment.learnerTick);
    if (frames.length === 0 || exampleTick > (alignment.through ?? Number.POSITIVE_INFINITY)) return null;
    return frames[exampleTick - frames[0].tick] ?? null;
  }

  /** The alignment the live run shows the example on now. */
  private liveAlignment(): TrackAlignment {
    return this.matched?.alignment ?? this.anchor;
  }

  /** Why the example does not match the live run now (hidden, or shown as a reference); null while it matches. */
  private liveDivergence(): string | null {
    return this.divergence ?? this.matched?.reason ?? null;
  }

  /** The live run shows the example as a reference only: not hidden by the sticky divergence, nor by its match. */
  private liveReference(): boolean {
    return this.divergence === null && this.matched?.reference === true;
  }

  /** Which world is playing, for the Tech's shared binding code (guidance, comparability). */
  private worldContext(): WorldContext {
    return worldContextOf(this.tech);
  }

  /** The learner's cycle `cycle` of `sectionId`, starting on `learnerTick`, on the example's same cycle (or its last one). */
  private alignmentAt(sectionId: string, cycle: number, learnerTick: number): TrackAlignment | null {
    const cycles = this.performance?.cycles ?? [];
    const example: ExampleCycle | undefined =
      cycles.find((candidate) => candidate.sectionId === sectionId && candidate.cycle === cycle) ??
      lastOf(cycles, (candidate) => candidate.sectionId === sectionId);
    return example === undefined ? null : { learnerTick, exampleTick: example.startTick, sectionId, cycle };
  }

  /** Both worlds stand on the same seek tick of the same situation. */
  private anchorAtSeek(boundary: SeekBoundary): void {
    const tick = boundary.sample.tick;
    this.anchor = { learnerTick: tick, exampleTick: tick, sectionId: null, cycle: null };
  }

  /**
   * The step marker of the tell `sample` shows, if the run's beat there is a ground click with an aim;
   * and in a drill, where the player stands on the read tick of a tell already marked (for Review).
   * Presentation only: whatever the binding does here, the run itself goes on as before.
   */
  private observeStepMarks(run: Run, sample: Sample): void {
    const { tick } = sample;
    if (run.kind === 'solo') {
      const [x, y] = sample.state.playerPosition;
      for (const mark of run.marks) if (mark.readTick === tick && !isObjectMark(mark)) run.stood.set(mark.id, [x, y]);
    }
    const position = run.judge.position;
    if (position === null) return;
    try {
      const where = {
        sectionId: position.sectionId,
        cycle: position.cycle,
        offset: tick + 1 - position.startTick,
        tick,
      };
      const tell = this.tellOf(where, sample, run.judge.spawns, run.kind === 'solo' ? run.waiting : null);
      if (tell.unresolved !== null) return;
      // A drill asks on a tell what Guided would hold for there, never the example's input where the
      // learner's fight needs another, never before its moment in their fight, and never a click on
      // an NPC that cannot be clicked.
      if (run.kind === 'solo') {
        run.waiting = tell.waiting;
        if (tell.decided) run.told = { tick, prompt: tell.prompt };
      }
      const mark = this.stepMarkOf(tell.held, run.generation);
      if (mark !== null) run.marks = [...run.marks, mark];
    } catch {
      // A binding fault only costs this tell its marks.
    }
  }

  /**
   * The marker of a beat's ground click with an aim, or of its click on a scenery object or Take of a
   * pile; null for any other beat, and for an aim at a whole area (`GroundClickAim.area`). The tile is the one the click was held for (`BeatInput.aim.mark`,
   * resolved with the hold on its tell): a tile whose plain click the hold takes. Never searched for a
   * second time here. An object's or a pile's marker shows from its tell through the tick the click
   * lands; a pile's on the tile it lay on on the tell (`BeatInput.pile`).
   */
  private stepMarkOf(beat: Beat | null, generation: number): MarkView | null {
    if (beat === null) return null;
    // The beat's one ground click with an aim, whatever else it holds for beside it.
    const aim = beat.required.find((input) => input.aim !== undefined)?.aim;
    if (aim?.aimed.area === true) return null;
    const mark = aim?.mark ?? null;
    if (mark !== null) return { id: `${generation}:${mark.tellTick}`, ...mark, stood: null };
    // An object click or a Take changes the player's path, so neither is held with an aimed ground click.
    const timing = { id: `${generation}:${beat.tick}`, tellTick: beat.tick, readTick: beat.tick + 1 };
    for (const { input, pile } of beat.required) {
      if (input.kind !== 'action') continue;
      if (input.action.type === 'locInteraction') return { ...timing, object: input.action.key };
      if (input.action.type === 'pickupGroundItem' && pile !== undefined) {
        return { ...timing, groundItem: { id: input.action.groundItemId, tile: pile.tile } };
      }
    }
    return null;
  }

  /** Where the example stood, for a ground click's marker (`ExampleTiles`). */
  private readonly exampleTiles: ExampleTiles = (beat, step, marksAt) => this.exampleTilesOf(beat, step, marksAt);

  /** The one decision about the tell `sample` shows (`resolveTell`), for Guided, a drill and Watch's markers alike. */
  private tellOf(
    where: { readonly sectionId: string; readonly cycle: number; readonly offset: number; readonly tick: number },
    sample: Sample,
    spawns: CycleSpawns,
    waiting: WaitingInputs | null,
    swaps?: CycleOrder['swaps'],
  ): Tell {
    return resolveTell({
      example: this.span(where.sectionId).example,
      where,
      sample,
      spawns,
      swaps,
      waiting,
      guidance: this.tech.guidance,
      world: this.worldContext(),
      tiles: this.exampleTiles,
      tips: this.lesson.tips,
    });
  }

  /**
   * Where the example stood on `beat`'s tell, and on the tick its marker shows (`marksAt`, as many
   * ticks on from its own tell; without one, the tile it clicked), from its performance: the example
   * cycle the learner's is aligned to. Null without a performance or a frame of that tick.
   */
  private exampleTilesOf(
    beat: Beat,
    step: BeatInput,
    marksAt: number | undefined,
  ): { from: Tile; landing: Tile } | null {
    const performance = this.performance;
    const aligned = this.alignmentAt(beat.sectionId, beat.cycle, beat.tick + 1 - beat.offset);
    if (performance === null || aligned === null) return null;
    const tell = aligned.exampleTick + beat.offset - 1;
    const tileOn = (tick: number) => performance.frames.find((frame) => frame.tick === tick)?.tile;
    const from = tileOn(tell);
    if (from === undefined) return null;
    const { input } = step;
    const landing =
      marksAt === undefined ? (input.kind === 'walk' ? input.to : from) : tileOn(tell + marksAt - beat.tick);
    return landing === undefined ? null : { from, landing };
  }

  /** What the view draws: by mode, when its step-marker toggle is on (see `TrainingSessionView.stepMarks`). */
  private stepMarksView(): readonly MarkView[] | null {
    if (this.recording) return null;
    const run = this.run;
    if (this.reviewHold !== null) {
      return this.help.stepMarkers && this.reviewable !== null ? this.reviewable.marks : null;
    }
    switch (this.mode) {
      case 'watch':
        return this.help.stepMarkers && this.transport !== null ? this.watchMarks : null;
      case 'guided': {
        const mark = this.guide?.hold ? this.guide.stepMark : null;
        return this.help.stepMarkers && mark !== null ? [mark] : null;
      }
      case 'solo':
        return this.help.drillStepMarkers && run?.kind === 'solo' ? run.marks : null;
    }
  }

  /**
   * The markers the view draws, step and object markers apart. Each list stays the same array while
   * the marks it comes from do, so a presenter memoized on it redraws only on a change.
   */
  private markViews(): Pick<TrainingSessionView, 'stepMarks' | 'objectMarks'> {
    const marks = this.stepMarksView();
    if (marks === null) return { stepMarks: null, objectMarks: null };
    if (marks.every((mark): mark is StepMarkView => !isObjectMark(mark)))
      return { stepMarks: marks, objectMarks: null };
    if (this.splitMarks?.of !== marks) {
      this.splitMarks = {
        of: marks,
        stepMarks: marks.filter((mark): mark is StepMarkView => !isObjectMark(mark)),
        objectMarks: marks.filter(isObjectMark),
      };
    }
    return { stepMarks: this.splitMarks.stepMarks, objectMarks: this.splitMarks.objectMarks };
  }

  /** A help shown in a drill that makes its units assisted: the ghost, or the drill's step markers. */
  private assisting(): boolean {
    return this.help.ghost || this.help.drillStepMarkers;
  }

  /** Marks the run's unit in progress as assisted, while an assisting help is on in a drill and the unit is open. */
  private markAssisted(run: Run | null): void {
    if (!this.assisting() || run === null || run.kind !== 'solo' || !this.unitOpen(run)) return;
    const on: ReceiptAids = { ghost: this.help.ghost, stepMarkers: this.help.drillStepMarkers };
    if (!this.openEnded) {
      run.assisted = true;
      run.aids = withAids(run.aids, on);
      return;
    }
    const position = run.judge.position;
    if (position === null) return;
    const key = spanKey(position.sectionId, position.cycle);
    run.assistedCycles.add(key);
    run.cycleAids.set(key, withAids(run.cycleAids.get(key) ?? null, on));
  }

  /**
   * Whether the run's current unit can still become assisted: until its result is final, it keeps the
   * status it had then. An open-ended cycle is final once decided; a one-shot attempt once the judge says
   * so (a failure, or the pass of its last cycle; an earlier section's pass can still be overturned).
   */
  private unitOpen(run: Run): boolean {
    if (run.judge.done) return false;
    return this.openEnded ? run.judge.position?.decided !== true : !run.final;
  }

  private unitAssisted(run: Run, sectionId: string, cycle: number): boolean {
    return this.openEnded ? run.assistedCycles.has(spanKey(sectionId, cycle)) : run.assisted;
  }

  private onGuidedUpdate(run: Run, update: JudgeUpdate, event: HostEvent): void {
    const guide = this.guide!;
    // The answer tick has landed: the learner's input is theirs again.
    if (guide.answered !== null) {
      guide.answered = null;
      this.setLearnerInput('allowed');
    }
    // Asked while the fight ran on, and let wait for this tell (`tickDue`): decided again below.
    if (guide.hold !== null) {
      guide.hold = null;
      this.setLearnerInput('allowed');
    }
    // A miss or a reminder is said, never held for: every later decision is held as before. The miss
    // wins a sample both fall on.
    if (update.slip !== null) this.say('miss', update.slip.reason, update.tick);
    else if (update.reminder !== null) this.say('reminder', update.reminder.advice, update.tick);
    const position = run.judge.position;
    if (update.done || event.type === 'fight-ended') {
      guide.done = true;
      const result = run.judge.done ? run.judge.result() : null;
      this.ending = result?.ending ?? null;
      if (this.ending !== null) this.fileEnding(this.receiptCount, 'guided', run.lastTick, this.ending);
      const early = this.ending === null ? (result?.endedEarly ?? null) : null;
      if (early === null) {
        // The run is over at its authored end (played through, or the boss dead): the next step is the
        // learner's to choose, so the fight is set up again and waits on Guided's ready state with the handoff.
        this.guidedPlayedThrough = true;
        // A whole fight rests on its ending, held; a fight the ending leaves going on stays the learner's,
        // live; anything else is set up again to wait for the learner.
        if (this.restsAtEnd) this.holdAtEnd(run.generation);
        else if (!this.fightGoesOn())
          this.scheduleRearm(run.generation, () => this.readyFor('guided', undefined, true));
      } else {
        // Ended before its authored end (a start that never came, the fight's end): set up again and
        // guided from the first decision, with one line saying why, from now until the new run is under way.
        const restarted = `${early} The fight is set up again from the start.`;
        this.notes.announce({ kind: 'restarted', text: restarted });
        this.scheduleRearm(run.generation, () => this.rearm(restarted));
      }
      return;
    }
    if (event.type !== 'tick' || position === null) return;
    const order = this.cycleOrder(guide, position.sectionId, position.cycle);
    const where = {
      sectionId: position.sectionId,
      cycle: position.cycle,
      offset: event.sample.tick + 1 - position.startTick,
      tick: event.sample.tick,
    };
    // Held only for what the beat asks of the learner as they stand; whether the example still
    // matches their world is the ghost's question, not this one.
    // A decision whose moment has not come in their fight waits, and is held with the tell it comes on.
    const tell = this.tellOf(where, event.sample, run.judge.spawns, guide.waiting, order.swaps);
    if (tell.unresolved !== null) {
      // The learner's fight did not produce the NPC the example clicks here: this decision cannot be held.
      const { spawned } = tell.unresolved.target;
      const name = this.tech.spawns?.[spawned]?.name ?? 'target';
      this.say('unguided', `The next ${name} hasn't appeared, so Guided is skipping this step.`, event.sample.tick);
      return;
    }
    guide.waiting = tell.waiting;
    // A tell with nothing of the example's on it, on which what waits is still waiting: nothing to say.
    if (!tell.decided) return;
    // Already done, where nothing would have been held for: the learner is ahead, and needs no word of it.
    const silent = ({ input, applicability }: SkippedInput) =>
      input.authored.flow === true && applicability.kind === 'satisfied';
    guide.skipped = skippedView(
      where.tick,
      tell.skipped.filter((each) => !silent(each)),
    );
    guide.told = { tick: where.tick, prompt: tell.prompt };
    if (tell.unclickable !== null) {
      // A held clock cannot make an NPC clickable: the beat is not held on one the learner cannot click.
      const { input, why } = tell.unclickable;
      const target =
        input.authored.input.kind === 'spawned' ? clickedName(input.authored.input, this.tech) : 'that target';
      this.say('unguided', `Guided skipped this step because ${unclickableText(why, target)}.`, event.sample.tick);
      return;
    }
    if (tell.held !== null) this.ask(tell.held);
  }

  /** Says a note from `tick`, for as long as it takes to read and never over one still being read (`Spoken`). */
  private say(kind: NoteView['kind'], text: string, tick: number): void {
    this.notes.say({ kind, text }, tick);
  }

  /**
   * The text of the lesson's tip for a miss of `check`, by the check's name; null when the check has
   * none, or when the miss's own reason declined it (`MissReason.untipped`): a tip is never shown
   * beside a miss it does not answer.
   */
  private tipFor(check: string | null, untipped?: true): string | null {
    return untipped === true ? null : (tipForCheck(this.lesson, check)?.text ?? null);
  }

  /** The judge's slip as the view has it: with the tip of the check that slipped, unless its reason declined it. */
  private slipView(slip: Slip): SlipView {
    const { tick, sectionId, cycle, name, reason } = slip;
    return { tick, sectionId, cycle, name, reason, tip: this.tipFor(name, slip.untipped) };
  }

  /** A failing verdict as the view has it, keeping the tip its miss is shown with ({@link missTip}). */
  private failed(failure: Extract<Verdict, { passed: false }>): VerdictView {
    this.missTip = this.tipFor(failure.evidence, failure.untipped);
    return failureView(failure);
  }

  /** The guided cycle's order: the same while the cycle lasts, the example's own in a new one. */
  private cycleOrder(guide: Guide, sectionId: string, cycle: number): NonNullable<Guide['order']> {
    if (guide.order?.sectionId !== sectionId || guide.order.cycle !== cycle) {
      guide.order = { sectionId, cycle, swaps: new Map() };
    }
    return guide.order;
  }

  /**
   * For drivers and contract tests: the inputs Guided asks for now, held or with the fight running on, in the order it
   * takes them, as the learner's fight has them (the binding's `instead` input, the learner's own
   * NPC of the cycle, an aimed ground click with its aim). Null when nothing is asked. Read-only: an
   * answer is still the learner's intent, through the host.
   */
  getHeldInputs(): readonly BeatInput[] | null {
    const hold = this.guide?.hold ?? null;
    return hold === null ? null : hold.beat.required.slice(hold.next);
  }

  /**
   * Asks for `beat` on its tell sample, to be answered with the real control: the fight held until it is,
   * or, for a beat the fight runs on through (`OffsetInput.flow`), only from just before its tick
   * ({@link tickDue}).
   */
  private ask(beat: Beat): void {
    const guide = this.guide!;
    const answer: BeatAnswer = { beat, staged: [], next: 0 };
    guide.hold = answer;
    guide.wrong = null;
    guide.stepMark = this.stepMarkOf(beat, this.generation);
    if (!flows(beat)) this.holdFight();
    const generation = this.generation;
    this.setLearnerInput({
      decide: (intent) => this.decide(generation, answer, intent),
      tickDue: () => this.tickDue(generation, answer),
    });
  }

  private holdFight(): void {
    this.holdClock();
    this.setAudioSuspended(true);
    this.phase = 'holding';
  }

  /**
   * A tick is about to run while `answer`'s beat may still be asked for. Answered, it runs. Where a click a
   * tick later still answers (`GroundClickAim.canWait`), it runs too, and the beat waits for the next tell.
   * Otherwise it is now or too late: the fight is held for it, as for any other beat.
   */
  private tickDue(generation: number, answer: BeatAnswer): boolean {
    const guide = this.guide;
    if (this.exited || generation !== this.generation || guide === null || guide.hold !== answer) return true;
    const { beat, staged } = answer;
    const [only, ...more] = beat.required;
    if (staged.length === 0 && more.length === 0 && only.aim?.aimed.canWait?.() === true) {
      const { aim: _aim, ...asked } = only;
      const { sectionId, cycle } = beat;
      guide.waiting = { sectionId, cycle, inputs: [...(guide.waiting?.inputs ?? []), asked] };
      return true;
    }
    this.holdFight();
    this.publish();
    return false;
  }

  /** The gate's decision for one learner intent while Guided holds on (or has just answered) a beat. */
  private decide(generation: number, answer: BeatAnswer, intent: LearnerIntent): IntentDecision {
    const guide = this.guide;
    if (this.exited || generation !== this.generation || guide === null) return 'drop';
    if (guide.answered === answer) {
      // Until the answer lands, a repeat of it would undo it (a prayer clicked twice): ignored.
      return intent.kind !== 'other' && answer.staged.some((staged) => sameInput(staged, intent)) ? 'drop' : 'pass';
    }
    if (guide.hold !== answer) return 'drop';
    const { beat } = answer;
    const order = this.cycleOrder(guide, beat.sectionId, beat.cycle);
    const response = respond(answer, intent, {
      example: this.span(beat.sectionId).example,
      spawns: this.run?.judge.spawns ?? {},
      swaps: order.swaps,
    });
    if (response.kind === 'duplicate') return 'drop';
    if (response.kind === 'wrong') {
      guide.wrong = response.explanation;
      this.publish();
      return 'drop';
    }
    if (response.kind === 'decline') {
      // No click can be judged on this hold any more: let go of it rather than leave it unanswerable.
      // The click is the learner's own; the next decision is held as usual.
      guide.hold = null;
      guide.wrong = null;
      this.say(
        'unguided',
        `Guided can't check this step (${response.reason}). Your click still goes through.`,
        beat.tick,
      );
      const held = this.phase === 'holding';
      this.phase = 'live';
      this.host.defer(() => {
        if (generation !== this.generation) return;
        this.setLearnerInput('allowed');
        if (!held) return;
        this.setAudioSuspended(false);
        this.releaseClock('player');
      });
      this.publish();
      return 'pass';
    }
    // A step taken: the last explanation no longer applies, and the marker is the hold's as it now stands
    // (a run-orb click staged before an aimed click moves it: `respond`).
    guide.wrong = null;
    if (response.costs !== undefined) this.say('reminder', response.costs, beat.tick);
    if (!response.complete) guide.stepMark = this.stepMarkOf(answer.beat, generation);
    if (response.complete) {
      guide.hold = null;
      guide.answered = answer;
      const held = this.phase === 'holding';
      this.phase = 'live';
      // After the host has staged this intent: then a held fight goes on to the answer tick.
      if (held)
        this.host.defer(() => {
          if (generation !== this.generation || this.guide?.answered !== answer) return;
          this.setAudioSuspended(false);
          this.releaseClock('player');
        });
    }
    this.publish();
    return 'accept';
  }

  /** Drops Guided's state, resuming fight audio if a hold had suspended it. */
  private endGuide(): void {
    this.guide = null;
    this.setAudioSuspended(false);
  }

  private setAudioSuspended(suspended: boolean): void {
    if (this.audioSuspended === suspended) return;
    this.audioSuspended = suspended;
    this.host.setFightAudioSuspended(suspended);
  }

  private onSoloUpdate(run: Run, update: JudgeUpdate): void {
    this.keepReports(run, update.closed);
    // Said as it happens; a closing cycle's report says the rest.
    // With the tip of the check that slipped, when it has one: the advice for it.
    const slip = update.slip === null ? null : this.slipView(update.slip);
    if (slip !== null) {
      keepSlip(run, slip);
      const { name: evidence, sectionId: section } = slip;
      const help = this.openEnded ? { help: this.missHelp(run, { evidence, section, reports: [] }) } : {};
      this.misses.say({ ...slip, ...help }, update.tick);
    }
    const closes = (key: { readonly sectionId: string; readonly cycle: number }) =>
      update.closed.some((closed) => closed.sectionId === key.sectionId && closed.cycle === key.cycle);
    if (slip !== null && !closes(slip)) this.slip = { ...slip };
    else if (this.slip !== null && closes(this.slip)) this.slip = null;
    // Advice, said once as it happens; it decides, counts and anchors nothing.
    if (update.reminder !== null) this.say('reminder', update.reminder.advice, update.tick);
    const { decided } = update;
    // Anchored before the closing cycles file their receipts, so a miss decided and closed on this
    // sample pairs with its own receipt.
    if (decided !== null && !decided.passed && (this.openEnded || !run.anchored)) this.anchorReview(run, decided);
    const filed = this.receiptCount;
    if (this.openEnded) {
      for (const closed of update.closed) {
        if (closed.verdict !== null) {
          this.countUnit(
            closed.verdict.passed,
            this.unitAssisted(run, closed.sectionId, closed.cycle),
            closed.verdict.passed ? null : closed.verdict.reason,
          );
          this.fileCycle(run, closed, this.units);
        } else {
          // Closed by the fight itself (a stop goes through `closeRun`): interrupted, no verdict.
          this.fileCycle(run, closed, null);
        }
        this.retireCycle(run, closed, update.tick);
      }
    }
    if (decided !== null && !decided.passed) {
      this.lastVerdict = this.failed(decided);
    } else if (decided !== null && this.openEnded) {
      this.lastVerdict = {
        passed: true,
        tick: decided.tick,
        sectionId: decided.sectionId,
        cycle: decided.cycle,
        evidence: null,
        reason: null,
      };
    }
    if (!update.done) return;
    if (!this.openEnded) this.settleAttempt(run, update.tick);
    const { ending, cycles } = run.judge.result();
    this.ending = ending ?? null;
    if (this.ending !== null) this.fileEnding(filed, 'solo', update.tick, this.ending);
    // Practice that ended before deciding a cycle says only the ending, not an earlier fight's verdict.
    if (this.ending !== null && this.openEnded && !cycles.some((cycle) => cycle.verdict !== null)) {
      this.lastVerdict = null;
    }
    // The fight runs on while the verdict shows; then the situation is applied again. The result stays
    // until then, and the wait is long enough to read it; a restart cuts it short.
    this.phase = 'verdict';
    const miss = this.lastVerdict !== null && !this.lastVerdict.passed ? this.lastVerdict : null;
    // What the miss shows: its reason and the tip of the check it was, the text the wait is timed by.
    const shown = miss === null ? null : { reason: miss.reason ?? '', tip: this.missTip };
    if (miss !== null && shown !== null && miss.sectionId !== null && miss.cycle !== null) {
      this.misses.announce({
        tick: miss.tick,
        sectionId: miss.sectionId,
        cycle: miss.cycle,
        name: miss.evidence ?? '',
        ...shown,
      });
    } else this.misses.clear();
    // Hold the result until the learner chooses what to do next.
    if (this.restsAtEnd) {
      this.verdictWaitMs = null;
      this.holdAtEnd(run.generation);
      return;
    }
    this.verdictWaitMs = shown === null ? resultWaitMs(this.cleanResultWords()) : rearmDelayMs(shown);
    this.scheduleRearm(run.generation, undefined, this.verdictWaitMs);
  }

  /** The words of the clean result showing now (`cleanWords`): what an assisted one shows offers no next lesson. */
  private cleanResultWords(): string {
    const receipt = this.latestJudged;
    const assisted = receipt?.assisted === true;
    return cleanWords({
      title: this.lesson.title,
      unrecorded: assisted ? unrecordedReason(receipt) : null,
      ending: this.ending,
      next: assisted ? null : (this.next?.title ?? null),
    });
  }

  /**
   * The settled cycles' reports: an open-ended drill shows its latest cycle, a one-shot attempt all of
   * its cycles; the previous unit's stay until this one settles a cycle. A new array only on a change.
   */
  private keepReports(run: Run, closed: readonly CycleResult[]): void {
    const settled = closed.flatMap(({ sectionId, cycle, report }) =>
      report === null ? [] : [{ sectionId, cycle, ...report }],
    );
    if (settled.length === 0) return;
    // Only a one-shot attempt's receipt lists every cycle; an open-ended cycle's has its own report.
    if (!this.openEnded) run.cycleReports.push(...settled);
    if (this.openEnded) this.reports = settled.slice(-1);
    else this.reports = run.reported ? [...this.reports, ...settled] : settled;
    run.reported = true;
  }

  /**
   * Holds the fight at a lesson's end: the clock stopped and the learner's input blocked, until
   * they restart, change mode or exit (each of which sets the fight up afresh). Fight audio is not
   * suspended, as a Guided hold suspends it: this fight does not go on, so a sound already playing
   * (the death's) finishes, and no new one starts while no tick runs. An end the Tech names
   * (`ending`: the kill) is held after the usual verdict pause, so what ended the fight is seen; an
   * end by a miss is held at once, so the fight does not run on unjudged.
   */
  private holdAtEnd(generation: number): void {
    const hold = (): void => {
      if (this.exited || generation !== this.generation) return;
      this.holdClock();
      this.setLearnerInput('blocked');
    };
    if (this.ending === null) hold();
    else this.scheduleRearm(generation, hold);
  }

  /**
   * The run ended on the last section's `endsWhen` fact (the only ending such a section can have),
   * and the Tech says the fight goes on after it (`EndsWhen.fightGoesOn`).
   */
  private fightGoesOn(): boolean {
    const { sections } = this.tech;
    return this.ending !== null && sections[sections.length - 1].endsWhen?.fightGoesOn === true;
  }

  /**
   * The fight Guided handed over at a `fightGoesOn` ending, judged no further: a note said before it
   * still gives way once read, and when this fight ends too (won or lost), its ending, which says it
   * goes on, is no longer true and is withdrawn with anything still showing. The ending stays in the
   * results, filed when it was said.
   */
  private observeHandedOver(run: Run, event: HostEvent): void {
    if (event.type === 'tick') {
      this.notes.turn(event.sample.tick);
      run.lastTick = event.sample.tick;
      return;
    }
    this.ending = null;
    this.notes.clear();
    this.explanation = null;
  }

  /** Re-arms the situation after `delayMs`, unless something newer happened first. */
  private scheduleRearm(generation: number, then: () => void = () => this.rearm(), delayMs = REARM_DELAY_MS): void {
    this.setTimer(delayMs, () => {
      if (generation !== this.generation) return;
      this.host.defer(() => {
        if (generation !== this.generation) return;
        // Due while Review holds the session: it waits, held like any timer, for Review to close.
        if (this.reviewHold !== null) this.timers.add({ delayMs: 0, task: then, cancel: null });
        else then();
      });
    });
  }

  /** Runs `task` after `delayMs`; a timer of the session's own, held while Review is open (see {@link review}). */
  private setTimer(delayMs: number, task: () => void): void {
    const timer: SessionTimer = { delayMs, task, cancel: null };
    this.timers.add(timer);
    if (this.reviewHold === null) this.startTimer(timer);
  }

  private startTimer(timer: SessionTimer): void {
    timer.cancel = this.host.setTimer(timer.delayMs, () => {
      this.timers.delete(timer);
      timer.task();
    });
  }

  /**
   * A live tick of Watch: the engine moves on to the next of the frames already replayed (a mismatch
   * is an internal error, never papered over). Followed, the cursor moves with it and the example's
   * next inputs are fed; on the last frame the fight is held there, the held ending. A tick still in
   * flight after a pause or a seek does not move what is shown.
   */
  private onWatchEvent(run: Run, event: HostEvent): void {
    const transport = this.transport;
    if (transport === null || this.liveAt === null) return;
    const last = this.watchFrames.length - 1;
    let ended = event.type === 'fight-ended' || this.liveAt >= last;
    if (event.type === 'tick' && !ended) {
      this.observeWatch(run, event.sample, false);
      this.liveAt += 1;
      if (this.watchFrames[this.liveAt].tick !== event.sample.tick) {
        throw new Error(`Watch's fight reached tick ${event.sample.tick}, not frame ${this.liveAt}'s.`);
      }
      ended = this.liveAt >= last;
      this.pendingInputs = ended ? null : this.watchInputs(run, event.sample);
    }
    if (this.following) transport.position = this.liveAt;
    else this.showFrame(transport.position);
    if (ended) {
      this.holdClock();
      if (this.following) {
        this.following = false;
        transport.playing = false;
        transport.ended = transport.position >= last;
        this.phase = 'paused';
      }
      return;
    }
    if (this.following && this.pendingInputs !== null) {
      this.host.feed(this.pendingInputs);
      this.pendingInputs = null;
    }
  }

  /**
   * Drops the run. A live open-ended Solo run is stopped first, so the cycles it already decided
   * count once, as they would have when they closed; an undecided cycle is interrupted, not scored.
   * A one-shot attempt counts once its verdict is final: stopped after that, it is settled as at its
   * end; stopped before, it scores nothing. So a judged unit is recorded however the run is left
   * (a switch, a new start, exit, or Review giving way to one), and only once.
   */
  private closeRun(): void {
    const run = this.run;
    this.run = null;
    if (run === null || run.kind !== 'solo' || run.judge.done) return;
    if (!this.openEnded) {
      // A one-shot attempt whose verdict can no longer change (a miss already recorded, or its last
      // cycle passed) is judged, however it is left: settled now, as at its end. Before that, stopping
      // it settles nothing.
      if (!run.final) return;
      this.keepReports(run, run.judge.stop().closed);
      this.settleAttempt(run, run.lastTick);
      return;
    }
    const { closed: stopped } = run.judge.stop();
    this.keepReports(run, stopped);
    for (const closed of stopped) {
      // An undecided cycle the learner left settles nothing.
      if (closed.verdict !== null) {
        this.countUnit(
          closed.verdict.passed,
          this.unitAssisted(run, closed.sectionId, closed.cycle),
          closed.verdict.passed ? null : closed.verdict.reason,
        );
        this.fileCycle(run, closed, this.units);
      }
    }
  }

  /** A finished one-shot attempt's unit: counted, its receipt filed and its verdict shown. */
  private settleAttempt(run: Run, tick: number): void {
    const { verdict, interrupted } = run.judge.result();
    if (interrupted) {
      this.fileInterrupted(run, tick);
      return;
    }
    this.countUnit(verdict.passed, run.assisted, verdict.passed ? null : verdict.reason);
    this.fileReceipt(
      run,
      {
        unit: this.units,
        mode: 'solo',
        outcome: verdict.passed ? 'clean' : 'miss',
        sectionId: null,
        cycle: null,
        tick,
        assisted: run.assisted,
        aids: run.aids ?? NO_AIDS,
        evidence: verdict.passed ? null : verdict.evidence,
        reason: verdict.passed ? null : verdict.reason,
        tip: verdict.passed ? null : this.tipFor(verdict.evidence, verdict.untipped),
        slips: [...run.slips.values()].flat().slice(0, RECEIPT_SLIPS),
        reports: [...run.cycleReports],
      },
      null,
      verdict.passed ? null : verdict.sectionId,
    );
    if (!verdict.passed) this.lastVerdict = this.failed(verdict);
    else {
      this.lastVerdict = {
        passed: true,
        tick: verdict.tick,
        sectionId: null,
        cycle: null,
        evidence: null,
        reason: null,
      };
    }
  }

  /** A one-shot attempt the fight cut short (`endsWhen`) before it was decided: filed, counted as nothing. */
  private fileInterrupted(run: Run, tick: number): void {
    this.fileReceipt(run, {
      unit: null,
      mode: 'solo',
      outcome: 'interrupted',
      sectionId: null,
      cycle: null,
      tick,
      assisted: false,
      aids: run.aids ?? NO_AIDS,
      evidence: null,
      reason: null,
      tip: null,
      slips: [],
      reports: [],
    });
    // It says only the ending, not an earlier attempt's verdict.
    this.lastVerdict = null;
  }

  /** One judged Solo unit: in the session's recent results either way, stored only when unassisted. */
  private countUnit(passed: boolean, assisted: boolean, reason: string | null): void {
    this.units += 1;
    this.recent.push(assisted ? { id: this.units, passed, assisted: true } : { id: this.units, passed });
    if (this.recent.length > RECENT_RESULTS) this.recent.shift();
    // An assisted unit stays in the session's results, explained there; it never reaches progress.
    if (assisted) return;
    this.practiceRuleDue = false;
    this.progress = recordSoloVerdict({
      techId: this.tech.id,
      goalVersion: this.tech.goalVersion,
      passed,
      ...(passed || reason === null ? {} : { reason }),
    });
    this.next = this.practice?.next() ?? null;
  }

  /**
   * An open-ended drill runs for as long as the learner practices, so what the run kept for a cycle
   * goes once its receipt is filed: its start, its slips, whether it was assisted, and the markers
   * whose landing has been read by `tick` (with where the learner stood on them). Nothing reads them
   * again: the receipt has its own slips and report, and Review of a miss in it took its own copy of
   * the frames and markers when the miss was decided (`anchorReview`).
   */
  private retireCycle(run: Run, closed: CycleResult, tick: number): void {
    const key = spanKey(closed.sectionId, closed.cycle);
    run.starts.delete(key);
    run.slips.delete(key);
    run.assistedCycles.delete(key);
    run.cycleAids.delete(key);
    const read = run.marks.filter((mark) => mark.readTick < tick);
    if (read.length === 0) return;
    for (const mark of read) run.stood.delete(mark.id);
    run.marks = run.marks.filter((mark) => mark.readTick >= tick);
  }

  /** Files an open-ended cycle's receipt: a counted unit (`unit`), or one the fight interrupted (null). */
  private fileCycle(run: Run, closed: CycleResult, unit: number | null): void {
    const { sectionId, cycle, verdict } = closed;
    const key = spanKey(sectionId, cycle);
    this.fileReceipt(run, {
      unit,
      mode: 'solo',
      outcome: verdict === null ? 'interrupted' : verdict.passed ? 'clean' : 'miss',
      sectionId,
      cycle,
      tick: run.lastTick,
      assisted: unit !== null && this.unitAssisted(run, sectionId, cycle),
      aids: run.cycleAids.get(key) ?? NO_AIDS,
      evidence: verdict === null || verdict.passed ? null : verdict.evidence,
      reason: verdict === null || verdict.passed ? null : verdict.reason,
      tip: verdict === null || verdict.passed ? null : this.tipFor(verdict.evidence, verdict.untipped),
      slips: [...(run.slips.get(key) ?? [])],
      reports: closed.report === null ? [] : [{ sectionId, cycle, ...closed.report }],
    });
  }

  /** Where a miss can go next, from what it missed and the world it was made in. */
  private missHelp(run: Run | null, miss: Parameters<typeof practiceRefsFor>[2]): MissHelp {
    const { setup, variation } = this.tech;
    return {
      practice: practiceRefsFor(this.practiceRefs, this.lesson.id, miss, setup),
      ...(setup === undefined ? {} : { setup }),
      ...(run?.caseShown && variation !== undefined
        ? { matching: { variation, recovery: this.lesson.recovery === true } }
        : {}),
    };
  }

  /** Adds a receipt, pairing a miss with Review's anchor when it is that miss. */
  private fileReceipt(
    run: Run | null,
    entry: Omit<ResultReceipt, 'id' | 'techId' | 'ending' | 'practice'>,
    ending = null as string | null,
    /** The section a miss's verdict failed in, where the receipt itself names none (a one-shot attempt's). */
    evidenceSection: string | null = entry.sectionId,
  ): void {
    this.receiptCount += 1;
    // What a miss missed, from what it settled with: its verdict's evidence first, then its reports.
    const help =
      entry.outcome === 'miss'
        ? this.missHelp(run, { evidence: entry.evidence, section: evidenceSection, reports: entry.reports })
        : { practice: [] };
    const receipt: ResultReceipt = deepFreeze({
      id: this.receiptCount,
      techId: this.lesson.id,
      ...entry,
      ending,
      ...help,
    });
    const reviewable = this.reviewable;
    if (
      run !== null &&
      receipt.outcome === 'miss' &&
      reviewable !== null &&
      reviewable.receiptId === null &&
      reviewable.generation === run.generation &&
      (reviewable.key === null || reviewable.key === spanKey(receipt.sectionId ?? '', receipt.cycle ?? 0))
    ) {
      reviewable.receiptId = receipt.id;
    }
    this.receipts = Object.freeze([...this.receipts, receipt].slice(-RECEIPT_LIMIT));
    if (receipt.outcome === 'clean' || receipt.outcome === 'miss') this.latestJudged = receipt;
  }

  /**
   * The ending that stopped a run: on the last receipt filed since there were `filed` (the unit it
   * stopped), else as a receipt of its own, with no result.
   */
  private fileEnding(filed: number, mode: 'solo' | 'guided', tick: number, ending: string): void {
    const last = this.receiptCount > filed ? this.receipts.at(-1) : undefined;
    if (last !== undefined) {
      const ended = deepFreeze({ ...last, ending });
      this.receipts = Object.freeze([...this.receipts.slice(0, -1), ended]);
      if (this.latestJudged?.id === last.id) this.latestJudged = ended;
      return;
    }
    this.fileReceipt(
      null,
      {
        unit: null,
        mode,
        outcome: null,
        sectionId: null,
        cycle: null,
        tick,
        assisted: false,
        evidence: null,
        reason: null,
        tip: null,
        slips: [],
        reports: [],
      },
      ending,
    );
  }

  private anchorReview(run: Run, failure: Failure): void {
    run.anchored = true;
    const from = run.starts.get(spanKey(failure.sectionId, failure.cycle)) ?? run.seekTick + 1;
    const { tick, sectionId, cycle, evidence, reason } = failure;
    this.reviewable = {
      anchor: { tick, sectionId, cycle, evidence, reason },
      generation: run.generation,
      key: this.openEnded ? spanKey(sectionId, cycle) : null,
      receiptId: null,
      frames: this.soloFrames.filter((captured) => captured.tick >= from && captured.tick <= tick),
      alignment: this.alignmentAt(sectionId, cycle, from) ?? this.anchor,
      world: this.tech,
      performance: this.performance,
      marks: run.marks
        .filter((mark) => mark.tellTick >= from && mark.tellTick <= tick)
        .map((mark) => (isObjectMark(mark) ? mark : { ...mark, stood: run.stood.get(mark.id) ?? null })),
    };
  }

  private fail(message: string, error: unknown): void {
    // The judge may be what failed: the run is dropped unjudged, nothing more is counted.
    this.run = null;
    this.supersede(this.mode);
    this.phase = 'error';
    this.error = { message, detail: error instanceof Error ? error.message : String(error) };
    this.publish();
  }

  /** Stops playback where it is. */
  private halt(): void {
    const transport = this.transport;
    if (transport === null) return;
    // Only ever Watch's playhead: Review's has its own (`stopReviewPlayback`).
    transport.playing = false;
    this.cancelTimers();
    if (this.mode === 'watch') {
      if (this.following) this.holdClock();
      this.following = false;
      // A replay to play from that has not reached its frame yet is dropped: the engine stands on no frame.
      if (this.liveAt === null) this.generation += 1;
      this.phase = 'paused';
    }
  }

  /** The kept miss's frames, which Review plays. */
  private reviewFrames(): readonly Captured<Frame>[] {
    return this.reviewable?.frames ?? [];
  }

  /**
   * Moves Watch's cursor to frame `index` and shows it: the live fight where the engine stands on
   * that frame (so the whole interface shows it), else the captured frame.
   */
  private showFrame(index: number): void {
    const transport = this.transport!;
    const frames = this.watchFrames;
    transport.position = index;
    if (frames.length === 0) return;
    transport.ended = index === frames.length - 1;
    if (index === this.liveAt) this.presentLive();
    else this.presentFrame(frames[index].frame);
  }

  /** Moves Review's cursor to frame `index` and shows that frame over the held fight. */
  private showReviewFrame(index: number): void {
    const transport = this.reviewHold!.transport;
    const frames = this.reviewFrames();
    transport.position = index;
    if (frames.length === 0) return;
    transport.ended = index === frames.length - 1;
    this.host.presentFrame(frames[index].frame);
  }

  /** Watch plays on live from the frame the engine stands on: its inputs fed, the clock running by itself. */
  private followLive(): void {
    const transport = this.transport!;
    transport.position = this.liveAt!;
    this.presentLive();
    this.following = true;
    if (this.pendingInputs !== null) {
      this.host.feed(this.pendingInputs);
      this.pendingInputs = null;
    }
    this.releaseClock('self');
  }

  /** Review plays its captured frames, one a tick, from the frame shown; Watch plays the live fight instead. */
  private playReview(hold: ReviewHold): void {
    const { transport } = hold;
    transport.playing = true;
    transport.ended = false;
    const next = (): void => {
      hold.playback = this.host.setTimer(OSRS_TICK_MS, () => {
        hold.playback = null;
        if (this.reviewHold !== hold || !transport.playing) return;
        const last = this.reviewFrames().length - 1;
        if (transport.position < last) this.showReviewFrame(transport.position + 1);
        if (transport.position < last) next();
        else {
          transport.playing = false;
          transport.ended = true;
        }
        this.publish();
      });
    };
    next();
  }

  private stopReviewPlayback(hold: ReviewHold): void {
    hold.transport.playing = false;
    hold.playback?.();
    hold.playback = null;
  }

  /** Cancels the session's timers; Review's playback is its own (`dropReview`). */
  private cancelTimers(): void {
    for (const timer of this.timers) timer.cancel?.();
    this.timers.clear();
  }

  // The host's clock, learner input and display, as the session asks for them: applied at once,
  // except under a Review hold, which keeps them for `closeReview` to apply.
  private holdClock(): void {
    this.asked.clock = null;
    if (this.reviewHold === null) this.host.holdClock();
  }

  private releaseClock(pace: ClockPace): void {
    this.asked.clock = pace;
    if (this.reviewHold === null) this.host.releaseClock(pace);
  }

  private setLearnerInput(policy: LearnerInputPolicy): void {
    this.asked.input = policy;
    if (this.reviewHold === null) this.host.setLearnerInput(policy);
  }

  private presentLive(): void {
    this.asked.shown = null;
    if (this.reviewHold === null) this.host.presentLive();
  }

  private presentFrame(frame: Frame): void {
    this.asked.shown = frame;
    if (this.reviewHold === null) this.host.presentFrame(frame);
  }

  private publish(): void {
    this.snapshot = deepFreeze(this.build());
    this.refreshTrack();
    for (const listener of [...this.listeners]) listener();
  }

  /** The example track: a new object only when something in it changed. */
  private refreshTrack(): void {
    // Review shows the example of the world its miss was played in, beside its frames.
    const reviewed = this.reviewHold === null ? null : this.reviewable;
    const performance = reviewed === null ? this.performance : reviewed.performance;
    const world = reviewed === null ? this.tech : reviewed.world;
    if (performance === null) {
      this.track = null;
      this.trackKey = '';
      return;
    }
    const reason = this.shownDivergence();
    const alignment = this.shownAlignment();
    // The help toggles stand while a take is recorded, but the old example shows nothing of itself.
    const ghost =
      !this.recording && this.help.ghost && (reviewed !== null || this.mode === 'solo' || this.mode === 'guided');
    const pointer = !this.recording && this.help.pointer && reviewed === null && this.mode === 'watch';
    const reference = reason !== null && this.shownReference();
    const key = canonicalJson({ attempt: this.trackAttempt, alignment, reason, reference, ghost, pointer });
    if (this.track !== null && key === this.trackKey) return;
    if (this.cues?.performance !== performance) {
      this.cues = { performance, cues: pointerCues(world, performance, this.builtOn) };
    }
    this.trackKey = key;
    this.track = Object.freeze({
      attempt: this.trackAttempt,
      frames: performance.frames,
      cues: this.cues.cues,
      alignment,
      leadTicks: GHOST_LEAD_TICKS,
      comparable: reason === null,
      ...(reference ? { reference: true as const } : {}),
      reason,
      ghost,
      pointer,
    });
  }

  /** Why the example does not match what is shown: the live run's world, or Review's frame. Watch shows the example itself. */
  private shownDivergence(): string | null {
    if (this.reviewHold !== null) return this.reviewedFrame()?.diverged ?? null;
    if (this.mode === 'watch') return null;
    return this.liveDivergence();
  }

  /** The example shown is a reference only (with {@link shownDivergence}'s reason): live, or as Review's frame was. */
  private shownReference(): boolean {
    if (this.reviewHold !== null) return this.reviewedFrame()?.reference === true;
    if (this.mode === 'watch') return false;
    return this.liveReference();
  }

  /** Where the example stands for what is shown: the live run's, Review's frame's as it was live, or Watch's own. */
  private shownAlignment(): TrackAlignment {
    if (this.reviewHold !== null) {
      return this.reviewedFrame()?.alignment ?? this.reviewable?.alignment ?? this.anchor;
    }
    if (this.mode === 'watch') return this.anchor;
    return this.liveAlignment();
  }

  private reviewedFrame(): Captured<Frame> | undefined {
    const hold = this.reviewHold;
    return hold === null ? undefined : this.reviewable?.frames[hold.transport.position];
  }

  private build(): TrainingSessionView {
    // Review shows its own frames, in the world they were played in, over the attempt it holds: the
    // view is Review's alone, and the held attempt reads as it did once Review closes.
    const hold = this.reviewHold;
    const reviewed = hold === null ? null : this.reviewable;
    const tech = reviewed === null ? this.tech : reviewed.world;
    const mode: TrainingMode = hold === null ? this.mode : 'review';
    const phase: TrainingPhase = hold === null ? this.phase : 'reviewing';
    const run = hold === null ? this.run : null;
    const transport = hold === null ? this.transport : hold.transport;
    const frames = hold === null ? this.watchFrames : this.reviewFrames();
    const shown = transport === null ? undefined : frames[transport.position];
    // Watch shows the demonstration as it stood on the frame displayed; otherwise the live judge.
    const shownCue = mode === 'watch' && shown !== undefined ? this.watchFrames[transport!.position].cue : null;
    const live =
      run !== null && run.update?.done !== true && (phase === 'live' || phase === 'holding' || run.kind === 'watch');
    const judging = shownCue !== null ? shownCue.spanId !== null : live;
    const position = shownCue !== null ? shownCue.position : live ? run!.judge.position : null;
    const spanId =
      shownCue !== null ? shownCue.spanId : (position?.sectionId ?? (live ? this.waitingSpanId(run!) : null));
    const atTick = shownCue !== null ? shown!.tick : (run?.lastTick ?? 0);
    const span = spanId === null ? null : this.span(spanId);

    let cycle: CycleView | null = null;
    let prompt: PromptView | null = null;
    if (position !== null && span !== null) {
      const offset = atTick - position.startTick;
      const beats = beatsOf(span.example);
      cycle = {
        sectionId: position.sectionId,
        number: position.cycle,
        offset,
        length: span.length,
        beats,
        repeating: span.repeating,
        decided: position.decided,
      };
      const next = upcoming(beats, offset);
      // Before its tell, a drill says only what every world would: the fight shows which one is playing.
      const told =
        next === null ||
        next.now ||
        this.variationShown() ||
        variationsOf(this.lesson).every((world) =>
          samePrompt(upcoming(spanBeats(world, position.sectionId), offset), next),
        );
      prompt = told ? next : null;
      // On a tell the learner's own fight was read on (Guided's hold, a drill's tell), what it asks
      // there: nothing the binding declined, and its own input where the example's is not the answer.
      const said = this.guide?.told ?? (run?.kind === 'solo' && live ? run.told : null);
      if (said?.tick === atTick) {
        // Asked on this tell (a decision that waited comes on a tell the example marks nothing on).
        if (said.prompt !== null) prompt = { text: said.prompt, offset: offset + 1, now: true };
        else if (prompt?.now) prompt = null;
      }
    } else if (span !== null || phase === 'ready') {
      // Waiting for a start: the first beat is coming, none is on this sample. A drill names it only
      // when every world would, so the prompt never tells which world was picked.
      const waitingId = spanId ?? this.firstSpanId();
      const first = firstBeat(tech, waitingId);
      const told =
        this.variationShown() ||
        variationsOf(this.lesson).every((world) => sameBeat(firstBeat(world, waitingId), first));
      prompt = first === undefined || !told ? null : { text: first.prompt, offset: first.offset, now: false };
    }

    const transportView: TransportView | null =
      transport === null
        ? null
        : {
            position: transport.position,
            // Watch has every frame before it shows the first, Review its miss's.
            captured: frames.length,
            length: frames.length,
            playing: transport.playing,
            ended: transport.ended,
          };

    const attemptEnd =
      this.lesson.pauseAfterAttempt && run?.judge.done && (run.kind === 'solo' || this.guidedPlayedThrough)
        ? run.judge.result()
        : null;
    const view: TrainingSessionView = {
      ...(attemptEnd &&
        run && {
          attemptEnd: {
            passed: attemptEnd.verdict.passed,
            reason: attemptEnd.verdict.passed ? null : attemptEnd.verdict.reason,
            tip: attemptEnd.verdict.passed
              ? null
              : this.tipFor(attemptEnd.verdict.evidence, attemptEnd.verdict.untipped),
            fight: run.fight,
            continued: run.continued,
            measures: attemptEnd.cycles.flatMap(({ report }) => report?.measures ?? []),
          },
        }),
      techId: tech.id,
      title: tech.title,
      mode: mode,
      phase: phase,
      actions: {
        start: !this.exited && phase === 'ready',
        restart: !this.exited && (mode === 'solo' || mode === 'guided'),
        solo: !this.exited,
        guided: !this.exited,
        watch: !this.exited && !this.exampleBroken,
        review: !this.exited && this.reviewable !== null,
        exit: !this.exited,
      },
      prompt,
      lastVerdict: this.lastVerdict,
      // Review's view says nothing of the attempt it holds: that comes back with it.
      ending: hold === null ? this.ending : null,
      preview: this.preview,
      ...this.markViews(),
      slip: mode === 'solo' && this.run?.kind === 'solo' && phase === 'live' ? this.slip : null,
      note: hold === null ? this.notes.line : null,
      missed: run?.kind === 'solo' && (live || phase === 'verdict') ? this.misses.line : null,
      verdictWaitMs: mode === 'solo' && phase === 'verdict' ? this.verdictWaitMs : null,
      awaitsRestart: hold === null && this.awaitsRestart(),
      drillRepeats: !this.restsAtEnd,
      reports: this.reports,
      stats: {
        unit: judgedUnit(tech),
        attempts: this.progress?.attempts ?? 0,
        cleanPasses: this.progress?.successes ?? 0,
      },
      recent: [...this.recent],
      receipts: this.receipts,
      reviewableReceipt: this.reviewableReceipt(),
      cycle,
      lap: lapView(tech, phase, shown === undefined ? (live ? run!.place : null) : shown.place),
      check: checkView(tech, phase, shown === undefined ? (live ? run!.check : null) : shown.check),
      waitingFor: judging && position === null && span !== null ? span.startName : null,
      // A displayed frame shows its own; only the live fight reads the judge.
      entry: shown !== undefined ? shown.entry : tech.entry ? (run?.judge.entry ?? 'finding') : null,
      review: this.reviewable?.anchor ?? null,
      transport: transportView,
      help: this.help,
      error: this.error,
      tick: shown?.tick ?? run?.lastTick ?? null,
      count: this.shownCount(shown),
      guided:
        mode === 'guided'
          ? {
              ...guidedView(this.guide, this.lesson, phase === 'holding'),
              flow: live && phase === 'live' ? flowView(this.guide, prompt, span?.example ?? []) : null,
              playedThrough: this.guidedPlayedThrough,
              handedOver: this.handedOver(),
            }
          : null,
      outOfSync: (() => {
        const reason = this.shownDivergence();
        if (reason === null) return null;
        return this.shownReference() ? { reason, reference: true as const } : { reason };
      })(),
      referenceNote: null,
      assisted: mode === 'solo' && !this.recording && this.shownAssisted(run),
      tickMs: OSRS_TICK_MS,
      authoring: this.authoringView(),
      variation: this.variationShown() ? this.variationView() : null,
      sectionNames: this.sectionNames,
      watch: mode === 'watch' ? this.watchView(shown?.tick ?? null) : null,
      // Before the fight shows which world it deals, a drill says only what the lesson says of all.
      practiceTeaching: mode === 'solo' || mode === 'guided' ? (this.lesson.teaching ?? null) : null,
      markers: reviewed === null ? this.shownMarkers : markersOf(reviewed.world),
      practiceRuleDue: this.practiceRuleDue,
      latestJudged: this.latestJudged,
      next: this.next,
      runningAttempt: hold === null ? this.runningAttempt() : null,
      reviewReturn: hold === null ? null : { attempt: this.returnAttempt(), mode: this.mode },
    };
    const reference =
      live && (run.kind === 'solo' || run.kind === 'guided') && this.help.ghost && this.liveReference()
        ? this.matched!.reason
        : null;
    return { ...view, referenceNote: hold === null ? this.explained(view, reference) : null };
  }

  /**
   * Why the ghost is a reference, on the rail of `view` (built without it), while `reference` is the
   * live reference's reason (null: none now, or the ghost is off). It takes the line only where
   * nothing before it does (`railNote`), and is read only there: on while the reference lasts, and
   * after it for the rest of its reading time (`readingTicks`, counted in ticks shown) unless
   * something takes the line first. Never shown while its reference lasted, it is not said at all;
   * shown, then displaced after its reference ended, it is not said again. Advanced once per tick
   * shown; asked again on the same tick (another publish), it answers the same.
   */
  private explained(view: TrainingSessionView, reference: string | null): string | null {
    let explanation = this.explanation;
    if (reference !== null && explanation?.reason !== reference) {
      explanation = this.explanation = { reason: reference, shown: 0, lastTick: null };
    }
    if (explanation === null) return null;
    // A hold replaces the rail, and nothing else has it: only a live fight's line can be free.
    const free = view.phase === 'live' && railNote(view) === null;
    const reading = readingTicks(`${REFERENCE_LEAD} ${explanation.reason}`);
    const counted = explanation.lastTick !== null && explanation.lastTick === view.tick;
    const lingers = this.help.ghost && free && explanation.shown > 0 && (counted || explanation.shown <= reading);
    if (reference === null && !lingers) {
      this.explanation = null;
      return null;
    }
    if (!free) return null;
    if (view.tick !== null && !counted) {
      explanation.shown += 1;
      explanation.lastTick = view.tick;
    }
    return explanation.reason;
  }

  /** Watch beside its transport (`WatchView`), with the frame of tick `shownTick` shown (null: none yet). */
  private watchView(shownTick: number | null): WatchView {
    const transport = this.transport;
    const state: WatchView['state'] =
      transport === null || (this.atOpening && !transport.playing)
        ? 'opening'
        : transport.playing
          ? 'playing'
          : transport.ended
            ? 'ended'
            : 'paused';
    const { study } = this.tech;
    return {
      state,
      variation: this.watchWorld,
      teaching: resolvedTeaching(this.lesson, this.watchWorld),
      study:
        study === undefined
          ? null
          : studyView(study, this.watchFrames, transport === null ? null : this.studyStartTick, shownTick),
    };
  }

  /** Watch says which world it shows, Review which was played, a recording which it records; a drill never says. */
  private variationShown(): boolean {
    return this.reviewHold !== null || this.mode === 'watch' || this.recording;
  }

  private variationView(): VariationView | null {
    const world = this.reviewHold !== null && this.reviewable !== null ? this.reviewable.world : this.tech;
    const name = variationName(world);
    const count = this.lesson.variations?.length ?? 0;
    return name === null ? null : { name, index: world.variation ?? 0, count };
  }

  /**
   * The unit running now (`TrainingSessionView.runningAttempt`): a live Drill's next judged unit, as
   * its receipt will number it, or the Guided run under way; null otherwise.
   */
  private runningAttempt(): number | null {
    const run = this.run;
    if (run === null) return null;
    if (run.kind === 'solo' && this.mode === 'solo' && this.phase === 'live') return this.units + 1;
    if (run.kind === 'guided' && this.guide?.done === false) return this.guidedRuns;
    return null;
  }

  /**
   * The attempt Review's Back returns to (`TrainingSessionView.reviewReturn`): the one running; at a
   * Drill's verdict the one just settled; in Guided the run held, or the next once none is; anywhere
   * else (a Drill being set up or ready, Watch, an error) the Drill attempt that would come next.
   */
  private returnAttempt(): number {
    const running = this.runningAttempt();
    if (running !== null) return running;
    if (this.mode === 'guided') return this.run?.kind === 'guided' ? this.guidedRuns : this.guidedRuns + 1;
    if (this.mode === 'solo' && this.phase === 'verdict') return this.units;
    return this.units + 1;
  }

  private authoringView(): AuthoringView | null {
    if (!import.meta.env.DEV || this.authoring === undefined) return null;
    const { recorder, authored } = this;
    // The worlds an author can record, by name, in the order `record` takes them.
    const variations = (this.lesson.variations ?? []).map((variation) => variation.name);
    if (recorder !== null) return { state: 'recording', inputs: recorder.count, take: null, variations };
    return { state: authored.state, inputs: authored.inputs, take: authored.take, variations };
  }

  /** The current unit as it will be stored: marked, or still open with the ghost on; before a run, the ghost. */
  private shownAssisted(run: Run | null): boolean {
    if (run?.kind !== 'solo') return this.assisting();
    return this.currentUnitAssisted(run) || (this.assisting() && this.unitOpen(run));
  }

  private currentUnitAssisted(run: Run): boolean {
    if (!this.openEnded) return run.assisted;
    const position = run.judge.position;
    return position !== null && run.assistedCycles.has(spanKey(position.sectionId, position.cycle));
  }

  /** The demonstration's cue after the sample just observed. */
  private cueOf(run: Run): Cue {
    if (run.judge.done) return { position: null, spanId: null };
    const position = run.judge.position;
    return { position, spanId: position?.sectionId ?? this.waitingSpanId(run) };
  }

  /** The span a judge with no open cycle waits in. */
  private waitingSpanId(run: Run): string {
    if (run.judge.entry === 'finding') return 'entry';
    return run.update?.sectionId ?? this.firstSpanId();
  }

  private firstSpanId(): string {
    return this.tech.entry ? 'entry' : this.tech.sections[0].id;
  }

  private span(id: string): Span {
    const { entry, sections } = this.tech;
    if (id === 'entry' && entry !== undefined) {
      return {
        example: entry.example,
        length: entry.corroborate.window[1],
        repeating: true,
        startName: entry.acquire.name,
      };
    }
    const section = sections.find((candidate) => candidate.id === id) ?? sections[0];
    return {
      example: section.example,
      length: section.goal.within,
      repeating: section.until !== undefined || (section.count ?? 1) > 1,
      startName: section.start.name,
    };
  }
}

/** Optional steps of a preparation: the example's pre-roll (on unless `example: false`), and a quiet rehearsal first. */
interface PreparationSteps {
  readonly example?: boolean;
  /** The world to prepare, by index; absent, the mode's own choice (see `worldFor`). */
  readonly world?: number;
  /** The situation is prepared for recording a take. */
  readonly recording?: true;
  /** Runs on the held engine before the situation is applied, as the example's pre-roll does. */
  readonly rehearse?: () => void;
}

/** A beat Guided asks for while the fight runs on: every decision of it says so (`OffsetInput.flow`). */
function flows(beat: Beat): boolean {
  return beat.required.every((input) => input.authored.flow === true);
}

/** What Guided asks for, or will next, while the fight runs on; null where it will hold instead, or asks nothing. */
function flowView(guide: Guide | null, prompt: PromptView | null, example: readonly OffsetInput[]): GuidedView['flow'] {
  if (guide === null || prompt === null || guide.done) return null;
  const now = guide.hold !== null;
  if (now ? !flows(guide.hold!.beat) : prompt.now || !nextFlows(example, prompt.offset)) return null;
  return { text: prompt.text, now, wrong: now ? guide.wrong : null };
}
const nextFlows = (example: readonly OffsetInput[], offset: number) =>
  example.every((input) => input.beforeOffset !== offset || input.decision === undefined || input.flow === true);

function guidedView(guide: Guide | null, lesson: Tech, holding: boolean): GuidedView {
  if (guide === null) return { state: 'between', hold: null, skipped: null };
  const answer = holding ? guide.hold : null;
  const state = answer !== null ? 'holding' : guide.done ? 'done' : 'between';
  const { skipped } = guide;
  if (answer === null) return { state, hold: null, skipped };
  const { beat } = answer;
  // The input still to answer, as the learner's fight has it (an `instead` input included).
  const next = beat.required[answer.next] ?? beat.required[0];
  return {
    state,
    skipped,
    hold: {
      sectionId: beat.sectionId,
      cycle: beat.cycle,
      offset: beat.offset,
      tick: beat.tick,
      prompt: beatPrompt(beat),
      steps: beat.required.map((input, index) => ({ text: promptOf(input), done: index < answer.next })),
      wrong: guide.wrong,
      // By the example's own prompt for the decision, whatever the hold words it as; none where the
      // aim says the tip is not true of where the learner stands.
      tip: holdTip(lesson, next),
      target: guidedTarget(next.input, next.style),
    },
  };
}

/** The tip shown with the hold on `input`: its decision's; for an aimed ground click, where the tell found it true. */
function holdTip(lesson: Tech, input: BeatInput | undefined): string | null {
  if (input === undefined) return null;
  if (input.aim !== undefined) return input.aim.tip;
  return tipForDecision(lesson, input.authored.decision)?.text ?? null;
}

function skippedView(tick: number, skipped: readonly SkippedInput[]): SkippedBeatView | null {
  const [first] = skipped;
  if (first === undefined) return null;
  return {
    tick,
    prompt: skipped.map(({ input }) => promptOf(input)).join(' '),
    kind: first.applicability.kind,
    reason: first.applicability.reason,
  };
}

function spanKey(sectionId: string, cycle: number): string {
  return `${sectionId}:${cycle}`;
}

/** The beat on this sample's tell, or the next one after it. */
function upcoming(beats: readonly BeatView[], offset: number): PromptView | null {
  const next = beats.find((beat) => beat.offset >= offset + 1);
  return next === undefined ? null : { text: next.prompt, offset: next.offset, now: next.offset === offset + 1 };
}

/** The receipt id whose miss Review would play now: kept frames and a settled receipt, else null. */
function reviewableReceiptOf(
  reviewable: { readonly frames: readonly unknown[]; readonly receiptId: number | null } | null,
): number | null {
  return reviewable !== null && reviewable.frames.length > 0 ? reviewable.receiptId : null;
}

/** Keeps a cycle's slip for its receipt: each distinct one (name and reason) once, at most {@link RECEIPT_SLIPS}. */
function keepSlip(run: Run, slip: SlipView): void {
  const key = spanKey(slip.sectionId, slip.cycle);
  const kept = run.slips.get(key) ?? [];
  if (kept.length >= RECEIPT_SLIPS || kept.some((other) => other.name === slip.name && other.reason === slip.reason))
    return;
  kept.push({ ...slip });
  run.slips.set(key, kept);
}

function failureView(failure: Extract<Verdict, { passed: false }>): VerdictView {
  return {
    passed: false,
    tick: failure.tick,
    sectionId: failure.sectionId,
    cycle: failure.cycle,
    evidence: failure.evidence,
    reason: failure.reason,
  };
}

/**
 * A uniform pick of one of `count` worlds from the platform's crypto source: unpredictable, and no engine randomness.
 * Draws are masked to the smallest power of two that covers `count` and redrawn when out of range, because a modulo
 * of the raw value would favor the low indices.
 */
export function randomVariation(count: number): number {
  if (!Number.isInteger(count) || count < 1)
    throw new RangeError(`randomVariation needs a positive count, got ${count}`);
  if (count === 1) return 0;
  const mask = 2 ** Math.ceil(Math.log2(count)) - 1;
  const draw = new Uint32Array(1);
  for (;;) {
    const value = crypto.getRandomValues(draw)[0] & mask;
    if (value < count) return value;
  }
}

/** The first decision beat a world's span asks for, if any. */
function spanBeats(world: Tech, spanId: string): readonly BeatView[] {
  const example = spanId === 'entry' ? world.entry?.example : world.sections.find((s) => s.id === spanId)?.example;
  return beatsOf(example ?? []);
}

function firstBeat(world: Tech, spanId: string): BeatView | undefined {
  return spanBeats(world, spanId)[0];
}

function samePrompt(a: PromptView | null, b: PromptView | null): boolean {
  return a?.text === b?.text && a?.offset === b?.offset && a?.now === b?.now;
}

function sameBeat(a: BeatView | undefined, b: BeatView | undefined): boolean {
  return a?.prompt === b?.prompt && a?.offset === b?.offset;
}
