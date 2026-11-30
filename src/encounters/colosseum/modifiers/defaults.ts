import type { EncounterModifierSelection } from '../../../core/encounters/encounterFactory';

/** A Fortis Colosseum run's configured modifier set: tier per modifier id, an absent id off. */
export type ColosseumModifierSelection = EncounterModifierSelection;

/**
 * The modifier set a run starting on `startWave` (1-12) suggests before the player edits it:
 * Blasphemy at the tier a run would usually hold by then. Wave 1 starts with none, wave 2 with
 * Blasphemy I, waves 3-5 with II and waves 6-12 with III; wave 12's III is the direct Sol default.
 * Suggestion policy only (the user's choice), not a recovered game rule. A run built on it resolves
 * it again from its start wave at every opening; a set the player saved is played as given, except
 * that a wave-1 start owns none (`colosseumStartOwnsConfiguredSet`).
 */
export function colosseumDefaultModifiers(startWave: number): ColosseumModifierSelection {
  if (!Number.isInteger(startWave) || startWave < 1 || startWave > 12) {
    throw new RangeError(`Fortis Colosseum start waves are 1-12, not ${startWave}`);
  }
  if (startWave === 1) return {};
  if (startWave === 2) return { blasphemy: 1 };
  if (startWave <= 5) return { blasphemy: 2 };
  return { blasphemy: 3 };
}

/**
 * Whether a run started on `startWave` owns its configured set. A wave-1 start does not: as in the
 * game, nothing is owned before wave 1's choice, so it opens on that choice with none whatever the
 * saved set holds. The set is kept for every other start wave (fortis-colosseum-policy.md, Configured set).
 */
export function colosseumStartOwnsConfiguredSet(startWave: number): boolean {
  return startWave !== 1;
}
