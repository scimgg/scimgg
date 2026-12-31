import type { Tech } from '../model';

/**
 * What a lesson's text says of the tiles on its floor. A line names a tile by the label drawn on it: "the
 * Turn Olm tile", or "the second To door tile" where two have one label.
 */

/** Keys whose strings are not this lesson's text: ids, search words, the pinned fight, and the course's shared menu. */
const NOT_SHOWN = new Set([
  'id',
  'aliases',
  'evidence',
  'baseline',
  'encounter',
  'trainingMenu',
  'buildsOn',
  'practicedIn',
  'input',
  // A tip's checks and prompts are every lesson's with its mechanic, not only this one's.
  'checks',
  'decisions',
]);

/** Every string in `value` a learner could be shown, wherever it is. */
export function shownText(value: unknown, seen = new Set<unknown>()): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null || seen.has(value)) return [];
  seen.add(value);
  return Object.entries(value).flatMap(([key, each]) => (NOT_SHOWN.has(key) ? [] : shownText(each, seen)));
}

/** A label starts with a capital and stops before "tile"; one ending in one of these is a sentence going on. */
const NAMED = /\bthe (?:(?:first|second|third|next|last) )?([A-Z][\w']*(?: [\w']+){0,4}?) tiles?\b/g;
const NOT_LAST_WORD = /(?:^| )(?:a|an|the|this|that|your|his|her|its|their|one|two|each|every|any|next|marked)$/;

/** The labels `text` names tiles by. */
export function tilesNamed(text: string): string[] {
  return [...text.matchAll(NAMED)].map((match) => match[1]).filter((name) => !NOT_LAST_WORD.test(name));
}

/** The lines of `texts` that name a tile by a label `world`'s floor does not show. */
export function unmarkedTiles(world: Pick<Tech, 'placeLabels'>, texts: readonly string[]): string[] {
  const floor = world.placeLabels ?? [];
  return texts.filter((text) => tilesNamed(text).some((name) => !floor.includes(name)));
}
