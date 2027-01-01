// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor as rtlWaitFor, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App, { App as HarnessApp } from '../App';
import { getByLabel, queryByLabel } from '../components/__tests__/byLabel';
import { DraggablePanel } from '../components/DraggablePanel';
import type { GridLobbyExplore, GridProps } from '../components/Grid';
import type { TopChromeProps } from '../components/launcher/TopChrome';
import { PanelSnapRegistryProvider } from '../components/snap/PanelSnapRegistry';
import { trainingCourseForEncounterKind } from '../components/trainingCourses';
import { ReplayPresentationProvider } from '../contexts/ReplayPresentationContext';
import type { useSettingsContext } from '../contexts/SettingsContext';
import type { useSimulationContext } from '../contexts/SimulationContext';
import { setArenaConfig } from '../core/constants';
import { ReplayRecorder } from '../core/ReplayRecorder';
import type { ReplayPresentationState } from '../core/replayPresentation';
import type { SimulationEngine } from '../core/SimulationEngine';
import { EQUIPMENT_PRESETS } from '../data/playerPresets';
import { getPresetsForEncounter } from '../data/tilePackPresets';
import type { DevHarnessSource } from '../harness/devHarnessTypes';
import { PANEL_FILTER_STORAGE_KEY } from '../hooks/panelFilterState';
import { TILE_MARKER_DEFAULTS, TILE_MARKER_STORAGE_KEY } from '../hooks/tileMarkerState';
import type { LessonOpening } from '../hooks/trainingHost';
import { AUTO_SETTLE_MS } from '../hooks/useAutoOverlayScale';
import type { UIPosition } from '../hooks/usePersistedSettings';
import { lessonPlaceMarkers } from '../hooks/useTraining';
import type { RenderStatus } from '../render/core/renderer';
import type { StepMarksInput } from '../render/ghost/stepMarksInput';
import { ReplayPresentationStateSchema } from '../replay/format/presentationFormat';
import * as replayCapture from '../replay/replayCapture';
import { itemStatsAvailable, loadItemStats } from '../training/__tests__/testEngine';
import { TECHS } from '../training/catalog';
import { TRAINING_HELP_KEY } from '../training/help';
import { loadPracticePath, recordPracticeStart, recordSoloVerdict, resetAllTechProgress } from '../training/progress';
import { TUTORIAL_PROGRESS_KEY } from '../tutorial/persistence';
import { createEmptyCombatSupplies } from '../types/encounterLoadout';
import type { ReplayPracticeControls } from '../types/replayPractice';
import type { TileMarker } from '../types/tileMarkers';
import { animationFrames } from '../util/animationFrames';
import { DEVICE_MODE_STORAGE_KEY, resetDeviceModeForTests, setDeviceMode } from '../util/deviceMode';
import { detectGpuStatus } from '../util/gpuDetection';
import { deleteSetting, loadSetting, saveSetting } from '../util/storage';

const cacheBootstrapTestState = vi.hoisted(() => ({
  isFullyLoaded: false,
  objTypeLoader: null as Awaited<ReturnType<typeof loadItemStats>> | null,
  /** The cache's NPC names, which seeding the default outlines waits for; none unless a test brings them. */
  npcTypeLoader: null as { load: (id: number) => { name: string } } | null,
}));
/** Whether the drawers build their content while closed, as they really do (lazyDrawer). */
const drawersBuiltClosed = vi.hoisted(() => ({ on: false }));
const drawerRenders = vi.hoisted(() => ({ plugins: vi.fn(), settings: vi.fn(), app: vi.fn() }));

/** Whether an encounter's setup draws its loadout editor, two thirds of it: only for the tests about the loadout. */
const loadoutEditor = vi.hoisted(() => ({ on: false }));
vi.mock('../components/EncounterLoadoutSection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/EncounterLoadoutSection')>();
  const EncounterLoadoutSection: typeof actual.EncounterLoadoutSection = (props) =>
    loadoutEditor.on ? <actual.EncounterLoadoutSection {...props} /> : null;
  return { ...actual, EncounterLoadoutSection };
});
vi.mock('../components/launcher/launcherIcons', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../components/launcher/launcherIcons')>()),
  LauncherIcon: (await import('../components/__tests__/appShellStubs')).BareLauncherIcon,
}));
vi.mock('../components/PluginsPanel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/PluginsPanel')>();
  const { lazyDrawer } = await import('../components/__tests__/appShellStubs');
  return { ...actual, PluginsPanel: lazyDrawer(actual.PluginsPanel, () => drawersBuiltClosed.on) };
});
vi.mock('../components/SettingsSidebar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/SettingsSidebar')>();
  const { lazyDrawer } = await import('../components/__tests__/appShellStubs');
  return { ...actual, SettingsSidebar: lazyDrawer(actual.SettingsSidebar, () => drawersBuiltClosed.on) };
});
// Probe one unconditional body child per drawer, retaining the real controls.
vi.mock('../components/ui/OsrsToggle', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/ui/OsrsToggle')>();
  const OsrsToggle: typeof actual.OsrsToggle = (props) => {
    if (props.accessibleLabel === 'Anti Drag') drawerRenders.plugins();
    return <actual.OsrsToggle {...props} />;
  };
  return { ...actual, OsrsToggle };
});
vi.mock('../components/CollapsibleSection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/CollapsibleSection')>();
  const CollapsibleSection: typeof actual.CollapsibleSection = (props) => {
    if (props.title === 'Simulation') drawerRenders.settings();
    return <actual.CollapsibleSection {...props} />;
  };
  return { ...actual, CollapsibleSection };
});
vi.mock('../hooks/useAutoOverlayScale', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useAutoOverlayScale')>();
  const useAutoOverlayScales: typeof actual.useAutoOverlayScales = (...args) => {
    drawerRenders.app();
    return actual.useAutoOverlayScales(...args);
  };
  return { ...actual, useAutoOverlayScales };
});

/**
 * Most waits here are for a value App hands over without touching the DOM, so only the poll sees it:
 * Testing Library's default 50 ms poll was a third of this file's time.
 */
const waitFor: typeof rtlWaitFor = (callback, options) => rtlWaitFor(callback, { interval: 5, ...options });

afterEach(() => {
  for (const probe of Object.values(drawerRenders)) probe.mockClear();
});
const layoutCaptureTestState = vi.hoisted(() => ({
  enabled: false,
  width: 1000,
  height: 800,
  setExclusion: null as ((enabled: boolean) => void) | null,
}));

vi.mock('../util/gpuDetection', () => ({
  detectGpuStatus: vi.fn(() => ({
    status: 'hardware',
    renderer: 'Test GPU',
    vendor: 'Test Vendor',
  })),
}));

vi.mock('../hooks/useCacheBootstrap', () => ({
  useCacheBootstrap: () => ({
    bootstrapState: {
      cacheDownloadState: { status: cacheBootstrapTestState.isFullyLoaded ? 'success' : 'idle' },
      isFullyLoaded: cacheBootstrapTestState.isFullyLoaded,
    },
    loaders: {
      animationSystem: null,
      enumTypeLoader: null,
      locModelLoader: null,
      mapLoader: null,
      minimapNpcDotUrl: null,
      modelLoader: null,
      npcModelLoader: null,
      npcTypeLoader: cacheBootstrapTestState.npcTypeLoader,
      objTypeLoader: cacheBootstrapTestState.objTypeLoader,
      overlayLoader: null,
      playerModelLoader: null,
      spotAnimLoader: null,
      spotAnimModelLoader: null,
      structTypeLoader: null,
      textureLoader: null,
      underlayLoader: null,
    },
    actions: { handleCacheRetry: vi.fn() },
  }),
}));

type GridTopChrome = Pick<
  TopChromeProps,
  'menu' | 'settings' | 'plugins' | 'explore' | 'training' | 'showFps' | 'elevated' | 'replaySuppressed'
>;

const arenaProps = vi.hoisted(() => ({
  current: null as {
    onSceneReady?: () => void;
    statusBarsShowValues?: boolean;
    overlayScale?: number;
    chromeScale?: number;
    stretchedModePluginEnabled?: boolean;
    replayPaused?: boolean;
    replayPractice?: ReplayPracticeControls;
    exitReplay?: () => void;
    enterReplay?: () => void;
    takeOver?: () => void | Promise<void>;
    /** What Home Teleport and "Return to lobby" call (Grid's `onReturnToLobby`). */
    returnToLobby?: () => void;
    onUiScaleChange?: (scale: number) => void;
    uiScale?: number;
    renderStatus?: RenderStatus;
    onRenderStatusChange?: (status: RenderStatus) => void;
    graphicsHeld?: boolean;
    graphicsHeldActivity?: 'fight' | 'replay' | null;
    topChrome?: GridTopChrome;
    onRestart?: () => void;
    viewportInsets?: { left: number; right: number; top: number; bottom: number };
    stepMarks?: StepMarksInput | null;
    tileMarkers?: readonly TileMarker[];
    tickCounterNumber?: { readonly value: number | null; readonly max: number };
    engine?: SimulationEngine | null;
    loadout?: TopChromeProps['loadout'];
    lessonOpening?: LessonOpening | null;
    /** Everything App hands Grid, and the contexts GridProviders builds beside it. */
    grid?: Partial<GridProps>;
    simulation?: ReturnType<typeof useSimulationContext>;
    settings?: ReturnType<typeof useSettingsContext>;
    lobbyExplore?: GridLobbyExplore;
  } | null,
}));

vi.mock('../components/Grid', async () => {
  const { useEffect, useState } = await import('react');
  const { DraggablePanel } = await import('../components/DraggablePanel');
  const { useSimulationContext } = await import('../contexts/SimulationContext');
  const { useSettingsContext } = await import('../contexts/SettingsContext');
  const { LobbyExplore } = await import('../components/LobbyExplore');
  return {
    Grid: (props: {
      sceneOverlay?: ReactNode;
      onSceneReady?: () => void;
      statusBarsShowValues?: boolean;
      compactOrbs?: boolean;
      overlayScale?: number;
      chromeScale?: number;
      zukSetTimerPosition?: UIPosition | null;
      topChrome?: GridTopChrome;
      onRestart?: () => void;
      replayPractice?: ReplayPracticeControls;
      renderStatus?: RenderStatus;
      onRenderStatusChange?: (status: RenderStatus) => void;
      graphicsHeld?: boolean;
      graphicsHeldActivity?: 'fight' | 'replay' | null;
      loadout?: TopChromeProps['loadout'];
      lobbyExplore?: GridLobbyExplore;
    }) => {
      const simulation = useSimulationContext();
      const settings = useSettingsContext();
      const [exclude, setExclusion] = useState(false);
      layoutCaptureTestState.setExclusion = setExclusion;
      arenaProps.current = {
        ...props,
        replayPaused: simulation?.replayPaused,
        exitReplay: simulation?.replayControls?.onExitReplay,
        enterReplay: simulation?.replayControls?.onEnterReplay,
        takeOver: simulation?.replayControls?.onTakeOver,
        returnToLobby: simulation?.onReturnToLobby,
        onUiScaleChange: settings?.onUiScaleChange,
        uiScale: settings?.uiScale,
        viewportInsets: settings?.viewportInsets,
        stepMarks: simulation?.stepMarks,
        tileMarkers: simulation?.tileMarkers,
        tickCounterNumber: simulation?.tickCounterNumber,
        engine: simulation?.engine,
        grid: props,
        simulation,
        settings,
      };
      useEffect(() => props.onSceneReady?.(), [props.onSceneReady]);
      // What App hands the desktop top chrome (launcher/TopChrome.tsx, tested on its own): the menu's
      // buttons (Settings first) and Plugins, drawn here at the chrome's zoom. The row moves past the
      // open Settings drawer rather than tucking under it.
      const top = props.topChrome;
      const chrome = top && (
        <>
          <nav
            aria-label="Game menu"
            style={{ zoom: props.chromeScale, left: top.settings.open ? top.settings.inset : 0 }}
          >
            {top.menu.items}
          </nav>
          {top.plugins && (
            <nav
              className="top-chrome-plugins"
              style={{ zoom: props.chromeScale, right: top.plugins.open ? top.plugins.inset : 0 }}
              inert={top.plugins.open && top.plugins.inset === 0}
            >
              <button type="button" title="Open Plugins" aria-pressed={top.plugins.open} onClick={top.plugins.onToggle}>
                Plugins
              </button>
            </nav>
          )}
        </>
      );
      // The layout-capture test mounts the real placement/registry path under App
      // without requiring the unrelated GPU/cache-backed Grid contents.
      if (layoutCaptureTestState.enabled && settings) {
        const boxes = [
          {
            name: 'game-panel',
            position: settings.gamePanelPosition,
            width: 200,
            height: 200,
            changed: settings.onGamePanelPositionChange,
          },
          {
            name: 'minimap',
            position: props.compactOrbs ? settings.compactOrbsPosition : settings.minimapPosition,
            width: 160,
            height: 100,
            changed: props.compactOrbs ? settings.onCompactOrbsPositionChange : settings.onMinimapPositionChange,
          },
          {
            name: 'infobox-panel',
            position: settings.infoboxPosition ?? undefined,
            width: 100,
            height: 100,
            changed: settings.onInfoboxPositionChange,
          },
          {
            name: 'zuk-set-timer-overlay',
            position: props.zukSetTimerPosition ?? undefined,
            width: 208,
            height: 134,
            changed: undefined,
          },
        ];
        return (
          <>
            {chrome}
            {props.sceneOverlay}
            {boxes.map((box) => (
              <DraggablePanel
                key={box.name}
                dataTutorial={box.name}
                defaultPosition={{ x: 359, y: 74, anchorX: 'left', anchorY: 'top' }}
                position={box.position}
                width={box.width}
                height={box.height}
                scale={box.name === 'zuk-set-timer-overlay' ? props.overlayScale : settings.uiScale}
                viewportWidth={layoutCaptureTestState.width}
                viewportHeight={layoutCaptureTestState.height}
                exclusionRects={
                  exclude && box.name === 'game-panel' ? [{ left: 500, top: 0, right: 900, bottom: 1000 }] : undefined
                }
                onPositionChange={box.changed}
              >
                content
              </DraggablePanel>
            ))}
          </>
        );
      }
      return (
        <>
          {chrome}
          {props.sceneOverlay}
          {/* The real Explore, in a 1440x900 desktop scene. */}
          {props.lobbyExplore && (
            <LobbyExplore
              {...props.lobbyExplore}
              width={1440}
              height={900}
              mobile={false}
              webgl={false}
              onViewChange={() => {}}
            />
          )}
        </>
      );
    },
  };
});

/** A recorder's layout with every choice the opposite of the defaults. */
const RECORDED_LAYOUT: ReplayPresentationState = {
  clientLayoutMode: 'classic',
  frame: { width: 1000, height: 800 },
  insets: { left: 0, right: 0 },
  uiScale: 2,
  panels: {
    gamePanel: { x: 1, y: 2, anchorX: 'left', anchorY: 'top' },
    minimap: { x: 3, y: 4, anchorX: 'left', anchorY: 'top' },
    compactOrbs: { x: 5, y: 6, anchorX: 'left', anchorY: 'top' },
    infobox: null,
    zukSetTimer: null,
  },
  variants: {
    activeGamePanelTab: 'prayer',
    compactOrbsEnabled: true,
    compactOrbsLayout: 'horizontal',
    compactOrbsOrder: ['special', 'run', 'prayer', 'hitpoints'],
    infoboxPinTarget: 'free',
    showCoordinates: true,
    fixedChatboxVisible: false,
    resizableChatboxVisible: false,
  },
};

describe('BrowserSupportGate', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    cacheBootstrapTestState.isFullyLoaded = false;
  });

  it('blocks the app when WebGL2 is unavailable', () => {
    vi.mocked(detectGpuStatus).mockReturnValueOnce({
      status: 'no-webgl2',
      renderer: null,
      vendor: null,
    });
    const { container } = render(<App />);

    expect(container.querySelector('.browser-support')).not.toBeNull();
    expect(screen.getByRole('heading', { name: '3D graphics unavailable' })).toBeDefined();
    expect(screen.queryByTitle('Open Settings')).toBeNull();
  });

  it('does not block the app when WebAssembly is unavailable', () => {
    vi.stubGlobal('WebAssembly', undefined);
    cacheBootstrapTestState.isFullyLoaded = true;
    const { container } = render(<App />);

    expect(container.querySelector('.browser-support')).toBeNull();
    expect(screen.getByTitle('Open Settings')).toBeDefined();
  });
});

describe('App', () => {
  // The menu is the top chrome's, drawn with the game (behind the loading screen until then).
  const withGame = () => {
    cacheBootstrapTestState.isFullyLoaded = true;
  };
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
  });
  const ctrlK = () => {
    act(() => {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    });
  };
  const quickSearch = () => screen.queryByRole('dialog', { name: 'Quick search' });

  it('stages native Tile Indicator color input until the final change event', () => {
    withGame();
    localStorage.removeItem('osrs-tile-indicators');
    const { container } = render(<App />);
    fireEvent.click(screen.getByTitle('Open Settings'));
    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByText('Tile Indicators'));
    const pluginsPanel = container.querySelector('.plugins-content');
    if (pluginsPanel === null) {
      throw new Error('Expected the Plugins panel to be rendered');
    }
    const swatch = pluginsPanel.querySelector<HTMLInputElement>('.ti-swatch input[type=color]');
    if (swatch === null) {
      throw new Error('Expected the first Tile Indicators color swatch to be rendered');
    }

    fireEvent.change(swatch, { target: { value: '#0e8fdb' } });
    expect(localStorage.getItem('osrs-tile-indicators')).toBeNull();

    fireEvent.input(swatch, { target: { value: '#112233' } });
    fireEvent.input(swatch, { target: { value: '#223344' } });
    fireEvent.input(swatch, { target: { value: '#445566' } });

    expect(swatch.value).toBe('#445566');
    expect(localStorage.getItem('osrs-tile-indicators')).toBeNull();

    fireEvent.change(swatch, { target: { value: '#445566' } });
    const storedConfig = JSON.parse(localStorage.getItem('osrs-tile-indicators') ?? '{}');
    expect(storedConfig.config.trueTile.color).toBe('#445566');
  });

  it('opens the quick search from the menu, and from it the shortcuts reference, which Ctrl+K closes', () => {
    withGame();
    render(<App />);

    const item = screen.getByRole('button', { name: /Quick search/ });
    expect(item.textContent).toContain('Ctrl+K');
    fireEvent.click(item);
    const field = within(quickSearch() ?? expect.fail('Expected the quick search')).getByRole('combobox');
    fireEvent.change(field, { target: { value: 'shortcuts reference' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(quickSearch()).toBeNull();
    const reference = screen.getByRole('heading', { name: 'Shortcuts' });
    // Not by way of the Settings drawer: it stays closed.
    expect(document.querySelector('.controls-overlay.open')).toBeNull();

    ctrlK();

    expect(reference.isConnected).toBe(false);
    expect(quickSearch()).not.toBeNull();
  });

  it("does nothing on Ctrl+K over an encounter's loadout editor", () => {
    withGame();
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    act(() => source.ref?.current?.ui.configureEncounter('zulrah', 'Zulrah', ''));
    const editor = getByLabel('[role="dialog"]', 'Zulrah');

    ctrlK();

    expect(quickSearch()).toBeNull();
    expect(editor.isConnected).toBe(true);
  });
});

describe('App tutorial setup isolation', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    deleteSetting('osrs-encounter-equipment');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  it("runs Learn's Tutorial Mode in its own options, pressed again too, saving none of it, and exits to the saved ones", async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    const savedMechanics = { yama_p3: { infiniteSpecialAttack: true } };
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ mechanicsConfigPerEncounter: savedMechanics }));
    const savedGear = { weapon: EQUIPMENT_PRESETS.yama_p3['max-mage'].equipment.weapon };
    saveSetting('osrs-encounter-equipment', {
      yama_p3: {
        equipment: savedGear,
        inventory: EQUIPMENT_PRESETS.yama_p3['max-mage'].inventory,
        supplies: EQUIPMENT_PRESETS.yama_p3['max-mage'].supplies,
      },
    });
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    const stored = () => ({
      settings: localStorage.getItem('osrs-yama-settings'),
      gear: JSON.stringify(loadSetting('osrs-encounter-equipment')),
    });
    const before = stored();
    /** The run on screen and the chrome around it, as one value to compare. */
    const run = () => ({
      held: harness().engine.isTutorialPaused(),
      tick: harness().engine.currentTick,
      mechanics: harness().engine.getState().mechanicsConfig,
      equipment: harness().engine.playerEquipment,
      completionOwnership: harness().engine.getRunConfig().completionOwnership,
      chooserOpen: document.querySelector('[data-training-menu]') !== null,
      exitTraining: menuButton('Exit lesson setup') !== null,
      menuPinned: arenaProps.current?.topChrome?.menu.pinned,
    });

    act(() => harness().ui.openEncounterPicker());
    fireEvent.click(pickerButton('Learn'));
    await waitFor(() => expect(harness().engine.getState().mechanicsConfig.infiniteHealth).toBe(true));
    const first = run();
    // Tutorial Mode plays the defaults, not the saved Infinite Special Attack, in the player's own gear.
    expect(first).toMatchObject({
      held: true,
      mechanics: { infiniteHealth: true, infiniteSpecialAttack: false },
      equipment: savedGear,
      completionOwnership: 'external-owned',
      chooserOpen: true,
      exitTraining: true,
      menuPinned: true,
    });
    expect(stored()).toEqual(before);

    // Learn is still offered while Tutorial Mode is on, and each press starts a run of its own, as the first.
    const fromPicker = () => fireEvent.click(pickerButton('Learn'));
    const fromSetupCard = () => {
      // The base fight's row: the first of the picker's Configure buttons, one per contract.
      fireEvent.click(within(encounterPicker()).getAllByRole('button', { name: 'Configure' })[0]);
      // The picker has closed, so this Learn is the card's own (EncounterPanel).
      fireEvent.click(document.querySelector('.encounter-tutorial-btn') ?? expect.fail("Missing the card's Learn"));
    };
    for (const [from, learnAgain] of [
      ['the encounter picker', fromPicker],
      ["the encounter's setup card", fromSetupCard],
    ] as const) {
      const previous = harness().engine;
      fireEvent.click(lessonsButton('Close lessons'));
      act(() => harness().ui.openEncounterPicker());
      learnAgain();
      await waitFor(() => expect(harness().engine, from).not.toBe(previous));
      await waitFor(() => expect(harness().sceneKind, from).toBe('encounter'));
      expect(run(), from).toEqual(first);
      expect(stored(), from).toEqual(before);
    }

    fireEvent.click(lessonsButton('Close lessons'));
    fireEvent.click(menuButton('Exit lesson setup') ?? expect.fail("Missing the menu's Exit lesson setup"));
    await waitFor(() => expect(harness().engine.getState().mechanicsConfig.infiniteHealth).toBe(false));
    expect(harness().engine.getState().mechanicsConfig.infiniteSpecialAttack).toBe(true);
    expect(harness().engine.playerEquipment).toEqual(savedGear);
    expect(stored()).toEqual(before);
  }, 30000);
});

describe('App simulated partner', () => {
  const MAGE = { slot: 1, roleId: 'yama-mage' };
  const MELEE = { slot: 1, roleId: 'yama-melee' };
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  /** Yama by its address, with a mage saved for it unless `settings` say otherwise. */
  async function enterWithMage(settings: object = {}) {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    localStorage.setItem(
      'osrs-yama-settings',
      JSON.stringify({ partnersPerEncounter: { yama_p3: [MAGE] }, ...settings }),
    );
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    act(() => harness().setAutoAdvance(false));
    return {
      harness,
      /** Who is in the fight on screen. */
      fighting: () => (harness().engine.getState().partners ?? []).map(({ roleId }) => roleId),
      saved: () => JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}').partnersPerEncounter,
      restart: () => act(() => arenaProps.current?.onRestart?.()),
    };
  }
  const partnerGroup = () => within(screen.getByRole('region', { name: 'Simulated partner' }));
  const choose = (name: string) => fireEvent.click(partnerGroup().getByRole('button', { name }));
  const configure = () => act(() => arenaProps.current?.loadout?.onOpen());

  it('holds a partner turned off or on, but no mechanic, from a fight still at tick 0', async () => {
    const { harness, fighting, restart } = await enterWithMage();
    configure();
    choose('Remove');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Waves' }));
    expect([harness().engine.currentTick, fighting()]).toEqual([0, ['yama-mage']]);
    expect(harness().engine.getMechanicsConfig().waves).toBe(false);
    closeSetup();
    restart();
    expect(fighting()).toEqual([]);
    expect(harness().engine.getMechanicsConfig().waves).toBe(false);

    // One chosen over a solo fight waits for its restart the same.
    configure();
    choose('Add simulated partner');
    choose('Mage');
    closeSetup();
    expect(fighting()).toEqual([]);
    restart();
    expect(fighting()).toEqual(['yama-mage']);
  }, 30000);

  it('starts a contract alone, and the base fight beside the saved partner again', async () => {
    const { harness, fighting, restart } = await enterWithMage();
    const enter = async (kind: string) => {
      const loadId = harness().sceneLoadId;
      act(() => harness().enterEncounter(kind));
      await waitFor(() => expect(harness().sceneLoadId).not.toBe(loadId));
      await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    };
    await enter('yama_p3_bloodied');
    expect(fighting()).toEqual([]);
    restart();
    expect(fighting()).toEqual([]);
    await enter('yama_p3');
    expect(fighting()).toEqual(['yama-mage']);
  }, 30000);

  it.each([
    ['a duo', [MAGE], [MELEE]],
    ['a solo fight', [], [MAGE]],
  ] as const)(
    "takes over %s on the recording's partners, from its first tick, leaving the saved choice for the restart",
    async (_run, recorded, next) => {
      const { harness, fighting, saved, restart } = await enterWithMage({
        partnersPerEncounter: { yama_p3: recorded },
      });
      act(() => harness().fastForwardTo(3));
      act(() => harness().ui.updateSetting('partnersPerEncounter', { yama_p3: next }));
      act(() => arenaProps.current?.enterReplay?.());
      // Tick 1 is played from the state before it: tick 0, which a setup edit can still reconfigure.
      act(() => arenaProps.current?.simulation?.replayControls?.onSeek(1));
      const watched = harness().engine;
      await act(async () => arenaProps.current?.takeOver?.());
      expect(harness().engine).not.toBe(watched);
      expect(harness().engine.currentTick).toBe(0);
      act(() => harness().ui.updateSetting('mechanicsConfigPerEncounter', { yama_p3: { waves: false } }));
      expect(harness().engine.getMechanicsConfig().waves).toBe(false);
      expect(fighting()).toEqual(recorded.map(({ roleId }) => roleId));
      restart();
      expect(fighting()).toEqual(next.map(({ roleId }) => roleId));
      expect(saved()).toEqual({ yama_p3: next });
    },
    30000,
  );

  it('starts and restarts with the saved partner, and a change made mid-fight waits for the restart', async () => {
    const { harness, fighting, saved, restart } = await enterWithMage();
    expect(fighting()).toEqual(['yama-mage']);
    act(() => harness().fastForwardTo(3));
    const engine = harness().engine;
    restart();
    expect(harness().engine).toBe(engine);
    expect(harness().engine.currentTick).toBe(0);
    expect(fighting()).toEqual(['yama-mage']);

    act(() => harness().fastForwardTo(3));
    act(() => arenaProps.current?.loadout?.onOpen());
    const group = screen.getByRole('region', { name: 'Simulated partner' });
    expect(group).not.toHaveTextContent(/on restart/i);
    // A behavior waits for the restart as the role does.
    const flares = within(group).getByRole('checkbox', { name: 'Clears Void Flares' });
    fireEvent.click(flares);
    expect(group).toHaveTextContent('Changes apply on restart.');
    fireEvent.click(flares);
    expect(group).not.toHaveTextContent(/on restart/i);
    choose('Change');
    choose('Melee');
    expect(group).toHaveTextContent('Now: Mage On restart: Melee');
    expect(saved().yama_p3).toMatchObject([MELEE]);
    closeSetup();
    act(() => harness().fastForwardTo(5));
    expect(fighting()).toEqual(['yama-mage']);
    restart();
    expect(fighting()).toEqual(['yama-melee']);

    act(() => harness().ui.updateSetting('partnersPerEncounter', {}));
    expect(fighting()).toEqual(['yama-melee']);
    restart();
    expect(fighting()).toEqual([]);
  }, 30000);

  it('fights alone through lesson setup and a lesson, and beside the saved partner after them', async () => {
    const { harness, fighting, saved, restart } = await enterWithMage();
    act(() => harness().ui.openEncounterPicker());
    fireEvent.click(pickerButton('Learn'));
    await waitFor(() => expect(harness().engine.getState().mechanicsConfig.infiniteHealth).toBe(true));
    expect(fighting()).toEqual([]);
    fireEvent.click(lessonsButton('Close lessons'));
    restart();
    expect(fighting()).toEqual([]);
    fireEvent.click(getByLabel('button', 'Exit lesson setup'));
    // The fight on screen gains nobody.
    expect(fighting()).toEqual([]);
    restart();
    expect(fighting()).toEqual(['yama-mage']);

    // A lesson over the player's own fight, which it hands back.
    act(() => arenaProps.current?.topChrome?.training?.onToggle());
    await startDrillFromPicker('yama-crash-read');
    await waitFor(() => expect(document.querySelector('.training-strip')).toHaveAttribute('data-mode', 'solo'));
    expect(fighting()).toEqual([]);
    fireEvent.click(menuButton('Exit lesson') ?? expect.fail("Missing the menu's Exit lesson"));
    await waitFor(() => expect(document.querySelector('.training-strip')).toBeNull());
    expect(fighting()).toEqual(['yama-mage']);
    expect(saved()).toEqual({ yama_p3: [MAGE] });
  }, 30000);
});

// Train's free practice belongs to the scene it was started in: any way out of that scene ends it,
// not only its own Exit.
describe('App free practice ends with the scene it was started in', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  /** Yama by its address, Train from the encounter picker, then (unless kept) the chooser closed. */
  async function trainYama({ keepChooser = false } = {}) {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    act(() => harness().ui.openEncounterPicker());
    fireEvent.click(pickerButton('Learn'));
    await waitFor(() => expect(harness().engine.getRunConfig().completionOwnership).toBe('external-owned'));
    if (!keepChooser) fireEvent.click(lessonsButton('Close lessons'));
    expect(screen.getByRole('button', { name: 'Exit lesson setup' })).toBeDefined();
    expect(arenaProps.current?.topChrome?.menu.pinned).toBe(true);
    expect(arenaProps.current?.topChrome?.replaySuppressed).toBe(true);
    expect(arenaProps.current?.topChrome?.training).toBeNull();
    // Its gear and options are free practice's, not the saved setup the configurer edits.
    expect(arenaProps.current?.loadout).toBeNull();
    expect(harness().engine.isTutorialPaused()).toBe(true);
    return harness;
  }

  /** The scene now on screen is nobody's but the player's: the chrome, and the engine that replaced the practice run. */
  function expectOrdinaryScene(harness: () => DevHarnessSource, practiceEngine: SimulationEngine) {
    expect(harness().engine).not.toBe(practiceEngine);
    // One comparison, so a failure names every part of the scene still owned by training.
    expect({
      exitTraining: anyLessonExit(),
      menuPinned: arenaProps.current?.topChrome?.menu.pinned,
      replaySuppressed: arenaProps.current?.topChrome?.replaySuppressed,
      completionOwnership: harness().engine.getRunConfig().completionOwnership,
      held: harness().engine.isTutorialPaused(),
    }).toEqual({
      exitTraining: false,
      menuPinned: false,
      replaySuppressed: false,
      completionOwnership: 'encounter-owned',
      held: false,
    });
  }

  it("ends on the menu's Return to Lobby, which only a fight offers", async () => {
    const harness = await trainYama();
    const practiceEngine = harness().engine;

    fireEvent.click(menuButton('Return to Lobby') ?? expect.fail("Missing the menu's Return to Lobby"));
    const fade = document.querySelector('.exit-fade-overlay') ?? expect.fail('Missing the exit fade');
    expect(fade).toHaveClass('exit-fade-overlay--active');
    expect(harness().sceneKind).toBe('encounter');
    fireEvent.transitionEnd(fade);
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));

    expectOrdinaryScene(harness, practiceEngine);
    expect(menuButton('Return to Lobby')).toBeNull();
    expect(menuButton('Encounters')).not.toBeNull();
  }, 30000);

  // The browser's Back to the lobby is the same route.
  it('ends when the address routes into a different fight, which is then an ordinary fight', async () => {
    const harness = await trainYama();
    const practiceEngine = harness().engine;

    act(() => {
      window.history.replaceState(null, '', '/colosseum/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    expect(harness().encounterKind).toBe('sol_heredit');

    expectOrdinaryScene(harness, practiceEngine);
    // Its own saved options, not free practice's forced Infinite Health.
    expect(harness().engine.getState().mechanicsConfig.infiniteHealth).toBe(false);
  }, 30000);

  // The one way out that keeps the engine: a lesson from the chooser takes the run in the handler
  // that ends free practice, so free practice must be off that engine before the lesson reads it.
  it('hands its engine to a lesson started from its chooser, whose exit leaves an ordinary fight', async () => {
    const harness = await trainYama({ keepChooser: true });
    const practiceEngine = harness().engine;

    await startDrillFromPicker('yama-crash-read');
    await waitFor(() => expect(document.querySelector('.training-strip')).toHaveAttribute('data-mode', 'solo'));
    expect(harness().engine).toBe(practiceEngine);
    // The drill's own chrome and hold now, not free practice's.
    expect(arenaProps.current?.topChrome?.menu.pinned).toBe(false);
    expect(arenaProps.current?.topChrome?.replaySuppressed).toBe(false);
    expect(arenaProps.current?.topChrome?.training).toBeNull();
    // The drill fights in the lesson's gear, not the saved setup Loadout edits, and its Restart
    // fight would leave the lesson: no Loadout while training holds the run.
    expect(arenaProps.current?.loadout).toBeNull();
    // Configured from the picker instead, its Start is a new fight, not this one restarted.
    act(() => harness().ui.openEncounterPicker());
    fireEvent.click(within(encounterPicker()).getAllByRole('button', { name: 'Configure' })[0]);
    expect(screen.queryByRole('button', { name: 'Restart fight' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Start Encounter' })).toBeDefined();
    closeSetup();
    expect(harness().engine).toBe(practiceEngine);

    fireEvent.click(menuButton('Exit lesson') ?? expect.fail("Missing the menu's Exit lesson"));
    await waitFor(() => expect(document.querySelector('.training-strip')).toBeNull());
    expect({
      exitTraining: anyLessonExit(),
      menuPinned: arenaProps.current?.topChrome?.menu.pinned,
      replaySuppressed: arenaProps.current?.topChrome?.replaySuppressed,
      loadout: arenaProps.current?.loadout?.open,
      completionOwnership: harness().engine.getRunConfig().completionOwnership,
      held: harness().engine.isTutorialPaused(),
      infiniteHealth: harness().engine.getState().mechanicsConfig.infiniteHealth,
    }).toEqual({
      exitTraining: false,
      menuPinned: false,
      replaySuppressed: false,
      loadout: false,
      completionOwnership: 'encounter-owned',
      held: false,
      infiniteHealth: false,
    });
  }, 30000);
});

/**
 * A button in the menu App hands the top chrome (the mocked Grid's "Game menu"), by name. A lesson's
 * strip has an Exit lesson of its own, so the menu's is found here.
 */
function menuButton(name: string | RegExp): HTMLElement | null {
  const menu = document.querySelector('nav[aria-label="Game menu"]');
  return menu && queryByLabel('button', name, menu);
}

/** The menu's Encounters, which opens the encounter picker. */
function openEncounters(): void {
  fireEvent.click(menuButton('Encounters') ?? expect.fail("Missing the menu's Encounters"));
}

/** The open encounter library: Explore in the playable lobby, the picker anywhere else. */
function encounterPicker(): HTMLElement {
  return getByLabel('[role="dialog"]', /^(Explore encounters|Encounters)$/);
}

/** Closes the setup card by its backdrop, by label: a role query would name every control in the card. */
function closeSetup(): void {
  const backdrop = document.querySelector('[aria-label="Close encounter panel"]');
  fireEvent.click(backdrop ?? expect.fail('No setup card is open'));
}

/** Explore's Start and the picker's Enter: a fresh fight of what is selected. */
const START = /^(Start .+|Enter)$/;

/** Opens the library on the Fortis Colosseum. */
function browseColosseum(): void {
  openEncounters();
  const section = queryByLabel('button', 'Waves', encounterPicker());
  if (section) fireEvent.click(section);
  fireEvent.click(pickerButton(/Fortis Colosseum/));
}

/**
 * A button of the open encounter library (a card, or a selected card's own actions).
 * Looked for inside the picker: matching a name against every button in the app is the slow part.
 */
function pickerButton(name: string | RegExp): HTMLElement {
  return getByLabel('button', name, encounterPicker());
}

/** The open Lessons chooser. */
function lessonsMenu(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-training-menu]') ?? expect.fail('Expected the Lessons chooser');
}

/** A button of the open Lessons chooser. By role: a mode's hidden second line is no part of its name. */
function lessonsButton(name: string | RegExp): HTMLElement {
  return within(lessonsMenu()).getByRole('button', { name });
}

/** Any Exit of a lesson or its setup on screen: the menu's, or a lesson strip's. */
function anyLessonExit(): boolean {
  return [...document.querySelectorAll('button')].some((button) =>
    /^Exit lesson( setup)?$/.test(button.textContent ?? ''),
  );
}

/** The running lesson's strip. */
function stripRegion(): HTMLElement {
  return screen.getByRole('region', { name: /^Lesson:/ });
}

/** A Tech's row on the open Lessons picker's current page, by its id: copy changes do not move it. */
function techRow(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-tech-id="${id}"]`);
}

/** A course on the chooser's home, by the start of its name. */
function openCourse(name: RegExp): void {
  fireEvent.click(lessonsButton(name));
}

/**
 * Selects lesson `id` on the chooser's course page and starts its Drill directly, without Watch,
 * agreeing to leave whatever runs if the chooser asks.
 */
async function startDrillFromPicker(id: string): Promise<void> {
  fireEvent.click(techRow(id) ?? expect.fail(`No lesson row for '${id}'`));
  // Selecting is never a launch: the chooser stays.
  fireEvent.click(lessonsButton('Drill'));
  const confirm = document.querySelector<HTMLButtonElement>('[data-confirm-leave]');
  if (confirm) fireEvent.click(confirm);
  expect(document.querySelector('[data-training-menu]')).toBeNull();
  await waitFor(() => expect(document.querySelector('.training-strip')).toHaveAttribute('data-mode', 'solo'));
}

// A lesson draws its own tiles alone: the player's markers and tile packs stay off screen while one runs.
describe('App tile markers while a lesson runs', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    deleteSetting(TILE_MARKER_STORAGE_KEY);
    deleteSetting(TRAINING_HELP_KEY);
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  it("shows the lesson's tiles alone, labels and all, and the player's markers, packs and settings again once it ends", async () => {
    const OWN: TileMarker = { x: 5, y: 5, color: '#123456', opacity: 1 };
    const [pack] = getPresetsForEncounter('yama_p3');
    saveSetting(TILE_MARKER_STORAGE_KEY, {
      ...TILE_MARKER_DEFAULTS,
      showMarkers: false,
      showLabels: false,
      markersByEncounter: { yama_p3: [OWN] },
      presetOverrides: { yama_p3: { [pack.id]: true } },
    });
    const saved = localStorage.getItem(TILE_MARKER_STORAGE_KEY);
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    const shown = () => {
      const { tileMarkers, showTileMarkers, showTileMarkerLabels, onMarkTile, onMarkLine } =
        arenaProps.current?.simulation ?? expect.fail('Expected the simulation context');
      return {
        tiles: tileMarkers,
        shown: showTileMarkers,
        labels: showTileMarkerLabels,
        // What the scene's menu offers to mark.
        marks: { tiles: onMarkTile !== undefined, lines: onMarkLine !== undefined },
      };
    };
    const ordinary = shown();
    expect(ordinary).toMatchObject({ shown: false, labels: false, marks: { tiles: true, lines: true } });
    expect(ordinary.tiles).toEqual(expect.arrayContaining([OWN, ...pack.markers.slice(0, 1)]));
    const lesson = (tiles: readonly TileMarker[]) => ({
      tiles,
      shown: true,
      labels: true,
      marks: { tiles: false, lines: true },
    });

    const placesOf = (id: string) => lessonPlaceMarkers(TECHS.find((candidate) => candidate.id === id)!.markers);
    act(() => harness().ui.openEncounterPicker());
    fireEvent.click(pickerButton('Learn'));
    await waitFor(() => expect(document.querySelector('[data-training-menu]')).not.toBeNull());
    // The chooser with no example running: the ordinary markers.
    expect(shown()).toEqual(ordinary);
    await startDrillFromPicker('yama-shadow-waves');
    await waitFor(() => expect(document.querySelector('.training-strip')).toHaveAttribute('data-mode', 'solo'));
    expect(placesOf('yama-shadow-waves')).toHaveLength(3);
    expect(shown()).toEqual(lesson(placesOf('yama-shadow-waves')));

    // Marked tiles off: none at all.
    fireEvent.click(getByLabel('button', 'Visual aids'));
    fireEvent.click(screen.getByRole('switch', { name: 'Marked tiles' }));
    await waitFor(() => expect(shown()).toEqual(lesson([])));
    fireEvent.click(screen.getByRole('switch', { name: 'Marked tiles' }));
    await waitFor(() => expect(shown()).toEqual(lesson(placesOf('yama-shadow-waves'))));

    // Another lesson shows its own places, none of the last one's.
    fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Lessons' }));
    await startDrillFromPicker('yama-melee-step-out');
    await waitFor(() => expect(shown()).toEqual(lesson(placesOf('yama-melee-step-out'))));

    fireEvent.click(menuButton('Exit lesson') ?? expect.fail("Missing the menu's Exit lesson"));
    await waitFor(() => expect(document.querySelector('.training-strip')).toBeNull());
    expect(shown()).toEqual(ordinary);
    expect(localStorage.getItem(TILE_MARKER_STORAGE_KEY)).toBe(saved);
  }, 30000);
});

// A lesson taught on a count shows it in the player's own Tick Counter, where and only where that is on.
describe('App Tick Counter plugin in a lesson with its own count', () => {
  afterEach(() => {
    cleanup();
    restoreWindowSize();
    cacheBootstrapTestState.isFullyLoaded = false;
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  it('shows the lesson’s count in every mode, and its own cycle again on exit, with its settings untouched', async () => {
    const counted = 'yama-melee-step-out';
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    // Wide enough for the docked chooser, whose preview plays in the scene.
    setWindowSize(1600, 900);
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    act(() => harness().ui.updateSetting('showTickCounterOverhead', true));
    /** The last number of the lesson's count the plugin is given; undefined for its own cycle. */
    const lessonCount = () => {
      expect(arenaProps.current?.settings?.showTickCounter).toBe(true);
      return arenaProps.current?.tickCounterNumber?.max;
    };
    const length = TECHS.find(({ id }) => id === counted)!.count!.length;
    const stored = () => {
      const { showTickCounter, showTickCounterOverhead, showTickCounterInfobox } = JSON.parse(
        localStorage.getItem('osrs-yama-settings') ?? '{}',
      );
      return { showTickCounter, showTickCounterOverhead, showTickCounterInfobox };
    };
    const before = stored();
    expect(before).toEqual({ showTickCounter: true, showTickCounterOverhead: true, showTickCounterInfobox: true });
    expect(lessonCount()).toBeUndefined();
    const mode = async (name: string, value: string) => {
      const button = within(stripRegion()).getByRole('button', { name });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
      await waitFor(() => expect(document.querySelector('.training-strip')).toHaveAttribute('data-mode', value));
    };

    act(() => harness().ui.openTutorialPicker());
    fireEvent.click(techRow(counted) ?? expect.fail('No lesson row'));
    expect(lessonCount()).toBeUndefined();
    fireEvent.click(lessonsButton('Play'));
    const leave = document.querySelector<HTMLElement>('[data-confirm-leave]');
    if (leave) fireEvent.click(leave);
    await waitFor(() => expect(lessonCount()).toBe(length));

    fireEvent.click(screen.getByRole('button', { name: /^Drill/ }));
    await waitFor(() => expect(document.querySelector('.training-strip')).toHaveAttribute('data-mode', 'solo'));
    expect(lessonCount()).toBe(length);
    await mode('Watch', 'watch');
    expect(lessonCount()).toBe(length);
    await mode('Guided', 'guided');
    expect(lessonCount()).toBe(length);
    expect(stored()).toEqual(before);

    fireEvent.click(menuButton('Exit lesson') ?? expect.fail("Missing the menu's Exit lesson"));
    await waitFor(() => expect(document.querySelector('.training-strip')).toBeNull());
    expect(lessonCount()).toBeUndefined();
    expect(stored()).toEqual(before);
  }, 30000);
});

describe('App from a drill into a lesson', () => {
  afterEach(() => {
    vi.useRealTimers();
    // Unmount before restoring the address: unmounting flushes the App's pending effects, and its
    // router would write its own route back over an address already reset.
    cleanup();
    cacheBootstrapTestState.isFullyLoaded = false;
    deleteSetting('osrs-encounter-equipment');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  it("previews a lesson beside the docked panel only once leaving the fight is agreed, and closing restores the player's run", async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    setWindowSize(1600, 900);
    const melee = EQUIPMENT_PRESETS.yama_p3.melee;
    saveSetting('osrs-encounter-equipment', {
      yama_p3: { equipment: melee.equipment, inventory: melee.inventory, supplies: melee.supplies },
    });
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    try {
      render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
      const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
      await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
      const fight = harness().engine;
      const lessonGear = EQUIPMENT_PRESETS.yama_p3['learner-mage'].equipment;
      const lessonStrip = () => screen.queryByRole('region', { name: /^Lesson:/ });

      // The menu's Lessons opens the home, whatever fight is loaded.
      fireEvent.click(menuButton(/^Lessons/) ?? expect.fail("Missing the menu's Lessons"));
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'panel');
      expect(lessonsMenu()).toHaveAttribute('data-page', 'home');
      openCourse(/^Yama/);
      // Selecting over the player's fight changes nothing in the engine.
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('No lesson row'));
      fireEvent.click(techRow('yama-crash-read') ?? expect.fail('No lesson row'));
      expect(harness().engine).toBe(fight);
      expect(harness().engine.playerEquipment).toEqual(melee.equipment);
      expect(document.querySelector('[data-leave-fight]')).toBeNull();

      // Play asks first, naming the fight; Cancel changes nothing.
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Play' }));
      expect(within(lessonsMenu()).getByRole('heading', { name: /^Leave your Yama/ })).toBeDefined();
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Cancel' }));
      expect(document.querySelector('[data-leave-fight]')).toBeNull();
      expect(harness().engine).toBe(fight);
      expect(harness().engine.playerEquipment).toEqual(melee.equipment);
      // A confirmation asked for one lesson starts nothing once another is selected.
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Play' }));
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('No lesson row'));
      expect(document.querySelector('[data-confirm-leave]')).toBeNull();
      expect(harness().engine.playerEquipment).toEqual(melee.equipment);

      // Confirmed, exactly that example plays in the scene with the panel still open, and no cue strip.
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Play' }));
      fireEvent.click(document.querySelector('[data-confirm-leave]') ?? expect.fail('Expected the leave confirmation'));
      await waitFor(() => expect(harness().engine.playerEquipment).toEqual(lessonGear));
      expect(document.querySelector('[data-preview-tech-id="yama-mage-prayers"]')).not.toBeNull();
      expect(lessonStrip()).toBeNull();

      fireEvent.click(lessonsButton('Close lessons'));
      await waitFor(() => expect(harness().engine.playerEquipment).toEqual(melee.equipment));
      expect(document.querySelector('[data-training-menu]')).toBeNull();
      expect(anyLessonExit()).toBe(false);

      // The menu's Exit ends the example and closes the chooser it plays beside.
      act(() => harness().ui.openTutorialPicker());
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('No lesson row'));
      fireEvent.click(lessonsButton('Open paused example'));
      fireEvent.click(document.querySelector('[data-confirm-leave]') ?? expect.fail('Expected the leave confirmation'));
      await waitFor(() => expect(harness().engine.playerEquipment).toEqual(lessonGear));
      fireEvent.click(menuButton('Exit lesson') ?? expect.fail("Missing the menu's Exit lesson"));
      await waitFor(() => expect(harness().engine.playerEquipment).toEqual(melee.equipment));
      expect(document.querySelector('[data-training-menu]')).toBeNull();
      expect(anyLessonExit()).toBe(false);

      // The example played and was left: its paused example is offered over the fight, through the
      // same confirmation, and restored paused on its frame, never played.
      // (The harness opens the loaded encounter's course.)
      act(() => harness().ui.openTutorialPicker());
      expect(lessonsMenu()).toHaveAttribute('data-page', 'course');
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('No lesson row'));
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Open paused example' }));
      expect(within(lessonsMenu()).getByRole('heading', { name: /^Leave your Yama/ })).toBeDefined();
      expect(harness().engine.playerEquipment).toEqual(melee.equipment);
      fireEvent.click(document.querySelector('[data-confirm-leave]') ?? expect.fail('Expected the leave confirmation'));
      await waitFor(() => expect(within(lessonsMenu()).getByRole('button', { name: /^Resume/ })).toBeDefined());
      expect(harness().engine.playerEquipment).toEqual(lessonGear);
      const restoredTick = harness().engine.currentTick;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1300));
      });
      expect(harness().engine.currentTick).toBe(restoredTick);
      expect(document.querySelector('[data-preview-tech-id="yama-mage-prayers"]')).not.toBeNull();
      // Over the chooser's own example, a direct Drill asks nothing, and stays once the panel closes.
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Drill' }));
      expect(document.querySelector('[data-training-menu]')).toBeNull();
      await waitFor(() => expect(lessonStrip()).not.toBeNull());
      expect(harness().engine.playerEquipment).toEqual(lessonGear);
      // The strip's Lessons opens on the running lesson's course, the lesson selected.
      fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Lessons' }));
      expect(techRow('yama-mage-prayers')).toHaveAttribute('aria-current');
      fireEvent.click(lessonsButton('Close lessons'));
      fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Exit lesson' }));
      await waitFor(() => expect(lessonStrip()).toBeNull());
      expect(harness().engine.playerEquipment).toEqual(melee.equipment);
    } finally {
      restoreWindowSize();
    }
  }, 30000);

  /** The app in the docked layout at `address`, with the harness once its scene is up. */
  async function renderDocked(address: string, sceneKind: DevHarnessSource['sceneKind']) {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', address);
    setWindowSize(1600, 900);
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe(sceneKind));
    return harness;
  }
  const chooserOpen = () => document.querySelector('[data-training-menu]') !== null;
  const leaveQuestion = () => document.querySelector('[data-leave-fight]');
  /** Watches a lesson from the open chooser, agreeing to leave a fight if asked. */
  async function watchDocked(id: string) {
    fireEvent.click(techRow(id) ?? expect.fail(`No lesson row for '${id}'`));
    fireEvent.click(lessonsButton('Play'));
    const confirm = document.querySelector<HTMLElement>('[data-confirm-leave]');
    if (confirm) fireEvent.click(confirm);
    await waitFor(() => expect(document.querySelector(`[data-preview-tech-id="${id}"]`)).not.toBeNull());
  }

  it('keeps an open page of the strip through a look at Lessons, and none through a relaunch of the same lesson', async () => {
    try {
      const harness = await renderDocked('/yama', 'encounter');
      act(() => harness().ui.openTutorialPicker());
      await startDrillFromPicker('yama-mage-prayers');
      const aids = () => document.querySelector('.ts-options');
      for (const mode of ['Guided', 'Drill']) {
        fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Visual aids' }));
        expect(aids()).not.toBeNull();
        const page = aids();
        fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Lessons' }));
        fireEvent.click(lessonsButton('Close lessons'));
        expect(aids()).toBe(page);

        const run = harness().engine;
        fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Lessons' }));
        fireEvent.click(lessonsButton(mode));
        expect(aids()).toBe(page);
        fireEvent.click(document.querySelector<HTMLElement>('[data-confirm-leave]') ?? expect.fail('Not asked'));
        await waitFor(() =>
          expect(document.querySelector('.training-strip')).toHaveAttribute(
            'data-mode',
            mode === 'Drill' ? 'solo' : 'guided',
          ),
        );
        expect(harness().engine).toBe(run);
        expect(aids(), mode).toBeNull();
      }
    } finally {
      restoreWindowSize();
    }
  }, 30000);

  it('closes the docked chooser when the player goes elsewhere, never for the scene its own example loads', async () => {
    try {
      const harness = await renderDocked('/', 'lobby');
      const openYama = () => {
        act(() => harness().ui.openTutorialPicker());
        if (!techRow('yama-mage-prayers')) fireEvent.click(getByLabel('button', /^Yama/));
      };
      // From the lobby the example loads its own fight beside the open chooser.
      openYama();
      await watchDocked('yama-mage-prayers');
      expect(harness().encounterKind).toBe('yama_p3');
      expect(chooserOpen()).toBe(true);

      // Menu > Encounters, over the playing example.
      browseColosseum();
      fireEvent.click(pickerButton(START));
      await waitFor(() => expect(harness().encounterKind).toBe('sol_heredit'));
      await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
      expect(chooserOpen()).toBe(false);
      expect(anyLessonExit()).toBe(false);

      // Leaving that fight was never agreed to.
      const fight = harness().engine;
      openYama();
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('No lesson row'));
      fireEvent.click(lessonsButton('Open paused example'));
      expect(leaveQuestion()).not.toBeNull();
      expect(harness().engine).toBe(fight);
      fireEvent.click(document.querySelector<HTMLElement>('[data-confirm-leave]')!);
      await waitFor(() => expect(document.querySelector('[data-preview-tech-id]')).not.toBeNull());

      // A route change (the browser's Back), then the menu's way to the lobby.
      act(() => {
        window.history.replaceState(null, '', '/colosseum/');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
      expect(harness().encounterKind).toBe('sol_heredit');
      expect(chooserOpen()).toBe(false);
      act(() => harness().ui.openTutorialPicker());
      fireEvent.click(menuButton('Return to Lobby') ?? expect.fail("Missing the menu's Return to Lobby"));
      fireEvent.transitionEnd(document.querySelector('.exit-fade-overlay') ?? expect.fail('Missing the exit fade'));
      await waitFor(() => expect(harness().sceneKind).toBe('lobby'));
      expect(chooserOpen()).toBe(false);
    } finally {
      restoreWindowSize();
    }
  }, 30000);

  it('asks again after Learn sets the same fight up afresh, over the example agreed to before', async () => {
    try {
      const harness = await renderDocked('/yama', 'encounter');
      const learn = async () => {
        act(() => harness().ui.openEncounterPicker());
        fireEvent.click(pickerButton('Learn'));
        await waitFor(() => expect(harness().engine.isTutorialPaused()).toBe(true));
      };
      await learn();
      await watchDocked('yama-mage-prayers');
      await learn();
      expect(chooserOpen()).toBe(true);
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('No lesson row'));
      fireEvent.click(lessonsButton('Open paused example'));
      expect(leaveQuestion()).not.toBeNull();
    } finally {
      restoreWindowSize();
    }
  }, 30000);

  it('pins the menu open in Tutorial Mode or a tour, never for a drill', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    const pinned = () => arenaProps.current?.topChrome?.menu.pinned;
    const exitTraining = () => menuButton(/^Exit lesson( setup)?$/);
    expect(pinned()).toBe(false);

    // A drill has its own controls and needs the floor: started and ended, the menu is never pinned.
    act(() => harness().ui.openTutorialPicker('centred'));
    await startDrillFromPicker('yama-crash-read');
    await waitFor(() => expect(exitTraining()).not.toBeNull());
    expect(pinned()).toBe(false);
    fireEvent.click(exitTraining()!);
    await waitFor(() => expect(exitTraining()).toBeNull());
    expect(pinned()).toBe(false);

    // Tutorial Mode (Learn) keeps its Exit on screen: pinned while it runs, and not after.
    act(() => harness().ui.openEncounterPicker());
    fireEvent.click(pickerButton('Learn'));
    await waitFor(() => expect(pinned()).toBe(true));
    fireEvent.click(lessonsButton('Close lessons'));
    expect(pinned()).toBe(true);
    fireEvent.click(exitTraining()!);
    await waitFor(() => expect(pinned()).toBe(false));
  }, 30000);

  it('starts a tour directly from home and suspends that tour, without ending it, while browsing', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));
    expect(arenaProps.current?.topChrome?.menu.pinned).toBe(false);
    // The tour starts a beat late: stepped past below, on a clock that otherwise follows real time.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 5 });
    act(() => harness().ui.openTutorialPicker());
    fireEvent.click(lessonsButton(/^Getting Started/));
    act(() => vi.advanceTimersByTime(700));
    expect(document.querySelector('[data-training-menu]')).toBeNull();
    await waitFor(() => expect(arenaProps.current?.topChrome?.menu.pinned).toBe(true));
    const step = document.querySelector('.driver-popover-title')?.textContent;
    const lobby = harness().engine;
    act(() => harness().ui.openTutorialPicker('panel'));
    openCourse(/^Yama/);
    expect(lessonsMenu()).toHaveAttribute('aria-modal', 'true');
    // Selecting during a tour changes nothing; a launch asks first, and Cancel keeps the tour.
    fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
    await waitFor(() => expect(document.body).toHaveClass('tutorial-suspended'));
    expect(harness().engine).toBe(lobby);
    fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Drill' }));
    expect(document.querySelector('[data-leave-fight]')).not.toBeNull();
    fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Cancel' }));
    expect(harness().engine).toBe(lobby);
    fireEvent.click(lessonsButton('Close lessons'));
    await waitFor(() => expect(document.body).not.toHaveClass('tutorial-suspended'));
    expect(document.querySelector('.driver-popover-title')?.textContent).toBe(step);
    expect(arenaProps.current?.topChrome?.menu.pinned).toBe(true);
    const popover = document.querySelector('.driver-popover') ?? expect.fail('Missing tour');
    act(() => harness().ui.openTutorialPicker());
    fireEvent.click(lessonsButton(/^Getting Started.*Resume tour/));
    expect(document.querySelector('[data-training-menu]')).toBeNull();
    await waitFor(() => expect(document.body).not.toHaveClass('tutorial-suspended'));
    expect(document.querySelector('.driver-popover')).toBe(popover);

    // Another tour ends this one only once confirmed.
    act(() => harness().ui.openTutorialPicker());
    fireEvent.click(within(lessonsMenu()).getByRole('button', { name: /^Advanced tools/ }));
    expect(document.querySelector('[data-leave-fight]')).not.toBeNull();
    expect(document.querySelector('.driver-popover')).toBe(popover);
    fireEvent.click(document.querySelector('[data-confirm-leave]') ?? expect.fail('Expected the leave confirmation'));
    expect(document.querySelector('[data-training-menu]')).toBeNull();
  }, 30000);

  it('lets no delayed tutorial start from before a drill end that drill', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));

    // The lobby tour, started a beat late; then a drill, chosen before that beat. Its timeout is on a
    // clock that follows real time until it is stepped past the beat.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 5 });
    act(() => harness().ui.startTutorial('main'));
    act(() => harness().ui.openTutorialPicker('centred'));
    openCourse(/^Yama/);
    await startDrillFromPicker('yama-crash-read');
    await waitFor(() => expect(harness().engine.currentTick).toBe(50));
    act(() => vi.advanceTimersByTime(700));
    // The explicit Drill press started the run; the old tour did not take it over.
    expect(document.querySelector('.training-strip')?.getAttribute('data-mode')).toBe('solo');
    expect(harness().engine.currentTick).toBeGreaterThanOrEqual(50);
    expect(harness().engine.isTutorialPaused()).toBe(false);
  }, 30000);
});

// A tour starts a beat after it is asked for. That beat belongs to the app and the scene it was asked in.
describe('App delayed tour starts', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem(TUTORIAL_PROGRESS_KEY);
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  async function renderAt(address: string, sceneKind: DevHarnessSource['sceneKind']) {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', address);
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    const app = render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe(sceneKind));
    // From here on, so the beat is stepped past exactly and nothing real is waited for.
    vi.useFakeTimers();
    return { app, harness };
  }
  /** Well past every beat a start waits out. */
  const passTheBeat = () => act(() => vi.advanceTimersByTime(2000));
  const tourOnScreen = () => document.querySelector('.driver-popover') !== null;
  const routeTo = (address: string) =>
    act(() => {
      window.history.replaceState(null, '', address);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
  /** Settings' developer launch (`?debug`), which starts a tour over whatever scene is up. */
  function startBasicTourFromSettings() {
    fireEvent.click(screen.getByTitle('Open Settings'));
    fireEvent.click(getByLabel('button', 'Debug'));
    fireEvent.click(getByLabel('button', 'Start basic tour'));
  }

  it('starts the tour in the lobby it went to from a fight: its own trip there is not a way out of it', async () => {
    const { harness } = await renderAt('/yama', 'encounter');
    act(() => harness().ui.startTutorial('main'));
    expect(tourOnScreen()).toBe(false);
    passTheBeat();
    expect(harness().sceneKind).toBe('lobby');
    expect(tourOnScreen()).toBe(true);
    expect(arenaProps.current?.topChrome?.menu.pinned).toBe(true);
  }, 30000);

  it('starts nothing once the app is gone', async () => {
    const { app, harness } = await renderAt('/', 'lobby');
    // A pass-through stand-in, not a spy on Storage.prototype: happy-dom binds a Storage method onto
    // `localStorage` on its first access, and the app has saved already, so a prototype spy would
    // never see a call. Restored by the afterEach.
    const storage = localStorage;
    const saved = vi.fn((key: string, value: string) => storage.setItem(key, value));
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      setItem: saved,
      removeItem: (key: string) => storage.removeItem(key),
      key: (index: number) => storage.key(index),
      clear: () => storage.clear(),
      get length() {
        return storage.length;
      },
    });
    act(() => harness().ui.startTutorial('main'));
    app.unmount();
    saved.mockClear();
    passTheBeat();
    // No tour on the page, and none started behind it either: a start records its first step.
    expect(tourOnScreen()).toBe(false);
    expect(saved.mock.calls.filter(([key]) => key === TUTORIAL_PROGRESS_KEY)).toEqual([]);
  }, 30000);

  it('starts no lobby tour over a fight the player went into before the beat was out', async () => {
    const { harness } = await renderAt('/yama', 'encounter');
    // The chooser's start, from a fight: the lobby first, then the tour.
    act(() => harness().ui.startTutorial('main'));
    expect(harness().sceneKind).toBe('lobby');
    routeTo('/colosseum/');
    passTheBeat();
    expect(harness().encounterKind).toBe('sol_heredit');
    expect(tourOnScreen()).toBe(false);
    expect(arenaProps.current?.topChrome?.menu.pinned).toBe(false);
  }, 30000);

  it("starts Settings' tour over the fight it was asked in, with no trip to the lobby", async () => {
    const { harness } = await renderAt('/yama?debug', 'encounter');
    startBasicTourFromSettings();
    passTheBeat();
    expect(harness().sceneKind).toBe('encounter');
    expect(tourOnScreen()).toBe(true);
  }, 30000);

  it("starts Settings' tour over no other scene than the one it was asked in", async () => {
    const { harness } = await renderAt('/yama?debug', 'encounter');
    startBasicTourFromSettings();
    routeTo('/?debug');
    passTheBeat();
    expect(harness().sceneKind).toBe('lobby');
    expect(tourOnScreen()).toBe(false);
  }, 30000);
});

// Dev only: `?stepMarksDebug=dx,dy` stands a step mark in the real scene on a page load, for review.
describe('App dev step marks', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    window.history.replaceState(null, '', '/');
  });

  it('draws none without the query', () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    render(<App />);
    expect(arenaProps.current?.stepMarks ?? null).toBeNull();
  });

  it('stands a mark that many tiles from the start tile, with where the learner stood', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama?stepMarksDebug=1,-2&stepMarksStood=0,1');
    render(<App />);
    await waitFor(() => expect(arenaProps.current?.stepMarks).toBeTruthy());
    const engine = arenaProps.current?.engine;
    if (!engine) throw new Error('Expected the simulation engine');
    const [x, y] = engine.getState().playerPosition;
    const shown = arenaProps.current!.stepMarks!;
    expect(shown.marks).toEqual([expect.objectContaining({ step: [x + 1, y - 2], stood: [x, y + 1] })]);
    // Standing: it shows on every tick of the fight.
    const [mark] = shown.marks;
    expect(mark.tellTick).toBeLessThanOrEqual(engine.currentTick);
    expect(mark.readTick).toBeGreaterThan(engine.currentTick + 10_000);
  }, 30000);
});

describe("App keeps the viewer's settings apart from a replay's", () => {
  const SETTINGS_KEY = 'osrs-yama-settings';
  const HIGHLIGHTS_KEY = 'osrs-npc-highlights';
  const RECORDED_NPC = 99_999;
  const OWN_HIGHLIGHT = { npcName: 'Mine', npcTypeId: 5, mode: 'clickbox', color: '#101010' } as const;
  const OWN_SETTINGS = {
    tileGridEnabled: false,
    tileGridColor: '#111111',
    attackTimerMetronomeEnabled: false,
    attackTimerMetronomeShowTicks: false,
    attackTimerMetronomeFontSize: 20,
    npcAttackTimerMetronomeEnabled: false,
    showTickCounter: false,
    showTickCounterInfobox: false,
    showTickCounterOverhead: false,
    tickCounterMax: 4,
    tickCounterOffsetX: 1,
    tickCounterColors: {},
    compactOrbsEnabled: false,
    // Not the default, which a reset would write.
    compactOrbsLayout: 'horizontal-wide',
    fixedChatboxVisible: true,
    prayerFlickEnabled: true,
    showCoordinates: false,
  };
  const RECORDED_SETTINGS = {
    tileGridEnabled: true,
    tileGridColor: '#eeeeee',
    attackTimerMetronomeEnabled: true,
    attackTimerMetronomeShowBar: true,
    attackTimerMetronomeShowTicks: true,
    attackTimerMetronomeFontSize: 33,
    attackTimerMetronomeAbovePrayerIcon: true,
    attackTimerMetronomeOffsetX: 7,
    attackTimerMetronomeOffsetY: -8,
    npcAttackTimerMetronomeEnabled: true,
    showTickCounter: true,
    showTickCounterInfobox: true,
    showTickCounterOverhead: true,
    tickCounterMax: 9,
    tickCounterOffsetX: -12,
    tickCounterColors: { 1: '#abcdef' },
  };
  let channel: { onmessage: ((event: { data: unknown }) => void) | null } | null = null;

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        constructor() {
          channel = this;
        }
        postMessage() {}
        close() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    channel = null;
    cacheBootstrapTestState.isFullyLoaded = false;
    cacheBootstrapTestState.npcTypeLoader = null;
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const stored = () => Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]));
  const storedAs = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');

  /**
   * The viewer in a Yama fight, a recording made on the opposite settings opened over it. Its names are
   * unknown until then, so the fight's own NPCs are unseen too.
   */
  async function watch({ plugins = true, layout = true, unseenNpc = false } = {}) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(OWN_SETTINGS));
    localStorage.setItem(
      HIGHLIGHTS_KEY,
      JSON.stringify({ highlights: [OWN_HIGHLIGHT], showHighlights: true, seededBossDefaults: [5] }),
    );
    localStorage.setItem('osrs-inventory-tags', JSON.stringify({ tags: { 4151: '#222222' }, showTags: true }));
    localStorage.setItem(
      PANEL_FILTER_STORAGE_KEY,
      JSON.stringify({ prayer: { quickPrayerSelections: ['protect_from_magic'] } }),
    );
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    const startRun = vi.spyOn(ReplayRecorder.prototype, 'startRun');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    // Stepped by hand, so each input lands at once.
    act(() => harness().setAutoAdvance(false));
    act(() => harness().fastForwardTo(8));

    const recorder = startRun.mock.contexts.at(-1) as ReplayRecorder;
    const own = recorder.exportData();
    if (!own.overlays?.plugins) expect.fail('Expected the fight to record its plugins');
    const { plugins: _plugins, ...markersOnly } = own.overlays;
    const npcs = (frame: (typeof own.frames)[number]) => [
      ...frame.state.npcs,
      { ...frame.state.npcs[0], id: 'recorded', npcTypeId: RECORDED_NPC, role: 'boss' as const },
    ];
    recorder.load({
      ...own,
      frames: unseenNpc
        ? own.frames.map((frame) => ({ ...frame, state: { ...frame.state, npcs: npcs(frame) } }))
        : own.frames,
      presentationSamples: layout ? [{ tMs: 0, state: RECORDED_LAYOUT }] : [],
      overlays: plugins
        ? {
            ...own.overlays,
            plugins: {
              settings: { ...own.overlays.plugins.settings, ...RECORDED_SETTINGS },
              npcHighlights: {
                entries: [{ npcName: 'Theirs', npcTypeId: 6, mode: 'swTile', color: '#fefefe' }],
                show: true,
                colorMenuEntries: true,
              },
              tileIndicators: { ...own.overlays.plugins.tileIndicators, enabled: false },
              inventoryTags: { tags: { 11802: '#dddddd' }, show: false },
            },
          }
        : markersOnly,
    });
    const before = stored();
    cacheBootstrapTestState.npcTypeLoader = { load: (id) => ({ name: `NPC ${id}` }) };
    act(() => arenaProps.current?.enterReplay?.());
    return { harness, before };
  }

  const openPlugins = () => fireEvent.click(screen.getByTitle('Open Plugins'));
  const pluginRow = (key: string) =>
    document.querySelector<HTMLElement>(`[data-search-id="plugins.${key}"]`) ?? expect.fail(`Missing ${key}`);
  const pluginSwitch = (key: string) => within(pluginRow(key)).getAllByRole('switch')[0];

  /** The Combat tab's pick, which Grid takes from the context GridProviders builds. */
  const pickAutocast = (spell: string) =>
    (arenaProps.current?.simulation as Pick<GridProps, 'onSelectedSpellChange'>).onSelectedSpellChange?.(spell);

  /**
   * Every control of every locked row, and every scene menu action that writes a setting. A recorded
   * row's options are only inert, which a synthetic event ignores, so what refuses these is App.
   */
  function tryEveryLockedEdit() {
    for (const row of document.querySelectorAll<HTMLElement>('.plugin-row')) {
      if (!row.querySelector<HTMLButtonElement>('.plugin-header [role="switch"]')?.disabled) continue;
      fireEvent.click(row.querySelector('.plugin-title-btn') ?? expect.fail('Missing the row title'));
      for (const control of row.querySelectorAll('button:not(.plugin-title-btn)')) fireEvent.click(control);
      for (const input of row.querySelectorAll<HTMLInputElement>('input')) {
        fireEvent.change(input, { target: { value: input.type === 'color' ? '#00ff00' : '3' } });
        fireEvent.blur(input);
      }
    }
    const scene = arenaProps.current?.simulation;
    act(() => {
      scene?.onTagItem?.(1, '#00ff00');
      scene?.onUntagItem?.(4151);
      scene?.onToggleNpcHighlight?.('Mine', 5, 'clickbox');
      scene?.onSetNpcHighlightColor?.('Mine', 5, 'clickbox', '#00ff00');
      scene?.onRemoveNpcHighlight?.(5, 'clickbox');
      scene?.onMarkTile?.([30, 30]);
      scene?.onMarkLine?.({ x: 30, y: 30, edge: 'north' });
      pickAutocast('Wind Strike');
      scene?.onAttackStyleChange?.(1);
      scene?.onQuickPrayerSetup?.();
      arenaProps.current?.grid?.onChatboxVisibleChange?.(false);
    });
  }

  it('draws the recording, writes nothing from it, and gives back the viewer’s own with their change from another tab', async () => {
    const { before } = await watch({ unseenNpc: true });
    expect(arenaProps.current?.grid).toMatchObject({
      showAttackTimerMetronome: true,
      attackCooldownTicks: { fontSize: 33, abovePrayerIcon: true, offsetX: 7, offsetY: -8 },
      showNpcAttackTimerMetronome: true,
      compactOrbs: true,
      chatboxVisible: false,
      // Whether the helper shows is the viewer's choice, in a replay too.
      prayerFlickEnabled: true,
    });
    const { settings: drawn } = arenaProps.current ?? {};
    expect(drawn).toMatchObject({
      showTickCounter: true,
      showTickCounterInfobox: true,
      showTickCounterOverhead: true,
      tickCounterMax: 9,
      tickCounterOffsetX: -12,
      tickCounterColors: { 1: '#abcdef' },
      showCoordinates: true,
      tileGrid: { color: '#eeeeee' },
    });
    expect(arenaProps.current?.simulation?.simulationState?.npcs.at(-1)?.npcTypeId).toBe(RECORDED_NPC);

    openPlugins();
    expect(pluginSwitch('tickCounter')).toHaveAttribute('aria-checked', 'true');
    expect(pluginSwitch('attackTimerMetronome')).toHaveAttribute('aria-checked', 'true');
    expect(pluginSwitch('compactOrbs')).toHaveAttribute('aria-checked', 'true');
    tryEveryLockedEdit();
    act(() => arenaProps.current?.simulation?.replayControls?.onSeek(2));
    act(() => arenaProps.current?.simulation?.replayControls?.onPreviewSeek?.(5));
    act(() => arenaProps.current?.simulation?.replayControls?.onSeek(5));
    expect(stored()).toEqual(before);
    expect(arenaProps.current?.simulation?.quickPrayerSetupOpen).toBe(false);

    // The viewer changes their own settings in another tab, which saves and announces them.
    const elsewhere = { ...storedAs(SETTINGS_KEY), brightness: 0.77, tickCounterMax: 6 };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(elsewhere));
    act(() => channel?.onmessage?.({ data: { type: 'settings-updated', settings: elsewhere } }));
    expect(arenaProps.current?.settings?.tickCounterMax).toBe(9);

    act(() => arenaProps.current?.exitReplay?.());
    expect(arenaProps.current?.grid).toMatchObject({
      showAttackTimerMetronome: false,
      attackCooldownTicks: null,
      showNpcAttackTimerMetronome: false,
      compactOrbs: false,
      chatboxVisible: true,
      prayerFlickEnabled: true,
    });
    expect(arenaProps.current?.settings).toMatchObject({ showTickCounter: false, tickCounterMax: 6, tileGrid: null });

    // An edit of their own from here saves their settings and nothing of the recording's.
    fireEvent.click(pluginSwitch('tileGrid'));
    expect(storedAs(SETTINGS_KEY)).toMatchObject({
      ...OWN_SETTINGS,
      tileGridEnabled: true,
      brightness: 0.77,
      tickCounterMax: 6,
    });
    const { [SETTINGS_KEY]: _settings, [HIGHLIGHTS_KEY]: _highlights, ...untouched } = stored();
    const { [SETTINGS_KEY]: _ownSettings, [HIGHLIGHTS_KEY]: _ownHighlights, ...own } = before;
    expect(untouched).toEqual(own);
    // Their live fight goes on, so its own NPCs are outlined as ever; the recording's never are.
    const fight = arenaProps.current?.engine
      ?.getState()
      .npcs.filter((npc) => npc.role === 'boss' || npc.role === 'minion')
      .map((npc) => npc.npcTypeId);
    expect(fight?.length).toBeGreaterThan(0);
    const highlights = storedAs(HIGHLIGHTS_KEY);
    expect(new Set(highlights.seededBossDefaults)).toEqual(new Set([5, ...(fight ?? [])]));
    expect(highlights.highlights[0]).toEqual(OWN_HIGHLIGHT);
    expect(JSON.stringify(highlights)).not.toContain('Theirs');
  }, 30000);

  it.each([
    'Take Over',
    'Practice',
  ] as const)('keeps the recording out through %s, and restarts on the viewer’s own', async (route) => {
    const { before } = await watch();
    await act(async () => {
      if (route === 'Practice') await arenaProps.current?.replayPractice?.onStartPractice();
      else await arenaProps.current?.takeOver?.();
    });
    expect(arenaProps.current?.simulation?.replayControls?.isReplaying).toBe(false);
    expect(arenaProps.current?.grid?.showNpcAttackTimerMetronome).toBe(false);
    expect(arenaProps.current?.settings?.showTickCounter).toBe(false);
    act(() => pickAutocast('Wind Strike'));
    expect(arenaProps.current?.engine?.getCombatSupplies().selectedSpell).toBe('Wind Strike');
    // The resumed fight is the recorder's: its NPCs seed nothing, nor does its autocast reach the saved loadout.
    expect(stored()).toEqual(before);

    const resumed = arenaProps.current?.engine;
    act(() => arenaProps.current?.onRestart?.());
    expect(arenaProps.current?.engine).not.toBe(resumed);
    expect(arenaProps.current?.engine?.currentTick).toBe(0);
    const { [HIGHLIGHTS_KEY]: highlights, ...rest } = stored();
    const { [HIGHLIGHTS_KEY]: _own, ...own } = before;
    expect(rest).toEqual(own);
    // A fresh fight is the viewer's own again, and seeds as one.
    expect(JSON.parse(highlights ?? '').seededBossDefaults.length).toBeGreaterThan(1);
  }, 30000);

  it("opens the Modifiers picker of a resumed fight on the viewer's saved set, so an edit never saves the recorder's", async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    act(() => harness().ui.updateSetting('modifiersPerEncounter', { sol_heredit: { blasphemy: 3 } }));
    act(() => harness().enterEncounter('sol_heredit'));
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    act(() => harness().setAutoAdvance(false));
    act(() => harness().fastForwardTo(4));
    act(() => harness().ui.updateSetting('modifiersPerEncounter', { sol_heredit: { doom: 1 } }));
    act(() => arenaProps.current?.enterReplay?.());
    await act(async () => arenaProps.current?.takeOver?.());
    const setOf = (engine: SimulationEngine | null | undefined) =>
      engine?.getRunConfig().bootstrap?.encounterConfig?.modifiers;
    expect(setOf(arenaProps.current?.engine)).toEqual({ blasphemy: 3 });

    act(() => harness().ui.openModifiers());
    fireEvent.click(getByLabel('button', 'Doom tier II'));
    fireEvent.click(getByLabel('button', 'Restart fight'));
    await waitFor(() => expect(setOf(arenaProps.current?.engine)).toEqual({ doom: 2 }));
    expect(storedAs(SETTINGS_KEY).modifiersPerEncounter).toEqual({ sol_heredit: { doom: 2 } });
  }, 30000);

  it('leaves the plugins and layout of a recording without them the viewer’s, and editable', async () => {
    await watch({ plugins: false, layout: false });
    expect(arenaProps.current?.grid?.showAttackTimerMetronome).toBe(false);
    expect(arenaProps.current?.settings?.tickCounterMax).toBe(4);
    openPlugins();
    for (const key of ['tickCounter', 'attackTimerMetronome', 'tileGrid', 'compactOrbs', 'stretchedMode'])
      expect(pluginSwitch(key)).toBeEnabled();
    expect(pluginSwitch('tileMarkers')).toBeDisabled();
    fireEvent.click(pluginSwitch('tickCounter'));
    expect(arenaProps.current?.settings?.showTickCounter).toBe(true);
    expect(storedAs(SETTINGS_KEY).showTickCounter).toBe(true);
    // Still a replay: the NPCs on screen seed nothing.
    expect(storedAs(HIGHLIGHTS_KEY).seededBossDefaults).toEqual([5]);
  }, 30000);
});

describe('App replay practice wiring', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    deleteSetting('osrs-yama-settings');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  it('wires independent takeover, atomic Practice, retry and clearing', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ autoAdvance: false }));
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(
      <HarnessApp
        devHarness={{
          onReady: (ref) => {
            source.ref = ref;
          },
        }}
      />,
    );
    await waitFor(() => expect(source.ref?.current?.sceneKind).toBe('encounter'));
    act(() => source.ref?.current?.fastForwardTo(8));
    expect(arenaProps.current?.replayPractice).toBeDefined();
    act(() => arenaProps.current?.enterReplay?.());
    // Take over at tick 8 restores tick 7 and drops frame 8; Practice then picks tick 7 (anchor 6).
    await act(async () => arenaProps.current?.takeOver?.());
    expect(arenaProps.current?.replayPractice?.startTick).toBeNull();
    expect(source.ref?.current?.engine.currentTick).toBe(7);
    act(() => arenaProps.current?.enterReplay?.());
    const selectedEngine = source.ref?.current?.engine;
    await act(async () => {
      await arenaProps.current?.replayPractice?.onStartPractice();
    });
    expect(source.ref?.current?.engine).not.toBe(selectedEngine);
    expect(source.ref?.current?.engine.currentTick).toBe(6);
    expect(arenaProps.current?.replayPractice?.startFrameIndex).toBe(7);
    expect(arenaProps.current?.replayPractice?.startTick).toBe(7);
    act(() => source.ref?.current?.fastForwardTo(12));
    fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    await waitFor(() => expect(source.ref?.current?.engine.currentTick).toBe(6));
    expect(arenaProps.current?.replayPractice?.startTick).toBe(7);
    act(() => arenaProps.current?.replayPractice?.onClearStart());
    expect(arenaProps.current?.replayPractice?.startTick).toBeNull();
    expect(source.ref?.current?.engine.currentTick).toBe(6);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(source.ref?.current?.engine.currentTick).toBe(6);
    expect(arenaProps.current?.replayPractice?.startTick).toBeNull();
    fireEvent.keyDown(window, { key: 'r', metaKey: true });
    expect(source.ref?.current?.engine.currentTick).toBe(0);
  }, 30000);
});

describe('App offers Practice a fight restart only where there is a fight', () => {
  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  it('hands Grid no restart in the lobby, where Ctrl+R changes no scene, and one in a fight', async () => {
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => {
      const current = source.ref?.current;
      if (!current) expect.fail('Expected the harness source');
      return current;
    };
    expect(harness().sceneKind).toBe('lobby');
    expect(arenaProps.current?.onRestart).toBeUndefined();

    // The shortcut is not Practice's button: it still answers here, and leaves the player in the lobby.
    const loadId = harness().sceneLoadId;
    fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    expect(harness().sceneKind).toBe('lobby');
    expect(harness().sceneLoadId).toBe(loadId);
    expect(arenaProps.current?.onRestart).toBeUndefined();

    browseColosseum();
    fireEvent.click(pickerButton(START));
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    expect(arenaProps.current?.onRestart).toBeTypeOf('function');
  });
});

describe('App preserves edited encounter loadouts', () => {
  const preset = Object.values(EQUIPMENT_PRESETS.sol_heredit)[0];
  const stripped = { weapon: preset.equipment.weapon };

  beforeEach(() => {
    loadoutEditor.on = true;
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    saveSetting('osrs-encounter-equipment', {
      sol_heredit: { equipment: stripped, inventory: preset.inventory, supplies: preset.supplies },
    });
  });

  afterEach(() => {
    loadoutEditor.on = false;
    cacheBootstrapTestState.isFullyLoaded = false;
    deleteSetting('osrs-encounter-equipment');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  function renderHarness() {
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    return () => {
      const current = source.ref?.current;
      if (!current) expect.fail('Expected the harness source');
      return current;
    };
  }

  function openSolPicker() {
    browseColosseum();
  }

  const storedLoadout = () => loadSetting<Record<string, unknown>>('osrs-encounter-equipment')?.sol_heredit;

  it('keeps a configurer edit through Start, restarts, the lobby and ordinary Enter', async () => {
    const harness = renderHarness();
    const namedPresets = loadSetting('osrs-custom-equipment-presets');
    openSolPicker();
    fireEvent.click(pickerButton('Configure'));
    fireEvent.click(getByLabel('button', /^Weapon:/));
    fireEvent.click(getByLabel('button', 'Clear slot'));
    const editedLoadout = { equipment: {}, inventory: preset.inventory, supplies: preset.supplies };
    await waitFor(() => expect(storedLoadout()).toEqual(editedLoadout));
    expect(
      screen.getAllByText('This loadout is not saved as a preset. Starting the encounter will not save it.').length,
    ).toBeGreaterThan(0);
    fireEvent.click(getByLabel('button', 'Start Encounter'));
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    expect(harness().engine.playerEquipment).toEqual({});
    expect(storedLoadout()).toEqual(editedLoadout);

    // Practice's Restart fight, Ctrl+R and the death and victory retries.
    await act(async () => harness().reset());
    expect(harness().engine.playerEquipment).toEqual({});

    // The Modifiers dialog's restart re-enters the encounter rather than resetting it.
    const loadId = harness().sceneLoadId;
    act(() => harness().ui.openModifiers());
    fireEvent.click(getByLabel('button', 'Restart fight'));
    await waitFor(() => expect(harness().sceneLoadId).not.toBe(loadId));
    expect(harness().engine.playerEquipment).toEqual({});
    expect(storedLoadout()).toEqual(editedLoadout);

    // Browser navigation returns to the lobby; the picker then uses ordinary Enter, not Configure.
    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));
    expect(storedLoadout()).toEqual(editedLoadout);
    const savedMap = loadSetting('osrs-encounter-equipment');
    openSolPicker();
    fireEvent.click(pickerButton(START));
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    expect(harness().engine.playerEquipment).toEqual({});
    expect(storedLoadout()).toEqual(editedLoadout);
    expect(loadSetting('osrs-encounter-equipment')).toEqual(savedMap);
    expect(loadSetting('osrs-custom-equipment-presets')).toEqual(namedPresets);
  }, 30000);

  it('opens the running fight’s configurer from Loadout, whose Restart fight re-enters it with the edit', async () => {
    const harness = renderHarness();
    // No fight in the lobby, so nothing to configure from the chrome.
    expect(arenaProps.current?.loadout).toBeNull();
    const savedMap = loadSetting('osrs-encounter-equipment');
    openSolPicker();
    fireEvent.click(pickerButton(START));
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    // Sparse saved gear, worn as saved and not rewritten.
    expect(harness().engine.playerEquipment).toEqual(stripped);
    expect(loadSetting('osrs-encounter-equipment')).toEqual(savedMap);
    expect(arenaProps.current?.loadout?.open).toBe(false);

    act(() => arenaProps.current?.loadout?.onOpen());
    expect(arenaProps.current?.loadout?.open).toBe(true);
    // The fight it was opened over: its primary action restarts it, and Close is still a plain close.
    expect(screen.queryByRole('button', { name: 'Start Encounter' })).toBeNull();
    fireEvent.click(getByLabel('button', /^Weapon:/));
    fireEvent.click(getByLabel('button', 'Clear slot'));
    await waitFor(() => expect((storedLoadout() as { equipment?: unknown } | undefined)?.equipment).toEqual({}));
    const loadId = harness().sceneLoadId;
    fireEvent.click(getByLabel('button', 'Restart fight'));
    await waitFor(() => expect(harness().sceneLoadId).not.toBe(loadId));
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    expect(harness().engine.playerEquipment).toEqual({});
    expect(arenaProps.current?.loadout?.open).toBe(false);
  }, 30000);
});

// useEncounterEquipment.test.ts has the rules: which sets follow the wave, and that a saved one stays through a reset.
describe('App Colosseum loadout follows the start wave', () => {
  const presets = EQUIPMENT_PRESETS.sol_heredit;

  beforeEach(() => {
    loadoutEditor.on = true;
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    loadoutEditor.on = false;
    cacheBootstrapTestState.isFullyLoaded = false;
    deleteSetting('osrs-encounter-equipment');
    deleteSetting('osrs-custom-equipment-presets');
    localStorage.removeItem('osrs-yama-settings');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  function openConfigurer() {
    render(<HarnessApp devHarness={{ onReady: () => {} }} />);
    browseColosseum();
    fireEvent.click(pickerButton('Configure'));
  }
  const worn = () => document.querySelector('.loadout-bar-value')?.textContent;
  const setStartWave = (wave: string) =>
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Start wave' }), { target: { value: wave } });
  const shelves = () =>
    Array.from(document.querySelectorAll<HTMLElement>('.loadout-shelf-toggle'), (toggle) => [
      toggle.textContent?.replace(/\s*\(\d+\)$/, '').trim(),
      toggle.getAttribute('aria-expanded'),
    ]);

  it('swaps a shipped set for the start default, opening only its section', async () => {
    saveSetting('osrs-encounter-equipment', {
      sol_heredit: {
        equipment: presets.budget.equipment,
        inventory: presets.budget.inventory,
        supplies: presets.budget.supplies,
      },
    });
    openConfigurer();
    expect(worn()).toBe('Budget (Tentacle)');

    setStartWave('3');
    await waitFor(() => expect(worn()).toBe('Max (Shadow)'));
    expect(shelves()).toEqual([
      ['Sol Heredit', 'false'],
      ['Waves', 'true'],
    ]);
    setStartWave('7');
    expect(worn()).toBe('Max (Shadow)');
    setStartWave('12');
    await waitFor(() => expect(worn()).toBe('Max (Scythe)'));
  }, 30000);

  it('keeps the start default through Reset to defaults and its Undo with no loadout saved', async () => {
    localStorage.setItem(
      'osrs-yama-settings',
      JSON.stringify({ mechanicsConfigPerEncounter: { sol_heredit: { colosseumStartWave: '4' } } }),
    );
    const startWave = () =>
      JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}').mechanicsConfigPerEncounter?.sol_heredit
        ?.colosseumStartWave;
    openConfigurer();
    expect(worn()).toBe('Max (Shadow)');

    // The wave default it wore is saved, rather than the reset moving it to Sol's.
    fireEvent.click(getByLabel('button', 'Reset to defaults'));
    await waitFor(() => expect(startWave()).toBeUndefined());
    expect(worn()).toBe('Max (Shadow)');
    const waves = presets.waves_max;
    const kept = { equipment: waves.equipment, inventory: waves.inventory, supplies: waves.supplies };
    expect(loadSetting<Record<string, unknown>>('osrs-encounter-equipment')?.sol_heredit).toEqual(kept);
    fireEvent.click(getByLabel('button', 'Undo'));
    await waitFor(() => expect(startWave()).toBe('4'));
    expect(worn()).toBe('Max (Shadow)');
    expect(loadSetting<Record<string, unknown>>('osrs-encounter-equipment')?.sol_heredit).toEqual(kept);
  }, 30000);
});

describe('App encounter modifier selection', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  function openSolPicker() {
    browseColosseum();
  }
  /** The open Colosseum panel, which its controls are looked for inside, as `pickerButton` does. */
  const solPanel = () => getByLabel('[role="dialog"]', 'Fortis Colosseum');

  it('remembers modifiers through reopen, Start and Enter, an all-off choice included, and resets them', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(
      <HarnessApp
        devHarness={{
          onReady: (ref) => {
            source.ref = ref;
          },
        }}
      />,
    );
    const runModifiers = () => source.ref?.current?.engine.getRunConfig().bootstrap?.encounterConfig;
    const storedSettings = () => JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}');

    openSolPicker();
    fireEvent.click(pickerButton(START));
    await waitFor(() => expect(source.ref?.current?.sceneKind).toBe('encounter'));
    // The default, which follows the start wave until the player edits it.
    expect(runModifiers()).toEqual({ modifiersFollowSetup: true });

    openSolPicker();
    fireEvent.click(pickerButton('Configure'));
    fireEvent.click(getByLabel('button', 'Details & edit', solPanel()));
    expect(getByLabel('button', 'Blasphemy tier III', solPanel())).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(getByLabel('button', 'Doom tier II', solPanel()));
    fireEvent.click(getByLabel('button', 'Close', solPanel()));
    expect(storedSettings().modifiersPerEncounter).toEqual({ sol_heredit: { blasphemy: 3, doom: 2 } });

    // Reopening shows the choice; every modifier off is a choice too.
    openSolPicker();
    fireEvent.click(pickerButton('Configure'));
    fireEvent.click(getByLabel('button', 'Details & edit', solPanel()));
    expect(getByLabel('button', 'Blasphemy tier III', solPanel())).toHaveAttribute('aria-pressed', 'true');
    expect(getByLabel('button', 'Doom tier II', solPanel())).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(getByLabel('button', 'Blasphemy off', solPanel()));
    fireEvent.click(getByLabel('button', 'Doom off', solPanel()));
    expect(screen.queryByRole('button', { name: 'Restart fight' })).toBeNull();
    fireEvent.click(getByLabel('button', 'Return to setup', solPanel()));
    // Configured over the Sol fight already running, so its Start restarts that fight.
    fireEvent.click(getByLabel('button', 'Restart fight', solPanel()));
    await waitFor(() => expect(source.ref?.current?.sceneKind).toBe('encounter'));
    expect(runModifiers()).toBeUndefined();
    expect(storedSettings().modifiersPerEncounter).toEqual({ sol_heredit: {} });

    // Ordinary Enter uses the remembered choice rather than the descriptor default.
    const loadId = source.ref?.current?.sceneLoadId;
    openSolPicker();
    fireEvent.click(pickerButton(START));
    await waitFor(() => expect(source.ref?.current?.sceneLoadId).not.toBe(loadId));
    expect(runModifiers()).toBeUndefined();

    // Reset to defaults brings the descriptor default back.
    openSolPicker();
    fireEvent.click(pickerButton('Configure'));
    fireEvent.click(getByLabel('button', 'Reset to defaults', solPanel()));
    await waitFor(() => expect(storedSettings().modifiersPerEncounter).toEqual({}));
    // At the defaults the reset gives way to its Undo, which puts the remembered choice back.
    expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull();
    expect(screen.getByText('Defaults restored')).toBeInTheDocument();
    fireEvent.click(getByLabel('button', 'Undo', solPanel()));
    await waitFor(() => expect(storedSettings().modifiersPerEncounter).toEqual({ sol_heredit: {} }));
    fireEvent.click(getByLabel('button', 'Reset to defaults', solPanel()));
    await waitFor(() => expect(storedSettings().modifiersPerEncounter).toEqual({}));
    fireEvent.click(getByLabel('button', 'Restart fight', solPanel()));
    await waitFor(() => expect(runModifiers()).toEqual({ modifiersFollowSetup: true }));
  }, 30000);
});

describe('App remembered encounter setup', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    deleteSetting('osrs-encounter-equipment');
    deleteSetting('osrs-custom-equipment-presets');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  });

  function renderHarness() {
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    return () => {
      const current = source.ref?.current;
      if (!current) expect.fail('Expected the harness source');
      return current;
    };
  }
  const storedMechanics = () =>
    JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}').mechanicsConfigPerEncounter ?? {};

  it('keeps saved mechanics through Configure, its Close, picker Enter, the lobby and the URL route', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    const saved = { sol_heredit: { infiniteHealth: true, infiniteSpecialAttack: true } };
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ mechanicsConfigPerEncounter: saved }));
    const harness = renderHarness();

    browseColosseum();
    fireEvent.click(pickerButton('Configure'));
    expect(screen.getByRole('checkbox', { name: 'Infinite Health' })).toBeChecked();
    closeSetup();
    // Explore hands over the start it shows, which joins the saved setup as a pick in it would.
    const withStart = { sol_heredit: { ...saved.sol_heredit, colosseumStartWave: '12' } };
    expect(storedMechanics()).toEqual(withStart);

    browseColosseum();
    fireEvent.click(pickerButton(START));
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    expect(harness().engine.getState().mechanicsConfig).toMatchObject(saved.sol_heredit);

    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));
    act(() => {
      window.history.replaceState(null, '', '/colosseum/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    expect(harness().engine.getState().mechanicsConfig).toMatchObject(saved.sol_heredit);
    expect(storedMechanics()).toEqual(withStart);
  }, 30000);

  describe('the former /sol-heredit link from a saved wave 4', () => {
    const presets = EQUIPMENT_PRESETS.sol_heredit;
    const loadoutOf = (key: string) => ({
      equipment: presets[key].equipment,
      inventory: presets[key].inventory,
      supplies: presets[key].supplies ?? createEmptyCombatSupplies(),
    });
    const storedLoadout = () => loadSetting<Record<string, unknown>>('osrs-encounter-equipment')?.sol_heredit;

    it.each([
      // Nothing saved: the destination's default, Max (Scythe).
      { worn: undefined, own: false, expected: 'max', stored: undefined },
      // The waves' default, a shipped set: it moves with the setup, saved.
      { worn: 'waves_max', own: false, expected: 'max', stored: 'max' },
      // The same set saved as the player's own: never switched.
      { worn: 'waves_max', own: true, expected: 'waves_max', stored: 'waves_max' },
    ])('starts the engine in the gear of the setup it enters (worn $worn, own $own)', async ({
      worn,
      own,
      expected,
      stored,
    }) => {
      cacheBootstrapTestState.isFullyLoaded = true;
      localStorage.setItem(
        'osrs-yama-settings',
        JSON.stringify({
          mechanicsConfigPerEncounter: { sol_heredit: { colosseumStartWave: '4', infiniteHealth: true } },
        }),
      );
      if (worn) saveSetting('osrs-encounter-equipment', { sol_heredit: loadoutOf(worn) });
      if (own) {
        saveSetting('osrs-custom-equipment-presets', {
          sol_heredit: [{ id: 'mine', name: 'My set', loadout: loadoutOf(worn ?? '') }],
        });
      }
      window.history.replaceState(null, '', '/sol-heredit/');
      const harness = renderHarness();

      await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
      // On wave 12, the rest of the saved options kept. Saved as a setup pick would be, so a reload of
      // the canonical address stays there.
      const setup = { colosseumStartWave: '12', infiniteHealth: true };
      expect(harness().engine.getState().mechanicsConfig).toMatchObject(setup);
      expect(storedMechanics()).toEqual({ sol_heredit: setup });
      // The engine opens in it, and the recording starts from it: no other set first.
      expect(harness().engine.playerEquipment).toEqual(presets[expected].equipment);
      expect(harness().engine.getRunConfig().bootstrap?.equipment).toEqual(presets[expected].equipment);
      expect(storedLoadout()).toEqual(stored === undefined ? undefined : loadoutOf(stored));
      await act(async () => harness().reset());
      expect(harness().engine.playerEquipment).toEqual(presets[expected].equipment);
    }, 30000);
  });

  it("applies a setup link over the saved Inferno options, and its notice's Undo puts them back", async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    const inferno = { infernoStartWave: '12', zukShieldSafeTiles: true };
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ mechanicsConfigPerEncounter: { inferno } }));
    window.history.replaceState(null, '', '/?wave=31');
    // Signed out, so the link applies once the (anonymous) profile is final.
    render(<HarnessApp devHarness={{ onReady: () => {} }} />);
    // Its own keys only, over the rest.
    await waitFor(() =>
      expect(storedMechanics()).toMatchObject({ inferno: { infernoStartWave: '31', zukShieldSafeTiles: true } }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(storedMechanics()).toEqual({ inferno }));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  }, 30000);

  it('starts Vardorvis in the phase a ?phase= address asks for and keeps it in the address', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/awakened-vardorvis/?phase=enrage');
    const harness = renderHarness();
    await waitFor(() => expect(harness().sceneKind).toBe('encounter'));
    const boss = harness()
      .engine.getState()
      .npcs.find(({ id }) => id === 'vardorvis');
    expect(boss?.hp).toBe(279);
    expect(storedMechanics()).toMatchObject({ vardorvis: { vardorvisStartPhase: 'enrage' } });
    expect(window.location.pathname).toBe('/awakened-vardorvis/');
    expect(window.location.search).toBe('?phase=enrage');
  }, 30000);

  it('mirrors the Vardorvis start picked on his setup card in the address', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    const harness = renderHarness();
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));
    act(() => harness().ui.configureEncounter('vardorvis', 'Vardorvis', ''));
    fireEvent.click(await screen.findByRole('radio', { name: 'Enrage' }));
    await waitFor(() => expect(window.location.search).toBe('?phase=enrage'));
    fireEvent.click(screen.getByRole('radio', { name: 'Full' }));
    await waitFor(() => expect(window.location.search).toBe(''));
  }, 30000);
});

// App derives the modal hold itself (`modalCoversFight`, exempting the lobby), so this drives the real
// tick loop through the dev harness boot: the encounter picker over the lobby, then over a fight.
describe('App modal hold: lobby vs fight', () => {
  let nowMs: number;
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    nowMs = 1000;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    vi.restoreAllMocks();
  });

  /** Run animation frames every 100 ms for `durationMs`. */
  function runFor(durationMs: number): void {
    for (const end = nowMs + durationMs; nowMs < end; ) {
      nowMs += 100;
      const queued = frames;
      frames = [];
      act(() => {
        for (const callback of queued) callback(nowMs);
      });
    }
  }

  const openEncounterPicker = () => openEncounters();
  const closeEncounterPicker = () => {
    const dialog = encounterPicker();
    const close =
      dialog.querySelector('.picker-close') ?? within(dialog).queryByRole('button', { name: 'Back to lobby' });
    fireEvent.click(close ?? expect.fail('Expected a way to close the encounter library'));
  };

  it('keeps the lobby ticking under a modal, and holds a fight under it until it closes', async () => {
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => {
      const current = source.ref?.current;
      if (!current) expect.fail('Expected the harness source');
      return current;
    };
    const tick = () => harness().engine.getState().currentTick;
    expect(harness().sceneKind).toBe('lobby');
    expect(harness().autoAdvance).toBe(true);

    openEncounterPicker();
    const lobbyTick = tick();
    runFor(1800);
    expect(tick()).toBeGreaterThanOrEqual(lobbyTick + 2);
    closeEncounterPicker();

    browseColosseum();
    fireEvent.click(pickerButton(START));
    await waitFor(() => {
      runFor(100);
      expect(harness().sceneKind).toBe('encounter');
    });
    expect(harness().encounterKind).toBe('sol_heredit');
    // The default three game ticks (1800ms at 1x) hold the fight first.
    expect(screen.getByText('Fight starts in 3 ticks')).toBeDefined();
    const arrival = document.querySelector('.encounter-arrival');
    expect(arrival?.querySelector('.encounter-title-card-text-fill')?.textContent).toBe('Fortis Colosseum');
    expect(arrival?.querySelector('.fight-start-countdown-name')).toBeNull();
    expect(arrival?.querySelector('.fight-start-countdown')?.previousElementSibling).toHaveClass(
      'encounter-title-card',
    );
    runFor(1500);
    expect(tick()).toBe(0);
    runFor(900);
    expect(tick()).toBeGreaterThanOrEqual(1);

    openEncounterPicker();
    const heldTick = tick();
    runFor(5000);
    expect(tick()).toBe(heldTick);

    closeEncounterPicker();
    runFor(1200);
    expect(tick()).toBeGreaterThan(heldTick);

    // The chooser pauses the real encounter without resetting it; dismissal restores its clock.
    const engine = harness().engine;
    act(() => harness().ui.openTutorialPicker());
    expect(document.querySelector('[data-training-menu]')).not.toBeNull();
    const readingTick = tick();
    runFor(3000);
    expect(tick()).toBe(readingTick);
    fireEvent.click(lessonsButton('Close lessons'));
    runFor(1200);
    expect(harness().engine).toBe(engine);
    expect(tick()).toBeGreaterThan(readingTick);

    await act(async () => harness().reset());
    expect(document.querySelector('.encounter-title-card:not(.encounter-title-card--reserved)')).toBeNull();
    expect(document.querySelector('.encounter-title-card--reserved')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('.encounter-title-card-vignette')).toBeNull();
    expect(document.querySelector('.fight-start-countdown-name')?.textContent).toBe('Fortis Colosseum');
  }, 30000);

  it('holds the same fight while choosing lessons, docked or centred, and releases it on close', async () => {
    window.history.replaceState(null, '', '/yama');
    // Wide enough for the panel beside a 640px scene; the default 1024px window keeps it centred (above).
    setWindowSize(1600, 900);
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    try {
      render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
      const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
      const tick = () => harness().engine.getState().currentTick;
      const insetRight = () => document.documentElement.style.getPropertyValue('--ui-inset-right');
      await waitFor(() => {
        runFor(100);
        expect(harness().sceneKind).toBe('encounter');
      });
      runFor(2400);
      expect(tick()).toBeGreaterThanOrEqual(1);
      expect(insetRight()).toBe('0px');

      act(() => harness().ui.openTutorialPicker());
      expect(document.querySelector('[data-training-menu]')).toHaveAttribute('data-presentation', 'panel');
      expect(insetRight()).toBe('440px');
      expect(arenaProps.current?.viewportInsets).toMatchObject({ left: 0, right: 440 });
      const besideTick = tick();
      runFor(1800);
      expect(tick()).toBe(besideTick);
      const originalFight = harness().engine;
      fireEvent.click(lessonsButton('Close lessons'));
      expect(insetRight()).toBe('0px');
      expect(arenaProps.current?.viewportInsets).toMatchObject({ left: 0, right: 0 });

      runFor(1800);
      expect(harness().engine).toBe(originalFight);
      expect(tick()).toBeGreaterThan(besideTick);

      // Forced centred on the same wide window: the pausing page, with no room reserved.
      act(() => harness().ui.openTutorialPicker('centred'));
      expect(document.querySelector('[data-training-menu]')).toHaveAttribute('data-presentation', 'centered');
      expect(insetRight()).toBe('0px');
      const heldTick = tick();
      runFor(3000);
      expect(tick()).toBe(heldTick);
      fireEvent.click(lessonsButton('Close lessons'));
      runFor(1200);
      expect(tick()).toBeGreaterThan(heldTick);
      // Selecting over the fight changes nothing; Play, once leaving is agreed, releases the browse hold.
      act(() => harness().ui.openTutorialPicker('panel'));
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
      expect(harness().engine).toBe(originalFight);
      const readingTick = tick();
      runFor(1200);
      expect(tick()).toBe(readingTick);
      fireEvent.click(lessonsButton('Play'));
      fireEvent.click(document.querySelector('[data-confirm-leave]') ?? expect.fail('Expected the leave confirmation'));
      await waitFor(() => {
        runFor(100);
        expect(harness().engine.playerEquipment).toEqual(EQUIPMENT_PRESETS.yama_p3['learner-mage'].equipment);
      });
      const example = harness().engine;
      const previewTick = tick();
      runFor(1800);
      expect(tick()).toBeGreaterThan(previewTick);
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'panel');

      // Docked to centred and back: the same example plays on, uncovered, never set up again.
      act(() => harness().ui.openTutorialPicker('centred'));
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'centered');
      const centredTick = tick();
      runFor(1800);
      expect(harness().engine).toBe(example);
      expect(tick()).toBeGreaterThan(centredTick);
      act(() => harness().ui.openTutorialPicker('panel'));
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'panel');
      const dockedTick = tick();
      runFor(1800);
      expect(harness().engine).toBe(example);
      expect(tick()).toBeGreaterThan(dockedTick);
    } finally {
      restoreWindowSize();
    }
  }, 30000);
});

describe('App Lessons chooser over the lobby', () => {
  let nowMs: number;
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    // Earlier suites' drills store a practice path; each case here starts from none.
    resetAllTechProgress();
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    nowMs = 1000;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    resetAllTechProgress();
    cacheBootstrapTestState.objTypeLoader = null;
    cacheBootstrapTestState.isFullyLoaded = false;
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    vi.restoreAllMocks();
  });

  /** Run animation frames every 100 ms for `durationMs`. */
  function runFor(durationMs: number): void {
    for (const end = nowMs + durationMs; nowMs < end; ) {
      nowMs += 100;
      const queued = frames;
      frames = [];
      act(() => {
        for (const callback of queued) callback(nowMs);
      });
    }
  }

  it.skipIf(!itemStatsAvailable()).each(['Play', 'Guided', 'Drill'] as const)(
    'holds the same lap under Sign key and restores %s without changing its pause',
    async (start) => {
      // The example needs the real Shadow's range to pass its own opening cast.
      cacheBootstrapTestState.objTypeLoader = await loadItemStats();
      const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
      render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
      const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
      const tick = () => harness().engine.getState().currentTick;
      act(() => harness().ui.openTutorialPicker('centred'));
      openCourse(/^Great Olm/);
      fireEvent.click(lessonsButton(/^Shadow · West wall/));
      fireEvent.click(techRow('olm-shadow-west-lap')!);
      await act(async () => runFor(100));
      expect(harness().engine.getState().encounter.kind).toBe('great_olm');
      fireEvent.click(lessonsButton(start));
      const mode = start === 'Play' ? 'watch' : start === 'Drill' ? 'solo' : 'guided';
      await act(async () => runFor(100));
      if (stripRegion().dataset.phase === 'error') {
        fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Details' }));
        expect.fail(stripRegion().textContent!);
      }
      expect(stripRegion()).toHaveAttribute('data-mode', mode);
      expect(stripRegion()).toHaveAttribute('data-phase', mode === 'watch' ? 'watching' : 'live');
      const readKey = () => {
        const engine = harness().engine;
        const heldTick = tick();
        const phase = stripRegion().dataset.phase;
        fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Sign key' }));
        const dialog = screen.getByRole('dialog', { name: 'Sign key' });
        expect(dialog).toHaveTextContent('LR - 2 - PULL - 3 - 1');
        expect(dialog).toHaveTextContent('Keep your mage thrall out.');
        runFor(3000);
        expect(tick()).toBe(heldTick);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Back to lesson' }));
        expect(harness().engine).toBe(engine);
        expect(tick()).toBe(heldTick);
        expect(stripRegion()).toHaveAttribute('data-mode', mode);
        expect(stripRegion()).toHaveAttribute('data-phase', phase);
        return heldTick;
      };
      const running = readKey();
      runFor(1000);
      expect(tick()).toBeGreaterThan(running);
      if (start === 'Drill') return;
      if (start === 'Play') fireEvent.click(within(stripRegion()).getByRole('button', { name: 'Pause' }));
      else runFor(2000);
      expect(stripRegion()).toHaveAttribute('data-phase', start === 'Play' ? 'paused' : 'holding');
      const paused = readKey();
      runFor(1800);
      expect(tick()).toBe(paused);
    },
    30000,
  );

  it('returns to the lobby when the chooser opened there closes, whatever example it opened', async () => {
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    const lessonGear = EQUIPMENT_PRESETS.yama_p3['learner-mage'].equipment;
    const backInLobby = async () =>
      await waitFor(() => {
        runFor(100);
        expect({ scene: harness().sceneKind, exit: anyLessonExit() }).toEqual({ scene: 'lobby', exit: false });
      });
    expect(harness().sceneKind).toBe('lobby');

    // Selecting opens an example in Yama; closing the chooser goes back to the lobby.
    act(() => harness().ui.openTutorialPicker('centred'));
    openCourse(/^Yama/);
    fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
    await waitFor(() => {
      runFor(100);
      expect(harness().engine.playerEquipment).toEqual(lessonGear);
    });
    expect(harness().sceneKind).toBe('encounter');
    fireEvent.click(lessonsButton('Close lessons'));
    await backInLobby();

    // So does exiting that example from the menu, which closes the chooser too.
    act(() => harness().ui.openTutorialPicker('centred'));
    openCourse(/^Yama/);
    fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
    await waitFor(() => {
      runFor(100);
      expect(harness().engine.playerEquipment).toEqual(lessonGear);
    });
    fireEvent.click(menuButton('Exit lesson') ?? expect.fail("Missing the menu's Exit lesson"));
    await backInLobby();
    expect(document.querySelector('[data-training-menu]')).toBeNull();
  }, 30000);

  /** The docked chooser over the lobby, on a wide window; `run` with it, then the window restored. */
  async function dockedOverLobby(run: (harness: () => DevHarnessSource) => Promise<void>): Promise<void> {
    setWindowSize(1600, 900);
    try {
      const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
      render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
      const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
      expect(harness().sceneKind).toBe('lobby');
      act(() => harness().ui.openTutorialPicker('panel'));
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'panel');
      await run(harness);
    } finally {
      restoreWindowSize();
    }
  }

  /** Waits, running frames, for the chooser's example to rest in `state` (its first action's label). */
  async function exampleRests(label: RegExp): Promise<void> {
    await waitFor(() => {
      runFor(100);
      expect(within(lessonsMenu()).getByRole('button', { name: label })).toBeDefined();
    });
  }

  it('restores a paused example from its row, and opens it from its start from Continue, its bookmark kept', async () => {
    recordPracticeStart({ courseId: 'yama_p3', rootTechId: 'yama-mage-prayers' });
    await dockedOverLobby(async (harness) => {
      const tick = () => harness().engine.getState().currentTick;
      openCourse(/^Yama/);
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
      await exampleRests(/^Play/);
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: /^Play/ }));
      runFor(1800);
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: /^Pause/ }));
      const pausedTick = tick();
      expect(pausedTick).toBeGreaterThan(0);

      // Home: the example is left, kept as the lesson's paused example beside Continue.
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: /Lessons$/ }));
      expect(within(lessonsMenu()).getByRole('button', { name: /^Paused example/ })).toHaveTextContent(
        'Match your prayer to each attack',
      );
      // Continue opens the lesson from its start, and leaves the paused example alone.
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: /Continue$/ }));
      await exampleRests(/^Play/);
      expect(tick()).toBeLessThan(pausedTick);
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: /Lessons$/ }));
      expect(within(lessonsMenu()).getByRole('button', { name: /^Paused example/ })).toBeDefined();

      // Its row restores it: paused, on its frame.
      openCourse(/^Yama/);
      fireEvent.click(techRow('yama-mage-crash') ?? expect.fail('Missing lesson'));
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
      await exampleRests(/^Resume/);
      expect(tick()).toBe(pausedTick);
      runFor(1800);
      expect(tick()).toBe(pausedTick);
    });
  }, 30000);

  it('returns to the lobby after a docked Play, once the chooser closes', async () => {
    setWindowSize(1600, 900);
    try {
      const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
      render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
      const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
      const tick = () => harness().engine.getState().currentTick;
      expect(harness().sceneKind).toBe('lobby');
      act(() => harness().ui.openTutorialPicker('panel'));
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'panel');
      openCourse(/^Yama/);
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
      await waitFor(() => {
        runFor(100);
        expect(harness().engine.playerEquipment).toEqual(EQUIPMENT_PRESETS.yama_p3['learner-mage'].equipment);
      });
      // Docked, Play plays the example beside the chooser: still browsing.
      fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Play' }));
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'panel');
      const playing = tick();
      runFor(1800);
      expect(tick()).toBeGreaterThan(playing);
      fireEvent.click(lessonsButton('Close lessons'));
      await waitFor(() => {
        runFor(100);
        expect({ scene: harness().sceneKind, exit: anyLessonExit() }).toEqual({ scene: 'lobby', exit: false });
      });
    } finally {
      restoreWindowSize();
    }
  }, 30000);

  /** Runs frames until the player's own fight of `kind` is up, then for a while longer; still there after. */
  async function staysInOwnFight(harness: () => DevHarnessSource, kind: string): Promise<void> {
    const own = { sceneKind: 'encounter', encounterKind: kind };
    await waitFor(() => {
      runFor(100);
      expect(harness()).toMatchObject(own);
    });
    runFor(1000);
    if (document.querySelector('[data-training-menu]')) fireEvent.click(lessonsButton('Close lessons'));
    runFor(1000);
    expect(harness()).toMatchObject(own);
    expect(anyLessonExit()).toBe(false);
  }

  it('gives way to Explore, and leaves the player in the fight they start from it', async () => {
    await dockedOverLobby(async (harness) => {
      act(() => (arenaProps.current?.topChrome?.explore ?? expect.fail('Missing Explore')).onOpen());
      expect(screen.getByRole('dialog', { name: 'Explore encounters' })).toBeDefined();
      expect(document.querySelector('[data-training-menu]')).toBeNull();
      act(() => arenaProps.current?.lobbyExplore?.onEnter('zulrah'));
      await staysInOwnFight(harness, 'zulrah');
    });
  }, 30000);

  it("leaves the player in the fight they start from a statue's setup beside the docked chooser", async () => {
    await dockedOverLobby(async (harness) => {
      act(() => harness().ui.configureEncounter('zulrah', 'Zulrah', ''));
      expect(lessonsMenu()).toHaveAttribute('data-presentation', 'panel');
      fireEvent.click(screen.getByRole('button', { name: 'Start Encounter' }));
      await staysInOwnFight(harness, 'zulrah');
    });
  }, 30000);

  it('leaves the player in the fight they pick over an example opened from the lobby', async () => {
    await dockedOverLobby(async (harness) => {
      openCourse(/^Yama/);
      fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));
      await exampleRests(/^Play/);
      act(() => harness().enterEncounter('zulrah'));
      await staysInOwnFight(harness, 'zulrah');
    });
  }, 30000);

  it('offers nothing to continue and no last miss without a practice path, even after a course page', () => {
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    expect(harness().sceneKind).toBe('lobby');
    expect(loadPracticePath()).toBeNull();
    act(() => harness().ui.openTutorialPicker('centred'));
    expect(lessonsMenu()).toHaveAttribute('data-page', 'home');
    const offers = () => ({
      continue: within(lessonsMenu()).queryByRole('button', { name: /Continue$/ }),
      lastMiss: within(lessonsMenu()).queryByRole('button', { name: /^Last miss: / }),
    });
    expect(offers()).toEqual({ continue: null, lastMiss: null });
    // Back from a course's own page: still nothing to continue.
    openCourse(/^Yama/);
    fireEvent.click(within(lessonsMenu()).getByRole('button', { name: /Lessons$/ }));
    expect(lessonsMenu()).toHaveAttribute('data-page', 'home');
    expect(offers()).toEqual({ continue: null, lastMiss: null });
  });

  it.skipIf(!itemStatsAvailable())(
    'starts practice on the wall of the example the chooser shows, not on the one last watched',
    async () => {
      cacheBootstrapTestState.objTypeLoader = await loadItemStats();
      const id = 'olm-melee-cycle';
      const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
      render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
      const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
      const inMenu = (name: RegExp | string) => fireEvent.click(within(lessonsMenu()).getByRole('button', { name }));
      const side = () => (arenaProps.current?.lessonOpening?.encounter.state as { side?: string } | undefined)?.side;
      const mode = () => document.querySelector('.training-strip')?.getAttribute('data-mode');

      // Guided on West, by the filter, and West's example watched from it.
      act(() => harness().ui.openTutorialPicker('centred'));
      openCourse(/^Great Olm/);
      inMenu('Wall');
      inMenu('West');
      inMenu(/\bmelee hand\b/i);
      fireEvent.click(techRow(id) ?? expect.fail('Missing lesson'));
      inMenu('Guided');
      await waitFor(() => {
        runFor(100);
        expect(side()).toBe('west');
        expect(mode()).toBe('guided');
      });
      fireEvent.click(within(stripRegion()).getByRole('button', { name: /^(Watch|Example)/ }));
      await waitFor(() => expect(mode()).toBe('watch'));
      const watched = arenaProps.current?.lessonOpening;
      expect(side()).toBe('west');

      // The chooser over that running lesson sets nothing up: it shows the usual example's text, East's.
      act(() => harness().ui.openTutorialPicker('centred'));
      if (lessonsMenu().dataset.page === 'home') openCourse(/^Great Olm/);
      expect(within(lessonsMenu()).queryByRole('button', { name: 'Remove West filter' })).toBeNull();
      expect(arenaProps.current?.lessonOpening).toBe(watched);
      inMenu(/\bmelee hand\b/i);
      await startDrillFromPicker(id);
      await waitFor(() => {
        runFor(100);
        expect(mode()).toBe('solo');
        expect(arenaProps.current?.lessonOpening).not.toBe(watched);
      });
      expect(side()).toBe('east');
    },
    30000,
  );

  it.skipIf(!itemStatsAvailable())(
    'names the wall and mode the way back goes to, and plays them',
    async () => {
      cacheBootstrapTestState.objTypeLoader = await loadItemStats();
      const lap = TECHS.find((tech) => tech.id === 'olm-melee-cycle') ?? expect.fail('Missing the melee lap');
      const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
      render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
      const side = () => (arenaProps.current?.lessonOpening?.encounter.state as { side?: string } | undefined)?.side;
      const inStrip = (name: string | RegExp) => within(stripRegion()).queryByRole('button', { name });
      const live = () =>
        waitFor(() => {
          runFor(100);
          expect(document.querySelector('.training-strip')).toHaveAttribute('data-phase', 'live');
        });
      const confirm = () =>
        fireEvent.click(document.querySelector('[data-confirm-leave]') ?? expect.fail('Expected the leave question'));

      // West, which is not the lap's usual wall.
      act(() => (source.ref?.current ?? expect.fail('Expected the harness source')).ui.openTutorialPicker('centred'));
      openCourse(/^Great Olm/);
      fireEvent.click(lessonsButton('Wall'));
      fireEvent.click(lessonsButton('West'));
      fireEvent.click(lessonsButton(/\bmelee hand\b/i));
      fireEvent.click(techRow(lap.id) ?? expect.fail('Missing lesson'));
      fireEvent.click(lessonsButton('Drill'));
      await live();
      expect(side()).toBe('west');
      for (let waited = 0; !inStrip(/^Practice: /) && waited < 300; waited++) runFor(100);
      // Separate practice, on no list: the offer opens its example itself, on the same wall.
      fireEvent.click(inStrip(/^Practice: /) ?? expect.fail('Expected one practice offer'));
      await waitFor(() => {
        runFor(100);
        expect(stripRegion()).not.toHaveAccessibleName(`Lesson: ${lap.title}`);
        expect(stripRegion()).toHaveAttribute('data-mode', 'watch');
      });
      expect(side()).toBe('west');
      fireEvent.click(inStrip('Drill') ?? expect.fail('Expected Drill'));
      await live();
      expect(side()).toBe('west');

      const back = inStrip('Back to lesson') ?? expect.fail('Expected the way back');
      fireEvent.pointerEnter(back);
      expect(screen.getByText(`${lap.title} · West wall · Drill`)).toBeInTheDocument();
      fireEvent.click(back);
      expect(document.querySelector('[data-leave-fight]')).toHaveTextContent(`${lap.title} · West wall`);
      confirm();
      await waitFor(() => {
        runFor(100);
        expect(stripRegion()).toHaveAccessibleName(`Lesson: ${lap.title}`);
      });
      await live();
      expect(side()).toBe('west');
    },
    30000,
  );

  it('goes from a miss to the lesson that practices it and back, asking before each', async () => {
    const [from, to] = ['yama-melee-step-out', 'yama-mage-prayers'].map(
      (id) => TECHS.find((tech) => tech.id === id) ?? expect.fail(`Missing ${id}`),
    );
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    const running = (title: string) =>
      waitFor(() => {
        runFor(100);
        expect(stripRegion()).toHaveAccessibleName(`Lesson: ${title}`);
        expect(document.querySelector('.training-strip')).toHaveAttribute('data-phase', 'live');
      });
    const inStrip = (name: string) => within(stripRegion()).queryByRole('button', { name });
    const question = () => document.querySelector<HTMLElement>('[data-leave-fight]');
    const confirm = () =>
      fireEvent.click(document.querySelector('[data-confirm-leave]') ?? expect.fail('Expected the leave confirmation'));
    const offer = `Practice: ${to.title}`;

    act(() => harness().ui.openTutorialPicker('centred'));
    if (lessonsMenu().dataset.page === 'home') openCourse(/^Yama/);
    fireEvent.click(techRow(from.id) ?? expect.fail('Missing lesson'));
    fireEvent.click(lessonsButton('Drill'));
    await running(from.title);
    // Standing still, unprotected.
    for (let waited = 0; !inStrip(offer) && waited < 300; waited++) runFor(100);

    // Looking at it starts nothing, and closing the chooser goes back to the same result.
    const missed = harness().engine;
    for (const leave of [true, false]) {
      fireEvent.click(inStrip(offer) ?? expect.fail('Expected the practice offer'));
      expect(techRow(to.id)).toHaveAttribute('aria-current');
      expect(harness().engine).toBe(missed);
      if (leave) fireEvent.click(lessonsButton('Close lessons'));
    }
    fireEvent.click(lessonsButton('Drill'));
    expect(question()).not.toBeNull();
    confirm();
    await running(to.title);

    fireEvent.click(inStrip('Back to lesson') ?? expect.fail('Expected the way back'));
    expect(question()).toHaveTextContent(from.title);
    expect(question()).toHaveTextContent('Drill');
    fireEvent.click(lessonsButton('Cancel'));
    fireEvent.click(lessonsButton('Close lessons'));
    fireEvent.click(inStrip('Back to lesson') ?? expect.fail('Cancelled, the way back stays'));
    confirm();
    await running(from.title);
    expect(inStrip('Back to lesson')).toBeNull();
    expect(document.querySelector('.training-strip')).toHaveAttribute('data-mode', 'solo');
  }, 30000);

  it('holds a selected example, plays it in the open scene from the centred chooser, and follows only the practice path', async () => {
    const olm = TECHS.find((tech) => tech.id === 'olm-mage-drag') ?? expect.fail('Missing the Olm path root');
    const olmCourse = trainingCourseForEncounterKind(olm.situation.encounter) ?? expect.fail('Missing the Olm course');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    const tick = () => harness().engine.getState().currentTick;
    const lessonStrip = () => screen.queryByRole('region', { name: /^Lesson:/ });
    const continueChoice = () => within(lessonsMenu()).getByRole('button', { name: /Continue$/ });
    const lastMissChoice = () => within(lessonsMenu()).queryByRole('button', { name: /^Last miss: / });
    expect(harness().sceneKind).toBe('lobby');

    // The practice path is another course's, with a miss: no preview of Yama replaces either.
    recordPracticeStart({ courseId: olmCourse.id, rootTechId: olm.id });
    recordSoloVerdict({ techId: olm.id, goalVersion: olm.goalVersion, passed: false, reason: 'Wrong side.' });
    const path = loadPracticePath();

    // The menu's Lessons, centred on the default window.
    fireEvent.click(menuButton(/^Lessons/) ?? expect.fail("Missing the menu's Lessons"));
    expect(lessonsMenu()).toHaveAttribute('data-presentation', 'centered');
    expect(lessonsMenu()).toHaveAttribute('data-page', 'home');
    expect(continueChoice()).toHaveTextContent(olmCourse.title);
    expect(lastMissChoice()).toHaveTextContent(olm.title);
    openCourse(/^Yama/);
    fireEvent.click(techRow('yama-mage-prayers') ?? expect.fail('Missing lesson'));

    // With nothing live, a selection sets up the held opening, and never plays it.
    await waitFor(() => {
      runFor(100);
      expect(harness().engine.playerEquipment).toEqual(EQUIPMENT_PRESETS.yama_p3['learner-mage'].equipment);
    });
    const held = harness().engine;
    const heldTick = tick();
    // The camera is told of the opening (`Grid`'s `lessonOpening`).
    expect(arenaProps.current?.lessonOpening?.encounter.kind).toBe(held.getState().encounter.kind);
    runFor(1800);
    expect(tick()).toBe(heldTick);
    // The encounter the opening loaded moves the chooser nowhere.
    expect(lessonsMenu()).toHaveAttribute('data-page', 'course');
    expect(techRow('yama-mage-prayers')).toHaveAttribute('aria-current');

    // Play closes only the centred chooser: the example plays on under the floating strip.
    fireEvent.click(within(lessonsMenu()).getByRole('button', { name: 'Play' }));
    expect(document.querySelector('[data-training-menu]')).toBeNull();
    expect(lessonStrip()).toBeVisible();
    runFor(1800);
    expect(harness().engine).toBe(held);
    expect(tick()).toBeGreaterThan(heldTick);
    expect(lessonStrip()).toBeVisible();

    // The Lessons home, opened over that example, still continues the practice path.
    fireEvent.click(menuButton(/^Lessons/) ?? expect.fail("Missing the menu's Lessons"));
    expect(lessonsMenu()).toHaveAttribute('data-page', 'home');
    expect(continueChoice()).toHaveTextContent(olmCourse.title);
    expect(lastMissChoice()).toHaveTextContent(olm.title);
    expect(loadPracticePath()).toEqual(path);
  }, 30000);
});

describe('App lobby Explore', () => {
  const SETTINGS = 'osrs-yama-settings';
  let nowMs: number;
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/');
    nowMs = 1000;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    deleteSetting(TUTORIAL_PROGRESS_KEY);
    deleteSetting('osrs-encounter-equipment');
    localStorage.removeItem(SETTINGS);
    localStorage.removeItem(DEVICE_MODE_STORAGE_KEY);
    resetDeviceModeForTests();
    cacheBootstrapTestState.isFullyLoaded = false;
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    vi.restoreAllMocks();
  });

  /** Run animation frames every 100 ms for `durationMs`. */
  function runFor(durationMs: number): void {
    for (const end = nowMs + durationMs; nowMs < end; ) {
      nowMs += 100;
      const queued = frames;
      frames = [];
      act(() => {
        for (const callback of queued) callback(nowMs);
      });
    }
  }

  const launcher = () => arenaProps.current?.topChrome?.explore;
  const openExplore = () => act(() => (launcher() ?? expect.fail('Expected the Explore launcher')).onOpen());
  /** Explore over the lobby, never the modal picker. */
  const explore = () => {
    expect(document.querySelector('.picker-overlay')).toBeNull();
    return getByLabel('[role="dialog"]', 'Explore encounters');
  };
  const closed = () => queryByLabel('[role="dialog"]', /^(Explore encounters|Encounters)$/) === null;
  const press = (name: string | RegExp) => fireEvent.click(getByLabel('button', name, explore()));
  const save = (mechanicsConfigPerEncounter: Record<string, unknown>) =>
    localStorage.setItem(SETTINGS, JSON.stringify({ mechanicsConfigPerEncounter }));
  const storedMechanics = () => JSON.parse(localStorage.getItem(SETTINGS) ?? '{}').mechanicsConfigPerEncounter ?? {};
  const snapshot = () => JSON.stringify(Object.entries(localStorage).sort());

  function lobby() {
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(<HarnessApp devHarness={{ onReady: (ref) => (source.ref = ref) }} />);
    const harness = () => source.ref?.current ?? expect.fail('Expected the harness source');
    expect(harness().sceneKind).toBe('lobby');
    return harness;
  }
  const inFight = (harness: () => DevHarnessSource, kind: string) =>
    waitFor(() => {
      runFor(100);
      expect(harness()).toMatchObject({ sceneKind: 'encounter', encounterKind: kind });
    });

  it('opens over the same live lobby and closes back to it, saving nothing', () => {
    const harness = lobby();
    const { engine, sceneLoadId } = harness();
    // A new player's first visit: the gallery, with no menu opened over it.
    expect(launcher()).toMatchObject({ open: false });
    expect(closed()).toBe(true);
    const saved = snapshot();

    openExplore();
    explore();
    expect(launcher()).toMatchObject({ open: true });
    // Looking around and choosing a start are only that.
    press('Raids');
    press('Next group');
    press('Verzik Vitur');
    press('Webs');
    // Ctrl+R has nothing to restart behind it.
    fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    runFor(500);
    press('Back to lobby');

    expect(closed()).toBe(true);
    expect(launcher()).toMatchObject({ open: false });
    expect(harness().engine).toBe(engine);
    expect(harness().sceneLoadId).toBe(sceneLoadId);
    expect(document.querySelector('.exit-fade-overlay--active')).toBeNull();
    expect(snapshot()).toBe(saved);
  }, 30000);

  it('starts Verzik at Webs over a saved Phase 2, keeping the rest of the setup', async () => {
    save({ verzik: { verzikStart: 'phase-two-entry', infiniteHealth: true } });
    const harness = lobby();
    openExplore();
    press('Raids');
    press('Next group');
    press('Verzik Vitur');
    expect(getByLabel('button', 'P2', explore())).toHaveAttribute('aria-pressed', 'true');
    press('Webs');
    expect(storedMechanics().verzik.verzikStart).toBe('phase-two-entry');
    press('Start at Webs');

    expect(closed()).toBe(true);
    await inFight(harness, 'verzik');
    const chosen = { verzikStart: 'webs', infiniteHealth: true };
    expect(harness().engine.getState().mechanicsConfig).toMatchObject(chosen);
    expect(storedMechanics().verzik).toEqual(chosen);
    expect(launcher()).toBeNull();
  }, 30000);

  it('configures the start chosen, on the saved loadout, without leaving the lobby', async () => {
    const preset = Object.values(EQUIPMENT_PRESETS.sol_heredit)[0];
    const loadouts = {
      sol_heredit: {
        equipment: { weapon: preset.equipment.weapon },
        inventory: preset.inventory,
        supplies: preset.supplies,
      },
    };
    saveSetting('osrs-encounter-equipment', loadouts);
    save({ sol_heredit: { colosseumStartWave: '4', infiniteHealth: true } });
    const harness = lobby();
    const pickerDrawn = watchForPicker();
    openExplore();
    press('Waves');
    press(/Fortis Colosseum/);
    press(/Wave 4/);
    press('Wave 7');
    press('Configure');

    expect(closed()).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Fortis Colosseum' })).toBeDefined();
    expect(harness().sceneKind).toBe('lobby');
    expect(storedMechanics().sol_heredit).toEqual({ colosseumStartWave: '7', infiniteHealth: true });
    expect(loadSetting('osrs-encounter-equipment')).toEqual(loadouts);

    fireEvent.click(within(setupPanel()).getByRole('button', { name: 'Start Encounter' }));
    await inFight(harness, 'sol_heredit');
    expect(harness().engine.getState().mechanicsConfig).toMatchObject({ colosseumStartWave: '7' });
    expect(harness().engine.playerEquipment).toEqual({ weapon: preset.equipment.weapon });
    await leavesBoth(harness, 'sol_heredit', 'encounter-owned');
    expect(pickerDrawn()).toBe(false);
  }, 30000);

  /** A fight started from a setup leaves that setup and Explore, and neither waits in the next lobby. */
  async function leavesBoth(harness: () => DevHarnessSource, kind: string, completionOwnership: string) {
    expect(document.querySelector('.encounter-panel-overlay')).toBeNull();
    expect(arenaProps.current?.lobbyExplore).toBeUndefined();
    await inFight(harness, kind);
    expect(harness().engine.getRunConfig().completionOwnership).toBe(completionOwnership);
    expect(closed()).toBe(true);
    act(() => harness().enterLobby());
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));
    expect(closed()).toBe(true);
  }

  /** The setup open over Explore, which keeps its place out of sight and never becomes the modal picker. */
  const setupOver = (kind: string) => {
    expect(closed()).toBe(true);
    expect(launcher()).toMatchObject({ open: true });
    expect(arenaProps.current?.lobbyExplore?.configuringKind).toBe(kind);
    return setupPanel();
  };
  const setupPanel = () => document.querySelector<HTMLElement>('.encounter-panel-overlay') ?? expect.fail('No setup');
  const configureVerzikAtWebs = () => {
    openExplore();
    press('Raids');
    press('Next group');
    press('Verzik Vitur');
    press('Webs');
    press('Configure');
    return setupOver('verzik');
  };
  /** Whether the modal picker has been drawn since, even for one commit. */
  const watchForPicker = () => {
    let drawn = false;
    const note = (records: MutationRecord[]) => {
      drawn ||= records.some(({ addedNodes }) =>
        [...addedNodes].some(
          (node) =>
            node instanceof Element && (node.matches('.picker-overlay') || node.querySelector('.picker-overlay')),
        ),
      );
    };
    const observer = new MutationObserver(note);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      note(observer.takeRecords());
      observer.disconnect();
      return drawn;
    };
  };

  it('returns from a setup, however closed, to the same encounter at the start saved in it', async () => {
    save({ verzik: { verzikStart: 'phase-two-entry', infiniteHealth: true } });
    const harness = lobby();
    const { engine, sceneLoadId } = harness();
    const pickerDrawn = watchForPicker();
    const panel = configureVerzikAtWebs();
    expect(storedMechanics().verzik).toEqual({ verzikStart: 'webs', infiniteHealth: true });
    fireEvent.click(within(panel).getByRole('radio', { name: 'P3' }));
    const chosen = storedMechanics().verzik;
    expect(chosen.verzikStart).not.toBe('webs');

    for (const [by, close] of [
      ['its X', () => fireEvent.click(within(setupPanel()).getAllByRole('button', { name: 'Close' })[0])],
      ['the backdrop', closeSetup],
      ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' })],
    ] as const) {
      if (!document.querySelector('.encounter-panel-overlay')) press('Configure');
      setupOver('verzik');
      close();
      expect(document.querySelector('.encounter-panel-overlay'), by).toBeNull();
      expect(arenaProps.current?.lobbyExplore, by).toMatchObject({ configuringKind: undefined });
      for (const name of ['Verzik Vitur', 'P3'])
        expect(getByLabel('button', name, explore()), by).toHaveAttribute('aria-pressed', 'true');
      expect(harness().engine, by).toBe(engine);
      expect(harness().sceneLoadId, by).toBe(sceneLoadId);
      expect(storedMechanics().verzik, by).toEqual(chosen);
    }

    press('Start at P3');
    await inFight(harness, 'verzik');
    expect(harness().engine.getState().mechanicsConfig).toMatchObject(chosen);
    expect(pickerDrawn()).toBe(false);
  }, 30000);

  /** Bloodied Blows chosen in Explore, then changed to Forfeit Breath in its setup. */
  const changeContractInSetup = () => {
    openExplore();
    press('Bosses');
    press(/^Yama/);
    press(/Contract/);
    press('Bloodied Blows');
    press('Configure');
    const panel = setupOver('yama_p3_bloodied');
    fireEvent.click(getByLabel('button', /^Change contract/, panel));
    fireEvent.click(getByLabel('button', /^Forfeit Breath/, panel));
    return setupOver('yama_p3_forfeit_breath');
  };

  it('returns from a setup on the contract changed to in it, and leaves both it and Explore on Learn', async () => {
    const harness = lobby();
    const pickerDrawn = watchForPicker();
    fireEvent.click(within(changeContractInSetup()).getAllByRole('button', { name: 'Close' })[0]);
    // Back in Explore, on the contract changed to in the setup.
    expect(getByLabel('button', /^Contract:/, explore())).toHaveTextContent('Forfeit Breath');
    press('Configure');
    const panel = setupOver('yama_p3_forfeit_breath');
    // Only the base fight has lessons.
    fireEvent.click(getByLabel('button', /^Change contract/, panel));
    fireEvent.click(getByLabel('button', /^No Contract/, panel));
    fireEvent.click(within(setupOver('yama_p3')).getByRole('button', { name: 'Learn' }));
    await leavesBoth(harness, 'yama_p3', 'external-owned');
    expect(pickerDrawn()).toBe(false);
  }, 30000);

  it('never puts the modal picker over a setup while the graphics are held, and returns to its encounter', () => {
    // The harness draws no WebGL to lose.
    render(<App />);
    const pickerDrawn = watchForPicker();
    const panel = configureVerzikAtWebs();
    act(() => arenaProps.current?.onRenderStatusChange?.({ kind: 'lost' }));
    expect(arenaProps.current?.lobbyExplore).toBeUndefined();
    expect(setupPanel()).toBe(panel);
    act(() => arenaProps.current?.onRenderStatusChange?.({ kind: 'ok' }));
    expect(setupOver('verzik')).toBe(panel);

    closeSetup();
    expect(getByLabel('button', 'Verzik Vitur', explore())).toHaveAttribute('aria-pressed', 'true');
    expect(getByLabel('button', 'Webs', explore())).toHaveAttribute('aria-pressed', 'true');
    expect(pickerDrawn()).toBe(false);
  }, 30000);

  it('has no picker to return to where the lobby is left under a setup', async () => {
    const harness = lobby();
    const pickerDrawn = watchForPicker();
    configureVerzikAtWebs();
    act(() => harness().enterEncounter('zulrah'));
    await inFight(harness, 'zulrah');
    closeSetup();
    expect(closed()).toBe(true);
    expect(pickerDrawn()).toBe(false);
  }, 30000);

  it('opens Lessons as Tutorial Mode', async () => {
    const harness = lobby();
    openExplore();
    press('Bosses');
    press(/^Yama/);
    press('Lessons');
    expect(closed()).toBe(true);
    await inFight(harness, 'yama_p3');
    expect(harness().engine.getRunConfig().completionOwnership).toBe('external-owned');
  }, 30000);

  it('is where Menu > Encounters and the quick search lead, gives way to Ctrl+K, and puts away the drawers', () => {
    lobby();
    openEncounters();
    explore();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(closed()).toBe(true);
    const field = within(screen.getByRole('dialog', { name: 'Quick search' })).getByRole('combobox');
    fireEvent.change(field, { target: { value: 'Zulrah' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    explore();
    expect(arenaProps.current?.lobbyExplore?.initialSelection).toEqual({ kind: 'zulrah' });
    expect(getByLabel('button', 'Zulrah', explore())).toHaveAttribute('aria-pressed', 'true');

    // Opened from the launcher afterwards, it starts on nothing.
    press('Back to lobby');
    openExplore();
    expect(arenaProps.current?.lobbyExplore?.initialSelection).toBeNull();
    press('Back to lobby');

    // It puts away a drawer that would cover it.
    fireEvent.click(menuButton('Settings') ?? expect.fail('Missing Settings'));
    act(() => arenaProps.current?.topChrome?.plugins?.onToggle());
    expect(arenaProps.current?.topChrome).toMatchObject({ settings: { open: true }, plugins: { open: true } });
    openExplore();
    expect(arenaProps.current?.topChrome).toMatchObject({ settings: { open: false }, plugins: { open: false } });
  }, 30000);

  it('leaves the picker to a fight, whose Return to Lobby fades back into the playable lobby', async () => {
    const harness = lobby();
    openExplore();
    act(() => arenaProps.current?.lobbyExplore?.onEnter('sol_heredit'));
    await inFight(harness, 'sol_heredit');
    const fight = harness().engine;

    openEncounters();
    expect(arenaProps.current?.lobbyExplore).toBeUndefined();
    const picker = screen.getByRole('dialog', { name: 'Encounters' });
    fireEvent.click(within(picker).getByRole('button', { name: 'Return to Lobby' }));
    expect(closed()).toBe(true);
    expect(harness().sceneKind).toBe('encounter');
    fireEvent.transitionEnd(document.querySelector('.exit-fade-overlay') ?? expect.fail('Missing the exit fade'));
    await waitFor(() => expect(harness().sceneKind).toBe('lobby'));
    expect(harness().engine).not.toBe(fight);
    await waitFor(() => expect(launcher()).toMatchObject({ open: false }));
  }, 30000);

  it('opens over the landing back in the lobby, and keeps its place as the landing ends', async () => {
    // The harness plays no landing, and here no fight's scene loads: Return to Lobby's own handler starts it.
    render(<App />);
    const pickerDrawn = watchForPicker();
    act(() => arenaProps.current?.returnToLobby?.());
    const fade = document.querySelector('.exit-fade-overlay') ?? expect.fail('Missing the exit fade');
    fireEvent.transitionEnd(fade);
    await waitFor(() => expect(launcher()).toMatchObject({ open: false }));
    expect(fade).not.toHaveClass('exit-fade-overlay--active');
    const landing = () => arenaProps.current?.simulation?.simulationState?.introActive;
    expect(landing()).toBe(true);
    const landingFade = () => document.querySelector('.intro-fade-overlay');
    expect(landingFade()).toHaveClass('intro-fade-overlay--active');
    runFor(100);
    expect(landingFade()).toHaveClass('intro-fade-overlay--fading');

    openExplore();
    expect(landingFade()).toBeNull();
    // Back before the landing ends, it is there already faded: a fade that started over would not be yet.
    press('Back to lobby');
    expect(landing()).toBe(true);
    expect(landingFade()).toHaveClass('intro-fade-overlay--fading');

    openExplore();
    press('Raids');
    press('Next group');
    press('Verzik Vitur');
    press('Configure');
    setupOver('verzik');
    expect(landingFade()).toBeNull();
    closeSetup();
    expect(landingFade()).toBeNull();
    expect(landing()).toBe(true);
    act(() => arenaProps.current?.simulation?.onIntroComplete?.());
    expect(landing()).toBe(false);
    expect(landingFade()).toBeNull();
    expect(getByLabel('button', 'Verzik Vitur', explore())).toHaveAttribute('aria-pressed', 'true');
    expect(pickerDrawn()).toBe(false);
  }, 30000);

  it('has a labeled button of its own in the Mobile lobby, gone while Explore is open', async () => {
    setDeviceMode('mobile');
    const harness = lobby();
    const button = () => document.querySelector<HTMLElement>('.launcher-btn--mobile-explore');
    expect(button()).toHaveTextContent('Explore encounters');
    const restart = () => document.querySelector('.osm-restart');
    expect(restart()).not.toHaveClass('osm-menu--tucked');

    fireEvent.click(button() ?? expect.fail('Missing the Mobile launcher'));
    explore();
    expect(button()).toBeNull();
    expect(restart()).toHaveClass('osm-menu--tucked');
    press('Back to lobby');
    expect(button()).not.toBeNull();
    expect(restart()).not.toHaveClass('osm-menu--tucked');

    act(() => harness().enterEncounter('zulrah'));
    await inFight(harness, 'zulrah');
    expect(button()).toBeNull();
  }, 30000);
});

describe('App Mobile Restart stone', () => {
  afterEach(() => {
    localStorage.removeItem('osrs-yama-settings');
    localStorage.removeItem(DEVICE_MODE_STORAGE_KEY);
    resetDeviceModeForTests();
  });

  it('puts Restart in the Mobile left column and nowhere in the desktop layouts', () => {
    setDeviceMode('mobile');
    const { unmount } = render(<App />);
    expect(screen.getByRole('button', { name: 'Restart' }).closest('.osm-restart')).not.toBeNull();
    unmount();

    setDeviceMode('desktop');
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ clientLayoutMode: 'fixed' }));
    render(<App />);
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
    expect(document.querySelector('.osm-restart')).toBeNull();
  }, 30000);
});

// The arena only mounts once the cache reports loaded, and this is the only
// suite here that needs it mounted rather than merely reachable.
describe('App plugin options', () => {
  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
  });
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
  });

  it('persists the Show values setting and hands the new value to the arena', () => {
    // On a fresh install the counters ride along with the plugin by default.
    localStorage.removeItem('osrs-yama-settings');
    render(<App />);
    expect(arenaProps.current?.statusBarsShowValues).toBe(true);
    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByText('Status Bars'));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show values' }));

    expect(arenaProps.current?.statusBarsShowValues).toBe(false);
    const stored = JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}');
    expect(stored.statusBarsShowValues).toBe(false);
  }, 30000);

  it('hands the arena the Arceuus Timers options, and null once the plugin is off', () => {
    localStorage.removeItem('osrs-yama-settings');
    render(<App />);
    expect(arenaProps.current?.grid?.arceuusTimers).toMatchObject({ thrall: true, deathChargeCooldown: true });
    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByText('Arceuus Timers'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show Thrall Timer' }));
    expect(arenaProps.current?.grid?.arceuusTimers).toMatchObject({ thrall: false, deathChargeCooldown: true });

    fireEvent.click(screen.getByRole('switch', { name: 'Arceuus Timers' }));
    expect(arenaProps.current?.grid?.arceuusTimers).toBeNull();
    const stored = JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}');
    expect(stored).toMatchObject({ arceuusTimersEnabled: false, arceuusTimers: { thrall: false } });
  }, 30000);

  it('hands the arena Menu Entry Swapper only while it is on, and keeps what its menus set', () => {
    localStorage.removeItem('osrs-yama-settings');
    render(<App />);
    const handed = () => arenaProps.current?.grid?.menuEntrySwaps;
    expect(handed()).toBeUndefined();
    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByRole('switch', { name: 'Menu Entry Swapper' }));
    act(() => handed()?.onSwap('left', { kind: 'npc', id: 2042 }, 'Walk here'));
    act(() => handed()?.onSwap('shift', { kind: 'npc', id: 2042 }, 'Attack'));
    const swaps = { left: { 'npc:2042': 'Walk here' }, shift: { 'npc:2042': 'Attack' } };
    expect(handed()?.swaps).toEqual(swaps);

    fireEvent.click(screen.getByRole('switch', { name: 'Menu Entry Swapper' }));
    expect(handed()).toBeUndefined();
    const stored = JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}');
    expect(stored).toMatchObject({ menuEntrySwapperEnabled: false, menuEntrySwaps: swaps });
  }, 30000);
});

describe('App Anti Drag', () => {
  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
    localStorage.removeItem('osrs-anti-drag');
  });
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-anti-drag');
  });

  it('hands its options to the arena as they are switched, and takes them away with the plugin', () => {
    localStorage.setItem('osrs-anti-drag', JSON.stringify({ enabled: true, ctrlToDrag: true }));
    render(<App />);
    const handed = () => ({
      shiftOnly: arenaProps.current?.simulation?.dragOnShiftOnly,
      ctrl: arenaProps.current?.simulation?.antiDragCtrlToDrag,
    });
    expect(handed()).toEqual({ shiftOnly: false, ctrl: true });
    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByText('Anti Drag'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Require Shift to drag' }));
    expect(handed()).toMatchObject({ shiftOnly: true });

    fireEvent.click(screen.getByRole('switch', { name: 'Anti Drag' }));
    expect(handed()).toMatchObject({ ctrl: false });
  }, 30000);
});

function setWindowSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
}
const JSDOM_WINDOW = { width: window.innerWidth, height: window.innerHeight };
function restoreWindowSize() {
  setWindowSize(JSDOM_WINDOW.width, JSDOM_WINDOW.height);
}

describe('App closed drawer work', () => {
  beforeEach(() => {
    drawersBuiltClosed.on = true;
  });
  afterEach(() => {
    drawersBuiltClosed.on = false;
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    window.history.replaceState(null, '', '/');
    setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
    vi.useRealTimers();
  });

  it('does not render either closed drawer body across eight published simulation ticks', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    window.history.replaceState(null, '', '/yama');
    const source: { ref: { readonly current: DevHarnessSource | null } | null } = { ref: null };
    render(
      <HarnessApp
        devHarness={{
          onReady: (ref) => {
            source.ref = ref;
          },
        }}
      />,
    );
    await waitFor(() => expect(source.ref?.current?.sceneKind).toBe('encounter'));
    expect(drawerRenders.plugins).toHaveBeenCalled();
    expect(drawerRenders.settings).toHaveBeenCalled();
    for (const probe of Object.values(drawerRenders)) probe.mockClear();

    for (let tick = 1; tick <= 8; tick++) {
      await act(async () => source.ref?.current?.fastForwardTo(tick));
    }
    expect(source.ref?.current?.engine.getState().currentTick).toBe(8);
    expect(drawerRenders.app.mock.calls.length).toBeGreaterThanOrEqual(8);
    expect({
      plugins: drawerRenders.plugins.mock.calls.length,
      settings: drawerRenders.settings.mock.calls.length,
    }).toEqual({ plugins: 0, settings: 0 });
  }, 30000);

  it('does not render closed drawer bodies during live-scale detents or their persistence echo', () => {
    vi.useFakeTimers();
    cacheBootstrapTestState.isFullyLoaded = true;
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ uiScale: 1 }));
    const app = render(<App />);
    for (const probe of Object.values(drawerRenders)) probe.mockClear();

    for (const scale of [7 / 6, 4 / 3, 1.5, 5 / 3, 11 / 6]) {
      act(() => arenaProps.current?.onUiScaleChange?.(scale));
      expect(arenaProps.current?.uiScale).toBe(scale);
    }
    const beforePersistence = {
      app: drawerRenders.app.mock.calls.length,
      plugins: drawerRenders.plugins.mock.calls.length,
      settings: drawerRenders.settings.mock.calls.length,
    };
    act(() => vi.advanceTimersByTime(250));
    expect(JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}').uiScale).toBe(11 / 6);
    expect({
      beforePersistence,
      afterPersistence: {
        app: drawerRenders.app.mock.calls.length,
        plugins: drawerRenders.plugins.mock.calls.length,
        settings: drawerRenders.settings.mock.calls.length,
      },
    }).toEqual({
      beforePersistence: { app: expect.any(Number), plugins: 0, settings: 0 },
      afterPersistence: { app: expect.any(Number), plugins: 0, settings: 0 },
    });
    app.unmount();
  }, 30000);

  it('preserves drawer DOM, expansion and scroll state, then reveals current settings on reopen', () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ uiScale: 1 }));
    const app = render(<App />);
    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByText('Stretched Mode'));
    const plugins = app.container.querySelector<HTMLElement>('.plugins-content')!;
    const pluginRow = within(plugins).getByText('Stretched Mode').closest('.plugin-row');
    expect(pluginRow).toHaveAttribute('data-expanded', 'true');
    plugins.scrollTop = 137;
    fireEvent.click(getByLabel('button', 'Close plugins'));
    fireEvent.transitionEnd(plugins.parentElement!, { propertyName: 'transform' });

    fireEvent.click(screen.getByTitle('Open Settings'));
    fireEvent.click(getByLabel('button', /^Interface$/));
    const settings = app.container.querySelector<HTMLElement>('.controls-content')!;
    const interfaceSection = within(settings).getByText('Interface').closest('.collapsible-section');
    expect(interfaceSection).toHaveClass('expanded');
    settings.scrollTop = 211;
    fireEvent.click(getByLabel('button', 'Close Settings'));
    fireEvent.transitionEnd(settings.parentElement!, { propertyName: 'transform' });

    act(() => arenaProps.current?.onUiScaleChange?.(1.5));
    fireEvent.click(screen.getByTitle('Open Plugins'));
    expect(app.container.querySelector('.plugins-content')).toBe(plugins);
    expect(pluginRow).toHaveAttribute('data-expanded', 'true');
    expect(plugins.scrollTop).toBe(137);
    expect(within(plugins).getByRole('radio', { name: '150' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(getByLabel('button', 'Close plugins'));

    fireEvent.click(screen.getByTitle('Open Settings'));
    expect(app.container.querySelector('.controls-content')).toBe(settings);
    expect(interfaceSection).toHaveClass('expanded');
    expect(settings.scrollTop).toBe(211);
    expect(settings.querySelector('[data-tutorial="interface-section"]')).not.toBeNull();
    app.unmount();
  }, 30000);
});

describe('App Stretched Mode plugin', () => {
  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
  });
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    restoreWindowSize();
  });

  it('renders everything at 100% while off and keeps the chosen sizes for when it is back on', () => {
    setWindowSize(7680, 4180);
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ uiScale: 1.5 }));
    render(<App />);
    const nav = () => screen.getByTitle('Open Settings').closest('nav');
    const pluginsNav = () => screen.getByTitle('Open Plugins').closest('nav');
    expect(arenaProps.current?.overlayScale).toBe(2.5);
    expect(arenaProps.current?.stretchedModePluginEnabled).toBe(true);
    // The menu and Plugins follow Auto with the rest of the top chrome, uncapped: Plugins sits beside
    // the minimap rather than over it (layout/topChromeLayout.ts).
    expect(nav()?.style.zoom).toBe('2.5');
    expect(pluginsNav()).not.toBe(nav());
    expect(pluginsNav()?.style.zoom).toBe('2.5');

    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByRole('switch', { name: 'Stretched Mode' }));

    expect(arenaProps.current?.overlayScale).toBe(1);
    expect(arenaProps.current?.stretchedModePluginEnabled).toBe(false);
    expect(nav()?.style.zoom).toBe('1');
    expect(pluginsNav()?.style.zoom).toBe('1');
    const stored = JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}');
    expect(stored).toMatchObject({
      stretchedModePluginEnabled: false,
      uiScale: 1.5,
    });
  }, 30000);
});

describe('App Auto overlay size', () => {
  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    restoreWindowSize();
  });

  it('keeps every Auto surface at its size through a window drag and changes them once it settles', () => {
    setWindowSize(1920, 1080);
    render(<App />);
    const nav = () => screen.getByTitle('Open Settings').closest('nav');
    expect(arenaProps.current?.overlayScale).toBe(1);

    // A window edge dragged out to 1440p, a step every frame.
    const zooms = new Set<number>();
    for (let i = 1; i <= 40; i++) {
      act(() => {
        setWindowSize(1920 + (640 * i) / 40, 1080 + (360 * i) / 40);
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(16);
      });
      zooms.add(arenaProps.current?.overlayScale ?? 0);
    }
    expect([...zooms]).toEqual([1]);
    expect(nav()?.style.zoom).toBe('1');

    act(() => vi.advanceTimersByTime(AUTO_SETTLE_MS));
    expect(arenaProps.current?.overlayScale).toBe(1.25);
    expect(nav()?.style.zoom).toBe('1.25');
    // Nothing about Auto is stored.
    expect(localStorage.getItem('osrs-yama-settings') ?? '').not.toMatch(/overlayScale"/);
  }, 30000);

  it('shows the menus, panels and overlays at 100% with Auto sizing off, apart from the plugin', () => {
    setWindowSize(3840, 2160);
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ uiScale: 1.5 }));
    render(<App />);
    const nav = () => screen.getByTitle('Open Settings').closest('nav');
    const stored = () => JSON.parse(localStorage.getItem('osrs-yama-settings') ?? '{}');
    expect(arenaProps.current?.overlayScale).toBe(2);

    fireEvent.click(screen.getByTitle('Open Plugins'));
    fireEvent.click(screen.getByText('Stretched Mode'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Auto-size interface and overlays' }));
    expect(arenaProps.current?.overlayScale).toBe(1);
    expect(nav()?.style.zoom).toBe('1');
    // The game UI scale is its own setting, untouched.
    expect(arenaProps.current?.uiScale).toBe(1.5);
    expect(arenaProps.current?.stretchedModePluginEnabled).toBe(true);
    expect(stored()).toMatchObject({ autoOverlayScaleEnabled: false, stretchedModePluginEnabled: true });

    // Back on: Auto's size again, at once (no settle: nothing about the window changed).
    fireEvent.click(screen.getByRole('checkbox', { name: 'Auto-size interface and overlays' }));
    expect(arenaProps.current?.overlayScale).toBe(2);
    // The plugin off still forces 100%, whatever Auto sizing says.
    fireEvent.click(screen.getByRole('switch', { name: 'Stretched Mode' }));
    expect(arenaProps.current?.overlayScale).toBe(1);
    expect(stored()).toMatchObject({ autoOverlayScaleEnabled: true, stretchedModePluginEnabled: false });
  }, 30000);
});

describe('App Auto sizes from the space each surface lives in', () => {
  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
  });
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    restoreWindowSize();
    vi.restoreAllMocks();
  });

  const nav = () => screen.getByTitle('Open Settings').closest('nav');

  it('grows the menu buttons with a big window in Fixed while the overlays follow the small view', () => {
    // A 3840x2020 window fits the fixed client at about 4x: its 512x334 view becomes 2056x1341.
    setWindowSize(3840, 2020);
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ clientLayoutMode: 'fixed' }));
    render(<App />);
    expect(nav()?.style.zoom).toBe('2');
    expect(arenaProps.current?.chromeScale).toBe(2);
    expect(arenaProps.current?.overlayScale).toBe(1.25);
    expect(screen.getByTitle('Open Plugins').closest('nav')?.style.zoom).toBe('2');
  }, 30000);

  it('sizes the overlays from a set resolution rather than the window around it', () => {
    setWindowSize(2560, 1300);
    localStorage.setItem(
      'osrs-yama-settings',
      JSON.stringify({ gameResolution: { mode: 'fixed', width: 1280, height: 720, presetId: 'custom' } }),
    );
    render(<App />);
    expect(nav()?.style.zoom).toBe('1.25');
    expect(arenaProps.current?.chromeScale).toBe(1.25);
    expect(arenaProps.current?.overlayScale).toBe(1);
  }, 30000);

  it('records the game-view size for replays, never the window size', () => {
    setWindowSize(3840, 2020);
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ clientLayoutMode: 'fixed' }));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(720);
    const project = vi.spyOn(replayCapture, 'projectReplayPresentation');
    render(<App />);
    const recorded = project.mock.results.at(-1)?.value;
    expect(recorded.overlayScale).toBe(1.25);
    // The chrome is the viewer's own; nothing records a size for it.
    expect(JSON.stringify(recorded)).not.toMatch(/chrome/i);
  }, 30000);
});

describe('App Plugins button', () => {
  beforeEach(() => {
    cacheBootstrapTestState.isFullyLoaded = true;
  });
  afterEach(() => {
    vi.useRealTimers();
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    restoreWindowSize();
  });

  it('stays reachable while the Settings drawer is open', () => {
    render(<App />);
    fireEvent.click(screen.getByTitle('Open Settings'));
    // The Settings drawer is on the left; Plugins lives on the right.
    const plugins = screen.getByTitle('Open Plugins');
    expect(plugins.closest('nav')?.hasAttribute('inert')).toBe(false);
    expect(plugins).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(plugins);
    expect(document.querySelector('.plugins-overlay.open')).not.toBeNull();
    // Open, it stays pressable beside its own drawer, pressed, and handed the drawer's width.
    expect(plugins.closest('nav')?.hasAttribute('inert')).toBe(false);
    expect(plugins).toHaveAttribute('aria-pressed', 'true');
    expect(plugins.closest('nav')?.style.right).toBe('320px');
    fireEvent.click(plugins);
    expect(document.querySelector('.plugins-overlay.open')).toBeNull();
    expect(plugins).toHaveAttribute('aria-pressed', 'false');
  }, 30000);
});

describe('App Settings in the menu', () => {
  // Earlier tests open Training, which is remembered; "Start here" needs a player who has not.
  beforeEach(() => {
    deleteSetting(TUTORIAL_PROGRESS_KEY);
    cacheBootstrapTestState.isFullyLoaded = true;
  });
  afterEach(() => {
    deleteSetting(TUTORIAL_PROGRESS_KEY);
    cacheBootstrapTestState.isFullyLoaded = false;
  });

  it('toggles the drawer from the menu, and hands the top chrome its width so the launchers move past it', () => {
    render(<App />);
    const settings = () => document.querySelector<HTMLElement>('[data-menu-item="settings"]') as HTMLElement;
    expect(settings()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(settings());
    expect(document.querySelector('.controls-overlay.open')).not.toBeNull();
    expect(settings()).toHaveAttribute('aria-pressed', 'true');
    expect(settings()).toHaveAttribute('title', 'Hide Settings');
    // The row is not tucked: it sits past the 320px drawer, still pressable.
    expect(settings().closest('nav')?.style.left).toBe('320px');
    expect(settings().closest('nav')?.hasAttribute('inert')).toBe(false);
    fireEvent.click(settings());
    expect(document.querySelector('.controls-overlay.open')).toBeNull();
  }, 30000);

  it('marks Lessons "Start here" until the player has opened it', () => {
    render(<App />);
    const training = () =>
      Array.from(document.querySelectorAll('.controls-toggle-open')).find((b) => b.textContent?.startsWith('Lessons'));
    expect(training()?.querySelector('.launcher-menu__note')?.textContent).toBe('Start here');
    fireEvent.click(training() as HTMLElement);
    expect(training()?.querySelector('.launcher-menu__note')).toBeNull();
  }, 30000);
});

describe('App Zuk timer presentation capture', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    vi.restoreAllMocks();
    restoreWindowSize();
  });

  it('captures the concrete effective default, at its Auto size, instead of null', () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    setWindowSize(3840, 2160);
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ zukSetTimerPosition: null }));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(720);
    const project = vi.spyOn(replayCapture, 'projectReplayPresentation');
    render(<App />);
    expect(project).toHaveBeenCalled();
    const recorded = project.mock.results.at(-1)?.value;
    // Auto 2 in a 3840x2160 window, so twice the 1x default (scaleOverlayDefaultPosition).
    expect(recorded.panels.zukSetTimer).toEqual({ x: 718, y: 148, anchorX: 'left', anchorY: 'top' });
    const roundTripped = ReplayPresentationStateSchema.parse(JSON.parse(JSON.stringify(recorded)));
    expect(roundTripped.panels.zukSetTimer).toEqual(recorded.panels.zukSetTimer);
  }, 30000);
});

describe('App solved-layout replay capture', () => {
  afterEach(() => {
    layoutCaptureTestState.enabled = false;
    layoutCaptureTestState.width = 1000;
    layoutCaptureTestState.height = 800;
    layoutCaptureTestState.setExclusion = null;
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    restoreWindowSize();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('seeds capture while the solver is unmeasured, then replaces the fallback on publication', async () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    layoutCaptureTestState.enabled = true;
    layoutCaptureTestState.width = 0;
    layoutCaptureTestState.height = 0;
    setWindowSize(1000, 800);
    const saved = { x: 100, y: 150, anchorX: 'left', anchorY: 'top' } as const;
    localStorage.setItem(
      'osrs-yama-settings',
      JSON.stringify({
        gamePanelPosition: saved,
        uiScale: 1,
        autoOverlayScaleEnabled: false,
      }),
    );
    // The frame observer has a real size while Grid's layout is not measured
    // yet (as with a hidden container or the harness's zero client dimensions).
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(800);
    vi.spyOn(ReplayRecorder.prototype, 'hasRecording').mockReturnValue(true);
    const record = vi.spyOn(ReplayRecorder.prototype, 'recordPresentationState');
    const app = render(<App />);
    const latest = () => record.mock.calls.at(-1)?.[2];
    await waitFor(() => expect(latest()?.panels.gamePanel).toEqual(saved));
    expect(latest()?.frame).toEqual({ width: 1000, height: 800 });

    // An unavailable solve must not freeze the fallback at its first metadata.
    await act(async () => arenaProps.current?.onUiScaleChange?.(1.5));
    await waitFor(() => expect(latest()?.uiScale).toBe(1.5));
    expect(latest()?.panels.gamePanel).toEqual(saved);

    await act(async () => {
      layoutCaptureTestState.width = 1000;
      layoutCaptureTestState.height = 800;
      app.rerender(<App />);
    });
    // A zero-slack reference projects to the center once space is available.
    await waitFor(() => expect(latest()?.panels.gamePanel).toEqual({ ...saved, x: 350, y: 250 }));
    expect(JSON.parse(localStorage.getItem('osrs-yama-settings')!).gamePanelPosition).toEqual(saved);
  }, 30000);

  it.each([
    false,
    true,
  ])('records solved targets after resizing without persisting, then plays them back (compact=%s)', async (compactOrbsEnabled) => {
    layoutCaptureTestState.enabled = true;
    cacheBootstrapTestState.isFullyLoaded = true;
    setWindowSize(1000, 800);
    const point = (x: number, y: number): UIPosition => ({ x, y, anchorX: 'left', anchorY: 'top' });
    const saved = {
      gamePanelPosition: point(400, 300),
      minimapPosition: { x: 150, y: 70, anchorX: 'right', anchorY: 'top' },
      compactOrbsPosition: { x: 150, y: 70, anchorX: 'right', anchorY: 'top' },
      infoboxPosition: point(605, 300),
      zukSetTimerPosition: null,
    };
    localStorage.setItem(
      'osrs-yama-settings',
      JSON.stringify({
        ...saved,
        compactOrbsEnabled,
        infoboxPinTarget: 'free',
        uiScale: 1,
        autoOverlayScaleEnabled: false,
      }),
    );
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => layoutCaptureTestState.width);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => layoutCaptureTestState.height);
    const observers = new Set<ResizeObserverCallback>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private callback: ResizeObserverCallback) {}
        observe() {
          observers.add(this.callback);
        }
        unobserve() {}
        disconnect() {
          observers.delete(this.callback);
        }
      },
    );
    // This test exercises capture, not the run-start UI. Keep the real recorder
    // and deduplication but open its recording gate in the otherwise idle lobby.
    vi.spyOn(ReplayRecorder.prototype, 'hasRecording').mockReturnValue(true);
    const record = vi.spyOn(ReplayRecorder.prototype, 'recordPresentationState');
    const app = render(<App />);
    const latest = (): ReplayPresentationState => {
      const state = record.mock.calls.at(-1)?.[2];
      if (!state) throw new Error('Expected a captured presentation');
      return state;
    };
    const rectPosition = (container: HTMLElement, name: string) => {
      const element = container.querySelector<HTMLElement>(`[data-tutorial="${name}"]`)!;
      const [x, y] = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(element.style.transform)!.slice(1).map(Number);
      return point(x, y);
    };
    await waitFor(() => expect(latest().panels.gamePanel).toEqual(point(400, 300)));
    const atA = latest();
    expect(atA.frame).toEqual({ width: 1000, height: 800 });

    await act(async () => {
      layoutCaptureTestState.width = 1400;
      layoutCaptureTestState.height = 1000;
      setWindowSize(1400, 1000);
      fireEvent(window, new Event('resize'));
      for (const callback of [...observers]) callback([], {} as ResizeObserver);
    });
    await waitFor(() => expect(latest().frame).toEqual({ width: 1400, height: 1000 }));
    const atB = latest();
    expect(atB.panels.gamePanel).toEqual(point(600, 400));
    expect(atB.panels.infobox).toEqual(point(805, 400));
    expect(atB.panels.gamePanel).not.toEqual(atA.panels.gamePanel);
    const activeMap = compactOrbsEnabled ? 'compactOrbs' : 'minimap';
    const liveMap = rectPosition(app.container, 'minimap');
    expect(atB.panels[activeMap]).toMatchObject({ y: liveMap.y, anchorX: 'right', anchorY: 'top' });
    expect(atB.panels[activeMap].x).toBeCloseTo(1400 - 160 - liveMap.x, 9);
    expect(atB.panels.zukSetTimer).toEqual(rectPosition(app.container, 'zuk-set-timer-overlay'));
    expect(atB.panels.zukSetTimer).not.toBeNull();

    // A child-only solve does not change App settings, frame metadata or scale.
    // Its publication must still update capture through the registry subscription.
    const callsBefore = record.mock.calls.length;
    await act(async () => layoutCaptureTestState.setExclusion?.(true));
    await waitFor(() => expect(record.mock.calls.length).toBeGreaterThan(callsBefore));
    const moved = latest();
    expect(moved.panels.gamePanel).not.toEqual(atB.panels.gamePanel);
    expect(moved.panels.gamePanel).toEqual(rectPosition(app.container, 'game-panel'));
    expect(moved.panels.infobox).toEqual(rectPosition(app.container, 'infobox-panel'));
    expect(moved.panels.infobox!.x - moved.panels.gamePanel.x - 200).toBe(5);

    await act(async () => arenaProps.current?.onUiScaleChange?.(1.5));
    await waitFor(() => expect(latest().uiScale).toBe(1.5));
    const captured = ReplayPresentationStateSchema.parse(latest());
    expect(captured.panels.gamePanel).toEqual(rectPosition(app.container, 'game-panel'));
    expect(captured.panels.infobox).toEqual(rectPosition(app.container, 'infobox-panel'));
    expect(captured.panels.infobox!.x - captured.panels.gamePanel.x - 300).toBe(5);
    expect(JSON.parse(localStorage.getItem('osrs-yama-settings')!)).toMatchObject(saved);
    app.unmount();

    const boxes = [
      { name: 'game-panel', position: captured.panels.gamePanel, width: 200, height: 200 },
      { name: 'minimap', position: captured.panels[activeMap], width: 160, height: 100 },
      { name: 'infobox-panel', position: captured.panels.infobox!, width: 100, height: 100 },
      { name: 'zuk-set-timer-overlay', position: captured.panels.zukSetTimer!, width: 208, height: 134 },
    ];
    const writes = vi.fn();
    const playback = render(
      <ReplayPresentationProvider
        presentation={captured}
        reportPanelPresentation={() => {}}
        reportMinimapZoom={() => {}}
      >
        <PanelSnapRegistryProvider>
          {boxes.map((box) => (
            <DraggablePanel
              key={box.name}
              dataTutorial={box.name}
              defaultPosition={point(0, 0)}
              position={box.position}
              width={box.width}
              height={box.height}
              scale={box.name === 'zuk-set-timer-overlay' ? captured.overlayScale : captured.uiScale}
              viewportWidth={captured.frame.width}
              viewportHeight={captured.frame.height}
              onPositionChange={writes}
            >
              content
            </DraggablePanel>
          ))}
        </PanelSnapRegistryProvider>
      </ReplayPresentationProvider>,
    );
    for (const box of boxes) {
      const scale = box.name === 'zuk-set-timer-overlay' ? (captured.overlayScale ?? 1) : captured.uiScale;
      expect(rectPosition(playback.container, box.name)).toEqual(
        point(
          box.position.anchorX === 'left' ? box.position.x : captured.frame.width - box.width * scale - box.position.x,
          box.position.anchorY === 'top' ? box.position.y : captured.frame.height - box.height * scale - box.position.y,
        ),
      );
    }
    expect(writes).not.toHaveBeenCalled();
  }, 30000);
});

describe('App 3D view status', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    vi.restoreAllMocks();
  });

  it('holds on the status the viewport reports, and drops it on leaving WebGL', () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    render(<App />);
    expect(arenaProps.current?.renderStatus).toEqual({ kind: 'ok' });
    expect(arenaProps.current?.graphicsHeld).toBe(false);

    act(() => arenaProps.current?.onRenderStatusChange?.({ kind: 'lost' }));
    expect(arenaProps.current?.renderStatus).toEqual({ kind: 'lost' });
    expect(arenaProps.current?.graphicsHeld).toBe(true);
    // The lobby has no fight or replay for the notice to name.
    expect(arenaProps.current?.graphicsHeldActivity).toBeNull();

    fireEvent.click(screen.getByTitle('Open Settings'));
    fireEvent.click(screen.getByText('Graphics & Performance'));
    fireEvent.change(screen.getByDisplayValue('3D View (WebGL)'), { target: { value: 'canvas2d' } });
    expect(arenaProps.current?.graphicsHeld).toBe(false);
    expect(arenaProps.current?.renderStatus).toEqual({ kind: 'ok' });

    // Back on WebGL, the new view starts clear and reports for itself.
    fireEvent.change(screen.getByDisplayValue('2D View (Debug)'), { target: { value: 'webgl' } });
    expect(arenaProps.current?.graphicsHeld).toBe(false);
    act(() => arenaProps.current?.onRenderStatusChange?.({ kind: 'failed', reason: 'context-timeout' }));
    expect(arenaProps.current?.graphicsHeld).toBe(true);
    act(() => arenaProps.current?.onRenderStatusChange?.({ kind: 'ok' }));
    expect(arenaProps.current?.graphicsHeld).toBe(false);
  });
});

describe('App focus pause setting', () => {
  afterEach(() => {
    cacheBootstrapTestState.isFullyLoaded = false;
    localStorage.removeItem('osrs-yama-settings');
    vi.restoreAllMocks();
  });

  it('connects the Simulation preference to the live renderer pause state', () => {
    cacheBootstrapTestState.isFullyLoaded = true;
    localStorage.setItem('osrs-yama-settings', JSON.stringify({ pauseWhenUnfocused: true }));
    let focused = true;
    vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const suspendFrames = vi.spyOn(animationFrames, 'setSuspended');
    render(<App />);
    fireEvent.click(screen.getByTitle('Open Settings'));
    fireEvent.click(screen.getByText('Simulation'));
    const checkbox = screen.getByRole('checkbox', { name: 'Pause simulator when unfocused' });
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    expect(arenaProps.current?.replayPaused).toBe(false);

    focused = false;
    act(() => window.dispatchEvent(new Event('blur')));
    expect(arenaProps.current?.replayPaused).toBe(true);
    expect(suspendFrames).toHaveBeenLastCalledWith(true);

    fireEvent.click(checkbox);
    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    expect(arenaProps.current?.replayPaused).toBe(false);
    expect(suspendFrames).toHaveBeenLastCalledWith(false);

    visibility.mockReturnValue('hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(suspendFrames).toHaveBeenLastCalledWith(true);
    visibility.mockReturnValue('visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));

    fireEvent.click(checkbox);
    expect(arenaProps.current?.replayPaused).toBe(true);
    focused = true;
    act(() => window.dispatchEvent(new Event('focus')));
    expect(arenaProps.current?.replayPaused).toBe(false);
    expect(suspendFrames).toHaveBeenLastCalledWith(false);
  });
});
