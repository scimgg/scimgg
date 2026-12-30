import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { BANDOS_ALTAR_KEY, BANDOS_DOOR_KEY } from '../../../encounters/bandos/constants';
import type { OffsetInput, Take, TakeInput, Tile } from '../../model';
import { beforeOffset, clickObject, walkTo } from '../../tech';
import { LAP } from './doorAltar';

/**
 * Takes for the Graardor lessons' controls, written from the declared routes (`LAP`, `ROUTE`), never
 * from a prompt's words.
 */

export const ALTAR = clickObject(BANDOS_ALTAR_KEY);
export const DOOR = clickObject(BANDOS_DOOR_KEY);

const COOKED_KARAMBWAN = 3144;
/** Eating the preset's first karambwan: any item click calls an object click off (policy 3). */
export const EAT: TakeInput = {
  kind: 'action',
  action: {
    type: 'itemAction',
    inventoryIndex: EQUIPMENT_PRESETS.bandos.bowfa.inventory.findIndex((slot) => slot?.id === COOKED_KARAMBWAN),
  },
};

const isShot = (input: OffsetInput) => input.input.kind === 'action' && input.input.action.type === 'attackTarget';

/** The shot of step `index`. */
export const shotOf = (index: number) => LAP[index].shotOffset;
/** The move after step `index`'s shot. */
export const moveOf = (index: number) => LAP[index].moveOffset;

/** `inputs` with the input at `offset` of the kind `which` picks replaced by `input`, or dropped for null. */
export function changed(
  inputs: readonly OffsetInput[],
  offset: number,
  input: TakeInput | null,
  which: 'shot' | 'move' = 'move',
): OffsetInput[] {
  return inputs.flatMap((each) => {
    if (each.beforeOffset !== offset || isShot(each) !== (which === 'shot')) return [each];
    return input === null ? [] : [{ ...each, input }];
  });
}

/** `inputs` with `input` added at `offset`, after what is there. */
export function added(inputs: readonly OffsetInput[], offset: number, input: TakeInput): OffsetInput[] {
  const after = inputs.filter((each) => each.beforeOffset > offset);
  return [...inputs.filter((each) => each.beforeOffset <= offset), beforeOffset(offset, input), ...after];
}

/** `inputs` with the input at `offset` of the kind `which` picks made `by` ticks later. */
export function later(
  inputs: readonly OffsetInput[],
  offset: number,
  which: 'shot' | 'move' = 'move',
  by = 1,
): OffsetInput[] {
  return inputs.map((each) =>
    each.beforeOffset === offset && isShot(each) === (which === 'shot') ? { ...each, beforeOffset: offset + by } : each,
  );
}

/** `inputs` with the shot and move of step 0 each a tick later: the opening shot late. */
export function lateOpening(inputs: readonly OffsetInput[]): OffsetInput[] {
  return inputs.map((each) =>
    each.beforeOffset === shotOf(0) || each.beforeOffset === moveOf(0)
      ? { ...each, beforeOffset: each.beforeOffset + 1 }
      : each,
  );
}

export const take = (section: string, inputs: readonly OffsetInput[]): Take => ({ [section]: inputs });
export const floor = (tile: Tile) => walkTo(tile);
