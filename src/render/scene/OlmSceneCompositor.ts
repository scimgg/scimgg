import type { LocWithType } from '../../cache/CacheManager';
import { isGreatOlmSnapshot } from '../../core/encounters/snapshot';
import type { EncounterGraphicCue } from '../../core/events/encounterVisual';
import {
  buildOlmArenaConfig,
  isInOlmFov,
  OLM_ARENA_RECT,
  OLM_EAST_ALCOVE,
  OLM_ENTRANCE_Y,
  OLM_WALL_LOC_PLACEMENTS,
  OLM_WEST_ALCOVE,
  type OlmSide,
} from '../../encounters/greatOlm/constants';
import type { GreatOlmPublicState } from '../../encounters/greatOlm/snapshot';
import {
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SIZE,
  OLM_SPOTANIMS,
} from '../../npcs/olm/constants';
import type {
  AnimatedLocPartPoseFrame,
  AnimatedLocPartPoseFrames,
  LocModelLoader,
} from '../../rs/config/loctype/LocModelLoader';
import { LocModelType } from '../../rs/config/loctype/LocModelType';
import { rgbToHsl } from '../../rs/util/ColorUtil';
import type { Coordinate, SimulationState } from '../../types/simulation';
import { DEFAULT_TILE_MARKER_WIDTH } from '../../types/tileMarkers';
import { CLIENT_TICK_MS, GAME_TICK_MS } from '../core/animation';
import type { Projection2D, Viewport } from '../core/camera';
import type { RenderQueue } from '../core/commands';
import { rgbaFromHex } from '../core/types';
import { FLOOR_EFFECT_DEPTH_BIAS } from '../effects/spotAnimRenderPolicy';
import type { SpotAnimStyle } from '../effects/spotAnimTypes';
import {
  buildLocModelMatrix,
  DEFAULT_BOUNDARY_DISPLACEMENT,
  normalizeCardinalRotation,
  resolveLocPlacement,
} from '../environment/locPlacement';
import { resolveSeqFrameIndex } from '../graphics/SceneObjectRenderer';
import { getTerrainHeightInterpolated } from '../shared/renderUtils';
import { SceneCompositor } from './SceneCompositor';
import type { NpcHitTestData, RenderContext } from './types';

const CLIENT_TICKS_PER_GAME_TICK = GAME_TICK_MS / CLIENT_TICK_MS;
/** Sub-model 0 of LOC 29881 is Olm's animated head (sub-model 1 is the static cave wall). */
const OLM_BODY_SUBMODEL_INDEX = 0;
const FLOOR_STYLE: SpotAnimStyle = { depthBias: FLOOR_EFFECT_DEPTH_BIAS };

/** Full 5×5 tile half-extent (`2.5 * 128 = 320` OSRS units) for Olm claw clickboxes. */
const OLM_CLAW_CLICKBOX_HALF_EXTENT = (OLM_SIZE * 128) / 2;
const DEFAULT_OLM_CLAW_CLICKBOX_HEIGHT = 128;
const OLM_CLAW_BOX_VERTICES_X = new Int32Array([
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
]);
const OLM_CLAW_BOX_VERTICES_Z = new Int32Array([
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  -OLM_CLAW_CLICKBOX_HALF_EXTENT,
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
  OLM_CLAW_CLICKBOX_HALF_EXTENT,
]);
// Outward-wound 12-triangle box (matching model 32709 face winding) for back-face culled overlays.
const OLM_CLAW_BOX_INDICES_1 = new Int32Array([0, 0, 0, 3, 0, 1, 1, 1, 2, 3, 4, 5]);
const OLM_CLAW_BOX_INDICES_2 = new Int32Array([1, 2, 3, 7, 4, 4, 5, 6, 6, 6, 7, 7]);
const OLM_CLAW_BOX_INDICES_3 = new Int32Array([2, 3, 4, 4, 1, 5, 6, 2, 3, 7, 5, 6]);

/**
 * Strips faces whose vertices are all below the ground plane (`Y > 0` in OSRS model space).
 * In WebGL the arena floor occludes buried neck/arm geometry via the depth buffer, whereas
 * `screenNpcModelHitDepth` tests model faces without terrain occlusion — leaving underground
 * triangles active would let buried claw arms steal clicks on walkable floor tiles in front of Olm.
 */
function stripUndergroundFaces(pose: AnimatedLocPartPoseFrames): AnimatedLocPartPoseFrames {
  const frames: AnimatedLocPartPoseFrame[] = pose.frames.map((frame) => {
    const faceColors3 = new Int32Array(frame.faceColors3);
    const { verticesY, indices1, indices2, indices3, faceCount } = frame;
    for (let f = 0; f < faceCount; f++) {
      if (faceColors3[f] === -2) continue;
      if (verticesY[indices1[f]] > 0 && verticesY[indices2[f]] > 0 && verticesY[indices3[f]] > 0) {
        faceColors3[f] = -2;
      }
    }
    return { ...frame, faceColors3 };
  });
  return { frames, ...(pose.seqType ? { seqType: pose.seqType } : {}) };
}

function overlayColor(hex: string, alpha: number) {
  return {
    fill: rgbaFromHex(hex, alpha),
    hsl: rgbToHsl(Number.parseInt(hex.slice(1), 16)),
  };
}

const OVERLAY_COLORS = {
  crystal: overlayColor('#38BDF8', 0.28),
  lightning: overlayColor('#FACC15', 0.36),
  portal: overlayColor('#C084FC', 0.34),
  siphon: overlayColor('#2DD4BF', 0.34),
  fov: overlayColor('#38BDF8', 0.11),
};
const FOV_BORDER = {
  color: rgbaFromHex('#38BDF8', 0.55),
  widthPx: DEFAULT_TILE_MARKER_WIDTH,
  hslColor: OVERLAY_COLORS.fov.hsl,
};

/**
 * Great Olm's scene compositor: combines animated wall-pocket LOCs (via `OlmSceneObjectController`),
 * invisible 5×5 clickbox NPCs (`7553`/`7554`/`7555`), shared one-shot cues (`encounter_visual`),
 * persistent floor spotanims, 2D hazard tiles, and the Head FOV overlay.
 */
export class OlmSceneCompositor extends SceneCompositor {
  private readonly persistentStartTicks = new Map<string, number>();
  private currentOlmState: GreatOlmPublicState | null = null;
  private currentInterpolatedTick = 0;
  private locModelLoader: LocModelLoader | null = null;
  private readonly olmPartPoseCache = new Map<string, AnimatedLocPartPoseFrames | null>();
  private readonly olmPlacementMatrixCache = new Map<string, Float32Array>();
  private readonly olmClawBoxVerticesYCache = new Map<number, Int32Array>();
  private cachedPlacementTerrain: Int32Array[] | null = null;

  constructor() {
    super();
    this.registerTransientReset('olm-visuals', () => this.clearPersistentEffects());
  }

  private clearPersistentEffects(): void {
    for (const id of this.persistentStartTicks.keys()) this.spotAnimRenderer.despawn(id);
    this.persistentStartTicks.clear();
  }

  override async loadLocs(locModelLoader: LocModelLoader, locsWithTypes: LocWithType[]): Promise<void> {
    this.locModelLoader = locModelLoader;
    this.olmPartPoseCache.clear();
    this.olmPlacementMatrixCache.clear();
    await super.loadLocs(locModelLoader, locsWithTypes);
  }

  override dispose(): void {
    this.clearPersistentEffects();
    this.locModelLoader = null;
    this.olmPartPoseCache.clear();
    this.olmPlacementMatrixCache.clear();
    this.olmClawBoxVerticesYCache.clear();
    this.cachedPlacementTerrain = null;
    this.currentOlmState = null;
    super.dispose();
  }

  override build(ctx: RenderContext, projection: Projection2D, viewport: Viewport): RenderQueue {
    this.currentOlmState = isGreatOlmSnapshot(ctx.simulationState.encounter)
      ? ctx.simulationState.encounter.state
      : null;
    this.currentInterpolatedTick = ctx.interpolatedTick;
    return super.build(ctx, projection, viewport);
  }

  protected override encounterGraphicStyle(cue: EncounterGraphicCue): SpotAnimStyle | undefined {
    return cue.target.kind === 'tile' ? FLOOR_STYLE : undefined;
  }

  protected override getNpcHitTestEntries(): Array<{ actorId: string; hitTestData: NpcHitTestData }> {
    const entries = super.getNpcHitTestEntries();
    const state = this.currentOlmState;
    if (!state || entries.length === 0) {
      return entries;
    }

    const headRenderId = this.actorRenderIdOf(OLM_HEAD_ACTOR_ID);
    const leftRenderId = this.actorRenderIdOf(OLM_LEFT_CLAW_ACTOR_ID);
    const rightRenderId = this.actorRenderIdOf(OLM_RIGHT_CLAW_ACTOR_ID);
    const wall = OLM_WALL_LOC_PLACEMENTS[state.side];

    return entries.map((entry) => {
      if (entry.actorId === headRenderId && state.head.state === 'active') {
        const hitTestData = this.resolveOlmPartHitTestData(
          state.side,
          OLM_HEAD_ACTIVE_LOC_ID,
          wall.head,
          wall.rotation,
          state.head.seqId,
          state.head.seqStartTick,
          entry.hitTestData.depthBias,
        );
        return hitTestData ? { actorId: entry.actorId, hitTestData } : entry;
      }
      if (entry.actorId === leftRenderId && state.leftClaw.state !== 'hidden' && state.leftClaw.state !== 'defeated') {
        return { actorId: entry.actorId, hitTestData: this.resolveOlmClawBoxHitTestData(entry.hitTestData) };
      }
      if (
        entry.actorId === rightRenderId &&
        state.rightClaw.state !== 'hidden' &&
        state.rightClaw.state !== 'defeated'
      ) {
        return { actorId: entry.actorId, hitTestData: this.resolveOlmClawBoxHitTestData(entry.hitTestData) };
      }
      return entry;
    });
  }

  private resolveOlmClawBoxHitTestData(base: NpcHitTestData): NpcHitTestData {
    let minY = 0;
    for (let i = 0; i < base.verticesCount; i++) {
      const y = base.verticesY[i];
      if (y < minY) minY = y;
    }
    const topY = minY < 0 ? minY : -DEFAULT_OLM_CLAW_CLICKBOX_HEIGHT;
    let verticesY = this.olmClawBoxVerticesYCache.get(topY);
    if (!verticesY) {
      verticesY = new Int32Array([topY, topY, 0, 0, topY, topY, 0, 0]);
      this.olmClawBoxVerticesYCache.set(topY, verticesY);
    }

    return {
      verticesX: OLM_CLAW_BOX_VERTICES_X,
      verticesY,
      verticesZ: OLM_CLAW_BOX_VERTICES_Z,
      verticesCount: 8,
      indices1: OLM_CLAW_BOX_INDICES_1,
      indices2: OLM_CLAW_BOX_INDICES_2,
      indices3: OLM_CLAW_BOX_INDICES_3,
      faceCount: 12,
      faceColors3: null,
      modelMatrix: base.modelMatrix,
      ...(base.depthBias !== undefined ? { depthBias: base.depthBias } : {}),
      useBoundingBox: true,
    };
  }

  private resolveOlmPartHitTestData(
    side: OlmSide,
    locId: number,
    pos: Readonly<Coordinate>,
    rotation: number,
    seqId: number,
    seqStartTick: number,
    depthBias: number | undefined,
  ): NpcHitTestData | null {
    const loader = this.locModelLoader;
    if (!loader) return null;

    const poseKey = `${locId}:${rotation}:${seqId}`;
    let pose = this.olmPartPoseCache.get(poseKey);
    if (pose === undefined) {
      const loaded = loader.loadAnimatedLocPartPoseFrames(locId, OLM_BODY_SUBMODEL_INDEX, rotation, seqId);
      pose = loaded && loaded.frames.length > 0 ? stripUndergroundFaces(loaded) : null;
      this.olmPartPoseCache.set(poseKey, pose);
    }
    if (!pose) return null;

    const elapsedClientTicks = Math.floor(
      Math.max(0, this.currentInterpolatedTick - seqStartTick) * CLIENT_TICKS_PER_GAME_TICK,
    );
    const frameIndex = pose.seqType ? resolveSeqFrameIndex(pose.seqType, pose.frames.length, elapsedClientTicks) : 0;
    const frame = pose.frames[frameIndex] ?? pose.frames[0];
    if (!frame) return null;

    const modelMatrix = this.getOlmPartPlacementMatrix(
      loader,
      side,
      locId,
      pos,
      rotation,
      pose.seqType?.heightOffset ?? 0,
    );

    return {
      verticesX: frame.verticesX,
      verticesY: frame.verticesY,
      verticesZ: frame.verticesZ,
      verticesCount: frame.verticesCount,
      indices1: frame.indices1,
      indices2: frame.indices2,
      indices3: frame.indices3,
      faceCount: frame.faceCount,
      faceColors3: frame.faceColors3,
      modelMatrix,
      ...(depthBias !== undefined ? { depthBias } : {}),
      useBoundingBox: false,
    };
  }

  private getOlmPartPlacementMatrix(
    loader: LocModelLoader,
    side: OlmSide,
    locId: number,
    pos: Readonly<Coordinate>,
    rotation: number,
    animationHeightOffset: number,
  ): Float32Array {
    if (this.cachedPlacementTerrain !== this.terrainHeights) {
      this.olmPlacementMatrixCache.clear();
      this.cachedPlacementTerrain = this.terrainHeights;
    }
    const key = `${side}:${locId}:${pos[0]},${pos[1]}:${animationHeightOffset}`;
    const cached = this.olmPlacementMatrixCache.get(key);
    if (cached) return cached;

    const locType = loader.loadLocType(locId);
    const placement = resolveLocPlacement({
      type: LocModelType.NORMAL,
      rotation: normalizeCardinalRotation(rotation),
      sizeX: locType?.sizeX ?? 5,
      sizeY: locType?.sizeY ?? 8,
      boundaryDisplacement: DEFAULT_BOUNDARY_DISPLACEMENT,
    });
    const matrix = buildLocModelMatrix({
      placement,
      localX: pos[0],
      localY: pos[1],
      terrainLocalX: pos[0],
      terrainLocalY: pos[1],
      terrainHeights: this.terrainHeights,
      animationHeightOffset,
    });
    this.olmPlacementMatrixCache.set(key, matrix);
    return matrix;
  }

  protected override renderEncounterAttackEffects(
    currentTick: number,
    _interpolatedTick: number,
    _playerVisualPosition: [number, number],
    _npcPosition: Coordinate,
    _npcFacingAngle: number,
    _playerFacingAngle: number,
    _mechanicsConfig: SimulationState['mechanicsConfig'],
    is2D: boolean,
  ): void {
    if (is2D) return;
    this.syncPersistentEffects(this.currentOlmState, currentTick);
  }

  /**
   * Synchronizes persistent looping floor spotanims driven directly by Great Olm's snapshot:
   * Lightning bolts (1356), White Portals (1359), Falling Crystal shadows (1447), and Life Siphon pools (1363).
   */
  private syncPersistentEffects(state: GreatOlmPublicState | null, currentTick: number): void {
    const activeIds = new Set<string>();
    const upsertTileEffect = (instanceId: string, spotAnimId: number, tileX: number, tileY: number): void => {
      activeIds.add(instanceId);
      if (!this.spotAnimRenderer.isLoaded(spotAnimId)) return;
      let startTick = this.persistentStartTicks.get(instanceId);
      if (startTick === undefined) {
        startTick = currentTick;
        this.persistentStartTicks.set(instanceId, startTick);
      }
      const x = tileX + 0.5;
      const y = tileY + 0.5;
      const z = -getTerrainHeightInterpolated(this.terrainHeights, x, y) / 128;
      this.spotAnimRenderer.upsert({
        instanceId,
        spotAnimId,
        transform: { kind: 'static', value: { position: [x, y, z] } },
        lifecycle: { kind: 'persistent', startTick },
        style: FLOOR_STYLE,
        heightOffsetMode: 'actor',
      });
    };

    if (state) {
      const layers: ReadonlyArray<{
        readonly prefix: string;
        readonly spotAnimId: number;
        readonly items: ReadonlyArray<{ readonly id: string; readonly x: number; readonly y: number }>;
      }> = [
        { prefix: 'lightning', spotAnimId: OLM_SPOTANIMS.lightning, items: state.lightningBolts },
        { prefix: 'portal', spotAnimId: OLM_SPOTANIMS.portalWhite, items: state.portals },
        { prefix: 'crystal', spotAnimId: OLM_SPOTANIMS.crystalShadow, items: state.fallingCrystals },
        { prefix: 'siphon', spotAnimId: OLM_SPOTANIMS.lifeSiphonPool, items: state.lifeSiphons },
      ];
      for (const { prefix, spotAnimId, items } of layers) {
        for (const item of items) {
          upsertTileEffect(`olm-persist-${prefix}-${item.id}`, spotAnimId, item.x, item.y);
        }
      }
    }

    for (const id of [...this.persistentStartTicks.keys()]) {
      if (!activeIds.has(id)) {
        this.spotAnimRenderer.despawn(id);
        this.persistentStartTicks.delete(id);
      }
    }
  }

  protected override renderEncounterDebugOverlays(
    queue: RenderQueue,
    projection: Projection2D,
    simulationState: SimulationState,
    _interpolatedTick: number,
    is2D: boolean,
    _debugFlags: Record<string, boolean | number>,
  ): void {
    if (!isGreatOlmSnapshot(simulationState.encounter)) return;
    if (!is2D && !this.terrainHeights) return;
    const { state, visuals } = simulationState.encounter;

    if (is2D) {
      const toCoord = (p: { readonly x: number; readonly y: number }): Coordinate => [p.x, p.y];
      const hazardLayers = [
        [state.crystalBursts.map(toCoord), OVERLAY_COLORS.crystal, 'olm-cburst', 0.008],
        [state.lightningBolts.map(toCoord), OVERLAY_COLORS.lightning, 'olm-lightning', 0.01],
        [state.portals.map(toCoord), OVERLAY_COLORS.portal, 'olm-portal', 0.011],
        [state.fallingCrystals.map(toCoord), OVERLAY_COLORS.crystal, 'olm-fcrystal', 0.01],
        [state.lifeSiphons.map(toCoord), OVERLAY_COLORS.siphon, 'olm-siphon', 0.011],
      ] as const;
      for (const [tiles, color, meshKey, lift] of hazardLayers) {
        this.paintOverlayTiles(queue, projection, is2D, tiles, color.fill, color.hsl, meshKey, lift);
      }
    }

    if (visuals.showFovOverlay && state.head.state === 'active') {
      const walkable = buildOlmArenaConfig(state.side).walkableTiles;
      const fovTiles: Coordinate[] = [];
      for (let x = OLM_WEST_ALCOVE[0]; x <= OLM_EAST_ALCOVE[0]; x++) {
        for (let y = OLM_ENTRANCE_Y; y <= OLM_ARENA_RECT.maxY; y++) {
          if (!walkable?.has(`${x},${y}`)) continue;
          if (isInOlmFov(state.headDirection, state.side, [x, y])) {
            fovTiles.push([x, y]);
          }
        }
      }
      this.paintOverlayTiles(
        queue,
        projection,
        is2D,
        fovTiles,
        OVERLAY_COLORS.fov.fill,
        OVERLAY_COLORS.fov.hsl,
        'olm-fov',
        0.005,
      );
      if (fovTiles.length > 0) this.outlineOverlayTiles(queue, projection, is2D, fovTiles, FOV_BORDER);
    }
  }
}
