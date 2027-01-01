/**
 * The two bindings that act while held: Adjust layout (move, resize and reset panels) and Drag
 * camera. Everything that asks whether either key is down asks here, never `event.altKey`: Alt is
 * only Adjust layout's default.
 */
import { useSyncExternalStore } from 'react';
import { KEYBINDS_UPDATED_EVENT, loadUnifiedKeybindStore } from '../hooks/keybindStore';
import { matchesKeyboardKey, sideButtonKey } from '../util/hotkey';
import { isSyntheticInput } from './inputProvenance';
import { getModifiers, isEditableTarget, isKeyHeld, subscribeHeldKeys, subscribeModifiers } from './keyState';

/** A mouse or wheel event. Its own flags beat the store: they are the state at that press, and a replay's synthetic events carry none. */
type ModifierFlags = Pick<MouseEvent, 'altKey' | 'ctrlKey'>;
type LayoutKeyListener = (held: boolean) => void;

// Read on every mousemove and wheel, so the stored keys are parsed once and again only when they change.
let boundKeys: { readonly adjustLayout: string; readonly dragCamera: string } | null = null;
let watchingStore = false;

function getBoundKeys() {
  if (boundKeys) return boundKeys;
  if (!watchingStore && typeof window !== 'undefined') {
    watchingStore = true;
    window.addEventListener(KEYBINDS_UPDATED_EVENT, () => {
      boundKeys = null;
      publish();
    });
  }
  const { ui, camera } = loadUnifiedKeybindStore();
  boundKeys = { adjustLayout: ui.adjustLayout, dragCamera: camera.dragCamera };
  return boundKeys;
}

function isHeld(key: string, event?: ModifierFlags): boolean {
  if (key === '') return false;
  if (key === 'Alt') return event ? event.altKey : getModifiers().alt;
  if (key === 'Control') return event ? event.ctrlKey : getModifiers().ctrl;
  // An ordinary key is also typed, and is part of the browser's chords (Ctrl+C, Cmd+V).
  if (isSyntheticInput() || isEditableTarget(document.activeElement)) return false;
  const { ctrl, meta } = getModifiers();
  return !ctrl && !meta && isKeyHeld(key);
}

/** The key bound to Adjust layout, as stored; empty when unbound. Format it with `formatKeyName`. */
export function getLayoutKey(): string {
  return getBoundKeys().adjustLayout;
}

/** Pass the mouse or wheel event being handled, where there is one. */
export function isLayoutKeyHeld(event?: ModifierFlags): boolean {
  return isHeld(getBoundKeys().adjustLayout, event);
}

/** Pass the mouse event being handled, where there is one. */
export function isDragCameraKeyHeld(event?: ModifierFlags): boolean {
  return isHeld(getBoundKeys().dragCamera, event);
}

/**
 * Whether Drag camera is bound to this side button (`MouseEvent.button`). Such a button turns the
 * camera by itself, as the middle one does, so {@link isDragCameraKeyHeld} never reports it.
 */
export function isDragCameraButton(button: number): boolean {
  const key = sideButtonKey(button);
  return key !== undefined && getBoundKeys().dragCamera === key;
}

/** Whether a pressed key is one of the two, so a fixed shortcut on the same key stays quiet. */
export function isHoldBindingKey(key: string): boolean {
  const { adjustLayout, dragCamera } = getBoundKeys();
  return matchesKeyboardKey(key, adjustLayout) || matchesKeyboardKey(key, dragCamera);
}

const listeners = new Set<LayoutKeyListener>();
let published = false;
let stopWatching: (() => void) | null = null;

/** Wakes subscribers only when Adjust layout goes down or up, never for another key. */
function publish(): void {
  if (listeners.size === 0) return;
  const held = isLayoutKeyHeld();
  if (held === published) return;
  published = held;
  for (const listener of listeners) listener(held);
}

function startWatching(): () => void {
  const stops = [subscribeModifiers(publish), subscribeHeldKeys(publish)];
  // Focus moving into or out of a text field starts or ends typing under a held key.
  document.addEventListener('focusin', publish);
  document.addEventListener('focusout', publish);
  return () => {
    for (const stop of stops) stop();
    document.removeEventListener('focusin', publish);
    document.removeEventListener('focusout', publish);
  };
}

export function subscribeLayoutKey(listener: LayoutKeyListener): () => void {
  if (listeners.size === 0) {
    stopWatching = startWatching();
    published = isLayoutKeyHeld();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stopWatching?.();
    stopWatching = null;
  };
}

// While subscribed, the published value rather than a fresh read, so every component agrees with the last notification.
const getSnapshot = () => (listeners.size > 0 ? published : isLayoutKeyHeld());

export function useLayoutKeyHeld(): boolean {
  return useSyncExternalStore(subscribeLayoutKey, getSnapshot, () => false);
}
