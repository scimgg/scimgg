// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLUGIN_DESCRIPTIONS, type PluginKey } from '../../data/pluginDescriptions';
import { REPLAY_PLUGIN_POLICY, type ReplayPluginPolicy } from '../../data/replayPluginPolicy';
import { buildZukControls } from '../../encounters/zuk/controls';
import { loadUnifiedKeybindStore, saveKeybindingChanges } from '../../hooks/keybindStore';
import { ANTI_DRAG_DEFAULTS } from '../../hooks/useAntiDrag';
import { BOSS_HEALTH_BAR_DEFAULTS } from '../../hooks/useBossHealthBarSettings';
import { PERSISTED_SETTINGS_DEFAULTS } from '../../hooks/usePersistedSettings';
import { XP_DROP_DEFAULTS } from '../../hooks/useXpDropSettings';
import { isCapturingKeybind } from '../../input/keybindCapture';
import { SETTINGS_SEARCH_ENTRIES } from '../../settingsSearch/entries';
import { pluginSearchId } from '../../settingsSearch/ids';
import { DEFAULT_COMPACT_ORBS_ORDER } from '../../types/compactOrbs';
import { DEFAULT_HIGHLIGHT_MENU_ENTRIES } from '../../types/npcHighlight';
import { DEFAULT_TILE_INDICATOR_CONFIG } from '../../types/tileIndicators';
import { DEFAULT_TILE_MARKER_WIDTH } from '../../types/tileMarkers';
import { deleteSetting } from '../../util/storage';
import { applyPluginSettingsEvent, PluginsPanel } from '../PluginsPanel';
import { getRevealAvailability, revealSetting } from '../settingsReveal';
import { getByLabel, queryByLabel } from './byLabel';

// Every row draws icon buttons; the glyphs' own cells are covered in launcherIcons.test.
vi.mock('../launcher/launcherIcons', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../launcher/launcherIcons')>()),
  LauncherIcon: (await import('./appShellStubs')).BareLauncherIcon,
}));

/** A stand-in Settings drawer holding `id`'s anchor, so a link into Settings has somewhere to land. */
function SettingsDestination({ id }: { id: string }) {
  return (
    <aside className="controls-overlay">
      <div data-search-id={id} />
    </aside>
  );
}

const noop = () => {};
const settingsEntryById = (id: string) => SETTINGS_SEARCH_ENTRIES.find((entry) => entry.id === id);

const baseProps: React.ComponentProps<typeof PluginsPanel> = {
  visible: true,
  onClose: noop,
  encounterKind: 'lobby',
  showTickCounter: PERSISTED_SETTINGS_DEFAULTS.showTickCounter,
  onShowTickCounterToggle: noop,
  showTickCounterOverhead: PERSISTED_SETTINGS_DEFAULTS.showTickCounterOverhead,
  onShowTickCounterOverheadToggle: noop,
  tickCounterAbovePrayerIcon: PERSISTED_SETTINGS_DEFAULTS.tickCounterAbovePrayerIcon,
  onTickCounterAbovePrayerIconToggle: noop,
  showTickCounterInfobox: PERSISTED_SETTINGS_DEFAULTS.showTickCounterInfobox,
  onShowTickCounterInfoboxToggle: noop,
  tickCounterMax: PERSISTED_SETTINGS_DEFAULTS.tickCounterMax,
  onTickCounterMaxChange: noop,
  tickCounterFontSize: PERSISTED_SETTINGS_DEFAULTS.tickCounterFontSize,
  onTickCounterFontSizeChange: noop,
  tickCounterColors: PERSISTED_SETTINGS_DEFAULTS.tickCounterColors,
  onTickCounterColorsChange: noop,
  tickCounterOffsetX: PERSISTED_SETTINGS_DEFAULTS.tickCounterOffsetX,
  tickCounterOffsetY: PERSISTED_SETTINGS_DEFAULTS.tickCounterOffsetY,
  onTickCounterOffsetChange: noop,
  showNpcClickbox: PERSISTED_SETTINGS_DEFAULTS.showNpcClickbox,
  onShowNpcClickboxToggle: noop,
  showCoordinates: PERSISTED_SETTINGS_DEFAULTS.showCoordinates,
  onShowCoordinatesToggle: noop,
  npcAttackTimerMetronomeEnabled: PERSISTED_SETTINGS_DEFAULTS.npcAttackTimerMetronomeEnabled,
  onNpcAttackTimerMetronomeToggle: noop,
  showTickTiming: PERSISTED_SETTINGS_DEFAULTS.showTickTiming,
  onShowTickTimingToggle: noop,
  showDetailedDps: PERSISTED_SETTINGS_DEFAULTS.showDetailedDps,
  onShowDetailedDpsToggle: noop,
  dpsOverlayShowDetails: PERSISTED_SETTINGS_DEFAULTS.dpsOverlayShowDetails,
  onDpsOverlayShowDetailsToggle: noop,
  showSoundDebug: PERSISTED_SETTINGS_DEFAULTS.showSoundDebug,
  onShowSoundDebugToggle: noop,
  showCameraDebug: PERSISTED_SETTINGS_DEFAULTS.showCameraDebug,
  onShowCameraDebugToggle: noop,
  showModifierKeys: PERSISTED_SETTINGS_DEFAULTS.showModifierKeys,
  onShowModifierKeysToggle: noop,
  hideHardwareAccelWarning: PERSISTED_SETTINGS_DEFAULTS.hideHardwareAccelWarning,
  onHideHardwareAccelWarningToggle: noop,
  encounterDebugFlags: {},
  onSetEncounterDebugFlag: noop,
  tileMarkers: [],
  showTileMarkers: true,
  onToggleShowTileMarkers: noop,
  showTileMarkerLabels: true,
  onToggleShowTileMarkerLabels: noop,
  tileMarkerWidth: DEFAULT_TILE_MARKER_WIDTH,
  onTileMarkerWidthChange: noop,
  onRemoveMarker: noop,
  onClearAllMarkers: noop,
  lineMarkers: [],
  showLineMarkers: true,
  onToggleShowLineMarkers: noop,
  showLineMarkerLabels: true,
  onToggleShowLineMarkerLabels: noop,
  lineMarkerWidth: 1,
  onLineMarkerWidthChange: noop,
  availableLinePresets: [],
  activeLinePresetIds: [],
  onToggleLinePreset: noop,
  onDeactivateAllLinePresets: noop,
  onRemoveLineMarker: noop,
  onClearAllLineMarkers: noop,
  onImportLineMarkers: noop,
  npcHighlights: [],
  showNpcHighlights: true,
  onToggleShowNpcHighlights: noop,
  onRemoveNpcHighlight: noop,
  onRemoveAllNpcHighlightsForNpc: noop,
  onClearAllNpcHighlights: noop,
  animationSmoothingEnabled: PERSISTED_SETTINGS_DEFAULTS.animationSmoothingEnabled,
  onAnimationSmoothingToggle: noop,
  antiDragEnabled: ANTI_DRAG_DEFAULTS.enabled,
  onAntiDragToggle: noop,
  dragOnShiftOnly: ANTI_DRAG_DEFAULTS.onShiftOnly,
  onDragOnShiftOnlyToggle: noop,
  antiDragDelay: ANTI_DRAG_DEFAULTS.dragDelay,
  onAntiDragDelayChange: noop,
  antiDragCtrlToDrag: ANTI_DRAG_DEFAULTS.ctrlToDrag,
  onAntiDragCtrlToDragToggle: noop,
  xpDropsEnabled: XP_DROP_DEFAULTS.enabled,
  onXpDropsToggle: noop,
  xpDropsShowPredictedHit: XP_DROP_DEFAULTS.showPredictedHit,
  onXpDropsPredictedHitToggle: noop,
  xpDropsGrouped: XP_DROP_DEFAULTS.grouped,
  onXpDropsGroupedToggle: noop,
  xpDropsShowIcons: XP_DROP_DEFAULTS.showIcons,
  onXpDropsShowIconsToggle: noop,
  xpDropsOnTarget: XP_DROP_DEFAULTS.onTarget,
  onXpDropsOnTargetToggle: noop,
  xpDropsOffsetX: XP_DROP_DEFAULTS.offsetX,
  xpDropsOffsetY: XP_DROP_DEFAULTS.offsetY,
  onXpDropsOffsetChange: noop,
  xpDropsFontSize: XP_DROP_DEFAULTS.fontSize,
  onXpDropsFontSizeChange: noop,
  xpDropsSpeed: XP_DROP_DEFAULTS.speed,
  onXpDropsSpeedChange: noop,
  bossHealthBarEnabled: BOSS_HEALTH_BAR_DEFAULTS.enabled,
  onBossHealthBarToggle: noop,
  bossHealthBarShowName: BOSS_HEALTH_BAR_DEFAULTS.showName,
  onBossHealthBarShowNameToggle: noop,
  bossHealthBarShowValues: BOSS_HEALTH_BAR_DEFAULTS.showValues,
  onBossHealthBarShowValuesToggle: noop,
  bossHealthBarShowPercentage: BOSS_HEALTH_BAR_DEFAULTS.showPercentage,
  onBossHealthBarShowPercentageToggle: noop,
  showInventoryTags: false,
  onToggleShowInventoryTags: noop,
  inventoryTagCount: 0,
  onClearAllInventoryTags: noop,
  availablePresets: [],
  activePresetIds: [],
  onTogglePreset: noop,
  onDeactivateAllPresets: noop,
  onImportMarkers: noop,
  onExportMarkers: noop,
  onExportPreset: noop,
  tileIndicatorsEnabled: false,
  onTileIndicatorsToggle: noop,
  tileIndicatorConfig: DEFAULT_TILE_INDICATOR_CONFIG,
  onTileIndicatorStyleChange: noop,
  cameraPluginEnabled: PERSISTED_SETTINGS_DEFAULTS.cameraPluginEnabled,
  onCameraPluginToggle: noop,
  cameraVerticalCamera: PERSISTED_SETTINGS_DEFAULTS.cameraVerticalCamera,
  onCameraVerticalCameraToggle: noop,
  cameraInvertYaw: PERSISTED_SETTINGS_DEFAULTS.cameraInvertYaw,
  onCameraInvertYawToggle: noop,
  cameraInvertPitch: PERSISTED_SETTINGS_DEFAULTS.cameraInvertPitch,
  onCameraInvertPitchToggle: noop,
  cameraInnerZoomLevel: PERSISTED_SETTINGS_DEFAULTS.cameraInnerZoomLevel,
  onCameraInnerZoomLevelChange: noop,
  cameraOuterZoomLimit: PERSISTED_SETTINGS_DEFAULTS.cameraOuterZoomLimit,
  onCameraOuterZoomLimitChange: noop,
  cameraSpeed: PERSISTED_SETTINGS_DEFAULTS.cameraSpeed,
  cameraDragSpeed: PERSISTED_SETTINGS_DEFAULTS.cameraDragSpeed,
  onCameraDragSpeedChange: noop,
  onCameraSpeedChange: noop,
  cameraRightClickMovesCamera: PERSISTED_SETTINGS_DEFAULTS.cameraRightClickMovesCamera,
  onCameraRightClickMovesCameraToggle: noop,
  cameraZoomIncrement: PERSISTED_SETTINGS_DEFAULTS.cameraZoomIncrement,
  onCameraZoomIncrementChange: noop,
  attackTimerMetronomeEnabled: PERSISTED_SETTINGS_DEFAULTS.attackTimerMetronomeEnabled,
  onAttackTimerMetronomeToggle: noop,
  attackTimerMetronomeShowBar: PERSISTED_SETTINGS_DEFAULTS.attackTimerMetronomeShowBar,
  onAttackTimerMetronomeShowBarToggle: noop,
  attackTimerMetronomeShowTicks: PERSISTED_SETTINGS_DEFAULTS.attackTimerMetronomeShowTicks,
  onAttackTimerMetronomeShowTicksToggle: noop,
  attackTimerMetronomeFontSize: PERSISTED_SETTINGS_DEFAULTS.attackTimerMetronomeFontSize,
  onAttackTimerMetronomeFontSizeChange: noop,
  attackTimerMetronomeAbovePrayerIcon: PERSISTED_SETTINGS_DEFAULTS.attackTimerMetronomeAbovePrayerIcon,
  onAttackTimerMetronomeAbovePrayerIconToggle: noop,
  attackTimerMetronomeOffsetX: PERSISTED_SETTINGS_DEFAULTS.attackTimerMetronomeOffsetX,
  attackTimerMetronomeOffsetY: PERSISTED_SETTINGS_DEFAULTS.attackTimerMetronomeOffsetY,
  onAttackTimerMetronomeOffsetChange: noop,
  instantInventoryEnabled: PERSISTED_SETTINGS_DEFAULTS.instantInventoryEnabled,
  onInstantInventoryToggle: noop,
  instantPrayerEnabled: PERSISTED_SETTINGS_DEFAULTS.instantPrayerEnabled,
  onInstantPrayerToggle: noop,
  prayerEnabled: PERSISTED_SETTINGS_DEFAULTS.prayerEnabled,
  onPrayerToggle: noop,
  prayerFlickOrbEnabled: PERSISTED_SETTINGS_DEFAULTS.prayerFlickOrbEnabled,
  onPrayerFlickOrbToggle: noop,
  prayerFlickAlwaysOn: PERSISTED_SETTINGS_DEFAULTS.prayerFlickAlwaysOn,
  onPrayerFlickAlwaysOnToggle: noop,
  prayerFlickEnabled: PERSISTED_SETTINGS_DEFAULTS.prayerFlickEnabled,
  onPrayerFlickToggle: noop,
  tickAudioMetronomeEnabled: PERSISTED_SETTINGS_DEFAULTS.tickAudioMetronomeEnabled,
  onTickAudioMetronomeToggle: noop,
  tickAudioMetronomeTock: PERSISTED_SETTINGS_DEFAULTS.tickAudioMetronomeTock,
  onTickAudioMetronomeTockToggle: noop,
  visualTicksEnabled: PERSISTED_SETTINGS_DEFAULTS.visualTicksEnabled,
  onVisualTicksToggle: noop,
  visualTicks: PERSISTED_SETTINGS_DEFAULTS.visualTicks,
  onVisualTicksChange: noop,
  tickAudioMetronomeVolume: PERSISTED_SETTINGS_DEFAULTS.tickAudioMetronomeVolume,
  onTickAudioMetronomeVolumeChange: noop,
  tileGridEnabled: PERSISTED_SETTINGS_DEFAULTS.tileGridEnabled,
  onTileGridToggle: noop,
  tileGridColor: PERSISTED_SETTINGS_DEFAULTS.tileGridColor,
  onTileGridColorChange: noop,
  tileGridOpacity: PERSISTED_SETTINGS_DEFAULTS.tileGridOpacity,
  onTileGridOpacityChange: noop,
  tileGridWidth: PERSISTED_SETTINGS_DEFAULTS.tileGridWidth,
  onTileGridWidthChange: noop,
  statusBarsEnabled: PERSISTED_SETTINGS_DEFAULTS.statusBarsEnabled,
  onStatusBarsToggle: noop,
  statusBarsShowValues: PERSISTED_SETTINGS_DEFAULTS.statusBarsShowValues,
  onStatusBarsShowValuesToggle: noop,
  arceuusTimersEnabled: PERSISTED_SETTINGS_DEFAULTS.arceuusTimersEnabled,
  onArceuusTimersToggle: noop,
  arceuusTimers: PERSISTED_SETTINGS_DEFAULTS.arceuusTimers,
  onArceuusTimersChange: noop,
  zoryasTomeStacksEnabled: PERSISTED_SETTINGS_DEFAULTS.zoryasTomeStacksEnabled,
  onZoryasTomeStacksToggle: noop,
  zoryasTomeStacks: PERSISTED_SETTINGS_DEFAULTS.zoryasTomeStacks,
  onZoryasTomeStacksChange: noop,
  entityHiderEnabled: PERSISTED_SETTINGS_DEFAULTS.entityHiderEnabled,
  onEntityHiderToggle: noop,
  entityHider: PERSISTED_SETTINGS_DEFAULTS.entityHider,
  onEntityHiderOptionToggle: noop,
  tzhaarHpTrackerEnabled: PERSISTED_SETTINGS_DEFAULTS.tzhaarHpTrackerEnabled,
  tobMistakesEnabled: PERSISTED_SETTINGS_DEFAULTS.tobMistakesEnabled,
  onTobMistakesToggle: noop,
  annoyanceMuteEnabled: PERSISTED_SETTINGS_DEFAULTS.annoyanceMuteEnabled,
  onAnnoyanceMuteToggle: noop,
  onTzhaarHpTrackerToggle: noop,
  tzhaarHpTracker: PERSISTED_SETTINGS_DEFAULTS.tzhaarHpTracker,
  onTzhaarHpTrackerChange: noop,
  infernoAdditionsEnabled: PERSISTED_SETTINGS_DEFAULTS.infernoAdditionsEnabled,
  onInfernoAdditionsToggle: noop,
  infernoAdditions: PERSISTED_SETTINGS_DEFAULTS.infernoAdditions,
  onInfernoAdditionsChange: noop,
  colosseumAdditionsEnabled: PERSISTED_SETTINGS_DEFAULTS.colosseumAdditionsEnabled,
  onColosseumAdditionsToggle: noop,
  colosseumAdditions: PERSISTED_SETTINGS_DEFAULTS.colosseumAdditions,
  onColosseumAdditionsChange: noop,
  leviathanAdditionsEnabled: PERSISTED_SETTINGS_DEFAULTS.leviathanAdditionsEnabled,
  onLeviathanAdditionsToggle: noop,
  leviathanAdditions: PERSISTED_SETTINGS_DEFAULTS.leviathanAdditions,
  onLeviathanAdditionsChange: noop,
  vardorvisAdditionsEnabled: PERSISTED_SETTINGS_DEFAULTS.vardorvisAdditionsEnabled,
  onVardorvisAdditionsToggle: noop,
  vardorvisAdditions: PERSISTED_SETTINGS_DEFAULTS.vardorvisAdditions,
  onVardorvisAdditionsChange: noop,
  whispererAdditionsEnabled: PERSISTED_SETTINGS_DEFAULTS.whispererAdditionsEnabled,
  onWhispererAdditionsToggle: noop,
  whispererAdditions: PERSISTED_SETTINGS_DEFAULTS.whispererAdditions,
  onWhispererAdditionsChange: noop,
  sotetsegAdditionsEnabled: PERSISTED_SETTINGS_DEFAULTS.sotetsegAdditionsEnabled,
  onSotetsegAdditionsToggle: noop,
  sotetsegAdditions: PERSISTED_SETTINGS_DEFAULTS.sotetsegAdditions,
  onSotetsegAdditionsChange: noop,
  uiScale: PERSISTED_SETTINGS_DEFAULTS.uiScale,
  onUiScaleChange: noop,
  stretchedModePluginEnabled: PERSISTED_SETTINGS_DEFAULTS.stretchedModePluginEnabled,
  onStretchedModePluginToggle: noop,
  autoOverlayScaleEnabled: PERSISTED_SETTINGS_DEFAULTS.autoOverlayScaleEnabled,
  onAutoOverlayScaleToggle: noop,
  customMenuSwapsEnabled: PERSISTED_SETTINGS_DEFAULTS.customMenuSwapsEnabled,
  onCustomMenuSwapsToggle: noop,
  customMenuSwaps: PERSISTED_SETTINGS_DEFAULTS.customMenuSwaps,
  onCustomMenuSwapsChange: noop,
  menuEntrySwapperEnabled: PERSISTED_SETTINGS_DEFAULTS.menuEntrySwapperEnabled,
  onMenuEntrySwapperToggle: noop,
  npcHighlightColorMenuEntries: DEFAULT_HIGHLIGHT_MENU_ENTRIES,
  onToggleNpcHighlightColorMenuEntries: noop,
  compactOrbsEnabled: true,
  onCompactOrbsToggle: noop,
  compactOrbsLayout: 'horizontal',
  onCompactOrbsLayoutChange: noop,
  compactOrbsOrder: [...DEFAULT_COMPACT_ORBS_ORDER].reverse(),
  onCompactOrbsOrderChange: noop,
  fixedLayoutScale: PERSISTED_SETTINGS_DEFAULTS.fixedLayoutScale,
  onFixedLayoutScaleChange: noop,
  fixedLayoutIntegerScaling: PERSISTED_SETTINGS_DEFAULTS.fixedLayoutIntegerScaling,
  onFixedLayoutIntegerScalingChange: noop,
};

function compactOrbsRow(container: HTMLElement): HTMLElement {
  const row = Array.from(container.querySelectorAll<HTMLElement>('.plugin-row')).find(
    (candidate) => candidate.querySelector('.plugin-name')?.textContent === 'Compact Orbs',
  );
  if (!row) throw new Error('Compact Orbs row not found');
  return row;
}

function expandCompactOrbs(container: HTMLElement): HTMLElement {
  const row = compactOrbsRow(container);
  const titleButton = row.querySelector<HTMLButtonElement>('.plugin-title-btn');
  if (!titleButton) throw new Error('Compact Orbs title button not found');
  fireEvent.click(titleButton);
  return row;
}

function expandTileMarkers(container: HTMLElement): HTMLElement {
  const row = Array.from(container.querySelectorAll<HTMLElement>('.plugin-row')).find(
    (candidate) => candidate.querySelector('.plugin-name')?.textContent === 'Tile Markers',
  );
  if (!row) throw new Error('Tile Markers row not found');
  const titleButton = row.querySelector<HTMLButtonElement>('.plugin-title-btn');
  if (!titleButton) throw new Error('Tile Markers title button not found');
  fireEvent.click(titleButton);
  return row;
}

function settingInput(row: HTMLElement, labelText: string): HTMLInputElement {
  const label = Array.from(row.querySelectorAll('.plugin-setting-label')).find(
    (candidate) => candidate.textContent === labelText,
  );
  const input = label?.parentElement?.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error(`${labelText} input not found`);
  return input;
}

function borderWidthInput(row: HTMLElement): HTMLInputElement {
  return settingInput(row, 'Border width:');
}

function expandStretchedMode(container: HTMLElement): HTMLElement {
  const row = Array.from(container.querySelectorAll<HTMLElement>('.plugin-row')).find(
    (candidate) => candidate.querySelector('.plugin-name')?.textContent === 'Stretched Mode',
  );
  if (!row) throw new Error('Stretched Mode row not found');
  const titleButton = row.querySelector<HTMLButtonElement>('.plugin-title-btn');
  if (!titleButton) throw new Error('Stretched Mode title button not found');
  fireEvent.click(titleButton);
  return row;
}

/** The panel's headings and rows in document order: `# Heading` or a row's name. */
function outline(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.plugins-group-label, .plugin-name'), (el) =>
    el.classList.contains('plugins-group-label') ? `# ${el.textContent}` : (el.textContent ?? ''),
  );
}

function expandPluginRow(container: HTMLElement, label: string): HTMLElement {
  const row = Array.from(container.querySelectorAll<HTMLElement>('.plugin-row')).find(
    (candidate) => candidate.querySelector('.plugin-name')?.textContent === label,
  );
  if (!row) throw new Error(`${label} row not found`);
  const titleButton = row.querySelector<HTMLButtonElement>('.plugin-title-btn');
  if (!titleButton) throw new Error(`${label} title button not found`);
  fireEvent.click(titleButton);
  return row;
}

/** Opens the rows in one commit: each row's toggle is its own key in the panel's expanded state. */
function expandRows(rows: Iterable<HTMLElement>): void {
  const titles = Array.from(rows, (row) => row.querySelector<HTMLButtonElement>('.plugin-title-btn')).filter(
    (title) => title?.closest('.plugin-row')?.getAttribute('data-expanded') !== 'true',
  );
  act(() => {
    for (const title of titles) fireEvent.click(title ?? expect.fail('Missing the row title'));
  });
}

afterEach(() => {
  cleanup();
});

describe('PluginsPanel Custom Menu Swaps guidance', () => {
  it('keeps the example syntax outside the empty rules editor', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const row = expandPluginRow(container, 'Custom Menu Swaps');
    const input = row.querySelector<HTMLTextAreaElement>('.menu-swaps-input');
    const format = row.querySelector<HTMLElement>('.menu-swaps-format');
    if (!input) throw new Error('Custom Menu Swaps textarea not found');
    if (!format) throw new Error('Custom Menu Swaps format guide not found');

    expect(input.value).toBe('');
    // An example in the placeholder reads as a rule that is already active.
    expect(input.placeholder).not.toContain(',');
    expect(format.textContent).toContain('option,target');
    expect(format.textContent).toContain('attack,void flare*');
    expect(format.contains(input)).toBe(false);
  });
});

describe('PluginsPanel encounter debug flags', () => {
  it('does not list the Ancestral Glyph safe tiles mechanic under Debug Overlays', () => {
    const onSetEncounterDebugFlag = vi.fn();
    const view = render(
      <PluginsPanel
        {...baseProps}
        encounterDebugSectionTitle="TzKal-Zuk"
        encounterDebugFlagsInfo={buildZukControls().debugFlags}
        onSetEncounterDebugFlag={onSetEncounterDebugFlag}
      />,
    );
    const row = expandPluginRow(view.container, 'Debug Overlays');
    expect(row.textContent).not.toContain('Shield Safe Tiles');
  });
});

describe('PluginsPanel NPC Attack Timer Metronome', () => {
  it('lists the checkbox under Debug Overlays, off by default, and reports its toggle', () => {
    const onNpcAttackTimerMetronomeToggle = vi.fn();
    const view = render(
      <PluginsPanel {...baseProps} onNpcAttackTimerMetronomeToggle={onNpcAttackTimerMetronomeToggle} />,
    );
    const row = expandPluginRow(view.container, 'Debug Overlays');
    const checkbox = checkboxByLabel(row, 'NPC Attack Timer Metronome');

    expect(PERSISTED_SETTINGS_DEFAULTS.npcAttackTimerMetronomeEnabled).toBe(false);
    expect(checkbox.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(checkbox);

    expect(onNpcAttackTimerMetronomeToggle).toHaveBeenCalledOnce();
  });

  it('marks the row as modified only once it leaves its default, and resets it back', () => {
    const onNpcAttackTimerMetronomeToggle = vi.fn();
    const { container, rerender } = render(
      <PluginsPanel {...baseProps} onNpcAttackTimerMetronomeToggle={onNpcAttackTimerMetronomeToggle} />,
    );
    const row = expandPluginRow(container, 'Debug Overlays');
    const settingRow = checkboxByLabel(row, 'NPC Attack Timer Metronome').closest('.setting-row');
    if (!settingRow) throw new Error('NPC Attack Timer Metronome setting row not found');
    const reset = settingRow.querySelector<HTMLButtonElement>('.setting-row__reset');
    if (!reset) throw new Error('NPC Attack Timer Metronome reset button not found');

    expect(settingRow.classList.contains('setting-row--modified')).toBe(false);
    fireEvent.click(reset);
    expect(onNpcAttackTimerMetronomeToggle).not.toHaveBeenCalled();

    rerender(
      <PluginsPanel
        {...baseProps}
        npcAttackTimerMetronomeEnabled
        onNpcAttackTimerMetronomeToggle={onNpcAttackTimerMetronomeToggle}
      />,
    );
    expect(checkboxByLabel(row, 'NPC Attack Timer Metronome').getAttribute('aria-checked')).toBe('true');
    expect(settingRow.classList.contains('setting-row--modified')).toBe(true);

    fireEvent.click(reset);

    expect(onNpcAttackTimerMetronomeToggle).toHaveBeenCalledOnce();
  });
});

describe('PluginsPanel DPS Overlay', () => {
  it('names the DPS Overlay switch after its row, reporting the current setting and a toggle', () => {
    const onShowDetailedDpsToggle = vi.fn();
    const props = { ...baseProps, onShowDetailedDpsToggle };
    const view = render(<PluginsPanel {...props} showDetailedDps />);
    expect(view.getByRole('switch', { name: 'DPS Overlay' }).getAttribute('aria-checked')).toBe('true');

    view.rerender(<PluginsPanel {...props} showDetailedDps={false} />);
    const toggle = getByLabel('[role="switch"]', 'DPS Overlay');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(onShowDetailedDpsToggle).toHaveBeenCalledOnce();
  });

  it('offers Detailed DPS behind the row caret, off by default, and does not sit under Debug Overlays', () => {
    const view = render(<PluginsPanel {...baseProps} />);
    const row = getByLabel('[role="switch"]', 'DPS Overlay').closest<HTMLElement>('.plugin-row');
    if (!row) throw new Error('DPS Overlay row not found');

    expect(row.querySelector('svg.plugin-caret')).not.toBeNull();
    expect(row.querySelector('.plugin-body')).toBeNull();

    expandPluginRow(view.container, 'DPS Overlay');

    expect(PERSISTED_SETTINGS_DEFAULTS.dpsOverlayShowDetails).toBe(false);
    expect(checkboxByLabel(row, 'Detailed DPS').getAttribute('aria-checked')).toBe('false');

    const debugLabels = Array.from(
      expandPluginRow(view.container, 'Debug Overlays').querySelectorAll('.osrs-checkbox__label'),
      (label) => label.textContent,
    );
    expect(debugLabels).not.toContain('Detailed DPS');
  });

  it('reports the current Detailed DPS setting and toggles it through the checkbox', () => {
    const onDpsOverlayShowDetailsToggle = vi.fn();
    const view = render(
      <PluginsPanel
        {...baseProps}
        dpsOverlayShowDetails
        onDpsOverlayShowDetailsToggle={onDpsOverlayShowDetailsToggle}
      />,
    );
    const row = expandPluginRow(view.container, 'DPS Overlay');
    const checkbox = checkboxByLabel(row, 'Detailed DPS');

    expect(checkbox.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(checkbox);

    expect(onDpsOverlayShowDetailsToggle).toHaveBeenCalledOnce();
  });

  it('marks Detailed DPS as modified only once it leaves its default, and resets it back', () => {
    const onDpsOverlayShowDetailsToggle = vi.fn();
    const { container, rerender } = render(
      <PluginsPanel
        {...baseProps}
        dpsOverlayShowDetails={PERSISTED_SETTINGS_DEFAULTS.dpsOverlayShowDetails}
        onDpsOverlayShowDetailsToggle={onDpsOverlayShowDetailsToggle}
      />,
    );
    const row = expandPluginRow(container, 'DPS Overlay');
    const settingRow = checkboxByLabel(row, 'Detailed DPS').closest('.setting-row');
    if (!settingRow) throw new Error('Detailed DPS setting row not found');

    expect(settingRow.classList.contains('setting-row--modified')).toBe(false);
    fireEvent.click(settingRow.querySelector<HTMLButtonElement>('.setting-row__reset') as HTMLButtonElement);
    expect(onDpsOverlayShowDetailsToggle).not.toHaveBeenCalled();

    rerender(
      <PluginsPanel
        {...baseProps}
        dpsOverlayShowDetails={!PERSISTED_SETTINGS_DEFAULTS.dpsOverlayShowDetails}
        onDpsOverlayShowDetailsToggle={onDpsOverlayShowDetailsToggle}
      />,
    );
    expect(settingRow.classList.contains('setting-row--modified')).toBe(true);

    const reset = settingRow.querySelector<HTMLButtonElement>('.setting-row__reset');
    if (!reset) throw new Error('Detailed DPS reset button not found');
    fireEvent.click(reset);

    expect(onDpsOverlayShowDetailsToggle).toHaveBeenCalledOnce();
  });

  // The Plugins tour opens this row by its `expandedPlugins` key, so the key the
  // tutorial dispatches and the key the panel reads must stay the same string.
  it("expands the row settings for the tutorial under the dpsOverlay key, keeping Driver's spotlight class", () => {
    render(<PluginsPanel {...baseProps} />);
    const row = getByLabel('[role="switch"]', 'DPS Overlay').closest<HTMLElement>('.plugin-row');
    if (!row) throw new Error('DPS Overlay row not found');

    // The tour expands the row Driver has spotlit. Rewriting the className would drop Driver's
    // `driver-active-element`, and `.driver-active *` then makes the row's controls unclickable.
    row.classList.add('driver-active-element');

    const dispatch = (expanded: boolean) =>
      act(() => {
        window.dispatchEvent(
          new CustomEvent('tutorial:plugin-settings', { detail: { pluginKey: 'dpsOverlay', expanded } }),
        );
      });

    dispatch(true);
    expect(checkboxByLabel(row, 'Detailed DPS')).toBeDefined();
    expect(row.getAttribute('data-expanded')).toBe('true');
    expect(row.classList.contains('driver-active-element')).toBe(true);

    dispatch(false);
    expect(row.querySelector('.plugin-body')).toBeNull();
    expect(row.hasAttribute('data-expanded')).toBe(false);
    expect(row.classList.contains('driver-active-element')).toBe(true);
  });
});

describe('PluginsPanel Compact Orbs availability', () => {
  it('keeps the Compact Orbs controls available outside the fixed layout', () => {
    const { container } = render(<PluginsPanel {...baseProps} fixedLayout={false} />);
    const row = expandCompactOrbs(container);

    expect(row.querySelector<HTMLButtonElement>('[role="switch"]')?.disabled).toBe(false);
    expect(row.querySelector('.plugin-unavailable-note')).toBeNull();
    const segmentButtons = row.querySelectorAll<HTMLButtonElement>('.compact-orbs-segment');
    expect(segmentButtons).toHaveLength(3);
    for (const button of segmentButtons) {
      expect(button.disabled).toBe(false);
    }
    const slotButtons = row.querySelectorAll<HTMLButtonElement>('.compact-orbs-slot');
    expect(slotButtons).toHaveLength(4);
    for (const button of slotButtons) {
      expect(button.disabled).toBe(false);
    }
    expect(row.querySelectorAll('.setting-row__reset')).toHaveLength(2);
    expect(row.querySelector('.compact-orbs-hint')).not.toBeNull();
  });

  it('makes every Compact Orbs control unavailable in the layouts that keep their own orbs', () => {
    const { container, rerender } = render(<PluginsPanel {...baseProps} />);
    const row = expandCompactOrbs(container);
    for (const [layout, note] of [
      [{ fixedLayout: true }, "Fixed mode keeps the client's own orb arrangement."],
      [{ mobileLayout: true }, "Mobile keeps the client's own orb arrangement."],
    ] as const) {
      rerender(<PluginsPanel {...baseProps} {...layout} />);
      expect(row.querySelector<HTMLButtonElement>('[role="switch"]')?.disabled, note).toBe(true);
      expect(row.querySelector('.plugin-unavailable-note')?.textContent).toBe(note);
      expect(row.querySelectorAll('.compact-orbs-segment'), note).toHaveLength(3);
      expect(row.querySelectorAll('.compact-orbs-slot'), note).toHaveLength(4);
      for (const button of row.querySelectorAll<HTMLButtonElement>('.compact-orbs-segment, .compact-orbs-slot')) {
        expect(button.disabled, note).toBe(true);
      }
      expect(row.querySelector('.setting-row__reset'), note).toBeNull();
      expect(row.querySelector('.compact-orbs-hint'), note).toBeNull();
    }
  });

  it('clears a pending orb swap when switching into the fixed layout', () => {
    const { container, rerender } = render(<PluginsPanel {...baseProps} fixedLayout={false} />);
    const row = expandCompactOrbs(container);
    const firstSlot = row.querySelector<HTMLButtonElement>('.compact-orbs-slot');
    if (!firstSlot) throw new Error('Compact Orbs slot not found');
    fireEvent.click(firstSlot);
    expect(firstSlot.classList.contains('is-selected')).toBe(true);
    expect(firstSlot.getAttribute('aria-pressed')).toBe('true');

    rerender(<PluginsPanel {...baseProps} fixedLayout />);
    rerender(<PluginsPanel {...baseProps} fixedLayout={false} />);

    expect(row.querySelector('.compact-orbs-slot.is-selected')).toBeNull();
    for (const slot of row.querySelectorAll('.compact-orbs-slot')) {
      expect(slot.getAttribute('aria-pressed')).toBe('false');
    }
  });
});

// A chord is one key press, so it gets one cap. Splitting it back into
// `<kbd>Shift</kbd>+Right-click` leaves the second half as unstyled prose.
describe('PluginsPanel keybind hints', () => {
  it('renders each right-click shortcut as one shared keycap', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    for (const label of ['Inventory Tags', 'Line Markers', 'Menu Entry Swapper', 'NPC Highlights', 'Tile Markers']) {
      const caps = [...expandPluginRow(container, label).querySelectorAll('kbd.kbd')];
      expect(
        caps.map((cap) => cap.textContent),
        label,
      ).toEqual(['Shift + Right-click']);
    }
  });
});

describe('PluginsPanel plugin toggle names', () => {
  it('names the Status Bars switch after its row and reports the current setting', () => {
    const view = render(<PluginsPanel {...baseProps} statusBarsEnabled />);

    expect(getByLabel('[role="switch"]', 'Status Bars').getAttribute('aria-checked')).toBe('true');

    view.rerender(<PluginsPanel {...baseProps} statusBarsEnabled={false} />);

    expect(getByLabel('[role="switch"]', 'Status Bars').getAttribute('aria-checked')).toBe('false');
  });
});

describe('PluginsPanel descriptions', () => {
  const row = (container: HTMLElement, name: string) => {
    const found = [...container.querySelectorAll<HTMLElement>('.plugin-row')].find(
      (candidate) => candidate.querySelector('.plugin-name')?.textContent === name,
    );
    if (!found) throw new Error(`no ${name} row`);
    return found;
  };

  it('opens every row on its description, the first thing in its body', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const rows = container.querySelectorAll<HTMLElement>('.plugin-row');
    expect(rows.length).toBeGreaterThanOrEqual(20);
    // The closed list is a list of names: no description shows until a row is opened.
    expect(container.querySelector('.plugin-description, [aria-expanded="true"].plugin-title-btn')).toBeNull();
    expandRows(rows);
    for (const candidate of rows) {
      const name = candidate.querySelector('.plugin-name')?.textContent ?? '';
      expect(candidate.querySelector('.plugin-title-btn')?.getAttribute('aria-expanded'), name).toBe('true');
      const key = candidate
        .getAttribute('data-search-id')
        ?.replace(/^plugins\./, '') as keyof typeof PLUGIN_DESCRIPTIONS;
      const first = candidate.querySelector('.plugin-body')?.firstElementChild;
      expect(first?.className, name).toBe('plugin-description');
      expect(first?.textContent, name).toBe(PLUGIN_DESCRIPTIONS[key]);
    }
  });

  // It has no options, so its name used to be a second switch. Every row's name opens the row now;
  // the switch alone turns a plugin on.
  it('opens Prayer Flick Helper from its name like any other row, leaving the switch to switch it', () => {
    const onPrayerFlickToggle = vi.fn();
    const { container } = render(<PluginsPanel {...baseProps} onPrayerFlickToggle={onPrayerFlickToggle} />);
    const flick = row(container, 'Prayer Flick Helper');

    expect(flick.querySelector('svg.plugin-caret')).not.toBeNull();
    fireEvent.click(flick.querySelector('.plugin-title-btn') as HTMLButtonElement);
    expect(onPrayerFlickToggle).not.toHaveBeenCalled();
    expect(flick.querySelector('.plugin-description')?.textContent).toBe(PLUGIN_DESCRIPTIONS.prayerFlickHelper);
    // Nothing to change in it, so nothing about changes taking effect.
    expect(flick.querySelector('.plugin-off-note')).toBeNull();

    fireEvent.click(getByLabel('[role="switch"]', 'Prayer Flick Helper', flick));
    expect(onPrayerFlickToggle).toHaveBeenCalledOnce();
  });

  it('says when changes take effect under the description of a plugin that is off and has options', () => {
    const { container } = render(<PluginsPanel {...baseProps} attackTimerMetronomeEnabled={false} />);
    const metronome = row(container, 'Attack Timer Metronome');
    fireEvent.click(metronome.querySelector('.plugin-title-btn') as HTMLButtonElement);
    const body = metronome.querySelector('.plugin-body');
    expect(body?.children[0]?.className).toBe('plugin-description');
    expect(body?.children[1]?.className).toBe('plugin-credit');
    expect(body?.children[2]?.className).toBe('plugin-off-note');
  });
});

it('does not present simulation restart controls as a plugin', () => {
  render(<PluginsPanel {...baseProps} />);
  expect(screen.queryByText('Replay Practice')).toBeNull();
  expect(screen.queryByRole('spinbutton', { name: 'Ticks to go back' })).toBeNull();
});

describe('PluginsPanel Plugin Hub credits', () => {
  it('credits and links the Plugin Hub plugin a row is based on', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const row = expandPluginRow(container, 'Visual Ticks');
    expect(within(row).getByRole('link', { name: 'Visual Ticks' })).toHaveAttribute(
      'href',
      'https://runelite.net/plugin-hub/show/visual-ticks',
    );
    expect(row.querySelector('.plugin-credit')?.textContent).toBe(
      'Based on the RuneLite plugin Visual Ticks by Nerdpuff.',
    );
  });

  it('credits every plugin a row combines', () => {
    const { container } = render(<PluginsPanel {...baseProps} encounterKind="vardorvis" />);
    const row = expandPluginRow(container, 'Vardorvis Additions');
    expect(row.querySelector('.plugin-credit')?.textContent).toBe(
      'Based on the RuneLite plugins DT2 Boss Utilities by DominickCobb and zom, and Vardorvis Projectiles by InfernoStats.',
    );
  });

  it('credits nothing on a row with no Plugin Hub counterpart', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    expect(expandPluginRow(container, 'Tile Markers').querySelector('.plugin-credit')).toBeNull();
  });
});

describe('PluginsPanel Status Bars values', () => {
  it('offers Show values behind the row caret, reporting and toggling the setting', () => {
    const onStatusBarsShowValuesToggle = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        statusBarsEnabled
        statusBarsShowValues
        onStatusBarsShowValuesToggle={onStatusBarsShowValuesToggle}
      />,
    );
    const row = expandPluginRow(container, 'Status Bars');
    const checkbox = checkboxByLabel(row, 'Show values');

    expect(checkbox.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(checkbox);

    expect(onStatusBarsShowValuesToggle).toHaveBeenCalledOnce();
  });

  it('marks Show values as modified only once it leaves its default, and resets it back', () => {
    const onStatusBarsShowValuesToggle = vi.fn();
    const { container, rerender } = render(
      <PluginsPanel
        {...baseProps}
        statusBarsShowValues={PERSISTED_SETTINGS_DEFAULTS.statusBarsShowValues}
        onStatusBarsShowValuesToggle={onStatusBarsShowValuesToggle}
      />,
    );
    const row = expandPluginRow(container, 'Status Bars');
    const settingRow = checkboxByLabel(row, 'Show values').closest('.setting-row');
    if (!settingRow) throw new Error('Show values setting row not found');

    expect(settingRow.classList.contains('setting-row--modified')).toBe(false);

    rerender(
      <PluginsPanel
        {...baseProps}
        statusBarsShowValues={!PERSISTED_SETTINGS_DEFAULTS.statusBarsShowValues}
        onStatusBarsShowValuesToggle={onStatusBarsShowValuesToggle}
      />,
    );
    expect(settingRow.classList.contains('setting-row--modified')).toBe(true);

    const reset = settingRow.querySelector<HTMLButtonElement>('.setting-row__reset');
    if (!reset) throw new Error('Show values reset button not found');
    fireEvent.click(reset);

    expect(onStatusBarsShowValuesToggle).toHaveBeenCalledOnce();
  });
});

describe('PluginsPanel Animation Smoothing', () => {
  it('shows the setting on its switch and reports a toggle', () => {
    const onAnimationSmoothingToggle = vi.fn();
    const props = { ...baseProps, onAnimationSmoothingToggle };
    const view = render(<PluginsPanel {...props} />);
    const toggle = () => getByLabel('[role="switch"]', 'Animation Smoothing');

    expect(toggle().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle());
    expect(onAnimationSmoothingToggle).toHaveBeenCalledOnce();

    view.rerender(<PluginsPanel {...props} animationSmoothingEnabled />);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });
});

describe('PluginsPanel Arceuus Timers', () => {
  const defaults = PERSISTED_SETTINGS_DEFAULTS.arceuusTimers;
  const optionRow = (row: HTMLElement, label: string) => {
    const found = row.querySelector<HTMLElement>(`[data-search-id="${pluginSearchId('arceuusTimers', label)}"]`);
    if (!found) throw new Error(`No ${label} row`);
    return found;
  };

  it('groups a timer and a cooldown toggle under each spell, all on, and credits the Hub plugin', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const row = expandPluginRow(container, 'Arceuus Timers');
    expect(
      Array.from(row.querySelectorAll('.plugin-group'), (group) => [
        group.querySelector('.plugin-group-label')?.textContent,
        ...Array.from(group.querySelectorAll('.osrs-checkbox__label'), (label) => label.textContent),
      ]),
    ).toEqual([
      ['Death Charge', 'Show Active Charge', 'Show Cooldown'],
      ['Resurrected Thralls', 'Show Thrall Timer', 'Show Cooldown'],
      ['Mark of Darkness', 'Show Timer', 'Show Cooldown'],
    ]);
    const checked = Array.from(row.querySelectorAll('[role="checkbox"]'), (box) => box.getAttribute('aria-checked'));
    expect(checked).toEqual(Array(6).fill('true'));
    expect(row.querySelector('.plugin-credit')?.textContent).toContain('Arceuus Timers by Mantic');
    expect(getByLabel('[role="switch"]', 'Arceuus Timers').getAttribute('aria-checked')).toBe('true');
  });

  it.each([
    ['Show Active Charge', 'deathCharge'],
    ['Show Death Charge Cooldown', 'deathChargeCooldown'],
    ['Show Thrall Timer', 'thrall'],
    ['Show Thrall Cooldown', 'thrallCooldown'],
    ['Show Mark of Darkness Timer', 'markOfDarkness'],
    ['Show Mark of Darkness Cooldown', 'markOfDarknessCooldown'],
  ] as const)('%s toggles %s alone, and resets it', (label, key) => {
    const onArceuusTimersChange = vi.fn();
    const props = { ...baseProps, onArceuusTimersChange };
    const { container, rerender } = render(<PluginsPanel {...props} />);
    const row = expandPluginRow(container, 'Arceuus Timers');
    fireEvent.click(optionRow(row, label).querySelector('[role="checkbox"]')!);
    expect(onArceuusTimersChange).toHaveBeenLastCalledWith({ ...defaults, [key]: false });

    rerender(<PluginsPanel {...props} arceuusTimers={{ ...defaults, [key]: false }} />);
    fireEvent.click(optionRow(row, label).querySelector('.setting-row__reset')!);
    expect(onArceuusTimersChange).toHaveBeenLastCalledWith(defaults);
  });
});

describe("PluginsPanel Zorya's Tome Stacks", () => {
  it('changes each option alone and credits the Hub plugin', () => {
    const onZoryasTomeStacksChange = vi.fn();
    const defaults = PERSISTED_SETTINGS_DEFAULTS.zoryasTomeStacks;
    const { container } = render(<PluginsPanel {...baseProps} onZoryasTomeStacksChange={onZoryasTomeStacksChange} />);
    const row = expandPluginRow(container, "Zorya's Tome Stacks");
    expect(row.querySelector('.plugin-credit')?.textContent).toContain("Zorya's Tome Stacks by bop");

    const [infobox, timer] = row.querySelectorAll('[role="checkbox"]');
    fireEvent.click(infobox!);
    expect(onZoryasTomeStacksChange).toHaveBeenLastCalledWith({ ...defaults, showInfobox: false });
    fireEvent.click(timer!);
    expect(onZoryasTomeStacksChange).toHaveBeenLastCalledWith({ ...defaults, showTimer: false });
    fireEvent.change(row.querySelector('select')!, { target: { value: 'seconds' } });
    expect(onZoryasTomeStacksChange).toHaveBeenLastCalledWith({ ...defaults, timerUnit: 'seconds' });
  });
});

describe('PluginsPanel Entity Hider', () => {
  it('lists the RuneLite options in config order, all off, toggling one by key', () => {
    const onEntityHiderOptionToggle = vi.fn();
    const { container } = render(<PluginsPanel {...baseProps} onEntityHiderOptionToggle={onEntityHiderOptionToggle} />);
    const row = expandPluginRow(container, 'Entity Hider');
    const labels = [
      'Hide others',
      "Hide others' 2D",
      'Hide local player',
      'Hide local player 2D',
      'Hide NPCs',
      'Hide NPCs 2D',
      'Hide attackers',
      'Hide projectiles',
      'Hide dead NPCs',
      'Hide thralls',
    ];

    for (const label of labels) expect(checkboxByLabel(row, label).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(checkboxByLabel(row, 'Hide thralls'));

    expect(onEntityHiderOptionToggle).toHaveBeenCalledExactlyOnceWith('hideThralls');
  });
});

describe('PluginsPanel TzHaar HP Tracker', () => {
  it('starts at the plugin defaults and reports a changed option with the others kept', () => {
    const onTzhaarHpTrackerChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} encounterKind="inferno" onTzhaarHpTrackerChange={onTzhaarHpTrackerChange} />,
    );
    const row = expandPluginRow(container, 'TzHaar HP Tracker');
    const showHp = within(row).getByRole('combobox', { name: 'Show HP' }) as HTMLSelectElement;
    const highlight = within(row).getByRole('combobox', { name: 'Highlight style' }) as HTMLSelectElement;

    expect(showHp.value).toBe('aboveHpBar');
    expect(highlight.value).toBe('none');
    expect(checkboxByLabel(row, 'Recolor menu').getAttribute('aria-checked')).toBe('true');
    expect(checkboxByLabel(row, 'Hide dead NPCs').getAttribute('aria-checked')).toBe('false');

    const dynamic = within(row).getByRole('combobox', { name: 'Dynamic HP color' }) as HTMLSelectElement;
    expect(dynamic.value).toBe('off');

    fireEvent.change(showHp, { target: { value: 'center' } });
    fireEvent.change(dynamic, { target: { value: 'hp' } });

    expect(onTzhaarHpTrackerChange.mock.calls).toEqual([
      [{ ...PERSISTED_SETTINGS_DEFAULTS.tzhaarHpTracker, showHp: 'center' }],
      [{ ...PERSISTED_SETTINGS_DEFAULTS.tzhaarHpTracker, dynamicColor: 'hp' }],
    ]);
  });
});

describe('PluginsPanel Inferno and Colosseum Additions', () => {
  it.each([
    ['Inferno Additions', 'inferno', 'onInfernoAdditionsChange', 'infernoAdditions'],
    ['Colosseum Additions', 'sol_heredit', 'onColosseumAdditionsChange', 'colosseumAdditions'],
  ] as const)('%s starts at its defaults and reports one changed option with the others kept', (label, encounterKind, callback, key) => {
    const onChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} encounterKind={encounterKind} {...{ [callback]: onChange }} />,
    );
    const row = expandPluginRow(container, label);
    const style = within(row).getByRole('combobox', { name: 'Pillar marker style' }) as HTMLSelectElement;

    // Pillars stay drawn until hiding is opted into; their tiles are marked.
    expect(
      ['Hide pillars', 'Mark pillar tiles'].map((option) => checkboxByLabel(row, option).getAttribute('aria-checked')),
    ).toEqual(['false', 'true']);
    expect(style.value).toBe('borderedTile');
    expect((within(row).getByRole('spinbutton') as HTMLInputElement).value).toBe('60');

    fireEvent.click(checkboxByLabel(row, 'Hide pillars'));
    fireEvent.change(style, { target: { value: 'line' } });

    expect(onChange.mock.calls).toEqual([
      [{ ...PERSISTED_SETTINGS_DEFAULTS[key], hidePillars: true }],
      [{ ...PERSISTED_SETTINGS_DEFAULTS[key], pillarMarkerStyle: 'line' }],
    ]);
  });

  it("shows each arena's own options and reports them to its own plugin", () => {
    const onColosseumAdditionsChange = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        encounterKind="sol_heredit"
        colosseumAdditions={{ ...PERSISTED_SETTINGS_DEFAULTS.colosseumAdditions, hidePillars: true }}
        infernoAdditions={{ ...PERSISTED_SETTINGS_DEFAULTS.infernoAdditions, markPillarTiles: false }}
        onColosseumAdditionsChange={onColosseumAdditionsChange}
      />,
    );
    const row = expandPluginRow(container, 'Colosseum Additions');

    expect(checkboxByLabel(row, 'Hide pillars').getAttribute('aria-checked')).toBe('true');
    expect(checkboxByLabel(row, 'Mark pillar tiles').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(checkboxByLabel(row, 'Mark pillar tiles'));
    expect(onColosseumAdditionsChange).toHaveBeenCalledExactlyOnceWith({
      ...PERSISTED_SETTINGS_DEFAULTS.colosseumAdditions,
      hidePillars: true,
      markPillarTiles: false,
    });
  });
});

describe('PluginsPanel Leviathan Additions', () => {
  it('shows only at the Leviathan, with its defaults, and reports one changed option', () => {
    const onChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} encounterKind="leviathan" onLeviathanAdditionsChange={onChange} />,
    );
    expect(outline(container).slice(0, 3)).toEqual(['# Leviathan', 'Leviathan Additions', '# General']);
    const row = expandPluginRow(container, 'Leviathan Additions');
    const tornado = within(row).getByRole('combobox', { name: 'Tornado' }) as HTMLSelectElement;
    const pathfinder = within(row).getByRole('combobox', { name: 'Pathfinder area' }) as HTMLSelectElement;
    const [tornadoColor, pathfinderColor] = row.querySelectorAll<HTMLInputElement>('input[type="color"]');

    expect([tornado.value, pathfinder.value]).toEqual(['trueTile', 'trueTile']);
    expect(Array.from(tornado.options, (option) => option.textContent)).toEqual(['Off', 'True tile', 'Tile']);
    expect([tornadoColor.value, pathfinderColor.value]).toEqual(['#ffd400', '#b04dff']);

    fireEvent.change(tornado, { target: { value: 'tile' } });
    fireEvent.change(pathfinder, { target: { value: 'off' } });
    fireEvent.change(pathfinderColor, { target: { value: '#00FF00' } });

    const defaults = PERSISTED_SETTINGS_DEFAULTS.leviathanAdditions;
    expect(onChange.mock.calls).toEqual([
      [{ ...defaults, tornadoMarker: 'tile' }],
      [{ ...defaults, pathfinderArea: 'off' }],
      [{ ...defaults, pathfinderColor: '#00ff00' }],
    ]);
  });
});

describe('PluginsPanel Vardorvis Additions', () => {
  it('shows only at Vardorvis, under his name, with its defaults, and reports one changed option', () => {
    const onChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} encounterKind="vardorvis" onVardorvisAdditionsChange={onChange} />,
    );
    expect(outline(container).slice(0, 3)).toEqual(['# Vardorvis', 'Vardorvis Additions', '# General']);
    const row = expandPluginRow(container, 'Vardorvis Additions');
    const style = within(row).getByRole('combobox', { name: 'Projectile style' }) as HTMLSelectElement;

    expect(
      ['Hide pillars', 'Draw pillars', 'Replace head projectiles', 'Hide ground clutter'].map((option) =>
        checkboxByLabel(row, option).getAttribute('aria-checked'),
      ),
    ).toEqual(['false', 'true', 'true', 'false']);
    expect(style.value).toBe('cox');
    expect(Array.from(style.options, (option) => option.textContent)).toEqual(['Inferno', 'CoX', 'ToB', 'ToA']);

    fireEvent.click(checkboxByLabel(row, 'Hide pillars'));
    fireEvent.change(style, { target: { value: 'tob' } });
    fireEvent.click(checkboxByLabel(row, 'Hide ground clutter'));

    const defaults = PERSISTED_SETTINGS_DEFAULTS.vardorvisAdditions;
    expect(onChange.mock.calls).toEqual([
      [{ ...defaults, hidePillars: true }],
      [{ ...defaults, headProjectileStyle: 'tob' }],
      [{ ...defaults, hideGroundClutter: true }],
    ]);
  });

  it('greys out Draw pillars while pillars are drawn, and reports its change once they are hidden', () => {
    const onChange = vi.fn();
    const hidden = { ...PERSISTED_SETTINGS_DEFAULTS.vardorvisAdditions, hidePillars: true };
    const { container, rerender } = render(<PluginsPanel {...baseProps} encounterKind="vardorvis" />);
    const row = expandPluginRow(container, 'Vardorvis Additions');
    expect(checkboxByLabel(row, 'Draw pillars')).toBeDisabled();

    rerender(
      <PluginsPanel
        {...baseProps}
        encounterKind="vardorvis"
        vardorvisAdditions={hidden}
        onVardorvisAdditionsChange={onChange}
      />,
    );
    expect(checkboxByLabel(row, 'Draw pillars')).toBeEnabled();
    fireEvent.click(checkboxByLabel(row, 'Draw pillars'));
    expect(onChange).toHaveBeenCalledWith({ ...hidden, drawPillars: false });
  });

  it('greys out the style while projectiles are not replaced', () => {
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        encounterKind="vardorvis"
        vardorvisAdditions={{ ...PERSISTED_SETTINGS_DEFAULTS.vardorvisAdditions, replaceHeadProjectiles: false }}
      />,
    );
    const row = expandPluginRow(container, 'Vardorvis Additions');
    expect(within(row).getByRole('combobox', { name: 'Projectile style' })).toBeDisabled();
  });

  it('is out of reach of search elsewhere, which says where it is', () => {
    render(<PluginsPanel {...baseProps} encounterKind="inferno" />);
    expect(getRevealAvailability(pluginSearchId('vardorvisAdditions', 'Hide pillars')).ok).toBe(false);
    expect(settingsEntryById(pluginSearchId('vardorvisAdditions'))?.whenUnavailable?.reason).toBe(
      'Available at Vardorvis.',
    );
  });
});

describe('PluginsPanel Whisperer Additions', () => {
  it('shows only at the Whisperer, under her name, off by default, and reports a changed style', () => {
    const onChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} encounterKind="whisperer" onWhispererAdditionsChange={onChange} />,
    );
    expect(outline(container).slice(0, 3)).toEqual(['# Whisperer', 'Whisperer Additions', '# General']);
    expect(PERSISTED_SETTINGS_DEFAULTS.whispererAdditionsEnabled).toBe(false);
    const row = expandPluginRow(container, 'Whisperer Additions');
    const style = within(row).getByRole('combobox', { name: 'Projectile style' }) as HTMLSelectElement;
    expect(style.value).toBe('cox');
    expect(Array.from(style.options, (option) => option.textContent)).toEqual([
      'Default',
      'Inferno',
      'CoX',
      'ToB',
      'ToA',
    ]);
    fireEvent.change(style, { target: { value: 'inferno' } });
    fireEvent.click(checkboxByLabel(row, 'Pillar hitpoints'));
    const defaults = PERSISTED_SETTINGS_DEFAULTS.whispererAdditions;
    expect(onChange.mock.calls).toEqual([
      [{ ...defaults, projectileStyle: 'inferno' }],
      [{ ...defaults, pillarHitpoints: false }],
    ]);
  });
});

describe('PluginsPanel Sotetseg Additions', () => {
  it('shows only at Sotetseg, off by default, and offers the ball only in a style that has one', () => {
    const onChange = vi.fn();
    const defaults = PERSISTED_SETTINGS_DEFAULTS.sotetsegAdditions;
    const { container, rerender } = render(
      <PluginsPanel {...baseProps} encounterKind="sotetseg" onSotetsegAdditionsChange={onChange} />,
    );
    expect(outline(container).slice(0, 3)).toEqual(['# Sotetseg', 'Sotetseg Additions', '# General']);
    expect(PERSISTED_SETTINGS_DEFAULTS.sotetsegAdditionsEnabled).toBe(false);
    const row = expandPluginRow(container, 'Sotetseg Additions');
    const style = within(row).getByRole('combobox', { name: 'Projectile style' }) as HTMLSelectElement;
    expect(Array.from(style.options, (option) => option.textContent)).toEqual(['Default', 'Inferno', 'CoX', 'ToA']);
    fireEvent.change(style, { target: { value: 'toa' } });
    const labels = [
      'Replace death ball',
      'Death ball alarm',
      'Hide walls',
      'Hide white screen',
      'Hide Shadow Realm rocks',
    ];
    for (const label of labels) fireEvent.click(checkboxByLabel(row, label));
    expect(onChange.mock.calls).toEqual([
      [{ ...defaults, projectileStyle: 'toa' }],
      [{ ...defaults, replaceDeathBall: false }],
      [{ ...defaults, deathBallAlarm: true }],
      [{ ...defaults, hideWalls: false }],
      [{ ...defaults, hideWhiteScreen: true }],
      [{ ...defaults, hideShadowRealmRocks: true }],
    ]);
    rerender(
      <PluginsPanel
        {...baseProps}
        encounterKind="sotetseg"
        sotetsegAdditions={{ ...defaults, projectileStyle: 'cox' }}
      />,
    );
    expect(checkboxByLabel(row, 'Replace death ball')).toBeDisabled();
  });
});

function scalePicker(row: HTMLElement): HTMLElement {
  const picker = row.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Interface scaling"]');
  if (!picker) throw new Error('Interface scaling picker not found');
  return picker;
}

function scaleOption(picker: HTMLElement, label: string): HTMLButtonElement {
  const option = Array.from(picker.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find(
    (candidate) => candidate.textContent === label,
  );
  if (!option) throw new Error(`Scale option ${label} not found`);
  return option;
}

describe('PluginsPanel Stretched Mode scale', () => {
  it('renders each resize shortcut as one shared keycap', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const row = expandStretchedMode(container);
    const caps = row.querySelectorAll('kbd.kbd');

    // Only the UI scale resizes by hand; nothing that follows Auto offers a shortcut.
    expect(caps).toHaveLength(1);
    expect(caps[0]?.textContent).toBe('Alt + Scroll');
    expect(caps[0]?.parentElement?.textContent).toBe('Alt + Scroll over the game UI');
  });

  it('names the bound Adjust layout key in the resize shortcut, and drops it when unbound', () => {
    const bindLayout = (value: string) =>
      act(() => {
        saveKeybindingChanges([{ target: { domain: 'ui', action: 'adjustLayout' }, value }], true);
      });
    try {
      const { container } = render(<PluginsPanel {...baseProps} />);
      const row = expandStretchedMode(container);
      bindLayout('l');
      expect(row.querySelector('kbd.kbd')?.textContent).toBe('L + Scroll');
      bindLayout('');
      expect(row.querySelector('kbd.kbd')).toBeNull();
    } finally {
      deleteSetting('osrs-unified-keybinds');
    }
  });

  it('offers the Fixed layout scale in place of the UI scale in the Fixed layout', () => {
    const onFixedLayoutScaleChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} fixedLayout onFixedLayoutScaleChange={onFixedLayoutScaleChange} />,
    );
    const row = expandStretchedMode(container);

    expect(within(row).queryByRole('spinbutton', { name: 'UI scale' })).toBeNull();
    expect(row.querySelector('[role="radiogroup"][aria-label="Interface scaling"]')).toBeNull();
    fireEvent.change(within(row).getByLabelText('Fixed layout scale'), { target: { value: '2' } });
    expect(onFixedLayoutScaleChange).toHaveBeenCalledWith(2);
    // Auto-size still applies in Fixed.
    expect(within(row).getByRole('checkbox', { name: 'Auto-size interface and overlays' })).toBeDefined();
  });

  it('offers Stretch to Window and Integer scaling in the Fixed layout', () => {
    const onFixedLayoutScaleChange = vi.fn();
    const onFixedLayoutIntegerScalingChange = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        fixedLayout
        fixedLayoutScale="stretch"
        onFixedLayoutScaleChange={onFixedLayoutScaleChange}
        onFixedLayoutIntegerScalingChange={onFixedLayoutIntegerScalingChange}
      />,
    );
    const row = expandStretchedMode(container);

    expect((within(row).getByLabelText('Fixed layout scale') as HTMLSelectElement).value).toBe('stretch');
    fireEvent.click(within(row).getByRole('checkbox', { name: 'Integer scaling' }));
    expect(onFixedLayoutIntegerScalingChange).toHaveBeenCalledWith(true);
    fireEvent.change(within(row).getByLabelText('Fixed layout scale'), { target: { value: 'fit' } });
    expect(onFixedLayoutScaleChange).toHaveBeenCalledWith('fit');
  });

  it('points the Mobile layout at its own Interface scaling in Settings instead of a dead control', () => {
    const listener = vi.fn();
    window.addEventListener('settings:reveal', listener);
    try {
      const { container } = render(
        <>
          <PluginsPanel {...baseProps} mobileLayout />
          <SettingsDestination id="settings.mobile.interface-scaling" />
        </>,
      );
      const row = expandStretchedMode(container);

      expect(row.querySelector('.stretched-mode-hint')?.textContent).toBe('Edit mobile interface size in Settings');
      expect(within(row).queryByRole('spinbutton', { name: 'UI scale' })).toBeNull();
      expect(row.querySelector('kbd.kbd')).toBeNull();
      fireEvent.click(getByLabel('button', 'Edit mobile interface size in Settings', row));
      expect(listener.mock.calls[0]?.[0].detail).toEqual({
        id: 'settings.mobile.interface-scaling',
        surface: 'settings',
      });
    } finally {
      window.removeEventListener('settings:reveal', listener);
    }
  });

  it('only offers scales from 100 through 300 percent, with non-default emphasis on the active one', () => {
    const { container, rerender } = render(<PluginsPanel {...baseProps} uiScale={3 / 2} />);
    const row = expandStretchedMode(container);
    expect(row.querySelector('.setting-row--modified')).toBeNull();
    expect(scalePicker(row).querySelectorAll('[aria-checked="true"]')).toHaveLength(1);

    rerender(<PluginsPanel {...baseProps} uiScale={0.85} />);
    const labels = Array.from(scalePicker(row).querySelectorAll<HTMLButtonElement>('[role="radio"]'), (option) =>
      Number(option.textContent),
    );

    expect(labels[0]).toBe(100);
    expect(labels.at(-1)).toBe(300);
    expect(labels.every((label) => label >= 100 && label <= 300)).toBe(true);
  });

  it('accepts a custom percentage without allowing values above 300', () => {
    const onUiScaleChange = vi.fn();
    const { container, getByRole, rerender } = render(
      <PluginsPanel {...baseProps} uiScale={2} onUiScaleChange={onUiScaleChange} />,
    );
    expandStretchedMode(container);

    const input = getByRole('spinbutton', { name: 'UI scale' });
    fireEvent.change(input, { target: { value: '225' } });
    expect(onUiScaleChange).toHaveBeenLastCalledWith(2.25);

    rerender(<PluginsPanel {...baseProps} uiScale={2.25} onUiScaleChange={onUiScaleChange} />);
    expect(input).toHaveValue(225);

    fireEvent.change(input, { target: { value: '301' } });
    expect(onUiScaleChange).toHaveBeenCalledTimes(1);
  });

  it('edits the shared UI scale', () => {
    const onUiScaleChange = vi.fn();
    const { container, rerender } = render(
      <PluginsPanel {...baseProps} uiScale={3 / 2} onUiScaleChange={onUiScaleChange} />,
    );
    const row = expandStretchedMode(container);
    const picker = scalePicker(row);

    expect(picker.querySelector('[aria-checked="true"]')?.textContent).toBe('150');

    fireEvent.click(scaleOption(picker, '167'));
    expect(onUiScaleChange).toHaveBeenCalledWith(5 / 3);

    rerender(<PluginsPanel {...baseProps} uiScale={5 / 3} onUiScaleChange={onUiScaleChange} />);
    expect(picker.querySelector('[aria-checked="true"]')?.textContent).toBe('167');
  });
});

describe('PluginsPanel Stretched Mode switch', () => {
  it('switches the plugin from its row, on by default', () => {
    const onStretchedModePluginToggle = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} onStretchedModePluginToggle={onStretchedModePluginToggle} />,
    );
    const row = expandStretchedMode(container);
    const toggle = row.querySelector<HTMLElement>('.plugin-header [role="switch"]');
    if (!toggle) throw new Error('Stretched Mode switch not found');

    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(onStretchedModePluginToggle).toHaveBeenCalledOnce();
  });

  const AUTO_SENTENCE = 'Makes the menus, replay bar, panels and plugin overlays larger on bigger screens.';

  it('keeps its settings readable and editable while off, saying when they apply only then', () => {
    const onUiScaleChange = vi.fn();
    const onStretchedModePluginToggle = vi.fn();
    const { container, rerender } = render(
      <PluginsPanel
        {...baseProps}
        stretchedModePluginEnabled={false}
        onUiScaleChange={onUiScaleChange}
        onStretchedModePluginToggle={onStretchedModePluginToggle}
      />,
    );
    const row = expandStretchedMode(container);
    const body = row.querySelector<HTMLElement>('.plugin-body');

    // No dimming: opacity below 1 would also cost the text its LCD antialiasing.
    expect(body?.style.opacity).toBe('');
    expect(body?.querySelector('.plugin-off-note')?.textContent).toBe('Plugin is off. Changes apply when enabled.');
    fireEvent.click(scaleOption(scalePicker(row), '150'));
    expect(onUiScaleChange).toHaveBeenCalledWith(3 / 2);
    // Never turned on for the player.
    expect(onStretchedModePluginToggle).not.toHaveBeenCalled();

    rerender(<PluginsPanel {...baseProps} stretchedModePluginEnabled />);
    expect(row.querySelector('.plugin-body')).not.toBeNull();
    expect(row.querySelector('.plugin-off-note')).toBeNull();
  });

  it('keeps the explanations in tooltips, leaving one heading, one hint line and one checkbox', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const row = expandStretchedMode(container);

    const heading = row.querySelector('.stretched-mode-heading .plugin-group-label');
    expect(heading?.textContent).toBe('UI scale');
    expect(heading?.getAttribute('title')).toBe(
      'Sizes the game panel, minimap and orbs. Infoboxes, tooltips and menus grow less.',
    );
    expect(row.querySelector('.overlay-size-setting')?.getAttribute('title')).toBe(AUTO_SENTENCE);
    // Under the row's description, which every open row starts with.
    expect(row.querySelectorAll('p:not(.plugin-description)')).toHaveLength(1);
    // One checkbox, nothing else: no size to pick, no per-surface sizes, no percentages.
    expect(row.querySelector('.overlay-size-setting')?.textContent).not.toMatch(/%/);
    expect(row.querySelector('[role="radiogroup"][aria-label="Overlay size"]')).toBeNull();
    expect(within(row).queryByRole('spinbutton', { name: /overlay size/i })).toBeNull();
    expect(row.querySelector('.tile-marker-section')).toBeNull();
  });

  it('switches Auto sizing from a checkbox, on by default', () => {
    const onAutoOverlayScaleToggle = vi.fn();
    const { container, rerender } = render(
      <PluginsPanel {...baseProps} onAutoOverlayScaleToggle={onAutoOverlayScaleToggle} />,
    );
    const row = expandStretchedMode(container);
    const checkbox = within(row).getByRole('checkbox', { name: 'Auto-size interface and overlays' });
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    expect(row.querySelector('.overlay-size-setting .setting-row--modified')).toBeNull();
    fireEvent.click(checkbox);
    expect(onAutoOverlayScaleToggle).toHaveBeenCalledOnce();

    rerender(
      <PluginsPanel
        {...baseProps}
        autoOverlayScaleEnabled={false}
        onAutoOverlayScaleToggle={onAutoOverlayScaleToggle}
      />,
    );
    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    expect(row.querySelector('.overlay-size-setting .setting-row--modified')).not.toBeNull();
    // It works in the Fixed layout too, beside the Fixed layout scale.
    rerender(<PluginsPanel {...baseProps} fixedLayout autoOverlayScaleEnabled={false} />);
    expect(within(row).getByRole('checkbox', { name: 'Auto-size interface and overlays' })).not.toBeDisabled();
  });
});

describe('PluginsPanel Camera right-click movement', () => {
  it('toggles right-click camera movement from the Rotate group', () => {
    const onCameraRightClickMovesCameraToggle = vi.fn();
    const view = render(
      <PluginsPanel
        {...baseProps}
        cameraRightClickMovesCamera={false}
        onCameraRightClickMovesCameraToggle={onCameraRightClickMovesCameraToggle}
      />,
    );
    const cameraRow = Array.from(view.container.querySelectorAll<HTMLElement>('.plugin-row')).find(
      (candidate) => candidate.querySelector('.plugin-name')?.textContent === 'Camera',
    );
    if (!cameraRow) throw new Error('Camera row not found');
    const titleButton = cameraRow.querySelector<HTMLButtonElement>('.plugin-title-btn');
    if (!titleButton) throw new Error('Camera title button not found');
    fireEvent.click(titleButton);

    fireEvent.click(view.getByRole('checkbox', { name: 'Right-click moves camera' }));

    expect(onCameraRightClickMovesCameraToggle).toHaveBeenCalledOnce();
  });
});

describe('PluginsPanel tile marker list', () => {
  it('lists one tile’s markers of two regions apart, and removes the one asked for', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onRemoveMarker = vi.fn();
    const marker = { x: 23, y: 25, color: '#123456', opacity: 1 };
    const tileMarkers = [
      { ...marker, regionId: 10595 },
      { ...marker, regionId: 9571 },
      { ...marker, x: 24, label: 'both' },
    ];
    const { container } = render(
      <PluginsPanel {...baseProps} tileMarkers={tileMarkers} onRemoveMarker={onRemoveMarker} />,
    );
    const items = expandTileMarkers(container).querySelectorAll<HTMLElement>('.tile-marker-panel-item');
    const texts = [...items].map((item) => item.querySelector('.tile-marker-panel-item-text'));
    const shown = ['[23, 25] region 10595', '[23, 25] region 9571', '[24, 25] "both"'];
    expect(texts.map((text) => text?.textContent)).toEqual(shown);
    expect(texts.map((text) => text?.getAttribute('title'))).toEqual(shown);
    // React reports duplicate keys here.
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();

    fireEvent.click(getByLabel('button', 'Remove marker', items[1]));
    expect(onRemoveMarker).toHaveBeenCalledExactlyOnceWith(23, 25, 9571);
  });
});

describe('PluginsPanel tile marker width', () => {
  it('shows the current width and commits a value inside the range', () => {
    const onTileMarkerWidthChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} tileMarkerWidth={2} onTileMarkerWidthChange={onTileMarkerWidthChange} />,
    );
    const input = borderWidthInput(expandTileMarkers(container));

    expect(input.value).toBe('2');

    fireEvent.change(input, { target: { value: '4.5' } });

    expect(onTileMarkerWidthChange).toHaveBeenCalledWith(4.5);
  });

  // The draft holds what was typed so the field stays editable, but a value the
  // scale cannot represent must never reach the renderer.
  it('keeps an out-of-range or partial entry out of the committed value', () => {
    const onTileMarkerWidthChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} tileMarkerWidth={2} onTileMarkerWidthChange={onTileMarkerWidthChange} />,
    );
    const input = borderWidthInput(expandTileMarkers(container));

    for (const typed of ['', '0.', '0', '99']) {
      fireEvent.change(input, { target: { value: typed } });
      expect(input.value).toBe(typed);
      expect(onTileMarkerWidthChange).not.toHaveBeenCalled();
    }

    // A number input cannot hold non-numeric text at all, so it reports empty.
    fireEvent.change(input, { target: { value: 'abc' } });
    expect(input.value).toBe('');
    expect(onTileMarkerWidthChange).not.toHaveBeenCalled();
  });

  it('offers a reset only once the width leaves its default', () => {
    const onTileMarkerWidthChange = vi.fn();
    const { container, rerender } = render(
      <PluginsPanel
        {...baseProps}
        tileMarkerWidth={DEFAULT_TILE_MARKER_WIDTH}
        onTileMarkerWidthChange={onTileMarkerWidthChange}
      />,
    );
    const row = expandTileMarkers(container);
    const settingRow = borderWidthInput(row).closest('.setting-row');
    if (!settingRow) throw new Error('Border width setting row not found');

    expect(settingRow.classList.contains('setting-row--modified')).toBe(false);

    rerender(<PluginsPanel {...baseProps} tileMarkerWidth={5} onTileMarkerWidthChange={onTileMarkerWidthChange} />);
    expect(settingRow.classList.contains('setting-row--modified')).toBe(true);

    const reset = settingRow.querySelector<HTMLButtonElement>('.setting-row__reset');
    if (!reset) throw new Error('Reset button not found');
    fireEvent.click(reset);

    expect(onTileMarkerWidthChange).toHaveBeenCalledWith(DEFAULT_TILE_MARKER_WIDTH);
  });

  it('makes the width read-only while a replay owns the markers', () => {
    const { container } = render(<PluginsPanel {...baseProps} markersReadOnly />);

    expect(borderWidthInput(expandTileMarkers(container)).disabled).toBe(true);
  });
});

describe('PluginsPanel Line Markers import', () => {
  it('imports from its own button, except while a replay owns the markers', () => {
    const onImportLineMarkers = vi.fn();
    const panel = (markersReadOnly: boolean) => (
      <PluginsPanel
        {...baseProps}
        onImportLineMarkers={onImportLineMarkers}
        lineImportStatus="Imported 2 lines"
        markersReadOnly={markersReadOnly}
      />
    );
    const { rerender } = render(panel(false));
    fireEvent.click(screen.getByRole('button', { name: 'Line Markers' }));
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Import' });
    fireEvent.click(button);
    expect(onImportLineMarkers).toHaveBeenCalledOnce();
    expect(screen.getByText('Imported 2 lines')).not.toBeNull();

    rerender(panel(true));
    expect(button.disabled).toBe(true);
  });
});

describe('PluginsPanel replay plugin settings', () => {
  function rowNamed(container: HTMLElement, name: string): HTMLElement {
    const row = Array.from(container.querySelectorAll<HTMLElement>('.plugin-row')).find(
      (candidate) => candidate.querySelector('.plugin-name')?.textContent === name,
    );
    if (!row) throw new Error(`${name} row not found`);
    return row;
  }

  it("shows a carried plugin as the recorder's, refusing its toggle and options", () => {
    const { container } = render(<PluginsPanel {...baseProps} pluginsReadOnly />);
    const row = rowNamed(container, 'Tile Grid');
    fireEvent.click(row.querySelector<HTMLButtonElement>('.plugin-title-btn') as HTMLButtonElement);

    expect(row.querySelector<HTMLButtonElement>('.plugin-header [role="switch"]')?.disabled).toBe(true);
    expect(row.textContent).toContain("This replay is using its recorder's settings.");
    // The rows themselves, so they stay the body's own flex children, at its spacing.
    const settingRows = [...row.querySelectorAll('.setting-row')];
    expect(settingRows.length).toBeGreaterThan(2);
    for (const settingRow of settingRows) {
      expect(settingRow).toHaveAttribute('inert');
      expect(settingRow.parentElement).toHaveClass('plugin-body');
    }
  });

  const RECORDED = "This replay is using its recorder's settings.";
  const toggleOf = (row: HTMLElement) => row.querySelector<HTMLButtonElement>('.plugin-header [role="switch"]');
  const lockedKeys = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('.plugin-row'))
      .filter((row) => toggleOf(row)?.disabled)
      .map((row) => row.dataset.searchId?.replace('plugins.', ''))
      .sort();
  const shownKeysWith = (container: HTMLElement, policies: readonly ReplayPluginPolicy[]) =>
    Array.from(container.querySelectorAll<HTMLElement>('.plugin-row'))
      .filter((row) => toggleOf(row))
      .map((row) => row.dataset.searchId?.replace('plugins.', '') ?? '')
      .filter((key) => policies.includes(REPLAY_PLUGIN_POLICY[key as PluginKey]))
      .sort();

  it.each([
    { props: { replaying: true }, policies: ['unavailable'] },
    { props: { replaying: true, pluginsReadOnly: true }, policies: ['unavailable', 'snapshot'] },
    { props: { replaying: true, markersReadOnly: true }, policies: ['unavailable', 'markers'] },
    { props: { replaying: true, layoutReadOnly: true }, policies: ['unavailable', 'layout'] },
    { props: {}, policies: [] },
  ] satisfies { props: object; policies: ReplayPluginPolicy[] }[])('locks exactly the $policies rows for $props', ({
    props,
    policies,
  }) => {
    const setTimer = { enabled: true, onToggle: noop };
    const panel = (encounterKind: string) => (
      <PluginsPanel {...baseProps} {...props} encounterKind={encounterKind} setTimer={setTimer} />
    );
    const { container, rerender } = render(panel('lobby'));
    for (const encounterKind of ['lobby', 'inferno', 'sol_heredit', 'leviathan', 'vardorvis', 'verzik']) {
      rerender(panel(encounterKind));
      expect(lockedKeys(container), encounterKind).toEqual(shownKeysWith(container, policies));
    }
  });

  // The encounter adds its own rows and the layout changes the shared ones, so each is varied alone.
  it('locks every control of every locked row, leaving only links, exports and list scrolling', () => {
    const data = {
      setTimer: { enabled: true, onToggle: noop },
      inventoryTagCount: 2,
      npcHighlights: [{ npcName: 'Yama', npcTypeId: 1, mode: 'trueTile', color: '#123456' }],
      tileMarkers: [{ x: 1, y: 2, color: '#123456', opacity: 1 }],
      lineMarkers: [{ x: 1, y: 2, orientation: 'vertical', color: '#123456', opacity: 1 }],
    } satisfies Partial<typeof baseProps>;
    const panel = (props: Partial<typeof baseProps>) => (
      <PluginsPanel {...baseProps} replaying pluginsReadOnly markersReadOnly layoutReadOnly {...data} {...props} />
    );
    const { container, rerender } = render(panel({}));
    for (const props of [
      ...['inferno', 'sol_heredit', 'leviathan', 'vardorvis', 'verzik'].map((encounterKind) => ({ encounterKind })),
      { encounterKind: 'inferno', fixedLayout: true },
      { encounterKind: 'inferno', mobileLayout: true },
    ]) {
      const where = JSON.stringify(props);
      rerender(panel(props));
      const locked = [...container.querySelectorAll<HTMLElement>('.plugin-row')].filter(
        (row) => toggleOf(row)?.disabled,
      );
      expandRows(locked);
      const open: (string | null)[] = [];
      for (const row of locked) {
        for (const control of row.querySelectorAll<HTMLButtonElement>(
          '.plugin-body :is(button, input, select, textarea)',
        )) {
          if (!control.disabled && !control.closest('[inert]')) open.push(control.textContent);
        }
        expect(row.querySelector('.tile-marker-panel-list')?.closest('[inert]') ?? null, where).toBeNull();
      }
      expect(open.sort(), where).toEqual(
        [
          'Export',
          'Infobox position and appearance',
          ...('mobileLayout' in props ? ['Edit mobile interface size in Settings'] : []),
        ].sort(),
      );
    }
  });

  it("shows the recorder's compact orbs, but the viewer's own Stretched Mode, disabled", () => {
    const { container } = render(
      <PluginsPanel {...baseProps} replaying layoutReadOnly compactOrbsLayout="vertical" uiScale={1.5} />,
    );
    const orbs = expandPluginRow(container, 'Compact Orbs');
    expect(orbs.textContent).toContain(RECORDED);
    expect(orbs.querySelector('[aria-checked="true"]:not([role="switch"])')?.textContent).toContain('Vertical');

    const stretched = expandPluginRow(container, 'Stretched Mode');
    expect(stretched.textContent).toContain('Your settings below apply when it ends.');
    expect(stretched.textContent).not.toContain(RECORDED);
    const controls = [
      ...stretched.querySelectorAll<HTMLButtonElement | HTMLInputElement>('.plugin-body button, input'),
    ];
    expect(controls.length).toBeGreaterThan(3);
    expect(controls.filter((control) => !control.disabled)).toEqual([]);
    expect(within(stretched).getByLabelText('UI scale')).toHaveValue(150);
  });

  it("disables only the recorder's own debug overlays", () => {
    const { container } = render(<PluginsPanel {...baseProps} replaying layoutReadOnly pluginsReadOnly />);
    const debug = expandPluginRow(container, 'Debug Overlays');
    const disabled = [...debug.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')]
      .filter((box) => box.disabled)
      .map((box) => box.textContent);
    expect(disabled).toEqual(['Coordinate Overlay', 'NPC Attack Timer Metronome']);
  });

  it('says what a replay cannot show, and keeps its toggle', () => {
    const { container } = render(
      <PluginsPanel {...baseProps} encounterKind="inferno" replaying setTimer={{ enabled: true, onToggle: vi.fn() }} />,
    );
    const row = expandPluginRow(container, 'Zuk Set Timer');
    expect(row.textContent).toContain('Not available in replays.');
    expect(toggleOf(row)).toHaveAttribute('aria-checked', 'true');
    expect(toggleOf(row)).toBeDisabled();
  });

  it("keeps a locked marker row's note and export, without an apply-when-enabled hint or a reset", () => {
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        replaying
        markersReadOnly
        showTileMarkers={false}
        showTileMarkerLabels={false}
        tileMarkers={[{ x: 1, y: 2, color: '#123456', opacity: 1 }]}
      />,
    );
    const row = expandPluginRow(container, 'Tile Markers');
    expect(row.textContent).toContain('This replay is drawing its own markers.');
    expect(row.textContent).not.toContain('Changes apply when enabled');
    expect(getByLabel('button', 'Export', row)).toBeEnabled();
    expect(row.querySelector('.setting-row__reset')).toBeNull();
  });

  it('locks the tile markers a lesson hides, saying so, and leaves the line markers editable', () => {
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        lessonHidesTileMarkers
        showTileMarkers={false}
        tileMarkers={[{ x: 1, y: 2, color: '#123456', opacity: 1 }]}
        lineMarkers={[{ x: 1, y: 2, orientation: 'vertical', color: '#123456', opacity: 1 }]}
      />,
    );
    expect(lockedKeys(container)).toEqual(['tileMarkers']);
    const tiles = expandPluginRow(container, 'Tile Markers');
    expect(tiles.textContent).toContain('Your tile markers are hidden during lessons.');
    expect(tiles.textContent).not.toContain('Changes apply when enabled');
    const open = [...tiles.querySelectorAll<HTMLButtonElement>('.plugin-body :is(button, input)')].filter(
      (control) => !control.disabled && !control.closest('[inert]'),
    );
    expect(new Set(open.map((control) => control.textContent))).toEqual(new Set(['Export']));

    const lines = expandPluginRow(container, 'Line Markers');
    expect(lines.querySelector('.tile-marker-io-status')).toBeNull();
    for (const name of ['Clear All', 'Import']) expect(getByLabel('button', name, lines)).toBeEnabled();
  });

  it('paints a recorded swatch as a color only, never as an image to load', () => {
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        pluginsReadOnly
        npcHighlights={[{ npcName: 'Yama', npcTypeId: 1, mode: 'trueTile', color: 'url(https://example.com/a.png)' }]}
      />,
    );
    const swatch = expandPluginRow(container, 'NPC Highlights').querySelector<HTMLElement>(
      '.tile-marker-panel-item-swatch',
    );
    expect(swatch?.style.backgroundImage).toBeFalsy();
    expect(swatch?.getAttribute('style') ?? '').not.toContain('background:');
  });
});

function expandTickCounter(container: HTMLElement): HTMLElement {
  const row = Array.from(container.querySelectorAll<HTMLElement>('.plugin-row')).find(
    (candidate) => candidate.querySelector('.plugin-name')?.textContent === 'Tick Counter',
  );
  if (!row) throw new Error('Tick Counter row not found');
  const titleButton = row.querySelector<HTMLButtonElement>('.plugin-title-btn');
  if (!titleButton) throw new Error('Tick Counter title button not found');
  fireEvent.click(titleButton);
  return row;
}

function checkboxByLabel(row: HTMLElement, label: string): HTMLButtonElement {
  const box = Array.from(row.querySelectorAll<HTMLButtonElement>('.osrs-checkbox')).find(
    (candidate) => candidate.querySelector('.osrs-checkbox__label')?.textContent === label,
  );
  if (!box) throw new Error(`Checkbox "${label}" not found`);
  return box;
}

describe('PluginsPanel Tick Counter colors', () => {
  it('renders one chip per tick in the cycle behind the All handle', () => {
    const { container } = render(<PluginsPanel {...baseProps} tickCounterMax={6} />);
    const row = expandTickCounter(container);

    expect(row.querySelectorAll('.tick-color-chip')).toHaveLength(6);
    expect(row.querySelectorAll('.tick-color-all')).toHaveLength(1);
    expect(Array.from(row.querySelectorAll('.tick-color-chip__glyph')).map((g) => g.textContent)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
  });

  // The picker streams `input` for every pixel of drag. Persisting those would
  // write a setting per frame, so only the native `change` may commit.
  it('previews an input event without persisting it, and commits once on change', () => {
    const onTickCounterColorsChange = vi.fn();
    const { container } = render(
      <PluginsPanel {...baseProps} tickCounterMax={4} onTickCounterColorsChange={onTickCounterColorsChange} />,
    );
    const row = expandTickCounter(container);
    const input = row.querySelectorAll<HTMLInputElement>('.tick-color-chip input[type="color"]')[1];

    fireEvent.input(input, { target: { value: '#00ff00' } });
    expect(onTickCounterColorsChange).not.toHaveBeenCalled();
    expect(row.querySelectorAll<HTMLElement>('.tick-color-chip__glyph')[1].style.color).toBe('#00ff00');

    fireEvent.change(input, { target: { value: '#00ff00' } });
    expect(onTickCounterColorsChange).toHaveBeenCalledTimes(1);
    expect(onTickCounterColorsChange).toHaveBeenCalledWith({ '2': '#00ff00' });
  });

  it('replaces the whole map from the All handle rather than merging into it', () => {
    const onTickCounterColorsChange = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        tickCounterMax={3}
        tickCounterColors={{ '1': '#ff0000', '9': '#ff0000' }}
        onTickCounterColorsChange={onTickCounterColorsChange}
      />,
    );
    const row = expandTickCounter(container);
    const allInput = row.querySelector<HTMLInputElement>('.tick-color-all input[type="color"]');
    if (!allInput) throw new Error('All handle input not found');

    fireEvent.change(allInput, { target: { value: '#00ff00' } });

    expect(onTickCounterColorsChange).toHaveBeenCalledWith({ '1': '#00ff00', '2': '#00ff00', '3': '#00ff00' });
  });

  it('clears one override on right-click and ignores a right-click on a gradient tick', () => {
    const onTickCounterColorsChange = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        tickCounterMax={4}
        tickCounterColors={{ '2': '#00ff00' }}
        onTickCounterColorsChange={onTickCounterColorsChange}
      />,
    );
    const row = expandTickCounter(container);
    const chips = row.querySelectorAll<HTMLElement>('.tick-color-chip');

    fireEvent.contextMenu(chips[0]);
    expect(onTickCounterColorsChange).not.toHaveBeenCalled();

    fireEvent.contextMenu(chips[1]);
    expect(onTickCounterColorsChange).toHaveBeenCalledWith({});
  });

  // An accent on all twenty at once stops reading as a selection, and SettingRow's
  // modified bar is already reporting the row.
  it('marks partly-overridden chips but drops the accent once every tick is custom', () => {
    const partial = render(<PluginsPanel {...baseProps} tickCounterMax={3} tickCounterColors={{ '1': '#00ff00' }} />);
    expect(expandTickCounter(partial.container).querySelectorAll('.tick-color-chip.is-custom')).toHaveLength(1);
    cleanup();

    const full = render(
      <PluginsPanel
        {...baseProps}
        tickCounterMax={3}
        tickCounterColors={{ '1': '#00ff00', '2': '#00ff00', '3': '#00ff00' }}
      />,
    );
    expect(expandTickCounter(full.container).querySelectorAll('.tick-color-chip.is-custom')).toHaveLength(0);
  });

  it('takes the uniform color on the All label only when every tick shares one', () => {
    const mixed = render(
      <PluginsPanel {...baseProps} tickCounterMax={2} tickCounterColors={{ '1': '#00ff00', '2': '#ff0000' }} />,
    );
    expect(expandTickCounter(mixed.container).querySelector<HTMLElement>('.tick-color-all__label')?.style.color).toBe(
      '',
    );
    cleanup();

    const uniform = render(
      <PluginsPanel {...baseProps} tickCounterMax={2} tickCounterColors={{ '1': '#00ff00', '2': '#00ff00' }} />,
    );
    expect(expandTickCounter(uniform.container).querySelector<HTMLElement>('.tick-color-all__label')?.style.color).toBe(
      '#00ff00',
    );
  });
});

describe('PluginsPanel XP Drops offset', () => {
  it('edits each axis, only while drops are shown on their target', () => {
    const onXpDropsOffsetChange = vi.fn();
    const panel = (onTarget: boolean) => (
      <PluginsPanel {...baseProps} xpDropsOnTarget={onTarget} onXpDropsOffsetChange={onXpDropsOffsetChange} />
    );
    const { container, rerender } = render(panel(false));
    fireEvent.click(screen.getByRole('button', { name: 'XP Drops' }));
    const inputs = container.querySelectorAll<HTMLInputElement>('.tick-offset-fields input[type="number"]');
    expect([...inputs].map((input) => input.disabled)).toEqual([true, true]);

    rerender(panel(true));
    fireEvent.change(inputs[0], { target: { value: '3' } });
    fireEvent.change(inputs[1], { target: { value: '-15' } });
    expect(onXpDropsOffsetChange.mock.calls).toEqual([
      ['x', 3],
      ['y', -15],
    ]);
  });
});

describe('PluginsPanel XP Drops font size', () => {
  it('changes the size within its bounds and resets it', () => {
    const onXpDropsFontSizeChange = vi.fn();
    const panel = (fontSize: number) => (
      <PluginsPanel {...baseProps} xpDropsFontSize={fontSize} onXpDropsFontSizeChange={onXpDropsFontSizeChange} />
    );
    const { container, rerender } = render(panel(XP_DROP_DEFAULTS.fontSize));
    fireEvent.click(screen.getByRole('button', { name: 'XP Drops' }));
    const row = container.querySelector<HTMLElement>(`[data-search-id="${pluginSearchId('xpDrops', 'Font Size')}"]`);
    const input = row?.querySelector<HTMLInputElement>('input[type="number"]');
    if (!row || !input) throw new Error('XP Drops font size row not found');
    expect(row.textContent).toContain('Font Size:');
    expect(input).toHaveValue(16);
    expect(row.classList.contains('setting-row--modified')).toBe(false);

    for (const value of ['7', '73', '', '24']) fireEvent.change(input, { target: { value } });
    expect(onXpDropsFontSizeChange.mock.calls).toEqual([[24]]);

    rerender(panel(24));
    expect(row.classList.contains('setting-row--modified')).toBe(true);
    const reset = row.querySelector<HTMLButtonElement>('.setting-row__reset');
    if (!reset) throw new Error('Reset button not found');
    fireEvent.click(reset);
    expect(onXpDropsFontSizeChange).toHaveBeenLastCalledWith(16);
  });
});

describe('PluginsPanel Tick Counter offset', () => {
  const offsetInputs = (row: HTMLElement) =>
    row.querySelectorAll<HTMLInputElement>('.tick-offset-fields input[type="number"]');

  it('reports each axis separately', () => {
    const onTickCounterOffsetChange = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        showTickCounterOverhead={true}
        onTickCounterOffsetChange={onTickCounterOffsetChange}
      />,
    );
    const inputs = offsetInputs(expandTickCounter(container));

    fireEvent.change(inputs[0], { target: { value: '12' } });
    fireEvent.change(inputs[1], { target: { value: '-30' } });

    expect(onTickCounterOffsetChange).toHaveBeenNthCalledWith(1, 'x', 12);
    expect(onTickCounterOffsetChange).toHaveBeenNthCalledWith(2, 'y', -30);
  });

  it.each([
    ['', 'a partial entry'],
    ['abc', 'a non-number'],
  ])('rejects %s (%s) rather than committing NaN', (value) => {
    const onTickCounterOffsetChange = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        showTickCounterOverhead={true}
        onTickCounterOffsetChange={onTickCounterOffsetChange}
      />,
    );

    fireEvent.change(offsetInputs(expandTickCounter(container))[0], { target: { value } });

    expect(onTickCounterOffsetChange).not.toHaveBeenCalled();
  });

  it('rejects a value past the offset limit', () => {
    const onTickCounterOffsetChange = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        showTickCounterOverhead={true}
        onTickCounterOffsetChange={onTickCounterOffsetChange}
      />,
    );

    fireEvent.change(offsetInputs(expandTickCounter(container))[0], { target: { value: '5000' } });

    expect(onTickCounterOffsetChange).not.toHaveBeenCalled();
  });

  // Both controls only move the OVERHEAD counter, so neither can do anything
  // while it is switched off.
  it('grays out the offset and the prayer-icon placement when the counter is not shown above the head', () => {
    const { container } = render(<PluginsPanel {...baseProps} showTickCounterOverhead={false} />);
    const row = expandTickCounter(container);

    for (const input of offsetInputs(row)) {
      expect(input.disabled).toBe(true);
    }
    expect(row.querySelector('.tick-offset-fields')?.classList.contains('is-disabled')).toBe(true);
    expect(checkboxByLabel(row, 'Show Above Prayer Icon').disabled).toBe(true);
  });

  it('enables both once the counter is shown above the head', () => {
    const { container } = render(<PluginsPanel {...baseProps} showTickCounterOverhead={true} />);
    const row = expandTickCounter(container);

    for (const input of offsetInputs(row)) {
      expect(input.disabled).toBe(false);
    }
    expect(row.querySelector('.tick-offset-fields')?.classList.contains('is-disabled')).toBe(false);
    expect(checkboxByLabel(row, 'Show Above Prayer Icon').disabled).toBe(false);
  });
});

describe('PluginsPanel groups', () => {
  it('shows the enabled ToB Mistake Tracker only at Verzik', () => {
    const onToggle = vi.fn();
    const view = render(<PluginsPanel {...baseProps} encounterKind="verzik" onTobMistakesToggle={onToggle} />);
    expect(outline(view.container).slice(0, 3)).toEqual(['# Verzik Vitur', 'ToB Mistake Tracker', '# General']);
    const toggle = getByLabel('[role="switch"]', 'ToB Mistake Tracker');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledOnce();
    view.rerender(<PluginsPanel {...baseProps} encounterKind="lobby" />);
    expect(queryByLabel('[role="switch"]', 'ToB Mistake Tracker')).toBeNull();
  });

  it('shows the enabled Annoyance Mute only at Xarpus', () => {
    const onToggle = vi.fn();
    const view = render(<PluginsPanel {...baseProps} encounterKind="xarpus" onAnnoyanceMuteToggle={onToggle} />);
    expect(outline(view.container).slice(0, 3)).toEqual(['# Xarpus', 'Annoyance Mute', '# General']);
    const toggle = getByLabel('[role="switch"]', 'Annoyance Mute');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledOnce();
    view.rerender(<PluginsPanel {...baseProps} encounterKind="verzik" />);
    expect(queryByLabel('[role="switch"]', 'Annoyance Mute')).toBeNull();
  });

  const setTimer = { enabled: false, onToggle: noop };

  it('leads the Inferno with its plugins under its name, each saying where it acts, then the general list', () => {
    const { container } = render(<PluginsPanel {...baseProps} encounterKind="inferno" setTimer={setTimer} />);
    const items = outline(container);
    expect(items.slice(0, 5)).toEqual([
      '# Inferno',
      'Inferno Additions',
      'TzHaar HP Tracker',
      'Zuk Set Timer',
      '# General',
    ]);
    expect(items.filter((item) => item.startsWith('# '))).toHaveLength(2);
    expect(items).not.toContain('Colosseum Additions');
    expect(items.at(-1)).toBe('Debug Overlays');

    // The scope line describes the row; the button's name stays the plugin's alone.
    const described = (name: string) => within(container).getByRole('button', { name });
    expect(described('Inferno Additions')).toHaveAccessibleDescription('Inferno');
    expect(described('TzHaar HP Tracker')).toHaveAccessibleDescription('Inferno, Colosseum');
    expect(described('Zuk Set Timer')).toHaveAccessibleDescription('Inferno, Zuk wave');
    expect(Array.from(container.querySelectorAll('.plugin-scope'), (el) => el.textContent)).toEqual([
      'Inferno',
      'Inferno, Colosseum',
      'Inferno, Zuk wave',
    ]);
    // General plugins carry no scope line.
    expect(within(container).getByRole('button', { name: 'Anti Drag' })).not.toHaveAttribute('aria-describedby');
  });

  it('shows the Colosseum, under its name, only the plugins that act there', () => {
    const { container } = render(<PluginsPanel {...baseProps} encounterKind="sol_heredit" setTimer={setTimer} />);
    const items = outline(container);
    expect(items.slice(0, 4)).toEqual(['# Colosseum', 'Colosseum Additions', 'TzHaar HP Tracker', '# General']);
    expect(Array.from(container.querySelectorAll('.plugin-scope'), (el) => el.textContent)).toEqual([
      'Colosseum',
      'Inferno, Colosseum',
    ]);
    expect(items).not.toContain('Inferno Additions');
    expect(items).not.toContain('Zuk Set Timer');
  });

  it.each([
    'lobby',
    'yama_p3',
    'yama_p3_bloodied',
    null,
  ])('lists no encounter plugins and no group headings in %s', (encounterKind) => {
    const { container } = render(<PluginsPanel {...baseProps} encounterKind={encounterKind} setTimer={setTimer} />);
    const items = outline(container);
    expect(items[0]).toBe('Animation Smoothing');
    expect(items.some((item) => item.startsWith('# '))).toBe(false);
    for (const name of [
      'Colosseum Additions',
      'Inferno Additions',
      'Leviathan Additions',
      'TzHaar HP Tracker',
      'Zuk Set Timer',
      'Vardorvis Additions',
    ]) {
      expect(items).not.toContain(name);
    }
  });

  it('keeps a hidden plugin out of reach of search, which says where it is instead', () => {
    const { rerender } = render(<PluginsPanel {...baseProps} />);
    expect(getRevealAvailability(pluginSearchId('tzhaarHpTracker')).ok).toBe(false);
    expect(getRevealAvailability(pluginSearchId('colosseumAdditions', 'Mark pillar tiles')).ok).toBe(false);
    expect(settingsEntryById(pluginSearchId('tzhaarHpTracker'))?.whenUnavailable?.reason).toBe(
      'Available in the Inferno and the Colosseum.',
    );
    expect(settingsEntryById(pluginSearchId('infernoAdditions', 'Hide pillars'))?.whenUnavailable?.reason).toBe(
      'Available in the Inferno.',
    );
    expect(settingsEntryById(pluginSearchId('colosseumAdditions'))?.whenUnavailable?.reason).toBe(
      'Available in the Colosseum.',
    );

    rerender(<PluginsPanel {...baseProps} encounterKind="sol_heredit" />);
    expect(getRevealAvailability(pluginSearchId('tzhaarHpTracker'))).toEqual({ ok: true });
    expect(getRevealAvailability(pluginSearchId('colosseumAdditions', 'Mark pillar tiles'))).toEqual({ ok: true });
    // The other arena's plugin stays out of reach.
    expect(getRevealAvailability(pluginSearchId('infernoAdditions', 'Mark pillar tiles')).ok).toBe(false);
  });
});

describe('PluginsPanel Zuk Set Timer', () => {
  afterEach(() => {
    deleteSetting('osrs-unified-keybinds');
  });

  it('omits the encounter-only row when no Zuk Set Timer context is provided', () => {
    const view = render(<PluginsPanel {...baseProps} />);
    expect(view.queryByRole('button', { name: 'Zuk Set Timer' })).toBeNull();
    expect(view.queryByRole('switch', { name: 'Zuk Set Timer' })).toBeNull();
  });

  it('keeps shortcuts editable while the timer is off and reports conflicts', () => {
    const onToggle = vi.fn();
    const view = render(
      <PluginsPanel {...baseProps} encounterKind="inferno" setTimer={{ enabled: false, onToggle }} />,
    );
    fireEvent.click(view.getByRole('button', { name: 'Zuk Set Timer' }));
    const field = getByLabel('button', 'Rebind Zuk Set Timer: Advance timer');
    expect(field).toBeEnabled();

    fireEvent.click(field);
    fireEvent.keyDown(getByLabel('button', 'Record shortcut'), { key: 'F5' });

    expect(loadUnifiedKeybindStore().plugins.zukSetTimerAdvance).toBe('F5');
    expect(loadUnifiedKeybindStore().gamePanel.prayer).toBe('');
    expect(view.getByRole('status')).toHaveTextContent(/Panel.*Prayer/);
    expect(onToggle).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('switch', { name: 'Zuk Set Timer' }));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('keeps replay controls readable but prevents changing the timer or its bindings', () => {
    const onToggle = vi.fn();
    const view = render(
      <PluginsPanel {...baseProps} encounterKind="inferno" replaying setTimer={{ enabled: true, onToggle }} />,
    );
    fireEvent.click(view.getByRole('button', { name: 'Zuk Set Timer' }));
    expect(view.getByRole('switch', { name: 'Zuk Set Timer' })).toBeDisabled();
    expect(getByLabel('button', 'Rebind Zuk Set Timer: Advance timer')).toBeDisabled();
    expect(view.getByText('Exit replay to edit bindings.')).toBeVisible();
    expect(isCapturingKeybind()).toBe(false);
  });

  it('releases capture and preserves bindings when leaving the encounter hides the row', () => {
    const view = render(
      <PluginsPanel {...baseProps} encounterKind="inferno" setTimer={{ enabled: true, onToggle: vi.fn() }} />,
    );
    fireEvent.click(view.getByRole('button', { name: 'Zuk Set Timer' }));
    fireEvent.click(getByLabel('button', 'Rebind Zuk Set Timer: Advance timer'));
    expect(isCapturingKeybind()).toBe(true);

    view.rerender(<PluginsPanel {...baseProps} />);

    expect(view.queryByRole('button', { name: 'Zuk Set Timer' })).toBeNull();
    expect(isCapturingKeybind()).toBe(false);
    expect(loadUnifiedKeybindStore().plugins.zukSetTimerAdvance).toBe('Z');
  });
});

describe('PluginsPanel restart count shortcuts', () => {
  it.each([
    'Visual Ticks',
    'Tick Counter',
  ])('shows the %s shortcut but does not record one during a replay, outside Inferno too', (plugin) => {
    const { container } = render(<PluginsPanel {...baseProps} replaying />);
    const row = within(expandPluginRow(container, plugin));
    const field = row.getByRole('button', { name: 'Rebind Tick plugins: Restart count' });
    expect(field).toBeDisabled();
    expect(row.getByText('Exit replay to edit bindings.')).toBeVisible();
    fireEvent.click(field);
    expect(isCapturingKeybind()).toBe(false);
  });
});

describe('PluginsPanel and Infobox appearance', () => {
  it('has no Infobox appearance row: the editor is in Settings', () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const names = Array.from(container.querySelectorAll('.plugin-name'), (name) => name.textContent);
    expect(names).not.toContain('Infobox appearance');
    expect(names.at(-1)).toBe('Debug Overlays');
  });

  it('links from the Tick Counter, the plugin that shows an infobox, to the editor in Settings', () => {
    const listener = vi.fn();
    window.addEventListener('settings:reveal', listener);
    try {
      const { container } = render(
        <>
          <PluginsPanel {...baseProps} />
          <SettingsDestination id="settings.interface.infobox-appearance" />
        </>,
      );
      const row = expandPluginRow(container, 'Tick Counter');
      fireEvent.click(getByLabel('button', 'Infobox position and appearance', row));
      expect(listener.mock.calls[0]?.[0].detail).toEqual({
        id: 'settings.interface.infobox-appearance',
        surface: 'settings',
      });
    } finally {
      window.removeEventListener('settings:reveal', listener);
    }
  });
});

describe('PluginsPanel header and pinned rows', () => {
  it('names a plugin row remove icon without a native title', async () => {
    const { container } = render(
      <PluginsPanel {...baseProps} tileMarkers={[{ x: 10, y: 20, color: '#ffffff', opacity: 1 }]} />,
    );
    fireEvent.click(within(container).getByRole('button', { name: 'Tile Markers' }));
    const button = getByLabel('button', 'Remove marker');
    expect(button).toHaveAttribute('title', '');
    fireEvent.pointerEnter(button, { pointerType: 'mouse' });
    expect(await waitFor(() => screen.getByRole('tooltip'))).toHaveTextContent('Remove marker');
  });

  it('puts the search behind a magnifier in the header, beside close', async () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    const actions = Array.from(container.querySelectorAll('.panel-header-icons > :is(a, button)'), (el) =>
      el.getAttribute('aria-label'),
    );
    expect(actions).toEqual(['Search settings and plugins', 'Close plugins']);
    // Close stands apart past a rule, and an X needs no hover hint.
    expect(container.querySelector('.panel-header-divider + .panel-close-button')).not.toBeNull();
    // Hovered first and never left: by the time Search's hint shows, a close hint would have too.
    fireEvent.pointerEnter(getByLabel('button', 'Close plugins', container), { pointerType: 'mouse' });
    fireEvent.pointerEnter(getByLabel('button', 'Search settings and plugins', container), {
      pointerType: 'mouse',
    });
    await screen.findByRole('tooltip');
    expect(screen.getAllByRole('tooltip').map((card) => card.textContent)).toEqual(['Search']);
    expect(within(container).queryByRole('textbox')).toBeNull();
    fireEvent.click(getByLabel('button', 'Search settings and plugins', container));
    expect(within(container).getByRole('textbox', { name: 'Search settings and plugins' })).toBeDefined();
  });

  it("pins an open row's header, with its switch, above the options scrolling under it", () => {
    const css = readFileSync(join(__dirname, '../PluginsPanel.css'), 'utf8');
    const rule = css.match(/\.plugin-row\[data-expanded="true"\] > \.plugin-header \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/position:\s*sticky/);
    // Opaque: a stuck header is a layer of its own, and a translucent one loses LCD text.
    expect(rule).toMatch(/background:\s*color-mix\(in srgb, rgb\(10 8 5\) 50%, var\(--color-bg-solid\)\)/);

    const { container } = render(<PluginsPanel {...baseProps} stretchedModePluginEnabled={false} />);
    const row = expandStretchedMode(container);
    const header = row.querySelector(':scope > .plugin-header');
    expect(header?.querySelector('[role="switch"]')).not.toBeNull();
  });
});

describe('PluginsPanel reveal anchors', () => {
  it('says an encounter without presets has none to reveal, while the rows stay collapsed', () => {
    const tilePresets = pluginSearchId('tileMarkers', 'Presets');
    const linePresets = pluginSearchId('lineMarkers', 'Presets');
    const view = render(<PluginsPanel {...baseProps} />);
    expect(getRevealAvailability(tilePresets).ok).toBe(false);
    expect(getRevealAvailability(linePresets).ok).toBe(false);
    // The rest of a collapsed row stays reachable: it mounts its options when it opens.
    expect(getRevealAvailability(pluginSearchId('tileMarkers', 'Show Labels'))).toEqual({ ok: true });

    const preset = { id: 'p', name: 'Preset', description: '', encounterKind: 'yama_p3' };
    view.rerender(
      <PluginsPanel
        {...baseProps}
        availablePresets={[{ ...preset, markers: [] }]}
        availableLinePresets={[{ ...preset, lines: [] }]}
      />,
    );
    expect(getRevealAvailability(tilePresets)).toEqual({ ok: true });
    expect(getRevealAvailability(linePresets)).toEqual({ ok: true });
  });

  it('anchors every row under its own plugins.<key> id', () => {
    const { container } = render(
      <PluginsPanel {...baseProps} encounterKind="inferno" setTimer={{ enabled: false, onToggle: noop }} />,
    );
    const ids = Array.from(container.querySelectorAll<HTMLElement>('.plugin-row'), (row) => row.dataset.searchId);
    expect(ids.every((id) => id?.startsWith('plugins.'))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('plugins.setTimer');
    expect(ids).not.toContain('plugins.infobox-appearance');
  });

  it('opens the row holding a revealed option and marks the option', async () => {
    const { container } = render(<PluginsPanel {...baseProps} />);
    act(() => revealSetting(pluginSearchId('tickCounter', 'Show Infobox')));

    const row = container.querySelector<HTMLElement>('[data-search-id="plugins.tickCounter"]');
    expect(row?.dataset.expanded).toBe('true');
    const target = container.querySelector<HTMLElement>('[data-search-id="plugins.tickCounter.show-infobox"]');
    await waitFor(() => expect(target?.dataset.revealHighlight).toBe('on'));
  });

  it('lands a reveal inside an off plugin without turning it on, its switch and note in view', () => {
    const onStretchedModePluginToggle = vi.fn();
    const { container } = render(
      <PluginsPanel
        {...baseProps}
        stretchedModePluginEnabled={false}
        onStretchedModePluginToggle={onStretchedModePluginToggle}
      />,
    );
    act(() => revealSetting(pluginSearchId('stretchedMode', 'UI scale')));
    const row = container.querySelector<HTMLElement>('[data-search-id="plugins.stretchedMode"]');
    expect(row?.dataset.expanded).toBe('true');
    expect(row?.querySelector('.plugin-off-note')).not.toBeNull();
    expect(row?.querySelector('.plugin-header [role="switch"]')).toHaveAttribute('aria-checked', 'false');
    expect(onStretchedModePluginToggle).not.toHaveBeenCalled();
  });

  it('ignores reveals meant for the Settings drawer', () => {
    const { container } = render(
      <>
        <PluginsPanel {...baseProps} />
        <SettingsDestination id="settings.interface.layout" />
      </>,
    );
    act(() => {
      expect(revealSetting('settings.interface.layout')).toEqual({ ok: true });
    });
    expect(container.querySelector('.plugin-row[data-expanded="true"]')).toBeNull();
  });
});

describe('PluginsPanel settings-search anchors', () => {
  /** Every anchor the panel renders across the layouts and encounters that change what it shows. */
  function renderedAnchors(): Set<string> {
    const anchors = new Set<string>();
    const setTimer = { enabled: true, onToggle: noop };
    const preset = { id: 'p', name: 'Preset', description: '', encounterKind: 'yama_p3' };
    // The encounter plugins (the Inferno's, then Colosseum Additions), Zuk's timer, an encounter's
    // presets, and the outline color are shown only some of the time;
    // the UI scale shows in the resizable layouts and the Fixed layout scale in Fixed.
    const shown: Partial<typeof baseProps>[] = [
      {
        encounterKind: 'inferno',
        setTimer,
        availablePresets: [{ ...preset, markers: [] }],
        availableLinePresets: [{ ...preset, lines: [] }],
      },
      { encounterKind: 'sol_heredit', fixedLayout: true },
      ...['leviathan', 'vardorvis', 'whisperer', 'sotetseg', 'verzik', 'xarpus'].map((encounterKind) => ({
        encounterKind,
      })),
    ];
    const { container, rerender } = render(<PluginsPanel {...baseProps} />);
    for (const props of shown) {
      rerender(<PluginsPanel {...baseProps} {...props} />);
      // Open every row, so the options inside are rendered.
      expandRows(container.querySelectorAll<HTMLElement>('.plugin-row'));
      for (const el of container.querySelectorAll<HTMLElement>('[data-search-id]')) {
        if (el.dataset.searchId) anchors.add(el.dataset.searchId);
      }
    }
    return anchors;
  }

  it('has an anchor for every Plugins entry in the search index, and indexes every other it renders, except the ones search leaves out on purpose', () => {
    const anchors = renderedAnchors();
    const missing = SETTINGS_SEARCH_ENTRIES.filter((entry) => entry.panel === 'plugins' && !anchors.has(entry.id));
    expect(
      missing.map((entry) => entry.id),
      'indexed, with no anchor',
    ).toEqual([]);

    const indexed = new Set(SETTINGS_SEARCH_ENTRIES.map((entry) => entry.id));
    const unindexed = [...anchors].filter((id) => !indexed.has(id)).sort();
    expect(unindexed, 'rendered, not indexed').toEqual(
      [
        // Development tooling (entries.ts leaves Debug Overlays out).
        ...[
          '',
          'Camera Debug',
          'Coordinate Overlay',
          'Hide HW Accel Warning',
          'Input Display',
          'NPC Attack Timer Metronome',
          'NPC Clickbox',
          'Sound Debug',
          'Tick Timing',
        ].map((label) => (label ? pluginSearchId('debugOverlays', label) : pluginSearchId('debugOverlays'))),
        // Bare labels that mislead out of their row; their words are keywords on the row instead.
        pluginSearchId('camera', 'Speed'),
        pluginSearchId('xpDrops', 'Speed'),
        pluginSearchId('compactOrbs', 'Layout'),
        ...['attackTimerMetronome', 'tickCounter'].flatMap((key) =>
          ['Show Above Prayer Icon', 'Offset', 'Font Size'].map((label) => pluginSearchId(key, label)),
        ),
        // The row itself is the editor.
        pluginSearchId('customMenuSwaps', 'Rules'),
      ].sort(),
    );
  });
});

/**
 * Unit coverage for the tutorial:plugin-settings reducer that drives the
 * Plugins tour's auto-expand. The DOM event wiring in PluginsPanel is a thin
 * addEventListener → setExpandedPlugins shim (browser-verified); this locks the
 * state transformation it delegates to.
 */
describe('applyPluginSettingsEvent', () => {
  it('expands the named row (sets true)', () => {
    expect(applyPluginSettingsEvent({}, { pluginKey: 'camera', expanded: true })).toEqual({ camera: true });
  });

  it('collapses the named row (sets false)', () => {
    expect(applyPluginSettingsEvent({ camera: true }, { pluginKey: 'camera', expanded: false })).toEqual({
      camera: false,
    });
  });

  it('defaults a missing `expanded` to false (collapse)', () => {
    expect(applyPluginSettingsEvent({ camera: true }, { pluginKey: 'camera' })).toEqual({ camera: false });
  });

  it('leaves sibling rows untouched', () => {
    expect(
      applyPluginSettingsEvent({ camera: true, tileMarkers: true }, { pluginKey: 'camera', expanded: false }),
    ).toEqual({ camera: false, tileMarkers: true });
  });

  it('returns the same reference when the row is already in the requested state (no re-render)', () => {
    const prev = { camera: true };
    expect(applyPluginSettingsEvent(prev, { pluginKey: 'camera', expanded: true })).toBe(prev);
  });

  it('ignores events with no pluginKey', () => {
    const prev = { camera: true };
    expect(applyPluginSettingsEvent(prev, { expanded: true })).toBe(prev);
    expect(applyPluginSettingsEvent(prev, {})).toBe(prev);
    expect(applyPluginSettingsEvent(prev, null)).toBe(prev);
    expect(applyPluginSettingsEvent(prev, undefined)).toBe(prev);
  });
});
