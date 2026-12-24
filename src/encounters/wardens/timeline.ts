/**
 * The enrage as a function of its clock: ticks since H, the tick the Warden heals. Every start plays
 * this one schedule and differs only in where on it the run opens.
 */
import {
  BABA_PHANTOM_INTERVAL,
  BABA_PHANTOM_INTERVAL_INSANITY,
  ENRAGE_START_HEAL_TICK,
  LIGHTNING_CYCLE_TICKS,
  LIGHTNING_FIRST,
  LIGHTNING_ON_TICKS,
  PHANTOM_INTERVAL_BEFORE_ENRAGE,
  ROW_FALL_FIRST,
  ROW_FALL_INTERVAL,
  ROW_FALL_INTERVAL_INSANITY,
  ROW_FALL_TICKS,
  WARDENS_ROW_COUNT,
  ZEBAK_PHANTOM_INTERVAL,
  ZEBAK_PHANTOM_INTERVAL_INSANITY,
} from './constants';

function rowFallInterval(insanity: boolean): number {
  return insanity ? ROW_FALL_INTERVAL_INSANITY : ROW_FALL_INTERVAL;
}

/** The clock on which the `index`th row to fall (from 0, the back row) starts falling. */
export function rowFallStart(index: number, insanity: boolean): number {
  return ROW_FALL_FIRST + index * rowFallInterval(insanity);
}

/** The lightning wave and its tick (from 0) on `clock`, or null between waves. */
export function lightningBeat(clock: number): { readonly wave: number; readonly beat: number } | null {
  const elapsed = clock - LIGHTNING_FIRST;
  if (elapsed < 0) return null;
  const beat = elapsed % LIGHTNING_CYCLE_TICKS;
  return beat < LIGHTNING_ON_TICKS ? { wave: Math.floor(elapsed / LIGHTNING_CYCLE_TICKS), beat } : null;
}

/**
 * Which row's fall the lightning wave that starts on `waveStart` belongs to, from 0. The wave before a
 * row starts falling already counts to it.
 */
export function rowCycle(waveStart: number, insanity: boolean): number {
  return Math.floor((waveStart - LIGHTNING_FIRST) / rowFallInterval(insanity));
}

/** The row cycle of the first lightning wave after a run opens: where a floor that never falls stays. */
export function openingRowCycle(rowsStanding: number, insanity: boolean): number {
  const opening = openingClock(rowsStanding, insanity);
  return rowCycle(nextOnCadence(LIGHTNING_FIRST, LIGHTNING_CYCLE_TICKS, opening), insanity);
}

export function zebakPhantomInterval(insanity: boolean): number {
  return insanity ? ZEBAK_PHANTOM_INTERVAL_INSANITY : ZEBAK_PHANTOM_INTERVAL;
}

export function babaPhantomInterval(insanity: boolean): number {
  return insanity ? BABA_PHANTOM_INTERVAL_INSANITY : BABA_PHANTOM_INTERVAL;
}

/**
 * The clock of each phantom's first attack after H, from `phase`, two draws in [0, 1): its last one fell
 * evenly on the ticks up to H. Without Insanity the phantoms share the first draw, the simulator's choice:
 * 25 of the 27 recorded kills have them attack together (docs/encounters/wardens-facts-spec.md).
 */
export function firstPhantomAttacks(insanity: boolean, phase: readonly [number, number]) {
  const { zebak, baba } = PHANTOM_INTERVAL_BEFORE_ENRAGE[insanity ? 'insanity' : 'normal'];
  const first = (before: number, draw: number, after: number): number => {
    const ago = Math.floor(draw * before);
    return ago === 0 ? after : before - ago;
  };
  return {
    zebak: first(zebak, phase[0], zebakPhantomInterval(insanity)),
    baba: first(baba, insanity ? phase[1] : phase[0], babaPhantomInterval(insanity)),
  };
}

/** The first clock at or after `from` on a cadence that began at `first`. */
export function nextOnCadence(first: number, interval: number, from: number): number {
  return first + Math.max(0, Math.ceil((from - first) / interval)) * interval;
}

/**
 * The clock on a run's first tick. The enrage opens just before H. A start with fewer rows opens once
 * the last of the missing rows has gone, on the first tick after a lightning wave's shadows: the
 * player gets the quiet half of that cycle, and the cadence from there on is the fight's own.
 */
export function openingClock(rowsStanding: number, insanity: boolean): number {
  if (rowsStanding >= WARDENS_ROW_COUNT) return 1 - ENRAGE_START_HEAL_TICK;
  const lastFallen = WARDENS_ROW_COUNT - 1 - rowsStanding;
  const settled = rowFallStart(lastFallen, insanity) + ROW_FALL_TICKS;
  return nextOnCadence(LIGHTNING_FIRST + LIGHTNING_ON_TICKS, LIGHTNING_CYCLE_TICKS, settled);
}
