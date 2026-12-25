// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYBINDS_UPDATED_EVENT, saveKeybindingChanges, UNIFIED_KEYBINDS_KEY } from '../../../hooks/keybindStore';
import { __resetKeyStateForTest } from '../../../input/keyState';
import { deleteSetting } from '../../../util/storage';
import { PANEL_DRAG_END_EVENT, PANEL_DRAG_START_EVENT } from '../../DraggablePanel';
import { HintBar } from '../HintBar';

function renderHintBar(insets?: { left: number; right: number }) {
  const result = render(<HintBar insets={insets} />);
  const anchor = result.container.querySelector('.hint-bar-anchor');
  if (!(anchor instanceof HTMLDivElement)) throw new Error('missing hint-bar anchor');
  return { ...result, anchor };
}

describe('HintBar', () => {
  // keyState is module-global: an Alt left held would show the next test's bar. Unmount before
  // the reset, which drops the store's subscribers.
  afterEach(() => {
    cleanup();
    __resetKeyStateForTest();
    deleteSetting(UNIFIED_KEYBINDS_KEY);
    window.dispatchEvent(new Event(KEYBINDS_UPDATED_EVENT));
  });

  const bindLayout = (value: string) =>
    saveKeybindingChanges([{ target: { domain: 'ui', action: 'adjustLayout' }, value }], true);
  const chips = (container: HTMLElement) =>
    [...container.querySelectorAll('.hint-bar__keys-full')].map((chip) => chip.textContent);

  it('centers in the part of the frame the sidebars leave visible', () => {
    expect(renderHintBar({ left: 320, right: 0 }).anchor.style).toMatchObject({ left: '320px', right: '0px' });
  });

  it('spans the whole frame from its stylesheet without insets', () => {
    expect(renderHintBar().anchor.getAttribute('style')).toBeNull();
  });

  it('does not expose data-visible on initial render', () => {
    const { anchor } = renderHintBar();

    expect(anchor.hasAttribute('data-visible')).toBe(false);
  });

  it('shows while Alt is held', () => {
    const { anchor } = renderHintBar();

    fireEvent.keyDown(window, { key: 'Alt' });

    expect(anchor.getAttribute('data-visible')).toBe('true');
  });

  it('names the bound key and shows while it, not Alt, is held', () => {
    expect(chips(renderHintBar().container)[0]).toBe('Alt + Drag');
    cleanup();
    bindLayout('l');
    const { anchor, container } = renderHintBar();
    expect(chips(container)).toEqual(['L + Drag', 'L + Scroll', 'L + Right Click', 'L + Middle Click', 'L + Shift']);
    fireEvent.keyDown(window, { key: 'Alt', altKey: true });
    expect(anchor.hasAttribute('data-visible')).toBe(false);
    fireEvent.keyUp(window, { key: 'Alt' });
    fireEvent.keyDown(window, { key: 'l', code: 'KeyL' });
    expect(anchor.getAttribute('data-visible')).toBe('true');
  });

  it('shows nothing when unbound, and still keeps Alt chords from the browser', () => {
    bindLayout('');
    const { container } = render(<HintBar />);
    act(() => {
      window.dispatchEvent(new Event(PANEL_DRAG_START_EVENT));
    });
    expect(container.innerHTML).toBe('');
    const event = new KeyboardEvent('keydown', { key: 'd', altKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('hides after Alt is released', () => {
    const { anchor } = renderHintBar();

    fireEvent.keyDown(window, { key: 'Alt' });
    fireEvent.keyUp(window, { key: 'Alt' });

    expect(anchor.hasAttribute('data-visible')).toBe(false);
  });

  it('clears Alt state on window blur', () => {
    const { anchor } = renderHintBar();

    fireEvent.keyDown(window, { key: 'Alt' });
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });

    expect(anchor.hasAttribute('data-visible')).toBe(false);
  });

  it('shows during panel drag even without Alt and hides when drag ends', () => {
    const { anchor } = renderHintBar();

    act(() => {
      window.dispatchEvent(new Event(PANEL_DRAG_START_EVENT));
    });
    expect(anchor.getAttribute('data-visible')).toBe('true');

    act(() => {
      window.dispatchEvent(new Event(PANEL_DRAG_END_EVENT));
    });
    expect(anchor.hasAttribute('data-visible')).toBe(false);
  });

  it('prevents and stops Alt+letter browser shortcuts', () => {
    renderHintBar();
    const event = new KeyboardEvent('keydown', { key: 'd', altKey: true, bubbles: true, cancelable: true });
    const stopPropagation = vi.spyOn(event, 'stopPropagation');

    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(stopPropagation).toHaveBeenCalledOnce();
  });

  it('lets the game have a key pressed with Alt when Alt is not the layout key', () => {
    bindLayout('l');
    renderHintBar();
    const onGameKey = vi.fn();
    document.body.addEventListener('keydown', onGameKey);
    try {
      const event = new KeyboardEvent('keydown', { key: 'F5', altKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(onGameKey).toHaveBeenCalledOnce();
    } finally {
      document.body.removeEventListener('keydown', onGameKey);
    }
  });

  it('does not prevent Alt+Shift modifier-only snap chord', () => {
    renderHintBar();
    const event = new KeyboardEvent('keydown', {
      key: 'Shift',
      altKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });

    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  it('does not prevent Alt+letter from editable inputs', () => {
    renderHintBar();
    const input = document.createElement('input');
    document.body.appendChild(input);
    const event = new KeyboardEvent('keydown', { key: 'd', altKey: true, bubbles: true, cancelable: true });

    input.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);

    input.remove();
  });
});
