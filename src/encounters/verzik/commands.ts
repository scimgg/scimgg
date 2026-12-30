export type VerzikPracticePhase = 'phase-two-combat' | 'reds' | 'phase-three' | 'webs' | 'enrage';

export type VerzikEncounterCommand = {
  readonly encounter: 'verzik';
  readonly type: 'jump-to-phase';
  readonly phase: VerzikPracticePhase;
  /** The Webs jump's opening health, a whole percent of her maximum; absent, `DEFAULT_WEBS_HP_PERCENT`. */
  readonly hpPercent?: number;
};
