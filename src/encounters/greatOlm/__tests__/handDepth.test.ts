// Mage hand and head sit one tile deeper than the Melee hand.
import { describe, expect, it } from 'vitest';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import type { Coordinate } from '../../../types/simulation';
import { createOlmTestEngine, restoreArenaGlobalsAfterEach } from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const SHADOW_GEAR: PlayerEquipment = { weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 };

function attack(side: 'east' | 'west', from: Coordinate, target: string): Coordinate {
  const engine = createOlmTestEngine(from, { olmSide: side, olmStartPhase: '1', olmAttacks: false }, 202);
  engine.setEquipment(SHADOW_GEAR);
  engine.setSelectedAttackStyleIndex(0);
  engine.setAttackTarget(target);
  for (let i = 0; i < 3; i++) engine.advanceTick(from);
  return [...engine.getState().playerPosition] as Coordinate;
}

describe('Mage hand and head one tile deeper', () => {
  const drags: [string, 'east' | 'west', Coordinate][] = [
    ['East A', 'east', [30, 39]],
    ['West a', 'west', [35, 49]],
    ['West b', 'west', [35, 47]],
    ['West c', 'west', [35, 45]],
  ];
  for (const [name, side, from] of drags) {
    it(`${name} -> Mage hand on Accurate drags (9 away)`, () => {
      expect(attack(side, from, OLM_RIGHT_CLAW_ACTOR_ID)).not.toEqual(from);
    });
  }

  it('East A -> Melee hand stays (still 8)', () => {
    expect(attack('east', [30, 39], OLM_LEFT_CLAW_ACTOR_ID)).toEqual([30, 39]);
  });

  it('East [31, 42] -> head stays (8)', () => {
    expect(attack('east', [31, 42], OLM_HEAD_ACTOR_ID)).toEqual([31, 42]);
  });
});
