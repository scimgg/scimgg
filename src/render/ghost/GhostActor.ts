import type { PlayerAppearance, PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import { CLIENT_CYCLES_PER_TICK } from '../core/animation';
import type { NpcMesh3DCommand } from '../core/commands';
import type { PlayerPrimaryClip, PlayerPrimaryCue } from '../core/replayPrimaryCues';
import { ReplayPrimaryIndex } from '../core/replayPrimaryIndex';
import {
  OwnedPlayerBody,
  type PlayerBodyAssets,
  type PlayerBodyMesh,
  type SorterCamera,
} from '../player/OwnedPlayerBody';
import type { PlayerAnimatedMeshData, PlayerAnimatedMeshPair } from '../player/PlayerAnimationController';
import { resolvePlayerPrimary } from '../player/playerBody';
import type { GhostActorInput, GhostFrame } from './ghostActorInput';
import { type GhostPose, ghostPrimaryCues } from './ghostSampling';

/** What the ghost shares with the live player: immutable source assets only. */
export interface GhostAssets extends PlayerBodyAssets {
  /** The live player's appearance, used unless the source names its own. */
  readonly appearance: PlayerAppearance;
}

export interface GhostBodyUpdate {
  readonly pose: GhostPose;
  /** Wall time to advance looping movement poses by, as the live player's: 0 while paused. */
  readonly deltaMs: number | undefined;
  readonly speedMultiplier: number;
  readonly animationSmoothing?: boolean;
  /** World z of the ground at a world point (`-osrsHeight / 128`; +z is up). */
  readonly groundZ: (worldX: number, worldY: number) => number;
  readonly sorterCamera: SorterCamera | null;
  readonly opacity: number;
  readonly zIndex: number;
}

/**
 * One posed body's triangles in a single translucent draw. Every face, the ones the live player
 * draws opaque included, is faded by the ghost's opacity, and the command asks for a depth
 * pre-pass (`depthPrepass`): drawn after the other translucent content, the body's depth first,
 * then its color where a fragment lies at that depth. Where its faces are at distinct depths a
 * pixel shows the body's nearest surface once; coplanar faces may blend twice. Faces keep the
 * sorter's painter order (opaque list, then translucent list, each back to front, as the live
 * player draws them), which only orders faces at exactly the same depth.
 */
export class GhostMesh implements PlayerBodyMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly hslColors: Float32Array;
  readonly faceBias: Float32Array;
  /** The faces' own alpha, before the ghost's opacity. */
  readonly baseAlphas: Float32Array;
  readonly alphas: Float32Array;
  uvs: Float32Array | null = null;
  textureIds: Float32Array | null = null;
  vertexCount = 0;

  constructor(private readonly faceCapacity: number) {
    const vertices = faceCapacity * 3;
    this.positions = new Float32Array(vertices * 3);
    this.normals = new Float32Array(vertices * 3);
    this.hslColors = new Float32Array(vertices);
    this.faceBias = new Float32Array(vertices);
    this.baseAlphas = new Float32Array(vertices);
    this.alphas = new Float32Array(vertices);
  }

  write(pair: PlayerAnimatedMeshPair): void {
    const textured = (pair.opaque?.uvs ?? pair.transparent?.uvs) !== undefined;
    if (textured && !this.uvs) {
      this.uvs = new Float32Array(this.faceCapacity * 6);
      this.textureIds = new Float32Array(this.faceCapacity * 3);
    }
    let vertex = 0;
    vertex = this.append(pair.opaque, vertex);
    vertex = this.append(pair.transparent, vertex);
    this.vertexCount = vertex;
  }

  private append(part: PlayerAnimatedMeshData | null, start: number): number {
    if (!part) return start;
    const vertices = part.hslColors.length;
    this.positions.set(part.positions.subarray(0, vertices * 3), start * 3);
    this.normals.set(part.normals.subarray(0, vertices * 3), start * 3);
    this.hslColors.set(part.hslColors, start);
    this.baseAlphas.set(part.alphas.subarray(0, vertices), start);
    this.faceBias.set(part.faceBias.subarray(0, vertices), start);
    if (this.uvs && this.textureIds) {
      if (part.uvs && part.textureIds) {
        this.uvs.set(part.uvs.subarray(0, vertices * 2), start * 2);
        this.textureIds.set(part.textureIds.subarray(0, vertices), start);
      } else {
        this.uvs.fill(0, start * 2, (start + vertices) * 2);
        this.textureIds.fill(0, start, start + vertices);
      }
    }
    return start + vertices;
  }

  applyOpacity(opacity: number): void {
    for (let vertex = 0; vertex < this.vertexCount; vertex++) this.alphas[vertex] = this.baseAlphas[vertex] * opacity;
  }
}

/**
 * The scene's one presentation-only player: a translucent body of its own (`OwnedPlayerBody`) posed from
 * recorded frames. Replacing or clearing the source drops the body and cancels its pending load.
 */
export class GhostActor {
  private identity: string | null = null;
  private frames: readonly GhostFrame[] | null = null;
  private appearance: PlayerAppearance | undefined;
  private primaries: ReplayPrimaryIndex<PlayerPrimaryCue, PlayerPrimaryClip> | null = null;
  private readonly body = new OwnedPlayerBody({
    meshIdPrefix: 'ghost-player',
    createMesh: (faceCount) => new GhostMesh(faceCount),
  });

  /** Adopts `input` as the source. A new identity, or none, drops everything the old one built. */
  setSource(input: GhostActorInput | undefined): void {
    if (!input) {
      if (this.identity !== null) this.drop();
      return;
    }
    if (input.identity !== this.identity) {
      this.drop();
      this.identity = input.identity;
    }
    this.appearance = input.appearance;
    if (input.frames !== this.frames) {
      this.frames = input.frames;
      this.primaries = new ReplayPrimaryIndex(ghostPrimaryCues(input.frames));
    }
  }

  isBodyReady(): boolean {
    return this.body.isReady();
  }

  isLoading(): boolean {
    return this.body.isLoading();
  }

  /** Loads a body wearing `equipment` after the current frame; see {@link OwnedPlayerBody.requestGear}. */
  requestGear(assets: GhostAssets, equipment: PlayerEquipment): void {
    if (this.identity === null) return;
    this.body.requestGear(assets, this.appearance ?? assets.appearance, equipment);
  }

  /** Poses the body at `update.pose` and returns its draw, or null while no body is loaded. */
  update(update: GhostBodyUpdate): NpcMesh3DCommand | null {
    const primaries = this.primaries;
    if (!primaries) return null;
    const { pose } = update;
    // The primary clip's clock: frame `tick`'s cues have played `tickProgress` of a tick, and the
    // next frame's cues stay out (`throughFrameIndex`) until the scene displays its tick.
    const time = pose.tick + pose.tickProgress;
    const posed = this.body.pose({
      time,
      visual: pose.visual,
      primary: (system) =>
        primaries.sample({ cycle: time * CLIENT_CYCLES_PER_TICK, throughFrameIndex: pose.frameIndex }, system, (cue) =>
          resolvePlayerPrimary(system, cue),
        ).primary,
      deltaMs: update.deltaMs,
      speedMultiplier: update.speedMultiplier,
      animationSmoothing: update.animationSmoothing,
      groundZ: update.groundZ,
      sorterCamera: update.sorterCamera,
    });
    if (!posed || posed.mesh.vertexCount === 0) return null;
    const { mesh } = posed;
    mesh.applyOpacity(update.opacity);
    const vertices = mesh.vertexCount;
    return {
      kind: 'mesh3d',
      meshId: posed.meshId,
      materialId: 'osrs-npc',
      modelMatrix: posed.modelMatrix,
      positions: mesh.positions.subarray(0, vertices * 3),
      normals: mesh.normals.subarray(0, vertices * 3),
      perVertexHslColors: mesh.hslColors.subarray(0, vertices),
      perVertexAlphas: mesh.alphas.subarray(0, vertices),
      perVertexFaceBias: mesh.faceBias.subarray(0, vertices),
      ...(mesh.uvs && mesh.textureIds
        ? { uvs: mesh.uvs.subarray(0, vertices * 2), perVertexTextureIds: mesh.textureIds.subarray(0, vertices) }
        : {}),
      // Drawn last in the translucent pass with a depth pre-pass (see `depthPrepass` for what that
      // guarantees); walls, NPCs and the live player's opaque body still occlude it.
      depth: 'readwrite',
      blend: 'normal',
      depthPrepass: true,
      cullFace: 'back',
      zIndex: update.zIndex,
      animated: true,
    };
  }

  /** Drops pose and cue progress after a jump in the source or the scene; keeps the body. */
  reset(): void {
    this.body.reset();
  }

  dispose(): void {
    this.drop();
  }

  private drop(): void {
    this.identity = null;
    this.frames = null;
    this.appearance = undefined;
    this.primaries = null;
    this.body.drop();
  }
}
