import type { ActorId } from '../core/actors/types';
import type { DamageType } from '../core/combat/attackTypes';
import type { EncounterCommand } from '../core/encounters/commands';
import type { GameEvent } from '../core/events/types';
import type { NPC_CLICK_ACTION_TYPES, PlayableAction, PlayerInput } from '../core/playerInput';
import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import type { CombatSupplies } from '../types/encounterLoadout';
import type { Inventory } from '../types/inventory';
import type { PlayerStats } from '../types/playerState';
import type { MechanicsConfig, PrayerType, SimulationState } from '../types/simulation';
import type { TilePackPreset } from '../types/tileMarkers';
import type { ActorFrame } from './performance';

/**
 * The training model. Vocabulary and time convention: `docs/architecture/training.md`.
 *
 * Time: a committed sample `T` is the state and events after advancing tick `T`; an input
 * `beforeTick: T + 1` is applied before advancing `T + 1`; a signal seen in sample `T` cannot
 * change tick `T`.
 */

export type Tile = readonly [number, number];

/**
 * One committed tick: the state and the ordered events after advancing `tick`. A sample handed to a
 * signal, goal or performer is a view of the current tick that the next advance changes (its
 * histories are the engine's own); keep one only through `retainSample`.
 */
export interface Sample {
  readonly tick: number;
  readonly state: SimulationState;
  readonly events: readonly GameEvent[];
  /**
   * A ground click made on this sample is already known not to move the player on the next tick
   * (actions locked, movement bound, or stunned; `SimulationEngine.isWalkHeldNextTick`).
   */
  readonly walkHeld: boolean;
  /**
   * The ground click still in force: the tile the next tick walks the player toward if no input is
   * made before it. The engine does not keep it; whoever advances the engine does (the driver, or
   * the live loop's click target), and gives it here. Null when there is none: nothing was clicked,
   * a click on an NPC replaced it, or the engine dropped it. Doing nothing is carrying on toward it,
   * which is not the same as a click on the tile the player stands on.
   */
  readonly walkTarget: Tile | null;
  /**
   * The scenery object the player clicked and is walking to use, by its key, until they use it or
   * another click replaces it (`SimulationEngine.getPendingLocInteraction`); null when there is none.
   */
  readonly pendingLocInteraction: string | null;
  /**
   * The keys of the scenery objects a click would use on the next tick: those the encounter declares
   * and accepts the click on now. An object click not among them changes nothing.
   */
  readonly usableLocInteractions: readonly string[];
  /**
   * The ground-item pile the player clicked Take on and is walking to pick up, by its id
   * (`GroundItem.id`), until they pick it up, the pile goes, or another click replaces it
   * (`SimulationEngine.getPendingItemPickup`); null when there is none.
   */
  readonly pendingItemPickup: string | null;
  /**
   * The player is attacking `state.attackTarget`: it is set and the attack on it is still on
   * (`SimulationEngine.isAttackInteractionActive`). An equip on the tick of the attack click keeps the
   * target but calls the attack off, so a target alone does not mean the player is attacking.
   */
  readonly attacking: boolean;
}

/**
 * A take is made of the player's own inputs (`core/playerInput.ts`), under training's names: the
 * controls it may use, the ones that click an NPC, and one input. `tech()` refuses anything else.
 */
export {
  NPC_CLICK_ACTION_TYPES as WORLD_CLICK_ACTION_TYPES,
  PLAYABLE_ACTION_TYPES as TAKE_ACTION_TYPES,
} from '../core/playerInput';
export type TakeAction = PlayableAction;
export type TakeInput = PlayerInput;

/** A world click on an NPC: the actions a {@link SpawnedInput} can make, by type. */
type WorldClickAction = Extract<TakeAction, { type: (typeof NPC_CLICK_ACTION_TYPES)[number] }>;

/** A world click without its target, which a {@link SpawnedTarget} names instead. */
export type SpawnedAction = WorldClickAction extends infer Action
  ? Action extends WorldClickAction
    ? Omit<Action, 'targetId'>
    : never
  : never;

/**
 * An NPC named by what its cycle produced rather than by a literal id: the `index`th (0-based) NPC of
 * the Tech's spawn kind `spawned` (`Tech.spawns`) since the cycle's start sample, that sample included.
 * NPCs a fight mints fresh ids for each time (a pair of flares per loop) are clicked through one.
 */
export interface SpawnedTarget {
  readonly spawned: string;
  readonly index: number;
}

/** A click on an NPC the cycle produced; resolved to that NPC's id as it is played, in whichever world. */
export interface SpawnedInput {
  readonly kind: 'spawned';
  readonly target: SpawnedTarget;
  readonly action: SpawnedAction;
  readonly ctrl?: true;
}

/** A take input as authored: one the engine takes as it is, or a click on an NPC the cycle produced. */
export type AuthoredInput = TakeInput | SpawnedInput;

/**
 * A kind of NPC an encounter produces, declared by the binding in its own terms. Generic code knows
 * only this: which NPCs of the kind a sample spawned.
 */
export interface SpawnKind {
  /** Singular, in the player's terms, for messages: "void flare". */
  readonly name: string;
  /** The ids of the NPCs of this kind that `sample` spawned, in spawn order; empty for none. */
  readonly spawnedIn: (sample: Sample) => readonly ActorId[];
}

/** Applied, in authored order, before advancing absolute tick `beforeTick`. */
export interface TickInput {
  readonly beforeTick: number;
  readonly input: TakeInput;
}

/** Applied, in authored order, before advancing the `beforeOffset`th tick after the section start was observed. */
export interface OffsetInput {
  readonly beforeOffset: number;
  readonly input: AuthoredInput;
  /** Marks a decision beat: the prompt for the choice this input makes. Unmarked inputs support it. */
  readonly decision?: string;
  /**
   * On a decision only: what the example's figure says for it, where that is not its prompt. A line
   * of its own (one sentence for two decisions that come too close together for two to be read), or
   * null: it says nothing, and the decision just before it speaks for both. The hold, the pointer and
   * the prompt keep `decision`. Absent, the prompt is said (`spokenLines`).
   */
  readonly say?: string | null;
  /**
   * On a decision only: Guided asks for it while the fight runs on, with the same prompt, marker and
   * answer as a hold, and holds only when the tick it must land on is about to run without it. For the
   * steps between a long lesson's special ones. Absent, Guided holds on its tell.
   */
  readonly flow?: true;
}

/** Everything a take relies on, applied at tick zero from the encounter's defaults. */
export interface Baseline {
  /** The binding's narrowed options, merged over the encounter defaults. Never the player's toggles. */
  readonly mechanics: Readonly<Partial<MechanicsConfig>>;
  readonly seeds: Readonly<Record<string, unknown>>;
  readonly combatSeed: number;
  readonly start: Tile;
  readonly stats: PlayerStats;
  readonly inventory: Inventory;
  readonly equipment: PlayerEquipment;
  readonly supplies: CombatSupplies;
  readonly attackStylePerCategory: Readonly<Record<string, number>>;
  readonly prepot: boolean;
  /** Queued on the tick-zero boundary, so they run at the start of tick 1, as live. */
  readonly openingCommands: readonly EncounterCommand[];
  /**
   * The boss's HP at tick zero, set through the engine's own boss-HP control (`setBossHp`, clamped to
   * its max HP) after the loadout and before the opening commands; absent, the encounter's own.
   */
  readonly bossHp?: number;
  /**
   * The take relies on the game's item stats (equipment bonuses): a kill, a flare that must die to one
   * cast. The app always plays with them; a certification engine without them fights another fight,
   * so the contract tests certify such a take only on the game's item stats. Declare it only when that
   * is so: an undeclared take must pass with and without them.
   */
  readonly reliesOnItemStats?: true;
}

/** What a chooser says about one topic of a fight, from the encounter binding. */
export interface TrainingTopic {
  /** What the method or mechanic gets the player, in one line: the first thing they read. */
  readonly payoff: string;
  /** When to use it, or a caveat, in one paragraph. Never the payoff again. */
  readonly intro?: string;
  /**
   * Set when its `method` lessons are independent ways to do it, not successive steps: the id of every
   * one of them, in the order to offer them.
   */
  readonly alternatives?: readonly string[];
  /**
   * Presentation only: the heading its methods are listed under, shared with the topics beside it that
   * have the same one ("Phase 3"). Absent, the topic itself.
   */
  readonly listHeading?: string;
}
/**
 * An encounter's shared reading copy for its course, from its binding. Not a simulation input. The
 * catalog validates what it names against the Techs of the exact encounter kind (`validateCatalog`).
 */
export interface TrainingMenu {
  readonly subtitle?: string;
  /** The course's learning outcome, shown in the directory. */
  readonly summary: string;
  /** Orients the learner to the whole fight. Shown above the lessons, not in the list of fights. */
  readonly intro?: string;
  /**
   * The topics its Techs use, listed in the fight's teaching order (the order its path
   * introduces the mechanics): a chooser lists topics in this order (`topicOrder`).
   */
  readonly topics: Readonly<Record<string, TrainingTopic>>;
  /** Other words a learner searches the course by. */
  readonly aliases?: readonly string[];
  /** The lesson a beginner starts with, and the search terms that mean "where do I start". */
  readonly startHere?: { readonly techId: string; readonly terms: readonly string[] };
  /** What each method is played with, keyed by the topic its `method` Techs of this exact kind share. */
  readonly methods?: Readonly<Record<string, MethodDetails>>;
  /** The one setup distinction a learner may filter the course's lessons by (`Variation.setup`). */
  readonly filter?: SetupFilter;
}

/** One playable method: what it attacks with what. Why a learner would choose it is its topic's (`TrainingTopic`). */
export interface MethodDetails {
  /** What the learner attacks ("the mage hand"). */
  readonly target: string;
  readonly weapon?: string;
  /** What the weapon alone doesn't tell apart: the setup the method is for ("West wall"). */
  readonly where?: string;
  readonly weaponItemId?: number;
  /** The weapon's attack speed in ticks. */
  readonly speedTicks?: number;
  readonly aliases?: readonly string[];
  readonly pattern?: AttackPattern;
  /**
   * The id of the method's Tech that demonstrates the whole repeating pattern. It reorders nothing:
   * `buildsOn` alone orders the steps, and a new learner starts on the first.
   */
  readonly fullCycleTechId?: string;
}

/** A method's count per repeating cycle ("3:0"). What it means for the learner is its topic's payoff. */
export interface AttackPattern {
  /** The player's attacks per cycle. */
  readonly player: number;
  /** The opponent's attacks per cycle. */
  readonly opponent: number;
}

/**
 * The one optional setup a course's lessons may be filtered by (which wall a boss is on): its key,
 * its label and its choices. A lesson world states its choice as `Variation.setup`; a lesson whose
 * worlds state none has no such dimension and is never restricted by it.
 */
export interface SetupFilter {
  readonly key: string;
  readonly label: string;
  readonly choices: readonly SetupChoice[];
  /** The learner's name for practicing every choice mixed ({@link EVERY_SETUP}): "Both walls". */
  readonly everyLabel: string;
}

export interface SetupChoice {
  readonly id: string;
  readonly label: string;
  readonly aliases?: readonly string[];
}

/**
 * The applied choice that mixes every setup (`ActiveSetupFilter.choice`): Guided and Drill deal any of
 * them. Not the same as no filter, under which they keep to the setup the example shows. Reserved: no
 * `SetupChoice` may have it as its id.
 */
export const EVERY_SETUP = '*';

/**
 * A setup filter the learner has applied to a course: one choice of the `TrainingMenu.filter` of the
 * exact encounter kind `encounter`, or {@link EVERY_SETUP}. A launch snapshots it; a lesson resolves
 * it with `eligibleVariations`.
 */
export interface ActiveSetupFilter {
  readonly encounter: string;
  readonly key: string;
  readonly choice: string;
}

/**
 * What a lesson teaches, said around its example. Only `focus` is required: the one thing to notice
 * and what to do about it. The others are given only when they change what the learner understands.
 */
export interface LessonTeaching {
  readonly focus: string;
  /** The state the example starts in, said before `focus`. */
  readonly opening?: string;
  /** What the example showed, said once it has ended. */
  readonly ending?: string;
}

/**
 * The marks of one whole repeating cycle, for studying it in Watch. Offsets are ticks after the
 * authored cycle's start sample; a mark outside the exercise's playable span is context, not a seek
 * target.
 */
export interface CycleStudy {
  readonly lengthTicks: number;
  readonly marks: readonly StudyMark[];
  readonly clipStartOffset?: number;
  /** Indexes into `marks` of the ones this exercise is about. */
  readonly emphasis?: readonly number[];
}

export interface StudyMark {
  readonly offset: number;
  /** Whose action: absent for the learner's (drawn above the transport line), `opponent` below it. */
  readonly by?: 'opponent';
  /** The few characters drawn on the transport ("1", "Repeat"). An empty tag draws an unlabeled mark. */
  readonly tag: string;
  /** Short: the action ("Second swing: run now"). */
  readonly label: string;
  /** What to notice at it. Where the opponent acts on the same tick, this covers that too: one mark per moment. */
  readonly observation: string;
  /**
   * The next cycle's first action, `CycleStudy.lengthTicks` after this cycle's own: the pattern
   * starting over, not one more action to count. A presenter draws it apart from the cycle's marks.
   */
  readonly repeat?: true;
}

/**
 * A lap the method's players write down as a sign of named parts ("LR - 2 - PULL"): the parts the lesson
 * plays and where the learner is in them. Shown in Watch, Guided, Drill and Review, never judged.
 */
export interface LapSign {
  /** The whole sign, as players write it. */
  readonly text: string;
  /** The parts this lesson plays, in the sign's order, which need not be the order they are played in. */
  readonly parts: readonly LapPart[];
  /** Index into `parts` of the one the lesson starts at. */
  readonly start: number;
  /**
   * Starts following one run of the fight: given the seek's last sample, then every sample after it in
   * order, each answer is where the learner is on it. Read from what the fight shows them do, never from
   * the example.
   */
  readonly follow: () => (sample: Sample) => LapPlace;
}

export interface LapPart {
  /** Its word on the sign. */
  readonly label: string;
  /** What it is, in one line, for reading the sign before playing. */
  readonly meaning: string;
  /** The same, shorter, for while it is being played. */
  readonly live: string;
  /** The player's attacks in it. */
  readonly casts: number;
}

/**
 * Where the learner is in a lap:
 * - `setup`: before the lesson's first attack of its first part;
 * - `active`: in `part`, `done` of its attacks made; `next` is the part after it, null when the lesson ends;
 * - `repeat`: the lap is over and `part` is the first part of the next one;
 * - `off-track`: they cannot be placed in the lap, and why.
 */
export type LapPlace =
  | {
      readonly state: 'setup' | 'active' | 'repeat';
      /** Index into `LapSign.parts`. */
      readonly part: number;
      readonly done: number;
      readonly next: number | null;
    }
  | { readonly state: 'off-track'; readonly reason: string };

/** How the learner's lap stands to the opponent by what he has done in it, in the lesson's own words. */
export interface LapCheck {
  /** Nothing to say yet, a good lap, or one to put right. */
  readonly state: 'open' | 'good' | 'fix';
  /** What happened, in a few words with no full stop ("He hit you once"). */
  readonly happened: string;
  /** What to do about it; null while there is nothing to do. */
  readonly answer: string | null;
}

/** For a method that is put right by what the opponent does: shown in Watch, Guided, Drill and Review, never judged. */
export interface LapReading {
  /** Before anything has happened: what is shown until a run has its first sample. */
  readonly before: LapCheck;
  /**
   * Starts following one run of the fight, as {@link LapSign.follow} does. Each answer is read from what has
   * happened in the learner's own fight: never from the example, nor from what the encounter will do next.
   */
  readonly follow: () => (sample: Sample) => LapCheck;
}

export interface Situation {
  /** The engine's encounter kind. */
  readonly encounter: string;
  /** Shared reading copy from the encounter binding. Not a simulation input. */
  readonly trainingMenu?: TrainingMenu;
  /** The encounter constructor config (a contract's invocations); the engine must have been built with it. */
  readonly options?: Readonly<Record<string, unknown>>;
  readonly baseline: Baseline;
  /** Inputs played quietly during the seek; every `beforeTick` is at most `throughTick`. */
  readonly prefix: readonly TickInput[];
  /** The last tick the seek commits. Teaching observes from sample `throughTick + 1`. */
  readonly throughTick: number;
}

/**
 * An encounter fact the binding declares, matched against one committed sample. It should match one
 * sample per occurrence (an event, not a standing condition): each match is a new occurrence.
 */
export interface Signal {
  /**
   * What it is, as a noun phrase the learner reads inside the framework's own sentences: a section's
   * start after "Waiting for" on the rail and before "did not come by tick N." when it never came
   * ("the void flares", "a Shadow Crash aimed at you"). Never a clause ("the void flares appear").
   */
  readonly name: string;
  readonly matches: (sample: Sample) => boolean;
}

/** A signal a section's cycles start on, with how many ticks a section waits for it before timing out. */
export interface Opportunity extends Signal {
  readonly within: number;
  /**
   * Asked of the attempt's first sample alone: for a lesson that opens the moment the learner takes over, whose
   * worlds hand over on ticks of their own that no one sample tells apart.
   */
  readonly atTakeover?: true;
}

export interface CycleContext {
  /** The sample in which the cycle's start signal was observed. */
  readonly start: Sample;
  /** Ticks since the start sample: the sample being judged is `start.tick + offset`. */
  readonly offset: number;
}

/**
 * Why a required check went against the learner. `untipped`: this reason's cause is not the one the
 * check's tip answers (`Tip.checks`), so the miss is shown without the tip, and timed without it.
 */
export interface MissReason {
  readonly reason: string;
  readonly untipped?: true;
}

export type OutcomeObservation = { readonly passed: true } | ({ readonly passed: false } & MissReason);

/**
 * Declares a check advice rather than a requirement. It is observed exactly as a required check, but
 * it never counts against the attempt: it never fails a cycle, holds or explains in Guided, or opens
 * Review. When it goes against the learner they are told `advice` once, and the cycle's report counts
 * it apart from the misses. Absent, the check is required. Generic code never decides which checks
 * are reminders: the content author declares it on the check.
 */
export interface Reminder {
  /** One line of advice, said as it happens ("Keep attacking the boss between steps."). */
  readonly advice: string;
}

/** Something the engine resolved that decides the goal: a hit's `prayedCorrectly`, an encounter resolution fact. */
export interface Outcome {
  readonly name: string;
  readonly observe: (sample: Sample, cycle: CycleContext) => OutcomeObservation | null;
  /** Advice, not a requirement: see {@link Reminder}. An unmet one is never what the goal waits for. */
  readonly reminder?: Reminder;
  /**
   * The id of the Tech of the same encounter that practices this check's mechanic on its own, for a
   * lesson that checks it among others (the catalog validates it). After a miss on this check the
   * result offers that lesson (`ResultReceipt.practice`): an offer only, never required, counted or
   * gating anything, and not made inside that lesson itself. Ignored on a reminder.
   */
  readonly practicedIn?: string;
  /**
   * The arrangement (`Variation.arrangement`) of that lesson which practices it: the offer opens on its
   * example, on the setup the miss was made on. Absent, on the lesson's usual example.
   */
  readonly practicedOn?: string;
}

/**
 * Something the engine resolved that must not happen in the cycle: a received hit. Returns the reason
 * when it does: a string, or a {@link MissReason} when the reason declines the check's tip.
 */
export interface Hazard {
  readonly name: string;
  readonly observe: (sample: Sample, cycle: CycleContext) => string | MissReason | null;
  /** Advice, not a requirement: see {@link Reminder}. Only required hazards keep a goal open to its window's end. */
  readonly reminder?: Reminder;
  /** See {@link Outcome.practicedIn}. */
  readonly practicedIn?: string;
}

/** A method fact a checkpoint looks for. Events are consumed once; state facts satisfy one checkpoint per sample. */
export type CheckpointFact =
  | { readonly kind: 'tile'; readonly actor: ActorId; readonly tile: Tile }
  | { readonly kind: 'prayer'; readonly prayer: PrayerType }
  /**
   * The actor arrived on `to` straight from `from`: every committed tile since it last stood on `from`
   * lay on a shortest path to `to`. Matched only on the arrival sample, so waiting on `to` from before
   * the window is not the move.
   */
  | { readonly kind: 'moved'; readonly actor: ActorId; readonly from: Tile; readonly to: Tile }
  | {
      readonly kind: 'attack-started';
      readonly source: ActorId;
      readonly target?: ActorId;
      readonly style?: DamageType;
    };

export interface Checkpoint {
  readonly name: string;
  readonly fact: CheckpointFact;
  /** Inclusive, in ticks after the cycle's start sample. */
  readonly window: readonly [number, number];
  /** The reason given when the window closes unmet. */
  readonly miss: string;
  /** Advice, not a requirement: see {@link Reminder}. Still met in order, so a required checkpoint after it waits for it. */
  readonly reminder?: Reminder;
  /** See {@link Outcome.practicedIn}. */
  readonly practicedIn?: string;
}

/**
 * What counts. Checkpoints are met in order. The goal passes once every required expected outcome
 * has passed and every checkpoint is met (or, for a reminder, met or missed), and, when it has
 * required hazards, once its window has ended too. Reminders never fail it. It needs at least one
 * required check.
 */
export interface Goal {
  readonly expect: readonly Outcome[];
  readonly avoid: readonly Hazard[];
  readonly checkpoints: readonly Checkpoint[];
  /** The cycle's length in ticks after its start sample; an unmet goal fails here. */
  readonly within: number;
  readonly timeout: string;
  /** Neutral counts shown in each cycle's report and never judged: no target, threshold or best. */
  readonly measures?: readonly Measure[];
}

/**
 * A named count per cycle, for the report only: `observe` gives what one sample adds (a whole number,
 * 0 for nothing), summed over every sample the cycle observes, after its verdict too.
 */
export interface Measure {
  readonly name: string;
  readonly observe: (sample: Sample, cycle: CycleContext) => number;
}

/** Ends a repeated section; when it does not come within `within` ticks of the section's start, the section ends with `onTimeout`. */
export interface UntilRule {
  readonly signal: Signal;
  readonly within: number;
  readonly onTimeout: { readonly passed: true } | { readonly passed: false; readonly reason: string };
  /**
   * What the learner is told, in one line, when this signal ends the Tech and the attempt passes
   * ("The boss is dead: the phase is over."). Only on the last section; not said when `within` runs out.
   */
  readonly ending?: string;
}

/**
 * The encounter fact that ends practice of the last section ("the boss is defeated"): after it, the
 * open cycle can't be finished and no other can come.
 */
export interface EndsWhen {
  readonly signal: Signal;
  /** What the learner is told, in one line, when it ends the practice ("The boss is dead: the phase is over."). */
  readonly ending?: string;
  /**
   * The fight goes on after the fact, and is the learner's to play ("Graardor is dead. The sergeants
   * are still fighting."): Guided, played through to it, leaves the fight running with their input,
   * judged no further, until they restart, change mode or exit, instead of setting it up again. A
   * Drill still repeats after its verdict, as its auto-repeat says. Absent: set up again either way.
   */
  readonly fightGoesOn?: true;
}

export interface Section {
  readonly id: string;
  /**
   * What the learner calls this part of the drill ("Opening", "Loop"), shown wherever a cycle of it is
   * named: by the name alone when it plays once, else with the cycle's number ("Cycle 5"). Absent,
   * a cycle is called "Cycle" and numbered.
   */
  readonly name?: string;
  /**
   * The encounter opportunity each cycle starts on. Its next occurrence settles the open cycle, even
   * after the last counted one, so no cycle is judged on the next one's evidence.
   */
  readonly start: Opportunity;
  /** Cycles to play; 1 when neither this nor `until` is given. */
  readonly count?: number;
  readonly until?: UntilRule;
  /**
   * Only on a last section with no `until`. In practice, open-ended or one-shot, the sample it matches
   * is judged as usual, then the practice ends: cycles already decided keep their verdicts, the open
   * undecided one closes interrupted (no verdict, not counted; a one-shot attempt is then not counted
   * either) and the session shows `ending` before setting the fight up afresh. Anywhere else (a bounded attempt, or practice
   * still before the last section) it ends the attempt as the fight's end does.
   */
  readonly endsWhen?: EndsWhen;
  /** The example take for one cycle. */
  readonly example: readonly OffsetInput[];
  readonly goal: Goal;
}

/** Finding the rhythm: a candidate cycle starts on `acquire` and is locked once `corroborate` is met. */
export interface Entry {
  /** Bounded by `withinTicks`. */
  readonly acquire: Signal;
  /** Window relative to the candidate's start sample. */
  readonly corroborate: Checkpoint;
  /** The example take for one candidate cycle; a take keys it as `entry`. */
  readonly example: readonly OffsetInput[];
  readonly withinCycles: number;
  /** Ticks after the seek by which the rhythm must be found: the sample at that tick is the last judged. */
  readonly withinTicks: number;
}

/**
 * When the example stops matching the learner's world, for the ghost and the pointer: the example
 * was performed on its own world, and some encounters aim at the learner (a hazard on their own
 * tile), so from then on the example shows a different fight. Absent, the example always matches:
 * an encounter whose patterns do not depend on the learner needs nothing.
 */
export interface Comparability {
  /**
   * Observed on each committed sample of the learner's own fight while the example still matches:
   * a one-line reason, in player terms, once it no longer does; null while it does. `world` says
   * which variation is playing.
   */
  readonly diverged: (sample: Sample, world: WorldContext) => string | null;
  /**
   * Whether a section or cycle start (the start sample of section `sectionId`'s cycle `cycle`, or of
   * an entry candidate) brings the two worlds back in step. Absent: every start does.
   */
  readonly realigns?: (
    start: {
      readonly sectionId: string;
      readonly cycle: number;
      readonly sample: Sample;
    } & WorldContext,
  ) => boolean;
  /**
   * Per-sample matching, for an encounter whose example can be shown again as soon as the learner's
   * fight is back in a state it demonstrates: asked on every committed sample of a Drill or Guided
   * run, hidden or not, and its answer stands for that sample alone (nothing is sticky). Presentation
   * only: the judge, Guided's holds and the markers stay on the learner's own clock. Absent, only
   * `diverged` and `realigns` decide. Both apply when given; a binding that matches only per sample
   * gives `diverged: () => null`.
   */
  readonly matchAt?: (context: ExampleMatchContext) => ExampleMatch;
}

/**
 * What the example shows beside one sample of the learner's fight (`Comparability.matchAt`):
 * - `aligned`: the ordinary alignment, re-anchored at each cycle start;
 * - `at`: the example's moment `offset` ticks after the start of its cycle `cycle` of `sectionId`
 *   (that section's last cycle where the example played fewer), shown from this sample on, never
 *   past the frame before the example's next cycle starts;
 * - `hidden`: nothing of it, with a one-line reason in the player's terms;
 * - `reference`: the learner's fight has left the method's rhythm, but the ghost goes on playing the
 *   clean example on the ordinary cycle alignment (across the example's own cycle starts), labeled as
 *   a reference only: its body is drawn, but not its lines or footprints, and `reason` is shown on the
 *   rail in place of saying it is hidden.
 * `aligned` and `at` are hidden, with a reason of the framework's, where the example has no frame for
 * the moment; a reference is not drawn past the example's last frame.
 */
export type ExampleMatch =
  | { readonly kind: 'aligned' }
  | { readonly kind: 'at'; readonly sectionId: string; readonly cycle: number; readonly offset: number }
  | { readonly kind: 'hidden'; readonly reason: string }
  | { readonly kind: 'reference'; readonly reason: string };

/** What `Comparability.matchAt` is asked with. Read it during the call: the sample is only valid then. */
export interface ExampleMatchContext extends WorldContext {
  /** The learner's committed sample. */
  readonly sample: Sample;
  /**
   * The learner's open cycle (or entry candidate, `sectionId: 'entry'`) on this sample: its 1-based
   * `cycle` and `offset` ticks since its start sample (0 on the start sample itself). Null while no
   * cycle is open.
   */
  readonly position: { readonly sectionId: string; readonly cycle: number; readonly offset: number } | null;
  /**
   * The example's frame that `aligned` would show on this sample: its cycle's same offset, or before
   * the first cycle the seek's same tick. Null where that cycle has no frame left.
   */
  readonly aligned: ActorFrame | null;
}

/**
 * A tip: a rule of thumb for when or how to answer one mechanic, short enough to repeat to a friend
 * ("Four tiles away: click toward it."). Unlike a prompt or a miss's reason it is certified: the
 * contract plays the lesson answering the tip's decisions by `follow` alone, in every world, and the
 * result must be clean. A tip that is not always true fails the build.
 *
 * It is shown, never required: with Guided's hold on a decision it belongs to, and as the advice with
 * a miss of a check it belongs to. Defined once by the binding for a mechanic and listed by each
 * lesson that has the mechanic (`Tech.tips`), so its words exist in one place.
 */
export interface Tip {
  /** One line, at most thirteen words (`TIP_READ_TICKS`): what a player could say to a friend. */
  readonly text: string;
  /** The required checks it is the advice for, by name. */
  readonly checks: readonly string[];
  /** The decisions it belongs to, by the example's prompt for them. */
  readonly decisions: readonly string[];
  /**
   * The rule itself, as something to do: the inputs a player following only this tip makes before
   * the next tick, read from the committed sample alone (never the example or the future). A rule
   * that is a rhythm counts ticks from a moment the fight fixes (a phase's first beat) and reads
   * nothing of what the boss is doing; any other rule reads the fight and no clock. Empty on a
   * sample the rule says nothing about.
   */
  readonly follow: (sample: Sample) => readonly TakeInput[];
}

/** Which world of a Tech is playing, for its shared binding code. */
export interface WorldContext {
  /** The variation playing, by name and index in `variations`; null for a Tech without variations. */
  readonly variation: { readonly name: string; readonly index: number } | null;
}

/**
 * Whether one marked input of a decision beat asks anything of the learner, judged on the committed
 * sample Guided would hold on (the tell). Guided holds only for the inputs that apply, and says briefly
 * why it did not hold for the others. The goal judges the cycle the same either way.
 */
export type BeatApplicability =
  /** The learner has to make it: Guided holds for it. */
  | { readonly kind: 'applies' }
  /** The decision's purpose is already met as the learner stands (the right protection is already up). */
  | { readonly kind: 'satisfied'; readonly reason: string }
  /** The decision does not arise in the learner's fight as it stands (a crossing they are not placed to make). */
  | { readonly kind: 'not-applicable'; readonly reason: string }
  /**
   * The decision arises, but in the learner's fight its answer is another input than the example's
   * (the fight started the other attack on this tell): Guided holds for `input` and asks with
   * `prompt`, and a drill's prompt for the tell is `prompt` too. Watch, the ghost and the pointer keep
   * the example's own. `input` is taken exactly: it is never judged by an aim.
   */
  | { readonly kind: 'instead'; readonly input: TakeInput; readonly prompt: string }
  /**
   * The decision arises, but not yet in the learner's fight: it waits on something of theirs the
   * example had by this tell (a cast that has not left). It is asked again on every following tell
   * of the cycle, with that tick's sample, until it gets another answer; nothing is said meanwhile.
   * Guided then holds for it on the tell it applies on, and a drill's prompt comes then too. Watch,
   * the ghost and the pointer keep the example's own tick. A cycle's end drops it.
   */
  | { readonly kind: 'later' };

/** One marked input of a beat, on the sample Guided would hold on. */
export interface BeatContext extends WorldContext {
  readonly sectionId: string;
  readonly cycle: number;
  /** The input lands before advancing this offset of the cycle. */
  readonly offset: number;
  /** The tell: the learner's committed sample the beat would hold on. */
  readonly sample: Sample;
  /** The input as the example has it. */
  readonly input: OffsetInput;
  /** The same input in the learner's fight: a click on a cycle-produced NPC names the learner's own NPC. */
  readonly resolved: TakeInput;
}

/**
 * A binding's say on Guided's decision beats. Absent, or undefined for an input, Guided holds for every
 * marked input in authored order: whether an input still has a purpose is the lesson's to say, not an
 * equality in the state (a crossing is judged by its timing, not by standing on the marker). Opt-in
 * helpers for bindings live beside Guided (`protectionAlreadyActive` in `guided.ts`). Whether the
 * example still matches the learner's world (`Comparability`) does not decide this: it is about what
 * the ghost and the pointer can show. A binding whose beats stop making sense when its example
 * diverges says so here.
 */
export interface Guidance {
  /** Undefined: the input applies. */
  readonly applies?: (beat: BeatContext) => BeatApplicability | undefined;
  /**
   * What a marked ground click must accomplish against the mechanic this tell shows, so Guided takes
   * any click that does, not only the example's tile. Asked on the tell, after `applies` let the input
   * apply, and only for a beat whose one marked input is a ground click, with no other ground click in
   * the beat (any other beat stays exact). Undefined: the example's click, exactly, as without it.
   * Not applicable (the tell is absent, or the aim cannot be judged here): Guided does not hold for it.
   * Read what the aim needs from the sample now: the sample is only valid during the call.
   *
   * The aim is the learner's from wherever they stand, and a click is judged with whatever modifier
   * they use: Guided holds only when a click within reach answers it from their tile, passes over it
   * in silence when they answer it by staying put, and says so when nothing within reach does
   * (`applicableBeat`). Its instruction is shown wherever they stand, so it names no way that holds
   * only from the example's tile.
   */
  readonly groundClickAim?: (beat: BeatContext) => GroundClickAim | NotApplicable | undefined;
  /**
   * A ground click the learner's fight asks for on a tell where the example marks none. The example
   * needs no input there because where an earlier move left it already answers the mechanic (its
   * step into a wave also took it off the line of the Shadow Crash aimed a tick later); a learner
   * standing elsewhere does need one, and without this nothing would ask it of them. Asked on every
   * tell of a cycle on which the example makes no ground click, with that tell's sample, like
   * `groundClickAim`; undefined when the tell shows no mechanic a ground click answers. The aim is
   * then asked as any other is: passed over in silence when staying put answers it (as it does for
   * the example), held and marked when a click does, and said when nothing does. `prompt` names the
   * decision as an example's prompt would (for a tip, and where a line refers to it).
   */
  readonly unmarkedGroundClick?: (
    tell: TellContext,
  ) => { readonly prompt: string; readonly aim: GroundClickAim | NotApplicable } | undefined;
  /**
   * What an input of another kind than the one asked for would do for the decision: an attack clicked
   * where a run is asked, or the attack asked for clicked with Ctrl held. Called on the tell like
   * `groundClickAim`; the function it returns judges the learner's click while the hold waits, by the
   * same contract. Undefined, or undefined for an input: refused as not asked for.
   */
  readonly otherAnswer?: (beat: BeatContext) => ((input: TakeInput) => GroundClickAnswer | undefined) | undefined;
  /**
   * The inputs one tell asks for together have the same result in any order (a prayer and an attack, both
   * read as the tick resolves): Guided takes them as they come. Absent, in the example's.
   */
  readonly anyOrder?: true;
  /** What a learner calls the target of `input` ("the mage hand"), for the refusal of a click on another one. */
  readonly targetName?: (input: TakeInput) => string | undefined;
}

/** One tell of a cycle, on the learner's committed sample, with no input of the example's in view. */
export interface TellContext extends WorldContext {
  readonly sectionId: string;
  readonly cycle: number;
  /** An input made on this tell lands before advancing this offset of the cycle. */
  readonly offset: number;
  readonly sample: Sample;
}

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;

/**
 * What a ground click must accomplish on one tell: the hold's instruction, and the judgment of a
 * candidate click by where it moves the player. It states the purpose, never a list of tiles. The
 * contract: this ground click, left to take effect with no further corrective click, answers the
 * mechanic visible on this tell. The live fight still judges everything after.
 */
export interface GroundClickAim {
  /** The hold's instruction in the learner's terms, up to nine words ("North-south line: get clear to either side"). */
  readonly instruction: string;
  /**
   * The last tick whose sample `answeredBy` reads (an impact on tick I reads I - 1). The click is
   * projected only through it, so a long click is judged on what the mechanic reads, and reading
   * `move.at` past it throws. Absent, the projection runs to the end of the path.
   */
  readonly readsThrough?: number;
  /**
   * The tick the step marker shows the click's landing on, and lasts through, where that is earlier
   * than `readsThrough`: a hazard that goes on being checked after the step has landed is read to its
   * last check, but the marker is for the step. Absent, `readsThrough`.
   */
  readonly marksAt?: number;
  /**
   * The goal's checks this click answers, by name: the hazard it avoids, the outcome it earns. They
   * tie the aim to what the lesson judges, so the contract can play any accepted click (the marked
   * tile, from wherever a learner stands) and require that none of these then goes against them
   * through `readsThrough` and the tick after. Every shipped lesson's aims name theirs.
   */
  readonly checks?: readonly string[];
  /**
   * The next click takes over before this run is over. Then the marker is on the tile to run to, the
   * one the prompt names, though the learner is still on the way there on the read tick; absent, a
   * marker is where the click has them stand by then.
   */
  readonly cutShort?: true;
  /**
   * The tiles the lesson teaches for this mechanic as it stands in the learner's fight on this tell
   * (one tile to the side of this line of fireballs), in no order. The step marker takes one of them
   * when its click answers from where the learner stands and stands them on it in time; otherwise,
   * and when absent, the marker is the answering tile nearest the learner. Never the example's own
   * tiles: they are read from the tell's sample, like the rest of the aim.
   */
  readonly marks?: readonly Tile[];
  /**
   * Any tile of a whole area answers and none is the place to run to, so a marker would only look like
   * one: the hold is shown with none, in every mode, and `instruction` says where the area is. Like any
   * other it is held only where some plain click answers, and takes every click that does.
   */
  readonly area?: true;
  /**
   * Whether a learner who clicks nothing on this tell can still answer with a click a tick later. Asked only
   * of a decision that lets the fight run on (`OffsetInput.flow`), as that tick is about to run: true, and it
   * runs and the decision is asked again on the next tell. Absent, Guided holds.
   */
  readonly canWait?: () => boolean;
  /**
   * How many tiles away a tile to mark is looked for, where the learner has more than two ticks to run;
   * absent, `GROUND_CLICK_REACH`. It bounds the search for a marker, never which clicks answer.
   */
  readonly reach?: number;
  /**
   * The decision's tip (`Tip.decisions`) is not true of the learner's situation on this tell (its
   * rule, followed from where they stand, would not answer this): the hold is shown without it. As a
   * miss's reason can decline its check's tip (`MissReason.untipped`). The contract follows every
   * tip shown with a ground-click hold and requires that Guided takes what it says to do.
   */
  readonly untipped?: true;
  /**
   * Whether a click moving the player as `move` does accomplishes the aim. Every click is judged here,
   * the example's own included. A refusal says why in the learner's terms; it is shown, never a miss.
   */
  readonly answeredBy: (move: ProjectedMove) => GroundClickAnswer;
  /**
   * What a click this takes runs the learner into besides the mechanic it answers (a shadow wave, on the
   * far side of a Shadow Crash), in the learner's words; undefined for nothing. It decides the marker
   * alone, which goes to a click free of it where one answers, and is said as such a click is taken. It
   * refuses no click, and asks nothing of a learner whom staying put already answers for.
   */
  readonly runsInto?: (move: ProjectedMove) => string | undefined;
}

/**
 * `costs`: the click does what the step is for, and so is taken, but leaves the learner late for what
 * comes next (too far away to cast on time), or with a step of it still to make. Said once as it is taken, never a refusal or a miss, and
 * such a click is marked only where no better one answers. `unsure`: a roll in the learner's fight decides
 * whether it comes off at all, and `costs` says so: marked last of all, and doing nothing where that is
 * so is said, not passed over.
 */
export type GroundClickAnswer =
  | { readonly accepted: true; readonly costs?: string; readonly unsure?: never }
  | { readonly accepted: true; readonly costs: string; readonly unsure: true }
  | { readonly accepted: false; readonly reason: string };

/** One tick of a projected ground click: the tile the player is read on once that tick has moved them. */
export interface ProjectedStep {
  readonly tick: number;
  readonly position: Tile;
  /** Every tile stepped onto that tick, in order, ending on `position` (two when running). */
  readonly steps: readonly Tile[];
}

/**
 * Where a ground click made on the tell takes the player, as the game moves them: the ordinary ground
 * path re-found each tick, one step a tick walking or two running (the run setting, flipped by the
 * click's Ctrl, while energy lasts), over the arena's collision. Assumes no further click.
 */
export interface ProjectedMove {
  /** The tell sample's tick: the click applies before the next. */
  readonly tellTick: number;
  readonly from: Tile;
  /** The tile clicked. */
  readonly to: Tile;
  /** Each tick that moves the player, from the tell's next until they stop (arrived, or blocked). */
  readonly ticks: readonly ProjectedStep[];
  /**
   * The tile a committed sample of `tick` shows for the player: `from` through the tell, then each
   * tick's position, then where they stopped. A mechanic that reads the player before the movement
   * of its own tick (an impact on tick I) reads `at(I - 1)`.
   */
  at(tick: number): Tile;
}

/** Static markers authored tile by tile. */
export interface LessonPlaces {
  /**
   * The method's static places: the tiles a player would mark for it (a lane's markers), drawn while
   * the learner's marked-tiles help is on. Never a timed hint such as the next tile to step on.
   */
  readonly places: readonly Tile[];
  /**
   * A short name for each of `places`, in the same order and of the same length, drawn as the
   * tile's marker label ("Start", "Second attack"); '' for a tile drawn without one. Absent: none has one.
   */
  readonly placeLabels?: readonly string[];
  /**
   * Of `places`, the ones that are a cue rather than somewhere to stand: tiles a hazard is on at the
   * moment to act ("click when the wave reaches the two marked tiles"). Marked with the rest, under
   * the same help toggle; a presenter may give them another of the player's tile-marker colors.
   * Still static: never a timed hint.
   */
  readonly cuePlaces?: readonly Tile[];
  readonly pack?: never;
}

/**
 * A lesson's static markers: its own places (`{ places: [] }` for none), or an encounter preset drawn
 * with the preset's positions, labels and colors. Handed on whole, from the lesson to what draws it.
 */
export type LessonMarkers = LessonPlaces | { readonly pack: TilePackPreset; readonly places?: never };

/**
 * One world of a lesson: an alternative the fight itself would deal (which way a burst opens, which
 * style opens the fight), named, with only what differs from the Tech's own world. The sections,
 * their starts, goals and summaries are the lesson's and are shared.
 */
export interface Variation {
  /** Shown in Watch and by the recorder; never before the fight shows it in a drill. */
  readonly name: string;
  /** This world's situation (other seeds, mechanic options or opening commands); absent, the Tech's own. */
  readonly situation?: Situation;
  /** This world's example for each section (and `entry`) it names, keyed as a take; the rest are the Tech's own. */
  readonly example?: Take;
  /**
   * This world's choice of the course's setup filter (`TrainingMenu.filter`): authored, never
   * inferred from the name, and never an outcome the learner must read. Every variation of a Tech
   * names one, or none does.
   */
  readonly setup?: string;
  /**
   * Which of a lesson's own arrangements this world is (which hand it attacks): something the learner sees
   * from the start and picks by its example, never an outcome. Guided and Drill keep to the example's,
   * even with every setup mixed (`EVERY_SETUP`). Every variation of a Tech names one, or none does.
   */
  readonly arrangement?: string;
  /** What this world teaches differently, merged field by field over the Tech's `teaching`. */
  readonly teaching?: Partial<LessonTeaching>;
  /**
   * This world's static markers, in place of the Tech's `markers` as a whole: a set is never merged
   * with the Tech's. A Tech with a pack takes none. Worlds of one `setup` and `arrangement` (every
   * world, when none names one) mark the same tiles, so a marker never tells which outcome a world deals before the
   * fight shows it; `tech()` refuses any other.
   */
  readonly markers?: LessonPlaces;
  /** Other words a learner searches this world by ("east hit"). */
  readonly aliases?: readonly string[];
  /**
   * Watch opens on this world rather than on the first one the launch keeps (`watchOpensOn`): at most
   * one per `setup`, so each choice of the course's filter has its own. Only Watch reads it. Guided and
   * Drill pick among every world as ever, and the order of `variations`, which indexes them, is unchanged.
   */
  readonly watchFirst?: true;
}

/**
 * What the player wants from a Tech, in the order the picker groups them: `learn`, the encounter's
 * introductory path that builds the real fight one mechanic at a time; `fight`, the real thing to its
 * end; `drill`, one mechanic, short and repeatable; `method`, a named way of playing the fight (a
 * melee method, a cycle). The `method` Techs of one encounter kind and one `topic` are one method,
 * built up step by step in `buildsOn` order, or independent ways to do it where its topic declares
 * `alternatives` (`trainingIndex`).
 */
export const TECH_PURPOSES = ['learn', 'fight', 'drill', 'method'] as const;
export type TechPurpose = (typeof TECH_PURPOSES)[number];

/**
 * The count a lesson is taught on, read from the fight on screen, so it names the tick a click is made
 * during, not the one it lands on. The player's Tick Counter shows it in place of its own cycle.
 */
export interface TickCount {
  /**
   * Whether `sample` shows a new count's first tick (the attack start it is counted from); false leaves
   * a running count to go on. Where the fight shows its own clock on every tick, the number `sample` is
   * on instead, so a lesson that opens in the middle of a count shows it from its first tick; null while
   * the clock is stopped, which ends the count.
   */
  readonly starts: (sample: Sample) => boolean | number | null;
  /** The last number it can show: past it with no new start, no number shows. */
  readonly length: number;
  /** Set where one number is the lesson: the rail draws the count as a row of cells, in place of the cycle's bar. */
  readonly beat?: CountBeat;
}

/** The number a lesson has the learner click on, and what they time it to. */
export interface CountBeat {
  /** The number the click is made on, so it lands on the next. */
  readonly clickOn: number;
  /** What happens on the last number, in two or three words ("Boss acts"). */
  readonly acts: string;
}

/** A validated Tech, as `tech()` returns it. */
export interface Tech {
  readonly id: string;
  readonly title: string;
  /** Bump when what counts changes (a check made a reminder or required included); progress is kept per goal version. */
  readonly goalVersion: number;
  /** Repository paths (optionally `#anchor`) of the committed facts the Tech relies on. */
  readonly evidence: readonly string[];
  readonly situation: Situation;
  readonly entry?: Entry;
  readonly sections: readonly Section[];
  /** The tiles it marks; on a world `techVariation` made, that world's (`Variation.markers`). */
  readonly markers: LessonMarkers;
  /**
   * The rules of thumb its mechanics have, each certified: see {@link Tip}. A binding defines one per
   * mechanic and every lesson with that mechanic lists the same one.
   */
  readonly tips?: readonly Tip[];
  /** The count it is taught on, which the player's Tick Counter shows; absent, that keeps its own cycle. */
  readonly count?: TickCount;
  /** When the example stops matching the learner's world; absent, it always does. */
  readonly comparability?: Comparability;
  /** Which decision beats Guided holds for; absent, the framework's defaults. */
  readonly guidance?: Guidance;
  /** The sign of the lap the lesson plays, if its method has one. */
  readonly lap?: LapSign;
  /** Whether the learner's lap is a good one, by what the opponent does in it. */
  readonly check?: LapReading;
  /**
   * The kinds of NPC the encounter produces that the take clicks by what the cycle produced
   * (`clickSpawned`), keyed as `SpawnedTarget.spawned` names them; from the binding.
   */
  readonly spawns?: Readonly<Record<string, SpawnKind>>;
  /** What the player wants from it (see {@link TECH_PURPOSES}); its group in the picker. Absent, it is listed after the groups. */
  readonly purpose?: TechPurpose;
  /** A short lesson that pauses for feedback and lets the learner continue the same fight. */
  readonly pauseAfterAttempt?: true;
  /**
   * One short label for the mechanic or style it is about ("Shadow Crash", "Void flares", "Melee"),
   * shown with it. Techs of one topic are kept together within their group. On a `method` it is
   * required and is the method's name: its binding introduces it (`Situation.trainingMenu.topics`).
   */
  readonly topic?: string;
  /** One line: what this exercise has the learner do. What it gets them is the topic's `payoff`. Its page says it where it has no `teaching`. */
  readonly about?: string;
  /**
   * The id of a Tech of the same encounter this one adds to. Within a group it orders a path (the
   * `learn` path, or one method's steps); across groups it is only the detail's "Builds on" / "Then"
   * link, so a method's first step may build on a lesson of another group. It never locks, gates or
   * marks anything complete.
   */
  readonly buildsOn?: string;
  /**
   * The id of the lesson this one is separate practice for. It is in no list and is no step of a method:
   * it opens only from a miss that names it (`Outcome.practicedIn`), and leads back to that lesson.
   */
  readonly practiceFor?: string;
  /**
   * The lesson's worlds, at least two: a drill plays one per attempt, unannounced. Absent, the Tech's
   * own situation and examples are its one world. Run one through `techVariation`.
   */
  readonly variations?: readonly Variation[];
  /** Set only on a world `techVariation` made: its index in `variations`. */
  readonly variation?: number;
  /** Set only on a world `techVariation` made, from its variation's `setup`. */
  readonly setup?: string;
  /**
   * What the lesson teaches (see {@link LessonTeaching}). Optional while lessons are being written. On
   * a world `techVariation` made it is the resolved teaching: the Tech's with the variation's merged
   * over it, and absent while it has no `focus` (`missingTeaching` in the catalog names the gaps).
   */
  readonly teaching?: LessonTeaching;
  /** Other words a learner searches it by. */
  readonly aliases?: readonly string[];
  /**
   * Ids of lessons taken out of the catalog whose teaching this one took in. Saved progress names lessons
   * by id: a practice path that began on one of them goes on from here (`RETIRED_LESSONS`).
   */
  readonly replaces?: readonly string[];
  /** The exercises of a course it is listed with ("Specials"); one line. */
  readonly exerciseGroup?: string;
  /**
   * Its worlds open after a mistake, or on the wait to get back in, and its example is the way back: a
   * miss then offers "Show how to recover" rather than "Show this case done right".
   */
  readonly recovery?: true;
  /** `'phase'`: a stand-alone practice of a phase of the fight, listed with the phases. */
  readonly presentation?: 'phase';
  /** The whole repeating cycle its example studies in Watch. */
  readonly study?: CycleStudy;
}

/** Ordered inputs per section id, relative to each cycle's start. */
export type Take = Readonly<Record<string, readonly OffsetInput[]>>;

export type FailureKind =
  | 'outcome'
  | 'hazard'
  | 'checkpoint'
  | 'timeout'
  | 'entry'
  | 'fight-ended'
  /** The attempt ended with no cycle judged (every one interrupted, or none started). */
  | 'nothing-judged';

export type Verdict =
  | {
      readonly passed: true;
      readonly tick: number;
      /** The last section's `until.ending`, when its signal ended the attempt. */
      readonly ending?: string;
    }
  | {
      readonly passed: false;
      readonly tick: number;
      readonly kind: FailureKind;
      /** The section (or `entry`) and the 1-based cycle the failure belongs to. */
      readonly sectionId: string;
      readonly cycle: number;
      /** Names the evidence that failed. */
      readonly evidence: string;
      readonly reason: string;
      /** The check's reason declined its tip ({@link MissReason}). Absent otherwise. */
      readonly untipped?: true;
    };

/** One cycle (or the entry, or the attempt) decided on one tick, as the judge reports it live. */
export type Decision =
  | { readonly passed: true; readonly tick: number; readonly sectionId: string; readonly cycle: number }
  | Extract<Verdict, { readonly passed: false }>;
