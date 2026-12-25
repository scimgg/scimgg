import type { EncounterControls, MechanicsToggleInfo } from '../../core/encounters/types';
import type { MechanicsConfig } from '../../types/simulation';

/** Setup choice: where the run opens (`WardensStart`). */
export const WARDENS_START_KEY = 'wardensStart';
/** Setup choice: the raid level, a multiple of 25 from '0' to '600'. */
export const WARDENS_RAID_LEVEL_KEY = 'wardensRaidLevel';
/** Setup choices: the Path of Crondis level for Zebak's phantom and the Path of Apmeken's for Ba-Ba's, '0' to '6'. */
export const WARDENS_ZEBAK_PATH_LEVEL_KEY = 'wardensZebakPathLevel';
export const WARDENS_BABA_PATH_LEVEL_KEY = 'wardensBabaPathLevel';
export const WARDENS_INSANITY_KEY = 'wardensInsanity';
export const WARDENS_DEHYDRATION_KEY = 'wardensDehydration';
/** Mechanics key: whether the rows fall. Off, the run keeps those it opens with. Read as the run opens. */
export const WARDENS_FALLING_FLOOR_KEY = 'wardensFallingFloor';
/** Mechanics keys, live during a run: each phantom's attacks and the lightning. Off drops what is under way. */
export const WARDENS_ZEBAK_ATTACKS_KEY = 'wardensZebakAttacks';
export const WARDENS_BABA_ATTACKS_KEY = 'wardensBabaAttacks';
export const WARDENS_LIGHTNING_KEY = 'wardensLightning';

export const WARDENS_SETUP_KEYS = [
  WARDENS_START_KEY,
  WARDENS_RAID_LEVEL_KEY,
  WARDENS_ZEBAK_PATH_LEVEL_KEY,
  WARDENS_BABA_PATH_LEVEL_KEY,
  WARDENS_INSANITY_KEY,
  WARDENS_DEHYDRATION_KEY,
  WARDENS_FALLING_FLOOR_KEY,
] as const;

/** The last row, two to eight rows left, or the enrage with all nine. */
const WARDENS_STARTS = ['last-row', '2', '3', '4', '5', '6', '7', '8', 'enrage'] as const;
export type WardensStart = (typeof WARDENS_STARTS)[number];

const DEFAULT_START: WardensStart = 'last-row';

/** '0' to '600' in steps of 25. */
const RAID_LEVELS: readonly string[] = Array.from({ length: 25 }, (_, step) => String(step * 25));
const DEFAULT_RAID_LEVEL = '300';

const PATH_LEVELS = ['0', '1', '2', '3', '4', '5', '6'] as const;
const DEFAULT_PATH_LEVEL = '0';

export interface WardensSetup {
  readonly start: WardensStart;
  /** Rows standing as the run opens: nine for the enrage, one for the last row. */
  readonly rowsStanding: number;
  readonly raidLevel: number;
  readonly zebakPathLevel: number;
  readonly babaPathLevel: number;
  readonly insanity: boolean;
  readonly dehydration: boolean;
  readonly fallingFloor: boolean;
}

function readStart(value: unknown): WardensStart {
  return WARDENS_STARTS.find((start) => start === value) ?? DEFAULT_START;
}

function readRaidLevel(value: unknown): number {
  return Number(RAID_LEVELS.find((level) => level === value) ?? DEFAULT_RAID_LEVEL);
}

function readPathLevel(value: unknown): number {
  return Number(PATH_LEVELS.find((level) => level === value) ?? DEFAULT_PATH_LEVEL);
}

/** The run setup in `mechanics`; an absent or unreadable value is its default. */
export function resolveWardensSetup(mechanics: Readonly<Partial<MechanicsConfig>>): WardensSetup {
  const start = readStart(mechanics[WARDENS_START_KEY]);
  return {
    start,
    rowsStanding: WARDENS_STARTS.indexOf(start) + 1,
    raidLevel: readRaidLevel(mechanics[WARDENS_RAID_LEVEL_KEY]),
    zebakPathLevel: readPathLevel(mechanics[WARDENS_ZEBAK_PATH_LEVEL_KEY]),
    babaPathLevel: readPathLevel(mechanics[WARDENS_BABA_PATH_LEVEL_KEY]),
    insanity: mechanics[WARDENS_INSANITY_KEY] === true,
    dehydration: mechanics[WARDENS_DEHYDRATION_KEY] === true,
    fallingFloor: mechanics[WARDENS_FALLING_FLOOR_KEY] !== false,
  };
}

export function wardensOpeningLabel(mechanics: Readonly<Partial<MechanicsConfig>>): string {
  const { start } = resolveWardensSetup(mechanics);
  if (start === 'enrage') return 'Enrage';
  return start === 'last-row' ? 'Last row' : `${start} rows left`;
}

/**
 * A run keeps the setup it opened with, so a choice that differs from it waits for the next one. A recording
 * from before path levels has none in its snapshot: it was fought at level 0.
 */
const waitsForRestart =
  (
    choice: 'start' | 'raidLevel' | 'zebakPathLevel' | 'babaPathLevel' | 'insanity' | 'dehydration',
  ): MechanicsToggleInfo['appliesLater'] =>
  ({ config, encounterSnapshot: run }) => {
    if (run?.kind !== 'wardens') return null;
    const opened = { zebakPathLevel: 0, babaPathLevel: 0, ...run.state };
    return resolveWardensSetup(config)[choice] !== opened[choice] ? 'On restart' : null;
  };

export const WARDENS_CONTROLS: EncounterControls = {
  defaultMechanicsConfig: {
    infiniteHealth: false,
    [WARDENS_START_KEY]: DEFAULT_START,
    [WARDENS_RAID_LEVEL_KEY]: DEFAULT_RAID_LEVEL,
    [WARDENS_ZEBAK_PATH_LEVEL_KEY]: DEFAULT_PATH_LEVEL,
    [WARDENS_BABA_PATH_LEVEL_KEY]: DEFAULT_PATH_LEVEL,
    [WARDENS_INSANITY_KEY]: false,
    [WARDENS_DEHYDRATION_KEY]: false,
    [WARDENS_ZEBAK_ATTACKS_KEY]: true,
    [WARDENS_BABA_ATTACKS_KEY]: true,
    [WARDENS_LIGHTNING_KEY]: true,
    [WARDENS_FALLING_FLOOR_KEY]: true,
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
      setup: true,
      choices: RAID_LEVELS.map((value) => ({ value, label: value })),
      choiceSlider: { fallback: DEFAULT_RAID_LEVEL },
      info: 'Scales his health and Defence, and the damage you take. Insanity and Dehydration do not change it.',
      appliesLater: waitsForRestart('raidLevel'),
    },
    {
      key: WARDENS_ZEBAK_PATH_LEVEL_KEY,
      label: 'Zebak path level',
      compactLabel: 'Zebak path',
      setup: true,
      info: 'Higher levels make his hits stronger, and from level 4 his shot lands sooner. He does not attack more often.',
      choices: PATH_LEVELS.map((value) => ({ value, label: value })),
      appliesLater: waitsForRestart('zebakPathLevel'),
    },
    {
      key: WARDENS_BABA_PATH_LEVEL_KEY,
      label: 'Ba-Ba path level',
      compactLabel: 'Ba-Ba path',
      setup: true,
      info: 'Higher levels make her boulders hit harder. She does not attack more often.',
      choices: PATH_LEVELS.map((value) => ({ value, label: value })),
      appliesLater: waitsForRestart('babaPathLevel'),
    },
    {
      key: WARDENS_INSANITY_KEY,
      label: 'Insanity',
      section: 'Invocations',
      setup: true,
      info: "The floor falls faster, both phantoms attack more often and Ba-Ba's boulders land sooner.",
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
    { key: WARDENS_ZEBAK_ATTACKS_KEY, label: 'Zebak Attacks' },
    { key: WARDENS_BABA_ATTACKS_KEY, label: 'Ba-Ba Attacks' },
    { key: WARDENS_LIGHTNING_KEY, label: 'Lightning' },
    {
      key: WARDENS_FALLING_FLOOR_KEY,
      label: 'Falling floor',
      info: 'Turn off to keep the rows you start with for the whole fight.',
      appliesLater: ({ config, encounterSnapshot: run }) =>
        run?.kind === 'wardens' && resolveWardensSetup(config).fallingFloor === (run.state.floorHeld === true)
          ? 'On restart'
          : null,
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
