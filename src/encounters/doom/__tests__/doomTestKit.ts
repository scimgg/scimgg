/**
 * Shared helpers for the Doom of Mokhaiotl suites. Every run here goes through the trace driver
 * (`../trace`), so inputs reach the engine as clicks do; the one exception is named for what it is:
 * the boss-HP practice tool (`setDoomHp`, a recorded action, the Practice pane's slider), used to
 * reach a phase quickly.
 */
import { afterEach } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { DOOM_LARVAE_KEY, DOOM_STARTING_ACID_KEY } from '../controls';
import { attack, type DoomRun, type DoomRunOptions, type DoomTraceRow, startDoomRun } from '../trace';

/** The encounter installs its arena globally (rocks change it); each suite puts the original back. */
export function restoreArenaAfterEach(): void {
  const originalArena = getArenaConfig();
  const originalFallback = getArenaAllowUnboundedFallback();
  afterEach(() => setArenaConfig(originalArena, originalFallback));
}

/** A clean floor: for scenarios that are not about the acid earlier delves left (policy 23). */
export const CLEAN = { [DOOM_STARTING_ACID_KEY]: 'none' } as const;
/** A player who cannot die, on a clean floor: for scenarios that are not about dying. */
export const SAFE = { ...CLEAN, infiniteHealth: true } as const;
/** No larvae either. */
export const QUIET = { ...SAFE, [DOOM_LARVAE_KEY]: false } as const;

export interface FoundRun {
  readonly run: DoomRun;
  readonly rows: DoomTraceRow[];
  readonly seed: number;
}

/**
 * The first seed from 1 whose run, stepped with no input for up to `ticks`, reaches a row `found`
 * accepts. Scenarios are found this way rather than pinned to a seed, so a change to the order of
 * the Doom's rolls moves the seed and not the test.
 */
export function findRun(
  options: Omit<DoomRunOptions, 'seed'>,
  found: (row: DoomTraceRow, rows: readonly DoomTraceRow[]) => boolean,
  ticks = 60,
  maxSeed = 400,
): FoundRun {
  for (let seed = 1; seed <= maxSeed; seed++) {
    const run = startDoomRun({ ...options, seed });
    const rows: DoomTraceRow[] = [];
    for (let count = 0; count < ticks; count++) {
      const row = run.step();
      rows.push(row);
      if (found(row, rows)) return { run, rows, seed };
    }
  }
  throw new Error(`No seed up to ${maxSeed} reaches the scenario within ${ticks} ticks`);
}

/** Steps until the Doom has appeared (T0), returning that row. */
export function toT0(run: DoomRun): DoomTraceRow {
  const rows = run.stepUntil((row) => row.tick === 0, 12);
  return rows[rows.length - 1] as DoomTraceRow;
}

/** The engine's boss-HP practice tool: the recorded action the Practice pane's slider sends. */
export function setDoomHp(run: DoomRun, hp: number): void {
  run.engine.applyAction({ type: 'setBossHp', hp });
}

/** The tool at zero: a scripted kill, as a lethal hit would resolve it. */
export function killDoom(run: DoomRun): DoomTraceRow {
  setDoomHp(run, 0);
  return run.step();
}

/** Brings the demonic shield up: under three quarters health after two attacks, then his next turn and two ticks. */
export function toShield(run: DoomRun): DoomTraceRow {
  if (run.state().stage === 'arrival') toT0(run);
  run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'standard' || entry.name === 'rock'), 40);
  run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'standard' || entry.name === 'rock'), 40);
  setDoomHp(run, Math.floor(run.boss()!.vitals.maxHp * 0.7));
  const rows = run.stepUntil((row) => row.phase === 'shield', 60);
  return rows[rows.length - 1] as DoomTraceRow;
}

/**
 * Breaks the shield with the bow, its health cut to its last points first, and steps on to the tick his
 * burrowed form appears (five ticks after the break), returning that tick's row.
 */
export function toBurrow(run: DoomRun): DoomTraceRow {
  if (run.state().phase !== 'shield') toShield(run);
  setDoomHp(run, 2);
  run.stepUntil(
    (row) => row.phase === 'burrow',
    40,
    (last) => (last === null || last.playerShot === null ? [attack()] : []),
  );
  const rows = run.stepUntil((row) => row.bossForm === 14709, 10);
  return rows[rows.length - 1] as DoomTraceRow;
}

/** Through the burrow's three runs and slams until he surfaces, returning the burrow's rows. */
export function toSurface(run: DoomRun): DoomTraceRow[] {
  if (run.state().phase !== 'burrow') toBurrow(run);
  return run.stepUntil((row) => row.phase === 'normal', 120);
}
