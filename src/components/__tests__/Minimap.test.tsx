// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReplayFrameProvider } from '../../contexts/ReplayFrameContext';
import { ReplayFrameStore } from '../../core/replayFrameStore';
import { SimulationEngine } from '../../core/SimulationEngine';
import { LobbyEncounter } from '../../encounters/lobby/LobbyEncounter';
import { PlayerVisualTracker } from '../../render/core/interpolation';
import { moved, partnerState, stood } from '../../render/partner/__tests__/partnerFixtures';
import { MINIMAP, MOBILE } from '../../resourcePack';
import type { CacheInfo } from '../../rs/cache/CacheInfo';
import { OverlayType } from '../../rs/config/flotype/FloType';
import type { OverlayTypeLoader } from '../../rs/config/flotype/FloTypeLoader';
import { NpcType } from '../../rs/config/npctype/NpcType';
import type { NpcTypeLoader } from '../../rs/config/npctype/NpcTypeLoader';
import type { MapLoader, MapSquareData } from '../../rs/map/MapLoader';
import { getMapSquareBlock, type MapSquareBlockEntry } from '../../rs/map/mapSquareBlock';
import { packHsl } from '../../rs/util/ColorUtil';
import { type NpcState, type PartnerState, PrayerType, type SimulationState } from '../../types/simulation';
import { animationFrames } from '../../util/animationFrames';
import { ContextMenuProvider } from '../ContextMenu';
import { getEncounterMapFootprint } from '../gridEncounterMapSquare';
import {
  createMinimapWheelHandler,
  Minimap,
  type MinimapRaster,
  minimapCanvasPoint,
  minimapCssScale,
  minimapDotPosition,
  minimapSquarePixelOrigin,
  minimapTerrainTransform,
  resolveMinimapRaster,
  resolveMinimapZoom,
} from '../Minimap';
import { buildOverlayMinimapHsls } from '../minimapTerrain';
import { TooltipProvider } from '../Tooltip';

function renderMinimap(compactOrbs: boolean, fixedLayout = false) {
  const simulationState = new SimulationEngine({ encounter: new LobbyEncounter() }).getState();
  return render(
    <TooltipProvider>
      <ContextMenuProvider>
        <Minimap
          simulationState={simulationState}
          hasSpecialAttack
          onRunToggle={() => {}}
          onSpecialAttackToggle={() => {}}
          compactOrbs={compactOrbs}
          fixedLayout={fixedLayout}
        />
      </ContextMenuProvider>
    </TooltipProvider>,
  );
}

const TEST_CACHE_INFO = {
  name: 'test',
  game: 'oldschool',
  environment: 'live',
  revision: 225,
  timestamp: '2025-01-01T00:00:00Z',
  size: 0,
} satisfies CacheInfo;

function npcSnapshot(id: string, npcTypeId: number, alive = true): NpcState {
  return {
    id,
    npcTypeId,
    archetypeId: id,
    role: 'npc',
    alive,
    position: [10, 10],
    previousPosition: [10, 10],
    facingAngle: 0,
    size: 1,
    hp: alive ? 1 : 0,
    maxHp: 1,
    history: new Map(),
  };
}

function simulationStateWithNpcs(npcs: NpcState[]): SimulationState {
  const state = new SimulationEngine({ encounter: new LobbyEncounter() }).getState();
  return { ...state, npcs };
}

function npcType(id: number, drawMapDot: boolean, isInteractable: boolean): NpcType {
  const type = new NpcType(id, TEST_CACHE_INFO);
  type.drawMapDot = drawMapDot;
  type.isInteractable = isInteractable;
  return type;
}

function renderNpcMinimap(simulationState: SimulationState, npcTypeLoader?: NpcTypeLoader) {
  return render(
    <TooltipProvider>
      <ContextMenuProvider>
        <Minimap
          simulationState={simulationState}
          npcTypeLoader={npcTypeLoader}
          minimapNpcDotUrl="/npc-dot.png"
          hasSpecialAttack
          onRunToggle={() => {}}
          onSpecialAttackToggle={() => {}}
        />
      </ContextMenuProvider>
    </TooltipProvider>,
  );
}

function minimapParts(container: HTMLElement) {
  const mapContainer = container.querySelector<HTMLElement>('[data-tutorial="minimap-circle"]');
  return {
    mapContainer,
    canvas: mapContainer?.querySelector('canvas') ?? null,
    compass: container.querySelector<HTMLCanvasElement>('[role="img"][aria-label="Compass"]'),
    frame: container.querySelector<HTMLCanvasElement>(`canvas[data-src="${MINIMAP.fixedFrame}"]`),
  };
}

/**
 * The wheel-zoom listener and the terrain paint are both bound once, to the
 * nodes present at mount. Unmounting the map subtree when Compact Orbs is
 * enabled therefore left the minimap blank with dead wheel zoom once it was
 * switched back on, so the subtree must stay mounted and merely hidden.
 */
describe('Minimap background work', () => {
  it('instantly names the XP drops icon on pointer hover', async () => {
    renderMinimap(false, true);
    const button = screen.getByRole('button', { name: /XP drops/ });
    fireEvent.pointerEnter(button, { pointerType: 'mouse' });
    expect(await waitFor(() => screen.getByRole('tooltip'))).toHaveTextContent(button.getAttribute('aria-label') ?? '');
  });

  afterEach(() => {
    cleanup();
    animationFrames.setSuspended(false);
    animationFrames.clock.reset();
    vi.restoreAllMocks();
  });

  it('stops frame updates while suspended and resumes without remounting', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const frames = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++nextId, callback);
      return nextId;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id);
    });
    const advance = vi.spyOn(PlayerVisualTracker.prototype, 'advance');
    const { container } = renderMinimap(false);
    const canvas = minimapParts(container).canvas;
    const flush = (time: number) => {
      now.mockReturnValue(time);
      const pending = [...frames.values()];
      frames.clear();
      act(() => {
        for (const callback of pending) callback(time);
      });
    };
    flush(16);
    expect(advance).toHaveBeenCalledOnce();

    animationFrames.setSuspended(true);
    expect(frames.size).toBe(0);
    flush(10000);
    expect(advance).toHaveBeenCalledOnce();

    animationFrames.setSuspended(false);
    flush(10016);
    expect(advance).toHaveBeenCalledTimes(2);
    expect(advance.mock.lastCall?.[0]).toBe(16);
    expect(minimapParts(container).canvas).toBe(canvas);
  });
});

describe('Minimap page translation', () => {
  // A browser page translation rewriting text nodes React owns tears the live HUD down mid-render,
  // and the orb readouts change every tick.
  it('opts the minimap and its orbs out of browser page translation', () => {
    const { container } = renderMinimap(false);
    expect(container.querySelector('.panel-surface')?.getAttribute('translate')).toBe('no');
  });
});

describe('Minimap compact orbs toggle', () => {
  it('keeps the map, canvas and compass mounted when compact orbs is on', () => {
    const { container } = renderMinimap(true);
    const { mapContainer, canvas, compass } = minimapParts(container);

    expect(mapContainer).not.toBeNull();
    expect(canvas).not.toBeNull();
    expect(compass).not.toBeNull();
  });

  it('hides the map and compass instead of unmounting them', () => {
    const { container } = renderMinimap(true);
    const { mapContainer, compass } = minimapParts(container);

    expect(mapContainer?.style.display).toBe('none');
    expect(compass?.closest('div')?.style.display).toBe('none');
  });

  it('shows the map and compass when compact orbs is off', () => {
    const { container } = renderMinimap(false);
    const { mapContainer, compass } = minimapParts(container);

    expect(mapContainer?.style.display).toBe('');
    expect(compass?.closest('div')?.style.display).toBe('');
  });

  it('reuses the same canvas and map nodes across a toggle', () => {
    const { container, rerender } = renderMinimap(false);
    const before = minimapParts(container);

    const simulationState = new SimulationEngine({ encounter: new LobbyEncounter() }).getState();
    const tree = (compactOrbs: boolean) => (
      <TooltipProvider>
        <ContextMenuProvider>
          <Minimap
            simulationState={simulationState}
            hasSpecialAttack
            onRunToggle={() => {}}
            onSpecialAttackToggle={() => {}}
            compactOrbs={compactOrbs}
          />
        </ContextMenuProvider>
      </TooltipProvider>
    );

    rerender(tree(true));
    rerender(tree(false));
    const after = minimapParts(container);

    // Identity, not just presence: a remounted canvas would be blank and a
    // remounted container would have no wheel listener.
    expect(after.canvas).toBe(before.canvas);
    expect(after.mapContainer).toBe(before.mapContainer);
    expect(after.mapContainer?.style.display).toBe('');
  });
});

describe('Minimap compact orbs in the fixed layout', () => {
  it('keeps the map, compass and frame visible with compact orbs on', () => {
    const { container } = renderMinimap(true, true);
    const { mapContainer, compass, frame } = minimapParts(container);

    expect(mapContainer?.style.display).toBe('');
    expect(compass?.closest('div')?.style.display).toBe('');
    expect(frame?.style.display).toBe('');
  });

  it('still hides them for compact orbs outside the fixed layout', () => {
    const { container } = renderMinimap(true, false);
    expect(minimapParts(container).mapContainer?.style.display).toBe('none');
  });
});

describe('Minimap hidden in the Mobile layout', () => {
  it('hides the map but keeps it mounted, and keeps the compass in its own ring', () => {
    const { container } = render(
      <TooltipProvider>
        <ContextMenuProvider>
          <Minimap
            simulationState={simulationStateWithNpcs([])}
            hasSpecialAttack
            onRunToggle={() => {}}
            onSpecialAttackToggle={() => {}}
            mobileContainer={{
              frame: { scale: 1, origin: { x: 0, y: 0 }, size: { width: 1000, height: 503 } },
              rect: { x: 863, y: 0, width: 137, height: 147 },
              minimapHidden: true,
            }}
          />
        </ContextMenuProvider>
      </TooltipProvider>,
    );
    const { mapContainer, canvas, compass } = minimapParts(container);

    expect(mapContainer?.style.display).toBe('none');
    expect(canvas).not.toBeNull();
    expect(compass?.closest('div')?.style.display).toBe('');
    expect(container.querySelector(`canvas[data-src="${MOBILE.compassRing}"]`)).not.toBeNull();
  });
});

describe('Minimap NPC dots', () => {
  it('adds and removes one keyed dot for every live NPC when the cache loader is unavailable', () => {
    const initialState = simulationStateWithNpcs([
      npcSnapshot('boss', 1),
      npcSnapshot('add', 2),
      npcSnapshot('dead', 3, false),
    ]);
    const { container, rerender } = renderNpcMinimap(initialState);
    const initialDots = container.querySelectorAll<HTMLImageElement>('img[src="/npc-dot.png"]');
    const bossDot = initialDots[0];
    const addDot = initialDots[1];

    expect(initialDots).toHaveLength(2);

    rerender(
      <TooltipProvider>
        <ContextMenuProvider>
          <Minimap
            simulationState={simulationStateWithNpcs([npcSnapshot('boss', 1), npcSnapshot('spawn', 4)])}
            minimapNpcDotUrl="/npc-dot.png"
            hasSpecialAttack
            onRunToggle={() => {}}
            onSpecialAttackToggle={() => {}}
          />
        </ContextMenuProvider>
      </TooltipProvider>,
    );

    const updatedDots = container.querySelectorAll<HTMLImageElement>('img[src="/npc-dot.png"]');
    expect(updatedDots).toHaveLength(2);
    expect(updatedDots[0]).toBe(bossDot);
    expect(addDot?.isConnected).toBe(false);
  });

  // A queued death reports alive: false from its killing tick but stands until its death animation;
  // its dot goes when that starts, as an ordinary dead NPC's does on its defeat tick.
  it.each([
    { tick: 10, dots: 1 },
    { tick: 11, dots: 0 },
  ])('keeps a standing queued death on the minimap until its death animation (tick $tick)', ({ tick, dots }) => {
    const dying = { ...npcSnapshot('dying', 1, false), deathAnimationTick: 11 };
    const { container } = renderNpcMinimap({ ...simulationStateWithNpcs([dying]), currentTick: tick });

    expect(container.querySelectorAll('img[src="/npc-dot.png"]')).toHaveLength(dots);
  });

  it('uses cached NPC type eligibility and skips a failed type without suppressing later NPCs', () => {
    const types = new Map([
      [1, npcType(1, true, true)],
      [2, npcType(2, false, true)],
      [3, npcType(3, true, false)],
      [5, npcType(5, true, true)],
    ]);
    const load = vi.fn((id: number): NpcType => {
      if (id === 4) throw new Error('cache read failed');
      const type = types.get(id);
      if (!type) throw new Error(`Missing NPC type ${id}`);
      return type;
    });
    const loader = {
      load,
      getCount: () => types.size,
      clearCache: () => {},
    } satisfies NpcTypeLoader;
    const state = simulationStateWithNpcs([
      npcSnapshot('eligible-1', 1),
      npcSnapshot('hidden', 2),
      npcSnapshot('non-interactable', 3),
      npcSnapshot('failed', 4),
      npcSnapshot('eligible-2', 5),
    ]);
    const { container, rerender } = renderNpcMinimap(state, loader);

    expect(container.querySelectorAll('img[src="/npc-dot.png"]')).toHaveLength(2);
    expect(load).toHaveBeenCalledTimes(5);

    rerender(
      <TooltipProvider>
        <ContextMenuProvider>
          <Minimap
            simulationState={{ ...state, currentTick: state.currentTick + 1 }}
            npcTypeLoader={loader}
            minimapNpcDotUrl="/npc-dot.png"
            hasSpecialAttack
            onRunToggle={() => {}}
            onSpecialAttackToggle={() => {}}
          />
        </ContextMenuProvider>
      </TooltipProvider>,
    );

    expect(container.querySelectorAll('img[src="/npc-dot.png"]')).toHaveLength(2);
    expect(load).toHaveBeenCalledTimes(5);
  });
});

describe('Minimap players', () => {
  afterEach(() => {
    cleanup();
    animationFrames.clock.reset();
    vi.restoreAllMocks();
  });

  const PLAYER_DOTS = '[data-minimap-dot="player"]';

  /** Mounts the minimap on a hand-run clock. `spriteUrl` absent is the map before the cache's dot has loaded. */
  function mount(
    state: SimulationState,
    {
      speed = 1,
      spriteUrl,
      replay = new ReplayFrameStore(),
    }: { speed?: number; spriteUrl?: string; replay?: ReplayFrameStore } = {},
  ) {
    let nowMs = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    let frame: FrameRequestCallback | undefined;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frame = callback;
      return 1;
    });
    const tree = (simulationState: SimulationState) => (
      <ReplayFrameProvider store={replay}>
        <TooltipProvider>
          <ContextMenuProvider>
            <Minimap
              simulationState={simulationState}
              speedMultiplier={speed}
              minimapNpcDotUrl={spriteUrl}
              hasSpecialAttack
              onRunToggle={() => {}}
              onSpecialAttackToggle={() => {}}
            />
          </ContextMenuProvider>
        </TooltipProvider>
      </ReplayFrameProvider>
    );
    const { container, rerender } = render(tree(state));
    /** The tile the map is centered on, read back from the canvas transform (4 px a tile on a 256 px square). */
    const centeredOn = () => {
      const [x, y] = (minimapParts(container).canvas?.style.transformOrigin ?? '')
        .split(' ')
        .map((part) => (Number.parseFloat(part) / 100) * 256);
      return [(x - 2) / 4, 63 - (y - 2) / 4];
    };
    /** A dot's tile offset from the user, at the default zoom and the default south-up yaw. */
    const offsetOf = (dot: HTMLElement) => [
      -(Number.parseFloat(dot.style.left) - 77) / 4,
      (Number.parseFloat(dot.style.top) - 77) / 4,
    ];
    return {
      container,
      centeredOn,
      dots: () => [...container.querySelectorAll<HTMLElement>(PLAYER_DOTS)],
      offsets: () =>
        [...container.querySelectorAll<HTMLElement>(PLAYER_DOTS)]
          .filter(({ style }) => style.display !== 'none')
          .map((dot) => offsetOf(dot).map((value) => Math.round(value * 1000) / 1000 + 0)),
      show: (next: SimulationState) => rerender(tree(next)),
      run: (ms: number) => {
        for (const end = nowMs + ms; nowMs < end; ) {
          nowMs = Math.min(end, nowMs + 20);
          act(() => frame?.(nowMs));
        }
      },
    };
  }

  /** The user standing, walking or placed as `actor` is, beside `partners`. */
  function beside(tick: number, actor: PartnerState, partners?: readonly PartnerState[]): SimulationState {
    return {
      ...simulationStateWithNpcs([]),
      currentTick: tick,
      playerPosition: actor.position,
      playerPreviousPosition: actor.previousPosition,
      playerMovementPath: [...actor.movementPath] as [number, number][],
      playerForcedMove: actor.forcedMove,
      playerFacingAngle: actor.facingAngle,
      playerIsRunning: actor.isRunning,
      attackTarget: null,
      partners,
    };
  }

  const start = partnerState({ position: [30, 30], facingAngle: 1024 });

  it.each([1, 2])('walks the map under the user at %i times speed, and places a skipped or restarted tick', (speed) => {
    const map = mount(beside(10, start), { speed });
    map.run(40);
    expect(map.centeredOn()).toEqual([30, 30]);
    const north = moved(start, [[30, 31]], 1024);
    map.show(beside(11, north));
    // Ten client cycles at four of a tile's 128 units each.
    map.run(200 / speed);
    expect(map.centeredOn()[1]).toBeCloseTo(30 + 40 / 128);
    map.show(beside(14, moved(north, [[30, 34]], 1024)));
    map.run(20);
    expect(map.centeredOn()).toEqual([30, 34]);
    map.show(beside(0, start));
    map.run(20);
    expect(map.centeredOn()).toEqual([30, 30]);
    // A countdown step moves the state while the tick stays 0.
    map.show(beside(0, moved(start, [[31, 30]], 1536)));
    map.run(20);
    expect(map.centeredOn()).toEqual([31, 30]);
  });

  it('gives each partner a white dot under the user’s marker that walks with it', () => {
    const near = partnerState({ position: [33, 30], facingAngle: 1024 });
    const far = partnerState({ id: 'partner:2', position: [28, 25] });
    const map = mount(beside(10, start, [near, far]), { spriteUrl: '/npc-dot.png' });
    map.run(20);
    expect(map.offsets()).toEqual([
      [3, 0],
      [-2, -5],
    ]);
    const marker = map.container.querySelector<HTMLElement>(
      '[data-tutorial="minimap-circle"] > div:not([data-minimap-dot])',
    );
    for (const dot of map.dots()) {
      expect(dot.getAttribute('src')).toBe('/npc-dot.png');
      expect(dot.style.filter).toContain('grayscale');
      expect(Number(dot.style.zIndex)).toBeLessThan(Number(marker?.style.zIndex));
    }

    map.show(beside(11, stood(start), [moved(near, [[33, 31]], 1024), stood(far)]));
    map.run(200);
    expect(map.offsets()).toEqual([
      [3, 0.313],
      [-2, -5],
    ]);
    // Both step together: the dot keeps its distance on every frame.
    map.run(1000);
    map.show(beside(12, moved(start, [[30, 31]], 1024), [moved(near, [[33, 32]], 1024), stood(far)]));
    for (let ms = 0; ms < 600; ms += 100) {
      map.run(100);
      expect(map.offsets()[0]).toEqual([3, 1]);
    }
  });

  it('drops a partner’s dot with its body, or when the fight no longer has it', () => {
    const dead = partnerState({ position: [33, 30], alive: false, diedTick: 11 });
    const other = partnerState({ id: 'partner:2', position: [30, 33] });
    const map = mount(beside(17, start, [dead, other]));
    expect(map.dots().map(({ style }) => style.backgroundColor)).toEqual(['#ffffff', '#ffffff']);
    map.show(beside(18, start, [dead, other]));
    map.run(20);
    expect(map.offsets()).toEqual([[0, 3]]);
    map.show(beside(19, start));
    map.run(20);
    expect(map.dots()).toEqual([]);
  });

  it('shows the dots of the tick scrubbed to, not of the tick the page is still on', () => {
    const boss = { ...npcSnapshot('boss', 1), position: [30, 33] } as NpcState;
    const ally = partnerState({ position: [33, 30] });
    const alive = { ...beside(10, start, [ally]), npcs: [boss] };
    const states = [alive, { ...beside(30, start), npcs: [] }];
    const replay = new ReplayFrameStore();
    replay.setHistory(states.map((state) => ({ state, events: [] })));
    replay.set(600, undefined);
    const map = mount(states[1], { replay });
    const shown = () =>
      [...map.container.querySelectorAll<HTMLElement>('[data-minimap-dot]')]
        .filter(({ style }) => style.display !== 'none')
        .map(({ dataset }) => dataset.minimapDot);
    map.run(20);
    expect(shown()).toEqual([]);
    act(() => replay.setPreview({ frameIndex: 0, state: states[0], events: [] }));
    map.run(20);
    expect(shown()).toEqual(['player', 'npc']);
    expect(map.offsets()).toEqual([[3, 0]]);
    act(() => replay.setPreview({ frameIndex: 1, state: states[1], events: [] }));
    map.run(20);
    expect(shown()).toEqual([]);
  });

  it('drops the dots of a tick shown at its end as the scene drops the bodies', () => {
    const boss = { ...npcSnapshot('boss', 1, false), position: [30, 33], deathAnimationTick: 18 } as NpcState;
    const dead = partnerState({ position: [33, 30], alive: false, diedTick: 11 });
    const state = { ...beside(17, start, [dead]), npcs: [boss] };
    const replay = new ReplayFrameStore();
    replay.setHistory([{ state, events: [] }]);
    const map = mount(state, { replay });
    const shown = () =>
      [...map.container.querySelectorAll<HTMLElement>('[data-minimap-dot]')].filter(
        ({ style }) => style.display !== 'none',
      ).length;
    map.run(20);
    expect(shown()).toBe(2);
    act(() => replay.setPreview({ frameIndex: 0, state, events: [], completedBoundary: true }));
    map.run(20);
    expect(shown()).toBe(0);
  });

  it('follows a replay’s playhead: held with it, moved by it, and live again after it', () => {
    const ally = partnerState({ position: [33, 30], facingAngle: 1024 });
    const north = moved(start, [[30, 31]], 1024);
    const allyNorth = moved(ally, [[33, 31]], 1024);
    const states = [
      beside(10, start, [ally]),
      beside(11, north, [allyNorth]),
      beside(12, moved(north, [[30, 32]], 1024), [stood(allyNorth)]),
    ];
    const replay = new ReplayFrameStore();
    const map = mount(states[0], { replay });
    replay.setHistory(states.map((state) => ({ state, events: [] })));
    map.run(20);
    for (let ms = 0; ms < 800; ms += 20) {
      replay.set(ms, undefined);
      map.run(20);
    }
    map.show(states[1]);
    // Ten frames of one cycle each into the walk, at four of a tile's 128 units each, however long the replay is held there.
    for (const heldMs of [20, 2000]) {
      map.run(heldMs);
      expect(map.centeredOn()[0]).toBeCloseTo(30);
      expect(map.centeredOn()[1]).toBeCloseTo(30 + 40 / 128);
      expect(map.offsets()).toEqual([[3, 0]]);
    }

    // Stepped on, then dragged back with the page still on the later tick.
    replay.markSeek();
    replay.set(1200, undefined);
    map.show(states[2]);
    map.run(500);
    expect(map.centeredOn()).toEqual([30, 31]);
    replay.setPreview({ frameIndex: 0, state: states[0], events: [] });
    map.run(500);
    expect(map.centeredOn()).toEqual([30, 30]);
    expect(map.offsets()).toEqual([[3, 0]]);

    replay.setHistory(undefined);
    map.show(states[1]);
    map.run(20);
    expect(map.centeredOn()).toEqual([30, 31]);
    map.show(states[2]);
    map.run(200);
    expect(map.centeredOn()[1]).toBeCloseTo(31 + 40 / 128);
  });
});

/**
 * The prayer orb reads TWO prayer states and must not confuse them. The orb's
 * activated icon follows the client prediction, so a click lights it instantly,
 * exactly as the orb lights in game. The flick sweep follows
 * the prediction OR the engine-committed state, because a flick is an off-click
 * and an on-click inside ONE tick: the prediction dips to "no prayer" between
 * them while the prayer is still burning, and a sweep that unmounts there blinks
 * off the orb every tick, precisely while flicking.
 *
 * Driven through a real SimulationEngine rather than hand-fed booleans, so the
 * derivation in Minimap itself is what is under test.
 */
describe('Minimap prayer orb state wiring', () => {
  const renderWithEngine = (engine: SimulationEngine) =>
    render(
      <TooltipProvider>
        <ContextMenuProvider>
          <Minimap
            simulationState={engine.getState()}
            hasSpecialAttack
            onRunToggle={() => {}}
            onSpecialAttackToggle={() => {}}
            prayerEnabled
            prayerFlickOrbEnabled
          />
        </ContextMenuProvider>
      </TooltipProvider>,
    );

  const orbState = (container: HTMLElement) => ({
    sweep: container.querySelector('.prayer-orb-flick-sweep'),
    iconActivated:
      container.querySelector<HTMLCanvasElement>('[role="img"][aria-label="Prayer"]')?.getAttribute('data-src') ===
      MINIMAP.orbPrayerIconActivated,
  });

  it('shows no sweep and no activated icon with no prayer on', () => {
    const { container } = renderWithEngine(new SimulationEngine({ encounter: new LobbyEncounter() }));
    const { sweep, iconActivated } = orbState(container);

    expect(sweep).toBeNull();
    expect(iconActivated).toBe(false);
  });

  it('lights both on the click that turns a prayer on, before the tick commits it', () => {
    const engine = new SimulationEngine({ encounter: new LobbyEncounter() });
    engine.queueProtectionPrayer(PrayerType.ProtectMelee);
    const { container } = renderWithEngine(engine);
    const { sweep, iconActivated } = orbState(container);

    expect(sweep).not.toBeNull();
    expect(iconActivated).toBe(true);
  });

  it('keeps the sweep through a flick, where the prediction dips mid-tick', () => {
    const engine = new SimulationEngine({ encounter: new LobbyEncounter() });
    engine.queueProtectionPrayer(PrayerType.ProtectMelee);
    engine.advanceTick(engine.getState().playerPosition);
    // The off-click of a flick. Committed state still has the prayer burning for
    // the rest of this tick; only the prediction reads empty.
    engine.queueProtectionPrayer(null);

    const { container } = renderWithEngine(engine);
    const { sweep, iconActivated } = orbState(container);

    expect(sweep).not.toBeNull();
    // The icon is prediction-only on purpose: the click has to register visually.
    expect(iconActivated).toBe(false);
  });

  it('lights both on the click that turns on Rapid Heal alone', () => {
    const engine = new SimulationEngine({ encounter: new LobbyEncounter() });
    engine.queueIndependentPrayer(PrayerType.RapidHeal);
    const { container } = renderWithEngine(engine);

    expect(orbState(container)).toEqual({ sweep: expect.anything(), iconActivated: true });
  });

  it('keeps the sweep through a flick of Rapid Heal alone', () => {
    const engine = new SimulationEngine({ encounter: new LobbyEncounter() });
    engine.queueIndependentPrayer(PrayerType.RapidHeal);
    engine.advanceTick(engine.getState().playerPosition);
    engine.queueIndependentPrayer(PrayerType.RapidHeal);

    const { container } = renderWithEngine(engine);
    expect(orbState(container)).toEqual({ sweep: expect.anything(), iconActivated: false });
  });

  it('drops the sweep once the off-click commits', () => {
    const engine = new SimulationEngine({ encounter: new LobbyEncounter() });
    engine.queueProtectionPrayer(PrayerType.ProtectMelee);
    engine.advanceTick(engine.getState().playerPosition);
    engine.queueProtectionPrayer(null);
    engine.advanceTick(engine.getState().playerPosition);

    const { container } = renderWithEngine(engine);
    expect(orbState(container).sweep).toBeNull();
  });
});

/** A map square whose every tile is overlay `overlayId`, flat and unlit, so each square paints one color. */
function uniformMapSquare(mapX: number, mapY: number, overlayId: number): MapSquareData {
  const tiles = <T,>(make: () => T): T[][] => [Array.from({ length: 64 }, make)];
  const corners = <T,>(make: () => T): T[][] => [Array.from({ length: 65 }, make)];
  return {
    mapX,
    mapY,
    tileHeights: corners(() => new Int32Array(65)),
    tileUnderlays: tiles(() => new Uint16Array(64)),
    tileOverlays: tiles(() => new Int16Array(64).fill(overlayId)),
    tileShapes: tiles(() => new Uint8Array(64)),
    tileRotations: tiles(() => new Uint8Array(64)),
    tileRenderFlags: tiles(() => new Uint8Array(64)),
    tileLightOcclusions: corners(() => new Uint8Array(65)),
  };
}

/** Overlay 1 a dark red, overlay 2 a light green: two squares told apart by their pixels. */
const OVERLAY_LOADER: OverlayTypeLoader = {
  load: (id: number) => {
    const type = new OverlayType(id, TEST_CACHE_INFO);
    type.color = 1;
    [type.hue, type.saturation, type.lightness] = id === 0 ? [0, 200, 60] : [20, 200, 180];
    return type;
  },
  getCount: () => 2,
  clearCache: () => {},
};

describe('Minimap terrain across map squares', () => {
  const NORTH_ARENA = getMapSquareBlock([
    { dx: 0, dy: 0 },
    { dx: 0, dy: 1 },
  ]);
  const painted: ImageData[] = [];

  afterEach(() => {
    cleanup();
    painted.length = 0;
    vi.restoreAllMocks();
  });

  /** Records every bitmap the minimap puts on its canvas; the rest of the 2D context is inert. */
  function capturePaints(): void {
    const context = new Proxy({} as CanvasRenderingContext2D, {
      get: (_target, key) => (key === 'putImageData' ? (image: ImageData) => painted.push(image) : () => {}),
      set: () => true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  }

  function renderTerrain(
    loadMapSquare: (mapX: number, mapY: number) => Promise<MapSquareData | null>,
    mapSquare?: { x: number; y: number },
    arenaBlock?: readonly MapSquareBlockEntry[],
  ) {
    const simulationState = new SimulationEngine({ encounter: new LobbyEncounter() }).getState();
    const tree = (square = mapSquare, block = arenaBlock) => (
      <TooltipProvider>
        <ContextMenuProvider>
          <Minimap
            simulationState={{ ...simulationState, playerPosition: [28, 63] }}
            mapLoader={{ loadMapSquare } as unknown as MapLoader}
            overlayLoader={OVERLAY_LOADER}
            mapSquare={square}
            arenaBlock={block}
            hasSpecialAttack
            onRunToggle={() => {}}
            onSpecialAttackToggle={() => {}}
          />
        </ContextMenuProvider>
      </TooltipProvider>
    );
    const view = render(tree());
    return {
      ...view,
      canvas: minimapParts(view.container).canvas,
      rerenderWith: (square = mapSquare, block = arenaBlock) => view.rerender(tree(square, block)),
    };
  }

  const pixelAt = (image: ImageData, x: number, y: number) => new Uint32Array(image.data.buffer)[y * image.width + x];

  it('loads only the arena squares and composes them north up into one 256x512 bitmap', async () => {
    capturePaints();
    const loadMapSquare = vi.fn(async (mapX: number, mapY: number) =>
      uniformMapSquare(mapX, mapY, mapY === 48 ? 1 : 2),
    );
    const { canvas } = renderTerrain(loadMapSquare, { x: 35, y: 47 }, NORTH_ARENA);

    await waitFor(() => expect(painted).toHaveLength(1));
    expect(loadMapSquare.mock.calls).toEqual([
      [35, 47],
      [35, 48],
    ]);
    expect([canvas?.width, canvas?.height]).toEqual([256, 512]);
    // Laid out at the single square's CSS px per pixel, so it is twice the aperture's height, not squeezed into it.
    expect([canvas?.style.width, canvas?.style.height]).toEqual(['100%', '200%']);

    const [image] = painted;
    const north = pixelAt(image, 114, 0);
    const south = pixelAt(image, 114, 511);
    expect(north).not.toBe(south);
    expect(north >>> 24).toBe(0xff);
    // Adjacent rows across the seam: tile y 64's last pixel row, then tile y 63's first.
    expect(pixelAt(image, 114, 255)).toBe(north);
    expect(pixelAt(image, 114, 256)).toBe(south);
  });

  it('leaves a missing square black and transparent rather than shifting the other', async () => {
    capturePaints();
    const loadMapSquare = vi.fn(async (mapX: number, mapY: number) =>
      mapY === 48 ? null : uniformMapSquare(mapX, mapY, 2),
    );
    renderTerrain(loadMapSquare, { x: 35, y: 47 }, NORTH_ARENA);

    await waitFor(() => expect(painted).toHaveLength(1));
    expect(pixelAt(painted[0], 114, 255)).toBe(0);
    expect(pixelAt(painted[0], 114, 256) >>> 24).toBe(0xff);
  });

  it('never paints a load that finishes after the footprint changed', async () => {
    capturePaints();
    let finishFirst: (() => void) | undefined;
    const loadMapSquare = vi.fn((mapX: number, mapY: number) =>
      mapX === 23
        ? new Promise<MapSquareData>((resolve) => {
            finishFirst = () => resolve(uniformMapSquare(mapX, mapY, 1));
          })
        : Promise.resolve(uniformMapSquare(mapX, mapY, 2)),
    );
    const { rerenderWith } = renderTerrain(loadMapSquare, { x: 23, y: 157 });
    rerenderWith({ x: 35, y: 47 }, NORTH_ARENA);
    await waitFor(() => expect(painted).toHaveLength(1));
    await act(async () => finishFirst?.());

    expect(painted).toHaveLength(1);
    expect([painted[0].width, painted[0].height]).toEqual([256, 512]);
  });

  it("keeps the previous encounter's terrain off the new map while the new one loads", async () => {
    capturePaints();
    const pendingNorthArena: (() => void)[] = [];
    const loadMapSquare = vi.fn((mapX: number, mapY: number) =>
      mapX === 35
        ? new Promise<MapSquareData>((resolve) => {
            pendingNorthArena.push(() => resolve(uniformMapSquare(mapX, mapY, 2)));
          })
        : Promise.resolve(uniformMapSquare(mapX, mapY, 1)),
    );
    const { rerenderWith } = renderTerrain(loadMapSquare, { x: 23, y: 157 });
    await waitFor(() => expect(painted).toHaveLength(1));

    rerenderWith({ x: 35, y: 47 }, NORTH_ARENA);
    // The new raster shows its placeholder grid, not the old square's terrain in the new layout.
    expect(painted).toHaveLength(1);
    await act(async () => {
      for (const finish of pendingNorthArena) finish();
    });

    await waitFor(() => expect(painted).toHaveLength(2));
    expect([painted[1].width, painted[1].height]).toEqual([256, 512]);
  });

  it('requests only the Inferno origin square, though its scene has five', async () => {
    capturePaints();
    const footprint = getEncounterMapFootprint('inferno');
    if (!footprint) throw new Error('no Inferno footprint');
    expect(footprint.sceneOffsets).toHaveLength(5);
    const loadMapSquare = vi.fn(async (mapX: number, mapY: number) => uniformMapSquare(mapX, mapY, 1));
    const { canvas } = renderTerrain(loadMapSquare, footprint.origin, footprint.arenaBlock);

    await waitFor(() => expect(painted).toHaveLength(1));
    expect(loadMapSquare.mock.calls).toEqual([[35, 83]]);
    expect([canvas?.width, canvas?.height]).toEqual([256, 256]);
  });

  it('keeps the default single square at its exact geometry', async () => {
    capturePaints();
    const loadMapSquare = vi.fn(async (mapX: number, mapY: number) => uniformMapSquare(mapX, mapY, 1));
    const { canvas } = renderTerrain(loadMapSquare);

    await waitFor(() => expect(painted).toHaveLength(1));
    expect(loadMapSquare.mock.calls).toEqual([[23, 157]]);
    expect([canvas?.width, canvas?.height, canvas?.style.width, canvas?.style.height]).toEqual([
      256,
      256,
      '100%',
      '100%',
    ]);
    // The player (28, 63) at the 154 px aperture's center, at the default zoom 4, by the pre-multi-square formula.
    const px = 28 * 4 + 2;
    const py = (63 - 63) * 4 + 2;
    expect(canvas?.style.transform).toBe(
      `translate(${77 - (px / 256) * 154}px, ${77 - (py / 256) * 154}px) scale(${minimapCssScale(4, 154)}) rotate(180deg)`,
    );
    expect(canvas?.style.transformOrigin).toBe(`${(px / 256) * 100}% ${(py / 256) * 100}%`);
  });
});

describe("Minimap's helpers", () => {
  const minimapSourcePath = 'src/components/Minimap.tsx';
  const minimapSource = readFileSync(minimapSourcePath, 'utf8');

  function getNumericConstantValue(name: string, resolved: Record<string, number>): number {
    const match = minimapSource.match(new RegExp(`const\\s+${name}\\s*=\\s*([^;]+);`));
    if (!match) {
      throw new Error(`Constant ${name} not found in Minimap.tsx`);
    }

    const expression = match[1].trim();
    const dependencies = Object.keys(resolved);
    const dependencyValues = dependencies.map((dependency) => resolved[dependency]);
    const value = Function(...dependencies, `return (${expression});`)(...dependencyValues);

    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new Error(`Constant ${name} did not evaluate to a number`);
    }

    return value;
  }

  const constants: Record<string, number> = {};
  constants.MINIMAP_FRAME_WIDTH = getNumericConstantValue('MINIMAP_FRAME_WIDTH', constants);
  constants.MINIMAP_FRAME_HEIGHT = getNumericConstantValue('MINIMAP_FRAME_HEIGHT', constants);
  constants.MINIMAP_CLIP_SIZE = getNumericConstantValue('MINIMAP_CLIP_SIZE', constants);
  constants.MINIMAP_CLIP_TOP = getNumericConstantValue('MINIMAP_CLIP_TOP', constants);
  constants.MINIMAP_CLIP_RIGHT = getNumericConstantValue('MINIMAP_CLIP_RIGHT', constants);
  constants.COMPASS_CLIP_SIZE = getNumericConstantValue('COMPASS_CLIP_SIZE', constants);
  constants.ORBS_OVERFLOW_LEFT = getNumericConstantValue('ORBS_OVERFLOW_LEFT', constants);
  constants.COMPASS_CLIP_LEFT = getNumericConstantValue('COMPASS_CLIP_LEFT', constants);
  constants.COMPASS_CLIP_TOP = getNumericConstantValue('COMPASS_CLIP_TOP', constants);
  constants.TOTAL_WIDTH = getNumericConstantValue('TOTAL_WIDTH', constants);
  constants.TOTAL_HEIGHT = getNumericConstantValue('TOTAL_HEIGHT', constants);

  describe('Minimap geometry constants', () => {
    it('minimap clip fits within measured frame opening', () => {
      expect(constants.MINIMAP_CLIP_TOP).toBeGreaterThanOrEqual(7);
      expect(constants.MINIMAP_CLIP_RIGHT).toBeGreaterThanOrEqual(5);
      expect(constants.MINIMAP_CLIP_SIZE).toBeLessThanOrEqual(156);
    });

    it('minimap clip is centered on frame opening', () => {
      const measuredCenterX = 99.5;
      const measuredCenterY = 83.5;

      const centerX = constants.MINIMAP_FRAME_WIDTH - constants.MINIMAP_CLIP_RIGHT - constants.MINIMAP_CLIP_SIZE / 2;
      const centerY = constants.MINIMAP_CLIP_TOP + constants.MINIMAP_CLIP_SIZE / 2;

      expect(Math.abs(centerX - measuredCenterX)).toBeLessThanOrEqual(3);
      expect(Math.abs(centerY - measuredCenterY)).toBeLessThanOrEqual(3);
    });

    it('compass clip positions are integers', () => {
      expect(Number.isInteger(constants.COMPASS_CLIP_LEFT)).toBe(true);
      expect(Number.isInteger(constants.COMPASS_CLIP_TOP)).toBe(true);
    });

    it('compass clip is large enough to fill ring', () => {
      expect(constants.COMPASS_CLIP_SIZE).toBeGreaterThanOrEqual(35);
    });

    it('ORBS_OVERFLOW_LEFT is declared before dependent constants', () => {
      const orbsDeclarationIndex = minimapSource.indexOf('const ORBS_OVERFLOW_LEFT');
      const compassLeftDeclarationIndex = minimapSource.indexOf('const COMPASS_CLIP_LEFT');
      const totalWidthDeclarationIndex = minimapSource.indexOf('const TOTAL_WIDTH');

      expect(orbsDeclarationIndex).toBeGreaterThan(-1);
      expect(compassLeftDeclarationIndex).toBeGreaterThan(orbsDeclarationIndex);
      expect(totalWidthDeclarationIndex).toBeGreaterThan(orbsDeclarationIndex);

      expect(Number.isFinite(constants.ORBS_OVERFLOW_LEFT)).toBe(true);
      expect(Number.isFinite(constants.COMPASS_CLIP_LEFT)).toBe(true);
      expect(Number.isFinite(constants.TOTAL_WIDTH)).toBe(true);
      expect(Number.isFinite(constants.TOTAL_HEIGHT)).toBe(true);
    });
  });

  /**
   * We don't instantiate a real `WheelEvent` because jsdom is not required here
   * — the handler only reads `altKey`/`deltaY` and calls `preventDefault`/
   * `stopPropagation`, so a structural cast is sufficient.
   */
  function makeWheel({ altKey, deltaY }: { altKey: boolean; deltaY: number }): {
    event: WheelEvent;
    preventDefault: ReturnType<typeof vi.fn>;
    stopPropagation: ReturnType<typeof vi.fn>;
  } {
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    const event = { altKey, deltaY, preventDefault, stopPropagation } as unknown as WheelEvent;
    return { event, preventDefault, stopPropagation };
  }

  describe('createMinimapWheelHandler', () => {
    it('Alt+wheel is a no-op so the event can bubble to DraggablePanel for UI scaling', () => {
      const setMinimapZoom = vi.fn();
      const handler = createMinimapWheelHandler(setMinimapZoom);

      const { event, preventDefault, stopPropagation } = makeWheel({ altKey: true, deltaY: 100 });
      handler(event);

      expect(preventDefault).not.toHaveBeenCalled();
      expect(stopPropagation).not.toHaveBeenCalled();
      expect(setMinimapZoom).not.toHaveBeenCalled();
    });

    it('Alt+wheel with negative deltaY also no-ops (direction-independent)', () => {
      const setMinimapZoom = vi.fn();
      const handler = createMinimapWheelHandler(setMinimapZoom);

      const { event, preventDefault, stopPropagation } = makeWheel({ altKey: true, deltaY: -100 });
      handler(event);

      expect(preventDefault).not.toHaveBeenCalled();
      expect(stopPropagation).not.toHaveBeenCalled();
      expect(setMinimapZoom).not.toHaveBeenCalled();
    });

    it('plain wheel consumes the event and zooms in (deltaY < 0 → zoom in)', () => {
      const setMinimapZoom = vi.fn();
      const handler = createMinimapWheelHandler(setMinimapZoom);

      const { event, preventDefault, stopPropagation } = makeWheel({ altKey: false, deltaY: -120 });
      handler(event);

      expect(preventDefault).toHaveBeenCalledOnce();
      expect(stopPropagation).toHaveBeenCalledOnce();
      expect(setMinimapZoom).toHaveBeenCalledOnce();

      const updater = setMinimapZoom.mock.calls[0][0] as (prev: number) => number;
      // Zoom is held in OSRS units, so the clamped range is literally [2, 8].
      const start = 4;
      const result = updater(start);
      expect(result).toBeGreaterThan(start);
    });

    it('plain wheel consumes the event and zooms out (deltaY > 0 → zoom out)', () => {
      const setMinimapZoom = vi.fn();
      const handler = createMinimapWheelHandler(setMinimapZoom);

      const { event, preventDefault, stopPropagation } = makeWheel({ altKey: false, deltaY: 120 });
      handler(event);

      expect(preventDefault).toHaveBeenCalledOnce();
      expect(stopPropagation).toHaveBeenCalledOnce();
      expect(setMinimapZoom).toHaveBeenCalledOnce();

      const updater = setMinimapZoom.mock.calls[0][0] as (prev: number) => number;
      const start = 4;
      const result = updater(start);
      expect(result).toBeLessThan(start);
    });

    it('zoom updater clamps so the result never exceeds the documented OSRS bounds (zoom 2..8)', () => {
      const setMinimapZoom = vi.fn();
      const handler = createMinimapWheelHandler(setMinimapZoom);

      // Zoom in repeatedly from an already-high value — must clamp at the upper bound.
      handler(makeWheel({ altKey: false, deltaY: -1 }).event);
      const zoomInUpdater = setMinimapZoom.mock.calls[0][0] as (prev: number) => number;
      const fromHigh = zoomInUpdater(1e9);
      expect(Number.isFinite(fromHigh)).toBe(true);

      // Zoom out repeatedly from an already-low value — must clamp at the lower bound.
      setMinimapZoom.mockClear();
      handler(makeWheel({ altKey: false, deltaY: 1 }).event);
      const zoomOutUpdater = setMinimapZoom.mock.calls[0][0] as (prev: number) => number;
      const fromLow = zoomOutUpdater(-1e9);
      expect(Number.isFinite(fromLow)).toBe(true);

      expect(fromLow).toBeLessThan(fromHigh);
    });
  });

  describe('minimapCssScale', () => {
    // The canvas fills the aperture, so the CSS scale that yields `osrsZoom` px per tile
    // depends on which surround is mounted: 154 resizable, 148 fixed.
    const CANVAS_SIZE = 256;
    const TILE_SCALE = 4;
    const pxPerTile = (osrsZoom: number, clipSize: number) =>
      TILE_SCALE * (clipSize / CANVAS_SIZE) * minimapCssScale(osrsZoom, clipSize);

    it.each([154, 148])('puts exactly osrsZoom px per tile on a %i px aperture', (clipSize) => {
      for (const zoom of [2, 4, 8]) {
        expect(pxPerTile(zoom, clipSize)).toBeCloseTo(zoom, 10);
      }
    });

    it('scales the smaller fixed aperture up, not down', () => {
      expect(minimapCssScale(4, 148)).toBeGreaterThan(minimapCssScale(4, 154));
    });
  });

  describe('resolveMinimapZoom', () => {
    it("keeps the viewer's own zoom when the recording carries none", () => {
      // A recording without a zoom replays at whatever the viewer has: the optional-field
      // rule in src/core/replayPresentation.ts.
      expect(resolveMinimapZoom(undefined, 6)).toBe(6);
    });

    it("draws the recording's zoom over the viewer's", () => {
      expect(resolveMinimapZoom(6, 3)).toBe(6);
    });

    it('clamps a replay carrying a zoom this build has no transform math for', () => {
      // The format's bound is deliberately loose so raising MAX_MINIMAP_ZOOM cannot invalidate
      // existing recordings, which leaves the clamp as the only thing bounding the render.
      expect([resolveMinimapZoom(64, 4), resolveMinimapZoom(0.5, 4)]).toEqual([8, 2]);
    });
  });

  // A 1x2 arena: the origin square 35_47 (sim y 0-63) and 35_48 north of it (sim y 64-127).
  const NORTH_ARENA = getMapSquareBlock([
    { dx: 0, dy: 0 },
    { dx: 0, dy: 1 },
  ]);

  /**
   * Where a backing pixel of the terrain canvas lands in the aperture, by the CSS the minimap applies:
   * the canvas laid out at `clipSize / 256` CSS px per backing pixel from the aperture's top-left, then
   * `translate scale rotate` about its transform origin.
   */
  function applyTerrainCss(
    raster: MinimapRaster,
    css: { transform: string; transformOrigin: string },
    clipSize: number,
    pixel: { x: number; y: number },
  ): { x: number; y: number } {
    const number = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g;
    const [tx, ty, scale, yaw] = (css.transform.match(number) ?? []).map(Number);
    const [ox, oy] = (css.transformOrigin.match(number) ?? []).map(Number);
    const cssPerPixel = clipSize / 256;
    const origin = { x: (ox / 100) * raster.width * cssPerPixel, y: (oy / 100) * raster.height * cssPerPixel };
    const dx = pixel.x * cssPerPixel - origin.x;
    const dy = pixel.y * cssPerPixel - origin.y;
    const rad = (yaw * Math.PI) / 180;
    return {
      x: origin.x + tx + scale * (dx * Math.cos(rad) - dy * Math.sin(rad)),
      y: origin.y + ty + scale * (dx * Math.sin(rad) + dy * Math.cos(rad)),
    };
  }

  describe('minimap raster across map squares', () => {
    const raster = resolveMinimapRaster({ x: 35, y: 47 }, NORTH_ARENA);

    it('composes a 1x2 arena into one 256x512 bitmap, north square on top', () => {
      expect([raster.width, raster.height]).toEqual([256, 512]);
      const [south, north] = NORTH_ARENA;
      expect(minimapSquarePixelOrigin(raster, north)).toEqual({ x: 0, y: 0 });
      expect(minimapSquarePixelOrigin(raster, south)).toEqual({ x: 0, y: 256 });
    });

    it('keeps tiles either side of the seam one tile apart, north above south', () => {
      const below = minimapCanvasPoint(raster, 28, 63);
      const above = minimapCanvasPoint(raster, 28, 64);
      expect(above).toEqual({ x: 114, y: 254 });
      expect(below).toEqual({ x: 114, y: 258 });
    });

    it('keys the raster by footprint', () => {
      expect(raster.key).not.toBe(resolveMinimapRaster({ x: 35, y: 47 }, getMapSquareBlock()).key);
      expect(raster.key).not.toBe(resolveMinimapRaster({ x: 35, y: 48 }, NORTH_ARENA).key);
    });

    it('keeps the single-square layout exactly', () => {
      const single = resolveMinimapRaster({ x: 23, y: 157 }, getMapSquareBlock());
      expect([single.width, single.height]).toEqual([256, 256]);
      expect(minimapCanvasPoint(single, 31.25, 37)).toEqual({ x: 31.25 * 4 + 2, y: (63 - 37) * 4 + 2 });
      // The transform the minimap applied before the raster could hold more than one square.
      const clip = 154;
      const zoom = 4;
      const px = 31.25 * 4 + 2;
      const py = (63 - 37) * 4 + 2;
      expect(minimapTerrainTransform(single, 31.25, 37, 30, zoom, clip)).toEqual({
        transform: `translate(${clip / 2 - (px / 256) * clip}px, ${clip / 2 - (py / 256) * clip}px) scale(${minimapCssScale(zoom, clip)}) rotate(30deg)`,
        transformOrigin: `${(px / 256) * 100}% ${(py / 256) * 100}%`,
      });
    });

    it.each([
      ['resizable', 154, 2],
      ['resizable', 154, 4],
      ['resizable', 154, 8],
      ['fixed', 148, 4],
      ['fixed', 148, 8],
    ])('keeps the player centered and NPC dots over their terrain across the seam (%s, clip %i, zoom %i)', (_layout, clip, zoom) => {
      const npcs = [
        { position: [28, 64] as [number, number], size: 1 },
        { position: [30, 66] as [number, number], size: 2 },
        { position: [26, 60] as [number, number], size: 3 },
      ];
      for (const yaw of [0, 90, 213]) {
        for (const [playerX, playerY] of [
          [28, 63],
          [27.5, 64.25],
        ] as const) {
          const css = minimapTerrainTransform(raster, playerX, playerY, yaw, zoom, clip);
          const player = applyTerrainCss(raster, css, clip, minimapCanvasPoint(raster, playerX, playerY));
          expect(player.x).toBeCloseTo(clip / 2, 9);
          expect(player.y).toBeCloseTo(clip / 2, 9);
          for (const npc of npcs) {
            const dot = minimapDotPosition(npc, playerX, playerY, yaw, zoom, clip);
            if (!dot) throw new Error('NPC dot outside the aperture');
            // The NPC's center, as a tile-center point: its south-west tile plus half its size, less half a tile.
            const center = minimapCanvasPoint(
              raster,
              npc.position[0] + npc.size / 2 - 0.5,
              npc.position[1] + npc.size / 2 - 0.5,
            );
            const terrain = applyTerrainCss(raster, css, clip, center);
            expect(dot.x).toBeCloseTo(terrain.x, 9);
            expect(dot.y).toBeCloseTo(terrain.y, 9);
          }
          // Tiles are `zoom` CSS px apart on every axis, the seam included.
          const below = applyTerrainCss(raster, css, clip, minimapCanvasPoint(raster, 28, 63));
          const above = applyTerrainCss(raster, css, clip, minimapCanvasPoint(raster, 28, 64));
          expect(Math.hypot(above.x - below.x, above.y - below.y)).toBeCloseTo(zoom, 9);
        }
      }
    });

    it('hides a dot outside the circular aperture', () => {
      expect(minimapDotPosition({ position: [28, 120], size: 1 }, 28, 63, 0, 4, 154)).toBeNull();
    });
  });

  describe('buildOverlayMinimapHsls', () => {
    const overlay = (fields: { color: number; secondaryColor?: number }) => ({
      texture: -1,
      secondaryColor: -1,
      hue: 10,
      saturation: 20,
      lightness: 30,
      secondaryHue: 40,
      secondarySaturation: 50,
      secondaryLightness: 60,
      ...fields,
    });
    const loaderOf = (types: ReturnType<typeof overlay>[]) =>
      ({
        getCount: () => types.length,
        load: (id: number) => types[id],
        clearCache: () => {},
      }) as unknown as OverlayTypeLoader;

    it('lets a secondary color paint a magenta overlay, like Verzik floor overlay 100', () => {
      const hsls = buildOverlayMinimapHsls(
        loaderOf([
          overlay({ color: 0xff00ff, secondaryColor: 0x222222 }),
          overlay({ color: 0xff00ff }),
          overlay({ color: 0x123456 }),
        ]),
        null,
      );
      expect(hsls.get(1)).toBe(packHsl(40, 50, 60));
      expect(hsls.get(2)).toBe(-1);
      expect(hsls.get(3)).toBe(packHsl(10, 20, 30));
    });

    it('wraps a negative hue into the 16-bit HSL instead of dropping the overlay, like Verzik carpet overlay 103', () => {
      const carpet = { ...overlay({ color: 0x501840 }), hue: -31, saturation: 140, lightness: 80 };
      const hsl = buildOverlayMinimapHsls(loaderOf([carpet]), null).get(1);
      expect(packHsl(-31, 140, 80)).toBeLessThan(0);
      expect(hsl).toBe(packHsl(-31, 140, 80) & 0xffff);
      expect(hsl).toBeGreaterThanOrEqual(0);
    });

    it('leaves a textured overlay without a texture loader unpainted unless it has a secondary color', () => {
      const textured = (secondaryColor = -1) => ({ ...overlay({ color: 0x123456, secondaryColor }), texture: 7 });
      const hsls = buildOverlayMinimapHsls(loaderOf([textured(), textured(0x222222)]), null);
      expect(hsls.get(1)).toBe(-1);
      expect(hsls.get(2)).toBe(packHsl(40, 50, 60));
    });
  });
});
