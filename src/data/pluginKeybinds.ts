export const PLUGIN_KEYBINDS = {
  zukSetTimerAdvance: { label: 'Advance timer', group: 'Zuk Set Timer', setting: 'zukSetTimer', defaultKey: 'Z' },
  zukSetTimerReset: { label: 'Reset timer', group: 'Zuk Set Timer', setting: 'zukSetTimer', defaultKey: 'Shift+Z' },
  zukSetTimerReveal: { label: 'Show actual', group: 'Zuk Set Timer', setting: 'zukSetTimer', defaultKey: 'X' },
  // No mechanics toggle owns it. The plugin-hub default, backtick, is a dead key on some layouts, which cannot be bound.
  visualTicksReset: { label: 'Restart count', group: 'Visual Ticks', setting: undefined, defaultKey: 'T' },
  // Unbound, as in the plugin-hub plugin.
  tickCounterReset: { label: 'Restart count', group: 'Tick Counter', setting: undefined, defaultKey: '' },
} as const;

export type PluginKeybindAction = keyof typeof PLUGIN_KEYBINDS;
export type PluginKeybindMap = Record<PluginKeybindAction, string>;
export const PLUGIN_KEYBIND_ACTIONS = [
  'zukSetTimerAdvance',
  'zukSetTimerReset',
  'zukSetTimerReveal',
  'visualTicksReset',
  'tickCounterReset',
] as const;
export const DEFAULT_PLUGIN_KEYBINDS: PluginKeybindMap = {
  zukSetTimerAdvance: PLUGIN_KEYBINDS.zukSetTimerAdvance.defaultKey,
  zukSetTimerReset: PLUGIN_KEYBINDS.zukSetTimerReset.defaultKey,
  zukSetTimerReveal: PLUGIN_KEYBINDS.zukSetTimerReveal.defaultKey,
  visualTicksReset: PLUGIN_KEYBINDS.visualTicksReset.defaultKey,
  tickCounterReset: PLUGIN_KEYBINDS.tickCounterReset.defaultKey,
};

export const PLUGIN_KEYBIND_HELP: Readonly<Record<string, string>> = {
  'Zuk Set Timer': 'Active during Zuk while Set Timer is on. Changes save immediately.',
  'Visual Ticks': 'Makes the current tick the first. Active while the Visual Ticks plugin is on.',
  'Tick Counter': 'Makes the current tick the first. Active while the Tick Counter plugin is on.',
};
