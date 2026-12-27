import type { NpcActor } from '../../core/actors/NpcActor';
import { chebyshevDistanceToRect } from '../../core/combat/chebyshevDistance';
import { chebyshevDistance } from '../../core/coordinates';
import type { NpcMovementRequest } from '../../core/encounters/types';
import { canNpcTakeStep } from '../../core/npcMovementCollision';
import { footprintDistance, stepToTile } from '../../npcs/verzik/actors';
import type { Coordinate } from '../../types/simulation';
import { VERZIK_PHASE_TWO_CENTER } from './constants';

/**
 * Verzik's schedule and what her attacks do to whom: the fight resolves by these, and her simulated partners foresee by
 * them. The evidence is in the facts spec.
 */

type DamageRange = [number, number];
type Footprint = Pick<NpcActor, 'position' | 'size'>;

// Phase 2.

export const PHASE_TWO_INTERVAL = 4;
/** From the form's spawn to her first turn. */
export const PHASE_TWO_OPENING_DELAY = 3;
export const RED_INTERVAL = 44;
/** From the red summon to her next turn. */
export const RED_RECOVERY = 12;
// I:t200–211 heals on summon +10 and takes damage again at +11.
export const RED_HEALING_END_OFFSET = 11;
/** How far someone may be from her footprint for her to bounce rather than shoot (0 is under her). */
const BOUNCE_REACH = 1;
export const BOUNCE_MAX_HIT = { beside: 45, under: 82 } as const;
// A finite model consistent with the isolated 15–25 protected hits, including B:t62.
export const URNBOMB_DAMAGE: DamageRange = [30, 50];
// G:t118 shows 55 on the center. All seven adjacent exposures in A–J took 8–12.
const PURPLE_DAMAGE: readonly DamageRange[] = [
  [0, 78],
  [8, 12],
];

/** The flight of whatever she throws at `target`. */
export function phaseTwoProjectileImpactTicks(target: Coordinate): number {
  const distance = chebyshevDistance(VERZIK_PHASE_TWO_CENTER, target);
  return Math.floor((2 * Math.max(3, distance)) / 3);
}

export const canBounce = (tile: Coordinate, { position, size }: Footprint): boolean =>
  chebyshevDistanceToRect(...tile, ...position, size) <= BOUNCE_REACH;

/** What a purple projectile landing on `center` deals to someone on `tile`. */
export const purpleDamage = (center: Coordinate, tile: Coordinate): DamageRange | undefined =>
  PURPLE_DAMAGE[chebyshevDistance(center, tile)];

// Phase 3.

/** Phase 3's special rotation, one after every four basics (facts spec, Basic attacks and rotation). */
export const SPECIALS = ['nylocas', 'webs', 'yellows', 'green'] as const;
export const BASICS_BETWEEN_SPECIALS = 4;
export const BASIC_INTERVAL = 7;
export const ENRAGE_INTERVAL = 5;
export const MELEE_MAX_HIT = 63;
export const WEB_SPIN = 30;
/** From the spin to her next turn. */
export const WEB_DURATION = 40;
export const WEB_LIFETIME = 14;
export const WEB_SNAP_DAMAGE: DamageRange = [26, 55];
export const YELLOW_IMPACT = 14;
export const YELLOW_RECOVERY = 21;
// An empirical estimate (Blert.io: the 14 uncovered Normal Mode exposures from 70 HP or more lost 50–78).
export const YELLOW_DAMAGE: DamageRange = [50, 80];
export const GREEN_RECOVERY = 12;
/** The green ball's flight from her, and from one player to the next whatever the distance. */
export const GREEN_FLIGHT = 8;
export const GREEN_PASS_FLIGHT = 7;
/** It passes on to someone this close to the player it lands on. */
export const GREEN_PASS_RANGE = 2;
/** Whoever is this close to a player it passes on from takes the same hit. */
export const GREEN_SPLASH_RANGE = 1;
export const GREEN_PASS_DAMAGE: DamageRange = [6, 10];
export const greenBallDamage = (hitpointsLevel: number): number => Math.floor(hitpointsLevel * 0.75);
/** She turns to someone else once her tank has been out of her melee reach for this many ticks in a row. */
export const TANK_PATIENCE = 10;
/** A tornado's first step, in ticks after it appears: as she enrages, and in place of one that has hit. */
export const TORNADO_FIRST_STEP = { opening: 1, respawn: 2 } as const;
export const tornadoDamage = (hp: number): number => Math.max(5, Math.floor(hp / 2));

/**
 * Whether her basic can be a melee: her tank stood beside her footprint as the turn began, neither under it nor clear of
 * it, and is in cardinal contact after her step.
 */
export const canMeleeTank = (tank: Coordinate, before: Footprint, after: Footprint): boolean =>
  chebyshevDistanceToRect(...tank, ...before.position, before.size) === 1 && footprintDistance(after, tank) === 1;

/** Whether her melee, once she makes one, hits someone on `tile`: beside her, diagonals included, or under her. */
export const meleeHits = (tile: Coordinate, { position, size }: Footprint): boolean =>
  chebyshevDistanceToRect(...tile, ...position, size) <= 1;

/**
 * The unit step toward an offset under the 2:1 rule: each axis moves when it is more than half the
 * other. A:t476, t480 and t483 settle the exact 2:1 boundary for tornadoes: on it, the step takes the
 * next direction in increasing OSRS angle. Verzik's spin turns follow the same rule.
 */
export function twoToOneStep(dx: number, dy: number): [number, number] {
  const horizontal = Math.abs(dx);
  const vertical = Math.abs(dy);
  const sameSign = dx < 0 === dy < 0;
  return [
    2 * horizontal > vertical || (2 * horizontal === vertical && sameSign) ? Math.sign(dx) : 0,
    2 * vertical > horizontal || (2 * vertical === horizontal && !sameSign) ? Math.sign(dy) : 0,
  ];
}

/** A tornado's step after its owner on `target`. */
export function moveTornado(
  tornado: Pick<NpcActor, 'id' | 'position' | 'size'>,
  target: Coordinate,
): NpcMovementRequest[] {
  if (chebyshevDistance(tornado.position, target) === 0) return [];
  const [x, y] = tornado.position;
  const [stepX, stepY] = twoToOneStep(target[0] - x, target[1] - y);
  const step: Coordinate = [x + stepX, y + stepY];
  // canNpcTakeStep checks the tile's walkability along with its collision flags.
  return canNpcTakeStep(tornado.position, step, { width: 1, height: 1 })
    ? [{ npcId: tornado.id, path: [step] }]
    : stepToTile(tornado, target);
}
