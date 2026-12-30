// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DisplayTimelineSnapshot } from '../../core/displayTimeline';
import { SimulationEngine } from '../../core/SimulationEngine';
import { encounterRegistry } from '../../encounters/registry';
import { OVERLAY_LAYER_Z_INDEX } from '../../render/core/commands';
import { XpDropAnchorStore } from '../../render/overlay/xpDropAnchorStore';
import { XpDropOverlay } from '../XpDropOverlay';
import { XpDropTargetLayer } from '../XpDropTargetLayer';

const timeline = vi.hoisted(() => ({
  snapshot: null as DisplayTimelineSnapshot | null,
  listeners: new Set<() => void>(),
  getSnapshot: (): DisplayTimelineSnapshot | null => timeline.snapshot,
  subscribe: (listener: () => void) => {
    timeline.listeners.add(listener);
    return () => {
      timeline.listeners.delete(listener);
    };
  },
}));
vi.mock('../../contexts/DisplayTimelineContext', () => ({ useDisplayTimeline: () => timeline }));
vi.mock('../pixelSpriteStore', () => {
  const image = { naturalWidth: 16, naturalHeight: 20 };
  return {
    subscribe: () => () => {},
    getSprite: () => image,
    getResampled: () => image,
    loadSprite: () => Promise.resolve(image),
  };
});

afterEach(() => {
  cleanup();
  timeline.snapshot = null;
  timeline.listeners.clear();
  vi.unstubAllGlobals();
});

/** How large the first drop is drawn: its content's zoom, its icon's layout box and its canvas. */
function drawnDrop(container: HTMLElement) {
  const row = container.querySelector<HTMLElement>('.xp-drop');
  const content = row?.querySelector<HTMLElement>('.xp-drop__content');
  const canvas = content?.querySelector('canvas');
  return {
    rowZoom: row?.style.zoom,
    zoom: Number(content?.style.zoom),
    text: content?.querySelector('.xp-drop__text')?.textContent,
    box: [canvas?.style.width, canvas?.style.height],
    backing: [canvas?.width, canvas?.height],
  };
}

describe('XP drop sprite lifecycle', () => {
  it('keeps native sprite boxes and resizes canvas backing stores without recreating moving drops', () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const state = new SimulationEngine({ encounter: encounterRegistry.create('yama_p3') }).getState();
    timeline.snapshot = {
      tick: 0,
      frameIndex: 0,
      state,
      history: [
        {
          state,
          events: [
            { type: 'xp_drop', tick: 0, eventId: 1, skills: [{ skill: 'attack', amount: 100 }], predictedHit: 25 },
          ],
        },
      ],
    };
    const props = { enabled: true, showPredictedHit: true, showIcons: true, grouped: true, fontSize: 16, speed: 44 };
    const onRender = vi.fn();
    const { container, rerender, unmount } = render(<XpDropOverlay {...props} overlayScale={1} />, {
      wrapper: ({ children }) => (
        <Profiler id="xp" onRender={onRender}>
          {children}
        </Profiler>
      ),
    });
    const drop = container.querySelector<HTMLElement>('.xp-drop');
    const canvas = container.querySelector('canvas');
    expect(drop?.textContent).toBe('100 (25)');
    expect(container.querySelector('img')).toBeNull();
    expect(canvas?.style.width).toBe('16px');
    expect(canvas?.style.height).toBe('20px');
    expect(canvas?.width).toBe(16);

    rerender(<XpDropOverlay {...props} overlayScale={1.5} />);
    expect(container.querySelector('.xp-drop')).toBe(drop);
    expect(container.querySelector('canvas')).toBe(canvas);
    expect(canvas?.width).toBe(24);
    expect(canvas?.height).toBe(30);

    // Fit shrinks the replay workspace, not the overlay's logical panel geometry.
    rerender(<XpDropOverlay {...props} overlayScale={2} overlayOuterScale={0.5} />);
    const panel = container.querySelector<HTMLElement>('[data-tutorial="xp-drops-panel"]');
    expect(panel?.style.width).toBe('340px');
    expect(panel?.style.height).toBe('260px');
    expect(canvas?.style.width).toBe('16px');
    expect(canvas?.width).toBe(16);
    expect(canvas?.height).toBe(20);
    rerender(<XpDropOverlay {...props} overlayScale={2} overlayOuterScale={0.75} />);
    expect(container.querySelector('canvas')).toBe(canvas);
    expect(container.querySelector('.xp-drop')).toBe(drop);
    expect(panel?.style.width).toBe('340px');
    expect(canvas?.width).toBe(24);
    expect(canvas?.height).toBe(30);
    act(() => {
      onRender.mockClear();
      timeline.snapshot = { ...timeline.snapshot!, tick: 1 };
      for (const listener of timeline.listeners) listener();
    });
    expect(drop?.style.transform).toContain('-26.40px');
    expect(onRender).not.toHaveBeenCalled();
    expect(container.querySelector('canvas')).toBe(canvas);
    act(() => {
      timeline.snapshot = { ...timeline.snapshot!, tick: 4 };
      for (const listener of timeline.listeners) listener();
    });
    expect(container.querySelector('.xp-drop')).toBeNull();
    unmount();
    expect(timeline.listeners.size).toBe(0);
  });
});

describe('XP drops shown on their target', () => {
  function showTwoDrops(): void {
    const state = new SimulationEngine({ encounter: encounterRegistry.create('yama_p3') }).getState();
    const skills = [{ skill: 'attack' as const, amount: 100 }];
    timeline.snapshot = {
      tick: 0,
      frameIndex: 0,
      state,
      history: [
        {
          state,
          events: [
            { type: 'xp_drop', tick: 0, eventId: 1, skills, predictedHit: 7 },
            {
              type: 'attack_started',
              tick: 0,
              eventId: 2,
              sourceId: 'player',
              targetId: 'boss',
              style: 'melee',
              attackKind: 'melee_slash',
            },
            { type: 'xp_drop', tick: 0, eventId: 3, skills, predictedHit: 25 },
          ],
        },
      ],
    };
  }
  const props = { showPredictedHit: true, showIcons: true, grouped: true, fontSize: 16, speed: 0 };

  it('draws a drop on its NPC, follows it while the clock stands still, and hides it when the NPC goes', () => {
    showTwoDrops();
    const anchors = new XpDropAnchorStore();
    anchors.set(new Map([['boss', { x: 200, y: 120 }]]));
    const { container, unmount } = render(<XpDropTargetLayer {...props} offsetX={0} offsetY={0} anchors={anchors} />);
    const drops = container.querySelectorAll<HTMLElement>('.xp-drop');
    expect([...drops].map((drop) => drop.textContent)).toEqual(['100 (25)']);
    expect(drops[0].style.transform).toBe('translate(200.00px, 120.00px) translate(-50%, -100%)');
    expect(drops[0].style.opacity).toBe('1');
    const layer = container.querySelector<HTMLElement>('.xp-drop-target-layer');
    expect(Number(layer?.style.zIndex)).toBeGreaterThan(OVERLAY_LAYER_Z_INDEX.hitsplats);

    act(() => anchors.set(new Map([['boss', { x: 210, y: 90 }]])));
    expect(drops[0].style.transform).toContain('translate(210.00px, 90.00px)');

    act(() => anchors.set(new Map()));
    expect(drops[0].style.opacity).toBe('0');
    act(() => anchors.set(new Map([['boss', { x: 1, y: 2 }]])));
    expect(drops[0].style.opacity).toBe('1');
    unmount();
    expect(timeline.listeners.size).toBe(0);
  });

  it('moves a drop right and up by its offset, as the plugin does', () => {
    showTwoDrops();
    const anchors = new XpDropAnchorStore();
    anchors.set(new Map([['boss', { x: 200, y: 120 }]]));
    const layer = (offsetX: number, offsetY: number) => (
      <XpDropTargetLayer {...props} offsetX={offsetX} offsetY={offsetY} anchors={anchors} />
    );
    const { container, rerender } = render(layer(3, -15));
    const transform = () => container.querySelector<HTMLElement>('.xp-drop')?.style.transform;
    expect(transform()).toContain('translate(203.00px, 135.00px)');

    rerender(layer(-10, 20));
    expect(transform()).toContain('translate(190.00px, 100.00px)');
  });

  it('draws the text and icons of a drop on its target at the font size, standing on the same point', () => {
    vi.stubGlobal('devicePixelRatio', 1);
    showTwoDrops();
    const anchors = new XpDropAnchorStore();
    anchors.set(new Map([['boss', { x: 200, y: 120 }]]));
    const layer = (fontSize: number) => (
      <XpDropTargetLayer {...props} fontSize={fontSize} offsetX={0} offsetY={0} anchors={anchors} />
    );
    const { container, rerender } = render(layer(16));
    const native = { rowZoom: '', text: '100 (25)', box: ['16px', '20px'] };
    expect(drawnDrop(container)).toEqual({ ...native, zoom: 1, backing: [16, 20] });

    for (const [fontSize, zoom, backing] of [
      [32, 2, [32, 40]],
      [8, 0.5, [8, 10]],
    ] as const) {
      rerender(layer(fontSize));
      expect(drawnDrop(container)).toEqual({ ...native, zoom, backing });
      expect(container.querySelector<HTMLElement>('.xp-drop')?.style.transform).toBe(
        'translate(200.00px, 120.00px) translate(-50%, -100%)',
      );
    }
  });

  it('draws panel drops at the font size, spaced to match and standing on the bottom edge', () => {
    vi.stubGlobal('devicePixelRatio', 1);
    showTwoDrops();
    const panel = (fontSize: number) => <XpDropOverlay {...props} enabled fontSize={fontSize} overlayScale={1.5} />;
    const { container, rerender } = render(panel(16));
    const places = () => ({
      spawn: container.querySelector<HTMLElement>('.xp-drop-overlay')?.style.top,
      drops: [...container.querySelectorAll<HTMLElement>('.xp-drop')].map((drop) => drop.style.transform),
      width: container.querySelector<HTMLElement>('[data-tutorial="xp-drops-panel"]')?.style.width,
    });
    const native = { rowZoom: '', text: '100 (7)', box: ['16px', '20px'] };
    expect(drawnDrop(container)).toEqual({ ...native, zoom: 1, backing: [24, 30] });
    expect(places()).toEqual({
      spawn: '106px',
      drops: ['translate(-50%, 0.00px)', 'translate(-50%, 26.00px)'],
      width: '255px',
    });

    rerender(panel(32));
    expect(drawnDrop(container)).toEqual({ ...native, zoom: 2, backing: [48, 60] });
    expect(places()).toEqual({
      spawn: '82px',
      drops: ['translate(-50%, 0.00px)', 'translate(-50%, 52.00px)'],
      width: '255px',
    });
  });

  it('leaves the panel only the drops that name no target', () => {
    showTwoDrops();
    const view = (onTarget: boolean) => (
      <XpDropOverlay {...props} enabled overlayScale={1} onTarget={onTarget} viewportWidth={800} viewportHeight={600} />
    );
    const { container, rerender } = render(view(true));
    const texts = () => [...container.querySelectorAll('.xp-drop')].map((drop) => drop.textContent);
    expect(texts()).toEqual(['100 (7)']);
    rerender(view(false));
    expect(texts()).toEqual(['100 (7)', '100 (25)']);
  });
});
