import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { Coordinate, SimulationState } from '../../types/simulation';
import { XARPUS_MAP_LEVEL, XARPUS_POOL_LOC_ID, XARPUS_SEQS } from './constants';

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function floorObject(
  id: string,
  [localX, localY]: Coordinate,
  loc: { locId: number; seqId: number; rotation: number; spawnTick: number },
): SceneObjectSpec<SceneObjectLocData> {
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
      locId: loc.locId,
      modelType: LocModelType.FLOOR_DECORATION,
      rotation: loc.rotation,
      seqId: loc.seqId,
      localX,
      localY,
      level: XARPUS_MAP_LEVEL,
      animationStartTick: loc.spawnTick,
    },
  };
}

/** The acid pools. Their one-frame opening sequence is skipped for the loop. */
export class XarpusSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  consumeEvents(): void {}

  update({ state }: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    if (state.encounter.kind !== 'xarpus') return [];
    const { pools } = state.encounter.visuals;
    return [
      ...pools.map(({ tile, spawnTick, rotation }) =>
        floorObject(`xarpus-pool-${tile[0]}-${tile[1]}-${spawnTick}`, tile, {
          locId: XARPUS_POOL_LOC_ID,
          seqId: XARPUS_SEQS.pool,
          rotation,
          spawnTick,
        }),
      ),
    ];
  }
}
