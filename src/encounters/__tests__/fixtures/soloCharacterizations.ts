import type { RunCharacterization } from '../../../test/helpers/runCharacterization';

/**
 * What `soloCharacterization.test.ts` pins, recorded on the engine that could only hold one character. Three hold
 * later changes too: a bolt effect's cue in the first run's events, Zulrah's start phase in its state, and Verzik's
 * melee rate, the hitpoints of her webs and Nylocas, and whom she targets among her settings.
 * Every run that casts Arceuus spells also holds the thrall's expiry in its state and the game's reply to a cast
 * on cooldown in its events, and Yama's holds the prayer lockout of his waves among his settings.
 */
export const SOLO_CHARACTERIZATIONS: Readonly<Record<string, RunCharacterization>> = {
  'gear, supplies and special attacks': {
    ticks: 70,
    state: 'ff1ce1af',
    damage: 'a46bacda',
    events: '7995451b',
    log: 'f449807f',
    draws: 'd96d3a5b',
  },
  'prayer timing, lockouts and interrupted movement': {
    ticks: 45,
    state: 'd38d648b',
    damage: '7d413bea',
    events: '54b796ea',
    log: '302b0c04',
    draws: '3cfef4de',
  },
  'Redemption, recoil, self-damage and venom': {
    ticks: 40,
    state: '6415aa9b',
    damage: '639cead4',
    events: '0a74accf',
    log: '2d823c5d',
    draws: 'ce40ab3a',
  },
  'Arceuus casts, a thrall and a kill': {
    ticks: 61,
    state: '7a1678e0',
    damage: 'cca2c591',
    events: '7fb54aef',
    log: '3f0c1b7c',
    draws: '1d66e4f4',
  },
  'a manual barrage, then dying on the tick of the kill': {
    ticks: 16,
    state: '3c80f659',
    damage: '53093550',
    events: 'b56f5a70',
    log: '82c7ef49',
    draws: '37b84c46',
  },
  yama_p3: {
    ticks: 37,
    state: '1cab3ed3',
    damage: '8868c9d6',
    events: 'b3fd8efd',
    // Not that engine's own: it logged the user's death again for each hit that landed after it.
    log: '9ab0fbfd',
    draws: 'e21216b9',
  },
  inferno: {
    ticks: 14,
    state: '79ca56b3',
    damage: '891ae946',
    events: '2a33b97d',
    log: '48fa098a',
    draws: 'cb4f6c9c',
  },
  vardorvis: {
    ticks: 90,
    state: 'bb9d565d',
    damage: '82fdb7f9',
    events: '034843ed',
    log: '9f7c18bf',
    draws: '1cb136d4',
  },
  zulrah: {
    ticks: 90,
    state: 'a66f973e',
    damage: 'c9896175',
    events: '0ecb5753',
    log: '26eca998',
    draws: '1eaa679c',
  },
  leviathan: {
    ticks: 32,
    state: '3f3bd5e3',
    damage: '7a3d32e5',
    events: '6259216c',
    log: 'e505006e',
    draws: '009ba91f',
  },
  verzik: {
    ticks: 90,
    state: 'f56a0ea3',
    damage: '2dd1d54d',
    events: 'b63d982e',
    log: 'b332b3d4',
    draws: '74cbd4c6',
  },
};
