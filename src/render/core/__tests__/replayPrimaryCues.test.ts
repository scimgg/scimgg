import { describe, expect, it } from 'vitest';
import type { GameEvent, WeaponMotion } from '../../../core/events/types';
import type { AnimationSequence } from '../animation';
import type { ReplayEffectSourceFrame } from '../replayEffectContext';
import {
  describePlayerPrimaries,
  describePlayerPrimaryEvents,
  playerAttackSequenceIds,
  playerPrimarySpec,
} from '../replayPrimaryCues';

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

describe('player forced-move cues', () => {
  it("plays a forced move's sequence after the same tick's flinch, so the flinch cannot cut it", () => {
    const events = [
      { type: 'player_forced_move', eventId: 1, tick: 10, from: [0, 0], to: [1, 0], sequenceId: 1114 },
      { type: 'hit_applied', eventId: 2, tick: 10, targetId: 'player' },
    ] as GameEvent[];
    const cues = describePlayerPrimaryEvents(events, {});
    expect(cues.map((cue) => cue.kind)).toEqual(['block', 'forced_move']);
    expect(cues[1]).toEqual({ tick: 10, kind: 'forced_move', sequenceIds: [1114] });
  });

  it("marks a stumble's sequence apart, so an attack playing keeps its animation", () => {
    const events = [
      { type: 'player_forced_move', eventId: 1, tick: 10, from: [0, 0], to: [1, 0], sequenceId: 1114, stumble: true },
    ] as GameEvent[];
    expect(describePlayerPrimaryEvents(events, {})).toEqual([{ tick: 10, kind: 'stumble', sequenceIds: [1114] }]);
  });

  it('starts nothing for a forced move without a sequence', () => {
    const events = [{ type: 'player_forced_move', eventId: 1, tick: 10, from: [0, 0], to: [1, 0] }] as GameEvent[];
    expect(describePlayerPrimaryEvents(events, {})).toEqual([]);
  });
});

describe('player graphic cues', () => {
  const shock = { type: 'player_graphic_applied', eventId: 1, tick: 10, spotAnimId: 560, sequenceId: 3170 } as const;

  it("plays a graphic's sequence, gated as a flinch is, and before the same tick's attack", () => {
    const attack = {
      type: 'attack_started',
      eventId: 2,
      tick: 10,
      sourceId: 'player',
      targetId: 'boss',
      style: 'range',
      attackKind: 'range_arrow',
      weaponId: 34681,
    } as const;
    const cues = describePlayerPrimaryEvents([shock, attack] as GameEvent[], { weapon: 34681 });
    expect(cues.map((cue) => cue.kind)).toEqual(['graphic', 'attack']);
    expect(cues[0]).toEqual({ tick: 10, kind: 'graphic', sequenceIds: [3170] });
    const sequence = { forcedPriority: 5, frameLengths: [10, 10] } as AnimationSequence;
    expect(playerPrimarySpec(sequence, 'graphic')).toMatchObject({ priority: 5, duration: 20, replaces: false });
  });

  it('starts nothing for a graphic without a sequence', () => {
    const events = [{ type: 'player_graphic_applied', eventId: 1, tick: 10, spotAnimId: 436 }] as GameEvent[];
    expect(describePlayerPrimaryEvents(events, {})).toEqual([]);
  });
});
