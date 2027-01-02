/**
 * What each plugin does, in one short sentence, keyed by the row's `pluginKey`. The one text for a
 * plugin: its row in the Plugins panel shows it when the row is opened, and settings search shows
 * it under the plugin's result and matches on its words (`settingsSearch/entries.ts`).
 *
 * The rule, held by `src/components/__tests__/pluginDescriptions.test.ts`: every row in the panel
 * has one; one sentence of at most {@link PLUGIN_DESCRIPTION_MAX_WORDS} words (aim for about ten)
 * that says what the plugin does in the player's words. No list of its options, no instructions
 * that belong to an option, no notes about layouts. American English, the game's own names as the
 * game spells them, RuneLite named only where that is the clearest description, and no character
 * the pixel fonts lack (a straight apostrophe, never a curly one).
 *
 * Every line must be true of the plugin's code. A plugin's options say the rest themselves.
 */
export const PLUGIN_DESCRIPTION_MAX_WORDS = 15;

export const PLUGIN_DESCRIPTIONS = {
  // The loaded encounter's plugins (data/encounterPlugins.ts).
  annoyanceMute: "Mutes Xarpus' wing flaps and hit sound, so his spit is easier to hear.",
  colosseumAdditions: "Marks the tiles under the Colosseum's pillars, and can hide them.",
  infernoAdditions: "Marks the tiles under the Inferno's pillars, and can hide them.",
  leviathanAdditions: "Outlines the Leviathan's tornado and the area around its abyssal pathfinder.",
  sotetsegAdditions: "Restyles Sotetseg's projectiles, and hides walls and effects that block your view.",
  tobMistakes: 'Shows overhead messages for Theatre of Blood mistakes like bounces, webs and tornado hits.',
  tzhaarHpTracker: "Writes each monster's hitpoints over it and marks it alive or dead.",
  setTimer: "Times Zuk's sets by hand.",
  vardorvisAdditions: "Hides Vardorvis' pillars and floor clutter, and restyles his head's projectiles.",
  whispererAdditions: "Shows the hitpoints of the Whisperer's pillars, and restyles her shots.",
  // The general list, in panel order.
  animationSmoothing: 'Smooths the animations of players, NPCs and objects.',
  antiDrag: 'Keeps clicks on items, prayers and spells from becoming drags.',
  arceuusTimers: 'Shows infobox timers for Death Charge, thralls and Mark of Darkness.',
  attackTimerMetronome: 'Counts down the ticks to your next attack.',
  bossHealthBar: "Shows the boss's health in an OSRS-style bar.",
  camera: "Changes the camera's zoom and pitch limits, its speed and its controls.",
  compactOrbs: 'Hides the minimap and packs the four orbs into one block.',
  customMenuSwaps: 'Changes which option a left click takes, by rules you write.',
  dpsOverlay: 'Shows the expected DPS of your attack on your target.',
  entityHider: 'Stops drawing the NPCs, projectiles and other things you choose.',
  groundObjectHider: 'Stops drawing the floor decorations you choose, or all of them.',
  instantInventory: 'Shows inventory and equipment changes at once.',
  inventoryTags: 'Outlines the items you tag in a color.',
  lineMarkers: 'Marks lines along tile edges.',
  lowDetail: 'Hides floor decorations and simplifies textures.',
  menuEntrySwapper: 'Changes which option a click takes, picked from its own menu.',
  npcHighlights: 'Highlights the NPCs you choose, and their true tiles.',
  prayer: 'Sweeps a line across the prayer orb each tick, for flicking.',
  prayerFlickHelper: 'Shows where in each tick your prayer presses landed.',
  statusBars: 'Hitpoints and prayer bars on either side of the inventory.',
  stretchedMode: 'Sets how large the interface is drawn.',
  tickAudioMetronome: 'Plays a soft tick-tock on every game tick.',
  tickCounter: 'Counts game ticks in a repeating cycle.',
  tileGrid: 'Draws the tile grid on the ground.',
  tileIndicators: 'Highlights your true tile and destination tile.',
  tileMarkers: "Marks and labels tiles, like RuneLite's Ground Markers.",
  visualTicks: 'Lights up one shape per game tick in a repeating cycle.',
  xpDrops: 'Shows XP drops as you fight.',
  // Development builds only.
  debugOverlays: 'Overlays for developing the simulator.',
} as const satisfies Record<string, string>;

/** A row of the Plugins panel: a key with a description. */
export type PluginKey = keyof typeof PLUGIN_DESCRIPTIONS;
