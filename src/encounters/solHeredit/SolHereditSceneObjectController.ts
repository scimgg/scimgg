import { MOLTEN_SAND_LOC_ID } from '../../npcs/colosseum/constants';
import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { Coordinate, SimulationState } from '../../types/simulation';
import { COLOSSEUM_MOLTEN_POOL_LOC_ID } from '../colosseum/modifiers/moltenPools';
import { colosseumRunState } from '../colosseum/waves/snapshot';
import { SOL_BOUNDARY_WARRIORS } from './arenaBoundary';
import { solThroneShown } from './arrivalCutscene';
import { SOL_THRONE_LEVEL, SOL_THRONE_LOC_ID, SOL_THRONE_RAISE, SOL_THRONE_TILE } from './constants';

/**
 * `vfx_colosseum_hot_sand_01_despawn_01`: 15 frames x 4 cycles = 60 cycles, so started on Sol's death
 * tick it ends as the pools are replaced at death+2 (loc_anim at K:4221, M:8512, N:7781, L:5833).
 * The capture re-sends it at D+1; whether the client restarts it there is not modeled.
 */
export const MOLTEN_SAND_DESPAWN_SEQ_ID = 10814;

const IDENTITY = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * The captures turn pools 0-3 at random (Sol's sand, and capture A's 50743 pools). Deriving it from the
 * tile keeps a pool looking the same every frame and breaks up the tiling without spending encounter
 * RNG on something purely cosmetic.
 */
const poolRotation = ([x, y]: Readonly<Coordinate>) => Math.abs(x * 3 + y * 7) % 4;

/**
 * Both pools' level faces stand clear of the arena's flat floor (the sand's 1 unit up in every frame,
 * the modifier pool's 2 and 3), so their bias only settles ties: a larger one would draw them over
 * the feet of anyone standing in them (floorDepthBias.cache.test.ts).
 */
const SOL_POOL_STYLE = { depthBias: GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } as const;

/**
 * Draws each molten-sand pool as the game's own `colosseum_holy_fire` LOC.
 *
 * Both captures place a real LOC on every burned tile (a loc placement record for `colosseum_holy_fire`)
 * and leave it there until Sol dies: every pool plays its despawn from the death tick and all of
 * them are replaced by an invisible LOC at death+2 (K:4223, 29 pools). That makes the pools persistent scene objects driven by encounter state
 * rather than one-shot effects, which is exactly what this path is for.
 *
 * The Colosseum modifiers' own pools (`colosseum_molten_pool_1`, Volatility III and Reentry) are drawn
 * the same way from `moltenPoolTiles`, for the waves and Sol's fight alike.
 *
 * Sol's empty throne (LOC 52514) is drawn here too, for the ticks it stands (`solThroneShown`): the
 * static scene leaves it out, since the seated Sol's own model carries the throne while he sits.
 */
export class SolHereditSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  private readonly boundary = SOL_BOUNDARY_WARRIORS.map((placement) => {
    const id = `sol-boundary-${placement.localX}-${placement.localY}`;
    return {
      id,
      meshId: id,
      materialId: 'osrs-npc',
      modelMatrix: IDENTITY(),
      lifecycle: { kind: 'sync' },
      classification: 'sceneMesh',
      data: {
        kind: 'loc',
        locId: placement.locId,
        modelType: LocModelType.NORMAL,
        rotation: placement.rotation,
        seqId: -1,
        localX: placement.localX,
        localY: placement.localY,
        level: placement.level,
      },
    } satisfies SceneObjectSpec<SceneObjectLocData>;
  });

  /**
   * The static scene draws a level-1 LOC at that level's height, but scene objects stand on level 0's:
   * the raise puts the throne back on its floor.
   */
  private readonly throne = {
    id: 'sol-throne',
    meshId: 'sol-throne',
    materialId: 'osrs-npc',
    modelMatrix: IDENTITY(),
    lifecycle: { kind: 'sync' },
    classification: 'sceneMesh',
    style: { zOffset: SOL_THRONE_RAISE / 128 },
    data: {
      kind: 'loc',
      locId: SOL_THRONE_LOC_ID,
      modelType: LocModelType.NORMAL,
      rotation: 0,
      seqId: -1,
      localX: SOL_THRONE_TILE[0],
      localY: SOL_THRONE_TILE[1],
      level: SOL_THRONE_LEVEL,
    },
  } satisfies SceneObjectSpec<SceneObjectLocData>;

  consumeEvents(): void {}

  update(context: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    const snapshot = context.state.encounter;
    if (snapshot.kind !== 'sol_heredit') return [];
    // The shield warriors close the open waves arena on the tick Sol is added (A:4976, K:3998). The
    // snapshot leaves C out in recordings older than the waves, which all start on Sol (C = 0).
    const control = snapshot.visuals.solControlTick === undefined ? 0 : snapshot.visuals.solControlTick;
    const fenced = control !== null && context.currentTick >= control;
    const despawning = snapshot.state.sandDespawning;
    const seqId = despawning ? MOLTEN_SAND_DESPAWN_SEQ_ID : -1;
    // The despawn starts on Sol's death tick, which the recorded outcome keeps, so a replay seek to
    // death+1 lands mid-sequence instead of restarting it. Without a recorded outcome (completion
    // owned outside the encounter) the renderer anchors to the tick it first sees the despawn.
    const outcome = context.state.encounterOutcome;
    const animationStartTick = despawning && outcome.phase !== 'active' ? outcome.decisiveTick : undefined;
    const pools = snapshot.state.sandTiles.map(([x, y]) => {
      const id = `sol-sand-${x}-${y}`;
      return {
        id,
        meshId: id,
        materialId: 'osrs-npc',
        modelMatrix: IDENTITY(),
        lifecycle: { kind: 'sync' },
        classification: 'groundDecal',
        style: SOL_POOL_STYLE,
        data: {
          kind: 'loc',
          locId: MOLTEN_SAND_LOC_ID,
          modelType: LocModelType.NORMAL,
          rotation: poolRotation([x, y]),
          seqId,
          localX: x,
          localY: y,
          ...(animationStartTick !== undefined ? { animationStartTick } : {}),
        },
      } satisfies SceneObjectSpec<SceneObjectLocData>;
    });
    // The modifiers' pools (Volatility III, Reentry), in waves and Sol's fight; they have no despawn here.
    const modifierPools = (snapshot.state.moltenPoolTiles ?? []).map(([x, y]) => {
      const id = `colosseum-pool-${x}-${y}`;
      return {
        id,
        meshId: id,
        materialId: 'osrs-npc',
        modelMatrix: IDENTITY(),
        lifecycle: { kind: 'sync' },
        classification: 'groundDecal',
        style: SOL_POOL_STYLE,
        data: {
          kind: 'loc',
          locId: COLOSSEUM_MOLTEN_POOL_LOC_ID,
          modelType: LocModelType.NORMAL,
          rotation: poolRotation([x, y]),
          seqId: -1,
          localX: x,
          localY: y,
        },
      } satisfies SceneObjectSpec<SceneObjectLocData>;
    });
    const throne = solThroneShown(colosseumRunState(snapshot.state).solControlTick, context.currentTick)
      ? [this.throne]
      : [];
    return fenced ? [...throne, ...this.boundary, ...pools, ...modifierPools] : [...throne, ...pools, ...modifierPools];
  }
}
