import { fmix32 } from '../../core/rng';
import { DUKE_ASLEEP_NPC_ID, WARDEN_ID } from '../../npcs/duke/duke';
import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../render/effects/spotAnimRenderPolicy';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { SimulationState } from '../../types/simulation';
import { DUKE_KIND } from '../catalog';
import { DUKE_BILE_POOL_LOC_ID } from './constants';
import {
  allDukeDoorEyeLocs,
  DUKE_DOOR_EYE_LEVEL,
  DUKE_DOOR_EYE_RAISE,
  type DukeDoorEyeLoc,
  dukeDoorEyeLocs,
} from './doorEyes';
import type { WardenHazard } from './snapshot';

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * A pool's quarter turn, fixed by its tile and placement tick so a replay draws the same one. The
 * game spreads its acid pools evenly over the four rotations: 44, 44, 42 and 41 of 171 in the
 * server dumps (docs/encounters/duke-capture-analysis.md, "Other observations").
 */
export function bilePoolRotation([x, y]: readonly [number, number], placedTick: number): number {
  return fmix32(fmix32(fmix32(x) ^ y) ^ placedTick) & 3;
}

/**
 * Duke's runtime scenery, from the recorded snapshot alone so a replay seek is exact: the acid pools
 * of a bile trail, and the six prison-door eyes, which wake and die with Duke. The static scene
 * leaves the eyes' cache LOCs out (`DUKE_DOOR_EYE_STATIC_LOCS`).
 */
export class DukeSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  consumeEvents(): void {}

  update(context: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    const { state } = context;
    if (state.encounter.kind !== DUKE_KIND) return [];
    const { hazards, doorEyes = {} } = state.encounter.visuals;
    const duke = state.npcs.find(({ id }) => id === WARDEN_ID);
    const awake = duke !== undefined && duke.npcTypeId !== DUKE_ASLEEP_NPC_ID;
    return [...hazards.flatMap(poolSpecs), ...dukeDoorEyeLocs(awake, doorEyes, context.currentTick).map(eyeSpec)];
  }
}

/**
 * The eyes in every state they show over a fight, for the scene to bake while it loads and keep:
 * baking one state's six LOCs and their animations takes tens of milliseconds, too long for the
 * tick Duke wakes or dies, or a seek across it.
 */
export function dukeDoorEyeAssetSpecs(): SceneObjectSpec<SceneObjectLocData>[] {
  return allDukeDoorEyeLocs().map(eyeSpec);
}

function poolSpecs(hazard: WardenHazard): SceneObjectSpec<SceneObjectLocData>[] {
  if (hazard.kind !== 'bile') return [];
  return hazard.tiles.map(([x, y]) => {
    const id = `duke-bile-pool-${x}-${y}`;
    return {
      id,
      meshId: id,
      materialId: 'osrs-npc',
      modelMatrix: IDENTITY,
      lifecycle: { kind: 'sync' },
      classification: 'groundDecal',
      // Olm's acid pool LOC: its face is 4 units over the flat floor, level with faces of the raised
      // clutter there, which reaches 31. The tie-break settles the ties, as on Olm's floor.
      style: { depthBias: GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS },
      data: {
        kind: 'loc',
        locId: DUKE_BILE_POOL_LOC_ID,
        // Captured pool placements use LOC type 10 (20261126-232238-Duke.jsonl:6586).
        modelType: LocModelType.NORMAL,
        // A pool is placed the tick before it can hit.
        rotation: bilePoolRotation([x, y], hazard.impactTick - 1),
        seqId: -1,
        localX: x,
        localY: y,
      },
    };
  });
}

function eyeSpec(eye: DukeDoorEyeLoc): SceneObjectSpec<SceneObjectLocData> {
  // One id per eye and LOC: a change of LOC is a new object, never a re-skinned one.
  const id = `duke-door-eye-${eye.slot}-${eye.locId}`;
  return {
    id,
    meshId: id,
    materialId: 'osrs-npc',
    modelMatrix: IDENTITY,
    lifecycle: { kind: 'sync' },
    classification: 'sceneMesh',
    // Scene objects stand on level 0's ground; the eyes stand on their bridged level-1 floor.
    style: { zOffset: DUKE_DOOR_EYE_RAISE / 128 },
    data: {
      kind: 'loc',
      locId: eye.locId,
      modelType: LocModelType.NORMAL,
      rotation: eye.rotation,
      seqId: eye.seqId,
      localX: eye.localX,
      localY: eye.localY,
      level: DUKE_DOOR_EYE_LEVEL,
      animationStartTick: eye.startTick,
    },
  };
}
