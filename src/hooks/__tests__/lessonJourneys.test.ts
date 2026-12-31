// @vitest-environment happy-dom

// The Lessons redesign's three release journeys (plan §10), end to end on the real catalog: the
// training hook over the app's real wiring and engine, the learner's clicks through the viewport's
// own handlers, and the course index, progress and search the Lessons surface reads. What App adds on
// top (the chooser, leave protection) has its own App tests; here each step is
// the call App makes for it.

import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, EventAudioPlayer, FrameSoundTracker } from '../../audio';
import { searchLessons } from '../../components/lessonSearch';
import { prayerFlickTimeline } from '../../components/prayerFlickTimeline';
import { type TrainingFight, trainingCourseForEncounterKind, trainingFights } from '../../components/trainingCourses';
import type { SimulationEngine } from '../../core/SimulationEngine';
import { TickProgressStore } from '../../core/tickProgressStore';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import {
  engineFor,
  itemStatsAvailable,
  loadItemStats,
  reliesOnItemStats,
  saveArena,
} from '../../training/__tests__/testEngine';
import { TECHS } from '../../training/catalog';
import { TrainingStrip } from '../../training/components/TrainingStrip';
import { resolveInput } from '../../training/driver';
import { type ActiveSetupFilter, EVERY_SETUP, type OffsetInput, type TakeInput, type Tech } from '../../training/model';
import { loadPracticePath, loadTechProgress } from '../../training/progress';
import { REARM_DELAY_MS } from '../../training/session';
import { practiceRefsOf, type TrainingSessionView } from '../../training/sessionView';
import { launchWorlds, markersOf, variationName, variationsOf } from '../../training/tech';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { DEFAULT_PLAYER_CONFIG } from '../../types/player';
import { DEFAULT_MECHANICS_CONFIG } from '../../types/simulation';
import { setStorageNamespace } from '../../util/storage';
import { resetPageActivityForTests } from '../pageActivity';
import { useSimulationWiring } from '../useSimulationWiring';
import { coursePractice, useTraining } from '../useTraining';
import { useViewportInteraction } from '../useViewportInteraction';

type WiringParams = Parameters<typeof useSimulationWiring>[0];

interface HarnessProps {
  readonly wiring: WiringParams;
  readonly settled: string | null;
}

/** The app's training over its wiring, with the viewport the learner clicks through. */
function useJourney({ wiring, settled }: HarnessProps) {
  const sim = useSimulationWiring(wiring);
  const training = useTraining({
    seam: sim.training,
    settledEncounterKind: settled,
    enterEncounter: vi.fn(),
    onBeforeStart: vi.fn(),
    tickProgress,
    liveState: sim.simulationState,
    showGamePanelTab: vi.fn(),
  });
  const [armedSpell, setArmedSpell] = useState<string | null>(null);
  const viewport = useViewportInteraction({
    autoAdvance: sim.clockAutoAdvances,
    graphicsHeld: false,
    engineRef: sim.engineRef,
    dispatchInput: sim.dispatchInput,
    onEnterEncounter: vi.fn(),
    onSelectLobbyEncounter: vi.fn(),
    replay: sim.replay,
    getReplayUiState: wiring.getReplayUiState,
    sceneState: wiring.sceneState,
    publishEngineState: sim.publishEngineState,
    setSimulationState: sim.setSimulationState,
    setTargetTile: sim.setTargetTile,
    simulationState: sim.simulationState,
    targetTileRef: sim.targetTileRef,
    armedSpell,
    setArmedSpell,
    previewTargetTile: sim.previewTargetTile,
    isLearnerInputBlocked: sim.isLearnerInputBlocked,
    admitLearnerIntent: sim.admitLearnerIntent,
    presentationAttempt: sim.presentationAttempt,
    getPresentationAttempt: sim.getPresentationAttempt,
  });
  return { sim, training, viewport };
}

type Journey = { current: ReturnType<typeof useJourney> };

let nowMs: number;
let frames: Map<number, FrameRequestCallback>;
let tickProgress: TickProgressStore;
let restoreArena: () => void = () => {};
let audioEngine: AudioEngine;

// Some lessons' takes rely on the game's item stats (a cast's speed): the pinned cache's, when set up.
const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
});
/** Whether the journey through `ids` can run here: each lesson's take has the item stats it needs. */
const playable = (...ids: string[]) => WITH_ITEM_STATS || ids.every((id) => !reliesOnItemStats(lesson(id)));

beforeEach(() => {
  restoreArena = saveArena();
  setStorageNamespace('');
  localStorage.clear();
  resetPageActivityForTests();
  nowMs = 0;
  frames = new Map();
  tickProgress = new TickProgressStore();
  let nextId = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
  vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => 'visible');
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++nextId, callback);
    return nextId;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
  audioEngine = new AudioEngine();
});

afterEach(() => {
  audioEngine.dispose();
  cleanup();
  vi.useRealTimers();
  prayerFlickTimeline.reset();
  restoreArena();
  localStorage.clear();
  vi.restoreAllMocks();
});

const lesson = (id: string): Tech => TECHS.find((candidate) => candidate.id === id) ?? expect.fail(`no lesson ${id}`);
const courseOf = (id: string): TrainingFight =>
  trainingCourseForEncounterKind(lesson(id).situation.encounter) ?? expect.fail(`no course for ${id}`);

/** The hook over the real wiring, settled on `subject`'s encounter with a fresh engine for it. */
function journey(subject: Tech) {
  const encounter = subject.situation.encounter;
  const props: HarnessProps = {
    wiring: {
      activeMechanicsConfig: DEFAULT_MECHANICS_CONFIG,
      attackStylePerCategory: {},
      autoAdvance: true,
      pauseWhenUnfocused: false,
      modalPaused: false,
      fightStartCountdownTicks: null,
      audioEngine,
      eventAudioPlayerRef: { current: new EventAudioPlayer(audioEngine) },
      frameSoundTrackerRef: { current: new FrameSoundTracker(audioEngine) },
      getEncounterEquipment: () => ({}),
      getEncounterInventory: createEmptyInventory,
      getEncounterSupplies: createEmptyCombatSupplies,
      setEncounterSupplies: vi.fn(),
      isFullyLoaded: true,
      instantInventoryEnabled: true,
      instantPrayerEnabled: true,
      objTypeLoader: itemStats,
      persistEquipmentEncounterKind: null,
      playerConfig: DEFAULT_PLAYER_CONFIG,
      getReplayUiState: () => ({ activeGamePanelTab: 'inventory' }),
      onReplayUiStateChange: vi.fn(),
      rendererType: 'canvas2d',
      sceneState: { kind: 'encounter', encounterKind: encounter },
      setPlayerConfig: vi.fn(),
      setSceneState: vi.fn(),
      speedMultiplier: 1,
      inputLagMs: 0,
      updateAttackStylePerCategory: vi.fn(),
    },
    settled: encounter,
  };
  const hook = renderHook(useJourney, { initialProps: props });
  const engine = engineFor(subject, itemStats);
  act(() => hook.result.current.sim.setEngine(engine));
  return { ...hook, engine };
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Animation frames 600 ms apart: a running clock advances one tick a frame. */
function runFrames(count: number): void {
  for (let index = 0; index < count; index++) {
    nowMs += 600;
    const queued = [...frames.values()];
    frames.clear();
    act(() => {
      for (const callback of queued) callback(nowMs);
    });
  }
}

const viewOf = (result: Journey): TrainingSessionView =>
  result.current.training.view ?? expect.fail('expected a running session');

/** The world a session shows or plays: the lesson's variation whose markers it shows. */
function worldOf(subject: Tech, view: TrainingSessionView): Tech {
  const worlds = variationsOf(subject).filter(
    (world) => JSON.stringify(markersOf(world)) === JSON.stringify(view.markers),
  );
  expect(worlds.length, `${subject.id}: one world shows these markers`).toBeGreaterThan(0);
  return worlds[0];
}

/**
 * The journeys' lessons click no NPC a cycle spawns (Zulrah and Olm are there from the start): a
 * spawned input resolves to nothing, and the learner below would skip it.
 */
const NO_SPAWNS: Record<string, string[]> = {};

/** The learner's own click for take input `input`, through the handler the game view calls. */
function click(result: Journey, engine: SimulationEngine, input: TakeInput): void {
  act(() => {
    if (input.kind === 'walk') {
      result.current.viewport.handleTileClick([input.to[0], input.to[1]], input.ctrl === true);
      return;
    }
    const { action } = input;
    switch (action.type) {
      case 'protectionPrayer':
        result.current.sim.handlePrayerChange(action.prayer);
        return;
      case 'attackTarget':
      case 'npcInteraction': {
        const npc = engine.getState().npcs.find((each) => each.id === action.targetId);
        if (npc === undefined) throw new Error(`no NPC ${action.targetId} to click`);
        result.current.viewport.handleTileClick([npc.position[0], npc.position[1]], false, npc.id);
        return;
      }
      case 'locInteraction':
        result.current.viewport.handleLocInteraction(action.key);
        return;
      default:
        throw new Error(`the journey's learner cannot make ${action.type}`);
    }
  });
}

/** The example's inputs of section `sectionId` of `world`. */
function exampleOf(world: Tech, sectionId: string): readonly OffsetInput[] {
  if (sectionId === 'entry') return world.entry?.example ?? [];
  return world.sections.find((section) => section.id === sectionId)?.example ?? [];
}

/**
 * Guided played as the example plays it: every hold answered with the example's input there (the marked
 * tile where the example's own click is not the answer from here), every supporting input made on its
 * tick, until Guided is done.
 */
async function guideThrough(result: Journey, engine: SimulationEngine, subject: Tech, limit = 400): Promise<void> {
  const world = worldOf(subject, viewOf(result));
  for (let ticks = 0; viewOf(result).guided?.state !== 'done'; ticks++) {
    expect(ticks, `${subject.id}: Guided still going after ${limit} ticks`).toBeLessThan(limit);
    const view = viewOf(result);
    expect(view.phase, view.error?.detail).not.toBe('error');
    const hold = view.guided?.hold;
    if (view.phase === 'holding' && hold) {
      const answers = exampleOf(world, hold.sectionId).filter((input) => input.beforeOffset === hold.offset);
      for (const input of answers) {
        if (viewOf(result).phase !== 'holding') break;
        const resolved = resolveInput(input.input, NO_SPAWNS);
        if (resolved !== null) click(result, engine, resolved);
        const mark = viewOf(result).stepMarks?.[0];
        if (viewOf(result).guided?.hold?.wrong && mark !== undefined)
          click(result, engine, { kind: 'walk', to: mark.step });
      }
      await settle();
      expect(viewOf(result).phase, `the hold on tick ${hold.tick} was answered`).not.toBe('holding');
      continue;
    }
    const cycle = view.cycle;
    if (cycle !== null) {
      for (const input of exampleOf(world, cycle.sectionId)) {
        if (input.beforeOffset !== cycle.offset + 1 || input.decision !== undefined) continue;
        const resolved = resolveInput(input.input, NO_SPAWNS);
        if (resolved !== null) click(result, engine, resolved);
      }
    }
    runFrames(1);
    await settle();
  }
}

/** Frames until `done` holds, the session's view checked for errors on the way. */
async function until(result: Journey, done: () => boolean, limit = 400): Promise<void> {
  for (let frame = 0; !done(); frame++) {
    expect(frame, 'still waiting').toBeLessThan(limit);
    expect(viewOf(result).phase, viewOf(result).error?.detail).not.toBe('error');
    runFrames(1);
    await settle();
  }
}

describe('Journey A: a newcomer', () => {
  it('opens the first Zulrah lesson held, watches it end, is guided through it, then drills it: no attempt until one is judged', async () => {
    // Lessons: no practice path, so nothing to continue; the course names its beginner lesson.
    expect(coursePractice()).toEqual({ next: null, lastMiss: null });
    const course = courseOf('zulrah-start-and-tail');
    const first = course.startHere?.techId ?? expect.fail('Zulrah has no Start here');
    expect(first).toBe('zulrah-start-and-tail');
    const subject = lesson(first);
    const { result, engine } = journey(subject);

    // The settled opening, held: the north-east destination marked, nothing moving.
    act(() => result.current.training.startTech(first, 'preview', { watch: 'open' }));
    await settle();
    expect(viewOf(result)).toMatchObject({ mode: 'watch', watch: { state: 'opening' } });
    expect(viewOf(result).watch?.teaching.opening).toMatch(/northeast/);
    const opening = engine.currentTick;
    const marked = result.current.training.placeMarkers.map(({ x, y }) => `${x},${y}`);
    expect(marked.length).toBeGreaterThan(0);
    runFrames(3);
    expect(engine.currentTick).toBe(opening);

    // Watch: played to its held ending, which stays.
    act(() => result.current.training.controls!.watch());
    await until(result, () => viewOf(result).watch?.state === 'ended');
    const ending = engine.currentTick;
    runFrames(3);
    expect(engine.currentTick).toBe(ending);

    // Guided: the fight stops on the first decision, the destination marked; the learner's real click on
    // it answers. Then through to the end.
    act(() => result.current.training.startTech(first, 'guided'));
    await until(result, () => viewOf(result).phase === 'holding');
    const firstHold = viewOf(result).guided?.hold ?? expect.fail('expected the first hold');
    const destination = viewOf(result).stepMarks?.[0]?.step ?? expect.fail('expected the marked destination');
    expect(marked).toContain(`${destination[0]},${destination[1]}`);
    click(result, engine, { kind: 'walk', to: destination });
    await settle();
    expect(viewOf(result).phase).not.toBe('holding');
    expect(firstHold.tick).toBe(viewOf(result).tick);
    await guideThrough(result, engine, subject);
    // Guided records nothing.
    expect(loadTechProgress(first, subject.goalVersion)).toBeNull();
    expect(viewOf(result).stats.attempts).toBe(0);

    // Start Drill: still nothing recorded until an unaided unit is judged.
    act(() => result.current.training.controls!.startDrill());
    await until(result, () => viewOf(result).phase === 'live');
    expect(loadTechProgress(first, subject.goalVersion)).toBeNull();
    await until(result, () => viewOf(result).latestJudged !== null);
    expect(loadTechProgress(first, subject.goalVersion)?.attempts).toBe(1);
    // A deliberate practice start: the beginner path is the one to continue.
    expect(loadPracticePath()).toEqual({ courseId: course.id, rootTechId: first });
  }, 60000);

  it("holds on the next lesson's first prayer decision, naming the Prayer tab and the prayer", async () => {
    const next = lesson('zulrah-protection-prayer');
    const { result } = journey(next);
    act(() => result.current.training.startTech(next.id, 'guided'));
    await until(result, () => viewOf(result).phase === 'holding' && viewOf(result).guided?.hold?.target != null);
    const view = viewOf(result);
    expect(view.guided?.hold?.target).toMatchObject({ kind: 'prayer' });
    // The strip names the control to use: the tab while it is not open, then the prayer itself.
    const strip = (openTab?: 'prayer' | 'inventory') =>
      renderToStaticMarkup(
        createElement(TrainingStrip, {
          view,
          controls: result.current.training.controls!,
          onLessons: () => {},
          openTab,
        }),
      );
    expect(strip('inventory')).toContain('Click the Prayer tab.');
    expect(strip(undefined)).toContain('Click the Prayer tab.');
    expect(strip('prayer')).toMatch(/Click Protect from (Magic|Missiles|Melee)\./);
  }, 60000);
});

/** Drill of `id` from the hook, unaided, until its first unit is judged; its receipt. */
async function drillOnce(result: Journey, id: string, options: { filter?: ActiveSetupFilter } = {}) {
  act(() => result.current.training.startTech(id, 'drill', options));
  await until(result, () => viewOf(result).latestJudged !== null);
  return viewOf(result).latestJudged!;
}

/** A preview of `id` world `variation`, played `frames` frames from its opening, then paused. */
async function watchAndPause(result: Journey, id: string, variation: number, frames: number): Promise<number> {
  act(() => result.current.training.startTech(id, 'preview', { watch: 'open', variation }));
  await until(result, () => viewOf(result).transport !== null);
  act(() => result.current.training.controls!.watch(variation));
  runFrames(frames);
  act(() => result.current.training.controls!.pause());
  expect(viewOf(result).watch).toMatchObject({ state: 'paused', variation });
  return viewOf(result).transport!.position;
}

describe('Journey B: a returning learner', () => {
  it.runIf(playable('olm-mage-drag', 'olm-mage-cycle', 'olm-prayer-spheres'))(
    'keeps Next on the 3:0 path through a paused sphere example, a restore, the linked exercise and the parent restored',
    async () => {
      const drag = lesson('olm-mage-drag');
      const cycle = lesson('olm-mage-cycle');
      const spheres = lesson('olm-prayer-spheres');
      const course = courseOf(drag.id);
      const { result, engine } = journey(drag);

      // An unaided attempt on 3:0's first step: recorded, and the full cycle is Next.
      const first = await drillOnce(result, drag.id);
      expect(loadTechProgress(drag.id, drag.goalVersion)?.attempts).toBe(1);
      const path = loadPracticePath();
      expect(path).toEqual({ courseId: course.id, rootTechId: drag.id });
      expect(coursePractice().next).toMatchObject({ techId: cycle.id, courseId: course.id });

      // The melee Prayer Sphere example, watched and paused, then left for the Lessons home.
      const melee = variationsOf(spheres).findIndex((world) => /melee/i.test(variationName(world) ?? ''));
      expect(melee).toBeGreaterThan(0);
      const paused = await watchAndPause(result, spheres.id, melee, 4);
      const pausedTick = engine.currentTick;
      act(() => result.current.training.endPreview());
      expect(result.current.training.pausedExamples).toEqual([
        { techId: spheres.id, goalVersion: spheres.goalVersion, variation: melee, position: paused },
      ]);
      // Watching never moves the path: Continue is still the 3:0 cycle.
      expect(loadPracticePath()).toEqual(path);
      expect(coursePractice().next).toMatchObject({ techId: cycle.id });

      // The sphere restored on its own: the melee world, the same frame, paused; played to its ending,
      // which retires it.
      const bookmark = result.current.training.bookmarkOf(spheres.id) ?? expect.fail('expected the paused sphere');
      act(() => result.current.training.startTech(spheres.id, 'preview', { watch: 'open', resume: bookmark }));
      await until(result, () => viewOf(result).watch?.state === 'paused');
      expect(viewOf(result)).toMatchObject({ watch: { variation: melee }, transport: { position: paused } });
      expect(engine.currentTick).toBe(pausedTick);
      act(() => result.current.training.controls!.play());
      await until(result, () => viewOf(result).watch?.state === 'ended');
      expect(result.current.training.pausedExamples).toEqual([]);

      // The cycle's example paused, then the exercise its checks name (`practicedIn`), drilled from its
      // own row: a plain practice start, as the row's Drill launches it.
      const linked = [...practiceRefsOf(cycle).values()].flatMap((checks) =>
        [...checks.values()].map(({ techId }) => techId),
      );
      expect(linked).toContain(drag.id);
      const west = launchWorlds(cycle).find((world) => variationsOf(cycle)[world].setup === 'west')!;
      const cyclePaused = await watchAndPause(result, cycle.id, west, 3);
      const cycleTick = engine.currentTick;
      const exercise = await drillOnce(result, drag.id);
      const kept = result.current.training.bookmarkOf(cycle.id);
      expect(kept).toEqual({
        techId: cycle.id,
        goalVersion: cycle.goalVersion,
        variation: west,
        position: cyclePaused,
      });
      // The exercise records its own attempt; it is on the same 3:0 path, so the path and Next stay.
      expect(exercise).toMatchObject({ outcome: first.outcome });
      expect(loadTechProgress(drag.id, drag.goalVersion)?.attempts).toBe(2);
      expect(loadPracticePath()).toEqual(path);
      expect(coursePractice().next).toMatchObject({ techId: cycle.id });

      // Selecting the cycle's row restores its paused example (App's selection, `pausedExampleFor`):
      // exactly where it was left.
      act(() => result.current.training.startTech(cycle.id, 'preview', { watch: 'open', resume: kept! }));
      await until(result, () => viewOf(result).watch?.state === 'paused');
      expect(viewOf(result)).toMatchObject({
        techId: cycle.id,
        watch: { variation: west },
        transport: { position: cyclePaused },
      });
      expect(engine.currentTick).toBe(cycleTick);

      // The recorded misses are there to act on, and Next is still Next.
      expect(coursePractice()).toMatchObject({
        next: { techId: cycle.id },
        lastMiss: { techId: drag.id },
      });
    },
    90000,
  );
});

describe('Journey C: a veteran', () => {
  it.runIf(playable('olm-melee-cycle', 'olm-mage-repeat'))(
    'drills 4:1 on the West wall from search, keeps West through retries and Guided, goes back to East once the filter is cleared, and samples both walls when asked',
    async () => {
      const meleeCycle = lesson('olm-melee-cycle');
      const { result } = journey(meleeCycle);
      const westMarkers = JSON.stringify(markersOf(variationsOf(meleeCycle).find((world) => world.setup === 'west')!));

      // "4:1 west drill": the full cycle, the West wall, Drill.
      const hit = searchLessons(trainingFights(), [], '4:1 west drill').results[0];
      expect(hit).toMatchObject({ techId: meleeCycle.id, mode: 'drill', filter: { choice: 'west' } });
      const west = hit.filter!;

      // The real West setup, every attempt: through repeated misses and the re-arm after each.
      act(() => result.current.training.startTech(meleeCycle.id, 'drill', { filter: west }));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      const advance = async (ms: number) => {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      };
      const shown: string[] = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        for (let frame = 0; viewOf(result).phase !== 'live'; frame++) {
          expect(frame).toBeLessThan(40);
          await advance(REARM_DELAY_MS);
        }
        shown.push(JSON.stringify(viewOf(result).markers));
        const judged = viewOf(result).receipts.length;
        for (let frame = 0; viewOf(result).receipts.length === judged; frame++) {
          expect(frame).toBeLessThan(400);
          runFrames(1);
          await advance(0);
        }
        // Re-armed by itself after the verdict.
        await advance(REARM_DELAY_MS * 4);
      }
      expect(shown).toEqual([westMarkers, westMarkers, westMarkers]);
      expect(viewOf(result).receipts.length).toBeGreaterThanOrEqual(3);

      // Guided keeps the filter.
      act(() => result.current.training.startTech(meleeCycle.id, 'guided', { filter: west }));
      await advance(0);
      for (let frame = 0; viewOf(result).phase === 'preparing'; frame++) {
        expect(frame).toBeLessThan(40);
        await advance(100);
      }
      expect(JSON.stringify(viewOf(result).markers)).toBe(westMarkers);
      vi.useRealTimers();

      // The filter cleared: the example's usual wall again, however often. Both walls: either is dealt.
      expect(launchWorlds(meleeCycle)).toEqual([0, 1]);
      expect(launchWorlds(meleeCycle, west)).toEqual([1]);
      const draws = vi.spyOn(crypto, 'getRandomValues');
      let draw = 0;
      draws.mockImplementation((array) => {
        (array as Uint32Array)[0] = draw;
        return array;
      });
      const walls = async (mode: 'guided' | 'drill', filter?: ActiveSetupFilter) => {
        const seen: (string | undefined)[] = [];
        for (const value of [0, 1, 0, 1]) {
          draw = value;
          act(() => result.current.training.startTech(meleeCycle.id, mode, filter && { filter }));
          await until(result, () => viewOf(result).phase === 'live' || viewOf(result).phase === 'ready');
          seen.push(worldOf(meleeCycle, viewOf(result)).setup);
        }
        return seen;
      };
      for (const mode of ['drill', 'guided'] as const) {
        expect(await walls(mode)).toEqual(['east', 'east', 'east', 'east']);
        expect(await walls(mode, { ...west, choice: EVERY_SETUP })).toEqual(['east', 'west', 'east', 'west']);
      }
      draws.mockRestore();

      // West on the lap that repeats still deals both ways its first spell can go.
      const repeat = lesson('olm-mage-repeat');
      const repeatWest = launchWorlds(repeat, { ...west, encounter: repeat.situation.encounter });
      expect(repeatWest.map((world) => variationsOf(repeat)[world].setup)).toEqual(['west', 'west']);
      expect(new Set(repeatWest.map((world) => variationName(variationsOf(repeat)[world]))).size).toBe(2);
    },
    90000,
  );
});
