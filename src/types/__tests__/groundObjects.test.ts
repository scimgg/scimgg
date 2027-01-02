import { describe, expect, it } from 'vitest';
import type { LocType } from '../../rs/config/loctype/LocType';
import {
  isGroundObjectHidden,
  NO_HIDDEN_GROUND_OBJECTS,
  parseGroundObjectHiderOptions,
  resolveHiddenGroundObjects,
  toggleHiddenGroundObject,
} from '../groundObjects';
import { NO_SCENE_DISPLAY_EDITS, withLowDetail } from '../sceneDisplayEdits';

const GROUND = 22;
const SCENERY = 10;
const type = (overrides: Partial<LocType> = {}) =>
  ({ name: 'null', actions: [], mapFunctionId: -1, ...overrides }) as unknown as LocType;

describe('hidden ground objects', () => {
  const all = resolveHiddenGroundObjects(true, null);

  it('hides every plain ground object, but not one with an action, a transform or a map icon', () => {
    const hides = (locType: LocType) => isGroundObjectHidden({ id: 1, type: GROUND }, locType, all);
    expect(hides(type())).toBe(true);
    expect(hides(type({ name: 'Tendril' }))).toBe(true);
    expect(hides(type({ actions: ['Mine'] }))).toBe(false);
    expect(hides(type({ transforms: [2, 3] }))).toBe(false);
    expect(hides(type({ mapFunctionId: 5 }))).toBe(false);
  });

  it('hides a picked id whatever its type offers, and only where it is a ground object', () => {
    const picked = resolveHiddenGroundObjects(false, { hideAll: false, hiddenIds: [7] });
    expect(isGroundObjectHidden({ id: 7, type: GROUND }, type({ actions: ['Mine'] }), picked)).toBe(true);
    expect(isGroundObjectHidden({ id: 8, type: GROUND }, type(), picked)).toBe(false);
    expect(isGroundObjectHidden({ id: 7, type: SCENERY }, type(), picked)).toBe(false);
    expect(isGroundObjectHidden({ id: 7, type: SCENERY }, type(), all)).toBe(false);
  });

  it('hides nothing while both plugins are off or the hider has nothing to hide', () => {
    expect(resolveHiddenGroundObjects(false, null)).toBe(NO_HIDDEN_GROUND_OBJECTS);
    expect(resolveHiddenGroundObjects(false, { hideAll: false, hiddenIds: [] })).toBe(NO_HIDDEN_GROUND_OBJECTS);
    expect(withLowDetail(NO_SCENE_DISPLAY_EDITS, NO_HIDDEN_GROUND_OBJECTS, false)).toBe(NO_SCENE_DISPLAY_EDITS);
  });

  it('adds and removes a picked id, and drops stored values that are not ids', () => {
    const one = toggleHiddenGroundObject({ hideAll: true, hiddenIds: [3] }, 7);
    expect(one).toEqual({ hideAll: true, hiddenIds: [3, 7] });
    expect(toggleHiddenGroundObject(one, 3)).toEqual({ hideAll: true, hiddenIds: [7] });
    expect(parseGroundObjectHiderOptions({ hideAll: 1, hiddenIds: [4, '5', -1, 2.5, 4, null] })).toEqual({
      hideAll: false,
      hiddenIds: [4],
    });
    expect(parseGroundObjectHiderOptions(null)).toEqual({ hideAll: false, hiddenIds: [] });
  });
});
