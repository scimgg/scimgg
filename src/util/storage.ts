/**
 * Preferences persist in localStorage, not cookies, which ride every request and can overflow
 * request headers.
 */

import { log } from './Logger';

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

/** Describes this device, not the player's preferences, so it never moves to another one. */
export const DEVICE_MODE_STORAGE_KEY = 'osrs-yama-device-mode';

/**
 * Every key the app stores, and whether an export carries it. An export is a file players share, so a
 * key for anything but their own preferences and progress (a player name, a history, a fact about
 * this device) is false. Typed, so a new key does not compile until this is decided for it; a stored
 * key not listed here, such as an older build's or another app's on the same origin, is never exported.
 */
const SETTING_KEYS = {
  'colosseum-layout-map-rotation': true,
  'inferno-layout-map-rotation': true,
  'inferno-practice-shortcuts-expanded': true,
  'inferno-rail-shortcuts-expanded': true,
  'osrs-anti-drag': true,
  'osrs-boss-health-bar': true,
  'osrs-custom-equipment-presets': true,
  'osrs-encounter-equipment': true,
  'osrs-inventory-tags': true,
  'osrs-line-markers': true,
  'osrs-npc-highlights': true,
  'osrs-panel-filters': true,
  'osrs-player-stats': true,
  'osrs-slot-picker-show-unverified': true,
  'osrs-tile-indicators': true,
  'osrs-tile-markers': true,
  'osrs-training-help': true,
  'osrs-training-progress': true,
  'osrs-tutorial-progress': true,
  'osrs-unified-keybinds': true,
  'osrs-xp-drops': true,
  [DEVICE_MODE_STORAGE_KEY]: false,
  'osrs-yama-settings': true,
  'practice-options-expanded': true,
} as const satisfies Record<string, boolean>;
export type SettingKey = keyof typeof SETTING_KEYS;

/** Whether an export carries this key and an import replaces it. */
export function isTransferableKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTING_KEYS, key) && SETTING_KEYS[key as SettingKey];
}

/** Set once imported settings are stored: the page still holds the old ones and must not save them back. */
let _awaitingReload = false;

export function isAwaitingReload(): boolean {
  return _awaitingReload;
}

/** The UI harness namespace prevents same-origin runs from overwriting developer settings. */
let _namespace = '';

export function setStorageNamespace(namespace: string): void {
  _namespace = namespace;
}

/** Namespaced persistence must disable cross-window sync; broadcasts would overwrite a real app tab. */
export function isStorageNamespaced(): boolean {
  return _namespace !== '';
}

function namespaced(key: string): string {
  return _namespace ? `${_namespace}${key}` : key;
}

export function loadSetting<T>(key: SettingKey): T | null {
  if (!isBrowser) return null;

  try {
    const stored = localStorage.getItem(namespaced(key));
    if (stored !== null) {
      try {
        return JSON.parse(stored) as T;
      } catch {
        localStorage.removeItem(namespaced(key));
      }
    }
  } catch {
    // localStorage access can throw in sandboxed contexts.
  }

  return null;
}

export function saveSetting<T>(key: SettingKey, value: T): boolean {
  if (!isBrowser || _awaitingReload) return false;
  try {
    const json = JSON.stringify(value);
    if (json === undefined) return false;

    try {
      localStorage.setItem(namespaced(key), json);
    } catch (err) {
      log.warn('Storage', `Failed to persist "${key}" to localStorage`, err);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function deleteSetting(key: SettingKey): void {
  if (!isBrowser || _awaitingReload) return;
  try {
    localStorage.removeItem(namespaced(key));
  } catch {}
}

/** Every transferable setting's raw JSON, by key without the namespace. */
function readRawSettings(): Map<SettingKey, string> {
  const raw = new Map<SettingKey, string>();
  for (let i = 0; i < localStorage.length; i++) {
    const stored = localStorage.key(i);
    if (stored === null || !stored.startsWith(_namespace)) continue;
    const key = stored.slice(_namespace.length);
    const json = isTransferableKey(key) ? localStorage.getItem(stored) : null;
    if (json !== null) raw.set(key as SettingKey, json);
  }
  return raw;
}

function writeRawSettings(raw: ReadonlyMap<SettingKey, string>): void {
  for (const key of readRawSettings().keys()) localStorage.removeItem(namespaced(key));
  for (const [key, json] of raw) localStorage.setItem(namespaced(key), json);
}

export function loadAllSettings(): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  if (!isBrowser) return settings;
  try {
    for (const [key, json] of readRawSettings()) {
      try {
        settings[key] = JSON.parse(json);
      } catch {
        // Corrupt: `loadSetting` reads it as absent too.
      }
    }
  } catch {
    // localStorage access can throw in sandboxed contexts.
  }
  return settings;
}

/**
 * Makes `settings` all the transferable settings stored: a key it lacks goes back to its default. All or
 * nothing, so a full localStorage leaves the old settings in place and returns false. After a
 * success nothing more is saved from this page, and the caller must reload it.
 */
export function replaceAllSettings(settings: Readonly<Record<string, unknown>>): boolean {
  if (!isBrowser || _awaitingReload) return false;
  try {
    const next = new Map<SettingKey, string>();
    for (const [key, value] of Object.entries(settings)) {
      if (isTransferableKey(key)) next.set(key, JSON.stringify(value));
    }
    const previous = readRawSettings();
    try {
      writeRawSettings(next);
    } catch (err) {
      log.warn('Storage', 'Failed to store imported settings', err);
      writeRawSettings(previous);
      return false;
    }
    _awaitingReload = true;
    return true;
  } catch {
    return false;
  }
}
