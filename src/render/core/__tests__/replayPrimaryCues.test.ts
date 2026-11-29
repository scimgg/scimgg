import { describe, expect, it } from 'vitest';
import type { GameEvent, WeaponMotion } from '../../../core/events/types';
import type { ReplayEffectSourceFrame } from '../replayEffectContext';
import { describePlayerPrimaries, playerAttackSequenceIds } from '../replayPrimaryCues';

function swing(weaponId: number, attackKind: 'melee_crush' | 'range_arrow', weaponMotion?: WeaponMotion) {
  const event = {
    type: 'attack_started',
    eventId: 1,
    tick: 10,
    sourceId: 'player',
    targetId: 'boss',
    style: attackKind === 'melee_crush' ? 'melee' : 'range',
    attackKind,
    weaponId,
    usingSpecialAttack: false,
    ...(weaponMotion === undefined ? {} : { weaponMotion }),
  } as GameEvent;
  const frame: ReplayEffectSourceFrame = {
    state: {
      currentTick: 10,
      playerPosition: [0, 0],
      playerPreviousPosition: [0, 0],
      playerMovementPath: [],
      primaryNpcPosition: [1, 0],
      primaryNpcSize: 1,
      playerEquipment: { weapon: weaponId },
      npcs: [],
    },
    events: [event],
  };
  return describePlayerPrimaries(frame).find((cue) => cue.kind === 'attack')?.sequenceIds[0];
}

describe('player attack cues', () => {
  // The Obligator's Thrust and Smash are both crush, and the ascension crossbows alternate sides:
  // the event's weapon motion picks the clip (weaponAnimations.ts).
  it.each([
    [34715, 'melee_crush', 'thrust', 15123],
    [34715, 'melee_crush', 'smash', 15122],
    [34681, 'range_arrow', 'right', 15116],
    [34681, 'range_arrow', 'left', 15114],
  ] as const)('plays %i %s with motion %s as %i', (weaponId, attackKind, motion, expected) => {
    expect(swing(weaponId, attackKind, motion)).toBe(expected);
  });

  it('plays a swing without a motion as the weapon’s usual one', () => {
    expect(swing(34715, 'melee_crush')).toBe(15123);
    expect(swing(34681, 'range_arrow')).toBe(15116);
    expect(playerAttackSequenceIds({ kind: 'weapon', weaponId: 34715, weaponMotion: 'smash' })[0]).toBe(15122);
  });
});
