import { isGreatOlmSnapshot } from '../../../core/encounters/snapshot';
import type { SimulationState } from '../../../types/simulation';
import type { OlmCycleStep, OlmHeadDirection, OlmPhase, OlmSide } from '../constants';
import type { GreatOlmPublicState } from '../snapshot';

/**
 * Olm's state as `replayVersion` 1 and 2 recorded it (the base encounter's `snapshot.ts`, unchanged by
 * the stat-drain fix that made version 2): no part LOCs, hazards, exit crystal or cue cut.
 */
interface ReplayVersion1OlmState {
  readonly phase: OlmPhase;
  readonly side: OlmSide;
  readonly headDirection: OlmHeadDirection;
  readonly cycleStep: OlmCycleStep;
  readonly shiftedAuto: boolean;
  readonly transitionTicks: number;
  readonly risingTicks: number;
  readonly isComplete: boolean;
  readonly head: {
    readonly state: 'active' | 'hidden' | 'fallen';
    readonly seqId: number;
    readonly seqStartTick: number;
    readonly lastAutoStyle: 'magic' | 'range';
  };
  readonly leftClaw: {
    readonly state: 'active' | 'clenched' | 'crippled' | 'defeated' | 'hidden';
    readonly clenchTicks: number;
    readonly crippleTicks: number;
    readonly seqId: number;
    readonly seqStartTick: number;
  };
  readonly rightClaw: {
    readonly state: 'active' | 'crippled' | 'defeated' | 'hidden';
    readonly crippleTicks: number;
    readonly seqId: number;
    readonly seqStartTick: number;
  };
}

/** `frame` as a `replayVersion` 1 or 2 recording holds it, its Olm state passed through `edit`. */
export function asReplayVersion1Frame(
  frame: SimulationState,
  edit: (state: ReplayVersion1OlmState) => ReplayVersion1OlmState = (state) => state,
): SimulationState {
  if (!isGreatOlmSnapshot(frame.encounter)) throw new Error('not a Great Olm frame');
  const s = frame.encounter.state;
  const part = <T extends { readonly loc: unknown }>({ loc: _loc, ...rest }: T) => rest;
  const { autoHealTicks: _autoHealTicks, ...leftClaw } = part(s.leftClaw);
  const v1: ReplayVersion1OlmState = {
    phase: s.phase,
    side: s.side,
    headDirection: s.headDirection,
    cycleStep: s.cycleStep,
    shiftedAuto: s.shiftedAuto,
    transitionTicks: s.transitionTicks,
    risingTicks: s.risingTicks,
    isComplete: s.isComplete,
    head: part(s.head),
    leftClaw,
    rightClaw: part(s.rightClaw),
  };
  // A recording's frame claims the current type; its contents are what the old build wrote.
  return { ...frame, encounter: { ...frame.encounter, state: edit(v1) as unknown as GreatOlmPublicState } };
}
