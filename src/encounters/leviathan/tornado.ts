import type { NpcActor } from '../../core/actors/NpcActor';
import type { EncounterContext, EnvironmentalDamage, NpcMovementRequest } from '../../core/encounters/types';
import { mulberry32 } from '../../core/rng';
import { LEVIATHAN_MAX_HP } from '../../npcs/leviathan/leviathan';
import type { Coordinate } from '../../types/simulation';

/**
 * The Awakened tornado: it spawns once at half HP, walks at the player a tile a tick and hits on contact.
 * See docs/encounters/leviathan-policy.md#tornado.
 */

/** NPC 12222 (RuneLite gameval `NpcID` LEVIATHAN_TORNADO): size 1, not interactable, in pinned cache 2772. */
export const TORNADO_NPC_ID = 12222;
export const TORNADO_ID = 'leviathan-tornado';
/** NPC 12222's stand and walk in pinned cache 2772 are both sequence 8100. */
export const TORNADO_SEQ = 8100;
/** At 50%, "a tornado will spawn in the arena and move towards the player" (Strategies, Awakened mode). */
export const TORNADO_SPAWN_HP = LEVIATHAN_MAX_HP / 2;
/**
 * Recorded: the three spawn tiles seen, R2's (34, 41) with the player at (25, 40) (`LEVIATHAN_TORNADO`), R7's (42, 35)
 * with the player at (42, 41) (2026-12-01, tick 389) and the Awakened packet log's (36, 42) with the player at (29, 41)
 * (leviathan-awakened-packet-data-1.txt, tick 6897). The last was not the nearest of them to the player.
 */
export const TORNADO_SPAWN_TILES: readonly Coordinate[] = [
  [34, 41],
  [42, 35],
  [36, 42],
];

const SPAWN_TILE_SALT = 0x544f_524e;

/** Policy (a guess, open question 12): one of the recorded spawn tiles, drawn evenly from the run's seed. */
export function tornadoSpawnTile(seed: number): Coordinate {
  return TORNADO_SPAWN_TILES[Math.floor(mulberry32(seed ^ SPAWN_TILE_SALT)() * TORNADO_SPAWN_TILES.length)];
}
/** Policy: S's "40+ damage" on contact, R2's one contact hit 44 (open question 12). */
export const TORNADO_CONTACT_DAMAGE: readonly [number, number] = [40, 50];
/** Recorded (`LEVIATHAN_TORNADO`): contact on 371, the hit on 372, on the same tile through 378. */
export const TORNADO_PAUSE_TICKS = 7;
export const TORNADO_DAMAGE_SOURCE = 'Tornado';

/**
 * One step from `from` towards `to`, ignoring every blocker (Recorded: it crossed the pool's edge and rubble). It steps
 * diagonally when the shorter axis is over half the longer, straight along the longer one when under half, and on an
 * exact half it breaks the tie one way round: diagonal for a north-east or south-west target when the y axis is the
 * longer, for a north-west or south-east one when the x axis is. Recorded: all 238 of its moves in R2 (2026-11-30) and
 * R7 (2026-12-01) and all 263 in the Awakened packet log (2026-12-02), each towards the player's tile as the tick began (`LEVIATHAN_TORNADO`).
 */
export function tornadoStep([x, y]: Coordinate, [tx, ty]: Coordinate): Coordinate {
  const dx = tx - x;
  const dy = ty - y;
  const [ax, ay] = [Math.abs(dx), Math.abs(dy)];
  const diagonal =
    ax === ay ||
    (ax > ay ? 2 * ay > ax || (2 * ay === ax && dx * dy < 0) : 2 * ax > ay || (2 * ax === ay && dx * dy > 0));
  if (diagonal) return [x + Math.sign(dx), y + Math.sign(dy)];
  return ax > ay ? [x + Math.sign(dx), y] : [x, y + Math.sign(dy)];
}

function createTornado(spawnTick: number, tile: Coordinate): NpcActor {
  return {
    id: TORNADO_ID,
    kind: 'npc',
    role: 'npc',
    npcTypeId: TORNADO_NPC_ID,
    archetypeId: TORNADO_ID,
    position: [...tile],
    previousPosition: [...tile],
    size: 1,
    facing: 0,
    alive: true,
    spawnTick,
    // The cache type has no options and is not interactable: nothing targets it, and it blocks nobody.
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
      animations: { idle: TORNADO_SEQ, walk: null, run: null, attack: null, death: null },
    },
  };
}

type SpawnContext = Pick<EncounterContext, 'tick' | 'spawnNpc'>;
type DespawnContext = Pick<EncounterContext, 'world' | 'despawnNpc'>;

/** The tornado's run state: whether it has spawned, when it next moves, and its pending contact hit. */
export class LeviathanTornado {
  private spawned = false;
  /** It does not move on or before this tick: its spawn tick, then the pause after a contact. */
  private stillUntilTick = Number.NEGATIVE_INFINITY;
  private hitTick = Number.NEGATIVE_INFINITY;
  /** The last tick it took a turn (stepped or held its tile unpaused), when a contact can happen. */
  private activeTick = Number.NEGATIVE_INFINITY;

  /** A new run or phase: none is up, and the next one may spawn. The caller removes any actor first. */
  clear(): void {
    this.spawned = false;
    this.stillUntilTick = Number.NEGATIVE_INFINITY;
    this.hitTick = Number.NEGATIVE_INFINITY;
    this.activeTick = Number.NEGATIVE_INFINITY;
  }

  /** Spawns it, once per run, the first time the boss's HP is at or below `TORNADO_SPAWN_HP`. */
  spawnIfDue(hp: number, ctx: SpawnContext, seed: number): void {
    if (this.spawned || hp > TORNADO_SPAWN_HP) return;
    this.spawned = true;
    // Spawned during the boss's turn, it still takes a turn this tick: it first moves on the next.
    this.stillUntilTick = ctx.tick;
    ctx.spawnNpc(createTornado(ctx.tick, tornadoSpawnTile(seed)));
  }

  /** Removes it, dropping its pending hit. It does not spawn again this run unless `clear` runs. */
  despawn(ctx: DespawnContext): void {
    this.hitTick = Number.NEGATIVE_INFINITY;
    if (this.spawned && ctx.world.getNpc(TORNADO_ID)) ctx.despawnNpc(TORNADO_ID);
  }

  /**
   * Its step this tick towards the player's tile as the tick begins, before the player moves (Recorded,
   * `LEVIATHAN_TORNADO`: it walks onto the tile the player stood on).
   */
  move(actor: NpcActor, ctx: Pick<EncounterContext, 'tick' | 'playerPos'>): NpcMovementRequest[] {
    if (ctx.tick <= this.stillUntilTick) return [];
    // Out of its pause it shows again, chasing from the tile where it caught the player.
    actor.hidden = false;
    this.activeTick = ctx.tick;
    const next = tornadoStep(actor.position, ctx.playerPos);
    const moved = next[0] !== actor.position[0] || next[1] !== actor.position[1];
    return moved ? [{ npcId: actor.id, path: [next] }] : [];
  }

  /**
   * Contact, once the player has moved this tick: it took its turn and the player ends the tick on its tile. The hit
   * lands next tick and it stands still for `TORNADO_PAUSE_TICKS`. Recorded (R2, `LEVIATHAN_TORNADO`): it came within
   * a tile of a player who kept moving six times without a hit, stepping onto the tile they had just left, and hit
   * only when it stepped onto a player standing still; so a player who keeps moving is never caught.
   */
  checkContact(actor: NpcActor | null | undefined, ctx: Pick<EncounterContext, 'tick' | 'playerPos'>): void {
    if (!actor || this.activeTick !== ctx.tick) return;
    if (actor.position[0] !== ctx.playerPos[0] || actor.position[1] !== ctx.playerPos[1]) return;
    this.hitTick = ctx.tick + 1;
    this.stillUntilTick = ctx.tick + TORNADO_PAUSE_TICKS;
  }

  /**
   * Its contact hit, if it lands on `tick`: typeless, so no prayer blocks it (Policy, open question 12). It vanishes
   * with the hit until its pause ends, its model riding on the player as graphic 2507 (model 35398, its own animation
   * 8100, 210 cycles: the pause). Recorded: 2507 on the player from the hit through the pause's last tick in R2 and R7,
   * and the player saw the tornado gone meanwhile, back where it caught them once it moved on.
   */
  resolveHit(tick: number, actor?: NpcActor | null): EnvironmentalDamage[] {
    if (tick !== this.hitTick) return [];
    if (actor) actor.hidden = true;
    return [{ source: TORNADO_DAMAGE_SOURCE, attackType: 'typeless', baseDamage: [...TORNADO_CONTACT_DAMAGE] }];
  }
}
