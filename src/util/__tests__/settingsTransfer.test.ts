// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

async function loadModules() {
  // Fresh each time: a successful import stops all saving until the page reloads.
  vi.resetModules();
  return { ...(await import('../storage')), ...(await import('../settingsTransfer')) };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('moves every setting to another browser, and resets what the export does not have', async () => {
  const source = await loadModules();
  source.saveSetting('osrs-yama-settings', { fov: 60 });
  source.saveSetting('inferno-layout-map-rotation', 90);
  localStorage.setItem('another-app', '"private"');
  const text = source.exportSettings(new Date('2026-12-28T10:00:00Z'));
  expect(text).not.toContain('another-app');

  localStorage.clear();
  localStorage.setItem('another-app', '"kept"');
  const target = await loadModules();
  target.saveSetting('osrs-yama-settings', { fov: 90 });
  target.saveSetting('osrs-anti-drag', { enabled: true });
  const parsed = target.parseSettingsExport(text);
  expect(parsed?.exportedAt?.toISOString()).toBe('2026-12-28T10:00:00.000Z');
  expect(target.replaceAllSettings(parsed!.settings)).toBe(true);

  expect(target.loadAllSettings()).toEqual({ 'osrs-yama-settings': { fov: 60 }, 'inferno-layout-map-rotation': 90 });
  expect(localStorage.getItem('another-app')).toBe('"kept"');
});

it('leaves each device its own phone or desktop choice', async () => {
  const { saveSetting, loadSetting, loadAllSettings, parseSettingsExport, replaceAllSettings } = await loadModules();
  saveSetting('osrs-yama-device-mode', 'mobile');
  expect(loadAllSettings()).toEqual({});
  const parsed = parseSettingsExport(
    '{"format":"scimgg-settings","version":1,"settings":{"osrs-yama-device-mode":"desktop"}}',
  );
  expect(replaceAllSettings(parsed!.settings)).toBe(true);
  expect(loadSetting('osrs-yama-device-mode')).toBe('mobile');
});

it('neither exports nor touches a stored key it does not list, whatever its prefix', async () => {
  const { exportSettings, parseSettingsExport, replaceAllSettings, saveSetting } = await loadModules();
  saveSetting('osrs-anti-drag', { enabled: true });
  localStorage.setItem('osrs-player-name', '"Some Player"');
  const text = exportSettings();
  expect(Object.keys(JSON.parse(text).settings)).toEqual(['osrs-anti-drag']);
  expect(text).not.toContain('Some Player');

  const parsed = parseSettingsExport(
    '{"format":"scimgg-settings","version":1,"settings":{"osrs-player-name":"Another Player"}}',
  );
  expect(parsed?.settings).toEqual({});
  expect(replaceAllSettings(parsed!.settings)).toBe(true);
  expect(localStorage.getItem('osrs-player-name')).toBe('"Some Player"');
});

it('keeps the old page from saving over an import', async () => {
  const { replaceAllSettings, isAwaitingReload, saveSetting, deleteSetting, loadSetting } = await loadModules();
  expect(isAwaitingReload()).toBe(false);
  replaceAllSettings({ 'osrs-anti-drag': { enabled: true } });
  expect(isAwaitingReload()).toBe(true);
  expect(saveSetting('osrs-anti-drag', { enabled: false })).toBe(false);
  deleteSetting('osrs-anti-drag');
  expect(loadSetting('osrs-anti-drag')).toEqual({ enabled: true });
});

it('puts the old settings back when the new ones do not fit', async () => {
  const { replaceAllSettings, saveSetting, loadAllSettings } = await loadModules();
  saveSetting('osrs-anti-drag', { enabled: true });
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (value.length > 100) throw new DOMException('full', 'QuotaExceededError');
    setItem.call(this, key, value);
  });
  expect(replaceAllSettings({ 'osrs-xp-drops': {}, 'osrs-inventory-tags': 'x'.repeat(200) })).toBe(false);
  expect(loadAllSettings()).toEqual({ 'osrs-anti-drag': { enabled: true } });
  expect(saveSetting('osrs-anti-drag', { enabled: false })).toBe(true);
});

it('stays inside the harness namespace', async () => {
  const { setStorageNamespace, saveSetting, loadAllSettings, replaceAllSettings } = await loadModules();
  localStorage.setItem('osrs-anti-drag', '{"enabled":true}');
  setStorageNamespace('ui-harness:');
  saveSetting('osrs-xp-drops', 1);
  expect(loadAllSettings()).toEqual({ 'osrs-xp-drops': 1 });
  replaceAllSettings({});
  expect(loadAllSettings()).toEqual({});
  expect(localStorage.getItem('osrs-anti-drag')).toBe('{"enabled":true}');
});

it('refuses text that is not an export, and drops keys that are not the app’s', async () => {
  const { parseSettingsExport } = await loadModules();
  for (const text of ['', 'nope', 'null', '[]', '{}', '{"format":"scimgg-settings","version":1,"settings":[]}']) {
    expect(parseSettingsExport(text), text).toBeNull();
  }
  expect(parseSettingsExport('{"format":"scimgg-settings","version":2,"settings":{}}')).toBeNull();
  const parsed = parseSettingsExport(
    '{"format":"scimgg-settings","version":1,"settings":{"osrs-xp-drops":1,"yamaDebug":"1"}}',
  );
  expect(parsed).toEqual({ exportedAt: null, settings: { 'osrs-xp-drops': 1 } });
});
