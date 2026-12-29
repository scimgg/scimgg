import type { ActorId } from '../../../core/actors/types';
import type { Tile } from '../../../core/partners/view';
import { VERZIK_FOOTPRINT, VERZIK_PHASE_TWO_CENTER } from '../constants';
import { distance } from './steps';

/**
 * Who stands where: a side of her in Phase 2, a pool in Phase 3. Every partner sees the same room and works out the
 * same answer. The user is never asked for anything: they are taken to be where they are, and the partners share out
 * what is left.
 */

export type Side = 'east' | 'west' | 'south' | 'north';

export interface Standing {
  readonly id: ActorId;
  readonly tile: Tile;
}

const [CENTER_X, CENTER_Y] = VERZIK_PHASE_TWO_CENTER;
const OPPOSITE: Readonly<Record<Side, Side>> = { east: 'west', west: 'east', south: 'north', north: 'south' };
/**
 * Sides for each party size, from the Wiki's strategy page (oldid=15434605, Phase 2): "5-Scale: two go east, two go
 * west, one goes south", four without the south, "Trios: one goes south, one east, and one west". A duo's bolt ends in
 * her when they face each other.
 */
const FORMATIONS: Readonly<Record<number, readonly Side[]>> = {
  1: ['east'],
  2: ['east', 'west'],
  3: ['east', 'west', 'south'],
  4: ['east', 'west', 'east', 'west'],
  5: ['east', 'west', 'south', 'east', 'west'],
};

/** From her middle to the tile a player waits on: out of a bounce's reach, a step from the next swing. */
const OUT = Math.floor(VERZIK_FOOTPRINT.size / 2) + 2;

/** A place on `side`, `along` it from her middle. */
function placeOn(side: Side, along: number): Tile {
  switch (side) {
    case 'east':
      return [CENTER_X + OUT, CENTER_Y + along];
    case 'west':
      return [CENTER_X - OUT, CENTER_Y + along];
    case 'south':
      return [CENTER_X + along, CENTER_Y - OUT];
    case 'north':
      return [CENTER_X + along, CENTER_Y + OUT];
  }
}

/** The side of her `tile` is on. `last` is kept until another is clearly nearer. */
export function sideOf([x, y]: Tile, last?: Side): Side {
  const [dx, dy] = [x - CENTER_X, y - CENTER_Y];
  const towards: Readonly<Record<Side, number>> = { east: dx, west: -dx, south: -dy, north: dy };
  const best = (Object.keys(towards) as Side[]).reduce((a, b) => (towards[b] > towards[a] ? b : a));
  return last !== undefined && towards[best] - towards[last] <= 2 ? last : best;
}

/** The sides left for the partners once `userSide` is taken. */
function sidesFor(players: number, userSide: Side | null): readonly Side[] {
  const all = [...(FORMATIONS[players] ?? FORMATIONS[5])];
  if (userSide === null) return all;
  if (players === 2) return [OPPOSITE[userSide]];
  const taken = all.indexOf(userSide);
  // North of her there is no place in any of them: the south one is what goes unfilled.
  all.splice(taken === -1 ? Math.max(0, all.indexOf('south')) : taken, 1);
  return all;
}

export interface Place {
  readonly side: Side;
  readonly tile: Tile;
}

/** Each partner's place, near where it already is and on the side it had if that is still wanted. */
export function placesFor(
  partners: readonly Standing[],
  user: Standing | null,
  userSide: Side | null,
  before: ReadonlyMap<ActorId, Side>,
): ReadonlyMap<ActorId, Place> {
  const sides = sidesFor(partners.length + (user === null ? 0 : 1), userSide);
  const cost = ({ id, tile }: Standing, side: Side): number =>
    (before.get(id) === side ? 0 : 10) + distance(tile, placeOn(side, 0));
  const chosen = cheapest(partners, sides, cost);
  const places = new Map<ActorId, Place>();
  for (const [index, { id }] of partners.entries()) {
    const side = chosen[index];
    if (side === undefined) continue;
    const sharing = partners.filter((_, other) => chosen[other] === side);
    const mine = sharing.findIndex((partner) => partner.id === id);
    // Two tiles apart, so that no blood spell reaches both.
    let along = sharing.length > 1 ? (mine === 0 ? 1 : -1) : 0;
    if (user !== null && userSide === side) {
      const theirs = side === 'east' || side === 'west' ? user.tile[1] - CENTER_Y : user.tile[0] - CENTER_X;
      along = theirs > 0 ? -1 : 1;
    }
    places.set(id, { side, tile: placeOn(side, along) });
  }
  return places;
}

/**
 * Whose Red is which: that of the side each has. Whoever is on neither keeps to the one they have attacked, or goes
 * where there are fewest, then to the nearer. `players` holds the user first: they choose before the partners do.
 */
export function redsFor(
  reds: readonly (Standing & { readonly attackedBy: readonly ActorId[] })[],
  players: readonly (Standing & { readonly side: Side })[],
): ReadonlyMap<ActorId, readonly ActorId[]> {
  const sided = reds.map((red) => ({
    ...red,
    // One wanders, but never across the middle.
    side: red.tile[0] < CENTER_X ? ('west' as const) : ('east' as const),
    owners: [] as ActorId[],
  }));
  const between: (typeof players)[number][] = [];
  for (const player of players) {
    const theirs = sided.find(({ side }) => side === player.side);
    if (theirs === undefined) between.push(player);
    else theirs.owners.push(player.id);
  }
  for (const { id, tile } of between) {
    const [first] = [...sided].sort(
      (a, b) =>
        Number(b.attackedBy.includes(id)) - Number(a.attackedBy.includes(id)) ||
        a.owners.length - b.owners.length ||
        distance(placeOn(a.side, 0), tile) - distance(placeOn(b.side, 0), tile),
    );
    first?.owners.push(id);
  }
  return new Map(sided.map(({ id, owners }) => [id, owners]));
}

/**
 * Whose pool is which. The one nearest the user is theirs, whichever that turns out to be; the partners share out the
 * rest so that the furthest has the least to walk.
 */
export function poolsFor(
  pools: readonly Tile[],
  partners: readonly Standing[],
  user: Standing | null,
): ReadonlyMap<ActorId, Tile> {
  const nearestTo = (tile: Tile) => pools.reduce((a, b) => (distance(b, tile) < distance(a, tile) ? b : a));
  const theirs = user === null || pools.length <= partners.length ? null : nearestTo(user.tile);
  const left = pools.filter((pool) => pool !== theirs);
  // Squared, so that one long walk counts for more than two short ones.
  const chosen = cheapest(partners, left, ({ tile }, pool) => distance(tile, pool) ** 2);
  const shared = new Map<ActorId, Tile>();
  for (const [index, { id }] of partners.entries()) if (chosen[index] !== undefined) shared.set(id, chosen[index]);
  if (user !== null && theirs !== null) shared.set(user.id, theirs);
  return shared;
}

/** One of `things` for each of `people`, at the least cost in all; the first found among equals. At most five of either. */
function cheapest<P, T>(
  people: readonly P[],
  things: readonly T[],
  cost: (person: P, thing: T) => number,
): readonly (T | undefined)[] {
  let best: readonly (T | undefined)[] = [];
  let least = Number.POSITIVE_INFINITY;
  const choose = (chosen: readonly (T | undefined)[], left: readonly T[], spent: number): void => {
    if (spent >= least) return;
    if (chosen.length === people.length) {
      best = chosen;
      least = spent;
      return;
    }
    if (left.length === 0) {
      choose([...chosen, undefined], left, spent);
      return;
    }
    for (const [index, thing] of left.entries()) {
      const others = left.filter((_, other) => other !== index);
      choose([...chosen, thing], others, spent + cost(people[chosen.length], thing));
    }
  };
  choose([], things, 0);
  return best;
}
