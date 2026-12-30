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
  /**
   * Ticks taken off the attack delay still running (Yama's perfect dodge). Absent from a plan without any; one that has
   * them says 0 for none, and the search then looks for them among more paths.
   */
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

/** Where a search has got to, by which way and at what cost. */
class Path implements Cost {
  readonly tile: Tile;
  readonly first: Step;
  damage: number;
  hits: number;
  missed: number;
  attackTicksLost: number;
  readonly distaste: number;

  constructor(
    readonly before: Path | null,
    /** How its last tick was spent. */
    readonly option: Option,
    public attackReady: number,
    /** Ticks already taken off the delay running now: a second speedup does not stack. */
    public attackSpeedup: number,
    /** Stands for the tiles held after the plan's `aimedAfter` ticks so far and run through on them: equal numbers, equal tiles. */
    public aims: number,
    cost: Cost,
  ) {
    this.tile = option.tile;
    this.first = before === null || before.before === null ? option.step : before.first;
    this.damage = cost.damage;
    this.hits = cost.hits;
    this.missed = cost.missed;
    this.attackTicksLost = cost.attackTicksLost;
    this.distaste = cost.distaste;
  }

  /** Adds what `tick`, the one after its last, does to a player on its tile. */
  charge(tick: number, { hits, maxDamage, missed = 0, attackSpeedup = 0 }: TileOutcome): void {
    const saved = Math.max(0, Math.min(attackSpeedup - this.attackSpeedup, this.attackReady - tick));
    this.hits += hits;
    this.damage += maxDamage;
    this.missed += missed;
    this.attackReady -= saved;
    this.attackSpeedup += saved;
    this.attackTicksLost -= saved;
  }
}

const HOLD: Step = { kind: 'hold' };
/** Past the next tick, nothing says the character will still be held. */
const FREE: Pick<NextTick, 'move' | 'attack'> = { move: true, attack: true };

/** Where a tick of moving leads past one obstacle, or none. */
class Footwork {
  private readonly walks = new Map<number, readonly Option[]>();
  /** One for each tile, wherever it is clicked from: a search goes through thousands, faster when they are the same few. */
  private readonly clicks = new Map<number, Option>();
  private readonly middles = new Map<number, Tile | null>();
  private readonly approaches = new Map<number, Approach>();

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
          walks.push(this.clickOn(to));
        }
      }
    }
    this.walks.set(key, walks);
    return walks;
  }

  private clickOn(to: Tile): Option {
    const key = tileKey(to);
    let click = this.clicks.get(key);
    if (click === undefined) {
      click = optionTo(to, { kind: 'walk', to });
      this.clicks.set(key, click);
    }
    return click;
  }

  /**
   * The tile that `option`, chosen on `from`, runs through. Only asked where it matters: for a click it takes a search
   * of its own.
   */
  throughOn(from: Tile, { tile: to, through }: Option): Tile | null {
    if (through !== undefined) return through;
    // One tick leads two tiles off at most.
    const key = (tileKey(from) * 5 + to[0] - from[0] + 2) * 5 + to[1] - from[1] + 2;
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
    // A size fits 4 bits.
    const key = ((tileKey(from) * 2048 * 2048 + tileKey(target.tile)) * 16 + target.size) * 2 + Number(running);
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

const SIDE = 4 * LOOK_AHEAD_TICKS + 1;
const TILES_IN_REACH = SIDE * SIDE;

/** The square of tiles that running from a tile for {@link LOOK_AHEAD_TICKS} ticks can reach, by number. */
class Square {
  private readonly corner: number;

  constructor([x, y]: Tile) {
    this.corner = tileKey([x - 2 * LOOK_AHEAD_TICKS, y - 2 * LOOK_AHEAD_TICKS]);
  }

  /** From 0 up to {@link TILES_IN_REACH}, by a tile's {@link tileKey}. */
  indexOf(key: number): number {
    const from = key - this.corner;
    return (from >> 11) * SIDE + (from & 2047);
  }
}

/** A tick to come, by the plan: what it says of a tile is asked once, however many paths go there. */
class TickAhead {
  readonly footwork: Footwork;
  /** Something is aimed at the tile held after it. */
  readonly aimed: boolean;
  private readonly distastes = new Float64Array(TILES_IN_REACH).fill(Number.NaN);
  private readonly crossings = new Map<number, Toll>();

  constructor(
    readonly tick: number,
    private readonly plan: MovementPlan,
    readonly square: Square,
  ) {
    this.footwork = knownFootwork.on(tick, plan);
    this.aimed = plan.aimedAfter?.includes(tick) === true;
  }

  /** The plan's distaste for being left on `option`'s tile. */
  distasteOf({ tile, key }: Option): number {
    const at = this.square.indexOf(key);
    let distaste = this.distastes[at];
    if (Number.isNaN(distaste)) {
      distaste = this.plan.distaste(tile, this.tick);
      this.distastes[at] = distaste;
    }
    return distaste;
  }

  /** What `option` runs across on the way from `from`. */
  crossingToll(from: Tile, option: Option): Toll {
    const { crossing } = this.plan;
    if (crossing === undefined) return NO_TOLL;
    const through = this.footwork.throughOn(from, option);
    if (through === null) return NO_TOLL;
    const key = tileKey(through);
    let toll = this.crossings.get(key);
    if (toll === undefined) {
      toll = tollOf(crossing(this.tick, through));
      this.crossings.set(key, toll);
    }
    return toll;
  }
}

export class MovementChooser {
  choose(view: PartnerView, target: PartnerNpc | null, plan: MovementPlan): Step {
    knownFootwork.forgetOldArena();
    const square = new Square(view.self.tile);
    const ticks = Array.from(
      { length: LOOK_AHEAD_TICKS + 1 },
      (_, ahead) => new TickAhead(view.tick + ahead, plan, square),
    );
    const path = this.search(view, target, plan, ticks, MAX_PATHS);
    if (path.hits === 0 && path.missed === 0) return path.first;
    // To be spared a hit is worth looking everywhere; a tile missed is found by the preferred tile leading to it.
    const wayOut =
      plan.atLeast === undefined
        ? this.search(view, null, plan, ticks, path.hits > 0 ? MAX_ESCAPE_PATHS : MAX_PATHS)
        : this.searchBelow(path, view, plan, ticks, plan.atLeast);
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
  private search(
    view: PartnerView,
    target: PartnerNpc | null,
    plan: MovementPlan,
    ticks: readonly TickAhead[],
    maxPaths: number,
  ): Path {
    const { self, tick: now } = view;
    // An attack overdue is no different from one ready on the next tick.
    const start = startOn(self.tile, Math.max(now + 1, self.nextAttackTick), self.attackSpeedup);
    chargeNext(start, 0, plan, ticks, new Map(), new Map());
    let paths = [start];
    const ways = waysFor(maxPaths);
    let reach: AttackReach | null = null;
    for (let ahead = 1; ahead <= LOOK_AHEAD_TICKS; ahead++) {
      const { tick, footwork } = ticks[ahead];
      const there = target && npcOn(target, tick, plan);
      if (there !== null && (reach === null || !sameTile(reach.target.tile, there.tile))) {
        reach = new AttackReach(self, there);
      }
      ways.begin(paths, ticks[ahead], now, self, target !== null);
      for (let from = 0; from < paths.length; from++) {
        const path = paths[from];
        ways.extend(from, this.stays(path, tick, view, reach, footwork, plan));
        if (ahead > 1 || self.next.move) ways.extend(from, footwork.walksFrom(path.tile, self.running));
      }
      paths = best(ways, ahead, view, plan, ticks, maxPaths);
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
    ticks: readonly TickAhead[],
    atLeast: NonNullable<MovementPlan['atLeast']>,
  ): Path {
    const { self } = view;
    // To one that would die, whatever hurts least comes first.
    const rank = beaten.damage >= self.hp ? compareDamage : (a: Toll, b: Toll) => compareToll(a, b, self.hp);
    const outlook = new Outlook(atLeast, ticks, self.running, self.next.move, rank);
    const charge = (path: Path, ahead: number): void => {
      const tick = ticks[ahead].tick + 1;
      const outcome = plan.outcome(tick, path.tile, trailOf(path, ahead, ticks));
      if (outcome !== null) path.charge(tick, outcome);
    };
    let paths = [startOn(self.tile, view.tick, 0)];
    charge(paths[0], 0);
    if (rank(sum(paths[0], outlook.after(0, paths[0].option)), beaten) >= 0) return beaten;
    for (let ahead = 1; ahead <= LOOK_AHEAD_TICKS; ahead++) {
      const { aimed, footwork } = ticks[ahead];
      const numbers = new Map<number, number>();
      const byKey = new Map<number, Hopeful>();
      for (const path of paths) {
        const here = stay(path.tile, HOLD);
        const walks = ahead > 1 || self.next.move ? footwork.walksFrom(path.tile, self.running) : [];
        for (const option of [here, ...walks]) {
          const soFar = sum(path, ticks[ahead].crossingToll(path.tile, option));
          const expected = sum(soFar, outlook.on(ahead, option));
          if (rank(expected, beaten) >= 0) continue;
          const { damage, hits, missed } = soFar;
          const distaste = path.distaste + ticks[ahead].distasteOf(option) + clicksOf(option);
          const cost: Cost = { damage, hits, missed, attackTicksLost: path.attackTicksLost, distaste };
          const aims = aimed ? numbered(numbers, path.aims, option) : path.aims;
          const next = new Path(path, option, path.attackReady, path.attackSpeedup, aims, cost);
          const key = placeKey(aims, option);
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
          charge(path, ahead);
          return { path, expected: sum(path, outlook.after(ahead, path.option)) };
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
    reach: AttackReach | null,
    footwork: Footwork,
    plan: MovementPlan,
  ): Option[] {
    const { self } = view;
    const allowed = tick === view.tick + 1 ? self.next : FREE;
    const { tile } = path;
    if (reach === null) return [stay(tile, HOLD)];
    const stopped = stay(tile, { kind: 'walk', to: tile });
    const ready = allowed.attack && tick >= path.attackReady;
    if (reach.from(tile)) {
      return ready && plan.mayAttack?.(tick, tile) === false ? [stopped] : [stay(tile, HOLD, ready)];
    }
    if (!allowed.move) return [stay(tile, HOLD)];
    const { tile: to, through } = footwork.towards(reach.target, tile, self.running);
    const attacked = ready && reach.from(to);
    if (attacked && plan.mayAttack?.(tick, to) === false) return [stopped];
    const approach = optionTo(to, HOLD, attacked, through);
    return sameTile(to, tile) ? [approach] : [approach, stopped];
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
    private readonly ticks: readonly TickAhead[],
    private readonly running: boolean,
    /** The next tick lets the character step. */
    private readonly movesNext: boolean,
    private readonly rank: (a: Toll, b: Toll) => number,
  ) {}

  /** For a path left on a tile `ahead` ticks from now, from the tick after on. */
  on(ahead: number, held: Option): Toll {
    const { tile, key } = held;
    let toll = this.landings[ahead].get(key);
    if (toll === undefined) {
      const outcome = this.atLeast(this.ticks[ahead].tick + 1, tile);
      toll = sum(this.after(ahead, held), tollOf(outcome));
      this.landings[ahead].set(key, toll);
    }
    return toll;
  }

  /** The same, less what the very next tick does there. */
  after(ahead: number, held: Option): Toll {
    if (ahead === LOOK_AHEAD_TICKS) return NO_TOLL;
    let toll = this.leavings[ahead].get(held.key);
    if (toll === undefined) {
      toll = this.leastFrom(ahead, held);
      this.leavings[ahead].set(held.key, toll);
    }
    return toll;
  }

  private leastFrom(ahead: number, held: Option): Toll {
    let least = this.on(ahead + 1, held);
    if (ahead === 0 && !this.movesNext) return least;
    const next = this.ticks[ahead + 1];
    for (const option of next.footwork.walksFrom(held.tile, this.running)) {
      if (least.hits === 0 && least.damage === 0 && least.missed === 0) break;
      const toll = sum(this.on(ahead + 1, option), next.crossingToll(held.tile, option));
      if (this.rank(toll, least) < 0) least = toll;
    }
    return least;
  }
}

const tollOf = (outcome: TileOutcome | null): Toll =>
  outcome === null ? NO_TOLL : { damage: outcome.maxDamage, hits: outcome.hits, missed: outcome.missed ?? 0 };

interface Approach {
  readonly tile: Tile;
  readonly through: Tile | null;
}

/** A way to spend a tick, and where it leaves the character. */
interface Option {
  readonly tile: Tile;
  /** The {@link tileKey} of `tile`. */
  readonly key: number;
  /** The tile it runs through, or null for none; absent for a click, where it takes working out ({@link Footwork.throughOn}). */
  readonly through?: Tile | null;
  /** One whole number for `tile` and `through` together, the one a click runs through left out. */
  readonly way: number;
  readonly attacked: boolean;
  readonly step: Step;
}

/** The clicks it takes: of equal ways, the one without is best. */
const clicksOf = ({ step }: Option): number => (step === HOLD ? 0 : 1);

const optionTo = (tile: Tile, step: Step, attacked = false, through?: Tile | null): Option => {
  const key = tileKey(tile);
  // A run ends beside the tile it passes through, so that is one of nine; 0 is for none.
  const passed = through ? (through[0] - tile[0] + 1) * 3 + through[1] - tile[1] + 2 : 0;
  return { tile, key, through, way: key * 16 + passed, attacked, step };
};

/** Staying on a tile. */
const stay = (tile: Tile, step: Step, attacked = false): Option => optionTo(tile, step, attacked, null);

const npcOn = (npc: PartnerNpc, tick: number, { npcAt }: MovementPlan): PartnerNpc =>
  npcAt === undefined ? npc : { ...npc, tile: npcAt(npc, tick) };

function canAttackFrom(tile: Tile, self: PartnerSelf, target: PartnerNpc): boolean {
  const from: Coordinate = [tile[0], tile[1]];
  const at: Coordinate = [target.tile[0], target.tile[1]];
  return (
    !isUnderNpc(from, at, target.size) &&
    isInAttackRange(from, at, target.size, self.attackRange, true, self.meleeReach)
  );
}

/** {@link canAttackFrom} for one target where it stands, worked out once for each tile. */
class AttackReach {
  private readonly known = new Map<number, boolean>();

  constructor(
    private readonly self: PartnerSelf,
    readonly target: PartnerNpc,
  ) {}

  from(tile: Tile): boolean {
    const key = tileKey(tile);
    let reaches = this.known.get(key);
    if (reaches === undefined) {
      reaches = canAttackFrom(tile, this.self, this.target);
      this.known.set(key, reaches);
    }
    return reaches;
  }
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

/** The path that has not begun. */
function startOn(tile: Tile, attackReady: number, attackSpeedup: number): Path {
  const free: Cost = { damage: 0, hits: 0, missed: 0, attackTicksLost: 0, distaste: 0 };
  return new Path(null, stay(tile, HOLD), attackReady, attackSpeedup, 0, free);
}

/**
 * Numbers whole numbers, of 31 bits at most, in the order they are first asked about, from 0. As a `Map` could, but a
 * search asks for each way it tries, and this is several times faster.
 */
class Numbering {
  private count = 0;
  /** Open addressing: each number asked about, plus one, is at its hash or in the next free place after it. 0 is for free. */
  private readonly asked: Int32Array;
  private readonly numbers: Int32Array;

  /** For no more than `most` different ones. */
  constructor(most: number) {
    const size = 2 ** Math.ceil(Math.log2(most * 1.5));
    this.asked = new Int32Array(size);
    this.numbers = new Int32Array(size);
  }

  clear(): void {
    this.count = 0;
    this.asked.fill(0);
  }

  of(value: number): number {
    const asked = this.asked;
    const mask = asked.length - 1;
    let at = (Math.imul(value, 0x9e3779b1) >>> 12) & mask;
    for (; asked[at] !== 0; at = (at + 1) & mask) if (asked[at] === value + 1) return this.numbers[at];
    asked[at] = value + 1;
    this.numbers[at] = this.count;
    return this.count++;
  }
}

/** Ways to spend a tick: a click on any tile that a run reaches, and at most two that stay or attack. */
const MOST_OPTIONS = 26;

/**
 * Where a tick leads, by the ways worth going on with. There are hundreds of them and few are gone on with, so a way is a
 * row in these columns, which every search uses again, and only those few become a {@link Path}.
 */
class Ways {
  private count = 0;
  private readonly damage: Float64Array;
  private readonly hits: Float64Array;
  private readonly missed: Float64Array;
  private readonly attackTicksLost: Float64Array;
  private readonly distaste: Float64Array;
  private readonly attackReady: Float64Array;
  private readonly attackSpeedup: Float64Array;
  /** The place in `paths` of the one it goes on with. */
  private readonly from: Int32Array;
  private readonly options: Option[] = [];
  /** The next way of its group, or -1. */
  private readonly beside: Int32Array;
  /** Its turn among equals: by group, in the order each was first reached, and in a group by when it was tried. */
  private readonly turn: Int32Array;

  /**
   * The first way of each group. A group is those that everything ahead treats alike, apart from what they have cost,
   * and holds none that another of them {@link replaces}.
   */
  private readonly groups: Int32Array;
  private groupCount = 0;
  /** The least damage of the paths that led to each group so far, those left out that ran across something on the way. */
  private readonly leadsFrom: Float64Array;
  /** Groups by kind ({@link kindOf}) and the tile led to, with the one run through where a hazard is aimed at both. */
  private readonly known: Numbering;
  private readonly kinds = new Map<number, number>();

  /** Those still to be handed out: the one at `n` is ahead of those at `2n + 1` and `2n + 2`. */
  private readonly heap: Int32Array;
  private left = 0;

  private paths: readonly Path[] = [];
  private ahead!: TickAhead;
  private now = 0;
  private hp = 0;
  private attackSpeed = 0;
  private attacks = false;

  /** For a search that goes on with `maxPaths` at most. */
  constructor(maxPaths: number) {
    // One more, for the way being tried.
    const most = maxPaths * MOST_OPTIONS + 1;
    this.damage = new Float64Array(most);
    this.hits = new Float64Array(most);
    this.missed = new Float64Array(most);
    this.attackTicksLost = new Float64Array(most);
    this.distaste = new Float64Array(most);
    this.attackReady = new Float64Array(most);
    this.attackSpeedup = new Float64Array(most);
    this.from = new Int32Array(most);
    this.beside = new Int32Array(most);
    this.turn = new Int32Array(most);
    this.groups = new Int32Array(most);
    this.leadsFrom = new Float64Array(most);
    this.heap = new Int32Array(most);
    this.known = new Numbering(most);
  }

  /** Begins on where `ahead` leads from `paths`, which are in order, the best first. */
  begin(
    paths: readonly Path[],
    ahead: TickAhead,
    now: number,
    { hp, attackSpeed }: PartnerSelf,
    attacks: boolean,
  ): void {
    this.paths = paths;
    this.ahead = ahead;
    this.now = now;
    this.hp = hp;
    this.attackSpeed = attackSpeed;
    this.attacks = attacks;
    this.count = 0;
    this.groupCount = 0;
    this.known.clear();
    this.kinds.clear();
  }

  /** Goes on with the path at `from` by each of `options`. */
  extend(from: number, options: readonly Option[]): void {
    const { aims, attackReady, attackSpeedup } = this.paths[from];
    const waiting = this.kindOf(aims, attackReady, attackSpeedup);
    for (const option of options) {
      if (option.attacked) {
        const attackAgain = this.ahead.tick + this.attackSpeed;
        this.add(from, option, attackAgain, 0, this.kindOf(aims, attackAgain, 0));
      } else {
        this.add(from, option, attackReady, attackSpeedup, waiting);
      }
    }
  }

  /** One small number for all that differ in no more than their last step and what they have cost. */
  private kindOf(aims: number, attackReady: number, attackSpeedup: number): number {
    // A delay fits 7 bits, a speedup 3.
    const key = (aims * 128 + Math.min(127, attackReady - this.now)) * 8 + Math.min(7, attackSpeedup);
    let kind = this.kinds.get(key);
    if (kind === undefined) {
      kind = this.kinds.size;
      this.kinds.set(key, kind);
    }
    return kind;
  }

  /** Goes on with the path at `from` by `option`, unless one of its `kind` that leads there too is no worse and no more hurt. */
  private add(from: number, option: Option, attackReady: number, attackSpeedup: number, kind: number): void {
    const { ahead, damage, hits, missed, beside } = this;
    const groups = this.groups;
    const leadsFrom = this.leadsFrom;
    const path = this.paths[from];
    // The tile a way runs through is its last 4 bits.
    const place = (kind * TILES_IN_REACH + ahead.square.indexOf(option.key)) * 16 + (ahead.aimed ? option.way & 15 : 0);
    const group = this.known.of(place);
    const isFirst = group === this.groupCount;
    if (isFirst) {
      this.groupCount += 1;
      groups[group] = -1;
      leadsFrom[group] = Number.POSITIVE_INFINITY;
    }
    // Paths come best first, and a click here costs each of a kind the same: most fall to one that led here before.
    if (option.step !== HOLD && leadsFrom[group] <= path.damage) return;
    // Written down after the last, where the next one goes over it if it falls.
    const way = this.count;
    const unused = this.attacks && !option.attacked && ahead.tick >= path.attackReady;
    damage[way] = path.damage;
    hits[way] = path.hits;
    missed[way] = path.missed;
    this.attackTicksLost[way] = path.attackTicksLost + (unused ? 1 : 0);
    this.distaste[way] = path.distaste + ahead.distasteOf(option) + clicksOf(option);
    // One that is worse whatever it runs across need not be asked about it.
    if (this.isBeaten(way, groups[group])) return;
    const crossed = ahead.crossingToll(path.tile, option);
    if (crossed === NO_TOLL) {
      leadsFrom[group] = Math.min(leadsFrom[group], path.damage);
    } else {
      damage[way] += crossed.damage;
      hits[way] += crossed.hits;
      missed[way] += crossed.missed;
      if (this.isBeaten(way, groups[group])) return;
    }
    this.attackReady[way] = attackReady;
    this.attackSpeedup[way] = attackSpeedup;
    this.from[way] = from;
    this.options[way] = option;
    beside[way] = -1;
    this.count += 1;
    // One with more hits but less damage stays beside a better-ranked one: a hit still to come may kill only the other.
    let last = -1;
    for (let other = groups[group]; other !== -1; other = beside[other]) {
      if (this.replaces(way, other)) continue;
      if (last === -1) groups[group] = other;
      else beside[last] = other;
      last = other;
    }
    if (last === -1) groups[group] = way;
    else beside[last] = way;
  }

  /** Whether `first`, or one after it in its group, {@link replaces} `way`. */
  private isBeaten(way: number, first: number): boolean {
    for (let other = first; other !== -1; other = this.beside[other]) if (this.replaces(other, way)) return true;
    return false;
  }

  /** Whether `a` ranks no worse than `b` and has been hurt no more: then nothing ahead can favor `b`. */
  private replaces(a: number, b: number): boolean {
    return this.damage[a] <= this.damage[b] && this.compare(a, b) <= 0;
  }

  /** {@link compareCosts} of two ways. */
  private compare(a: number, b: number): number {
    const { damage, hits, missed, attackTicksLost, distaste } = this;
    const hp = this.hp;
    return (
      Number(damage[a] >= hp) - Number(damage[b] >= hp) ||
      hits[a] - hits[b] ||
      damage[a] - damage[b] ||
      missed[a] - missed[b] ||
      attackTicksLost[a] - attackTicksLost[b] ||
      distaste[a] - distaste[b]
    );
  }

  /** Has {@link next} hand out all there are. Returns the one hurt least, the first of them. */
  rank(): number {
    const { groups, beside, damage, heap, turn } = this;
    let count = 0;
    let safest = groups[0];
    for (let group = 0; group < this.groupCount; group++) {
      for (let way = groups[group]; way !== -1; way = beside[way]) {
        if (damage[way] < damage[safest]) safest = way;
        turn[way] = count;
        heap[count++] = way;
      }
    }
    this.left = count;
    for (let at = (count >> 1) - 1; at >= 0; at--) this.settle(at, heap[at]);
    return safest;
  }

  /**
   * The best way not handed out yet, and of equal ones the first in {@link turn}, holding first; -1 when none is left. It
   * puts no more of them in order than are asked for.
   */
  next(): number {
    if (this.left === 0) return -1;
    const first = this.heap[0];
    this.left -= 1;
    if (this.left > 0) this.settle(0, this.heap[this.left]);
    return first;
  }

  /** Puts `way` at `at` in the heap, or as far below it as those that are ahead of it reach. */
  private settle(at: number, way: number): void {
    const { heap, left } = this;
    let child = 2 * at + 1;
    while (child < left) {
      if (child + 1 < left && this.isAhead(heap[child + 1], heap[child])) child += 1;
      if (!this.isAhead(heap[child], way)) break;
      heap[at] = heap[child];
      at = child;
      child = 2 * at + 1;
    }
    heap[at] = way;
  }

  private isAhead(a: number, b: number): boolean {
    return (this.compare(a, b) || this.turn[a] - this.turn[b]) < 0;
  }

  pathOf(way: number): Path {
    const before = this.paths[this.from[way]];
    return new Path(before, this.options[way], this.attackReady[way], this.attackSpeedup[way], before.aims, {
      damage: this.damage[way],
      hits: this.hits[way],
      missed: this.missed[way],
      attackTicksLost: this.attackTicksLost[way],
      distaste: this.distaste[way],
    });
  }
}

/** By how many paths a search goes on with. Large, so searches take turns with the same one. */
const knownWays = new Map<number, Ways>();

function waysFor(maxPaths: number): Ways {
  let ways = knownWays.get(maxPaths);
  if (ways === undefined) {
    ways = new Ways(maxPaths);
    knownWays.set(maxPaths, ways);
  }
  return ways;
}

/**
 * The best `maxPaths` of `ways`, which all end `ahead` ticks from now, with what the next tick does to a player on
 * their last tile. A hazard is checked before its tick's movement, so that is settled already, and must count
 * before a path is dropped for one that stands in it.
 */
function best(
  ways: Ways,
  ahead: number,
  { self }: PartnerView,
  plan: MovementPlan,
  ticks: readonly TickAhead[],
  maxPaths: number,
): Path[] {
  const numbers = new Map<number, number>();
  // One answer for every path on a tile, unless they differ in what a hazard is aimed at.
  const outcomes = new Map<number, TileOutcome | null>();
  const charged: Path[] = [];
  let unhurt = 0;
  let safestCharged = false;
  let speedsUp = false;
  // The path hurt least always stays: it is the one a later hit is likeliest to leave alive.
  const safest = ways.rank();
  const charge = (way: number): void => {
    const path = ways.pathOf(way);
    const outcome = chargeNext(path, ahead, plan, ticks, numbers, outcomes);
    charged.push(path);
    if (outcome === null || (outcome.hits === 0 && !outcome.missed)) unhurt += 1;
    safestCharged ||= way === safest;
    speedsUp ||= outcome?.attackSpeedup !== undefined;
  };
  for (let way = ways.next(); way !== -1; way = ways.next()) {
    // Enough came through unhurt: a path ranked below them could gain a speedup at most. That is looked for only where
    // the safest path is further down still, and unhurt too.
    if (unhurt >= maxPaths && way !== safest) {
      if (!speedsUp || (safestCharged && unhurt === maxPaths)) break;
      if (unhurt === maxPaths) continue;
    }
    charge(way);
  }
  if (!safestCharged) charge(safest);
  const kept = charged.sort((a, b) => compareCosts(a, b, self.hp)).slice(0, maxPaths);
  const survivor = charged.reduce((least, path) => (path.damage < least.damage ? path : least));
  if (!kept.includes(survivor)) kept[kept.length - 1] = survivor;
  return kept;
}

/** Adds to `path`, which ends `ahead` ticks from now, what the next tick does to it. Returns what that is. */
function chargeNext(
  path: Path,
  ahead: number,
  plan: MovementPlan,
  ticks: readonly TickAhead[],
  numbers: Map<number, number>,
  outcomes: Map<number, TileOutcome | null>,
): TileOutcome | null {
  const { tick, aimed } = ticks[ahead];
  if (aimed) path.aims = numbered(numbers, path.aims, path.option);
  const place = placeKey(path.aims, path.option);
  let outcome = outcomes.get(place);
  if (outcome === undefined) {
    outcome = plan.outcome(tick + 1, path.tile, trailOf(path, ahead, ticks));
    outcomes.set(place, outcome);
  }
  if (outcome !== null) path.charge(tick + 1, outcome);
  return outcome;
}

/** Where `path`, which ends `last` ticks from now, has been since. */
function trailOf(path: Path, last: number, ticks: readonly TickAhead[]): Trail {
  const now = ticks[0].tick;
  const after = (tick: number, from: number): Path => {
    const end = now + last;
    if (tick < from || tick > end) throw new RangeError(`tick ${tick} is outside the path, ticks ${from} to ${end}`);
    let at = path;
    for (let left = end; left > tick; left--) at = at.before!;
    return at;
  };
  return {
    heldAfter: (tick) => after(tick, now).tile,
    passedOn: (tick) => {
      const { option, before } = after(tick, now + 1);
      return ticks[tick - now].footwork.throughOn(before!.tile, option);
    },
  };
}

/**
 * One whole number for each tile: they fit 11 bits a side. Read by index, as in all that a search asks for every path:
 * taking a tile apart as a list is several times slower until the engine has fully compiled it.
 */
const tileKey = (tile: Tile): number => (tile[0] + 1024) * 2048 + tile[1] + 1024;

/** Equal for paths that hazards treat alike: {@link Path.aims} and the tile they are on. */
const placeKey = (aims: number, { key }: Option): number => aims * 2048 * 2048 + key;

/** The {@link Path.aims} of a path with these and one more step. */
function numbered(numbers: Map<number, number>, aims: number, option: Option): number {
  const step = aims * 2048 * 2048 * 16 + option.way;
  let number = numbers.get(step);
  if (number === undefined) {
    number = numbers.size + 1;
    numbers.set(step, number);
  }
  return number;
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
