import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getEncounterLocInteractions } from '../components/gridEncounterMapSquare';
import {
  lastMiss,
  type NextStep,
  nextStep,
  practicePathOf,
  practiceReturn,
  type TrainingFight,
  type TrainingIndex,
  trainingCourseForEncounterKind,
  trainingFights,
  trainingIndex,
} from '../components/trainingCourses';
import type { ReplayFrame } from '../core/ReplayRecorder';
import type { TickProgressStore } from '../core/tickProgressStore';
import type { WorldToClient } from '../render/components/worldToClient';
import type { GhostActorInput } from '../render/ghost/ghostActorInput';
import type { StepMarksInput } from '../render/ghost/stepMarksInput';
import type { PlayerSpeechInput } from '../render/overlay/overheadSpeech';
import type { Authoring } from '../training/authoring';
import { TECHS } from '../training/catalog';
import type { ExampleBookmark, LessonReturn } from '../training/lessonLaunch';
import { type ActiveSetupFilter, EVERY_SETUP, type LessonMarkers, type Tech } from '../training/model';
import { loadPracticePath, recordPracticeStart, type TechProgress } from '../training/progress';
import { type PracticeLinks, type TrainingControls, TrainingSession } from '../training/session';
import {
  countNumber,
  type MissHelp,
  type PracticeOffer,
  practiceOffers,
  type TrainingSessionView,
} from '../training/sessionView';
import { launchWorlds, setupName } from '../training/tech';
import type { SimulationState } from '../types/simulation';
import type { TileMarker } from '../types/tileMarkers';
import type { TickCounterNumber } from '../util/tickColor';
import type { GamePanelTab } from './keybindStore';
import { GhostInputSource } from './trainingGhost';
import { AppTrainingHost, type LessonOpening, type TrainingRunSeam } from './trainingHost';
import {
  createPointerTargetResolver,
  displayedTickOf,
  type TooltipProbe,
  type TrainingPointerSupport,
} from './trainingPointer';
import { demonstratorSpeech, GUIDED_PAUSE_SPEECH } from './trainingSpeech';
import { stepMarksInput } from './trainingStepMarks';

/**
 * How a Tech opens: `solo` prepares Drill and waits at ready for the learner's Start; `watch` opens
 * the example and plays it; `drill` and `guided` start that mode as soon as the preparation succeeds;
 * `preview` is Watch's deliberate Play beside a menu that shows the lesson: it opens the example and
 * plays it (see {@link UseTrainingReturn.endPreview}). The held opening alone is the session's
 * `openExample`.
 */
export type TrainingStartMode = 'solo' | 'watch' | 'drill' | 'guided' | 'preview';

/** What a start may name beyond its mode. */
export interface TrainingStartOptions {
  /**
   * The world the example shows, by index in the lesson's variations, one the filter keeps. Absent,
   * `watch` and `preview` open on the lesson's own (`watchOpensOn`); the practice modes play the setup of
   * the example last shown of this lesson, if the filter keeps it.
   */
  readonly variation?: number;
  /**
   * `watch` and `preview`: `open` rests on the example's held opening until the learner plays it (the
   * session's `openExample`); absent or `play`, it plays at once.
   */
  readonly watch?: 'open' | 'play';
  /**
   * `watch` and `preview`: restores this paused example of the lesson, held paused on its frame of its
   * own world (`variation` is the bookmark's). A stale bookmark (another goal version, another lesson)
   * is dropped and the example opens on its held opening instead; so does one whose frame the
   * demonstration no longer has, once the session finds that out.
   */
  readonly resume?: ExampleBookmark;
  /**
   * The course's setup filter, snapshotted into the session: every attempt, re-arm and retry of it
   * plays a world on the filter's choice, until a new start (`EVERY_SETUP`: any world). Absent, they
   * play the setup the example showed. A filter the lesson's
   * encounter does not declare, or one that excludes every world of the lesson, is refused: the start
   * throws and whatever runs is left as it was.
   */
  readonly filter?: ActiveSetupFilter;
  /**
   * Practice the running lesson's miss offered: the start keeps the way back to that lesson
   * (`UseTrainingReturn.returnTo`).
   */
  readonly offered?: true;
}

export interface UseTrainingParams {
  /** `useSimulationWiring`'s `training`. */
  readonly seam: TrainingRunSeam;
  /** The encounter the scene has settled on, or null while one loads. */
  readonly settledEncounterKind: string | null;
  /** Enters an encounter the ordinary way (the player's own setup); training prepares it once settled. */
  readonly enterEncounter: (kind: string) => void;
  /** Ends a running tutorial or tour before a session starts: the runners are mutually exclusive. */
  readonly onBeforeStart: () => void;
  /** The render loop's interpolated tick, and the scene's (`TickProgressStore`), for the pointer's sub-tick fraction. */
  readonly tickProgress: Pick<TickProgressStore, 'getSnapshot' | 'getSceneTick'>;
  /**
   * The live fight's state as the app last published it (`useSimulationWiring`'s `simulationState`):
   * what a drill's scene shows, for the pointer's displayed tick and its NPC and ground-item targets.
   */
  readonly liveState: SimulationState;
  /**
   * Shows a side-panel tab with the side panel open, as its keybind does (`GamePanelTabStore.show`):
   * the pointer's press on a tab. Presentation only: nothing reaches input or a recording.
   */
  readonly showGamePanelTab: (tab: GamePanelTab) => void;
  readonly techs?: readonly Tech[];
}

export interface UseTrainingReturn {
  /** Names the running session: another start is another one, of the same lesson too. Null when none runs. */
  readonly sessionId: string | null;
  /** The running session's view; null when none runs. */
  readonly view: TrainingSessionView | null;
  readonly controls: TrainingControls | null;
  readonly runningTechId: string | null;
  /** A session runs, or one waits for its encounter to load. */
  readonly active: boolean;
  /** A session waits for its encounter to load. */
  readonly pending: boolean;
  readonly startTech: (techId: string, mode: TrainingStartMode, options?: TrainingStartOptions) => void;
  /** What a result offers to practice, without the lesson {@link returnTo} already leads back to. */
  readonly offersFor: (miss: MissHelp) => readonly PracticeOffer[];
  /**
   * The run left for the offered practice now running, for "Back to". Kept through that practice's
   * retries, misses, mode changes and new starts, and through further practice its own misses offer: the
   * one way back is always to the run the learner first left. Gone once any other lesson is started (the
   * way back itself among them) or training ends.
   */
  readonly returnTo: LessonReturn | null;
  /** Ends the session (or a pending start) and leaves training. A no-op when none. */
  readonly end: () => void;
  /** A preview runs, or waits for its encounter to load. */
  readonly previewing: boolean;
  /** As {@link end}, only for a preview (running or pending): a start that replaced it is left alone. */
  readonly endPreview: () => void;
  /**
   * Each lesson's paused example for this app session (never stored), most recent first: kept when a
   * paused or playing example is replaced or ended, tracking the restored example's frame while it
   * plays, retired once an example of the lesson reaches its ending. Never progress, never the path.
   */
  readonly pausedExamples: readonly ExampleBookmark[];
  /** Lesson `techId`'s paused example, if one is kept and still current (its goal version); else null. */
  readonly bookmarkOf: (techId: string) => ExampleBookmark | null;
  /** The frame Watch or Review shows instead of the live fight; null for the fight. */
  readonly presentedFrame: ReplayFrame | null;
  /**
   * The latest world set up for the learner, a new object for each: an example's opening, or a Guided or
   * Drill attempt's. Scrubbing, playing from a seek and Review set up none ({@link reviewedWorld}).
   */
  readonly lessonOpening: LessonOpening | null;
  /** The world of the miss Review shows, as of its frame shown; null unless Review is open. */
  readonly reviewedWorld: LessonOpening | null;
  /** The world's static markers, ready to draw; empty while the learner's marked-tiles help is off. */
  readonly placeMarkers: TileMarker[];
  /**
   * The renderer's ghost from the running session's example track; null when none runs. One object
   * while nothing in it changes (re-derived as the view publishes, at most once per tick), so the
   * scene rebuilds the ghost only when its source does.
   */
  readonly ghostActor: GhostActorInput | null;
  /** The floor marks where to step, when the session shows them (see `TrainingSessionView.stepMarks`). */
  readonly stepMarks: StepMarksInput | null;
  /**
   * The local player's overhead line: the demonstrator's timed prompts in Watch or a steady state
   * label while Guided waits for the learner. Never a chat message.
   */
  readonly playerSpeech: PlayerSpeechInput | null;
  /**
   * The running lesson's own count (`Tech.count`), for the player's Tick Counter to show in place of its
   * cycle. Undefined where the lesson keeps none (`TrainingSessionView.count`). One object per number.
   */
  readonly tickCounterNumber: TickCounterNumber | undefined;
  /** For the pointer presenter: the track, the displayed tick and the target resolver. Stable. */
  readonly pointer: TrainingPointerSupport;
  /** For the world views (`Grid`'s `onWorldToClientChange`): where the pointer's world targets project. Stable. */
  readonly onWorldToClientChange: (project: WorldToClient | null) => void;
  /** For `Grid`'s `onTooltipProbeChange`: the hover text under the pointer. Stable. */
  readonly onTooltipProbeChange: (probe: TooltipProbe | null) => void;
}

interface Running {
  readonly id: string;
  readonly tech: Tech;
  readonly session: TrainingSession<ReplayFrame>;
  readonly host: AppTrainingHost;
  readonly ghost: GhostInputSource;
  /** Opened as a preview (`startTech(id, 'preview')`). */
  readonly preview: boolean;
  /** Opened on the lesson's paused example: its bookmark follows this session's frame. */
  readonly restored: boolean;
  /** The setup filter it was started under. */
  readonly filter: ActiveSetupFilter | undefined;
}

/** A start waiting for its encounter to settle. */
interface PendingStart {
  readonly tech: Tech;
  readonly mode: TrainingStartMode;
  readonly options: TrainingStartOptions;
}

/**
 * A lesson's place in its course (`PracticeLinks`), read from the course as progress stands at each
 * call; none for a lesson of no listed course (a fixture, a tour).
 */
export function practiceLinksOf(tech: Tech): PracticeLinks | undefined {
  const course = trainingCourseForEncounterKind(tech.situation.encounter);
  if (course === undefined) return undefined;
  const indexed = () => courseIndex(course);
  return {
    started: () => {
      // A lesson on no main path (a drill, a whole fight) leaves the stored path alone.
      const path = practicePathOf(indexed().index, tech.id);
      if (path !== null) recordPracticeStart(path);
    },
    next: () => {
      const { index, progress } = indexed();
      return practiceReturn(index, progress, tech) ?? nextStep(index, progress, loadPracticePath());
    },
  };
}

/** A course's index and each of its lessons' progress under its current goal version, as stored now. */
function courseIndex(course: TrainingFight): { index: TrainingIndex; progress: Map<string, TechProgress> } {
  const lessons = course.lessons();
  const progress = new Map<string, TechProgress>(
    lessons.flatMap((lesson) => (lesson.progress === null ? [] : [[lesson.id, lesson.progress] as const])),
  );
  return { index: trainingIndex(lessons, course.topicOrder), progress };
}

/**
 * Where the learner stands on the practice path (the Lessons surface's Continue and missed-step
 * link): the path's next step (`nextStep`) and its last missed step (`lastMiss`), from stored
 * progress. Both null without a stored path: Continue means the path deliberately practised, which
 * only a Guided or Drill start selects, never a preview or the course on screen.
 */
export function coursePractice(): {
  readonly next: NextStep | null;
  readonly lastMiss: ReturnType<typeof lastMiss>;
} {
  const path = loadPracticePath();
  const course = path && trainingFights().find((candidate) => candidate.id === path.courseId);
  if (!course) return { next: null, lastMiss: null };
  const { index, progress } = courseIndex(course);
  return { next: nextStep(index, progress, path), lastMiss: lastMiss(index, progress, path) };
}

/** Where "Back to" leads from practice offered by `running`'s miss: the lesson again, as it is played now. */
function returnAddress({ tech, session, filter }: Running): LessonReturn {
  const { mode, reviewReturn } = session.getSnapshot();
  const declared = tech.situation.trainingMenu?.filter;
  const world = session.exampleWorld;
  const own = tech.variations?.[world]?.setup;
  const setup = own !== undefined && filter?.choice === EVERY_SETUP ? EVERY_SETUP : own;
  return {
    techId: tech.id,
    title: tech.title,
    // Only a Drill misses: from Watch, or a result read there, the way back is to the Drill it was.
    mode: (mode === 'review' ? reviewReturn?.mode : mode) === 'guided' ? 'guided' : 'drill',
    variation: world,
    ...(filter === undefined ? {} : { filter }),
    setup: declared !== undefined && setup !== undefined ? setupName(declared, setup) : null,
  };
}

/** Numbers sessions, so one session's identity, and its ghosts', never repeats another's. */
let sessionSerial = 0;

const NO_VIEW = (): TrainingSessionView | null => null;
const NO_SUBSCRIPTION = (): (() => void) => () => {};

/** The tile markers to draw for a lesson's static markers: a pack's own, or its places in training's colors. */
export function lessonPlaceMarkers(markers: LessonMarkers): TileMarker[] {
  if (markers.pack) return markers.pack.markers.map((marker) => ({ ...marker }));
  const { places, placeLabels, cuePlaces } = markers;
  return places.map(([x, y], index) => {
    const cue = cuePlaces?.some(([cx, cy]) => x === cx && y === cy);
    const label = placeLabels?.[index];
    // The picker's Rose is distinct from gold step marks, cyan actor outlines and the pale wave.
    return {
      x,
      y,
      color: cue ? '#FF6BAE' : '#FFD700',
      opacity: 0.9,
      ...(cue && { fillOpacity: 0.2 }),
      ...(label && { label }),
    };
  });
}

/**
 * At most one training session over the mounted fight. A Tech whose encounter is not the settled
 * scene enters it first, as encounter tutorials do, and starts once it has settled. Leaving the
 * Tech's encounter by any route ends the session.
 */
export function useTraining({
  seam,
  settledEncounterKind,
  enterEncounter,
  onBeforeStart,
  tickProgress,
  liveState,
  showGamePanelTab,
  techs = TECHS,
}: UseTrainingParams): UseTrainingReturn {
  const [running, setRunning] = useState<Running | null>(null);
  const runningRef = useRef<Running | null>(null);
  const [pending, setPendingState] = useState<PendingStart | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  /** Kept in the ref at once, so a later call in the same handler sees it (`endPreview` after a start). */
  const setPending = useCallback((next: PendingStart | null) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);
  /** Whether the pending Tech's encounter has started loading, so settling elsewhere drops the start. */
  const loadingSeenRef = useRef(false);
  const [presentedFrame, setPresentedFrame] = useState<ReplayFrame | null>(null);
  const [lessonOpening, setLessonOpening] = useState<LessonOpening | null>(null);
  // Read by the pointer's accessors between renders.
  const presentedFrameRef = useRef(presentedFrame);
  presentedFrameRef.current = presentedFrame;
  const tickProgressRef = useRef(tickProgress);
  tickProgressRef.current = tickProgress;
  const liveStateRef = useRef(liveState);
  liveStateRef.current = liveState;
  const showGamePanelTabRef = useRef(showGamePanelTab);
  showGamePanelTabRef.current = showGamePanelTab;
  const worldToClientRef = useRef<WorldToClient | null>(null);
  /** Development builds: authoring by playing, loaded on mount and lent to each session made after. */
  const authoringRef = useRef<Authoring | undefined>(undefined);
  useEffect(() => {
    // A block under the literal guard, so a production build drops the module and its chunk.
    if (import.meta.env.DEV) {
      let mounted = true;
      void import('../training/authoring').then(({ createAuthoring }) => {
        if (mounted) authoringRef.current = createAuthoring((play) => seam.preRoll(play));
      });
      return () => {
        mounted = false;
      };
    }
  }, [seam]);
  const onWorldToClientChange = useCallback((project: WorldToClient | null) => {
    worldToClientRef.current = project;
  }, []);
  const tooltipProbeRef = useRef<TooltipProbe | null>(null);
  const onTooltipProbeChange = useCallback((probe: TooltipProbe | null) => {
    tooltipProbeRef.current = probe;
  }, []);

  // Paused examples: one a lesson, newest last in the map (re-inserted when replaced).
  const bookmarksRef = useRef(new Map<string, ExampleBookmark>());
  const [pausedExamples, setPausedExamples] = useState<readonly ExampleBookmark[]>([]);
  const publishBookmarks = useCallback(() => {
    setPausedExamples(Object.freeze([...bookmarksRef.current.values()].reverse()));
  }, []);
  const dropBookmark = useCallback(
    (techId: string) => {
      if (bookmarksRef.current.delete(techId)) publishBookmarks();
    },
    [publishBookmarks],
  );
  /**
   * What `current`'s example leaves when it is replaced or ended: its frame, kept as the lesson's paused
   * example while it is paused or playing; its ending retires the lesson's. An opening (nothing
   * watched yet) or a preparation leaves any kept one as it is.
   */
  const keepPaused = useCallback(
    (current: Running) => {
      const { mode, watch, transport } = current.session.getSnapshot();
      const state = mode === 'watch' ? watch?.state : undefined;
      if (state === 'ended') dropBookmark(current.tech.id);
      if ((state !== 'paused' && state !== 'playing') || transport == null || watch == null) return;
      const bookmarks = bookmarksRef.current;
      bookmarks.delete(current.tech.id);
      bookmarks.set(current.tech.id, {
        techId: current.tech.id,
        goalVersion: current.tech.goalVersion,
        variation: watch.variation,
        position: transport.position,
      });
      publishBookmarks();
    },
    [dropBookmark, publishBookmarks],
  );
  const bookmarkOf = useCallback(
    (techId: string): ExampleBookmark | null => {
      const bookmark = bookmarksRef.current.get(techId);
      if (bookmark === undefined) return null;
      const lesson = techs.find((candidate) => candidate.id === techId);
      if (lesson === undefined || lesson.goalVersion !== bookmark.goalVersion) {
        dropBookmark(techId);
        return null;
      }
      return bookmark;
    },
    [techs, dropBookmark],
  );

  /**
   * The world each lesson's example last showed in this app session, by Tech id: a Guided or Drill start
   * plays its setup, though it replaces the example's own session.
   */
  const lastShownRef = useRef(new Map<string, number>());

  /** The way back ({@link UseTrainingReturn.returnTo}), and the offered lesson it is shown in. */
  const [wayBack, setWayBackState] = useState<{ readonly to: LessonReturn; readonly from: string } | null>(null);
  const wayBackRef = useRef(wayBack);
  const setWayBack = useCallback((next: typeof wayBack) => {
    wayBackRef.current = next;
    setWayBackState(next);
  }, []);
  /** Settles the way back as `tech` starts, before it replaces what runs. */
  const settleWayBack = useCallback(
    (tech: Tech, mode: TrainingStartMode, offered: boolean) => {
      const kept = wayBackRef.current;
      if (kept?.from === tech.id) return;
      const current = runningRef.current;
      if (offered && current !== null && !current.preview) {
        const to = kept !== null && kept.from === current.tech.id ? kept.to : returnAddress(current);
        setWayBack(to.techId === tech.id ? null : { to, from: tech.id });
      } else if (kept !== null && mode !== 'preview') {
        // An example looked at beside the chooser starts nothing, so it leaves the way back alone.
        setWayBack(null);
      }
    },
    [setWayBack],
  );
  // Leaving training by any route leaves nothing to go back from.
  useEffect(() => {
    if (running === null && pending === null && wayBackRef.current !== null) setWayBack(null);
  }, [running, pending, setWayBack]);
  const runningTechId = running?.tech.id ?? pending?.tech.id ?? null;
  const returnTo = wayBack !== null && wayBack.from === runningTechId ? wayBack.to : null;

  /** Cuts the current session off without leaving: the next one takes the run over, or the app is going. */
  const retire = useCallback(() => {
    const current = runningRef.current;
    runningRef.current = null;
    if (current === null) return;
    keepPaused(current);
    current.host.retire();
    current.session.exit();
  }, [keepPaused]);

  const begin = useCallback(
    (tech: Tech, mode: TrainingStartMode, options: TrainingStartOptions) => {
      retire();
      // Any tutorial has ended and the ordinary setup is back (onBeforeStart): capture it now.
      seam.claim();
      const restored =
        (mode === 'watch' || mode === 'preview') && options.watch === 'open' && options.resume !== undefined;
      const practice = practiceLinksOf(tech);
      const host: AppTrainingHost = new AppTrainingHost(
        seam,
        setPresentedFrame,
        () => {
          if (runningRef.current?.host !== host) return;
          runningRef.current = null;
          setRunning(null);
        },
        setLessonOpening,
      );
      const id = `training-${++sessionSerial}`;
      const next: Running = {
        id,
        tech,
        host,
        session: new TrainingSession(tech, host, mode === 'drill' ? 'solo' : mode === 'preview' ? 'watch' : mode, {
          authoring: authoringRef.current,
          start: mode === 'drill' || mode === 'guided',
          preview: mode === 'preview',
          ...(options.variation === undefined ? {} : { variation: options.variation }),
          ...((mode === 'watch' || mode === 'preview') && options.watch !== undefined ? { watch: options.watch } : {}),
          ...(restored && options.resume !== undefined ? { resumeAt: options.resume.position } : {}),
          ...(options.filter === undefined ? {} : { filter: options.filter }),
          builtOn: techs.find((candidate) => candidate.id === tech.buildsOn) ?? null,
          ...(practice === undefined ? {} : { practice }),
        }),
        preview: mode === 'preview',
        restored,
        filter: options.filter,
        ghost: new GhostInputSource(id),
      };
      seam.setRestart(() => next.session.restart());
      runningRef.current = next;
      setRunning(next);
      setPresentedFrame(null);
    },
    [retire, seam, techs],
  );

  const returnsTo = returnTo?.techId;
  const offersFor = useCallback(
    (miss: MissHelp) => practiceOffers(miss, techs).filter((offer) => offer.techId !== returnsTo),
    [techs, returnsTo],
  );
  const startTech = useCallback(
    (techId: string, mode: TrainingStartMode, asked: TrainingStartOptions = {}) => {
      const tech = techs.find((candidate) => candidate.id === techId);
      if (tech === undefined) return;
      // A paused example restores its own world; a stale one (another goal version) is dropped, and the
      // example opens on its held opening instead.
      const { resume, ...rest } = asked;
      const usable = resume !== undefined && resume.techId === techId && resume.goalVersion === tech.goalVersion;
      if (resume !== undefined && !usable && bookmarksRef.current.get(resume.techId) === resume) {
        dropBookmark(resume.techId);
      }
      // Refused before anything running is touched: no other world stands in for an excluded one.
      const worlds = launchWorlds(tech, rest.filter);
      const example = mode === 'watch' || mode === 'preview';
      const shown = lastShownRef.current.get(techId);
      const options: TrainingStartOptions = usable
        ? { ...rest, watch: 'open', variation: resume.variation, resume }
        : !example && rest.variation === undefined && shown !== undefined && worlds.includes(shown)
          ? { ...rest, variation: shown }
          : rest;
      if (options.variation !== undefined && !worlds.includes(options.variation)) {
        throw new RangeError(
          `${tech.id}: world ${options.variation} is not one the launch may show (${worlds.join(', ')})`,
        );
      }
      // Known before the example is up: practice may be chosen while its encounter still loads.
      if (example && options.variation !== undefined) lastShownRef.current.set(techId, options.variation);
      settleWayBack(tech, mode, asked.offered === true);
      onBeforeStart();
      if (settledEncounterKind === tech.situation.encounter) {
        setPending(null);
        begin(tech, mode, options);
        return;
      }
      // The old session's run is about to be replaced: drop it without restoring; the new one claims the next.
      retire();
      seam.release();
      setRunning(null);
      setPresentedFrame(null);
      loadingSeenRef.current = false;
      setPending({ tech, mode, options });
      enterEncounter(tech.situation.encounter);
    },
    [
      techs,
      settleWayBack,
      onBeforeStart,
      settledEncounterKind,
      begin,
      retire,
      enterEncounter,
      seam,
      setPending,
      dropBookmark,
    ],
  );

  const end = useCallback(() => {
    if (pendingRef.current !== null) setPending(null);
    const current = runningRef.current;
    if (current === null) return;
    keepPaused(current);
    // Exiting leaves through the host, which clears `running`.
    current.session.exit();
  }, [setPending, keepPaused]);

  const endPreview = useCallback(() => {
    // Read now, not from a render: a start made in the same handler has already replaced it.
    if (pendingRef.current !== null) {
      if (pendingRef.current.mode === 'preview') setPending(null);
      return;
    }
    const current = runningRef.current;
    if (!current?.preview) return;
    keepPaused(current);
    current.session.exit();
  }, [setPending, keepPaused]);

  // The pending Tech starts once its encounter has settled; settling anywhere else after loading drops it.
  useEffect(() => {
    if (pending === null) return;
    if (settledEncounterKind === null) {
      loadingSeenRef.current = true;
      return;
    }
    if (settledEncounterKind === pending.tech.situation.encounter) {
      setPending(null);
      begin(pending.tech, pending.mode, pending.options);
    } else if (loadingSeenRef.current) {
      setPending(null);
    }
  }, [pending, settledEncounterKind, begin, setPending]);

  // Any scene load (another encounter, the lobby, this encounter entered afresh) replaces the run, so
  // training ends; the entry builds the player's own setup, so nothing is restored.
  useEffect(() => {
    const current = running;
    if (current === null || settledEncounterKind === current.tech.situation.encounter) return;
    if (runningRef.current === current) {
      retire();
      seam.release();
      setRunning(null);
      setPresentedFrame(null);
    }
  }, [running, settledEncounterKind, retire, seam]);

  // Unmounting cuts the session off; the app is going, so there is no run to restore.
  useEffect(() => retire, [retire]);

  const session = running?.session ?? null;
  const view = useSyncExternalStore(
    session?.subscribe ?? NO_SUBSCRIPTION,
    session?.getSnapshot ?? NO_VIEW,
    session?.getSnapshot ?? NO_VIEW,
  );

  const controls = useMemo<TrainingControls | null>(() => {
    if (session === null) return null;
    const authoring =
      !import.meta.env.DEV || session.getSnapshot().authoring == null
        ? {}
        : {
            authoring: {
              record: (variation?: number) => session.record(variation),
              stopRecording: () => session.stopRecording(),
              discardRecording: () => session.discardRecording(),
            },
          };
    return {
      ...authoring,
      start: () => session.start(),
      startDrill: () => session.startDrill(),
      startGuided: () => session.startGuided(),
      restart: () => session.restart(),
      keepFighting: () => session.keepFighting(),
      solo: () => session.solo(),
      guided: () => session.guided(),
      watch: (variation) => session.watch(variation),
      openExample: (variation, position) => session.openExample(variation, position),
      review: (receiptId) => session.review(receiptId),
      closeReview: () => session.closeReview(),
      retryUnaided: () => session.retryUnaided(),
      canReview: (receiptId) => session.canReview(receiptId),
      play: () => session.play(),
      pause: () => session.pause(),
      step: (delta) => session.step(delta),
      seek: (position) => session.seek(position),
      replay: () => session.replay(),
      setHelp: (toggle, on) => session.setHelp(toggle, on),
      exit: () => {
        const current = runningRef.current;
        if (current?.session === session) keepPaused(current);
        session.exit();
      },
    };
  }, [session, keepPaused]);

  // Whichever world the example is on, the lesson's own opening one and one asked for in the session too.
  const exampleWorld = view?.mode === 'watch' ? (view.watch?.variation ?? null) : null;
  useEffect(() => {
    if (running !== null && exampleWorld !== null) lastShownRef.current.set(running.tech.id, exampleWorld);
  }, [running, exampleWorld]);

  // The restored example's bookmark follows its frame; any example of the lesson reaching its ending
  // retires the lesson's. A restore that settled on the opening instead found its frame gone: dropped.
  const watchState = view?.mode === 'watch' ? (view.watch?.state ?? null) : null;
  const watchPosition = view?.transport?.position ?? null;
  const watchVariation = view?.watch?.variation ?? null;
  const settledRef = useRef<Running | null>(null);
  useEffect(() => {
    if (running === null || watchState === null || watchPosition === null) return;
    const id = running.tech.id;
    const firstSettled = running.restored && settledRef.current !== running;
    if (firstSettled) settledRef.current = running;
    if (watchState === 'ended' || (firstSettled && watchState === 'opening')) {
      dropBookmark(id);
      return;
    }
    const kept = bookmarksRef.current.get(id);
    if (!running.restored || kept === undefined || watchVariation === null) return;
    if (watchState !== 'paused' && watchState !== 'playing') return;
    if (kept.position === watchPosition && kept.variation === watchVariation) return;
    bookmarksRef.current.set(id, { ...kept, variation: watchVariation, position: watchPosition });
    publishBookmarks();
  }, [running, watchState, watchPosition, watchVariation, dropBookmark, publishBookmarks]);

  // Development builds: recording a take from the browser console until the strip has its own
  // controls. `__trainingAuthoring.record()` (or `.record(n)` for variation n), then play; `.stop()`;
  // `.result()` has the take.
  useEffect(() => {
    if (import.meta.env.DEV && controls?.authoring !== undefined && session !== null) {
      const { authoring } = controls;
      const target = window as unknown as { __trainingAuthoring?: unknown };
      target.__trainingAuthoring = {
        record: (variation?: number) => authoring.record(variation),
        stop: () => authoring.stopRecording(),
        discard: () => authoring.discardRecording(),
        result: () => session.getSnapshot().authoring ?? null,
      };
      return () => {
        delete target.__trainingAuthoring;
      };
    }
  }, [controls, session]);

  // The world shown's own set: only its wall's tiles, say, never the lesson's other worlds'.
  const shownMarkers = view?.help.markedTiles ? view.markers : null;
  const placeMarkers = useMemo(() => (shownMarkers === null ? [] : lessonPlaceMarkers(shownMarkers)), [shownMarkers]);

  // The track changes only when the session publishes, so it is read again with each view.
  const ghostActor = useMemo(
    () => (running === null || view === null ? null : running.ghost.next(running.session.getExampleTrack(), view.tick)),
    [running, view],
  );

  // The view is new each tick; the marks only change on a tell or a toggle.
  const shownMarks = view?.stepMarks ?? null;
  const shownObjectMarks = view?.objectMarks ?? null;
  const markedEncounter = running?.tech.situation.encounter ?? null;
  const stepMarks = useMemo(
    () =>
      stepMarksInput(
        shownMarks,
        shownObjectMarks,
        markedEncounter === null ? [] : getEncounterLocInteractions(markedEncounter),
      ),
    [shownMarks, shownObjectMarks, markedEncounter],
  );

  // The pause names the state, not the answer; it belongs to the learner even with every aid off.
  const playerSpeech =
    running === null || view === null
      ? null
      : view.mode === 'guided' && view.phase === 'holding' && view.guided?.state === 'holding'
        ? GUIDED_PAUSE_SPEECH
        : demonstratorSpeech(running.session.getExampleTrack(), view.mode === 'watch');
  const countLength = view?.count === undefined ? undefined : running?.tech.count?.length;
  const countValue = view === null ? null : countNumber(view);
  const tickCounterNumber = useMemo(
    () => (countLength === undefined ? undefined : { value: countValue, max: countLength }),
    [countLength, countValue],
  );

  const pointer = useMemo<TrainingPointerSupport>(() => {
    const sceneState = () => {
      const frame = presentedFrameRef.current;
      if (frame !== null) return frame.state;
      // Already published once per tick: asking the engine would clone its state every frame.
      return seam.ownsRun() ? liveStateRef.current : null;
    };
    // Watch and Review show a frame; a drill shows the live fight.
    const shownTick = () => displayedTickOf(sceneState()?.currentTick ?? null, tickProgressRef.current.getSnapshot());
    return {
      getTrack: () => runningRef.current?.session.getExampleTrack() ?? null,
      getDisplayedTick: () => (runningRef.current === null ? null : shownTick()),
      resolve: createPointerTargetResolver({
        worldToClient: () => worldToClientRef.current,
        sceneState,
        sceneFraction: () => {
          // Where the scene draws them: standing still while it shows its tick finished.
          const tick = displayedTickOf(sceneState()?.currentTick ?? null, tickProgressRef.current.getSceneTick());
          return tick === null ? 0 : tick - Math.floor(tick);
        },
        objects: () => {
          const encounter = runningRef.current?.tech.situation.encounter;
          return encounter === undefined ? [] : getEncounterLocInteractions(encounter);
        },
        root: document,
      }),
      openPanel: (panel) => showGamePanelTabRef.current(panel),
      hoverTextAt: ({ x, y }) => tooltipProbeRef.current?.textAt(x, y) ?? null,
      gameTooltipShowing: () => tooltipProbeRef.current?.showing() === true,
    };
  }, [seam]);

  return {
    sessionId: running?.id ?? null,
    view,
    controls,
    runningTechId,
    active: running !== null || pending !== null,
    pending: pending !== null,
    startTech,
    offersFor,
    returnTo,
    end,
    previewing: running?.preview === true || pending?.mode === 'preview',
    endPreview,
    pausedExamples,
    bookmarkOf,
    presentedFrame,
    lessonOpening,
    reviewedWorld: view?.mode === 'review' ? (presentedFrame?.state ?? null) : null,
    placeMarkers,
    ghostActor,
    stepMarks,
    playerSpeech,
    tickCounterNumber,
    pointer,
    onWorldToClientChange,
    onTooltipProbeChange,
  };
}
