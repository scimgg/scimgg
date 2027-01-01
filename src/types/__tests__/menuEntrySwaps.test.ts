import { describe, expect, it, vi } from 'vitest';
import {
  getMenuEntrySwap,
  type MenuEntrySwapMode,
  type MenuEntrySwaps,
  MenuEntrySwapsSchema,
  type MenuSwapTarget,
  menuEntrySwapContext,
  NO_MENU_ENTRY_SWAPS,
  orderBySwaps,
  setMenuEntrySwap,
  WALK_HERE,
} from '../menuEntrySwaps';

const BOSS: MenuSwapTarget = { kind: 'npc', id: 1 };
/** Another NPC of the same type: its own target object, the same key. */
const BOSS_BEHIND: MenuSwapTarget = { kind: 'npc', id: 1 };
const ADD: MenuSwapTarget = { kind: 'npc', id: 2 };
const DOOR: MenuSwapTarget = { kind: 'object', id: 1 };
const CHEST: MenuSwapTarget = { kind: 'object', id: 2 };

describe('setMenuEntrySwap', () => {
  it('keeps each click, kind and id apart, and resets only the one asked for', () => {
    const set = setMenuEntrySwap(
      setMenuEntrySwap(NO_MENU_ENTRY_SWAPS, 'left', BOSS, WALK_HERE),
      'shift',
      BOSS,
      'Attack',
    );
    expect(getMenuEntrySwap(set, 'left', BOSS)).toBe(WALK_HERE);
    expect(getMenuEntrySwap(set, 'shift', BOSS)).toBe('Attack');
    expect(getMenuEntrySwap(set, 'left', DOOR)).toBeUndefined();
    expect(getMenuEntrySwap(set, 'left', ADD)).toBeUndefined();
    const reset = setMenuEntrySwap(set, 'left', BOSS, null);
    expect(reset).toEqual(setMenuEntrySwap(NO_MENU_ENTRY_SWAPS, 'shift', BOSS, 'Attack'));
    expect(NO_MENU_ENTRY_SWAPS).toEqual({ left: {}, shift: {} });
  });
});

describe('MenuEntrySwapsSchema', () => {
  it.each([null, 'junk', [], 3, { left: 'x' }])('reads %j as no swaps', (raw) => {
    expect(MenuEntrySwapsSchema.parse(raw)).toEqual(NO_MENU_ENTRY_SWAPS);
  });
});

describe('orderBySwaps', () => {
  const menu = (...lines: [string, MenuSwapTarget?][]) => lines.map(([action, swapTarget]) => ({ action, swapTarget }));
  const order = (
    entries: readonly { action: string; swapTarget?: MenuSwapTarget }[],
    swaps: [MenuSwapTarget, string][],
    mode: MenuEntrySwapMode = 'left',
  ) => {
    const stored = swaps.reduce<MenuEntrySwaps>(
      (all, [target, option]) => setMenuEntrySwap(all, mode, target, option),
      NO_MENU_ENTRY_SWAPS,
    );
    const result = orderBySwaps(entries, menuEntrySwapContext({ swaps: stored, onSwap: vi.fn() }, mode === 'shift'));
    return { ...result, actions: result.entries.map(({ action }) => action) };
  };

  it('changes nothing with the plugin off, or when no swap names an option on offer', () => {
    const entries = menu(['Attack', BOSS], [WALK_HERE]);
    expect(orderBySwaps(entries, undefined)).toEqual({ entries, chosen: [], swapped: false });
    expect(order(entries, [[BOSS, 'Feed']])).toMatchObject({ entries, chosen: [], swapped: false });
    expect(order(entries, [[ADD, 'Attack']])).toMatchObject({ entries, swapped: false });
  });

  it('sinks only the target of a Walk here swap, to just below Walk here', () => {
    const entries = menu(['Attack', BOSS], ['Talk-to', BOSS], ['Pet', ADD], ['Open', DOOR], [WALK_HERE]);
    expect(order(entries, [[BOSS, WALK_HERE]]).actions).toEqual(['Pet', 'Open', WALK_HERE, 'Attack', 'Talk-to']);
  });

  it('raises an NPC option over the other NPC options, but not over what is already above them', () => {
    const entries = menu(['Configure'], ['Attack', BOSS], ['Talk-to', BOSS], ['Feed', ADD], [WALK_HERE]);
    expect(order(entries, [[ADD, 'Feed']]).actions).toEqual(['Configure', 'Feed', 'Attack', 'Talk-to', WALK_HERE]);
  });

  it('exchanges an object option with the top of the menu, a swapped NPC option staying below it', () => {
    const entries = menu(['Attack', BOSS], ['Feed', BOSS], ['Open', DOOR], ['Search', DOOR], [WALK_HERE]);
    expect(order(entries, [[DOOR, 'Search']]).actions).toEqual(['Search', 'Feed', 'Open', 'Attack', WALK_HERE]);
    expect(
      order(entries, [
        [DOOR, 'Search'],
        [BOSS, 'Feed'],
      ]).actions,
    ).toEqual(['Search', 'Feed', 'Open', 'Attack', WALK_HERE]);
  });

  it('puts the nearest of several swapped targets on top', () => {
    const npcs = [
      { action: 'Attack', swapTarget: BOSS, who: 'near' },
      { action: 'Feed', swapTarget: BOSS, who: 'near' },
      { action: 'Attack', swapTarget: BOSS_BEHIND, who: 'far' },
      { action: 'Feed', swapTarget: BOSS_BEHIND, who: 'far' },
    ];
    expect(order(npcs, [[BOSS, 'Feed']]).chosen).toMatchObject([{ who: 'near' }, { who: 'far' }]);
    const objects = menu(['Open', DOOR], ['Close', DOOR], ['Loot', CHEST], ['Search', CHEST]);
    const swapped = order(objects, [
      [DOOR, 'Close'],
      [CHEST, 'Search'],
    ]);
    expect(swapped.actions[0]).toBe('Close');
    expect(swapped.chosen[0].action).toBe('Close');
  });

  it('reads only the swaps of the click it is asked for', () => {
    const entries = menu(['Attack', BOSS], ['Feed', BOSS], [WALK_HERE]);
    const shifted = setMenuEntrySwap(NO_MENU_ENTRY_SWAPS, 'shift', BOSS, 'Feed');
    const controls = { swaps: shifted, onSwap: vi.fn() };
    expect(orderBySwaps(entries, menuEntrySwapContext(controls, false)).swapped).toBe(false);
    expect(orderBySwaps(entries, menuEntrySwapContext(controls, true)).entries[0].action).toBe('Feed');
  });
});
