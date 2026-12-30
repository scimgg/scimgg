export const PLUGIN_KEYBINDS = {
  zukSetTimerAdvance: { label: 'Advance timer', group: 'Zuk Set Timer', setting: 'zukSetTimer', defaultKey: 'Z' },
  zukSetTimerReset: { label: 'Reset timer', group: 'Zuk Set Timer', setting: 'zukSetTimer', defaultKey: 'Shift+Z' },
  zukSetTimerReveal: { label: 'Show actual', group: 'Zuk Set Timer', setting: 'zukSetTimer', defaultKey: 'X' },
  // No mechanics toggle owns it. The plugin-hub default, backtick, is a dead key on some layouts, which cannot be bound.
  // Restarts the Tick Counter too; the name stays because saved keybinds use it.
  visualTicksReset: {
    label: 'Restart count',
    group: 'Tick plugins',
    setting: undefined,
    defaultKey: 'T',
  },
} as const;

export type PluginKeybindAction = keyof typeof PLUGIN_KEYBINDS;
export type PluginKeybindMap = Record<PluginKeybindAction, string>;
export const PLUGIN_KEYBIND_ACTIONS = [
  'zukSetTimerAdvance',
  'zukSetTimerReset',
  'zukSetTimerReveal',
  'visualTicksReset',
] as const;
export const DEFAULT_PLUGIN_KEYBINDS: PluginKeybindMap = {
  zukSetTimerAdvance: PLUGIN_KEYBINDS.zukSetTimerAdvance.defaultKey,
  zukSetTimerReset: PLUGIN_KEYBINDS.zukSetTimerReset.defaultKey,
  zukSetTimerReveal: PLUGIN_KEYBINDS.zukSetTimerReveal.defaultKey,
  visualTicksReset: PLUGIN_KEYBINDS.visualTicksReset.defaultKey,
};

export const PLUGIN_KEYBIND_HELP: Readonly<Record<string, string>> = {
  'Zuk Set Timer': 'Active during Zuk while Set Timer is on. Changes save immediately.',
  'Tick plugins': 'Restarts the Tick Counter and Visual Ticks together. Active while either plugin is on.',
};
