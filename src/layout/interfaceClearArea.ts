/**
 * Where an encounter interface's interactive content may sit in the game view: the part of the view the client's chrome leaves clear, and the place a piece of content takes in it.
 *
 * The encounter interface slot covers the whole visible scene, so an interface's decoration (the Strangle's vine frame) frames the whole view, as in the client, where the interface is laid out in a root the size of the view. Only its interactive content keeps clear of the chrome drawn over the scene. On desktop the clear area is the whole view (Grid's `visibleSceneRect` already leaves out the drawers, and Fixed's scene is the frame's own); of the desktop HUD only the boss HP bar is dodged, so at a small window and a high UI scale the resizable side panel, minimap or chatbox can still cover the content. In the Mobile layout the native chrome is drawn over the scene: the clear area is the gameframe (the viewport less the safe area) with the map block, the left column, the tab rail and an open side panel to dodge.
 */
import { type OsmFrame, osmCssRect } from './osmFrame';
import { type OsmSidePanelState, osmChromeRects } from './osmHud';
import type { Rect, Size } from './osrsClientLayout';

export interface InterfaceClearArea {
  /** The part of the view content may use, in the view's own pixels. */
  readonly bounds: Rect;
  /** Chrome drawn over `bounds` that content must not sit under, in the same pixels. */
  readonly chrome: readonly Rect[];
}

/** The Mobile layout's chrome state, as Grid draws it. */
export interface MobileInterfaceChrome {
  readonly frame: OsmFrame;
  readonly side: OsmSidePanelState;
  readonly hotkeysCollapsed: boolean;
  readonly minimapHidden?: boolean;
}

function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

/**
 * The clear area of the slot box `view` (in the frame's CSS pixels), returned in the box's own pixels. `mobile` is the Mobile layout's chrome, null in every other layout. `hud` is the HUD drawn over the view that content keeps clear of in any layout, where it is now on screen (the boss HP bar while it is shown), in the same pixels as `view`.
 */
export function interfaceClearArea(
  view: Rect,
  mobile: MobileInterfaceChrome | null,
  hud: readonly Rect[] = [],
): InterfaceClearArea {
  const whole: Rect = { x: 0, y: 0, width: view.width, height: view.height };
  const local = (rect: Rect): Rect => ({ ...rect, x: rect.x - view.x, y: rect.y - view.y });
  let bounds = whole;
  let native: Rect[] = [];
  if (mobile) {
    const { frame } = mobile;
    const gameframe = local(osmCssRect(frame, { x: 0, y: 0, width: frame.size.width, height: frame.size.height }));
    bounds = intersect(whole, gameframe) ?? whole;
    native = osmChromeRects(mobile);
  }
  const chrome = [...native, ...hud].map(local).filter((rect) => intersect(rect, bounds) !== null);
  return { bounds, chrome };
}

/** The clear area divided by `scale`: CSS pixels into the interface pixels an overlay lays out in. */
export function scaleClearArea(area: InterfaceClearArea, scale: number): InterfaceClearArea {
  const divide = (rect: Rect): Rect => ({
    x: rect.x / scale,
    y: rect.y / scale,
    width: rect.width / scale,
    height: rect.height / scale,
  });
  return { bounds: divide(area.bounds), chrome: area.chrome.map(divide) };
}

/** Where content goes: its top-left corner in the view, and the scale it is drawn at (1 for its own size). */
export interface InterfacePlacement {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** Below this the content is too small to use, so it is fitted over the chrome instead. */
const MIN_CLEAR_SCALE = 0.25;
/** Bisection steps for the largest clear scale, to about a millionth of the content's size. */
const SCALE_STEPS = 20;

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * The clear place nearest `preferred` for content of `size`, or null when there is none. The nearest free corner always has each coordinate either at `preferred`'s or against an edge of the bounds or of a piece of chrome, so those candidates are enough.
 */
function nearestClear(size: Size, preferred: { x: number; y: number }, area: InterfaceClearArea) {
  const { bounds, chrome } = area;
  const maxX = bounds.x + bounds.width - size.width;
  const maxY = bounds.y + bounds.height - size.height;
  if (maxX < bounds.x - 1e-9 || maxY < bounds.y - 1e-9) return null;
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
  const xs = [preferred.x, bounds.x, maxX, ...chrome.flatMap((rect) => [rect.x - size.width, rect.x + rect.width])];
  const ys = [preferred.y, bounds.y, maxY, ...chrome.flatMap((rect) => [rect.y - size.height, rect.y + rect.height])];
  let best: { x: number; y: number } | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const rawY of ys) {
    const y = clamp(rawY, bounds.y, maxY);
    for (const rawX of xs) {
      const x = clamp(rawX, bounds.x, maxX);
      const distance = (x - preferred.x) ** 2 + (y - preferred.y) ** 2;
      if (distance >= bestDistance) continue;
      const candidate = { x, y, width: size.width, height: size.height };
      if (chrome.every((rect) => !overlaps(candidate, rect))) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  }
  return best;
}

/**
 * Where content of `size` goes in `view` (both in interface pixels), given the view's clear area in the same pixels.
 *
 * - Centred on the view, at its own size, wherever that is clear: every desktop view the content fits in, and a landscape phone, where the native chrome leaves the middle clear. The centre is the view's, not the clear area's, so an interface keeps its place inside its own decoration.
 * - Otherwise at its own size in the clear place nearest that centre (a portrait phone with the side panel open puts it above the panel).
 * - Where no clear place holds it whole, shrunk to the largest size a clear place holds, nearest the centre, so every part of it can still be pressed.
 * - Where none holds it even at a quarter of its size, fitted to the bounds over the chrome.
 *
 * With no clear area, centred on the view at its own size.
 */
export function placeInterfaceContent(size: Size, view: Size, area: InterfaceClearArea | null): InterfacePlacement {
  const centred = (scale: number) => ({
    x: (view.width - size.width * scale) / 2,
    y: (view.height - size.height * scale) / 2,
  });
  if (!area) return { ...centred(1), scale: 1 };
  const at = (scale: number) =>
    nearestClear({ width: size.width * scale, height: size.height * scale }, centred(scale), area);
  const whole = at(1);
  if (whole) return { ...whole, scale: 1 };
  if (at(MIN_CLEAR_SCALE)) {
    let fits = MIN_CLEAR_SCALE;
    let fails = 1;
    for (let step = 0; step < SCALE_STEPS; step += 1) {
      const middle = (fits + fails) / 2;
      if (at(middle)) fits = middle;
      else fails = middle;
    }
    const place = at(fits);
    if (place) return { ...place, scale: fits };
  }
  const { bounds } = area;
  const scale = Math.min(1, bounds.width / size.width, bounds.height / size.height);
  return {
    x: bounds.x + (bounds.width - size.width * scale) / 2,
    y: bounds.y + (bounds.height - size.height * scale) / 2,
    scale,
  };
}
