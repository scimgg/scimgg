import type { BossHpPreset, EncounterControls } from '../../core/encounters/types';
import { DOOM_DELVE_8, DOOM_SHIELD_HP_FRACTION, DOOM_STARTING_ACID } from './constants';

/** What the encounter is, wherever it is described. */
export const DOOM_DESCRIPTION = 'Fight the Doom of Mokhaiotl at delve 8.';

/** Mechanics key: the Doom's attacks. Off, he stands idle: nothing is thrown, charged or spawned. */
export const DOOM_ATTACKS_KEY = 'doomAttacks';
/** Mechanics key: demonic larvae. Off, none drop, in or out of the shield phase. */
export const DOOM_LARVAE_KEY = 'doomLarvae';
/** Mechanics key: the earthen shield's true tiles, a practice aid on by default (simulator policy 25). */
export const DOOM_SHIELD_TRUE_TILE_KEY = 'doomShieldTrueTile';
/** Mechanics key: the phase he appears in (simulator policy 39). */
export const DOOM_START_PHASE_KEY = 'doomStartPhase';
/** Mechanics key: the acid on the floor as the run opens (simulator policy 23). */
export const DOOM_STARTING_ACID_KEY = 'doomStartingAcid';

/**
 * `none`: a clean floor. `delve8`: what delves 6 and 7 leave, as delve 8 opens in the game. `deep`: as a deep
 * delve opens (`DOOM_STARTING_ACID.deepDelve`).
 */
export type DoomStartingAcid = 'none' | 'delve8' | 'deep';
export const DOOM_STARTING_ACID_DEFAULT: DoomStartingAcid = 'delve8';

/** The setting as stored; anything else reads as the default. */
export function doomStartingAcidOf(value: unknown): DoomStartingAcid {
  return value === 'none' || value === 'delve8' || value === 'deep' ? value : DOOM_STARTING_ACID_DEFAULT;
}

export type DoomJumpPhase = 'opening' | 'shield' | 'burrow' | 'shockwaves';
/** The health his first shield can come at, and so what every phase after the opening starts on. */
const SHIELD_PHASE_HP = Math.floor(DOOM_DELVE_8.hitpoints * DOOM_SHIELD_HP_FRACTION);
export type DoomPhaseJump = BossHpPreset & { readonly phase: DoomJumpPhase };
const OPENING: DoomPhaseJump = {
  label: 'Opening',
  phase: 'opening',
  hp: DOOM_DELVE_8.hitpoints,
};
/**
 * Practice's phase chips (simulator policy 38) and the phases a run can start at (39), in fight order. The phases
 * share a health, so each is named.
 */
export const DOOM_PHASE_JUMPS: readonly DoomPhaseJump[] = [
  OPENING,
  { label: 'Shield', phase: 'shield', hp: SHIELD_PHASE_HP },
  { label: 'Burrow', phase: 'burrow', hp: SHIELD_PHASE_HP },
  {
    label: 'Shockwaves',
    phase: 'shockwaves',
    hp: SHIELD_PHASE_HP,
    hint: 'Volatile earth appears before the waves.',
  },
];

/** The phase a run starts at, as stored; anything else reads as the opening. */
export function doomStartPhaseOf(value: unknown): DoomPhaseJump {
  return DOOM_PHASE_JUMPS.find(({ phase }) => phase === value) ?? OPENING;
}

export function buildDoomControls(): EncounterControls {
  return {
    bossHpPresets: DOOM_PHASE_JUMPS,
    defaultMechanicsConfig: {
      infiniteHealth: false,
      [DOOM_ATTACKS_KEY]: true,
      [DOOM_LARVAE_KEY]: true,
      [DOOM_START_PHASE_KEY]: OPENING.phase,
      [DOOM_STARTING_ACID_KEY]: DOOM_STARTING_ACID_DEFAULT,
      [DOOM_SHIELD_TRUE_TILE_KEY]: true,
    },
    mechanicsToggles: [
      {
        key: DOOM_START_PHASE_KEY,
        label: 'Start at',
        setup: true,
        choices: DOOM_PHASE_JUMPS.map(({ phase, label }) => ({ value: phase, label })),
        visibleInPractice: () => false,
      },
      {
        key: DOOM_STARTING_ACID_KEY,
        label: 'Starting acid',
        setup: true,
        choices: [
          { value: 'none', label: 'None' },
          { value: 'delve8', label: 'Delve 8' },
          { value: 'deep', label: 'Deep delve' },
        ],
        info: `Deep delve uses delve ${DOOM_STARTING_ACID.deepDelve} acid levels. Layouts are random.`,
        // The run's start: nothing to change once the fight is on.
        visibleInPractice: () => false,
      },
      {
        key: DOOM_ATTACKS_KEY,
        label: 'Doom Attacks',
        info: 'Turning this off cancels active attacks.',
      },
      // He drops every one of them, on his turns or from his shield, so none comes with his attacks off.
      { key: DOOM_LARVAE_KEY, label: 'Demonic larvae', dependsOn: DOOM_ATTACKS_KEY },
      // On by default: the Wiki's Plugins section suggests it, and it is where the shield covers, not where its
      // model is drawn. A display option, read by the scene alone.
      {
        key: DOOM_SHIELD_TRUE_TILE_KEY,
        label: 'Earthen shield tiles',
        group: 'aid',
        info: "Shows where you're safe from shockwaves.",
      },
    ],
    debugActions: [],
  };
}
