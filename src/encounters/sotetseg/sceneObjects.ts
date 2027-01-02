import { PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { Coordinate, SimulationState } from '../../types/simulation';
import {
  SOTETSEG_ACTIVE_TILE_LOC_ID,
  SOTETSEG_IDLE_TILE_LOC_ID,
  SOTETSEG_MAZE_TILE_LOC_ID,
  SOTETSEG_SEQS,
} from './constants';
import { MAZE, toShadowTile } from './maze';
import type { SotetsegPublicState } from './snapshot';

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** The red tiles the user sees: the whole path while they are below, and the one over the runner while they are not. */
function visibleMazeTiles({ maze, below }: SotetsegPublicState): readonly Coordinate[] {
  if (!maze) return [];
  if (below?.runnerId === PLAYER_ACTOR_ID) return maze.path.map(toShadowTile);
  return maze.lit === null ? [] : [maze.lit];
}

/** The arena's maze tiles, which only the server places. The Shadow Realm's are on the map, as they are during a maze. */
const ARENA_TILES: readonly Coordinate[] = Array.from({ length: MAZE.columns * MAZE.rows }, (_, i) => [
  MAZE.minX + (i % MAZE.columns),
  MAZE.minY + Math.floor(i / MAZE.columns),
]);

function tileSpec(
  locId: number,
  [localX, localY]: Coordinate,
  startedOn?: number,
): SceneObjectSpec<SceneObjectLocData> {
  const id = `sotetseg-tile-${locId}-${localX}-${localY}${startedOn === undefined ? '' : `-${startedOn}`}`;
  return {
    id,
    meshId: id,
    materialId: 'osrs-npc',
    modelMatrix: IDENTITY,
    lifecycle: { kind: 'sync' },
    classification: 'groundDecal',
    style: { depthBias: GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS },
    data: {
      kind: 'loc',
      locId,
      modelType: LocModelType.FLOOR_DECORATION,
      rotation: 0,
      seqId: startedOn === undefined ? -1 : SOTETSEG_SEQS.activeTile,
      localX,
      localY,
      level: 0,
      ...(startedOn === undefined ? {} : { animationStartTick: startedOn }),
    },
  };
}

const IDLE_FLOOR = ARENA_TILES.map((tile) => tileSpec(SOTETSEG_IDLE_TILE_LOC_ID, tile));
/** What a maze that ends over the user leaves of the Shadow Realm's. */
const IDLE_FLOOR_BELOW = [
  ...IDLE_FLOOR,
  ...ARENA_TILES.map((tile) => tileSpec(SOTETSEG_IDLE_TILE_LOC_ID, toShadowTile(tile))),
];
const MAZE_FLOOR = ARENA_TILES.map((tile) => tileSpec(SOTETSEG_MAZE_TILE_LOC_ID, tile));

export class SotetsegSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  consumeEvents(): void {}

  update({ state }: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    if (state.encounter.kind !== 'sotetseg') return [];
    const { maze, below } = state.encounter.state;
    if (!maze) return below?.runnerId === PLAYER_ACTOR_ID ? IDLE_FLOOR_BELOW : IDLE_FLOOR;
    const red = visibleMazeTiles(state.encounter.state);
    return [
      ...MAZE_FLOOR.filter(({ data }) => !red.some(([x, y]) => x === data?.localX && y === data.localY)),
      ...red.map((tile) => tileSpec(SOTETSEG_ACTIVE_TILE_LOC_ID, tile, maze.startedOn)),
    ];
  }
}
