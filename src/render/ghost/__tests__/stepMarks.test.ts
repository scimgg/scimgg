import { describe, expect, it } from 'vitest';
import { stepMarkDrawing, stepMarkShown } from '../stepMarks';
import type { GroundStepMark, ObjectStepMark } from '../stepMarksInput';

const mark: GroundStepMark = { id: 'a', tellTick: 20, readTick: 23, step: [11, 10], stood: null };

describe('when a step mark shows', () => {
  it('from its tell through its read tick, then never', () => {
    expect([19, 20, 21, 23, 24].map((tick) => stepMarkShown(mark, tick))).toEqual([false, true, true, true, false]);
  });
});

describe('an object mark', () => {
  const altar: ObjectStepMark = {
    id: 'b',
    tellTick: 30,
    readTick: 31,
    footprint: { tile: [53, 58], sizeX: 3, sizeY: 3 },
  };
  const door: ObjectStepMark = {
    id: 'c',
    tellTick: 30,
    readTick: 31,
    footprint: { tile: [47, 42], sizeX: 1, sizeY: 1 },
  };

  it("is an arrow over the centre of the object's footprint, with nothing on the floor", () => {
    const drawing = stepMarkDrawing({ marks: [], objects: [altar, door] }, 30, [54, 57]);
    expect(drawing).toEqual({
      tiles: [],
      arrows: [],
      objectArrows: [
        [54.5, 59.5],
        [47.5, 42.5],
      ],
    });
  });

  it('shows from its tell through its read tick, as a step mark does, and beside one', () => {
    const shown = (tick: number) => stepMarkDrawing({ marks: [mark], objects: [altar] }, tick, [0, 0]);
    expect([29, 30, 31, 32].map((tick) => shown(tick).objectArrows.length)).toEqual([0, 1, 1, 0]);
    expect(shown(21)).toMatchObject({ arrows: [[11, 10]], objectArrows: [] });
  });
});
