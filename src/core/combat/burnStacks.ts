import { clearBurnStacks, type NpcActor, type NpcBurnOrigin, type NpcBurnStack } from '../actors/NpcActor';
import type { ActorId, NpcBurnImmunity } from '../actors/types';

/**
 * /w/Burn: all stacks share one four-tick target cadence; adding a stack must not restart it.
 */
export const BURN_PERIOD_TICKS = 4;

/**
 * /w/Burn: the five-stack cap spans all sources; excess burns are discarded, not replaced.
 */
export const MAX_ACTIVE_BURN_STACKS = 5;

export type BurnSeverity = 'weak' | 'normal' | 'strong' | 'incendiary';

// /w/Burn: immunity rejects burns at or below its severity.
const SEVERITY_RANK: Record<BurnSeverity, number> = { weak: 0, normal: 1, strong: 2, incendiary: 3 };
const IMMUNITY_RANK: Record<NpcBurnImmunity, number> = { Weak: 0, Normal: 1, Strong: 2 };

export function isImmuneToBurn(target: NpcActor, severity: BurnSeverity): boolean {
  // /w/Burn: incendiary burns bypass immunity.
  if (severity === 'incendiary') return false;
  const immunity = target.formulaStats?.burnImmunity;
  if (immunity === undefined || immunity === null) return false;
  return SEVERITY_RANK[severity] <= IMMUNITY_RANK[immunity];
}

export interface LayBurnStackInput {
  readonly target: NpcActor;
  readonly sourceId: ActorId;
  readonly origin: NpcBurnOrigin;
  readonly severity: BurnSeverity;
  readonly pulses: number;
  readonly tick: number;
  /**
   * Applies only to a fresh cadence; joining stacks use the target's existing clock.
   */
  readonly firstPulseDelayTicks?: number;
  /**
   * How long the burn lasts: its last possible pulse is this many ticks after it is laid, so one laid between two
   * pulses of a running cadence can fit fewer than `pulses`. Absent, it always gets `pulses`.
   */
  readonly lifetimeTicks?: number;
}

/**
 * Check eligibility before rolling burn chance; an ineligible roll shifts later replay RNG.
 */
export function canLayBurnStack(target: NpcActor, severity: BurnSeverity): boolean {
  if (!target.alive) return false;
  if (isImmuneToBurn(target, severity)) return false;
  return (target.burnStacks?.length ?? 0) < MAX_ACTIVE_BURN_STACKS;
}

export function layBurnStack(input: LayBurnStackInput): boolean {
  const { target, severity, tick } = input;
  if (!canLayBurnStack(target, severity)) return false;

  const stacks = target.burnStacks ?? [];
  const { origin, sourceId, pulses, lifetimeTicks } = input;
  const nextPulseTick =
    stacks.length === 0 || target.burnNextPulseTick === undefined
      ? tick + (input.firstPulseDelayTicks ?? BURN_PERIOD_TICKS)
      : target.burnNextPulseTick;
  target.burnNextPulseTick = nextPulseTick;
  if (lifetimeTicks === undefined) {
    target.burnStacks = [...stacks, { origin, sourceId, pulsesRemaining: pulses }];
    return true;
  }
  const ownNextPulseTick =
    nextPulseTick === tick && cadenceStartedOn(stacks, tick) ? tick + BURN_PERIOD_TICKS : nextPulseTick;
  const pulsesInLifetime = Math.floor((tick + lifetimeTicks - ownNextPulseTick) / BURN_PERIOD_TICKS) + 1;
  target.burnStacks = [
    ...stacks,
    { origin, sourceId, pulsesRemaining: Math.min(pulses, pulsesInLifetime), laidTick: tick },
  ];
  return true;
}

/**
 * Whether every burning stack was laid on `tick`. The pulse on that tick is the first stack's alone: with two or three
 * Burning claws burns laid as it lands, it still reads 1 (docs/research/melee-special-hit-delays.md).
 */
function cadenceStartedOn(stacks: readonly NpcBurnStack[], tick: number): boolean {
  return stacks.length > 0 && stacks.every((stack) => stack.laidTick === tick);
}

export interface BurnPulse {
  readonly sourceId: ActorId;
  /** "the entity will take damage equal to the number of burn stacks they currently have" (/w/Burn). */
  readonly stackCount: number;
}

export function advanceBurnStacks(target: NpcActor, currentTick: number): BurnPulse | null {
  const stacks = target.burnStacks;
  if (stacks === undefined || stacks.length === 0) return null;
  if (!target.alive) {
    clearBurnStacks(target);
    return null;
  }
  if (target.burnNextPulseTick === undefined || target.burnNextPulseTick > currentTick) return null;

  // Counted before the decrement: a stack on its final pulse still deals damage on the pulse that ends it.
  const pulsing = cadenceStartedOn(stacks, currentTick) ? 1 : stacks.length;
  const pulse: BurnPulse = { sourceId: stacks[0].sourceId, stackCount: pulsing };

  const surviving = stacks.flatMap((stack, index) => {
    if (index >= pulsing) return [stack];
    return stack.pulsesRemaining <= 1 ? [] : [{ ...stack, pulsesRemaining: stack.pulsesRemaining - 1 }];
  });
  target.burnStacks = surviving;
  target.burnNextPulseTick = surviving.length === 0 ? undefined : currentTick + BURN_PERIOD_TICKS;
  return pulse;
}
