import { describe, expect, it } from 'vitest';
import { TECHS } from '../catalog';
import { variationName, variationsOf } from '../tech';
import { shownText, tilesNamed, unmarkedTiles } from './floorLabels';

/** What every shipped lesson says of its floor and its cycle study, whichever fight it is. */

describe('the tiles a lesson names', () => {
  it("uses more than a single letter or a number as a floor label, but for a method taught by players' own tile pack", () => {
    for (const lesson of TECHS) {
      // Its sign spells out the order of the numbers (`shadowTiles.ts`).
      if (lesson.id.startsWith('olm-shadow-')) continue;
      for (const world of variationsOf(lesson)) {
        for (const label of world.placeLabels ?? []) {
          expect(label.trim(), `${lesson.id}, ${variationName(world)}`).not.toMatch(/^(?:[a-z]|\d+)$/i);
        }
      }
    }
  });

  it('are read from a line by their label, one of two included', () => {
    expect(tilesNamed('Run to the Second cast tile.')).toEqual(['Second cast']);
    expect(tilesNamed('Skip the Start tile. Run to the second To door tile.')).toEqual(['Start', 'To door']);
    expect(tilesNamed('Use the To door tiles on the way out.')).toEqual(['To door']);
    // Not labels: a plain tile, and a sentence that goes on to mention one.
    expect(tilesNamed('Click the marked tile.')).toEqual([]);
    expect(tilesNamed('Leave before the Shadow Crash hits your tile.')).toEqual([]);
    expect(unmarkedTiles({ placeLabels: ['Start'] }, ['On the Start tile.', 'On the Third cast tile.'])).toEqual([
      'On the Third cast tile.',
    ]);
    expect(unmarkedTiles({}, ['On the Start tile.'])).toEqual(['On the Start tile.']);
  });

  // A miss's reason and Guided's refusals are built as the fight runs: the contract test checks those.
  it('are on the floor under that label, in every world of every lesson', () => {
    const named = TECHS.flatMap((lesson) => variationsOf(lesson).flatMap((world) => shownText(world))).flatMap(
      tilesNamed,
    );
    expect(named.length).toBeGreaterThan(0);
    const unmarked = TECHS.flatMap((lesson) =>
      variationsOf(lesson).flatMap((world) => {
        const { variations: _others, ...own } = world;
        return unmarkedTiles(world, shownText(own)).map((text) => `${lesson.id}, ${variationName(world)}: ${text}`);
      }),
    );
    expect(unmarked).toEqual([]);
  });
});

describe('a cycle study', () => {
  const studied = TECHS.flatMap((lesson) =>
    lesson.study === undefined ? [] : [{ id: lesson.id, study: lesson.study }],
  );

  it('has at most one mark on a tick', () => {
    expect(studied.length).toBeGreaterThan(0);
    for (const { id, study } of studied) {
      const offsets = study.marks.map((mark) => mark.offset);
      expect(offsets, id).toEqual([...new Set(offsets)]);
    }
  });

  it("repeats one of its own marks exactly a cycle later, where it marks the next cycle's start", () => {
    for (const { id, study } of studied) {
      const own = study.marks.filter((mark) => mark.repeat !== true).map((mark) => mark.offset);
      for (const mark of study.marks) {
        if (mark.repeat === true) expect(own, `${id}: ${mark.label}`).toContain(mark.offset - study.lengthTicks);
      }
    }
  });
});
