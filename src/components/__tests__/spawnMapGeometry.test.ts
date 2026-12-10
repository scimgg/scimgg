import { describe, expect, it } from 'vitest';
import type { Coordinate } from '../../types/simulation';
import {
  fitSpawnMapTileSize,
  SPAWN_MAP_ROTATIONS,
  spawnMapLayerTransform,
  spawnMapPlaneTiles,
  spawnMapRotation,
  spawnMapTileAt,
  spawnMapTileBox,
} from '../spawnMapGeometry';

/** Five columns by four rows, away from the origin, so a swapped or mirrored axis cannot pass. */
const BOUNDS = { minX: 2, maxX: 6, minY: 10, maxY: 13 };
const TILE = 10;
const TILES: Coordinate[] = [];
for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x++) for (let y = BOUNDS.minY; y <= BOUNDS.maxY; y++) TILES.push([x, y]);

/** Where `spawnMapLayerTransform` (origin 0 0) puts a north-up layer point. */
function throughLayer(rotation: (typeof SPAWN_MAP_ROTATIONS)[number], [px, py]: readonly [number, number]) {
  const transform = spawnMapLayerTransform(BOUNDS, rotation, TILE);
  if (!transform) return [px, py];
  const [, tx, ty, degrees] = transform.match(/translate\((-?\d+)px, (-?\d+)px\) rotate\((\d+)deg\)/)!.map(Number);
  const radians = (degrees! * Math.PI) / 180;
  const [cos, sin] = [Math.round(Math.cos(radians)), Math.round(Math.sin(radians))];
  return [tx! + px * cos - py * sin, ty! + px * sin + py * cos];
}

describe('spawn map turns', () => {
  it('puts north up, right, down and left, swapping the plane on a quarter turn', () => {
    const northWest: Coordinate = [BOUNDS.minX, BOUNDS.maxY];
    const corner = (rotation: (typeof SPAWN_MAP_ROTATIONS)[number]) => {
      const { left, top } = spawnMapTileBox(BOUNDS, northWest, 1, TILE, 1, rotation);
      return [left, top];
    };
    expect(corner(0)).toEqual([0, 0]);
    expect(corner(90)).toEqual([3 * TILE, 0]);
    expect(corner(180)).toEqual([4 * TILE, 3 * TILE]);
    expect(corner(270)).toEqual([0, 4 * TILE]);
    expect(spawnMapPlaneTiles(BOUNDS, 90)).toEqual({ columns: 4, rows: 5 });
    expect(spawnMapPlaneTiles(BOUNDS, 180)).toEqual({ columns: 5, rows: 4 });
  });

  it('fits all four views in one square frame without a change of scale', () => {
    const side = 396;
    const arena = { minX: 0, maxX: 32, minY: 0, maxY: 33 };
    const tile = fitSpawnMapTileSize(arena, side, side);
    expect(tile).toBe(11);
    for (const turn of SPAWN_MAP_ROTATIONS) {
      const { columns, rows } = spawnMapPlaneTiles(arena, turn);
      expect(Math.max(columns, rows) * tile).toBe(374);
      expect(columns * rows * tile ** 2).toBe(363 * 374);
    }
  });

  it.each(SPAWN_MAP_ROTATIONS)('at %s degrees, a tap at any tile’s middle reads back that tile', (rotation) => {
    const { columns, rows } = spawnMapPlaneTiles(BOUNDS, rotation);
    for (const tile of TILES) {
      const box = spawnMapTileBox(BOUNDS, tile, 1, TILE, 1, rotation);
      const across = (box.left + TILE / 2) / (columns * TILE);
      const down = (box.top + TILE / 2) / (rows * TILE);
      expect(spawnMapTileAt(BOUNDS, rotation, across, down)).toEqual(tile);
    }
  });

  it.each(SPAWN_MAP_ROTATIONS)('at %s degrees, the turned terrain layer lands under every footprint', (rotation) => {
    for (const [size, height] of [
      [1, 1],
      [3, 3],
      [2, 1],
    ]) {
      const tile: Coordinate = [3, 11];
      const flat = spawnMapTileBox(BOUNDS, tile, size!, TILE, height);
      const turned = spawnMapTileBox(BOUNDS, tile, size!, TILE, height, rotation);
      const corners = [
        throughLayer(rotation, [flat.left, flat.top]),
        throughLayer(rotation, [flat.left + flat.width, flat.top + flat.height]),
      ];
      const xs = corners.map(([x]) => x);
      const ys = corners.map(([, y]) => y);
      expect({
        left: Math.min(...xs!),
        top: Math.min(...ys!),
        width: Math.max(...xs!) - Math.min(...xs!),
        height: Math.max(...ys!) - Math.min(...ys!),
      }).toEqual(turned);
    }
  });

  it('reads anything but a quarter turn as north up', () => {
    expect([90, 180, 270, 0].map(spawnMapRotation)).toEqual([90, 180, 270, 0]);
    expect([45, 360, '90', null, undefined].map(spawnMapRotation)).toEqual([0, 0, 0, 0, 0]);
  });
});
