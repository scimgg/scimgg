import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { SimulationState } from '../../types/simulation';
import { VERZIK_WEB_NPC_ID } from './constants';
import { VERZIK_THRONE, VERZIK_THRONE_BRIDGE_HEIGHT } from './phaseTwoOpening';

// A:t386 places the visible floor web alongside NPC 8376, whose model only provides the click target.
export const VERZIK_WEB_LOC_ID = 32734;
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
// A:t3 switches varbit 6400 to 1 as the throne NPC disappears. Cache 2772 has
// the replacement at (30,36) on the bridge, which stands 96 units over the arena plane.
const VERZIK_THRONE_LOC_ID = 32736;
const THRONE_MATRIX = new Float32Array(IDENTITY);
THRONE_MATRIX[14] = VERZIK_THRONE_BRIDGE_HEIGHT / 128;
const THRONE: SceneObjectSpec<SceneObjectLocData> = {
  id: VERZIK_THRONE.id,
  meshId: VERZIK_THRONE.id,
  materialId: 'osrs-npc',
  modelMatrix: THRONE_MATRIX,
  lifecycle: { kind: 'sync' },
  classification: 'sceneMesh',
  data: {
    kind: 'loc',
    locId: VERZIK_THRONE_LOC_ID,
    modelType: LocModelType.NORMAL,
    rotation: 0,
    seqId: -1,
    localX: 30,
    localY: 36,
    level: 1,
    transformValue: 1,
  },
};

export class VerzikSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  consumeEvents(): void {}

  update({ state }: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    if (state.encounter.kind !== 'verzik') return [];
    const webs = new Map<string, SceneObjectSpec<SceneObjectLocData>>();
    for (const npc of state.npcs) {
      if (npc.npcTypeId !== VERZIK_WEB_NPC_ID || !npc.alive) continue;
      const [x, y] = npc.position;
      const id = `verzik-web-tile-${x}-${y}`;
      webs.set(id, {
        id,
        meshId: id,
        materialId: 'osrs-npc',
        modelMatrix: IDENTITY,
        lifecycle: { kind: 'sync' },
        classification: 'groundDecal',
        // Its one translucent face lies 3 units over the flat floor, the height the floor tiles'
        // raised edges reach: the tie-break settles that touch (floorDepthBias.cache.test.ts).
        style: { depthBias: GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS },
        data: {
          kind: 'loc',
          locId: VERZIK_WEB_LOC_ID,
          modelType: LocModelType.NORMAL,
          // The captures use all four rotations. Keep the tile's rotation stable across overlaps and seeks.
          rotation: (x * 3 + y) & 3,
          seqId: -1,
          localX: x,
          localY: y,
        },
      });
    }
    const objects = [...webs.values()];
    if (!state.npcs.some(({ id }) => id === VERZIK_THRONE.id)) objects.push(THRONE);
    return objects;
  }
}
