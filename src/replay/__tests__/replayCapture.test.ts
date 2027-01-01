import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  REPLAY_PLUGIN_SETTING_KEYS,
  type ReplayOverlays,
  type ReplayPanelModes,
  type ReplayPluginSettings,
  type ReplayPresentationState,
} from '../../core/replayPresentation';
import { normalizeSettingValues, PERSISTED_SETTINGS_DEFAULTS } from '../../hooks/usePersistedSettings';
import { osmChromeScale } from '../../layout/osmClientLayout';
import type { WorkspacePresentationGeometry } from '../../layout/workspaceLayout';
import type { LineMarker } from '../../types/lineMarkers';
import { DEFAULT_NPC_HIGHLIGHT_COLOR } from '../../types/npcHighlight';
import {
  PRAYER_FILTER_DEFAULTS,
  type PrayerFilterOptions,
  SPELL_FILTER_DEFAULTS,
  type SpellFilterOptions,
} from '../../types/panelFilters';
import { DEFAULT_TILE_INDICATOR_CONFIG } from '../../types/tileIndicators';
import { DEFAULT_TILE_MARKER_WIDTH, type TileMarker } from '../../types/tileMarkers';
import {
  ReplayOverlaysSchema,
  ReplayPresentationStateSchema,
  type ReplayWireLineMarker,
  type ReplayWireOverlays,
  type ReplayWirePresentationState,
  type ReplayWireTileMarker,
} from '../format/presentationFormat';
import { projectReplayOverlays, projectReplayPresentation } from '../replayCapture';
import { normalizeReplayPluginSettings } from '../replayPluginSettings';

function validPresentation(): ReplayPresentationState {
  return {
    clientLayoutMode: 'fixed',
    frame: { width: 1360, height: 960 },
    insets: { left: 320, right: 0 },
    uiScale: 1.5,
    panels: {
      gamePanel: { x: 67, y: 186, anchorX: 'right', anchorY: 'bottom' },
      minimap: { x: 0, y: 0, anchorX: 'right', anchorY: 'top' },
      compactOrbs: { x: 202, y: 253, anchorX: 'right', anchorY: 'top' },
      infobox: { x: 2, y: 57, anchorX: 'right', anchorY: 'bottom' },
      zukSetTimer: null,
    },
    variants: {
      activeGamePanelTab: 'prayer',
      compactOrbsEnabled: true,
      compactOrbsLayout: 'horizontal',
      compactOrbsOrder: ['prayer', 'special', 'hitpoints', 'run'],
      infoboxPinTarget: 'hud',
      showCoordinates: false,
    },
  };
}

function validOverlays(): ReplayOverlays {
  return {
    tileMarkers: [{ x: 37, y: 25, color: '#2F5BFF', opacity: 1, fillOpacity: 0.35, label: 'stand here' }],
    showTileMarkers: true,
    showTileMarkerLabels: true,
    tileMarkerWidth: 3,
    lineMarkers: [{ x: 30, y: 30, orientation: 'horizontal', color: '#FF0000', opacity: 0.5 }],
    showLineMarkers: true,
    showLineMarkerLabels: false,
    lineMarkerWidth: 2,
  };
}

/** A recorder who turned the defaults off: the case a replay must not show as the viewer's. */
function validPlugins(): ReplayPluginSettings {
  return {
    settings: normalizeSettingValues(REPLAY_PLUGIN_SETTING_KEYS, {
      tileGridEnabled: true,
      vardorvisAdditionsEnabled: true,
      vardorvisAdditions: { ...PERSISTED_SETTINGS_DEFAULTS.vardorvisAdditions, drawPillars: false, hidePillars: true },
    }),
    npcHighlights: {
      entries: [{ npcName: 'Vardorvis', npcTypeId: 12223, mode: 'trueTile', color: '#00ffff' }],
      show: true,
      colorMenuEntries: true,
    },
    tileIndicators: {
      enabled: true,
      config: {
        trueTile: { enabled: false, color: '#0E8FDB', opacity: 0.84, width: 1.5, cornerOnly: false },
        hoverTile: { enabled: true, color: '#ED2420', opacity: 1, width: 1.5, cornerOnly: true },
        destinationTile: { enabled: true, color: '#FFFFFF', opacity: 0.5, width: 2, cornerOnly: false },
      },
    },
    inventoryTags: { tags: { '4151': '#ff0000' }, show: true },
  };
}

/** Derived so a new field is covered without being listed. */
function leafPaths(value: unknown, prefix: readonly string[] = []): string[][] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [[...prefix]];
  return Object.entries(value).flatMap(([key, child]) => leafPaths(child, [...prefix, key]));
}

function withValueAt<T>(root: T, path: readonly string[], value: unknown): T {
  const copy = structuredClone(root) as Record<string, unknown>;
  let cursor = copy;
  for (const key of path.slice(0, -1)) cursor = cursor[key] as Record<string, unknown>;
  cursor[path[path.length - 1] as string] = value;
  return copy as T;
}

/** Values a stored, broadcast or hand-edited profile has actually been seen to hold. */
const HOSTILE_VALUES = [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 'nope', [], {}, true];

describe('projectReplayPresentation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('passes a valid layout through untouched', () => {
    const presentation = validPresentation();

    expect(projectReplayPresentation(presentation, null)).toBe(presentation);
  });

  it('records a resolved overlay scale while preserving its absence', () => {
    const recorded = { ...validPresentation(), overlayScale: 4 / 3 };
    expect(projectReplayPresentation(recorded, null)).toBe(recorded);
    expect(ReplayPresentationStateSchema.parse(JSON.parse(JSON.stringify(recorded))).overlayScale).toBe(4 / 3);
    expect(projectReplayPresentation(validPresentation(), recorded)).not.toHaveProperty('overlayScale');
    expect(ReplayPresentationStateSchema.parse(validPresentation())).not.toHaveProperty('overlayScale');
  });

  it('keeps which order the quick-prayer setup was in, and its absence', () => {
    const withModes = (modes: Partial<ReplayPanelModes>): ReplayPresentationState => ({
      ...validPresentation(),
      variants: {
        ...validPresentation().variants,
        panelPresentation: {
          filters: {
            prayer: { hidden: [], order: ['piety'], filterOptions: PRAYER_FILTER_DEFAULTS },
            spellbook: { hidden: {}, order: {}, activeCategories: [], filterOptions: SPELL_FILTER_DEFAULTS },
          },
          modes: {
            prayerReordering: false,
            prayerFiltering: false,
            spellReordering: false,
            spellFiltering: false,
            quickPrayerSetupOpen: true,
            ...modes,
          },
        },
      },
    });
    const parsedModes = (presentation: ReplayPresentationState) =>
      ReplayPresentationStateSchema.parse(JSON.parse(JSON.stringify(projectReplayPresentation(presentation, null))))
        .variants.panelPresentation?.modes;
    expect(parsedModes(withModes({ quickPrayerUsesBookOrder: true }))?.quickPrayerUsesBookOrder).toBe(true);
    expect(parsedModes(withModes({}))).not.toHaveProperty('quickPrayerUsesBookOrder');
  });

  it.each([0, -1, 9, Infinity, NaN, 'auto', null])('rejects invalid recorded overlay scale %s', (overlayScale) => {
    const candidate = withValueAt(validPresentation(), ['overlayScale'], overlayScale);
    expect(ReplayPresentationStateSchema.safeParse(candidate).success).toBe(false);
    expect(() => projectReplayPresentation(candidate, null)).toThrow(/overlayScale/);
    vi.stubEnv('MODE', 'production');
    expect(projectReplayPresentation(candidate, { ...validPresentation(), overlayScale: 1.5 }).overlayScale).toBe(1.5);
    expect(projectReplayPresentation(candidate, null).overlayScale).toBeUndefined();
  });

  it.each([
    [['overlayScales'], { zukSetTimer: 2 }],
    [['toolsScale'], 2],
    [['variants', 'hudCollapsed'], true],
  ])('rejects the unknown field %j', (path, value) => {
    const candidate = withValueAt(validPresentation(), path, value);
    expect(ReplayPresentationStateSchema.safeParse(candidate).success).toBe(false);
  });

  describe('workspace geometry', () => {
    const workspace: WorkspacePresentationGeometry = { width: 1360, height: 960 };

    it('copies valid workspace geometry without aliasing the candidate', () => {
      const candidate = { ...validPresentation(), workspace };

      const projected = projectReplayPresentation(candidate, null);

      expect(projected.workspace).toEqual(workspace);
      expect(projected.workspace).not.toBe(workspace);
    });

    it('preserves valid workspace geometry when another field needs projection', () => {
      vi.stubEnv('MODE', 'production');
      const candidate = { ...validPresentation(), workspace, uiScale: Number.NaN };

      const projected = projectReplayPresentation(candidate, null);

      expect(projected.workspace).toEqual(workspace);
      expect(projected.workspace).not.toBe(workspace);
    });

    it.each([
      { ...workspace, width: -1 },
      { ...workspace, height: Number.POSITIVE_INFINITY },
      { ...workspace, width: 1361 },
      { ...workspace, height: 959 },
    ])('falls back to compatible previous geometry when workspace is invalid: %j', (invalid) => {
      vi.stubEnv('MODE', 'production');
      const previous = { ...validPresentation(), workspace };

      const projected = projectReplayPresentation({ ...previous, workspace: invalid }, previous);

      expect(projected.workspace).toEqual(workspace);
      expect(projected.workspace).not.toBe(workspace);
      expect(ReplayPresentationStateSchema.safeParse(projected).success).toBe(true);
    });

    it('drops invalid workspace geometry when the new frame no longer matches the previous workspace', () => {
      vi.stubEnv('MODE', 'production');
      const previous = { ...validPresentation(), workspace };
      const candidate = { ...previous, frame: { width: 1800, height: 960 } };

      const projected = projectReplayPresentation(candidate, previous);

      expect(projected).not.toHaveProperty('workspace');
      expect(projected.frame).toEqual(candidate.frame);
      expect(ReplayPresentationStateSchema.safeParse(projected).success).toBe(true);
    });

    it('drops invalid workspace geometry when there is no previous workspace', () => {
      vi.stubEnv('MODE', 'production');
      const candidate = { ...validPresentation(), workspace: { ...workspace, width: 0 } };

      const projected = projectReplayPresentation(candidate, null);

      expect(projected).not.toHaveProperty('workspace');
    });

    it('preserves absent workspace geometry even when the previous presentation had a workspace', () => {
      vi.stubEnv('MODE', 'production');
      const candidate = { ...validPresentation(), uiScale: Number.NaN };

      const projected = projectReplayPresentation(candidate, { ...validPresentation(), workspace });

      expect(projected).not.toHaveProperty('workspace');
    });
  });

  describe('Mobile layout', () => {
    const mobilePresentation = (): ReplayPresentationState => ({
      ...validPresentation(),
      clientLayoutMode: 'mobile',
      safeAreaInsets: { top: 0, right: 34, bottom: 21, left: 47 },
      // 175% on a DPR 3 phone.
      mobileChromeScale: 1.75 / 3,
      frame: { width: 844, height: 390 },
      insets: { left: 0, right: 0 },
    });

    it('records Mobile as itself, with its safe area and chrome scale', () => {
      const presentation = mobilePresentation();

      expect(projectReplayPresentation(presentation, null)).toBe(presentation);
    });

    it('preserves the actual chrome scale above 16 without falling back for an uneven viewport', () => {
      vi.stubEnv('MODE', 'production');
      const frame = { width: 15356, height: 8636 };
      const safeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };
      const mobileChromeScale = osmChromeScale({
        interfaceScaling: 400,
        devicePixelRatio: 0.25,
        viewport: frame,
        safeAreaInsets,
      });
      const presentation = { ...mobilePresentation(), frame, safeAreaInsets, mobileChromeScale };

      expect(mobileChromeScale).toBeGreaterThan(16);
      for (const previous of [null, mobilePresentation()]) {
        const projected = projectReplayPresentation(presentation, previous);

        expect(projected).toBe(presentation);
        expect(projected.mobileChromeScale).toBe(mobileChromeScale);
        expect(ReplayPresentationStateSchema.parse(projected).mobileChromeScale).toBe(mobileChromeScale);
      }
    });

    it('projects every corrupted Mobile field onto something the replay schema accepts', () => {
      vi.stubEnv('MODE', 'production');
      const rejected: string[] = [];
      for (const path of leafPaths(mobilePresentation())) {
        for (const hostile of HOSTILE_VALUES) {
          const candidate = withValueAt(mobilePresentation(), path, hostile);
          const projected = projectReplayPresentation(candidate, mobilePresentation());
          if (!ReplayPresentationStateSchema.safeParse(projected).success) {
            rejected.push(`${path.join('.')} = ${String(hostile)}`);
          }
        }
      }

      expect(rejected).toEqual([]);
    });

    it('keeps the layout and falls back to no insets when the safe area is unusable', () => {
      vi.stubEnv('MODE', 'production');
      const candidate = withValueAt(mobilePresentation(), ['safeAreaInsets', 'left'], Number.NaN);

      const projected = projectReplayPresentation(candidate, null);

      expect(projected.clientLayoutMode).toBe('mobile');
      expect(projected.safeAreaInsets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    });

    it('keeps the last good chrome scale, else the default setting at DPR 1, when the scale is unusable', () => {
      vi.stubEnv('MODE', 'production');
      // 18 exceeds the nominal maximum plus its logical-dimension rounding allowance.
      for (const hostile of [Number.NaN, 0, -1, 18]) {
        const candidate = withValueAt(mobilePresentation(), ['mobileChromeScale'], hostile);

        expect(projectReplayPresentation(candidate, mobilePresentation()).mobileChromeScale).toBe(1.75 / 3);
        // 400% at DPR 1 on the recorded frame and safe area: 503 safe rows bind, 531 screen rows.
        expect(projectReplayPresentation(candidate, null).mobileChromeScale).toBe(390 / 531);
      }
    });

    it('drops the safe area and scale when the layout falls back to one that does not read them', () => {
      vi.stubEnv('MODE', 'production');
      const candidate = withValueAt(mobilePresentation(), ['clientLayoutMode'], 'tablet');

      const projected = projectReplayPresentation(candidate, validPresentation());

      expect(projected.clientLayoutMode).toBe('fixed');
      expect(projected).not.toHaveProperty('safeAreaInsets');
      expect(projected).not.toHaveProperty('mobileChromeScale');
    });
  });

  it('carries a recording of the set timer overlay position through untouched', () => {
    // A recording may position that overlay; the wire schema requires the field, so
    // the value must pass through rather than being dropped as unknown.
    const presentation = withValueAt(validPresentation(), ['panels', 'zukSetTimer'], {
      x: 279,
      y: 74,
      anchorX: 'left',
      anchorY: 'top',
    });

    const projected = projectReplayPresentation(presentation, null);

    expect(projected).toBe(presentation);
    expect(ReplayPresentationStateSchema.safeParse(projected).success).toBe(true);
  });

  it('projects every corrupted field onto something the replay schema accepts', () => {
    vi.stubEnv('MODE', 'production');
    const paths = leafPaths(validPresentation());
    expect(paths.length).toBeGreaterThan(20);

    const rejected: string[] = [];
    for (const path of paths) {
      for (const hostile of HOSTILE_VALUES) {
        const candidate = withValueAt(validPresentation(), path, hostile);
        const projected = projectReplayPresentation(candidate, validPresentation());
        if (!ReplayPresentationStateSchema.safeParse(projected).success) {
          rejected.push(`${path.join('.')} = ${String(hostile)}`);
        }
      }
    }

    expect(rejected).toEqual([]);
  });

  it('prefers the last valid layout to an invented one', () => {
    vi.stubEnv('MODE', 'production');
    const previous = validPresentation();
    const candidate = withValueAt(validPresentation(), ['frame', 'width'], Number.NaN);

    expect(projectReplayPresentation(candidate, previous).frame.width).toBe(previous.frame.width);
  });

  it('keeps the fields that were fine when one of them is not', () => {
    vi.stubEnv('MODE', 'production');
    const candidate = withValueAt(validPresentation(), ['uiScale'], 'huge');

    const projected = projectReplayPresentation(candidate, null);

    expect(projected.panels.gamePanel).toEqual(validPresentation().panels.gamePanel);
    expect(projected.variants.activeGamePanelTab).toBe('prayer');
  });

  it('still produces a valid layout with no previous one to fall back on', () => {
    vi.stubEnv('MODE', 'production');
    const candidate = withValueAt(validPresentation(), ['panels', 'gamePanel'], 'nope');

    expect(ReplayPresentationStateSchema.safeParse(projectReplayPresentation(candidate, null)).success).toBe(true);
  });

  // Production degrades; the suite must not, or drift ships behind the backstop.
  it('throws under test so drift cannot pass silently', () => {
    const candidate = withValueAt(validPresentation(), ['uiScale'], Number.NaN);

    expect(() => projectReplayPresentation(candidate, null)).toThrow(/replay schema/);
  });
});

describe('projectReplayOverlays', () => {
  it('projects every corrupted field onto something the replay schema accepts', () => {
    const rejected: string[] = [];
    for (const path of leafPaths(validOverlays())) {
      for (const hostile of HOSTILE_VALUES) {
        const candidate = withValueAt(validOverlays(), path, hostile);
        const { overlays } = projectReplayOverlays(candidate);
        if (!ReplayOverlaysSchema.safeParse(overlays).success) {
          rejected.push(`${path.join('.')} = ${String(hostile)}`);
        }
      }
    }

    expect(rejected).toEqual([]);
  });

  it('projects every corrupted plugin setting onto something the replay schema accepts', () => {
    const withPlugins = { ...validOverlays(), plugins: validPlugins() };
    const rejected: string[] = [];
    for (const path of leafPaths(withPlugins.plugins)) {
      for (const hostile of HOSTILE_VALUES) {
        const candidate = withValueAt(withPlugins, ['plugins', ...path], hostile);
        const { overlays } = projectReplayOverlays(candidate);
        if (!ReplayOverlaysSchema.safeParse(overlays).success) {
          rejected.push(`plugins.${path.join('.')} = ${String(hostile)}`);
        }
      }
    }

    expect(rejected).toEqual([]);
  });

  it("carries the recorder's plugin settings through untouched, the ones they turned off included", () => {
    const plugins = validPlugins();

    const { overlays } = projectReplayOverlays({ ...validOverlays(), plugins });

    expect(overlays.plugins).toEqual(plugins);
    expect(overlays.plugins?.settings.vardorvisAdditions.drawPillars).toBe(false);
  });

  it('round-trips every recorded setting at a value that is not its default', () => {
    const settings: ReplayPluginSettings['settings'] = {
      tileGridEnabled: true,
      tileGridColor: '#123456',
      tileGridOpacity: 0.7,
      tileGridWidth: 2.5,
      entityHiderEnabled: true,
      entityHider: {
        hideOthers: true,
        hideOthers2D: true,
        hideLocalPlayer: true,
        hideLocalPlayer2D: true,
        hideNpcs: true,
        hideNpcs2D: true,
        hideAttackers: true,
        hideProjectiles: true,
        hideDeadNpcs: true,
        hideThralls: true,
      },
      tzhaarHpTrackerEnabled: true,
      tzhaarHpTracker: {
        showHp: 'bottom',
        highlightStyle: 'clickbox',
        dynamicColor: 'both',
        recolorMenu: !PERSISTED_SETTINGS_DEFAULTS.tzhaarHpTracker.recolorMenu,
        hideDead: !PERSISTED_SETTINGS_DEFAULTS.tzhaarHpTracker.hideDead,
      },
      tobMistakesEnabled: false,
      infernoAdditionsEnabled: true,
      infernoAdditions: {
        hidePillars: true,
        markPillarTiles: false,
        pillarMarkerStyle: 'line',
        pillarTileColor: '#abcdef',
        pillarTileOpacity: 0.25,
      },
      colosseumAdditionsEnabled: true,
      colosseumAdditions: {
        hidePillars: true,
        markPillarTiles: false,
        pillarMarkerStyle: 'tileFill',
        pillarTileColor: '#fedcba',
        pillarTileOpacity: 1,
      },
      leviathanAdditionsEnabled: false,
      leviathanAdditions: {
        tornadoMarker: 'tile',
        tornadoColor: '#010203',
        pathfinderArea: 'off',
        pathfinderColor: '#040506',
      },
      vardorvisAdditionsEnabled: true,
      vardorvisAdditions: {
        hidePillars: true,
        drawPillars: false,
        replaceHeadProjectiles: false,
        headProjectileStyle: 'toa',
        hideGroundClutter: true,
      },
      whispererAdditionsEnabled: true,
      whispererAdditions: { pillarHitpoints: false, projectileStyle: 'default' },
      sotetsegAdditionsEnabled: true,
      sotetsegAdditions: {
        projectileStyle: 'toa',
        replaceDeathBall: false,
        hideWalls: false,
        hideWhiteScreen: true,
        hideShadowRealmRocks: true,
        deathBallAlarm: true,
      },
      attackTimerMetronomeEnabled: true,
      attackTimerMetronomeShowBar: false,
      attackTimerMetronomeShowTicks: true,
      attackTimerMetronomeFontSize: 72,
      attackTimerMetronomeAbovePrayerIcon: true,
      attackTimerMetronomeOffsetX: -200,
      attackTimerMetronomeOffsetY: 200,
      npcAttackTimerMetronomeEnabled: true,
      showTickCounter: false,
      showTickCounterOverhead: true,
      tickCounterAbovePrayerIcon: true,
      showTickCounterInfobox: false,
      tickCounterMax: 20,
      tickCounterFontSize: 8,
      tickCounterColors: { '1': '#112233', '20': '#445566' },
      tickCounterOffsetX: 200,
      tickCounterOffsetY: -200,
    };
    // Every option inside a setting too, so none can be carried by its default alone.
    for (const path of leafPaths(settings)) {
      const at = (root: unknown) => path.reduce<unknown>((value, key) => (value as never)?.[key], root);
      expect([path.join('.'), at(settings)]).not.toEqual([path.join('.'), at(PERSISTED_SETTINGS_DEFAULTS)]);
    }
    expect(Object.keys(settings).sort()).toEqual([...REPLAY_PLUGIN_SETTING_KEYS].sort());

    const { overlays } = projectReplayOverlays({ ...validOverlays(), plugins: { ...validPlugins(), settings } });
    const read = ReplayOverlaysSchema.parse(JSON.parse(JSON.stringify(overlays)));

    expect(read.plugins?.settings).toEqual(settings);
    expect(normalizeReplayPluginSettings(read.plugins)).toEqual(overlays.plugins);
  });

  it('keeps every color a picker or a default writes, and replaces or drops the rest', () => {
    const plugins = validPlugins();
    const style = plugins.tileIndicators.config.trueTile;
    const entry = plugins.npcHighlights.entries[0];
    const raw = {
      ...plugins,
      npcHighlights: {
        ...plugins.npcHighlights,
        entries: [
          { ...entry, npcTypeId: 1, color: '#ABCDEF' },
          { ...entry, npcTypeId: 2, color: '#abcdef' },
          { ...entry, npcTypeId: 3, color: '#abcdefabcdef' },
          { ...entry, npcTypeId: 1e300 },
        ],
      },
      tileIndicators: {
        enabled: true,
        config: { ...plugins.tileIndicators.config, trueTile: { ...style, color: 'rebeccapurple' } },
      },
      inventoryTags: {
        show: true,
        tags: { '1': '#ABCDEF', '2': '#abcdef', '3': 'red', '04': '#ffffff', '9007199254740993': '#ffffff' },
      },
    };

    const { overlays } = projectReplayOverlays({ ...validOverlays(), plugins: raw as ReplayPluginSettings });

    expect(overlays.plugins?.npcHighlights.entries.map(({ npcTypeId, color }) => [npcTypeId, color])).toEqual([
      [1, '#ABCDEF'],
      [2, '#abcdef'],
      [3, DEFAULT_NPC_HIGHLIGHT_COLOR],
    ]);
    expect(overlays.plugins?.tileIndicators.config.trueTile.color).toBe(DEFAULT_TILE_INDICATOR_CONFIG.trueTile.color);
    expect(overlays.plugins?.inventoryTags.tags).toEqual({ '1': '#ABCDEF', '2': '#abcdef' });
  });

  it('records nothing that was hidden, without counting it as omitted or touching the live setup', () => {
    const live: ReplayOverlays = {
      ...validOverlays(),
      showTileMarkers: false,
      showLineMarkers: false,
      plugins: {
        ...validPlugins(),
        npcHighlights: { ...validPlugins().npcHighlights, show: false },
        inventoryTags: { ...validPlugins().inventoryTags, show: false },
      },
    };
    const before = structuredClone(live);

    const { overlays, omitted } = projectReplayOverlays(live);

    expect(overlays).toMatchObject({
      tileMarkers: [],
      showTileMarkers: false,
      lineMarkers: [],
      showLineMarkers: false,
    });
    expect(overlays.plugins?.npcHighlights).toEqual({ entries: [], show: false, colorMenuEntries: true });
    expect(overlays.plugins?.inventoryTags).toEqual({ tags: {}, show: false });
    expect(omitted).toEqual({ tileMarkers: 0, lineMarkers: 0 });
    expect(live).toEqual(before);
  });

  it('records the markers of both regions of an arena, whichever is shown', () => {
    const tile = { x: 23, y: 25, color: '#2F5BFF', opacity: 1 };
    const tileMarkers = [tile, { ...tile, regionId: 10595 }, { ...tile, regionId: 9571 }];
    const { overlays, omitted } = projectReplayOverlays({ ...validOverlays(), tileMarkers });
    expect(overlays.tileMarkers).toEqual(tileMarkers);
    expect(omitted.tileMarkers).toBe(0);
  });

  it('leaves hidden label text out of the markers it records', () => {
    const live: ReplayOverlays = {
      ...validOverlays(),
      showTileMarkerLabels: false,
      lineMarkers: [{ x: 30, y: 30, orientation: 'horizontal', color: '#FF0000', opacity: 0.5, label: 'private' }],
      showLineMarkerLabels: false,
    };
    const before = structuredClone(live);

    const { overlays, omitted } = projectReplayOverlays(live);

    expect(overlays.tileMarkers).toEqual([{ x: 37, y: 25, color: '#2F5BFF', opacity: 1, fillOpacity: 0.35 }]);
    expect(overlays.lineMarkers).toEqual([{ x: 30, y: 30, orientation: 'horizontal', color: '#FF0000', opacity: 0.5 }]);
    expect(omitted).toEqual({ tileMarkers: 0, lineMarkers: 0 });
    expect(live).toEqual(before);
    expect(projectReplayOverlays({ ...live, showLineMarkerLabels: true }).overlays.lineMarkers[0]?.label).toBe(
      'private',
    );
  });

  it('records no plugins when the settings give none, so playback keeps the viewer’s', () => {
    const { overlays } = projectReplayOverlays(validOverlays());

    expect(overlays).not.toHaveProperty('plugins');
  });

  it('puts a plugin setting the viewer could not store back to its default', () => {
    const plugins = validPlugins();
    const hostile = {
      ...plugins,
      settings: { ...plugins.settings, tileGridOpacity: 7, vardorvisAdditions: 'nope', unknownSetting: 1 },
    };

    const { overlays } = projectReplayOverlays({
      ...validOverlays(),
      plugins: hostile as unknown as ReplayPluginSettings,
    });

    expect(overlays.plugins?.settings.tileGridOpacity).toBe(1);
    expect(overlays.plugins?.settings.vardorvisAdditions).toEqual(PERSISTED_SETTINGS_DEFAULTS.vardorvisAdditions);
    expect(overlays.plugins?.settings).not.toHaveProperty('unknownSetting');
  });

  it('carries a valid tile marker width through untouched', () => {
    const { overlays } = projectReplayOverlays({ ...validOverlays(), tileMarkerWidth: 4.5 });

    expect(overlays.tileMarkerWidth).toBe(4.5);
  });

  // An absent width must produce the default rather than a hole the renderer has to guess at.
  it('defaults the tile marker width when the settings omit it', () => {
    const { tileMarkerWidth: _omitted, ...withoutWidth } = validOverlays();

    const { overlays } = projectReplayOverlays(withoutWidth);

    expect(overlays.tileMarkerWidth).toBe(DEFAULT_TILE_MARKER_WIDTH);
    expect(ReplayOverlaysSchema.safeParse(overlays).success).toBe(true);
  });

  it('replaces a tile marker width the wire cannot carry with the default', () => {
    for (const hostile of [0, -1, 11, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { overlays } = projectReplayOverlays({ ...validOverlays(), tileMarkerWidth: hostile });

      expect(overlays.tileMarkerWidth).toBe(DEFAULT_TILE_MARKER_WIDTH);
    }
  });

  it("carries a marker's own fill through untouched, and a marker without one", () => {
    const { overlays } = projectReplayOverlays(validOverlays());

    expect(overlays.tileMarkers[0].fillOpacity).toBe(0.35);

    const noFill = validOverlays();
    const { fillOpacity: _omitted, ...marker } = noFill.tileMarkers[0];
    const { overlays: plain } = projectReplayOverlays({ ...noFill, tileMarkers: [marker] });

    expect(plain.tileMarkers[0]).not.toHaveProperty('fillOpacity');
    expect(ReplayOverlaysSchema.safeParse(plain).success).toBe(true);
  });

  it('drops a marker it cannot describe and counts it', () => {
    const candidate = validOverlays();
    const withBadMarker: ReplayOverlays = {
      ...candidate,
      tileMarkers: [...candidate.tileMarkers, { x: Number.NaN, y: 4, color: '#FFF', opacity: 1 }],
    };

    const { overlays, omitted } = projectReplayOverlays(withBadMarker);

    expect(overlays.tileMarkers).toHaveLength(1);
    expect(omitted.tileMarkers).toBe(1);
  });

  // A label too long for the wire is not a reason to lose the tile it names.
  it('shortens over-long text instead of dropping the marker', () => {
    const candidate = validOverlays();
    const withLongLabel: ReplayOverlays = {
      ...candidate,
      tileMarkers: [{ x: 1, y: 2, color: '#2F5BFF', opacity: 1, label: 'x'.repeat(500) }],
    };

    const { overlays, omitted } = projectReplayOverlays(withLongLabel);

    expect(overlays.tileMarkers).toHaveLength(1);
    expect(overlays.tileMarkers[0]?.label).toHaveLength(64);
    expect(omitted.tileMarkers).toBe(0);
  });

  it('trims a marker set the format cannot carry without touching the one on screen', () => {
    const tileMarkers = Array.from({ length: 2_100 }, (_, index) => ({
      x: index % 60,
      y: Math.floor(index / 60),
      color: '#2F5BFF',
      opacity: 1,
    }));
    const candidate: ReplayOverlays = { ...validOverlays(), tileMarkers };

    const { overlays, omitted } = projectReplayOverlays(candidate);

    expect(overlays.tileMarkers).toHaveLength(2_048);
    expect(omitted.tileMarkers).toBe(52);
    // The player keeps every marker they placed; only the recording is trimmed.
    expect(candidate.tileMarkers).toHaveLength(2_100);
    expect(ReplayOverlaysSchema.safeParse(overlays).success).toBe(true);
  });
});

describe('presentation schema coverage', () => {
  type WirePanelFilters = NonNullable<ReplayWirePresentationState['variants']['panelPresentation']>['filters'];
  /** Zod outputs mutable arrays; the app's own types are readonly. Neither difference is drift. */
  type DeepMutable<T> = T extends readonly (infer E)[]
    ? DeepMutable<E>[]
    : T extends object
      ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
      : T;
  /** How the schema carries a filter model: every row optional. */
  type SchemaRowsOf<T> = { [K in keyof T]?: T[K] };
  type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

  it('rejects at compile time when a filter row drifts from the schema', () => {
    // A row the schema does not list is dropped from every recording, so playback shows the
    // viewer's value for it. Added, removed, renamed or retyped, it is a compile error here.
    const prayerRowsMatch: Exact<WirePanelFilters['prayer']['filterOptions'], SchemaRowsOf<PrayerFilterOptions>> = true;
    const spellRowsMatch: Exact<
      WirePanelFilters['spellbook']['filterOptions'],
      SchemaRowsOf<SpellFilterOptions>
    > = true;

    expect([prayerRowsMatch, spellRowsMatch]).toEqual([true, true]);
  });

  it('rejects at compile time when the presentation or overlay shape drifts from the schema', () => {
    // The recorder projects the app's own types through these schemas, so a field the schema
    // lacks is a field recordings silently lose.
    const presentationMatches: Exact<
      DeepMutable<ReplayWirePresentationState>,
      DeepMutable<ReplayPresentationState>
    > = true;
    // The plugin settings included: a setting added to `REPLAY_PLUGIN_SETTING_KEYS`, or an option
    // added to one, without its schema would make every recording drop its plugins.
    const overlaysMatch: Exact<DeepMutable<ReplayWireOverlays>, DeepMutable<ReplayOverlays>> = true;
    const tileMarkersMatch: Exact<DeepMutable<ReplayWireTileMarker>, DeepMutable<TileMarker>> = true;
    const lineMarkersMatch: Exact<DeepMutable<ReplayWireLineMarker>, DeepMutable<LineMarker>> = true;

    expect([presentationMatches, overlaysMatch, tileMarkersMatch, lineMarkersMatch]).toEqual([true, true, true, true]);
  });
});
