import type { NpcActor } from '../../../core/actors/NpcActor';
import type { PlayerActor } from '../../../core/actors/PlayerActor';
import { chebyshevDistanceToRect } from '../../../core/combat/chebyshevDistance';
import { isInAttackRange, isUnderNpc } from '../../../core/combat/distance';
import { applyFlinch, isFlinchable } from '../../../core/combat/flinch';
import { calculateProjectileEndTime, hitDelayFromEndTime } from '../../../core/combat/hitDelay';
import { isNpcActionReady } from '../../../core/combat/npcActionClock';
import { hasNpcAttackReach } from '../../../core/combat/npcAttackRequest';
import {
  getFormulaStyle,
  getPlayerEffectiveCombatParams,
  getProjectileTiming,
} from '../../../core/combat/weaponCombatData';
import { TickEvents } from '../../../core/events/TickEvents';
import { playerMoveToApproachTiles, playerMoveToNpc, walkBfsPath } from '../../../core/movement';
import { standardNpcCombatMove } from '../../../core/npcCombatMovement';
import { npcFootprintsOverlap } from '../../../core/npcOccupancy';
import type { NpcDefinitionContext } from '../../../core/npcs/types';
import { findPath } from '../../../core/pathfinder';
import { WorldState } from '../../../core/WorldState';
import { BANDOS_LOC_INTERACTIONS } from '../../../encounters/bandos/constants';
import { GRAARDOR_SIZE } from '../../../npcs/bandos/constants';
import { createGraardor } from '../../../npcs/bandos/graardor';
import type { Coordinate } from '../../../types/simulation';
import type { GroundClickAim, Sample, TakeInput, Tile } from '../../model';
import { GRAARDOR } from './binding';

const PLAYER = 'player';

/**
 * What Graardor does over the next ticks to a learner who makes given clicks: whether he gets an attack
 * in, and whether theirs leave on time. Each of his turns is the engine's own (`standardNpcCombatMove`
 * with its red-X hold, his melee reach, the shared action clock and flinch), and each of the player's
 * steps is the engine's own pathing, so a route is judged by what the fight does and never by a list of
 * tiles. For his lessons alone: he is the only NPC whose turns touch the player's route here, he steps
 * through his sergeants (`docs/encounters/bandos-policy.md`, policy 2), and nothing else moves him.
 *
 * Two things the sample does not carry are not guessed: which way he steps off a player he stands on
 * and is not held under (a roll), and, for a spell, whether it hits (his flinch comes a tick after a
 * splash and as the spell lands otherwise). Every way they can go is played.
 */

export interface FightAt {
  readonly tick: number;
  readonly player: Tile;
  readonly graardor: Tile;
  /** The first tick he can attack on. */
  readonly ready: number;
  /** The player is on an interaction that holds him while they stand under him: an attack, an object or a Take. */
  readonly engaged: boolean;
}

export interface AheadInput {
  readonly tick: number;
  readonly input: TakeInput;
}

export interface Ahead {
  /** The tick he first attacks on; null for none. */
  readonly attacked: number | null;
  /** The first of the player's attacks that cannot leave on its tick: too far off. */
  readonly late: number | null;
  /** It goes this way only if one of the player's spells splashes. */
  readonly splashed: boolean;
  readonly end: FightAt;
}

/** Every way the fight can go from here: one, unless a roll the sample does not carry makes a difference. */
export interface Ways {
  readonly ways: readonly Ahead[];
  /** They are all of them: past `MOST_ROLLS` the rest are not played. */
  readonly complete: boolean;
}

/** The learner as they fight on `sample`: how fast they move, what their weapon reaches and when its hits land. */
export interface Fighter {
  /** Ticks between their attacks. */
  readonly speed: number;
  readonly running: boolean;
  readonly inRange: (from: Tile, graardor: Tile) => boolean;
  /** Each step of a route already found, by where it goes and from where: looking ahead asks for the same ones over and over. */
  readonly steps: Map<string, Coordinate>;
  /** Ticks from an attack made there to the flinch it gives him, one for each way it can roll. */
  readonly flinchAfter: (from: Tile, graardor: Tile) => readonly number[];
}

const coordinate = ([x, y]: Tile): Coordinate => [x, y];
const tileOf = ([x, y]: Readonly<Coordinate>): Tile => [x, y];

export function fighterOn(sample: Sample): Fighter {
  const { state } = sample;
  const { attackRange, attackSpeed, meleeReach } = getPlayerEffectiveCombatParams({
    equipmentStats: state.equipmentStats,
    equipment: state.playerEquipment,
    selectedAttackStyleIndex: state.selectedAttackStyleIndex,
    combatSupplies: state.playerCombatSupplies,
  });
  const { weapon } = state.playerEquipment;
  const timing = getProjectileTiming(weapon);
  const magic = getFormulaStyle(weapon, state.selectedAttackStyleIndex) === 'magic';
  return {
    steps: new Map(),
    speed: attackSpeed,
    running: state.isRunEnabled && state.runEnergy.energy > 0,
    inRange: (from, graardor) =>
      !isUnderNpc(coordinate(from), coordinate(graardor), GRAARDOR_SIZE) &&
      isInAttackRange(coordinate(from), coordinate(graardor), GRAARDOR_SIZE, attackRange, true, meleeReach),
    flinchAfter: (from, graardor) => {
      if (timing === undefined) return [1];
      const distance = chebyshevDistanceToRect(from[0], from[1], graardor[0], graardor[1], GRAARDOR_SIZE);
      const lands = hitDelayFromEndTime(calculateProjectileEndTime(timing, distance));
      // A splash flinches him the tick after it is cast (`flinchWindowStartTick`).
      return magic ? [lands, 1] : [lands];
    },
  };
}

/** The fight as `sample` shows it; null with no Graardor to fight. `engaged` for the clicks in force on it. */
export function fightOn(sample: Sample): FightAt | null {
  const graardor = sample.state.npcs.find((npc) => npc.id === GRAARDOR && npc.alive);
  if (graardor === undefined) return null;
  return {
    tick: sample.tick,
    player: tileOf(sample.state.playerPosition),
    graardor: tileOf(graardor.position),
    ready: graardor.attackTimer?.nextAttackTick ?? 0,
    engaged: sample.attacking || sample.pendingLocInteraction !== null || sample.pendingItemPickup !== null,
  };
}

/** An attack already made, and the ticks after it its hit can flinch him on, one for each way it rolled. */
export interface Launched {
  readonly on: number;
  readonly after: readonly number[];
}

/** A click's own route, where it is known already: a projected walk, through the tick before the next input. */
export interface FirstMove {
  readonly at: (tick: number) => Tile;
  readonly engaged: boolean;
}

/**
 * Plays `inputs` on from `start` through tick `through`: `first`, when given, is where the player goes
 * until the first of them. An attack among them is due on its own tick. `inFlight`: attacks already made
 * whose hits may still be on their way to him. `pile`: where a Take among them goes.
 */
export function playAhead(
  start: FightAt,
  fighter: Fighter,
  inputs: readonly AheadInput[],
  through: number,
  options: { readonly first?: FirstMove; readonly inFlight?: readonly Launched[]; readonly pile?: Tile } = {},
): Ways {
  const ways: Ahead[] = [];
  // Every way the rolls the sample does not carry could go, where it would make a difference. A roll is
  // decided once it has: a spell's can matter only after a later one of his steps has gone another way.
  const open: Rolls[] = [new Map()];
  while (open.length > 0 && ways.length < MOST_ROLLS) {
    const rolls = open.pop() as Rolls;
    const { mattered, ...ahead } = playOnce(start, fighter, inputs, through, options, rolls);
    ways.push(ahead);
    const decided = new Map(rolls);
    for (const [roll, count] of mattered) {
      if (decided.has(roll)) continue;
      for (let way = 1; way < count; way++) open.push(new Map(decided).set(roll, way));
      decided.set(roll, 0);
    }
  }
  return { ways, complete: open.length === 0 };
}

/** Which way each roll goes, by the order they come up in: the first way for any not named. */
type Rolls = ReadonlyMap<number, number>;

/** Rolls that matter are few (he flinches at most once in eight ticks): past this many ways, nothing is said to fail. */
const MOST_ROLLS = 64;

/** The ways he can step off a player he stands on and is not held under (`standardNpcCombatMove`). */
const STEPS_OFF = 4;

function playOnce(
  start: FightAt,
  fighter: Fighter,
  inputs: readonly AheadInput[],
  through: number,
  options: { readonly first?: FirstMove; readonly inFlight?: readonly Launched[]; readonly pile?: Tile },
  rolls: Rolls,
): Ahead & { readonly mattered: ReadonlyMap<number, number> } {
  let rolled = 0;
  /** The rolls that made a difference, in the order they did, and how many ways each could go. */
  const mattered = new Map<number, number>();
  let splashed = false;
  const world = new WorldState();
  const graardor: NpcActor = createGraardor({
    id: GRAARDOR,
    position: coordinate(start.graardor),
    spawnTick: 0,
    targetId: PLAYER,
    passThruNpcs: true,
  });
  graardor.combat.nextActionTick = start.ready;
  // The fields his turn reads of the player: where they stand, and what they are on (`isNpcMovementSuppressed`).
  const player = {
    id: PLAYER,
    kind: 'player',
    alive: true,
    size: 1,
    position: coordinate(start.player),
    lastInteractedNpcId: GRAARDOR,
    pendingItemPickup: null,
    attackTarget: start.engaged ? GRAARDOR : null,
    attackInteractionActive: true,
  } as unknown as PlayerActor;
  world.actors.set(PLAYER, player);
  world.registerNpc(graardor);
  const context: NpcDefinitionContext = {
    tick: start.tick,
    world,
    tickEvents: new TickEvents(),
    // Asked only for the way he steps off a player he is not held on.
    random: () => {
      const at = rolled++;
      mattered.set(at, STEPS_OFF);
      return ((rolls.get(at) ?? 0) + 0.5) / STEPS_OFF;
    },
    spawnNpc: () => {},
    despawnNpc: () => {},
    logEvent: () => {},
  };
  /** Each hit of the player's on its way: the roll it is, when it flinches him, and when it could have. */
  const landing: { readonly roll: number; readonly on: number; readonly either: readonly number[] }[] = [];
  const launch = (on: number, after: readonly number[]) => {
    const roll = rolled++;
    const either = after.map((ticks) => on + ticks);
    landing.push({ roll, on: either[rolls.get(roll) ?? 0] ?? either[0], either });
  };
  for (const { on, after } of options.inFlight ?? []) launch(on, after);
  let move: ((from: Coordinate) => Coordinate) | null = options.first === undefined ? () => player.position : null;
  if (options.first !== undefined) player.attackTarget = options.first.engaged ? GRAARDOR : null;
  let attacked: number | null = null;
  let late: number | null = null;
  /** The Take in force, and whether it has picked the item up: that ends its hold on him, and no later Take has one. */
  let taking = false;
  let taken = false;
  let tick = start.tick;
  while (tick < through) {
    tick += 1;
    let attacksNow = false;
    for (const { tick: on, input } of inputs) {
      if (on !== tick) continue;
      attacksNow = input.kind === 'action' && input.action.type === 'attackTarget';
      taking = isTake(input) && !taken;
      player.attackTarget = input.kind === 'walk' || (isTake(input) && taken) ? null : GRAARDOR;
      move = routeOf(input, fighter, graardor, taken ? undefined : options.pile);
    }
    for (const { roll, on, either } of landing) {
      if (either.length > 1 && either.includes(tick) && isFlinchable(graardor.combat, tick, PLAYER)) {
        mattered.set(roll, either.length);
        splashed ||= (rolls.get(roll) ?? 0) > 0;
      }
      if (on === tick) applyFlinch(graardor.combat, tick, PLAYER);
    }
    // His turn, on where the player stood as the tick began: the step, then the attack.
    const overlapped = npcFootprintsOverlap(graardor, player);
    const [request] = standardNpcCombatMove(graardor, { ...context, tick });
    const step = request?.path[0];
    if (step !== undefined) graardor.position = [step[0], step[1]];
    if (!overlapped && isNpcActionReady(graardor.combat, tick) && hasNpcAttackReach(graardor, player, 1)) {
      attacked = tick;
      break;
    }
    const [x, y] = player.position;
    if (taking && x === options.pile?.[0] && y === options.pile[1]) {
      taken = true;
      taking = false;
      player.attackTarget = null;
    }
    player.position = move === null ? coordinate(options.first!.at(tick)) : move(player.position);
    if (!attacksNow) continue;
    const from = tileOf(player.position);
    const at = tileOf(graardor.position);
    if (!fighter.inRange(from, at)) {
      late = tick;
      break;
    }
    launch(tick, fighter.flinchAfter(from, at));
  }
  return {
    attacked,
    late,
    splashed,
    mattered,
    end: {
      tick,
      player: tileOf(player.position),
      graardor: tileOf(graardor.position),
      ready: graardor.combat.nextActionTick,
      engaged: player.attackTarget !== null,
    },
  };
}

const isTake = (input: TakeInput) => input.kind === 'action' && input.action.type === 'pickupGroundItem';

/** One tick of the player's route for `input`, as the engine moves them. */
function routeOf(
  input: TakeInput,
  { running, inRange, steps }: Fighter,
  graardor: NpcActor,
  pile: Tile | undefined,
): (from: Coordinate) => Coordinate {
  /** A step toward somewhere that does not move: the same from the same tile, however often it is asked. */
  const toward = (where: string, step: (from: Coordinate) => Coordinate) => (from: Coordinate) => {
    const key = `${where} ${from[0]},${from[1]}`;
    let found = steps.get(key);
    if (found === undefined) {
      found = step(from);
      steps.set(key, found);
    }
    return coordinate(tileOf(found));
  };
  const walk = (to: Coordinate, runs: boolean) =>
    toward(`${to} ${runs}`, (from) => walkBfsPath(from, findPath(from, to), runs).position);
  if (input.kind === 'walk') return walk(coordinate(input.to), running !== (input.ctrl === true));
  const { action } = input;
  if (action.type === 'attackTarget') {
    return (from) =>
      inRange(tileOf(from), tileOf(graardor.position))
        ? from
        : playerMoveToNpc(from, graardor.position, GRAARDOR_SIZE, running).position;
  }
  if (action.type === 'locInteraction') {
    const object = BANDOS_LOC_INTERACTIONS.find((each) => each.key === action.key);
    if (object !== undefined) {
      return toward(action.key, (from) => playerMoveToApproachTiles(from, object.approachTiles, running).position);
    }
  }
  if (action.type === 'pickupGroundItem' && pile !== undefined) return walk(coordinate(pile), running);
  return (from) => from;
}

/* ------------------------------------------------------------------------------------------------
 * What a run has to do, and whether a lap can go on.
 * --------------------------------------------------------------------------------------------- */

/** Asked where the route runs on between two attacks. */
export const RUN_ON = 'Run clear of Graardor, to where you can attack.';
/** Said of a run that is good for the next attack, but from where the lap as taught does not go on. */
export const OFF_THE_LAP = "You can attack from there, but you won't be in position for the rest of the lap.";

/** Said of a run that comes down to a roll: which way he steps off the learner. */
export const CHANCY = 'That can work, but Graardor may still catch you there.';

/** Said of a run that works only if one of the learner's spells does no damage: a splash puts his attack off sooner than a hit. */
export const IF_IT_SPLASHES = 'That only works if your cast splashes.';

/** The clean lap from here: what the example goes on to click, by tick, and how far on it is looked at. */
export interface LapAhead {
  readonly inputs: readonly AheadInput[];
  /** The tick the next attack is due on. */
  readonly attack: number;
  readonly through: number;
  /** Where the lap's Take goes, if it has one. */
  readonly pile?: Tile;
}

const clean = (ahead: Ahead) => ahead.attacked === null && ahead.late === null;

/** The player's latest attack, if its hit may not have landed on `sample`: from where both stood as it was made. */
function inFlightOn(sample: Sample, start: FightAt, fighter: Fighter): Launched[] {
  const { state } = sample;
  const on = state.playerNextAttackTick - fighter.speed;
  const then = (history: ReadonlyMap<number, Coordinate> | undefined, now: Tile): Tile => {
    const stood = on === sample.tick ? undefined : history?.get(on);
    return stood === undefined ? now : tileOf(stood);
  };
  const graardor = state.npcs.find((npc) => npc.id === GRAARDOR);
  const after = fighter.flinchAfter(then(state.playerHistory, start.player), then(graardor?.history, start.graardor));
  return Math.max(...after) + on > sample.tick ? [{ on, after }] : [];
}

/**
 * A run between two attacks, judged by what Graardor does (`playAhead`): he gets no attack in before the
 * learner's next click can move them, and the next attack leaves on time from where this one has them.
 * The clicks the example still makes before that attack may follow it, or not. Where the lap as taught
 * then goes on clean through `lap.through` the click is as good as the example's; where it does not, the
 * click is taken and says so (`OFF_THE_LAP`). One that comes down to a roll is taken too, and says which:
 * the way he steps (`CHANCY`), or the learner's own spell missing (`IF_IT_SPLASHES`).
 */
export function runAim(
  sample: Sample,
  lap: LapAhead,
  ask: Pick<GroundClickAim, 'instruction' | 'checks' | 'marks' | 'marksAt'> & {
    /** The click made instead holds him while the learner is under him: an object. */
    readonly engaged?: boolean;
  },
): GroundClickAim | null {
  const start = fightOn(sample);
  if (start === null) return null;
  const fighter = fighterOn(sample);
  const inFlight = inFlightOn(sample, start, fighter);
  const between = lap.inputs.filter((each) => each.tick < lap.attack);
  const after = lap.inputs.filter((each) => each.tick >= lap.attack);
  const { engaged, ...shown } = ask;
  return {
    ...shown,
    readsThrough: lap.attack - 1,
    // As far as they can run by then: off the lap, the tiles that still work can be that far.
    reach: 2 * (lap.attack - 1 - sample.tick),
    answeredBy: (move) => {
      const routes = Array.from({ length: between.length + 1 }, (_, dropped) =>
        playAhead(start, fighter, [...between.slice(dropped), ...after], lap.through, {
          first: { at: move.at, engaged: engaged === true },
          inFlight,
          ...(lap.pile === undefined ? {} : { pile: lap.pile }),
        }),
      );
      const every = (holds: (way: Ahead) => boolean) =>
        routes.some((route) => route.complete && route.ways.every(holds));
      if (every(clean)) return { accepted: true };
      const beyond = (tick: number | null, limit: number) => tick === null || tick > limit;
      // His turn on the tick after the next attack still finds them where this click put them.
      const reachesNext = (way: Ahead) => beyond(way.attacked, lap.attack + 1) && beyond(way.late, lap.attack);
      if (every(reachesNext)) return { accepted: true, costs: OFF_THE_LAP };
      const ways = routes.flatMap((route) => route.ways);
      const good = ways.filter(reachesNext);
      if (good.length > 0 || routes.some((route) => !route.complete)) {
        const splashes = good.length > 0 && good.every((way) => way.splashed);
        return { accepted: true, costs: splashes ? IF_IT_SPLASHES : CHANCY, unsure: true };
      }
      return {
        accepted: false,
        reason: ways.some((way) => way.late !== null)
          ? "You'd be too far away to attack on time."
          : 'Graardor would reach you there and attack.',
      };
    },
  };
}

/**
 * Whether the lap can go round again from `sample`, its next first attack just made: the lap as taught,
 * played on through `lap.through`, with no attack of his and none of the player's late. True where only a
 * roll could stop it.
 */
export function lapGoesOn(sample: Sample, lap: Omit<LapAhead, 'attack'>): boolean {
  const start = fightOn(sample);
  if (start === null) return true;
  const fighter = fighterOn(sample);
  const ahead = playAhead(start, fighter, lap.inputs, lap.through, {
    inFlight: inFlightOn(sample, start, fighter),
    ...(lap.pile === undefined ? {} : { pile: lap.pile }),
  });
  return ahead.ways.some(clean) || !ahead.complete;
}
