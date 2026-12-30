import { describe, expect, it } from 'vitest';
import type { Coordinate } from '../../../types/simulation';
import {
  isInOlmFov,
  isOlmMainFloorTile,
  lateralOffset,
  OLM_ARENA_PLAYER_START,
  OLM_EAST_ALCOVE,
  OLM_PLAYER_START,
  OLM_WEST_ALCOVE,
  type OlmHeadDirection,
  type OlmSide,
} from '../constants';
import { decideOlmHead, type OlmHeadBeat, type OlmHeadDecision } from '../headTurning';

const DIRECTIONS = ['LEFT', 'MIDDLE', 'RIGHT'] as const;
const never = (): number => {
  throw new Error('a roll was drawn');
};

/** East: north of the centre row is his left. */
const at = (s: number): Coordinate => [33, 44 - s];
const decide = (players: readonly number[], beat: Partial<OlmHeadBeat> = {}, random: () => number = never) =>
  decideOlmHead(
    {
      side: 'east',
      direction: 'MIDDLE',
      players: players.map(at),
      attackDue: false,
      handDamage: { left: 0, right: 0 },
      solo: players.length === 1,
      ...beat,
    },
    random,
  );
const turn = (to: OlmHeadDirection): OlmHeadDecision => ({ kind: 'turn', to });

/** The rule the simulator had for one player, case by case, as the recorded solo fights settled it. */
function soloRule(
  side: OlmSide,
  from: OlmHeadDirection,
  tile: Coordinate,
  attackDue: boolean,
  leftHit: boolean,
  rightHit: boolean,
): OlmHeadDecision {
  const s = lateralOffset(side, tile[1]);
  const middleSees = isInOlmFov('MIDDLE', side, tile);
  if (!isInOlmFov(from, side, tile)) {
    if (from === 'MIDDLE' || !middleSees) return turn(s < 0 ? 'LEFT' : 'RIGHT');
    if (from === 'RIGHT' && leftHit) return turn('LEFT');
    if (from === 'LEFT' && rightHit) return turn('RIGHT');
    return turn('MIDDLE');
  }
  if (attackDue) return { kind: 'attack' };
  if (from === 'MIDDLE') {
    if (leftHit && s <= 0) return turn('LEFT');
    if (rightHit && s >= 0) return turn('RIGHT');
  } else if (from === 'RIGHT') {
    if (leftHit && s === 0) return turn('LEFT');
    if (!rightHit && middleSees) return turn('MIDDLE');
  } else {
    if (rightHit && s === 0) return turn('RIGHT');
    if (!leftHit && middleSees) return turn('MIDDLE');
  }
  return { kind: 'stay' };
}

describe('where the head turns', () => {
  it('is the solo rule for one player, on every tile and in every state', () => {
    const tiles: Coordinate[] = [OLM_WEST_ALCOVE, OLM_EAST_ALCOVE, OLM_PLAYER_START, OLM_ARENA_PLAYER_START];
    for (let x = 28; x <= 37; x++) {
      for (let y = 34; y <= 52; y++) if (isOlmMainFloorTile(x, y)) tiles.push([x, y]);
    }
    for (const side of ['east', 'west'] as const) {
      for (const direction of DIRECTIONS) {
        for (const tile of tiles) {
          for (const attackDue of [true, false]) {
            // The amounts never matter to one player.
            for (const [left, right] of [
              [0, 0],
              [9, 0],
              [0, 9],
              [9, 1],
              [1, 9],
            ]) {
              const beat = { side, direction, players: [tile], attackDue, handDamage: { left, right }, solo: true };
              expect(decideOlmHead(beat, never), JSON.stringify(beat)).toEqual(
                soloRule(side, direction, tile, attackDue, left > 0, right > 0),
              );
            }
          }
        }
      }
    }
  });

  it('attacks on an auto while he sees anyone, and turns only when he sees no one', () => {
    expect(decide([-7, 7, 7], { direction: 'LEFT', attackDue: true })).toEqual({ kind: 'attack' });
    expect(decide([6, 7], { direction: 'LEFT', attackDue: true })).toEqual(turn('RIGHT'));
    expect(decide([-7, 7, 7], { direction: 'LEFT' })).toEqual(turn('RIGHT'));
  });

  it('faces whoever are most, hands hit or not', () => {
    const handDamage = { left: 40, right: 0 };
    expect(decide([2, 5, 7], { handDamage })).toEqual(turn('RIGHT'));
    expect(decide([-5, 5, -1], { direction: 'LEFT', handDamage })).toEqual(turn('MIDDLE'));
    expect(decide([-8, -7, 3], { direction: 'LEFT' })).toEqual({ kind: 'stay' });
  });

  it('breaks a tie by the hands hit, on the tied sides only', () => {
    // All three directions see both.
    expect(decide([0, 0], { handDamage: { left: 3, right: 0 } })).toEqual(turn('LEFT'));
    expect(decide([0, 0], { handDamage: { left: 0, right: 3 } })).toEqual(turn('RIGHT'));
    expect(decide([0, 0], { handDamage: { left: 30, right: 31 } })).toEqual(turn('RIGHT'));
    expect(decide([0, 0], { direction: 'LEFT', handDamage: { left: 32, right: 31 } })).toEqual({ kind: 'stay' });
    expect(decide([0, 0], { direction: 'LEFT' })).toEqual(turn('MIDDLE'));
    // The left and the middle see both of these, the right neither.
    expect(decide([-2, -4], { handDamage: { left: 0, right: 50 } })).toEqual({ kind: 'stay' });
    expect(decide([-2, -4], { handDamage: { left: 1, right: 50 } })).toEqual(turn('LEFT'));
  });

  it('flips a coin between two sides that see more than the middle does, with no hand hit', () => {
    expect(decide([-7, 7], {}, () => 0.49)).toEqual(turn('LEFT'));
    expect(decide([-7, 7], {}, () => 0.5)).toEqual(turn('RIGHT'));
    expect(decide([-7, 7], { handDamage: { left: 0, right: 5 } })).toEqual(turn('RIGHT'));
  });

  it('looks at those in the room before those still outside it', () => {
    expect(decide([-7, 13, 13])).toEqual(turn('LEFT'));
  });
});
