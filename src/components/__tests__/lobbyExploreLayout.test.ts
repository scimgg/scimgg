import { describe, expect, it } from 'vitest';
import { YAMA_CONTRACTS } from '../../encounters/yamaP3/contracts';
import { lobbyExploreAnchors } from '../../render/scene/lobby/lobbyExploreCamera';
import type { BossCard } from '../EncounterPicker';
import { galleryChooser, galleryFrame, galleryLayout, gallerySections } from '../lobbyExploreLayout';
import { lobbyStarts } from '../lobbyStarts';

const groups: [string, string[]][] = [
  ['Awakened', ['leviathan', 'duke', 'vardorvis', 'whisperer']],
  ['Raids', ['great_olm', 'wardens']],
  ['Raids', ['sotetseg', 'xarpus', 'verzik']],
  ['Waves', ['inferno', 'sol_heredit']],
  ['Bosses', ['yama_p3', 'doom', 'bandos', 'zulrah']],
];
const cards = groups.flatMap(([section, kinds]) => kinds.map((kind) => ({ kind, section }) as BossCard));
const sections = gallerySections(
  [...cards].reverse(),
  cards.map((card) => card.kind),
);

describe('Explore placement against the settled camera', () => {
  it('has an empty range when there are no cards', () => {
    expect(galleryFrame([], 0, 960, 320)).toEqual({
      section: undefined,
      first: 0,
      last: -1,
      cards: [],
      closeUpOnPick: false,
    });
  });

  it.each(groups.slice(0, 3))('fits the display names and starts for %s (%s) at 1440 x 900', (section, kinds) => {
    const anchors = lobbyExploreAnchors({ section, kinds }, 1440, 900);
    const { stations } = galleryLayout(1440, 900, false, anchors, -1);
    for (const station of stations) {
      expect(station.large).toBe(true);
      expect(station.showSummary).toBe(true);
    }
    if (kinds.includes('wardens')) {
      // The Warden's full name and chevron take 266px on a single line in the display face.
      expect(stations[kinds.indexOf('wardens')].captionWidth).toBeGreaterThanOrEqual(266);
    }
  });

  it.each([
    [320, 568],
    [360, 640],
    [390, 844],
    [430, 932],
  ])('keeps each phone caption nearest its own statue with room on both sides at %i x %i', (width, height) => {
    for (const [section, kinds] of groups) {
      const anchors = lobbyExploreAnchors({ section, kinds, compact: height < 590 }, width, height);
      const { stations } = galleryLayout(width, height, true, anchors, -1);
      const gutter = width < 332 ? 3 : 4;
      const centers = stations.map(({ captionLeft, captionWidth }) => captionLeft + captionWidth / 2);
      let end = 0;
      for (const [i, station] of stations.entries()) {
        const distances = centers.map((x) => Math.abs(x - anchors[i].x));
        expect(distances.indexOf(Math.min(...distances)), kinds[i]).toBe(i);
        expect(station.captionLeft, kinds[i]).toBeGreaterThanOrEqual(end + gutter);
        end = station.captionLeft + station.captionWidth;
        expect(end, kinds[i]).toBeLessThanOrEqual(width - gutter);
      }
    }
  });

  it('divides short, wide scenes at the projected midpoints, not at the caption edges', () => {
    for (const height of [320, 324, 334, 350, 375, 389, 390, 409, 410, 440]) {
      for (let width = 600; width <= 1440; width += 40) {
        for (const [group, kinds] of groups) {
          const anchors = lobbyExploreAnchors({ section: group, kinds, compact: true }, width, height);
          const { stations } = galleryLayout(width, height, true, anchors, -1);
          for (const [i, station] of stations.entries()) {
            const label = `${width}x${height}: ${group} #${i}`;
            expect(station.left, label).toBeLessThan(anchors[i].x);
            expect(station.left + station.width, label).toBeGreaterThan(anchors[i].x);
            if (!i) continue;
            const previous = stations[i - 1];
            const midpoint = (anchors[i - 1].x + anchors[i].x) / 2;
            expect(previous.left + previous.width, label).toBeLessThanOrEqual(midpoint);
            expect(station.left, label).toBeGreaterThanOrEqual(midpoint);
            expect(previous.captionLeft + previous.captionWidth, label).toBeLessThanOrEqual(station.captionLeft);
          }
        }
      }
    }
  });

  it.each([
    [1440, 900],
    [900, 768],
    [390, 844],
  ])('never puts fallback names on the same frame as real statues (%i x %i)', (width, height) => {
    const roster = Array.from({ length: 43 }, (_, i) => ({ kind: `boss${i}`, section: 'Bosses' }) as BossCard);
    const physical = ['boss41', 'boss20', 'boss0', 'boss7'];
    const groups = gallerySections(roster, physical);
    const ordered = groups.flatMap((group) => group.members);
    expect(ordered.slice(0, 4).map((card) => card.kind)).toEqual(physical);
    const visited: BossCard[] = [];
    for (let at = 0; at < roster.length; ) {
      const frame = galleryFrame(groups, at, width, height);
      expect(frame.first).toBe(at);
      expect(frame.cards.length).toBeGreaterThan(0);
      const hasStatues = at < physical.length;
      expect(frame.cards.every((card) => physical.includes(card.kind) === hasStatues)).toBe(true);
      for (const [offset, card] of frame.cards.entries()) {
        expect(galleryFrame(groups, at + offset, width, height).cards[offset]).toBe(card);
      }
      visited.push(...frame.cards);
      at = frame.last + 1;
    }
    expect(visited).toEqual(ordered);
    expect(new Set(visited)).toEqual(new Set(roster));
  });

  it.each([
    [1440, 900],
    [1280, 720],
    [1060, 590],
    [1060, 680],
    [1280, 700],
    [1024, 768],
    [1024, 600],
    [900, 590],
    [765, 503],
    [768, 1024],
    [680, 490],
    [640, 390],
    [844, 390],
    [960, 390],
    [844, 408],
    [844, 409],
    [844, 410],
    [844, 411],
    [844, 421],
    [844, 422],
    [1000, 1000],
    [1001, 1000],
    [667, 375],
    [640, 320],
    [844, 320],
    [960, 320],
    [844, 300],
    [740, 300],
    [512, 334],
    [390, 844],
    [360, 640],
    [320, 590],
    [320, 320],
    [320, 568],
  ])('leaves every statue clickable and its actions between the feet and the rail at %i x %i', (w, h) => {
    for (const mobile of [false, true]) {
      for (const [at, card] of cards.entries()) {
        const { first, cards: frame, closeUpOnPick } = galleryFrame(sections, at, w, h);
        expect(frame[at - first]).toBe(card);
        expect(frame.map((item) => item.kind)).toEqual(groups.find(([, kinds]) => kinds.includes(card.kind))?.[1]);
        for (const selected of [false, true]) {
          const shown = selected && closeUpOnPick ? [card] : frame;
          const index = selected ? shown.indexOf(card) : -1;
          const anchors = lobbyExploreAnchors(
            { section: card.section, kinds: shown.map((item) => item.kind), compact: h < 590 },
            w,
            h,
          );
          const { stations, head, foot, row, gap, compact, panel } = galleryLayout(w, h, mobile, anchors, index);
          if (mobile) expect(row).toBeGreaterThanOrEqual(44);
          expect(!!panel).toBe(selected);
          if (panel) {
            expect(panel.width).toBeGreaterThanOrEqual(294);
            expect(panel.left).toBeGreaterThanOrEqual(0);
            expect(panel.left + panel.width).toBeLessThanOrEqual(w);
            const rows = panel.sideBySide ? row : 2 * row + gap;
            expect(panel.column).toBeGreaterThanOrEqual(294);
            expect(panel.top + rows + (compact ? 0 : 6)).toBeLessThanOrEqual(h - foot);
            if (['inferno', 'sol_heredit'].includes(card.kind)) {
              expect(panel.top - 4 - head).toBeGreaterThanOrEqual(46 + (mobile ? 44 : 28));
            }
          }
          for (const [i, slot] of stations.entries()) {
            const { left, top, width, labelTop, modelHeight, caption, captionX } = slot;
            expect(top).toBeGreaterThanOrEqual(head);
            expect(modelHeight).toBeGreaterThanOrEqual(44);
            expect(left).toBeGreaterThanOrEqual(i === 0 ? 0 : stations[i - 1].left + stations[i - 1].width);
            expect(left + width).toBeLessThanOrEqual(w);
            expect(width).toBeGreaterThanOrEqual(44);
            // Room for the longest native name, or for the longest word of a wrapped phone label.
            const ink = slot.large ? 254 : slot.chevron ? 140 : caption >= 40 ? 76 : 120;
            expect(slot.captionWidth).toBeGreaterThanOrEqual(ink);
            expect(anchors[i].x).toBeGreaterThan(left);
            expect(anchors[i].x).toBeLessThan(left + width);
            const anchor: { x: number; y: number; captionY?: number } = anchors[i];
            // Neighbors that stand close leave no room to center every name under its feet, and how far one gives
            // way depends on the scene. What tells the player whose name it is: the figure stands over its own
            // caption and over nobody else's.
            const over = stations.filter(
              ({ captionLeft, captionWidth }) =>
                anchors[i].x > captionLeft && anchors[i].x < captionLeft + captionWidth,
            );
            expect(over, shown[i].kind).toEqual([slot]);
            expect(Math.abs(left + width / 2 + captionX - anchor.x)).toBeLessThanOrEqual(0.5);
            expect(labelTop).toBeGreaterThanOrEqual((anchor.captionY ?? anchor.y) + (compact ? 5 : 10));
            expect(labelTop + caption).toBeLessThanOrEqual(h - foot);
            if (panel && panel.left + panel.width > left && panel.left < left + width) {
              expect(labelTop + caption + gap).toBeLessThanOrEqual(panel.top);
            }
          }
        }
      }
    }
  });

  it('puts the start picker beside the launch buttons only where a phone held sideways has no height to stack them', () => {
    const panelAt = (w: number, h: number, hasStarts = true) => {
      const anchors = lobbyExploreAnchors({ section: 'Waves', kinds: ['inferno', 'sol_heredit'], compact: true }, w, h);
      return galleryLayout(w, h, true, anchors, 0, 336, hasStarts).panel!;
    };
    expect(panelAt(844, 300)).toMatchObject({ sideBySide: true, column: 336 });
    const alone = panelAt(844, 300, false);
    expect(alone.sideBySide).toBe(false);
    expect(alone.width).toBe(alone.column);
    expect(panelAt(844, 334).sideBySide).toBe(false);
    expect(panelAt(568, 300).sideBySide).toBe(false);
  });

  it.each([
    [844, 280],
    [740, 260],
    [667, 240],
    [568, 250],
  ])('keeps names and controls on the screen at %i x %i, where they may cover the feet', (w, h) => {
    for (const [at, card] of cards.entries()) {
      const { first, cards: frame } = galleryFrame(sections, at, w, h);
      const kinds = frame.map((item) => item.kind);
      const anchors = lobbyExploreAnchors({ section: card.section, kinds, compact: true }, w, h);
      const { stations, panel, head, foot, row, gap } = galleryLayout(w, h, true, anchors, at - first, 336);
      expect(panel!.left).toBeGreaterThanOrEqual(8);
      expect(panel!.left + panel!.width).toBeLessThanOrEqual(w - 8);
      expect(panel!.top + (panel!.sideBySide ? row : 2 * row + gap)).toBeLessThanOrEqual(h - foot);
      for (const { labelTop, caption } of stations) {
        expect(labelTop).toBeGreaterThanOrEqual(head);
        expect(labelTop + caption + gap).toBeLessThanOrEqual(panel!.top);
      }
    }
  });

  it.each([
    [765, 503, false],
    [844, 390, true],
    [667, 375, true],
    [512, 334, true],
    [390, 844, true],
    [320, 568, true],
  ] as const)('keeps the chooser within the scene at %ix%i', (w, h, mobile) => {
    for (const kind of ['inferno', 'sol_heredit', 'yama_p3', 'zulrah']) {
      const at = cards.findIndex((card) => card.kind === kind);
      const frame = galleryFrame(sections, at, w, h);
      const kinds = frame.closeUpOnPick ? [kind] : frame.cards.map((card) => card.kind);
      const anchors = lobbyExploreAnchors({ section: frame.section?.name, kinds, compact: h < 590 }, w, h);
      const { panel, row, head } = galleryLayout(w, h, mobile, anchors, kinds.indexOf(kind), mobile ? 336 : 362);
      const starts = lobbyStarts({ ...cards[at], variants: kind === 'yama_p3' ? YAMA_CONTRACTS : [] });
      const { left, width, maxHeight, columns } = galleryChooser(w, panel!, head, row, starts);
      expect(panel!.left + left).toBeGreaterThanOrEqual(8);
      expect(panel!.left + left + width).toBeLessThanOrEqual(w - 8);
      expect(panel!.top - maxHeight - 4).toBeGreaterThanOrEqual(head);
      if (starts.type === 'wave') {
        if (w >= 667) {
          const shortList = kind === 'sol_heredit';
          expect(columns).toBe(shortList && mobile ? 8 : 5);
          const heading = shortList ? 0 : h < 410 ? 20 : 26;
          const rows = shortList && columns === 5 ? 3 : 2;
          expect(maxHeight).toBeGreaterThanOrEqual(46 + 8 + heading + rows * (mobile ? 46 : 30) - 2);
        }
      } else {
        expect(Math.ceil(starts.choices.length / columns) * (row + 4) + 6).toBeLessThanOrEqual(maxHeight);
      }
    }
  });

  it.each([
    [844, 300],
    [740, 260],
    [932, 250],
    [568, 300],
    [568, 270],
  ])('fits a whole wave row in the open chooser under a phone browser’s bars, at %i x %i', (w, h) => {
    const at = cards.findIndex((card) => card.kind === 'inferno');
    const kinds = ['inferno', 'sol_heredit'];
    const anchors = lobbyExploreAnchors({ section: 'Waves', kinds, compact: true }, w, h);
    const { panel, row, chooserHead } = galleryLayout(w, h, true, anchors, 0, 336);
    const chooser = { ...panel!, width: panel!.column };
    const { left, width, maxHeight } = galleryChooser(
      w,
      chooser,
      chooserHead,
      row,
      lobbyStarts({ ...cards[at], variants: [] }),
    );
    // The readout and borders, then a row that shares its page with the heading.
    expect(maxHeight).toBeGreaterThanOrEqual(46 + 66);
    expect(panel!.top - 4 - maxHeight).toBeGreaterThanOrEqual(0);
    expect(panel!.left + left).toBeGreaterThanOrEqual(8);
    expect(panel!.left + left + width).toBeLessThanOrEqual(w - 8);
  });

  it('uses the projected front edge when present and leaves a fixed gap at a fallback station', () => {
    const anchors = [
      { x: 400, y: 450, captionY: 528 },
      { x: 960, y: 420 },
    ];
    const { stations } = galleryLayout(1440, 900, false, anchors, 0);
    expect(stations.map((slot) => slot.labelTop)).toEqual([540, 432]);
  });
});
