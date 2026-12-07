import { describe, expect, it } from 'vitest';
import {
  OSM_INTERFACE_SCALING_DEFAULT,
  osmChromeLayout,
  osmChromeScale,
  osmHotkeysPlacement,
} from '../../../layout/osmClientLayout';
import { osmCssRect, osmFrame, osmLeftColumnRight } from '../../../layout/osmFrame';
import { FIXED_FRAME, FIXED_MINIMAP, FIXED_VIEWPORT } from '../../../layout/osrsClientLayout';
import { intermissionScenePlacement, intermissionSheetPlacement } from '../intermissionPlacement';

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

function frameFor(width: number, height: number) {
  const viewport = { width, height };
  const scale = osmChromeScale({
    interfaceScaling: OSM_INTERFACE_SCALING_DEFAULT,
    devicePixelRatio: 1,
    viewport,
    safeAreaInsets: NO_INSETS,
  });
  return osmFrame(viewport, NO_INSETS, scale);
}

describe('intermissionSheetPlacement', () => {
  it('sits along the top between the left column and the minimap in landscape', () => {
    const frame = frameFor(844, 390);
    const map = osmCssRect(frame, osmChromeLayout(frame.size, false).mapContainer);
    const sheet = intermissionSheetPlacement(frame);
    expect(sheet.top).toBe(6);
    expect(sheet.width).toBe(380);
    expect(sheet.left).toBeGreaterThan(osmLeftColumnRight(frame));
    expect(sheet.left + sheet.width).toBeLessThan(map.x);
    // Nothing below it in the band: it may grow to the frame's foot.
    expect(sheet.maxHeight).toBe(390 - 6 - sheet.top);
  });

  it('takes the space a hidden minimap leaves', () => {
    const shown = intermissionSheetPlacement(frameFor(390, 844));
    const hidden = intermissionSheetPlacement(frameFor(390, 844), true);
    expect(hidden.top).toBeLessThan(shown.top);
    expect(hidden.maxHeight).toBeGreaterThan(shown.maxHeight);
  });

  it('drops below the minimap and spans the frame in portrait, where the top band is too narrow', () => {
    const frame = frameFor(390, 844);
    const map = osmCssRect(frame, osmChromeLayout(frame.size, false).mapContainer);
    const sheet = intermissionSheetPlacement(frame);
    expect(sheet.top).toBeGreaterThan(map.y + map.height);
    expect(sheet.width).toBe(378);
    expect(sheet.left).toBe(6);
    // It stops above the chrome in the frame's middle: the hotkeys on the left, the tab rail and
    // side panel on the right, whichever is highest.
    const chrome = osmChromeLayout(frame.size, false);
    const chromeTop = Math.min(
      osmCssRect(frame, osmHotkeysPlacement(frame.size.height, false)).y,
      osmCssRect(frame, chrome.tabRail).y,
      osmCssRect(frame, chrome.sidePanel).y,
    );
    expect(sheet.top + sheet.maxHeight).toBeLessThanOrEqual(chromeTop - 6);
    expect(sheet.top + sheet.maxHeight).toBeGreaterThan(chromeTop - 8);
  });
});

describe('intermissionScenePlacement', () => {
  it("sits on the Fixed client's scene, not the window, clear of the Practice column at its top left", () => {
    // The 765x503 Fixed frame at the window's origin: its scene is 512x334 at (4, 4). Fixed 1x's
    // Practice session is 152 wide at the scene's 4px inset, so it ends at x 160.
    const placement = intermissionScenePlacement(FIXED_VIEWPORT);
    expect(placement).toEqual({ top: 4, bottom: 338, panelLeft: 168, panelWidth: 340 });
    expect(placement.panelLeft).toBeGreaterThanOrEqual(4 + 4 + 152 + 8);
    // As far right as the scene allows, keeping its margin, never into the side panel.
    expect(placement.panelLeft + placement.panelWidth).toBe(516 - 8);
    expect(placement.panelLeft + placement.panelWidth).toBeLessThanOrEqual(FIXED_MINIMAP.x);
    expect(placement.panelLeft + placement.panelWidth / 2).not.toBe(FIXED_FRAME.width / 2);
  });

  it('centers on a wide scene, where the launcher column is far to its left', () => {
    const placement = intermissionScenePlacement({ x: 0, y: 0, width: 1280, height: 720 });
    expect(placement).toEqual({ top: 0, bottom: 720, panelLeft: 470, panelWidth: 340 });
  });

  it('follows the frame where the window places it, on whole pixels, and narrows to a small scene', () => {
    // A centered frame, as a wide window draws it, with a fractional offset.
    const placement = intermissionScenePlacement({ x: 300.5, y: 100.25, width: 512, height: 334 });
    expect(placement.panelLeft).toBe(465);
    expect(placement.top).toBe(100);
    const narrow = intermissionScenePlacement({ x: 0, y: 0, width: 300, height: 200 });
    expect(narrow.panelWidth).toBe(284);
    expect(narrow.panelLeft).toBe(8);
  });
});
