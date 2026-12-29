import type { RunCharacterization } from '../../../test/helpers/runCharacterization';

/**
 * What `soloCharacterization.test.ts` pins, recorded on the engine that could only hold one character. Three hold
 * later changes too: a bolt effect's cue in the first run's events, Zulrah's start phase in its state, and Verzik's
 * melee rate, the hitpoints of her webs and Nylocas, and whom she targets among her settings.
 */
export const SOLO_CHARACTERIZATIONS: Readonly<Record<string, RunCharacterization>> = {
  'gear, supplies and special attacks': {
    ticks: 70,
    state: 'c0007a95',
    damage: 'a46bacda',
    events: '7995451b',
    log: 'f449807f',
    draws: 'd96d3a5b',
  },
  'prayer timing, lockouts and interrupted movement': {
    ticks: 45,
    state: 'fce68537',
    damage: '7d413bea',
    events: '54b796ea',
    log: '302b0c04',
    draws: '3cfef4de',
  },
  'Redemption, recoil, self-damage and venom': {
    ticks: 40,
    state: '67703bfd',
    damage: '639cead4',
    events: '0a74accf',
    log: '2d823c5d',
    draws: 'ce40ab3a',
  },
  'Arceuus casts, a thrall and a kill': {
    ticks: 61,
    state: 'f6159836',
    damage: 'cca2c591',
    events: '83238539',
    log: '3f0c1b7c',
    draws: '1d66e4f4',
  },
  'a manual barrage, then dying on the tick of the kill': {
    ticks: 16,
    state: 'ac8ef43f',
    damage: '53093550',
    events: 'b56f5a70',
    log: '82c7ef49',
    draws: '37b84c46',
  },
  yama_p3: {
    ticks: 37,
    state: 'e6e3c241',
    damage: '8868c9d6',
    events: 'd85f11ba',
    // Not that engine's own: it logged the user's death again for each hit that landed after it.
    log: '9ab0fbfd',
    draws: 'e21216b9',
  },
  inferno: {
    ticks: 14,
    state: 'a155804e',
    damage: '891ae946',
    events: 'efc42993',
    log: '48fa098a',
    draws: 'cb4f6c9c',
  },
  vardorvis: {
    ticks: 90,
    state: 'b3c66f09',
    damage: '82fdb7f9',
    events: '9a8846e4',
    log: '9f7c18bf',
    draws: '1cb136d4',
  },
  zulrah: {
    ticks: 90,
    state: 'ca63c24c',
    damage: 'c9896175',
    events: '8dc9882b',
    log: '26eca998',
    draws: '1eaa679c',
  },
  leviathan: {
    ticks: 32,
    state: 'aa58a53f',
    damage: 'cf2047f1',
    events: 'dedcc92f',
    log: '93fb9243',
    draws: '009ba91f',
  },
  verzik: {
    ticks: 90,
    state: 'ebf3bb30',
    damage: 'efc55bbb',
    events: '4cab1bc2',
    log: '031c5c0a',
    draws: '74cbd4c6',
  },
};
