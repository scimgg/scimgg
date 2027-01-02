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

const DT2_BOSS_UTILITIES: PluginHubSource = {
  name: 'DT2 Boss Utilities',
  author: 'DominickCobb and zom',
  // It predates the name.
  slug: 'dt2-mistake-tracker',
};

/**
 * The Plugin Hub plugins ours are based on or match, credited and linked under the row's description
 * so players know the real one exists. Only the Hub's: plugins modeled on ones built into RuneLite
 * (Tile Markers, Camera, Status Bars) have no Hub page, so they have no entry.
 * Tile Grid and Zuk Set Timer are left out on purpose.
 */
export const PLUGIN_HUB_SOURCES: { readonly [K in PluginKey]?: readonly PluginHubSource[] } = {
  annoyanceMute: [{ name: 'Annoyance Mute', author: 'Brooklyn', slug: 'annoyance-mute' }],
  colosseumAdditions: [TZHAAR_COLO_ADDITIONS],
  infernoAdditions: [TZHAAR_COLO_ADDITIONS],
  sotetsegAdditions: [
    { name: 'ToB QoL', author: 'Damen', slug: 'tobqol' },
    { name: 'Boss Wall Remover', author: 'Need Femboy', slug: 'sote-wall-remover' },
  ],
  tobMistakes: [{ name: 'Tob Mistake Tracker', author: 'Questing Pet', slug: 'tob-mistake-tracker' }],
  tzhaarHpTracker: [{ name: 'Tzhaar/Colo Hp Tracker', author: 'Buchus, Supalosa and Bop', slug: 'tzhaar-hp-tracker' }],
  vardorvisAdditions: [
    DT2_BOSS_UTILITIES,
    { name: 'Vardorvis Projectiles', author: 'InfernoStats', slug: 'vardorvis-projectiles' },
  ],
  whispererAdditions: [DT2_BOSS_UTILITIES],
  arceuusTimers: [{ name: 'Arceuus Timers', author: 'Mantic', slug: 'arceuus-timers' }],
  attackTimerMetronome: [{ name: 'AttackTimer', author: 'ngraves95 and Lexer747', slug: 'attacktimer' }],
  compactOrbs: [{ name: 'Compact Orbs', author: 'cue', slug: 'compact-orbs' }],
  customMenuSwaps: [{ name: 'Custom Menu Swaps', author: 'geheur', slug: 'hotkeyable-menu-swaps' }],
  groundObjectHider: [{ name: 'Ground Object Hider', author: 'Leo288, De0 and umer-rs', slug: 'object-hider' }],
  instantInventory: [{ name: 'Instant Inventory', author: 'Elg', slug: 'instant-inventory' }],
  lineMarkers: [{ name: 'Line Markers', author: 'Skretzo', slug: 'line-markers' }],
  tickCounter: [{ name: 'Visual Metronome', author: 'Vincent0955', slug: 'visual-metronome' }],
  visualTicks: [{ name: 'Visual Ticks', author: 'Nerdpuff', slug: 'visual-ticks' }],
  xpDrops: [{ name: 'Customizable XP drops', author: 'L2-', slug: 'customizable-xp-drops' }],
};

export function pluginHubUrl(slug: string): string {
  return `https://runelite.net/plugin-hub/show/${slug}`;
}
