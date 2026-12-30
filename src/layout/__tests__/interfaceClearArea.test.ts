import { describe, expect, it } from 'vitest';
import {
  type InterfaceClearArea,
  interfaceClearArea,
  placeInterfaceContent,
  scaleClearArea,
} from '../interfaceClearArea';
import { osmChromeScale } from '../osmClientLayout';
import { osmFrame } from '../osmFrame';
import type { Rect, Size } from '../osrsClientLayout';

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const PANEL: Size = { width: 240, height: 144 };

function mobile(viewport: Size, panelOpen: boolean, insets = NO_INSETS) {
  const scale = osmChromeScale({ interfaceScaling: 400, devicePixelRatio: 3, viewport, safeAreaInsets: insets });
  return {
    frame: osmFrame(viewport, insets, scale),
    side: { panelOpen, tabsCollapsed: false, panelOnLeft: false },
    hotkeysCollapsed: false,
  };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (a: Rect, b: Rect) =>
  a.x >= b.x - 1e-9 &&
  a.y >= b.y - 1e-9 &&
  a.x + a.width <= b.x + b.width + 1e-9 &&
  a.y + a.height <= b.y + b.height + 1e-9;

function placedRect(size: Size, view: Size, area: InterfaceClearArea): Rect {
  const placed = placeInterfaceContent(size, view, area);
  return { x: placed.x, y: placed.y, width: size.width * placed.scale, height: size.height * placed.scale };
}

describe('interfaceClearArea', () => {
  it('is the whole view with nothing to dodge on desktop', () => {
    const view = { x: 240, y: 0, width: 1200, height: 800 };
    expect(interfaceClearArea(view, null)).toEqual({ bounds: { x: 0, y: 0, width: 1200, height: 800 }, chrome: [] });
  });

  it('is the gameframe, less the native chrome, in a portrait phone', () => {
    const view = { x: 0, y: 0, width: 390, height: 844 };
    const insets = { top: 47, right: 0, bottom: 34, left: 0 };
    const state = mobile(view, true, insets);
    const area = interfaceClearArea(view, state);
    expect(area.bounds).toEqual({ x: 0, y: 47, width: 390, height: 844 - 47 - 34 });
    // The map block, the rail, the left column's three pieces and the open side panel.
    expect(area.chrome).toHaveLength(6);
    for (const rect of area.chrome) expect(overlaps(rect, area.bounds)).toBe(true);
    // The side panel sits right of the left column, across the middle of the screen.
    const side = area.chrome[area.chrome.length - 1];
    expect(side.x).toBeGreaterThan(0);
    expect(side.y + side.height / 2).toBeCloseTo(47 + (844 - 81) / 2 + 87 * state.frame.scale, -1);
    expect(interfaceClearArea(view, mobile(view, false, insets)).chrome).toHaveLength(5);
  });

  it('is the gameframe less the native chrome in a landscape phone, in the slot box’s own pixels', () => {
    const view = { x: 0, y: 0, width: 844, height: 390 };
    const insets = { top: 0, right: 47, bottom: 21, left: 47 };
    const area = interfaceClearArea(view, mobile(view, true, insets));
    expect(area.bounds).toEqual({ x: 47, y: 0, width: 844 - 94, height: 390 - 21 });
    const shifted = interfaceClearArea({ ...view, x: 10, y: 5 }, mobile(view, true, insets));
    // Clipped to the box: the gameframe's top row is above it.
    expect(shifted.bounds).toEqual({ x: 37, y: 0, width: 844 - 94, height: 390 - 21 - 5 });
    expect(shifted.chrome[0].x).toBe(area.chrome[0].x - 10);
  });

  it('adds the HUD drawn over the view (the boss HP bar) to the chrome while it is shown, in the slot box’s own pixels', () => {
    const view = { x: 240, y: 10, width: 1200, height: 800 };
    const bar = { x: 736, y: 14, width: 208, height: 42 };
    expect(interfaceClearArea(view, null, [bar])).toEqual({
      bounds: { x: 0, y: 0, width: 1200, height: 800 },
      chrome: [{ x: 496, y: 4, width: 208, height: 42 }],
    });
    // Hidden (toggled off, or no boss), it is not passed, and nothing is dodged.
    expect(interfaceClearArea(view, null, []).chrome).toEqual([]);
    // Dragged off the view, it is not chrome over it.
    expect(interfaceClearArea(view, null, [{ ...bar, x: 0 }]).chrome).toEqual([]);
    // In Mobile it joins the native chrome.
    const phone = { x: 0, y: 0, width: 844, height: 390 };
    const insets = { top: 0, right: 47, bottom: 21, left: 47 };
    const native = interfaceClearArea(phone, mobile(phone, true, insets)).chrome;
    const mobileBar = { x: 347, y: 4, width: 150, height: 42 };
    expect(interfaceClearArea(phone, mobile(phone, true, insets), [mobileBar]).chrome).toEqual([...native, mobileBar]);
  });

  it('divides into interface pixels', () => {
    const area = { bounds: { x: 10, y: 20, width: 300, height: 400 }, chrome: [{ x: 2, y: 4, width: 6, height: 8 }] };
    expect(scaleClearArea(area, 2)).toEqual({
      bounds: { x: 5, y: 10, width: 150, height: 200 },
      chrome: [{ x: 1, y: 2, width: 3, height: 4 }],
    });
  });
});

describe('placeInterfaceContent', () => {
  it('centres the content on the view, exactly as before, wherever that is clear', () => {
    for (const view of [
      { width: 875, height: 575 },
      { width: 1750, height: 1150 },
      { width: 3500, height: 575 },
      { width: 400, height: 300 },
    ]) {
      const area = interfaceClearArea({ x: 0, y: 0, ...view }, null);
      expect(placeInterfaceContent(PANEL, view, area)).toEqual({
        x: (view.width - PANEL.width) / 2,
        y: (view.height - PANEL.height) / 2,
        scale: 1,
      });
    }
    expect(placeInterfaceContent(PANEL, { width: 875, height: 575 }, null)).toEqual({ x: 317.5, y: 215.5, scale: 1 });
  });

  it('keeps the centred place in a landscape phone, where the native chrome leaves it clear', () => {
    for (const panelOpen of [false, true]) {
      const view = { x: 0, y: 0, width: 844, height: 390 };
      const state = mobile(view, panelOpen);
      const area = scaleClearArea(interfaceClearArea(view, state), state.frame.scale);
      const interfaceView = { width: view.width / state.frame.scale, height: view.height / state.frame.scale };
      const placed = placeInterfaceContent(PANEL, interfaceView, area);
      expect(placed.scale).toBe(1);
      expect(placed.x).toBeCloseTo((interfaceView.width - PANEL.width) / 2);
      expect(placed.y).toBeCloseTo((interfaceView.height - PANEL.height) / 2);
    }
  });

  it('moves the content to the nearest clear place in a portrait phone with the side panel open', () => {
    const view = { x: 0, y: 0, width: 390, height: 844 };
    const state = mobile(view, true);
    const area = scaleClearArea(interfaceClearArea(view, state), state.frame.scale);
    const interfaceView = { width: view.width / state.frame.scale, height: view.height / state.frame.scale };
    const centred = { x: (interfaceView.width - 240) / 2, y: (interfaceView.height - 144) / 2, ...PANEL };
    // The bug: centred on the view, the panel sits behind the side panel.
    expect(area.chrome.some((rect) => overlaps(centred, rect))).toBe(true);
    const placed = placedRect(PANEL, interfaceView, area);
    expect(placed.width).toBe(240);
    expect(placed.x).toBeCloseTo(centred.x);
    // Straight up, to sit on the side panel's top edge.
    const side = area.chrome[area.chrome.length - 1];
    expect(placed.y + placed.height).toBeCloseTo(side.y);
    expect(inside(placed, area.bounds)).toBe(true);
    for (const rect of area.chrome) expect(overlaps(placed, rect)).toBe(false);
  });

  it('shrinks the content to the largest size that fits clear, when no clear place holds it whole', () => {
    const area = {
      bounds: { x: 0, y: 0, width: 200, height: 300 },
      chrome: [{ x: 0, y: 100, width: 200, height: 100 }],
    };
    const placed = placedRect(PANEL, { width: 200, height: 300 }, area);
    // 200 by 100 either side of the band holds it at 100 / 144.
    expect(placed.height).toBeCloseTo(100, 1);
    expect(placed.height).toBeLessThanOrEqual(100);
    expect(inside(placed, area.bounds)).toBe(true);
    expect(overlaps(placed, area.chrome[0])).toBe(false);
    // Into the half nearer the centre: both are as near, so the first found, the upper one.
    expect(placed.y + placed.height).toBeLessThanOrEqual(100);
  });

  it('fits a view too small for it, rather than overflowing out of the view', () => {
    const view = { width: 120, height: 100 };
    const placed = placedRect(PANEL, view, interfaceClearArea({ x: 0, y: 0, ...view }, null));
    expect(placed.width).toBeCloseTo(120, 1);
    expect(inside(placed, { x: 0, y: 0, ...view })).toBe(true);
  });

  it('fits the bounds over the chrome when no clear place holds even a quarter of it', () => {
    const area = { bounds: { x: 0, y: 0, width: 240, height: 144 }, chrome: [{ x: 0, y: 0, width: 240, height: 144 }] };
    expect(placeInterfaceContent(PANEL, { width: 240, height: 144 }, area)).toEqual({ x: 0, y: 0, scale: 1 });
  });
});
