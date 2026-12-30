// @vitest-environment happy-dom
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KEYBINDS_UPDATED_EVENT,
  type KeybindingTarget,
  saveKeybindingChanges,
  UNIFIED_KEYBINDS_KEY,
} from '../../hooks/keybindStore';
import * as storage from '../../util/storage';
import {
  isDragCameraKeyHeld,
  isHoldBindingKey,
  isLayoutKeyHeld,
  subscribeLayoutKey,
  useLayoutKeyHeld,
} from '../holdKeys';
import { runSyntheticInput } from '../inputProvenance';
import { captureKeybind } from '../keybindCapture';
import { __resetKeyStateForTest, getModifiers, suppressKeyUntilRelease } from '../keyState';

const LAYOUT: KeybindingTarget = { domain: 'ui', action: 'adjustLayout' };
const CAMERA: KeybindingTarget = { domain: 'camera', action: 'dragCamera' };
const bind = (target: KeybindingTarget, value: string) =>
  act(() => {
    saveKeybindingChanges([{ target, value }], true);
  });
const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, { key, code: `code-${key}`, ...init });
const release = (key: string) => fireEvent.keyUp(document.body, { key, code: `code-${key}` });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  __resetKeyStateForTest();
  storage.deleteSetting(UNIFIED_KEYBINDS_KEY);
  window.dispatchEvent(new Event(KEYBINDS_UPDATED_EVENT));
  document.body.innerHTML = '';
});

describe('useLayoutKeyHeld', () => {
  it('reads an already-held Alt from the modifier store on its first render', () => {
    getModifiers();
    fireEvent.keyDown(window, { key: 'Alt', altKey: true });
    const observed: boolean[] = [];
    const view = renderHook(() => {
      const held = useLayoutKeyHeld();
      observed.push(held);
      return held;
    });
    expect(observed).toEqual([true]);
    fireEvent.blur(window);
    expect(view.result.current).toBe(false);
  });

  it('subscribes only to Alt changes, not unrelated modifier changes', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return useLayoutKeyHeld();
    });
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(renders).toBe(1);
    fireEvent.keyDown(window, { key: 'Alt', shiftKey: true, altKey: true });
    expect(result.current).toBe(true);
    const afterAlt = renders;
    fireEvent.keyUp(window, { key: 'Shift', altKey: true });
    expect(renders).toBe(afterAlt);
    fireEvent.keyUp(window, { key: 'Alt' });
    expect(result.current).toBe(false);
  });

  it('follows a letter binding, and Alt no longer counts', () => {
    bind(LAYOUT, 'l');
    const { result } = renderHook(useLayoutKeyHeld);
    press('Alt', { altKey: true });
    expect(result.current).toBe(false);
    release('Alt');
    press('l');
    expect(result.current).toBe(true);
    // Shift is the snap modifier, pressed while the key is down.
    press('Shift', { shiftKey: true });
    expect(result.current).toBe(true);
    release('l');
    expect(result.current).toBe(false);
  });

  it('is told of its own key and no other', () => {
    bind(LAYOUT, 'l');
    const listener = vi.fn();
    const stop = subscribeLayoutKey(listener);
    for (const key of ['w', 'a', 'F5']) {
      press(key);
      release(key);
    }
    expect(listener).not.toHaveBeenCalled();
    press('l');
    press('l', { repeat: true });
    press('w');
    release('w');
    release('l');
    expect(listener.mock.calls).toEqual([[true], [false]]);
    stop();
    press('l');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('reacts to rebinding while a key is down', () => {
    const { result } = renderHook(useLayoutKeyHeld);
    press('k');
    expect(result.current).toBe(false);
    bind(LAYOUT, 'k');
    expect(result.current).toBe(true);
    bind(LAYOUT, 'Alt');
    expect(result.current).toBe(false);
    bind(LAYOUT, '');
    press('Alt', { altKey: true });
    expect(result.current).toBe(false);
  });

  it('lets go of a letter on blur, on the stuck-key sweep and when its press is spent on a dismissal', () => {
    vi.useFakeTimers();
    bind(LAYOUT, 'l');
    const { result } = renderHook(useLayoutKeyHeld);
    press('l');
    fireEvent.blur(window);
    expect(result.current).toBe(false);

    press('l');
    press('l', { repeat: true });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(2500));
    expect(result.current).toBe(false);

    press('l');
    expect(result.current).toBe(true);
    act(() => suppressKeyUntilRelease(new KeyboardEvent('keydown', { key: 'l', code: 'code-l' })));
    expect(result.current).toBe(false);
  });
});

describe('isLayoutKeyHeld', () => {
  it('ignores a letter typed into a text field, but not a modifier', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    bind(LAYOUT, 'l');
    const { result } = renderHook(useLayoutKeyHeld);
    act(() => input.focus());
    fireEvent.keyDown(input, { key: 'l', code: 'KeyL' });
    expect(isLayoutKeyHeld()).toBe(false);
    expect(result.current).toBe(false);
    act(() => input.blur());
    expect(result.current).toBe(true);
    act(() => input.focus());
    expect(result.current).toBe(false);

    bind(LAYOUT, 'Alt');
    fireEvent.keyDown(input, { key: 'Alt', altKey: true });
    expect(isLayoutKeyHeld()).toBe(true);
  });

  it('ignores a letter while a keybind records, in a Ctrl chord, and under a replay event', () => {
    getModifiers(); // starts tracking, as any mounted panel does
    bind(LAYOUT, 'c');
    press('c');
    expect(isLayoutKeyHeld()).toBe(true);
    runSyntheticInput(() => expect(isLayoutKeyHeld()).toBe(false));
    const stop = captureKeybind(() => true);
    expect(isLayoutKeyHeld()).toBe(false);
    stop();
    release('c');
    press('Control', { ctrlKey: true });
    press('c', { ctrlKey: true });
    expect(isLayoutKeyHeld()).toBe(false);
  });

  it("takes a modifier from the event's own flags", () => {
    const flags = { altKey: false, ctrlKey: false };
    press('Alt', { altKey: true });
    expect(isLayoutKeyHeld(flags)).toBe(false);
    expect(isLayoutKeyHeld({ ...flags, altKey: true })).toBe(true);
    bind(LAYOUT, 'Control');
    expect(isLayoutKeyHeld({ ...flags, altKey: true })).toBe(false);
    expect(isLayoutKeyHeld({ ...flags, ctrlKey: true })).toBe(true);
  });

  it('reads the stored keys once, not on every event', () => {
    isLayoutKeyHeld();
    const load = vi.spyOn(Storage.prototype, 'getItem');
    for (let i = 0; i < 50; i++) {
      isLayoutKeyHeld();
      isDragCameraKeyHeld();
    }
    expect(load).not.toHaveBeenCalled();
  });
});

it('tracks Drag camera separately, unbound until the player sets it', () => {
  getModifiers();
  const alt = { altKey: true, ctrlKey: false };
  expect(isDragCameraKeyHeld(alt)).toBe(false);
  bind(CAMERA, 'Alt');
  expect(isDragCameraKeyHeld(alt)).toBe(true);
  expect(isLayoutKeyHeld(alt)).toBe(false);
  press('l');
  expect(isLayoutKeyHeld(alt)).toBe(true);
  expect(isHoldBindingKey('L')).toBe(true);
  expect(isHoldBindingKey(' ')).toBe(false);
});
