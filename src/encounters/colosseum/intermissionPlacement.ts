/**
 * Where the modifier choice sits: along the top of the scene, never over its middle, where the
 * camera keeps the player (DESIGN.md, Layout: the game frame is protected).
 *
 * A desktop's panel hangs from the top of the visible scene, which in the Fixed client is not the
 * window (the side panel and the chatbox take the rest), centered on it but clear of the launcher
 * column at its top left, where the Practice session sits.
 *
 * The Mobile layout's sheet sits along the top of the scene, clear of the native chrome pinned
 * there (the left column, and the minimap with its orbs at the top right). In landscape the band
 * between the column and the minimap is wide enough, so the sheet sits at the top of it. In
 * portrait it is not, so the sheet drops below the minimap, spans the frame and stops above the
 * hotkeys, tab rail and side panel in the middle of the frame.
 */

import { osmChromeLayout, osmHotkeysPlacement } from '../../layout/osmClientLayout';
import { type OsmFrame, osmCssRect, osmLeftColumnRight } from '../../layout/osmFrame';
import type { Rect } from '../../layout/osrsClientLayout';
import { PANE_WIDTH } from '../../layout/topChromeLayout';

/** The desktop panel's place, in window CSS pixels, whole. */
export interface IntermissionScenePlacement {
  /** The visible scene's top and bottom: the panel hangs from the top and never passes the bottom. */
  readonly top: number;
  readonly bottom: number;
  /** The panel's own left edge and width; the hidden bar starts at the same corner. */
  readonly panelLeft: number;
  readonly panelWidth: number;
}

/** Three tiles of the longest simulated names ("Blasphemy III") and the "+N" tile, on one row. */
const PANEL_WIDTH = 340;
/** Kept clear of the scene's edges and of the launcher column. */
const PANEL_MARGIN = 8;

export function intermissionScenePlacement(scene: Rect): IntermissionScenePlacement {
  const left = Math.round(scene.x);
  const right = Math.round(scene.x + scene.width);
  const panelWidth = Math.max(0, Math.min(PANEL_WIDTH, right - left - 2 * PANEL_MARGIN));
  // Placed here rather than by auto margins, so an odd remainder cannot leave its text on a half pixel.
  const centered = left + Math.floor((right - left - panelWidth) / 2);
  // Clear of a full-width pane's column where the scene leaves room; otherwise as far right as the
  // scene allows, which in the Fixed client (a 152px column on a 512px scene) still clears it.
  const clearOfColumn = Math.min(left + PANE_WIDTH + PANEL_MARGIN, right - PANEL_MARGIN - panelWidth);
  return {
    top: Math.round(scene.y),
    bottom: Math.round(scene.y + scene.height),
    panelLeft: Math.max(centered, clearOfColumn, left),
    panelWidth,
  };
}

export interface IntermissionSheetPlacement {
  /** Viewport CSS pixels, whole. */
  readonly top: number;
  readonly left: number;
  readonly width: number;
  /** The tallest the sheet may grow before its tiles scroll: down to the chrome or the frame's foot. */
  readonly maxHeight: number;
}

const SHEET_WIDTH = 380;
/** Narrower than this between the column and the minimap, the sheet goes below the minimap. */
const MIN_TOP_BAND = 320;
const GAP = 6;

export function intermissionSheetPlacement(frame: OsmFrame, minimapHidden = false): IntermissionSheetPlacement {
  const chrome = osmChromeLayout(frame.size, false, false, minimapHidden);
  const map = osmCssRect(frame, chrome.mapContainer);
  const frameLeft = frame.origin.x;
  const frameRight = frame.origin.x + Math.round(frame.size.width * frame.scale);
  const frameBottom = frame.origin.y + Math.round(frame.size.height * frame.scale);
  const besideLeft = osmLeftColumnRight(frame) + GAP;
  const besideRight = map.x - GAP;
  const beside = besideRight - besideLeft >= MIN_TOP_BAND;
  const bandLeft = beside ? besideLeft : frameLeft + GAP;
  const bandRight = beside ? besideRight : frameRight - GAP;
  const width = Math.max(0, Math.min(SHEET_WIDTH, bandRight - bandLeft));
  const top = beside ? frame.origin.y + GAP : Math.round(map.y + map.height + GAP);
  // Spanning the frame, the sheet meets the chrome in its middle: the expanded hotkeys (the
  // higher of their two states) on the left, the tab rail and side panel on the right.
  const chromeTop = beside
    ? frameBottom
    : Math.min(
        osmCssRect(frame, osmHotkeysPlacement(frame.size.height, false)).y,
        osmCssRect(frame, chrome.tabRail).y,
        osmCssRect(frame, chrome.sidePanel).y,
      );
  return {
    top,
    left: Math.round(bandLeft + (bandRight - bandLeft - width) / 2),
    width,
    maxHeight: Math.max(0, Math.floor(chromeTop - GAP - top)),
  };
}
