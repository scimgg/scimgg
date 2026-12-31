// @vitest-environment happy-dom

// Where the camera faces through a lesson: the real Grid over the training hook, the app's wiring and
// Olm's engine, with only the 3D viewport replaced. Olm is the fight whose lessons open on two views.

import { act, cleanup, render } from '@testing-library/react';
import { type ComponentProps, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, EventAudioPlayer, FrameSoundTracker } from '../../audio';
import type { SimulationEngine } from '../../core/SimulationEngine';
import { TickProgressStore } from '../../core/tickProgressStore';
import { encounterDefaultCamera } from '../../encounters/presentationModules';
import { resetPageActivityForTests } from '../../hooks/pageActivity';
import { useSimulationWiring } from '../../hooks/useSimulationWiring';
import { useTraining } from '../../hooks/useTraining';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../training/__tests__/testEngine';
import { TECHS } from '../../training/catalog';
import { type ActiveSetupFilter, EVERY_SETUP } from '../../training/model';
import { markersOf, variationsOf } from '../../training/tech';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { DEFAULT_PLAYER_CONFIG } from '../../types/player';
import { DEFAULT_MECHANICS_CONFIG } from '../../types/simulation';
import { setStorageNamespace } from '../../util/storage';
import { Grid } from '../Grid';
import { prayerFlickTimeline } from '../prayerFlickTimeline';

type Viewport = ComponentProps<typeof import('../../render/components/RenderViewport3D').RenderViewport3D>;
/** The mounted viewport's props, and each committed world with the yaw its first frame is drawn from. */
const shown = vi.hoisted(() => ({
  props: null as Viewport | null,
  commits: [] as { readonly encounter: unknown; readonly mechanics: unknown; readonly yaw: number }[],
}));
vi.mock('../../render/components/RenderViewport3D', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../render/components/RenderViewport3D')>();
  return {
    ...actual,
    RenderViewport3D: (props: Viewport) => {
      shown.props = props;
      const { simulationState: state, projection3D } = props;
      // After every layout effect and before Grid's own passive ones: no frame is drawn any earlier.
      useEffect(() => {
        if (state === undefined || projection3D === undefined) return;
        shown.commits.push({
          encounter: state.encounter,
          mechanics: state.mechanicsConfig,
          yaw: projection3D.getCameraState().yaw,
        });
      }, [state, projection3D]);
      return null;
    },
  };
});

const KIND = 'great_olm';
const EAST = 0;
const WEST = 1;
const lesson = TECHS.find((candidate) => candidate.id === 'olm-melee-cycle') ?? expect.fail('no 4:1 cycle');
const wall = (choice: string): ActiveSetupFilter => ({ encounter: KIND, key: 'wall', choice });

type Harness = { sim: ReturnType<typeof useSimulationWiring>; training: ReturnType<typeof useTraining> };
let current: Harness;
let nowMs: number;
let frames: Map<number, FrameRequestCallback>;
let itemStats: Awaited<ReturnType<typeof loadItemStats>>;
let wiring: Parameters<typeof useSimulationWiring>[0];
let tickProgress: TickProgressStore;
let restoreArena: () => void = () => {};
const noop = () => {};

function Fight() {
  const sim = useSimulationWiring(wiring);
  const training = useTraining({
    seam: sim.training,
    settledEncounterKind: KIND,
    enterEncounter: noop,
    onBeforeStart: noop,
    tickProgress,
    liveState: sim.simulationState,
    showGamePanelTab: noop,
  });
  current = { sim, training };
  return (
    <Grid
      encounterKind={KIND}
      rendererType="webgl"
      onTileClick={noop}
      simulationState={sim.simulationState}
      sceneState={training.presentedFrame?.state}
      lessonOpening={training.lessonOpening}
      reviewedWorld={training.reviewedWorld}
    />
  );
}

beforeEach(async () => {
  itemStats = await loadItemStats();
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
  wiring = {
    // Phase 2 opens inside the room, facing its wall; Phase 1 opens outside the barrier, facing north.
    activeMechanicsConfig: { ...DEFAULT_MECHANICS_CONFIG, olmStartPhase: '2' },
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
    sceneState: { kind: 'encounter', encounterKind: KIND },
    setPlayerConfig: vi.fn(),
    setSceneState: vi.fn(),
    speedMultiplier: 1,
    inputLagMs: 0,
    updateAttackStylePerCategory: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  wiring.audioEngine.dispose();
  prayerFlickTimeline.reset();
  restoreArena();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The player's own Olm run on `side`, a few ticks in. */
function ownRun(side: 'east' | 'west'): SimulationEngine {
  render(<Fight />);
  const engine = engineFor(lesson, itemStats);
  engine.setMechanicsConfig({ ...engine.getState().mechanicsConfig, olmStartPhase: '2', olmSide: side });
  engine.reset();
  act(() => current.sim.setEngine(engine));
  act(() => current.sim.publishEngineState(engine.getState()));
  expect(facing()).toBe(side === 'east' ? 270 : 90);
  shown.commits.length = 0;
  return engine;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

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

const projection = () => shown.props?.projection3D ?? expect.fail('expected the 3D viewport');
const camera = () => {
  const { yaw, pitch, fovScale } = projection().getCameraState();
  return { yaw, pitch, fovScale };
};
/** The learner turns, tilts and zooms the camera themselves. */
function turn(yaw: number) {
  projection().updateCamera({ yaw, pitch: -40, fovScale: 300 });
  return camera();
}

/** The camera's yaw, checked to be the opening view of the world published now. */
function facing(): number {
  const { encounter, mechanicsConfig } = current.sim.simulationState;
  const { yaw } = encounterDefaultCamera(KIND, mechanicsConfig, encounter);
  expect(camera().yaw).toBe(yaw);
  return yaw;
}

/** As {@link facing}, and no world was drawn since the last call from another view than its own. */
function facedFromTheFirstFrame(): number {
  const commits = shown.commits.splice(0);
  expect(commits.length).toBeGreaterThan(0);
  for (const { encounter, mechanics, yaw } of commits) {
    expect(yaw).toBe(encounterDefaultCamera(KIND, mechanics as never, encounter as never).yaw);
  }
  return facing();
}

/** The yaw that faces the wall the running lesson plays, by its marked tiles. */
function wallYaw(): number {
  const world = variationsOf(lesson).find(
    (each) => JSON.stringify(markersOf(each)) === JSON.stringify(current.training.view?.markers),
  );
  return world?.setup === 'west' ? 90 : 270;
}

const start = async (...args: Parameters<Harness['training']['startTech']>) => {
  act(() => current.training.startTech(...args));
  await settle();
};
const controls = () => current.training.controls ?? expect.fail('expected a running lesson');

// Olm's lessons on two walls rely on the game's item stats (`Baseline.reliesOnItemStats`).
describe.skipIf(!itemStatsAvailable())("the camera on a lesson's wall", () => {
  describe.each(['east', 'west'] as const)('from a run on the %s wall', (own) => {
    it.each([
      'watch',
      'preview',
      'guided',
      'drill',
      'solo',
    ] as const)('faces the wall %s plays from its first frame, one wall straight after the other', async (mode) => {
      ownRun(own);
      for (const choice of ['west', 'east', 'west'] as const) {
        await start(lesson.id, mode, { filter: wall(choice) });
        expect(facedFromTheFirstFrame()).toBe(choice === 'west' ? 90 : 270);
        expect(wallYaw()).toBe(choice === 'west' ? 90 : 270);
      }
    });
  });

  it.each([
    [EAST, 270],
    [WEST, 90],
  ] as const)("keeps the learner's own angle from the example on world %i through Guided, Drill and their retries", async (variation, yaw) => {
    ownRun('east');
    await start(lesson.id, 'preview', { watch: 'open', variation });
    expect(facedFromTheFirstFrame()).toBe(yaw);
    const own = turn(33);
    for (const mode of ['guided', 'drill'] as const) {
      await start(lesson.id, mode);
      for (let retry = 0; retry < 8; retry++) {
        expect(wallYaw()).toBe(yaw);
        expect(camera()).toEqual(own);
        act(() => controls().restart());
        await settle();
      }
    }
    // Switched within the lesson too, and back to the example.
    act(() => controls().watch());
    await settle();
    act(() => controls().startGuided());
    await settle();
    expect(wallYaw()).toBe(yaw);
    expect(camera()).toEqual(own);
  });

  it('re-aims for each wall a mixed Drill or Guided deals, and only then', async () => {
    ownRun('east');
    const draws = vi.spyOn(crypto, 'getRandomValues');
    let next = 0;
    draws.mockImplementation((array) => {
      (array as Uint32Array)[0] = next;
      return array;
    });
    for (const mode of ['drill', 'guided'] as const) {
      const seen: number[] = [];
      next = EAST;
      await start(lesson.id, mode, { filter: wall(EVERY_SETUP) });
      for (const world of [WEST, WEST, EAST, EAST, WEST]) {
        const own = turn(33);
        const before = wallYaw();
        next = world;
        act(() => controls().restart());
        await settle();
        const now = wallYaw();
        if (now === before) expect(camera()).toEqual(own);
        else seen.push(facing());
      }
      expect(seen).toEqual([90, 270, 90]);
    }
  });

  it('leaves the camera alone while an example is played, scrubbed and played from a seek', async () => {
    ownRun('east');
    await start(lesson.id, 'preview', { watch: 'open', variation: WEST });
    expect(facing()).toBe(90);
    const own = turn(33);
    act(() => controls().seek(6));
    expect(current.training.presentedFrame).not.toBeNull();
    expect(camera()).toEqual(own);
    act(() => controls().play());
    await settle();
    runFrames(3);
    expect(current.training.view?.transport?.position).toBeGreaterThan(6);
    act(() => controls().pause());
    act(() => controls().step(-1));
    expect(camera()).toEqual(own);
    act(() => controls().replay());
    await settle();
    expect(camera()).toEqual(own);
  });

  describe('in Review', () => {
    let next: number;
    /** A miss on `missed`, then the next mixed attempt set up on `now`, the learner's own camera on it. */
    async function missedThenOn(missed: number, now: number) {
      ownRun('east');
      next = missed;
      vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
        (array as Uint32Array)[0] = next;
        return array;
      });
      await start(lesson.id, 'drill', { filter: wall(EVERY_SETUP) });
      for (let frame = 0; current.training.view?.latestJudged == null; frame++) {
        expect(frame).toBeLessThan(400);
        runFrames(1);
        await settle();
      }
      next = now;
      act(() => controls().restart());
      await settle();
      expect(facing()).toBe(now === WEST ? 90 : 270);
      return turn(33);
    }
    const review = () => {
      act(() => controls().review());
      expect(current.training.view?.mode).toBe('review');
    };
    /** The opening view of the world on screen: the reviewed frame's. */
    const missView = () => {
      const { encounter, mechanicsConfig } =
        current.training.presentedFrame?.state ?? expect.fail('expected a reviewed frame');
      const { yaw, pitch, zoom } = encounterDefaultCamera(KIND, mechanicsConfig, encounter);
      return { yaw, pitch, fovScale: zoom };
    };

    it.each([
      [EAST, WEST, 270],
      [WEST, EAST, 90],
    ] as const)('faces the wall of a miss on world %i over an attempt on world %i, and Back restores the camera as it was', async (missed, now, yaw) => {
      const own = await missedThenOn(missed, now);
      for (let visit = 0; visit < 2; visit++) {
        review();
        expect(camera()).toEqual(missView());
        expect(camera().yaw).toBe(yaw);
        // Theirs to turn while they look: no other frame of the miss takes it back.
        const looking = turn(200);
        act(() => controls().seek(1));
        act(() => controls().play());
        act(() => controls().step(1));
        expect(camera()).toEqual(looking);
        act(() => controls().closeReview());
        await settle();
        expect(current.training.view?.mode).toBe('solo');
        expect(camera()).toEqual(own);
      }
    });

    it('leaves the camera alone for a miss on the same wall, and through Back', async () => {
      const own = await missedThenOn(WEST, WEST);
      review();
      act(() => controls().seek(1));
      act(() => controls().play());
      expect(camera()).toEqual(own);
      const looking = turn(200);
      act(() => controls().closeReview());
      await settle();
      expect(camera()).toEqual(looking);
    });

    it.each([
      ['a retry on the same wall', WEST, () => controls().startDrill()],
      ['a retry on the other wall', EAST, () => controls().startDrill()],
      ['Guided on the same wall', WEST, () => controls().startGuided()],
      ['the example', EAST, () => controls().watch(EAST)],
      ['another launch', WEST, () => current.training.startTech('olm-melee-turn', 'guided', { filter: wall('west') })],
      ['another launch on the other wall', EAST, () => current.training.startTech('olm-melee-turn', 'guided')],
    ] as const)('leaves no view of the miss behind when left for %s', async (_way, world, leave) => {
      const own = await missedThenOn(EAST, WEST);
      review();
      expect(camera().yaw).toBe(270);
      turn(200);
      next = world;
      act(leave);
      await settle();
      expect(current.training.view?.mode).not.toBe('review');
      // The attempt's own wall again: the learner's camera. The other one: its opening view.
      if (world === WEST) expect(camera()).toEqual(own);
      else expect(facing()).toBe(270);
    });

    it("leaves no view of the miss behind when the lesson is left for the player's own run", async () => {
      const own = await missedThenOn(WEST, EAST);
      review();
      expect(camera().yaw).toBe(90);
      act(() => controls().exit());
      await settle();
      expect(current.training.active).toBe(false);
      const { encounter, mechanicsConfig } = current.sim.simulationState;
      const { yaw } = encounterDefaultCamera(KIND, mechanicsConfig, encounter);
      // The run rolls its own wall: East keeps the learner's camera, West opens on its own view.
      expect(camera().yaw).toBe(yaw === 270 ? own.yaw : 90);
    });
  });

  it('faces the wall of a paused example it restores', async () => {
    ownRun('east');
    await start(lesson.id, 'preview', { watch: 'open', variation: WEST });
    act(() => controls().seek(5));
    act(() => current.training.endPreview());
    const saved = current.training.bookmarkOf(lesson.id) ?? expect.fail('expected the paused example');
    await start(lesson.id, 'preview', { watch: 'open', variation: EAST });
    expect(facing()).toBe(270);
    await start(lesson.id, 'preview', { watch: 'open', resume: saved });
    expect(current.training.view?.watch).toMatchObject({ state: 'paused', variation: WEST });
    expect(facing()).toBe(90);
  });

  it("hands the player's own run back on its own wall", async () => {
    ownRun('east');
    await start(lesson.id, 'guided', { filter: wall('west') });
    expect(facing()).toBe(90);
    act(() => controls().exit());
    await settle();
    expect(current.training.active).toBe(false);
    facing();
  });

  it("faces a lesson's wall from a run still outside the barrier, and north again once it is handed back", async () => {
    wiring = { ...wiring, activeMechanicsConfig: { ...DEFAULT_MECHANICS_CONFIG, olmStartPhase: '1' } };
    render(<Fight />);
    const engine = engineFor(lesson);
    engine.setMechanicsConfig({ ...engine.getState().mechanicsConfig, olmStartPhase: '1', olmMageHandDead: false });
    engine.reset();
    act(() => current.sim.setEngine(engine));
    act(() => current.sim.publishEngineState(engine.getState()));
    const outside = () =>
      expect(current.sim.simulationState.encounter).toMatchObject({ state: { awaitingEntry: true } });
    outside();
    expect(facing()).toBe(0);
    shown.commits.length = 0;

    await start(lesson.id, 'preview', { watch: 'open', variation: WEST });
    expect(current.sim.simulationState.encounter).toMatchObject({ state: { awaitingEntry: false } });
    expect(facedFromTheFirstFrame()).toBe(90);
    const own = turn(33);
    await start(lesson.id, 'guided');
    expect(camera()).toEqual(own);
    await start(lesson.id, 'drill');
    expect(camera()).toEqual(own);

    act(() => controls().exit());
    await settle();
    outside();
    expect(facing()).toBe(0);
  });
});
