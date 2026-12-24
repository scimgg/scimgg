import type { EncounterControls, MechanicsToggleInfo } from '../../core/encounters/types';
import type { MechanicsConfig } from '../../types/simulation';

/** Setup choice: where the run opens (`WardensStart`). */
export const WARDENS_START_KEY = 'wardensStart';
/** Setup choice: the raid level, a multiple of 25 from '0' to '600'. */
export const WARDENS_RAID_LEVEL_KEY = 'wardensRaidLevel';
export const WARDENS_INSANITY_KEY = 'wardensInsanity';
export const WARDENS_DEHYDRATION_KEY = 'wardensDehydration';

export const WARDENS_SETUP_KEYS = [
  WARDENS_START_KEY,
  WARDENS_RAID_LEVEL_KEY,
  WARDENS_INSANITY_KEY,
  WARDENS_DEHYDRATION_KEY,
] as const;

/** The last row, two to eight rows left, or the enrage with all nine. */
const WARDENS_STARTS = ['last-row', '2', '3', '4', '5', '6', '7', '8', 'enrage'] as const;
export type WardensStart = (typeof WARDENS_STARTS)[number];

const DEFAULT_START: WardensStart = 'last-row';

/** '0' to '600' in steps of 25. */
const RAID_LEVELS: readonly string[] = Array.from({ length: 25 }, (_, step) => String(step * 25));
const DEFAULT_RAID_LEVEL = '300';

export interface WardensSetup {
  readonly start: WardensStart;
  /** Rows standing as the run opens: nine for the enrage, one for the last row. */
  readonly rowsStanding: number;
  readonly raidLevel: number;
  readonly insanity: boolean;
  readonly dehydration: boolean;
}

function readStart(value: unknown): WardensStart {
  return WARDENS_STARTS.find((start) => start === value) ?? DEFAULT_START;
}

function readRaidLevel(value: unknown): number {
  return Number(RAID_LEVELS.find((level) => level === value) ?? DEFAULT_RAID_LEVEL);
}

/** The run setup in `mechanics`; an absent or unreadable value is its default. */
export function resolveWardensSetup(mechanics: Readonly<Partial<MechanicsConfig>>): WardensSetup {
  const start = readStart(mechanics[WARDENS_START_KEY]);
  return {
    start,
    rowsStanding: WARDENS_STARTS.indexOf(start) + 1,
    raidLevel: readRaidLevel(mechanics[WARDENS_RAID_LEVEL_KEY]),
    insanity: mechanics[WARDENS_INSANITY_KEY] === true,
    dehydration: mechanics[WARDENS_DEHYDRATION_KEY] === true,
  };
}

export function wardensOpeningLabel(mechanics: Readonly<Partial<MechanicsConfig>>): string {
  const { start } = resolveWardensSetup(mechanics);
  if (start === 'enrage') return 'Enrage';
  return start === 'last-row' ? 'Last row' : `${start} rows left`;
}

/** A run keeps the setup it opened with, so a choice that differs from it waits for the next one. */
const waitsForRestart =
  (choice: 'start' | 'raidLevel' | 'insanity' | 'dehydration'): MechanicsToggleInfo['appliesLater'] =>
  ({ config, encounterSnapshot: run }) =>
    run?.kind === 'wardens' && resolveWardensSetup(config)[choice] !== run.state[choice] ? 'On restart' : null;

export const WARDENS_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: {
    infiniteHealth: false,
    [WARDENS_START_KEY]: DEFAULT_START,
    [WARDENS_RAID_LEVEL_KEY]: DEFAULT_RAID_LEVEL,
    [WARDENS_INSANITY_KEY]: false,
    [WARDENS_DEHYDRATION_KEY]: false,
  },
  mechanicsToggles: [
    {
      key: WARDENS_START_KEY,
      label: 'Starting rows',
      setup: true,
      info: '9 is the enrage and 1 is the last row. On 1 to 8 he starts at 25% health.',
      // Numbers alone: Practice splits one narrow row between all nine.
      choices: WARDENS_STARTS.map((value, index) => ({ value, label: String(index + 1) })),
      appliesLater: waitsForRestart('start'),
    },
    {
      key: WARDENS_RAID_LEVEL_KEY,
      label: 'Raid level',
      section: 'Invocations',
      setup: true,
      choices: RAID_LEVELS.map((value) => ({ value, label: value })),
      choiceSlider: { fallback: DEFAULT_RAID_LEVEL },
      info: 'Scales his health and Defence, and the damage you take. Insanity and Dehydration do not change it.',
      appliesLater: waitsForRestart('raidLevel'),
    },
    {
      key: WARDENS_INSANITY_KEY,
      label: 'Insanity',
      section: 'Invocations',
      setup: true,
      info: "The floor falls faster, both phantoms attack more often and Ba-Ba's boulders land sooner. Timings are estimates.",
      appliesLater: waitsForRestart('insanity'),
    },
    {
      key: WARDENS_DEHYDRATION_KEY,
      label: 'Dehydration',
      section: 'Invocations',
      setup: true,
      info: 'You cannot use healing potions.',
      appliesLater: waitsForRestart('dehydration'),
    },
  ],
  debugActions: [],
  routeQuery: {
    params: ['start', 'rows'],
    read: (search) => {
      const start = search.get('start');
      if (start === null) return null;
      return { [WARDENS_START_KEY]: readStart(start === 'rows' ? search.get('rows') : start) };
    },
    write: (mechanics) => {
      const { start } = resolveWardensSetup(mechanics);
      if (start === DEFAULT_START) return '';
      return new URLSearchParams(start === 'enrage' ? { start } : { start: 'rows', rows: start }).toString();
    },
  },
};
