import {
  isInsidePathfinderArea,
  PATHFINDER_ID,
  PATHFINDER_RADIUS,
  PATHFINDER_SIZE,
} from '../../encounters/leviathan/pathfinder';
import { rgbToHsl } from '../../rs/util/ColorUtil';
import type { Coordinate, SimulationState } from '../../types/simulation';
import { DEFAULT_TILE_MARKER_WIDTH } from '../../types/tileMarkers';
import type { Projection2D } from '../core/camera';
import type { RenderQueue } from '../core/commands';
import { rgbaFromHex } from '../core/types';
import type { ColorOverride } from '../player/colorOverride';
import { configureEncounterScene } from './encounterSceneBuilder';
import { SceneCompositor, Z_LAYERS } from './SceneCompositor';
import type { SceneBuilderFactory } from './sceneBuilderFactory';

/**
 * Simulator aid, not in game: the pathfinder's area, the tiles where prayed orbs deal 0 and ranged and magic get
 * their bonuses. The game shows being inside only by the player's glow.
 */
const AREA_COLOR = '#B04DFF';
const AREA_HSL = rgbToHsl(Number.parseInt(AREA_COLOR.slice(1), 16));

/**
 * The glow on a player inside the pathfinder's area ("The player will glow", S). Recorded (normal mode, 2026-12-02):
 * the player's colour override was [9, 7, 70, 70] on the ticks inside the area and absent outside.
 */
export const PATHFINDER_GLOW: ColorOverride = [9, 7, 70, 70];

/**
 * The south-west and north-east tiles of the pathfinder's area around its true tiles: `PATHFINDER_RADIUS` tiles
 * past its 3×3 on every side, the same square `isInsidePathfinderArea` tests.
 */
export function pathfinderAreaBounds([x, y]: Readonly<Coordinate>): readonly [Coordinate, Coordinate] {
  const reach = PATHFINDER_RADIUS - (PATHFINDER_SIZE - 1) / 2;
  return [
    [x - reach, y - reach],
    [x + PATHFINDER_SIZE - 1 + reach, y + PATHFINDER_SIZE - 1 + reach],
  ];
}

/** The four sides of the area's outline, as tile-corner edges. */
export function pathfinderAreaEdges(position: Readonly<Coordinate>): [Coordinate, Coordinate][] {
  const [[minX, minY], [maxX, maxY]] = pathfinderAreaBounds(position);
  const [west, south, east, north] = [minX, minY, maxX + 1, maxY + 1];
  return [
    [
      [west, south],
      [east, south],
    ],
    [
      [east, south],
      [east, north],
    ],
    [
      [east, north],
      [west, north],
    ],
    [
      [west, north],
      [west, south],
    ],
  ];
}

/**
 * The common scene plus the live pathfinder's area, outlined as the Radius Markers plugin draws it. It sits on the pathfinder's true tiles and
 * steps with it each tick, as `isInsidePathfinderArea` judges, rather than gliding with its model.
 */
export class LeviathanSceneCompositor extends SceneCompositor {
  protected override playerColorOverride(simulationState: SimulationState): ColorOverride | null {
    return pathfinderGlow(simulationState);
  }

  protected override renderEncounterDebugOverlays(
    queue: RenderQueue,
    projection: Projection2D,
    simulationState: SimulationState,
    _interpolatedTick: number,
    is2D: boolean,
  ): void {
    if (!is2D && !this.terrainHeights) return;
    const pathfinder = simulationState.npcs.find((npc) => npc.id === PATHFINDER_ID && npc.alive);
    if (!pathfinder) return;
    queue.commands.push(
      ...this.createJoinedEdgeCommands(pathfinderAreaEdges(pathfinder.position), is2D ? projection : null, {
        color: rgbaFromHex(AREA_COLOR, 0.9),
        widthPx: DEFAULT_TILE_MARKER_WIDTH,
        hslColor: AREA_HSL,
        zIndex: Z_LAYERS.TILE_MARKERS,
      }),
    );
  }
}

/** The glow on the player while they stand in the live pathfinder's area, on true tiles as the mechanic judges. */
export function pathfinderGlow(state: Pick<SimulationState, 'npcs' | 'playerPosition'>): ColorOverride | null {
  const pathfinder = state.npcs.find((npc) => npc.id === PATHFINDER_ID && npc.alive);
  if (!pathfinder) return null;
  const [x, y] = pathfinder.position;
  return isInsidePathfinderArea([x + 1, y + 1], state.playerPosition) ? PATHFINDER_GLOW : null;
}

export const createLeviathanSceneBuilder: SceneBuilderFactory = (options) =>
  configureEncounterScene(new LeviathanSceneCompositor(), options);
