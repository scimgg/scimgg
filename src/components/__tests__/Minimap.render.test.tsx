// @vitest-environment happy-dom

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
import { type NpcState, type PartnerState, PrayerType, type SimulationState } from '../../types/simulation';
import { animationFrames } from '../../util/animationFrames';
import { ContextMenuProvider } from '../ContextMenu';
import { getEncounterMapFootprint } from '../gridEncounterMapSquare';
import { Minimap, minimapCssScale } from '../Minimap';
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
