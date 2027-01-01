// @vitest-environment happy-dom

import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, EventAudioPlayer, FrameSoundTracker } from '../../audio';
import { prayerFlickTimeline } from '../../components/prayerFlickTimeline';
import { trainingCourseForEncounterKind } from '../../components/trainingCourses';
import type { SimulationEngine } from '../../core/SimulationEngine';
import { TickProgressStore } from '../../core/tickProgressStore';
import { getPresetById } from '../../data/tilePackPresets';
import gazeCover from '../../training/__tests__/fixtures/duke/gaze-cover.tech';
import lineDodge from '../../training/__tests__/fixtures/lobby/line-dodge.tech';
import prayerSwitch from '../../training/__tests__/fixtures/yama/prayer-switch.tech';
import waveLane from '../../training/__tests__/fixtures/yama/wave-lane.tech';
import { engineFor, saveArena } from '../../training/__tests__/testEngine';
import { TECHS } from '../../training/catalog';
import { TrainingDriver } from '../../training/driver';
import { NOT_ASKED } from '../../training/guided';
import type { HostEvent, IntentDecision, LearnerIntent } from '../../training/host';
import { TechJudge } from '../../training/judge';
import { type ActiveSetupFilter, EVERY_SETUP, type LessonPlaces, type Tech } from '../../training/model';
import { loadPracticePath, loadTechProgress, recordPracticeStart, recordSoloVerdict } from '../../training/progress';
import { REARM_DELAY_MS, TrainingSession } from '../../training/session';
import type { ResultReceipt } from '../../training/sessionView';
import { tech, techVariation } from '../../training/tech';
import { tickBus } from '../../tutorial/runtime/tickBus';
import { tutorialCompletionOwnership, useTutorialDirector } from '../../tutorial/runtime/useTutorialDirector';
import { type CombatSupplies, createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { DEFAULT_PLAYER_CONFIG } from '../../types/player';
import { DEFAULT_MECHANICS_CONFIG, OSRS_TICK_MS, PrayerType } from '../../types/simulation';
import { setStorageNamespace } from '../../util/storage';
import { resetPageActivityForTests } from '../pageActivity';
import { AppTrainingHost } from '../trainingHost';
import { GUIDED_PAUSE_SPEECH, promptSpeech } from '../trainingSpeech';
import { useSimulationWiring } from '../useSimulationWiring';
import { coursePractice, lessonPlaceMarkers, useTraining } from '../useTraining';
import { useViewportInteraction } from '../useViewportInteraction';

type WiringParams = Parameters<typeof useSimulationWiring>[0];

/** The catalog, with the framework's fixture Techs these tests start by id: a second encounter's among them. */
const shortFight = { ...prayerSwitch, id: 'short-test-fight', purpose: 'fight' } as const;
/** The prayer switch on two walls of a course with a wall filter: two worlds on East, one on West. */
const EAST_TILE: LessonPlaces = { places: [[31, 37]], placeLabels: ['East tile'] };
const WEST_TILE: LessonPlaces = { places: [[30, 36]], placeLabels: ['West tile'] };
const walledSwitch = tech({
  ...prayerSwitch,
  id: 'walled-switch',
  situation: {
    ...prayerSwitch.situation,
    trainingMenu: {
      summary: 'A wall at a time.',
      topics: {},
      filter: {
        key: 'wall',
        label: 'Wall',
        choices: [
          { id: 'east', label: 'East' },
          { id: 'west', label: 'West' },
        ],
        everyLabel: 'Both walls',
      },
    },
  },
  markers: EAST_TILE,
  variations: [
    { name: 'East', setup: 'east' },
    { name: 'East again', setup: 'east' },
    { name: 'West', setup: 'west', markers: WEST_TILE },
  ],
});
const eastOnly = tech({ ...walledSwitch, id: 'east-only-switch', variations: walledSwitch.variations!.slice(0, 2) });
const onWall = (choice: string): ActiveSetupFilter => ({
  encounter: prayerSwitch.situation.encounter,
  key: 'wall',
  choice,
});
/** Counted from its first tick after the quiet seek. */
const countedSwitch: Tech = {
  ...prayerSwitch,
  id: 'counted-test-switch',
  count: { starts: ({ tick }) => tick === 19, length: 4 },
};
/** Practices the switch alone, on both walls; its own miss offers a further one, and the lesson it came from. */
const offeredSwitch = tech({ ...walledSwitch, id: 'offered-switch', title: 'Practice the switch' });
const furtherSwitch = tech({ ...walledSwitch, id: 'further-switch', title: 'Practice it slower' });
const TEST_TECHS = [
  offeredSwitch,
  furtherSwitch,
  ...TECHS,
  prayerSwitch,
  waveLane,
  lineDodge,
  gazeCover,
  shortFight,
  walledSwitch,
  eastOnly,
  countedSwitch,
];
/** Where the prayer switch's quiet seek stops. */
const SEEK_TICK = 18;
const SHARK = 385;

/** The player's own setup, unlike any training baseline: a toggle on, a style picked. */
const PLAYER_MECHANICS = { ...DEFAULT_MECHANICS_CONFIG, infiniteHealth: true, yamaMelee: true };
const PLAYER_STYLES = { Bow: 1 };

interface HarnessProps {
  readonly wiring: WiringParams;
  readonly settled: string | null;
  readonly enterEncounter: (kind: string) => void;
  readonly onBeforeStart: () => void;
}

function useHarness({ wiring, settled, enterEncounter, onBeforeStart }: HarnessProps) {
  const sim = useSimulationWiring(wiring);
  const training = useTraining({
    seam: sim.training,
    settledEncounterKind: settled,
    enterEncounter,
    onBeforeStart,
    tickProgress,
    liveState: sim.simulationState,
    showGamePanelTab,
    techs: TEST_TECHS,
  });
  return { sim, training };
}

/** The live input as the side panel and the orbs resolve it over the published state. */
const shownInput = ({ inputPresentation, simulationState }: ReturnType<typeof useSimulationWiring>) =>
  inputPresentation.resolve(simulationState);

/** App's `GamePanelTabStore.show`: the pointer's press on a tab. */
const showGamePanelTab = vi.fn();
let nowMs: number;
let frames: Map<number, FrameRequestCallback>;
/** The render loop's interpolated tick, as App shares it with training. */
let tickProgress: TickProgressStore;
let restoreArena: () => void = () => {};
let props: HarnessProps;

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
  const audioEngine = new AudioEngine();
  props = {
    wiring: {
      activeMechanicsConfig: PLAYER_MECHANICS,
      attackStylePerCategory: PLAYER_STYLES,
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
      // Both on: Instant Prayer's prediction shows (the optimistic preview).
      instantInventoryEnabled: true,
      instantPrayerEnabled: true,
      objTypeLoader: null,
      persistEquipmentEncounterKind: null,
      playerConfig: DEFAULT_PLAYER_CONFIG,
      getReplayUiState: () => ({ activeGamePanelTab: 'inventory' }),
      onReplayUiStateChange: vi.fn(),
      rendererType: 'canvas2d',
      sceneState: { kind: 'encounter', encounterKind: 'yama_p3' },
      setPlayerConfig: vi.fn(),
      setSceneState: vi.fn(),
      speedMultiplier: 1,
      inputLagMs: 0,
      updateAttackStylePerCategory: vi.fn(),
    },
    settled: 'yama_p3',
    enterEncounter: vi.fn(),
    onBeforeStart: vi.fn(),
  };
});

afterEach(() => {
  props.wiring.audioEngine.dispose();
  cleanup();
  prayerFlickTimeline.reset();
  restoreArena();
  localStorage.clear();
  vi.restoreAllMocks();
});

function render(overrides: Partial<WiringParams> = {}, options: { strict?: boolean } = {}) {
  props = { ...props, wiring: { ...props.wiring, ...overrides } };
  const view = renderHook(useHarness, {
    initialProps: props,
    ...(options.strict ? { wrapper: StrictMode } : {}),
  });
  const engine = engineFor(prayerSwitch);
  act(() => view.result.current.sim.setEngine(engine));
  return { ...view, engine };
}

/** Lets deferred work and preparations (microtask chains) finish. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Runs animation frames 600 ms apart, so a running clock advances one tick per frame. */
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

/** Runs frames until the engine reaches `tick` (a guard against a stopped clock). */
function runToTick(engine: SimulationEngine, tick: number): void {
  for (let guard = 0; engine.currentTick < tick && guard < 50; guard++) runFrames(1);
  expect(engine.currentTick).toBe(tick);
}

async function startSolo(result: { current: ReturnType<typeof useHarness> }): Promise<void> {
  act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
  await settle();
  expect(result.current.training.view?.phase).toBe('ready');
}

describe('useTraining over the live wiring', () => {
  it('prepares quietly: nothing published, recorded, played or counted, and the engine held on the seek tick', async () => {
    const published: number[] = [];
    const unsubscribe = tickBus.subscribe((tick) => published.push(tick));
    try {
      const { result, engine } = render();
      const played = vi.spyOn(props.wiring.eventAudioPlayerRef.current, 'onEvents');
      const stopAll = vi.spyOn(props.wiring.audioEngine, 'stopAll');
      const attempt = result.current.sim.runAttempt;

      await startSolo(result);

      expect(published).toEqual([]);
      expect(engine.currentTick).toBe(SEEK_TICK);
      expect(engine.isTutorialPaused()).toBe(true);
      // Neither the seek's nor the pre-roll's events can reach the renderer or its sounds.
      expect(engine.getLastTickEvents()).toEqual([]);
      expect(played).not.toHaveBeenCalled();
      expect(stopAll).toHaveBeenCalled();
      expect(result.current.sim.runAttempt).toBe(attempt);
      // The display history starts at the attempt's boundary.
      expect(result.current.sim.replay.controlProps.totalFrames).toBe(1);
      expect(result.current.sim.replay.captureDisplayFrame()?.state.currentTick).toBe(SEEK_TICK);
      expect(result.current.sim.replay.controlProps.hasRecording).toBe(false);
      expect(() => result.current.sim.replay.exportReplayData()).toThrow('no exportable replay');

      // The clock stays held while the session waits for the learner.
      runFrames(3);
      expect(engine.currentTick).toBe(SEEK_TICK);
      expect(published).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it('opens Watch quietly: its whole demonstration replayed with nothing published, played, chatted or clicked', async () => {
    const published: number[] = [];
    const unsubscribe = tickBus.subscribe((tick) => published.push(tick));
    try {
      const { result, engine } = render();
      const played = vi.spyOn(props.wiring.eventAudioPlayerRef.current, 'onEvents');
      showGamePanelTab.mockClear();
      act(() => result.current.training.startTech(prayerSwitch.id, 'preview'));
      await settle();
      // A preview plays at once; no frame has run, so nothing of it is out yet.
      expect(result.current.training.view?.watch?.state).toBe('playing');
      expect(published).toEqual([]);
      // Back on the held opening, which plays nothing until asked.
      act(() => result.current.training.controls!.openExample());
      await settle();

      const view = result.current.training.view!;
      expect(view).toMatchObject({ watch: { state: 'opening' }, transport: { position: 0, captured: 9, length: 9 } });
      expect(published).toEqual([]);
      expect(played).not.toHaveBeenCalled();
      expect(showGamePanelTab).not.toHaveBeenCalled();
      // The fight is set on the opening, the replay's events and chat gone with it.
      expect(engine.currentTick).toBe(SEEK_TICK);
      expect(engine.isTutorialPaused()).toBe(true);
      expect(engine.getLastTickEvents()).toEqual([]);
      expect(result.current.sim.replay.controlProps.totalFrames).toBe(1);
      expect(result.current.sim.replay.captureDisplayFrame()?.events).toEqual([]);
      expect(result.current.training.presentedFrame).toBeNull();

      // A replayed frame is a real display frame of its tick.
      act(() => result.current.training.controls!.seek(4));
      expect(result.current.training.presentedFrame?.state.currentTick).toBe(SEEK_TICK + 4);
      expect(engine.currentTick).toBe(SEEK_TICK);

      // Played from the opening, each tick of the demonstration is published once, live.
      act(() => result.current.training.controls!.seek(0));
      expect(result.current.training.presentedFrame).toBeNull();
      act(() => result.current.training.controls!.watch());
      runFrames(12);
      expect(result.current.training.view?.watch?.state).toBe('ended');
      expect(published).toEqual([19, 20, 21, 22, 23, 24, 25, 26]);
    } finally {
      unsubscribe();
    }
  });

  it('records as training from the claim, so a setup that fails leaves no replay of the run it changed', async () => {
    // The player's saved setup, unlike the engine's: two sharks.
    const saved = createEmptyInventory();
    saved[0] = { id: SHARK };
    saved[1] = { id: SHARK };
    const { result, engine } = render({ getEncounterInventory: () => saved });
    // The run as last published: still in its landing intro.
    expect(result.current.sim.simulationState.introActive).toBe(true);
    expect(result.current.sim.replay.controlProps.hasRecording).toBe(true);
    vi.spyOn(TrainingDriver.prototype, 'applySituation').mockImplementation(() => {
      throw new Error('no situation');
    });
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    expect(result.current.training.view?.phase).toBe('error');
    expect(result.current.sim.replay.controlProps.hasRecording).toBe(false);
    expect(() => result.current.sim.replay.exportReplayData()).toThrow('no exportable replay');

    // Leaving restores a normal run, even from a failed setup during the intro.
    act(() => result.current.training.controls!.exit());
    expect(engine.currentTick).toBe(0);
    expect(result.current.sim.replay.controlProps.hasRecording).toBe(true);
    const [first, ...rest] = result.current.sim.replay.exportReplayData().frames;
    expect(rest).toEqual([]);
    expect(first.state.currentTick).toBe(0);
    expect(first.state.inventory).toEqual(saved);
    expect(engine.getState().inventory).toEqual(saved);
  });

  it('keeps display history but no replay, and refuses replay viewing and takeover', async () => {
    const { result, engine } = render();
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 3);

    const { replay } = result.current.sim;
    expect(replay.displayHistory.map((frame) => frame.state.currentTick)).toEqual([18, 19, 20, 21]);
    expect(replay.controlProps.hasRecording).toBe(false);
    expect(() => replay.exportReplayData()).toThrow('no exportable replay');
    act(() => replay.controlProps.onEnterReplay());
    expect(result.current.sim.replay.replayMode).toBe(false);
    await act(() => result.current.sim.replay.controlProps.onTakeOver());
    expect(result.current.sim.replay.replayPractice.message).toBe('Replay practice is unavailable during a lesson.');
    expect(engine.currentTick).toBe(SEEK_TICK + 3);
  });

  it('drops blocked learner input at ingress, before input lag and the optimistic previews', async () => {
    const { result, engine } = render({ inputLagMs: 200 });
    await startSolo(result);
    // The situation's own prayer (its prefix protects from magic).
    const shown = shownInput(result.current.sim).prayers;
    expect(shown.protection).toBe(PrayerType.ProtectMagic);
    // `ready`: the learner's input is blocked until the attempt starts.
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    act(() => result.current.sim.handleRunToggle());
    expect(shownInput(result.current.sim).prayers).toEqual(shown);
    const running = engine.getState().isRunEnabled;

    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 2);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
    expect(engine.getState().isRunEnabled).toBe(running);
  });

  it('records a take in a development build: each input at the tick it reached the engine, after input lag', async () => {
    // The hook loads the authoring module on mount (here already transformed), and a session started after can record.
    await import('../../training/authoring');
    const { result, engine } = render({ inputLagMs: 1000 });
    await settle();
    await startSolo(result);
    const authoring = result.current.training.controls!.authoring!;
    expect(result.current.training.view?.authoring).toEqual({ state: 'idle', inputs: 0, take: null, variations: [] });
    act(() => authoring.record());
    await settle();
    expect(result.current.training.view).toMatchObject({ phase: 'live', authoring: { state: 'recording' } });
    // The console's handle on the same controls.
    expect(window).toHaveProperty('__trainingAuthoring');

    runToTick(engine, 19);
    const applied: number[] = [];
    const queue = engine.queueProtectionPrayer.bind(engine);
    vi.spyOn(engine, 'queueProtectionPrayer').mockImplementation((prayer) => {
      applied.push(engine.currentTick + 1);
      queue(prayer);
    });
    // Clicked as the tell shows on 19; the lag lands it later.
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    for (let guard = 0; result.current.training.view?.authoring?.state === 'recording' && guard < 20; guard++) {
      runFrames(1);
    }
    await settle();
    // The first is the live click; the rest are the certification's quiet pre-rolls.
    const [beforeTick] = applied;
    expect(beforeTick).toBeGreaterThan(20);
    const take = result.current.training.view!.authoring!.take!;
    expect(take.snippet).toContain(`  beforeOffset(${beforeTick - 19}, protect('range')),`);
    // Nothing recorded leaves training: no replay of the authoring run either.
    expect(() => result.current.sim.replay.exportReplayData()).toThrow('no exportable replay');
  });

  it('lets a learner input through once the attempt is live', async () => {
    const { result, engine } = render({ inputLagMs: 200 });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    expect(shownInput(result.current.sim).prayers.protection).toBe(PrayerType.ProtectRange);
    runToTick(engine, SEEK_TICK + 2);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
  });

  it('lands no prayer or walk queued before a re-arm after it', async () => {
    const { result, engine } = render({ inputLagMs: 200 });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 1);
    const tile = engine.getState().playerPosition;
    // Still in the lag buffer, and a walk the live loop would take.
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    result.current.sim.targetTileRef.current = [tile[0] + 4, tile[1]];

    act(() => result.current.training.controls!.restart());
    await settle();
    expect(result.current.training.view?.phase).toBe('live');
    expect(engine.currentTick).toBe(SEEK_TICK);
    expect(shownInput(result.current.sim).prayers.protection).toBe(PrayerType.ProtectMagic);
    expect(result.current.sim.targetTileRef.current).not.toEqual([tile[0] + 4, tile[1]]);

    runToTick(engine, SEEK_TICK + 3);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
    expect(engine.getState().playerPosition).not.toEqual([tile[0] + 1, tile[1]]);
  });

  it('marks every real attempt, a same-tick re-arm included, for the scene and stale clicks', async () => {
    const { result } = render();
    const before = result.current.sim.presentationAttempt;
    await startSolo(result);
    const prepared = result.current.sim.presentationAttempt;
    expect(prepared).toBeGreaterThan(before);
    act(() => result.current.training.controls!.start());
    // Re-armed on the seek tick it already stands on.
    act(() => result.current.training.controls!.restart());
    await settle();
    expect(result.current.sim.presentationAttempt).toBe(prepared + 1);
    expect(result.current.sim.getPresentationAttempt()).toBe(prepared + 1);
  });

  it('leaves to a clean normal run on the player setup, which records again', async () => {
    const { result, engine } = render();
    const before = engine.getRunConfig();
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 2);
    expect(engine.getRunConfig().bootstrap?.mechanicsConfig).not.toEqual(before.bootstrap?.mechanicsConfig);

    act(() => result.current.training.controls!.exit());

    expect(result.current.training.view).toBeNull();
    expect(result.current.training.runningTechId).toBeNull();
    expect(engine.isTutorialPaused()).toBe(false);
    expect(engine.currentTick).toBe(0);
    const after = engine.getRunConfig();
    expect(after.completionOwnership).toBe(before.completionOwnership);
    expect(after.bootstrap).toMatchObject({
      // The player's configured stats, toggles and styles, and their intro.
      baseStats: DEFAULT_PLAYER_CONFIG.stats,
      enableIntro: before.bootstrap?.enableIntro,
      mechanicsConfig: { infiniteHealth: true, yamaMelee: true },
      attackStylePerCategory: PLAYER_STYLES,
    });
    expect(engine.getState().introActive).toBe(true);
    // A normal run again: exportable and viewable.
    expect(result.current.sim.replay.controlProps.hasRecording).toBe(true);
    expect(result.current.sim.replay.exportReplayData().frames.map((frame) => frame.state.currentTick)).toEqual([0]);
  });

  // These encounters refuse a reset whose seeds are missing, so the run leaving rebuilds must be handed real ones.
  it.each([
    // A lesson that plays without the game's item stats.
    'olm-crystal-burst',
    'zulrah-start-and-tail',
    gazeCover.id,
  ])('leaves %s, whose encounter requires recorded seeds, to a normal run', async (id) => {
    const tech = TEST_TECHS.find((candidate) => candidate.id === id) ?? expect.fail(`No Tech '${id}'`);
    const kind = tech.situation.encounter;
    props = { ...props, settled: 'lobby' };
    const { result, rerender } = render();
    act(() => result.current.training.startTech(id, 'solo'));
    const engine = engineFor(tech);
    act(() => result.current.sim.setEngine(engine));
    const own = engine.getRunConfig();
    expect(own.bootstrap).toBeDefined();
    rerender({ ...props, settled: null });
    rerender({ ...props, settled: kind });
    await settle();
    expect(result.current.training.view?.phase).toBe('ready');
    const drill = engine.getRunConfig().encounter.seeds;

    act(() => result.current.training.controls!.exit());

    expect(result.current.training.view).toBeNull();
    expect(engine.currentTick).toBe(0);
    // A fresh run: neither the drill's seeds nor the player's earlier ones.
    const { seeds } = engine.getRunConfig().encounter;
    expect(seeds).not.toEqual(drill);
    expect(seeds).not.toEqual(own.encounter.seeds);
    expect(engine.getRunConfig()).toMatchObject({
      completionOwnership: 'encounter-owned',
      encounter: { kind },
      bootstrap: { mechanicsConfig: { infiniteHealth: true }, attackStylePerCategory: PLAYER_STYLES },
    });
    expect(result.current.sim.replay.controlProps.hasRecording).toBe(true);
  });

  it('starts once its encounter has settled, and a scene load ends it without restoring', async () => {
    props = { ...props, settled: 'lobby' };
    const { result, engine, rerender } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    expect(props.enterEncounter).toHaveBeenCalledWith('yama_p3');
    expect(result.current.training.pending).toBe(true);
    expect(result.current.training.runningTechId).toBe(prayerSwitch.id);
    expect(result.current.training.view).toBeNull();

    rerender({ ...props, settled: null });
    rerender({ ...props, settled: 'yama_p3' });
    await settle();
    expect(result.current.training.view?.phase).toBe('ready');
    expect(engine.currentTick).toBe(SEEK_TICK);

    // Loading any scene replaces this run: the session ends and the hold goes with it.
    rerender({ ...props, settled: null });
    expect(result.current.training.view).toBeNull();
    expect(result.current.training.active).toBe(false);
    expect(engine.isTutorialPaused()).toBe(false);
    expect(engine.currentTick).toBe(SEEK_TICK);
  });

  it("enters another encounter's Tech first and prepares its start phase there, as for Yama", async () => {
    props = { ...props, settled: 'lobby' };
    const { result, rerender } = render();
    act(() => result.current.training.startTech(gazeCover.id, 'solo'));
    expect(props.enterEncounter).toHaveBeenCalledWith('duke');
    expect(result.current.training.pending).toBe(true);

    // The scene loads Duke's encounter on the player's own setup; the drill replaces it with its situation.
    const duke = engineFor(gazeCover);
    act(() => result.current.sim.setEngine(duke));
    rerender({ ...props, settled: null });
    rerender({ ...props, settled: 'duke' });
    await settle();
    expect(result.current.training.view?.phase).toBe('ready');
    const seeked = new TrainingDriver(engineFor(gazeCover)).applySituation(gazeCover).sample.state;
    expect(duke.currentTick).toBe(gazeCover.situation.throughTick);
    expect(duke.getState().playerPosition).toEqual(seeked.playerPosition);
    // Duke as the vents phase leaves him at the seek: the same NPCs, where and as the driver's own seek has them.
    expect(duke.getState().npcs).toEqual(seeked.npcs);

    act(() => result.current.training.controls!.start());
    runToTick(duke, gazeCover.situation.throughTick + 2);
    expect(result.current.training.view?.phase).toBe('live');
  });

  it('drops a pending start whose load settles on another scene', () => {
    props = { ...props, settled: 'lobby' };
    const { result, rerender } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    rerender({ ...props, settled: null });
    rerender({ ...props, settled: 'lobby' });
    expect(result.current.training.active).toBe(false);
    expect(result.current.training.runningTechId).toBeNull();
  });

  it('ends a running tutorial first, and a second start replaces the first session', async () => {
    const { result, engine } = render();
    await startSolo(result);
    expect(props.onBeforeStart).toHaveBeenCalledTimes(1);
    const first = result.current.training.controls;

    act(() => result.current.training.startTech(waveLane.id, 'solo'));
    await settle();
    expect(props.onBeforeStart).toHaveBeenCalledTimes(2);
    expect(result.current.training.runningTechId).toBe(waveLane.id);
    expect(result.current.training.controls).not.toBe(first);
    expect(result.current.training.view?.phase).toBe('ready');
    expect(engine.currentTick).toBe(97);
    // The old session's controls reach nothing.
    act(() => first!.exit());
    expect(result.current.training.view?.techId).toBe(waveLane.id);
    expect(engine.isTutorialPaused()).toBe(true);
  });

  it('runs one session under strict mode and leaves cleanly', async () => {
    const { result, engine } = render({}, { strict: true });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 1);
    act(() => result.current.training.end());
    expect(result.current.training.active).toBe(false);
    expect(engine.isTutorialPaused()).toBe(false);
    expect(engine.currentTick).toBe(0);
  });

  it('hands the renderer one ghost input until something in it changes', async () => {
    const { result, rerender } = render();
    expect(result.current.training.ghostActor).toBeNull();
    await startSolo(result);
    const hidden = result.current.training.ghostActor;
    expect(hidden).toMatchObject({ visible: false, tickOffset: 0 });
    rerender(props);
    expect(result.current.training.ghostActor).toBe(hidden);
    act(() => result.current.training.controls!.setHelp('ghost', true));
    const shown = result.current.training.ghostActor;
    expect(shown).toMatchObject({ visible: true, identity: hidden!.identity });
    rerender(props);
    expect(result.current.training.ghostActor).toBe(shown);
    // Re-armed: a new attempt, so the renderer rebuilds the ghost.
    act(() => result.current.training.controls!.restart());
    await settle();
    expect(result.current.training.ghostActor?.identity).not.toBe(shown!.identity);
    act(() => result.current.training.end());
    expect(result.current.training.ghostActor).toBeNull();
  });

  it('has the demonstrator say the ghost’s prompts in Watch, and nothing in a drill', async () => {
    const { result, rerender } = render();
    expect(result.current.training.playerSpeech).toBeNull();
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch'));
    await settle();
    const said = result.current.training.playerSpeech;
    const track = result.current.training.pointer.getTrack()!;
    expect(said).toEqual({
      lines: promptSpeech(track.cues),
      tickOffset: track.alignment.exampleTick - track.alignment.learnerTick,
    });
    expect(said!.lines.length).toBeGreaterThan(0);
    // Whatever the pointer toggle says: the prompt is the demonstrator's, not the pointer's.
    act(() => result.current.training.controls!.setHelp('pointer', false));
    expect(result.current.training.playerSpeech?.lines).toBe(said!.lines);
    rerender(props);
    expect(result.current.training.playerSpeech?.lines).toBe(said!.lines);
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    expect(result.current.training.playerSpeech).toBeNull();
    act(() => result.current.training.end());
    expect(result.current.training.playerSpeech).toBeNull();
  });

  it("gives the pointer the session's track, the shown tick with its fraction, and the world view's projection", async () => {
    const { result, engine } = render();
    const { pointer } = result.current.training;
    expect(pointer.getTrack()).toBeNull();
    expect(pointer.getDisplayedTick()).toBeNull();
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch'));
    await settle();
    expect(pointer.getTrack()).toMatchObject({ pointer: true });
    runToTick(engine, SEEK_TICK + 2);
    // Playing, Watch shows the fight itself; the render loop is a quarter of the way past its tick.
    expect(result.current.training.presentedFrame).toBeNull();
    tickProgress.set(SEEK_TICK + 2.25);
    expect(pointer.getDisplayedTick()).toBe(SEEK_TICK + 2.25);
    // Scrubbed back, it shows a recorded frame: its tick, whatever the live engine's.
    act(() => result.current.training.controls!.pause());
    act(() => result.current.training.controls!.seek(0));
    const shown = result.current.training.presentedFrame!.state.currentTick;
    expect(shown).toBeLessThan(engine.currentTick);
    tickProgress.set(shown + 0.5);
    expect(pointer.getDisplayedTick()).toBe(shown + 0.5);
    // Paused there while the render loop runs on: the frame's own tick completes, never the next.
    tickProgress.set(shown + 3);
    expect(Math.floor(pointer.getDisplayedTick()!)).toBe(shown);

    expect(pointer.resolve({ kind: 'tile', tile: [3, 4] })).toBeNull();
    act(() => result.current.training.onWorldToClientChange((x, y) => ({ x: x * 10, y: y * 10 })));
    expect(pointer.resolve({ kind: 'tile', tile: [3, 4] })).toEqual({ x: 35, y: 45 });
    const [npc] = engine.getState().npcs;
    expect(pointer.resolve({ kind: 'npc', actorId: npc.id })).not.toBeNull();
    act(() => result.current.training.onWorldToClientChange(null));
    expect(pointer.resolve({ kind: 'tile', tile: [3, 4] })).toBeNull();
    // The hover text and the game's tooltip come from the probe the game view publishes.
    expect(pointer.hoverTextAt({ x: 1, y: 2 })).toBeNull();
    expect(pointer.gameTooltipShowing()).toBe(false);
    const text = { lines: [{ spans: [{ text: 'Attack', color: '#fff' }] }] };
    act(() => result.current.training.onTooltipProbeChange({ textAt: () => text, showing: () => true }));
    expect(pointer.hoverTextAt({ x: 1, y: 2 })).toBe(text);
    expect(pointer.gameTooltipShowing()).toBe(true);
    act(() => result.current.training.onTooltipProbeChange(null));
    expect(pointer.gameTooltipShowing()).toBe(false);
    // A press on a tab shows that tab through the app's tab store.
    showGamePanelTab.mockClear();
    pointer.openPanel('prayer');
    expect(showGamePanelTab).toHaveBeenCalledExactlyOnceWith('prayer');
    // The same accessors for the app's lifetime.
    expect(result.current.training.pointer).toBe(pointer);
  });

  it('resolves NPCs in a drill on the state the app has published, not by asking the engine each frame', async () => {
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.start());
    const { pointer } = result.current.training;
    act(() => result.current.training.onWorldToClientChange((x, y) => ({ x: x * 10, y: y * 10 })));
    const published = result.current.sim.simulationState;
    const [npc] = published.npcs;
    const getState = vi.spyOn(engine, 'getState');
    const currentTick = vi.spyOn(engine, 'currentTick', 'get');
    expect(pointer.resolve({ kind: 'npc', actorId: npc.id })).toEqual({
      x: (npc.position[0] + npc.size / 2) * 10,
      y: (npc.position[1] + npc.size / 2) * 10,
    });
    // The displayed tick is the same snapshot's.
    tickProgress.set(published.currentTick + 0.5);
    expect(pointer.getDisplayedTick()).toBe(published.currentTick + 0.5);
    expect(getState).not.toHaveBeenCalled();
    expect(currentTick).not.toHaveBeenCalled();
  });

  it("holds the pointer's time inside the tell a Guided hold shows", async () => {
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.guided());
    await settle();
    act(() => result.current.training.controls!.start());
    runToTick(engine, 19);
    expect(result.current.training.view?.phase).toBe('holding');
    tickProgress.set(19 + 40);
    expect(Math.floor(result.current.training.pointer.getDisplayedTick()!)).toBe(19);
  });

  it("marks the Tech's static places only while the marked-tiles help is on", async () => {
    const { result } = render();
    act(() => result.current.training.startTech('yama-shadow-waves', 'solo'));
    await settle();
    expect(result.current.training.placeMarkers).toEqual([
      { x: 30, y: 36, color: '#FFD700', opacity: 0.9 },
      { x: expect.any(Number), y: 34, color: '#FF6BAE', opacity: 0.9, fillOpacity: 0.2 },
      { x: expect.any(Number), y: 34, color: '#FF6BAE', opacity: 0.9, fillOpacity: 0.2 },
    ]);
    act(() => result.current.training.controls!.setHelp('markedTiles', false));
    expect(result.current.training.placeMarkers).toEqual([]);
  });

  it.each(['east', 'west'])('draws the exact side preset while the P2 %s Boak lesson runs', async (side) => {
    const pack = getPresetById(`verzik_boak_p2_${side}`)!;
    const lesson = TECHS.find(({ id }) => id === `verzik-p2-boak-${side}`)!;
    const { result, rerender } = render();
    act(() => result.current.sim.setEngine(engineFor(lesson)));
    rerender({ ...props, settled: 'verzik' });
    act(() => result.current.training.startTech(lesson.id, 'solo'));
    await settle();
    expect(result.current.training.placeMarkers).toEqual(pack.markers);
    // The session freezes the view it publishes, never the preset the plugin shares.
    expect(Object.isFrozen(pack) || Object.isFrozen(pack.markers[0])).toBe(false);
    act(() => result.current.training.controls!.setHelp('markedTiles', false));
    expect(result.current.training.placeMarkers).toEqual([]);
  });

  it("draws each place with the Tech's label for it", () => {
    expect(
      lessonPlaceMarkers({
        places: [
          [1, 2],
          [3, 4],
        ],
        cuePlaces: [[3, 4]],
        placeLabels: ['1 · Start', '2'],
      }),
    ).toEqual([
      { x: 1, y: 2, color: '#FFD700', opacity: 0.9, label: '1 · Start' },
      { x: 3, y: 4, color: '#FF6BAE', opacity: 0.9, fillOpacity: 0.2, label: '2' },
    ]);
  });
});

describe('opening a Tech in each mode', () => {
  it.each([
    ['drill', 'solo', 'live'],
    ['guided', 'guided', 'live'],
    ['watch', 'watch', 'watching'],
    ['solo', 'solo', 'ready'],
  ] as const)("'%s' prepares once and lands in %s, %s", async (opening, mode, phase) => {
    const prepare = vi.spyOn(AppTrainingHost.prototype, 'prepare');
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, opening));
    await settle();
    expect(result.current.training.view).toMatchObject({ mode, phase });
    expect(prepare).toHaveBeenCalledTimes(1);
    if (opening === 'solo') {
      // Still held at ready until the learner's Start.
      runFrames(3);
      expect(engine.currentTick).toBe(SEEK_TICK);
    }
  });

  it('lets a newer start replace an older one before it starts: only the last runs', async () => {
    const { result } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'guided'));
    act(() => result.current.training.startTech(prayerSwitch.id, 'drill'));
    await settle();
    expect(result.current.training.view).toMatchObject({ mode: 'solo', phase: 'live' });
  });

  it('starts nothing once ended before the preparation finished', async () => {
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'drill'));
    act(() => result.current.training.end());
    await settle();
    expect(result.current.training).toMatchObject({ active: false, view: null });
    const tick = engine.currentTick;
    runFrames(3);
    expect(engine.currentTick).toBe(tick);
  });

  it('shows the error and keeps the clock held when the setup fails', async () => {
    vi.spyOn(AppTrainingHost.prototype, 'prepare').mockRejectedValue(new Error('no situation'));
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'guided'));
    await settle();
    expect(result.current.training.view).toMatchObject({
      mode: 'guided',
      phase: 'error',
      error: { detail: 'no situation' },
    });
    const tick = engine.currentTick;
    runFrames(3);
    expect(engine.currentTick).toBe(tick);
  });

  it('starts a Tech of another scene in its mode once that scene has settled', async () => {
    props = { ...props, settled: 'lobby' };
    const { result, rerender } = render();
    act(() => result.current.training.startTech(gazeCover.id, 'drill'));
    expect(props.enterEncounter).toHaveBeenCalledWith('duke');
    expect(result.current.training).toMatchObject({ pending: true, view: null });
    const duke = engineFor(gazeCover);
    act(() => result.current.sim.setEngine(duke));
    rerender({ ...props, settled: null });
    rerender({ ...props, settled: 'duke' });
    await settle();
    expect(result.current.training.view).toMatchObject({ mode: 'solo', phase: 'live' });
    runToTick(duke, gazeCover.situation.throughTick + 2);
    expect(result.current.training.view?.phase).toBe('live');
  });
});

describe('a launch under a setup filter', () => {
  const played = (prepare: { mock: { calls: unknown[][] } }) => prepare.mock.calls.map(([world]) => world);

  it('plays only worlds the filter keeps, for every preparation, until a new start', async () => {
    const prepare = vi.spyOn(AppTrainingHost.prototype, 'prepare');
    const { result } = render();
    act(() => result.current.training.startTech(walledSwitch.id, 'solo', { filter: onWall('west') }));
    await settle();
    act(() => result.current.training.controls!.guided());
    await settle();
    act(() => result.current.training.controls!.restart());
    await settle();
    act(() => result.current.training.controls!.solo());
    await settle();
    expect(new Set(played(prepare))).toEqual(new Set([techVariation(walledSwitch, 2)]));
    expect(played(prepare).length).toBeGreaterThanOrEqual(3);
    // The marked tiles are the shown world's set alone.
    expect(result.current.training.view?.markers).toEqual(WEST_TILE);
    expect(result.current.training.placeMarkers).toEqual([
      { x: 30, y: 36, color: '#FFD700', opacity: 0.9, label: 'West tile' },
    ]);
    // A new start without the filter plays the example's usual wall again, either of its worlds.
    prepare.mockClear();
    // The default pick draws 1 of two: an East world the last launch excluded.
    const draws = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      (array as Uint32Array)[0] = 1;
      return array;
    });
    act(() => result.current.training.startTech(walledSwitch.id, 'solo'));
    await settle();
    expect(played(prepare)).toEqual([techVariation(walledSwitch, 1)]);
    draws.mockRestore();
  });

  it('plays the wall of the example last shown in a later Guided or Drill start, until a filter says otherwise', async () => {
    const prepare = vi.spyOn(AppTrainingHost.prototype, 'prepare');
    const { result } = render();
    const start = async (...args: Parameters<typeof result.current.training.startTech>) => {
      act(() => result.current.training.startTech(...args));
      await settle();
    };
    /** The walls and worlds dealt by many starts and retries, by the default pick. */
    const dealt = async (mode: 'guided' | 'drill', filter?: ActiveSetupFilter) => {
      prepare.mockClear();
      for (let launch = 0; launch < 5; launch++) {
        await start(walledSwitch.id, mode, filter && { filter });
        for (let retry = 0; retry < 8; retry++) {
          act(() => result.current.training.controls!.restart());
          await settle();
        }
      }
      return new Set(prepare.mock.calls.map(([world]) => world.variation));
    };
    // No example shown yet: the wall Watch would open on.
    expect(await dealt('drill')).toEqual(new Set([0, 1]));
    // West's example shown, then ended: its session is gone, its wall is not.
    await start(walledSwitch.id, 'preview', { watch: 'open', variation: 2 });
    act(() => result.current.training.endPreview());
    expect(await dealt('guided')).toEqual(new Set([2]));
    expect(await dealt('drill')).toEqual(new Set([2]));
    // The example the learner launched from wins over the one last shown.
    prepare.mockClear();
    await start(walledSwitch.id, 'drill', { variation: 0 });
    for (let retry = 0; retry < 12; retry++) {
      act(() => result.current.training.controls!.restart());
      await settle();
    }
    expect(new Set(prepare.mock.calls.map(([world]) => world.variation))).toEqual(new Set([0, 1]));
    // The filter wins over it, one wall or both.
    expect(await dealt('drill', onWall('east'))).toEqual(new Set([0, 1]));
    expect(await dealt('guided', onWall(EVERY_SETUP))).toEqual(new Set([0, 1, 2]));
    // A world asked for inside the session counts as shown too.
    act(() => result.current.training.controls!.openExample(1));
    await settle();
    expect(await dealt('drill')).toEqual(new Set([0, 1]));
    // Each lesson has its own.
    await start(eastOnly.id, 'guided');
    expect(result.current.training.view?.phase).not.toBe('error');
  }, 30000);

  it('plays the wall of an example chosen while its encounter still loads', async () => {
    const prepare = vi.spyOn(AppTrainingHost.prototype, 'prepare');
    props = { ...props, settled: 'lobby' };
    const { result, rerender } = render();
    act(() => result.current.training.startTech(walledSwitch.id, 'preview', { watch: 'open', variation: 2 }));
    act(() => result.current.training.startTech(walledSwitch.id, 'drill'));
    rerender({ ...props, settled: null });
    rerender({ ...props, settled: prayerSwitch.situation.encounter });
    await settle();
    expect(new Set(played(prepare))).toEqual(new Set([techVariation(walledSwitch, 2)]));
  });

  it('says a world was set up for each opening and attempt, never for a scrub, a play from a seek or Review', async () => {
    const { result } = render();
    const opening = () => result.current.training.lessonOpening;
    expect(opening()).toBeNull();
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open' }));
    await settle();
    const example = opening();
    expect(example?.encounter).toEqual(result.current.sim.simulationState.encounter);
    act(() => result.current.training.controls!.seek(4));
    act(() => result.current.training.controls!.play());
    await settle();
    runFrames(2);
    act(() => result.current.training.controls!.replay());
    await settle();
    expect(opening()).toBe(example);
    act(() => result.current.training.controls!.startDrill());
    await settle();
    const drill = opening();
    expect(drill).not.toBe(example);
    for (let frame = 0; result.current.training.view?.phase !== 'verdict'; frame++) {
      expect(frame).toBeLessThan(100);
      runFrames(1);
    }
    expect(result.current.training.reviewedWorld).toBeNull();
    act(() => result.current.training.controls!.review());
    act(() => result.current.training.controls!.seek(0));
    // Review's world is its own, shown only while it is open.
    expect(result.current.training.reviewedWorld).toBe(result.current.training.presentedFrame?.state);
    act(() => result.current.training.controls!.closeReview());
    expect(result.current.training.reviewedWorld).toBeNull();
    expect(opening()).toBe(drill);
    act(() => result.current.training.controls!.restart());
    await settle();
    expect(opening()).not.toBe(drill);
  });

  it('refuses a filter the course does not declare, or one no world is on, leaving what runs as it was', async () => {
    const { result } = render();
    act(() => result.current.training.startTech(walledSwitch.id, 'solo'));
    await settle();
    const running = result.current.training.view;
    const before = vi.mocked(props.onBeforeStart).mock.calls.length;
    for (const [techId, options, expected] of [
      [walledSwitch.id, { filter: onWall('north') }, "got 'north'"],
      [eastOnly.id, { filter: onWall('west') }, "expected a world on 'west', but none of its worlds is"],
      [walledSwitch.id, { filter: onWall('west'), variation: 0 }, 'world 0 is not one the launch may show'],
    ] as const) {
      expect(() => act(() => result.current.training.startTech(techId, 'watch', options))).toThrow(expected);
    }
    await settle();
    expect(result.current.training.view).toBe(running);
    expect(props.onBeforeStart).toHaveBeenCalledTimes(before);
    expect(props.enterEncounter).not.toHaveBeenCalled();
  });

  it('lets no earlier launch through when the filter changes while a preparation is pending', async () => {
    const prepare = vi.spyOn(AppTrainingHost.prototype, 'prepare');
    const { result } = render();
    act(() => {
      result.current.training.startTech(walledSwitch.id, 'drill', { filter: onWall('east') });
      result.current.training.startTech(walledSwitch.id, 'drill', { filter: onWall('west') });
    });
    await settle();
    expect(new Set(played(prepare))).toEqual(new Set([techVariation(walledSwitch, 2)]));
    expect(result.current.training.view).toMatchObject({ mode: 'solo', phase: 'live', markers: WEST_TILE });
  });

  it('lets no earlier launch through when the filter changes while its encounter loads', async () => {
    const prepare = vi.spyOn(AppTrainingHost.prototype, 'prepare');
    props = { ...props, settled: 'lobby' };
    const { result, rerender } = render();
    act(() => result.current.training.startTech(walledSwitch.id, 'drill', { filter: onWall('east') }));
    act(() => result.current.training.startTech(walledSwitch.id, 'drill', { filter: onWall('west') }));
    expect(result.current.training).toMatchObject({ pending: true, view: null });
    rerender({ ...props, settled: null });
    rerender({ ...props, settled: prayerSwitch.situation.encounter });
    await settle();
    expect(new Set(played(prepare))).toEqual(new Set([techVariation(walledSwitch, 2)]));
    expect(result.current.training.view).toMatchObject({ mode: 'solo', markers: WEST_TILE });
  });
});

describe("a lesson's practice path", () => {
  it('is selected by a deliberate Guided or Drill start of a step on it, never by Watch or a drill', async () => {
    const { result } = render();
    expect(loadPracticePath()).toBeNull();
    act(() => result.current.training.startTech('yama-mage-waves', 'watch'));
    await settle();
    expect(loadPracticePath()).toBeNull();
    act(() => result.current.training.startTech('yama-mage-crash', 'guided'));
    await settle();
    expect(result.current.training.view?.phase).not.toBe('error');
    const path = { courseId: 'yama_p3', rootTechId: 'yama-mage-prayers' };
    expect(loadPracticePath()).toEqual(path);
    // A drill a step links to (`practicedIn`), practiced from its own row, keeps the path.
    act(() => result.current.training.startTech('yama-crash-read', 'drill'));
    await settle();
    expect(result.current.training.view?.phase).not.toBe('error');
    expect(loadPracticePath()).toEqual(path);
    // Another path's step, started in a Drill, selects that path.
    act(() => result.current.training.startTech('yama-melee-step-out', 'solo'));
    await settle();
    expect(loadPracticePath()).toEqual({ courseId: 'yama_p3', rootTechId: 'yama-melee-step-out' });
    expect(result.current.training.view?.next).toMatchObject({ courseId: 'yama_p3' });
  });

  it("gives the Lessons surface the practice path's next step and last miss, and nothing without a path", async () => {
    // A miss with no path stored: nothing to continue, and no last miss.
    const yama = TECHS.find((tech) => tech.id === 'yama-mage-prayers')!;
    recordSoloVerdict({ techId: yama.id, goalVersion: yama.goalVersion, passed: false, reason: 'Too late.' });
    expect(loadPracticePath()).toBeNull();
    expect(coursePractice()).toEqual({ next: null, lastMiss: null });

    // With a path, both come from it: its course's next step, its own last miss.
    const olm = TECHS.find((tech) => tech.id === 'olm-mage-drag')!;
    const olmCourse = trainingCourseForEncounterKind(olm.situation.encounter)!;
    recordPracticeStart({ courseId: olmCourse.id, rootTechId: olm.id });
    recordSoloVerdict({ techId: olm.id, goalVersion: olm.goalVersion, passed: false, reason: 'Wrong side.' });
    const standing = coursePractice();
    expect(standing).toEqual({
      next: expect.objectContaining({ courseId: olmCourse.id }),
      lastMiss: { techId: olm.id, title: olm.title, reason: 'Wrong side.' },
    });

    // Previewing another course's lesson moves neither.
    const { result } = render();
    act(() => result.current.training.startTech(yama.id, 'preview', { watch: 'open' }));
    await settle();
    expect(result.current.training.previewing).toBe(true);
    expect(loadPracticePath()).toEqual({ courseId: olmCourse.id, rootTechId: olm.id });
    expect(coursePractice()).toEqual(standing);
  });

  it("opens Next's lesson on its held example, starting no practice", async () => {
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch', { watch: 'open' }));
    await settle();
    expect(result.current.training.view).toMatchObject({ mode: 'watch', watch: { state: 'opening' } });
    runFrames(3);
    expect(engine.currentTick).toBe(SEEK_TICK);
  });
});

describe('Review when the lesson is left', () => {
  it.each([
    'another lesson',
    'unmount',
  ] as const)('ends the session under Review on %s, and the miss stays recorded once', async (how) => {
    const { result, engine, unmount } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'drill'));
    await settle();
    for (let guard = 0; result.current.training.view?.phase !== 'verdict' && guard < 20; guard++) runFrames(1);
    expect(result.current.training.view?.latestJudged).toMatchObject({ unit: 1, outcome: 'miss' });
    const once = loadTechProgress(prayerSwitch.id, 1);
    expect(once).toMatchObject({ attempts: 1, lastResult: { outcome: 'miss' } });
    const exit = vi.spyOn(TrainingSession.prototype, 'exit');
    act(() => result.current.training.controls!.review());
    expect(result.current.training.view?.mode).toBe('review');
    const tick = engine.currentTick;
    runFrames(3);
    expect(engine.currentTick).toBe(tick);
    if (how === 'unmount') unmount();
    else {
      act(() => result.current.training.startTech(waveLane.id, 'solo'));
      await settle();
      expect(result.current.training.view).toMatchObject({ techId: waveLane.id, mode: 'solo', reviewReturn: null });
    }
    expect(exit).toHaveBeenCalledTimes(1);
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual(once);
  });
});

describe('the way back from offered practice', () => {
  /** Drills the walled switch on West, then takes up the practice its miss offers. */
  async function detour(mode: 'watch' | 'guided' | 'drill' | 'preview' = 'drill', from: 'guided' | 'drill' = 'drill') {
    const { result } = render();
    const training = () => result.current.training;
    const start = async (...args: Parameters<ReturnType<typeof training>['startTech']>) => {
      act(() => training().startTech(...args));
      await settle();
    };
    await start(walledSwitch.id, from, { variation: 2 });
    expect(training().returnTo).toBeNull();
    await start(offeredSwitch.id, mode, { offered: true, filter: onWall('west') });
    return { training, start };
  }
  const HOME = {
    techId: walledSwitch.id,
    title: walledSwitch.title,
    mode: 'drill',
    variation: 2,
    setup: 'West wall',
  };

  it.each(['watch', 'guided', 'drill', 'preview'] as const)('is kept when the practice opens in %s', async (mode) => {
    const { training } = await detour(mode);
    expect(training().runningTechId).toBe(offeredSwitch.id);
    expect(training().returnTo).toEqual(HOME);
  });
  it('goes back to Guided where Guided was left, and to both walls where both were mixed', async () => {
    const guided = await detour('drill', 'guided');
    expect(guided.training().returnTo).toMatchObject({ mode: 'guided', setup: 'West wall' });
    await guided.start(walledSwitch.id, 'drill', { filter: onWall(EVERY_SETUP) });
    await guided.start(offeredSwitch.id, 'drill', { offered: true });
    expect(guided.training().returnTo).toMatchObject({ filter: onWall(EVERY_SETUP), setup: 'Both walls' });
  });
  it('outlives retries, a miss, mode changes and starting the practice again', async () => {
    const { training, start } = await detour();
    const kept = training().returnTo;
    act(() => training().controls!.restart());
    await settle();
    expect(training().returnTo).toBe(kept);
    // Nothing prayed against the hit: a miss.
    for (let guard = 0; training().view?.latestJudged == null && guard < 30; guard++) runFrames(1);
    expect(training().view?.latestJudged).toMatchObject({ outcome: 'miss', setup: 'west' });
    expect(training().returnTo).toBe(kept);
    for (const switchMode of ['watch', 'startGuided', 'startDrill'] as const) {
      act(() => training().controls![switchMode]());
      await settle();
      expect(training().returnTo, switchMode).toBe(kept);
    }
    // Chosen again in the chooser: another session of the same practice.
    const session = training().sessionId;
    await start(offeredSwitch.id, 'guided');
    expect(training().sessionId).not.toBe(session);
    expect(training().returnTo).toBe(kept);
  });
  it('stays the first run’s through practice offered inside the practice, never a chain', async () => {
    const { training, start } = await detour();
    await start(furtherSwitch.id, 'watch', { offered: true });
    expect(training().returnTo).toEqual(HOME);
  });
  it('is spent once taken, on the same mode and wall, and by a practice that offers the way back itself', async () => {
    const { training, start } = await detour();
    const { techId, mode, variation } = training().returnTo!;
    await start(techId, mode, { variation });
    expect(training()).toMatchObject({ runningTechId: walledSwitch.id, returnTo: null });
    expect(training().view?.mode).toBe('solo');
    expect(training().view?.markers).toBe(WEST_TILE);
    await start(offeredSwitch.id, 'drill', { offered: true });
    await start(walledSwitch.id, 'drill', { offered: true });
    expect(training().returnTo).toBeNull();
    // Nor does it come back with the practice, started for itself.
    await start(offeredSwitch.id, 'drill');
    expect(training().returnTo).toBeNull();
  });
  it('ends with any other lesson started, but not with an example only looked at', async () => {
    const { training, start } = await detour('preview');
    await start(prayerSwitch.id, 'preview', { watch: 'open' });
    expect(training().returnTo).toBeNull();
    await start(offeredSwitch.id, 'drill');
    expect(training().returnTo).toEqual(HOME);
    await start(prayerSwitch.id, 'drill');
    await start(offeredSwitch.id, 'drill');
    expect(training().returnTo).toBeNull();
  });
  it.each(['exit', 'end'] as const)('ends with training, by %s', async (how) => {
    const { training, start } = await detour();
    act(() => (how === 'exit' ? training().controls!.exit() : training().end()));
    expect(training()).toMatchObject({ active: false, returnTo: null });
    await start(offeredSwitch.id, 'drill');
    expect(training().returnTo).toBeNull();
  });
  it('offers nothing that only goes where the way back does', async () => {
    const { training } = await detour();
    const miss = (...techIds: string[]) =>
      ({ practice: techIds.map((techId) => ({ check: 'hit', techId })), setup: 'west' }) as unknown as ResultReceipt;
    const offers = training().offersFor(miss(walledSwitch.id, furtherSwitch.id));
    expect(offers).toEqual([{ techId: furtherSwitch.id, title: furtherSwitch.title, checks: ['hit'], setup: 'west' }]);
  });
});

describe('a preview beside the Training menu', () => {
  it('plays at once from its held opening, with no second Play, and endPreview leaves training as end does', async () => {
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview'));
    await settle();
    expect(result.current.training).toMatchObject({ previewing: true, runningTechId: prayerSwitch.id });
    expect(result.current.training.view).toMatchObject({ mode: 'watch', preview: true, watch: { state: 'playing' } });
    expect(engine.currentTick).toBe(SEEK_TICK);
    runToTick(engine, SEEK_TICK + 2);
    act(() => result.current.training.endPreview());
    expect(result.current.training).toMatchObject({ active: false, previewing: false, view: null });
  });

  it("opens on the example's held opening when asked, and plays only when played", async () => {
    const { result, engine } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open', variation: 0 }));
    await settle();
    expect(result.current.training).toMatchObject({ previewing: true });
    expect(result.current.training.view).toMatchObject({ preview: true, watch: { state: 'opening', variation: 0 } });
    runFrames(3);
    expect(engine.currentTick).toBe(SEEK_TICK);
    act(() => result.current.training.controls!.watch(0));
    expect(result.current.training.view?.watch?.state).toBe('playing');
    runToTick(engine, SEEK_TICK + 2);
  });

  it('opens the world asked for', async () => {
    const { result } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { variation: 0 }));
    await settle();
    expect(result.current.training.view?.watch).toMatchObject({ state: 'playing', variation: 0 });
  });

  it('leaves a start that replaced the preview alone, the start made first in the same handler', async () => {
    const { result } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview'));
    await settle();
    act(() => {
      result.current.training.startTech(prayerSwitch.id, 'drill');
      result.current.training.endPreview();
    });
    await settle();
    expect(result.current.training).toMatchObject({ active: true, previewing: false });
    expect(result.current.training.view).toMatchObject({ mode: 'solo', phase: 'live', preview: false });
  });

  it('drops a pending preview of another scene, but not a pending start that replaced it', () => {
    props = { ...props, settled: 'lobby' };
    const { result } = render();
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview'));
    expect(result.current.training).toMatchObject({ pending: true, previewing: true });
    act(() => {
      result.current.training.startTech(prayerSwitch.id, 'guided');
      result.current.training.endPreview();
    });
    expect(result.current.training).toMatchObject({ pending: true, previewing: false });
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview'));
    act(() => result.current.training.endPreview());
    expect(result.current.training).toMatchObject({ pending: false, active: false });
  });
});

describe('the controls façade', () => {
  it('passes the start intents and Review by receipt through to the session, arguments included', async () => {
    const { result } = render();
    await startSolo(result);
    const controls = result.current.training.controls!;
    const startDrill = vi.spyOn(TrainingSession.prototype, 'startDrill');
    const startGuided = vi.spyOn(TrainingSession.prototype, 'startGuided');
    const review = vi.spyOn(TrainingSession.prototype, 'review');
    const canReview = vi.spyOn(TrainingSession.prototype, 'canReview');
    act(() => controls.startGuided());
    act(() => controls.startDrill());
    expect(startGuided).toHaveBeenCalledTimes(1);
    expect(startDrill).toHaveBeenCalledTimes(1);
    // A receipt that does not exist is not reviewable, and Review by it does nothing.
    expect(controls.canReview(7)).toBe(false);
    expect(canReview).toHaveBeenCalledWith(7);
    act(() => controls.review(7));
    expect(review).toHaveBeenLastCalledWith(7);
    act(() => controls.review());
    expect(review).toHaveBeenLastCalledWith(undefined);
    const closeReview = vi.spyOn(TrainingSession.prototype, 'closeReview');
    act(() => controls.closeReview());
    expect(closeReview).toHaveBeenCalledTimes(1);
    await settle();
    // The last intent wins: Drill, started once.
    expect(result.current.training.view).toMatchObject({ mode: 'solo', phase: 'live' });
    const retryUnaided = vi.spyOn(TrainingSession.prototype, 'retryUnaided');
    act(() => controls.retryUnaided());
    expect(retryUnaided).toHaveBeenCalledTimes(1);
    await settle();
    expect(result.current.training.view).toMatchObject({
      mode: 'solo',
      phase: 'live',
      help: { ghost: false, drillStepMarkers: false },
    });
  });

  it("passes Watch's two entries through with the world asked for", async () => {
    const { result } = render();
    await startSolo(result);
    const controls = result.current.training.controls!;
    const watch = vi.spyOn(TrainingSession.prototype, 'watch');
    const openExample = vi.spyOn(TrainingSession.prototype, 'openExample');
    act(() => controls.openExample(0));
    expect(openExample).toHaveBeenLastCalledWith(0, undefined);
    await settle();
    expect(result.current.training.view).toMatchObject({ mode: 'watch', watch: { state: 'opening' } });
    act(() => controls.watch());
    expect(watch).toHaveBeenLastCalledWith(undefined);
    expect(result.current.training.view?.watch?.state).toBe('playing');
  });
});

describe('restart and the clock while training holds the run', () => {
  it('routes the restart shortcut and the restart controls to the drill, then back to the fight', async () => {
    // As App holds replay practice while any tutorial or drill chrome shows.
    const practiceHeld = { current: true };
    const { result, engine } = render({ replayPracticeHeld: practiceHeld });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 2);
    act(() => result.current.sim.handleRestartShortcut());
    await settle();
    expect(result.current.training.view?.phase).toBe('live');
    expect(engine.currentTick).toBe(SEEK_TICK);
    runToTick(engine, SEEK_TICK + 1);
    act(() => result.current.sim.handleReset());
    await settle();
    expect(engine.currentTick).toBe(SEEK_TICK);

    act(() => result.current.training.controls!.exit());
    practiceHeld.current = false;
    act(() => result.current.sim.handleIntroComplete());
    const attempt = result.current.sim.runAttempt;
    act(() => result.current.sim.handleRestartShortcut());
    expect(result.current.sim.runAttempt).toBe(attempt + 1);
  });

  it('plays and steps Watch with auto-advance off, then leaves the player stepping by hand', async () => {
    const { result, engine } = render({ autoAdvance: false });
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch'));
    await settle();
    expect(result.current.training.view?.phase).toBe('watching');
    runToTick(engine, SEEK_TICK + 2);
    act(() => result.current.training.controls!.pause());
    runFrames(2);
    expect(engine.currentTick).toBe(SEEK_TICK + 2);
    // A step shows the next frame, already replayed: the fight does not move.
    act(() => result.current.training.controls!.step(1));
    runFrames(2);
    expect(engine.currentTick).toBe(SEEK_TICK + 2);
    expect(result.current.training.view?.transport).toMatchObject({ position: 3, playing: false });
    expect(result.current.training.presentedFrame?.state.currentTick).toBe(SEEK_TICK + 3);
    act(() => result.current.training.controls!.step(-1));
    expect(result.current.training.presentedFrame).toBeNull();
    act(() => result.current.training.controls!.play());
    runToTick(engine, SEEK_TICK + 3);

    act(() => result.current.training.controls!.exit());
    expect(result.current.sim.clockAutoAdvances).toBe(false);
    act(() => result.current.sim.handleIntroComplete());
    const tick = engine.currentTick;
    runFrames(3);
    expect(engine.currentTick).toBe(tick);
  });
});

describe("Solo on the player's own clock (auto-advance off)", () => {
  /** App's arrangement: the viewport steps the fight by hand unless the clock runs by itself. */
  function useWithViewport(harness: HarnessProps) {
    const { sim, training } = useHarness(harness);
    const [armedSpell, setArmedSpell] = useState<string | null>(null);
    const viewport = useViewportInteraction({
      autoAdvance: sim.clockAutoAdvances,
      graphicsHeld: false,
      engineRef: sim.engineRef,
      dispatchInput: sim.dispatchInput,
      onEnterEncounter: vi.fn(),
      onSelectLobbyEncounter: vi.fn(),
      replay: sim.replay,
      getReplayUiState: harness.wiring.getReplayUiState,
      sceneState: harness.wiring.sceneState,
      publishEngineState: sim.publishEngineState,
      setSimulationState: sim.setSimulationState,
      setTargetTile: sim.setTargetTile,
      simulationState: sim.simulationState,
      targetTileRef: sim.targetTileRef,
      armedSpell,
      setArmedSpell,
      previewTargetTile: sim.previewTargetTile,
      isLearnerInputBlocked: sim.isLearnerInputBlocked,
      tickMayRun: sim.tickMayRun,
      admitLearnerIntent: sim.admitLearnerIntent,
      presentationAttempt: sim.presentationAttempt,
      getPresentationAttempt: sim.getPresentationAttempt,
    });
    return { sim, training, viewport, armedSpell };
  }

  function renderManual(tech = prayerSwitch) {
    props = { ...props, wiring: { ...props.wiring, autoAdvance: false } };
    const view = renderHook(useWithViewport, { initialProps: props });
    const engine = engineFor(tech);
    act(() => view.result.current.sim.setEngine(engine));
    return { ...view, engine };
  }

  /** A click on the player's own tile: a manual step when the clock does not run by itself. */
  function click(result: { current: ReturnType<typeof useWithViewport> }, engine: SimulationEngine): void {
    const [x, y] = engine.getState().playerPosition;
    act(() => result.current.viewport.handleTileClick([x, y]));
  }

  it('releases the first Start to manual stepping, and each stepped tick reaches the judge once', async () => {
    const observed: number[] = [];
    const observe = TechJudge.prototype.observe;
    vi.spyOn(TechJudge.prototype, 'observe').mockImplementation(function (this: TechJudge, sample) {
      observed.push(sample.tick);
      return observe.call(this, sample);
    });
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    expect(result.current.training.view?.phase).toBe('ready');
    // Held while ready: a click neither steps nor reaches the fight.
    click(result, engine);
    expect(engine.currentTick).toBe(SEEK_TICK);

    act(() => result.current.training.controls!.start());
    expect(result.current.sim.clockAutoAdvances).toBe(false);
    runFrames(3);
    expect(engine.currentTick).toBe(SEEK_TICK);
    // A prayer click goes through: input is allowed while live.
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    for (let step = 1; step <= 3; step++) {
      click(result, engine);
      await settle();
      expect(engine.currentTick).toBe(SEEK_TICK + step);
      expect(result.current.training.view?.tick).toBe(SEEK_TICK + step);
    }
    expect(observed.filter((tick) => tick > SEEK_TICK)).toEqual([19, 20, 21]);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
  });

  it('re-arms after the verdict delay to a fight the learner steps again', async () => {
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.start());
    for (let step = 0; step < 3; step++) click(result, engine);
    await settle();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // The unprayed hit on 22 is a miss; the attempt closes a few steps on.
      for (let step = 0; step < 10 && result.current.training.view?.phase !== 'verdict'; step++) click(result, engine);
      expect(result.current.training.view).toMatchObject({
        phase: 'verdict',
        lastVerdict: { passed: false, tick: 22 },
      });
      // The fight runs on, stepped by hand, while the verdict shows.
      const shownAt = engine.currentTick;
      click(result, engine);
      expect(engine.currentTick).toBe(shownAt + 1);
      // After a miss the wait is long enough to read why.
      const wait = result.current.training.view!.verdictWaitMs!;
      expect(wait).toBeGreaterThan(REARM_DELAY_MS);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(wait);
      });
    } finally {
      vi.useRealTimers();
    }
    await settle();
    expect(result.current.training.view).toMatchObject({ phase: 'live', tick: SEEK_TICK });
    expect(engine.currentTick).toBe(SEEK_TICK);
    runFrames(3);
    expect(engine.currentTick).toBe(SEEK_TICK);
    click(result, engine);
    expect(engine.currentTick).toBe(SEEK_TICK + 1);
  });

  it('keeps judging open-ended practice as the learner steps', async () => {
    const { result, engine } = renderManual(waveLane);
    act(() => result.current.training.startTech(waveLane.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.start());
    runFrames(3);
    expect(engine.currentTick).toBe(97);
    for (let step = 0; step < 4; step++) click(result, engine);
    await settle();
    // The idle group's first wave hits on 101; play goes on.
    expect(result.current.training.view).toMatchObject({
      phase: 'live',
      tick: 101,
      lastVerdict: { passed: false, tick: 101, cycle: 1 },
    });
    for (let step = 0; step < 3; step++) click(result, engine);
    await settle();
    expect(result.current.training.view).toMatchObject({ phase: 'live', tick: 104 });
  });

  it('plays Watch by itself, then hands back to a Solo the learner steps', async () => {
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch'));
    await settle();
    expect(result.current.sim.clockAutoAdvances).toBe(true);
    runToTick(engine, SEEK_TICK + 2);

    act(() => result.current.training.controls!.solo());
    await settle();
    expect(result.current.training.view).toMatchObject({ mode: 'solo', phase: 'ready' });
    act(() => result.current.training.controls!.start());
    expect(result.current.sim.clockAutoAdvances).toBe(false);
    runFrames(3);
    expect(engine.currentTick).toBe(SEEK_TICK);
    click(result, engine);
    expect(engine.currentTick).toBe(SEEK_TICK + 1);
  });

  it('lets no self-paced tick slip in once the clock is handed back, before React re-renders', async () => {
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch'));
    await settle();
    runToTick(engine, SEEK_TICK + 1);
    act(() => result.current.training.controls!.pause());
    // The release a Solo attempt makes, outside any render: the Watch loop is still mounted.
    result.current.sim.training.setClockHeld(false, 'player');
    nowMs += 1200;
    const queued = [...frames.values()];
    frames.clear();
    for (const callback of queued) callback(nowMs);
    expect(engine.currentTick).toBe(SEEK_TICK + 1);
  });

  it("lets no self-paced tick slip in once training releases the run to the player's clock", async () => {
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch'));
    await settle();
    runToTick(engine, SEEK_TICK + 1);
    // Training lets go mid-demonstration, outside any render: the Watch loop is still mounted.
    result.current.sim.training.release();
    nowMs += 1200;
    const queued = [...frames.values()];
    frames.clear();
    for (const callback of queued) callback(nowMs);
    expect(engine.currentTick).toBe(SEEK_TICK + 1);
  });

  it('drops an armed spell and refuses a click rendered against the drill once training lets go', async () => {
    const { result, engine } = renderManual();
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    act(() => result.current.viewport.armSpell('Ice Barrage'));
    expect(result.current.armedSpell).toBe('Ice Barrage');
    const stale = result.current.viewport.handleTileClick;

    act(() => result.current.training.controls!.exit());
    expect(result.current.armedSpell).toBeNull();
    act(() => result.current.sim.handleIntroComplete());
    const [x, y] = engine.getState().playerPosition;
    const tick = engine.currentTick;
    act(() => stale([x, y]));
    expect(engine.currentTick).toBe(tick);
    // The player's own clicks step the restored fight.
    act(() => result.current.viewport.handleTileClick([x, y]));
    expect(engine.currentTick).toBe(tick + 1);
  });

  it.each(['fight', 'lobby'])('leaves a finished Drill for the %s without a training restart', async (destination) => {
    const { result, engine, rerender } = renderManual();
    act(() => result.current.training.startTech(shortFight.id, 'drill'));
    await settle();
    for (let n = 0; n < 10 && !result.current.training.view?.awaitsRestart; n++) click(result, engine);
    expect(result.current.training.view?.awaitsRestart).toBe(true);
    const finishedTick = engine.currentTick;
    if (destination === 'fight') {
      act(() => result.current.training.controls!.exit());
      expect(engine.currentTick).toBe(0);
      expect(engine.getRunConfig().bootstrap?.mechanicsConfig).toMatchObject(PLAYER_MECHANICS);
    } else {
      rerender({ ...props, settled: 'lobby' });
      expect(engine.currentTick).toBe(finishedTick);
    }
    expect(result.current.training.active).toBe(false);
    expect(engine.isTutorialPaused()).toBe(false);
  });

  it('shows the pause overhead at the decision but not when the same Guided fight rests at its end', async () => {
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(shortFight.id, 'guided'));
    await settle();
    click(result, engine);
    expect(result.current.training.playerSpeech?.lines[0].text).toBe('Guided: paused');
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    await settle();
    for (let n = 0; n < 10 && !result.current.training.view?.awaitsRestart; n++) click(result, engine);
    expect(result.current.training.view?.awaitsRestart).toBe(true);
    expect(result.current.training.playerSpeech).toBeNull();
  });

  it('gives the Tick Counter the lesson’s count in Guided, still while it holds, and in a drill', async () => {
    const { result, engine } = renderManual();
    const shown = () => result.current.training.tickCounterNumber;
    for (const mode of ['guided', 'drill'] as const) {
      act(() => result.current.training.startTech(countedSwitch.id, mode));
      await settle();
      expect(shown(), mode).toEqual({ value: null, max: 4 });
      click(result, engine);
      expect(engine.currentTick).toBe(19);
      expect(shown(), mode).toEqual({ value: 1, max: 4 });
      if (mode === 'guided') {
        const held = shown();
        // The line is the pause label alone, as in a lesson with no count.
        expect(result.current.training.playerSpeech).toBe(GUIDED_PAUSE_SPEECH);
        act(() => result.current.training.controls!.setHelp('pointer', false));
        expect(shown()).toBe(held);
        act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
        await settle();
      }
      click(result, engine);
      expect(shown(), mode).toEqual({ value: 2, max: 4 });
      expect(result.current.training.playerSpeech).toBeNull();
    }
    expect(result.current.training.view?.assisted).toBe(false);
  });

  it('gives it from the moment a mode starts until the lesson ends, and nothing for a lesson without one', async () => {
    const { result } = render();
    const shown = () => result.current.training.tickCounterNumber;
    expect(shown()).toBeUndefined();
    for (const mode of ['watch', 'preview', 'guided', 'drill'] as const) {
      act(() => result.current.training.startTech(countedSwitch.id, mode));
      // Still being set up, with no number to show.
      expect(shown(), mode).toEqual({ value: null, max: 4 });
      await settle();
      act(() => result.current.training.end());
      expect(shown(), mode).toBeUndefined();
    }
    act(() => result.current.training.startTech(prayerSwitch.id, 'watch'));
    await settle();
    expect(shown()).toBeUndefined();
  });

  it('holds Guided on the tell with no step, takes the answer unstepped, then steps on at the player pace', async () => {
    const { result, engine } = renderManual(waveLane);
    act(() => result.current.training.startTech(waveLane.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.guided());
    await settle();
    act(() => result.current.training.controls!.start());
    expect(result.current.sim.clockAutoAdvances).toBe(false);
    // Between beats the learner steps the fight; the first wave's tell shows on 99.
    click(result, engine);
    click(result, engine);
    await settle();
    expect(engine.currentTick).toBe(99);
    expect(result.current.training.view).toMatchObject({ mode: 'guided', phase: 'holding' });
    const paused = result.current.training.playerSpeech;
    expect(paused?.lines.map((l) => l.text)).toEqual(['Guided: paused']);
    act(() => {
      result.current.training.controls!.setHelp('pointer', false);
      result.current.training.controls!.setHelp('ghost', false);
    });
    expect(result.current.training.playerSpeech).toBe(paused);
    const home = engine.getState().playerPosition;

    // Held: a click on the wrong tile neither walks nor steps.
    click(result, engine);
    expect(engine.currentTick).toBe(99);
    expect(result.current.training.view?.guided?.hold?.wrong).toMatch(/^Not that tile\./);
    expect(result.current.training.playerSpeech).toBe(paused);
    expect(result.current.sim.targetTileRef.current).toEqual(home);

    // The right tile with Ctrl held is not the example's click (it would walk, not run): refused, named.
    act(() => result.current.viewport.handleTileClick([30, 38], true));
    expect(result.current.training.view?.guided?.hold?.wrong).toMatch(/\bCtrl\b/);
    expect(result.current.sim.targetTileRef.current).toEqual(home);
    expect(engine.currentTick).toBe(99);

    // The answer is taken as clicked, and still no step: the fight is held when it lands.
    act(() => result.current.viewport.handleTileClick([30, 38]));
    expect(result.current.sim.targetTileRef.current).toEqual([30, 38]);
    expect(engine.currentTick).toBe(99);
    await settle();
    expect(result.current.training.view?.phase).toBe('live');
    expect(engine.currentTick).toBe(99);
    expect(result.current.training.playerSpeech).toBeNull();

    // Released at the player's pace: the same click again is no second answer, but it is the step.
    act(() => result.current.viewport.handleTileClick([30, 38]));
    expect(engine.currentTick).toBe(100);
    // The take's own click: [30, 38] on tick 100, as the example reaches it.
    expect(engine.getState().playerPosition).toEqual([30, 38]);
    expect(result.current.sim.targetTileRef.current).toEqual([30, 38]);
    // Past the answer tick the gate is off: an ordinary click walks and steps.
    click(result, engine);
    expect(engine.currentTick).toBe(101);
  });

  it("takes a ground click judged by its aim, the example's or not, held unstepped, then steps on at the player pace", async () => {
    // A lobby Tech, played where it is set.
    props = { ...props, settled: 'lobby' };
    const { result, engine } = renderManual(lineDodge);
    act(() => result.current.training.startTech(lineDodge.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.guided());
    await settle();
    act(() => result.current.training.controls!.start());
    expect(result.current.sim.clockAutoAdvances).toBe(false);
    // The first line's tell shows on 3: one step from the seek.
    click(result, engine);
    await settle();
    expect(engine.currentTick).toBe(3);
    expect(result.current.training.view).toMatchObject({
      phase: 'holding',
      guided: { hold: { prompt: 'North-south line: get clear to either side.' } },
    });
    const home = engine.getState().playerPosition;

    // Along the line: refused, neither walks nor steps.
    act(() => result.current.viewport.handleTileClick([31, 28]));
    expect(result.current.training.view?.guided?.hold?.wrong).toBe('That keeps you on the line: step to either side.');
    expect(result.current.sim.targetTileRef.current).toEqual(home);
    expect(engine.currentTick).toBe(3);

    // West, not the example's east: taken as clicked, and still no step.
    act(() => result.current.viewport.handleTileClick([30, 25]));
    expect(result.current.sim.targetTileRef.current).toEqual([30, 25]);
    expect(engine.currentTick).toBe(3);
    await settle();
    expect(result.current.training.view?.phase).toBe('live');
    // Released at the player's pace: the same click again is the step, and the player goes west.
    act(() => result.current.viewport.handleTileClick([30, 25]));
    expect(engine.currentTick).toBe(4);
    expect(engine.getState().playerPosition).toEqual([30, 25]);
  });

  it('asks the gate before a manual step too: a step it holds back does not run', async () => {
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.start());
    const tick = engine.currentTick;
    let runs = false;
    const { training } = result.current.sim;
    act(() => training.setLearnerInput({ decide: () => 'drop', tickDue: () => runs }));
    act(() => result.current.viewport.handleTileClick([30, 25]));
    expect(engine.currentTick).toBe(tick);
    runs = true;
    act(() => result.current.viewport.handleTileClick([30, 25]));
    expect(engine.currentTick).toBe(tick + 1);
  });

  it('puts only gameplay intents to the gate: arming a spell is not one, the cast it makes is', async () => {
    const { result, engine } = renderManual();
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.start());
    const seen: unknown[] = [];
    act(() =>
      result.current.sim.training.setLearnerInput({
        decide: (intent) => {
          seen.push(intent);
          return 'drop';
        },
      }),
    );
    act(() => result.current.viewport.armSpell('Ice Barrage'));
    act(() => result.current.sim.handleInterfaceSounds([]));
    expect(result.current.armedSpell).toBe('Ice Barrage');
    expect(seen).toEqual([]);

    const [npc] = engine.getState().npcs;
    const tick = engine.currentTick;
    act(() => result.current.viewport.handleTileClick(npc.position, false, npc.id, 'Attack'));
    expect(seen).toEqual([
      { kind: 'action', action: { type: 'manualCast', spellName: 'Ice Barrage', targetId: npc.id } },
    ]);
    // Dropped: still armed, nothing sent; the click still steps the fight the learner steps by hand.
    expect(result.current.armedSpell).toBe('Ice Barrage');
    expect(engine.getState().attackTarget).toBeNull();
    expect(engine.currentTick).toBe(tick + 1);
    act(() => result.current.viewport.handleTakeGroundItem('no-such-pile'));
    expect(seen).toHaveLength(1);
  });

  it('runs Solo by itself when the player has auto-advance on', async () => {
    const { result, engine } = render();
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    expect(result.current.sim.clockAutoAdvances).toBe(true);
    runToTick(engine, SEEK_TICK + 2);
  });

  describe("under a covering modal (the wiring's modalPaused)", () => {
    type Rendered = ReturnType<typeof renderManual>;
    function cover(view: Rendered, on: boolean): void {
      props = { ...props, wiring: { ...props.wiring, modalPaused: on } };
      act(() => view.rerender(props));
    }
    /** Fake time, `Date` included (the host pauses by the wall clock): `settle` cannot run meanwhile. */
    async function advance(ms: number): Promise<void> {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    }
    const position = (view: Rendered) => view.result.current.training.view?.transport?.position;
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Prayer Switch in Drill, stepped by hand without praying: the hit on 22 misses, and the attempt closes. */
    async function missed(): Promise<Rendered> {
      const view = renderManual();
      act(() => view.result.current.training.startTech(prayerSwitch.id, 'solo'));
      await settle();
      act(() => view.result.current.training.controls!.start());
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      for (let step = 0; step < 15 && view.result.current.training.view?.phase !== 'verdict'; step++) {
        click(view.result, view.engine);
        await advance(0);
      }
      expect(view.result.current.training.view).toMatchObject({ phase: 'verdict', lastVerdict: { passed: false } });
      return view;
    }

    it('freezes Watch playback where it is, and plays on after', async () => {
      const view = renderManual();
      act(() => view.result.current.training.startTech(prayerSwitch.id, 'watch'));
      await settle();
      runToTick(view.engine, SEEK_TICK + 2);
      expect(position(view)).toBe(2);
      cover(view, true);
      runFrames(5);
      expect(view.engine.currentTick).toBe(SEEK_TICK + 2);
      expect(position(view)).toBe(2);
      cover(view, false);
      runToTick(view.engine, SEEK_TICK + 3);
      expect(position(view)).toBe(3);
    });

    it('keeps Watch paused by the learner paused, covered or not', async () => {
      const view = renderManual();
      act(() => view.result.current.training.startTech(prayerSwitch.id, 'watch'));
      await settle();
      runToTick(view.engine, SEEK_TICK + 3);
      act(() => view.result.current.training.controls!.seek(0));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      cover(view, true);
      cover(view, false);
      await advance(OSRS_TICK_MS * 4);
      expect(view.result.current.training.view).toMatchObject({
        phase: 'paused',
        transport: { position: 0, playing: false },
      });
    });

    it('freezes Review playback too', async () => {
      const view = await missed();
      act(() => view.result.current.training.controls!.review());
      expect(view.result.current.training.view?.mode).toBe('review');
      await advance(OSRS_TICK_MS);
      expect(position(view)).toBe(1);
      await advance(OSRS_TICK_MS / 2);
      cover(view, true);
      await advance(OSRS_TICK_MS * 10);
      expect(position(view)).toBe(1);
      cover(view, false);
      await advance(OSRS_TICK_MS / 2);
      expect(position(view)).toBe(2);
    });

    it('holds a pending re-arm, judging, counting and filing nothing, then re-arms with the delay left', async () => {
      const view = await missed();
      const before = view.result.current.training.view!;
      // A miss waits its reading time before the next attempt.
      const wait = before.verdictWaitMs!;
      await advance(wait - 500);
      cover(view, true);
      await advance(wait * 4);
      const held = view.result.current.training.view!;
      expect(held.phase).toBe('verdict');
      expect(held.receipts).toBe(before.receipts);
      expect(held.stats).toEqual(before.stats);
      expect(held.recent).toEqual(before.recent);
      cover(view, false);
      await advance(499);
      expect(view.result.current.training.view?.phase).toBe('verdict');
      await advance(1);
      expect(view.result.current.training.view).toMatchObject({ phase: 'live', tick: SEEK_TICK });
      expect(view.result.current.training.view!.receipts).toBe(before.receipts);
    });

    it("holds Guided's move to its played-through wait, and the wait stays put through a cover", async () => {
      props = { ...props, settled: 'lobby' };
      const view = renderManual(lineDodge);
      const { result, engine } = view;
      act(() => result.current.training.startTech(lineDodge.id, 'guided'));
      await settle();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      const stepTo = async (tile: [number, number]) => {
        act(() => result.current.viewport.handleTileClick(tile));
        await advance(0);
      };
      // Each line's tell (3, then 9): answer west, then step on by clicking where the player is going.
      for (const [tell, answer] of [
        [3, [30, 25]],
        [9, [29, 25]],
      ] as const) {
        while (engine.currentTick < tell) await stepTo([engine.getState().playerPosition[0], 25]);
        expect(result.current.training.view?.phase).toBe('holding');
        await stepTo([answer[0], answer[1]]);
        await stepTo([answer[0], answer[1]]);
      }
      for (let step = 0; step < 10 && result.current.training.view?.guided?.state !== 'done'; step++) {
        await stepTo([29, 25]);
      }
      expect(result.current.training.view?.guided).toMatchObject({ state: 'done', playedThrough: true });
      cover(view, true);
      await advance(REARM_DELAY_MS * 4);
      expect(result.current.training.view).toMatchObject({ phase: 'live', guided: { state: 'done' } });
      cover(view, false);
      await advance(REARM_DELAY_MS);
      expect(result.current.training.view).toMatchObject({ phase: 'ready', guided: { playedThrough: true } });
      const tick = engine.currentTick;
      cover(view, true);
      cover(view, false);
      await advance(REARM_DELAY_MS * 4);
      expect(result.current.training.view).toMatchObject({ phase: 'ready', guided: { playedThrough: true } });
      expect(engine.currentTick).toBe(tick);
    });

    it('holds a start chosen while covered, setting nothing up, and runs it once the cover lifts', async () => {
      const view = renderManual();
      const prepare = vi.spyOn(view.result.current.sim.training, 'prepare');
      cover(view, true);
      act(() => view.result.current.training.startTech(prayerSwitch.id, 'drill'));
      await settle();
      expect(view.result.current.training.view?.phase).toBe('preparing');
      expect(prepare).not.toHaveBeenCalled();
      cover(view, false);
      await settle();
      expect(view.result.current.training.view).toMatchObject({ mode: 'solo', phase: 'live' });
      expect(prepare).toHaveBeenCalledTimes(1);
    });

    it('drops everything held when training ends under the cover', async () => {
      const view = renderManual();
      const prepare = vi.spyOn(view.result.current.sim.training, 'prepare');
      cover(view, true);
      act(() => view.result.current.training.startTech(prayerSwitch.id, 'drill'));
      await settle();
      act(() => view.result.current.training.end());
      cover(view, false);
      await settle();
      expect(view.result.current.training).toMatchObject({ active: false, view: null });
      expect(prepare).not.toHaveBeenCalled();
    });

    it('drops a held re-arm when training ends under the cover', async () => {
      const view = await missed();
      const prepare = vi.spyOn(view.result.current.sim.training, 'prepare');
      cover(view, true);
      act(() => view.result.current.training.end());
      cover(view, false);
      await advance(REARM_DELAY_MS * 2);
      expect(view.result.current.training).toMatchObject({ active: false, view: null });
      // The held re-arm never set the drill up again.
      expect(prepare).not.toHaveBeenCalled();
    });
  });
});

describe('completion ownership from Tutorial Mode into training and back', () => {
  /** App's arrangement: the tour hook writes the owner Tutorial Mode implies; training ends Tutorial Mode first. */
  function useWithDirector(harness: HarnessProps) {
    const [tutorialMode, setTutorialMode] = useState(true);
    const sim = useSimulationWiring(harness.wiring);
    useTutorialDirector({
      isTouchOnly: false,
      engineRef: sim.engineRef,
      completionOwnership: tutorialCompletionOwnership(tutorialMode),
      setTutorialPaused: sim.setTutorialPaused,
      setTargetTile: vi.fn(),
      holdsCompletion: sim.training.holds,
    });
    const training = useTraining({
      seam: sim.training,
      settledEncounterKind: harness.settled,
      enterEncounter: harness.enterEncounter,
      // As App's Tutorial Mode exit: the ordinary setup and its owner, written at once.
      onBeforeStart: () => sim.engineRef.current.setCompletionOwnership(tutorialCompletionOwnership(false)),
      tickProgress,
      liveState: sim.simulationState,
      showGamePanelTab,
      techs: TEST_TECHS,
    });
    return { sim, training, setTutorialMode };
  }

  it('captures the ordinary owner, keeps the drill owner past a late director write, and records it after exit', async () => {
    const { result } = renderHook(useWithDirector, { initialProps: props });
    const engine = engineFor(prayerSwitch);
    act(() => result.current.sim.setEngine(engine));
    expect(engine.getRunConfig().completionOwnership).toBe('external-owned');

    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    expect(result.current.training.view?.phase).toBe('ready');
    expect(engine.getRunConfig().completionOwnership).toBe('external-owned');
    // Tutorial Mode's end commits only now, after the drill took the engine: its owner write is not the drill's.
    act(() => result.current.setTutorialMode(false));
    expect(engine.getRunConfig().completionOwnership).toBe('external-owned');
    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 1);
    expect(engine.getRunConfig().completionOwnership).toBe('external-owned');

    act(() => result.current.training.controls!.exit());
    expect(engine.getRunConfig().completionOwnership).toBe('encounter-owned');
    expect(result.current.sim.replay.exportReplayData().runConfig?.completionOwnership).toBe('encounter-owned');
  });
});

describe("the pinned run and the player's own fight", () => {
  /** The player's saved supplies: ammo, a pouch of runes, a spellbook and an autocast of their own. */
  const SAVED: CombatSupplies = {
    equippedAmmo: { id: 11212 },
    quiverAmmo: { id: 892 },
    runePouch: { kind: 'standard', slots: [{ id: 560 }, { id: 565 }, { id: 555 }] },
    blowpipe: { id: 11230 },
    selectedSpell: 'Ice Barrage',
    spellbook: 'ancient',
  };

  it("never writes the drill's supplies or styles into the player's saved setup", async () => {
    let saved = structuredClone(SAVED);
    const setEncounterSupplies = vi.fn((_kind: string, supplies: CombatSupplies) => {
      saved = structuredClone(supplies);
    });
    const updateAttackStylePerCategory = vi.fn();
    const { result, engine } = render({
      getEncounterSupplies: () => structuredClone(saved),
      setEncounterSupplies,
      updateAttackStylePerCategory,
    });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    act(() => result.current.sim.handleSelectedSpellChange('Fire Surge'));
    act(() => result.current.sim.handleAttackStyleChange(2));
    runToTick(engine, SEEK_TICK + 2);
    // Live in the drill's run.
    expect(engine.getCombatSupplies().selectedSpell).toBe('Fire Surge');
    expect(setEncounterSupplies).not.toHaveBeenCalled();
    expect(updateAttackStylePerCategory).not.toHaveBeenCalled();

    act(() => result.current.training.controls!.exit());
    expect(saved).toEqual(SAVED);
    expect(engine.getCombatSupplies()).toEqual(SAVED);
    expect(result.current.sim.playerCombatSuppliesRef.current).toEqual(SAVED);
  });

  it("refuses boss HP, presets, encounter commands and the fight's own restart while training holds the run", async () => {
    const { result, engine } = render();
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    runToTick(engine, SEEK_TICK + 1);
    const applied = vi.spyOn(engine, 'applyAction');
    const planned = vi.spyOn(engine, 'planPracticeRestart');
    const queued = vi.spyOn(engine, 'queueEncounterCommand');
    const attempt = result.current.sim.runAttempt;

    act(() => result.current.sim.handleSetBossHp(1));
    act(() => result.current.sim.handleApplyBossHpPreset(1));
    let accepted = true;
    act(() => {
      accepted = result.current.sim.handleExecuteEncounterCommand({ encounter: 'yama_p3', type: 'spawn-fireball' });
    });

    expect(accepted).toBe(false);
    expect(applied).not.toHaveBeenCalled();
    expect(planned).not.toHaveBeenCalled();
    expect(queued).not.toHaveBeenCalled();
    expect(result.current.sim.encounterSession).toBeNull();
    expect(result.current.sim.runAttempt).toBe(attempt);
    expect(engine.currentTick).toBe(SEEK_TICK + 1);
    expect(result.current.training.view?.phase).toBe('live');
  });
});

describe('the wiring training seam', () => {
  /** A quiet tick that does emit events: a prayer switched on. */
  function eventfulTick(engine: SimulationEngine): void {
    engine.completeIntro();
    const prayer =
      engine.getState().activePrayer === PrayerType.ProtectRange ? PrayerType.ProtectMagic : PrayerType.ProtectRange;
    engine.applyAction({ type: 'protectionPrayer', prayer });
    engine.advanceTick(engine.getState().playerPosition);
    expect(engine.getLastTickEvents().length).toBeGreaterThan(0);
  }

  it("keeps a quiet pre-roll's and prepare's last events from the renderer and its sounds", () => {
    const { result, engine } = render();
    act(() => result.current.sim.training.claim());
    // The seam hands over the mounted engine itself.
    act(() => {
      result.current.sim.training.preRoll((quiet) => {
        expect(quiet).toBe(engine);
        eventfulTick(engine);
      });
    });
    expect(engine.getLastTickEvents()).toEqual([]);

    const ids: number[] = [];
    act(() => {
      result.current.sim.training.prepare(() => {
        eventfulTick(engine);
        ids.push(...engine.getLastTickEvents().map((event) => event.eventId));
        const state = engine.getState();
        return {
          sample: {
            tick: state.currentTick,
            state,
            events: engine.getLastTickEvents(),
            walkHeld: false,
            walkTarget: null,
            pendingLocInteraction: null,
            usableLocInteractions: [],
            pendingItemPickup: null,
            attacking: false,
          },
          walkTarget: null,
        };
      });
    });
    expect(engine.getLastTickEvents()).toEqual([]);
    // The event ids go on: the next live tick's are newer than any the renderer could have seen.
    eventfulTick(engine);
    expect(Math.min(...engine.getLastTickEvents().map((event) => event.eventId))).toBeGreaterThan(Math.max(...ids));
  });
});

describe('AppTrainingHost over the live wiring', () => {
  it('delivers each committed tick once, in order, after it is recorded, and runs deferred work after the dispatch', async () => {
    const { result, engine } = render();
    const host = new AppTrainingHost(result.current.sim.training, vi.fn(), vi.fn());
    const seen: { tick: number; recorded: number | undefined; state: number }[] = [];
    const log: string[] = [];
    const unsubscribe = host.subscribe((event: HostEvent) => {
      if (event.type !== 'tick') return;
      seen.push({
        tick: event.sample.tick,
        recorded: host.captureFrame().state.currentTick,
        state: event.sample.state.currentTick,
      });
      log.push(`tick ${event.sample.tick}`);
      host.defer(() => log.push(`deferred ${event.sample.tick}`));
      log.push(`returned ${event.sample.tick}`);
    });
    try {
      act(() => result.current.sim.training.claim());
      await act(async () => {
        await host.prepare(prayerSwitch);
      });
      expect(seen).toEqual([]);
      let deliveredInRelease = false;
      host.releaseClock('player');
      deliveredInRelease = seen.length > 0;
      expect(deliveredInRelease).toBe(false);

      // A microtask checkpoint after each frame, as a browser has.
      for (let guard = 0; engine.currentTick < SEEK_TICK + 3 && guard < 50; guard++) {
        runFrames(1);
        await settle();
      }
      expect(seen).toEqual([19, 20, 21].map((tick) => ({ tick, recorded: tick, state: tick })));
      expect(log).toEqual([19, 20, 21].flatMap((tick) => [`tick ${tick}`, `returned ${tick}`, `deferred ${tick}`]));
    } finally {
      unsubscribe();
      host.retire();
    }
  });

  it('reports the fight ending after the tick that ended it', async () => {
    const { result, engine } = render();
    const host = new AppTrainingHost(result.current.sim.training, vi.fn(), vi.fn());
    const events: HostEvent['type'][] = [];
    let last: HostEvent | null = null;
    const unsubscribe = host.subscribe((event) => {
      events.push(event.type);
      last = event;
    });
    try {
      act(() => result.current.sim.training.claim());
      await act(async () => {
        await host.prepare(prayerSwitch);
      });
      host.releaseClock('player');
      runToTick(engine, SEEK_TICK + 1);
      // The next tick ends the fight (a death), as the engine reports it after advancing.
      const advance = engine.advanceTick.bind(engine);
      vi.spyOn(engine, 'advanceTick').mockImplementation((target) => {
        advance(target);
        vi.spyOn(engine, 'canAdvance').mockReturnValue(false);
      });
      runToTick(engine, SEEK_TICK + 2);
      // One event for the terminal tick: its sample, and that the fight ended with it.
      expect(events).toEqual(['tick', 'tick']);
      expect(last).toMatchObject({ type: 'tick', sample: { tick: SEEK_TICK + 2 }, fightEnded: true });
    } finally {
      unsubscribe();
      host.retire();
    }
  });

  it("suspends the fight's audio for its own hold only, and lifts it when retired", () => {
    const { result } = render();
    const audio = props.wiring.audioEngine;
    const suspended = vi.spyOn(audio, 'setFightSuspended');
    const first = new AppTrainingHost(result.current.sim.training, vi.fn(), vi.fn());
    // A resume with no suspension before it reaches nothing.
    first.setFightAudioSuspended(false);
    expect(suspended).not.toHaveBeenCalled();
    first.setFightAudioSuspended(true);
    first.setFightAudioSuspended(true);
    expect(suspended.mock.calls).toEqual([[true]]);
    expect(audio.isFightSuspended()).toBe(true);
    // Replaced mid-hold: the old host lifts its suspension, and nothing it says later reaches the app.
    first.retire();
    expect(audio.isFightSuspended()).toBe(false);
    const second = new AppTrainingHost(result.current.sim.training, vi.fn(), vi.fn());
    second.setFightAudioSuspended(true);
    first.setFightAudioSuspended(false);
    expect(audio.isFightSuspended()).toBe(true);
    second.leave();
    expect(audio.isFightSuspended()).toBe(false);
    // The host's own lift, then the seam's release lifting it again, harmlessly.
    expect(suspended.mock.calls).toEqual([[true], [false], [true], [false], [false]]);
  });

  it('feeds take inputs by the driver rule, past a blocked learner', async () => {
    const { result, engine } = render();
    const host = new AppTrainingHost(result.current.sim.training, vi.fn(), vi.fn());
    try {
      act(() => result.current.sim.training.claim());
      await act(async () => {
        await host.prepare(prayerSwitch);
      });
      host.setLearnerInput('blocked');
      const from = engine.getState().playerPosition;
      const to: [number, number] = [from[0] + 2, from[1]];
      host.feed([
        { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectRange } },
        { kind: 'walk', to },
      ]);
      expect(result.current.sim.targetTileRef.current).toEqual(to);
      host.releaseClock('player');
      runToTick(engine, SEEK_TICK + 2);
      expect(engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
      expect(engine.getState().playerPosition).toEqual(to);
    } finally {
      host.retire();
    }
  });
});

describe('Guided at gameplay ingress', () => {
  /** A gate that records what it is asked and answers `decide`. */
  function recordingGate(decide: (intent: LearnerIntent) => IntentDecision) {
    const seen: LearnerIntent[] = [];
    return {
      seen,
      gate: {
        decide: (intent: LearnerIntent) => {
          seen.push(intent);
          return decide(intent);
        },
      },
    };
  }

  async function startGuided(result: { current: ReturnType<typeof useHarness> }): Promise<void> {
    act(() => result.current.training.startTech(prayerSwitch.id, 'solo'));
    await settle();
    act(() => result.current.training.controls!.guided());
    await settle();
    expect(result.current.training.view).toMatchObject({ mode: 'guided', phase: 'ready' });
    act(() => result.current.training.controls!.start());
  }

  it('holds on the tell, drops a wrong answer with no preview, and takes the right one at once', async () => {
    const { result, engine } = render({ inputLagMs: 200 });
    const suspended = vi.spyOn(props.wiring.audioEngine, 'setFightSuspended');
    await startGuided(result);
    runFrames(3);
    expect(engine.currentTick).toBe(SEEK_TICK + 1);
    expect(result.current.training.view?.phase).toBe('holding');
    expect(suspended.mock.calls).toEqual([[true]]);
    expect(props.wiring.audioEngine.isFightSuspended()).toBe(true);

    const shown = shownInput(result.current.sim).prayers;
    const running = engine.getState().isRunEnabled;
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectMelee));
    expect(result.current.training.view?.guided?.hold?.wrong).toMatch(/^Not that prayer\./);
    act(() => result.current.sim.handleRunToggle());
    expect(result.current.training.view?.guided?.hold?.wrong).toBe(NOT_ASKED);
    expect(shownInput(result.current.sim).prayers).toEqual(shown);
    expect(shownInput(result.current.sim).runEnabled).toBeUndefined();

    // Accepted: applied now despite the input lag, previewed as an applied input.
    const queued = vi.spyOn(engine, 'queueProtectionPrayer');
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    expect(queued).toHaveBeenCalledExactlyOnceWith(PrayerType.ProtectRange);
    expect(shownInput(result.current.sim).prayers.protection).toBe(PrayerType.ProtectRange);
    await settle();
    expect(result.current.training.view?.phase).toBe('live');
    expect(suspended.mock.calls).toEqual([[true], [false]]);
    runFrames(1);
    expect(engine.currentTick).toBe(SEEK_TICK + 2);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
    expect(engine.getState().isRunEnabled).toBe(running);
  });

  it('lifts the audio suspension when the learner leaves mid-hold, and an unmatched lift is harmless', async () => {
    const { result, engine } = render();
    await startGuided(result);
    runFrames(3);
    expect(result.current.training.view?.phase).toBe('holding');
    expect(engine.isTutorialPaused()).toBe(true);
    act(() => result.current.training.controls!.exit());
    expect(props.wiring.audioEngine.isFightSuspended()).toBe(false);
    expect(engine.isTutorialPaused()).toBe(false);
    // The seam's own release lifts it again: nothing to lift, nothing changes.
    act(() => result.current.sim.training.release());
    expect(props.wiring.audioEngine.isFightSuspended()).toBe(false);
  });

  it('passes an intent the gate passes through lag and previews, and asks once per intent', async () => {
    const { result, engine } = render({ inputLagMs: 200 });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    const { seen, gate } = recordingGate(() => 'pass');
    act(() => result.current.sim.training.setLearnerInput(gate));
    const queued = vi.spyOn(engine, 'queueProtectionPrayer');
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    act(() => result.current.sim.handleUseItem(3));
    expect(seen).toEqual([
      { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectRange } },
      { kind: 'action', action: { type: 'itemAction', inventoryIndex: 3, option: 'default' } },
    ]);
    // Previewed now, lagged to the server like any input.
    expect(shownInput(result.current.sim).prayers.protection).toBe(PrayerType.ProtectRange);
    expect(queued).not.toHaveBeenCalled();
    runToTick(engine, SEEK_TICK + 1);
    expect(queued).toHaveBeenCalledOnce();
  });

  it('applies accepted intents at once, in acceptance order, never lag-buffered', async () => {
    const { result, engine } = render({ inputLagMs: 200 });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    act(() => result.current.sim.training.setClockHeld(true));
    const { gate } = recordingGate(() => 'accept');
    act(() => result.current.sim.training.setLearnerInput(gate));
    const order: string[] = [];
    vi.spyOn(engine, 'queueRunToggle').mockImplementation(() => order.push('run'));
    vi.spyOn(engine, 'queueProtectionPrayer').mockImplementation(() => order.push('prayer'));
    act(() => result.current.sim.handleRunToggle());
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    expect(order).toEqual(['run', 'prayer']);
  });

  it('drops a gated intent with no preview, and clears what was in flight when a gate is installed', async () => {
    const { result, engine } = render({ inputLagMs: 200 });
    await startSolo(result);
    act(() => result.current.training.controls!.start());
    // In the lag buffer when the gate goes in: it never lands, and its preview goes with it.
    act(() => result.current.sim.handlePrayerChange(PrayerType.ProtectRange));
    expect(shownInput(result.current.sim).prayers.protection).toBe(PrayerType.ProtectRange);
    const { seen, gate } = recordingGate(() => 'drop');
    act(() => result.current.sim.training.setLearnerInput(gate));
    expect(shownInput(result.current.sim).prayers.protection).toBe(PrayerType.ProtectMagic);

    const shown = shownInput(result.current.sim).prayers;
    act(() => result.current.sim.handleBoostPrayerChange(PrayerType.Rigour));
    act(() => result.current.sim.handleSpecialAttackToggle());
    act(() => result.current.sim.handleAttackStyleChange(1));
    expect(seen.map((intent) => (intent.kind === 'action' ? intent.action.type : intent.kind))).toEqual([
      'offensivePrayer',
      'specialAttackToggle',
      'attackStyleChange',
    ]);
    expect(shownInput(result.current.sim).prayers).toEqual(shown);
    expect(shownInput(result.current.sim)).toMatchObject({
      specialAttackActive: undefined,
      selectedAttackStyleIndex: undefined,
    });
    runToTick(engine, SEEK_TICK + 2);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
  });
});

// Stage 6: each lesson's paused example, for the running app session only.
describe('paused examples', () => {
  type Harness = { current: ReturnType<typeof useHarness> };

  /** A preview of `id`, played from its opening for `frames` frames, then paused. */
  async function pauseExample(result: Harness, id: string, frames: number): Promise<number> {
    act(() => result.current.training.startTech(id, 'preview', { watch: 'open' }));
    await settle();
    act(() => result.current.training.controls!.play());
    runFrames(frames);
    act(() => result.current.training.controls!.pause());
    expect(result.current.training.view?.watch?.state).toBe('paused');
    return result.current.training.view!.transport!.position;
  }

  const bookmark = (id: string, position: number, variation = 0) => ({
    techId: id,
    goalVersion: TEST_TECHS.find((candidate) => candidate.id === id)!.goalVersion,
    variation,
    position,
  });

  it('keeps a paused or playing example when something replaces it, latest first, and nothing else', async () => {
    const { result } = render();
    const paused = await pauseExample(result, prayerSwitch.id, 3);
    expect(paused).toBeGreaterThan(0);
    // Kept only once replaced: browsing beside it keeps the real session.
    expect(result.current.training.pausedExamples).toEqual([]);
    act(() => result.current.training.startTech(waveLane.id, 'preview', { watch: 'open' }));
    await settle();
    expect(result.current.training.pausedExamples).toEqual([bookmark(prayerSwitch.id, paused)]);
    // A playing example is kept where it stood; ending it (the chooser closing) keeps it too.
    act(() => result.current.training.controls!.play());
    runFrames(2);
    const playing = result.current.training.view!.transport!.position;
    act(() => result.current.training.endPreview());
    expect(result.current.training.pausedExamples).toEqual([
      bookmark(waveLane.id, playing),
      bookmark(prayerSwitch.id, paused),
    ]);
    // Plain data, one a lesson: no frames or sessions are retained with them.
    for (const kept of result.current.training.pausedExamples) {
      expect(Object.keys(kept).sort()).toEqual(['goalVersion', 'position', 'techId', 'variation']);
    }
    // Never progress, never the practice path.
    expect(loadTechProgress(prayerSwitch.id, prayerSwitch.goalVersion)).toBeNull();
    expect(loadPracticePath()).toBeNull();
  });

  it('keeps nothing for an example never played, and leaves one already kept alone', async () => {
    const { result } = render();
    const paused = await pauseExample(result, prayerSwitch.id, 3);
    act(() => result.current.training.end());
    // Opened from its start (`fromStart`) and left on its opening: the kept one stands.
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open' }));
    await settle();
    act(() => result.current.training.startTech(waveLane.id, 'preview', { watch: 'open' }));
    await settle();
    act(() => result.current.training.end());
    expect(result.current.training.pausedExamples).toEqual([bookmark(prayerSwitch.id, paused)]);
  });

  it('restores a paused example on its frame, paused, and its bookmark follows the frame until the ending retires it', async () => {
    const published: number[] = [];
    const unsubscribe = tickBus.subscribe((tick) => published.push(tick));
    try {
      const { result, engine } = render();
      const paused = await pauseExample(result, prayerSwitch.id, 3);
      const pausedTick = engine.currentTick;
      act(() => result.current.training.end());
      const kept = result.current.training.bookmarkOf(prayerSwitch.id)!;
      expect(kept).toEqual(bookmark(prayerSwitch.id, paused));
      published.length = 0;
      const played = vi.spyOn(props.wiring.eventAudioPlayerRef.current, 'onEvents');

      act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open', resume: kept }));
      await settle();
      expect(result.current.training.view).toMatchObject({
        watch: { state: 'paused', variation: 0 },
        transport: { position: paused, playing: false },
      });
      // Reconstructed quietly onto the frame: nothing published or heard, the clock held there.
      expect(engine.currentTick).toBe(pausedTick);
      expect(published).toEqual([]);
      expect(played).not.toHaveBeenCalled();
      runFrames(3);
      expect(engine.currentTick).toBe(pausedTick);
      // Restoring keeps the bookmark; played on, it follows the frame.
      expect(result.current.training.pausedExamples).toEqual([kept]);
      act(() => result.current.training.controls!.play());
      runFrames(1);
      expect(result.current.training.pausedExamples).toEqual([bookmark(prayerSwitch.id, paused + 1)]);
      // Played to its ending: retired.
      for (let guard = 0; result.current.training.view?.watch?.state !== 'ended' && guard < 40; guard++) runFrames(1);
      expect(result.current.training.view?.watch?.state).toBe('ended');
      expect(result.current.training.pausedExamples).toEqual([]);
      act(() => result.current.training.end());
      expect(result.current.training.pausedExamples).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it('never keeps an ended example, and an ending replaced retires the bookmark', async () => {
    const { result } = render();
    const paused = await pauseExample(result, prayerSwitch.id, 3);
    act(() => result.current.training.end());
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open' }));
    await settle();
    act(() => result.current.training.controls!.seek(Number.MAX_SAFE_INTEGER));
    expect(result.current.training.view?.watch?.state).toBe('ended');
    act(() => result.current.training.end());
    expect(paused).toBeGreaterThan(0);
    expect(result.current.training.pausedExamples).toEqual([]);
  });

  it('opens a stale bookmark on the held opening instead, and drops it', async () => {
    const { result } = render();
    const paused = await pauseExample(result, prayerSwitch.id, 3);
    act(() => result.current.training.end());
    // Another goal version: dropped before anything is prepared.
    const older = { ...bookmark(prayerSwitch.id, paused), goalVersion: prayerSwitch.goalVersion + 1 };
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open', resume: older }));
    await settle();
    expect(result.current.training.view).toMatchObject({ watch: { state: 'opening' }, transport: { position: 0 } });
    // A frame the demonstration does not have: the session falls back, and the bookmark goes.
    const length = result.current.training.view!.transport!.length;
    act(() => result.current.training.end());
    const beyond = bookmark(prayerSwitch.id, length + 4);
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open', resume: beyond }));
    await settle();
    expect(result.current.training.view).toMatchObject({ watch: { state: 'opening' }, transport: { position: 0 } });
    expect(result.current.training.bookmarkOf(prayerSwitch.id)).toBeNull();
  });

  it('keeps its bookmark through rapid navigation and a superseded restore', async () => {
    const { result } = render();
    const paused = await pauseExample(result, prayerSwitch.id, 3);
    act(() => result.current.training.end());
    const kept = result.current.training.bookmarkOf(prayerSwitch.id)!;
    // Restore asked, then something else before it was prepared, then another, all in one burst.
    act(() => {
      result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open', resume: kept });
      result.current.training.startTech(waveLane.id, 'preview', { watch: 'open' });
    });
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open', resume: kept }));
    act(() => result.current.training.startTech(waveLane.id, 'preview', { watch: 'open' }));
    await settle();
    expect(result.current.training.view).toMatchObject({ techId: waveLane.id, watch: { state: 'opening' } });
    expect(result.current.training.pausedExamples).toEqual([kept]);
    // And restores exactly after all that.
    act(() => result.current.training.startTech(prayerSwitch.id, 'preview', { watch: 'open', resume: kept }));
    await settle();
    expect(result.current.training.view).toMatchObject({
      techId: prayerSwitch.id,
      watch: { state: 'paused' },
      transport: { position: paused },
    });
  });
});
