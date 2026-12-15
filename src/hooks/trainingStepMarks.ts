import type { EncounterLocInteractionTarget } from '../core/encounters/types';
import type { ObjectStepMark, StepMarksInput } from '../render/ghost/stepMarksInput';
import type { ObjectMarkView, StepMarkView } from '../training/sessionView';

/**
 * The scene's step markers from the session's (`TrainingSessionView.stepMarks` and `objectMarks`):
 * the step marks passed through, and each object mark on the footprint of the displayed encounter's
 * object of that key (`objects`, its `EncounterDescriptor.locInteractions`). An object mark whose key
 * the encounter does not declare is not drawn.
 */
export function stepMarksInput(
  marks: readonly StepMarkView[] | null,
  objectMarks: readonly ObjectMarkView[] | null = null,
  objects: readonly EncounterLocInteractionTarget[] = [],
): StepMarksInput | null {
  // No prefers-reduced-motion guard, and that is deliberate (the rest of the simulator keeps its
  // guards): the arrow's bounce is not decoration on the marker, it is what draws the eye to it.
  const onObjects = (objectMarks ?? []).flatMap((mark): ObjectStepMark[] => {
    const object = objects.find((candidate) => candidate.key === mark.object);
    if (object === undefined) return [];
    const { id, tellTick, readTick } = mark;
    const footprint = {
      tile: [object.position[0], object.position[1]] as const,
      sizeX: object.sizeX,
      sizeY: object.sizeY,
    };
    return [{ id, tellTick, readTick, footprint }];
  });
  const steps = marks ?? [];
  if (onObjects.length === 0) return steps.length === 0 ? null : { marks: steps };
  return { marks: steps, objects: onObjects };
}
