import { PATHFINDER_ID, PATHFINDER_RADIUS, PATHFINDER_SIZE } from '../../encounters/leviathan/pathfinder';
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
 * The glow on a player near the pathfinder ("The player will glow", S). Recorded (normal mode, 2026-12-02, and both
 * Awakened packet logs): the player's colour override [9, 7, 70, 70]; where it shows is `pathfinderGlow`.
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

/**
 * How far from the pathfinder's centre the game glows the player: 2 tiles (Chebyshev), a 5×5, one tile short of the
 * 7×7 area its orbs are judged on. Recorded, both Awakened packet logs: the glow came on every tick the player began
 * within 2 tiles of the centre and never when they began 3 out (P1 7147; P2 2858, 2861, 2868), though correctly prayed
 * orbs landing on P1 7147 and P2 2868 still dealt 0. The glow looks to lag the area in game; the sim shows it as recorded.
 */
export const PATHFINDER_GLOW_RADIUS = 2;

/**
 * The glow on the player, as the game draws it: from where the player and the live pathfinder stood as the tick began
 * (their previous tiles), within `PATHFINDER_GLOW_RADIUS` of its centre.
 */
export function pathfinderGlow(state: Pick<SimulationState, 'npcs' | 'playerPreviousPosition'>): ColorOverride | null {
  const pathfinder = state.npcs.find((npc) => npc.id === PATHFINDER_ID && npc.alive);
  if (!pathfinder) return null;
  const [x, y] = pathfinder.previousPosition;
  const [px, py] = state.playerPreviousPosition;
  return Math.max(Math.abs(px - x - 1), Math.abs(py - y - 1)) <= PATHFINDER_GLOW_RADIUS ? PATHFINDER_GLOW : null;
}

export const createLeviathanSceneBuilder: SceneBuilderFactory = (options) =>
  configureEncounterScene(new LeviathanSceneCompositor(), options);
