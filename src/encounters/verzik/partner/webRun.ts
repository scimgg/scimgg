import { type PartnerNpc, sameTile, type Tile } from '../../../core/partners/view';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { VERZIK_WEB_ANCHOR } from '../constants';
import { WEB_SPIN } from '../hazards';
import { at, distance, distanceToHer } from './steps';
import type { VerzikPartnerView } from './view';

/**
 * How a team runs the webs: clockwise round her from the south, everyone on the same tile on every tick, with a swing
 * every five from the middle of a side. A web lies for 14 ticks and a lap takes 20, so what falls behind the team is
 * gone when it comes round again: but only if nobody is behind it. It goes by her spin alone, whatever the user does
 * (facts spec, Webs and yellow pools; Phase 3 attacks on a team).
 */

/** Where the team is after each tick of a lap, starting from one a swing in the south was made on. */
const LAP: readonly Tile[] = [
  ...([
    [32, 20],
    [30, 20],
    [28, 20],
    [28, 22],
    [28, 24],
  ] as const), // west
  ...([
    [28, 24],
    [28, 26],
    [28, 28],
    [30, 28],
    [32, 28],
  ] as const), // north
  ...([
    [32, 28],
    [34, 28],
    [36, 28],
    [36, 26],
    [36, 24],
  ] as const), // east
  ...([
    [36, 24],
    [36, 22],
    [36, 20],
    [34, 20],
    [32, 20],
  ] as const), // south
];
const SWING_EVERY = 5;
/** From the middle of a side of her to the middle of the next. */
const ONE_SIDE = 4;
/** Ticks from the first swing until they run: the swing's own tick and the one after it. */
const WAITS = 1;

/** The team's tile after `tick`, her spin starting on `from`: in the south until then, and in the north once it is over. */
export function runTile(from: number, tick: number): Tile {
  const lapped = Math.min(tick - from, WEB_SPIN) - WAITS;
  return LAP[Math.max(0, lapped) % LAP.length];
}

/** From a tile, anything thrown at whoever stands there lands within this many. */
const WEB_REACH = 3;
/** A web thrown on a tick can lie where it lands for this many more: its flight, and its 14 ticks. */
const WEB_LASTS = 16;
/** By then the team has passed whatever is thrown at it. */
const PASSED = 3;
const IN_THE_WAY = 10;
const SWING_LOST = 5;

/**
 * How far a tile is from where the team is after `tick`, and much worse where a web thrown at this partner would still
 * lie as the team comes by. So whoever is out of step does not trail behind: it keeps clear and joins as they pass.
 * Being within `reach` of the team is as good as being there.
 */
export function offRun(from: number, tile: Tile, tick: number, reach: number): number {
  const team = runTile(from, tick);
  let sum = Math.max(0, distance(tile, team) - reach);
  // A tornado can keep it off the tile for a while, but not when the team swings: it stands there as that tick begins.
  if (!sameTile(tile, team) && (runSwings(from, tick) || runSwings(from, tick + 1))) sum += SWING_LOST;
  if (tick < from) return sum;
  for (let later = tick + PASSED; later < Math.min(tick + WEB_LASTS, from + WEB_SPIN); later++) {
    if (distance(tile, runTile(from, later)) <= WEB_REACH) {
      sum += IN_THE_WAY;
      break;
    }
  }
  return sum;
}

/** Whether the team swings at her on `tick`. */
function runSwings(from: number, tick: number): boolean {
  const since = tick - from;
  return since === 0 || (since > WAITS && since < WEB_SPIN && (since - WAITS) % SWING_EVERY === 0);
}

/** The first tick from `tick` on that the team swings on. */
function nextRunSwing(from: number, tick: number): number {
  let on = Math.max(from, tick);
  while (on < from + WEB_SPIN && !runSwings(from, on)) on += 1;
  return on;
}

/**
 * The tick her spin starts on, once this partner is off to the south for it or on the run; null while it has time for a
 * swing first, and be there with its weapon ready again by the soonest she can start.
 */
export function webRunFrom({ spin, self, tick, openFrom }: VerzikPartnerView): number | null {
  if (spin === null) return null;
  const swing = Math.max(tick + 1, self.nextAttackTick);
  const back = Math.ceil(distance(self.tile, LAP[0]) / 2) + 1;
  const first = openFrom <= tick + 1 && swing + Math.max(SWING_EVERY, back) <= spin.soonest;
  return first && tick < spin.soonest ? null : spin.from;
}

/**
 * Whether to swing at her on the next tick: on the team's ticks and from its tile, or not at all. Somebody out of step
 * skips it and catches up. With a web on that tile the team swings from another on the same side.
 */
export function swingsOnRun({ self, tick, webs }: VerzikPartnerView, from: number): boolean {
  if (!runSwings(from, tick + 1) || self.nextAttackTick > tick + 1) return false;
  const middle = runTile(from, tick);
  if (sameTile(self.tile, middle)) return true;
  const webbed = webs.some((web) => sameTile(web.tile, middle) && web.from <= tick && web.until > tick);
  return webbed && distance(self.tile, middle) < ONE_SIDE && distanceToHer(at(self.tile), VERZIK_WEB_ANCHOR) === 1;
}

/**
 * The web on someone this partner is the one to free: the nearest does it. On the web run it goes back only for someone
 * it can stand beside by the team's next swing, and strikes the web in place of her. That costs it two swings, waiting
 * for the team to come round again, and spares the other the snap and at least as many swings.
 */
export function webToBreak(view: VerzikPartnerView, run: number | null): PartnerNpc | null {
  const { stuck, party, self, npcs, flying, tick } = view;
  const strikes = run === null ? tick + 1 : nextRunSwing(run, tick + 1);
  let helpers = [self, ...party].filter(
    ({ id, alive }) => alive && id !== PLAYER_ACTOR_ID && !stuck.some((held) => held.id === id),
  );
  // Whoever dies ends the attempt for a user, so they are freed first.
  const held = [...stuck].sort((a, b) => Number(b.id === PLAYER_ACTOR_ID) - Number(a.id === PLAYER_ACTOR_ID));
  for (const { tile, until } of held) {
    // The one that holds them is the oldest on the tile. What is made on the next tick lands on the one after.
    const web = npcs.find((npc) => npc.archetype === 'Web' && npc.clickable && sameTile(npc.tile, tile));
    if (web === undefined || until <= strikes + 1 || flying.some(({ targetId }) => targetId === web.id)) continue;
    const [helper] = [...helpers].sort(
      (a, b) => distance(a.tile, tile) - distance(b.tile, tile) || (a.id < b.id ? -1 : 1),
    );
    if (helper?.id === self.id) {
      const steps = Math.abs(self.tile[0] - tile[0]) + Math.abs(self.tile[1] - tile[1]) - 1;
      // One step away it finishes what it came for, however long a web in its way has held it up.
      const inTime = distance(self.tile, tile) <= ONE_SIDE && steps <= 2 * Math.max(1, strikes - 1 - tick);
      return run === null || inTime ? web : null;
    }
    helpers = helpers.filter(({ id }) => id !== helper?.id);
  }
  return null;
}
