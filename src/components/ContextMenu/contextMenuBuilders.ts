import type { LocWithType } from '../../cache/CacheManager';
import type { EncounterLocInteractionTarget } from '../../core/encounters/types';
import { isEquipInventoryAction } from '../../data/equipInventoryActions';
import {
  resolveDefaultInventoryAction,
  resolveEquipmentItemName,
  resolveInventoryActions,
} from '../../data/equipmentCatalog';
import { ITEM_ACTIONS, type ItemActionOption } from '../../data/itemEffects';
import { getItemVariantGroupId } from '../../data/itemVariants';
import type { PickedNpc, Ray3D } from '../../render/scene/npcPick';
import type { LocType } from '../../rs/config/loctype/LocType';
import type { NpcType } from '../../rs/config/npctype/NpcType';
import type { NpcTypeLoader } from '../../rs/config/npctype/NpcTypeLoader';
import type { ObjType } from '../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { type CustomMenuSwap, findCustomMenuSwapIndex } from '../../types/customMenuSwaps';
import {
  type HiddenGroundObjects,
  isGroundObject,
  isGroundObjectHidden,
  NO_HIDDEN_GROUND_OBJECTS,
} from '../../types/groundObjects';
import type { TileEdge, TileEdgeRef } from '../../types/lineMarkers';
import {
  getMenuEntrySwap,
  MENU_ENTRY_SWAP_MODES,
  type MenuEntrySwapContext,
  type MenuEntrySwapControls,
  type MenuEntrySwapMode,
  type MenuSwapTarget,
  menuEntrySwapContext,
  orderBySwaps,
  WALK_HERE,
} from '../../types/menuEntrySwaps';
import type { NpcHighlightMode } from '../../types/npcHighlight';
import type { Coordinate } from '../../types/simulation';
import { log } from '../../util/Logger';
import { isNpcClickAction, type NpcClickAction, type NpcOwnOption, npcNameAndColor } from '../npcInteraction';
import type { ContextMenuContent, ContextMenuEntry } from './contextMenuTypes';

const TARGET_COLORS = {
  npc: '#f8e868', // vivid gold (OSRS: #ffff00)
  loc: '#78e8e0', // vivid teal (OSRS: #00ffff)
  item: '#f8c070', // vivid amber (OSRS: #ff9040)
} as const;

const EDGE_LABELS: Record<TileEdge, string> = {
  north: 'North',
  east: 'East',
  south: 'South',
  west: 'West',
};

export type { PickedNpc, Ray3D };

const NPC_AABB_HEIGHT = 4;
const LOC_AABB_HEIGHT = 2;
const AABB_FLOOR_OFFSET = -0.5;

export function rayIntersectsAABB(
  ray: Ray3D,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): boolean {
  const { origin: o, direction: d } = ray;

  let tmin = -Infinity;
  let tmax = Infinity;

  if (d.x !== 0) {
    const t1 = (minX - o.x) / d.x;
    const t2 = (maxX - o.x) / d.x;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  } else if (o.x < minX || o.x > maxX) {
    return false;
  }

  if (d.y !== 0) {
    const t1 = (minY - o.y) / d.y;
    const t2 = (maxY - o.y) / d.y;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  } else if (o.y < minY || o.y > maxY) {
    return false;
  }

  if (d.z !== 0) {
    const t1 = (minZ - o.z) / d.z;
    const t2 = (maxZ - o.z) / d.z;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
  } else if (o.z < minZ || o.z > maxZ) {
    return false;
  }

  return tmax >= Math.max(tmin, 0);
}

export function rayHitsNpc(ray: Ray3D, npcPos: Coordinate, npcSize: number): boolean {
  const [nx, ny] = npcPos;
  return rayIntersectsAABB(ray, nx, ny, AABB_FLOOR_OFFSET, nx + npcSize, ny + npcSize, NPC_AABB_HEIGHT);
}

/**
 * Filters rendered static scenery down to the subset eligible for fallback cache-LOC hover/click/menu
 * interaction: removes hidden pillar locs and ground objects, encounter-declared non-interactive decorative locs, and
 * cache locs already owned by a declared `EncounterLocInteractionTarget` at the same anchor tile.
 */
export function filterInteractiveSceneryLocs(
  renderedLocs: LocWithType[] | undefined,
  hiddenLocIds: ReadonlySet<number>,
  nonInteractiveLocIds: readonly number[] | undefined,
  locInteractions: readonly EncounterLocInteractionTarget[],
  hiddenGroundObjects: HiddenGroundObjects = NO_HIDDEN_GROUND_OBJECTS,
): LocWithType[] | undefined {
  if (!renderedLocs) return undefined;
  const nonInteractive = nonInteractiveLocIds?.length ? new Set(nonInteractiveLocIds) : null;
  const ownedPositions =
    locInteractions.length > 0 ? new Set(locInteractions.map(({ position: [x, y] }) => `${x},${y}`)) : null;
  const hidesGroundObjects = hiddenGroundObjects !== NO_HIDDEN_GROUND_OBJECTS;
  if (hiddenLocIds.size === 0 && !hidesGroundObjects && !nonInteractive && !ownedPositions) return renderedLocs;
  return renderedLocs.filter(({ location, locType }) => {
    if (hiddenLocIds.has(location.id)) return false;
    if (isGroundObjectHidden(location, locType, hiddenGroundObjects)) return false;
    if (nonInteractive?.has(location.id)) return false;
    if (ownedPositions?.has(`${location.localX},${location.localY}`)) return false;
    return true;
  });
}

export function rayFindInteractiveLoc(ray: Ray3D, locs: LocWithType[], groundZAt?: ViewportGroundZ): LocType | null {
  const result = rayFindInteractiveLocWithCoord(ray, locs, groundZAt);
  return result ? result.locType : null;
}

export function rayFindInteractiveLocWithCoord(
  ray: Ray3D,
  locs: LocWithType[],
  groundZAt?: ViewportGroundZ,
): { locType: LocType; coord: Coordinate } | null {
  for (const { location, locType } of locs) {
    if (location.level !== 0) continue;
    if (!locType.isInteractive) continue;
    if (locType.name === 'null') continue;
    if (!locType.actions.some((a): a is string => a !== undefined && a !== null)) continue;

    const locX = location.localX;
    const locY = location.localY;
    const rotation = location.rotation;
    const effectiveSizeX = rotation === 1 || rotation === 3 ? locType.sizeY : locType.sizeX;
    const effectiveSizeY = rotation === 1 || rotation === 3 ? locType.sizeX : locType.sizeY;
    const groundZ = groundZAt?.(locX + effectiveSizeX / 2, locY + effectiveSizeY / 2) ?? 0;

    if (
      rayIntersectsAABB(
        ray,
        locX,
        locY,
        groundZ + AABB_FLOOR_OFFSET,
        locX + effectiveSizeX,
        locY + effectiveSizeY,
        groundZ + LOC_AABB_HEIGHT,
      )
    ) {
      return { locType, coord: [locX, locY] };
    }
  }
  return null;
}

/**
 * World Z of the ground at a point of the arena (`-osrsHeight / 128`), on the arena's own map
 * level. Absent means flat ground at 0, the level-0 arenas the cache locs' boxes assume.
 */
export type ViewportGroundZ = (x: number, y: number) => number;

/**
 * The declared object the ray hits, in declaration order. Its box is the object's own footprint
 * from just under its ground to `LOC_AABB_HEIGHT` above it: the box the cache locs use, lifted to
 * the object's ground so it sits on the object whatever map level the arena is on.
 */
export function rayFindLocInteraction(
  ray: Ray3D,
  targets: readonly EncounterLocInteractionTarget[] | undefined,
  groundZAt?: ViewportGroundZ,
): EncounterLocInteractionTarget | null {
  for (const target of targets ?? []) {
    const [x, y] = target.position;
    const groundZ = groundZAt?.(x + target.sizeX / 2, y + target.sizeY / 2) ?? 0;
    if (
      rayIntersectsAABB(
        ray,
        x,
        y,
        groundZ + AABB_FLOOR_OFFSET,
        x + target.sizeX,
        y + target.sizeY,
        groundZ + LOC_AABB_HEIGHT,
      )
    ) {
      return target;
    }
  }
  return null;
}

/** The declared object whose footprint holds `tile`, for the menu opened without a ray. */
function tileFindLocInteraction(
  tile: Coordinate,
  targets: readonly EncounterLocInteractionTarget[] | undefined,
): EncounterLocInteractionTarget | null {
  return (
    (targets ?? []).find(
      ({ position: [x, y], sizeX, sizeY }) =>
        tile[0] >= x && tile[0] < x + sizeX && tile[1] >= y && tile[1] < y + sizeY,
    ) ?? null
  );
}

export interface ViewportEntityContext {
  npcPosition?: Coordinate;
  npcSize?: number;
  npcTypeLoader?: NpcTypeLoader | null;
  npcId?: number;
  npcActorId?: string;
  locs?: LocWithType[];
  /**
   * The encounter's usable scenery objects (`EncounterDescriptor.locInteractions`). A hit on one
   * offers its option as a red-X interaction through `onLocInteraction`, in place of the cache
   * loc's own cosmetic entries.
   */
  locInteractions?: readonly EncounterLocInteractionTarget[];
  /** The ground under those objects, for their click boxes; absent on flat level-0 ground. */
  locGroundZ?: ViewportGroundZ;
  onLocInteraction?: (key: string) => void;
  /** Every NPC under the cursor, nearest first — one right-click menu block each. */
  pickNpcs?: (ray: Ray3D, screenPx: { x: number; y: number }) => PickedNpc[];
  /** Actor the player is currently attacking — its menu entries get a `*` before the name. */
  attackTargetActorId?: string | null;
  /** Every ground-item pile under the cursor, nearest first. Model-picked, not tile-picked. */
  pickGroundItems?: (screenPx: { x: number; y: number }) => GroundItemMenuItem[];
  objTypeLoader?: ObjTypeLoader | null;
  /**
   * The NPC's menu-entry and hover-text color, when a plugin paints it: NPC Highlights by type, TzHaar
   * HP Tracker by the actor's alive or dead state. `actorId` is the simulation id.
   */
  npcMenuColor?: (npcTypeId: number, actorId?: string) => string | undefined;
  /** The option an NPC offers in place of its cache type's options, level and tags; most have none. */
  npcOwnOption?: (actorId: string) => NpcOwnOption | undefined;
  /** Takes that option, as a left click on the NPC does. */
  onNpcOwnOption?: (actorId: string, position: Coordinate) => void;
}

export interface TileMarkerMenuCallbacks {
  onMark: (tile: Coordinate) => void;
  onUnmark: (tile: Coordinate) => void;
  onLabel: (tile: Coordinate) => void;
  onColor: (tile: Coordinate) => void;
}

export interface TileMarkerContext {
  shiftKey: boolean;
  hasMarker: (tile: Coordinate) => boolean;
  callbacks: TileMarkerMenuCallbacks;
}

export interface LineMarkerMenuCallbacks {
  onMark: (ref: TileEdgeRef) => void;
  onUnmark: (ref: TileEdgeRef) => void;
  onLabel: (ref: TileEdgeRef) => void;
  onColor: (ref: TileEdgeRef) => void;
}

export interface LineMarkerContext {
  shiftKey: boolean;
  /** The edge nearest the cursor at menu-open time, or null if none. */
  edge: TileEdgeRef | null;
  hasEdge: (ref: TileEdgeRef) => boolean;
  callbacks: LineMarkerMenuCallbacks;
}

/** Ground Object Hider's entries: only while the plugin is on and Shift is held. */
export interface GroundObjectMenuContext {
  /** The ground objects on a tile that the plugin can hide, or has hidden by its list. */
  readonly objectsAt: (tile: Coordinate) => readonly GroundObjectMenuItem[];
  readonly onToggle: (locId: number) => void;
}

export interface GroundObjectMenuItem {
  readonly locId: number;
  readonly name: string;
  readonly hidden: boolean;
}

/**
 * The distinct ground objects whose footprint holds `tile`. One that Hide All or Low Detail hides is
 * left out unless it is on the list too: there is nothing there to see, and Unhide would not show it.
 */
export function findGroundObjectsAtTile(
  [tx, ty]: Coordinate,
  locs: readonly LocWithType[] | undefined,
  hiddenIds: readonly number[],
  hidden: HiddenGroundObjects,
): GroundObjectMenuItem[] {
  const found = new Map<number, GroundObjectMenuItem>();
  for (const { location, locType } of locs ?? []) {
    if (!isGroundObject(location) || found.has(location.id)) continue;
    const turned = location.rotation === 1 || location.rotation === 3;
    const sizeX = turned ? locType.sizeY : locType.sizeX;
    const sizeY = turned ? locType.sizeX : locType.sizeY;
    const { localX, localY } = location;
    if (tx < localX || tx >= localX + sizeX || ty < localY || ty >= localY + sizeY) continue;
    const listed = hiddenIds.includes(location.id);
    if (!listed && isGroundObjectHidden(location, locType, hidden)) continue;
    found.set(location.id, {
      locId: location.id,
      name: locType.name === 'null' ? 'ground object' : locType.name,
      hidden: listed,
    });
  }
  return [...found.values()];
}

export interface NpcHighlightMenuContext {
  shiftKey: boolean;
  isHighlighted: (npcTypeId: number, mode: NpcHighlightMode) => boolean;
  getHighlightColor: (npcTypeId: number, mode: NpcHighlightMode) => string | undefined;
  onToggleHighlight: (npcName: string, npcTypeId: number, mode: NpcHighlightMode) => void;
  onOpenColorPicker?: (npcName: string, npcTypeId: number, mode: NpcHighlightMode, currentColor: string) => void;
}

export interface InventoryTagMenuContext {
  shiftKey: boolean;
  getTag: (itemId: number) => string | undefined;
  onRemoveTag: (itemId: number) => void;
  onPickColor: (itemId: number, initialColor?: string) => void;
}

export function buildInventoryTagSubmenu(
  itemId: number,
  itemName: string,
  tagContext: InventoryTagMenuContext,
): ContextMenuEntry | null {
  if (!tagContext.shiftKey) return null;

  const currentTag = tagContext.getTag(itemId);
  const submenu: ContextMenuEntry[] = [
    {
      action: 'Pick color',
      onClick: () => tagContext.onPickColor(itemId, currentTag),
    },
  ];

  if (currentTag) {
    submenu.push(
      {
        action: 'swatch',
        targetColor: currentTag,
        onClick: () => tagContext.onPickColor(itemId, currentTag),
      },
      {
        action: 'Reset inventory tag',
        onClick: () => tagContext.onRemoveTag(itemId),
      },
    );
  }

  return {
    action: 'Inventory tag',
    target: itemName,
    targetColor: TARGET_COLORS.item,
    submenu,
  };
}

/** One pile under the cursor. Mirrors `GroundItem` minus the fields a menu never reads. */
export interface GroundItemMenuItem {
  readonly groundItemId: string;
  readonly itemId: number;
}

export interface GroundItemMenuContext {
  /** Piles under the cursor, most recently dropped first — the order OSRS lists them in. */
  readonly items: readonly GroundItemMenuItem[];
  readonly objTypeLoader?: ObjTypeLoader | null;
  readonly onTake: (groundItemId: string) => void;
}

/**
 * `Take` is guaranteed: an item lying on the floor always offers it, and the cache
 * leaves the slot empty for plenty of ids the player can still pick up.
 */
export function buildGroundItemEntries(ctx: GroundItemMenuContext): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];

  for (const item of ctx.items) {
    let name = 'Item';
    let actions: string[] = [];

    if (ctx.objTypeLoader) {
      try {
        const objType = ctx.objTypeLoader.load(item.itemId);
        name = resolveEquipmentItemName(item.itemId, objType.name);
        actions = objType.groundActions.filter((action): action is string => action !== undefined && action !== null);
      } catch (error) {
        if (!(error instanceof Error)) {
          throw error;
        }
        log.debug('UI', `Failed to load ground item type ${item.itemId}`, error);
      }
    }

    if (!actions.some((action) => action.toLowerCase() === 'take')) {
      actions = ['Take', ...actions];
    }

    for (const action of actions) {
      const isTake = action.toLowerCase() === 'take';
      entries.push({
        action,
        target: name,
        targetColor: TARGET_COLORS.item,
        onClick: isTake ? () => ctx.onTake(item.groundItemId) : undefined,
        clickType: isTake ? ('red' as const) : undefined,
      });
    }

    entries.push({ action: 'Examine', target: name, targetColor: TARGET_COLORS.item });
  }

  return entries;
}

/** A menu entry Menu Entry Swapper can move; see `orderBySwaps`. */
interface SwappableEntry extends ContextMenuEntry {
  readonly swapTarget?: MenuSwapTarget;
}

const SWAP_ACTIONS: Readonly<Record<MenuEntrySwapMode, string>> = {
  left: 'Swap left-click',
  shift: 'Swap shift-click',
};

/**
 * The entries that set the swaps of the thing `about` belongs to: a submenu per click, listing every
 * option that is neither that click's default nor already its swap, then Reset when it has one.
 */
function buildSwapEntries(
  about: SwappableEntry,
  options: readonly string[],
  defaults: Readonly<Record<MenuEntrySwapMode, string>>,
  context: MenuEntrySwapContext | undefined,
): ContextMenuEntry[] {
  const { swapTarget, target, targetColor } = about;
  if (!context?.offersSwaps || !swapTarget) return [];
  return MENU_ENTRY_SWAP_MODES.flatMap((mode) => {
    const current = getMenuEntrySwap(context.swaps, mode, swapTarget);
    const submenu: ContextMenuEntry[] = [...new Set(options)]
      .filter((option) => option !== defaults[mode] && option !== current)
      .map((option) => ({ action: option, onClick: () => context.onSwap(mode, swapTarget, option) }));
    if (current !== undefined) {
      submenu.push({ action: 'Reset', onClick: () => context.onSwap(mode, swapTarget, null) });
    }
    return submenu.length > 0 ? [{ action: SWAP_ACTIONS[mode], target, targetColor, submenu }] : [];
  });
}

/** The marker contexts are read only by the menu, never by `resolveViewportLeftClickSwap`. */
export interface ViewportMenuInputs {
  tile: Coordinate | null;
  onTileClick?: (coord: Coordinate) => void;
  entityContext?: ViewportEntityContext;
  ray?: Ray3D | null;
  screenPx?: { x: number; y: number };
  onNpcAction?: (coord: Coordinate, action: NpcClickAction) => void;
  onNpcActionByTarget?: (actorId: string, position: Coordinate, action: NpcClickAction) => void;
  groundItemContext?: GroundItemMenuContext;
  customMenuSwaps?: readonly CustomMenuSwap[];
  menuEntrySwaps?: MenuEntrySwapContext;
  tileMarkerContext?: TileMarkerContext;
  lineMarkerContext?: LineMarkerContext;
  npcHighlightContext?: NpcHighlightMenuContext;
  groundObjectContext?: GroundObjectMenuContext;
}

/** A world menu entry; one for an NPC's own option (`npcOwnOption`) also says which NPC offers it. */
interface ViewportMenuEntry extends SwappableEntry {
  readonly ownOptionActorId?: string;
}

interface ViewportMenuParts {
  /** The options and Walk here, in Menu Entry Swapper's order. */
  ordered: readonly ViewportMenuEntry[];
  /** In `ordered` even off the map, where it is not listed: what sinks below it still must not be the click. */
  walkHere: ViewportMenuEntry;
  examines: ContextMenuEntry[];
  /** The listed entry a Custom Menu Swaps rule promotes, which trades places with the top one. */
  promoted: ViewportMenuEntry | undefined;
  /** What the click takes when either plugin decides it; see `resolveViewportLeftClickSwap`. */
  click: ViewportMenuEntry | undefined;
}

export type ViewportRightClickResolution =
  | { readonly kind: 'menu'; readonly content: ContextMenuContent }
  | { readonly kind: 'camera-drag' }
  | { readonly kind: 'none' };

function buildViewportMenuParts(inputs: ViewportMenuInputs): ViewportMenuParts {
  const {
    tile,
    onTileClick,
    entityContext,
    ray,
    screenPx,
    onNpcAction,
    onNpcActionByTarget,
    groundItemContext,
    npcHighlightContext,
    customMenuSwaps,
    menuEntrySwaps,
  } = inputs;
  const found: ViewportMenuEntry[] = [];

  if (entityContext) {
    found.push(
      ...buildNpcEntriesForRay(
        ray ?? null,
        tile,
        entityContext,
        screenPx,
        onTileClick,
        onNpcAction,
        npcHighlightContext,
        onNpcActionByTarget,
      ),
      ...buildLocEntriesForRay(ray ?? null, tile, entityContext, onTileClick),
    );
  }

  if (groundItemContext && groundItemContext.items.length > 0) {
    found.push(...buildGroundItemEntries(groundItemContext));
  }

  const actions = found.filter(({ action }) => action !== 'Examine');
  const examines = found
    .filter(({ action }) => action === 'Examine')
    .flatMap((examine) => {
      const own = actions.filter(({ swapTarget }) => swapTarget === examine.swapTarget).map(({ action }) => action);
      const options = [...own, WALK_HERE];
      return [examine, ...buildSwapEntries(examine, options, { left: options[0], shift: WALK_HERE }, menuEntrySwaps)];
    });

  const walkHere: ViewportMenuEntry = {
    action: WALK_HERE,
    onClick: tile ? () => onTileClick?.(tile) : undefined,
    clickType: 'yellow',
  };
  const { entries: ordered, chosen, swapped } = orderBySwaps([...actions, walkHere], menuEntrySwaps);
  const shift = menuEntrySwaps?.mode === 'shift';

  // Custom Menu Swaps changes only the plain left click, so a menu showing a swapped Shift-click keeps it on top.
  const listed = tile ? ordered : ordered.filter((entry) => entry !== walkHere);
  const rules = shift && chosen.length > 0 ? [] : (customMenuSwaps ?? []);
  const promoted = listed[findCustomMenuSwapIndex(listed, rules)];

  return {
    ordered,
    walkHere,
    examines,
    promoted,
    click: shift ? chosen[0] : (promoted ?? (swapped ? ordered[0] : undefined)),
  };
}

/**
 * What a left click takes where Menu Entry Swapper or a Custom Menu Swaps rule decides it, or null
 * where neither does. A plain click takes the top of the menu. A Shift-click takes only an option
 * chosen for it, and otherwise walks. A rule naming what already leads the menu resolves here too, so
 * the click follows the menu rather than falling back to a priority order that differs from it.
 */
export function resolveViewportLeftClickSwap(
  inputs: ViewportMenuInputs,
): { kind: 'walk' | 'action'; entry: ViewportMenuEntry } | null {
  const { walkHere, click } = buildViewportMenuParts(inputs);
  return click ? { kind: click === walkHere ? 'walk' : 'action', entry: click } : null;
}

function assembleViewportContextMenu(
  inputs: ViewportMenuInputs,
  parts: ViewportMenuParts,
): { readonly content: ContextMenuContent | null; readonly hasActionEntries: boolean } {
  const { tile, tileMarkerContext, lineMarkerContext, groundObjectContext } = inputs;
  const { ordered, walkHere, examines, promoted } = parts;
  const hasActions = ordered.some((entry) => entry !== walkHere);

  const markerEntries: ContextMenuEntry[] = [];
  if (tile && tileMarkerContext?.shiftKey) {
    const isMarked = tileMarkerContext.hasMarker(tile);
    if (isMarked) {
      markerEntries.push(
        {
          action: 'Unmark',
          target: 'tile',
          targetColor: TARGET_COLORS.loc,
          onClick: () => tileMarkerContext.callbacks.onUnmark(tile),
        },
        {
          action: 'Label',
          target: 'tile',
          targetColor: TARGET_COLORS.loc,
          onClick: () => tileMarkerContext.callbacks.onLabel(tile),
        },
        {
          action: 'Color',
          target: 'tile',
          targetColor: TARGET_COLORS.loc,
          onClick: () => tileMarkerContext.callbacks.onColor(tile),
        },
      );
    } else {
      markerEntries.push({
        action: 'Mark',
        target: 'tile',
        targetColor: TARGET_COLORS.loc,
        onClick: () => tileMarkerContext.callbacks.onMark(tile),
      });
    }
  }

  const lineEntries: ContextMenuEntry[] = [];
  if (lineMarkerContext?.shiftKey && lineMarkerContext.edge) {
    const edge = lineMarkerContext.edge;
    const isMarked = lineMarkerContext.hasEdge(edge);
    const edgeLabel = EDGE_LABELS[edge.edge];
    if (isMarked) {
      lineEntries.push(
        {
          action: 'Unmark',
          target: `${edgeLabel} line`,
          targetColor: TARGET_COLORS.loc,
          onClick: () => lineMarkerContext.callbacks.onUnmark(edge),
        },
        {
          action: 'Label',
          target: `${edgeLabel} line`,
          targetColor: TARGET_COLORS.loc,
          onClick: () => lineMarkerContext.callbacks.onLabel(edge),
        },
        {
          action: 'Color',
          target: `${edgeLabel} line`,
          targetColor: TARGET_COLORS.loc,
          onClick: () => lineMarkerContext.callbacks.onColor(edge),
        },
      );
    } else {
      lineEntries.push({
        action: 'Mark',
        target: `${edgeLabel} line`,
        targetColor: TARGET_COLORS.loc,
        onClick: () => lineMarkerContext.callbacks.onMark(edge),
      });
    }
  }

  const groundObjectEntries: ContextMenuEntry[] =
    tile && groundObjectContext
      ? groundObjectContext.objectsAt(tile).map(({ locId, name, hidden }) => ({
          action: hidden ? 'Unhide' : 'Hide',
          target: name,
          targetColor: TARGET_COLORS.loc,
          onClick: () => groundObjectContext.onToggle(locId),
        }))
      : [];

  if (!tile && !hasActions && examines.length === 0 && markerEntries.length === 0 && lineEntries.length === 0)
    return { content: null, hasActionEntries: false };

  const walkIndex = ordered.indexOf(walkHere);
  const entries: ContextMenuEntry[] = [
    ...ordered.slice(0, walkIndex),
    ...markerEntries,
    ...lineEntries,
    ...groundObjectEntries,
    ...(tile ? [walkHere] : []),
    ...ordered.slice(walkIndex + 1),
    ...examines,
    { action: 'Cancel' },
  ];

  // Exchange inside the assembled menu, not inside the clickable block on its own: the
  // marker entries sit between the actions and Walk here, so swapping a shorter list and
  // re-appending them afterwards moved markers below an entry they had been above.
  if (promoted) {
    const top = entries.findIndex((entry) => ordered.includes(entry));
    const from = entries.indexOf(promoted);
    [entries[top], entries[from]] = [entries[from], entries[top]];
  }

  return {
    content: { entries },
    hasActionEntries:
      hasActions || markerEntries.length > 0 || lineEntries.length > 0 || groundObjectEntries.length > 0,
  };
}

export function buildViewportContextMenu(inputs: ViewportMenuInputs): ContextMenuContent | null {
  return assembleViewportContextMenu(inputs, buildViewportMenuParts(inputs)).content;
}

export function resolveViewportRightClick(
  inputs: ViewportMenuInputs,
  rightClickMovesCamera: boolean,
): ViewportRightClickResolution {
  const { content, hasActionEntries } = assembleViewportContextMenu(inputs, buildViewportMenuParts(inputs));
  if (!rightClickMovesCamera) {
    return content ? { kind: 'menu', content } : { kind: 'none' };
  }
  return content && hasActionEntries ? { kind: 'menu', content } : { kind: 'camera-drag' };
}

export function isTileOnNpc(tile: Coordinate, npcPos: Coordinate, npcSize: number): boolean {
  const [tx, ty] = tile;
  const [nx, ny] = npcPos;
  return tx >= nx && tx < nx + npcSize && ty >= ny && ty < ny + npcSize;
}

export function findInteractiveLocAtTile(tile: Coordinate, locs: LocWithType[]): LocType | null {
  const [tx, ty] = tile;
  for (const { location, locType } of locs) {
    if (location.level !== 0) continue;
    if (!locType.isInteractive) continue;
    if (locType.name === 'null') continue;
    if (!locType.actions.some((a): a is string => a !== undefined && a !== null)) continue;

    const locX = location.localX;
    const locY = location.localY;
    const rotation = location.rotation;
    const effectiveSizeX = rotation === 1 || rotation === 3 ? locType.sizeY : locType.sizeX;
    const effectiveSizeY = rotation === 1 || rotation === 3 ? locType.sizeX : locType.sizeY;

    if (tx >= locX && tx < locX + effectiveSizeX && ty >= locY && ty < locY + effectiveSizeY) {
      return locType;
    }
  }
  return null;
}

function buildNpcEntriesForRay(
  ray: Ray3D | null,
  tile: Coordinate | null,
  ctx: ViewportEntityContext,
  screenPx?: { x: number; y: number },
  onTileClick?: (coord: Coordinate) => void,
  onNpcAction?: (coord: Coordinate, action: NpcClickAction) => void,
  npcHighlightContext?: NpcHighlightMenuContext,
  onNpcActionByTarget?: (actorId: string, position: Coordinate, action: NpcClickAction) => void,
): ViewportMenuEntry[] {
  const pickNpcs = ctx.pickNpcs;
  const npcTypeLoader = ctx.npcTypeLoader;
  if (ray && screenPx && pickNpcs) {
    const entries: ViewportMenuEntry[] = [];

    for (const picked of pickNpcs(ray, screenPx)) {
      const ownOption = ctx.npcOwnOption?.(picked.actorId);
      if (ownOption) {
        const take = ctx.onNpcOwnOption;
        const { action, target } = ownOption;
        entries.push(
          {
            action,
            target,
            targetColor: TARGET_COLORS.npc,
            onClick: take ? () => take(picked.actorId, picked.position) : undefined,
            clickType: take ? ('red' as const) : undefined,
            ownOptionActorId: picked.actorId,
          },
          { action: 'Examine', target, targetColor: TARGET_COLORS.npc },
        );
        continue;
      }
      if (!npcTypeLoader) continue;

      let npcType: NpcType;
      try {
        npcType = npcTypeLoader.load(picked.npcTypeId);
      } catch (error) {
        if (!(error instanceof Error)) {
          throw error;
        }
        log.debug('UI', `Failed to load picked NPC type ${picked.npcTypeId}`, error);
        continue;
      }

      const clickHandler = onNpcActionByTarget
        ? (_coord: Coordinate, action: NpcClickAction) => onNpcActionByTarget(picked.actorId, picked.position, action)
        : onNpcAction;
      const isAttackTarget = ctx.attackTargetActorId === picked.actorId;
      const targetColor = ctx.npcMenuColor?.(picked.npcTypeId, picked.actorId) ?? TARGET_COLORS.npc;
      entries.push(
        ...buildNpcContextEntries(npcType, targetColor, picked.position, onTileClick, clickHandler, isAttackTarget),
      );
      const highlightEntry = buildNpcHighlightEntry(npcType, picked.npcTypeId, targetColor, npcHighlightContext);
      if (highlightEntry) entries.push(highlightEntry);
    }

    // Ray path is authoritative: a miss is a miss (matches OSRS + left-click);
    // never fall through to the coarse footprint-tile test below.
    return entries;
  }

  // No ray (2D / canvas2d mode): coarse primary-NPC footprint-tile test.
  if (tile && ctx.npcPosition && ctx.npcSize && ctx.npcTypeLoader && ctx.npcId !== undefined) {
    if (isTileOnNpc(tile, ctx.npcPosition, ctx.npcSize)) {
      try {
        const npcType = ctx.npcTypeLoader.load(ctx.npcId);
        const isAttackTarget = ctx.npcActorId !== undefined && ctx.attackTargetActorId === ctx.npcActorId;
        const targetColor = ctx.npcMenuColor?.(ctx.npcId, ctx.npcActorId) ?? TARGET_COLORS.npc;
        const entries = buildNpcContextEntries(
          npcType,
          targetColor,
          ctx.npcPosition,
          onTileClick,
          onNpcAction,
          isAttackTarget,
        );
        const highlightEntry = buildNpcHighlightEntry(npcType, ctx.npcId, targetColor, npcHighlightContext);
        if (highlightEntry) entries.push(highlightEntry);
        return entries;
      } catch (error) {
        if (!(error instanceof Error)) {
          throw error;
        }
        log.debug('UI', `Failed to load NPC type ${ctx.npcId}`, error);
      }
    }
  }

  return [];
}

function buildNpcContextEntries(
  npcType: NpcType,
  targetColor: string,
  npcPosition?: Coordinate,
  onTileClick?: (coord: Coordinate) => void,
  onNpcAction?: (coord: Coordinate, action: NpcClickAction) => void,
  /** Marks the NPC the player is already attacking, so stacked NPCs stay distinguishable. */
  isAttackTarget = false,
): SwappableEntry[] {
  const entries: SwappableEntry[] = [];
  const swapTarget: MenuSwapTarget = { kind: 'npc', id: npcType.id };
  const { name, color } = npcNameAndColor(npcType.name || 'NPC', targetColor);
  const levelSuffix = npcType.combatLevel > 0 ? `  (level-${npcType.combatLevel})` : '';
  const target = `${isAttackTarget ? '*' : ''}${name}${levelSuffix}`;

  for (const action of npcType.actions) {
    if (action === undefined || action === null) continue;
    let onClick: (() => void) | undefined;
    if (npcPosition && isNpcClickAction(action)) {
      if (onNpcAction) onClick = () => onNpcAction(npcPosition, action);
      else if (action === 'Attack' && onTileClick) onClick = () => onTileClick(npcPosition);
    }
    entries.push({ action, target, targetColor: color, onClick, clickType: onClick ? 'red' : undefined, swapTarget });
  }

  entries.push({
    action: 'Examine',
    target,
    targetColor: color,
    swapTarget,
  });

  return entries;
}

function buildNpcHighlightEntry(
  npcType: NpcType,
  npcTypeId: number,
  targetColor: string,
  npcHighlightContext?: NpcHighlightMenuContext,
): ContextMenuEntry | null {
  if (!npcHighlightContext?.shiftKey) return null;

  const { name, color } = npcNameAndColor(npcType.name || 'NPC', targetColor);
  const levelSuffix = npcType.combatLevel > 0 ? `  (level-${npcType.combatLevel})` : '';
  const target = name + levelSuffix;

  const modes: Array<{ mode: NpcHighlightMode; label: string }> = [
    { mode: 'trueTile', label: 'True Tile' },
    { mode: 'swTile', label: 'SW Tile' },
    { mode: 'clickbox', label: 'Clickbox' },
  ];

  return {
    action: 'Tag',
    target,
    targetColor: color,
    submenu: modes.flatMap(({ mode, label }) => {
      const highlighted = npcHighlightContext.isHighlighted(npcTypeId, mode);
      const currentColor = npcHighlightContext.getHighlightColor(npcTypeId, mode);

      const entries: ContextMenuEntry[] = [
        {
          action: highlighted ? 'Untag' : 'Tag',
          target: label,
          targetColor: TARGET_COLORS.npc,
          onClick: () => npcHighlightContext.onToggleHighlight(name, npcTypeId, mode),
        },
      ];

      const openColorPicker = npcHighlightContext.onOpenColorPicker;
      if (highlighted && currentColor && openColorPicker) {
        entries.push({
          action: 'swatch',
          targetColor: currentColor,
          onClick: () => openColorPicker(name, npcTypeId, mode, currentColor),
        });
      }

      return entries;
    }),
  };
}

function buildLocEntriesForRay(
  ray: Ray3D | null,
  tile: Coordinate | null,
  ctx: ViewportEntityContext,
  onTileClick?: (coord: Coordinate) => void,
): SwappableEntry[] {
  const entries: SwappableEntry[] = [];

  // An object the encounter lets the player use: its option walks the player to it and uses it.
  const interaction = ray
    ? rayFindLocInteraction(ray, ctx.locInteractions, ctx.locGroundZ)
    : tile
      ? tileFindLocInteraction(tile, ctx.locInteractions)
      : null;
  if (interaction) {
    const { key, locId, name, option } = interaction;
    const use = ctx.onLocInteraction;
    const swapTarget: MenuSwapTarget = { kind: 'object', id: locId };
    entries.push(
      {
        action: option,
        target: name,
        targetColor: TARGET_COLORS.loc,
        onClick: use ? () => use(key) : undefined,
        clickType: use ? ('red' as const) : undefined,
        swapTarget,
      },
      { action: 'Examine', target: name, targetColor: TARGET_COLORS.loc, swapTarget },
    );
  }

  const ownedLocPositions =
    ctx.locInteractions && ctx.locInteractions.length > 0
      ? new Set(ctx.locInteractions.map(({ position: [x, y] }) => `${x},${y}`))
      : null;

  for (const locWithType of ctx.locs ?? []) {
    const { location, locType } = locWithType;
    if (location.level !== 0) continue;
    if (!locType.isInteractive) continue;

    const locX = location.localX;
    const locY = location.localY;
    // Any object declared in `locInteractions` owns its anchor tile exclusively, never falling back
    // to the raw cache loc's actions.
    if (ownedLocPositions?.has(`${locX},${locY}`)) continue;
    const rotation = location.rotation;
    const effectiveSizeX = rotation === 1 || rotation === 3 ? locType.sizeY : locType.sizeX;
    const effectiveSizeY = rotation === 1 || rotation === 3 ? locType.sizeX : locType.sizeY;

    let hit: boolean;
    if (ray) {
      const groundZ = ctx.locGroundZ?.(locX + effectiveSizeX / 2, locY + effectiveSizeY / 2) ?? 0;
      hit = rayIntersectsAABB(
        ray,
        locX,
        locY,
        groundZ + AABB_FLOOR_OFFSET,
        locX + effectiveSizeX,
        locY + effectiveSizeY,
        groundZ + LOC_AABB_HEIGHT,
      );
    } else if (tile) {
      const [tx, ty] = tile;
      hit = tx >= locX && tx < locX + effectiveSizeX && ty >= locY && ty < locY + effectiveSizeY;
    } else {
      hit = false;
    }

    if (hit) {
      const locCoord: Coordinate = [locX, locY];
      entries.push(...buildLocContextEntries(locType, locCoord, onTileClick));
    }
  }

  return entries;
}

function buildLocContextEntries(
  locType: LocType,
  locCoord?: Coordinate,
  onTileClick?: (coord: Coordinate) => void,
): SwappableEntry[] {
  const entries: SwappableEntry[] = [];
  const name = locType.name || 'Object';
  const swapTarget: MenuSwapTarget = { kind: 'object', id: locType.id };

  if (name === 'null') return entries;

  for (const action of locType.actions) {
    if (action === undefined || action === null) continue;
    entries.push({
      action,
      target: name,
      targetColor: TARGET_COLORS.loc,
      onClick: locCoord && onTileClick ? () => onTileClick(locCoord) : undefined,
      clickType: locCoord && onTileClick ? ('red' as const) : undefined,
      swapTarget,
    });
  }

  entries.push({
    action: 'Examine',
    target: name,
    targetColor: TARGET_COLORS.loc,
    swapTarget,
  });

  return entries;
}

export interface InventoryMenuCallbacks {
  onUseItem?: (index: number, option?: ItemActionOption) => void;
  onEquipFromInventory?: (index: number) => void;
  onDropItem?: (index: number) => void;
}

function loadObjType(itemId: number, objTypeLoader: ObjTypeLoader | undefined): ObjType | undefined {
  try {
    return objTypeLoader?.load(itemId);
  } catch {
    return undefined;
  }
}

/** What each inventory option does, from the menu, a click or a swap alike. Undefined: nothing, in this simulator. */
function inventoryOptionHandler(
  itemId: number,
  index: number,
  option: string,
  defaultOption: string,
  callbacks: InventoryMenuCallbacks,
): (() => void) | undefined {
  // The left click of an item with a use effect takes it whatever its op is called ("Feel", "Crush").
  if (option === defaultOption && ITEM_ACTIONS[itemId]) return () => callbacks.onUseItem?.(index);
  if (isEquipInventoryAction(option)) return () => callbacks.onEquipFromInventory?.(index);
  switch (option) {
    case 'Eat':
    case 'Drink':
    case 'Invigorate':
    case 'Activate':
      return () => callbacks.onUseItem?.(index);
    case 'Guzzle':
      return () => callbacks.onUseItem?.(index, 'guzzle');
    case 'Drop':
      return () => callbacks.onDropItem?.(index);
    default:
      return undefined;
  }
}

/** An inventory item's options in menu order, and the one each click takes with no swap set. */
function inventoryOptions(
  itemId: number,
  index: number,
  item: Partial<Pick<ObjType, 'name'>> & Pick<ObjType, 'inventoryActions'>,
  callbacks: InventoryMenuCallbacks,
): { entries: SwappableEntry[]; defaults: Record<MenuEntrySwapMode, string> } {
  const left = resolveDefaultInventoryAction(itemId, item.inventoryActions) ?? 'Use';
  const options = resolveInventoryActions(itemId, item.inventoryActions).filter(
    (action): action is string => action !== undefined && action !== null,
  );
  // Use and Drop are client-side ops in OSRS: no item has to carry them in `inventoryActions`.
  for (const option of ['Use', 'Drop']) if (!options.includes(option)) options.push(option);

  const target = resolveEquipmentItemName(itemId, item.name);
  const swapTarget: MenuSwapTarget = { kind: 'item', id: getItemVariantGroupId(itemId) };
  return {
    entries: options.map((action) => ({
      action,
      target,
      onClick: inventoryOptionHandler(itemId, index, action, left, callbacks),
      swapTarget,
    })),
    defaults: { left, shift: 'Drop' },
  };
}

/** The option a click on an inventory item takes, which its hover text names. */
export function resolveInventoryClick(
  itemId: number,
  index: number,
  objTypeLoader: ObjTypeLoader | undefined,
  callbacks: InventoryMenuCallbacks,
  shift: boolean,
  menuEntrySwaps?: MenuEntrySwapControls,
): ContextMenuEntry {
  // With no cache at all (the UI harness), an item that is not used is worn. One that fails to load does nothing.
  const noCacheActions = objTypeLoader || ITEM_ACTIONS[itemId] ? [] : ['Wear'];
  const item = loadObjType(itemId, objTypeLoader) ?? { inventoryActions: noCacheActions };
  const { entries, defaults } = inventoryOptions(itemId, index, item, callbacks);
  const { chosen } = orderBySwaps(entries, menuEntrySwapContext(menuEntrySwaps, shift));
  const byDefault = defaults[shift ? 'shift' : 'left'];
  return chosen[0] ?? entries.find(({ action }) => action === byDefault) ?? entries[0];
}

export function buildInventoryContextMenu(
  itemId: number,
  index: number,
  objTypeLoader: ObjTypeLoader | undefined,
  callbacks: InventoryMenuCallbacks,
  tagContext?: InventoryTagMenuContext,
  menuEntrySwaps?: MenuEntrySwapContext,
): ContextMenuContent | null {
  const objType = loadObjType(itemId, objTypeLoader);
  if (!objType) return null;

  const { entries, defaults } = inventoryOptions(itemId, index, objType, callbacks);
  const [first] = entries;
  const options = entries.map(({ action }) => action);
  const tagEntry = tagContext ? buildInventoryTagSubmenu(itemId, first.target ?? '', tagContext) : null;
  return {
    entries: [
      ...orderBySwaps(entries, menuEntrySwaps).entries,
      ...buildSwapEntries({ ...first, targetColor: TARGET_COLORS.item }, options, defaults, menuEntrySwaps),
      ...(tagEntry ? [tagEntry] : []),
      { action: 'Cancel' },
    ],
  };
}

export interface EquipmentMenuCallbacks {
  onUnequipSlot?: (slot: string) => void;
}

export function buildEquipmentContextMenu(
  itemId: number,
  slot: string,
  objTypeLoader: ObjTypeLoader | undefined,
  callbacks: EquipmentMenuCallbacks,
): ContextMenuContent | null {
  if (!objTypeLoader) return null;

  try {
    const objType = objTypeLoader.load(itemId);
    const name = resolveEquipmentItemName(itemId, objType.name);

    const entries: ContextMenuEntry[] = [
      {
        action: 'Remove',
        target: name,
        onClick: () => callbacks.onUnequipSlot?.(slot),
      },
      { action: 'Examine', target: name },
      { action: 'Cancel' },
    ];

    return { entries };
  } catch {
    return null;
  }
}

export interface PrayerMenuCallbacks {
  onToggle?: () => void;
}

export function buildPrayerContextMenu(
  label: string,
  isActive: boolean,
  callbacks: PrayerMenuCallbacks,
): ContextMenuContent {
  const action = isActive ? 'Deactivate' : 'Activate';
  return {
    entries: [{ action, target: label, onClick: callbacks.onToggle }, { action: 'Cancel' }],
  };
}

export function buildSpellContextMenu(label: string, onCast?: () => void, action = 'Cast'): ContextMenuContent {
  return {
    entries: [{ action, target: label, onClick: onCast }, { action: 'Cancel' }],
  };
}

/** The books a Spellbook Swap cast can open, each its own option. `onChoose` absent: the spell cannot be cast now. */
export interface SpellbookSwapChoice {
  readonly label: string;
  readonly onChoose?: () => void;
}

/** The chooser a click on Spellbook Swap opens, and, with `onToggleHidden`, the spell's own menu while reordering. */
export function buildSpellbookSwapMenu(
  label: string,
  choices: readonly SpellbookSwapChoice[],
  reorder?: { readonly isHidden: boolean; readonly onToggleHidden: () => void },
): ContextMenuContent {
  return {
    entries: [
      ...choices.map((choice) => ({ action: choice.label, target: label, onClick: choice.onChoose })),
      ...(reorder
        ? [{ action: reorder.isHidden ? 'Unhide' : 'Hide', target: label, onClick: reorder.onToggleHidden }]
        : []),
      { action: 'Cancel' },
    ],
  };
}

export function buildRunOrbContextMenu(isEnabled: boolean, onToggle: () => void): ContextMenuContent {
  return {
    entries: [
      {
        action: 'Toggle Run',
        target: isEnabled ? '(on)' : '(off)',
        onClick: onToggle,
      },
      { action: 'Cancel' },
    ],
  };
}

export function buildSpecialOrbContextMenu(isActive: boolean, onToggle: () => void): ContextMenuContent {
  return {
    entries: [
      {
        action: isActive ? 'Turn Off' : 'Use',
        target: 'Special Attack',
        onClick: onToggle,
      },
      { action: 'Cancel' },
    ],
  };
}

export interface QuickPrayerOrbCallbacks {
  onToggle?: () => void;
  onSetup?: () => void;
}

const QUICK_PRAYER_ORB: MenuSwapTarget = { kind: 'orb', id: 'quick-prayers' };

/** The quick-prayer orb's two options; the first is what a click takes, and what its hover text names. */
export function quickPrayerOrbOptions(
  isActive: boolean,
  callbacks: QuickPrayerOrbCallbacks,
  menuEntrySwaps: MenuEntrySwapContext | undefined,
): readonly ContextMenuEntry[] {
  const about = { target: 'Quick-prayers', swapTarget: QUICK_PRAYER_ORB };
  return orderBySwaps<SwappableEntry>(
    [
      { ...about, action: isActive ? 'Deactivate' : 'Activate', onClick: callbacks.onToggle },
      { ...about, action: 'Setup', onClick: callbacks.onSetup },
    ],
    menuEntrySwaps,
  ).entries;
}

export function buildPrayerOrbContextMenu(
  isActive: boolean,
  callbacks: QuickPrayerOrbCallbacks,
  menuEntrySwaps?: MenuEntrySwapContext,
): ContextMenuContent {
  const options = quickPrayerOrbOptions(isActive, callbacks, menuEntrySwaps);
  // Both clicks toggle by default, so only Setup is ever a swap: the toggle's changing label is never stored.
  const toggle = isActive ? 'Deactivate' : 'Activate';
  return {
    entries: [
      ...options,
      ...buildSwapEntries(options[0], ['Setup'], { left: toggle, shift: toggle }, menuEntrySwaps),
      { action: 'Cancel' },
    ],
  };
}

export function buildPrayerReorderContextMenu(
  label: string,
  isActive: boolean,
  isHidden: boolean,
  callbacks: PrayerMenuCallbacks & { onToggleHidden?: () => void },
): ContextMenuContent {
  const entries: ContextMenuEntry[] = [];
  const action = isActive ? 'Deactivate' : 'Activate';
  entries.push({ action, target: label, onClick: callbacks.onToggle });
  entries.push({
    action: isHidden ? 'Unhide' : 'Hide',
    target: label,
    onClick: callbacks.onToggleHidden,
  });
  entries.push({ action: 'Cancel' });
  return { entries };
}

export function buildSpellReorderContextMenu(
  label: string,
  isHidden: boolean,
  callbacks: { onToggleHidden?: () => void; onCast?: () => void },
): ContextMenuContent {
  const entries: ContextMenuEntry[] = [];
  if (callbacks.onCast) {
    entries.push({ action: 'Cast', target: label, onClick: callbacks.onCast });
  }
  entries.push({
    action: isHidden ? 'Unhide' : 'Hide',
    target: label,
    onClick: callbacks.onToggleHidden,
  });
  entries.push({ action: 'Cancel' });
  return { entries };
}

export function buildTabReorderToggleMenu(
  tabLabel: string,
  isReordering: boolean,
  onToggle: () => void,
): ContextMenuContent {
  return {
    entries: [
      {
        action: isReordering ? 'Disable' : 'Enable',
        target: `${tabLabel} reordering`,
        onClick: onToggle,
      },
      { action: 'Cancel' },
    ],
  };
}
