import type { EncounterControls } from '../../core/encounters/types';
import { WHISPERER_MAX_HP } from '../../npcs/whisperer/whisperer';
import {
  WHISPERER_BIND_KEY,
  WHISPERER_COLUMN_OUTLINES_KEY,
  WHISPERER_TENTACLES_KEY,
  WHISPERER_VOLLEYS_KEY,
} from '../../types/whisperer';
import { WHISPERER_DEBUG_ACTIONS } from './commands';
import { ENRAGE_HP, SPECIAL_HP } from './constants';

export const WHISPERER_START_PHASE_KEY = 'whispererStartPhase';
export const ENRAGE_PHASE = 'enrage';

/** `rotation` picks the one of her two rotations whose next special is the phase's (`SPECIAL_ROTATIONS`). */
const START_PHASES: readonly {
  readonly value: string;
  readonly label: string;
  readonly hp: number;
  readonly rotation?: number;
  /** Opens on the Odd Figure, for the player to disturb; the other phases open as she rises. */
  readonly undisturbed?: true;
}[] = [
  { value: 'opening', label: 'Opening', hp: WHISPERER_MAX_HP, undisturbed: true },
  { value: 'screech', label: 'Screech', hp: SPECIAL_HP[0], rotation: 0 },
  { value: 'souls', label: 'Souls', hp: SPECIAL_HP[1], rotation: 0 },
  { value: 'seeds', label: 'Seeds', hp: SPECIAL_HP[0], rotation: 1 },
  { value: ENRAGE_PHASE, label: 'Enrage', hp: ENRAGE_HP },
];

export function whispererStartPhase(value: unknown) {
  return START_PHASES.find((phase) => phase.value === value) ?? START_PHASES[0];
}

export const WHISPERER_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: {
    infiniteHealth: false,
    [WHISPERER_START_PHASE_KEY]: 'opening',
    [WHISPERER_TENTACLES_KEY]: true,
    [WHISPERER_VOLLEYS_KEY]: true,
    [WHISPERER_BIND_KEY]: true,
    [WHISPERER_COLUMN_OUTLINES_KEY]: true,
  },
  mechanicsToggles: [
    {
      key: WHISPERER_START_PHASE_KEY,
      label: 'Start at',
      setup: true,
      choices: START_PHASES.map(({ value, label }) => ({ value, label })),
      visibleInPractice: () => false,
    },
    {
      key: WHISPERER_TENTACLES_KEY,
      label: 'Tentacles',
      info: 'Turn off to stop new tentacles, including during the enrage. Those already up still lash.',
    },
    {
      key: WHISPERER_VOLLEYS_KEY,
      label: 'Volleys',
      info: 'Turn off her magic and ranged shots, including during the enrage. Tentacles keep their usual timing.',
    },
    {
      key: WHISPERER_BIND_KEY,
      label: 'Bind and chase',
      info: 'Turn off the bind and chase after each special. A bind she has already cast still plays out.',
    },
    {
      key: WHISPERER_COLUMN_OUTLINES_KEY,
      label: 'Pillar outlines',
      group: 'aid',
      info: 'Outline the pillars of her Screech. Stand right behind one to be covered.',
    },
  ],
  debugActions: WHISPERER_DEBUG_ACTIONS,
  bossHpPresets: [
    { label: 'Opening', hp: WHISPERER_MAX_HP },
    { label: 'First special', hp: SPECIAL_HP[0] },
    { label: 'Fourth special', hp: SPECIAL_HP[3] },
    { label: 'Last special', hp: SPECIAL_HP[7] },
    { label: 'Enrage', hp: ENRAGE_HP, phase: ENRAGE_PHASE },
  ],
};
