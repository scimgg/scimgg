// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type ComponentProps, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocWithType } from '../cache/CacheManager';
import { getByLabel } from '../components/__tests__/byLabel';
import { makeReplayPractice } from '../components/__tests__/ReplayPractice.fixtures';
import {
  buildViewportContextMenu,
  filterInteractiveSceneryLocs,
  type Ray3D,
  rayFindInteractiveLoc,
  rayFindInteractiveLocWithCoord,
} from '../components/ContextMenu';
import * as menuBuilders from '../components/ContextMenu/contextMenuBuilders';
import * as chatLog from '../components/chatLog';
import { EncounterTitleCard } from '../components/EncounterTitleCard';
import type { BarTextTarget, BarValuePaintSpec } from '../components/GamePanel/statusBarsPaint';
import { Grid, getSceneBuilderLifecycleKey } from '../components/Grid';
import {
  presentationTimelineKey,
  replayNpcHighlightResolver,
  resolveDisplayLayers,
  resolveFightStartCountdownForDisplay,
  resolveInputPresentationForDisplay,
} from '../components/GridProviders';
import { getEncounterLocInteractions, getEncounterMapFootprint } from '../components/gridEncounterMapSquare';
import { PanelSnapRegistryProvider } from '../components/snap/PanelSnapRegistry';
import type { TooltipProbe } from '../components/Tooltip/tooltipTypes';
import { GamePanelTabProvider } from '../contexts/GamePanelTabContext';
import { ReplayPresentationProvider } from '../contexts/ReplayPresentationContext';
import { type SimulationGridContextValue, SimulationProvider } from '../contexts/SimulationContext';
import { WorkspaceDockContext } from '../contexts/WorkspaceDockContext';
import { setArenaConfig } from '../core/constants';
import type { GameEvent } from '../core/events/types';
import { GamePanelTabStore } from '../core/gamePanelTabStore';
import type { ReplayCursorTrack } from '../core/ReplayRecorder';
import type { ReplayPresentationState } from '../core/replayPresentation';
import type { SimulationEngine } from '../core/SimulationEngine';
import { LOBBY_BOSS_NPCS, LOBBY_NPC_ENCOUNTERS } from '../encounters/lobby/metadata';
import { encounterDefaultCamera } from '../encounters/presentationModules';
import { SOL_HEREDIT_RENDER_CONFIG } from '../encounters/solHeredit/renderConfig';
import { YAMA_START_POS } from '../encounters/yamaP3/constants';
import { ESC_PRIORITY, useEscapeLayer } from '../hooks/useEscapeLayer';
import { __resetKeyStateForTest, isKeyHeld } from '../input/keyState';
import { osmLeftColumnRight } from '../layout/osmFrame';
import { DEFAULT_MOBILE_TOOL_WINDOW } from '../layout/osmToolWindowState';
import { FIXED_FRAME, FIXED_SCENE, FIXED_VIEWPORT, type Rect } from '../layout/osrsClientLayout';
import type { RenderStatus } from '../render/core/renderer';
import { resolveEffectiveLocs } from '../render/environment/locRenderFilter';
import { OSRS_DEFAULT_FOV_SCALE } from '../render/projections/Projection3D';
import { resolveEncounterLocRenderOptions } from '../render/scene/encounterLocRenderOptions';
import { getEncounterRenderConfig } from '../render/scene/encounterRenderConfig';
import type { LocModelLoader } from '../rs/config/loctype/LocModelLoader';
import { LocModelType } from '../rs/config/loctype/LocModelType';
import type { LocType } from '../rs/config/loctype/LocType';
import type { NpcTypeLoader } from '../rs/config/npctype/NpcTypeLoader';
import { yamaSnapshot } from '../test/helpers/encounterSnapshot';
import { defaultOsmFrame } from '../test/helpers/osmFrame';
import { TUTORIAL_REPLAY_ENTERED_EVENT } from '../tutorial/events';
import { DEFAULT_ARCEUUS_TIMERS_OPTIONS } from '../types/arceuusTimers';
import { createEmptyCombatSupplies } from '../types/encounterLoadout';
import { DEFAULT_ENTITY_HIDER_OPTIONS, type EntityHiderOptions } from '../types/entityHider';
import { createEmptyStats as createEmptyEquipmentStats } from '../types/equipmentStats';
import { createEmptyInventory } from '../types/inventory';
import { NO_MENU_ENTRY_SWAPS, setMenuEntrySwap } from '../types/menuEntrySwaps';
import type { SceneNpcHighlight } from '../types/npcHighlight';
import { DEFAULT_PLAYER_CONFIG } from '../types/player';
import {
  createDefaultRunEnergy,
  createDefaultSpecialAttack,
  createDefaultStats,
  createDefaultTimers,
} from '../types/playerState';
import type { Coordinate, MechanicsConfig, NpcState, SimulationState } from '../types/simulation';
import type { TileMarker } from '../types/tileMarkers';
import { DEFAULT_VISUAL_TICKS_OPTIONS } from '../types/visualTicks';
import { DEFAULT_ZORYAS_TOME_STACKS_OPTIONS } from '../types/zoryasTomeStacks';

const WATCH_GATE_ATTR = 'data-tutorial-watch-input-gated';

const paintBarValueSpy = vi.hoisted(() => vi.fn<(target: BarTextTarget, spec: BarValuePaintSpec) => void>());

vi.mock('../components/GamePanel/statusBarsPaint', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/GamePanel/statusBarsPaint')>();
  paintBarValueSpy.mockImplementation(actual.paintBarValue);
  return { ...actual, paintBarValue: paintBarValueSpy };
});

// The side panel and the hint bar are half of what Grid draws and have suites of their own: the side
// panel is drawn only for the tests that look at it, the hint bar for none.
const sidePanel = vi.hoisted(() => ({ on: false }));
vi.mock('../components/GamePanel/GamePanel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/GamePanel/GamePanel')>();
  const GamePanel: typeof actual.GamePanel = (props) => (sidePanel.on ? <actual.GamePanel {...props} /> : null);
  return { ...actual, GamePanel };
});
vi.mock('../components/HintBar/HintBar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../components/HintBar/HintBar')>()),
  HintBar: () => null,
}));
const drawSidePanel = () => {
  sidePanel.on = true;
};
afterEach(() => {
  sidePanel.on = false;
});

// Exercise Grid's real menu and selection callbacks without a GPU or scene picking. The props are
// recorded so a test can fire what the renderer reports (onRenderStatusChange) as the real one does.
const viewportProps = vi.hoisted(() => ({
  current: null as ComponentProps<typeof import('../render/components/RenderViewport3D').RenderViewport3D> | null,
}));
vi.mock('../render/components/RenderViewport3D', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../render/components/RenderViewport3D')>();
  return {
    ...actual,
    RenderViewport3D: (props: ComponentProps<typeof actual.RenderViewport3D>) => {
      viewportProps.current = props;
      return (
        <button type="button" onMouseDown={() => props.onContextMenu?.([30, 30], 100, 100)}>
          Open viewport menu
        </button>
      );
    },
  };
});

// The launcher row is window chrome Grid only hears about (onRowChange, onPluginsChange): a stub
// that hands the test its props stands in for it. No other test here mounts it.
const topChromeProps = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('../components/launcher/TopChrome', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/launcher/TopChrome')>();
  return {
    ...actual,
    TopChrome: (props: Record<string, unknown>) => {
      topChromeProps.current = props;
      return null;
    },
  };
});

// The real boss bar, with the default slot Grid hands it recorded.
const bossBarProps = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('../components/BossHealthBarOverlay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/BossHealthBarOverlay')>();
  return {
    ...actual,
    BossHealthBarOverlay: (props: ComponentProps<typeof actual.BossHealthBarOverlay>) => {
      bossBarProps.current = props as unknown as Record<string, unknown>;
      return <actual.BossHealthBarOverlay {...props} />;
    },
  };
});

// Explore is tested on its own: a stub that hands the test the props Grid gives it, and reports a view
// as it lays out and none as it goes, as the real one does.
const EXPLORE_VIEW = vi.hoisted(() => ({ kinds: ['duke', 'leviathan', 'vardorvis'] }));
const exploreProps = vi.hoisted(() => ({
  current: null as ComponentProps<typeof import('../components/LobbyExplore').LobbyExplore> | null,
}));
vi.mock('../components/LobbyExplore', async () => {
  const { useLayoutEffect } = await import('react');
  return {
    LobbyExplore: (props: ComponentProps<typeof import('../components/LobbyExplore').LobbyExplore>) => {
      exploreProps.current = props;
      const { onViewChange } = props;
      useLayoutEffect(() => {
        onViewChange(EXPLORE_VIEW);
        return () => onViewChange(undefined);
      }, [onViewChange]);
      return (
        <div role="dialog" aria-label="Explore encounters">
          <button type="button">Webs</button>
          <input aria-label="Search encounters" />
        </div>
      );
    },
  };
});

/** Fixed player start for tests. Production uses randomLandingPosition() over [29,35]→[33,39]. */
const PLAYER_START_POS: [number, number] = [31, 37];

describe('Grid', () => {
  afterEach(() => vi.restoreAllMocks());
  const defaultMechanicsConfig = { infiniteHealth: false };

  const mockState: SimulationState = {
    currentTick: 10,
    groundItems: [],
    playerPosition: PLAYER_START_POS,
    playerPreviousPosition: PLAYER_START_POS,
    playerMovementPath: [],
    playerFacingAngle: 0,
    playerIsMoving: false,
    playerIsRunning: false,
    primaryNpcPosition: YAMA_START_POS,
    primaryNpcPreviousPosition: YAMA_START_POS,
    primaryNpcFacingAngle: 0,
    primaryNpcSize: 5,
    npcs: [],
    encounter: yamaSnapshot({ state: { firstRangeMageType: 'magic' } }),
    encounterOutcome: { phase: 'active' },
    markOfDarknessActive: false,
    markOfDarknessTicksRemaining: 0,
    playerHistory: new Map([[10, PLAYER_START_POS]]),
    primaryNpcHistory: new Map([[10, YAMA_START_POS]]),
    failedCondition: null,
    isAlive: true,
    playerHP: 99,
    maxHP: 99,
    poisonVarp: 0,
    poisonTickCounter: 30,
    activePrayer: null,
    damageHistory: [],
    eventLog: [],
    stats: createDefaultStats(),
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: createDefaultTimers(),
    inventory: createEmptyInventory(),
    isRunEnabled: true,
    isSpecialAttackActive: false,
    pendingSpecialAttackToggles: 0,
    pendingProtectionPrayer: [false, null],
    pendingBoostPrayers: [false, []],
    pendingIndependentPrayers: [false, []],
    quickPrayersActive: false,
    runEnergy: createDefaultRunEnergy(),
    equipmentStats: createEmptyEquipmentStats(),
    boostPrayers: [],
    independentPrayers: [],
    prayerState: { points: 99, maxPoints: 99, drainCounter: 0, activePrayers: [], prayerActivationTicks: {} },
    playerEquipment: {},
    playerCombatSupplies: createEmptyCombatSupplies(),
    attackTarget: null,
    lastAttackTarget: null,
    selectedAttackStyleIndex: 0,
    playerAttackCooldown: 0,
    playerNextAttackTick: -1,
    playerAttackSpeed: 4,
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    mechanicsConfig: { yamaMageRange: true, waves: true, fireballs: true, infiniteHealth: true },
    introActive: false,
  };

  const mockOnTileClick = vi.fn();
  const mockOnPrayerChange = vi.fn();
  const mockOnRunToggle = vi.fn();
  const mockOnSpecialAttackToggle = vi.fn();

  const gridProps = {
    onTileClick: mockOnTileClick,
    onPrayerChange: mockOnPrayerChange,
    onRunToggle: mockOnRunToggle,
    onSpecialAttackToggle: mockOnSpecialAttackToggle,
    showCoordinates: false as boolean,
    rendererType: 'canvas2d' as const,
    encounterKind: 'yama_p3',
  };

  it.each([
    'none',
    'webgl',
  ] as const)('shares the %s viewport geometry with click-through presentation above client chrome', (rendererType) => {
    render(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType={rendererType}
        sceneOverlay={<div data-testid="scene-overlay">Countdown</div>}
      />,
    );
    const overlay = screen.getByTestId('scene-overlay');
    const presentation = overlay.parentElement;
    const scene = document.querySelector<HTMLElement>('.scene-viewport');
    expect(presentation).toHaveClass('scene-presentation');
    expect(presentation?.style.position).toBe('absolute');
    for (const field of ['top', 'left', 'width', 'height', 'transform', 'transition'] as const)
      expect(presentation?.style[field]).toBe(scene?.style[field]);
    expect(presentation?.style.pointerEvents).toBe('none');
    expect(Number(presentation?.style.zIndex)).toBeGreaterThan(20);
    expect(scene?.style.zIndex).toBe('0');
    if (rendererType === 'webgl') expect(getByLabel('button', 'Open viewport menu').parentElement).toBe(scene);
  });

  // Entering Sol Heredit (a new encounter and scene load) must not remount the viewport:
  // a new canvas would take a second WebGL context, which iOS on iPad then loses.
  it('keeps the 3D viewport, canvas owner and renderer when entering Sol Heredit from the lobby', () => {
    const lobby = { ...gridProps, simulationState: mockState, rendererType: 'webgl' as const };
    const { rerender } = render(<Grid {...lobby} encounterKind="lobby" sceneLoadId={0} />);
    const viewport = getByLabel('button', 'Open viewport menu');
    const renderer = viewportProps.current?.renderer;
    const lobbyScene = viewportProps.current?.sceneBuilder;

    rerender(<Grid {...lobby} encounterKind="sol_heredit" sceneLoadId={1} />);

    expect(getByLabel('button', 'Open viewport menu')).toBe(viewport);
    expect(viewportProps.current?.renderer).toBe(renderer);
    // The scene itself does change, in place.
    expect(viewportProps.current?.sceneBuilder).not.toBe(lobbyScene);
  });

  it("dresses the scene's player in a displayed frame's gear, keeping the live config for everything else", () => {
    const live = { ...DEFAULT_PLAYER_CONFIG, equipment: { weapon: 4151 } };
    const props = { ...gridProps, simulationState: mockState, rendererType: 'webgl' as const, playerConfig: live };
    const { rerender } = render(<Grid {...props} />);
    expect(viewportProps.current?.playerConfig).toBe(live);

    // A training frame from before the swap: a bow, then the same gear in a later frame's own copy.
    rerender(<Grid {...props} sceneState={{ ...mockState, playerEquipment: { weapon: 20997 } }} />);
    const shown = viewportProps.current?.playerConfig;
    expect(shown).toEqual({ ...live, equipment: { weapon: 20997 } });
    rerender(<Grid {...props} sceneState={{ ...mockState, currentTick: 2, playerEquipment: { weapon: 20997 } }} />);
    // Unchanged gear loads no new body.
    expect(viewportProps.current?.playerConfig).toBe(shown);

    rerender(<Grid {...props} />);
    expect(viewportProps.current?.playerConfig).toBe(live);
  });

  it('hands a ghost actor to the world view, and none by default', () => {
    const ghostActor = { identity: 'example', frames: [], tickOffset: 0, visible: true, opacity: 0.5 };
    const props = { ...gridProps, simulationState: mockState, rendererType: 'webgl' as const };
    const { rerender } = render(<Grid {...props} />);
    expect(viewportProps.current?.ghostActor).toBeNull();
    rerender(<Grid {...props} ghostActor={ghostActor} />);
    expect(viewportProps.current?.ghostActor).toBe(ghostActor);
  });

  it('hands Animation Smoothing to the world view, off by default', () => {
    const props = { ...gridProps, simulationState: mockState, rendererType: 'webgl' as const };
    const { rerender } = render(<Grid {...props} />);
    expect(viewportProps.current?.animationSmoothing).toBe(false);
    rerender(<Grid {...props} animationSmoothing />);
    expect(viewportProps.current?.animationSmoothing).toBe(true);
  });

  it('frames the lobby from the measured scene on entry without resetting the camera when the scene narrows', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720);
    const props = { ...gridProps, rendererType: 'webgl' as const, simulationState: { ...mockState, currentTick: 0 } };
    const { rerender } = render(<Grid {...props} encounterKind="lobby" />);
    const projection = viewportProps.current?.projection3D;
    if (!projection) throw new Error('Expected the 3D viewport props');
    expect(viewportProps.current?.logicalHeight).toBeUndefined();
    const zoom = (width: number) => encounterDefaultCamera('lobby', {}, undefined, { width, height: 720 }).zoom;
    expect(projection.getCameraState().fovScale).toBe(zoom(1280));
    projection.updateCamera({ yaw: 77, fovScale: 300 });
    const narrow = { ...props, viewportInsets: { left: 320, top: 0, right: 0, bottom: 0 } };
    rerender(<Grid {...narrow} encounterKind="lobby" />);
    expect(projection.getCameraState()).toMatchObject({ yaw: 77, fovScale: 300 });
    rerender(<Grid {...narrow} encounterKind="inferno" />);
    rerender(<Grid {...narrow} encounterKind="lobby" />);
    expect(projection.getCameraState().fovScale).toBe(zoom(960));
  });

  it.each([
    { chatboxVisible: true, scene: FIXED_VIEWPORT },
    { chatboxVisible: false, scene: FIXED_SCENE },
  ])('frames the lobby for the magnified Fixed scene it enters on, and holds that view (chat open $chatboxVisible)', ({
    chatboxVisible,
    scene,
  }) => {
    const sized = (scale: number) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(FIXED_FRAME.width * scale);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(FIXED_FRAME.height * scale);
    };
    const resizes: Array<() => void> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resizes.push(() => callback([], this));
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    try {
      sized(3);
      const props = {
        ...gridProps,
        rendererType: 'webgl' as const,
        simulationState: { ...mockState, currentTick: 0 },
        clientLayoutMode: 'fixed' as const,
        encounterKind: 'lobby',
        chatboxVisible,
      };
      const { rerender } = render(<Grid {...props} />);
      const projection = viewportProps.current?.projection3D ?? expect.fail('Expected the 3D viewport props');
      const magnified = { width: scene.width * 3, height: scene.height * 3 };
      const opening = encounterDefaultCamera('lobby', {}, undefined, { ...magnified, logicalHeight: scene.height });
      // Framed for a scene truly this tall, the outer statues are cut off. (With the chat closed the
      // taller scene is at the widest zoom either way.)
      if (chatboxVisible) {
        expect(opening.zoom).not.toBe(encounterDefaultCamera('lobby', {}, undefined, magnified).zoom);
      }
      const view = () => {
        const { yaw, pitch, fovScale } = projection.getCameraState();
        return { yaw, pitch, zoom: fovScale };
      };
      expect(view()).toEqual(opening);
      expect(viewportProps.current?.logicalHeight).toBe(scene.height);

      // Resized, its chat toggled or under Explore, an unstarted lobby still keeps the view it opened on.
      sized(2);
      act(() => {
        for (const resized of resizes) resized();
      });
      expect(viewportProps.current?.width).toBe(scene.width * 2);
      expect(view()).toEqual(opening);
      rerender(<Grid {...props} chatboxVisible={!chatboxVisible} />);
      expect(view()).toEqual(opening);
      const lobbyExplore = {} as ComponentProps<typeof Grid>['lobbyExplore'];
      rerender(<Grid {...props} lobbyExplore={lobbyExplore} />);
      expect(viewportProps.current?.width).toBe(FIXED_FRAME.width * 2);
      expect(view()).toEqual(opening);
      rerender(<Grid {...props} />);
      expect(view()).toEqual(opening);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the player’s camera over restarts, and opens a restart onto a different opening view on that view', () => {
    const inferno = { ...gridProps, rendererType: 'webgl' as const, encounterKind: 'inferno' };
    const at = (currentTick: number, infernoStartWave: string): SimulationState => ({
      ...mockState,
      currentTick,
      mechanicsConfig: { ...mockState.mechanicsConfig, infernoStartWave },
    });
    const { rerender } = render(<Grid {...inferno} simulationState={at(10, '30')} />);
    const projection = viewportProps.current?.projection3D;
    if (!projection) throw new Error('Expected the 3D viewport props');
    const view = () => {
      const { yaw, pitch, fovScale } = projection.getCameraState();
      return { yaw, pitch, fovScale };
    };
    projection.updateCamera({ yaw: 77, pitch: -40, fovScale: 300 });
    const own = view();

    // Retry, Random spawns or Go to wave on the ordinary waves: a fresh run, the same view.
    rerender(<Grid {...inferno} simulationState={at(0, '30')} />);
    expect(view()).toEqual(own);
    rerender(<Grid {...inferno} simulationState={at(0, '45')} />);
    expect(view()).toEqual(own);
    rerender(<Grid {...inferno} simulationState={at(0, '66')} />);
    expect(view()).toEqual(own);

    // Into wave 67 and then 68: each Jad wave's own opening view.
    for (const wave of ['67', '68']) {
      rerender(<Grid {...inferno} simulationState={at(5, wave)} />);
      rerender(<Grid {...inferno} simulationState={at(0, wave)} />);
      const jad = encounterDefaultCamera('inferno', { infernoStartWave: wave });
      expect(view(), wave).toEqual({ yaw: jad.yaw, pitch: jad.pitch, fovScale: jad.zoom });
    }
    expect(view()).toMatchObject({ yaw: 180, fovScale: 220 });

    // Into wave 69: its own opening view.
    rerender(<Grid {...inferno} simulationState={at(0, '69')} />);
    const zuk = encounterDefaultCamera('inferno', { infernoStartWave: '69' });
    expect(view()).toEqual({ yaw: zuk.yaw, pitch: zuk.pitch, fovScale: zuk.zoom });

    // Retrying wave 69 keeps what the player has made of it since.
    projection.updateCamera({ yaw: 33 });
    const turned = view();
    rerender(<Grid {...inferno} simulationState={at(5, '69')} />);
    rerender(<Grid {...inferno} simulationState={at(0, '69')} />);
    expect(view()).toEqual(turned);

    // A setting changed mid-fight never moves the camera; the attempt it applies to does.
    rerender(<Grid {...inferno} simulationState={at(5, '30')} />);
    expect(view()).toEqual(turned);
    rerender(<Grid {...inferno} simulationState={at(0, '30')} />);
    const waves = encounterDefaultCamera('inferno', { infernoStartWave: '30' });
    expect(view()).toEqual({ yaw: waves.yaw, pitch: waves.pitch, fovScale: waves.zoom ?? OSRS_DEFAULT_FOV_SCALE });
  });

  it('opens a lesson on its own view though its tick is not the first, and keeps the player’s on the same view', () => {
    const inferno = { ...gridProps, rendererType: 'webgl' as const, encounterKind: 'inferno' };
    const at = (currentTick: number, infernoStartWave: string): SimulationState => ({
      ...mockState,
      currentTick,
      mechanicsConfig: { ...mockState.mechanicsConfig, infernoStartWave },
    });
    /** The world a lesson set up, published with its state. */
    const opened = (wave: string) => {
      const simulationState = at(18, wave);
      const { encounter, mechanicsConfig } = simulationState;
      return { simulationState, lessonOpening: { encounter, mechanicsConfig } };
    };
    const { rerender } = render(<Grid {...inferno} simulationState={at(10, '30')} />);
    const projection = viewportProps.current?.projection3D;
    if (!projection) throw new Error('Expected the 3D viewport props');
    const view = () => {
      const { yaw, pitch, fovScale } = projection.getCameraState();
      return { yaw, pitch, fovScale };
    };
    const openingView = (infernoStartWave: string) => {
      const { yaw, pitch, zoom } = encounterDefaultCamera('inferno', { infernoStartWave });
      return { yaw, pitch, fovScale: zoom ?? OSRS_DEFAULT_FOV_SCALE };
    };
    projection.updateCamera({ yaw: 77, pitch: -40, fovScale: 300 });
    const own = view();

    // The same view: the player's camera carries over, into the lesson and through its retries.
    rerender(<Grid {...inferno} {...opened('30')} />);
    rerender(<Grid {...inferno} {...opened('30')} />);
    expect(view()).toEqual(own);
    // Another view, on the same late tick.
    const zuk = opened('69');
    rerender(<Grid {...inferno} {...zuk} />);
    expect(view()).toEqual(openingView('69'));
    projection.updateCamera({ yaw: 33 });
    const turned = view();
    // The same opening again is no new one, whatever tick is shown beside it.
    rerender(<Grid {...inferno} {...zuk} simulationState={at(25, '69')} />);
    rerender(<Grid {...inferno} {...zuk} simulationState={at(19, '69')} />);
    expect(view()).toEqual(turned);
    // The fight shown moved to another view since, and back: the next opening is aimed at afresh.
    rerender(<Grid {...inferno} {...zuk} simulationState={at(30, '30')} />);
    expect(view()).toEqual(turned);
    rerender(<Grid {...inferno} {...opened('69')} />);
    expect(view()).toEqual(openingView('69'));
  });

  it('opens a Retry Wave made during the wave 68 to 69 cutscene on wave 69’s view, not the cutscene’s leftovers', () => {
    const inferno = { ...gridProps, rendererType: 'webgl' as const, encounterKind: 'inferno' };
    const at = (currentTick: number, infernoStartWave: string): SimulationState => ({
      ...mockState,
      currentTick,
      mechanicsConfig: { ...mockState.mechanicsConfig, infernoStartWave },
    });
    // A run started on wave 68, cleared into wave 69's intro, whose scripted camera holds the view.
    const { rerender } = render(<Grid {...inferno} simulationState={at(40, '68')} />);
    const projection = viewportProps.current?.projection3D;
    if (!projection) throw new Error('Expected the 3D viewport props');
    const view = () => {
      const { yaw, pitch, fovScale } = projection.getCameraState();
      return { yaw, pitch, fovScale };
    };
    projection.updateCamera({ yaw: 77, pitch: -40, fovScale: 300 });
    projection.setScriptedCamera({ eye: { x: 35.5, y: 35.5, z: 8 }, lookAt: { x: 28.5, y: 56.5, z: 1 } });
    // Player input stays frozen under a live cutscene.
    projection.updateCamera({ yaw: 10 });
    expect(view().yaw).toBe(77);

    // Retry Wave: a fresh run on wave 69, its opening view applied at once.
    rerender(<Grid {...inferno} simulationState={at(0, '69')} />);
    const zuk = encounterDefaultCamera('inferno', { infernoStartWave: '69' });
    expect(projection.getScriptedCamera()).toBeNull();
    expect(view()).toEqual({ yaw: zuk.yaw, pitch: zuk.pitch, fovScale: zuk.zoom });
    // Later tick-0 renders keep it (the viewport re-applies a cutscene only for the run that has one).
    rerender(<Grid {...inferno} simulationState={{ ...at(0, '69'), playerPosition: [31, 44] }} />);
    expect(view()).toEqual({ yaw: zuk.yaw, pitch: zuk.pitch, fovScale: zuk.zoom });
  });

  it('keeps the replay’s camera on taking over tick 1 of an Inferno replay whose start wave has another opening view', () => {
    const inferno = { ...gridProps, rendererType: 'webgl' as const, encounterKind: 'inferno' };
    const at = (currentTick: number, infernoStartWave: string): SimulationState => ({
      ...mockState,
      currentTick,
      mechanicsConfig: { ...mockState.mechanicsConfig, infernoStartWave },
    });
    // The restored boundary is the live engine's (GridProviders hands it down only then).
    const restored = {
      engine: {} as SimulationEngine,
      tick: 0,
      timeMs: 0,
      history: { frames: [], throughFrameIndex: 0 },
    };
    const grid = (state: SimulationState, options: { replaying?: boolean; restoredBoundary?: boolean } = {}) => (
      <SimulationProvider
        // Grid reads only the restored boundary from the context here; its props carry the rest.
        value={(options.restoredBoundary ? { restoredPresentation: restored } : {}) as SimulationGridContextValue}
      >
        <Grid {...inferno} simulationState={state} {...(options.replaying ? { replayControls } : {})} />
      </SimulationProvider>
    );
    // A live wave-30 run, then a replay of a wave-1 run, whose recorded camera the viewport applies.
    const { rerender } = render(grid(at(10, '30')));
    const projection = viewportProps.current?.projection3D;
    if (!projection) throw new Error('Expected the 3D viewport props');
    const view = () => {
      const { yaw, pitch, fovScale } = projection.getCameraState();
      return { yaw, pitch, fovScale };
    };
    rerender(grid(at(0, '1'), { replaying: true }));
    rerender(grid(at(5, '1'), { replaying: true }));
    projection.updateCamera({ yaw: 120, pitch: -30, fovScale: 250 });
    const recorded = view();

    // Take Over at tick 1 restores tick 0 of the replay's wave-1 run: not a fresh opening.
    rerender(grid(at(0, '1'), { restoredBoundary: true }));
    expect(view()).toEqual(recorded);
    rerender(grid({ ...at(0, '1'), playerPosition: [30, 33] }, { restoredBoundary: true }));
    expect(view()).toEqual(recorded);

    // A Retry from there is a fresh run on the same view: the player's camera carries over it.
    rerender(grid(at(0, '1')));
    expect(view()).toEqual(recorded);
  });

  it('opens a restart into Inferno wave 1 facing south, zoomed out, and keeps the player’s view on its retries', () => {
    const inferno = { ...gridProps, rendererType: 'webgl' as const, encounterKind: 'inferno' };
    const at = (currentTick: number, infernoStartWave: string): SimulationState => ({
      ...mockState,
      currentTick,
      mechanicsConfig: { ...mockState.mechanicsConfig, infernoStartWave },
    });
    const { rerender } = render(<Grid {...inferno} simulationState={at(10, '30')} />);
    const projection = viewportProps.current?.projection3D;
    if (!projection) throw new Error('Expected the 3D viewport props');
    const view = () => {
      const { yaw, pitch, fovScale } = projection.getCameraState();
      return { yaw, pitch, fovScale };
    };
    projection.updateCamera({ yaw: 77, pitch: -40, fovScale: 300 });

    rerender(<Grid {...inferno} simulationState={at(0, '1')} />);
    const waveOne = encounterDefaultCamera('inferno', { infernoStartWave: '1' });
    expect(waveOne.yaw).toBe(180);
    expect(view()).toEqual({ yaw: 180, pitch: waveOne.pitch, fovScale: waveOne.zoom });

    projection.updateCamera({ yaw: 33 });
    const turned = view();
    rerender(<Grid {...inferno} simulationState={at(5, '1')} />);
    rerender(<Grid {...inferno} simulationState={at(0, '1')} />);
    expect(view()).toEqual(turned);
  });

  /** App's side of the status: it holds what the viewport reports and hands it back down. */
  function StatusOwningGrid(props: Partial<ComponentProps<typeof Grid>>) {
    const [renderStatus, setRenderStatus] = useState<RenderStatus>({ kind: 'ok' });
    return (
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="webgl"
        {...props}
        renderStatus={renderStatus}
        onRenderStatusChange={setRenderStatus}
      />
    );
  }

  it('explains a dead 3D view over the visible scene, not the shifted canvas', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    render(<StatusOwningGrid viewportOffsetX={120} viewportInsets={{ left: 200, right: 0, top: 0, bottom: 0 }} />);
    const scene = document.querySelector<HTMLElement>('.scene-viewport');
    expect(document.querySelector('.viewport-status')).toBeNull();

    act(() => viewportProps.current?.onRenderStatusChange?.({ kind: 'failed', reason: 'context-timeout' }));
    const layer = document.querySelector<HTMLElement>('.viewport-status');
    expect(layer?.textContent).toContain('The 3D view stopped');
    expect(getByLabel('button', 'Reload page', layer as HTMLElement)).toBeDefined();

    // The part of the scene an open drawer leaves visible, in pixels. The canvas slides sideways
    // to keep the player centered behind that drawer; the notice belongs in the visible UI area,
    // so it neither follows the shift nor inherits the transform (and `will-change`) that moves it.
    expect([layer?.style.left, layer?.style.width, layer?.style.top, layer?.style.height]).toEqual([
      '200px',
      '1000px',
      '0px',
      '800px',
    ]);
    expect(scene?.style.transform).toBe('translateX(120px)');
    expect(layer?.style.transform).toBe('');
    expect(layer?.style.willChange).toBe('');
    // A sibling of the scene, so it survives whatever the renderer does to its canvas.
    expect(layer?.parentElement).toBe(scene?.parentElement);

    act(() => viewportProps.current?.onRenderStatusChange?.({ kind: 'ok' }));
    expect(document.querySelector('.viewport-status')).toBeNull();
  });

  // Measured from that same rectangle, never guessed from the device or a media query.
  it.each([
    { width: 420, height: 900, portrait: true },
    { width: 900, height: 420, portrait: false },
  ])('takes the banner form at $width x $height: $portrait', ({ width, height, portrait }) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
    render(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="webgl"
        renderStatus={{ kind: 'failed', reason: 'render-loop' }}
      />,
    );
    expect(document.querySelector('.viewport-status')?.classList.contains('viewport-status--portrait')).toBe(portrait);
  });

  it('hands the viewport’s status to its owner and shows the one it is given', () => {
    const onRenderStatusChange = vi.fn();
    const { rerender } = render(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="webgl"
        renderStatus={{ kind: 'ok' }}
        onRenderStatusChange={onRenderStatusChange}
      />,
    );
    act(() => viewportProps.current?.onRenderStatusChange?.({ kind: 'lost' }));
    expect(onRenderStatusChange).toHaveBeenCalledWith({ kind: 'lost' });
    // Grid keeps no copy of its own: nothing shows until the owner passes the status back.
    expect(document.querySelector('.viewport-status')).toBeNull();

    rerender(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="webgl"
        renderStatus={{ kind: 'failed', reason: 'context-restore' }}
        graphicsHeld
        graphicsHeldActivity="fight"
        onRenderStatusChange={onRenderStatusChange}
      />,
    );
    expect(document.querySelector('.viewport-status')?.textContent).toContain('The fight is paused.');
  });

  it('hides the scene presentation while graphics are held, keeping it mounted', () => {
    const presentation = () => screen.getByTestId('scene-overlay').parentElement;
    const { rerender } = render(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="webgl"
        sceneOverlay={<div data-testid="scene-overlay">Countdown</div>}
      />,
    );
    const mounted = screen.getByTestId('scene-overlay');
    expect(presentation()?.style.visibility).toBe('');

    rerender(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="webgl"
        renderStatus={{ kind: 'lost' }}
        graphicsHeld
        sceneOverlay={<div data-testid="scene-overlay">Countdown</div>}
      />,
    );
    expect(screen.getByTestId('scene-overlay')).toBe(mounted);
    expect(presentation()?.style.visibility).toBe('hidden');
  });

  it.each(['canvas2d', 'none'] as const)('mounts no status layer for the %s viewport', (rendererType) => {
    render(<Grid {...gridProps} simulationState={mockState} rendererType={rendererType} />);
    expect(document.querySelector('.viewport-status')).toBeNull();
  });

  // A browser page translation rewriting text nodes React owns tears the live HUD down mid-render.
  it('opts the live scene out of browser page translation', () => {
    render(<Grid {...gridProps} simulationState={mockState} rendererType="none" />);
    expect(document.querySelector('.scene-viewport')?.getAttribute('translate')).toBe('no');
  });

  it.each([
    { chatboxVisible: true, scale: 1 },
    { chatboxVisible: false, scale: 1 },
    { chatboxVisible: true, scale: 2 },
    { chatboxVisible: false, scale: 2 },
  ])('shares the Fixed scene rectangle (chat=$chatboxVisible, scale=$scale)', ({ chatboxVisible, scale }) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(765 * scale);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(503 * scale);
    render(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="none"
        clientLayoutMode="fixed"
        chatboxVisible={chatboxVisible}
        viewportOffsetX={120}
        sceneOverlay={
          <EncounterTitleCard
            countdownActive={true}
            encounterName="Sol Heredit"
            countdown={{
              key: 1,
              startsAtMs: performance.now() - 100,
              endsAtMs: performance.now() + 1700,
              releasedAtMs: null,
              tickCount: 3,
              tickMs: 600,
              onFinished: () => {},
            }}
          />
        }
      />,
    );
    const arrival = document.querySelector('.encounter-arrival');
    const scene = arrival?.parentElement;
    expect(arrival?.querySelector('.encounter-title-card-text-fill')?.textContent).toBe('Sol Heredit');
    expect(arrival?.querySelector('.fight-start-countdown')).not.toBeNull();
    const rect = chatboxVisible ? FIXED_VIEWPORT : FIXED_SCENE;
    expect(scene?.style.left).toBe(`${rect.x * scale}px`);
    expect(scene?.style.top).toBe(`${rect.y * scale}px`);
    expect(scene?.style.width).toBe(`${rect.width * scale}px`);
    expect(scene?.style.height).toBe(`${rect.height * scale}px`);
    expect(scene?.style.transform).toBe('');
    const viewport = document.querySelector<HTMLElement>('.scene-viewport');
    for (const field of ['top', 'left', 'width', 'height'] as const)
      expect(scene?.style[field]).toBe(viewport?.style[field]);
    if (chatboxVisible && scale === 1) {
      expect([rect.x + rect.width / 2, rect.y + rect.height / 2]).toEqual([260, 171]);
    }
  });

  it.each([
    'classic',
    'modern',
    'mobile',
  ] as const)('shares the full %s scene and its existing translation', (clientLayoutMode) => {
    render(
      <Grid
        {...gridProps}
        simulationState={mockState}
        rendererType="none"
        clientLayoutMode={clientLayoutMode}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
        viewportOffsetX={120}
        sceneOverlay={<div data-testid="scene-overlay" />}
      />,
    );
    const scene = screen.getByTestId('scene-overlay').parentElement;
    expect(scene?.style.width).toBe('100%');
    expect(scene?.style.height).toBe('100%');
    expect(scene?.style.transform).toBe('translateX(120px)');
    const viewport = document.querySelector<HTMLElement>('.scene-viewport');
    for (const field of ['top', 'left', 'width', 'height', 'transform'] as const)
      expect(scene?.style[field]).toBe(viewport?.style[field]);
  });

  const replayControls = {
    isReplaying: true,
    replayFrameIndex: 0,
    totalFrames: 2,
    hasRecording: true,
    onEnterReplay: vi.fn(),
    onExitReplay: vi.fn(),
    onStepBack: vi.fn(),
    onStepForward: vi.fn(),
    onJumpToStart: vi.fn(),
    onJumpToEnd: vi.fn(),
    onSeek: vi.fn(),
    onPreviewSeek: vi.fn(),
    onPlayPause: vi.fn(),
    isPlaying: false,
    onTakeOver: vi.fn(),
    replayCursorVisible: true,
    onReplayCursorVisibleChange: vi.fn(),
  } satisfies NonNullable<ComponentProps<typeof Grid>['replayControls']>;

  it('starts desktop transport Practice through the explicit practice prop, not the replay controls', () => {
    const practice = makeReplayPractice();
    render(
      <Grid {...gridProps} simulationState={mockState} replayControls={replayControls} replayPractice={practice} />,
    );
    expect(replayControls).not.toHaveProperty('replayPractice');
    fireEvent.click(getByLabel('button', 'Practice'));
    expect(practice.onStartPractice).toHaveBeenCalledOnce();
  });

  it.each(['fixed', 'modern'] as const)('keeps the %s chat subscription outside tick-only Grid renders', (mode) => {
    const messages = vi.spyOn(chatLog, 'useChatLog').mockReturnValue([]);
    const onChatboxVisibleChange = vi.fn();
    const props = { ...gridProps, clientLayoutMode: mode, onChatboxVisibleChange };
    const view = render(<Grid {...props} simulationState={mockState} />);
    messages.mockClear();
    view.rerender(<Grid {...props} simulationState={{ ...mockState, currentTick: mockState.currentTick + 1 }} />);
    expect(messages).not.toHaveBeenCalled();
    fireEvent.click(getByLabel('button', 'All', view.container));
    expect(onChatboxVisibleChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('tells the tutorial a replay was entered once playback runs, with its transport on screen', () => {
    // Asking for playback is not enough: the Mobile Replay tab asks from an effect, and the step
    // after this one spotlights the transport, which only exists once the replay plays.
    const transportAtEvent: Array<Element | null> = [];
    const entered = () =>
      transportAtEvent.push(document.querySelector('[data-tutorial="replay-controls"] .replay-bar'));
    window.addEventListener(TUTORIAL_REPLAY_ENTERED_EVENT, entered);
    try {
      const grid = (isReplaying: boolean) => (
        <Grid
          {...gridProps}
          simulationState={mockState}
          replayControls={{ ...replayControls, isReplaying }}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />
      );
      const view = render(grid(false));
      expect(transportAtEvent).toEqual([]);
      view.rerender(grid(true));
      expect(transportAtEvent).toHaveLength(1);
      expect(transportAtEvent[0]).not.toBeNull();
      // A tick of playback is not a second entry.
      view.rerender(grid(true));
      expect(transportAtEvent).toHaveLength(1);
    } finally {
      window.removeEventListener(TUTORIAL_REPLAY_ENTERED_EVENT, entered);
    }
  });

  it.each([
    undefined,
    1.5,
  ])('uses the recorded overlay size (%s) and the live window size for the transport', (recordedScale) => {
    const presentation: ReplayPresentationState = {
      clientLayoutMode: 'modern',
      frame: { width: 1280, height: 720 },
      insets: { left: 0, right: 0 },
      uiScale: 1,
      ...(recordedScale === undefined ? {} : { overlayScale: recordedScale }),
      panels: {
        gamePanel: { x: 0, y: 0, anchorX: 'right', anchorY: 'bottom' },
        minimap: { x: 0, y: 0, anchorX: 'right', anchorY: 'top' },
        compactOrbs: { x: 0, y: 0, anchorX: 'right', anchorY: 'top' },
        infobox: null,
        zukSetTimer: null,
      },
      variants: {
        activeGamePanelTab: 'inventory',
        compactOrbsEnabled: false,
        compactOrbsLayout: 'vertical',
        compactOrbsOrder: ['hitpoints', 'prayer', 'run', 'special'],
        infoboxPinTarget: 'hud',
        showCoordinates: false,
      },
    };
    const view = (recorded: ReplayPresentationState | null) => (
      <ReplayPresentationProvider
        presentation={recorded}
        reportPanelPresentation={() => {}}
        reportMinimapZoom={() => {}}
      >
        <Grid
          {...gridProps}
          simulationState={mockState}
          overlayScale={1.5}
          chromeScale={2}
          replayControls={replayControls}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
          xpDropsEnabled
        />
      </ReplayPresentationProvider>
    );
    const { container, rerender } = render(view(presentation));
    // Master recordings carry no size and play at 1x.
    const xpPanel = container.querySelector<HTMLElement>('[data-tutorial="xp-drops-panel"]');
    expect(xpPanel?.style.width).toBe(`${170 * (recordedScale ?? 1)}px`);
    expect(document.querySelector<HTMLElement>('.replay-transport-dock > div')?.style.zoom).toBe('2');
    rerender(view(null));
    expect(xpPanel?.style.width).toBe('255px');
  });

  it('places every panel against a resized frame before that frame is painted', () => {
    drawSidePanel();
    // The frame's ResizeObserver runs after layout and before paint. Its update must be
    // committed there and then: deferred, each step of a window drag painted the panels
    // placed for the previous size, trailing the edge and catching up a frame late.
    const observers: Array<{ callback: ResizeObserverCallback; targets: Element[] }> = [];
    // Start from a real laid-out frame. A zero-sized reference deliberately uses
    // the center under the normalized-placement policy, not an anchor fallback.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    const Original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      private readonly entry: { callback: ResizeObserverCallback; targets: Element[] };
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: [] };
        observers.push(this.entry);
      }
      observe(target: Element) {
        this.entry.targets.push(target);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const { container } = render(
        <Grid
          simulationState={mockState}
          {...gridProps}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />,
      );
      const tabBar = () => container.querySelector<HTMLElement>('[role="presentation"][data-tutorial="tab-bar"]');
      const before = tabBar()?.style.transform;
      // The frame's own size observer, and the chrome measure's (useLayoutMeasure), which watches it too.
      const frames = observers.filter(({ targets }) => targets.some((target) => target.contains(tabBar())));
      if (frames.length === 0) throw new Error('frame observer not found');
      const [target] = frames[0].targets;
      Object.defineProperty(target, 'clientWidth', { value: 1500, configurable: true });
      Object.defineProperty(target, 'clientHeight', { value: 800, configurable: true });

      // No act(), no await: the move must be on the DOM when the callback returns.
      for (const frame of frames) frame.callback([], {} as ResizeObserver);
      expect(tabBar()?.style.transform).not.toBe(before);
      expect(tabBar()?.style.transform).toBe(`translate3d(${1500 - 237}px, ${800 - 36}px, 0)`);
    } finally {
      globalThis.ResizeObserver = Original;
    }
  });

  it('measures the frame and its minimap on a real change, never on a tick', async () => {
    const reads: Element[] = [];
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      reads.push(this);
      return new DOMRect(0, 0, 0, 0);
    });
    const grid = (tick: number, minimapX: number) => (
      <PanelSnapRegistryProvider>
        <Grid
          simulationState={{ ...mockState, currentTick: tick }}
          {...gridProps}
          // The minimap is drawn with the 3D renderers.
          rendererType="webgl"
          clientLayoutMode="modern"
          minimapPosition={{ x: minimapX, y: 0, anchorX: 'right', anchorY: 'top' }}
          topChrome={{
            settings: { open: false, inset: 0 },
            menu: { items: null, pinned: false },
            plugins: null,
            showFps: false,
          }}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />
      </PanelSnapRegistryProvider>
    );
    const view = render(grid(10, 0));
    await act(async () => {});
    const frame = (topChromeProps.current?.frameRef as { current: HTMLElement | null }).current;
    const minimap = view.container.querySelector('[data-tutorial="minimap"]');
    if (!frame || !minimap) throw new Error('frame or minimap not mounted');
    const measured = () => reads.filter((element) => element === frame || element === minimap).length;
    reads.length = 0;

    for (let tick = 11; tick <= 13; tick++) {
      await act(async () => {
        view.rerender(grid(tick, 0));
      });
    }
    expect(measured()).toBe(0);

    // The minimap dragged elsewhere: its solve is what tells Grid.
    await act(async () => {
      view.rerender(grid(13, 40));
    });
    expect(measured()).toBeGreaterThan(0);

    // The window resizing.
    reads.length = 0;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(reads).toContain(frame);
  });

  describe('NPC picking under Entity Hider', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      __resetKeyStateForTest();
    });

    const boss: NpcState = {
      id: 'boss',
      npcTypeId: 1,
      archetypeId: 'test',
      role: 'boss',
      alive: true,
      position: YAMA_START_POS,
      previousPosition: YAMA_START_POS,
      facingAngle: 0,
      combatTargetId: null,
      size: 5,
      hp: 100,
      maxHp: 100,
      history: new Map(),
    };
    const npcTypeLoader = {
      load: () => ({ name: 'Test NPC', combatLevel: 0, actions: ['Attack'] }),
    } as unknown as NpcTypeLoader;

    // The scene left the sole boss's clickbox out (hidden, dead, or its model not drawn yet), so Grid's
    // picker falls back to the boss's coarse footprint box. Clicks aim at the middle of it.
    function renderBossGrid(
      entityHider: EntityHiderOptions | null,
      bossState: Partial<NpcState> = {},
      extra: Partial<ComponentProps<typeof Grid>> = {},
    ) {
      const onTileClick = vi.fn();
      const grid = (npc: NpcState) => (
        <Grid
          {...gridProps}
          rendererType="webgl"
          onTileClick={onTileClick}
          npcTypeLoader={npcTypeLoader}
          entityHider={entityHider}
          simulationState={{ ...mockState, npcs: [npc] }}
          {...extra}
        />
      );
      const view = render(grid({ ...boss, ...bossState }));
      const currentProps = () => {
        const props = viewportProps.current;
        if (!props?.sceneBuilder || !props.projection3D) throw new Error('Expected the 3D viewport props');
        vi.spyOn(props.sceneBuilder, 'getAllNpcHitTestData').mockReturnValue([]);
        return props;
      };
      const props = currentProps();
      const projection = props.projection3D;
      if (!projection) throw new Error('Expected the 3D projection');
      const middle = { x: YAMA_START_POS[0] + 2.5, y: YAMA_START_POS[1] + 2.5, level: 1 };
      projection.updateViewport({ width: 800, height: 600, dpr: 1 });
      projection.updateCamera({ targetX: middle.x, targetY: middle.y, targetZ: 1 });
      const screenPx = projection.tileToScreen(middle);
      if (!screenPx) throw new Error('Expected the boss on screen');
      /** Re-renders with the boss's snapshot changed, as a new tick does, and returns the new props. */
      const update = (next: Partial<NpcState>) => {
        view.rerender(grid({ ...boss, ...next }));
        return currentProps();
      };
      return { props, onTileClick, screenPx, update };
    }

    /** Whether the right-click menu offers Attack: through the ray, or without one (the footprint test). */
    function menuOffersAttack(props: NonNullable<typeof viewportProps.current>, screenPx?: { x: number; y: number }) {
      act(() => {
        props.onContextMenu?.(YAMA_START_POS, 100, 100, screenPx);
      });
      return screen.queryByRole('menuitem', { name: 'Attack Test NPC' }) !== null;
    }

    it('attacks and lists a shown boss through the footprint fallback', () => {
      const { props, onTileClick, screenPx } = renderBossGrid(null);

      expect(props.onVoidClick?.(screenPx, false)).toBe(true);
      expect(onTileClick).toHaveBeenCalledExactlyOnceWith(boss.position, false, 'boss');
      expect(menuOffersAttack(props, screenPx)).toBe(true);
      expect(menuOffersAttack(props)).toBe(true);
    });

    it.each([
      { label: 'Hide NPCs', options: { hideNpcs: true } },
      { label: 'Hide NPCs and Hide attackers', options: { hideNpcs: true, hideAttackers: true } },
    ])('cannot attack or open a menu on a sole boss $label leaves undrawn', ({ options }) => {
      const { props, onTileClick, screenPx } = renderBossGrid({ ...DEFAULT_ENTITY_HIDER_OPTIONS, ...options });

      expect(props.onVoidClick?.(screenPx, false)).toBe(false);
      expect(onTileClick).not.toHaveBeenCalled();
      expect(menuOffersAttack(props, screenPx)).toBe(false);
      expect(menuOffersAttack(props)).toBe(false);
    });

    // The snapshot is at tick 10. Both fallbacks, the coarse ray box (left click, ray menu) and the
    // no-ray footprint menu, take one verdict: the boss only while the model pick could offer it.
    it.each<{ label: string; npc: Partial<NpcState>; offered: boolean }>([
      { label: 'under an attack lock (no snapshot field)', npc: {}, offered: true },
      { label: 'underwater', npc: { hidden: true, targetableFromTick: 15 }, offered: false },
      { label: 'not yet targetable', npc: { targetableFromTick: 11 }, offered: false },
      { label: 'targetable from this tick', npc: { targetableFromTick: 10 }, offered: true },
      { label: 'dead', npc: { alive: false, hp: 0 }, offered: false },
      {
        label: 'dead, its death animation started',
        npc: { alive: false, hp: 0, deathAnimationTick: 10 },
        offered: false,
      },
      {
        label: 'killed, standing until its death animation',
        npc: { alive: false, hp: 0, deathAnimationTick: 11 },
        offered: true,
      },
    ])('offers a boss $label through every fallback: $offered', ({ npc, offered }) => {
      const { props, onTileClick, screenPx } = renderBossGrid(null, npc);

      expect(props.onVoidClick?.(screenPx, false)).toBe(offered);
      if (offered) expect(onTileClick).toHaveBeenCalledExactlyOnceWith(boss.position, false, 'boss');
      else expect(onTileClick).not.toHaveBeenCalled();
      expect(menuOffersAttack(props, screenPx), 'ray menu').toBe(offered);
      expect(menuOffersAttack(props), 'no-ray menu').toBe(offered);
    });

    it("reads the boss's hover text at a client point for the training pointer, hovering nothing", () => {
      const onTooltipProbeChange = vi.fn<(probe: TooltipProbe | null) => void>();
      const { props, onTileClick, screenPx } = renderBossGrid(null, {}, { onTooltipProbeChange });
      const probe = onTooltipProbeChange.mock.lastCall?.[0]?.textAt;
      if (!probe) throw new Error('Expected a probe');
      // The world view's canvas under the point, laid out at the client origin.
      const canvas = document.createElement('canvas');
      canvas.setAttribute('data-replay-click-owner', 'world');
      Object.defineProperties(canvas, { offsetWidth: { value: 800 }, offsetHeight: { value: 600 } });
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => canvas) });
      try {
        const text = probe(screenPx.x, screenPx.y)
          ?.lines.flatMap((line) => line.spans.map((span) => span.text))
          .join('');
        expect(text).toBe('Attack Test NPC');
        // Nothing was hovered: a tile click still walks rather than routing through the boss.
        props.onTileClick(YAMA_START_POS, false);
        expect(onTileClick).toHaveBeenCalledExactlyOnceWith(YAMA_START_POS, false, null);
        // No game tooltip is up: the probe reads, it does not hover.
        expect(onTooltipProbeChange.mock.lastCall?.[0]?.showing()).toBe(false);
        // Over anything but the world view or a bound control, there is no text.
        vi.mocked(document.elementFromPoint).mockReturnValue(document.body);
        expect(probe(screenPx.x, screenPx.y)).toBeNull();
      } finally {
        Reflect.deleteProperty(document, 'elementFromPoint');
      }
    });

    it('walks, not attacks, when a click lands after the hovered boss went underwater but before the hover caught up', () => {
      const { props, onTileClick, screenPx, update } = renderBossGrid(null);
      act(() => {
        props.onHoveredTileChange?.(YAMA_START_POS, screenPx);
      });
      // The hover names the boss, and a plain tile click routes through it.
      props.onTileClick(YAMA_START_POS, false);
      expect(onTileClick).toHaveBeenCalledExactlyOnceWith(YAMA_START_POS, false, 'boss');
      onTileClick.mockClear();

      // A new tick takes it underwater; the click comes before any mouse move re-resolves the hover.
      const underwater = update({ hidden: true, targetableFromTick: 15 });
      expect(underwater.onVoidClick?.(screenPx, false)).toBe(false);
      // The viewport's walk, as RenderViewport3D sends it when the void click declines.
      underwater.onTileClick(YAMA_START_POS, false);
      expect(onTileClick).toHaveBeenCalledExactlyOnceWith(YAMA_START_POS, false, null);
    });

    it.each<{ actions: string[]; carried: string | undefined }>([
      { actions: ['Douse'], carried: 'Douse' },
      { actions: ['Attack'], carried: undefined },
      { actions: ['Feed'], carried: undefined },
    ])('carries $carried on an ordinary click on an NPC offering $actions, through the pick and the hover', ({
      actions,
      carried,
    }) => {
      const typeLoader = { load: () => ({ name: 'Test NPC', combatLevel: 0, actions }) } as unknown as NpcTypeLoader;
      const { props, onTileClick, screenPx } = renderBossGrid(null, {}, { npcTypeLoader: typeLoader });
      const withAction = (position: Coordinate) =>
        carried ? [position, false, 'boss', carried] : [position, false, 'boss'];

      expect(props.onVoidClick?.(screenPx, false)).toBe(true);
      expect(onTileClick.mock.calls).toEqual([withAction(boss.position)]);
      onTileClick.mockClear();
      act(() => {
        props.onHoveredTileChange?.(YAMA_START_POS, screenPx);
      });
      props.onTileClick(YAMA_START_POS, false);
      expect(onTileClick.mock.calls).toEqual([withAction(YAMA_START_POS)]);
    });
  });

  describe('NPC context-menu Ctrl clicks', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      __resetKeyStateForTest();
    });

    it.each([
      { route: 'primary', openedWithCtrl: false, selectedWithCtrl: true },
      { route: 'target', openedWithCtrl: false, selectedWithCtrl: true },
      { route: 'primary', openedWithCtrl: true, selectedWithCtrl: false },
      { route: 'target', openedWithCtrl: true, selectedWithCtrl: false },
    ])('uses selection-time Ctrl for $route attacks (open=$openedWithCtrl, select=$selectedWithCtrl)', ({
      route,
      openedWithCtrl,
      selectedWithCtrl,
    }) => {
      const onTileClick = vi.fn();
      vi.spyOn(menuBuilders, 'resolveViewportRightClick').mockImplementation((options) => ({
        kind: 'menu',
        content: {
          entries: [
            {
              action: 'Attack',
              target: 'Test NPC',
              onClick: () => {
                if (route === 'primary') options.onNpcAction?.([30, 30], 'Attack');
                else options.onNpcActionByTarget?.('target-npc', [30, 30], 'Attack');
              },
            },
          ],
        },
      }));
      render(
        <Grid
          {...gridProps}
          rendererType="webgl"
          onTileClick={onTileClick}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
          simulationState={{
            ...mockState,
            npcs: [
              {
                id: 'boss',
                npcTypeId: 1,
                archetypeId: 'test',
                role: 'boss',
                alive: true,
                position: [30, 30],
                previousPosition: [30, 30],
                facingAngle: 0,
                size: 1,
                hp: 100,
                maxHp: 100,
                history: new Map(),
              },
            ],
          }}
        />,
      );
      fireEvent.mouseDown(getByLabel('button', 'Open viewport menu'), {
        button: 2,
        ctrlKey: openedWithCtrl,
      });
      const attack = screen.getByRole('menuitem', { name: 'Attack Test NPC' });
      vi.spyOn(attack, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 100, 20));

      fireEvent.mouseDown(attack, { button: 0, clientX: 110, clientY: 110, ctrlKey: selectedWithCtrl });

      expect(onTileClick).toHaveBeenCalledExactlyOnceWith(
        [30, 30],
        selectedWithCtrl,
        route === 'primary' ? 'boss' : 'target-npc',
        'Attack',
      );
    });
  });

  describe('tool anchoring', () => {
    afterEach(() => vi.restoreAllMocks());

    function renderSmallTools(
      mode: 'modern' | 'classic' | 'fixed',
      height = 503,
      width = 765,
      chatboxVisible = true,
      onChatboxVisibleChange = vi.fn(),
      infoboxes: Partial<ComponentProps<typeof Grid>> = {},
    ) {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
      const view = render(
        <Grid
          {...gridProps}
          simulationState={mockState}
          clientLayoutMode={mode}
          chatboxVisible={chatboxVisible}
          onChatboxVisibleChange={onChatboxVisibleChange}
          infoboxPinTarget="hud"
          showTickCounterInfobox
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[{ key: 'waves', label: 'Waves' }]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
          {...infoboxes}
        />,
      );
      return { view };
    }

    /** Where the Chatbox infobox strip sits, from its DraggablePanel transform. */
    function infoboxStrip(view: ReturnType<typeof render>): { left: number; top: number } {
      const strip = view.container.querySelector<HTMLElement>('[data-tutorial="infobox-panel"]');
      const match = strip?.style.transform.match(/translate3d\(([-\d.]+)px, ([-\d.]+)px/);
      if (!match) throw new TypeError('Missing infobox strip');
      return { left: Number(match[1]), top: Number(match[2]) };
    }

    // Fixed at 1x: one tick-counter tile, one 4px gap above the 165-row chatbox (or the 23-row
    // controls row once it is collapsed), and the same gap in from the 4px stone border.
    it('sits the Chatbox infoboxes one gap inside the Fixed border and above the chat', () => {
      expect(infoboxStrip(renderSmallTools('fixed').view)).toEqual({ left: 8, top: 338 - 4 - 32 });
    });

    it('drops the Chatbox infoboxes with the chat when it collapses', () => {
      expect(infoboxStrip(renderSmallTools('fixed', 503, 765, false).view)).toEqual({ left: 8, top: 480 - 4 - 32 });
    });

    it('starts an unmoved Free strip above the chat in Fixed, clear of the minimap, until it is moved', () => {
      const free = { infoboxPinTarget: 'free', infoboxPosition: null } as const;
      const strip = (...args: Parameters<typeof renderSmallTools>) => {
        const { view } = renderSmallTools(...args);
        const at = infoboxStrip(view);
        view.unmount();
        return at;
      };
      expect(strip('fixed', 503, 765, true, vi.fn(), free)).toEqual({ left: 8, top: 338 - 4 - 32 });
      expect(strip('fixed', 503, 765, false, vi.fn(), free)).toEqual({ left: 8, top: 480 - 4 - 32 });
      const saved = { x: 300, y: 100, anchorX: 'left', anchorY: 'top' } as const;
      expect(strip('fixed', 503, 765, true, vi.fn(), { ...free, infoboxPosition: saved })).toEqual({
        left: 300,
        top: 100,
      });
      // The resizable layouts keep it over the side panel, which has room above it.
      expect(strip('modern', 839, 1280, true, vi.fn(), free).left).toBe(1280 - 204);
    });

    it.each(['modern', 'classic'] as const)('sits the %s Chatbox infoboxes on top of the open chatbox', (mode) => {
      expect(infoboxStrip(renderSmallTools(mode, 839, 1280).view).top).toBe(839 - 165 - 4 - 32);
    });

    // The chatbox is the bottom layer: panels draw over it rather than being pushed off it, so
    // the side panel keeps one position whether the chat is open, collapsed, or overlapped.
    it.each(['modern', 'classic'] as const)('leaves a %s side panel that overlaps the chatbox where it is', (mode) => {
      drawSidePanel();
      // 700 wide: the 519-wide chatbox and the bottom-right side panel share the bottom edge.
      const panelTransform = (chatboxVisible: boolean) => {
        const { view } = renderSmallTools(mode, 600, 700, chatboxVisible);
        const transform = view.container.querySelector<HTMLElement>('[data-tutorial="game-panel"]')?.style.transform;
        view.unmount();
        return transform;
      };
      const open = panelTransform(true);
      expect(open).toBeTruthy();
      expect(panelTransform(false)).toBe(open);
    });

    it.each(['modern', 'classic', 'fixed'] as const)('toggles the %s chatbox from the selected All tab', (mode) => {
      for (const open of [true, false]) {
        const onChatboxVisibleChange = vi.fn();
        const { view } = renderSmallTools(mode, 839, 1280, open, onChatboxVisibleChange);
        fireEvent.click(getByLabel('button', 'All', view.container));
        expect(onChatboxVisibleChange).toHaveBeenCalledExactlyOnceWith(!open);
        view.unmount();
      }
    });

    it('mounts the chatbox in every desktop layout and none in Mobile', () => {
      for (const mode of ['fixed', 'modern', 'classic'] as const) {
        const { view } = renderSmallTools(mode, 839, 1280);
        expect(view.container.querySelector('.chatbox')).not.toBeNull();
        view.unmount();
      }
    });
  });

  it('renders the Game Grid canvas', () => {
    render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );
    const canvases = screen.getAllByRole('img');
    expect(canvases.find((c) => c.getAttribute('aria-label') === 'Game Grid')).toBeDefined();
  });

  it('draws no readout card of its own: the fight stats live in Practice', () => {
    const { container } = render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );
    expect(screen.queryByText('Max Hit')).toBeNull();
    expect(container.querySelector('.launcher-row')).toBeNull();
  });

  it('passes props correctly to GridCanvas', () => {
    render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        showCoordinates={true}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );
    const canvases = screen.getAllByRole('img');
    const canvas = canvases.find((c) => c.getAttribute('aria-label') === 'Game Grid') as HTMLCanvasElement;
    expect(canvas).toBeDefined();
  });

  it('passes onTileClick callback to GridCanvas', () => {
    const { container } = render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );
    const canvas = container.querySelector('canvas');
    expect(canvas).toBeDefined();
  });

  it('renders with showCoordinates prop', () => {
    render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        showCoordinates={true}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );
    const canvases = screen.getAllByRole('img');
    expect(canvases.length).toBeGreaterThan(0);
  });

  it('renders with rendererType prop', () => {
    render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );
    const canvases = screen.getAllByRole('img');
    expect(canvases.length).toBeGreaterThan(0);
  });

  it('hands over a getter for the intro time left, null with no intro playing, and takes it back on unmount', () => {
    const onIntroTimingGetterChange =
      vi.fn<(getter: ((expectedSpeedMultiplier: number) => number | null) | null) => void>();
    const view = render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
        onIntroTimingGetterChange={onIntroTimingGetterChange}
      />,
    );
    const getter = onIntroTimingGetterChange.mock.lastCall?.[0];
    expect(getter).toBeTypeOf('function');
    expect(getter?.(1)).toBeNull();
    expect(getter?.(2)).toBeNull();
    view.unmount();
    expect(onIntroTimingGetterChange).toHaveBeenLastCalledWith(null);
  });

  it('does not thread explicit yellow replay clicks through the production GamePanel', () => {
    drawSidePanel();
    const onPrayerChange = vi.fn();
    const onReplayCursorClick = vi.fn();
    render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        activeGamePanelTab="prayer"
        onPrayerChange={onPrayerChange}
        onReplayCursorClick={onReplayCursorClick}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );
    const prayerButton = getByLabel('button', 'Protect from Magic');

    fireEvent.mouseDown(prayerButton, { button: 0, clientX: 101, clientY: 202 });

    expect(onPrayerChange).toHaveBeenCalledTimes(1);
    expect(onReplayCursorClick).not.toHaveBeenCalled();
  });

  it('mounts the replay cursor layer only when replay cursor visibility is enabled', () => {
    const elementFromPoint = vi.fn(() => null);
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: elementFromPoint,
    });
    const replayCursorTrack = {
      samples: [{ tMs: 0, x: 12, y: 34, insideFrame: true }],
      clicks: [{ tMs: 0, x: 12, y: 34, insideFrame: true, type: 'red' }],
    } satisfies ReplayCursorTrack;
    const { rerender } = render(
      <Grid
        simulationState={mockState}
        {...gridProps}
        replayControls={replayControls}
        replayCursorTrack={replayCursorTrack}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );

    expect(screen.getByTestId('replay-cursor')).toBeInTheDocument();
    expect(screen.getByTestId('replay-click-marker-red')).toBeInTheDocument();
    expect(document.body).toHaveAttribute(WATCH_GATE_ATTR, 'true');
    elementFromPoint.mockClear();

    rerender(
      <Grid
        simulationState={mockState}
        {...gridProps}
        replayControls={{ ...replayControls, replayCursorVisible: false }}
        replayCursorTrack={replayCursorTrack}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('replay-cursor')).toBeNull();
    expect(screen.queryByTestId('replay-click-marker-red')).toBeNull();
    expect(document.body).not.toHaveAttribute(WATCH_GATE_ATTR);
    expect(elementFromPoint).not.toHaveBeenCalled();
  });

  it('pins the game UI at 100% while the Stretched Mode plugin is off, keeping the chosen scale', () => {
    drawSidePanel();
    const panelWidths = (stretchedModePluginEnabled: boolean) => {
      const view = render(
        <Grid
          simulationState={mockState}
          {...gridProps}
          uiScale={2}
          stretchedModePluginEnabled={stretchedModePluginEnabled}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />,
      );
      const widths = Array.from(document.querySelectorAll<HTMLElement>('[role="presentation"]'))
        .filter((panel) => panel.querySelector('.panel-surface'))
        .map((panel) => Number.parseFloat(panel.style.width));
      view.unmount();
      return widths;
    };

    // The widest scaled panel is the game panel's icon bar: 237px at 100%.
    expect(Math.max(...panelWidths(true))).toBe(474);
    expect(Math.max(...panelWidths(false))).toBe(237);
  });

  it('carries the Status Bars value setting down to the side panel', () => {
    drawSidePanel();
    const renderBars = (statusBarsShowValues?: boolean) =>
      render(
        <Grid
          simulationState={mockState}
          {...gridProps}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
          statusBarsEnabled
          statusBarsShowValues={statusBarsShowValues}
        />,
      );

    paintBarValueSpy.mockClear();
    const off = renderBars(false);
    expect(document.querySelector('[data-status-bars]')).not.toBeNull();
    expect(paintBarValueSpy).not.toHaveBeenCalled();
    off.unmount();

    paintBarValueSpy.mockClear();
    const on = renderBars(true);
    expect(paintBarValueSpy.mock.calls.map(([, spec]) => spec.current)).toEqual([
      mockState.playerHP,
      mockState.prayerState.points,
    ]);
    on.unmount();
  });

  describe('viewer-owned replay transport', () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    function stubFrameSize(width: number, height: number) {
      spies.push(
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width),
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height),
      );
    }

    afterEach(() => {
      for (const spy of spies.splice(0)) spy.mockRestore();
    });

    function renderDockedReplay(replayFrameScale: number, viewerWidth = 1024, overlayScale = 1) {
      const chromeHost = document.createElement('div');
      const transportHost = document.createElement('div');
      render(
        <WorkspaceDockContext value={{ chromeHost, cursorHost: null, transportHost }}>
          <Grid
            simulationState={mockState}
            {...gridProps}
            replayControls={replayControls}
            replayViewportWidth={viewerWidth}
            overlayScale={overlayScale}
            overlayOuterScale={replayFrameScale}
            mechanicsConfig={defaultMechanicsConfig}
            onMechanicsConfigChange={vi.fn()}
            mechanicsToggles={[]}
            debugActions={[]}
            onExecuteEncounterCommand={vi.fn()}
          />
        </WorkspaceDockContext>,
      );
      return { chromeHost, transportHost };
    }

    function transportTransform(host: HTMLElement, variant: 'full' | 'compact'): string | undefined {
      return host.querySelector<HTMLElement>(`.replay-bar--${variant}`)?.parentElement?.style.transform;
    }

    it('keeps the full transport outside a downscaled recording frame', () => {
      stubFrameSize(1600, 900);
      const { chromeHost, transportHost } = renderDockedReplay(0.5);

      expect(transportTransform(transportHost, 'full')).toBe('');
      expect(chromeHost.querySelector('.replay-bar')).toBeNull();
    });

    it('draws the transport at the viewer chrome zoom, never the recording frame scale', () => {
      stubFrameSize(1600, 900);
      // 1024 wide at zoom 2 is 512 of chrome: the compact bar.
      const { transportHost } = renderDockedReplay(0.5, 1024, 2);
      const transport = transportHost.querySelector<HTMLElement>('.replay-bar--compact')?.parentElement;
      expect(transport?.style.zoom).toBe('2');
      expect(transport?.style.transform).toBe('');
    });

    it('uses the same unscaled host for a compact viewer', () => {
      stubFrameSize(1024, 768);
      const { chromeHost, transportHost } = renderDockedReplay(0.5, 500);

      expect(transportTransform(transportHost, 'compact')).toBe('');
      expect(chromeHost.querySelector('.replay-bar')).toBeNull();
    });

    it.each([
      [721, 'full'],
      [720, 'compact'],
      [700, 'compact'],
      [699, 'compact'],
    ] as const)('uses only the %s-width transport presentation (%s)', (width, variant) => {
      stubFrameSize(1024, 768);
      const { transportHost } = renderDockedReplay(1, width);

      expect(transportHost.querySelector(`.replay-bar--${variant}`)).not.toBeNull();
    });

    describe('drawn over the chatbox, centered in the window', () => {
      const px = (value: string) => Number.parseFloat(value) || 0;

      /**
       * A window of `window` CSS pixels whose frame is drawn at `fit` from `origin`: the chatbox's
       * box is its frame-pixel style through that fit, and the bar (the dock's zoomed child) is
       * `bar.width` wide at `bar.x`, 40 tall, at the window's bottom. Should Grid ever measure them
       * again to move the bar off the chat, these are the boxes it would see overlapping.
       */
      function stubLayout(options: {
        window: { width: number; height: number };
        bar: { x: number; width: number };
        fit?: number;
        origin?: { x: number; y: number };
      }) {
        const { fit = 1, origin = { x: 0, y: 0 } } = options;
        vi.stubGlobal('innerWidth', options.window.width);
        vi.stubGlobal('innerHeight', options.window.height);
        spies.push({ mockRestore: () => vi.unstubAllGlobals() });
        spies.push(
          vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.classList.contains('chatbox')) {
              const { left, top, width, height } = this.style;
              return new DOMRect(
                origin.x + px(left) * fit,
                origin.y + px(top) * fit,
                px(width) * fit,
                px(height) * fit,
              );
            }
            if (this.parentElement?.classList.contains('replay-transport-dock')) {
              return new DOMRect(options.bar.x, options.window.height - 8 - 40, options.bar.width, 40);
            }
            return new DOMRect(0, 0, 0, 0);
          }),
        );
      }

      function renderReplay(props: Partial<ComponentProps<typeof Grid>> = {}) {
        return render(
          <Grid
            simulationState={mockState}
            {...gridProps}
            replayControls={replayControls}
            replayViewportWidth={1024}
            infoboxPinTarget="hud"
            showTickCounterInfobox
            mechanicsConfig={defaultMechanicsConfig}
            onMechanicsConfigChange={vi.fn()}
            mechanicsToggles={[]}
            debugActions={[]}
            onExecuteEncounterCommand={vi.fn()}
            {...props}
          />,
        );
      }

      const dock = () => document.querySelector<HTMLElement>('.replay-transport-dock');

      /** The dock keeps its stylesheet place: the window's bottom pad, centered between 8px margins. */
      function expectAtItsCssPlace() {
        const style = dock()?.style;
        expect(style).toBeDefined();
        expect(style?.bottom).toBe('');
        expect(style?.left).toBe('');
        expect(style?.right).toBe('');
        expect(style?.width).toBe('');
      }

      it.each([
        // Resizable: the chat at the window's bottom left, 0..519; the 500px bar centered at 262..762.
        ['modern', { width: 1024, height: 768 }, { x: 262, width: 500 }],
        ['classic', { width: 1024, height: 768 }, { x: 262, width: 500 }],
        // Fixed 1x: the chat at 0..519 by 338..503; a 420px bar centered at 172..592.
        ['fixed', { width: 765, height: 503 }, { x: 172, width: 420 }],
      ] as const)('stays put over a %s chat and its infobox rows, never pushed off them', (layout, size, bar) => {
        stubFrameSize(size.width, size.height);
        stubLayout({ window: size, bar });
        renderReplay({ clientLayoutMode: layout, replayViewportWidth: size.width });

        const chat = document.querySelector<HTMLElement>('.chatbox');
        expect(chat).not.toBeNull();
        expect(px(chat?.style.top ?? '') + px(chat?.style.height ?? '')).toBe(size.height);
        expect(document.querySelector('[data-tutorial="infobox-panel"]')).not.toBeNull();
        expectAtItsCssPlace();
      });

      it('stays put over the chat of a replay frame fitted into a smaller window', () => {
        // A 1920x1080 recording drawn at half size from (40, 20) in a 1040x600 window: the chat
        // (40..299.5 by 477.5..560) is under the bar (270..770 by 552..592).
        stubFrameSize(1920, 1080);
        stubLayout({
          window: { width: 1040, height: 600 },
          bar: { x: 270, width: 500 },
          fit: 0.5,
          origin: { x: 40, y: 20 },
        });
        renderReplay({ replayViewportWidth: 1040, overlayOuterScale: 0.5 });

        expect(document.querySelector('.chatbox')).not.toBeNull();
        expectAtItsCssPlace();
      });

      it('sizes its form from the window, wherever the chat is', () => {
        // A recorded 320px sidebar puts the chat at x=320 in a 765 window; the bar still takes the
        // window's width (765 > 720: the full form) rather than the room beside the chat.
        stubFrameSize(765, 503);
        stubLayout({ window: { width: 765, height: 503 }, bar: { x: 172, width: 420 } });
        renderReplay({ replayViewportWidth: 765, viewportInsets: { left: 320, right: 0, top: 0, bottom: 0 } });

        expect(document.querySelector('.replay-bar--full')).not.toBeNull();
        expect(dock()?.style.getPropertyValue('--transport-room')).toBe('749px');
        expectAtItsCssPlace();
      });

      it.each([
        ['Settings', 320, 0, '328px', ''],
        ['Plugins', 0, 280, '', '288px'],
      ])('bounds Fixed 1x transport beside %s and chooses compact from the remaining width', (_name, left, right, cssLeft, cssRight) => {
        stubFrameSize(765, 503);
        renderReplay({
          clientLayoutMode: 'fixed',
          replayViewportWidth: 765,
          uiInsets: { left: Number(left), right: Number(right), top: 0, bottom: 0 },
        });
        expect(dock()?.style.left).toBe(cssLeft);
        expect(dock()?.style.right).toBe(cssRight);
        expect(dock()?.style.getPropertyValue('--transport-room')).toBe(`${765 - Number(left) - Number(right) - 16}px`);
        expect(document.querySelector('.replay-bar--compact')).not.toBeNull();
      });

      it('uses both live drawer insets and accounts for chrome zoom without using frame fitting', () => {
        stubFrameSize(1920, 1080);
        renderReplay({
          replayViewportWidth: 1440,
          uiInsets: { left: 300, right: 260, top: 0, bottom: 0 },
          viewportInsets: { left: 0, right: 0, top: 0, bottom: 0 },
          chromeScale: 1.5,
          overlayOuterScale: 0.5,
        });
        expect(dock()?.style.left).toBe('308px');
        expect(dock()?.style.right).toBe('268px');
        expect(dock()?.style.getPropertyValue('--transport-room')).toBe('576px');
        expect(document.querySelector('.replay-bar--compact')).not.toBeNull();
      });

      it('bounds the bar and clip editor to the available dock, and takes clicks only on the bar', () => {
        const css = readFileSync(join(__dirname, '..', 'components', 'ReplayControls.css'), 'utf8').replace(
          /\s+/g,
          ' ',
        );
        expect(css).toMatch(
          /\.replay-bar--trimming \{[^}]*width: min\(520px, calc\(\(100vw - 16px\) \/ var\(--overlay-scale, 1\)\), var\(--transport-room, 520px\)\);/,
        );
        expect(css).toMatch(
          /\.replay-bar \{[^}]*max-width: min\(calc\(96vw \/ var\(--overlay-scale, 1\)\), calc\(var\(--transport-room, 100vw\) - 2px\)\);/,
        );
        // The dock spans the window's bottom over the chat; only the bar itself takes the pointer, so
        // the chat beside it keeps its clicks, wheel and scrollbar.
        expect(css).toMatch(/\.replay-transport-dock \{[^}]*pointer-events: none;/);
        expect(css).toMatch(/\.replay-bar \{[^}]*pointer-events: auto;/);
      });
    });
  });

  describe('a replay frame fitted into a smaller window', () => {
    // A 1920x1080 recording drawn at half size (App's transform: scale(0.5) on the frame), its
    // top-left at (40, 20) in the window.
    const FRAME = { width: 1920, height: 1080 };
    const FIT = 0.5;
    const ORIGIN = { x: 40, y: 20 };

    afterEach(() => {
      topChromeProps.current = null;
      bossBarProps.current = null;
    });

    it("hands the boss bar's default the window chrome in frame pixels, its gaps at the frame's scale", () => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(FRAME.width);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(FRAME.height);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const frameRef = topChromeProps.current?.frameRef as { current: HTMLElement | null } | undefined;
        return this === frameRef?.current
          ? new DOMRect(ORIGIN.x, ORIGIN.y, FRAME.width * FIT, FRAME.height * FIT)
          : new DOMRect(0, 0, 0, 0);
      });
      render(
        <Grid
          simulationState={mockState}
          {...gridProps}
          chromeScale={2}
          topChrome={{
            settings: { open: false, inset: 0 },
            menu: { items: null, pinned: false },
            plugins: null,
            showFps: false,
          }}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />,
      );
      const props = topChromeProps.current;
      if (!props) throw new Error('top chrome not mounted');
      const onRowChange = props.onRowChange as (rect: Rect | null) => void;
      const onPluginsChange = props.onPluginsChange as (rect: Rect | null) => void;

      // In window pixels, as the top chrome measures them.
      act(() => {
        onRowChange({ x: 48, y: 28, width: 300, height: 40 });
        onPluginsChange({ x: 900, y: 28, width: 60, height: 40 });
      });

      const slot = bossBarProps.current?.defaultSlot as { row: Rect; zoom: number; chrome: Rect[] } | undefined;
      expect(slot?.row).toEqual({ x: 16, y: 16, width: 600, height: 80 });
      expect(slot?.chrome).toEqual([{ x: 1720, y: 16, width: 120, height: 80 }]);
      // A chrome gap of 2 window px a unit is 4 frame px at half size.
      expect(slot?.zoom).toBe(2 / FIT);
    });

    it("centers the boss bar's default on the part of the scene the sidebars leave visible", () => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(FRAME.width);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(FRAME.height);
      const grid = (left: number, right: number) => (
        <Grid
          simulationState={mockState}
          {...gridProps}
          viewportInsets={{ left, right, top: 0, bottom: 0 }}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />
      );
      const scene = () => (bossBarProps.current?.defaultSlot as { scene: Rect } | undefined)?.scene;
      const { rerender } = render(grid(0, 0));
      expect(scene()).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
      rerender(grid(320, 0));
      expect(scene()).toEqual({ x: 320, y: 0, width: 1600, height: 1080 });
      rerender(grid(320, 320));
      expect(scene()).toEqual({ x: 320, y: 0, width: 1280, height: 1080 });
    });

    it("passes App's combat-tutorial Replay suppression to the top chrome, keeping the replay controls", () => {
      // App's effectiveReplay hides the recording in a combat tutorial; the transport still has its controls.
      render(
        <Grid
          simulationState={mockState}
          {...gridProps}
          replayControls={{ ...replayControls, isReplaying: false, hasRecording: false }}
          topChrome={{
            settings: { open: false, inset: 0 },
            menu: { items: null, pinned: false },
            plugins: null,
            showFps: false,
            replaySuppressed: true,
          }}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />,
      );
      expect(topChromeProps.current?.replaySuppressed).toBe(true);
      expect(topChromeProps.current?.replay).toMatchObject({ hasRecording: false });
    });

    it("reports the hint toast's corner in window pixels, through the frame's fit", () => {
      // Fixed 1x drawn at half size: the corner is one gap inside the 4px border, one gap above the
      // chat at y 338. In window pixels, from the frame's origin, at half size.
      const FIXED = { width: 765, height: 503 };
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(FIXED.width);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(FIXED.height);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const frameRef = topChromeProps.current?.frameRef as { current: HTMLElement | null } | undefined;
        return this === frameRef?.current
          ? new DOMRect(ORIGIN.x, ORIGIN.y, FIXED.width * FIT, FIXED.height * FIT)
          : new DOMRect(0, 0, 0, 0);
      });
      const onHintToastAnchorChange = vi.fn();
      const grid = (sidebar: number) => (
        <Grid
          simulationState={mockState}
          {...gridProps}
          clientLayoutMode="fixed"
          viewportInsets={{ left: sidebar, right: 0, top: 0, bottom: 0 }}
          topChrome={{
            settings: { open: false, inset: 0 },
            menu: { items: null, pinned: false },
            plugins: null,
            showFps: false,
          }}
          onHintToastAnchorChange={onHintToastAnchorChange}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />
      );
      const { rerender } = render(grid(0));
      expect(onHintToastAnchorChange).toHaveBeenLastCalledWith({
        left: ORIGIN.x + (4 + 4) * FIT,
        top: ORIGIN.y + (338 - 4) * FIT,
      });

      // A sidebar over the frame's left: the corner stays inside the border, the toast clears the
      // sidebar.
      rerender(grid(60));
      expect(onHintToastAnchorChange).toHaveBeenLastCalledWith({
        left: ORIGIN.x + (60 + 4) * FIT,
        top: ORIGIN.y + (338 - 4) * FIT,
      });
    });

    it.each([
      { frame: 'stretched taller than wide (Stretch to Window)', scaleX: 1.5, scaleY: 2 },
      { frame: 'fitted at half size (a replay)', scaleX: FIT, scaleY: FIT },
    ])('stacks the hint toast on the Chatbox infoboxes in frame pixels, $frame', ({ scaleX, scaleY }) => {
      // Fixed 1x with one 32px tick-counter tile over the chat, its strip measured on screen (so
      // through the frame's transform): the toast rests one gap above the strip, at y 334 - 36.
      const FIXED = { width: 765, height: 503 };
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(FIXED.width);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(FIXED.height);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const frameRef = topChromeProps.current?.frameRef as { current: HTMLElement | null } | undefined;
        if (this === frameRef?.current) {
          return new DOMRect(ORIGIN.x, ORIGIN.y, FIXED.width * scaleX, FIXED.height * scaleY);
        }
        if (this.dataset.tutorial === 'infobox-panel') return new DOMRect(0, 0, 32 * scaleX, 32 * scaleY);
        return new DOMRect(0, 0, 0, 0);
      });
      const onHintToastAnchorChange = vi.fn();
      render(
        <Grid
          simulationState={mockState}
          {...gridProps}
          clientLayoutMode="fixed"
          infoboxPinTarget="hud"
          showTickCounterInfobox
          topChrome={{
            settings: { open: false, inset: 0 },
            menu: { items: null, pinned: false },
            plugins: null,
            showFps: false,
          }}
          onHintToastAnchorChange={onHintToastAnchorChange}
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
        />,
      );
      expect(onHintToastAnchorChange).toHaveBeenLastCalledWith({
        left: ORIGIN.x + (4 + 4) * scaleX,
        top: ORIGIN.y + (338 - 4 - (32 + 4)) * scaleY,
      });
    });
  });

  it.each([
    ['desktop', 'modern'],
    ['Mobile', 'mobile'],
  ] as const)('shows the Arceuus Timers boxes its options leave on, and none while it is off: %s', (_name, clientLayoutMode) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720);
    const combatTimers = { ...mockState.combatTimers, deathChargeCooldownTicks: 50, markOfDarknessCooldownTicks: 5 };
    const grid = (arceuusTimers: ComponentProps<typeof Grid>['arceuusTimers']) => (
      <Grid
        {...gridProps}
        simulationState={{ ...mockState, combatTimers }}
        clientLayoutMode={clientLayoutMode}
        arceuusTimers={arceuusTimers}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />
    );
    const shown = () =>
      ['mark-of-darkness-cooldown', 'death-charge-cooldown'].filter((id) =>
        document.querySelector(`[data-infobox-id="${id}"]`),
      );
    const { rerender } = render(grid(DEFAULT_ARCEUUS_TIMERS_OPTIONS));
    expect(shown()).toEqual(['mark-of-darkness-cooldown', 'death-charge-cooldown']);
    rerender(grid({ ...DEFAULT_ARCEUUS_TIMERS_OPTIONS, deathChargeCooldown: false }));
    expect(shown()).toEqual(['mark-of-darkness-cooldown']);
    rerender(grid(null));
    expect(shown()).toEqual([]);
  });

  it("shows Zorya's tome stacks in the infobox and on the tome, and neither while the plugin is off", () => {
    drawSidePanel();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720);
    const grid = (zoryasTomeStacks: ComponentProps<typeof Grid>['zoryasTomeStacks']) => (
      <Grid
        {...gridProps}
        simulationState={{ ...mockState, zoryasFlow: { attacks: 3, ticksRemaining: 50 } }}
        inventory={Array.from({ length: 28 }, (_, index) => (index === 0 ? { id: 34725 } : null))}
        zoryasTomeStacks={zoryasTomeStacks}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
      />
    );
    const shown = () => [
      document.querySelector('[data-infobox-id="zoryas-tome-stacks"]') !== null,
      document.querySelector('[data-inventory-slot="0"]')?.textContent,
    ];
    const { rerender } = render(grid(DEFAULT_ZORYAS_TOME_STACKS_OPTIONS));
    expect(shown()).toEqual([true, '350']);
    rerender(grid(null));
    expect(shown()).toEqual([false, '']);
  });

  describe('the tick reset key', () => {
    afterEach(() => localStorage.clear());

    const grid = (currentTick: number, props: Partial<ComponentProps<typeof Grid>> = {}) => (
      <Grid
        {...gridProps}
        rendererType="webgl"
        simulationState={{ ...mockState, currentTick }}
        infoboxPinTarget="hud"
        showTickCounterInfobox
        tickCounterMax={4}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
        {...props}
      />
    );
    const infobox = () => document.querySelector('[data-infobox-id="tick-counter"]')?.textContent;
    const overheadOrigin = () => viewportProps.current?.playerOverheadNumbers?.tickCounter?.origin;

    const visualTick = () => document.querySelector('.visual-ticks__tick.is-current')?.textContent;
    const visualTicks = { ...DEFAULT_VISUAL_TICKS_OPTIONS, tickCount: 4 };

    it('restarts the infobox, the overhead number and Visual Ticks together, until a restart', () => {
      const { rerender } = render(grid(7, { visualTicks }));
      expect([infobox(), visualTick()]).toEqual(['3', '3']);

      fireEvent.keyDown(document.body, { key: 't' });
      expect([infobox(), visualTick()]).toEqual(['1', '1']);
      expect(overheadOrigin()).toBe(7);

      rerender(grid(8, { visualTicks }));
      expect([infobox(), visualTick()]).toEqual(['2', '2']);

      rerender(grid(3, { visualTicks }));
      expect([infobox(), visualTick()]).toEqual(['3', '3']);
      expect(overheadOrigin()).toBe(1);
    });

    it('leaves a lesson’s count alone, which only the Tick Counter shows and only where it is on', () => {
      const overhead = () => viewportProps.current?.playerOverheadNumbers?.tickCounter;
      const lesson = (value: number | null) => ({ visualTicks, tickCounterNumber: { value, max: 7 } });
      const { rerender } = render(grid(7, lesson(6)));
      expect([infobox(), visualTick()]).toEqual(['6', '3']);
      expect(overhead()?.count).toEqual({ value: 6, max: 7 });

      // The key still restarts Visual Ticks.
      fireEvent.keyDown(document.body, { key: 't' });
      expect([infobox(), visualTick()]).toEqual(['6', '1']);
      expect(overhead()?.count).toEqual({ value: 6, max: 7 });

      rerender(grid(8, lesson(null)));
      expect([infobox(), visualTick()]).toEqual(['-', '2']);
      rerender(grid(8, { ...lesson(6), showTickCounterInfobox: false }));
      expect(infobox()).toBeUndefined();
      rerender(grid(8, { ...lesson(6), showTickCounter: false }));
      expect([infobox(), overhead()]).toEqual([undefined, null]);

      // The lesson over and its fight set up afresh: the plugin's own cycle.
      rerender(grid(2, { visualTicks }));
      expect([infobox(), visualTick()]).toEqual(['2', '2']);
      expect(overhead()?.count).toBeUndefined();
    });

    it('works with either plugin on alone', () => {
      const { rerender } = render(grid(7));
      fireEvent.keyDown(document.body, { key: 't' });
      expect([infobox(), visualTick()]).toEqual(['1', undefined]);

      rerender(grid(9, { showTickCounter: false, visualTicks }));
      fireEvent.keyDown(document.body, { key: 't' });
      expect([infobox(), visualTick()]).toEqual([undefined, '1']);
    });

    it('goes back to the normal count when a later timeline replaces this one', () => {
      const { rerender } = render(grid(10, { replayTimelineKey: 'replay' }));
      fireEvent.keyDown(document.body, { key: 't' });
      expect(infobox()).toBe('1');
      rerender(grid(100, { replayTimelineKey: 'live' }));
      expect(infobox()).toBe('4');
    });

    it('leaves the key alone while typing and while both plugins are off', () => {
      const { rerender } = render(grid(7));
      const input = document.body.appendChild(document.createElement('input'));
      fireEvent.keyDown(input, { key: 't' });
      input.remove();
      expect(infobox()).toBe('3');
      rerender(grid(7, { showTickCounter: false }));
      expect(fireEvent.keyDown(document.body, { key: 't' })).toBe(true);
    });
  });

  describe('Chatbox infoboxes under the viewer’s Mobile tools', () => {
    const VIEWPORT = { width: 1024, height: 768 };
    const STALE_POSITION = { x: 300, y: 200, anchorX: 'left', anchorY: 'top' } as const;

    afterEach(() => vi.restoreAllMocks());

    function mobileTools(): NonNullable<ComponentProps<typeof Grid>['mobileTools']> {
      return {
        state: DEFAULT_MOBILE_TOOL_WINDOW,
        onStateChange: vi.fn(),
        tutorialTarget: null,
        menuHostRef: () => {},
        frame: defaultOsmFrame(VIEWPORT, { top: 0, right: 0, bottom: 0, left: 0 }),
        viewport: VIEWPORT,
      };
    }

    function grid(props: Partial<ComponentProps<typeof Grid>>) {
      return (
        <Grid
          {...gridProps}
          simulationState={mockState}
          replayControls={replayControls}
          infoboxPinTarget="hud"
          showTickCounterInfobox
          mechanicsConfig={defaultMechanicsConfig}
          onMechanicsConfigChange={vi.fn()}
          mechanicsToggles={[]}
          debugActions={[]}
          onExecuteEncounterCommand={vi.fn()}
          {...props}
        />
      );
    }

    function renderGrid(props: Partial<ComponentProps<typeof Grid>>) {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEWPORT.width);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEWPORT.height);
      return render(grid(props));
    }

    const infoboxPanels = () => document.querySelectorAll<HTMLElement>('[data-tutorial="infobox-panel"]');
    const tickCounters = () => document.querySelectorAll('[data-infobox-id="tick-counter"]');

    it.each([
      'modern',
      'classic',
      'fixed',
    ] as const)('shows them once, in the standalone strip, over a %s frame', (clientLayoutMode) => {
      const onInfoboxPositionChange = vi.fn();
      const { rerender } = renderGrid({ clientLayoutMode, mobileTools: mobileTools(), onInfoboxPositionChange });

      expect(document.querySelector('.osm-tools')).not.toBeNull();
      expect(document.querySelector('.replay-transport-dock')).toBeNull();
      expect(infoboxPanels()).toHaveLength(1);
      expect(tickCounters()).toHaveLength(1);
      expect(onInfoboxPositionChange).not.toHaveBeenCalled();

      // A desktop viewer again: back at the chatbox, still once.
      rerender(grid({ clientLayoutMode, onInfoboxPositionChange }));
      expect(document.querySelector('.osm-tools')).toBeNull();
      expect(infoboxPanels()).toHaveLength(1);
      expect(tickCounters()).toHaveLength(1);
    });

    it('places the strip at its default, ignoring a stale saved position', () => {
      const placement = (infoboxPosition: ComponentProps<typeof Grid>['infoboxPosition']) => {
        const view = renderGrid({ mobileTools: mobileTools(), infoboxPosition });
        const transform = infoboxPanels()[0]?.style.transform;
        view.unmount();
        vi.restoreAllMocks();
        return transform;
      };

      const unsaved = placement(null);
      expect(unsaved).toBeTruthy();
      expect(placement(STALE_POSITION)).toBe(unsaved);
    });

    it("rests the hint toast clear of the viewer's Mobile left column", () => {
      const onHintToastAnchorChange = vi.fn();
      const tools = mobileTools();
      renderGrid({ mobileTools: tools, onHintToastAnchorChange });
      if (!tools.frame) throw new Error('no Mobile frame');

      expect(onHintToastAnchorChange.mock.lastCall?.[0].left).toBe(osmLeftColumnRight(tools.frame) + 4);
    });

    it('leaves a Mobile frame on its native buff bar', () => {
      renderGrid({ clientLayoutMode: 'mobile', mobileTools: mobileTools() });

      expect(document.querySelector('.infobox-strip--osm-buff-bar')).not.toBeNull();
      expect(infoboxPanels()).toHaveLength(0);
      expect(tickCounters()).toHaveLength(1);
    });
  });

  describe('tile markers of an arena of two regions', () => {
    const ARENA = 10595;
    const SHADOW = 9571;
    const over: TileMarker = { x: 30, y: 30, color: '#FF0000', opacity: 1, label: 'over', regionId: ARENA };
    const shadow: TileMarker = { x: 30, y: 30, color: '#00FF00', opacity: 1, label: 'shadow', regionId: SHADOW };
    const edits = () => ({
      onMarkTile: vi.fn(),
      onUnmarkTile: vi.fn(),
      onUpdateTileColor: vi.fn(),
      onUpdateMarkerLabel: vi.fn(),
    });
    const inRealm = (shadowRealm: boolean): SimulationState => ({
      ...mockState,
      encounter: { kind: 'whisperer', state: { shadowRealm } } as unknown as SimulationState['encounter'],
    });
    const arena = (tileMarkers: TileMarker[], shadowRealm: boolean, callbacks: Partial<ReturnType<typeof edits>>) => (
      <Grid
        {...gridProps}
        rendererType="webgl"
        encounterRenderConfig={getEncounterRenderConfig('whisperer')}
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
        simulationState={inRealm(shadowRealm)}
        tileMarkers={tileMarkers}
        {...callbacks}
      />
    );
    /** Shift and right-click on the marked tile: the menu's marker entries. */
    const openMenu = () => {
      act(() => viewportProps.current?.onContextMenu?.([30, 30], 100, 100, undefined, true));
      return screen
        .getAllByRole('menuitem')
        .map((item) => [...item.childNodes].map((part) => part.textContent).join(' '))
        .filter((text) => /tile/i.test(text));
    };
    const choose = (name: string | RegExp) => {
      const item = screen.getByRole('menuitem', { name });
      vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 500, 100, 15));
      fireEvent.mouseDown(item, { button: 0, clientX: 510, clientY: 505 });
    };

    it('offers Mark, in the shown region, on a tile only the hidden region marks', () => {
      const callbacks = edits();
      render(arena([over], true, callbacks));
      expect(openMenu()).toEqual(['Mark tile']);
      choose(/^Mark/);
      expect(callbacks.onMarkTile).toHaveBeenCalledExactlyOnceWith([30, 30], SHADOW);
    });

    it('draws tiles it is given no way to mark, a lesson’s, and offers no entry to edit them', () => {
      const { onMarkTile: _none, ...callbacks } = edits();
      render(arena([over], false, callbacks));
      expect(viewportProps.current).toMatchObject({ tileMarkers: [over], showTileMarkers: true });
      expect(openMenu()).toEqual([]);
    });

    it('closes an open menu and both tile editors when the tiles stop being editable, for good', () => {
      const editable = edits();
      const { onMarkTile: _none, ...locked } = editable;
      const show = (callbacks: Partial<ReturnType<typeof edits>>) => arena([over], false, callbacks);
      const { rerender } = render(show(editable));
      const surfaces = [
        { entry: null, shown: () => screen.queryByRole('menu') },
        { entry: /^Label/, shown: () => screen.queryByDisplayValue('over') },
        { entry: /^Color/, shown: () => screen.queryByText('Tile Marker Color') },
      ];
      for (const { entry, shown } of surfaces) {
        openMenu();
        if (entry) choose(entry);
        expect(shown()).not.toBeNull();
        rerender(show(locked));
        expect(shown()).toBeNull();
        rerender(show(editable));
        expect(shown()).toBeNull();
      }
      // Only as it changes: a menu opened while locked stays.
      rerender(show(locked));
      openMenu();
      rerender(show({ ...locked }));
      expect(screen.getByRole('menuitem', { name: /^Walk here/ })).toBeInTheDocument();
    });

    it('marks a tile neither region marks in both', () => {
      const callbacks = edits();
      render(arena([{ ...over, x: 31 }], true, callbacks));
      openMenu();
      choose(/^Mark/);
      expect(callbacks.onMarkTile).toHaveBeenCalledExactlyOnceWith([30, 30], undefined);
    });

    it.each([
      { shadowRealm: false, marker: over },
      { shadowRealm: true, marker: shadow },
    ])('edits the shown region’s marker of a tile both mark (shadow realm: $shadowRealm)', ({
      shadowRealm,
      marker,
    }) => {
      const callbacks = edits();
      const markers = [over, shadow];
      const { rerender } = render(arena(markers, shadowRealm, callbacks));
      openMenu();
      choose(/^Unmark/);
      expect(callbacks.onUnmarkTile).toHaveBeenCalledExactlyOnceWith([30, 30], marker.regionId);

      openMenu();
      choose(/^Label/);
      expect(screen.getByDisplayValue(marker.label ?? '')).toBeInTheDocument();
      // The arena changing under an open editor leaves it on the marker it opened on.
      rerender(arena(markers, !shadowRealm, callbacks));
      fireEvent.click(getByLabel('button', 'Apply'));
      expect(callbacks.onUpdateMarkerLabel).toHaveBeenCalledExactlyOnceWith([30, 30], marker.label, marker.regionId);

      rerender(arena(markers, shadowRealm, callbacks));
      openMenu();
      choose(/^Color/);
      fireEvent.click(getByLabel('button', 'Apply'));
      expect(callbacks.onUpdateTileColor).toHaveBeenCalledExactlyOnceWith(
        [30, 30],
        marker.color,
        1,
        0,
        marker.regionId,
      );
    });
  });

  describe('the lobby', () => {
    type Explore = NonNullable<ComponentProps<typeof Grid>['lobbyExplore']>;
    const explore = (overrides: Partial<Explore> = {}): Explore => ({
      registry: {} as Explore['registry'],
      getSavedMechanics: () => ({}),
      onEnter: vi.fn(),
      onConfigure: vi.fn(),
      onTutorialMode: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    });
    const sized = (width: number, height: number) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
    };
    const lobbyGrid = (props: Partial<ComponentProps<typeof Grid>> = {}) => (
      <Grid
        {...gridProps}
        rendererType="webgl"
        simulationState={mockState}
        encounterKind="lobby"
        mechanicsConfig={defaultMechanicsConfig}
        onMechanicsConfigChange={vi.fn()}
        mechanicsToggles={[]}
        debugActions={[]}
        onExecuteEncounterCommand={vi.fn()}
        {...props}
      />
    );
    afterEach(() => {
      exploreProps.current = null;
      viewportProps.current = null;
      topChromeProps.current = null;
      __resetKeyStateForTest();
    });

    describe('picking its statues', () => {
      const npcTypeLoader = {
        load: () => ({ name: 'Statue', combatLevel: 0, actions: ['Attack'] }),
      } as unknown as NpcTypeLoader;
      /** The lobby with `actorId`, and any `behind` it, drawn under one screen point, nearest first. */
      const drawing = (
        actorId: string,
        extra: Partial<ComponentProps<typeof Grid>> = {},
        behind: readonly string[] = [],
      ) => {
        const statue = LOBBY_BOSS_NPCS.find((boss) => boss.actorId === actorId) ?? expect.fail(actorId);
        const onTileClick = vi.fn();
        const grid = (more: Partial<ComponentProps<typeof Grid>> = {}) =>
          lobbyGrid({ onTileClick, npcTypeLoader, ...extra, ...more });
        const { rerender } = render(grid());
        const props = viewportProps.current;
        const projection = props?.projection3D;
        if (!props?.sceneBuilder || !projection) throw new Error('Expected the 3D viewport props');
        const at = { x: statue.position[0] + 1.5, y: statue.position[1] + 1.5, level: 0 };
        projection.updateViewport({ width: 800, height: 600, dpr: 1 });
        projection.updateCamera({ yaw: 0, targetX: at.x, targetY: at.y, targetZ: 0 });
        const screenPx = projection.tileToScreen(at) ?? expect.fail('Expected the statue on screen');
        vi.spyOn(props.sceneBuilder, 'getAllNpcHitTestData').mockReturnValue(
          [actorId, ...behind].map((drawn, depth) => ({
            actorId: drawn,
            hitTestData: {
              verticesX: new Int32Array([-1, 1, 0]),
              verticesY: new Int32Array([0, 0, 0]),
              verticesZ: new Int32Array([-1, -1, 1]),
              verticesCount: 3,
              indices1: new Int32Array([0]),
              indices2: new Int32Array([1]),
              indices3: new Int32Array([2]),
              faceCount: 1,
              faceColors3: null,
              modelMatrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, at.x, at.y + depth / 4, 0, 1]),
            },
          })),
        );
        /** Hovers `at`, as every frame does under a still cursor; returns the statue the scene lights. */
        const hover = (at = screenPx, tile: Coordinate | null = null) => {
          let lit: string | null | undefined;
          act(() => {
            lit = viewportProps.current?.onHoveredTileChange?.(tile, at);
          });
          return lit;
        };
        /** A right click or long press there, over the floor tile behind the statue. */
        const openMenu = (shift = false) => {
          act(() => viewportProps.current?.onContextMenu?.([30, 30], 100, 100, screenPx, shift));
          return screen
            .getAllByRole('menuitem')
            .map((item) => [...item.childNodes].map((part) => part.textContent).join(' '));
        };
        return { statue, hover, screenPx, onTileClick, openMenu, show: (more = {}) => rerender(grid(more)) };
      };
      /** Press the open menu's entry; the overlay finds it by where it is laid out. */
      const choose = (name: string) => {
        const item = screen.getByRole('menuitem', { name });
        vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 500, 100, 15));
        fireEvent.mouseDown(item, { button: 0, clientX: 510, clientY: 505 });
      };
      /** The game tooltip (`TooltipOverlay`): the card above everything, on the body. */
      const hoverText = () =>
        [...document.body.children].find((el) => el instanceof HTMLElement && el.style.zIndex === '99999')
          ?.textContent ?? null;

      // Every statue is drawn from the same tables; that each has a card is LobbyEncounter.test.ts's.
      it('names what a statue opens, clicks it by its own id and place, and lists that same option in its menu', () => {
        for (const { actorId, position } of LOBBY_BOSS_NPCS) {
          const { hover, screenPx, onTileClick, openMenu } = drawing(actorId);
          hover();
          const option = hoverText() ?? expect.fail(actorId);
          expect(option, actorId).toContain(`Configure ${LOBBY_NPC_ENCOUNTERS[actorId].displayName}`);
          expect(hover(), actorId).toBe(actorId);
          expect(viewportProps.current?.onVoidClick?.(screenPx, false), actorId).toBe(true);
          expect(onTileClick, actorId).toHaveBeenCalledExactlyOnceWith(position, false, actorId);

          onTileClick.mockClear();
          expect(openMenu(), actorId).toEqual([option, 'Walk here', option.replace('Configure', 'Examine'), 'Cancel']);
          choose(option);
          expect(onTileClick, actorId).toHaveBeenCalledExactlyOnceWith(position, false, actorId);
          expect(screen.queryByRole('menu')).toBeNull();
          cleanup();
        }
        // The Zuk statue also picks a setup, and says so.
        drawing('lobby-npc-0').hover();
        expect(hoverText()).toBe('Configure The Inferno (Wave 69)');
      });

      it('keeps Walk here and the tile markers beside it under Shift, and offers no tag the statue would not draw', () => {
        const { openMenu, onTileClick, hover, screenPx } = drawing('lobby-npc-3', {
          npcHighlights: [{ npcName: 'Zulrah', npcTypeId: 2042, mode: 'trueTile', color: '#6fb0ae' }],
          showNpcHighlights: true,
          npcHighlightColorMenuEntries: true,
          onToggleNpcHighlight: vi.fn(),
          showTileMarkers: true,
          onMarkTile: vi.fn(),
          onUnmarkTile: vi.fn(),
        });
        expect(openMenu(true)).toEqual(['Configure Zulrah', 'Mark tile', 'Walk here', 'Examine Zulrah', 'Cancel']);
        choose('Walk here');
        expect(onTileClick).toHaveBeenCalledExactlyOnceWith([30, 30], undefined, null);

        // Shift still makes the left click a walk, past the statue.
        hover();
        act(() => void fireEvent.keyDown(window, { key: 'Shift', code: 'ShiftLeft', shiftKey: true }));
        expect(hoverText()).toBeNull();
        expect(viewportProps.current?.onVoidClick?.(screenPx, false)).toBe(false);
      });

      it('lists overlapping statues nearest first, each opening its own setup', () => {
        const { openMenu, onTileClick } = drawing('lobby-npc-3', {}, ['lobby-npc-0']);
        expect(openMenu()?.slice(0, 2)).toEqual(['Configure Zulrah', 'Configure The Inferno (Wave 69)']);
        choose('Configure The Inferno (Wave 69)');
        const zuk = LOBBY_BOSS_NPCS.find((boss) => boss.actorId === 'lobby-npc-0');
        expect(onTileClick).toHaveBeenCalledExactlyOnceWith(zuk?.position, false, 'lobby-npc-0');
      });

      it('lights the statue its hover text names, a swapped one too, without lending it to a click', () => {
        const swapped = drawing(
          'lobby-npc-3',
          { customMenuSwapsEnabled: true, customMenuSwaps: 'configure,the inferno*' },
          ['lobby-npc-0'],
        );
        expect(swapped.hover()).toBe('lobby-npc-0');
        expect(swapped.hover()).toBe('lobby-npc-0');
        expect(hoverText()).toBe('Configure The Inferno (Wave 69)');
        viewportProps.current?.onTileClick([30, 30]);
        expect(swapped.onTileClick).toHaveBeenCalledExactlyOnceWith([30, 30], undefined, null);

        // Without the rule the nearer statue is named, under the same still cursor.
        swapped.show({ customMenuSwaps: '' });
        expect(swapped.hover()).toBe('lobby-npc-3');
        expect(hoverText()).toBe('Configure Zulrah');

        swapped.show({ customMenuSwaps: 'walk here' });
        expect(swapped.hover(swapped.screenPx, [30, 30])).toBeNull();
        expect(hoverText()).toBeNull();
      });

      it('lights none off the scene or under Shift, whose click walks', () => {
        const { hover } = drawing('lobby-npc-3');
        expect(hover()).toBe('lobby-npc-3');
        expect(hover({ x: -1, y: -1 })).toBeNull();
        expect(hover()).toBe('lobby-npc-3');
        act(() => void fireEvent.keyDown(window, { key: 'Shift', code: 'ShiftLeft', shiftKey: true }));
        expect(hover()).toBeNull();
        expect(hoverText()).toBeNull();
        act(() => void fireEvent.keyUp(window, { key: 'Shift', code: 'ShiftLeft' }));
        expect(hover()).toBe('lobby-npc-3');
      });

      it('follows a menu swap that names the option, and none that names an attack', () => {
        const swaps = (customMenuSwaps: string) =>
          drawing('lobby-npc-3', { customMenuSwapsEnabled: true, customMenuSwaps }, ['lobby-npc-0']);
        const named = swaps('configure,the inferno*');
        named.hover();
        expect(hoverText()).toBe('Configure The Inferno (Wave 69)');
        expect(viewportProps.current?.onVoidClick?.(named.screenPx, false)).toBe(true);
        expect(named.onTileClick).toHaveBeenCalledExactlyOnceWith(expect.anything(), false, 'lobby-npc-0');
        expect(named.openMenu()?.[0]).toBe('Configure The Inferno (Wave 69)');
        cleanup();

        const attack = swaps('attack,*');
        attack.hover();
        expect(hoverText()).toBe('Configure Zulrah');
        expect(viewportProps.current?.onVoidClick?.(attack.screenPx, false)).toBe(true);
        expect(attack.onTileClick).toHaveBeenCalledExactlyOnceWith(expect.anything(), false, 'lobby-npc-3');
      });

      it.each<[string, NpcTypeLoader | undefined]>([
        ['has no options', { load: () => ({ name: 'Statue', actions: [] }) } as unknown as NpcTypeLoader],
        [
          'cannot be read',
          {
            load: () => {
              throw new Error('missing type');
            },
          } as unknown as NpcTypeLoader,
        ],
        ['has not loaded', undefined],
      ])('still opens its setup when its cache type %s', (_name, loader) => {
        const { hover, openMenu, screenPx, onTileClick } = drawing('lobby-npc-3', { npcTypeLoader: loader });
        hover();
        expect(hoverText()).toBe('Configure Zulrah');
        expect(viewportProps.current?.onVoidClick?.(screenPx, false)).toBe(true);
        expect(onTileClick).toHaveBeenCalledExactlyOnceWith(expect.anything(), false, 'lobby-npc-3');
        expect(openMenu()?.[0]).toBe('Configure Zulrah');
      });

      it('leaves a fight’s NPC its own options, whatever its id', () => {
        const { statue, hover, openMenu, onTileClick } = drawing('lobby-npc-3', {
          encounterKind: 'zulrah',
          npcTypeLoader: {
            load: () => ({ name: 'Zulrah', combatLevel: 725, actions: ['Attack'] }),
          } as unknown as NpcTypeLoader,
        });
        expect(hover()).toBeNull();
        expect(hoverText()).toBe('Attack Zulrah  (level-725)');
        expect(openMenu()).toEqual([
          'Attack Zulrah  (level-725)',
          'Walk here',
          'Examine Zulrah  (level-725)',
          'Cancel',
        ]);
        choose('Attack Zulrah (level-725)');
        expect(onTileClick).toHaveBeenCalledExactlyOnceWith(statue.position, false, 'lobby-npc-3', 'Attack');
      });

      describe('with Menu Entry Swapper on', () => {
        const BOSS = { kind: 'npc', id: 2042 } as const;
        const shift = (down: boolean) =>
          act(
            () =>
              void fireEvent[down ? 'keyDown' : 'keyUp'](window, { key: 'Shift', code: 'ShiftLeft', shiftKey: down }),
          );
        const controls = (...swaps: ['left' | 'shift', string][]) => ({
          swaps: swaps.reduce((all, [mode, option]) => setMenuEntrySwap(all, mode, BOSS, option), NO_MENU_ENTRY_SWAPS),
          onSwap: vi.fn(),
        });
        /** A fight's Zulrah, of the type its lobby statue is drawn from. */
        const fighting = (menuEntrySwaps: ReturnType<typeof controls> | undefined) =>
          drawing('lobby-npc-3', {
            encounterKind: 'zulrah',
            menuEntrySwaps,
            npcTypeLoader: {
              load: () => ({ id: BOSS.id, name: 'Zulrah', combatLevel: 0, actions: ['Attack'] }),
            } as unknown as NpcTypeLoader,
          });

        it('walks past an NPC swapped to Walk here, whose Shift-click still walks too', () => {
          const { hover, screenPx, onTileClick, openMenu } = fighting(controls(['left', 'Walk here']));
          hover(screenPx, [30, 30]);
          expect(hoverText()).toBeNull();
          expect(viewportProps.current?.leftClickType).toBe('yellow');
          expect(viewportProps.current?.onVoidClick?.(screenPx, false)).toBe(false);
          viewportProps.current?.onTileClick([30, 30]);
          expect(onTileClick).toHaveBeenCalledExactlyOnceWith([30, 30], undefined, null);
          expect(openMenu()).toEqual(['Walk here', 'Attack Zulrah', 'Examine Zulrah', 'Cancel']);

          shift(true);
          expect(viewportProps.current?.onVoidClick?.(screenPx, false)).toBe(false);
          viewportProps.current?.onTileClick([30, 30]);
          expect(onTileClick).toHaveBeenLastCalledWith([30, 30], undefined, null);
        });

        it('attacks the NPC itself on a Shift-click swapped to Attack, and says so as Shift goes down', () => {
          const { statue, hover, screenPx, onTileClick, show } = fighting(controls(['shift', 'Attack']));
          hover();
          shift(true);
          expect(hoverText()).toBe('Attack Zulrah');
          expect(viewportProps.current?.leftClickType).toBe('red');
          expect(viewportProps.current?.onVoidClick?.(screenPx, true)).toBe(true);
          expect(onTileClick).toHaveBeenCalledExactlyOnceWith(statue.position, true, 'lobby-npc-3', 'Attack');

          // Reset under the same still cursor: a Shift-click walks again.
          show({ encounterKind: 'zulrah', menuEntrySwaps: controls() });
          hover();
          expect(hoverText()).toBeNull();
          expect(viewportProps.current?.onVoidClick?.(screenPx, false)).toBe(false);
        });

        it('shows the left order again as Shift is released over a still cursor', () => {
          const { hover, screenPx } = fighting(controls(['left', 'Walk here'], ['shift', 'Attack']));
          hover(screenPx, [30, 30]);
          shift(true);
          expect(hoverText()).toBe('Attack Zulrah');
          shift(false);
          expect(hoverText()).toBeNull();
          expect(viewportProps.current?.leftClickType).toBe('yellow');
        });

        it('sets a swap from the Shift right-click menu, and offers none when off', () => {
          const swapper = controls();
          const { openMenu } = fighting(swapper);
          expect(openMenu()).not.toContain('Swap left-click Zulrah ');
          expect(openMenu(true).slice(0, 5)).toEqual([
            'Attack Zulrah',
            'Walk here',
            'Examine Zulrah',
            'Swap left-click Zulrah ',
            'Swap shift-click Zulrah ',
          ]);
          cleanup();
          expect(fighting(undefined).openMenu(true)).toEqual([
            'Attack Zulrah',
            'Walk here',
            'Examine Zulrah',
            'Cancel',
          ]);
        });

        it("leaves the statue alone when its boss's swaps are set", () => {
          const { hover, screenPx, onTileClick, openMenu } = drawing('lobby-npc-3', {
            menuEntrySwaps: controls(['left', 'Walk here'], ['shift', 'Attack']),
          });
          hover(screenPx, [30, 30]);
          expect(hoverText()).toBe('Configure Zulrah');
          expect(viewportProps.current?.onVoidClick?.(screenPx, false)).toBe(true);
          expect(onTileClick).toHaveBeenCalledExactlyOnceWith(expect.anything(), false, 'lobby-npc-3');
          expect(openMenu(true)).toEqual(['Configure Zulrah', 'Walk here', 'Examine Zulrah', 'Cancel']);
          shift(true);
          expect(hoverText()).toBeNull();
          expect(viewportProps.current?.onVoidClick?.(screenPx, false)).toBe(false);
        });
      });

      it('closes an open menu as Explore covers it, and does not bring it back', () => {
        const { openMenu, show } = drawing('lobby-npc-3');
        openMenu();
        show({ lobbyExplore: explore() });
        expect(screen.queryByRole('menuitem')).toBeNull();
        show();
        expect(screen.queryByRole('menuitem')).toBeNull();
      });

      it('is off under Explore', () => {
        const { hover, show } = drawing(LOBBY_BOSS_NPCS[0].actorId);
        hover();
        expect(viewportProps.current?.sceneInputBlocked).toBe(false);
        show({ lobbyExplore: explore() });
        expect(viewportProps.current?.sceneInputBlocked).toBe(true);
        show();
        expect(viewportProps.current?.sceneInputBlocked).toBe(false);
      });
    });

    describe('with Explore open', () => {
      beforeEach(drawSidePanel);
      const layer = () => document.querySelector<HTMLElement>('.lobby-explore-layer');
      const scene = () => document.querySelector<HTMLElement>('.scene-viewport');
      const panel = (name: string) => document.querySelector<HTMLElement>(`[data-tutorial="${name}"]`);

      it('covers the scene, taking its presses, and hands the scene the view only while open', () => {
        sized(1440, 900);
        const open = explore();
        const { rerender } = render(lobbyGrid());
        expect(layer()).toBeNull();
        expect(viewportProps.current?.lobbyExplore).toBeUndefined();

        rerender(lobbyGrid({ lobbyExplore: open }));
        for (const field of ['top', 'left', 'width', 'height', 'transform'] as const)
          expect(layer()?.style[field]).toBe(scene()?.style[field]);
        expect(layer()?.style.pointerEvents).toBe('');
        expect(Number(layer()?.style.zIndex)).toBeGreaterThan(Number(scene()?.style.zIndex));
        expect(exploreProps.current).toMatchObject({ ...open, width: 1440, height: 900, mobile: false, webgl: true });
        expect(viewportProps.current?.lobbyExplore).toBe(EXPLORE_VIEW);

        rerender(lobbyGrid());
        expect(layer()).toBeNull();
        expect(viewportProps.current?.lobbyExplore).toBeUndefined();
      });

      it('never opens outside the lobby, nor while the scene cannot draw', () => {
        const { rerender } = render(lobbyGrid({ lobbyExplore: explore(), encounterKind: 'zulrah' }));
        expect(layer()).toBeNull();
        rerender(lobbyGrid({ lobbyExplore: explore(), graphicsHeld: true }));
        expect(layer()).toBeNull();
        expect(viewportProps.current?.lobbyExplore).toBeUndefined();
      });

      it.each([
        'modern',
        'classic',
        'fixed',
        'mobile',
      ] as const)('takes the whole %s frame and returns the same HUD, scene and camera on close', (clientLayoutMode) => {
        const frame = clientLayoutMode === 'mobile' ? { width: 390, height: 844 } : FIXED_FRAME;
        sized(frame.width, frame.height);
        const props = {
          clientLayoutMode,
          visualTicks: DEFAULT_VISUAL_TICKS_OPTIONS,
          topChrome: { menu: { items: null, pinned: false } } as unknown as ComponentProps<typeof Grid>['topChrome'],
        };
        const { rerender } = render(lobbyGrid(props));
        const viewport = getByLabel('button', 'Open viewport menu');
        const projection = viewportProps.current?.projection3D;
        const before = {
          scene: scene()?.getAttribute('style'),
          size: [viewportProps.current?.width, viewportProps.current?.height, viewportProps.current?.logicalHeight],
          minimap: panel('minimap'),
          minimapStyle: panel('minimap')?.getAttribute('style'),
          panel: panel('game-panel'),
          panelStyle: panel('game-panel')?.getAttribute('style'),
          tools: document.querySelector('.osm-tools'),
          camera: projection?.getCameraState(),
        };
        const visualTicks = document.querySelector('.visual-ticks');
        expect(before.minimap).toBeVisible();
        expect(before.panel).toBeVisible();
        expect(visualTicks).toBeVisible();

        rerender(lobbyGrid({ ...props, lobbyExplore: explore() }));
        expect(exploreProps.current).toMatchObject({ ...frame, mobile: clientLayoutMode === 'mobile' });
        expect(viewportProps.current).toMatchObject(frame);
        expect(viewportProps.current?.logicalHeight).toBeUndefined();
        // Hidden, not unmounted.
        expect(panel('minimap')).toBe(before.minimap);
        expect(before.minimap).not.toBeVisible();
        expect(before.panel).not.toBeVisible();
        expect(visualTicks).not.toBeVisible();
        if (clientLayoutMode === 'mobile') expect(before.tools).not.toBeVisible();
        else expect(topChromeProps.current?.hidden).toBe(true);
        expect(screen.getByRole('dialog', { name: 'Explore encounters' })).toBeVisible();

        rerender(lobbyGrid(props));
        expect({
          scene: scene()?.getAttribute('style'),
          size: [viewportProps.current?.width, viewportProps.current?.height, viewportProps.current?.logicalHeight],
          minimap: panel('minimap'),
          minimapStyle: panel('minimap')?.getAttribute('style'),
          panel: panel('game-panel'),
          panelStyle: panel('game-panel')?.getAttribute('style'),
          tools: document.querySelector('.osm-tools'),
          camera: projection?.getCameraState(),
        }).toEqual(before);
        expect(before.minimap).toBeVisible();
        expect(before.panel).toBeVisible();
        expect(visualTicks).toBeVisible();
        if (clientLayoutMode === 'mobile') expect(before.tools).toBeVisible();
        else expect(topChromeProps.current?.hidden).toBe(false);
        // The same canvas and projection throughout.
        expect(getByLabel('button', 'Open viewport menu')).toBe(viewport);
        expect(viewportProps.current?.projection3D).toBe(projection);
      });

      it('closes on Escape once, and leaves Escape alone when closed', () => {
        const onClose = vi.fn();
        const { rerender } = render(lobbyGrid({ lobbyExplore: explore({ onClose }) }));
        fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
        expect(onClose).toHaveBeenCalledOnce();
        fireEvent.keyUp(document.body, { key: 'Escape', code: 'Escape' });
        rerender(lobbyGrid());
        fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
        expect(onClose).toHaveBeenCalledOnce();
      });

      it('keeps the game’s keys from the side panel and camera, and gives them back on close', () => {
        const store = new GamePanelTabStore('inventory');
        const grid = (props: Partial<ComponentProps<typeof Grid>> = {}) => (
          <GamePanelTabProvider store={store}>
            {lobbyGrid({ onActiveGamePanelTabChange: store.set, ...props })}
          </GamePanelTabProvider>
        );
        const press = (target: Element, key: string) => {
          const allowed = fireEvent.keyDown(target, { key, code: key });
          const held = isKeyHeld(key);
          fireEvent.keyUp(target, { key, code: key });
          return { allowed, held };
        };
        const heard = vi.fn();
        window.addEventListener('keydown', heard);
        try {
          const { rerender } = render(grid({ lobbyExplore: explore() }));
          for (const key of ['F1', 'F5', 'ArrowLeft', ' ', 'Tab']) {
            expect(press(document.body, key), key).toEqual({ allowed: false, held: false });
          }
          expect(store.getSnapshot()).toBe('inventory');
          expect(heard).not.toHaveBeenCalled();

          // Typing in Explore's own search, and the app's chords, go on.
          expect(press(screen.getByRole('textbox', { name: 'Search encounters' }), 'z').allowed).toBe(true);
          fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
          expect(heard).toHaveBeenCalledTimes(2);
          fireEvent.keyUp(document.body, { key: 'k', code: 'KeyK' });

          rerender(grid());
          expect(press(document.body, 'ArrowLeft').held).toBe(true);
          press(document.body, 'F5');
          expect(store.getSnapshot()).not.toBe('inventory');
        } finally {
          window.removeEventListener('keydown', heard);
        }
      });

      describe('and a setup opened from it', () => {
        /** Stands for the setup App draws outside the grid: a control with keys, over App's own Escape. */
        const Setup = ({ onKey, onClose }: { onKey: (key: string) => void; onClose: () => void }) => {
          useEscapeLayer(ESC_PRIORITY.CACHE_EXPLORER + 10, true, onClose);
          return (
            <button type="button" onKeyDown={(event) => onKey(event.key)}>
              Slot
            </button>
          );
        };

        it.each([
          'modern',
          'fixed',
          'mobile',
        ] as const)('leaves the gallery, its view and the hidden HUD as they are in %s', (clientLayoutMode) => {
          const frame = clientLayoutMode === 'mobile' ? { width: 390, height: 844 } : FIXED_FRAME;
          sized(frame.width, frame.height);
          const grid = (configuringKind?: string) =>
            lobbyGrid({ clientLayoutMode, lobbyExplore: explore({ configuringKind }) });
          const { rerender } = render(grid());
          const state = () => ({
            layer: layer(),
            gallery: screen.getByRole('dialog', { name: 'Explore encounters' }),
            scene: scene()?.getAttribute('style'),
            size: [viewportProps.current?.width, viewportProps.current?.height, viewportProps.current?.logicalHeight],
            blocked: viewportProps.current?.sceneInputBlocked,
            minimap: panel('minimap')?.getAttribute('style'),
            panel: panel('game-panel')?.getAttribute('style'),
            camera: viewportProps.current?.projection3D?.getCameraState(),
          });
          const before = state();
          expect(before).toMatchObject({ size: [frame.width, frame.height, undefined], blocked: true });

          for (const kind of ['yama_p3', 'yama_p3_bloodied', undefined]) {
            rerender(grid(kind));
            expect(exploreProps.current?.configuringKind).toBe(kind);
            expect(viewportProps.current?.lobbyExplore).toBe(EXPLORE_VIEW);
            expect(state()).toEqual(before);
            expect(state().gallery).toBe(before.gallery);
            expect(panel('game-panel')).not.toBeVisible();
          }
        });

        it('leaves Escape to the setup, then takes the next one', () => {
          const onClose = vi.fn();
          const closeSetup = vi.fn();
          const page = (configuringKind?: string) => (
            <>
              {lobbyGrid({ lobbyExplore: explore({ onClose, configuringKind }) })}
              {configuringKind && <Setup onKey={vi.fn()} onClose={closeSetup} />}
            </>
          );
          const pressEscape = () => {
            fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
            fireEvent.keyUp(document.body, { key: 'Escape', code: 'Escape' });
          };
          const { rerender } = render(page('zulrah'));
          pressEscape();
          expect(closeSetup).toHaveBeenCalledOnce();
          expect(onClose).not.toHaveBeenCalled();
          rerender(page());
          pressEscape();
          expect(closeSetup).toHaveBeenCalledOnce();
          expect(onClose).toHaveBeenCalledOnce();
        });

        it('gives the setup its keys, and still none to the side panel behind', () => {
          const store = new GamePanelTabStore('inventory');
          const onKey = vi.fn();
          const page = (configuringKind?: string) => (
            <GamePanelTabProvider store={store}>
              {lobbyGrid({ onActiveGamePanelTabChange: store.set, lobbyExplore: explore({ configuringKind }) })}
              <Setup onKey={onKey} onClose={vi.fn()} />
            </GamePanelTabProvider>
          );
          const { rerender } = render(page('zulrah'));
          const slot = getByLabel('button', 'Slot');
          for (const key of ['ArrowDown', 'Enter', 'F5']) {
            // Only the tab's own key is spent: an arrow still scrolls and Enter still presses.
            expect(fireEvent.keyDown(slot, { key, code: key }), key).toBe(key !== 'F5');
            expect(onKey).toHaveBeenLastCalledWith(key);
            fireEvent.keyUp(slot, { key, code: key });
          }
          fireEvent.keyDown(document.body, { key: 'F5', code: 'F5' });
          fireEvent.keyUp(document.body, { key: 'F5', code: 'F5' });
          expect(store.getSnapshot()).toBe('inventory');

          rerender(page());
          onKey.mockClear();
          expect(fireEvent.keyDown(slot, { key: 'ArrowDown', code: 'ArrowDown' })).toBe(false);
          expect(onKey).not.toHaveBeenCalled();
        });

        it('keeps Alt+wheel over the setup from the panels behind', () => {
          const page = (
            <>
              {lobbyGrid({ lobbyExplore: explore({ configuringKind: 'zulrah' }) })}
              <Setup onKey={vi.fn()} onClose={vi.fn()} />
            </>
          );
          render(page);
          const heard = vi.fn();
          window.addEventListener('wheel', heard);
          try {
            const slot = getByLabel('button', 'Slot');
            const altWheel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
            Object.defineProperty(altWheel, 'altKey', { value: true });
            expect(fireEvent(slot, altWheel)).toBe(false);
            expect(heard).not.toHaveBeenCalled();
            // The setup still scrolls.
            expect(fireEvent.wheel(slot, { deltaY: 100 })).toBe(true);
            expect(heard).toHaveBeenCalledOnce();
          } finally {
            window.removeEventListener('wheel', heard);
          }
        });
      });

      it('keeps a middle drag and Alt+wheel over it from the camera and panels behind', () => {
        render(lobbyGrid({ lobbyExplore: explore() }));
        const target = getByLabel('button', 'Webs');
        const heard = vi.fn();
        window.addEventListener('mousemove', heard);
        window.addEventListener('wheel', heard);
        try {
          for (const buttons of [4, 8, 16]) fireEvent.mouseMove(target, { buttons });
          const altWheel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
          // happy-dom's WheelEvent drops modifier flags from its init dict.
          Object.defineProperty(altWheel, 'altKey', { value: true });
          expect(fireEvent(target, altWheel)).toBe(false);
          expect(heard).not.toHaveBeenCalled();
          fireEvent.mouseMove(target, { buttons: 0 });
          fireEvent.wheel(target, { deltaY: 100 });
          expect(heard).toHaveBeenCalledTimes(2);
        } finally {
          window.removeEventListener('mousemove', heard);
          window.removeEventListener('wheel', heard);
        }
        // The browser's menu stays off the gallery, but a text field keeps its own.
        expect(fireEvent.contextMenu(target)).toBe(false);
        expect(fireEvent.contextMenu(screen.getByRole('textbox', { name: 'Search encounters' }))).toBe(true);
      });
    });
  });
});

describe("Grid's helpers", () => {
  describe('getSceneBuilderLifecycleKey', () => {
    it('changes for same-encounter reloads', () => {
      expect(getSceneBuilderLifecycleKey('yama_p3', 1)).not.toBe(getSceneBuilderLifecycleKey('yama_p3', 2));
    });

    it('keeps variants distinct from the base encounter', () => {
      expect(getSceneBuilderLifecycleKey('yama_p3', 1)).not.toBe(getSceneBuilderLifecycleKey('yama_p3_divine', 1));
    });
  });

  describe('getEncounterMapFootprint', () => {
    it("returns the base encounter's own map square", () => {
      expect(getEncounterMapFootprint('yama_p3')?.origin).toEqual({ x: 23, y: 157 });
    });

    it('resolves variant kinds through their parent descriptor, to the same footprint', () => {
      expect(getEncounterMapFootprint('yama_p3_divine')).toBe(getEncounterMapFootprint('yama_p3'));
    });

    it('is undefined for a kind with no descriptor', () => {
      expect(getEncounterMapFootprint('not_an_encounter')).toBeUndefined();
    });
  });

  // Zuk's static Ancestral Glyph: the Inferno render config excludes it from the rendered scene
  // because the wave respawns it as a moving NPC, so hover, left click and the right-click
  // menu must not offer it either. Fixture geometry mirrors the real Inferno cache locs.
  const ZUK_GLYPH_LOC_ID = 30338;

  function makeLocType(overrides: Partial<LocType> = {}): LocType {
    return { name: 'Object', isInteractive: 1, actions: ['Examine'], sizeX: 1, sizeY: 1, ...overrides } as LocType;
  }

  function makeLoc(x: number, y: number, id: number, locType: LocType, rotation = 0): LocWithType {
    return {
      location: { id, localX: x, localY: y, level: 0, type: 10, rotation },
      locType,
      modelType: LocModelType.NORMAL,
      mapSquareOffset: { x: 0, y: 0 },
      terrainHeightPlanes: [],
      terrainContextOrigin: { x: 0, y: 0 },
    };
  }

  function makeLocLoader(locTypesById: Record<number, LocType> = {}): LocModelLoader {
    return { loadLocType: vi.fn((id: number) => locTypesById[id]) } as unknown as LocModelLoader;
  }

  /** Vertical ray down through (x, y), the shape the viewport pickers cast. */
  function downRay(x: number, y: number): Ray3D {
    return { origin: { x, y, z: 10 }, direction: { x: 0, y: 0, z: -1 } };
  }

  /** The exact composition Grid's `interactionLocs` memo feeds to hover/click/menu. */
  function zukInteractionLocs(locs: ReadonlyArray<LocWithType>, loader = makeLocLoader()): LocWithType[] {
    return resolveEffectiveLocs(locs, resolveEncounterLocRenderOptions(getEncounterRenderConfig('inferno')), loader);
  }

  function menuEntries(locs: ReadonlyArray<LocWithType>, ray: Ray3D, tile: Coordinate) {
    const menu = buildViewportContextMenu({ tile, entityContext: { locs: [...locs] }, ray, onTileClick: vi.fn() });
    return menu?.entries ?? [];
  }

  describe('interaction scenery — encounter render exclusions', () => {
    const glyph = makeLoc(30, 51, ZUK_GLYPH_LOC_ID, makeLocType({ name: 'Ancestral glyph', sizeX: 6, sizeY: 3 }), 3);
    const caveExit = makeLoc(29, 13, 30283, makeLocType({ name: 'Cave exit', sizeX: 5, sizeY: 4, actions: ['Enter'] }));
    const arenaClutter = makeLoc(30, 30, 30300, makeLocType({ name: 'Rubble' }));
    const rawLocs = [glyph, caveExit, arenaClutter];

    // Inside the glyph's rotated 3x6 footprint at (30, 51); the exit ray hits (29, 13)+5x4.
    const GLYPH_RAY = downRay(31.5, 53.5);
    const EXIT_RAY = downRay(30.5, 14.5);

    it("expands Zuk's map-square offsets into the same bounds the renderer filters by", () => {
      const options = resolveEncounterLocRenderOptions(getEncounterRenderConfig('inferno'));
      expect(options?.bounds).toEqual({ minX: -64, maxX: 127, minY: -64, maxY: 127 });
      expect(options?.marginTiles).toBe(0);
      expect(options?.excludedLocs).toContainEqual({ localX: 30, localY: 51, locId: ZUK_GLYPH_LOC_ID });
    });

    it('passes a declared filter through when the encounter spans only the center square', () => {
      const declared = { bounds: null, levels: [0] };
      expect(resolveEncounterLocRenderOptions({ locRender: declared })).toBe(declared);
      expect(resolveEncounterLocRenderOptions(undefined)).toBeUndefined();
    });

    it('drops the excluded glyph and arena clutter from interaction while ordinary scenery survives', () => {
      const resolved = zukInteractionLocs(rawLocs);
      expect(resolved.map((entry) => entry.location.id)).toEqual([30283]);

      // Fixture guard: against the RAW cache list the same ray and menu do surface the
      // glyph (the phantom bug), so the misses below are the filter's doing, not a misaim.
      expect(rayFindInteractiveLoc(GLYPH_RAY, rawLocs)?.name).toBe('Ancestral glyph');
      expect(menuEntries(rawLocs, GLYPH_RAY, [31, 53]).map((entry) => entry.target)).toContain('Ancestral glyph');

      // Hover tooltip and left-click pick over the glyph footprint find nothing...
      expect(rayFindInteractiveLoc(GLYPH_RAY, resolved)).toBeNull();
      expect(rayFindInteractiveLocWithCoord(GLYPH_RAY, resolved)).toBeNull();
      expect(menuEntries(resolved, GLYPH_RAY, [31, 53]).map((entry) => entry.target)).not.toContain('Ancestral glyph');

      // ...while the ordinary cave exit still hovers, picks and lists its cache ops.
      expect(rayFindInteractiveLoc(EXIT_RAY, resolved)?.name).toBe('Cave exit');
      expect(rayFindInteractiveLocWithCoord(EXIT_RAY, resolved)?.coord).toEqual([29, 13]);
      const exitMenu = menuEntries(resolved, EXIT_RAY, [30, 14]);
      expect(exitMenu.map((entry) => entry.target)).toContain('Cave exit');
      expect(exitMenu.map((entry) => entry.action)).toContain('Enter');
    });

    it('leaves the alcove walls to the scene controller, sparing the same id elsewhere', () => {
      // The six prison walls and the glyph change on wave 69, so the static scene (and so interaction)
      // leaves exactly those LOCs out; another 30324 elsewhere in the square stays.
      const sourceWall = makeLoc(27, 54, 30324, makeLocType({ name: 'Prison wall', sizeY: 3 }));
      const otherWall = makeLoc(20, 54, 30324, makeLocType({ name: 'Prison wall', sizeY: 3 }));
      const resolved = zukInteractionLocs([sourceWall, otherWall]);
      expect(resolved.map((entry) => [entry.location.localX, entry.location.localY])).toEqual([[20, 54]]);
    });
  });

  describe('interaction scenery — single-square encounters keep their own loc filter', () => {
    afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

    it("clips Yama's scenery to its arena plus the default margin, not the whole map square", () => {
      // Yama declares no loc filter, so the default clip follows the installed arena (its baked bounds).
      setArenaConfig({
        bounds: { minX: 17, maxX: 44, minY: 1, maxY: 40, width: 28, height: 40 },
        walkableTiles: null,
        collisionMap: null,
      });
      const options = resolveEncounterLocRenderOptions(getEncounterRenderConfig('yama_p3'));
      expect(options).toBeUndefined();
      const nearArena = makeLoc(47, 20, 1, makeLocType({ name: 'Near' }));
      const beyondMargin = makeLoc(55, 20, 2, makeLocType({ name: 'Beyond' }));
      const northOfMargin = makeLoc(30, 50, 3, makeLocType({ name: 'North' }));
      const resolved = resolveEffectiveLocs([nearArena, beyondMargin, northOfMargin], options, makeLocLoader());
      expect(resolved.map((entry) => entry.location.id)).toEqual([1]);
    });

    it("keeps Sol Heredit's authored full-square filter as it is", () => {
      expect(resolveEncounterLocRenderOptions(getEncounterRenderConfig('sol_heredit'))).toBe(
        SOL_HEREDIT_RENDER_CONFIG.locRender,
      );
    });

    it("keeps Great Olm's anteroom scenery rendered while disabling its non-functional clickboxes and barrier fallback", () => {
      const config = getEncounterRenderConfig('great_olm');
      const locInteractions = getEncounterLocInteractions('great_olm');
      const barrier = makeLoc(
        31,
        33,
        29879,
        makeLocType({ name: 'Mystical barrier', sizeX: 4, sizeY: 1, actions: ['Pass', 'Quick-pass'] }),
        2,
      );
      const rope = makeLoc(32, 22, 29996, makeLocType({ name: 'Rope', sizeX: 1, sizeY: 3, actions: ['Climb-up'] }), 2);
      const chest = makeLoc(
        28,
        31,
        29769,
        makeLocType({ name: 'Tiny storage unit', actions: ['Private', 'Build'] }),
        2,
      );
      const steps = makeLoc(31, 59, 29778, makeLocType({ name: 'Steps', sizeX: 2, sizeY: 3, actions: ['Climb'] }), 2);
      const rendered = [barrier, rope, chest, steps];

      // All four remain in rendered static scenery; none leaks into fallback cache-LOC interaction.
      const filtered = filterInteractiveSceneryLocs(rendered, new Set(), config?.nonInteractiveLocIds, locInteractions);
      expect(filtered).toEqual([]);
    });
  });
});

describe("Grid's replay providers", () => {
  const LIVE_PRESENTATION = {
    armedSpell: 'Ice Barrage',
    inputPresentation: {
      subscribe: () => () => {},
      getRevision: () => 0,
      resolve: () => expect.fail('Nothing is resolved here'),
      getTargetTile: () => [32, 37] as [number, number],
      getStartPositionPreparation: () => null,
    },
    targetTile: [32, 37] as [number, number],
  };

  describe('resolveInputPresentationForDisplay', () => {
    it('preserves live input presentation during live play', () => {
      expect(resolveInputPresentationForDisplay(false, LIVE_PRESENTATION)).toBe(LIVE_PRESENTATION);
    });

    it('isolates a replay from live input presentation', () => {
      expect(resolveInputPresentationForDisplay(true, LIVE_PRESENTATION)).toEqual({
        armedSpell: null,
        inputPresentation: undefined,
        targetTile: null,
      });
    });
  });

  describe('replayNpcHighlightResolver', () => {
    const outline: SceneNpcHighlight = { npcName: 'Axe', npcTypeId: 1, mode: 'trueTile', color: '#ffffff' };
    const DECLARED = [outline];
    const NONE: SceneNpcHighlight[] = [];
    const mechanics = (axes: boolean) => ({ mechanicsConfig: { infiniteHealth: false, axes } });

    it('rebuilds the list only when the frame declares another, and starts afresh for other highlights', () => {
      const declare = vi.fn((options: Readonly<Partial<MechanicsConfig>>) => (options.axes ? DECLARED : NONE));
      const withDeclared = vi.fn((declared: readonly SceneNpcHighlight[]) => [...declared]);
      const resolve = replayNpcHighlightResolver(declare, withDeclared);
      const frame = mechanics(true);
      const drawn = resolve(frame);
      expect(drawn).toEqual(DECLARED);
      for (let rendered = 0; rendered < 5; rendered++) expect(resolve(frame)).toBe(drawn);
      expect(declare).toHaveBeenCalledOnce();
      // The next tick's own copy of the same options, then a frame recorded with them off, and back.
      expect(resolve(mechanics(true))).toBe(drawn);
      expect(withDeclared).toHaveBeenCalledOnce();
      expect(resolve(mechanics(false))).toEqual([]);
      expect(resolve(frame)).toEqual(DECLARED);
      // GridProviders makes a new one when the player's or the recorder's highlights change.
      const own = { ...outline, npcTypeId: 2 };
      expect(replayNpcHighlightResolver(declare, (declared) => [own, ...declared])(frame)).toEqual([own, outline]);
    });
  });

  describe('resolveFightStartCountdownForDisplay', () => {
    it('passes the live countdown through during live play', () => {
      expect(resolveFightStartCountdownForDisplay(false, 'holding')).toBe('holding');
      expect(resolveFightStartCountdownForDisplay(false, 'released')).toBe('released');
      expect(resolveFightStartCountdownForDisplay(false, null)).toBeUndefined();
    });

    it('withholds it from replay and training frames', () => {
      expect(resolveFightStartCountdownForDisplay(true, 'holding')).toBeUndefined();
      expect(resolveFightStartCountdownForDisplay(true, 'released')).toBeUndefined();
    });
  });

  describe('resolveDisplayLayers', () => {
    const frame = (tick: number) => ({
      state: { currentTick: tick } as SimulationState,
      events: [{ eventId: tick, tick, type: 'x' }] as GameEvent[],
    });
    const live = frame(30);

    it('shows the live fight everywhere during live play', () => {
      expect(resolveDisplayLayers(live, null)).toEqual({ hud: live, scene: live });
    });

    it("gives a training frame to the scene alone: inventory, equipment and the HUD's timeline stay live", () => {
      const shown = frame(19);
      expect(resolveDisplayLayers(live, shown)).toEqual({ hud: live, scene: shown });
    });
  });

  describe('presentationTimelineKey', () => {
    const base = { encounterKind: 'yama_p3', sceneLoadId: 2, engineId: 3, attempt: 4, shown: 'live' } as const;

    it('changes with each real attempt, so a same-tick replacement is a discontinuity', () => {
      expect(presentationTimelineKey(base)).not.toBe(presentationTimelineKey({ ...base, attempt: 5 }));
    });

    it('separates the live fight, a replay and a training frame', () => {
      const keys = new Set(
        (['live', 'replay', 'training-frame'] as const).map((shown) => presentationTimelineKey({ ...base, shown })),
      );
      expect(keys.size).toBe(3);
    });
  });
});
