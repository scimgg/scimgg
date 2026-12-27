import type { Coordinate } from '../../types/simulation';
import type { ArenaConfig } from '../arena/ArenaConfig';
import { isInAttackRange, isUnderNpc } from '../combat/distance';
import { getArenaAllowUnboundedFallback, getArenaConfig } from '../constants';
import { isValidArenaCoordinate } from '../coordinates';
import { type NpcBounds, playerMoveAutopath, playerMoveToNpc, reachesInOneTick } from '../movement';
import { type NextTick, type PartnerNpc, type PartnerSelf, type PartnerView, sameTile, type Tile } from './view';

/**
 * Where to stand next: a bounded look a few ticks ahead over the player's real movement rules.
 *
 * On every tick the partner may keep attacking (or stand, with nothing to attack) or click one of the
 * tiles it can reach that tick. The look-ahead extends the best {@link MAX_PATHS} paths tick by tick
 * for {@link LOOK_AHEAD_TICKS} ticks and takes the first click of the best one; the next tick looks
 * again. While it attacks, a run to safety several ticks long ranks behind everything nearer until the
 * hazard comes, and may be dropped. So if even the best path is hit, or misses what the role is there to do, it looks
 * once more for a way out with attacking left aside: by {@link MovementPlan.atLeast} where the plan has it
 * ({@link Outlook}), and otherwise by breadth. Paths then differ in little but their tile, and for a hit it keeps
 * {@link MAX_ESCAPE_PATHS}, nearly every tile in reach. Every limit is a fixed count, never a clock, so a decision is
 * the same on every machine.
 *
 * Time: a hazard on tick `T` reads the tile held as `T` begins, before that tick's movement, which is
 * the tile `T - 1` left the player on. A click decided after tick `T` first changes the tile read on
 * `T + 2`. Every tile below is named for one side of that: `held` before a tick's movement.
 */

export const LOOK_AHEAD_TICKS = 8;
export const MAX_PATHS = 64;
export const MAX_ESCAPE_PATHS = 1024;
/** Of paths that can each still do better than the best one so far, and are tried in the order of how much. */
const MAX_GUIDED_PATHS = 16;

/** What a tick does to a player who holds a tile as it begins. */
export interface TileOutcome {
  /** Hits taken. */
  readonly hits: number;
  /** The most those hits can deal together. */
  readonly maxDamage: number;
  /** Ticks taken off the attack delay still running, if any (Yama's perfect dodge). */
  readonly attackSpeedup?: number;
  /**
   * How much worse this is for what the role is there to do than the best it could have done, 0 or absent for no
   * worse (a head runner still in the head's view as it acts). Never worth a hit, always worth an attack's delay.
   */
  readonly missed?: number;
}

/** Where a path has been, for a hazard that follows the player. Throws for a tick the path does not cover. */
export interface Trail {
  /** The tile the path leaves the player on after `tick`, from the view's tick on. */
  readonly heldAfter: (tick: number) => Tile;
  /** The tile a run on `tick` only passes through, between the ones held before and after it; null when there is none. */
  readonly passedOn: (tick: number) => Tile | null;
}

/** An encounter's knowledge of its own ground, from facts already in the view. */
export interface MovementPlan {
  /**
   * What `tick` does to a player holding `held` as it begins, or null for nothing. `trail` is where this path
   * goes until then: what a hazard still to be aimed will be aimed at.
   */
  readonly outcome: (tick: number, held: Tile, trail: Trail) => TileOutcome | null;
  /**
   * The part of `outcome` that is the same for everyone who holds the tile then, whichever way they came: all of it but
   * what is aimed at where they have been. While something is, every path has a history of its own, and breadth finds
   * few tiles at a great price. This says what no path can be spared, and where one that is spared more would lead.
   */
  readonly atLeast?: (tick: number, held: Tile) => TileOutcome | null;
  /** The ticks whose {@link Trail} {@link outcome} reads: paths that differ on one are kept apart. */
  readonly aimedAfter?: readonly number[];
  /**
   * What running across `tile` on `tick`, without stopping on it, does. A tile that hurts only whoever ends a tick on it
   * is left out; absent, every one is.
   */
  readonly crossing?: (tick: number, tile: Tile) => TileOutcome | null;
  /**
   * Whether an attack may leave from `tile` on `tick`, where one costs more than it is worth (he strikes back). Where it
   * may not, a character in reach with its attack ready calls the attack off to stay. Absent, it always may.
   */
  readonly mayAttack?: (tick: number, tile: Tile) => boolean;
  /** Where an NPC that moves will be as players move on `tick`; absent, each stays where it is. */
  readonly npcAt?: (npc: PartnerNpc, tick: number) => Tile;
  /**
   * What players cannot walk through as they move on `tick`, on top of the arena's own walls: the encounter's
   * `playerPathObstacle` for that tick, as far as a player can tell it will be there. Absent, nothing ever is.
   */
  readonly obstacleAt?: (tick: number) => NpcBounds | undefined;
  /** How far from ideal a tile is to be left on after `tick`, 0 or more: decides only between paths that are otherwise equal. */
  readonly distaste: (tile: Tile, tick: number) => number;
}

export type Step = { readonly kind: 'hold' } | { readonly kind: 'walk'; readonly to: Tile };

/** What the ground does to a path. */
interface Toll {
  /** The most the hits so far can deal together: lethal once it reaches the partner's HP. */
  readonly damage: number;
  readonly hits: number;
  /** The sum of {@link TileOutcome.missed}. */
  readonly missed: number;
}

/** What a path has cost so far, in the order paths are compared by. */
interface Cost extends Toll {
  /** Ticks an attack sat ready and unused, less the ticks speedups saved. */
  readonly attackTicksLost: number;
  readonly distaste: number;
}

interface Path extends Cost {
  readonly tile: Tile;
  /** {@link Option.through} of the step that led here. */
  readonly through?: Tile | null;
  readonly before: Path | null;
  readonly first: Step;
  readonly attackReady: number;
  /** Ticks already taken off the delay running now: a second speedup does not stack. */
  readonly attackSpeedup: number;
  /** Stands for the tiles held after the plan's `aimedAfter` ticks so far and run through on them: equal numbers, equal tiles. */
  readonly aims: number;
}

const HOLD: Step = { kind: 'hold' };
/** Past the next tick, nothing says the character will still be held. */
const FREE: Pick<NextTick, 'move' | 'attack'> = { move: true, attack: true };

/** Where a tick of moving leads past one obstacle, or none. */
class Footwork {
  private readonly walks = new Map<number, readonly Option[]>();
  private readonly middles = new Map<number, Tile | null>();
  private readonly approaches = new Map<string, Approach>();

  constructor(private readonly obstacle: NpcBounds | undefined) {}

  /** A click on each tile that one tick of it reaches, nearest first. */
  walksFrom(from: Tile, running: boolean): readonly Option[] {
    const key = tileKey(from) * 2 + Number(running);
    const known = this.walks.get(key);
    if (known !== undefined) return known;
    const reach = running ? 2 : 1;
    const walks: Option[] = [];
    for (let distance = 1; distance <= reach; distance++) {
      for (let dx = -distance; dx <= distance; dx++) {
        for (let dy = -distance; dy <= distance; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== distance) continue;
          const to: Tile = [from[0] + dx, from[1] + dy];
          if (!isValidArenaCoordinate([to[0], to[1]])) continue;
          if (!reachesInOneTick([from[0], from[1]], [to[0], to[1]], running, this.obstacle)) continue;
          walks.push({ tile: to, attacked: false, step: { kind: 'walk', to } });
        }
      }
    }
    this.walks.set(key, walks);
    return walks;
  }

  /**
   * The tile that running from `from` to `to`, a click one tick reaches, passes through. Only asked where it matters:
   * it takes a search of its own.
   */
  middleOf(from: Tile, to: Tile): Tile | null {
    const key = tileKey(from) * 2048 * 2048 + tileKey(to);
    let middle = this.middles.get(key);
    if (middle === undefined) {
      const { stepTiles } = playerMoveAutopath([from[0], from[1]], [to[0], to[1]], true, this.obstacle);
      middle = stepTiles.length > 1 ? stepTiles[0] : null;
      this.middles.set(key, middle);
    }
    return middle;
  }

  /** Where one tick of attacking `target` from out of reach leads. */
  towards(target: PartnerNpc, from: Tile, running: boolean): Approach {
    const key = `${from[0]},${from[1]},${target.tile[0]},${target.tile[1]},${target.size},${running}`;
    let approach = this.approaches.get(key);
    if (approach === undefined) {
      const at: Coordinate = [target.tile[0], target.tile[1]];
      const { position, stepTiles } = playerMoveToNpc([from[0], from[1]], at, target.size, running, this.obstacle);
      approach = { tile: position, through: stepTiles.length > 1 ? stepTiles[0] : null };
      this.approaches.set(key, approach);
    }
    return approach;
  }
}

/**
 * Every {@link Footwork}, remembered for as long as the arena stays the same. It is the same for everyone, and
 * looking it up is most of a search: so one serves every partner.
 */
class KnownFootwork {
  private arena: ArenaConfig | null = null;
  private walkable: number | undefined;
  private unbounded = false;
  /** Keyed by the tiles the obstacle covers, whichever object says so. */
  private readonly byObstacle = new Map<string, Footwork>();

  on(tick: number, { obstacleAt }: MovementPlan): Footwork {
    const obstacle = obstacleAt?.(tick);
    const key = obstacle ? `${obstacle.minX},${obstacle.minY},${obstacle.maxX},${obstacle.maxY}` : '';
    let footwork = this.byObstacle.get(key);
    if (footwork === undefined) {
      footwork = new Footwork(obstacle && { ...obstacle });
      this.byObstacle.set(key, footwork);
    }
    return footwork;
  }

  forgetOldArena(): void {
    const arena = getArenaConfig();
    const unbounded = getArenaAllowUnboundedFallback();
    // A set changed in place is told by its size, as `isWalkableTile` tells it.
    const walkable = arena.walkableTiles?.size;
    if (
      this.arena?.bounds === arena.bounds &&
      this.arena.walkableTiles === arena.walkableTiles &&
      this.walkable === walkable &&
      this.arena.collisionMap === arena.collisionMap &&
      this.unbounded === unbounded
    ) {
      return;
    }
    // A copy: its fields can be set in place.
    this.arena = { ...arena };
    this.walkable = walkable;
    this.unbounded = unbounded;
    this.byObstacle.clear();
  }
}

const knownFootwork = new KnownFootwork();

export class MovementChooser {
  choose(view: PartnerView, target: PartnerNpc | null, plan: MovementPlan): Step {
    knownFootwork.forgetOldArena();
    const path = this.search(view, target, plan, MAX_PATHS);
    if (path.hits === 0 && path.missed === 0) return path.first;
    // To be spared a hit is worth looking everywhere; a tile missed is found by the preferred tile leading to it.
    const wayOut =
      plan.atLeast === undefined
        ? this.search(view, null, plan, path.hits > 0 ? MAX_ESCAPE_PATHS : MAX_PATHS)
        : this.searchBelow(path, view, plan, plan.atLeast);
    if (compareDuty(wayOut, path, view.self.hp) >= 0) return path.first;
    // A way out that begins by standing still means this tile, with no attack that would leave it or must not be made.
    return wayOut.first.kind === 'hold' && (this.attackMoves(view, target, plan) || attackBarred(view, target, plan))
      ? { kind: 'walk', to: view.self.tile }
      : wayOut.first;
  }

  /** Attacking `target` would take the character off its tile on the next tick. */
  private attackMoves(view: PartnerView, target: PartnerNpc | null, plan: MovementPlan): boolean {
    const { self, tick } = view;
    if (target === null || !self.next.move) return false;
    const there = npcOn(target, tick + 1, plan);
    return (
      !canAttackFrom(self.tile, self, there) &&
      !sameTile(knownFootwork.on(tick + 1, plan).towards(there, self.tile, self.running).tile, self.tile)
    );
  }

  /** The best path found while keeping `maxPaths` of them from tick to tick. */
  private search(view: PartnerView, target: PartnerNpc | null, plan: MovementPlan, maxPaths: number): Path {
    const { self, tick: now } = view;
    const aims = new Map<number, number>();
    // An attack overdue is no different from one ready on the next tick.
    const attackReady = Math.max(now + 1, self.nextAttackTick);
    const start = { tile: self.tile, before: null, first: HOLD, attackReady, attackSpeedup: self.attackSpeedup };
    const unhurt = { aims: 0, damage: 0, hits: 0, missed: 0, attackTicksLost: 0, distaste: 0 };
    let paths = best([{ ...start, ...unhurt }], now, view, plan, maxPaths);
    for (let ahead = 1; ahead <= LOOK_AHEAD_TICKS; ahead++) {
      const tick = now + ahead;
      const aimed = plan.aimedAfter?.includes(tick) === true;
      const there = target && npcOn(target, tick, plan);
      const footwork = knownFootwork.on(tick, plan);
      const kept = new Map<number, Path[]>();
      for (const path of paths) {
        const stays = this.stays(path, tick, view, there, footwork, plan);
        const walks = ahead > 1 || self.next.move ? footwork.walksFrom(path.tile, self.running) : [];
        for (let index = 0; index < stays.length + walks.length; index++) {
          const option = index < stays.length ? stays[index] : walks[index - stays.length];
          const { tile, through, attacked, step } = option;
          const crossed = crossingToll(plan, tick, path.tile, option, footwork);
          const next: Path = {
            tile,
            through,
            before: path,
            first: ahead === 1 ? step : path.first,
            attackReady: attacked ? tick + self.attackSpeed : path.attackReady,
            attackSpeedup: attacked ? 0 : path.attackSpeedup,
            aims: aimed ? numbered(aims, path, option) : path.aims,
            damage: path.damage + crossed.damage,
            hits: path.hits + crossed.hits,
            missed: path.missed + crossed.missed,
            attackTicksLost: path.attackTicksLost + (target !== null && !attacked && tick >= path.attackReady ? 1 : 0),
            distaste: path.distaste + plan.distaste(tile, tick) + (step.kind === 'walk' ? 1 : 0),
          };
          const key = pathKey(next, now);
          const others = kept.get(key);
          if (others === undefined) kept.set(key, [next]);
          else keepIfWorthwhile(others, next, self.hp);
        }
      }
      paths = best([...kept.values()].flat(), tick, view, plan, maxPaths);
    }
    return paths[0];
  }

  /**
   * The best path the ground costs less than `beaten`, attacking left aside, or `beaten` itself: at once when no path
   * can be spared more, and otherwise trying only those that still could be.
   */
  private searchBelow(
    beaten: Path,
    view: PartnerView,
    plan: MovementPlan,
    atLeast: NonNullable<MovementPlan['atLeast']>,
  ): Path {
    const { self, tick: now } = view;
    // To one that would die, whatever hurts least comes first.
    const rank = beaten.damage >= self.hp ? compareDamage : (a: Toll, b: Toll) => compareToll(a, b, self.hp);
    const footwork = Array.from({ length: LOOK_AHEAD_TICKS + 1 }, (_, ahead) => knownFootwork.on(now + ahead, plan));
    const steps = (ahead: number, tile: Tile) => footwork[ahead].walksFrom(tile, self.running);
    const crossed = (ahead: number, from: Tile, option: Option) =>
      crossingToll(plan, now + ahead, from, option, footwork[ahead]);
    const outlook = new Outlook(atLeast, now, steps, crossed, self.next.move, rank);
    const aims = new Map<number, number>();
    const charge = (path: Path, end: number): Path => {
      const outcome = plan.outcome(end + 1, path.tile, trailOf(path, end, now, plan));
      return outcome === null ? path : withOutcome(path, end + 1, outcome);
    };
    const start = { tile: self.tile, before: null, first: HOLD, attackReady: now, attackSpeedup: 0, aims: 0 };
    let paths = [charge({ ...start, damage: 0, hits: 0, missed: 0, attackTicksLost: 0, distaste: 0 }, now)];
    if (rank(sum(paths[0], outlook.after(0, self.tile)), beaten) >= 0) return beaten;
    for (let ahead = 1; ahead <= LOOK_AHEAD_TICKS; ahead++) {
      const tick = now + ahead;
      const aimed = plan.aimedAfter?.includes(tick) === true;
      const byKey = new Map<number, Hopeful>();
      for (const path of paths) {
        const here: Option = { tile: path.tile, attacked: false, step: HOLD };
        for (const option of ahead > 1 || self.next.move ? [here, ...steps(ahead, path.tile)] : [here]) {
          const { tile, through, step } = option;
          const soFar = sum(path, crossed(ahead, path.tile, option));
          const expected = sum(soFar, outlook.on(ahead, tile));
          if (rank(expected, beaten) >= 0) continue;
          const next: Path = {
            ...path,
            damage: soFar.damage,
            hits: soFar.hits,
            missed: soFar.missed,
            tile,
            through,
            before: path,
            first: ahead === 1 ? step : path.first,
            aims: aimed ? numbered(aims, path, option) : path.aims,
            distaste: path.distaste + plan.distaste(tile, tick) + (step === HOLD ? 0 : 1),
          };
          const key = placeKey(next);
          const other = byKey.get(key);
          const hopeful = { path: next, expected };
          if (other === undefined || compareHopeful(rank, hopeful, other) < 0) byKey.set(key, hopeful);
        }
      }
      const order = (a: Hopeful, b: Hopeful) => compareHopeful(rank, a, b);
      paths = [...byKey.values()]
        .sort(order)
        // What is aimed at them comes on top, so some of these fall back: enough are tried for others to take their place.
        .slice(0, 2 * MAX_GUIDED_PATHS)
        .map(({ path }): Hopeful => {
          const charged = charge(path, tick);
          return { path: charged, expected: sum(charged, outlook.after(ahead, path.tile)) };
        })
        .filter(({ expected }) => rank(expected, beaten) < 0)
        .sort(order)
        .slice(0, MAX_GUIDED_PATHS)
        .map(({ path }) => path);
    }
    return paths[0] ?? beaten;
  }

  /**
   * Attacking the target, walking into reach of it first when out of it, as the engine does. When that
   * would move the character, also stopping where it is, which calls the attack off; only that, when the attack
   * would leave from a tile it must not.
   */
  private stays(
    path: Path,
    tick: number,
    view: PartnerView,
    target: PartnerNpc | null,
    footwork: Footwork,
    plan: MovementPlan,
  ): Option[] {
    const { self } = view;
    const allowed = tick === view.tick + 1 ? self.next : FREE;
    if (target === null) return [{ tile: path.tile, attacked: false, step: HOLD }];
    const { tile } = path;
    const stopped: Option = { tile, attacked: false, step: { kind: 'walk', to: tile } };
    const ready = allowed.attack && tick >= path.attackReady;
    if (canAttackFrom(tile, self, target)) {
      return ready && plan.mayAttack?.(tick, tile) === false ? [stopped] : [{ tile, attacked: ready, step: HOLD }];
    }
    if (!allowed.move) return [{ tile, attacked: false, step: HOLD }];
    const { tile: to, through } = footwork.towards(target, tile, self.running);
    const attacked = ready && canAttackFrom(to, self, target);
    if (attacked && plan.mayAttack?.(tick, to) === false) return [stopped];
    const approach: Option = { tile: to, through, attacked, step: HOLD };
    if (sameTile(to, tile)) return [approach];
    return [approach, stopped];
  }
}

/** A path, and what it comes to in all if nothing more is aimed at where it has been. */
interface Hopeful {
  readonly path: Path;
  readonly expected: Toll;
}

const compareHopeful = (rank: (a: Toll, b: Toll) => number, a: Hopeful, b: Hopeful): number =>
  rank(a.expected, b.expected) || a.path.distaste - b.path.distaste;

const NO_TOLL: Toll = { damage: 0, hits: 0, missed: 0 };
const sum = (a: Toll, b: Toll): Toll =>
  b === NO_TOLL ? a : { damage: a.damage + b.damage, hits: a.hits + b.hits, missed: a.missed + b.missed };

/**
 * The least the ground can still cost from any tile, however well the character walks: exactly that when nothing is
 * aimed at where it has been. Worked out backwards, tile by tile, so a path's history never enters into it.
 */
class Outlook {
  private readonly landings = Array.from({ length: LOOK_AHEAD_TICKS + 1 }, () => new Map<number, Toll>());
  private readonly leavings = Array.from({ length: LOOK_AHEAD_TICKS + 1 }, () => new Map<number, Toll>());

  constructor(
    private readonly atLeast: NonNullable<MovementPlan['atLeast']>,
    private readonly now: number,
    /** Where a click leads on the tick `ahead` ticks from now. */
    private readonly steps: (ahead: number, tile: Tile) => readonly Option[],
    /** What the step takes on the way. */
    private readonly crossed: (ahead: number, from: Tile, option: Option) => Toll,
    /** The next tick lets the character step. */
    private readonly movesNext: boolean,
    private readonly rank: (a: Toll, b: Toll) => number,
  ) {}

  /** For a path left on `tile` `ahead` ticks from now, from the tick after on. */
  on(ahead: number, tile: Tile): Toll {
    const key = tileKey(tile);
    let toll = this.landings[ahead].get(key);
    if (toll === undefined) {
      const outcome = this.atLeast(this.now + ahead + 1, tile);
      const here = outcome === null ? NO_TOLL : tollOf(outcome);
      toll = sum(this.after(ahead, tile), here);
      this.landings[ahead].set(key, toll);
    }
    return toll;
  }

  /** The same, less what the very next tick does there. */
  after(ahead: number, tile: Tile): Toll {
    if (ahead === LOOK_AHEAD_TICKS) return NO_TOLL;
    const key = tileKey(tile);
    let toll = this.leavings[ahead].get(key);
    if (toll === undefined) {
      toll = this.leastFrom(ahead, tile);
      this.leavings[ahead].set(key, toll);
    }
    return toll;
  }

  private leastFrom(ahead: number, tile: Tile): Toll {
    let least = this.on(ahead + 1, tile);
    if (ahead === 0 && !this.movesNext) return least;
    for (const option of this.steps(ahead + 1, tile)) {
      if (least.hits === 0 && least.damage === 0 && least.missed === 0) break;
      const toll = sum(this.on(ahead + 1, option.tile), this.crossed(ahead + 1, tile, option));
      if (this.rank(toll, least) < 0) least = toll;
    }
    return least;
  }
}

const tollOf = ({ maxDamage, hits, missed = 0 }: TileOutcome): Toll => ({ damage: maxDamage, hits, missed });

/** What `option` runs across on the way from `from`. */
function crossingToll({ crossing }: MovementPlan, tick: number, from: Tile, option: Option, footwork: Footwork): Toll {
  if (crossing === undefined || sameTile(from, option.tile)) return NO_TOLL;
  const { tile, through = footwork.middleOf(from, tile) } = option;
  const outcome = through === null ? null : crossing(tick, through);
  return outcome === null ? NO_TOLL : tollOf(outcome);
}

interface Approach {
  readonly tile: Tile;
  readonly through: Tile | null;
}

interface Option {
  readonly tile: Tile;
  /** The tile it runs through, where that need not be the one a click on `tile` does ({@link Footwork.middleOf}). */
  readonly through?: Tile | null;
  readonly attacked: boolean;
  readonly step: Step;
}

const npcOn = (npc: PartnerNpc, tick: number, { npcAt }: MovementPlan): PartnerNpc =>
  npcAt === undefined ? npc : { ...npc, tile: npcAt(npc, tick) };

function canAttackFrom([x, y]: Tile, self: PartnerSelf, target: PartnerNpc): boolean {
  const at: Coordinate = [target.tile[0], target.tile[1]];
  return (
    !isUnderNpc([x, y], at, target.size) &&
    isInAttackRange([x, y], at, target.size, self.attackRange, true, self.meleeReach)
  );
}

/** Going on attacking `target` would let an attack go on the next tick that this tile must not make. */
function attackBarred({ self, tick }: PartnerView, target: PartnerNpc | null, plan: MovementPlan): boolean {
  return (
    target !== null &&
    self.next.attack &&
    self.nextAttackTick <= tick + 1 &&
    plan.mayAttack?.(tick + 1, self.tile) === false &&
    canAttackFrom(self.tile, self, npcOn(target, tick + 1, plan))
  );
}

/**
 * The best `maxPaths` of `paths`, which all end after tick `end`, with what the next tick does to a player on
 * their last tile. A hazard is checked before its tick's movement, so that is settled already, and must count
 * before a path is dropped for one that stands in it.
 */
function best(
  paths: Path[],
  end: number,
  { self, tick: now }: PartnerView,
  plan: MovementPlan,
  maxPaths: number,
): Path[] {
  // Stable: equal paths stay in the order they were tried, holding first.
  const rank = (a: Path, b: Path) => compareCosts(a, b, self.hp);
  // The path hurt least always stays: it is the one a later hit is likeliest to leave alive.
  const leastHurt = (from: readonly Path[]) =>
    from.reduce((least, path) => (path.damage < least.damage ? path : least));
  // One answer for every path on a tile, unless they differ in what a hazard is aimed at.
  const outcomes = new Map<number, TileOutcome | null>();
  const safest = leastHurt(paths);
  const charged: Path[] = [];
  let unhurt = 0;
  for (const path of paths.sort(rank)) {
    // Enough came through unhurt: a path ranked below them could gain a speedup at most.
    if (unhurt === maxPaths && path !== safest) continue;
    const place = placeKey(path);
    let outcome = outcomes.get(place);
    if (outcome === undefined) {
      outcome = plan.outcome(end + 1, path.tile, trailOf(path, end, now, plan));
      outcomes.set(place, outcome);
    }
    charged.push(outcome === null ? path : withOutcome(path, end + 1, outcome));
    if (outcome === null || (outcome.hits === 0 && !outcome.missed)) unhurt += 1;
  }
  const kept = charged.sort(rank).slice(0, maxPaths);
  const survivor = leastHurt(charged);
  if (!kept.includes(survivor)) kept[kept.length - 1] = survivor;
  return kept;
}

function withOutcome(path: Path, tick: number, outcome: TileOutcome): Path {
  const saved = Math.max(0, Math.min((outcome.attackSpeedup ?? 0) - path.attackSpeedup, path.attackReady - tick));
  return {
    ...path,
    hits: path.hits + outcome.hits,
    damage: path.damage + outcome.maxDamage,
    missed: path.missed + (outcome.missed ?? 0),
    attackReady: path.attackReady - saved,
    attackSpeedup: path.attackSpeedup + saved,
    attackTicksLost: path.attackTicksLost - saved,
  };
}

/** Where `path`, which ends after tick `end`, has been since tick `now`. */
function trailOf(path: Path, end: number, now: number, plan: MovementPlan): Trail {
  const after = (tick: number, from: number): Path => {
    if (tick < from || tick > end) throw new RangeError(`tick ${tick} is outside the path, ticks ${from} to ${end}`);
    let at = path;
    for (let left = end; left > tick; left--) at = at.before!;
    return at;
  };
  return {
    heldAfter: (tick) => after(tick, now).tile,
    passedOn: (tick) => {
      const { tile, through, before } = after(tick, now + 1);
      return through === undefined ? knownFootwork.on(tick, plan).middleOf(before!.tile, tile) : through;
    },
  };
}

/** The {@link Path.aims} of `path` and one more step. */
function numbered(numbers: Map<number, number>, path: Path, { tile, through }: Option): number {
  // A run ends beside the tile it passes through, so that is one of nine; 0 is for none.
  const passed = through ? (through[0] - tile[0] + 1) * 3 + through[1] - tile[1] + 2 : 0;
  const step = placeKey({ aims: path.aims, tile }) * 16 + passed;
  let number = numbers.get(step);
  if (number === undefined) {
    number = numbers.size + 1;
    numbers.set(step, number);
  }
  return number;
}

/** One whole number for each tile: they fit 11 bits a side. */
const tileKey = ([x, y]: Tile): number => (x + 1024) * 2048 + y + 1024;

/** Equal for paths that hazards treat alike. */
const placeKey = ({ aims, tile }: Pick<Path, 'aims' | 'tile'>): number => aims * 2048 * 2048 + tileKey(tile);

/** Equal for paths that everything ahead treats alike, apart from what they have cost: a delay fits 7 bits, a speedup 3. */
function pathKey(path: Path, now: number): number {
  return (placeKey(path) * 128 + Math.min(127, path.attackReady - now)) * 8 + Math.min(7, path.attackSpeedup);
}

/**
 * Adds `path` to others of its key unless one of them is no worse and no more hurt, and drops those it
 * beats that way. A path with more hits but less damage stays beside a better-ranked one: a hit still to
 * come may kill only the other.
 */
function keepIfWorthwhile(others: Path[], path: Path, hp: number): void {
  if (others.some((other) => replaces(other, path, hp))) return;
  const left = others.filter((other) => !replaces(path, other, hp));
  others.splice(0, others.length, ...left, path);
}

/** Whether `a` ranks no worse than `b` and has been hurt no more: then nothing ahead can favor `b`. */
function replaces(a: Path, b: Path, hp: number): boolean {
  return a.damage <= b.damage && compareCosts(a, b, hp) <= 0;
}

/** Below 0 when `a` is better: survive, take fewer hits, then lighter ones, do the job, keep attacking, then stand somewhere good. */
function compareCosts(a: Cost, b: Cost, hp: number): number {
  return compareDuty(a, b, hp) || a.attackTicksLost - b.attackTicksLost || a.distaste - b.distaste;
}

/** By damage alone, then as ever: for a path that already kills. */
function compareDamage(a: Toll, b: Toll): number {
  return a.damage - b.damage || compareToll(a, b, Number.POSITIVE_INFINITY);
}

/** {@link compareDuty} of sums made in different orders, whose fractions may differ in the last digit. */
function compareToll(a: Toll, b: Toll, hp: number): number {
  const missed = a.missed - b.missed;
  return compareHurt(a, b, hp) || (Math.abs(missed) < 1e-9 ? 0 : missed);
}

/** {@link compareCosts} with attacking and the preferred tile left aside. */
function compareDuty(a: Toll, b: Toll, hp: number): number {
  return compareHurt(a, b, hp) || a.missed - b.missed;
}

function compareHurt(a: Toll, b: Toll, hp: number): number {
  return Number(a.damage >= hp) - Number(b.damage >= hp) || a.hits - b.hits || a.damage - b.damage;
}
