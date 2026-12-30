import { describe, expect, it } from 'vitest';
import { importRuneLiteLines } from '../linePackIO';

/** The Great Olm's map square, 50_89, starts at world tile (3200, 5696). */
const OLM = { x: 50 * 64, y: 89 * 64 };

const line = (dx: number, dy: number, edge: unknown, colour: unknown = '#FF000000') => ({
  colour,
  edge,
  width: 0.7,
  location: { x: OLM.x + dx, y: OLM.y + dy, plane: 0 },
});
const group = (lines: unknown[], visible = true) => ({ id: 1, name: 'Olm', visible, collapsed: true, lines });
const read = (groups: unknown) => importRuneLiteLines(JSON.stringify(groups), 'great_olm');

describe('importRuneLiteLines', () => {
  it('places each edge of a world tile and splits the alpha from the color', () => {
    expect(
      read([
        group([
          line(30, 40, 'NORTH', '#80FF0000'),
          line(30, 40, 'EAST'),
          line(30, 40, 'SOUTH'),
          line(30, 40, 'WEST', '#00ff00'),
        ]),
      ]),
    ).toEqual({
      lines: [
        { x: 30, y: 41, orientation: 'horizontal', color: '#FF0000', opacity: 0.5 },
        { x: 31, y: 40, orientation: 'vertical', color: '#000000', opacity: 1 },
        { x: 30, y: 40, orientation: 'horizontal', color: '#000000', opacity: 1 },
        { x: 30, y: 40, orientation: 'vertical', color: '#00FF00', opacity: 1 },
      ],
      hiddenCount: 0,
    });
  });

  it('keeps one line where two tiles mark the edge they share', () => {
    const imported = read([group([line(30, 40, 'NORTH', '#FF111111')]), group([line(30, 41, 'SOUTH', '#FF222222')])]);
    expect(imported?.lines).toEqual([{ x: 30, y: 41, orientation: 'horizontal', color: '#222222', opacity: 1 }]);
  });

  it('keeps only lines in the arena', () => {
    const elsewhere = { ...line(0, 0, 'NORTH'), location: { x: 2076, y: 6377, plane: 0 } };
    expect(read([group([elsewhere, line(-1, 0, 'EAST'), line(1, 2, 'WEST')])])?.lines).toEqual([
      { x: 1, y: 2, orientation: 'vertical', color: '#000000', opacity: 1 },
    ]);
  });

  it('leaves out groups switched off in RuneLite and counts their lines', () => {
    const imported = read([group([line(1, 1, 'WEST')]), group([line(2, 2, 'WEST'), line(3, 3, 'WEST')], false)]);
    expect(imported?.lines.map(({ x }) => x)).toEqual([1]);
    expect(imported?.hiddenCount).toBe(2);
  });

  it('skips malformed groups and lines without losing the rest', () => {
    const imported = read([
      null,
      { name: 'no lines' },
      group([
        null,
        line(1, 1, 'UP'),
        line(1.5, 1, 'WEST'),
        { edge: 'WEST' },
        { ...line(1, 1, 'WEST'), location: { x: '3200', y: null } },
        line(4, 4, 'WEST', 7),
      ]),
    ]);
    expect(imported?.lines).toHaveLength(1);
    expect(imported?.lines[0]).toMatchObject({ x: 4, y: 4, orientation: 'vertical' });
  });

  it('returns null for text that is not a list, or an unknown encounter', () => {
    expect(importRuneLiteLines('not json', 'great_olm')).toBeNull();
    expect(importRuneLiteLines('{"lines":[]}', 'great_olm')).toBeNull();
    expect(importRuneLiteLines('[]', 'not_an_encounter')).toBeNull();
  });
});
