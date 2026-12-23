// @vitest-environment happy-dom

import { act, cleanup, render } from '@testing-library/react';
import { type ComponentProps, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, EventAudioPlayer, FrameSoundTracker } from '../../audio';
import { GamePanelTabProvider } from '../../contexts/GamePanelTabContext';
import { GamePanelTabStore } from '../../core/gamePanelTabStore';
import { SimulationEngine } from '../../core/SimulationEngine';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import { useSimulationWiring } from '../../hooks/useSimulationWiring';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { DEFAULT_PLAYER_CONFIG } from '../../types/player';
import { DEFAULT_MECHANICS_CONFIG, PrayerType, type SimulationState } from '../../types/simulation';
import { Grid } from '../Grid';
import { resolveInputPresentationForDisplay } from '../GridProviders';
import { prayerFlickTimeline } from '../prayerFlickTimeline';

type PanelProps = ComponentProps<typeof import('../GamePanel').GamePanel>;
type MinimapProps = ComponentProps<typeof import('../Minimap').Minimap>;

/** Every commit of the side panel and the minimap, and every render of Grid (through its viewport). */
const seen = vi.hoisted(() => ({
  panels: [] as unknown[],
  minimaps: [] as unknown[],
  gridRenders: 0,
}));

vi.mock('../GamePanel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../GamePanel')>()),
  GamePanel: (props: PanelProps) => {
    useLayoutEffect(() => {
      seen.panels.push(props);
    });
    return null;
  },
}));
vi.mock('../Minimap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../Minimap')>()),
  Minimap: (props: MinimapProps) => {
    useLayoutEffect(() => {
      seen.minimaps.push(props);
    });
    return null;
  },
}));
vi.mock('../../render/components/RenderViewport3D', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../render/components/RenderViewport3D')>()),
  RenderViewport3D: () => {
    seen.gridRenders += 1;
    return null;
  },
}));

const GODSWORD = 11802;
const FRESH_LOADOUT = { equipment: {}, inventory: createEmptyInventory(), supplies: createEmptyCombatSupplies() };

const panels = () => seen.panels as PanelProps[];
const minimaps = () => seen.minimaps as MinimapProps[];
const panel = () => panels().at(-1) ?? expect.fail('No side panel');
const minimap = () => minimaps().at(-1) ?? expect.fail('No minimap');
const lit = (props: PanelProps, prayer: PrayerType) =>
  props.prayerVisualOverrides?.[prayer] ?? props.activePrayer === prayer;

describe('live input above the side panel and the minimap', () => {
  let nowMs: number;
  let frames: Map<number, FrameRequestCallback>;
  let audioEngine: AudioEngine;

  beforeEach(() => {
    nowMs = 0;
    frames = new Map();
    let nextId = 0;
    audioEngine = new AudioEngine();
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++nextId, callback);
      return nextId;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id);
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
  });

  afterEach(() => {
    cleanup();
    prayerFlickTimeline.reset();
    audioEngine.dispose();
    vi.restoreAllMocks();
    seen.panels = [];
    seen.minimaps = [];
    seen.gridRenders = 0;
  });

  function runFrame(timeMs: number): void {
    nowMs = timeMs;
    const queued = [...frames.values()];
    frames.clear();
    for (const callback of queued) callback(timeMs);
  }

  interface MountOptions {
    readonly instantPrayer?: boolean;
    readonly inputLagMs?: number;
    readonly sceneState?: SimulationState;
  }

  /** App's arrangement, one tick into a live fight, wielding a godsword. */
  function mount({ instantPrayer = false, inputLagMs = 100, sceneState }: MountOptions = {}) {
    let params = {
      activeMechanicsConfig: { ...DEFAULT_MECHANICS_CONFIG, infiniteHealth: true },
      attackStylePerCategory: {},
      autoAdvance: true,
      pauseWhenUnfocused: false,
      modalPaused: false,
      fightStartCountdownTicks: null,
      audioEngine,
      eventAudioPlayerRef: { current: new EventAudioPlayer(audioEngine) },
      frameSoundTrackerRef: { current: new FrameSoundTracker(audioEngine) },
      getEncounterEquipment: () => FRESH_LOADOUT.equipment,
      getEncounterInventory: () => FRESH_LOADOUT.inventory,
      getEncounterSupplies: () => FRESH_LOADOUT.supplies,
      setEncounterSupplies: vi.fn(),
      isFullyLoaded: true,
      instantInventoryEnabled: instantPrayer,
      instantPrayerEnabled: instantPrayer,
      objTypeLoader: null,
      persistEquipmentEncounterKind: null,
      playerConfig: DEFAULT_PLAYER_CONFIG,
      getReplayUiState: () => ({ activeGamePanelTab: 'inventory' as const }),
      onReplayUiStateChange: vi.fn(),
      rendererType: 'none' as const,
      sceneState: { kind: 'lobby' as const },
      setPlayerConfig: vi.fn(),
      setSceneState: vi.fn(),
      speedMultiplier: 1,
      inputLagMs,
      updateAttackStylePerCategory: vi.fn(),
    };
    const tabs = new GamePanelTabStore();
    let hostRenders = 0;
    let wiring!: ReturnType<typeof useSimulationWiring>;
    function Host() {
      hostRenders += 1;
      wiring = useSimulationWiring(params);
      const { inputPresentation } = resolveInputPresentationForDisplay(wiring.replay.replayMode, {
        armedSpell: null,
        inputPresentation: wiring.inputPresentation,
        targetTile: wiring.targetTile,
      });
      return (
        <GamePanelTabProvider store={tabs}>
          <Grid
            simulationState={wiring.replay.displayState}
            sceneState={sceneState}
            inputPresentation={inputPresentation}
            encounterKind="yama_p3"
            rendererType="webgl"
            showCoordinates={false}
            onTileClick={vi.fn()}
            onPrayerChange={wiring.handlePrayerChange}
            onQuickPrayerToggle={() => wiring.handleQuickPrayerToggle([PrayerType.ProtectMagic])}
            onRunToggle={wiring.handleRunToggle}
            onSpecialAttackToggle={wiring.handleSpecialAttackToggle}
            onAttackStyleChange={wiring.handleAttackStyleChange}
            onSelectedSpellChange={wiring.handleSelectedSpellChange}
          />
        </GamePanelTabProvider>
      );
    }
    const { rerender } = render(<Host />);
    const engine = new SimulationEngine({
      encounter: new YamaEncounter(undefined, 1234),
      combatSeed: 5678,
      startPos: [31, 37],
    });
    act(() => wiring.setEngine(engine));
    act(() => {
      engine.setEquipment({ weapon: GODSWORD });
      wiring.publishEngineState(engine.getState());
    });
    act(() => runFrame(600));
    expect(engine.currentTick).toBe(1);
    nowMs = 700;
    const update = (changes: Partial<typeof params>) => {
      params = { ...params, ...changes };
      rerender(<Host />);
    };
    return { wiring: () => wiring, engine, tabs, update, aboveRenders: () => [hostRenders, seen.gridRenders] };
  }

  it.each<[string, () => void, () => unknown, unknown, unknown]>([
    [
      'a prayer',
      () => panel().onPrayerChange(PrayerType.ProtectMagic),
      () => [lit(panel(), PrayerType.ProtectMagic), panel().anyPrayerActive, minimap().hasPredictedPrayer],
      [false, false, false],
      [true, true, true],
    ],
    [
      'the run orb',
      () => minimap().onRunToggle(),
      () => [panel().isRunEnabled, minimap().isRunEnabled],
      [true, true],
      [false, false],
    ],
    [
      'the special attack orb',
      () => minimap().onSpecialAttackToggle(),
      () => [panel().isSpecialAttackActive, minimap().isSpecialAttackActive],
      [false, false],
      [true, true],
    ],
    ['an attack style', () => panel().onAttackStyleChange?.(2), () => panel().selectedAttackStyleIndex, 1, 2],
    [
      'an autocast spell',
      () => panel().onSelectedSpellChange?.('Ice Barrage'),
      () => panel().selectedSpell,
      createEmptyCombatSupplies().selectedSpell,
      'Ice Barrage',
    ],
  ])('shows %s at the click without rendering Grid or anything above it', (_name, click, shown, before, after) => {
    const { engine, aboveRenders } = mount();
    expect(shown()).toEqual(before);
    const above = aboveRenders();
    act(click);
    expect(shown()).toEqual(after);
    expect(aboveRenders()).toEqual(above);

    act(() => runFrame(1200));
    expect(engine.currentTick).toBe(2);
    expect(panel().simulationState?.currentTick).toBe(2);
    expect(shown()).toEqual(after);
  });

  it('renders the minimap for a click only when an orb changes', () => {
    const { wiring } = mount();
    const before = minimaps().length;
    act(() => wiring().handlePrayerChange(PrayerType.ProtectMelee));
    expect(minimap().hasPredictedPrayer).toBe(true);
    expect(minimaps()).toHaveLength(before + 1);

    act(() => wiring().handlePrayerChange(PrayerType.ProtectMagic));
    expect(lit(panel(), PrayerType.ProtectMagic)).toBe(true);
    expect(minimaps()).toHaveLength(before + 1);
  });

  it('predicts the prayer slot at the click under Instant Prayer, also without rendering Grid', () => {
    const { aboveRenders } = mount({ instantPrayer: true });
    const above = aboveRenders();
    act(() => panel().onPrayerChange(PrayerType.ProtectMagic));
    act(() => panel().onPrayerChange(PrayerType.ProtectRange));
    expect(panel()).toMatchObject({ activePrayer: PrayerType.ProtectRange, prayerVisualOverrides: {} });
    expect(aboveRenders()).toEqual(above);
  });

  describe('outside act, as an animation frame runs it', () => {
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    let actEnvironment: boolean | undefined;
    beforeEach(() => {
      actEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
    });
    afterEach(() => {
      environment.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
    });

    it.each([
      { instantPrayer: false, interrupt: false },
      { instantPrayer: true, interrupt: false },
      { instantPrayer: false, interrupt: true },
      { instantPrayer: true, interrupt: true },
    ])('retires every preview in the commit of the tick that answers it ($instantPrayer, $interrupt)', async ({
      instantPrayer,
      interrupt,
    }) => {
      const { engine, tabs } = mount({ instantPrayer });
      act(() => {
        panel().onPrayerChange(PrayerType.ProtectMagic);
        minimap().onRunToggle();
        minimap().onSpecialAttackToggle();
        panel().onAttackStyleChange?.(2);
        panel().onSelectedSpellChange?.('Ice Barrage');
      });
      seen.panels = [];
      seen.minimaps = [];

      environment.IS_REACT_ACT_ENVIRONMENT = false;
      runFrame(1200);
      expect(engine.currentTick).toBe(2);
      // Nothing is committed inside the frame itself, so what follows is React's own batching.
      expect(panels()).toEqual([]);
      // A synchronous update landing before React gets to the tick's.
      if (interrupt) flushSync(() => tabs.set('prayer'));
      await vi.waitFor(() => expect(panel().simulationState?.currentTick).toBe(2));
      await new Promise((resolve) => setTimeout(resolve, 20));

      for (const props of panels()) {
        expect(props.simulationState?.currentTick).toBe(2);
        expect(lit(props, PrayerType.ProtectMagic)).toBe(true);
        expect(props).toMatchObject({
          // Answered: the state's own prayer, with no preview left over it.
          activePrayer: PrayerType.ProtectMagic,
          prayerVisualOverrides: {},
          isRunEnabled: false,
          isSpecialAttackActive: true,
          selectedAttackStyleIndex: 2,
          selectedSpell: 'Ice Barrage',
        });
      }
      expect(minimaps().length).toBeGreaterThan(0);
      for (const props of minimaps()) {
        expect(props).toMatchObject({ hasPredictedPrayer: true, isRunEnabled: false, isSpecialAttackActive: true });
        expect(props.simulationState.currentTick).toBe(2);
      }
    });
  });

  describe('a quick-prayer click', () => {
    const orb = () => [minimap().isQuickPrayerActive, minimap().hasPredictedPrayer, panel().quickPrayersActive];
    const book = () => lit(panel(), PrayerType.ProtectMagic);

    it.each([
      0, 100,
    ])('turns the whole orb on and off at once, and the book at the tick, with %i ms lag', (inputLagMs) => {
      const { engine } = mount({ inputLagMs });
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([true, true, true]);
      expect(book()).toBe(false);

      act(() => runFrame(1200));
      expect(engine.activePrayer).toBe(PrayerType.ProtectMagic);
      expect([...orb(), book()]).toEqual([true, true, true, true]);

      nowMs = 1300;
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([false, false, false]);
      expect(book()).toBe(true);

      act(() => runFrame(1800));
      expect(engine.activePrayer).toBeNull();
      expect([...orb(), book()]).toEqual([false, false, false, false]);
    });

    it('renders neither Grid nor anything above it', () => {
      const { aboveRenders } = mount();
      const above = aboveRenders();
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([true, true, true]);
      expect(aboveRenders()).toEqual(above);
    });

    it('flips back with a second click before either lands', () => {
      const { engine } = mount();
      act(() => minimap().onQuickPrayerToggle?.());
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([false, false, false]);
      act(() => runFrame(1200));
      expect(engine.activePrayer).toBeNull();
      expect(orb()).toEqual([false, false, false]);
    });

    it('stays lit through a tick that runs before the click arrives', () => {
      const { engine } = mount();
      nowMs = 1150;
      act(() => minimap().onQuickPrayerToggle?.());
      act(() => runFrame(1200));
      expect(engine.activePrayer).toBeNull();
      expect(orb()).toEqual([true, true, true]);
      act(() => runFrame(1800));
      expect(engine.activePrayer).toBe(PrayerType.ProtectMagic);
      expect(orb()).toEqual([true, true, true]);
    });

    it('leaves the orb dark without prayer points', () => {
      const { engine } = mount();
      engine.prayerState.points = 0;
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([false, false, false]);
    });

    it('turns the flag off when a single prayer is clicked, keeping the icon for what stays lit', () => {
      mount();
      act(() => minimap().onQuickPrayerToggle?.());
      act(() => panel().onPrayerChange(PrayerType.ProtectMelee));
      expect(orb()).toEqual([false, true, false]);
    });

    it('predicts the book as well under Instant Prayer, at every click', () => {
      const { engine } = mount({ instantPrayer: true });
      for (const active of [true, false, true]) {
        act(() => minimap().onQuickPrayerToggle?.());
        expect([...orb(), book()]).toEqual([active, active, active, active]);
      }
      // Every click still on its way is judged by the points there are when it lands.
      engine.prayerState.points = 0;
      act(() => panel().onPrayerChange(PrayerType.ProtectRange));
      expect(orb()).toEqual([false, false, false]);
    });

    it.each([
      false,
      true,
    ])('drops a click that the end of the prayers beat to the tick (instant=%s)', (instantPrayer) => {
      const { engine, wiring } = mount({ instantPrayer });
      nowMs = 1150;
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([true, true, true]);
      // The tick took the last prayer point, or the player.
      const ended = engine.getState();
      act(() => wiring().publishEngineState({ ...ended, prayerState: { ...ended.prayerState, points: 0 } }));
      expect(orb()).toEqual([false, false, false]);
      act(() => wiring().publishEngineState({ ...ended, isAlive: false }));
      expect(orb()).toEqual([false, false, false]);
    });

    it('follows a prayer clicked behind it until that click is answered as well', () => {
      const { engine } = mount();
      act(() => minimap().onQuickPrayerToggle?.());
      // The same prayer, off again; the tick at 1200 answers the quick prayers alone.
      nowMs = 1150;
      act(() => panel().onPrayerChange(PrayerType.ProtectMagic));
      expect(orb()).toEqual([false, false, false]);
      act(() => runFrame(1200));
      expect(engine.activePrayer).toBe(PrayerType.ProtectMagic);
      expect(orb()).toEqual([false, false, false]);
      act(() => runFrame(1800));
      expect(engine.activePrayer).toBeNull();
      expect(orb()).toEqual([false, false, false]);
    });

    it('holds until both clicks land when lowering the lag lets the second overtake the first', () => {
      const { engine, update } = mount({ inputLagMs: 1000 });
      act(() => minimap().onQuickPrayerToggle?.());
      update({ inputLagMs: 0 });
      nowMs = 1100;
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([false, false, false]);
      // Only the second is in by this tick, so it is the one that turns them on.
      act(() => runFrame(1200));
      expect(engine.activePrayer).toBe(PrayerType.ProtectMagic);
      expect(orb()).toEqual([false, false, false]);
      act(() => runFrame(1800));
      expect(engine.activePrayer).toBeNull();
      expect(orb()).toEqual([false, false, false]);
    });

    it('goes dark when training takes the run and drops the click', () => {
      const { wiring } = mount();
      act(() => minimap().onQuickPrayerToggle?.());
      expect(orb()).toEqual([true, true, true]);
      act(() => {
        wiring().training.claim();
        wiring().training.setLearnerInput('blocked');
      });
      expect(orb()).toEqual([false, false, false]);
    });

    it('leaves single prayer clicks showing on the orb as they do in the book', () => {
      mount();
      act(() => panel().onPrayerChange(PrayerType.ProtectMagic));
      act(() => runFrame(1200));
      nowMs = 1300;
      // On and off within a tick: the book keeps the committed prayer lit until the tick answers.
      act(() => panel().onPrayerChange(PrayerType.ProtectRange));
      act(() => panel().onPrayerChange(PrayerType.ProtectRange));
      expect(book()).toBe(true);
      expect(orb()).toEqual([false, true, false]);
    });
  });

  it('keeps the preview of a style picked again before the first pick lands', () => {
    const { wiring, engine } = mount();
    act(() => panel().onAttackStyleChange?.(2));
    act(() => panel().onAttackStyleChange?.(2));
    expect(panel().selectedAttackStyleIndex).toBe(2);

    const styles = vi.spyOn(engine, 'setSelectedAttackStyleIndex');
    act(() => runFrame(1200));
    expect(styles.mock.calls).toEqual([[2], [2]]);
    expect(wiring().inputPresentation.resolve(engine.getState()).selectedAttackStyleIndex).toBeUndefined();
  });

  it('shows a special attack that training queued by itself only from the next draw above or preview, on both', () => {
    const { engine, tabs } = mount();
    const special = () => [panel().isSpecialAttackActive, minimap().isSpecialAttackActive];
    engine.queueSpecialAttackToggle();
    act(() => tabs.set('prayer'));
    expect(panel().activeTab).toBe('prayer');
    expect(special()).toEqual([false, false]);

    act(() => minimap().onRunToggle());
    expect(special()).toEqual([true, true]);
  });

  it('keeps what the adapters subscribe to and the viewport reads stable across ticks', () => {
    const { wiring } = mount();
    const { subscribe, getTargetTile, getStartPositionPreparation } = wiring().inputPresentation;
    act(() => runFrame(1200));
    expect(wiring().inputPresentation).toMatchObject({ subscribe, getTargetTile, getStartPositionPreparation });
  });

  it.each([
    { clock: 'the live clock without input lag', autoAdvance: true },
    { clock: 'manual stepping', autoAdvance: false },
  ])('keeps a prayer lit from the click to the tick that answers it on $clock', ({ autoAdvance }) => {
    const { wiring, update } = mount({ inputLagMs: 0 });
    update({ autoAdvance });
    act(() => {
      panel().onPrayerChange(PrayerType.ProtectMagic);
      minimap().onRunToggle();
    });
    // Queued already, but still the client's own bit over the committed state.
    expect(panel()).toMatchObject({ activePrayer: null, prayerVisualOverrides: { [PrayerType.ProtectMagic]: true } });
    expect(minimap().hasPredictedPrayer).toBe(true);

    act(() => wiring().fastForwardTicks(2));
    expect(panel()).toMatchObject({ activePrayer: PrayerType.ProtectMagic, prayerVisualOverrides: {} });
    expect([panel().isRunEnabled, minimap().isRunEnabled]).toEqual([false, false]);
  });

  it('leaves neither model behind when Instant Prayer is switched with a click in flight', () => {
    const { update } = mount();
    act(() => panel().onPrayerChange(PrayerType.ProtectMagic));
    update({ instantInventoryEnabled: true, instantPrayerEnabled: true });
    expect(panel()).toMatchObject({ activePrayer: null, prayerVisualOverrides: {} });

    act(() => panel().onPrayerChange(PrayerType.ProtectRange));
    expect(panel().activePrayer).toBe(PrayerType.ProtectRange);
    update({ instantInventoryEnabled: false, instantPrayerEnabled: false });
    expect(panel()).toMatchObject({ activePrayer: null, prayerVisualOverrides: {} });
  });

  it.each(['a reset', 'an engine swap'])('drops every preview on %s, whose buffered inputs will never land', (how) => {
    const { wiring } = mount();
    act(() => {
      panel().onPrayerChange(PrayerType.ProtectMagic);
      minimap().onRunToggle();
      minimap().onSpecialAttackToggle();
    });
    const fresh = new SimulationEngine({ encounter: new YamaEncounter(undefined, 4321) });
    act(() => (how === 'a reset' ? wiring().handleReset() : wiring().setEngine(fresh)));
    expect(lit(panel(), PrayerType.ProtectMagic)).toBe(false);
    expect([panel().isRunEnabled, minimap().isRunEnabled]).toEqual([true, true]);
    expect([panel().isSpecialAttackActive, minimap().isSpecialAttackActive]).toEqual([false, false]);
  });

  it("shows a replay's recorded input, then the live player's again once it is left", () => {
    const { wiring, engine, aboveRenders } = mount();
    // Recorded with the quick prayers on and running off.
    act(() => {
      minimap().onQuickPrayerToggle?.();
      minimap().onRunToggle();
    });
    act(() => runFrame(1200));
    expect(engine.getState()).toMatchObject({ currentTick: 2, quickPrayersActive: true, isRunEnabled: false });
    act(() => wiring().replay.controlProps.onEnterReplay());
    act(() => wiring().replay.controlProps.onSeek(2));
    expect(wiring().replay).toMatchObject({ replayMode: true, displayState: { currentTick: 2 } });

    // Nothing the live input would show reaches the adapters, not even over a new live state.
    const commits = panels().length;
    act(() => wiring().setSimulationState({ ...engine.getState(), quickPrayersActive: false, isRunEnabled: true }));
    expect(panels().length).toBeGreaterThan(commits);
    expect(panel()).toMatchObject({
      activePrayer: PrayerType.ProtectMagic,
      prayerVisualOverrides: {},
      anyPrayerActive: true,
      quickPrayersActive: true,
      isRunEnabled: false,
      isSpecialAttackActive: false,
      selectedAttackStyleIndex: 1,
      selectedSpell: createEmptyCombatSupplies().selectedSpell,
    });
    expect(minimap()).toMatchObject({ hasPredictedPrayer: true, isQuickPrayerActive: true, isRunEnabled: false });

    act(() => wiring().replay.controlProps.onExitReplay());
    expect(wiring().replay.replayMode).toBe(false);
    const above = aboveRenders();
    act(() => minimap().onRunToggle());
    expect([panel().isRunEnabled, minimap().isRunEnabled]).toEqual([true, true]);
    expect(aboveRenders()).toEqual(above);
  });

  it('builds one state for a live tick that no input lands on', () => {
    const { engine } = mount();
    const getState = vi.spyOn(engine, 'getState');
    act(() => runFrame(1200));
    expect(engine.currentTick).toBe(2);
    expect(getState).toHaveBeenCalledOnce();
  });

  it('keeps the orbs on the live fight while a training frame stands in for the scene', () => {
    const frame = new SimulationEngine({ encounter: new YamaEncounter(undefined, 1) }).getState();
    const sceneState = { ...frame, isRunEnabled: false, quickPrayersActive: true };
    mount({ sceneState });
    expect(minimap().simulationState).toBe(sceneState);
    expect(minimap()).toMatchObject({ isRunEnabled: true, isQuickPrayerActive: false });
    act(() => minimap().onSpecialAttackToggle());
    expect(minimap()).toMatchObject({ isRunEnabled: true, isSpecialAttackActive: true });
  });
});
