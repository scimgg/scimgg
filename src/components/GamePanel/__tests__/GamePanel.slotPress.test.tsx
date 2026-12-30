// @vitest-environment happy-dom

import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PANEL_FILTER_STORAGE_KEY } from '../../../hooks/panelFilterState';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { defaultOsmFrame } from '../../../test/helpers/osmFrame';
import { createEmptyInventory, type Inventory } from '../../../types/inventory';
import { PRAYER_FILTER_DEFAULTS } from '../../../types/panelFilters';
import { PrayerType } from '../../../types/simulation';
import { getByLabel } from '../../__tests__/byLabel';
import { ContextMenuOverlay, ContextMenuProvider, useContextMenu } from '../../ContextMenu';
import { TooltipProvider } from '../../Tooltip';
import { GamePanel } from '../GamePanel';
import { PrayerContent } from '../PrayerContent';

type GamePanelProps = ComponentProps<typeof GamePanel>;

const SUPER_RESTORE = 3024;
const MOBILE: Partial<GamePanelProps> = {
  clientLayoutMode: 'mobile',
  mobileFrame: defaultOsmFrame({ width: 844, height: 390 }, { top: 0, right: 0, bottom: 0, left: 0 }),
  viewportWidth: 844,
  viewportHeight: 390,
};
const HOTKEY = { inventory: 'F3', prayer: 'F5', spellbook: 'F6' } as const;

let rafCallbacks: Map<number, FrameRequestCallback>;

beforeEach(() => {
  rafCallbacks = new Map();
  let nextRafId = 1;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    rafCallbacks.set(nextRafId, cb);
    return nextRafId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => rafCallbacks.delete(id));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(PANEL_FILTER_STORAGE_KEY);
});

function flushRaf(): void {
  const callbacks = [...rafCallbacks.values()];
  rafCallbacks.clear();
  act(() => {
    for (const cb of callbacks) cb(0);
  });
}

/** Drag promotion compares event timestamps, which a same-tick test cannot separate. */
function mouse(target: Element | Window, type: string, init: MouseEventInit, timeStamp: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  fireEvent(target, event);
  return event;
}

const press = (slot: Element) => mouse(slot, 'mousedown', { button: 0, buttons: 1, clientX: 20, clientY: 20 }, 1000);
/** Far and late enough to become a drag, one column to the right. */
const dragMove = () => mouse(window, 'mousemove', { buttons: 1, clientX: 60, clientY: 20 }, 2000);
const release = (clientX = 20) => mouse(window, 'mouseup', { button: 0, buttons: 0, clientX, clientY: 20 }, 3000);
const hotkey = (tab: keyof typeof HOTKEY) => fireEvent.keyDown(window, { key: HOTKEY[tab] });

const slotNamed = (name: string) => getByLabel('button', name);
const slotOrder = (attribute: 'data-prayer-icon' | 'data-spell') =>
  [...document.querySelectorAll(`[${attribute}]`)].map((slot) => slot.getAttribute(attribute));

/** The open menu's entries as plain buttons, since the overlay finds its rows by layout, which this DOM lacks. */
function MenuEntries() {
  const { content, hideContextMenu } = useContextMenu();
  return content?.entries.map((entry) => {
    const name = `menu: ${entry.action}${entry.target ? ` ${entry.target}` : ''}`;
    return (
      <button
        key={name}
        type="button"
        onClick={() => {
          entry.onClick?.();
          hideContextMenu();
        }}
      >
        {name}
      </button>
    );
  });
}

function rightPress(slot: Element): void {
  fireEvent.mouseDown(slot, { button: 2, buttons: 2 });
}

function chooseFromMenu(slot: Element, entry: string): void {
  rightPress(slot);
  fireEvent.click(slotNamed(`menu: ${entry}`));
}

function inventoryWithRestore(): Inventory {
  const inventory = createEmptyInventory();
  inventory[0] = { id: SUPER_RESTORE };
  return inventory;
}

function renderPanel(initialProps: Partial<GamePanelProps> = {}) {
  const spies = {
    onPrayerChange: vi.fn(),
    onUseItem: vi.fn(),
    onSwapInventorySlots: vi.fn(),
    onMarkOfDarknessCast: vi.fn(),
    onHomeTeleportCast: vi.fn(),
    onArmSpell: vi.fn(),
  };
  const inventory = inventoryWithRestore();
  const panel = (props: Partial<GamePanelProps>) => (
    <GamePanel
      activePrayer={null}
      inventory={inventory}
      prayerState={{ points: 99, maxPoints: 99, drainCounter: 0, activePrayers: [], prayerActivationTicks: {} }}
      {...spies}
      {...initialProps}
      {...props}
    />
  );
  const view = render(panel({}), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <TooltipProvider>
        <ContextMenuProvider>
          {children}
          <MenuEntries />
          <ContextMenuOverlay />
        </ContextMenuProvider>
      </TooltipProvider>
    ),
  });
  return { ...spies, unmount: view.unmount, update: (props: Partial<GamePanelProps>) => view.rerender(panel(props)) };
}

const tabStone = (tab: 'prayer' | 'spellbook') =>
  getByLabel('button', tab === 'prayer' ? /^Prayer \(/ : /^Spellbook \(/);

function openReordering(tab: 'prayer' | 'spellbook'): void {
  hotkey(tab);
  chooseFromMenu(tabStone(tab), `Enable ${tab} reordering`);
}

const BOOKS = [
  ['prayer', 'Protect from Magic', 'onPrayerChange', 'data-prayer-icon'],
  ['spellbook', 'Mark of Darkness', 'onMarkOfDarknessCast', 'data-spell'],
] as const;

describe.each(BOOKS)('a held %s reorder press', (tab, slotName, spy, attribute) => {
  function renderReordering() {
    const view = renderPanel();
    openReordering(tab);
    return { ...view, activated: view[spy] };
  }

  it('activates once when a tab hotkey lands before the release', () => {
    const { activated } = renderReordering();
    press(slotNamed(slotName));
    expect(activated).not.toHaveBeenCalled();

    hotkey('inventory');
    expect(activated).toHaveBeenCalledOnce();
    expect(slotNamed(`Item ${SUPER_RESTORE}`)).toBeInTheDocument();

    release();
    expect(activated).toHaveBeenCalledOnce();
  });

  it('activates once when the release lands first', () => {
    const { activated } = renderReordering();
    press(slotNamed(slotName));
    release();
    hotkey('inventory');
    expect(activated).toHaveBeenCalledOnce();
  });

  it("keeps the press through the open tab's own hotkey, which takes nothing away", () => {
    const { activated } = renderReordering();
    press(slotNamed(slotName));
    hotkey(tab);
    expect(activated).not.toHaveBeenCalled();
    release();
    expect(activated).toHaveBeenCalledOnce();
  });

  it.each(['drawn', 'still waiting for its frame'])('abandons a drag on a tab switch, its move %s', (move) => {
    const { activated } = renderReordering();
    const order = slotOrder(attribute);
    press(slotNamed(slotName));
    dragMove();
    if (move === 'drawn') flushRaf();

    hotkey('inventory');
    flushRaf();
    release(60);
    hotkey(tab);

    expect(activated).not.toHaveBeenCalled();
    expect(slotOrder(attribute)).toEqual(order);
  });

  it('reorders on a release, with the same move', () => {
    const { activated } = renderReordering();
    const order = slotOrder(attribute);
    press(document.querySelector(`[${attribute}]`) as Element);
    dragMove();
    release(60);
    expect(activated).not.toHaveBeenCalled();
    expect(slotOrder(attribute)).not.toEqual(order);
  });

  it('activates nothing when the panel unmounts or a replay takes the tab', () => {
    const { activated, update, unmount } = renderReordering();
    press(slotNamed(slotName));
    update({ replayActiveTab: 'inventory' });
    hotkey('prayer');
    expect(slotNamed(`Item ${SUPER_RESTORE}`)).toBeInTheDocument();
    release();
    update({});

    press(slotNamed(slotName));
    unmount();
    release();
    expect(activated).not.toHaveBeenCalled();
  });

  it('drops the press when reordering is turned off under it', () => {
    const { activated } = renderReordering();
    press(slotNamed(slotName));
    chooseFromMenu(tabStone(tab), `Disable ${tab} reordering`);
    release();
    expect(activated).not.toHaveBeenCalled();
  });
});

describe('a held reorder press, by route', () => {
  it('activates once when its own hotkey closes the Modern panel', () => {
    const { onPrayerChange } = renderPanel({ hotkeysCloseSidePanel: true });
    openReordering('prayer');
    press(slotNamed('Protect from Magic'));
    hotkey('prayer');
    expect(screen.queryByRole('button', { name: 'Protect from Magic' })).toBeNull();
    release();
    expect(onPrayerChange).toHaveBeenCalledExactlyOnceWith(PrayerType.ProtectMagic);
  });

  it.each([
    ['closes the Mobile panel', 'Prayer Tab'],
    ['switches the Mobile tab', 'Spellbook Tab'],
  ])('activates once when a hotkey stone %s', (_route, stone) => {
    const { onPrayerChange } = renderPanel(MOBILE);
    openReordering('prayer');
    press(slotNamed('Protect from Magic'));
    fireEvent.click(slotNamed(stone));
    expect(screen.queryByRole('button', { name: 'Protect from Magic' })).toBeNull();
    release();
    expect(onPrayerChange).toHaveBeenCalledOnce();
  });

  it('drops the press when a replay takes over the same grid, still mounted', () => {
    const onPrayerChange = vi.fn();
    const book = (replayControlled: boolean) => (
      <TooltipProvider>
        <ContextMenuProvider>
          <PrayerContent
            activePrayer={null}
            onPrayerChange={onPrayerChange}
            reorderMode
            filteringEnabled={false}
            replayControlled={replayControlled}
            filterViewOpen={false}
            onFilterViewOpenChange={vi.fn()}
            filterSettings={{ hidden: [], order: null, filterOptions: PRAYER_FILTER_DEFAULTS }}
            onToggleHidden={vi.fn()}
            onReorder={vi.fn()}
            onToggleFilterOption={vi.fn()}
          />
        </ContextMenuProvider>
      </TooltipProvider>
    );
    const { rerender } = render(book(false));
    press(slotNamed('Protect from Magic'));
    rerender(book(true));
    release();
    expect(onPrayerChange).not.toHaveBeenCalled();
  });

  it('uses the callback current at the switch, not at the press', () => {
    const { onPrayerChange, update } = renderPanel();
    const latest = vi.fn();
    openReordering('prayer');
    press(slotNamed('Protect from Magic'));
    update({ onPrayerChange: latest });
    hotkey('inventory');
    expect(latest).toHaveBeenCalledOnce();
    expect(onPrayerChange).not.toHaveBeenCalled();
  });

  it('does nothing for a spell that became unaffordable under the press', () => {
    const { onMarkOfDarknessCast, update } = renderPanel();
    openReordering('spellbook');
    press(slotNamed('Mark of Darkness'));
    update({ runeContext: { magicLevel: 1, equipment: {}, inventory: createEmptyInventory(), runePouch: null } });
    hotkey('inventory');
    expect(onMarkOfDarknessCast).not.toHaveBeenCalled();
  });

  it('leaves the fight through Home Teleport only on a real release', () => {
    const { onHomeTeleportCast } = renderPanel();
    openReordering('spellbook');
    press(slotNamed('Arceuus Home Teleport'));
    hotkey('inventory');
    release();
    expect(onHomeTeleportCast).not.toHaveBeenCalled();

    hotkey('spellbook');
    press(slotNamed('Arceuus Home Teleport'));
    release();
    expect(onHomeTeleportCast).toHaveBeenCalledOnce();
  });
});

describe.each([
  ['the window loses focus', () => fireEvent(window, new Event('blur'))],
  ['the release is missed', () => mouse(window, 'mousemove', { buttons: 0, clientX: 90, clientY: 90 }, 3000)],
] as const)('a held spell reorder press when %s', (_end, endWithoutRelease) => {
  it('does not leave the fight through Home Teleport', () => {
    const { onHomeTeleportCast } = renderPanel();
    openReordering('spellbook');
    press(slotNamed('Arceuus Home Teleport'));
    endWithoutRelease();
    release();
    expect(onHomeTeleportCast).not.toHaveBeenCalled();
  });

  it('still casts any other spell', () => {
    const { onMarkOfDarknessCast } = renderPanel();
    openReordering('spellbook');
    press(slotNamed('Mark of Darkness'));
    endWithoutRelease();
    release();
    expect(onMarkOfDarknessCast).toHaveBeenCalledOnce();
  });
});

describe.each(['reorder', 'ordinary'])('the %s spell menu', (menu) => {
  const ICE_BARRAGE = 'Ice Barrage';
  const noRunes = { equipment: {}, inventory: createEmptyInventory(), runePouch: null };

  /** Picks the first row, Cast, through the real overlay, which finds rows by their boxes. */
  function chooseCast(): void {
    const row = screen.getAllByRole('menuitem')[0];
    expect(row).toHaveTextContent(`Cast${ICE_BARRAGE}`);
    row.getBoundingClientRect = () => new DOMRect(100, 100, 80, 20);
    fireEvent.mouseDown(window, { button: 0, buttons: 1, clientX: 120, clientY: 110 });
    expect(screen.queryByRole('menu')).toBeNull();
  }

  function openMenu(props: Partial<GamePanelProps> = {}) {
    const view = renderPanel({ spellbook: 'ancient', ...props });
    if (menu === 'reorder') openReordering('spellbook');
    else hotkey('spellbook');
    rightPress(slotNamed(ICE_BARRAGE));
    return view;
  }

  it('arms the spell chosen from it', () => {
    const { onArmSpell } = openMenu();
    chooseCast();
    expect(onArmSpell).toHaveBeenCalledExactlyOnceWith(ICE_BARRAGE);
  });

  it('does nothing for a spell that became unaffordable while it was open', () => {
    const { onArmSpell, update } = openMenu();
    update({ runeContext: { magicLevel: 1, ...noRunes } });
    chooseCast();
    expect(onArmSpell).not.toHaveBeenCalled();
  });

  it('arms a spell that was put away while it was open, rather than disarming it', () => {
    const { onArmSpell, update } = openMenu({ armedSpell: ICE_BARRAGE });
    update({ armedSpell: null });
    chooseCast();
    expect(onArmSpell).toHaveBeenCalledExactlyOnceWith(ICE_BARRAGE);
  });
});

// These act on click, which macOS Firefox does not send for a Ctrl+left press.
it.each([
  ['a tab stone', {}, () => tabStone('prayer'), 'menu: Enable prayer reordering'],
  ['a Mobile rail stone', MOBILE, () => tabStone('prayer'), 'menu: Enable prayer reordering'],
  ['a Mobile hotkey', MOBILE, () => slotNamed('Prayer Tab'), 'menu: Prayer Tab'],
] as const)('opens the menu of %s on a macOS Firefox Ctrl+left press', (_name, props, control, entry) => {
  renderPanel(props);
  mouse(control(), 'mousedown', { button: 2, buttons: 1, ctrlKey: true }, 1000);
  expect(slotNamed(entry)).toBeInTheDocument();
});

describe('a held inventory press', () => {
  const item = () => slotNamed(`Item ${SUPER_RESTORE}`);

  it('uses the item once on a tab switch, whatever the late release does', () => {
    const { onUseItem } = renderPanel();
    press(item());
    hotkey('prayer');
    expect(onUseItem).toHaveBeenCalledExactlyOnceWith(0);
    release();
    expect(onUseItem).toHaveBeenCalledOnce();
  });

  it.each(['drawn', 'still waiting for its frame'])('abandons a drag on a tab switch, its move %s', (move) => {
    const { onUseItem, onSwapInventorySlots } = renderPanel();
    press(item());
    dragMove();
    if (move === 'drawn') flushRaf();
    hotkey('prayer');
    release(60);
    expect(onUseItem).not.toHaveBeenCalled();
    expect(onSwapInventorySlots).not.toHaveBeenCalled();
  });

  it('uses nothing when the panel unmounts or a replay takes the tab', () => {
    const { onUseItem, update, unmount } = renderPanel();
    press(item());
    update({ replayActiveTab: 'prayer' });
    release();
    update({});

    press(item());
    unmount();
    release();
    expect(onUseItem).not.toHaveBeenCalled();
  });
});

describe('combat spells while reordering the spellbook', () => {
  const ICE_BARRAGE = 'Ice Barrage';

  it('arms and disarms on a click', () => {
    const { onArmSpell, update } = renderPanel({ spellbook: 'ancient' });
    openReordering('spellbook');
    press(slotNamed(ICE_BARRAGE));
    release();
    expect(onArmSpell).toHaveBeenLastCalledWith(ICE_BARRAGE);

    update({ armedSpell: ICE_BARRAGE });
    press(slotNamed(ICE_BARRAGE));
    release();
    expect(onArmSpell).toHaveBeenLastCalledWith(null);
    expect(onArmSpell).toHaveBeenCalledTimes(2);
  });

  it('arms and disarms from the menu', () => {
    const { onArmSpell, update } = renderPanel({ spellbook: 'ancient' });
    openReordering('spellbook');
    chooseFromMenu(slotNamed(ICE_BARRAGE), `Cast ${ICE_BARRAGE}`);
    expect(onArmSpell).toHaveBeenLastCalledWith(ICE_BARRAGE);

    update({ armedSpell: ICE_BARRAGE });
    chooseFromMenu(slotNamed(ICE_BARRAGE), `Cast ${ICE_BARRAGE}`);
    expect(onArmSpell).toHaveBeenLastCalledWith(null);
  });

  it('neither arms nor offers Cast for a spell the player cannot pay for', () => {
    const { onArmSpell } = renderPanel({
      spellbook: 'ancient',
      runeContext: { magicLevel: 1, equipment: {}, inventory: createEmptyInventory(), runePouch: null },
    });
    openReordering('spellbook');
    // The click first: an open menu would take it.
    press(slotNamed(ICE_BARRAGE));
    release();
    expect(onArmSpell).not.toHaveBeenCalled();
    rightPress(slotNamed(ICE_BARRAGE));
    expect(slotNamed(`menu: Hide ${ICE_BARRAGE}`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `menu: Cast ${ICE_BARRAGE}` })).toBeNull();
  });
});

it.each([
  ['prayer', 'prayer filtering', 'Protect from Magic'],
  ['spellbook', 'spell filtering', 'Mark of Darkness'],
] as const)('closes the %s Filters screen when reordering is enabled', (tab, filtering, slotName) => {
  renderPanel();
  hotkey(tab);
  chooseFromMenu(tabStone(tab), `Enable ${filtering}`);
  fireEvent.click(slotNamed('Filters'));
  expect(screen.queryByRole('button', { name: slotName })).toBeNull();

  chooseFromMenu(tabStone(tab), `Enable ${tab} reordering`);
  expect(slotNamed(slotName)).toBeInTheDocument();

  // Turned off again, the grid stays up rather than the screen coming back.
  chooseFromMenu(tabStone(tab), `Disable ${tab} reordering`);
  expect(slotNamed(slotName)).toBeInTheDocument();
});

describe.each([
  ['prayer', 'Protect from Magic', 'onPrayerChange'],
  ['spellbook', 'Mark of Darkness', 'onMarkOfDarknessCast'],
  ['inventory', `Item ${SUPER_RESTORE}`, 'onUseItem'],
] as const)('the buttons that press a %s slot', (tab, slotName, spy) => {
  // Inventory slots bind their menu only once item definitions load.
  const objTypeLoader = {
    load: () => ({ name: 'Super restore', inventoryActions: ['Drink'] }),
  } as unknown as ObjTypeLoader;

  function renderTab() {
    const view = renderPanel({ objTypeLoader });
    hotkey(tab);
    return { slot: slotNamed(slotName), activated: view[spy] };
  }

  it('takes a macOS Firefox Ctrl+left press as the primary press only', () => {
    const { slot, activated } = renderTab();
    mouse(slot, 'mousedown', { button: 2, buttons: 1, ctrlKey: true, clientX: 20, clientY: 20 }, 1000);
    mouse(window, 'mouseup', { button: 2, buttons: 0, ctrlKey: true, clientX: 20, clientY: 20 }, 1050);
    expect(activated).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'menu: Cancel' })).toBeNull();
  });

  it('takes a right press, with Ctrl or without, as the menu only', () => {
    const { slot, activated } = renderTab();
    for (const ctrlKey of [false, true]) {
      mouse(slot, 'mousedown', { button: 2, buttons: 2, ctrlKey }, 1000);
      mouse(window, 'mouseup', { button: 2, buttons: 0, ctrlKey }, 1050);
    }
    expect(activated).not.toHaveBeenCalled();
    expect(slotNamed('menu: Cancel')).toBeInTheDocument();
  });

  it.each([
    'input',
    'button',
  ] as const)('takes no focus on a primary press, and takes it off a focused %s', (focused) => {
    const { slot } = renderTab();
    const field = document.body.appendChild(document.createElement(focused));
    try {
      field.focus();
      expect(document.activeElement).toBe(field);
      // Canceling mousedown's default is what keeps the browser from focusing the button.
      expect(press(slot).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(document.body);
    } finally {
      field.remove();
    }
  });
});
