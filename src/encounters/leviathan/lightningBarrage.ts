import type { Coordinate } from '../../types/simulation';
import { LEVIATHAN_CENTER, platformTiles } from './arena';

/**
 * The Lightning Barrage: a beam from its centre that turns after the player, and orbs that fall on fixed tiles
 * each time the beam turns onto one of five spokes. See docs/encounters/leviathan-policy.md#lightning-barrage.
 *
 * Directions are bearings in degrees at its centre, clockwise from north: north (+y) is 0, east (+x) 90.
 */

/** Recorded (`LEVIATHAN_LIGHTNING`): the beam shows from the 7th to the 41st tick after the wound. */
export const LIGHTNING_FIRST_BEAM_OFFSET = 7;
export const LIGHTNING_LAST_BEAM_OFFSET = 41;
/**
 * Recorded: R2's beams point in 20 directions, 18° apart and half a step off the cardinals (9°, 27°, …), and
 * move one step a tick or hold.
 */
export const LIGHTNING_BEAM_STEP_DEGREES = 18;
/** Recorded: an orb burst comes as the beam turns onto every fourth direction, 9°, 81°, 153°, 225° or 297°. */
const SPOKE_STEPS = 4;
/**
 * Fitted to R2's beam graphics: tiles within 0.5 + 0.1 per tile along of its line (open question 13), out to the
 * platform's corners. Recorded: the beam lights the corner tiles 9 out on both axes, 12.73 tiles away, in all three
 * recordings with a Lightning Barrage (2026-11-30 R2, 2026-12-01 15:03 and 15:35); a 12-tile reach left them safe.
 */
const BEAM_HALF_WIDTH = 0.5;
const BEAM_SPREAD = 0.1;
const BEAM_REACH = Math.hypot(9, 9);
/** Recorded: each beam graphic starts 2 cycles later per ring out from its centre. */
const BEAM_DELAY_CYCLES_PER_RING = 2;
/** Policy: R2's highest beam hit was 22 (18, 22, 22, 19 and 18); its one orb hit was 11 (open question 13). */
export const LIGHTNING_BEAM_MAX_HIT = 22;
export const LIGHTNING_ORB_MAX_HIT = 22;
/** Fitted: R2's 45 bursts had 1 to 9 orbs, besides one of 12 and one of 13 (open question 13). */
const MAX_ORBS = 9;
/** Recorded: every orb lands 4, 5 or 6 ticks after it launches, about as often each. */
const ORB_FLIGHT_TICKS = [4, 5, 6] as const;
/** The orb projectile as recorded in R2: packet slope, start offset and heights, from its centre. */
export const LIGHTNING_ORB_PROJECTILE = { slope: 3, startOffset: 200, startHeight: 800, endHeight: 0 } as const;

/** Recorded: the only 28 tiles R2's 234 orbs landed on, none of them a bite tile. */
export const LIGHTNING_ORB_TILES: readonly Coordinate[] = [
  [27, 32],
  [27, 33],
  [27, 34],
  [27, 35],
  [27, 37],
  [27, 39],
  [27, 41],
  [28, 30],
  [29, 42],
  [30, 30],
  [30, 42],
  [31, 29],
  [31, 42],
  [32, 42],
  [33, 30],
  [33, 42],
  [33, 43],
  [34, 30],
  [35, 42],
  [36, 29],
  [36, 42],
  [37, 30],
  [38, 42],
  [39, 33],
  [39, 35],
  [39, 38],
  [39, 39],
  [39, 41],
];

/** The tiles the beam can light: the platform, and the pool it rises from (x 29–37, y 32–40). */
const BEAM_AREA: readonly Coordinate[] = (() => {
  const tiles = platformTiles();
  for (let x = 29; x <= 37; x++) for (let y = 32; y <= 40; y++) tiles.add(`${x},${y}`);
  return [...tiles].map((tile) => tile.split(',').map(Number) as [number, number]);
})();

function normalize(bearing: number): number {
  return ((bearing % 360) + 360) % 360;
}

export function bearingTo([x, y]: Coordinate): number {
  return normalize((Math.atan2(x - LEVIATHAN_CENTER[0], y - LEVIATHAN_CENTER[1]) * 180) / Math.PI);
}

/**
 * The beam's first direction, from the bearing the Leviathan faces as it spins up (`spinFacing`): the beam direction
 * at or anticlockwise of that bearing less half a step. Recorded (11 barrages in 5 recordings, 2026-11-30 and
 * 2026-12-01): every first beam, e.g. facing 11° gave 351°, 45° gave 27° and 129° gave 117°.
 */
export function firstBeamBearing(facingBearing: number): number {
  const steps = Math.floor((facingBearing - LIGHTNING_BEAM_STEP_DEGREES) / LIGHTNING_BEAM_STEP_DEGREES);
  return normalize(LIGHTNING_BEAM_STEP_DEGREES / 2 + steps * LIGHTNING_BEAM_STEP_DEGREES);
}

/**
 * The bearing the Leviathan faces from its spin start until the beam shows: the player's tile as the spin starts.
 * Recorded: its orientation turned on the spin-start tick and held to the first beam, in all 11 barrages.
 */
export const LIGHTNING_SPIN_FACING_OFFSET = 3;

/**
 * One tick's turn: a step towards `target`, unless it lies less than half a step away. Recorded: R2's beam held
 * twice within half a step, and stepped on the one exact half step.
 */
export function turnBeam(bearing: number, target: Coordinate): number {
  const towards = ((bearingTo(target) - bearing + 540) % 360) - 180;
  if (Math.abs(towards) < LIGHTNING_BEAM_STEP_DEGREES / 2) return bearing;
  return normalize(bearing + Math.sign(towards) * LIGHTNING_BEAM_STEP_DEGREES);
}

/** Whether `bearing` is one of the five spokes an orb burst comes on. */
export function isBeamSpoke(bearing: number): boolean {
  const step = Math.round((bearing - LIGHTNING_BEAM_STEP_DEGREES / 2) / LIGHTNING_BEAM_STEP_DEGREES);
  return ((step % SPOKE_STEPS) + SPOKE_STEPS) % SPOKE_STEPS === 0;
}

export function beamRing([x, y]: Coordinate): number {
  return Math.max(Math.abs(x - LEVIATHAN_CENTER[0]), Math.abs(y - LEVIATHAN_CENTER[1]));
}

export function beamDelayCycles(tile: Coordinate): number {
  return BEAM_DELAY_CYCLES_PER_RING * beamRing(tile);
}

/** The tiles the beam pointing at `bearing` lights, nearest first. */
export function beamTiles(bearing: number): Coordinate[] {
  const radians = (bearing * Math.PI) / 180;
  const [ux, uy] = [Math.sin(radians), Math.cos(radians)];
  return BEAM_AREA.filter(([x, y]) => {
    const [dx, dy] = [x - LEVIATHAN_CENTER[0], y - LEVIATHAN_CENTER[1]];
    const along = dx * ux + dy * uy;
    if (along < 0 || Math.hypot(dx, dy) > BEAM_REACH) return false;
    return Math.abs(dx * uy - dy * ux) <= BEAM_HALF_WIDTH + BEAM_SPREAD * along;
  }).sort((a, b) => beamRing(a) - beamRing(b));
}

export interface LightningOrb {
  readonly tile: Coordinate;
  readonly flightTicks: number;
}

/**
 * A burst: 1 to `MAX_ORBS` orbs on distinct orb tiles, each with its own flight (Fitted counts, Recorded tiles).
 * Drawing each tile uniformly from the 28 recorded orb tiles is Policy (open question 13).
 */
export function drawOrbBurst(random: () => number): LightningOrb[] {
  const open = [...LIGHTNING_ORB_TILES];
  const count = 1 + Math.floor(random() * MAX_ORBS);
  const orbs: LightningOrb[] = [];
  for (let i = 0; i < count; i++) {
    const [tile] = open.splice(Math.floor(random() * open.length), 1);
    orbs.push({ tile, flightTicks: ORB_FLIGHT_TICKS[Math.floor(random() * ORB_FLIGHT_TICKS.length)] });
  }
  return orbs;
}

/**
 * Recorded: the orb's packet starts 20 cycles per tick of flight past 3 and arrives on its landing tick, and the
 * 1446 marker on the target tile starts 30 cycles per tick past 3.
 */
export function orbCycles(flightTicks: number) {
  return {
    startDelayCycles: 20 * (flightTicks - 3),
    endDelayCycles: 30 * flightTicks,
    markerDelayCycles: 30 * (flightTicks - 3),
  };
}
