/**
 * The spawn layout map's plane: a grid of square tiles over inclusive local bounds, at one integer
 * CSS-pixel tile size, drawn north up or turned a whole number of quarter turns clockwise. Turning is
 * a view of the same tiles: positions in and out are always local tile coordinates, never turned.
 * Kept apart from `SpawnLayoutMap.tsx` so scripts and data modules can project tiles without loading
 * the component and its stylesheet.
 */
import type { Coordinate } from '../types/simulation';

/** Local tiles a map plane covers, inclusive, north up. */
export interface SpawnMapBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface SpawnMapBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Clockwise turn of the drawn plane, in degrees: 90 puts north on the right, 180 at the bottom. */
export type SpawnMapRotation = 0 | 90 | 180 | 270;

export const SPAWN_MAP_ROTATIONS: readonly SpawnMapRotation[] = [0, 90, 180, 270];

/** A stored value as a rotation, north up for anything else. */
export function spawnMapRotation(value: unknown): SpawnMapRotation {
  return SPAWN_MAP_ROTATIONS.find((rotation) => rotation === value) ?? 0;
}

/** The drawn plane's size in tiles: a quarter turn swaps the bounds' columns and rows. */
export function spawnMapPlaneTiles(bounds: SpawnMapBounds, rotation: SpawnMapRotation = 0) {
  const width = bounds.maxX - bounds.minX + 1;
  const height = bounds.maxY - bounds.minY + 1;
  return rotation % 180 === 0 ? { columns: width, rows: height } : { columns: height, rows: width };
}

/** Pixel projection for a plane over `bounds`. Positions are southwest tile anchors. */
export function spawnMapTileBox(
  bounds: SpawnMapBounds,
  [x, y]: Readonly<Coordinate>,
  size: number,
  tileSize: number,
  height = size,
  rotation: SpawnMapRotation = 0,
): SpawnMapBox {
  // North up, in tiles, then turned about the plane.
  const left = x - bounds.minX;
  const top = bounds.maxY + 1 - y - height;
  const width = bounds.maxX - bounds.minX + 1;
  const depth = bounds.maxY - bounds.minY + 1;
  const [l, t, w, h] =
    rotation === 90
      ? [depth - top - height, left, height, size]
      : rotation === 180
        ? [width - left - size, depth - top - height, size, height]
        : rotation === 270
          ? [top, width - left - size, height, size]
          : [left, top, size, height];
  return { left: l * tileSize, top: t * tileSize, width: w * tileSize, height: h * tileSize };
}

/**
 * The tile under a point of the drawn plane, given as fractions of its width and height (each in
 * [0, 1)). The inverse of `spawnMapTileBox`.
 */
export function spawnMapTileAt(
  bounds: SpawnMapBounds,
  rotation: SpawnMapRotation,
  across: number,
  down: number,
): Coordinate {
  const { columns, rows } = spawnMapPlaneTiles(bounds, rotation);
  const column = Math.min(columns - 1, Math.max(0, Math.floor(across * columns)));
  const row = Math.min(rows - 1, Math.max(0, Math.floor(down * rows)));
  const width = bounds.maxX - bounds.minX + 1;
  const depth = bounds.maxY - bounds.minY + 1;
  // Back to the north-up column (east) and row (south) the turned tile came from.
  const [east, south] =
    rotation === 90
      ? [row, depth - 1 - column]
      : rotation === 180
        ? [width - 1 - column, depth - 1 - row]
        : rotation === 270
          ? [width - 1 - row, column]
          : [column, row];
  return [bounds.minX + east, bounds.maxY - south];
}

/**
 * CSS transform that turns a north-up layer of the whole plane (origin at its top-left corner) onto
 * the drawn plane. Whole-tile translations keep a pixel-aligned layer on the pixel grid.
 */
export function spawnMapLayerTransform(
  bounds: SpawnMapBounds,
  rotation: SpawnMapRotation,
  tileSize: number,
): string | undefined {
  const width = (bounds.maxX - bounds.minX + 1) * tileSize;
  const depth = (bounds.maxY - bounds.minY + 1) * tileSize;
  if (rotation === 90) return `translate(${depth}px, 0px) rotate(90deg)`;
  if (rotation === 180) return `translate(${width}px, ${depth}px) rotate(180deg)`;
  if (rotation === 270) return `translate(0px, ${width}px) rotate(270deg)`;
  return undefined;
}

/** Fit one square, integer CSS-pixel tile scale; never stretch the two axes independently. */
export function fitSpawnMapTileSize(bounds: SpawnMapBounds, width: number, height: number): number {
  const { columns, rows } = spawnMapPlaneTiles(bounds);
  return Math.max(1, Math.floor(Math.min(width / columns, height / rows)));
}
