import type { PluginKey } from './pluginDescriptions';

/**
 * What a replay does with each plugin. A plugin with no entry fails typecheck, so a new one has to
 * decide.
 *
 * - `snapshot`: its settings are recorded (`ReplayPluginSettings`), and playback draws the recorder's.
 * - `markers`: its markers are recorded (`ReplayOverlays`), and playback draws the recorder's.
 * - `layout`: it moves the recorded frame's chrome, so it travels with the layout
 *   (`ReplayPresentationState`).
 * - `viewer`: input, sound, camera, rendering or the viewer's own HUD. Never recorded; playback uses
 *   the viewer's setting.
 * - `mixed`: part recorded with the layout, the rest the viewer's.
 * - `unavailable`: not recorded, and a recording cannot reproduce it, so playback does not draw it.
 */
export type ReplayPluginPolicy = 'snapshot' | 'markers' | 'layout' | 'viewer' | 'mixed' | 'unavailable';

export const REPLAY_PLUGIN_POLICY = {
  annoyanceMute: 'viewer',
  colosseumAdditions: 'snapshot',
  infernoAdditions: 'snapshot',
  leviathanAdditions: 'snapshot',
  tobMistakes: 'snapshot',
  tzhaarHpTracker: 'snapshot',
  setTimer: 'unavailable',
  vardorvisAdditions: 'snapshot',
  whispererAdditions: 'snapshot',
  animationSmoothing: 'viewer',
  antiDrag: 'viewer',
  attackTimerMetronome: 'snapshot',
  bossHealthBar: 'viewer',
  camera: 'viewer',
  compactOrbs: 'layout',
  customMenuSwaps: 'viewer',
  dpsOverlay: 'viewer',
  entityHider: 'snapshot',
  instantInventory: 'viewer',
  inventoryTags: 'snapshot',
  lineMarkers: 'markers',
  npcHighlights: 'snapshot',
  prayer: 'viewer',
  prayerFlickHelper: 'unavailable',
  statusBars: 'viewer',
  stretchedMode: 'layout',
  tickAudioMetronome: 'viewer',
  tickCounter: 'snapshot',
  tileGrid: 'snapshot',
  tileIndicators: 'snapshot',
  tileMarkers: 'markers',
  visualTicks: 'viewer',
  xpDrops: 'viewer',
  // Coordinates are recorded with the layout (`showCoordinates`); the other debug overlays are not.
  debugOverlays: 'mixed',
} as const satisfies Record<PluginKey, ReplayPluginPolicy>;
