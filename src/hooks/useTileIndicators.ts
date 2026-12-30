import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_TILE_INDICATOR_CONFIG,
  type TileIndicatorConfig,
  type TileIndicatorStyle,
} from '../types/tileIndicators';
import { loadSetting, saveSetting } from '../util/storage';

const STORAGE_KEY = 'osrs-tile-indicators';

interface TileIndicatorStorage {
  enabled: boolean;
  config: TileIndicatorConfig;
}

const DEFAULTS: TileIndicatorStorage = {
  enabled: true,
  config: DEFAULT_TILE_INDICATOR_CONFIG,
};

type TileType = keyof TileIndicatorConfig;

function load(): TileIndicatorStorage {
  const stored = loadSetting<Partial<TileIndicatorStorage>>(STORAGE_KEY);
  if (!stored) return { ...DEFAULTS };

  return {
    enabled: typeof stored.enabled === 'boolean' ? stored.enabled : DEFAULTS.enabled,
    config: normalizeTileIndicatorConfig(stored.config),
  };
}

/** A stored or recorded indicator config as a trusted one, each style field falling back to its default. */
export function normalizeTileIndicatorConfig(raw: unknown): TileIndicatorConfig {
  const config = raw !== null && typeof raw === 'object' ? (raw as Partial<Record<TileType, unknown>>) : {};
  return {
    trueTile: mergeStyle(styleOf(config.trueTile), DEFAULTS.config.trueTile),
    hoverTile: mergeStyle(styleOf(config.hoverTile), DEFAULTS.config.hoverTile),
    destinationTile: mergeStyle(styleOf(config.destinationTile), DEFAULTS.config.destinationTile),
  };
}

function styleOf(raw: unknown): Partial<TileIndicatorStyle> | undefined {
  return raw !== null && typeof raw === 'object' ? (raw as Partial<TileIndicatorStyle>) : undefined;
}

/** What the scene draws: every indicator off while the plugin is. */
export function effectiveTileIndicatorConfig(enabled: boolean, config: TileIndicatorConfig): TileIndicatorConfig {
  if (enabled) return config;
  return {
    trueTile: { ...config.trueTile, enabled: false },
    hoverTile: { ...config.hoverTile, enabled: false },
    destinationTile: { ...config.destinationTile, enabled: false },
  };
}

function mergeStyle(
  partial: Partial<TileIndicatorStyle> | undefined,
  defaults: TileIndicatorStyle,
): TileIndicatorStyle {
  if (!partial) return { ...defaults };
  return {
    enabled: typeof partial.enabled === 'boolean' ? partial.enabled : defaults.enabled,
    color: typeof partial.color === 'string' ? partial.color : defaults.color,
    opacity:
      typeof partial.opacity === 'number' && !Number.isNaN(partial.opacity)
        ? clamp01(partial.opacity)
        : defaults.opacity,
    width:
      typeof partial.width === 'number' && !Number.isNaN(partial.width)
        ? Math.max(0.5, Math.min(10, partial.width))
        : defaults.width,
    cornerOnly: typeof partial.cornerOnly === 'boolean' ? partial.cornerOnly : defaults.cornerOnly,
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function useTileIndicators() {
  const [state, setState] = useState<TileIndicatorStorage>(load);
  const isInitial = useRef(true);

  useEffect(() => {
    if (isInitial.current) {
      isInitial.current = false;
      return;
    }
    saveSetting(STORAGE_KEY, state);
  }, [state]);

  const toggleEnabled = useCallback(() => {
    setState((prev) => ({ ...prev, enabled: !prev.enabled }));
  }, []);

  const updateTileStyle = useCallback(
    <K extends keyof TileIndicatorStyle>(tileType: TileType, key: K, value: TileIndicatorStyle[K]) => {
      setState((prev) => ({
        ...prev,
        config: {
          ...prev.config,
          [tileType]: {
            ...prev.config[tileType],
            [key]: value,
          },
        },
      }));
    },
    [],
  );

  const effectiveConfig = useMemo(
    () => effectiveTileIndicatorConfig(state.enabled, state.config),
    [state.enabled, state.config],
  );

  return {
    enabled: state.enabled,
    config: effectiveConfig,
    toggleEnabled,
    updateTileStyle,
  } as const;
}
