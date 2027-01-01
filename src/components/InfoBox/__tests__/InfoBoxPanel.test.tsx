// @vitest-environment happy-dom

import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UIPosition } from '../../../hooks/usePersistedSettings';
import {
  CLASSIC_COLUMN,
  FIXED_SIDE_COLUMN_SIZE,
  gamePanelAttachmentMetrics,
  MODERN_PANEL,
} from '../../../layout/osrsClientLayout';
import type { SimulationState } from '../../../types/simulation';
import { TUTORIAL_PANEL_MOVED_EVENT, TUTORIAL_PANEL_RESIZED_EVENT } from '../../DraggablePanel';
import { GAME_PANEL_HEIGHT, GAME_PANEL_ICON_BAR_HEIGHT, GAME_PANEL_WIDTH } from '../../GamePanel';
import { SNAP_GAP_PX } from '../../snap';
import {
  computeInfoboxDefaultPosition,
  computeStripScreenPosition,
  dampedInfoboxScale,
  InfoBoxPanel,
  infoboxContentScale,
  parseTranslate3d,
} from '../InfoBoxPanel';

/** Mutable so a test can change the global UI scale mid-mount. Defaults to 1. */
const uiScaleRef = vi.hoisted(() => ({ current: 1 }));

vi.mock('../../Tooltip', () => ({
  useTooltip: () => ({
    setScale: vi.fn(),
    bindTooltip: () => ({}),
    showTooltip: vi.fn(),
  }),
  useTooltipScale: () => uiScaleRef.current,
  TOOLTIP_COLORS: { action: '#fff', item: '#f5c080' },
}));

vi.mock('../selectInfoboxes', () => ({
  selectInfoboxes: () => infoboxStubs,
}));

// Eight tiles: enough to wrap into more than one row at every width these tests give.
const infoboxStubs = Array.from({ length: 8 }, (_, i) => ({
  id: `stub-${i}`,
  text: '0',
  textColor: '#fff',
  tooltipTitle: 'Stub',
  tooltipDetail: 'Stub',
}));

let lastPanelHeight = 0;
let lastPanelWidth = 0;
let rafCallbacks: FrameRequestCallback[] = [];

vi.mock('../../DraggablePanel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../DraggablePanel')>();
  return {
    ...actual,
    DraggablePanel: ({
      children,
      dataTutorial,
      height,
      position,
      width,
    }: {
      readonly children: ReactNode;
      readonly dataTutorial?: string;
      readonly height: number;
      readonly position: UIPosition;
      readonly width: number;
    }) => {
      lastPanelHeight = height;
      lastPanelWidth = width;
      return (
        <div data-tutorial={dataTutorial} style={{ transform: `translate3d(${position.x}px, ${position.y}px, 0)` }}>
          {children}
        </div>
      );
    },
  };
});

const STUB_STATE = {} as SimulationState;

function addGamePanel(left: number, top: number): HTMLDivElement {
  const element = document.createElement('div');
  element.setAttribute('data-tutorial', 'game-panel');
  element.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  document.body.appendChild(element);
  return element;
}

function readInfoboxPanelTransform(): { left: number; top: number } {
  const panel = document.querySelector<HTMLElement>('[data-tutorial="infobox-panel"]');
  if (!panel) {
    throw new Error('Expected infobox panel to be rendered');
  }
  const parsed = parseTranslate3d(panel.style.transform);
  if (!parsed) {
    throw new Error(`Expected translate3d transform, received: ${panel.style.transform}`);
  }
  return parsed;
}

function expectedAttachedPosition(left: number, top: number): { left: number; top: number } {
  return computeStripScreenPosition({
    gamePanelLeft: left,
    gamePanelTop: top,
    stripScaledHeight: lastPanelHeight,
  });
}

function flushAnimationFrame(): void {
  const callbacks = rafCallbacks;
  rafCallbacks = [];
  for (const callback of callbacks) {
    callback(performance.now());
  }
}

describe('InfoBoxPanel attached position', () => {
  beforeEach(() => {
    rafCallbacks = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        rafCallbacks.push(callback);
        return rafCallbacks.length;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.querySelectorAll('[data-tutorial="game-panel"]').forEach((element) => {
      element.remove();
    });
    lastPanelHeight = 0;
  });

  it('positions attached infoboxes from the rendered GamePanel transform on mount', async () => {
    addGamePanel(800, 500);

    render(<InfoBoxPanel simulationState={STUB_STATE} pinTarget="inventory" />);

    await waitFor(() => {
      expect(readInfoboxPanelTransform()).toEqual(expectedAttachedPosition(800, 500));
    });
  });

  it('re-reads the rendered GamePanel transform on the next commit after it moves', async () => {
    const gamePanel = addGamePanel(800, 500);
    const { rerender } = render(<InfoBoxPanel simulationState={STUB_STATE} pinTarget="inventory" />);

    await waitFor(() => {
      expect(readInfoboxPanelTransform()).toEqual(expectedAttachedPosition(800, 500));
    });

    gamePanel.style.transform = 'translate3d(640px, 360px, 0)';

    // Any commit re-reads the rendered transform in a pre-paint layout
    // effect (no event needed) — e.g. the re-render every UI-scale change
    // produces via the tooltip context. Landing pre-paint is what lets the
    // strip's FLIP glide in lockstep with the GamePanel's resize animation.
    rerender(<InfoBoxPanel simulationState={{ ...STUB_STATE }} pinTarget="inventory" />);

    await waitFor(() => {
      expect(readInfoboxPanelTransform()).toEqual(expectedAttachedPosition(640, 360));
    });
  });

  it('live-follows rendered GamePanel movement while attached', async () => {
    const gamePanel = addGamePanel(800, 500);
    render(<InfoBoxPanel simulationState={STUB_STATE} pinTarget="inventory" />);

    await waitFor(() => {
      expect(readInfoboxPanelTransform()).toEqual(expectedAttachedPosition(800, 500));
    });

    gamePanel.style.transform = 'translate3d(500px, 320px, 0)';

    act(() => {
      window.dispatchEvent(new Event(TUTORIAL_PANEL_MOVED_EVENT));
    });

    expect(readInfoboxPanelTransform()).toEqual(expectedAttachedPosition(500, 320));
  });

  it('does not follow rendered GamePanel changes when detached', async () => {
    const gamePanel = addGamePanel(800, 500);
    render(<InfoBoxPanel simulationState={STUB_STATE} pinTarget="free" />);
    const transformBefore = readInfoboxPanelTransform();

    gamePanel.style.transform = 'translate3d(500px, 320px, 0)';

    act(() => {
      window.dispatchEvent(new Event(TUTORIAL_PANEL_RESIZED_EVENT));
      window.dispatchEvent(new Event(TUTORIAL_PANEL_MOVED_EVENT));
      flushAnimationFrame();
    });

    expect(readInfoboxPanelTransform()).toEqual(transformBefore);
  });
});

describe('InfoBoxPanel at the Chatbox', () => {
  afterEach(() => {
    cleanup();
    uiScaleRef.current = 1;
    lastPanelHeight = 0;
    lastPanelWidth = 0;
  });

  const tileWidth = () =>
    Number.parseFloat(
      document.querySelector<HTMLElement>('.infobox-strip')!.style.getPropertyValue('--infobox-tile-width'),
    );

  it('fills each row to the end of the room before starting another, with their bottom on the anchor', () => {
    // 220px of room fits six 32px tiles a row (2px gaps): eight tiles take 6 + 2, never 4 + 4.
    render(
      <InfoBoxPanel
        simulationState={STUB_STATE}
        pinTarget="hud"
        chatboxAnchor={{ left: 8, bottom: 334, maxWidth: 220 }}
      />,
    );
    expect(lastPanelWidth).toBeCloseTo(220, 9);
    expect(tileWidth()).toBeCloseTo((220 - 5 * 2) / 6, 9);
    expect(lastPanelHeight).toBe(2 * 32 + 2);
    expect(readInfoboxPanelTransform()).toEqual({ left: 8, top: 334 - 66 });
  });

  it('measures the room in its own scaled pixels, so scaled tiles take more rows', () => {
    uiScaleRef.current = 2;
    render(
      <InfoBoxPanel
        simulationState={STUB_STATE}
        pinTarget="hud"
        chatboxAnchor={{ left: 8, bottom: 334, maxWidth: 200 }}
      />,
    );
    // 43.2px tiles with 2.7px gaps: four fit 200px.
    expect(lastPanelWidth * 2).toBeCloseTo(200, 9);
    expect(lastPanelHeight * 2).toBeCloseTo(2 * 32 * 1.35 + 2 * 1.35, 9);
    expect(readInfoboxPanelTransform().top).toBeCloseTo(334 - lastPanelHeight * 2, 5);
  });
});

describe('InfoBoxPanel over the side panel', () => {
  afterEach(() => {
    cleanup();
    uiScaleRef.current = 1;
    lastPanelHeight = 0;
    lastPanelWidth = 0;
  });

  it.each([
    // The eight tiles need a second row only while fewer than eight fit.
    ['inventory', 'modern', 1, 2],
    ['inventory', 'modern', 1.5, 2],
    ['inventory', 'modern', 2, 1],
    ['inventory', 'classic', 1, 2],
    ['free', 'modern', 1, 2],
    ['free', 'modern', 2, 1],
  ] as const)('fills the width of the panel: %s, %s at %sx in %s row(s)', (pinTarget, mode, scale, rows) => {
    uiScaleRef.current = scale;
    render(<InfoBoxPanel simulationState={STUB_STATE} pinTarget={pinTarget} clientLayoutMode={mode} />);
    expect(lastPanelWidth).toBeCloseTo(gamePanelAttachmentMetrics(mode).width, 9);
    const contentScale = infoboxContentScale(scale);
    expect(lastPanelHeight).toBeCloseTo((rows * 32 + (rows - 1) * 2) * contentScale, 9);
  });
});

describe('computeInfoboxDefaultPosition', () => {
  it('matches the default one-scale six-tile strip position', () => {
    expect(computeInfoboxDefaultPosition({ panelWidth: 190, uiScale: 1 })).toEqual({
      x: 14,
      y: GAME_PANEL_ICON_BAR_HEIGHT + 2 + GAME_PANEL_HEIGHT + SNAP_GAP_PX,
      anchorX: 'right',
      anchorY: 'bottom',
    });
  });

  it('scales the default position at uiScale=2', () => {
    expect(computeInfoboxDefaultPosition({ panelWidth: 190, uiScale: 2 })).toEqual({
      x: 28,
      y: Math.round(GAME_PANEL_ICON_BAR_HEIGHT * 2) + 2 + GAME_PANEL_HEIGHT * 2 + SNAP_GAP_PX,
      anchorX: 'right',
      anchorY: 'bottom',
    });
  });

  it('scales the default position at uiScale=0.85', () => {
    expect(computeInfoboxDefaultPosition({ panelWidth: 190, uiScale: 0.85 })).toEqual({
      x: (GAME_PANEL_WIDTH - 190) * 0.85,
      y: Math.round(GAME_PANEL_ICON_BAR_HEIGHT * 0.85) + 2 + GAME_PANEL_HEIGHT * 0.85 + SNAP_GAP_PX,
      anchorX: 'right',
      anchorY: 'bottom',
    });
  });

  it('uses x=0 when the strip is full GamePanel width', () => {
    expect(computeInfoboxDefaultPosition({ panelWidth: GAME_PANEL_WIDTH, uiScale: 1 }).x).toBe(0);
  });

  it('uses x=0 defensively when the strip is wider than GamePanel', () => {
    expect(computeInfoboxDefaultPosition({ panelWidth: 300, uiScale: 1 }).x).toBe(0);
  });

  it('always anchors to the viewport bottom-right', () => {
    expect(computeInfoboxDefaultPosition({ panelWidth: 190, uiScale: 1 })).toMatchObject({
      anchorX: 'right',
      anchorY: 'bottom',
    });
  });

  describe('with gamePanelPosition', () => {
    it('tracks a right/bottom-anchored GamePanel dragged left', () => {
      const gp = {
        x: 100,
        y: GAME_PANEL_ICON_BAR_HEIGHT + 2,
        anchorX: 'right' as const,
        anchorY: 'bottom' as const,
      };
      expect(
        computeInfoboxDefaultPosition({ panelWidth: 190, panelHeight: 30, uiScale: 1, gamePanelPosition: gp }),
      ).toEqual({
        x: 100 + (GAME_PANEL_WIDTH - 190),
        y: GAME_PANEL_ICON_BAR_HEIGHT + 2 + GAME_PANEL_HEIGHT + SNAP_GAP_PX,
        anchorX: 'right',
        anchorY: 'bottom',
      });
    });

    it('tracks a left/bottom-anchored GamePanel', () => {
      const gp = { x: 50, y: 80, anchorX: 'left' as const, anchorY: 'bottom' as const };
      // Strip's LEFT edge aligns with panel's LEFT edge → share x directly.
      expect(
        computeInfoboxDefaultPosition({ panelWidth: 190, panelHeight: 30, uiScale: 1, gamePanelPosition: gp }),
      ).toEqual({
        x: 50,
        y: 80 + GAME_PANEL_HEIGHT + SNAP_GAP_PX,
        anchorX: 'left',
        anchorY: 'bottom',
      });
    });

    it('tracks a top-anchored GamePanel and flips the strip to top anchor', () => {
      const gp = { x: 12, y: 200, anchorX: 'right' as const, anchorY: 'top' as const };
      const panelHeight = 30;
      expect(
        computeInfoboxDefaultPosition({ panelWidth: 190, panelHeight, uiScale: 1, gamePanelPosition: gp }),
      ).toEqual({
        x: 12 + (GAME_PANEL_WIDTH - 190),
        y: 200 - SNAP_GAP_PX - panelHeight,
        anchorX: 'right',
        anchorY: 'top',
      });
    });

    it('clamps y to 0 if the GamePanel is too close to the viewport top', () => {
      const gp = { x: 0, y: 5, anchorX: 'right' as const, anchorY: 'top' as const };
      const result = computeInfoboxDefaultPosition({
        panelWidth: 190,
        panelHeight: 30,
        uiScale: 1,
        gamePanelPosition: gp,
      });
      expect(result.y).toBe(0);
      expect(result.anchorY).toBe('top');
    });

    it('scales the GamePanel-relative offset at uiScale=2', () => {
      const gp = { x: 40, y: 50, anchorX: 'right' as const, anchorY: 'bottom' as const };
      expect(
        computeInfoboxDefaultPosition({ panelWidth: 190, panelHeight: 30, uiScale: 2, gamePanelPosition: gp }),
      ).toEqual({
        x: 40 + (GAME_PANEL_WIDTH - 190) * 2,
        y: 50 + GAME_PANEL_HEIGHT * 2 + SNAP_GAP_PX,
        anchorX: 'right',
        anchorY: 'bottom',
      });
    });
  });
});

describe('parseTranslate3d', () => {
  it('parses a standard translate3d value', () => {
    expect(parseTranslate3d('translate3d(100px, 200px, 0)')).toEqual({ left: 100, top: 200 });
  });

  it('parses fractional and negative values', () => {
    expect(parseTranslate3d('translate3d(-12.5px, 0px, 0)')).toEqual({ left: -12.5, top: 0 });
  });

  it('tolerates extra whitespace around the numbers', () => {
    expect(parseTranslate3d('translate3d(  42px ,   18px , 0)')).toEqual({ left: 42, top: 18 });
  });

  it('returns null for an empty transform', () => {
    expect(parseTranslate3d('')).toBeNull();
  });

  it('returns null for non-translate3d transforms', () => {
    expect(parseTranslate3d('matrix(1, 0, 0, 1, 10, 20)')).toBeNull();
    expect(parseTranslate3d('scale(2)')).toBeNull();
  });
});

describe('computeStripScreenPosition', () => {
  it('aligns the strip LEFT edge with the GamePanel LEFT edge', () => {
    const result = computeStripScreenPosition({
      gamePanelLeft: 800,
      gamePanelTop: 500,
      stripScaledHeight: 30,
    });
    expect(result.left).toBe(800);
  });

  it('places the strip BOTTOM edge SNAP_GAP_PX above the GamePanel TOP edge', () => {
    const result = computeStripScreenPosition({
      gamePanelLeft: 0,
      gamePanelTop: 500,
      stripScaledHeight: 60,
    });
    expect(result.top + 60).toBe(500 - SNAP_GAP_PX);
  });

  it('clamps strip TOP to 0 when the GamePanel is dragged into the viewport top', () => {
    const result = computeStripScreenPosition({
      gamePanelLeft: 0,
      gamePanelTop: 10,
      stripScaledHeight: 60, // taller than gpTop - SNAP_GAP_PX
    });
    expect(result.top).toBe(0);
  });

  it('scales correctly with a larger stripScaledHeight at uiScale=2', () => {
    const result = computeStripScreenPosition({
      gamePanelLeft: 100,
      gamePanelTop: 500,
      stripScaledHeight: 30 * 2,
    });
    expect(result).toEqual({ left: 100, top: 500 - SNAP_GAP_PX - 60 });
  });
});

describe('dampedInfoboxScale', () => {
  it('is parity (1.0) at uiScale 1.0', () => {
    expect(dampedInfoboxScale(1)).toBe(1);
  });

  it('grows at ~0.35x rate above 1.0 (1.35 at the 2.0 cap)', () => {
    expect(dampedInfoboxScale(2)).toBeCloseTo(1.35, 5);
    expect(dampedInfoboxScale(1.5)).toBeCloseTo(1.175, 5);
  });
});

describe('infoboxContentScale', () => {
  it('is parity (1.0) at uiScale 1.0', () => {
    expect(infoboxContentScale(1)).toBe(1);
  });

  it('dampens the strip against the fixed-size HUD instead of growing it 1:1', () => {
    expect(infoboxContentScale(2)).toBeCloseTo(0.675, 5);
    expect(infoboxContentScale(2) * 2).toBeCloseTo(dampedInfoboxScale(2), 5);
    expect(infoboxContentScale(1.5) * 1.5).toBeCloseTo(dampedInfoboxScale(1.5), 5);
  });

  it('clamps to <=1 so the strip never grows faster than the linear baseline', () => {
    expect(infoboxContentScale(0.5)).toBe(1);
  });

  it('degrades to parity for a non-positive scale', () => {
    expect(infoboxContentScale(0)).toBe(1);
    expect(infoboxContentScale(-1)).toBe(1);
  });
});

describe('computeInfoboxDefaultPosition across client layouts', () => {
  // The strip aligns its leading edge with the game panel's and clears its top edge, so
  // the box it attaches to differs per layout: modern's 204x275 body vs classic/fixed's
  // taller side column.
  const GAME_PANEL: UIPosition = { x: 0, y: 0, anchorX: 'right', anchorY: 'bottom' };

  it('defaults to the modern panel body when no metrics are supplied', () => {
    const withDefault = computeInfoboxDefaultPosition({ panelWidth: 100, panelHeight: 20, uiScale: 1 });
    const withModern = computeInfoboxDefaultPosition({
      panelWidth: 100,
      panelHeight: 20,
      uiScale: 1,
      gamePanelMetrics: MODERN_PANEL,
    });

    expect(withDefault).toEqual(withModern);
  });

  it('clears the taller classic column instead of the modern body', () => {
    const modern = computeInfoboxDefaultPosition({
      panelWidth: 100,
      panelHeight: 20,
      uiScale: 1,
      gamePanelPosition: GAME_PANEL,
      gamePanelMetrics: MODERN_PANEL,
    });
    const classic = computeInfoboxDefaultPosition({
      panelWidth: 100,
      panelHeight: 20,
      uiScale: 1,
      gamePanelPosition: GAME_PANEL,
      gamePanelMetrics: CLASSIC_COLUMN,
    });

    expect(classic.y - modern.y).toBe(CLASSIC_COLUMN.height - MODERN_PANEL.height);
    expect(classic.x - modern.x).toBe(CLASSIC_COLUMN.width - MODERN_PANEL.width);
  });

  it('uses the fixed side column for fixed layout', () => {
    expect(gamePanelAttachmentMetrics('fixed')).toEqual(FIXED_SIDE_COLUMN_SIZE);
    expect(gamePanelAttachmentMetrics('classic')).toEqual(CLASSIC_COLUMN);
    expect(gamePanelAttachmentMetrics('modern')).toEqual(MODERN_PANEL);
  });
});
