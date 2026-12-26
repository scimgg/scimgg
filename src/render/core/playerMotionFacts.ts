import type { Coordinate, PartnerState, PlayerForcedMove, SimulationState } from '../../types/simulation';

/** The facts of one tick that a player, the user's or a simulated partner, is moved and posed by. */
export interface PlayerMotionFacts {
  readonly previousTile: Readonly<Coordinate>;
  readonly path: readonly Readonly<Coordinate>[];
  readonly tile: Readonly<Coordinate>;
  /** A forced move this tick, glided rather than walked (`SimulationState.playerForcedMove`). */
  readonly forcedMove?: PlayerForcedMove;
  readonly facing: number;
  /** Holding an attack target: the recorded facing wins over the step direction. */
  readonly attacking: boolean;
  readonly running: boolean;
}

export function userMotionFacts(state: SimulationState): PlayerMotionFacts {
  return {
    previousTile: state.playerPreviousPosition,
    path: state.playerMovementPath,
    tile: state.playerPosition,
    forcedMove: state.playerForcedMove,
    facing: state.playerFacingAngle,
    attacking: Boolean(state.attackTarget),
    running: state.playerIsRunning,
  };
}

export function partnerMotionFacts(partner: PartnerState): PlayerMotionFacts {
  return {
    previousTile: partner.previousPosition,
    path: partner.movementPath,
    tile: partner.position,
    forcedMove: partner.forcedMove,
    facing: partner.facingAngle,
    attacking: Boolean(partner.attackTarget),
    running: partner.isRunning,
  };
}
