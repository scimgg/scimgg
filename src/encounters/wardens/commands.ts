import type { WardensStart } from './controls';

/**
 * A practice restart at a start other than the saved one, answered by
 * `WardensEncounter.planPracticeRestart` with a fresh run and a fresh loadout rather than run in-fight.
 */
export type WardensEncounterCommand = {
  readonly encounter: 'wardens';
  readonly type: 'restart-at';
  readonly start: WardensStart;
};
