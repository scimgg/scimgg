import type { FrameTween } from '../../rs/model/seq/tweenSeqFrame';
import type { AnimationSequence } from '../core/animation';

export const CLIENT_TICK_MS = 20;

export type PlayerAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'turnLeft'
  | 'turnRight'
  | 'walkBack'
  | 'idleTurnLeft'
  | 'idleTurnRight';
export type PlayerDirectionalState = 'walk' | 'turnLeft' | 'turnRight' | 'walkBack';

export interface PlayerPoseSet {
  idle: AnimationSequence | null;
  walk: AnimationSequence | null;
  run: AnimationSequence | null;
  turnLeft: AnimationSequence | null;
  turnRight: AnimationSequence | null;
  walkBack: AnimationSequence | null;
  idleTurnLeft: AnimationSequence | null;
  idleTurnRight: AnimationSequence | null;
}

export interface PlayerAnimationSet extends PlayerPoseSet {
  attack?: AnimationSequence | null;
  block?: AnimationSequence | null;
  eat?: AnimationSequence | null;
  unarmed?: PlayerPoseSet;
}

export interface PlayerAnimationUpdateInput {
  deltaMs?: number;
  isMoving: boolean;
  /** Simulation-level pathLength > 0 — drives animation state machine, not visual interpolation. */
  simIsMoving: boolean;
  locomotionState?: PlayerDirectionalState | null;
  isRunning: boolean;
  visualAngle: number;
  targetAngle: number;
  speedMultiplier: number;
  isTurning: boolean;
  animationSmoothing?: boolean;
}

export interface PlayerAttackSignal {
  type: 'attack';
  overrideSequence?: AnimationSequence;
  /** A shove's knockback, which claims the slot as an attack does but is not one. */
  knockback?: true;
}

export interface PlayerConsumeSignal {
  type: 'consume';
}

export interface PlayerIntroSignal {
  type: 'intro';
  overrideSequence: AnimationSequence;
}

/**
 * Flinch. Sent by the attacker in OSRS, on every
 * incoming hit including zero-damage ones — it is NOT gated on damage.
 */
export interface PlayerBlockSignal {
  type: 'block';
  /** A stumble (a push's) or a graphic's sequence played in the flinch's place, under the same priority rule. */
  overrideSequence?: AnimationSequence;
}

export type PlayerAnimationSignal = PlayerAttackSignal | PlayerConsumeSignal | PlayerIntroSignal | PlayerBlockSignal;

export interface PlayerAnimModelAdapter {
  resetPose(): void;
  applyFrame(frameId: number, tween?: FrameTween | null): void;
  applyFrameInterleaved(primaryFrameId: number, secondaryFrameId: number, interleaveOrder: number[]): void;
  commitPose(): void;
  applyMesh(meshPair: import('./PlayerAnimationController').PlayerAnimatedMeshPair): void;
}
