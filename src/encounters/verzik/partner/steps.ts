import type { NpcActor } from '../../../core/actors/NpcActor';
import type { ActorId } from '../../../core/actors/types';
import { getCollisionMap, getWalkableTiles } from '../../../core/constants';
import type { NpcMovementRequest } from '../../../core/encounters/types';
import { standardNpcCombatMove } from '../../../core/npcCombatMovement';
import { sameTile, type Tile } from '../../../core/partners/view';
import { WorldState } from '../../../core/WorldState';
import { createVerzikNpc, footprintDistance } from '../../../npcs/verzik/actors';
import {
  chaseVerzikNylocasTarget,
  touchesVerzikNylocas,
  VERZIK_NYLOCAS_FUSE_AGE,
  VERZIK_NYLOCAS_FUSE_TICKS,
  VERZIK_NYLOCAS_TIMEOUT_AGE,
} from '../../../npcs/verzik/nylocas';
import type { Coordinate } from '../../../types/simulation';
import { VERZIK_PHASE_THREE_ID, VERZIK_PHASE_THREE_NPC_ID, VERZIK_PHASE_THREE_SIZE } from '../constants';
import { moveTornado } from '../hazards';

/** Whatever chases a player, and where it steps next, by the fight's own rules. */

/** Read by index: a search asks this too often to take each tile apart as a list. */
export const distance = (a: Tile, b: Tile): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
export const at = (tile: Tile): Coordinate => [tile[0], tile[1]];
export const NYLOCAS_SIZE = 2;
/** One whole number for each tile of her room. */
export const tileNumber = (tile: Tile): number => tile[0] * 64 + tile[1];

type Step = (from: Tile, to: Tile) => Tile;

/** Remembers each answer for as long as the floor stays the same: a search asks for the same few many times over. */
function remembered(step: (from: Coordinate, to: Coordinate) => readonly NpcMovementRequest[]): Step {
  const known = new Map<number, Tile>();
  let floor: unknown;
  return (from, to) => {
    const now = getWalkableTiles() ?? getCollisionMap();
    if (now !== floor) known.clear();
    floor = now;
    const key = tileNumber(from) * 4096 + tileNumber(to);
    let next = known.get(key);
    if (next === undefined) {
      next = step(at(from), at(to))[0]?.path[0] ?? from;
      known.set(key, next);
    }
    return next;
  };
}

export const tornadoStep: Step = remembered((position, to) => moveTornado({ id: 'tornado', position, size: 1 }, to));

export const nylocasStep: Step = remembered((position, to) =>
  chaseVerzikNylocasTarget({ id: 'nylocas', position, size: NYLOCAS_SIZE }, to),
);

/** Tiles from her Phase 3 footprint on `her`, 0 under it. */
export function distanceToHer(tile: Tile, her: Tile): number {
  const last = VERZIK_PHASE_THREE_SIZE - 1;
  return Math.max(her[0] - tile[0], tile[0] - her[0] - last, her[1] - tile[1], tile[1] - her[1] - last, 0);
}

/**
 * Hers in Phase 3. Over the player she chases she steps out at random, or stays if they are attacking her: taken as
 * staying.
 */
export const verzikStep: Step = remembered((from, to) => {
  const boss: NpcActor = createVerzikNpc({
    id: VERZIK_PHASE_THREE_ID,
    npcTypeId: VERZIK_PHASE_THREE_NPC_ID,
    position: from,
    size: VERZIK_PHASE_THREE_SIZE,
    hp: 1,
    tick: 0,
  });
  if (footprintDistance(boss, to) === 0) return [];
  const chasing = { ...boss, combat: { ...boss.combat, attackRange: 1, attackStyle: 'melee' as const } };
  const player = createVerzikNpc({ id: 'player', npcTypeId: 0, position: to, size: 1, hp: 1, tick: 0 });
  // Nobody can block her, so it is empty but for them.
  return standardNpcCombatMove(chasing, { tick: 1, world: new WorldState(), random: () => 0 }, player);
});

export interface Creature {
  readonly id: ActorId;
  readonly tile: Tile;
}

/** Something that runs after one player, and who that may be, from every step it has taken. */
export interface Chaser extends Creature {
  readonly after: readonly ActorId[];
  /** The first tick it steps. */
  readonly stepsFrom: number;
}
export interface NylocasSeen extends Chaser {
  readonly appeared: number;
  /** The tick it explodes, once it has stopped beside the one it was after. */
  readonly explodesOn: number | null;
}

/** The tile a Nylocas explodes on on `tick`, seen as of `now`, its player being on `target(after)` after each tick; null if it does not. */
export function blastOf(
  { tile, stepsFrom, appeared, explodesOn }: NylocasSeen,
  now: number,
  tick: number,
  target: (after: number) => Tile,
): Tile | null {
  if (explodesOn !== null) return explodesOn === tick ? tile : null;
  const lights = tick - VERZIK_NYLOCAS_FUSE_TICKS;
  const age = lights - appeared;
  if (lights <= now || age < VERZIK_NYLOCAS_FUSE_AGE || age > VERZIK_NYLOCAS_TIMEOUT_AGE) return null;
  const timesOut = age === VERZIK_NYLOCAS_TIMEOUT_AGE;
  const last = target(lights - 1);
  let on = tile;
  for (let next = now + 1; next <= lights; next++) {
    // It takes one step a tick, so most paths are told apart without following it to the end.
    if (!timesOut && distance(on, last) > lights - next + 1 + NYLOCAS_SIZE) return null;
    const to = target(next - 1);
    if (next >= stepsFrom) on = nylocasStep(on, to);
    if (next - appeared < VERZIK_NYLOCAS_FUSE_AGE) continue;
    if (touchesVerzikNylocas({ position: at(on), size: NYLOCAS_SIZE }, at(to))) return next === lights ? on : null;
  }
  return timesOut ? on : null;
}

/** Whether a tornado is on `held` as `tick` begins, having followed its player there, who was on `target(after)` after each tick. */
export function catches(
  { tile, stepsFrom }: Omit<Chaser, 'id'>,
  now: number,
  tick: number,
  held: Tile,
  target: (after: number) => Tile,
): boolean {
  let on = tile;
  for (let next = now + 1; next < tick; next++) {
    // It takes one step a tick, so most paths are told apart without following it to the end.
    if (distance(on, held) > tick - next) return false;
    const to = target(next - 1);
    if (sameTile(on, to)) return false;
    if (next >= stepsFrom) on = tornadoStep(on, to);
  }
  return sameTile(on, held);
}
