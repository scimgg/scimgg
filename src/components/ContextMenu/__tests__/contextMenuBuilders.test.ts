import { describe, expect, it, vi } from 'vitest';
import type { LocWithType } from '../../../cache/CacheManager';
import type { CacheInfo } from '../../../rs/cache/CacheInfo';
import { LocModelType } from '../../../rs/config/loctype/LocModelType';
import type { LocType } from '../../../rs/config/loctype/LocType';
import { NpcType } from '../../../rs/config/npctype/NpcType';
import type { NpcTypeLoader } from '../../../rs/config/npctype/NpcTypeLoader';
import { ObjType } from '../../../rs/config/objtype/ObjType';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { parseCustomMenuSwaps } from '../../../types/customMenuSwaps';
import type { TileEdgeRef } from '../../../types/lineMarkers';
import {
  type MenuEntrySwapMode,
  type MenuEntrySwaps,
  type MenuSwapTarget,
  menuEntrySwapContext,
  NO_MENU_ENTRY_SWAPS,
  setMenuEntrySwap,
  WALK_HERE,
} from '../../../types/menuEntrySwaps';
import type { Coordinate } from '../../../types/simulation';
import {
  buildEquipmentContextMenu,
  buildGroundItemEntries,
  buildInventoryContextMenu,
  buildInventoryTagSubmenu,
  buildViewportContextMenu,
  findGroundObjectsAtTile,
  type InventoryTagMenuContext,
  type LineMarkerContext,
  type NpcHighlightMenuContext,
  type PickedNpc,
  type Ray3D,
  rayFindInteractiveLoc,
  rayFindInteractiveLocWithCoord,
  rayFindLocInteraction,
  resolveInventoryClick,
  resolveViewportLeftClickSwap,
  resolveViewportRightClick,
  type TileMarkerContext,
  type ViewportEntityContext,
} from '../contextMenuBuilders';

const TILE: Coordinate = [30, 32];

function actions(content: ReturnType<typeof buildViewportContextMenu>): string[] {
  return (content?.entries ?? []).map((entry) => entry.action);
}

function tileMarkerContext(overrides: Partial<TileMarkerContext> = {}): TileMarkerContext {
  return {
    shiftKey: true,
    hasMarker: () => false,
    callbacks: { onMark: vi.fn(), onUnmark: vi.fn(), onLabel: vi.fn(), onColor: vi.fn() },
    ...overrides,
  };
}

function lineMarkerContext(overrides: Partial<LineMarkerContext> = {}): LineMarkerContext {
  const edge: TileEdgeRef = { x: 30, y: 32, edge: 'south' };
  return {
    shiftKey: true,
    edge,
    hasEdge: () => false,
    callbacks: { onMark: vi.fn(), onUnmark: vi.fn(), onLabel: vi.fn(), onColor: vi.fn() },
    ...overrides,
  };
}

// Coverage for the plugin-enabled gate: when a marker plugin is off,
// the Grid bridge supplies no marker context, so the builder must not surface a
// "Mark" entry — matching how shiftKey gates it.
describe('buildViewportContextMenu — tile marker gating', () => {
  it('omits the Mark entry when no tile-marker context is supplied (plugin disabled)', () => {
    const content = buildViewportContextMenu({ tile: TILE });
    expect(actions(content)).not.toContain('Mark');
    expect(actions(content)).toContain('Walk here');
  });

  it('adds a Mark entry when the plugin is enabled and the tile is unmarked', () => {
    const content = buildViewportContextMenu({
      tile: TILE,
      tileMarkerContext: tileMarkerContext({ hasMarker: () => false }),
    });
    const entry = content?.entries.find((candidate) => candidate.action === 'Mark');
    expect(entry).toBeDefined();
    expect(entry?.target).toBe('tile');
  });

  it('adds Unmark/Label/Color (not Mark) when the tile is already marked', () => {
    const content = buildViewportContextMenu({
      tile: TILE,
      tileMarkerContext: tileMarkerContext({ hasMarker: () => true }),
    });
    const acts = actions(content);
    expect(acts).toEqual(expect.arrayContaining(['Unmark', 'Label', 'Color']));
    expect(acts).not.toContain('Mark');
  });

  it('omits the Mark entry when shiftKey is false even if a context is supplied', () => {
    const content = buildViewportContextMenu({
      tile: TILE,
      tileMarkerContext: tileMarkerContext({ shiftKey: false }),
    });
    expect(actions(content)).not.toContain('Mark');
  });
});

describe('buildViewportContextMenu — Ground Object Hider', () => {
  const loc = (id: number, x: number, y: number, type = 22, locType: object = {}) =>
    ({
      location: { id, localX: x, localY: y, level: 0, type, rotation: 1 },
      locType: { name: 'null', actions: [], mapFunctionId: -1, sizeX: 1, sizeY: 1, ...locType },
    }) as unknown as LocWithType;
  const none = { all: false, ids: new Set<number>() };

  it("finds the tile's ground objects by turned footprint, once each, and no scenery", () => {
    const locs = [
      loc(1, 30, 32),
      loc(1, 30, 32),
      loc(2, 29, 32, 22, { sizeY: 2, name: 'Tendril' }),
      loc(3, 30, 32, 10),
      loc(4, 31, 32),
    ];
    expect(findGroundObjectsAtTile(TILE, locs, [], none)).toEqual([
      { locId: 1, name: 'ground object', hidden: false },
      { locId: 2, name: 'Tendril', hidden: false },
    ]);
  });

  it('offers a listed object to unhide, and none that only Hide All hides', () => {
    const hidden = { all: true, ids: new Set([1]) };
    expect(findGroundObjectsAtTile(TILE, [loc(1, 30, 32), loc(2, 30, 32)], [1], hidden)).toEqual([
      { locId: 1, name: 'ground object', hidden: true },
    ]);
  });

  it('adds Hide or Unhide to the menu, and neither without the plugin', () => {
    const onToggle = vi.fn();
    const objectsAt = () => [
      { locId: 1, name: 'ground object', hidden: false },
      { locId: 2, name: 'Tendril', hidden: true },
    ];
    const content = buildViewportContextMenu({ tile: TILE, groundObjectContext: { objectsAt, onToggle } });
    expect(actions(content)).toEqual(['Hide', 'Unhide', 'Walk here', 'Cancel']);
    content?.entries[1]?.onClick?.();
    expect(onToggle).toHaveBeenCalledWith(2);
    expect(actions(buildViewportContextMenu({ tile: TILE }))).toEqual(['Walk here', 'Cancel']);
  });
});

describe('buildViewportContextMenu — line marker gating', () => {
  it('omits the line Mark entry when no line-marker context is supplied (plugin disabled)', () => {
    const content = buildViewportContextMenu({ tile: TILE });
    expect(actions(content)).not.toContain('Mark');
  });

  it('adds a "Mark <edge> line" entry when the plugin is enabled and the edge is unmarked', () => {
    const content = buildViewportContextMenu({
      tile: TILE,
      lineMarkerContext: lineMarkerContext({ hasEdge: () => false }),
    });
    const entry = content?.entries.find((candidate) => candidate.action === 'Mark');
    expect(entry).toBeDefined();
    expect(entry?.target).toBe('South line');
  });

  it('adds Unmark/Label/Color (not Mark) for an already-marked edge', () => {
    const content = buildViewportContextMenu({
      tile: TILE,
      lineMarkerContext: lineMarkerContext({ hasEdge: () => true }),
    });
    const acts = actions(content);
    expect(acts).toEqual(expect.arrayContaining(['Unmark', 'Label', 'Color']));
    expect(acts).not.toContain('Mark');
  });

  it('omits the line Mark entry when no edge is under the cursor', () => {
    const content = buildViewportContextMenu({
      tile: TILE,
      lineMarkerContext: lineMarkerContext({ edge: null }),
    });
    expect(actions(content)).not.toContain('Mark');
  });
});

// A ray + screenPx + pickNpcs is what puts an NPC's cache options into the menu;
// without all three the builder falls back to the coarse footprint-tile path.
const RAY = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } };
const SCREEN_PX = { x: 100, y: 100 };

const TEST_CACHE_INFO = {
  name: 'test',
  game: 'oldschool',
  environment: 'live',
  revision: 225,
  timestamp: '2025-01-01T00:00:00Z',
  size: 0,
} satisfies CacheInfo;

function npcType(id: number, name: string, combatLevel: number, actions: string[]): NpcType {
  const type = new NpcType(id, TEST_CACHE_INFO);
  type.name = name;
  type.combatLevel = combatLevel;
  type.actions = actions;
  return type;
}

function loaderFor(byId: Record<number, NpcType>): NpcTypeLoader {
  return {
    load: (id: number) => {
      const type = byId[id];
      if (!type) throw new Error(`no test NpcType for ${id}`);
      return type;
    },
    getCount: () => Object.keys(byId).length,
    clearCache: () => {},
  } satisfies NpcTypeLoader;
}

function npcEntityContext(actions: string[]): ViewportEntityContext {
  return {
    npcTypeLoader: loaderFor({ 14176: npcType(14176, 'Yama', 700, actions) }),
    pickNpcs: () => [{ actorId: 'npc-1', npcTypeId: 14176, position: [30, 32] as Coordinate, distance: 1 }],
  };
}

function swapMenu(rules: string, npcActions = ['Attack']) {
  return buildViewportContextMenu({
    tile: TILE,
    onTileClick: vi.fn(),
    entityContext: npcEntityContext(npcActions),
    ray: RAY,
    screenPx: SCREEN_PX,
    customMenuSwaps: parseCustomMenuSwaps(rules),
  });
}

describe('buildViewportContextMenu — custom menu swaps', () => {
  it('leaves the menu order untouched when no rule matches', () => {
    expect(actions(swapMenu('use,*'))).toEqual(['Attack', 'Walk here', 'Examine', 'Cancel']);
  });

  it('promotes a matching entry to the top of the menu', () => {
    expect(actions(swapMenu('walk here'))).toEqual(['Walk here', 'Attack', 'Examine', 'Cancel']);
  });

  it('exchanges rather than reorders, so lower entries keep their slots', () => {
    const acts = actions(swapMenu('attack,*', ['Talk-to', 'Attack']));
    expect(acts).toEqual(['Attack', 'Talk-to', 'Walk here', 'Examine', 'Cancel']);
  });
});

describe('resolveViewportRightClick', () => {
  it('keeps ordinary Walk here menus when right-click camera movement is disabled', () => {
    const resolution = resolveViewportRightClick({ tile: TILE }, false);

    expect(resolution.kind).toBe('menu');
  });

  it('gives actionable entity entries ownership over camera drag', () => {
    const resolution = resolveViewportRightClick(
      {
        tile: TILE,
        entityContext: npcEntityContext(['Attack']),
        ray: RAY,
        screenPx: SCREEN_PX,
      },
      true,
    );

    expect(resolution.kind).toBe('menu');
  });

  it.each([
    ['Walk here only', { tile: TILE }],
    [
      'Examine only',
      {
        tile: null,
        entityContext: npcEntityContext([]),
        ray: RAY,
        screenPx: SCREEN_PX,
      },
    ],
    ['no content', { tile: null }],
  ])('starts camera drag for %s', (_caseName, inputs) => {
    const resolution = resolveViewportRightClick(inputs, true);

    expect(resolution.kind).toBe('camera-drag');
  });

  it('does not let a custom swap make a passive menu actionable', () => {
    const resolution = resolveViewportRightClick(
      {
        tile: TILE,
        customMenuSwaps: parseCustomMenuSwaps('walk here'),
      },
      true,
    );

    expect(resolution.kind).toBe('camera-drag');
  });

  it.each([
    ['tile marker', { tileMarkerContext: tileMarkerContext() }],
    ['line marker', { lineMarkerContext: lineMarkerContext() }],
  ])('gives Shift/Ctrl %s extras ownership over camera drag', (_caseName, extraInputs) => {
    const resolution = resolveViewportRightClick({ tile: TILE, ...extraInputs }, true);

    expect(resolution.kind).toBe('menu');
  });

  it('gives Shift/Ctrl NPC highlight actions ownership over camera drag', () => {
    const resolution = resolveViewportRightClick(
      {
        tile: null,
        entityContext: npcEntityContext([]),
        ray: RAY,
        screenPx: SCREEN_PX,
        npcHighlightContext: {
          shiftKey: true,
          isHighlighted: () => false,
          getHighlightColor: () => undefined,
          onToggleHighlight: vi.fn(),
        },
      },
      true,
    );

    expect(resolution.kind).toBe('menu');
  });
});

describe('resolveViewportLeftClickSwap', () => {
  it('routes Feed on a sleeping NPC to the clicked actor', () => {
    const onNpcActionByTarget = vi.fn();
    const content = buildViewportContextMenu({
      tile: TILE,
      entityContext: npcEntityContext(['Feed']),
      ray: RAY,
      screenPx: SCREEN_PX,
      onNpcActionByTarget,
    });
    const feed = content?.entries.find(({ action }) => action === 'Feed');
    expect(feed?.clickType).toBe('red');
    feed?.onClick?.();
    expect(onNpcActionByTarget).toHaveBeenCalledWith('npc-1', TILE, 'Feed');
    expect(actions(content)).not.toContain('Attack');
  });

  it('routes Douse on an Olm Fire Wall NPC to the clicked actor', () => {
    const onNpcActionByTarget = vi.fn();
    const content = buildViewportContextMenu({
      tile: TILE,
      entityContext: npcEntityContext(['Douse']),
      ray: RAY,
      screenPx: SCREEN_PX,
      onNpcActionByTarget,
    });
    const douse = content?.entries.find(({ action }) => action === 'Douse');
    expect(douse?.clickType).toBe('red');
    douse?.onClick?.();
    expect(onNpcActionByTarget).toHaveBeenCalledWith('npc-1', TILE, 'Douse');
    expect(actions(content)).not.toContain('Attack');
  });

  it('returns nothing when no rule promotes an entry', () => {
    expect(
      resolveViewportLeftClickSwap({
        tile: TILE,
        entityContext: npcEntityContext(['Attack']),
        ray: RAY,
        screenPx: SCREEN_PX,
        customMenuSwaps: parseCustomMenuSwaps('use,*'),
      }),
    ).toBeNull();
  });

  it('reports a promoted Walk here so the click walks instead of attacking', () => {
    expect(
      resolveViewportLeftClickSwap({
        tile: TILE,
        entityContext: npcEntityContext(['Attack']),
        ray: RAY,
        screenPx: SCREEN_PX,
        customMenuSwaps: parseCustomMenuSwaps('walk here'),
      })?.kind,
    ).toBe('walk');
  });

  it('hands back the promoted action with its click handler attached', () => {
    const onNpcActionByTarget = vi.fn();
    const swapped = resolveViewportLeftClickSwap({
      tile: TILE,
      onTileClick: vi.fn(),
      entityContext: npcEntityContext(['Talk-to', 'Attack']),
      ray: RAY,
      screenPx: SCREEN_PX,
      onNpcActionByTarget,
      customMenuSwaps: parseCustomMenuSwaps('attack,*'),
    });
    expect(swapped?.kind).toBe('action');
    expect(swapped?.entry.action).toBe('Attack');
    swapped?.entry.onClick?.();
    expect(onNpcActionByTarget).toHaveBeenCalledWith('npc-1', [30, 32], 'Attack');
  });
});

// The case the plugin exists for: two entities under one cursor, where the one a rule names
// is NOT the nearest. Yama's footprint sits in front of a void flare behind it.
function stackedEntityContext(): ViewportEntityContext {
  return {
    npcTypeLoader: loaderFor({
      14176: npcType(14176, 'Yama', 700, ['Attack']),
      14180: npcType(14180, 'Void flare', 1, ['Attack']),
    }),
    pickNpcs: () => [
      { actorId: 'yama', npcTypeId: 14176, position: [30, 32] as Coordinate, distance: 1 },
      { actorId: 'flare', npcTypeId: 14180, position: [31, 33] as Coordinate, distance: 4 },
    ],
  };
}

describe('resolveViewportLeftClickSwap — an entity behind the nearest one', () => {
  const resolveStacked = (rules: string) =>
    resolveViewportLeftClickSwap({
      tile: TILE,
      entityContext: stackedEntityContext(),
      ray: RAY,
      screenPx: SCREEN_PX,
      onNpcActionByTarget: vi.fn(),
      customMenuSwaps: parseCustomMenuSwaps(rules),
    });

  it('picks the further entity when a rule names it', () => {
    const swapped = resolveStacked('attack,void flare*');
    expect(swapped?.entry.action).toBe('Attack');
    expect(swapped?.entry.target).toContain('Void flare');
  });

  it('routes the click at the further entity, not the nearest one', () => {
    const onNpcActionByTarget = vi.fn();
    resolveViewportLeftClickSwap({
      tile: TILE,
      entityContext: stackedEntityContext(),
      ray: RAY,
      screenPx: SCREEN_PX,
      onNpcActionByTarget,
      customMenuSwaps: parseCustomMenuSwaps('attack,void flare*'),
    })?.entry.onClick?.();
    expect(onNpcActionByTarget).toHaveBeenCalledWith('flare', [31, 33], 'Attack');
  });

  it('still resolves when the rule names what already leads, so the click cannot fall back', () => {
    // Not null: the fallback order in Grid puts ground items above locs while the menu puts
    // locs first, so returning null here let a rule matching the top entry run a different one.
    const swapped = resolveStacked('attack,yama*');
    expect(swapped?.kind).toBe('action');
    expect(swapped?.entry.target).toContain('Yama');
  });

  it('reports nothing when no rule matches any entry under the cursor', () => {
    expect(resolveStacked('use,*')).toBeNull();
  });
});

type Swap = [MenuEntrySwapMode, MenuSwapTarget, string];
const swapsOf = (...swaps: Swap[]): MenuEntrySwaps =>
  swaps.reduce((all, [mode, target, option]) => setMenuEntrySwap(all, mode, target, option), NO_MENU_ENTRY_SWAPS);
/** Each entry as the player reads it, with what its submenu lists. */
const lines = (content: ReturnType<typeof buildViewportContextMenu>) =>
  (content?.entries ?? []).map(({ action, target, submenu }) => {
    const line = target ? `${action} ${target}` : action;
    return submenu ? `${line} > ${submenu.map((entry) => entry.action).join(', ')}` : line;
  });

describe('Menu Entry Swapper in the world menu', () => {
  const YAMA: MenuSwapTarget = { kind: 'npc', id: 14176 };
  const FLARE: MenuSwapTarget = { kind: 'npc', id: 14180 };
  const inputs = (
    swaps: MenuEntrySwaps,
    {
      shift = false,
      offersSwaps = false,
      entityContext = stackedEntityContext(),
      tile = TILE as Coordinate | null,
    } = {},
  ) => ({
    tile,
    entityContext,
    ray: RAY,
    screenPx: SCREEN_PX,
    menuEntrySwaps: menuEntrySwapContext({ swaps, onSwap: vi.fn() }, shift, offersSwaps),
  });
  const click = (...args: Parameters<typeof inputs>) => {
    const resolved = resolveViewportLeftClickSwap(inputs(...args));
    return resolved && `${resolved.kind} ${resolved.entry.action} ${resolved.entry.target ?? ''}`.trim();
  };

  it('offers each NPC its swaps right below its own Examine, without its defaults or what is set', () => {
    const offered = inputs(swapsOf(['left', FLARE, WALK_HERE]), {
      offersSwaps: true,
      entityContext: {
        ...stackedEntityContext(),
        npcTypeLoader: loaderFor({
          14176: npcType(14176, 'Yama', 0, ['Attack', 'Feed']),
          14180: npcType(14180, 'Void flare', 0, ['Attack']),
        }),
      },
    });
    expect(lines(buildViewportContextMenu(offered))).toEqual([
      'Attack Yama',
      'Feed Yama',
      'Walk here',
      'Attack Void flare',
      'Examine Yama',
      'Swap left-click Yama > Feed, Walk here',
      'Swap shift-click Yama > Attack, Feed',
      'Examine Void flare',
      'Swap left-click Void flare > Reset',
      'Swap shift-click Void flare > Attack',
      'Cancel',
    ]);
  });

  it('reports the choice by click and target, and Reset as none', () => {
    const offered = inputs(swapsOf(['left', YAMA, WALK_HERE]), { offersSwaps: true });
    const entries = buildViewportContextMenu(offered)?.entries ?? [];
    const pick = (action: string, option: string) =>
      entries
        .find((entry) => entry.action === action)
        ?.submenu?.find((entry) => entry.action === option)
        ?.onClick?.();
    pick('Swap shift-click', 'Attack');
    expect(offered.menuEntrySwaps?.onSwap).toHaveBeenLastCalledWith('shift', YAMA, 'Attack');
    pick('Swap left-click', 'Reset');
    expect(offered.menuEntrySwaps?.onSwap).toHaveBeenLastCalledWith('left', YAMA, null);
  });

  it('offers an NPC with no options nothing, as its click already walks', () => {
    const entityContext = npcEntityContext([]);
    expect(lines(buildViewportContextMenu(inputs(NO_MENU_ENTRY_SWAPS, { offersSwaps: true, entityContext })))).toEqual([
      'Walk here',
      'Examine Yama  (level-700)',
      'Cancel',
    ]);
  });

  it('walks past only the swapped NPC of a stack, and past everything once all are swapped', () => {
    expect(click(swapsOf(['left', YAMA, WALK_HERE]))).toBe('action Attack Void flare  (level-1)');
    const both = swapsOf(['left', YAMA, WALK_HERE], ['left', FLARE, WALK_HERE]);
    expect(click(both)).toBe('walk Walk here');
    // Off the map there is no Walk here to list, and still no attack.
    expect(click(both, { tile: null })).toBe('walk Walk here');
    expect(actions(buildViewportContextMenu(inputs(both, { tile: null })))).not.toContain(WALK_HERE);
  });

  it('takes a Shift-click only from an option chosen for it, however the plain click is swapped', () => {
    expect(click(swapsOf(['left', YAMA, WALK_HERE]), { shift: true })).toBeNull();
    const shifted = swapsOf(['shift', FLARE, 'Attack']);
    expect(click(shifted, { shift: true })).toBe('action Attack Void flare  (level-1)');
    expect(click(shifted)).toBeNull();
    expect(lines(buildViewportContextMenu(inputs(shifted, { shift: true })))[0]).toBe('Attack Void flare  (level-1)');
  });

  it('runs Custom Menu Swaps on the swapped order, and never on the Shift-click', () => {
    const left = inputs(swapsOf(['left', YAMA, WALK_HERE]));
    const rule = (text: string) => ({ customMenuSwaps: parseCustomMenuSwaps(text) });
    // The flare leads now, so a rule asking for Yama on top no longer applies.
    expect(resolveViewportLeftClickSwap({ ...left, ...rule('walk here,,attack,yama*') })?.entry.target).toContain(
      'flare',
    );
    expect(resolveViewportLeftClickSwap({ ...left, ...rule('walk here,,attack,void*') })?.kind).toBe('walk');
    const shift = { ...inputs(swapsOf(['shift', YAMA, 'Attack']), { shift: true }), ...rule('walk here') };
    expect(resolveViewportLeftClickSwap(shift)?.entry.action).toBe('Attack');
    expect(actions(buildViewportContextMenu(shift))[0]).toBe('Attack');
    const unswapped = { ...inputs(NO_MENU_ENTRY_SWAPS, { shift: true }), ...rule('walk here') };
    expect(resolveViewportLeftClickSwap(unswapped)).toBeNull();
  });

  it("neither offers a statue swaps nor lets its boss's swap, or an object's, move it", () => {
    const entityContext: ViewportEntityContext = {
      ...stackedEntityContext(),
      npcOwnOption: (actorId) => (actorId === 'yama' ? { action: 'Configure', target: 'Yama' } : undefined),
      locInteractions: [
        {
          key: 'door',
          locId: 7,
          position: TILE,
          sizeX: 1,
          sizeY: 1,
          name: 'Door',
          option: 'Open',
          approachTiles: [TILE],
        },
      ],
    };
    const ray: Ray3D = { origin: { x: 30.5, y: 32.5, z: 9 }, direction: { x: 0, y: 0, z: -1 } };
    const swaps = swapsOf(['left', YAMA, WALK_HERE], ['left', { kind: 'object', id: 7 }, 'Open']);
    expect(lines(buildViewportContextMenu({ ...inputs(swaps, { entityContext, offersSwaps: true }), ray }))).toEqual([
      'Configure Yama',
      'Open Door',
      'Attack Void flare  (level-1)',
      'Walk here',
      'Examine Yama',
      'Examine Void flare  (level-1)',
      'Swap left-click Void flare  (level-1) > Walk here',
      'Swap shift-click Void flare  (level-1) > Attack',
      'Examine Door',
      'Swap left-click Door > Walk here, Reset',
      'Swap shift-click Door > Open',
      'Cancel',
    ]);
  });
});

describe('an NPC with an option of its own', () => {
  /** Yama as a statue of its own option, over an ordinary flare. */
  const statueContext = (overrides: Partial<ViewportEntityContext> = {}): ViewportEntityContext => ({
    ...stackedEntityContext(),
    npcOwnOption: (actorId) => (actorId === 'yama' ? { action: 'Configure', target: 'Yama (Phase 3)' } : undefined),
    onNpcOwnOption: vi.fn(),
    npcMenuColor: () => '#ff0000',
    attackTargetActorId: 'yama',
    ...overrides,
  });
  const highlights = (): NpcHighlightMenuContext => ({
    shiftKey: true,
    isHighlighted: () => false,
    getHighlightColor: () => undefined,
    onToggleHighlight: vi.fn(),
  });
  const lines = (content: ReturnType<typeof buildViewportContextMenu>) =>
    content?.entries.map(({ action, target }) => (target ? `${action} ${target}` : action));

  it('offers only that option, in place of its ops, level and tags, and leaves the NPC behind it its own', () => {
    const onNpcActionByTarget = vi.fn();
    const entityContext = statueContext();
    const content = buildViewportContextMenu({
      tile: TILE,
      entityContext,
      ray: RAY,
      screenPx: SCREEN_PX,
      onNpcActionByTarget,
      npcHighlightContext: highlights(),
      tileMarkerContext: tileMarkerContext(),
    });
    expect(lines(content)).toEqual([
      'Configure Yama (Phase 3)',
      'Attack Void flare  (level-1)',
      'Tag Void flare  (level-1)',
      'Mark tile',
      'Walk here',
      'Examine Yama (Phase 3)',
      'Examine Void flare  (level-1)',
      'Cancel',
    ]);
    const [configure, attack] = content?.entries ?? [];
    expect(configure).toMatchObject({ clickType: 'red' });
    expect(configure?.targetColor).not.toBe('#ff0000');
    expect(attack?.targetColor).toBe('#ff0000');

    configure?.onClick?.();
    expect(entityContext.onNpcOwnOption).toHaveBeenCalledExactlyOnceWith('yama', [30, 32]);
    expect(onNpcActionByTarget).not.toHaveBeenCalled();
    attack?.onClick?.();
    expect(onNpcActionByTarget).toHaveBeenCalledExactlyOnceWith('flare', [31, 33], 'Attack');
  });

  it.each([
    ['op-less', loaderFor({ 14176: npcType(14176, 'Yama', 700, []) })],
    ['unreadable', loaderFor({})],
    ['absent', undefined],
  ])('needs nothing of its cache type (%s)', (_name, npcTypeLoader) => {
    const content = buildViewportContextMenu({
      tile: TILE,
      entityContext: statueContext({ npcTypeLoader }),
      ray: RAY,
      screenPx: SCREEN_PX,
    });
    expect(lines(content)?.[0]).toBe('Configure Yama (Phase 3)');
  });

  it('is what a swap rule matches, and its Attack is not', () => {
    const swap = (rules: string) =>
      resolveViewportLeftClickSwap({
        tile: TILE,
        entityContext: statueContext(),
        ray: RAY,
        screenPx: SCREEN_PX,
        customMenuSwaps: parseCustomMenuSwaps(rules),
      });
    expect(swap('configure,yama*')?.entry).toMatchObject({ action: 'Configure', target: 'Yama (Phase 3)' });
    expect(swap('attack,yama*')).toBeNull();
    expect(swap('attack,*')?.entry.target).toContain('Void flare');
    expect(swap('walk here')?.kind).toBe('walk');
  });
});

describe('buildViewportContextMenu — swaps alongside marker entries', () => {
  const markerMenu = (rules: string) =>
    buildViewportContextMenu({
      tile: TILE,
      onTileClick: vi.fn(),
      entityContext: npcEntityContext(['Attack']),
      ray: RAY,
      screenPx: SCREEN_PX,
      tileMarkerContext: tileMarkerContext({ hasMarker: () => false }),
      customMenuSwaps: parseCustomMenuSwaps(rules),
    });

  it('keeps the marker entry in its own slot when a swap promotes Walk here', () => {
    // Exchange, not rotation: Mark sits between the actions and Walk here, so only the two
    // exchanged entries move and Mark stays where it was.
    expect(actions(markerMenu('walk here'))).toEqual(['Walk here', 'Mark', 'Attack', 'Examine', 'Cancel']);
  });

  it('leaves the marker layout untouched when no rule matches', () => {
    expect(actions(markerMenu('use,*'))).toEqual(['Attack', 'Mark', 'Walk here', 'Examine', 'Cancel']);
  });
});

// Right-click lists every pile on the tile; the click and hover paths must be handed the
// same stack, or a rule promotes an entry in the menu that neither of them can ever see.
describe('resolveViewportLeftClickSwap — ground items', () => {
  const groundItemContext = {
    items: [
      { groundItemId: 'pile-top', itemId: 1 },
      { groundItemId: 'pile-under', itemId: 2 },
    ],
    onTake: vi.fn(),
  };

  it('reaches a pile below the top one when a rule names it', () => {
    const onTake = vi.fn();
    const swapped = resolveViewportLeftClickSwap({
      tile: TILE,
      entityContext: npcEntityContext(['Attack']),
      ray: RAY,
      screenPx: SCREEN_PX,
      groundItemContext: { ...groundItemContext, onTake },
      customMenuSwaps: parseCustomMenuSwaps('take,*'),
    });

    expect(swapped?.entry.action).toBe('Take');
    swapped?.entry.onClick?.();
    expect(onTake).toHaveBeenCalledWith('pile-top');
  });

  it('finds nothing to promote when the stack is withheld', () => {
    expect(
      resolveViewportLeftClickSwap({
        tile: TILE,
        entityContext: npcEntityContext(['Attack']),
        ray: RAY,
        screenPx: SCREEN_PX,
        customMenuSwaps: parseCustomMenuSwaps('take,*'),
      }),
    ).toBeNull();
  });
});

function createNamedObjTypeLoader(name: string): ObjTypeLoader {
  return {
    load(id: number): ObjType {
      const obj = new ObjType(id, TEST_CACHE_INFO);
      obj.name = name;
      return obj;
    },
    getCount() {
      return 1;
    },
    clearCache() {},
  };
}

describe('an encounter-declared usable object', () => {
  // A 3x3 object on raised ground: 4 world units up, where a level-0 box would never reach.
  const ALTAR = {
    key: 'altar',
    locId: 26366,
    position: [53, 58] as Coordinate,
    sizeX: 3,
    sizeY: 3,
    name: 'Bandos altar',
    option: 'Pray',
    approachTiles: [[54, 57]] as Coordinate[],
  };
  const DOOR = {
    ...ALTAR,
    key: 'door',
    position: [47, 42] as Coordinate,
    sizeX: 1,
    sizeY: 1,
    name: 'Big door',
    option: 'Open',
  };
  const GROUND_Z = 4;
  const groundZ = () => GROUND_Z;
  /** Straight down through (x, y) from well above the raised ground. */
  const down = (x: number, y: number): Ray3D => ({ origin: { x, y, z: 20 }, direction: { x: 0, y: 0, z: -1 } });
  /** Level through the box one unit above the raised ground, travelling north along x. */
  const level = (x: number, z: number): Ray3D => ({ origin: { x, y: 0, z }, direction: { x: 0, y: 1, z: 0 } });

  it('is hit anywhere over its own footprint, and nowhere beside it', () => {
    expect(rayFindLocInteraction(down(54.5, 59.5), [ALTAR, DOOR], groundZ)?.key).toBe('altar');
    expect(rayFindLocInteraction(down(55.9, 60.9), [ALTAR, DOOR], groundZ)?.key).toBe('altar');
    expect(rayFindLocInteraction(down(47.5, 42.5), [ALTAR, DOOR], groundZ)?.key).toBe('door');
    expect(rayFindLocInteraction(down(54.5, 57.5), [ALTAR, DOOR], groundZ)).toBeNull();
    expect(rayFindLocInteraction(down(48.5, 42.5), [ALTAR, DOOR], groundZ)).toBeNull();
    expect(rayFindLocInteraction(down(54.5, 59.5), undefined, groundZ)).toBeNull();
  });

  it('puts its click box on the ground it stands on, not at level 0', () => {
    // A level ray one unit above the raised ground passes through the box only when the box is
    // lifted to that ground; one unit above level 0 passes under it.
    expect(rayFindLocInteraction(level(54.5, GROUND_Z + 1), [ALTAR], groundZ)?.key).toBe('altar');
    expect(rayFindLocInteraction(level(54.5, 1), [ALTAR], groundZ)).toBeNull();
    // With no ground function the box is the flat level-0 one the cache locs use.
    expect(rayFindLocInteraction(level(54.5, 1), [ALTAR])?.key).toBe('altar');
    expect(rayFindLocInteraction(level(54.5, GROUND_Z + 1), [ALTAR])).toBeNull();
  });

  it('heads the menu with its option as a red-X action, above Walk here, with its Examine below', () => {
    const onLocInteraction = vi.fn();
    const onTileClick = vi.fn();
    const content = buildViewportContextMenu({
      tile: [54, 59],
      onTileClick,
      ray: down(54.5, 59.5),
      entityContext: { locInteractions: [ALTAR, DOOR], locGroundZ: groundZ, onLocInteraction },
    });
    expect((content?.entries ?? []).map((entry) => `${entry.action} ${entry.target ?? ''}`.trim())).toEqual([
      'Pray Bandos altar',
      'Walk here',
      'Examine Bandos altar',
      'Cancel',
    ]);
    const pray = content?.entries[0];
    expect(pray?.clickType).toBe('red');
    pray?.onClick?.();
    expect(onLocInteraction).toHaveBeenCalledExactlyOnceWith('altar');
    // Using the object is not a walk click.
    expect(onTileClick).not.toHaveBeenCalled();
  });

  it('offers only Walk here on the tile in front of it: the floor is not the object', () => {
    const content = buildViewportContextMenu({
      tile: [54, 57],
      onTileClick: vi.fn(),
      ray: down(54.5, 57.5),
      entityContext: { locInteractions: [ALTAR, DOOR], locGroundZ: groundZ, onLocInteraction: vi.fn() },
    });
    expect(actions(content)).toEqual(['Walk here', 'Cancel']);
  });

  it('falls back to the footprint tile when the menu is opened without a ray', () => {
    const content = buildViewportContextMenu({
      tile: [47, 42],
      onTileClick: vi.fn(),
      entityContext: { locInteractions: [ALTAR, DOOR], onLocInteraction: vi.fn() },
    });
    expect(actions(content)).toEqual(['Open', 'Walk here', 'Examine', 'Cancel']);
  });

  it('lifts cache interactive loc boxes onto locGroundZ and suppresses cache locs owned by locInteractions', () => {
    const OLM_GROUND_Z = 6.25;
    const olmGroundZ = () => OLM_GROUND_Z;
    const barrierInteraction = {
      key: 'olm-barrier',
      locId: 29879,
      position: [31, 33] as Coordinate,
      sizeX: 4,
      sizeY: 1,
      approachTiles: [[32, 32] as Coordinate],
      name: 'Mystical barrier',
      option: 'Quick-pass',
    };
    const makeCacheLoc = (
      id: number,
      localX: number,
      localY: number,
      name: string,
      actionsList: (string | null)[],
      sizeX = 1,
      sizeY = 1,
    ): LocWithType => ({
      location: { id, localX, localY, level: 0, type: 10, rotation: 0 },
      locType: { id, name, isInteractive: 1, actions: actionsList, sizeX, sizeY } as LocType,
      modelType: LocModelType.NORMAL,
      mapSquareOffset: { x: 0, y: 0 },
      terrainHeightPlanes: [],
      terrainContextOrigin: { x: 0, y: 0 },
    });
    const cacheBarrier = makeCacheLoc(29879, 31, 33, 'Mystical barrier', ['Pass', 'Quick-pass'], 4, 1);
    const cacheCrystal = makeCacheLoc(29999, 35, 35, 'Crystal', ['Touch'], 1, 1);

    // Elevated cache loc hits at groundZ + 1 and misses at level 0 (no phantom box south of an elevated floor).
    expect(rayFindInteractiveLoc(level(35.5, OLM_GROUND_Z + 1), [cacheCrystal], olmGroundZ)?.name).toBe('Crystal');
    expect(rayFindInteractiveLocWithCoord(level(35.5, 1), [cacheCrystal], olmGroundZ)).toBeNull();

    // Context menu lifts cache locs onto locGroundZ too.
    const lowMenu = buildViewportContextMenu({
      tile: [35, 31],
      onTileClick: vi.fn(),
      ray: level(35.5, 1),
      entityContext: { locs: [cacheCrystal], locGroundZ: olmGroundZ },
    });
    expect(actions(lowMenu)).toEqual(['Walk here', 'Cancel']);

    const raisedMenu = buildViewportContextMenu({
      tile: [35, 35],
      onTileClick: vi.fn(),
      ray: level(35.5, OLM_GROUND_Z + 1),
      entityContext: { locs: [cacheCrystal], locGroundZ: olmGroundZ },
    });
    expect(actions(raisedMenu)).toEqual(['Touch', 'Walk here', 'Examine', 'Cancel']);

    // A cache loc anchored at a declared locInteraction never falls back to its raw cache actions ('Pass').
    const barrierMenu = buildViewportContextMenu({
      tile: [32, 33],
      onTileClick: vi.fn(),
      ray: level(32.5, 1),
      entityContext: {
        locs: [cacheBarrier],
        locInteractions: [barrierInteraction],
        locGroundZ: olmGroundZ,
        onLocInteraction: vi.fn(),
      },
    });
    expect(actions(barrierMenu)).toEqual(['Walk here', 'Cancel']);
  });
});

describe('buildInventoryTagSubmenu', () => {
  it('passes the current inventory tag color to picker entries', () => {
    const onPickColor = vi.fn<(itemId: number, initialColor?: string) => void>();
    const tagContext = {
      shiftKey: true,
      getTag: () => '#4a90e2',
      onRemoveTag: vi.fn<(itemId: number) => void>(),
      onPickColor,
    } satisfies InventoryTagMenuContext;

    const submenu = buildInventoryTagSubmenu(4151, 'Abyssal whip', tagContext);

    expect(submenu?.submenu?.[0]?.action).toBe('Pick color');
    submenu?.submenu?.[0]?.onClick?.();

    expect(onPickColor).toHaveBeenCalledWith(4151, '#4a90e2');
    expect(submenu?.submenu?.[1]?.action).toBe('swatch');
    submenu?.submenu?.[1]?.onClick?.();
    expect(onPickColor).toHaveBeenLastCalledWith(4151, '#4a90e2');
  });
});

describe('buildInventoryContextMenu', () => {
  it.each([
    'null',
    'Cache necklace',
  ])('resolves necklace names across menus when the cache contains %s', (cacheName) => {
    const loader = createNamedObjTypeLoader(cacheName);

    const inventory = buildInventoryContextMenu(33639, 0, loader, {});
    const equipment = buildEquipmentContextMenu(33639, 'amulet', loader, {});
    const ground = buildGroundItemEntries({
      items: [{ groundItemId: 'necklace', itemId: 33639 }],
      objTypeLoader: loader,
      onTake: vi.fn(),
    });

    const expected = cacheName === 'null' ? 'Necklace of rupture' : cacheName;
    expect(inventory?.entries[0]?.target).toBe(expected);
    expect(equipment?.entries[0]?.target).toBe(expected);
    expect(ground[0]?.target).toBe(expected);
  });

  /** Mirrors the real cache: item ops carry Eat/Wield, never Drop. */
  function createCachedObjTypeLoader(name: string, inventoryActions: (string | undefined)[]): ObjTypeLoader {
    return {
      load(id: number): ObjType {
        const obj = new ObjType(id, TEST_CACHE_INFO);
        obj.name = name;
        obj.inventoryActions = inventoryActions;
        return obj;
      },
      getCount() {
        return 1;
      },
      clearCache() {},
    };
  }

  it('offers Drop even though no cache item carries a Drop op', () => {
    const onDropItem = vi.fn<(index: number) => void>();
    const loader = createCachedObjTypeLoader('Shark', ['Eat', undefined, undefined, undefined, undefined]);

    const menu = buildInventoryContextMenu(385, 7, loader, { onDropItem });

    // Drop is present and wired because it is a client-side op in OSRS.
    const drop = menu?.entries.find((entry) => entry.action === 'Drop');
    expect(drop).toBeDefined();
    expect(drop?.target).toBe('Shark');
    drop?.onClick?.();
    expect(onDropItem).toHaveBeenCalledWith(7);
  });

  it('dispatches Guzzle separately from the default Eat action', () => {
    const onUseItem = vi.fn();
    const loader = createCachedObjTypeLoader('Dwarven rock cake', ['Eat', 'Guzzle']);
    const menu = buildInventoryContextMenu(7510, 7, loader, { onUseItem });

    menu?.entries.find((entry) => entry.action === 'Guzzle')?.onClick?.();
    expect(onUseItem).toHaveBeenLastCalledWith(7, 'guzzle');
    menu?.entries.find((entry) => entry.action === 'Eat')?.onClick?.();
    expect(onUseItem).toHaveBeenLastCalledWith(7);
  });

  it.each([
    [4151, 'Abyssal whip', 'Wield'],
    [11832, 'Bandos chestplate', 'Wear'],
    [20220, 'Holy blessing', 'Equip'],
    [4024, 'Ninja monkey greegree', 'Hold'],
    [4084, 'Sled', 'Ride'],
  ])('equips %i (%s) from its cache %s op', (itemId, name, op) => {
    const onEquipFromInventory = vi.fn<(index: number) => void>();
    const loader = createCachedObjTypeLoader(name, [undefined, op, undefined, undefined, undefined]);

    const menu = buildInventoryContextMenu(itemId, 3, loader, { onEquipFromInventory });
    menu?.entries.find((entry) => entry.action === op)?.onClick?.();

    expect(onEquipFromInventory).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('uses an item from its menu by whatever its first op is called, as a left click does', () => {
    const onUseItem = vi.fn();
    const menu = buildInventoryContextMenu(27343, 2, createCachedObjTypeLoader('Smelling salts (2)', ['Crush']), {
      onUseItem,
    });
    menu?.entries.find((entry) => entry.action === 'Crush')?.onClick?.();
    expect(onUseItem).toHaveBeenCalledExactlyOnceWith(2);
    expect(menu?.entries.find((entry) => entry.action === 'Use')?.onClick).toBeUndefined();
  });

  it('does nothing on a click of an item that fails to load, rather than wearing it', () => {
    const failing = {
      load: () => {
        throw new Error('missing');
      },
    } as unknown as ObjTypeLoader;
    expect(resolveInventoryClick(995, 0, failing, {}, false)).toMatchObject({ action: 'Use', onClick: undefined });
    expect(resolveInventoryClick(995, 0, undefined, {}, false).action).toBe('Wear');
  });

  it('offers item swaps without each click\u2019s default, and trades the swapped option with the top', () => {
    const loader = createCachedObjTypeLoader('Super restore(4)', ['Drink', undefined, 'Empty']);
    const swaps = swapsOf(['left', { kind: 'item', id: 3030 }, 'Drop']);
    const controls = { swaps, onSwap: vi.fn() };
    const menu = (shift: boolean) =>
      lines(buildInventoryContextMenu(3024, 0, loader, {}, undefined, menuEntrySwapContext(controls, shift, true)));
    const name = 'Super restore(4)';
    const offers = [`Swap left-click ${name} > Empty, Use, Reset`, `Swap shift-click ${name} > Drink, Empty, Use`];
    expect(menu(false)).toEqual([`Drop ${name}`, `Empty ${name}`, `Use ${name}`, `Drink ${name}`, ...offers, 'Cancel']);
    expect(menu(true)).toEqual([`Drink ${name}`, `Empty ${name}`, `Use ${name}`, `Drop ${name}`, ...offers, 'Cancel']);
  });

  it('keeps a swap down to the last dose, and runs just what the menu entry does', () => {
    const onUseItem = vi.fn();
    const onDropItem = vi.fn();
    const swapped = (itemId: number, actionsOf: string[], swap: Swap, shift: boolean) =>
      resolveInventoryClick(itemId, 5, createCachedObjTypeLoader('Item', actionsOf), { onUseItem, onDropItem }, shift, {
        swaps: swapsOf(swap),
        onSwap: vi.fn(),
      });
    const drink: Swap = ['shift', { kind: 'item', id: 3030 }, 'Drink'];
    for (const dose of [3024, 3026, 3028, 3030]) {
      expect(swapped(dose, ['Drink'], drink, true).action).toBe('Drink');
      expect(swapped(dose, ['Drink'], drink, false).action).toBe('Drink');
    }
    expect(swapped(229, [], drink, true).action).toBe('Drop');

    swapped(7510, ['Eat', 'Guzzle'], ['left', { kind: 'item', id: 7510 }, 'Guzzle'], false).onClick?.();
    expect(onUseItem).toHaveBeenCalledExactlyOnceWith(5, 'guzzle');
    // Use does nothing here yet, from the menu or a swap.
    expect(swapped(385, ['Eat'], ['left', { kind: 'item', id: 385 }, 'Use'], false)).toMatchObject({
      action: 'Use',
      onClick: undefined,
    });
  });

  it('puts Drop after Use, the way the real client orders them', () => {
    const loader = createCachedObjTypeLoader('Shark', ['Eat', undefined, undefined, undefined, undefined]);
    const menu = buildInventoryContextMenu(385, 0, loader, {});
    const acts = menu?.entries.map((entry) => entry.action) ?? [];

    expect(acts).toEqual(['Eat', 'Use', 'Drop', 'Cancel']);
  });

  it('does not duplicate Drop when a cache op already provides it', () => {
    const loader = createCachedObjTypeLoader('Oddity', ['Drop', undefined, undefined, undefined, undefined]);
    const menu = buildInventoryContextMenu(1, 0, loader, {});

    expect(menu?.entries.filter((entry) => entry.action === 'Drop')).toHaveLength(1);
  });
});

describe('buildGroundItemEntries', () => {
  /** The real cache leaves groundActions empty for every item; Take is client-side. */
  function createGroundObjTypeLoader(name: string, groundActions: (string | undefined)[] = []): ObjTypeLoader {
    return {
      load(id: number): ObjType {
        const obj = new ObjType(id, TEST_CACHE_INFO);
        obj.name = name;
        obj.groundActions = groundActions;
        return obj;
      },
      getCount() {
        return 1;
      },
      clearCache() {},
    };
  }

  it('offers Take even though the cache lists no ground op', () => {
    const onTake = vi.fn<(groundItemId: string) => void>();
    const entries = buildGroundItemEntries({
      items: [{ groundItemId: 'gi-1', itemId: 385 }],
      objTypeLoader: createGroundObjTypeLoader('Shark'),
      onTake,
    });

    const take = entries.find((entry) => entry.action === 'Take');
    expect(take?.target).toBe('Shark');
    take?.onClick?.();
    expect(onTake).toHaveBeenCalledWith('gi-1');
  });

  it('gives every pile on the tile its own Take and Examine', () => {
    const entries = buildGroundItemEntries({
      items: [
        { groundItemId: 'gi-1', itemId: 385 },
        { groundItemId: 'gi-2', itemId: 995 },
      ],
      objTypeLoader: createGroundObjTypeLoader('Thing'),
      onTake: vi.fn(),
    });

    expect(entries.map((entry) => entry.action)).toEqual(['Take', 'Examine', 'Take', 'Examine']);
  });

  it('routes each Take at its own pile', () => {
    const onTake = vi.fn<(groundItemId: string) => void>();
    const entries = buildGroundItemEntries({
      items: [
        { groundItemId: 'gi-1', itemId: 385 },
        { groundItemId: 'gi-2', itemId: 995 },
      ],
      objTypeLoader: createGroundObjTypeLoader('Thing'),
      onTake,
    });

    entries
      .filter((entry) => entry.action === 'Take')
      .at(-1)
      ?.onClick?.();

    expect(onTake).toHaveBeenCalledWith('gi-2');
  });

  it('does not duplicate Take when a cache ground op already provides it', () => {
    const entries = buildGroundItemEntries({
      items: [{ groundItemId: 'gi-1', itemId: 385 }],
      objTypeLoader: createGroundObjTypeLoader('Shark', [undefined, undefined, 'Take']),
      onTake: vi.fn(),
    });

    expect(entries.filter((entry) => entry.action === 'Take')).toHaveLength(1);
  });

  it('still offers Take with no cache at all', () => {
    const onTake = vi.fn<(groundItemId: string) => void>();
    const entries = buildGroundItemEntries({
      items: [{ groundItemId: 'gi-1', itemId: 385 }],
      onTake,
    });

    entries.find((entry) => entry.action === 'Take')?.onClick?.();
    expect(onTake).toHaveBeenCalledWith('gi-1');
  });
});

describe('buildEquipmentContextMenu', () => {
  it('calls unequip callback from explicit Remove entry', () => {
    const onUnequipSlot = vi.fn<(slot: string) => void>();
    const menu = buildEquipmentContextMenu(4151, 'weapon', createNamedObjTypeLoader('Abyssal whip'), { onUnequipSlot });

    const removeEntry = menu?.entries.find((entry) => entry.action === 'Remove');
    removeEntry?.onClick?.();

    expect(onUnequipSlot).toHaveBeenCalledWith('weapon');
  });
});

interface NpcTypeSpec {
  name: string;
  combatLevel: number;
  actions: string[];
}

const STACK_TILE: Coordinate = [10, 10];
const STACK_RAY: Ray3D = { origin: { x: 0, y: 0, z: 5 }, direction: { x: 0, y: 0, z: -1 } };
const STACK_SCREEN_PX = { x: 400, y: 300 };

function buildStackedNpcMenu(
  picked: PickedNpc[],
  specs: Record<number, NpcTypeSpec>,
  onNpcActionByTarget?: (actorId: string, position: Coordinate) => void,
  attackTargetActorId?: string | null,
) {
  const byId: Record<number, NpcType> = {};
  for (const [id, spec] of Object.entries(specs)) {
    byId[Number(id)] = npcType(Number(id), spec.name, spec.combatLevel, spec.actions);
  }
  return buildViewportContextMenu({
    tile: STACK_TILE,
    entityContext: { npcTypeLoader: loaderFor(byId), pickNpcs: () => picked, attackTargetActorId },
    ray: STACK_RAY,
    screenPx: STACK_SCREEN_PX,
    onNpcActionByTarget,
  });
}

describe('buildViewportContextMenu NPC stacking', () => {
  const ZEK: PickedNpc = { actorId: 'jal-zek-1', npcTypeId: 7705, position: STACK_TILE, distance: 3 };
  const XIL: PickedNpc = { actorId: 'jal-xil-1', npcTypeId: 7704, position: STACK_TILE, distance: 3 };
  const ZEK_SPEC: NpcTypeSpec = { name: 'Jal-Zek', combatLevel: 490, actions: ['Attack'] };
  const XIL_SPEC: NpcTypeSpec = { name: 'Jal-Xil', combatLevel: 370, actions: ['Attack'] };
  const SPECS: Record<number, NpcTypeSpec> = { 7705: ZEK_SPEC, 7704: XIL_SPEC };

  it('lists an Attack entry for every NPC under the cursor, pick order preserved', () => {
    const content = buildStackedNpcMenu([ZEK, XIL], SPECS);

    const attacks = content?.entries.filter((entry) => entry.action === 'Attack').map((entry) => entry.target);
    expect(attacks).toEqual(['Jal-Zek  (level-490)', 'Jal-Xil  (level-370)']);
  });

  it('stars the NPC the player is already attacking', () => {
    const content = buildStackedNpcMenu([ZEK, XIL], SPECS, undefined, XIL.actorId);

    const labels = content?.entries
      .filter((entry) => entry.action === 'Attack' || entry.action === 'Examine')
      .map((entry) => entry.target);
    expect(labels).toEqual([
      'Jal-Zek  (level-490)',
      '*Jal-Xil  (level-370)',
      'Jal-Zek  (level-490)',
      '*Jal-Xil  (level-370)',
    ]);
  });

  it('stars nothing while the player has no target', () => {
    const content = buildStackedNpcMenu([ZEK, XIL], SPECS, undefined, null);

    expect(content?.entries.every((entry) => !entry.target?.startsWith('*'))).toBe(true);
  });

  it('groups every Examine below Walk here, like OSRS', () => {
    const content = buildStackedNpcMenu([ZEK, XIL], SPECS);

    const order = content?.entries.map((entry) => `${entry.action}:${entry.target ?? ''}`) ?? [];
    expect(order).toEqual([
      'Attack:Jal-Zek  (level-490)',
      'Attack:Jal-Xil  (level-370)',
      'Walk here:',
      'Examine:Jal-Zek  (level-490)',
      'Examine:Jal-Xil  (level-370)',
      'Cancel:',
    ]);
  });

  it('routes each Attack entry at its own actor', () => {
    const onNpcActionByTarget = vi.fn<(actorId: string, position: Coordinate) => void>();
    const content = buildStackedNpcMenu([ZEK, XIL], SPECS, onNpcActionByTarget);

    const xilAttack = content?.entries.find(
      (entry) => entry.action === 'Attack' && entry.target === 'Jal-Xil  (level-370)',
    );
    xilAttack?.onClick?.();

    expect(onNpcActionByTarget).toHaveBeenCalledTimes(1);
    expect(onNpcActionByTarget).toHaveBeenCalledWith('jal-xil-1', STACK_TILE, 'Attack');
  });

  it('skips only the NPC whose cache type fails to load', () => {
    const content = buildStackedNpcMenu([ZEK, XIL], { 7704: XIL_SPEC });

    const attacks = content?.entries.filter((entry) => entry.action === 'Attack').map((entry) => entry.target);
    expect(attacks).toEqual(['Jal-Xil  (level-370)']);
  });

  it('does not route a non-Attack action (Talk-to) through the attack callback', () => {
    const onNpcActionByTarget = vi.fn<(actorId: string, position: Coordinate) => void>();
    const BANKER: PickedNpc = { actorId: 'banker-1', npcTypeId: 8000, position: STACK_TILE, distance: 3 };
    const BANKER_SPEC: NpcTypeSpec = { name: 'Banker', combatLevel: 0, actions: ['Talk-to', 'Attack'] };
    const content = buildStackedNpcMenu([BANKER], { 8000: BANKER_SPEC }, onNpcActionByTarget);

    // Talk-to is present but inert: no red-X click handler, no attack routing.
    const talk = content?.entries.find((entry) => entry.action === 'Talk-to');
    expect(talk).toBeDefined();
    expect(talk?.onClick).toBeUndefined();
    expect(talk?.clickType).toBeUndefined();
    talk?.onClick?.();
    expect(onNpcActionByTarget).not.toHaveBeenCalled();

    // Attack on the same NPC still routes at that actor.
    const attack = content?.entries.find((entry) => entry.action === 'Attack');
    attack?.onClick?.();
    expect(onNpcActionByTarget).toHaveBeenCalledTimes(1);
    expect(onNpcActionByTarget).toHaveBeenCalledWith('banker-1', STACK_TILE, 'Attack');
  });

  it('leaves an NPC with no cache actions unclickable (the Zuk shield case)', () => {
    const onNpcActionByTarget = vi.fn<(actorId: string, position: Coordinate) => void>();
    const SHIELD: PickedNpc = { actorId: 'shield-1', npcTypeId: 8001, position: STACK_TILE, distance: 3 };
    const SHIELD_SPEC: NpcTypeSpec = { name: "Zuk's shield", combatLevel: 0, actions: [] };
    const content = buildStackedNpcMenu([SHIELD], { 8001: SHIELD_SPEC }, onNpcActionByTarget);

    // No red-X (attack) entries at all; only the implicit Examine survives.
    expect(content?.entries.some((entry) => entry.clickType === 'red')).toBe(false);
    for (const entry of content?.entries ?? []) entry.onClick?.();
    expect(onNpcActionByTarget).not.toHaveBeenCalled();
  });

  it('renders the glyph cache color wrapper as a cyan name rather than literal tags', () => {
    const glyph: PickedNpc = { actorId: 'glyph', npcTypeId: 7707, position: STACK_TILE, distance: 3 };
    const content = buildStackedNpcMenu([glyph], {
      7707: { name: '<col=00ffff>Ancestral Glyph</col>', combatLevel: 0, actions: [] },
    });

    expect(content?.entries.find((entry) => entry.action === 'Examine')).toMatchObject({
      target: 'Ancestral Glyph',
      targetColor: '#00ffff',
    });
    expect(content?.entries.some((entry) => entry.action === 'Attack')).toBe(false);
  });

  it('preserves the target marker and combat level around a color-wrapped NPC name', () => {
    const picked: PickedNpc = { actorId: 'coloured-npc', npcTypeId: 8001, position: STACK_TILE, distance: 3 };
    const content = buildStackedNpcMenu(
      [picked],
      { 8001: { name: '<col=00FFFF>Example</col>', combatLevel: 20, actions: ['Attack'] } },
      undefined,
      picked.actorId,
    );

    expect(content?.entries.find((entry) => entry.action === 'Attack')).toMatchObject({
      target: '*Example  (level-20)',
      targetColor: '#00FFFF',
    });
  });
});
