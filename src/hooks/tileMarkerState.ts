import { ReplayMarkerCoordinateSchema } from '../replay/format/presentationFormat';
import {
  DEFAULT_MARKER_COLOR,
  DEFAULT_MARKER_FILL_OPACITY,
  DEFAULT_MARKER_OPACITY,
  DEFAULT_TILE_MARKER_WIDTH,
  type TileMarker,
  tileMarkerKey,
} from '../types/tileMarkers';
import type { PresetOverrides } from './presetState';

export const TILE_MARKER_STORAGE_KEY = 'osrs-tile-markers';

export interface TileMarkerStorageState {
  markersByEncounter: Record<string, TileMarker[]>;
  showMarkers: boolean;
  showLabels: boolean;
  lastColor: string;
  lastOpacity: number;
  markerWidth: number;
  lastFillOpacity: number;
  /** Explicit per-preset choices; see `presetState` for the model. */
  presetOverrides: PresetOverrides;
}

export const TILE_MARKER_DEFAULTS: TileMarkerStorageState = {
  markersByEncounter: {},
  showMarkers: true,
  showLabels: true,
  lastColor: DEFAULT_MARKER_COLOR,
  lastOpacity: DEFAULT_MARKER_OPACITY,
  markerWidth: DEFAULT_TILE_MARKER_WIDTH,
  lastFillOpacity: DEFAULT_MARKER_FILL_OPACITY,
  presetOverrides: {},
};

export function clampOpacity(opacity: number): number {
  // Math.max/Math.min propagate NaN, so a stored `null` or a hand-edited string arrives
  // as an opacity no renderer can use and no recording can carry.
  if (!Number.isFinite(opacity)) return DEFAULT_MARKER_OPACITY;
  return Math.max(0, Math.min(1, opacity));
}

/**
 * Coordinates are validated with the replay format's own leaf schema rather than a local
 * rule: a marker outside that range can be neither drawn nor recorded, and stating the
 * bound twice is how the two come to disagree.
 *
 * `regions` are the arena's (`markerRegions`): a marker of any other is refused, as nothing would ever draw it. An
 * arena without them gives its markers no region.
 */
function normalizeMarker(marker: Partial<TileMarker>, regions?: readonly number[]): TileMarker | null {
  const x = ReplayMarkerCoordinateSchema.safeParse(marker.x);
  const y = ReplayMarkerCoordinateSchema.safeParse(marker.y);
  if (!x.success || !y.success) return null;
  const regionId = regions && marker.regionId;
  if (regionId !== undefined && !regions?.includes(regionId)) return null;
  return {
    x: x.data,
    y: y.data,
    color: typeof marker.color === 'string' ? marker.color : DEFAULT_MARKER_COLOR,
    opacity: clampOpacity(typeof marker.opacity === 'number' ? marker.opacity : DEFAULT_MARKER_OPACITY),
    ...(typeof marker.fillOpacity === 'number' ? { fillOpacity: clampOpacity(marker.fillOpacity) } : {}),
    ...(typeof marker.label === 'string' ? { label: marker.label } : {}),
    ...(regionId === undefined ? {} : { regionId }),
  };
}

export function dedupeMarkers(markers: TileMarker[]): TileMarker[] {
  const byTile = new Map<string, TileMarker>();
  for (const marker of markers) byTile.set(tileMarkerKey(marker.x, marker.y, marker.regionId), marker);
  return [...byTile.values()];
}

/**
 * The `markers` that no `taken` one would be drawn on the same tile as. A marker without a region is drawn in every one,
 * so it meets any other on its tile; two of different regions never meet.
 */
export function markersClearOf(markers: TileMarker[], taken: readonly TileMarker[]): TileMarker[] {
  const takenKeys = new Set<string>();
  for (const { x, y, regionId } of taken) {
    takenKeys.add(tileMarkerKey(x, y, regionId));
    takenKeys.add(`any:${tileMarkerKey(x, y)}`);
  }
  return markers.filter(({ x, y, regionId }) =>
    regionId === undefined
      ? !takenKeys.has(`any:${tileMarkerKey(x, y)}`)
      : !takenKeys.has(tileMarkerKey(x, y)) && !takenKeys.has(tileMarkerKey(x, y, regionId)),
  );
}

export function normalizeMarkerArray(raw: unknown, regions?: readonly number[]): TileMarker[] {
  if (!Array.isArray(raw)) return [];
  return dedupeMarkers(raw.map((marker) => normalizeMarker(marker, regions)).filter((m) => m !== null));
}
