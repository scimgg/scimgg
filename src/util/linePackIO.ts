/**
 * Reads what RuneLite's Line Markers plugin (Skretzo/runelite-plugins, BSD-2-Clause, at f5e0754cf356)
 * copies to the clipboard: an array of groups, each with a `visible` flag and `lines` of
 * `{ colour, edge, width, location: { x, y, plane } }`. `location` is a world tile, unlike the
 * region-local tile markers, and `edge` is the side of it the line runs along.
 *
 * Only lines in the encounter's arena squares are kept. The plane is ignored, as it is for tile
 * markers, because an arena is one floor. A line's own width is dropped: ours is one setting for all.
 */

import { normalizeLineArray } from '../hooks/lineMarkerState';
import { mapSquareRegionId } from '../render/scene/encounterRenderConfig';
import { MAP_SQUARE_SIZE } from '../rs/map/MapLoader';
import {
  DEFAULT_LINE_MARKER_COLOR,
  DEFAULT_LINE_MARKER_OPACITY,
  edgeToCanonicalSegment,
  type LineMarker,
  type TileEdge,
} from '../types/lineMarkers';
import { arenaRegionOffsets, parseRuneLiteColor } from './tilePackIO';

const EDGES: ReadonlyMap<unknown, TileEdge> = new Map([
  ['NORTH', 'north'],
  ['EAST', 'east'],
  ['SOUTH', 'south'],
  ['WEST', 'west'],
]);

export interface RuneLiteLineImport {
  readonly lines: LineMarker[];
  /** Lines for this arena left out because their group is switched off in RuneLite. */
  readonly hiddenCount: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Null when the text is not a list or the encounter has no known arena. */
export function importRuneLiteLines(jsonString: string, encounterKind: string): RuneLiteLineImport | null {
  const arenaRegions = arenaRegionOffsets(encounterKind);
  if (arenaRegions === null) return null;

  let groups: unknown;
  try {
    groups = JSON.parse(jsonString);
  } catch {
    return null;
  }
  if (!Array.isArray(groups)) return null;

  const shown: LineMarker[] = [];
  const hidden: LineMarker[] = [];
  for (const group of groups) {
    if (!isRecord(group) || !Array.isArray(group.lines)) continue;
    const target = group.visible === false ? hidden : shown;
    for (const line of group.lines) {
      if (!isRecord(line) || !isRecord(line.location)) continue;
      const edge = EDGES.get(line.edge);
      const { x, y } = line.location;
      if (!edge || !Number.isInteger(x) || !Number.isInteger(y)) continue;
      const worldX = x as number;
      const worldY = y as number;
      const mapX = Math.floor(worldX / MAP_SQUARE_SIZE);
      const mapY = Math.floor(worldY / MAP_SQUARE_SIZE);
      // A region id has eight bits a side; past them, one square's id would match another's.
      if (mapX < 0 || mapX > 0xff || mapY < 0 || mapY > 0xff) continue;
      const region = arenaRegions.get(mapSquareRegionId({ x: mapX, y: mapY }));
      if (!region) continue;
      target.push({
        ...edgeToCanonicalSegment({
          x: region.tileOffsetX + worldX - mapX * MAP_SQUARE_SIZE,
          y: region.tileOffsetY + worldY - mapY * MAP_SQUARE_SIZE,
          edge,
        }),
        ...(typeof line.colour === 'string'
          ? parseRuneLiteColor(line.colour)
          : { color: DEFAULT_LINE_MARKER_COLOR, opacity: DEFAULT_LINE_MARKER_OPACITY }),
      });
    }
  }

  // Through the same gate as stored lines: the replay format's coordinate range, one line per segment.
  return { lines: normalizeLineArray(shown), hiddenCount: normalizeLineArray(hidden).length };
}
