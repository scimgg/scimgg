import type { NpcActor } from '../../core/actors/NpcActor';
import type { EncounterContext, EncounterEngineContext, NpcMovementRequest } from '../../core/encounters/types';
import type { WorldState } from '../../core/WorldState';
import type { Coordinate } from '../../types/simulation';

/**
 * The enrage's abyssal pathfinder: it spawns with the enrage roar, walks a ring around the pool a tile a tick,
 * and outside its area the enraged orbs pierce protection prayers (`orbPiercesPrayer`). See
 * docs/encounters/leviathan-policy.md#enrage-and-pathfinder.
 */

/** NPC 12220 (RuneLite gameval `NpcID` LEVIATHAN_BUFF_NPC): size 3, no options, in pinned cache 2772. */
export const PATHFINDER_NPC_ID = 12220;
export const PATHFINDER_ID = 'leviathan-pathfinder';
export const PATHFINDER_SIZE = 3;
/** NPC 12220's stand and walk in pinned cache 2772 are both sequence 10295. */
export const PATHFINDER_SEQ = 10295;
/** Its spawn clip (RuneLite gameval; R1 relative tick 136). */
export const PATHFINDER_SPAWN_SEQ = 10296;
/** "Ranged attack range of 2 for Awakened" around the 3×3: a 7×7 area, Chebyshev 3 from its centre (S). */
export const PATHFINDER_RADIUS = 3;
/**
 * Recorded (`LEVIATHAN_PATHFINDER`): R1's enrage roar (STUN_01 and a debris set) on relative tick 132, the
 * pathfinder's spawn with "The Leviathan focuses on you intensely..." on 136.
 */
export const PATHFINDER_SPAWN_DELAY_TICKS = 4;
/**
 * Recorded (`LEVIATHAN_PATHFINDER`): its server tile stood on R1 relative ticks 136–138 and moved from 139, so it
 * stands for 3 ticks counting its spawn tick and first moves 3 ticks after it.
 */
export const PATHFINDER_STILL_TICKS = 3;
/**
 * The enrage's continual debris: the set after the enrage roar's comes `PATHFINDER_FIRST_DEBRIS_GAP_TICKS` later, then
 * one every `PATHFINDER_DEBRIS_INTERVAL_TICKS`. Recorded: the enrage sets on ticks 268, 276, then every 10 to 386
 * (normal mode, 2026-12-02); 270, 278, 288 (2026-12-01, 20261201-150346); R1's 490 and 498.
 */
export const PATHFINDER_FIRST_DEBRIS_GAP_TICKS = 8;
export const PATHFINDER_DEBRIS_INTERVAL_TICKS = 10;

/** Whether the enrage drops a set of debris `ticksSinceEnrage` after its roar (the roar's own set excluded). */
export function isEnrageDebrisTick(ticksSinceEnrage: number): boolean {
  const sinceFirst = ticksSinceEnrage - PATHFINDER_FIRST_DEBRIS_GAP_TICKS;
  return sinceFirst >= 0 && sinceFirst % PATHFINDER_DEBRIS_INTERVAL_TICKS === 0;
}

/** The ring its centre walks, clockwise, a tile a tick without waiting at corners. Recorded (2026-12-02): 2.5 laps. */
const RING = { minX: 27, maxX: 39, minY: 30, maxY: 42 } as const;
/** The ring's corners clockwise from the north-west, where it spawns (S: "the next corner clockwise"). */
export const PATHFINDER_CORNERS: readonly Coordinate[] = [
  [RING.minX, RING.maxY],
  [RING.maxX, RING.maxY],
  [RING.maxX, RING.minY],
  [RING.minX, RING.minY],
];

/** The next tile clockwise on the ring: east along its north side, south along its east, and so on. */
export function pathfinderStep([x, y]: Coordinate): Coordinate {
  if (y === RING.maxY && x < RING.maxX) return [x + 1, y];
  if (x === RING.maxX && y > RING.minY) return [x, y - 1];
  if (y === RING.minY && x > RING.minX) return [x - 1, y];
  return [x, y + 1];
}

/**
 * Its spawn centre: the first corner clockwise from the north-west whose centre holds no blocker, or the north-west
 * if all four do. S gives the corner rule; that "blocked" means a blocker on the centre tile is Policy
 * (open question 11).
 */
export function pathfinderSpawnCentre(blockers: ReadonlySet<string>): Coordinate {
  const free = PATHFINDER_CORNERS.find(([x, y]) => !blockers.has(`${x},${y}`)) ?? PATHFINDER_CORNERS[0];
  return [...free];
}

/**
 * Its arrival before it spawns: graphic `LEVIATHAN_SPOTANIMS.pathfinderArrival` on its spawn centre and the four tiles
 * beside it, each in four waves 30 cycles apart from the enrage roar. Recorded in three enrages (2026-11-30 R1,
 * 2026-12-01, 2026-12-02): 20 of graphic 2298 on (27, 42) and its neighbours at 0, 30, 60 and 90 cycles, on the enrage
 * roar's debris set and no other; the pathfinder spawned on (27, 42) each time. Centring it on another corner when
 * (27, 42) is blocked is Policy (open question 11).
 */
export const PATHFINDER_ARRIVAL_DELAYS_CYCLES = [0, 30, 60, 90] as const;

export function pathfinderArrivalTiles([x, y]: Coordinate): Coordinate[] {
  return [
    [x, y],
    [x, y + 1],
    [x, y - 1],
    [x + 1, y],
    [x - 1, y],
  ];
}

/**
 * Inside its area, ranged has "perfect accuracy and an increased minimum hit" (S), 20% of the max hit (W, from Mod
 * Ash), and magic "doubled damage instead of perfect accuracy" (S). Judged at launch: Policy (open question 11).
 */
export const PATHFINDER_RANGED_MINIMUM_PERCENT = 20;

export function isInsidePathfinderArea([cx, cy]: Coordinate, [x, y]: Coordinate): boolean {
  return Math.max(Math.abs(x - cx), Math.abs(y - cy)) <= PATHFINDER_RADIUS;
}

const centreOf = ({ position: [x, y] }: Pick<NpcActor, 'position'>): Coordinate => [x + 1, y + 1];

/** Whether `position` is inside the area of the pathfinder now up; false when none is. */
export function isInLivePathfinderArea(world: Pick<WorldState, 'getNpc'>, position: Coordinate): boolean {
  const actor = world.getNpc(PATHFINDER_ID);
  return actor?.alive === true && isInsidePathfinderArea(centreOf(actor), position);
}

/**
 * The share of a pierced orb that gets through the correct protection prayer: half its roll, floored. Fitted to P2
 * (Awakened): prayed orbs outside the area dealt magic 17, 15, 27, 24 and 16 of a 55 max and ranged 10 and 0 of 41, and
 * testing in game put it at about 50% (Crecket, 2026-12-02). One normal-mode enrage fits nearer a quarter (13 hits of
 * 1–7, of 24 ranged and 32 magic); the Wiki gives no amount (open question 11).
 */
export const PATHFINDER_OUTSIDE_PRAYER_SHARE = 0.5;

/**
 * Whether an orb launched on `launchTick` pierces the protection prayer at its prayer check: the pathfinder was up
 * by the launch (W Changes, 16 August 2023: not between the enrage and its spawn) and the player stood outside its
 * area as the tick began (S, Enrage phase). The check runs after the pathfinder's step and before the player's, so
 * its tile then is `previousPosition`. Recorded (P2 2868): a ranged orb on Protect from Missiles dealt 0 with the player
 * 3 tiles from its centre as the tick began and 4 after its step; P2 2867, 4 tiles out as the tick began, pierced.
 */
export function orbPiercesPrayer(launchTick: number, ctx: Pick<EncounterEngineContext, 'world' | 'player'>): boolean {
  const actor = ctx.world.getNpc(PATHFINDER_ID);
  if (!actor?.alive || actor.spawnTick === undefined || actor.spawnTick > launchTick) return false;
  return !isInsidePathfinderArea(centreOf({ position: actor.previousPosition }), ctx.player.position);
}

const southWest = ([x, y]: Coordinate): Coordinate => [x - 1, y - 1];

function createPathfinder(centre: Coordinate, spawnTick: number): NpcActor {
  const position = southWest(centre);
  return {
    id: PATHFINDER_ID,
    kind: 'npc',
    role: 'npc',
    npcTypeId: PATHFINDER_NPC_ID,
    archetypeId: PATHFINDER_ID,
    position,
    previousPosition: [...position],
    size: PATHFINDER_SIZE,
    facing: 0,
    alive: true,
    spawnTick,
    // The cache type has no options: nothing targets it, and the player stands in it.
    untargetable: true,
    blocksNpcMovement: false,
    passThruNpcs: true,
    history: new Map(),
    vitals: { hp: 1, maxHp: 1 },
    combat: {
      attackSpeed: 1,
      attackRange: 0,
      attackStyle: 'typeless',
      nextActionTick: 0,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: PATHFINDER_SEQ, walk: null, run: null, attack: null, death: null },
    },
  };
}

type SpawnContext = Pick<EncounterContext, 'tick' | 'spawnNpc'>;
type WorldContext = Pick<EncounterContext, 'world'>;

/** The pathfinder's run state: whether it is up, and when it first moves. */
export class LeviathanPathfinder {
  private spawned = false;
  private stillUntilTick = Number.NEGATIVE_INFINITY;

  /** The tick it spawns on, once the enrage has begun. */
  private spawnTick: number | null = null;

  /** A new run or phase: none is up or due. The caller removes any actor first. */
  clear(): void {
    this.spawned = false;
    this.spawnTick = null;
    this.stillUntilTick = Number.NEGATIVE_INFINITY;
  }

  /** Sets the tick it spawns on; `spawnIfDue` spawns it then. */
  schedule(spawnTick: number): void {
    if (this.spawnTick === null) this.spawnTick = spawnTick;
  }

  /** Spawns it once its tick has come, at the corner free of blockers then, returning whether it spawned now. */
  spawnIfDue(blockers: ReadonlySet<string>, ctx: SpawnContext): boolean {
    if (this.spawned || this.spawnTick === null || ctx.tick < this.spawnTick) return false;
    this.spawned = true;
    this.stillUntilTick = ctx.tick + PATHFINDER_STILL_TICKS - 1;
    ctx.spawnNpc(createPathfinder(pathfinderSpawnCentre(blockers), ctx.tick));
    return true;
  }

  despawn(ctx: WorldContext & Pick<EncounterContext, 'despawnNpc'>): void {
    if (this.spawned && ctx.world.getNpc(PATHFINDER_ID)) ctx.despawnNpc(PATHFINDER_ID);
  }

  /** Its step this tick, one tile clockwise on the ring once its still ticks are over. */
  move(actor: NpcActor, ctx: Pick<EncounterContext, 'tick'>): NpcMovementRequest[] {
    if (ctx.tick <= this.stillUntilTick) return [];
    const next = pathfinderStep([actor.position[0] + 1, actor.position[1] + 1]);
    return [{ npcId: actor.id, path: [southWest(next)] }];
  }
}
