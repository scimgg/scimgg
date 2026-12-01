import {
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_HEAD_HIDDEN_LOC_ID,
  OLM_LARGE_CRYSTALS_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_HIDDEN_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_HIDDEN_LOC_ID,
  OLM_SMALL_CRYSTALS_LOC_ID,
} from '../../npcs/olm/constants';
import type { SceneObjectLocData } from '../../render/graphics/SceneObjectRenderer';
import type {
  SceneObjectClassification,
  SceneObjectController,
  SceneObjectFrameContext,
  SceneObjectSpec,
  SceneObjectStyle,
} from '../../render/graphics/sceneObjectTypes';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import type { SimulationState } from '../../types/simulation';
import { GREAT_OLM_KIND, OLM_WALL_LOC_PLACEMENTS, type OlmSide } from './constants';

const IDENTITY = (): Float32Array => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function makeLocSpec(
  id: string,
  locId: number,
  localX: number,
  localY: number,
  rotation: number,
  opts: {
    readonly seqId?: number;
    readonly animationStartTick?: number;
    readonly classification?: SceneObjectClassification;
    readonly style?: SceneObjectStyle;
  } = {},
): SceneObjectSpec<SceneObjectLocData> {
  return {
    id,
    meshId: id,
    materialId: 'osrs-npc',
    modelMatrix: IDENTITY(),
    lifecycle: { kind: 'sync' },
    classification: opts.classification ?? 'sceneMesh',
    ...(opts.style ? { style: opts.style } : {}),
    data: {
      kind: 'loc',
      locId,
      modelType: LocModelType.NORMAL,
      rotation,
      seqId: opts.seqId ?? -1,
      localX,
      localY,
      level: 0,
      ...(opts.animationStartTick !== undefined ? { animationStartTick: opts.animationStartTick } : {}),
    },
  };
}

function buildEmptyWallSpecs(side: OlmSide): SceneObjectSpec<SceneObjectLocData>[] {
  const wall = OLM_WALL_LOC_PLACEMENTS[side];
  return [
    makeLocSpec(`olm-wall-${side}-head`, OLM_HEAD_EMPTY_LOC_ID, wall.head[0], wall.head[1], wall.rotation),
    makeLocSpec(`olm-wall-${side}-left`, OLM_LEFT_CLAW_EMPTY_LOC_ID, wall.leftClaw[0], wall.leftClaw[1], wall.rotation),
    makeLocSpec(
      `olm-wall-${side}-right`,
      OLM_RIGHT_CLAW_EMPTY_LOC_ID,
      wall.rightClaw[0],
      wall.rightClaw[1],
      wall.rotation,
    ),
  ];
}

/**
 * Drives Great Olm's 6 animated wall pockets (Head + Left/Right claws on the active wall, empty
 * caves on the opposite wall) directly from the encounter snapshot.
 */
export class OlmSceneObjectController implements SceneObjectController<SimulationState, SceneObjectLocData> {
  private readonly emptyEast = buildEmptyWallSpecs('east');
  private readonly emptyWest = buildEmptyWallSpecs('west');

  consumeEvents(): void {}

  update(context: SceneObjectFrameContext<SimulationState>): readonly SceneObjectSpec<SceneObjectLocData>[] {
    const snapshot = context.state.encounter;
    if (snapshot.kind !== GREAT_OLM_KIND) return [];

    const s = snapshot.state;
    const specs: SceneObjectSpec<SceneObjectLocData>[] = [];

    if (s.transitionTicks > 0 && s.head.state === 'hidden') {
      specs.push(...this.emptyEast, ...this.emptyWest);
    } else {
      const activeSide = s.side;
      specs.push(...(activeSide === 'east' ? this.emptyWest : this.emptyEast));

      const wall = OLM_WALL_LOC_PLACEMENTS[activeSide];
      const headLocId = s.head.state === 'hidden' ? OLM_HEAD_HIDDEN_LOC_ID : OLM_HEAD_ACTIVE_LOC_ID;
      const leftLocId =
        s.leftClaw.state === 'hidden' || s.leftClaw.state === 'defeated'
          ? OLM_LEFT_CLAW_HIDDEN_LOC_ID
          : OLM_LEFT_CLAW_ACTIVE_LOC_ID;
      const rightLocId =
        s.rightClaw.state === 'hidden' || s.rightClaw.state === 'defeated'
          ? OLM_RIGHT_CLAW_HIDDEN_LOC_ID
          : OLM_RIGHT_CLAW_ACTIVE_LOC_ID;

      specs.push(
        makeLocSpec(`olm-wall-${activeSide}-head`, headLocId, wall.head[0], wall.head[1], wall.rotation, {
          seqId: s.head.seqId,
          animationStartTick: s.head.seqStartTick,
        }),
        makeLocSpec(`olm-wall-${activeSide}-left`, leftLocId, wall.leftClaw[0], wall.leftClaw[1], wall.rotation, {
          seqId: s.leftClaw.seqId,
          animationStartTick: s.leftClaw.seqStartTick,
        }),
        makeLocSpec(`olm-wall-${activeSide}-right`, rightLocId, wall.rightClaw[0], wall.rightClaw[1], wall.rotation, {
          seqId: s.rightClaw.seqId,
          animationStartTick: s.rightClaw.seqStartTick,
        }),
      );
    }

    for (const burst of s.crystalBursts) {
      specs.push(
        makeLocSpec(
          `olm-cburst-${burst.x}-${burst.y}`,
          burst.erupted ? OLM_LARGE_CRYSTALS_LOC_ID : OLM_SMALL_CRYSTALS_LOC_ID,
          burst.x,
          burst.y,
          0,
        ),
      );
    }

    return specs;
  }
}
