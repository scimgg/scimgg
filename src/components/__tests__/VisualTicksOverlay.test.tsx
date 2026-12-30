// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VISUAL_TICKS_OPTIONS, type VisualTicksOptions } from '../../types/visualTicks';
import { TooltipProvider } from '../Tooltip';
import { VisualTicksOverlay } from '../VisualTicksOverlay';

const OPTIONS: VisualTicksOptions = { ...DEFAULT_VISUAL_TICKS_OPTIONS, tickCount: 4 };

function overlay(currentTick: number, options = OPTIONS, enabled = true, origin = 1) {
  return <VisualTicksOverlay enabled={enabled} options={options} currentTick={currentTick} origin={origin} />;
}

const renderAt = (...args: Parameters<typeof overlay>) => render(overlay(...args), { wrapper: TooltipProvider });
const currentNumber = (container: HTMLElement) => container.querySelector('.is-current')?.textContent;

describe('VisualTicksOverlay', () => {
  it('renders nothing when disabled', () => {
    expect(renderAt(1, OPTIONS, false).container.firstChild).toBeNull();
  });

  it('draws one shape per tick and lights the current one', () => {
    const { container, rerender } = renderAt(1);
    expect(container.querySelectorAll('.visual-ticks__shape--circle')).toHaveLength(4);
    expect(currentNumber(container)).toBe('1');
    rerender(overlay(4));
    expect(currentNumber(container)).toBe('4');
    rerender(overlay(5));
    expect(currentNumber(container)).toBe('1');
    expect(container.querySelectorAll('.is-current')).toHaveLength(1);
  });

  it('leaves out the shapes or the numbers when they are off', () => {
    const { container } = renderAt(1, { ...OPTIONS, shape: 'none' });
    expect(container.querySelector('.visual-ticks__shape')).toBeNull();
    const plain = renderAt(1, { ...OPTIONS, showNumbers: false });
    expect(plain.container.querySelector('.visual-ticks__number')).toBeNull();
  });

  it('counts from the origin', () => {
    const { container, rerender } = renderAt(7, OPTIONS, true, 7);
    expect(currentNumber(container)).toBe('1');
    rerender(overlay(8, OPTIONS, true, 7));
    expect(currentNumber(container)).toBe('2');
  });

  it('paints the current tick over its neighbors, which negative spacing overlaps', () => {
    const css = readFileSync(join(__dirname, '../VisualTicksOverlay.css'), 'utf8');
    expect(css).toMatch(/\.visual-ticks__tick\.is-current\s*\{[^}]*z-index:\s*1;/);
  });
});
