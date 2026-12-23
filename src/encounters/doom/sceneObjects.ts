import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { SimulationState } from '../../types/simulation';
import { DOOM_KIND, DOOM_LOCS } from './constants';

const IDENTITY = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * Draws the fight's packet-added scenery from the encounter snapshot, each as its own cache loc
 * (shape 10, as RSP-3340 adds them): acid blood (57283) as a floor decal and the solid rocks (57286), each
 * turned as the snapshot says (the game turns each a random quarter), and the burrow hole (57285) the Doom
 * leaves when he dies.
 */
export class DoomSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  consumeEvents(): void {}

  update(context: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    const snapshot = context.state.encounter;
    if (snapshot.kind !== DOOM_KIND) return [];
    const { acid, rocks, hole, acidRotations, rockRotations } = snapshot.visuals;
    const spec = (
      id: string,
      locId: number,
      [x, y]: readonly [number, number],
      classification: 'groundDecal' | 'sceneMesh',
      rotation = 0,
    ): SceneObjectSpec<SceneObjectLocData> => ({
      // The rotation is part of the id: a pool that comes back unturned is a new loc, as in the game.
      id: `${id}-r${rotation}`,
      meshId: `${id}-r${rotation}`,
      materialId: 'osrs-npc',
      modelMatrix: IDENTITY(),
      lifecycle: { kind: 'sync' },
      classification,
      data: { kind: 'loc', locId, modelType: LocModelType.NORMAL, rotation, seqId: -1, localX: x, localY: y },
    });
    return [
      ...acid.map((tile, index) =>
        spec(`doom-acid-${tile[0]}-${tile[1]}`, DOOM_LOCS.acid, tile, 'groundDecal', acidRotations?.[index] ?? 0),
      ),
      ...rocks.map((tile, index) =>
        spec(`doom-rock-${tile[0]}-${tile[1]}`, DOOM_LOCS.rock, tile, 'sceneMesh', rockRotations?.[index] ?? 0),
      ),
      ...(hole ? [spec(`doom-hole-${hole[0]}-${hole[1]}`, DOOM_LOCS.hole, hole, 'sceneMesh')] : []),
    ];
  }
}
