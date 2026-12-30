import { REPLAY_PLUGIN_SETTING_KEYS, type ReplayPluginSettings } from '../core/replayPresentation';
import { normalizeInventoryTags } from '../hooks/useInventoryTags';
import { normalizeNpcHighlightEntries } from '../hooks/useNpcHighlights';
import { normalizeSettingValues } from '../hooks/usePersistedSettings';
import { normalizeTileIndicatorConfig } from '../hooks/useTileIndicators';
import { DEFAULT_HIGHLIGHT_MENU_ENTRIES, DEFAULT_NPC_HIGHLIGHT_COLOR } from '../types/npcHighlight';
import { DEFAULT_TILE_INDICATOR_CONFIG, type TileIndicatorConfig } from '../types/tileIndicators';
import { MAX_REPLAY_INVENTORY_TAGS, MAX_REPLAY_NPC_HIGHLIGHTS } from './format/limits';
import {
  isReplayItemIdKey,
  MAX_REPLAY_NPC_NAME_LENGTH,
  REPLAY_PLUGIN_COLOR,
  ReplayPluginSettingsSchema,
} from './format/presentationFormat';

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function pluginColor(color: string, fallback: string): string {
  return REPLAY_PLUGIN_COLOR.test(color) ? color : fallback;
}

function withValidColors(config: TileIndicatorConfig): TileIndicatorConfig {
  const valid = (indicator: keyof TileIndicatorConfig) => ({
    ...config[indicator],
    color: pluginColor(config[indicator].color, DEFAULT_TILE_INDICATOR_CONFIG[indicator].color),
  });
  return {
    trueTile: valid('trueTile'),
    hoverTile: valid('hoverTile'),
    destinationTile: valid('destinationTile'),
  };
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Plugin settings, live or from a recording, as values both the wire format and the app accept. Each
 * part goes through the same parser its stored copy does, and a color no picker writes takes its
 * default (a tag with one is dropped). Null when the source holds none, so playback falls back to the
 * viewer's settings.
 */
export function normalizeReplayPluginSettings(raw: unknown): ReplayPluginSettings | null {
  if (raw === null || typeof raw !== 'object') return null;
  const source = record(raw);
  const npcHighlights = record(source.npcHighlights);
  const tileIndicators = record(source.tileIndicators);
  const inventoryTags = record(source.inventoryTags);
  const tags = Object.entries(normalizeInventoryTags(inventoryTags.tags))
    .filter(([itemId, color]) => isReplayItemIdKey(itemId) && REPLAY_PLUGIN_COLOR.test(color))
    .slice(0, MAX_REPLAY_INVENTORY_TAGS);
  const plugins: ReplayPluginSettings = {
    settings: normalizeSettingValues(REPLAY_PLUGIN_SETTING_KEYS, source.settings),
    npcHighlights: {
      entries: normalizeNpcHighlightEntries(npcHighlights.entries)
        .filter((entry) => Number.isSafeInteger(entry.npcTypeId) && entry.npcTypeId >= 0)
        .map((entry) => ({
          ...entry,
          npcName: entry.npcName.slice(0, MAX_REPLAY_NPC_NAME_LENGTH),
          color: pluginColor(entry.color, DEFAULT_NPC_HIGHLIGHT_COLOR),
        }))
        .slice(0, MAX_REPLAY_NPC_HIGHLIGHTS),
      show: flag(npcHighlights.show, true),
      colorMenuEntries: flag(npcHighlights.colorMenuEntries, DEFAULT_HIGHLIGHT_MENU_ENTRIES),
    },
    tileIndicators: {
      enabled: flag(tileIndicators.enabled, true),
      config: withValidColors(normalizeTileIndicatorConfig(tileIndicators.config)),
    },
    inventoryTags: { tags: Object.fromEntries(tags), show: flag(inventoryTags.show, true) },
  };
  if (import.meta.env.DEV && !ReplayPluginSettingsSchema.safeParse(plugins).success) {
    throw new Error('Normalized plugin settings do not satisfy the replay schema');
  }
  return plugins;
}
