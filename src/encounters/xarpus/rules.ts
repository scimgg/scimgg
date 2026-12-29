import type { ActorId } from '../../core/actors/types';
import {
  XARPUS_DIRECT_SPLASH_DAMAGE,
  XARPUS_DIRECT_SPLASH_ON_POOL_DAMAGE,
  XARPUS_FIRST_SPIT,
  XARPUS_SPIT_INTERVAL,
  XARPUS_SPLASH_DAMAGE,
  XARPUS_SPLASH_ON_POOL_DAMAGE,
} from './constants';

/** The rules of his that a player can count along with: the fight resolves by them and its partners plan by them. */

/** Whether he aims on `tick`, having got up on `roseOn`. He spits on the next. */
export function isAimTick(tick: number, roseOn: number): boolean {
  const since = tick - (roseOn + XARPUS_FIRST_SPIT - 1);
  return since >= 0 && since % XARPUS_SPIT_INTERVAL === 0;
}

/** Ticks a spit at a tile `distance` from his centre is in the air, when it is not late. */
export const spitFlight = (distance: number): number => Math.max(2, distance - 1);

/** The same for a splatter to a tile `distance` from where the spit landed. */
export const splatterFlight = (distance: number): number => distance + 1;

/** A landing spit throws one or two. */
export const XARPUS_MOST_SPLATTERS = 2;

/**
 * Whom he spits at from place `turn` of the party's `order` on: the first is the target, the next are who its splatters
 * go to. He passes over anyone he cannot aim at, who keep their places (docs/encounters/xarpus-facts-spec.md).
 */
export function playersInTurn(
  order: readonly ActorId[],
  turn: number,
  canAimAt: (id: ActorId) => boolean,
): readonly ActorId[] {
  return [...order.slice(turn), ...order.slice(0, turn)].filter(canAimAt);
}

/** The place that has the next turn after a spit at `target`. */
export const turnAfter = (order: readonly ActorId[], target: ActorId): number =>
  (order.indexOf(target) + 1) % order.length;

/** What acid does to a player `distance` tiles from where it lands, or null out of its reach. */
export function splashDamage(distance: number, onPool: boolean): readonly [number, number] | null {
  if (distance > 1) return null;
  if (distance === 0) return onPool ? XARPUS_DIRECT_SPLASH_ON_POOL_DAMAGE : XARPUS_DIRECT_SPLASH_DAMAGE;
  return onPool ? XARPUS_SPLASH_ON_POOL_DAMAGE : XARPUS_SPLASH_DAMAGE;
}
