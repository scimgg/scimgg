import { type Coordinate, type NpcSnapshot, OSRS_TICK_MS } from '../../types/simulation';
import { CATCH_UP_WALK_SPEED, calculateVisualPlayerPosition } from '../core/interpolation';
import { CLIENT_TICK_MS } from './animationTypes';

type NpcPosition = Pick<NpcSnapshot, 'position' | 'previousPosition' | 'movementPath' | 'crawlMovement'>;

/** One tick's movement, as {@link interpolateNpcPosition} reads it. */
export type NpcMove = NpcPosition;

const CYCLES_PER_TICK = OSRS_TICK_MS / CLIENT_TICK_MS;
const TILE_UNITS = 128;
/**
 * How much faster than the server's own timeline a held NPC replays its route while catching up:
 * the catch-up speed covers a walking tile in 16 cycles where a tick takes 30 (a running tick's two
 * tiles likewise), so 1.875 route cycles pass per client cycle.
 */
const CATCH_UP_ROUTE_RATE = (CATCH_UP_WALK_SPEED * CYCLES_PER_TICK) / TILE_UNITS;

/** Shared by position sampling and movement animation selection; mismatched relocations are stale. */
export function npcCrawlProgress(
  npc: Pick<NpcSnapshot, 'position' | 'crawlMovement'>,
  fraction: number,
  currentTick?: number,
): number | null {
  const crawl = npc.crawlMovement;
  if (!crawl || currentTick === undefined || npc.position[0] !== crawl.to[0] || npc.position[1] !== crawl.to[1])
    return null;
  return Math.max(0, Math.min(1, (currentTick + fraction - crawl.startTick) / 2));
}

/**
 * Where an NPC is drawn `fraction` of the way through the tick that moved it, in tile units (south-west
 * corner). A multi-step move walks its published `movementPath` with equal time per step, as the
 * player's does, so a run that turns a corner passes through the corner tile instead of cutting it.
 * Without a usable path (one step, or a teleport) it slides straight from `previousPosition` to
 * `position`.
 * Crawl metadata instead uses the snapshot's tick and a two-tick linear presentation model, even
 * when this tick's authoritative positions are equal. It does not recover exact client velocity.
 */
export function interpolateNpcPosition(npc: NpcPosition, fraction: number, currentTick?: number): [number, number] {
  const progress = npcCrawlProgress(npc, fraction, currentTick);
  if (progress !== null && npc.crawlMovement) {
    const { from, to } = npc.crawlMovement;
    return [from[0] + (to[0] - from[0]) * progress, from[1] + (to[1] - from[1]) * progress];
  }
  const { position: to, previousPosition: from, movementPath: path } = npc;
  if (from[0] === to[0] && from[1] === to[1]) return [to[0], to[1]];
  const last = path?.[path.length - 1];
  if (path && path.length > 1 && last && last[0] === to[0] && last[1] === to[1]) {
    return calculateVisualPlayerPosition(from, path, to, fraction).position;
  }
  return [from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction];
}

/**
 * A spawn animation that holds the NPC's drawn movement until it ends: the client keeps the NPC on
 * its tile while the clip plays, however far the server walks it, then catches up along the route.
 */
export interface NpcMovementHold {
  readonly spawnTick: number;
  /** Client cycle the holding clip ends. */
  readonly endCycle: number;
}

/** From this cycle on a hold has caught up whatever the route, so it never changes the drawn position. */
export function npcMovementHoldSettledCycle(hold: NpcMovementHold): number {
  return (CATCH_UP_ROUTE_RATE * hold.endCycle - hold.spawnTick * CYCLES_PER_TICK) / (CATCH_UP_ROUTE_RATE - 1);
}

export interface HeldNpcPosition {
  readonly position: [number, number];
  /** Whether the drawn NPC is walking (catching up), not standing out its hold. */
  readonly moving: boolean;
}

function samePosition(a: Coordinate, b: Coordinate): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function isMoving(move: NpcMove): boolean {
  return !samePosition(move.previousPosition, move.position);
}

/** One tile per step: anything else is a relocation the client places at once, with no route to replay. */
function isWalk(move: NpcMove): boolean {
  if (move.crawlMovement) return false;
  const steps = move.movementPath ?? [move.position];
  const last = steps[steps.length - 1];
  if (!last || !samePosition(last, move.position)) return false;
  let from = move.previousPosition;
  for (const step of steps) {
    if (Math.max(Math.abs(step[0] - from[0]), Math.abs(step[1] - from[1])) > 1) return false;
    from = step;
  }
  return true;
}

/**
 * Where an NPC under a movement hold is drawn at `cycle`, or null when the hold does not change it
 * (the NPC has not moved yet, has caught up, or its route since the spawn tick is not fully known).
 *
 * The drawn NPC replays the server route on its own clock: the clock stops where the route first
 * moves until the hold ends, then runs {@link CATCH_UP_ROUTE_RATE} times as fast until it meets the
 * server's, after which the NPC is drawn exactly where an unheld one is. `route` holds each tick's
 * movement from `hold.spawnTick` through `currentTick`; a gap, a discontinuity or a non-walking
 * relocation leaves the NPC on the server's route.
 */
export function heldNpcPosition(
  hold: NpcMovementHold,
  route: ReadonlyMap<number, NpcMove>,
  cycle: number,
  currentTick: number,
): HeldNpcPosition | null {
  if (cycle >= npcMovementHoldSettledCycle(hold) || currentTick < hold.spawnTick) return null;
  let firstMoveTick: number | undefined;
  let previous: NpcMove | undefined;
  for (let tick = hold.spawnTick; tick <= currentTick; tick++) {
    const move = route.get(tick);
    if (!move || (previous && !samePosition(previous.position, move.previousPosition))) return null;
    if (firstMoveTick === undefined && isMoving(move)) firstMoveTick = tick;
    if (firstMoveTick !== undefined && !isWalk(move)) return null;
    previous = move;
  }
  if (firstMoveTick === undefined) return null;

  const stopped = Math.min(hold.endCycle, firstMoveTick * CYCLES_PER_TICK);
  if (cycle < stopped) return null;
  const catchingUp = cycle >= hold.endCycle;
  const routeCycle = catchingUp ? stopped + (cycle - hold.endCycle) * CATCH_UP_ROUTE_RATE : stopped;
  if (catchingUp && routeCycle >= cycle) return null;
  const routeTick = Math.min(currentTick, Math.floor(routeCycle / CYCLES_PER_TICK));
  const move = route.get(routeTick);
  if (!move) return null;
  const fraction = Math.min(1, routeCycle / CYCLES_PER_TICK - routeTick);
  return {
    position: interpolateNpcPosition(move, fraction, routeTick),
    moving: catchingUp && isMoving(move),
  };
}
