import type { Coordinate } from '../../types/simulation';
import { isInOlmFov, isOlmRowInView, lateralOffset, type OlmHeadDirection, type OlmSide } from './constants';

/**
 * Where the head turns on one of its action beats, for any number of players (great-olm-facts-spec.md). Alone
 * in the room this is the solo rule: a lone player is seen from one, two or (on the centre row) all three
 * directions, and those are the ties.
 */

/** What decides one beat of the head. */
export interface OlmHeadBeat {
  readonly side: OlmSide;
  readonly direction: OlmHeadDirection;
  /** The start-of-tick tile of everyone who counts. Not empty: with nobody there the head does nothing. */
  readonly players: readonly Readonly<Coordinate>[];
  /** An auto's own step, or a free step (NULL or SPECIAL) that makes up for one lost to a turn. */
  readonly attackDue: boolean;
  /**
   * What the hits launched at each hand since the last free step will deal; 0 for a hand not hit. The mage hand is
   * on his left, the melee hand on his right.
   */
  readonly handDamage: { readonly left: number; readonly right: number };
  /** The fight has one player, whose ties between two hit hands keep the solo result ({@link betweenHitHands}). */
  readonly solo: boolean;
}

export type OlmHeadDecision =
  | { readonly kind: 'attack' }
  | { readonly kind: 'stay' }
  /** `to` can be where he already looks, with nobody in the room itself to look at. */
  | { readonly kind: 'turn'; readonly to: OlmHeadDirection };

const DIRECTIONS: readonly OlmHeadDirection[] = ['LEFT', 'MIDDLE', 'RIGHT'];

/** `random` is drawn from only for a tie nothing else settles, which a lone player never makes. */
export function decideOlmHead(beat: OlmHeadBeat, random: () => number): OlmHeadDecision {
  const { side, direction, players, attackDue } = beat;
  const seesAnyone = players.some((tile) => isInOlmFov(direction, side, tile));
  if (attackDue && seesAnyone) return { kind: 'attack' };
  const to = facingMostPlayers(beat, random);
  return seesAnyone && to === direction ? { kind: 'stay' } : { kind: 'turn', to };
}

/** The direction that sees the most players; a tie goes to a side whose hand was hit, else to the middle. */
function facingMostPlayers(beat: OlmHeadBeat, random: () => number): OlmHeadDirection {
  const { side, players, handDamage } = beat;
  const rows = players.map(([, y]) => lateralOffset(side, y));
  const inRoom = rows.filter((_, index) => DIRECTIONS.some((to) => isInOlmFov(to, side, players[index])));
  // With everyone still south of the barrier (a practice phase jump), he faces their side of the room.
  const counted = inRoom.length > 0 ? inRoom : rows;
  const seenFrom = (to: OlmHeadDirection): number => counted.filter((row) => isOlmRowInView(to, row)).length;
  const most = Math.max(...DIRECTIONS.map(seenFrom));
  const best = DIRECTIONS.filter((to) => seenFrom(to) === most);
  if (best.length === 1) return best[0];

  const leftHit = best.includes('LEFT') && handDamage.left > 0;
  const rightHit = best.includes('RIGHT') && handDamage.right > 0;
  if (leftHit && rightHit) return betweenHitHands(beat);
  if (leftHit) return 'LEFT';
  if (rightHit) return 'RIGHT';
  if (best.includes('MIDDLE')) return 'MIDDLE';
  return random() < 0.5 ? 'LEFT' : 'RIGHT';
}

/**
 * Both tied sides' hands were hit: the one that took more damage. No recording has a lone player do it, on the
 * centre row, so solo keeps what the simulator always did, turning to the other side, or left from the middle.
 * Equal damage in a team is not recorded either and does the same (policy).
 */
function betweenHitHands({ solo, direction, handDamage: { left, right } }: OlmHeadBeat): OlmHeadDirection {
  if (!solo && left !== right) return left > right ? 'LEFT' : 'RIGHT';
  return direction === 'LEFT' ? 'RIGHT' : 'LEFT';
}
