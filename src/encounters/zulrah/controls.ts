import type { BossHpPreset, EncounterControls } from '../../core/encounters/types';
import { getMonsterHp } from '../../data/monsterData';
import { ZULRAH_RANGED_NPC_ID } from '../../npcs/zulrah/constants';
import type { MechanicsConfig } from '../../types/simulation';
import type { ZulrahRotationNumber } from './rotation';

/** Mechanics key: Zulrah's attacks. Off leaves a punching bag that still rotates. */
export const ZULRAH_ATTACKS_KEY = 'zulrahAttacks';

/** Mechanics key: venom cloud barrages. Off, their turns pass with no clouds. */
export const ZULRAH_CLOUDS_KEY = 'zulrahClouds';

/** Mechanics key: snakeling orbs. Off, their turns pass with no snakelings. */
export const ZULRAH_SNAKELINGS_KEY = 'zulrahSnakelings';

/** Mechanics key: venom from Zulrah's and the snakelings' attacks. */
export const ZULRAH_VENOM_KEY = 'zulrahVenom';

/** Setup choice: `random`, or `1`-`4` to run only that rotation. */
export const ZULRAH_ROTATION_KEY = 'zulrahRotation';

/** The rotation pin; anything but 1-4 (including a stale stored value) is random. */
export function zulrahRotationPin(mechanics: Readonly<Partial<MechanicsConfig>>): ZulrahRotationNumber | null {
  const pin = mechanics[ZULRAH_ROTATION_KEY];
  return pin === '1' || pin === '2' || pin === '3' || pin === '4' ? (Number(pin) as ZulrahRotationNumber) : null;
}

/** Setup choice: the phase an attempt starts at, one of `ZULRAH_START_PHASES`. */
export const ZULRAH_START_PHASE_KEY = 'zulrahStartPhase';

export type ZulrahStartPhase = 'opening' | 'melee' | 'jad';

/** The phases an attempt can start at, and Practice's phase chips (docs/encounters/zulrah-policy.md, Practice entries). */
export const ZULRAH_START_PHASES: readonly (Pick<BossHpPreset, 'label' | 'hint'> & {
  readonly phase: ZulrahStartPhase;
})[] = [
  { phase: 'opening', label: 'Opening' },
  { phase: 'melee', label: 'Melee', hint: 'Dodge the tail slams.' },
  { phase: 'jad', label: 'Jad', hint: 'Alternating Ranged and Magic.' },
];

/** The start phase named by a stored setting or a preset; undefined for anything else. */
export function parseZulrahStartPhase(value: unknown): ZulrahStartPhase | undefined {
  return ZULRAH_START_PHASES.find(({ phase }) => phase === value)?.phase;
}

/** Zulrah's full HP, the same in every form. */
export function zulrahMaxHp(): number {
  const hp = getMonsterHp(ZULRAH_RANGED_NPC_ID);
  if (hp === undefined) throw new TypeError('Missing Zulrah monster HP');
  return hp;
}

export function buildZulrahControls(): EncounterControls {
  const maxHp = zulrahMaxHp();
  return {
    // Every phase can come at any HP, so the chips name theirs.
    bossHpPresets: ZULRAH_START_PHASES.map((entry) => ({ ...entry, hp: maxHp })),
    defaultMechanicsConfig: {
      infiniteHealth: false,
      [ZULRAH_ATTACKS_KEY]: true,
      [ZULRAH_CLOUDS_KEY]: true,
      [ZULRAH_SNAKELINGS_KEY]: true,
      [ZULRAH_VENOM_KEY]: true,
      [ZULRAH_START_PHASE_KEY]: 'opening',
      [ZULRAH_ROTATION_KEY]: 'random',
    },
    mechanicsToggles: [
      { key: ZULRAH_ATTACKS_KEY, label: 'Zulrah Attacks' },
      { key: ZULRAH_CLOUDS_KEY, label: 'Venom Clouds' },
      { key: ZULRAH_SNAKELINGS_KEY, label: 'Snakelings' },
      { key: ZULRAH_VENOM_KEY, label: 'Venom' },
      {
        key: ZULRAH_START_PHASE_KEY,
        label: 'Start at',
        setup: true,
        choices: ZULRAH_START_PHASES.map(({ phase, label }) => ({ value: phase, label })),
        // Practice has the phase chips.
        visibleInPractice: () => false,
      },
      {
        key: ZULRAH_ROTATION_KEY,
        label: 'Rotation',
        setup: true,
        info: '1 Crimson A, 2 Crimson B, 3 Serp, 4 Tanz.',
        // Short labels: the Practice panel splits one row between all five, and the rotation names
        // did not fit there. The names are in `info`.
        choices: [
          { value: 'random', label: 'Random' },
          { value: '1', label: '1' },
          { value: '2', label: '2' },
          { value: '3', label: '3' },
          { value: '4', label: '4' },
        ],
      },
    ],
    debugActions: [],
  };
}
