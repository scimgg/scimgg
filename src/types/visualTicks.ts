/**
 * Visual Ticks, after the plugin-hub plugin of that name (mcscoobe/visual-ticks, BSD-2, at 824a84f1):
 * a row of shapes, one per tick of a cycle, with the current tick's in another color. One set of
 * ticks, where the plugin has up to three.
 */

export type VisualTickShape = 'circle' | 'square' | 'roundedSquare' | 'none';

export const VISUAL_TICK_SHAPES: ReadonlyArray<{ readonly value: VisualTickShape; readonly label: string }> = [
  { value: 'circle', label: 'Circle' },
  { value: 'square', label: 'Square' },
  { value: 'roundedSquare', label: 'Rounded square' },
  { value: 'none', label: 'None' },
];

export interface VisualTicksOptions {
  /** Ticks in the cycle, one shape each. */
  readonly tickCount: number;
  readonly perRow: number;
  readonly shape: VisualTickShape;
  /** Pixels at 1x overlay scale, as every length here. */
  readonly size: number;
  /** Negative spacing overlaps the shapes. */
  readonly horizontalSpacing: number;
  readonly verticalSpacing: number;
  /** `#rrggbb`, as every color here. */
  readonly tickColor: string;
  readonly currentTickColor: string;
  readonly showNumbers: boolean;
  readonly numberSize: number;
  readonly numberColor: string;
  readonly currentNumberColor: string;
}

/** The plugin's defaults, but for the number size: 16 (it has 15) keeps the RuneScape font on whole pixels. */
export const DEFAULT_VISUAL_TICKS_OPTIONS: VisualTicksOptions = {
  tickCount: 2,
  perRow: 8,
  shape: 'circle',
  size: 32,
  horizontalSpacing: 5,
  verticalSpacing: 5,
  tickColor: '#2980b9',
  currentTickColor: '#ecf0f1',
  showNumbers: true,
  numberSize: 16,
  numberColor: '#ecf0f1',
  currentNumberColor: '#2980b9',
};

export type VisualTicksNumberKey = {
  [K in keyof VisualTicksOptions]: VisualTicksOptions[K] extends number ? K : never;
}[keyof VisualTicksOptions];

/** What the panel's inputs offer and stored values are held to. The tick count's is the plugin's. */
export const VISUAL_TICKS_LIMITS: Readonly<Record<VisualTicksNumberKey, readonly [min: number, max: number]>> = {
  tickCount: [2, 30],
  perRow: [1, 30],
  size: [4, 100],
  horizontalSpacing: [-50, 100],
  verticalSpacing: [-50, 100],
  numberSize: [8, 72],
};

/** A stored value, key by key: a number out of range is clamped, anything else falls back to its default. */
export function parseVisualTicksOptions(value: unknown): VisualTicksOptions {
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const defaults = DEFAULT_VISUAL_TICKS_OPTIONS;
  const number = (key: VisualTicksNumberKey): number => {
    const stored = source[key];
    if (typeof stored !== 'number' || !Number.isFinite(stored)) return defaults[key];
    const [min, max] = VISUAL_TICKS_LIMITS[key];
    return Math.min(max, Math.max(min, Math.round(stored)));
  };
  const color = (key: 'tickColor' | 'currentTickColor' | 'numberColor' | 'currentNumberColor'): string => {
    const stored = source[key];
    return typeof stored === 'string' && /^#[0-9a-f]{6}$/i.test(stored) ? stored.toLowerCase() : defaults[key];
  };
  return {
    tickCount: number('tickCount'),
    perRow: number('perRow'),
    shape: VISUAL_TICK_SHAPES.find((option) => option.value === source.shape)?.value ?? defaults.shape,
    size: number('size'),
    horizontalSpacing: number('horizontalSpacing'),
    verticalSpacing: number('verticalSpacing'),
    tickColor: color('tickColor'),
    currentTickColor: color('currentTickColor'),
    showNumbers: typeof source.showNumbers === 'boolean' ? source.showNumbers : defaults.showNumbers,
    numberSize: number('numberSize'),
    numberColor: color('numberColor'),
    currentNumberColor: color('currentNumberColor'),
  };
}

export interface VisualTicksLayout {
  readonly width: number;
  readonly height: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** Each tick's cell, top left, in cycle order. */
  readonly cells: ReadonlyArray<{ readonly x: number; readonly y: number }>;
}

/** Room for one digit of the RuneScape font, as a share of its size. */
const DIGIT_WIDTH = 0.5;

/**
 * One cell size for every tick, so rows and columns stay on one pitch whatever the numbers' widths.
 * Spacing stops at full overlap: beyond it the ticks would run backwards out of the box.
 */
export function layoutVisualTicks(options: VisualTicksOptions): VisualTicksLayout {
  const shapeSize = options.shape === 'none' ? 0 : options.size;
  const digits = String(options.tickCount).length;
  const cellWidth = Math.max(
    1,
    shapeSize,
    options.showNumbers ? Math.ceil(options.numberSize * DIGIT_WIDTH * digits) : 0,
  );
  const cellHeight = Math.max(1, shapeSize, options.showNumbers ? options.numberSize : 0);
  const pitchX = Math.max(0, cellWidth + options.horizontalSpacing);
  const pitchY = Math.max(0, cellHeight + options.verticalSpacing);
  const columns = Math.min(options.perRow, options.tickCount);
  const rows = Math.ceil(options.tickCount / options.perRow);
  return {
    width: (columns - 1) * pitchX + cellWidth,
    height: (rows - 1) * pitchY + cellHeight,
    cellWidth,
    cellHeight,
    cells: Array.from({ length: options.tickCount }, (_, index) => ({
      x: (index % options.perRow) * pitchX,
      y: Math.floor(index / options.perRow) * pitchY,
    })),
  };
}

/** The current tick's index in the cycle, with the tick `origin` as index 0. */
export function visualTickIndex(currentTick: number, origin: number, tickCount: number): number {
  return (((currentTick - origin) % tickCount) + tickCount) % tickCount;
}
