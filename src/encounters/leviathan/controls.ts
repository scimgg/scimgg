import type { EncounterControls, MechanicsToggleInfo } from '../../core/encounters/types';
import { LEVIATHAN_MAX_HP } from '../../npcs/leviathan/leviathan';
import type { MechanicsConfig } from '../../types/simulation';
import type { LeviathanSpecial } from './specials';
import { TORNADO_SPAWN_HP } from './tornado';

export const LEVIATHAN_START_PHASE_KEY = 'leviathanStartPhase';
/** Mechanics key, live during a run: whether there is a tornado. Off, it leaves and none comes. */
export const LEVIATHAN_TORNADO_KEY = 'leviathanTornado';
/** Setup choice: the special every wound starts (`LeviathanSpecialsChoice`). Read as the run opens. */
export const LEVIATHAN_SPECIALS_KEY = 'leviathanSpecials';

// Enrage at 20%: 540 of 2,700 in Awakened mode (Strategies, Awakened mode).
export const ENRAGE_HP = Math.floor(LEVIATHAN_MAX_HP * 0.2);

const START_PHASES = [
  { value: 'opening', label: 'Opening', hp: LEVIATHAN_MAX_HP },
  { value: 'tornado', label: 'Tornado', hp: TORNADO_SPAWN_HP },
  { value: 'enrage', label: 'Enrage', hp: ENRAGE_HP },
];

export function leviathanStartHp(value: unknown): number {
  return START_PHASES.find((phase) => phase.value === value)?.hp ?? LEVIATHAN_MAX_HP;
}

/** The fight's own alternation, or one special for every wound. */
export type LeviathanSpecialsChoice = 'alternate' | LeviathanSpecial;

const SPECIALS_CHOICES: readonly { readonly value: LeviathanSpecialsChoice; readonly label: string }[] = [
  { value: 'alternate', label: 'Alternate' },
  { value: 'lightning', label: 'Lightning' },
  { value: 'smoke', label: 'Smoke' },
];

/** The specials choice in `mechanics`; an absent or unreadable value alternates. */
export function resolveLeviathanSpecials(mechanics: Readonly<Partial<MechanicsConfig>>): LeviathanSpecialsChoice {
  return SPECIALS_CHOICES.find(({ value }) => value === mechanics[LEVIATHAN_SPECIALS_KEY])?.value ?? 'alternate';
}

/** A run keeps the choice it opened with, so one that differs from it waits for the next run. */
const specialsWaitForRestart: MechanicsToggleInfo['appliesLater'] = ({ config, encounterSnapshot: run }) =>
  run?.kind === 'leviathan' && resolveLeviathanSpecials(config) !== (run.state.forcedSpecial ?? 'alternate')
    ? 'On restart'
    : null;

export const LEVIATHAN_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: {
    infiniteHealth: false,
    [LEVIATHAN_START_PHASE_KEY]: 'opening',
    [LEVIATHAN_TORNADO_KEY]: true,
    [LEVIATHAN_SPECIALS_KEY]: 'alternate',
  },
  mechanicsToggles: [
    {
      key: LEVIATHAN_START_PHASE_KEY,
      label: 'Start at',
      setup: true,
      choices: START_PHASES.map(({ value, label }) => ({ value, label })),
      info: 'Choose the phase and Hitpoints for the next attempt.',
      visibleInPractice: () => false,
    },
    { key: LEVIATHAN_TORNADO_KEY, label: 'Tornado', info: 'Turn off to fight below half health without it.' },
    {
      key: LEVIATHAN_SPECIALS_KEY,
      label: 'Specials',
      group: 'aid',
      setup: true,
      choices: SPECIALS_CHOICES,
      info: "Choose the special each hit on its weak spot starts. Alternate is the fight's own order.",
      appliesLater: specialsWaitForRestart,
    },
  ],
  debugActions: [],
  bossHpPresets: START_PHASES.map(({ label, hp }) => ({ label, hp })),
};
