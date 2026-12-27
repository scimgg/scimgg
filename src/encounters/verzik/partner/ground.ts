import type { ActorId } from '../../../core/actors/types';
import { isInAttackRange, isUnderNpc } from '../../../core/combat/distance';
import { playerMoveToNpc } from '../../../core/movement';
import { LOOK_AHEAD_TICKS, type MovementPlan, type TileOutcome, type Trail } from '../../../core/partners/movement';
import { type PartnerNpc, type PartnerSelf, sameTile, type Tile } from '../../../core/partners/view';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { verzikNylocasBlastDamage } from '../../../npcs/verzik/nylocas';
import {
  VERZIK_FOOTPRINT,
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_POSITION,
  VERZIK_PHASE_THREE_SIZE,
  VERZIK_TRANSITION_ID,
  VERZIK_WEB_ANCHOR,
} from '../constants';
import {
  BOUNCE_MAX_HIT,
  canBounce,
  canMeleeTank,
  GREEN_PASS_DAMAGE,
  GREEN_PASS_RANGE,
  greenBallDamage,
  MELEE_MAX_HIT,
  phaseTwoProjectileImpactTicks,
  purpleDamage,
  tornadoDamage,
  URNBOMB_DAMAGE,
  WEB_SNAP_DAMAGE,
  YELLOW_DAMAGE,
} from '../hazards';
import {
  at,
  blastOf,
  catches,
  distance,
  distanceToHer,
  NYLOCAS_SIZE,
  nylocasStep,
  tileNumber,
  verzikStep,
} from './steps';
import type { VerzikPartnerView } from './view';
import { offRun, webRunFrom, webToBreak } from './webRun';

/** What each tile does to a player who holds it as a tick begins, by the fight's own rules (`hazards.ts`). */

const UNDER_HER = {
  minX: VERZIK_WEB_ANCHOR[0],
  minY: VERZIK_WEB_ANCHOR[1],
  maxX: VERZIK_WEB_ANCHOR[0] + VERZIK_PHASE_THREE_SIZE - 1,
  maxY: VERZIK_WEB_ANCHOR[1] + VERZIK_PHASE_THREE_SIZE - 1,
};
const herAt = (tile: Tile) => ({ position: at(tile), size: VERZIK_PHASE_THREE_SIZE });
/** From a player with a Nylocas on their heels to anyone its blast must not reach: three tiles from its two. */
const BLAST_ROOM = 6;
/** The shortest any volley of hers is in the air: an urnbomb still to be thrown can land then. */
const SOONEST_URN = phaseTwoProjectileImpactTicks(at([VERZIK_FOOTPRINT.position[0], VERZIK_FOOTPRINT.position[1]]));

/** Adds up what a tick does. */
class Toll {
  hits = 0;
  maxDamage = 0;
  missed = 0;
  hit(damage: number): void {
    this.hits += 1;
    this.maxDamage += damage;
  }
  get outcome(): TileOutcome | null {
    const { hits, maxDamage, missed } = this;
    return hits === 0 && missed === 0 ? null : { hits, maxDamage, missed };
  }
}

/**
 * Tiles from her in Phase 3. Her tank waits a step from its next swing and out of her reach. Everyone else stays beside
 * her and trusts the tank: she melees when she can reach them, and then hits everyone there.
 */
const WAITS_AT = { tank: 2, others: 1 } as const;

/** Tiles ahead of its own tornado, which takes one a tick, that let it stop for a swing. */
const TORNADO_LEAD = 2;

export function verzikGround(view: VerzikPartnerView): MovementPlan {
  const { self, tick: now, party, form, her, turns, tank, webs, spin, yellows, ball, tornadoes, nylocas, place } = view;
  const others = party.filter(({ alive }) => alive);
  const tileOf = (id: ActorId): Tile | undefined =>
    id === self.id ? self.tile : others.find((other) => other.id === id)?.tile;
  const isTank = form === 3 && tank === self.id;
  const run = webRunFrom(view);
  const frees = run === null ? null : (webToBreak(view, run)?.tile ?? null);
  const holds = (tick: number): boolean =>
    (spin !== null && tick >= spin.from && tick < spin.until) ||
    (yellows !== null && tick < yellows.lands) ||
    // The turn that charges the yellows holds her too, but it cannot be told from a basic until it comes.
    her === null;

  const living = [self, ...others];
  /** Her tile after `tick`, her tank being where this says. */
  const herFrom = (tankOn: (tick: number) => Tile | undefined) => {
    const path: Tile[] = her === null ? [] : [her];
    return (tick: number): Tile => {
      for (let next = now + path.length; next <= tick; next++) {
        const last = path[path.length - 1];
        const walks = spin !== null && next < spin.from && next >= spin.from - distance(last, VERZIK_WEB_ANCHOR);
        const to = walks ? null : tankOn(next - 1);
        path.push(
          walks
            ? [last[0] + Math.sign(VERZIK_WEB_ANCHOR[0] - last[0]), last[1] + Math.sign(VERZIK_WEB_ANCHOR[1] - last[1])]
            : holds(next) || to === undefined || to === null
              ? last
              : verzikStep(last, to),
        );
      }
      return path[tick - now];
    };
  };
  const tankTile = tank === null ? undefined : tileOf(tank);
  const herPath = herFrom(() => tankTile);

  /** Those that have chosen: they draw whom to go after as they set off, and again a tick later. */
  const chosen = nylocas.filter(({ stepsFrom }) => now > stepsFrom);

  /** The same for everyone who holds the tile then. */
  const settledOn = (tick: number, held: Tile): TileOutcome | null => {
    const toll = new Toll();
    const tile = at(held);
    for (const urn of view.urns) if (urn.lands === tick && sameTile(urn.tile, held)) toll.hit(URNBOMB_DAMAGE[1]);
    for (const purple of view.purples) {
      const damage = purple.lands === tick ? purpleDamage(at(purple.tile), tile) : undefined;
      if (damage !== undefined) toll.hit(damage[1]);
    }
    if (form === 2 && turns.includes(tick) && canBounce(tile, VERZIK_FOOTPRINT)) {
      toll.hit(isUnder(held) ? BOUNCE_MAX_HIT.under : BOUNCE_MAX_HIT.beside);
    }
    if (form === 3) {
      // One it ends the last tick on: held as this one begins.
      if (webs.some((web) => web.from < tick && web.until > tick - 1 && sameTile(web.tile, held))) {
        toll.hit(WEB_SNAP_DAMAGE[1]);
      }
      if (yellows !== null && yellows.lands === tick && (yellows.mine === null || !sameTile(yellows.mine, held))) {
        toll.hit(YELLOW_DAMAGE[1]);
      }
    }
    for (const one of chosen) {
      // One that is after somebody else goes off where they stand now.
      if (one.after.includes(self.id)) continue;
      const blast = blastOf(one, now, tick, () => tileOf(one.after[0]) ?? one.tile);
      if (blast !== null) addBlast(toll, blast, held);
    }
    if (ball !== null && ball.lands === tick && ball.to === self.id) addBall(toll, held);
    return toll.outcome;
  };

  const addBlast = (toll: Toll, from: Tile, held: Tile): void => {
    const damage = verzikNylocasBlastDamage({ position: at(from), size: NYLOCAS_SIZE }, at(held), view.raidScale);
    if (damage !== undefined) toll.hit(damage);
  };

  /** The ball on this character: taken alone if it lives through it, and otherwise passed on, to a partner sooner than to the user. */
  const addBall = (toll: Toll, held: Tile): void => {
    const near = others.filter(({ tile }) => distance(tile, held) <= GREEN_PASS_RANGE);
    const whole = greenBallDamage(self.stats.hitpoints.max);
    if (self.hp > whole) {
      for (const { id } of near) toll.missed += id === PLAYER_ACTOR_ID ? 3 : 1;
    } else if (near.length === 0) {
      toll.hit(whole);
    } else {
      toll.hit(GREEN_PASS_DAMAGE[1]);
      if (near.some(({ id }) => id === PLAYER_ACTOR_ID)) toll.missed += 2;
      if (near.some(({ id }) => id === tank)) toll.missed += 1;
    }
  };

  /**
   * An NPC's tile after the next tick, for the way an attack click leads. It can go somewhere else than is `likely`, and
   * the click follows it: if that could end where the character is hit, that is where it is taken to go.
   */
  const warily = (npc: PartnerNpc, likely: Tile, possible: readonly Tile[]): Tile => {
    const next = now + 1;
    const caughtAt = (tile: Tile): boolean => {
      const held = approachTo(self, tile, npc.size);
      return (
        (atLeast(next + 1, held)?.hits ?? 0) > 0 ||
        chasing.some((tornado) => catches(tornado, now, next + 1, held, (after) => (after === now ? self.tile : held)))
      );
    };
    return caughtAt(likely) ? likely : (possible.find(caughtAt) ?? likely);
  };
  /** She can turn to someone else at any moment unless it is agreed whom she is on, a Red goes where it likes, and a Nylocas comes to whom it is after. */
  const npcAfter = (npc: PartnerNpc, tick: number): Tile => {
    const next = tick === now + 1;
    if (npc.id === VERZIK_PHASE_THREE_ID && her !== null) {
      const likely = herPath(tick);
      if (!next || holds(tick) || (spin !== null && tick < spin.from)) return likely;
      return warily(
        npc,
        likely,
        // Off someone under her she steps to any side.
        (view.keepsTank && tankTile !== undefined ? [tankTile] : living.map(({ tile }) => tile)).flatMap((tile) =>
          distanceToHer(tile, her) === 0 ? besides(her) : [verzikStep(her, tile)],
        ),
      );
    }
    if (next && view.reds.some(({ id }) => id === npc.id)) return warily(npc, npc.tile, around(npc.tile));
    if (mine.some(({ id }) => id === npc.id)) {
      let on = npc.tile;
      for (let step = now + 1; step <= tick; step++) on = nylocasStep(on, self.tile);
      return on;
    }
    return npc.tile;
  };
  const wherever = new Map<string, Tile>();

  const mine = chosen.filter(({ after }) => after.includes(self.id));
  const chasing = tornadoes.filter(({ after }) => after.includes(self.id));
  const known = new Map<number, TileOutcome | null>();
  const atLeast = (tick: number, held: Tile): TileOutcome | null => {
    const key = (tick - now) * 4096 + tileNumber(held);
    let outcome = known.get(key);
    if (outcome === undefined) {
      outcome = settledOn(tick, held);
      known.set(key, outcome);
    }
    return outcome;
  };

  const outcome = (tick: number, held: Tile, trail: Trail): TileOutcome | null => {
    const settled = atLeast(tick, held);
    const toll = new Toll();
    if (settled !== null) {
      [toll.hits, toll.maxDamage, toll.missed] = [settled.hits, settled.maxDamage, settled.missed ?? 0];
    }
    for (const turn of form === 2 ? turns : []) {
      // Where it stands as she throws, one is on its way: to be off it by the soonest it can land.
      if (turn + SOONEST_URN === tick && turn > now && sameTile(trail.heldAfter(turn - 1), held)) {
        toll.hit(URNBOMB_DAMAGE[1]);
      }
    }
    for (const one of mine) {
      const blast = blastOf(one, now, tick, trail.heldAfter);
      if (blast === null) continue;
      addBlast(toll, blast, held);
      for (const { id, tile } of others) {
        const reached = verzikNylocasBlastDamage({ position: at(blast), size: NYLOCAS_SIZE }, at(tile), view.raidScale);
        if (reached !== undefined) toll.missed += id === PLAYER_ACTOR_ID ? 2 : 1;
      }
    }
    for (const tornado of chasing)
      if (catches(tornado, now, tick, held, trail.heldAfter)) toll.hit(tornadoDamage(self.hp));
    if (isTank) {
      const path = herFrom(trail.heldAfter);
      if (turns.includes(tick) && canMeleeTank(at(held), herAt(path(tick - 1)), herAt(path(tick)))) {
        toll.hit(MELEE_MAX_HIT);
      }
    }
    return toll.outcome;
  };

  // Two on one tile see the same and would go on as one: whoever is first by id keeps its course, and the other makes room.
  const crowd = others.filter(({ id, tile }) => id === PLAYER_ACTOR_ID || self.id > id || !sameTile(tile, self.tile));
  /** Another partner beside her keeps beside her as she walks, unless she is after it. */
  const goesWithHer = (id: ActorId, tile: Tile, tick: number): Tile => {
    if (form !== 3 || her === null || id === tank || id === PLAYER_ACTOR_ID || distanceToHer(tile, her) !== 1)
      return tile;
    const [x, y] = herPath(tick);
    return [tile[0] + x - her[0], tile[1] + y - her[1]];
  };
  /** At a walk a tornado stays right behind, and there is never a tick to stand and swing in: run ahead of it first. */
  const shortOfLead = (tile: Tile, tick: number): number =>
    chasing.reduce(
      (sum, { tile: from }) => sum + Math.max(0, TORNADO_LEAD - Math.max(0, distance(tile, from) - (tick - now))),
      0,
    );
  // Side by side a blood spell takes two, and a web thrown at one is in the way of the other.
  const worse = (tile: Tile, tick: number): number => {
    if (yellows?.mine != null) return distance(tile, yellows.mine);
    // All on one tile: a web thrown at one is then behind them all.
    if (run !== null && frees !== null) return distance(tile, frees);
    if (run !== null) {
      // With a tornado after it, it comes to the south only just in time: one that waits there is chased off as she starts.
      const early = chasing.length === 0 || spin === null ? 0 : Math.max(0, spin.soonest - 1 - tick);
      return offRun(run, tile, tick, 2 * early) + (tick < run ? shortOfLead(tile, tick) : 0);
    }
    // Between the forms they gather round where she comes down.
    const landing = view.npcs.some(({ id }) => id === VERZIK_TRANSITION_ID) ? VERZIK_PHASE_THREE_POSITION : null;
    const there = form === 3 && her !== null ? herPath(tick) : landing;
    let sum =
      there !== null
        ? Math.abs(distanceToHer(tile, there) - (isTank ? WAITS_AT.tank : WAITS_AT.others))
        : place === null
          ? 0
          : distance(tile, place.tile);
    const room = mine.length > 0 ? BLAST_ROOM : 2;
    sum += shortOfLead(tile, tick);
    return crowd.reduce(
      (total, { id, tile: at }) =>
        total + ((id === PLAYER_ACTOR_ID ? 2 : 1) * Math.max(0, room - distance(tile, goesWithHer(id, at, tick)))) / 2,
      sum,
    );
  };

  const follows = mine.length > 0 || chasing.length > 0 || isTank;
  const urnsFrom = form === 2 ? turns.map((turn) => turn - 1) : [];
  return {
    // No `crossing`: only whoever ends a tick on a web or an urn's mark is caught.
    outcome,
    atLeast,
    aimedAfter: follows ? Array.from({ length: LOOK_AHEAD_TICKS }, (_, ahead) => now + ahead) : urnsFrom,
    npcAt: (npc, tick) => {
      const key = `${npc.id}@${tick}`;
      const tile = wherever.get(key) ?? npcAfter(npc, tick);
      wherever.set(key, tile);
      return tile;
    },
    obstacleAt: (tick) => (spin !== null && tick >= spin.from && tick < spin.until ? UNDER_HER : undefined),
    distaste: remembering(now, (tile, tick) => worse(tile, Math.min(tick, now + LOOK_AHEAD_TICKS))),
  };
}

/** Where going to attack an NPC on `target` leaves a character after one tick. */
function approachTo({ tile, attackRange, meleeReach, running }: PartnerSelf, target: Tile, size: number): Tile {
  return !isUnderNpc(at(tile), at(target), size) &&
    isInAttackRange(at(tile), at(target), size, attackRange, true, meleeReach)
    ? tile
    : playerMoveToNpc(at(tile), at(target), size, running).position;
}

const around = ([x, y]: Tile): readonly Tile[] =>
  [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy): Tile => [x + dx, y + dy]));

const besides = ([x, y]: Tile): readonly Tile[] => [
  [x + 1, y],
  [x - 1, y],
  [x, y + 1],
  [x, y - 1],
];

const isUnder = ([x, y]: Tile): boolean => {
  const { position, size } = VERZIK_FOOTPRINT;
  return x >= position[0] && x < position[0] + size && y >= position[1] && y < position[1] + size;
};

function remembering(now: number, worse: (tile: Tile, tick: number) => number): MovementPlan['distaste'] {
  const known = new Map<number, number>();
  return (tile, tick) => {
    const key = (tick - now) * 4096 + tileNumber(tile);
    let sum = known.get(key);
    if (sum === undefined) {
      sum = worse(tile, tick);
      known.set(key, sum);
    }
    return sum;
  };
}
