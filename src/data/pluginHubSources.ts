import type { PluginKey } from './pluginDescriptions';

/** A plugin on RuneLite's Plugin Hub, under the name and author its Hub page shows. */
interface PluginHubSource {
  readonly name: string;
  readonly author: string;
  /** The last part of its page's address: its file name in the runelite/plugin-hub repository's `plugins/`. */
  readonly slug: string;
}

const TZHAAR_COLO_ADDITIONS: PluginHubSource = {
  name: 'Tzhaar/Colo Additions',
  author: 'bop',
  slug: 'inf-colo-additions',
};

/**
 * The Plugin Hub plugins ours are based on or match, credited and linked under the row's description
 * so players know the real one exists. Only the Hub's: plugins modeled on ones built into RuneLite
 * (Tile Markers, Camera, Status Bars) have no Hub page, so they have no entry.
 */
export const PLUGIN_HUB_SOURCES: { readonly [K in PluginKey]?: readonly PluginHubSource[] } = {
  colosseumAdditions: [TZHAAR_COLO_ADDITIONS],
  infernoAdditions: [TZHAAR_COLO_ADDITIONS],
  tobMistakes: [{ name: 'Tob Mistake Tracker', author: 'Questing Pet', slug: 'tob-mistake-tracker' }],
  tzhaarHpTracker: [{ name: 'Tzhaar/Colo Hp Tracker', author: 'Buchus, Supalosa and Bop', slug: 'tzhaar-hp-tracker' }],
  setTimer: [{ name: 'Set Timer', author: 'InfernoStats', slug: 'set-timer' }],
  vardorvisAdditions: [
    // The slug predates its name.
    { name: 'DT2 Boss Utilities', author: 'DominickCobb and zom', slug: 'dt2-mistake-tracker' },
    { name: 'Vardorvis Projectiles', author: 'InfernoStats', slug: 'vardorvis-projectiles' },
  ],
  attackTimerMetronome: [{ name: 'AttackTimer', author: 'ngraves95 and Lexer747', slug: 'attacktimer' }],
  compactOrbs: [{ name: 'Compact Orbs', author: 'cue', slug: 'compact-orbs' }],
  customMenuSwaps: [{ name: 'Custom Menu Swaps', author: 'geheur', slug: 'hotkeyable-menu-swaps' }],
  instantInventory: [{ name: 'Instant Inventory', author: 'Elg', slug: 'instant-inventory' }],
  lineMarkers: [{ name: 'Line Markers', author: 'Skretzo', slug: 'line-markers' }],
  tickCounter: [{ name: 'Visual Metronome', author: 'Vincent0955', slug: 'visual-metronome' }],
  tileGrid: [{ name: 'Grid', author: 'Notloc', slug: 'tile-grid' }],
  visualTicks: [{ name: 'Visual Ticks', author: 'Nerdpuff', slug: 'visual-ticks' }],
  xpDrops: [{ name: 'Customizable XP drops', author: 'L2-', slug: 'customizable-xp-drops' }],
};

export function pluginHubUrl(slug: string): string {
  return `https://runelite.net/plugin-hub/show/${slug}`;
}
