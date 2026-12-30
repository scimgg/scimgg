/**
 * RuneLite marker coordinates are region-local: `regionId` is a map square (`x << 8 | y`) and
 * `regionX`/`regionY` the tile within it (0-63). Simulation (0, 0) is the south-west tile of the
 * encounter's origin square, so a marker in the square `(dx, dy)` from the origin sits at
 * simulation `(dx * 64 + regionX, dy * 64 + regionY)`.
 *
 * Import keeps only points in the encounter footprint's arena squares. Export writes every marker,
 * in the region that holds its tile, so a marker outside the arena (in a scenery-only square or
 * beyond the footprint) is exported but not imported back.
 *
 * An arena that trades its square for another (`alternateArena`) has two regions over the same tiles, so its imported
 * markers keep theirs (`TileMarker.regionId`). A marker without one is drawn in both, so it is exported to both and
 * comes back as two, one per region: the format cannot tell that pair from two markers that only look alike, and those
 * must stay apart to be edited apart.
 *
 * RuneLite colors use alpha-first `#AARRGGBB`; local markers use `#RRGGBB` and separate opacity.
 */

import { type EncounterMapFootprint, resolveEncounterMapFootprint } from '../core/encounters/mapFootprint';
import { encounterRegistry } from '../encounters/registry';
import { normalizeMarkerArray } from '../hooks/tileMarkerState';
import { getEncounterRenderConfig, mapSquareRegionId, markerRegions } from '../render/scene/encounterRenderConfig';
import { MAP_SQUARE_SIZE } from '../rs/map/MapLoader';
import { getMapSquareOffsetOfTile } from '../rs/map/mapSquareBlock';
import type { RuneLiteGroundMarkerPoint, TileMarker } from '../types/tileMarkers';
import { DEFAULT_MARKER_COLOR, DEFAULT_MARKER_OPACITY } from '../types/tileMarkers';

export { copyToClipboard } from './clipboard';

export function parseRuneLiteColor(rlColor: string): { color: string; opacity: number } {
  const hex = rlColor.startsWith('#') ? rlColor.slice(1) : rlColor;

  if (hex.length === 8) {
    // #AARRGGBB
    const alpha = parseInt(hex.slice(0, 2), 16);
    const rgb = hex.slice(2);
    return {
      color: `#${rgb.toUpperCase()}`,
      opacity: Math.round((alpha / 255) * 100) / 100,
    };
  }

  if (hex.length === 6) {
    // #RRGGBB (no alpha)
    return { color: `#${hex.toUpperCase()}`, opacity: 1.0 };
  }

  return { color: DEFAULT_MARKER_COLOR, opacity: DEFAULT_MARKER_OPACITY };
}

function toRuneLiteColor(color: string, opacity: number): string {
  const hex = color.startsWith('#') ? color.slice(1) : color;
  const alpha = Math.round(Math.max(0, Math.min(1, opacity)) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `#${alpha}${hex.toUpperCase().padEnd(6, '0')}`;
}

// Resolve contract variants through their parent arena descriptor, the way tile packs and
// loadouts already do; a variant kind carries no map square of its own.
function getEncounterFootprint(encounterKind: string): EncounterMapFootprint | null {
  const desc = encounterRegistry.getDescriptorForKind(encounterKind);
  return desc ? resolveEncounterMapFootprint(desc) : null;
}

const isRegionTile = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < MAP_SQUARE_SIZE;

/**
 * Whether a pasted entry can be placed: an object with a numeric region and a whole tile (0-63)
 * inside it. Checked before the region's offset is added, so a tile past the region's edge cannot
 * land in the neighboring square.
 */
function isPlaceablePoint(point: unknown): point is RuneLiteGroundMarkerPoint {
  if (typeof point !== 'object' || point === null) return false;
  const { regionId, regionX, regionY } = point as Record<string, unknown>;
  return typeof regionId === 'number' && Number.isFinite(regionId) && isRegionTile(regionX) && isRegionTile(regionY);
}

/**
 * Each arena square's region id, mapped to where its tile (0, 0) sits in simulation coordinates.
 * Null for an encounter with no known arena.
 */
export function arenaRegionOffsets(
  encounterKind: string,
): ReadonlyMap<number, { readonly tileOffsetX: number; readonly tileOffsetY: number }> | null {
  const footprint = getEncounterFootprint(encounterKind);
  if (footprint === null) return null;
  const { origin } = footprint;
  const offsets = new Map(
    footprint.arenaBlock.map(({ dx, dy, tileOffsetX, tileOffsetY }) => [
      mapSquareRegionId({ x: origin.x + dx, y: origin.y + dy }),
      { tileOffsetX, tileOffsetY },
    ]),
  );
  // An alternate square lies over the origin's own tiles.
  const regions = markerRegions(getEncounterRenderConfig(encounterKind));
  if (regions) offsets.set(regions[1], { tileOffsetX: 0, tileOffsetY: 0 });
  return offsets;
}

export function importRuneLiteMarkers(jsonString: string, encounterKind: string): TileMarker[] | null {
  const arenaRegions = arenaRegionOffsets(encounterKind);
  if (arenaRegions === null) return null;
  const regions = markerRegions(getEncounterRenderConfig(encounterKind));

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
    if (!Array.isArray(parsed)) return null;
  } catch {
    return null;
  }

  const markers: Partial<TileMarker>[] = [];
  for (const point of parsed) {
    if (!isPlaceablePoint(point)) continue;
    const regionId = Math.round(point.regionId);
    const region = arenaRegions.get(regionId);
    if (!region) continue;

    // The JSON is whatever was on the clipboard, so `color` is only trusted to be a
    // string once checked; `parseRuneLiteColor` calls string methods on it.
    const { color, opacity } =
      typeof point.color === 'string'
        ? parseRuneLiteColor(point.color)
        : { color: DEFAULT_MARKER_COLOR, opacity: DEFAULT_MARKER_OPACITY };

    markers.push({
      x: region.tileOffsetX + point.regionX,
      y: region.tileOffsetY + point.regionY,
      color,
      opacity,
      ...(typeof point.label === 'string' ? { label: point.label } : {}),
      ...(regions ? { regionId } : {}),
    });
  }

  // Through the same gate as stored markers: the replay format's coordinate range, one marker per tile and region.
  return normalizeMarkerArray(markers, regions);
}

export function exportRuneLiteMarkers(markers: TileMarker[], encounterKind: string): string | null {
  const footprint = getEncounterFootprint(encounterKind);
  if (footprint === null) return null;
  const { origin } = footprint;

  const regions = markerRegions(getEncounterRenderConfig(encounterKind));

  const points: RuneLiteGroundMarkerPoint[] = markers.flatMap((marker) => {
    // Floored, so a marker south or west of the origin square lands in the region at -1 with a
    // local coordinate in 0-63, never a negative remainder.
    const { dx, dy } = getMapSquareOffsetOfTile(marker.x, marker.y);
    const point = {
      regionX: marker.x - dx * MAP_SQUARE_SIZE,
      regionY: marker.y - dy * MAP_SQUARE_SIZE,
      z: 0,
      color: toRuneLiteColor(marker.color, marker.opacity),
      ...(marker.label ? { label: marker.label } : {}),
    };
    if (marker.regionId !== undefined) return [{ regionId: marker.regionId, ...point }];
    const own = mapSquareRegionId({ x: origin.x + dx, y: origin.y + dy });
    // Only the origin square has an alternate.
    const shownIn = regions?.[0] === own ? regions : [own];
    return shownIn.map((regionId) => ({ regionId, ...point }));
  });

  return JSON.stringify(points);
}

export async function readFromClipboard(): Promise<string | null> {
  try {
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}
