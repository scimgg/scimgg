import { afterEach, describe, expect, it } from 'vitest';
import { canInitiateAttackOnNpc, type NpcActor } from '../../../core/actors/NpcActor';
import {
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  isWalkableTile,
  setArenaConfig,
} from '../../../core/constants';
import { type EncounterModifierTier, filterModifierSelection } from '../../../core/encounters/encounterFactory';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { COLOSSEUM_SPOTANIMS, SOL_ACTOR_ID } from '../../../npcs/colosseum/constants';
import { isInsideArena } from '../../../npcs/colosseum/solAttacks';
import { WARBAND_SLOT_OFFSETS, warbanderDefinition } from '../../../npcs/colosseum/warband';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { COLOSSEUM_MOLTEN_POOL_SOURCE, type ColosseumMoltenPools } from '../../colosseum/modifiers/moltenPools';
import { SOLARFLARE_DAMAGE_SOURCE, solarflareDefinition } from '../../colosseum/modifiers/solarflare';
import {
  VOLATILITY_DAMAGE_SOURCE,
  VOLATILITY_GIB_LIFETIME_TICKS,
  volatilityExplosionTiles,
} from '../../colosseum/modifiers/volatility';
import {
  confirmAndStart,
  kill as killInWave,
  startRun,
  unrelatedPick,
  waveFighters,
} from '../../colosseum/waves/__tests__/waveRunHarness';
import { VOLATILITY_GIB_ACTOR_PREFIX, volatilityGibDefinition } from '../../colosseum/waves/gibs';
import { WARBAND_REMOVAL_DELAY_TICKS } from '../../colosseum/waves/species';
import {
  SOL_ARENA,
  SOL_BEES_SPAWN_TICK,
  SOL_PLAYER_START,
  SOL_QUARTET_SPAWN_TICK,
  SOL_QUARTET_SPAWN_TILES,
  SOL_VOLATILITY_DELAY_TICKS,
} from '../constants';
import { SOL_HEREDIT_MODIFIERS } from '../modifiers';
import { SolHereditEncounter } from '../SolHereditEncounter';
import { WARBAND_SPAWN_TICKS } from './fixtures/warbandSpawnCapture';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
afterEach(() => setArenaConfig(arena, unbounded));

function setup(seed = 7, quartet = true) {
  const encounter = new SolHereditEncounter(seed, quartet ? { quartet: 1 } : {});
  const engine = new SimulationEngine({ encounter, combatRandom: () => 0.5 });
  engine.setMechanicsConfig({
    infiniteHealth: true,
    solHereditAttacks: false,
    solHereditBeams: false,
    solHereditSand: false,
  });
  const world = engine['worldState'];
  const warbanders = () => world.getNpcs().filter(warbanderDefinition.isActor);
  const advance = () => engine.advanceTick(world.getPlayer()!.position);
  const advanceTo = (tick: number) => {
    while (engine.getState().currentTick < tick) advance();
  };
  return { engine, world, warbanders, advance, advanceTo };
}

/** A lethal player hit: at once (`impactDelayTicks` 0) or landing that many ticks later. */
function kill(engine: SimulationEngine, world: WorldState, target: NpcActor, impactDelayTicks: number): void {
  engine['combatSystem'].processAttackRequest(
    world,
    {
      attacker: world.getPlayer()!,
      target,
      attack: {
        style: 'melee',
        attackKind: 'melee_slash',
        rolledDamage: target.vitals.hp,
        accuracySucceeded: true,
        impactDelayTicks,
      },
    },
    engine['buildCombatBridge'](impactDelayTicks > 0 ? { enablePendingHits: true } : undefined),
  );
}

describe('Sol Quartet', () => {
  it('is offered as a one-tier modifier and off by default', () => {
    const quartet = SOL_HEREDIT_MODIFIERS.find(({ id }) => id === 'quartet');
    expect(quartet?.tiers).toHaveLength(1);
    expect(filterModifierSelection(SOL_HEREDIT_MODIFIERS, { quartet: 1 })).toEqual({ quartet: 1 });
    expect(filterModifierSelection(SOL_HEREDIT_MODIFIERS, { quartet: 2 })).toEqual({});
    const { warbanders, advanceTo } = setup(7, false);
    advanceTo(40);
    expect(warbanders()).toEqual([]);
  });

  it('derives control+3 from the wave anchor and draws from the captured extra-member tiles', () => {
    const extras: number[][] = [];
    for (const { waveMessage, adds } of WARBAND_SPAWN_TICKS) {
      // Every warband enters on its "Wave: N" tick; Bees follow five ticks later (B:2361 -> 2366).
      expect(waveMessage).toBe(true);
      const berserker = adds.find(([npcId]) => npcId === 12816)!;
      const centre = [berserker[1], berserker[2] - 1];
      for (const [, x, y] of adds) {
        if (x === centre[0] && y === centre[1]! - 1) extras.push([x, y]);
      }
    }
    expect(extras).toEqual(SOL_QUARTET_SPAWN_TILES);
    expect(SOL_QUARTET_SPAWN_TICK).toBe(SOL_BEES_SPAWN_TICK - 5);
    for (const tile of SOL_QUARTET_SPAWN_TILES) expect(isInsideArena(tile, SOL_ARENA)).toBe(true);
  });

  it('spawns one warbander at control+3 that keeps the south slot and never moves on its spawn tick', () => {
    const { engine, warbanders, advance, advanceTo } = setup();
    advanceTo(SOL_QUARTET_SPAWN_TICK - 1);
    expect(warbanders()).toEqual([]);
    advance();
    const [warbander] = warbanders();
    expect(warbanders()).toHaveLength(1);
    expect(warbander).toMatchObject({ id: 'sol_quartet_warbander', spawnTick: SOL_QUARTET_SPAWN_TICK });
    expect(SOL_QUARTET_SPAWN_TILES).toContainEqual(warbander!.position);
    expect(warbander!.state.slotOffset).toEqual(WARBAND_SLOT_OFFSETS.quartet);
    expect(warbander!.state.fallbackOffsets).toEqual([]);
    const spawnTile = [...warbander!.position];
    advance();
    expect(warbander!.position).toEqual(spawnTile);
    advanceTo(30);
    // The player has not moved, so it now stands on the player's south tile.
    expect(warbander!.position).toEqual([SOL_PLAYER_START[0], SOL_PLAYER_START[1] - 1]);
    expect(engine.getState().npcs.filter((npc) => npc.id === 'sol_quartet_warbander')).toHaveLength(1);
  });

  it('picks berserker, archer or seer from the seeded stream', () => {
    const roles = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const { warbanders, advanceTo } = setup(seed);
      advanceTo(SOL_QUARTET_SPAWN_TICK);
      expect(warbanders()).toHaveLength(1);
      roles.add(warbanders()[0]!.state.role);
    }
    expect([...roles].sort()).toEqual(['archer', 'berserker', 'seer']);
  });

  it('hits on its phase from the south slot, and a matching protection prayer blocks it', () => {
    const { engine, world, warbanders, advanceTo } = setup(0);
    advanceTo(SOL_QUARTET_SPAWN_TICK);
    const warbander = warbanders()[0]!;
    const prayer = {
      berserker: PrayerType.ProtectMelee,
      archer: PrayerType.ProtectRange,
      seer: PrayerType.ProtectMagic,
    }[warbander.state.role];
    engine.queueProtectionPrayer(prayer);
    advanceTo(40);
    const hits = engine.getDamageHistory().filter((hit) => hit.targetId === 'player');
    const phase = { berserker: 3, seer: 4, archer: 5 }[warbander.state.role];
    // Every member's hit lands the tick after its attack (berserker C:1801 -> 1802).
    const delay = 1;
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(hit).toMatchObject({
        source: 'FremennikWarbandAttack',
        sourceNpcTypeId: warbander.npcTypeId,
        prayedCorrectly: true,
        effectiveDamage: 0,
      });
      expect((hit.tick - delay - SOL_QUARTET_SPAWN_TICK - phase) % 6).toBe(0);
    }
    expect(world.getPlayer()!.vitals.hp).toBe(world.getPlayer()!.vitals.maxHp);
  });

  it('is not replaced after it dies', () => {
    const { engine, world, warbanders, advance, advanceTo } = setup();
    advanceTo(SOL_QUARTET_SPAWN_TICK);
    const warbander = warbanders()[0]!;
    engine['combatSystem'].processAttackRequest(
      world,
      {
        attacker: world.getPlayer()!,
        target: warbander,
        attack: {
          style: 'melee',
          attackKind: 'melee_slash',
          rolledDamage: 99,
          accuracySucceeded: true,
          impactDelayTicks: 0,
        },
      },
      engine['buildCombatBridge'](),
    );
    expect(warbander.alive).toBe(false);
    for (let tick = SOL_QUARTET_SPAWN_TICK; tick < 60; tick++) {
      advance();
      expect(warbanders().every((npc) => npc === warbander && !npc.alive)).toBe(true);
    }
  });

  it('leaves with the crystals at Sol death+1', () => {
    const { engine, world, warbanders, advance, advanceTo } = setup();
    advanceTo(SOL_QUARTET_SPAWN_TICK);
    engine['combatSystem'].processAttackRequest(
      world,
      {
        attacker: world.getPlayer()!,
        target: world.getNpc(SOL_ACTOR_ID)!,
        attack: {
          style: 'melee',
          attackKind: 'melee_slash',
          rolledDamage: 1500,
          accuracySucceeded: true,
          impactDelayTicks: 1,
        },
      },
      engine['buildCombatBridge']({ enablePendingHits: true }),
    );
    advance(); // Sol dies this tick.
    expect(warbanders()).toHaveLength(1);
    advance();
    expect(warbanders()).toEqual([]);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'actor_despawned', actorId: 'sol_quartet_warbander' }),
    );
  });

  it('replays the same draws and route after a reset', () => {
    const { engine, warbanders, advance } = setup(11);
    const config = engine.getRunConfig();
    const trail: string[] = [];
    for (let tick = 1; tick <= 30; tick++) {
      advance();
      trail.push(JSON.stringify(warbanders().map((npc) => [npc.state.role, npc.position])));
    }
    engine.reset(undefined, config);
    for (let tick = 1; tick <= 30; tick++) {
      advance();
      expect(JSON.stringify(warbanders().map((npc) => [npc.state.role, npc.position]))).toBe(trail[tick - 1]);
    }
  });
});

describe('Sol Quartet with Volatility', () => {
  function setupVolatility(volatility: 0 | EncounterModifierTier) {
    const encounter = new SolHereditEncounter(7, { quartet: 1, ...(volatility ? { volatility } : {}) });
    const engine = new SimulationEngine({ encounter, combatRandom: () => 0.5 });
    engine.setMechanicsConfig({
      infiniteHealth: true,
      solHereditAttacks: false,
      solHereditBeams: false,
      solHereditSand: false,
    });
    const world = engine['worldState'];
    const advance = () => engine.advanceTick(world.getPlayer()!.position);
    const advanceTo = (tick: number) => {
      const events = new Map<number, readonly GameEvent[]>();
      while (engine.getState().currentTick < tick) {
        advance();
        events.set(engine.getState().currentTick, engine.getLastTickEvents());
      }
      return events;
    };
    const warbander = () => world.getNpcs().find(warbanderDefinition.isActor);
    const gibs = () => world.getNpcs().filter(volatilityGibDefinition.isActor);
    const blasts = () =>
      engine.getDamageHistory().filter((hit) => hit.targetId === 'player' && hit.source === VOLATILITY_DAMAGE_SOURCE);
    return { engine, world, advance, advanceTo, warbander, gibs, blasts };
  }
  const graphics = (events: readonly GameEvent[] | undefined) =>
    (events ?? []).filter(isEncounterVisualEvent).flatMap((event) => event.graphics);

  it.each([1, 2] as const)('tier %i: explodes on its removal tick, by the waves rule, and leaves a gib', (tier) => {
    const { engine, world, advance, advanceTo, warbander, gibs, blasts } = setupVolatility(tier);
    advanceTo(30);
    const actor = warbander()!;
    // On the player's south tile, so both tiers' footprints cover the player's tile.
    expect(actor.position).toEqual([SOL_PLAYER_START[0], SOL_PLAYER_START[1] - 1]);
    kill(engine, world, actor, 0);
    advance();
    const removal = (actor.deathAnimationTick ?? 0) + WARBAND_REMOVAL_DELAY_TICKS;
    const lastTile = [...actor.position] as Coordinate;
    const events = advanceTo(removal - 1);
    expect(world.getNpc(actor.id)).toBe(actor);
    expect(gibs()).toEqual([]);
    expect(blasts()).toEqual([]);
    expect([...events.values()].flatMap(graphics)).toEqual([]);
    advance();
    const removalEvents = engine.getLastTickEvents();
    expect(world.getNpc(actor.id)).toBeFalsy();
    expect(blasts()).toEqual([expect.objectContaining({ tick: removal, baseDamage: 20, attackType: 'typeless' })]);
    const cues = graphics(removalEvents);
    expect(cues[0]).toMatchObject({
      spotAnimId: COLOSSEUM_SPOTANIMS.volatilityHumanExplosion,
      target: { kind: 'tile', position: lastTile },
    });
    const expectedTiles = volatilityExplosionTiles(lastTile, 1, tier).filter(([x, y]) => isWalkableTile(x, y));
    expect(cues.slice(1).map((cue) => cue.target.kind === 'tile' && cue.target.position)).toEqual(expectedTiles);
    expect(cues.slice(1).every((cue) => cue.spotAnimId === COLOSSEUM_SPOTANIMS.fireblastImpact)).toBe(true);
    const [gib] = gibs();
    expect(gibs()).toHaveLength(1);
    expect(gib).toMatchObject({ npcTypeId: 12828, position: lastTile, spawnTick: removal });
    // Never targetable (no attack, area secondary or hop picks it), under the prefix the player's
    // attacks refuse, and gone three ticks later.
    expect(canInitiateAttackOnNpc(gib!, removal)).toBe(false);
    expect(gib!.id.startsWith(VOLATILITY_GIB_ACTOR_PREFIX)).toBe(true);
    advanceTo(removal + VOLATILITY_GIB_LIFETIME_TICKS - 1);
    expect(world.getNpc(gib!.id)).toBe(gib);
    advance();
    expect(world.getNpc(gib!.id)).toBeFalsy();
  });

  it('without Volatility, leaves at the same removal tick with no explosion or gib', () => {
    const { engine, world, advance, advanceTo, warbander, gibs, blasts } = setupVolatility(0);
    advanceTo(30);
    const actor = warbander()!;
    kill(engine, world, actor, 0);
    advance();
    const removal = (actor.deathAnimationTick ?? 0) + WARBAND_REMOVAL_DELAY_TICKS;
    advanceTo(removal - 1);
    expect(world.getNpc(actor.id)).toBe(actor);
    advance();
    expect(world.getNpc(actor.id)).toBeFalsy();
    expect(graphics(engine.getLastTickEvents())).toEqual([]);
    expect(gibs()).toEqual([]);
    expect(blasts()).toEqual([]);
  });

  it("does not explode a living warbander that leaves with Sol's cleanup", () => {
    const { engine, world, advance, advanceTo, warbander, gibs, blasts } = setupVolatility(1);
    advanceTo(30);
    expect(warbander()?.alive).toBe(true);
    kill(engine, world, world.getNpc(SOL_ACTOR_ID)!, 1);
    advance(); // Sol dies: D.
    const death = engine.getState().currentTick;
    advance(); // D+1: the warbander leaves with the crystals.
    expect(warbander()).toBeUndefined();
    expect(gibs()).toEqual([]);
    expect(graphics(engine.getLastTickEvents())).toEqual([]);
    const events = advanceTo(death + SOL_VOLATILITY_DELAY_TICKS);
    // Only Sol's own blast follows, at D+9.
    const cues = [...events.values()].flatMap(graphics);
    expect(cues.some((cue) => cue.spotAnimId === COLOSSEUM_SPOTANIMS.volatilityHumanExplosion)).toBe(false);
    expect(cues.filter((cue) => cue.spotAnimId === COLOSSEUM_SPOTANIMS.finalBossExplosion)).toHaveLength(1);
    expect(gibs()).toEqual([]);
    expect(blasts().every((hit) => hit.tick === death + SOL_VOLATILITY_DELAY_TICKS)).toBe(true);
  });

  it('a warbander dying as Sol dies still explodes on its own removal', () => {
    const { engine, world, advance, advanceTo, warbander, gibs, blasts } = setupVolatility(1);
    advanceTo(30);
    const actor = warbander()!;
    kill(engine, world, actor, 0);
    kill(engine, world, world.getNpc(SOL_ACTOR_ID)!, 1);
    advance(); // Sol dies: D.
    const removal = (actor.deathAnimationTick ?? 0) + WARBAND_REMOVAL_DELAY_TICKS;
    expect(removal).toBeLessThan(engine.getState().currentTick + SOL_VOLATILITY_DELAY_TICKS);
    advanceTo(removal);
    expect(world.getNpc(actor.id)).toBeFalsy();
    expect(blasts()).toEqual([expect.objectContaining({ tick: removal, source: VOLATILITY_DAMAGE_SOURCE })]);
    expect(gibs()).toHaveLength(1);
  });

  it('tier 3: leaves a molten pool on its tile on the removal tick, which burns while Sol lives', () => {
    const { engine, world, advance, advanceTo, warbander } = setupVolatility(3);
    advanceTo(30);
    const actor = warbander()!;
    const tile = [...actor.position] as Coordinate;
    kill(engine, world, actor, 0);
    advance();
    const removal = (actor.deathAnimationTick ?? 0) + WARBAND_REMOVAL_DELAY_TICKS;
    advanceTo(removal - 1);
    expect(poolTiles(engine)).toEqual([]);
    advance();
    expect(poolTiles(engine)).toEqual([tile]);
    const from = engine.getState().currentTick;
    for (let tick = 0; tick < 4; tick++) engine.advanceTick(tile);
    expect(poolHits(engine)).toEqual([from + 2, from + 4]);
  });
});

describe("the modifiers' pools in Sol's fight", () => {
  it("Sol's sand skips a tile under one, and the two never both burn it", () => {
    const encounter = new SolHereditEncounter(7, {});
    const engine = new SimulationEngine({ encounter, combatRandom: () => 0.5 });
    engine.setMechanicsConfig({ infiniteHealth: true, solHereditAttacks: false, solHereditBeams: false });
    const tile = [...engine.getState().playerPosition] as Coordinate;
    (Reflect.get(encounter, 'pools') as ColosseumMoltenPools).add(tile);
    engine.queueEncounterCommand({ encounter: 'sol_heredit', type: 'strike-sand' });
    for (let tick = 0; tick < 10; tick++) engine.advanceTick(tile);
    const state = engine.getEncounterSnapshot();
    if (state.kind !== 'sol_heredit') throw new Error('Expected Sol snapshot');
    expect(state.state.sandTiles.length).toBeGreaterThan(0);
    expect(state.state.sandTiles).not.toContainEqual(tile);
    expect(state.state.moltenPoolTiles).toEqual([tile]);
    const hits = engine.getDamageHistory().filter((hit) => hit.targetId === 'player');
    expect(hits.every((hit) => hit.source === COLOSSEUM_MOLTEN_POOL_SOURCE)).toBe(true);
    expect(hits.map((hit) => hit.tick)).toEqual([1, 3, 5, 7, 9]);
  });
});

describe('a Volatility blast and a Solarflare hit on one tick', () => {
  /**
   * Kills `npc`, then puts it (dead) and the player on an orb's tile two ticks before its removal, so the
   * orb leaves that tile at R-1 (its hit lands at R) and the blast at R covers the player's start tile.
   * Returns the sources of the player's modifier hits on R, in the order they resolved.
   */
  function sameTickSources(input: {
    readonly engine: SimulationEngine;
    readonly world: WorldState;
    readonly npc: NpcActor;
    readonly removalDelay: number;
    readonly kill: () => void;
  }): string[] {
    const { engine, world, npc } = input;
    const player = world.getPlayer()!;
    const stand = () => engine.advanceTick(player.position);
    input.kill();
    stand();
    expect(npc.death).toBeDefined();
    const removal = (npc.deathAnimationTick ?? 0) + input.removalDelay;
    while (engine.getState().currentTick < removal - 2) stand();
    const orb = world.getNpcs().find(solarflareDefinition.isActor)!;
    const tile = [...orb.position] as Coordinate;
    player.position = [...tile];
    npc.position = [...tile];
    npc.previousPosition = [...tile];
    world.occupancy.reconcile(world.actors.values());
    stand();
    // The orb left the player's start tile on R-1, so its hit is due on R.
    expect(orb.position).not.toEqual(tile);
    expect(player.position).toEqual(tile);
    stand();
    expect(engine.getState().currentTick).toBe(removal);
    expect(world.getNpc(npc.id)).toBeFalsy();
    return engine
      .getDamageHistory()
      .filter(
        (hit) =>
          hit.tick === removal &&
          hit.targetId === 'player' &&
          (hit.source === VOLATILITY_DAMAGE_SOURCE || hit.source === SOLARFLARE_DAMAGE_SOURCE),
      )
      .map((hit) => hit.source);
  }

  it("resolves Sol's Quartet blast before the Solarflare hit, as the waves do", () => {
    const encounter = new SolHereditEncounter(7, { quartet: 1, volatility: 1, solarflare: 3 });
    const engine = new SimulationEngine({ encounter, combatRandom: () => 0.5 });
    engine.setMechanicsConfig({
      infiniteHealth: true,
      solHereditAttacks: false,
      solHereditBeams: false,
      solHereditSand: false,
    });
    const world = engine['worldState'] as WorldState;
    // Killed on 31, it is removed on a tick the orbs reach by a step (they hold a tick at each corner).
    while (engine.getState().currentTick < 31) engine.advanceTick(world.getPlayer()!.position);
    const warbander = world.getNpcs().find(warbanderDefinition.isActor)!;
    const sol = sameTickSources({
      engine,
      world,
      npc: warbander,
      removalDelay: WARBAND_REMOVAL_DELAY_TICKS,
      kill: () => kill(engine, world, warbander, 0),
    });
    expect(sol).toEqual([VOLATILITY_DAMAGE_SOURCE, SOLARFLARE_DAMAGE_SOURCE]);

    const run = startRun(2, 21, {}, { volatility: 1, solarflare: 3 });
    confirmAndStart(run, unrelatedPick(run, ['volatility', 'solarflare']));
    for (const npc of waveFighters(run)) npc.debuffs = { ...npc.debuffs, boundFromTick: 0, boundUntilTick: 100_000 };
    const shaman = waveFighters(run).find((npc) => npc.id.includes('serpentShaman'))!;
    const waves = sameTickSources({
      engine: run.engine,
      world: run.world,
      npc: shaman,
      removalDelay: 3,
      kill: () => killInWave(run, shaman),
    });
    expect(waves).toEqual(sol);
  });
});

function poolTiles(engine: SimulationEngine): Coordinate[] {
  const state = engine.getEncounterSnapshot();
  if (state.kind !== 'sol_heredit') throw new Error('Expected Sol snapshot');
  return [...(state.state.moltenPoolTiles ?? [])];
}

function poolHits(engine: SimulationEngine): number[] {
  return engine
    .getDamageHistory()
    .filter((hit) => hit.targetId === 'player' && hit.source === COLOSSEUM_MOLTEN_POOL_SOURCE)
    .map((hit) => hit.tick);
}
