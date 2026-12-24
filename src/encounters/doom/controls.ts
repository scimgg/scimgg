import type { BossHpPreset, EncounterControls } from '../../core/encounters/types';
import { DOOM_DELVE_8, DOOM_SHIELD_HP_FRACTION, DOOM_STARTING_ACID } from './constants';

/** What kind of start this is (policy 1), wherever the encounter is described. */
export const DOOM_DESCRIPTION =
  "A practice start on delve 8's first tick, with full supplies and no Demonic Charge. A real run arrives worse off.";

/** Mechanics key: the Doom's attacks. Off, he stands idle: nothing is thrown, charged or spawned. */
export const DOOM_ATTACKS_KEY = 'doomAttacks';
/** Mechanics key: demonic larvae. Off, none drop, in or out of the shield phase. */
export const DOOM_LARVAE_KEY = 'doomLarvae';
/** Mechanics key: the earthen shield's true tiles, a practice aid on by default (simulator policy 25). */
export const DOOM_SHIELD_TRUE_TILE_KEY = 'doomShieldTrueTile';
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
/** Practice's phase chips, in fight order (simulator policy 38). The phases share a health, so each is named. */
export const DOOM_PHASE_JUMPS: readonly (BossHpPreset & { readonly phase: DoomJumpPhase })[] = [
  {
    label: 'Opening',
    phase: 'opening',
    hp: DOOM_DELVE_8.hitpoints,
    hint: 'Full HP in his normal form, his first shield still to come.',
  },
  { label: 'Shield', phase: 'shield', hp: SHIELD_PHASE_HP, hint: 'Raises his demonic shield at 75% HP.' },
  { label: 'Burrow', phase: 'burrow', hp: SHIELD_PHASE_HP, hint: 'Sends him into his burrow at 75% HP.' },
  {
    label: 'Shockwaves',
    phase: 'shockwaves',
    hp: SHIELD_PHASE_HP,
    hint: 'Brings him up from his burrow at 75% HP, the volatile earth next.',
  },
];

export function buildDoomControls(): EncounterControls {
  return {
    bossHpPresets: DOOM_PHASE_JUMPS,
    defaultMechanicsConfig: {
      infiniteHealth: false,
      [DOOM_ATTACKS_KEY]: true,
      [DOOM_LARVAE_KEY]: true,
      [DOOM_STARTING_ACID_KEY]: DOOM_STARTING_ACID_DEFAULT,
      [DOOM_SHIELD_TRUE_TILE_KEY]: true,
    },
    mechanicsToggles: [
      {
        key: DOOM_STARTING_ACID_KEY,
        label: 'Starting acid',
        setup: true,
        choices: [
          { value: 'none', label: 'None' },
          { value: 'delve8', label: 'Delve 8' },
          { value: 'deep', label: 'Deep delve' },
        ],
        info: `None: a clean floor. Delve 8: what delves 6 and 7 leave. Deep delve: as much as delve ${DOOM_STARTING_ACID.deepDelve} opens on. The layout is random each run.`,
        // The run's start: nothing to change once the fight is on.
        visibleInPractice: () => false,
      },
      {
        key: DOOM_ATTACKS_KEY,
        label: 'Doom attacks',
        info: 'Turn this off and he stands idle, dropping whatever he has under way.',
      },
      // He drops every one of them, on his turns or from his shield, so none comes with his attacks off.
      { key: DOOM_LARVAE_KEY, label: 'Demonic larvae', dependsOn: DOOM_ATTACKS_KEY },
      // On by default: the Wiki's Plugins section suggests it, and it is where the shield covers, not where its
      // model is drawn. A display option, read by the scene alone.
      {
        key: DOOM_SHIELD_TRUE_TILE_KEY,
        label: 'Earthen shield tiles',
        group: 'aid',
        info: 'Outlines the tiles that cover you from the shockwaves. The shield itself is drawn a little off them as it walks.',
      },
    ],
    debugActions: [],
  };
}
