import type { EncounterControls } from '../../core/encounters/types';
import { raidScaleRouteQuery } from '../raidScale';
import type { XarpusPhase } from './commands';
import { XARPUS_MAX_RAID_SCALE } from './constants';

export const XARPUS_START_KEY = 'xarpusStart';
export const XARPUS_BOUNCES_KEY = 'xarpusBounces';
const DEFAULT_START = 'base' satisfies XarpusPhase;

export const XARPUS_PHASES: readonly {
  readonly phase: XarpusPhase;
  readonly label: string;
  readonly opening: string;
}[] = [
  { phase: 'base', label: 'Base', opening: 'Phase 2' },
  { phase: 'enrage', label: 'Enrage', opening: 'Phase 3 · Enrage' },
];

/** A run's start; an absent or unknown value is the default. */
export function readXarpusStart(value: unknown): XarpusPhase {
  return XARPUS_PHASES.find(({ phase }) => phase === value)?.phase ?? DEFAULT_START;
}

export function xarpusPhaseInfo(phase: XarpusPhase) {
  return XARPUS_PHASES.find((info) => info.phase === phase) ?? XARPUS_PHASES[0];
}

const SCALE_QUERY = raidScaleRouteQuery(XARPUS_MAX_RAID_SCALE);

export const XARPUS_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: { [XARPUS_START_KEY]: DEFAULT_START, [XARPUS_BOUNCES_KEY]: true },
  mechanicsToggles: [
    {
      key: XARPUS_START_KEY,
      label: 'Start',
      info: 'Base opens just before he gets up. Enrage opens just before the screech.',
      choices: XARPUS_PHASES.map(({ phase, label }) => ({ value: phase, label })),
      setup: true,
    },
    {
      key: XARPUS_BOUNCES_KEY,
      label: 'Random Poison Bounces',
      info: 'Turn this off and his spit only leaves poison where it lands.',
    },
  ],
  debugActions: [],
  maxRaidScale: XARPUS_MAX_RAID_SCALE,
  raidScaleHint: 'Boss HP is the same at scales 1–3.',
  routeQuery: {
    params: ['phase', ...SCALE_QUERY.params],
    read: (search) => ({ [XARPUS_START_KEY]: readXarpusStart(search.get('phase')), ...SCALE_QUERY.read(search) }),
    write: (mechanics) => {
      const phase = readXarpusStart(mechanics[XARPUS_START_KEY]);
      return [phase === DEFAULT_START ? '' : `phase=${phase}`, SCALE_QUERY.write(mechanics)].filter(Boolean).join('&');
    },
  },
};
