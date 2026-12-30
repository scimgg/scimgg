import { baseEncounterKind, isEncounterListed } from '../encounters/catalog';

/**
 * Plugins that act only in certain encounters. The Plugins panel lists them, under the loaded
 * encounter's name, only while one of their encounters is loaded, and elsewhere they are off
 * ({@link encounterPluginOptions}); their settings persist either way.
 * Keyed by the row's `pluginKey`; `label` is the line under the row's name saying where it acts.
 */
export const ENCOUNTER_PLUGINS = {
  // Its sounds are all Xarpus' own (audio/annoyanceMute.ts).
  annoyanceMute: { encounters: ['xarpus'], label: 'Xarpus' },
  // Only the Colosseum's pillar LOCs (types/pillarAdditions.ts).
  colosseumAdditions: { encounters: ['sol_heredit'], label: 'Colosseum' },
  // Only the Inferno's pillar LOCs (types/pillarAdditions.ts).
  infernoAdditions: { encounters: ['inferno'], label: 'Inferno' },
  // Only the Leviathan's tornado and pathfinder (types/leviathanAdditions.ts).
  leviathanAdditions: { encounters: ['leviathan'], label: 'Leviathan' },
  tobMistakes: { encounters: ['verzik'], label: 'Verzik Vitur' },
  // Its NPC list covers the Inferno's waves and Zuk, and the Colosseum's warband (types/tzhaarHpTracker.ts).
  tzhaarHpTracker: { encounters: ['inferno', 'sol_heredit'], label: 'Inferno, Colosseum' },
  // Only Vardorvis' arena LOCs and his head's projectiles (types/vardorvisAdditions.ts).
  vardorvisAdditions: { encounters: ['vardorvis'], label: 'Vardorvis' },
  // Only her volley's projectiles and her Screech's pillars (types/whispererAdditions.ts).
  whispererAdditions: { encounters: ['whisperer'], label: 'Whisperer' },
  // The timer itself runs on wave 69 only (useZukSetTimer).
  setTimer: { encounters: ['inferno'], label: 'Inferno, Zuk wave' },
} as const satisfies Record<string, { readonly encounters: readonly string[]; readonly label: string }>;

export type EncounterPluginKey = keyof typeof ENCOUNTER_PLUGINS;

/**
 * The heading over each encounter's plugins, by base kind: where the plugins act, as players name
 * the place (the Colosseum, not its final boss).
 */
const ENCOUNTER_PLUGIN_SECTION_NAMES: Readonly<Record<string, string>> = {
  inferno: 'Inferno',
  sol_heredit: 'Colosseum',
  leviathan: 'Leviathan',
  // Players name the fight by its boss; his arena has no other name in use.
  vardorvis: 'Vardorvis',
  whisperer: 'Whisperer',
  verzik: 'Verzik Vitur',
  xarpus: 'Xarpus',
};

/** Whether `plugin` applies in the loaded encounter (a variant counts as its base encounter). */
export function isEncounterPluginShown(plugin: EncounterPluginKey, encounterKind: string | null | undefined): boolean {
  if (!encounterKind) return false;
  const encounters: readonly string[] = ENCOUNTER_PLUGINS[plugin].encounters;
  return encounters.includes(baseEncounterKind(encounterKind));
}

/**
 * Whether `key` names an encounter plugin whose encounters are all unlisted (catalog `unlisted`):
 * it can be reached only from inside one of them, so nothing outside should point at it.
 */
export function isUnlistedEncounterPlugin(key: string): boolean {
  if (!Object.hasOwn(ENCOUNTER_PLUGINS, key)) return false;
  return ENCOUNTER_PLUGINS[key as EncounterPluginKey].encounters.every((kind) => !isEncounterListed(kind));
}

/**
 * The options a plugin acts with in the loaded encounter: null (off) while its toggle is off or
 * outside its encounters, so a plugin left on never acts on the lobby's or another fight's NPCs.
 */
export function encounterPluginOptions<T>(
  plugin: EncounterPluginKey,
  encounterKind: string | null | undefined,
  enabled: boolean,
  options: T,
): T | null {
  return enabled && isEncounterPluginShown(plugin, encounterKind) ? options : null;
}

/** The heading for the loaded encounter's plugins, or null when it has none. */
export function encounterPluginSectionName(encounterKind: string | null | undefined): string | null {
  if (!encounterKind) return null;
  return ENCOUNTER_PLUGIN_SECTION_NAMES[baseEncounterKind(encounterKind)] ?? null;
}
