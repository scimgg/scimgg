import { clearNpcPoison, type NpcActor } from '../actors/NpcActor';
import type { ActorId } from '../actors/types';
import { VENOM_THRESHOLD, venomDamage } from '../poison';
import { ordinaryPoisonDamage } from '../timers';

/** /w/Poison: a poison pulse lands every 30 ticks (18 seconds). */
export const POISON_PERIOD_TICKS = 30;

/**
 * The wiki's `poison_resistance` monster field is a percentage, and only a full 100 makes a
 * target unpoisonable; nothing in OSRS partially resists ordinary poison, so the in-between
 * values this field can carry are treated as poisonable rather than invented into a scale.
 */
export function isImmuneToPoison(target: Readonly<Pick<NpcActor, 'formulaStats'>>): boolean {
  return (target.formulaStats?.poisonResistance ?? 0) >= 100;
}

export function canPoisonNpc(target: NpcActor): boolean {
  return target.alive && !isImmuneToPoison(target);
}

/** Whether venom lands on this target as poison, from its own data row (`NpcFormulaStats.venomResistance`). */
export function turnsVenomIntoPoison(target: Readonly<Pick<NpcActor, 'formulaStats'>>): boolean {
  return target.formulaStats?.venomResistance === 'Poison';
}

/**
 * The severity venom turns into there: 6 damage once, then 5. Observed in game (community encounter
 * recordings): none of the Leviathan's or the Doom's pulses is above 6, and 30 of the 37 that follow a 6 are
 * 5s, a fresh application making it 6 again. On another NPC that turns venom into poison, all 48 pulses
 * under a blowpipe with a serpentine helm, which lays it on every hit, are 6s.
 */
const CONVERTED_VENOM_SEVERITY = 26;

/** The severity an application lays on this NPC; 0 when it is immune. */
function severityOn(target: NpcActor, severity: number): number {
  const venom = severity >= VENOM_THRESHOLD;
  if (venom && !turnsVenomIntoPoison(target)) {
    return target.alive && Number(target.formulaStats?.venomResistance ?? 0) < 100 ? severity : 0;
  }
  if (!canPoisonNpc(target)) return 0;
  return venom ? CONVERTED_VENOM_SEVERITY : severity;
}

export interface ApplyNpcPoisonInput {
  readonly target: NpcActor;
  readonly sourceId: ActorId;
  readonly severity: number;
  readonly tick: number;
}

/**
 * /w/Poison: poison does not stack. A fresh application keeps the GREATER severity and restarts
 * the cadence only when the target was not already poisoned, so re-poisoning mid-cycle cannot
 * drag the next pulse forward. Same rule as the player's `applyPlayerPoison` in `core/poison.ts`, and like
 * it venom, at `VENOM_THRESHOLD`, takes over a poison and is not restarted by more venom.
 *
 * The damage counts as dealt by whoever laid the severity in force. Policy, as no source says: an equal one
 * changes nothing, so the first to lay it keeps it.
 */
export function applyNpcPoison(input: ApplyNpcPoisonInput): boolean {
  const { target, tick } = input;
  const severity = severityOn(target, input.severity);
  if (severity <= 0) return false;

  const existing = target.poison;
  if (existing === undefined || severity > existing.severity) {
    target.poison = {
      sourceId: input.sourceId,
      severity,
      nextPulseTick: existing?.nextPulseTick ?? tick + POISON_PERIOD_TICKS,
    };
  }
  return true;
}

export interface NpcPoisonPulse {
  readonly sourceId: ActorId;
  readonly damage: number;
  readonly kind: 'poison' | 'venom';
}

/**
 * Resolves at most one pulse, then re-arms the clock. Severity is spent by the pulse it pays for,
 * so a poison on its last point still deals that point's damage before it clears. Venom never wears
 * off: "Damage starts at one hit of 6 per 18 seconds and increases by 2 each time it hits, capping at 20
 * damage" (/w/Venom, rev 15445664).
 */
export function advanceNpcPoison(target: NpcActor, currentTick: number): NpcPoisonPulse | null {
  const poison = target.poison;
  if (poison === undefined) return null;
  if (!target.alive) {
    clearNpcPoison(target);
    return null;
  }
  if (poison.nextPulseTick > currentTick) return null;

  const venom = poison.severity >= VENOM_THRESHOLD;
  const pulse: NpcPoisonPulse = {
    sourceId: poison.sourceId,
    damage: venom ? venomDamage(poison.severity) : ordinaryPoisonDamage(poison.severity),
    kind: venom ? 'venom' : 'poison',
  };
  const severity = poison.severity + (venom ? 1 : -1);
  if (severity <= 0) {
    clearNpcPoison(target);
  } else {
    target.poison = { ...poison, severity, nextPulseTick: currentTick + POISON_PERIOD_TICKS };
  }
  return pulse;
}
