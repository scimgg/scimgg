import type { RunCharacterization } from '../../../test/helpers/runCharacterization';

/**
 * What `soloCharacterization.test.ts` pins, recorded on the engine that could only hold one character. Three hold
 * later changes too: a bolt effect's cue in the first run's events, Zulrah's start phase in its state, and Verzik's
 * melee rate, the hitpoints of her webs and Nylocas, and whom she targets among her settings.
 * Every run that casts Arceuus spells also holds the thrall's expiry in its state and the game's reply to a cast
 * on cooldown in its events, and Yama's holds the prayer lockout of his waves among his settings.
 * The prayer run's state and damage hold the expected damage its own target-hit rule leaves, and every run's hold
 * each attack's launch tick and interval (`DamageHistoryEntry.attackCycle`). Later formula changes are noted by run.
 */
export const SOLO_CHARACTERIZATIONS: Readonly<Record<string, RunCharacterization>> = {
  'gear, supplies and special attacks': {
    ticks: 70,
    state: '0ce80ca3',
    damage: 'fdc6b36d',
    events: '7995451b',
    log: 'f449807f',
    draws: 'd96d3a5b',
  },
  'prayer timing, lockouts and interrupted movement': {
    ticks: 45,
    state: '504524cc',
    damage: '23505c79',
    events: '54b796ea',
    log: '302b0c04',
    draws: '3cfef4de',
  },
  'Redemption, recoil, self-damage and venom': {
    ticks: 40,
    state: '1776bf93',
    damage: '755c223e',
    events: '0a74accf',
    log: '2d823c5d',
    draws: 'ce40ab3a',
  },
  // Its NPCs are demons since Dark Demonbane is refused on anything else, and the Purging staff doubles the spell's
  // accuracy bonus without Mark of Darkness. Its rule adds 2 to a thrall's hit, which the thrall's expected hit counts.
  'Arceuus casts, a thrall and a kill': {
    ticks: 51,
    state: '3661399c',
    damage: '9517d042',
    events: 'a694f331',
    log: '9f7e90e5',
    draws: 'c4304ddc',
  },
  // A spell's effective level adds 9, no longer 8 and a stance's bonus: the barrage's expected hits.
  'a manual barrage, then dying on the tick of the kill': {
    ticks: 16,
    state: '2a986c49',
    damage: '8522862e',
    events: 'b56f5a70',
    log: '82c7ef49',
    draws: '37b84c46',
  },
  // The same accuracy changes, and Mark of Darkness's damage taken after the roll, which makes one 39 a 38.
  yama_p3: {
    ticks: 37,
    state: '9506367e',
    damage: 'ded05e98',
    events: 'a176459c',
    // Not that engine's own: it logged the user's death again for each hit that landed after it.
    log: '7d822d73',
    draws: 'e21216b9',
  },
  // The staff's Demonbane spell is refused on the wave, no demons: fewer attacks, and other rolls after them.
  inferno: {
    ticks: 14,
    state: 'ba81fd44',
    damage: '06c848c4',
    events: '539d99a5',
    log: '17370fc2',
    draws: '3e4b7134',
  },
  // Demonbane refused on him, as above; the player then dies four ticks sooner. His Defence rounds down.
  vardorvis: {
    ticks: 86,
    state: '16da745a',
    damage: 'fa5ee859',
    events: '48e0289e',
    log: '0b36809e',
    draws: '8fc707d9',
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
  // Demonbane refused, as above; the expected hits on Athanatos follow his own rule, and the Elysian takes 4 off her bounce.
  verzik: {
    ticks: 90,
    state: 'b9f43ed1',
    damage: '080bfed0',
    events: 'edca7de8',
    log: '3b8bc222',
    draws: '60498794',
  },
};
