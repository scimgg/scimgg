import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ENCOUNTER_CATALOG } from '../../../encounters/catalog';
import { DukeEncounter } from '../../../encounters/duke/DukeEncounter';
import { encounterControlsForKind } from '../../../encounters/modules';
import { encounterRegistry } from '../../../encounters/registry';
import { YamaEncounter } from '../../../encounters/yamaP3/YamaEncounter';
import { ZulrahEncounter } from '../../../encounters/zulrah/ZulrahEncounter';
import { DUKE_START_PHASE_KEY } from '../../../types/duke';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import type { NpcActor } from '../../actors/NpcActor';
import { layBurnStack } from '../../combat/burnStacks';
import type { CombatSystem } from '../../combat/CombatSystem';
import { isHealthHeld } from '../../combat/npcHealthHold';
import { applyNpcPoison } from '../../combat/npcPoison';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../constants';
import { PLAYER_ACTOR_ID } from '../../players/playerIds';
import { SimulationEngine } from '../../SimulationEngine';
import { WorldState } from '../../WorldState';

/**
 * The practice "set boss HP" tool must work for EVERY encounter out of the box
 * via the generic engine path (`setBossHp` → clamp → set vitals). Encounters
 * only opt into extra behavior (`syncBossHp`, manifest `bossHpPresets`) when they own
 * HP-driven state such as phases. Yama has no phases, so it exercises the pure
 * generic path: direct HP set, no presets, no phase machinery.
 */
const PLAYER_START: Coordinate = [31, 37];
const YAMA_ACTOR_ID = 'yama';

function requireWorld(engine: SimulationEngine): WorldState {
  const candidate: unknown = Reflect.get(engine, 'worldState');
  if (!(candidate instanceof WorldState)) {
    throw new Error('Expected SimulationEngine world state');
  }
  return candidate;
}

function makeYamaEngine(): SimulationEngine {
  return new SimulationEngine({ encounter: new YamaEncounter(undefined, 0), startPos: [...PLAYER_START] });
}

function requireYama(engine: SimulationEngine) {
  const yama = requireWorld(engine).getNpc(YAMA_ACTOR_ID);
  if (!yama) throw new Error('Expected Yama NPC in world');
  return yama;
}

describe('SimulationEngine.setBossHp — generic (no-phase) encounters', () => {
  it('exposes no HP presets for an encounter without phases (Yama)', () => {
    expect(encounterControlsForKind('yama_p3')?.bossHpPresets ?? []).toEqual([]);
  });

  it('sets and clamps the boss HP with no encounter-specific hook', () => {
    const engine = makeYamaEngine();
    const yama = requireYama(engine);
    const maxHp = yama.vitals.maxHp;
    expect(maxHp).toBeGreaterThan(0);

    engine.setBossHp(Math.floor(maxHp / 2));
    expect(yama.vitals.hp).toBe(Math.floor(maxHp / 2));
    expect(yama.alive).toBe(true);

    engine.setBossHp(maxHp + 9999);
    expect(yama.vitals.hp).toBe(maxHp);

    engine.setBossHp(-50);
    expect(yama.vitals.hp).toBe(0);
    expect(yama.alive).toBe(false);

    engine.setBossHp(100);
    expect(yama.vitals.hp).toBe(100);
    expect(yama.alive).toBe(true);
  });

  it('is reproducible through applyAction (the replay take-over path)', () => {
    const engine = makeYamaEngine();
    const yama = requireYama(engine);
    engine.applyAction({ type: 'setBossHp', hp: 123 });
    expect(yama.vitals.hp).toBe(123);
  });

  it("hands a preset's phase to enterBossHpPhase through applyAction, and none without one", () => {
    const encounter = new YamaEncounter(undefined, 0);
    const enterBossHpPhase = vi.fn();
    Object.assign(encounter, { enterBossHpPhase });
    const engine = new SimulationEngine({ encounter, startPos: [...PLAYER_START] });

    engine.applyAction({ type: 'applyBossHpPreset', hp: 120 });
    engine.applyAction({ type: 'applyBossHpPreset', hp: 150, phase: 'second' });

    expect(enterBossHpPhase.mock.calls.map(([hp, , phase]) => [hp, phase])).toEqual([
      [120, undefined],
      [150, 'second'],
    ]);
    expect(requireYama(engine).vitals.hp).toBe(150);
  });

  it('keeps a revived boss alive and the encounter active after the next tick', () => {
    // Given: setting Yama to zero HP queues defeat adjudication.
    const engine = makeYamaEngine();
    const yama = requireYama(engine);
    engine.setBossHp(0);

    // When: Yama is revived before that defeat is adjudicated.
    engine.setBossHp(100);
    engine.advanceTick(PLAYER_START);

    // Then: the stale defeat does not resolve the revived encounter.
    expect(yama.vitals.hp).toBe(100);
    expect(yama.alive).toBe(true);
    expect(engine.getEncounterOutcome()).toEqual({ phase: 'active' });
  });

  it('forgets who last damaged the boss on a revival, not on an HP change in the same life', () => {
    // Backstab reads `lastDamagedBy` (/w/Bone_dagger), so a revived boss must not inherit it.
    const engine = makeYamaEngine();
    const yama = requireYama(engine);
    yama.lastDamagedBy = 'player';

    engine.setBossHp(500);
    expect(yama.lastDamagedBy).toBe('player');

    engine.setBossHp(0);
    engine.setBossHp(100);
    expect(yama.lastDamagedBy).toBeUndefined();
  });

  it('does not resume a burn the boss died with', () => {
    const engine = makeYamaEngine();
    const yama = requireYama(engine);
    layBurnStack({
      target: yama,
      sourceId: 'player',
      origin: 'special-attack',
      severity: 'normal',
      pulses: 10,
      tick: 0,
    });
    engine.setBossHp(0);

    // Revival can precede the burn driver's next chance to observe the death.
    engine.setBossHp(100);
    const hpOnRevival = yama.vitals.hp;
    engine.advanceTick(PLAYER_START);

    expect(yama.burnStacks).toEqual([]);
    expect(yama.burnNextPulseTick).toBeUndefined();
    expect(yama.vitals.hp).toBe(hpOnRevival);
  });
});

describe('SimulationEngine.setBossHp defeat lifecycle', () => {
  it.each(['setBossHp', 'applyBossHpPreset'] as const)('%s cannot revive an adjudicated defeat', (method) => {
    const engine = makeYamaEngine();
    engine.setBossHp(0);
    engine.advanceTick(PLAYER_START);
    const outcome = engine.getEncounterOutcome();

    engine[method](239);

    expect(requireYama(engine)).toMatchObject({ alive: false, vitals: { hp: 0 } });
    expect(engine.getEncounterOutcome()).toEqual(outcome);
  });
});

describe('restarting after a phase preset', () => {
  it('drops the abandoned run’s unpublished events, and keeps the new run’s own', () => {
    const encounter = new YamaEncounter(undefined, 0);
    Object.assign(encounter, {
      enterBossHpPhase: (_hp: number, ctx: { despawnNpc: (id: string) => void }) => ctx.despawnNpc(YAMA_ACTOR_ID),
    });
    const engine = new SimulationEngine({ encounter, startPos: [...PLAYER_START], enableIntro: true });
    const opening = engine.getLastTickEvents();
    expect(opening.map(({ type }) => type)).toEqual(['intro_started']);
    engine.completeIntro();
    engine.advanceTick(PLAYER_START);
    // Between ticks, so its despawn waits for a tick the run never gets.
    engine.applyBossHpPreset(100);

    engine.reset([...PLAYER_START]);

    expect(engine.getLastTickEvents()).toEqual([{ ...opening[0], eventId: expect.any(Number) }]);
    // Ids still go on from the abandoned run's: the renderer plays only what is newer than it has shown.
    expect(engine.getLastTickEvents()[0]?.eventId).toBeGreaterThan(opening[0]?.eventId ?? Number.NaN);
  });
});

describe('SimulationEngine.setMechanicsConfig on an unstarted run', () => {
  it('tells whether the edit replaced the opening boss', () => {
    const duke = new SimulationEngine({ encounter: new DukeEncounter() });
    expect(duke.setMechanicsConfig({ infiniteHealth: true })).toBe(false);
    expect(duke.setMechanicsConfig({ [DUKE_START_PHASE_KEY]: 'enrage' })).toBe(true);
    expect(duke.setMechanicsConfig({ [DUKE_START_PHASE_KEY]: 'enrage' })).toBe(false);
    duke.advanceTick(duke.playerPosition);
    expect(duke.setMechanicsConfig({ [DUKE_START_PHASE_KEY]: 'opening' })).toBe(false);
    // Zulrah reads its setup as it rises, so an edit leaves the same one waiting.
    const zulrah = new SimulationEngine({ encounter: new ZulrahEncounter() });
    expect(zulrah.setMechanicsConfig({ zulrahRotation: '3', zulrahStartPhase: 'melee' })).toBe(false);
  });
});

describe('Infinite Boss Health', () => {
  const HELD = { infiniteHealth: true, infiniteBossHealth: true } as const;
  const arena = getArenaConfig();
  const unbounded = getArenaAllowUnboundedFallback();
  beforeAll(() => setArenaConfig({ bounds: null, collisionMap: null, walkableTiles: null }, true));
  afterAll(() => setArenaConfig(arena, unbounded));

  function fight(kind: string, mechanics: Partial<MechanicsConfig> = HELD): SimulationEngine {
    return new SimulationEngine({ encounter: encounterRegistry.create(kind), mechanics: { ...mechanics } });
  }

  function setHeld(engine: SimulationEngine, infiniteBossHealth: boolean): void {
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), infiniteBossHealth });
  }

  function advance(engine: SimulationEngine, ticks = 1): void {
    for (let tick = 0; tick < ticks; tick++) engine.advanceTick(engine.playerPosition);
  }

  /** A hit of the user's, through the target's own hit queue and the encounter's hit rules. */
  function strike(engine: SimulationEngine, target: NpcActor, damage: number): void {
    const world = requireWorld(engine);
    const attacker = world.getPlayer();
    if (!attacker) throw new Error('Expected a player');
    const combat: CombatSystem = Reflect.get(engine, 'combatSystem');
    combat.queueHitRequest(
      world,
      {
        attacker,
        target,
        attack: {
          style: 'melee',
          attackKind: 'melee_crush',
          rolledDamage: damage,
          accuracySucceeded: true,
          impactDelayTicks: 1,
        },
      },
      { events: Reflect.get(engine, 'tickEvents') },
    );
  }

  const splatsOn = (engine: SimulationEngine, targetId: string) =>
    engine
      .getLastTickEvents()
      .flatMap((event) =>
        event.type === 'hitsplat_spawned' && event.targetId === targetId ? [[event.hitsplatType, event.amount]] : [],
      );

  it('shows and records the whole hit over a health that does not move, at 1 hitpoint too', () => {
    const engine = fight('yama_p3');
    const yama = requireYama(engine);
    engine.setBossHp(1);
    strike(engine, yama, 40);
    advance(engine);

    expect(yama).toMatchObject({ alive: true, vitals: { hp: 1 }, lastDamagedBy: PLAYER_ACTOR_ID });
    expect(splatsOn(engine, YAMA_ACTOR_ID)).toEqual([['damage', 40]]);
    expect(engine.getDamageHistory().filter(({ targetId }) => targetId === YAMA_ACTOR_ID)).toMatchObject([
      { effectiveDamage: 40, hpBefore: 1, hpAfter: 1 },
    ]);
    expect(engine.getEncounterOutcome()).toEqual({ phase: 'active' });
  });

  it('holds against burn, poison and regeneration', () => {
    const engine = fight('yama_p3');
    const yama = requireYama(engine);
    engine.setBossHp(500);
    layBurnStack({
      target: yama,
      sourceId: PLAYER_ACTOR_ID,
      origin: 'special-attack',
      severity: 'normal',
      pulses: 10,
      tick: 0,
    });
    if (!yama.formulaStats) throw new Error('Expected formula stats');
    yama.formulaStats = { ...yama.formulaStats, poisonResistance: 0 };
    expect(applyNpcPoison({ target: yama, sourceId: PLAYER_ACTOR_ID, severity: 30, tick: 0 })).toBe(true);
    const seen = new Set<string>();
    for (let tick = 0; tick < 220; tick++) {
      advance(engine);
      for (const [type] of splatsOn(engine, YAMA_ACTOR_ID)) seen.add(String(type));
      expect(yama.vitals.hp).toBe(500);
    }
    expect([...seen].sort()).toEqual(['burn', 'poison']);
  });

  it('is off by default, and turns on and off in the middle of a fight', () => {
    const engine = fight('yama_p3', { infiniteHealth: true });
    const yama = requireYama(engine);
    const { hp } = yama.vitals;
    const hit = () => {
      strike(engine, yama, 40);
      advance(engine);
      return yama.vitals.hp;
    };
    expect(hit()).toBe(hp - 40);
    setHeld(engine, true);
    expect(hit()).toBe(hp - 40);
    setHeld(engine, false);
    expect(hit()).toBe(hp - 80);
  });

  it('leaves the slider in charge, 0 included', () => {
    const engine = fight('yama_p3');
    const yama = requireYama(engine);
    expect(engine.setBossHp(300)).toBe(300);
    advance(engine);
    expect(yama.vitals.hp).toBe(300);

    engine.setBossHp(0);
    advance(engine);
    expect(yama.alive).toBe(false);
    expect(engine.getEncounterOutcome().phase).not.toBe('active');
  });

  it('holds a boss who comes up later, and lets the others die', () => {
    const engine = fight('bandos');
    const world = requireWorld(engine);
    for (let tick = 0; tick < 60 && world.getNpcs().length < 4; tick++) advance(engine);
    const npcs = world.getNpcs();
    expect(npcs).toHaveLength(4);
    for (const npc of npcs) strike(engine, npc, 1000);
    advance(engine, 2);
    expect(npcs.filter(({ alive }) => alive).map(({ role }) => role)).toEqual(['boss']);
  });

  it('is the run’s own: a new run takes it from its own setup', () => {
    const engine = fight('yama_p3');
    const recorded = engine.getRunConfig();
    expect(recorded.bootstrap?.mechanicsConfig.infiniteBossHealth).toBe(true);
    setHeld(engine, false);
    expect(isHealthHeld(requireYama(engine))).toBe(false);
    engine.reset([...PLAYER_START], recorded);
    expect(isHealthHeld(requireYama(engine))).toBe(true);
  });

  /** Where each fight has to open for there to be a boss in it. */
  const OPENINGS: Readonly<Record<string, Partial<MechanicsConfig>>> = {
    sol_heredit: { colosseumStartWave: '12' },
    inferno: { infernoStartWave: '69' },
    verzik: { verzikStart: 'phase-three' },
    // Phase 1 waits for the player at the barrier.
    great_olm: { olmStartPhase: '2' },
  };
  const HIT = 300;

  it.each(
    ENCOUNTER_CATALOG.filter(({ kind, registered }) => registered && kind !== 'lobby').map(({ kind }) => kind),
  )('keeps the boss of %s where each phase chip puts him, and the slider still ends it', (kind) => {
    const engine = fight(kind, { ...HELD, ...OPENINGS[kind] });
    const world = requireWorld(engine);
    const boss = () => world.getNpcs().find(({ role }) => role === 'boss');
    for (let tick = 0; tick < 60 && !boss()?.alive; tick++) advance(engine);

    const heldIds = new Set<string>();
    /** Held without being the boss himself. */
    const heldOthers = new Set<string>();
    /** Hits all that is held, every tick, and watches that nothing moves it. */
    const fightOn = (ticks: number, label: string) => {
      const held = new Map<NpcActor, number>();
      for (let tick = 0; tick < ticks; tick++) {
        for (const npc of world.getNpcs()) {
          if (!isHealthHeld(npc)) continue;
          if (!held.has(npc)) held.set(npc, npc.vitals.hp);
          heldIds.add(npc.id);
          if (npc.role !== 'boss') heldOthers.add(npc.id);
          strike(engine, npc, HIT);
        }
        advance(engine);
        for (const [npc, hp] of held) {
          expect(npc.alive, `${label}, tick ${tick}: ${npc.id} lives`).toBe(true);
          if (isHealthHeld(npc)) expect(npc.vitals.hp, `${label}, tick ${tick}: ${npc.id}`).toBe(hp);
        }
      }
      expect(engine.getEncounterOutcome(), label).toEqual({ phase: 'active' });
    };

    fightOn(60, 'as it opens');
    for (const { label, hp, phase } of encounterControlsForKind(kind)?.bossHpPresets ?? []) {
      let taken = false;
      for (let tick = 0; tick < 20 && !taken; tick++) {
        taken = engine.applyBossHpPreset(hp, phase);
        if (!taken) advance(engine);
      }
      expect(taken, label).toBe(true);
      advance(engine);
      const now = boss();
      if (now && isHealthHeld(now)) expect(now.vitals.hp, label).toBe(hp);
      fightOn(60, label);
    }

    // All of it would have killed him many times over.
    const dealt = engine.getDamageHistory().reduce((sum, hit) => {
      return heldIds.has(hit.targetId) ? sum + hit.effectiveDamage : sum;
    }, 0);
    expect(dealt).toBeGreaterThan(2 * (boss()?.vitals.maxHp ?? Number.POSITIVE_INFINITY));
    expect([...heldOthers].sort()).toEqual(kind === 'great_olm' ? ['olm-left-claw', 'olm-right-claw'] : []);

    for (let tick = 0; tick < 20 && boss()?.alive; tick++) {
      engine.setBossHp(0);
      if (boss()?.alive) advance(engine);
    }
    expect(boss()?.alive).toBe(false);
  });
});
