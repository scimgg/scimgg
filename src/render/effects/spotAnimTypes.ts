export interface SpotAnimTransform {
  position: [number, number, number];
  yaw2048?: number;
  pitchRad?: number;
  scale?: number;
  /**
   * For a ground graphic (`SpotAnimStyle.ground`): how far the visible floor under it stands above `position`, in
   * OSRS units, negative when `position` is above it. Its floor disc is lifted to clear it. Absent is 0.
   */
  groundClearance?: number;
}

export type TransformSource =
  | { kind: 'static'; value: SpotAnimTransform }
  | {
      kind: 'dynamic';
      resolve(
        currentTick: number,
        interpolatedTick: number,
        terrainHeights: Int32Array[] | null,
      ): SpotAnimTransform | null;
    };

export type SpotAnimLifecycle =
  | { kind: 'oneShot'; startTick: number; durationTicks?: number }
  | { kind: 'persistent'; startTick: number }
  | { kind: 'duration'; startTick: number; endTick: number }
  | { kind: 'manual' };

export interface SpotAnimStyle {
  zIndex?: number;
  depthBias?: number;
  /**
   * A ground graphic: its transform stands it on the floor. The renderer lifts it by the larger of its
   * height mode's offset and its sunken floor disc's depth (`sunkenFloorDiscDepth`) plus the
   * transform's `groundClearance`, and draws it with `GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS` unless
   * `depthBias` is set.
   * See docs/architecture/rendering.md#ground-graphic-depth.
   */
  ground?: true;
  cullFace?: 'front' | 'back' | 'none';
  /** Force full per-instance transparent face sorting. Default is skipped (GPU back-face culling used instead). */
  requireTransparentSort?: boolean;
  /**
   * Leave the instance's draws out of a frame whose view, set with `SpotAnimRenderer.setViewRejection`,
   * provably excludes its baked bounds. The instance itself stays live: its timeline, frame sounds
   * and render center are unchanged. Not applied to skeletal spotanims or ones Animation
   * Smoothing tweens, whose poses outgrow the bake.
   */
  cullOutsideView?: boolean;
  /**
   * Draw over the player rather than inside it (`Mesh3DCommand.drawOverActor`), still hidden by the
   * rest of the scene. For a small effect riding the player that the body would otherwise hide:
   * Deep Burn's flame (`1351`), a quarter-scale model at chest height, sits inside the torso, and
   * its cache model's render priority (11) outranks the player's (10). Only the player is drawn
   * this way; an NPC's depth is already written, so this does not lift an effect over an NPC.
   */
  drawOverActor?: true;
  /** With `drawOverActor`, the simulated partner it rides; absent is the user (`Mesh3DCommand.playerBody`). */
  playerBody?: string;
}

export type SpotAnimFrameProgressResolver = (currentTick: number, interpolatedTick: number) => number;

export interface SpotAnimSpawnRequest {
  instanceId?: string;
  spotAnimId: number;
  transform: TransformSource;
  lifecycle: SpotAnimLifecycle;
  style?: SpotAnimStyle;
  groupId?: string;
  frameProgress?: number | SpotAnimFrameProgressResolver;
  heightOffsetMode?: 'sequence' | 'actor';
  /** A projectile in flight (`ProjectileFlight`), which Entity Hider's Hide projectiles leaves undrawn. */
  projectile?: boolean;
  /**
   * A graphic an actor is itself playing, which Animation Smoothing tweens, unlike a projectile or a
   * graphic on a tile. `heightOffsetMode` does not say this: projectiles use `actor` too.
   */
  onActor?: boolean;
}
