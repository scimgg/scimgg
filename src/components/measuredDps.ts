import { THRALL_ATTACK_SPEED } from '../core/thralls/thrallData';
import type { DamageHistoryEntry, SimulationState } from '../types/simulation';

const SECONDS_PER_TICK = 0.6;

/** For an entry recorded before `attackCycle`, with no usable attack speed in its frame either. */
const DEFAULT_ATTACK_SPEED = 4;

/** The damage dealt to one target, and the time the attacks that dealt it took up to the last of them. */
export interface MeasuredDamage {
  readonly actual: number;
  readonly expected: number;
  /** One for the player and one for their thrall, whose attacks run side by side. */
  readonly clocks: readonly AttackClock[];
}

/** The ticks one attacker spent on the target. */
interface AttackClock {
  /** What its attacks took that another attack has followed, or the player's turn to another target. */
  readonly settled: number;
  /** The last attack, while none has followed it: its time runs on. */
  readonly running?: { readonly landed: number; readonly interval: number };
}

interface LandedAttack {
  readonly launch: number;
  readonly interval: number;
  /** When it landed on the measured target; absent for an attack on others only. */
  landed?: number;
}

/**
 * The player's attacks on `targetId` and their thrall's, each with its expected damage; null when none has landed.
 * (A replay clip can open between an attack's hits: the rest of that attack has damage but no time of its own.)
 * Every other source of theirs is typeless and has none: a burn, poison, a recoil ring and Vengeance. Counting them in
 * Actual alone would read as luck. `frameAttackSpeed` is the attack speed the frame shows, which stands for the
 * interval of an entry recorded without one.
 */
export function measureDamage(
  history: readonly DamageHistoryEntry[],
  targetId: string,
  frameAttackSpeed: SimulationState['playerAttackSpeed'],
): MeasuredDamage | null {
  const hits = history.filter((entry) => entry.source === 'PlayerAttack' && entry.attackType !== 'typeless');
  const onTarget = hits.filter((entry) => entry.targetId === targetId);
  if (onTarget.length === 0) return null;
  // Only an attack's opening hit carries its expected damage. The oldest recordings have none: every hit then stands
  // for an attack, those of one tick for one.
  const openings = hits.some((entry) => entry.expectedHit !== undefined)
    ? hits.filter((entry) => entry.expectedHit !== undefined)
    : hits;
  const fallback = Number.isFinite(frameAttackSpeed) && frameAttackSpeed > 0 ? frameAttackSpeed : DEFAULT_ATTACK_SPEED;
  const own = attacksByLaunch(
    openings.filter(({ via }) => via === undefined),
    targetId,
    fallback,
  );
  const thralls = attacksByLaunch(
    openings.filter(({ via }) => via === 'thrall'),
    targetId,
    THRALL_ATTACK_SPEED,
  );
  // A thrall attacks what the player does, and may expire before it can show that it turned with them.
  const turnedAway = own.filter(({ landed }) => landed === undefined).map(({ launch }) => launch);
  const clocks = [attackClock(own), attackClock(thralls, turnedAway)].filter((clock) => clock !== null);
  if (clocks.length === 0) return null;
  return {
    actual: onTarget.reduce((sum, { effectiveDamage }) => sum + effectiveDamage, 0),
    expected: onTarget.reduce((sum, { expectedHit = 0 }) => sum + expectedHit, 0),
    clocks,
  };
}

/** One attack for each launch, in that order: a multi-target attack has an opening hit on every target. */
function attacksByLaunch(
  openings: readonly DamageHistoryEntry[],
  targetId: string,
  fallbackInterval: number,
): LandedAttack[] {
  const byLaunch = new Map<number, LandedAttack>();
  for (const entry of openings) {
    const launch = entry.attackCycle?.launchTick ?? entry.tick;
    const attack = byLaunch.get(launch) ?? { launch, interval: entry.attackCycle?.intervalTicks ?? fallbackInterval };
    if (entry.targetId === targetId) attack.landed = entry.tick;
    byLaunch.set(launch, attack);
  }
  // By launch: a slow projectile lands after the attack that followed it.
  return [...byLaunch.values()].sort((a, b) => a.launch - b.launch);
}

/**
 * The time one attacker's attacks that landed on the target took. An attack followed by another on the same target took
 * until that one launched, a pause between them included. One followed by an attack on another target, or by one of
 * `turnedAway`'s launches, took its own interval, or less if the attacker's next came sooner.
 */
function attackClock(attacks: readonly LandedAttack[], turnedAway: readonly number[] = []): AttackClock | null {
  let onTarget = false;
  let settled = 0;
  for (const [index, { launch, interval, landed }] of attacks.entries()) {
    if (landed === undefined) continue;
    onTarget = true;
    const next = attacks[index + 1];
    const until = next?.launch ?? Number.POSITIVE_INFINITY;
    const away =
      (next !== undefined && next.landed === undefined) || turnedAway.some((tick) => tick >= launch && tick < until);
    if (next === undefined && !away) return { settled, running: { landed, interval } };
    settled += away ? Math.min(interval, until - launch) : until - launch;
  }
  return onTarget ? { settled } : null;
}

/**
 * Damage a second on `currentTick`. The last attack pays for its own interval from the tick it lands, so N attacks at
 * speed s read as N * s ticks until the next is due; from then on the time without one counts, unless another target
 * took it.
 */
export function measuredDps(
  { actual, expected, clocks }: MeasuredDamage,
  currentTick: number,
): { readonly actual: number; readonly expected: number } {
  const ticks = clocks.map(
    ({ settled, running }) =>
      settled + (running === undefined ? 0 : Math.max(running.interval, currentTick - running.landed)),
  );
  // The two run at once, a thrall beginning and ending a few ticks apart from the player: the longer covers both.
  const seconds = Math.max(...ticks) * SECONDS_PER_TICK;
  return { actual: actual / seconds, expected: expected / seconds };
}
