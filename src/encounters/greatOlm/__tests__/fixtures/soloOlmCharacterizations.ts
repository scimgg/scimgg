import type { RunCharacterization } from '../../../../test/helpers/runCharacterization';

/**
 * What `soloCharacterization.test.ts` pins, recorded before the fight could hold more than one character. The state
 * and damage digests hold two later changes: a hit's expected damage is what Olm's part rules leave of it, and it
 * carries its attack's launch tick and interval (`DamageHistoryEntry.attackCycle`).
 */
export const SOLO_OLM_CHARACTERIZATIONS: Readonly<Record<string, RunCharacterization>> = {
  'acid from the barrier': {
    ticks: 260,
    state: 'ca3f3aa6',
    damage: '92ef3fcb',
    events: '823e72f0',
    log: 'f290ab81',
    draws: 'f7d493a8',
  },
  'flame on the west wall': {
    ticks: 260,
    state: '4402c961',
    damage: 'a86d4489',
    events: '2d69ac01',
    log: '77e9d799',
    draws: 'c14379fa',
  },
  'crystal on the east wall': {
    ticks: 260,
    state: '42e05788',
    damage: 'e6f92eb8',
    events: '76f226ed',
    log: '854880e5',
    draws: '5ec4ab4e',
  },
  'the empowered phase': {
    ticks: 360,
    state: '1ccc8be5',
    damage: 'e2ae3cca',
    events: '0183be4a',
    log: 'be51d47e',
    draws: '018d3004',
  },
  'the Head Phase': {
    ticks: 260,
    state: '24673a75',
    damage: '4618f202',
    events: '5602c8f4',
    log: '3b336f2b',
    draws: '1614ccef',
  },
  'a whole fight': {
    ticks: 324,
    state: 'cffd3e0b',
    damage: 'b1a83a30',
    events: '4269c3cd',
    log: 'c3569f27',
    draws: '935ddffe',
  },
  'the mage hand dead, practice triggers': {
    ticks: 260,
    state: 'a1bb9c0a',
    damage: 'c29cef0e',
    events: 'd12cd377',
    log: 'd49c1dc6',
    draws: '697e7dec',
  },
  'a mortal': {
    ticks: 36,
    state: '7418d6e8',
    damage: 'dd0edc8b',
    events: '8ee27e3d',
    log: 'b5ee6745',
    draws: 'aec09db2',
  },
  'no special attacks': {
    ticks: 160,
    state: '0b848883',
    damage: 'a0a989c8',
    events: '6fa3e2da',
    log: 'a65e82d3',
    draws: '9128983a',
  },
};
