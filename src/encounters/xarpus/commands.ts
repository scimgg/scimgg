export type XarpusPhase = 'base' | 'enrage';

export type XarpusEncounterCommand = {
  readonly encounter: 'xarpus';
  readonly type: 'jump-to-phase';
  readonly phase: XarpusPhase;
};
