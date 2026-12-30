import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VISUAL_TICKS_OPTIONS as DEFAULTS,
  layoutVisualTicks,
  parseVisualTicksOptions,
  visualTickIndex,
} from '../visualTicks';

describe('visualTickIndex', () => {
  it('runs 0..count-1 from the origin and wraps', () => {
    expect([1, 2, 3, 4, 5].map((tick) => visualTickIndex(tick, 1, 4))).toEqual([0, 1, 2, 3, 0]);
    expect([7, 8, 9, 10].map((tick) => visualTickIndex(tick, 7, 3))).toEqual([0, 1, 2, 0]);
  });

  it('stays in the cycle before the origin', () => {
    expect(visualTickIndex(0, 1, 4)).toBe(3);
  });
});

describe('layoutVisualTicks', () => {
  it('wraps rows and ends the box at the last shape', () => {
    const layout = layoutVisualTicks({ ...DEFAULTS, tickCount: 5, perRow: 3, size: 20 });
    expect(layout.cells).toEqual([
      { x: 0, y: 0 },
      { x: 25, y: 0 },
      { x: 50, y: 0 },
      { x: 0, y: 25 },
      { x: 25, y: 25 },
    ]);
    expect([layout.width, layout.height]).toEqual([70, 45]);
  });

  it('stops negative spacing at full overlap', () => {
    const layout = layoutVisualTicks({ ...DEFAULTS, tickCount: 4, size: 20, horizontalSpacing: -50 });
    expect(layout.cells.every(({ x }) => x === 0)).toBe(true);
    expect(layout.width).toBe(20);
  });

  it('gives every tick a cell that fits the widest number when it outgrows the shape', () => {
    const layout = layoutVisualTicks({ ...DEFAULTS, tickCount: 10, size: 8, numberSize: 32 });
    expect([layout.cellWidth, layout.cellHeight]).toEqual([32, 32]);
  });
});

describe('parseVisualTicksOptions', () => {
  it('returns the defaults for anything that is not an options object', () => {
    for (const value of [undefined, null, 'x', []]) expect(parseVisualTicksOptions(value)).toEqual(DEFAULTS);
  });

  it('clamps numbers, lowercases colors and keeps the rest of a partly bad value', () => {
    expect(
      parseVisualTicksOptions({ tickCount: 1e9, perRow: 0, size: Number.NaN, tickColor: '#ABCDEF', shape: 'square' }),
    ).toEqual({ ...DEFAULTS, tickCount: 30, perRow: 1, tickColor: '#abcdef', shape: 'square' });
  });
});
