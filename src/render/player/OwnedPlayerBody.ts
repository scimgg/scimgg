import type {
  PlayerAppearance,
  PlayerEquipment,
  PlayerModelData,
  PlayerModelLoader,
} from '../../rs/model/PlayerModelLoader';
import { log } from '../../util/Logger';
import type { AnimationSystem } from '../core/animation';
import type { SorterProjection } from '../core/FacePrioritySorter';
import type { PlayerVisualState } from '../core/interpolation';
import { sharedModelTextureIndex } from '../core/modelTextures';
import type { PlayerPrimaryClip } from '../core/replayPrimaryCues';
import type { PrimarySample } from '../core/replayPrimaryIndex';
import { type PlayerAnimatedMeshPair, PlayerAnimationController } from './PlayerAnimationController';
import { PlayerModelAdapter, playerAnimationSet, restPose, writePlayerModelMatrix } from './playerBody';

/** The camera half of a face-sort projection; each body adds its own orientation and position. */
export type SorterCamera = Omit<SorterProjection, 'orientation' | 'modelX' | 'modelY' | 'modelZ'>;

/** What a body shares with the live player: immutable source assets only. */
export interface PlayerBodyAssets {
  readonly loader: PlayerModelLoader | null;
  readonly animationSystem: AnimationSystem | null;
}

/** Where a body's posed triangles go; each kind of body draws them its own way. */
export interface PlayerBodyMesh {
  write(pair: PlayerAnimatedMeshPair): void;
}

export interface PlayerBodyPose {
  /** The clock `primary` is sampled on, in game ticks. Going back drops the pose's running state. */
  readonly time: number;
  readonly visual: PlayerVisualState;
  /**
   * The attack, eat or flinch a recording plays at `time`, or null for none. Absent live, where the
   * controller plays on from the clips queued on it, as the live player's does.
   */
  readonly primary?: (system: AnimationSystem) => PrimarySample<PlayerPrimaryClip> | null;
  /** Wall time to advance looping movement poses by, as the live player's: 0 while paused. */
  readonly deltaMs: number | undefined;
  readonly speedMultiplier: number;
  readonly animationSmoothing?: boolean;
  /** World z of the ground at a world point (`-osrsHeight / 128`; +z is up). */
  readonly groundZ: (worldX: number, worldY: number) => number;
  readonly sorterCamera: SorterCamera | null;
}

/** A posed body, ready to draw. The matrix is the body's own and is rewritten by its next pose. */
export interface PosedPlayerBody<Mesh> {
  readonly meshId: string;
  readonly mesh: Mesh;
  readonly modelMatrix: Float32Array;
}

interface LoadedBody<Mesh> {
  readonly gearKey: string;
  readonly controller: PlayerAnimationController;
  readonly animationSystem: AnimationSystem;
  readonly bottomY: number;
  readonly meshId: string;
  readonly mesh: Mesh;
}

/** Names every body loaded, so no two ever share the renderer's buffers. */
let bodyCount = 0;

/**
 * One player body beside the live player's: the training ghost's, or a simulated partner's. It owns its
 * model, rest pose, animation controller, matrix and draw identity, and shares only the loaders and
 * the animation system's immutable sequences and frames. A gear change loads a new body, and the old one
 * keeps drawing until it has. The GPU buffers are keyed by the body's own mesh id, which is never drawn
 * again once it is replaced or dropped, so the renderer evicts them.
 */
export class OwnedPlayerBody<Mesh extends PlayerBodyMesh> {
  private body: LoadedBody<Mesh> | null = null;
  private loading: string | null = null;
  private failedGearKey: string | null = null;
  /** Bumped by every load request and every drop; a load applies only under its own token. */
  private loadToken = 0;
  private lastTime: number | undefined;
  private readonly modelMatrix = new Float32Array(16);

  constructor(
    private readonly options: {
      readonly meshIdPrefix: string;
      readonly createMesh: (faceCount: number) => Mesh;
      /**
       * Changes gear as the live player does: worn from the frame that asks for it, carrying the pose and
       * clip over. Otherwise the load waits until after the frame, and starts from the idle pose.
       */
      readonly wearsGearAtOnce?: true;
    },
  ) {}

  isReady(): boolean {
    return this.body !== null;
  }

  isLoading(): boolean {
    return this.loading !== null;
  }

  /** Plays the body's clips; null while no body is loaded. */
  get controller(): PlayerAnimationController | null {
    return this.body?.controller ?? null;
  }

  /** How far the posed model stands above the ground, in world units. */
  get lift(): number {
    return this.body ? (this.body.bottomY + this.body.controller.getAnimationHeightOffset()) / 128 : 0;
  }

  /**
   * Loads a body wearing `equipment` unless one is loaded, loading or has failed. A load that waits for
   * the end of the frame applies only if nothing has replaced it by then.
   */
  requestGear(assets: PlayerBodyAssets, appearance: PlayerAppearance, equipment: PlayerEquipment): void {
    const { loader, animationSystem } = assets;
    if (!loader || !animationSystem) return;
    const key = JSON.stringify([appearance, equipment]);
    if (this.body?.gearKey === key || this.loading === key || this.failedGearKey === key) return;
    const token = ++this.loadToken;
    if (this.options.wearsGearAtOnce) {
      this.load(key, loader, animationSystem, appearance, equipment);
      return;
    }
    this.loading = key;
    void Promise.resolve().then(() => {
      if (token !== this.loadToken) return;
      this.loading = null;
      this.load(key, loader, animationSystem, appearance, equipment);
    });
  }

  private load(
    key: string,
    loader: PlayerModelLoader,
    animationSystem: AnimationSystem,
    appearance: PlayerAppearance,
    equipment: PlayerEquipment,
  ): void {
    let modelData: PlayerModelData | undefined;
    try {
      modelData = loader.loadPlayerModel(appearance, equipment);
    } catch (error) {
      log.warn('SceneBuilder', `Failed to load the ${this.options.meshIdPrefix} body`, error);
    }
    if (!modelData) {
      this.failedGearKey = key;
      return;
    }
    const model = modelData.mergedModel;
    model.calculateBounds();
    const rest = restPose(model);
    const mesh = this.options.createMesh(model.faceCount);
    let controller: PlayerAnimationController | null = null;
    const modelAdapter = new PlayerModelAdapter(
      model,
      rest.x,
      rest.y,
      rest.z,
      rest.faceAlphas,
      animationSystem,
      () => controller?.buildPlayerAnimatedMesh() ?? null,
      (pair) => mesh.write(pair),
    );
    const parts = {
      playerModelData: modelData,
      animationSet: playerAnimationSet(animationSystem, equipment),
      modelAdapter,
    };
    if (this.options.wearsGearAtOnce && this.body) {
      controller = this.body.controller;
      controller.updateModel(parts);
    } else {
      controller = new PlayerAnimationController({ ...parts, resolveTextureLayer: sharedModelTextureIndex.resolve });
      this.lastTime = undefined;
    }
    controller.applyInitialAnimationFrame();
    this.failedGearKey = null;
    this.body = {
      gearKey: key,
      controller,
      animationSystem,
      bottomY: model.minHeight,
      meshId: `${this.options.meshIdPrefix}-${++bodyCount}`,
      mesh,
    };
  }

  /** Poses the body, or returns null while none is loaded. */
  pose(pose: PlayerBodyPose): PosedPlayerBody<Mesh> | null {
    const body = this.body;
    if (!body) return null;
    const { visual, sorterCamera } = pose;
    const { controller } = body;
    if (pose.primary) {
      if (this.lastTime !== undefined && pose.time < this.lastTime) controller.reset();
      controller.restorePrimaryAt(pose.primary(body.animationSystem));
    }
    this.lastTime = pose.primary ? pose.time : undefined;

    const worldX = visual.position[0] + 0.5;
    const worldY = visual.position[1] + 0.5;
    const ground = pose.groundZ(worldX, worldY);
    controller.setSorterProjection(
      sorterCamera
        ? {
            ...sorterCamera,
            orientation: visual.facingAngle,
            modelX: worldX * 128,
            modelY: -(ground + this.lift) * 128,
            modelZ: worldY * 128,
          }
        : null,
    );
    controller.updatePlayerAnimation({
      deltaMs: pose.deltaMs,
      isMoving: visual.isVisuallyMoving,
      simIsMoving: visual.simIsMoving,
      isRunning: visual.isRunning,
      locomotionState: visual.locomotionState,
      visualAngle: visual.facingAngle,
      targetAngle: visual.targetAngle,
      speedMultiplier: pose.speedMultiplier,
      isTurning: visual.isTurning,
      animationSmoothing: pose.animationSmoothing,
    });
    const worldZ = ground + this.lift;
    controller.refreshSorterModelY(-worldZ * 128);
    writePlayerModelMatrix(this.modelMatrix, 1 / 128, worldX, worldY, worldZ, visual.facingAngle);
    return { meshId: body.meshId, mesh: body.mesh, modelMatrix: this.modelMatrix };
  }

  /** Drops pose progress after a jump in the source or the scene; keeps the body. */
  reset(): void {
    this.body?.controller.reset();
    this.lastTime = undefined;
  }

  /** Drops the body and cancels its pending load. */
  drop(): void {
    this.loadToken++;
    this.body = null;
    this.loading = null;
    this.failedGearKey = null;
    this.lastTime = undefined;
  }
}
