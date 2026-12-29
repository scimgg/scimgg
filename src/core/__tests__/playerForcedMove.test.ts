import { describe, expect, it } from 'vitest';
import { LobbyEncounter } from '../../encounters/lobby/LobbyEncounter';
import type { Coordinate } from '../../types/simulation';
import type { NpcActor } from '../actors/NpcActor';
import type { PlayerActor } from '../actors/PlayerActor';
import type { EncounterContext, EncounterEngineRules, EnvironmentalDamage } from '../encounters/types';
import { isCoreEvent } from '../events/types';
import { SimulationEngine } from '../SimulationEngine';

const START: Coordinate = [31, 25];
/** Two tiles south of the NPC: out of an unarmed player's reach. */
const SHOVED: Coordinate = [31, 24];
const NPC_TILE: Coordinate = [31, 26];
/** Diagonal from the start, and west of the NPC: still in an unarmed player's reach. */
const BESIDE: Coordinate = [30, 26];
const FAR: Coordinate = [31, 33];
const LANDING: Coordinate = [35, 25];
const KNOCKBACK_SEQ = 1114;

/**
 * The lobby with no intro, scripted to force-move (and teleport) the player from its NPC band, and to
 * walk them after their own step.
 */
class ShovingEncounter extends LobbyEncounter {
  readonly shoves = new Map<number, Coordinate>();
  readonly teleports = new Map<number, Coordinate>();
  /** Teleports that keep the interaction, made as the tick starts. */
  readonly crossings = new Map<number, Coordinate>();
  readonly walks = new Map<number, Coordinate>();

  constructor(private readonly npcs: NpcActor[] = []) {
    super();
  }

  override getIntroConfig(): null {
    return null;
  }

  override createNpcs(): NpcActor[] {
    return this.npcs;
  }

  getEngineRules(): EncounterEngineRules {
    return {
      onTickStart: (ctx) => {
        const crossing = this.crossings.get(ctx.tick);
        if (crossing) ctx.teleportPlayer(crossing, ctx.player.facing, { keepInteraction: true });
        return null;
      },
    };
  }

  prepareNpcBand(ctx: EncounterContext): void {
    const shove = this.shoves.get(ctx.tick);
    if (shove) ctx.forceMovePlayer(shove, { sequenceId: KNOCKBACK_SEQ });
    const teleport = this.teleports.get(ctx.tick);
    if (teleport) ctx.teleportPlayer(teleport, 1024);
  }

  override processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    const walk = this.walks.get(ctx.tick);
    if (walk) ctx.walkPlayerTo(walk);
    return [];
  }
}

function makeNpc(): NpcActor {
  return {
    id: 'target',
    kind: 'npc',
    role: 'boss',
    alive: true,
    position: NPC_TILE,
    previousPosition: NPC_TILE,
    facing: 0,
    size: 1,
    vitals: { hp: 10_000, maxHp: 10_000 },
    npcTypeId: 1,
    archetypeId: 'test-shove-target',
    history: new Map(),
    combat: {
      attackSpeed: 4,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

function makeEngine(npcs: NpcActor[] = []): { engine: SimulationEngine; encounter: ShovingEncounter } {
  const encounter = new ShovingEncounter(npcs);
  const engine = new SimulationEngine({ encounter, startPos: START });
  engine.setMechanicsConfig({ infiniteHealth: true });
  return { engine, encounter };
}

function player(engine: SimulationEngine): PlayerActor {
  const actor = engine['worldState'].getPlayer();
  if (!actor) throw new TypeError('missing player');
  return actor;
}

/** Advances to `toTick` without clicking anywhere, returning the ticks the player started an attack. */
function attackTicks(engine: SimulationEngine, toTick: number): number[] {
  const ticks: number[] = [];
  while (engine.currentTick < toTick) {
    engine.advanceTick(engine.getState().playerPosition);
    for (const event of engine.getLastTickEvents()) {
      if (isCoreEvent(event, 'attack_started') && event.sourceId === 'player') ticks.push(engine.currentTick);
    }
  }
  return ticks;
}

describe('forced player move', () => {
  it('moves the true tile at once, holds the turn for that tick and keeps the target for the next', () => {
    const { engine, encounter } = makeEngine([makeNpc()]);
    engine.applyAction({ type: 'attackTarget', targetId: 'target' });
    // Unarmed (4 ticks): attacks on 1, then due on 5, the shove tick.
    expect(attackTicks(engine, 4)).toEqual([1]);
    // Still beside the NPC, so only the held turn keeps the attack due now from launching.
    encounter.shoves.set(5, BESIDE);

    engine.advanceTick(engine.getState().playerPosition);
    const events = engine.getLastTickEvents();
    expect(engine.getState().playerPosition).toEqual(BESIDE);
    expect(events.some((event) => isCoreEvent(event, 'attack_started'))).toBe(false);
    expect(events.some((event) => event.type === 'movement')).toBe(false);
    expect(events.filter((event) => isCoreEvent(event, 'player_forced_move'))).toEqual([
      expect.objectContaining({ from: START, to: BESIDE, sequenceId: KNOCKBACK_SEQ, tick: 5 }),
    ]);
    expect(engine.getAttackTarget()).toBe('target');
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
    const state = engine.getState();
    expect(state.playerForcedMove).toEqual({ from: START, to: BESIDE });
    expect(state.playerMovementPath).toEqual([]);
    expect(state.playerIsMoving).toBe(false);

    // No new click: the attack launches on the next tick, then keeps its own beat from there.
    expect(attackTicks(engine, 6)).toEqual([6]);
    expect(engine.getState().playerPosition).toEqual(BESIDE);
    expect(engine.getState().playerForcedMove).toBeUndefined();
    expect(attackTicks(engine, 10)).toEqual([10]);
  });

  it('walks a melee attacker shoved out of reach back in to swing on the next tick', () => {
    const { engine, encounter } = makeEngine([makeNpc()]);
    engine.applyAction({ type: 'attackTarget', targetId: 'target' });
    encounter.shoves.set(5, SHOVED);
    expect(attackTicks(engine, 5)).toEqual([1]);
    expect(engine.getState().playerPosition).toEqual(SHOVED);
    expect(attackTicks(engine, 6)).toEqual([6]);
    expect(engine.getState().playerPosition).toEqual(START);
  });

  it('leaves an attack due on the next tick on schedule', () => {
    const { engine, encounter } = makeEngine([makeNpc()]);
    engine.applyAction({ type: 'attackTarget', targetId: 'target' });
    encounter.shoves.set(4, SHOVED);
    expect(attackTicks(engine, 9)).toEqual([1, 5, 9]);
  });

  it('ends a walk in progress: no step on the shove tick and the walk target is dropped', () => {
    const { engine, encounter } = makeEngine();
    encounter.shoves.set(2, LANDING);
    engine.advanceTick(FAR);
    expect(engine.getState().playerPosition).not.toEqual(START);
    const from = engine.getState().playerPosition;

    engine.advanceTick(FAR);
    expect(engine.getState().playerPosition).toEqual(LANDING);
    expect(engine.getState().playerForcedMove).toEqual({ from, to: LANDING });
    expect(player(engine).movementPath).toEqual([]);
    expect(player(engine).isRunning).toBe(false);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);

    // The next tick acts as usual: a fresh click walks.
    engine.advanceTick(FAR);
    expect(engine.getState().playerPosition).not.toEqual(LANDING);
  });

  it('keeps the facing it had', () => {
    const { engine, encounter } = makeEngine();
    encounter.shoves.set(1, LANDING);
    const facing = player(engine).facing;
    engine.advanceTick(START);
    expect(engine.getState().playerFacingAngle).toBe(facing);
  });

  it('is not glided once a teleport later in the tick snaps the player elsewhere', () => {
    const { engine, encounter } = makeEngine();
    encounter.shoves.set(1, SHOVED);
    encounter.teleports.set(1, LANDING);
    engine.advanceTick(START);
    expect(engine.getState().playerPosition).toEqual(LANDING);
    expect(engine.getState().playerForcedMove).toBeUndefined();
  });
});

describe('teleport that keeps the interaction', () => {
  it('attacks on its own tick from the new tile, and ends the walk', () => {
    const { engine, encounter } = makeEngine([makeNpc()]);
    engine.applyAction({ type: 'attackTarget', targetId: 'target' });
    // Unarmed (4 ticks): attacks on 1, then due on 5, the tick it is moved.
    encounter.crossings.set(5, BESIDE);
    expect(attackTicks(engine, 9)).toEqual([1, 5, 9]);
    expect(engine.getState().playerPosition).toEqual(BESIDE);

    const { engine: walker, encounter: script } = makeEngine();
    script.crossings.set(2, LANDING);
    walker.advanceTick(FAR);
    walker.advanceTick(FAR);
    expect(walker.getState().playerPosition).toEqual(LANDING);
    expect(walker.getState().playerIsMoving).toBe(false);
    expect(walker.didLastTickDiscardWalkTarget()).toBe(true);
    walker.advanceTick(FAR);
    expect(walker.getState().playerPosition).not.toEqual(LANDING);
  });
});

describe('scripted player walk', () => {
  it('is one ordinary walked step over two tiles, leaving no forced move and no queued walk', () => {
    const { engine, encounter } = makeEngine();
    const landing: Coordinate = [START[0], START[1] + 2];
    encounter.walks.set(1, landing);
    engine.advanceTick(START);

    const state = engine.getState();
    expect(state.playerPosition).toEqual(landing);
    expect(state.playerPreviousPosition).toEqual(START);
    expect(state.playerMovementPath).toEqual([landing]);
    expect(state.playerIsMoving).toBe(true);
    expect(state.playerIsRunning).toBe(false);
    expect(state.playerFacingAngle).toBe(1024);
    expect(state.playerForcedMove).toBeUndefined();
    expect(state.playerHistory.get(1)).toEqual(landing);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
    expect(engine.getLastTickEvents().filter((event) => event.type === 'movement')).toEqual([
      expect.objectContaining({ actorId: 'player', from: START, to: landing, tick: 1 }),
    ]);

    // Its collision flag moved with it, and the tile walked over was never entered.
    const { occupancy } = engine['worldState'];
    expect([0, 1, 2].map((dy) => occupancy.isBlocked(START[0], START[1] + dy))).toEqual([false, false, true]);

    engine.advanceTick(landing);
    expect(engine.getState().playerMovementPath).toEqual([]);
    expect(engine.getState().playerPreviousPosition).toEqual(landing);
    engine.advanceTick(FAR);
    expect(engine.getState().playerPosition).not.toEqual(landing);
  });
});
