/**
 * Zorya's Tome Stacks plugin, after the Plugin Hub's (bop, BSD-2-Clause, bopsec/bop-plugins at bdf02ff8):
 * the empowered attacks Zorya's tome has stored, in an infobox and on the tome in the inventory.
 * Presentation only: it reads what the simulation already keeps.
 */
export type ZoryasTomeTimerUnit = 'ticks' | 'seconds';

export interface ZoryasTomeStacksOptions {
  readonly showInfobox: boolean;
  /** The countdown on the tome in the inventory; the count there always shows. */
  readonly showTimer: boolean;
  readonly timerUnit: ZoryasTomeTimerUnit;
}

/** The Hub plugin's defaults. */
export const DEFAULT_ZORYAS_TOME_STACKS_OPTIONS: ZoryasTomeStacksOptions = {
  showInfobox: true,
  showTimer: true,
  timerUnit: 'ticks',
};

export const ZORYAS_TOME_TIMER_UNITS: ReadonlyArray<{ readonly value: ZoryasTomeTimerUnit; readonly label: string }> = [
  { value: 'ticks', label: 'Ticks' },
  { value: 'seconds', label: 'Seconds' },
];

/** What the snapshot carries while any attack is stored. */
export interface ZoryasFlowSnapshot {
  readonly attacks: number;
  readonly ticksRemaining: number;
}

/** What the tome's inventory icon carries. */
export interface ZoryasTomeItemText {
  readonly count: string;
  readonly timer: string | null;
}

/** Null while nothing is stored or the plugin is off. */
export function zoryasTomeItemText(
  flow: ZoryasFlowSnapshot | undefined,
  options: ZoryasTomeStacksOptions | null | undefined,
): ZoryasTomeItemText | null {
  if (!flow || !options) return null;
  const { attacks, ticksRemaining } = flow;
  // Seconds round up, so the last second reads 1.
  const time = options.timerUnit === 'ticks' ? ticksRemaining : Math.ceil((ticksRemaining * 3) / 5);
  return { count: attacks.toString(), timer: options.showTimer ? time.toString() : null };
}

/** A stored value, key by key: anything invalid falls back to its default. */
export function parseZoryasTomeStacksOptions(value: unknown): ZoryasTomeStacksOptions {
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const defaults = DEFAULT_ZORYAS_TOME_STACKS_OPTIONS;
  return {
    showInfobox: typeof source.showInfobox === 'boolean' ? source.showInfobox : defaults.showInfobox,
    showTimer: typeof source.showTimer === 'boolean' ? source.showTimer : defaults.showTimer,
    timerUnit:
      ZORYAS_TOME_TIMER_UNITS.find(({ value: unit }) => unit === source.timerUnit)?.value ?? defaults.timerUnit,
  };
}
