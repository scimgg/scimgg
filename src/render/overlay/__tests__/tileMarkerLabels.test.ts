// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { TileMarkerLabelOverlay } from '../../core/commands';
import { syncTileMarkerLabels } from '../tileMarkerLabels';

const label = (changes: Partial<TileMarkerLabelOverlay> = {}): TileMarkerLabelOverlay => ({
  screenX: 10.123456789,
  screenY: 20,
  text: 'A',
  color: '#ffcc00',
  key: '1,2',
  ...changes,
});

const spans = (container: HTMLElement) => [...container.children] as HTMLSpanElement[];

describe('syncTileMarkerLabels', () => {
  it('draws one span per label, dropping the extra ones', () => {
    const container = document.createElement('div');
    syncTileMarkerLabels(container, [label(), label({ text: 'B', screenX: 30, color: '#00ff00' })]);
    expect(spans(container).map((span) => span.textContent)).toEqual(['A', 'B']);
    expect(spans(container)[1].style.transform).toBe('translate3d(30px, 20px, 0px) translate(-50%, -50%)');

    // The span is reused by index, so it takes over everything of its new label.
    syncTileMarkerLabels(container, [label({ text: 'B', screenX: 30, color: '#00ff00' })]);
    expect(spans(container)).toHaveLength(1);
    expect(spans(container)[0].textContent).toBe('B');
    expect(spans(container)[0].style.transform).toContain('30px');
    expect(spans(container)[0].style.color).toBe('#00ff00');

    syncTileMarkerLabels(container, []);
    expect(spans(container)).toHaveLength(0);
    syncTileMarkerLabels(container, [label()]);
    expect(spans(container)[0].style.color).toBe('#ffcc00');
  });

  it('writes nothing for an unchanged label, and only the property that changed otherwise', () => {
    const container = document.createElement('div');
    syncTileMarkerLabels(container, [label()]);
    const [span] = spans(container);
    // Stand-ins that only a write would replace.
    const mark = () => {
      span.style.color = 'red';
      span.style.transform = 'none';
      span.textContent = 'untouched';
    };
    const shown = () => [span.style.color, span.style.transform, span.textContent];

    mark();
    syncTileMarkerLabels(container, [label()]);
    expect(shown()).toEqual(['red', 'none', 'untouched']);

    syncTileMarkerLabels(container, [label({ color: '#123456' })]);
    expect(shown()).toEqual(['#123456', 'none', 'untouched']);

    mark();
    syncTileMarkerLabels(container, [label({ color: '#123456', screenY: 21 })]);
    expect(shown()).toEqual(['red', 'translate3d(10.123456789px, 21px, 0px) translate(-50%, -50%)', 'untouched']);

    mark();
    syncTileMarkerLabels(container, [label({ color: '#123456', screenY: 21, text: 'C' })]);
    expect(shown()).toEqual(['red', 'none', 'C']);
  });
});
