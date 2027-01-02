import { LocModelType } from '../rs/config/loctype/LocModelType';
import type { LocType } from '../rs/config/loctype/LocType';
import type { LocationData } from '../rs/map/MapLoader';

/**
 * Ground objects are the map's floor decorations (LOC type 22): pebbles, grass, cracks, painted
 * floors. Two plugins stop drawing them, and only draw less: collision, actor heights, the minimap
 * and the fight never read this. Objects an encounter places itself (`SceneObjectController`, such
 * as Xarpus' exhumeds and the Wardens' floor tiles) are not the map's, so neither plugin hides them.
 * A room can also keep its map's (`EncounterRenderConfig.keepsGroundObjects`).
 *
 * - Low Detail follows RuneLite's core plugin (BSD-2, runelite/runelite
 *   632d8ef906b5fb3647e236477e1dbc4bfe5484a8, `plugins/lowmemory`): "Hides ground detail and
 *   simplifies textures." The client does the hiding there, so which objects count as detail is
 *   taken from Ground Object Hider's Hide All.
 * - Ground Object Hider follows the Plugin Hub's (BSD-2, dey0/pluginhub-plugins
 *   49ec944000c45bed16f96a6fe0669cf45a924727, `ObjectHiderPlugin.tryHideGroundObjectOnTile`): a list
 *   of picked ids, or Hide All, which spares objects with an action, a transform or a map icon.
 */
export interface HiddenGroundObjects {
  /** Every ground object that is only decoration ({@link isGroundDecoration}). */
  readonly all: boolean;
  /** These ids wherever the map places them as ground objects; the same id placed as scenery stays. */
  readonly ids: ReadonlySet<number>;
}

export interface GroundObjectHiderOptions {
  readonly hideAll: boolean;
  /** LOC ids picked in the game view, in the order they were picked. */
  readonly hiddenIds: readonly number[];
}

export const DEFAULT_GROUND_OBJECT_HIDER_OPTIONS: GroundObjectHiderOptions = { hideAll: false, hiddenIds: [] };

export const NO_HIDDEN_GROUND_OBJECTS: HiddenGroundObjects = { all: false, ids: new Set() };

/** What the two plugins hide together; `hider` is null while Ground Object Hider is off. */
export function resolveHiddenGroundObjects(
  lowDetail: boolean,
  hider: GroundObjectHiderOptions | null,
): HiddenGroundObjects {
  const all = lowDetail || hider?.hideAll === true;
  const ids = hider?.hiddenIds ?? [];
  return all || ids.length > 0 ? { all, ids: new Set(ids) } : NO_HIDDEN_GROUND_OBJECTS;
}

export function isGroundObject(location: Pick<LocationData, 'type'>): boolean {
  return location.type === LocModelType.FLOOR_DECORATION;
}

/** Whether Hide All takes a ground object of this type: no action, no transform, no map icon. */
export function isGroundDecoration(locType: Pick<LocType, 'actions' | 'transforms' | 'mapFunctionId'>): boolean {
  return !locType.actions.some(Boolean) && !locType.transforms?.length && locType.mapFunctionId === -1;
}

export function isGroundObjectHidden(
  location: Pick<LocationData, 'id' | 'type'>,
  locType: LocType,
  hidden: HiddenGroundObjects,
): boolean {
  if (!hidden.all && hidden.ids.size === 0) return false;
  if (!isGroundObject(location)) return false;
  return hidden.ids.has(location.id) || (hidden.all && isGroundDecoration(locType));
}

export function toggleHiddenGroundObject(options: GroundObjectHiderOptions, locId: number): GroundObjectHiderOptions {
  const hiddenIds = options.hiddenIds.includes(locId)
    ? options.hiddenIds.filter((id) => id !== locId)
    : [...options.hiddenIds, locId];
  return { ...options, hiddenIds };
}

/** A stored value: anything that is not a LOC id is dropped from the list. */
export function parseGroundObjectHiderOptions(value: unknown): GroundObjectHiderOptions {
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const ids = Array.isArray(source.hiddenIds) ? source.hiddenIds : [];
  return {
    hideAll: typeof source.hideAll === 'boolean' ? source.hideAll : DEFAULT_GROUND_OBJECT_HIDER_OPTIONS.hideAll,
    hiddenIds: [...new Set(ids.filter((id): id is number => Number.isInteger(id) && id >= 0))],
  };
}
