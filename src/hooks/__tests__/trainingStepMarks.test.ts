import { describe, expect, it } from 'vitest';
import type { EncounterLocInteractionTarget } from '../../core/encounters/types';
import type { ObjectMarkView, StepMarkView } from '../../training/sessionView';
import { stepMarksInput } from '../trainingStepMarks';

const marks: readonly StepMarkView[] = [{ id: '1:3', tellTick: 3, readTick: 6, step: [32, 25], stood: null }];

const SHRINE: EncounterLocInteractionTarget = {
  key: 'shrine',
  locId: 1,
  position: [40, 50],
  sizeX: 3,
  sizeY: 3,
  name: 'Shrine',
  option: 'Pray',
  approachTiles: [[41, 49]],
};

describe("the scene's step marks from the session's", () => {
  it('passes the same marks through', () => {
    expect(stepMarksInput(marks)).toEqual({ marks });
    expect(stepMarksInput(marks)?.marks).toBe(marks);
  });

  it('draws nothing for none', () => {
    expect(stepMarksInput(null)).toBeNull();
    expect(stepMarksInput([])).toBeNull();
    expect(stepMarksInput(null, [], [SHRINE])).toBeNull();
  });

  it("puts an object mark on the footprint of the encounter's object of that key, and drops one it does not declare", () => {
    const onShrine: ObjectMarkView = { id: '1:8', tellTick: 8, readTick: 9, object: 'shrine' };
    const onGate: ObjectMarkView = { id: '1:12', tellTick: 12, readTick: 13, object: 'gate' };
    expect(stepMarksInput(marks, [onShrine, onGate], [SHRINE])).toEqual({
      marks,
      objects: [{ id: '1:8', tellTick: 8, readTick: 9, footprint: { tile: [40, 50], sizeX: 3, sizeY: 3 } }],
    });
    expect(stepMarksInput(null, [onShrine], [SHRINE])).toMatchObject({ marks: [], objects: [{ id: '1:8' }] });
    // No object of that key in the displayed encounter: nothing to draw.
    expect(stepMarksInput(null, [onGate], [SHRINE])).toBeNull();
    expect(stepMarksInput(marks, [onGate], [SHRINE])).toEqual({ marks });
  });

  it('puts a pile’s mark on the one tile it lay on, whatever objects the encounter declares', () => {
    const onPile: ObjectMarkView = {
      id: '1:16',
      tellTick: 16,
      readTick: 17,
      groundItem: { id: 'gi-1', tile: [59, 48] },
    };
    const expected = { id: '1:16', tellTick: 16, readTick: 17, footprint: { tile: [59, 48], sizeX: 1, sizeY: 1 } };
    expect(stepMarksInput(null, [onPile])).toEqual({ marks: [], objects: [expected] });
    expect(stepMarksInput(marks, [onPile], [SHRINE])).toEqual({ marks, objects: [expected] });
  });
});
