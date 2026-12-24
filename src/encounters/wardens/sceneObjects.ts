import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { SimulationState } from '../../types/simulation';
import { WARDENS_MAP_LEVEL } from './constants';
import { type FallenTiles, type FloorTileLoc, floorTileLocs } from './floor';

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * The floor, one object per tile, from the recorded snapshot alone so a replay seek is exact. The
 * static scene leaves the floor's own tiles out (`renderConfig.ts`), because they are replaced one by
 * one as it collapses.
 */
export class WardensSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  private drawn: { readonly key: string; readonly specs: readonly SceneObjectSpec<SceneObjectLocData>[] } | null = null;

  consumeEvents(): void {}

  update({ state }: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    if (state.encounter.kind !== 'wardens') return [];
    return this.specsFor(state.encounter.state.fallenTiles);
  }

  /** The floor changes on a few ticks a minute and is asked for every frame. */
  private specsFor(fallen: FallenTiles): readonly SceneObjectSpec<SceneObjectLocData>[] {
    const key = fallen.join(',');
    if (this.drawn?.key !== key) this.drawn = { key, specs: floorTileLocs(fallen).map(tileSpec) };
    return this.drawn.specs;
  }
}

function tileSpec({ locId, rotation, x, y }: FloorTileLoc): SceneObjectSpec<SceneObjectLocData> {
  // A change of object on a tile is a new object, never a re-skinned one.
  const id = `wardens-floor-${x}-${y}-${locId}-${rotation}`;
  return {
    id,
    meshId: id,
    materialId: 'osrs-npc',
    modelMatrix: IDENTITY,
    lifecycle: { kind: 'sync' },
    // The floor itself, not a decal on one: shadows and other ground graphics draw over it.
    classification: 'sceneMesh',
    data: {
      kind: 'loc',
      locId,
      modelType: LocModelType.FLOOR_DECORATION,
      rotation,
      seqId: -1,
      localX: x,
      localY: y,
      level: WARDENS_MAP_LEVEL,
    },
  };
}
