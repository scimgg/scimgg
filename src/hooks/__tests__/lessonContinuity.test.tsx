// @vitest-environment happy-dom

// A lesson plays on from exactly what it shows: the training hook over the app's real wiring and
// engine, its display through the real 3D viewport's clock and player motion.

import { act, cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, EventAudioPlayer, FrameSoundTracker } from '../../audio';
import { presentationTimelineKey } from '../../components/GridProviders';
import { prayerFlickTimeline } from '../../components/prayerFlickTimeline';
import { type SimulationGridContextValue, SimulationProvider } from '../../contexts/SimulationContext';
import { SceneArrival } from '../../core/sceneArrival';
import { TickProgressStore } from '../../core/tickProgressStore';
import { RenderViewport3D } from '../../render/components/RenderViewport3D';
import { createQueue } from '../../render/core/commands';
import { createNullAssetManager, type Renderer } from '../../render/core/renderer';
import type { RenderContext, SceneBuilderLike } from '../../render/scene/types';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../training/__tests__/testEngine';
import { TECHS } from '../../training/catalog';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { DEFAULT_PLAYER_CONFIG } from '../../types/player';
import { DEFAULT_MECHANICS_CONFIG, OSRS_TICK_MS, type SimulationState } from '../../types/simulation';
import { setStorageNamespace } from '../../util/storage';
import { resetPageActivityForTests } from '../pageActivity';
import { useSimulationWiring } from '../useSimulationWiring';
import { useTraining } from '../useTraining';

const FRAME_MS = 20;
const TICK_FRAMES = OSRS_TICK_MS / FRAME_MS;
const lesson = (id: string) => TECHS.find((tech) => tech.id === id) ?? expect.fail(`no lesson ${id}`);

/** One drawn frame: the tick shown, and where and how the player is drawn. */
interface Drawn {
  readonly state: SimulationState;
  readonly at: readonly [number, number];
  readonly facing: number;
  readonly moving: boolean;
  readonly fraction: number;
}

type Wiring = Parameters<typeof useSimulationWiring>[0];
let current: { sim: ReturnType<typeof useSimulationWiring>; training: ReturnType<typeof useTraining> };
let wiring: Wiring;
let nowMs: number;
let frames: Map<number, FrameRequestCallback>;
let tickProgress: TickProgressStore;
let restoreArena: () => void = () => {};
let itemStats: Awaited<ReturnType<typeof loadItemStats>>;
let drawn: Drawn[] = [];
const noop = () => {};

const renderer: Renderer = {
  id: 'test-renderer',
  supports: () => true,
  init: noop,
  resize: noop,
  render: noop,
  assets: createNullAssetManager(),
  dispose: noop,
};
const loaded = () => Promise.resolve();
const sceneBuilder: SceneBuilderLike = {
  build: ({ simulationState: state, playerVisual, interpolatedTick }: RenderContext) => {
    if (!playerVisual) throw new Error('expected the 3D view to place the player');
    drawn.push({
      state,
      at: [playerVisual.position[0], playerVisual.position[1]],
      facing: playerVisual.facingAngle,
      moving: playerVisual.isVisuallyMoving,
      fraction: interpolatedTick - state.currentTick,
    });
    return createQueue();
  },
  loadTerrain: loaded,
  isTerrainLoaded: () => true,
  loadNpc: loaded,
  isNpcLoaded: () => true,
  loadPlayer: loaded,
  isPlayerLoaded: () => true,
  loadSpotAnims: loaded,
  isSpotAnimsLoaded: () => true,
  loadLocs: loaded,
  isLocsLoaded: () => true,
};

function Fight({ kind }: { readonly kind: string }) {
  const sim = useSimulationWiring(wiring);
  const training = useTraining({
    seam: sim.training,
    settledEncounterKind: kind,
    enterEncounter: noop,
    onBeforeStart: noop,
    tickProgress,
    liveState: sim.simulationState,
    showGamePanelTab: noop,
  });
  current = { sim, training };
  // As `GridProviders` shows them.
  const shown = training.presentedFrame === null ? 'live' : 'training-frame';
  const state = training.presentedFrame?.state ?? sim.simulationState;
  const sceneSettled = useRef(new SceneArrival()).current.next({
    training: sim.trainingHeld,
    attempt: sim.presentationAttempt,
    shown,
    tick: state.currentTick,
  });
  return (
    <SimulationProvider value={{ sceneSettled } as Partial<SimulationGridContextValue> as SimulationGridContextValue}>
      <RenderViewport3D
        simulationState={state}
        eventOverrides={training.presentedFrame?.events}
        replayTimelineKey={presentationTimelineKey({
          encounterKind: kind,
          sceneLoadId: 1,
          engineId: 1,
          attempt: sim.presentationAttempt,
          shown,
        })}
        onTileClick={noop}
        showCoordinates={false}
        renderer={renderer}
        sceneBuilder={sceneBuilder}
      />
    </SimulationProvider>
  );
}

beforeEach(async () => {
  if (itemStatsAvailable()) itemStats = await loadItemStats();
  restoreArena = saveArena();
  setStorageNamespace('');
  localStorage.clear();
  resetPageActivityForTests();
  nowMs = 0;
  frames = new Map();
  drawn = [];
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
});

afterEach(() => {
  cleanup();
  wiring?.audioEngine.dispose();
  prayerFlickTimeline.reset();
  restoreArena();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Draws `count` frames, {@link FRAME_MS} apart, and returns them. */
async function draw(count: number): Promise<Drawn[]> {
  const from = drawn.length;
  for (let index = 0; index < count; index++) {
    nowMs += FRAME_MS;
    const queued = [...frames.values()];
    frames.clear();
    act(() => {
      for (const callback of queued) callback(nowMs);
    });
    await settle();
  }
  return drawn.slice(from);
}

/** The app on `id`'s encounter, in the player's own fight. */
async function open(id: string) {
  const subject = lesson(id);
  const kind = subject.situation.encounter;
  const audioEngine = new AudioEngine();
  wiring = {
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
    setEncounterSupplies: noop,
    isFullyLoaded: true,
    instantInventoryEnabled: true,
    instantPrayerEnabled: true,
    objTypeLoader: itemStats,
    persistEquipmentEncounterKind: null,
    playerConfig: DEFAULT_PLAYER_CONFIG,
    getReplayUiState: () => ({ activeGamePanelTab: 'inventory' }),
    onReplayUiStateChange: noop,
    rendererType: 'canvas2d',
    sceneState: { kind: 'encounter', encounterKind: kind },
    setPlayerConfig: noop,
    setSceneState: noop,
    speedMultiplier: 1,
    inputLagMs: 0,
    updateAttackStylePerCategory: noop,
  };
  render(<Fight kind={kind} />);
  const engine = engineFor(subject, itemStats);
  act(() => current.sim.setEngine(engine));
  act(() => current.sim.publishEngineState(engine.getState()));
  await draw(2);
}

const start = async (...args: Parameters<ReturnType<typeof useTraining>['startTech']>) => {
  act(() => current.training.startTech(...args));
  await settle();
};
const controls = () => current.training.controls ?? expect.fail('expected a running lesson');
const press = async (press: (playhead: ReturnType<typeof controls>) => void) => {
  act(() => press(controls()));
  await settle();
};
const last = (shots: readonly Drawn[]) => shots.at(-1) ?? expect.fail('nothing was drawn');

/** Nothing about the player changes over `shots` from `pose`: no step, no turn, no walk on the spot. */
function expectStill(shots: readonly Drawn[], pose: Drawn): void {
  expect(shots.length).toBeGreaterThan(0);
  for (const { at, facing, moving, fraction } of shots) {
    expect({ at, facing, moving, fraction }).toEqual({ at: pose.at, facing: pose.facing, moving: false, fraction: 1 });
  }
}

/** Every step of `shots` from `pose` is one a running player takes in a frame, turning no faster than they do. */
function expectContinuous(shots: readonly Drawn[], pose: Drawn): void {
  let from = pose;
  for (const shot of shots) {
    const step = Math.max(Math.abs(shot.at[0] - from.at[0]), Math.abs(shot.at[1] - from.at[1]));
    expect(step, `tick ${shot.state.currentTick} from ${from.at} to ${shot.at}`).toBeLessThanOrEqual(16 / 128);
    from = shot;
  }
}

/** The opening of lesson `id`: on the tile its situation ran the player to on its last tick. */
function expectOpening(shot: Drawn): void {
  expect(shot.state.playerMovementPath.length, 'the seek ends on a step').toBeGreaterThan(0);
  expect(shot.at).toEqual(shot.state.playerPosition);
}

const LESSONS = [
  // Settled on the tile, attacking from it for two ticks more.
  'olm-turn-timing',
  // The run goes on.
  'olm-melee-setup',
];

// Olm's lessons rely on the game's item stats (`Baseline.reliesOnItemStats`).
describe.skipIf(!itemStatsAvailable())('a lesson plays on from what it shows', () => {
  it.each(
    LESSONS,
  )('%s: Play, from the preview, its opening or its end, moves nothing before the next tick', async (id) => {
    await open(id);
    await start(id, 'preview', { watch: 'open' });
    const held = await draw(2 * TICK_FRAMES);
    const opening = held[0];
    expectOpening(opening);
    expectStill(held, opening);
    const openingTick = opening.state.currentTick;

    const plays = async (way: string) => {
      const shots = await draw(5 * TICK_FRAMES);
      const waiting = shots.filter(({ state }) => state.currentTick === openingTick);
      expect(waiting.length, way).toBeGreaterThan(TICK_FRAMES / 2);
      expectStill(waiting, opening);
      expectContinuous(shots, opening);
      expect(last(shots).state.currentTick, way).toBeGreaterThan(openingTick + 2);
    };
    await start(id, 'watch', { watch: 'play' });
    await plays('launched from the preview');
    await start(id, 'watch', { watch: 'open' });
    expectStill(await draw(2 * TICK_FRAMES), opening);
    await press((playhead) => playhead.play());
    await plays('from the held opening');
    await press((playhead) => playhead.replay());
    await plays('replayed');
  });

  it.each(LESSONS)('%s: a pause, a step, a seek and a restored frame are each played on from as shown', async (id) => {
    await open(id);
    await start(id, 'watch', { watch: 'play' });
    await draw(3 * TICK_FRAMES);
    await press((playhead) => playhead.pause());
    const paused = last(await draw(2 * TICK_FRAMES));

    // A step on walks to the next tick's tile; one back shows that tick as it ended.
    await press((playhead) => playhead.step(1));
    const stepped = await draw(2 * TICK_FRAMES);
    expectContinuous(stepped, paused);
    expect(last(stepped).at).toEqual(last(stepped).state.playerPosition);
    await press((playhead) => playhead.step(-1));
    const back = await draw(2 * TICK_FRAMES);
    expect(back[0].at).toEqual(back[0].state.playerPosition);
    expectStill(back, back[0]);

    // Seeks to each of the first ticks, played on from.
    for (const position of [6, 1, 3, 0]) {
      await press((playhead) => playhead.seek(position));
      const sought = await draw(2 * TICK_FRAMES);
      expect(sought[0].at).toEqual(sought[0].state.playerPosition);
      expectStill(sought, sought[0]);
      await press((playhead) => playhead.play());
      const played = await draw(3 * TICK_FRAMES);
      const { currentTick } = sought[0].state;
      expectStill(
        played.filter(({ state }) => state.currentTick === currentTick),
        sought[0],
      );
      expectContinuous(played, sought[0]);
    }

    await start(id, 'watch', {
      watch: 'open',
      resume: { techId: id, goalVersion: lesson(id).goalVersion, variation: 0, position: 3 },
    });
    const restored = await draw(2 * TICK_FRAMES);
    expectStill(restored, restored[0]);
    await press((playhead) => playhead.play());
    expectContinuous(await draw(3 * TICK_FRAMES), restored[0]);
  });

  it.each(
    LESSONS.flatMap((id) => (['guided', 'drill'] as const).map((mode) => ({ id, mode }))),
  )('$id: $mode starts from the opening as the example showed it', async ({ id, mode }) => {
    await open(id);
    await start(id, 'preview', { watch: 'open' });
    const opening = last(await draw(2 * TICK_FRAMES));
    expectOpening(opening);
    for (const way of ['started', 'restarted']) {
      if (way === 'started') await start(id, mode, { variation: 0 });
      else await press((playhead) => playhead.restart());
      const shots = await draw(4 * TICK_FRAMES);
      expectStill(
        shots.filter(({ state }) => state.currentTick === opening.state.currentTick),
        opening,
      );
      expectContinuous(shots, opening);
    }
  });
});
