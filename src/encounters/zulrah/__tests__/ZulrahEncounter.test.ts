import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  canInitiateAttackOnNpc,
  canShowNpcHealthBar,
  isNpcTargetable,
  type NpcActor,
} from '../../../core/actors/NpcActor';
import type { PlayerActor } from '../../../core/actors/PlayerActor';
import { isImmuneToBurn } from '../../../core/combat/burnStacks';
import { npcHitDelayFromEndTime } from '../../../core/combat/hitDelay';
import {
  type FirstPartyPlayerAttackInput,
  planFirstPartyPlayerAttack,
  projectFirstPartyPlayerAttack,
  resolveFirstPartyPlayerAttack,
} from '../../../core/combat/player/firstPartyPlayerAttack';
import { resolvePlayerAttack } from '../../../core/combat/playerAttackResolution';
import { RECOIL_DELAY_TICKS, recoilDamage } from '../../../core/combat/recoil';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  getDefaultArenaConfig,
  isWalkableTile,
  setArenaConfig,
  setDefaultArenaConfig,
  setResolvedArenaConfig,
} from '../../../core/constants';
import type { NpcProjectileCue } from '../../../core/events/encounterVisual';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { isCoreEvent } from '../../../core/events/types';
import { canReceiveNewAttack } from '../../../core/npcDeath';
import { VENOM_THRESHOLD } from '../../../core/poison';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import { mulberry32 } from '../../../core/rng';
import { type EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import {
  PLAYER_STUNNED_SPOTANIM_ID,
  SNAKELING,
  SNAKELING_MAGIC_NPC_ID,
  SNAKELING_MELEE_NPC_ID,
  SNAKELING_SEQS,
  ZULRAH_ATTACK_SPEED_TICKS,
  ZULRAH_CLOUD,
  ZULRAH_CLOUD_LOC_ID,
  ZULRAH_CLOUD_ORB_SPOTANIM_ID,
  ZULRAH_LOS_GIVE_UP_TICKS,
  ZULRAH_MAGIC_SPOTANIM_ID,
  ZULRAH_NPC_ID_BY_FORM,
  ZULRAH_RANGED_SPOTANIM_ID,
  ZULRAH_SNAKELING_ORB_SPOTANIM_ID,
  ZULRAH_TAIL,
  ZULRAH_TAIL_SAFE_TILES,
  zulrahCloudOrbLandTicks,
} from '../../../npcs/zulrah/constants';
import { createSnakeling, snakelingDefinition } from '../../../npcs/zulrah/snakeling';
import {
  getZulrahState,
  isInTailArea,
  isTailSafeTile,
  transformZulrah,
  zulrahDefinition,
  zulrahTailSide,
} from '../../../npcs/zulrah/zulrah';
import { cueCutFilter } from '../../../render/scene/cueCutSceneBuilder';
import { diffResumableState } from '../../../replay/resumableState';
import { getBoundsFromRegion } from '../../../rs/collision/WalkabilityAnalyzer';
import { enqueueEnginePendingHit } from '../../../test/helpers/pendingHits';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyStats } from '../../../types/equipmentStats';
import { createEmptyInventory, parseInventoryFromSetup } from '../../../types/inventory';
import { createDefaultStats, createDefaultTimers } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../simulationEngineFactory';
import {
  cloudCenter,
  isInCloud,
  randomCloudBarrage,
  ZULRAH_CLOUD_FILL,
  ZULRAH_CLOUD_SEQUENCES,
  ZULRAH_CLOUD_SITES,
  zulrahCloudSequence,
} from '../clouds';
import { zulrahIslandTiles } from '../constants';
import { buildZulrahControls, ZULRAH_ROTATION_KEY, ZULRAH_START_PHASE_KEY, type ZulrahStartPhase } from '../controls';
import { ZULRAH_FIGHT_SPOT_ANIM_IDS } from '../renderConfig';
import {
  ZULRAH_DIVE_TICKS,
  ZULRAH_EMERGE_TICKS,
  ZULRAH_FORM_CHANGE_TICKS,
  ZULRAH_OPENING_PAUSE_TICKS,
  ZULRAH_OPENING_POSITION,
  ZULRAH_OPENING_RISE_TICKS,
  ZULRAH_ROTATION_NUMBERS,
  ZULRAH_ROTATIONS,
  ZULRAH_SPOTS,
  ZULRAH_SURFACE_PAUSE_TICKS,
  ZULRAH_UNDERWATER_TICKS,
  zulrahPhaseActions,
} from '../rotation';
import { randomSnakelingSite, ZULRAH_SNAKELING_SITES, zulrahSnakelingSequence } from '../snakelingOrbs';
import { ZULRAH_ACTOR_ID, ZULRAH_PLAYER_START, ZulrahEncounter } from '../ZulrahEncounter';
import { ZulrahSceneObjectController } from '../ZulrahSceneObjectController';
import {
  ZULRAH_CAPTURE_2_JAD_PROJECTILES,
  ZULRAH_CAPTURE_3_JAD_PROJECTILES,
  ZULRAH_CAPTURE_ATTACK_HIT,
  ZULRAH_CAPTURE_CLOUD_BARRAGE,
  ZULRAH_CAPTURE_CLOUD_SEQUENCES,
  ZULRAH_CAPTURE_CLOUD_SITES,
  ZULRAH_CAPTURE_DEFERRED,
  ZULRAH_CAPTURE_DIVES,
  ZULRAH_CAPTURE_EMERGE_FACING_TILE,
  ZULRAH_CAPTURE_EXTRA_PHASE,
  ZULRAH_CAPTURE_FIRST_ATTACKABLE,
  ZULRAH_CAPTURE_FLIGHTS,
  ZULRAH_CAPTURE_FORM_CHANGES,
  ZULRAH_CAPTURE_JAD_PROJECTILES,
  ZULRAH_CAPTURE_OPENING,
  ZULRAH_CAPTURE_PHASE_ATTACKS,
  ZULRAH_CAPTURE_PROJECTILES,
  ZULRAH_CAPTURE_RECOIL,
  ZULRAH_CAPTURE_SIGHT,
  ZULRAH_CAPTURE_SIGHT_GIVE_UP,
  ZULRAH_CAPTURE_SIGHT_RESUME,
  ZULRAH_CAPTURE_SNAKELING_DEATHS,
  ZULRAH_CAPTURE_SNAKELING_FACING,
  ZULRAH_CAPTURE_SNAKELING_ORBS,
  ZULRAH_CAPTURE_SNAKELING_SEQUENCES,
  ZULRAH_CAPTURE_SPOTS,
  ZULRAH_CAPTURE_TAIL_SIDES,
  ZULRAH_CAPTURE_TAIL_SLAMS,
  ZULRAH_CAPTURE_TAIL_STUN,
  ZULRAH_CAPTURE_TAILS,
} from './fixtures/zulrahCapture';
import { zulrahPillarArena } from './fixtures/zulrahPillars';

type Run = {
  readonly engine: SimulationEngine;
  readonly encounter: ZulrahEncounter;
  readonly world: WorldState;
  readonly zulrah: () => NpcActor | undefined;
  readonly tick: () => void;
};

/** A run pinned to rotation 1 unless `mechanics` says otherwise, so phase indexes are fixed. */
function startRun(seed = 1, mechanics: Partial<MechanicsConfig> = {}): Run {
  const encounter = new ZulrahEncounter(seed);
  const engine = new SimulationEngine({ encounter, startPos: [...ZULRAH_PLAYER_START] as Coordinate });
  engine.setMechanicsConfig({ infiniteHealth: true, zulrahAttacks: true, zulrahRotation: '1', ...mechanics });
  const world = engine['worldState'] as WorldState;
  return {
    engine,
    encounter,
    world,
    zulrah: () => world.getNpcs().find((npc) => zulrahDefinition.isActor(npc) && npc.alive),
    tick: () => engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate),
  };
}

function stateOf(run: Run) {
  const snapshot = run.engine.getEncounterSnapshot();
  if (snapshot.kind !== 'zulrah') throw new Error(`Expected a Zulrah snapshot, got ${snapshot.kind}`);
  return snapshot.state;
}

function phaseIndexOf(run: Run): number {
  return stateOf(run).phaseIndex;
}

/** OSRS angle from a footprint's center to a tile's center, as Zulrah computes its facing. */
function bearing(from: Pick<NpcActor, 'position' | 'size'>, tile: readonly number[]): number {
  const dx = (tile[0] ?? 0) + 0.5 - (from.position[0] + from.size / 2);
  const dy = (tile[1] ?? 0) + 0.5 - (from.position[1] + from.size / 2);
  return (Math.round((Math.atan2(-dx, -dy) * 1024) / Math.PI) + 2048) % 2048;
}

/** Advances until the snapshot reports `phaseIndex` (or gives up). */
function runToPhase(run: Run, phaseIndex: number, limit = 2000): void {
  for (let i = 0; i < limit; i++) {
    if (phaseIndexOf(run) === phaseIndex) return;
    run.tick();
  }
  throw new Error(`Never reached phase ${phaseIndex}`);
}

describe('ZulrahEncounter', () => {
  it('opens as serpentine in the middle with full HP', () => {
    const run = startRun();
    const zulrah = run.zulrah();
    expect(zulrah?.npcTypeId).toBe(ZULRAH_NPC_ID_BY_FORM.serpentine);
    expect(zulrah?.position).toEqual(ZULRAH_SPOTS.middle);
    expect(zulrah?.vitals).toEqual({ hp: 500, maxHp: 500 });
  });

  it("leaves capture 3's extra blue middle phase out of rotation 4's table, as one observation", () => {
    const { barrages, attacks, styles } = ZULRAH_CAPTURE_EXTRA_PHASE;
    expect(ZULRAH_ROTATIONS[4][3]).toMatchObject({ form: 'tanzanite', spot: 'west' });
    expect(ZULRAH_ROTATIONS[4][4]).toMatchObject({ form: 'magma', spot: 'middle' });
    expect(
      ZULRAH_ROTATIONS[4].some((p) => p.form === 'tanzanite' && p.spot === 'middle' && p.attacks === attacks.length),
    ).toBe(false);
    expect([barrages.length, styles.length]).toEqual([3, attacks.length]);
  });

  it.each(ZULRAH_ROTATION_NUMBERS)('walks rotation %i in order, each form at its spot, then wraps to phase 2', (n) => {
    const run = startRun(1, { zulrahRotation: String(n) });
    const table = ZULRAH_ROTATIONS[n];
    // Through the whole rotation, then one past it: the last phase is the next rotation's phase 1.
    for (let index = 1; index <= table.length; index++) {
      runToPhase(run, index, 4000);
      const expected = index < table.length ? index : 1;
      const phase = table[expected];
      const zulrah = run.zulrah();
      expect(stateOf(run).rotation, `global phase ${index}`).toBe(n);
      expect(stateOf(run).phaseInRotation, `global phase ${index}`).toBe(expected + 1);
      expect(zulrah?.npcTypeId, `phase ${index}`).toBe(ZULRAH_NPC_ID_BY_FORM[phase.form]);
      expect(zulrah?.position, `phase ${index}`).toEqual(ZULRAH_SPOTS[phase.spot]);
      // Only one Zulrah is ever up.
      expect(run.world.getNpcs().filter((npc) => npc.alive && zulrahDefinition.isActor(npc))).toHaveLength(1);
    }
  });

  it('leaves the rotation open during the shared opening phase', () => {
    const run = startRun(1, { zulrahRotation: 'random' });
    expect(stateOf(run).rotation).toBeNull();
    expect(stateOf(run).phaseInRotation).toBe(1);
  });

  it('picks rotations at random, the same way for the same seed', () => {
    const firstRotation = (seed: number) => {
      const run = startRun(seed, { zulrahRotation: 'random' });
      runToPhase(run, 1);
      return stateOf(run).rotation;
    };
    const picks = Array.from({ length: 24 }, (_, seed) => firstRotation(seed + 100));
    expect(new Set(picks)).toEqual(new Set([1, 2, 3, 4]));
    expect(firstRotation(103)).toBe(picks[3]);
  });

  it('holds the first attack for the leading snakelings (rotation 4, phase 2)', () => {
    const run = startRun(1, { zulrahRotation: '4' });
    runToPhase(run, 1);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const surfaced = run.world.tick;
    while (zulrah.combat.lastAttackTick === null) run.tick();
    // The surface pause, then 4 snakeling orbs of 3 ticks each before the first of its 6 attacks.
    expect(zulrah.combat.lastAttackTick - surfaced).toBe(ZULRAH_SURFACE_PAUSE_TICKS + 4 * 3);
  });

  it('surfaces, pauses, then makes each listed attack 3 ticks apart', () => {
    // Timing is built from fixed pieces, not fitted to a total: the surface pause after the emerge,
    // then one turn every 3 ticks (Zulrah's attack speed) for each listed attack and venom barrage.
    const run = startRun(1);
    runToPhase(run, 3); // Rotation 1 phase 4: south, green, 5 ranged.
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const surfaced = zulrah.spawnTick ?? 0;
    const attackTicks: number[] = [];
    while (phaseIndexOf(run) === 3) {
      run.tick();
      if (zulrah.combat.lastAttackTick === run.world.tick) attackTicks.push(run.world.tick);
    }
    expect(attackTicks[0]).toBe(surfaced + ZULRAH_SURFACE_PAUSE_TICKS);
    expect(attackTicks.slice(1).map((tick, i) => tick - (attackTicks[i] ?? 0))).toEqual([3, 3, 3, 3]);
  });

  it('hides Zulrah underwater for ZULRAH_UNDERWATER_TICKS between forms', () => {
    const run = startRun(1);
    runToPhase(run, 1);
    let empty = 0;
    while (phaseIndexOf(run) === 1) {
      run.tick();
      if (stateOf(run).stage === 'submerged') {
        empty += 1;
        // Still in the world, but not drawn and not targetable.
        const zulrah = run.zulrah();
        if (!zulrah) throw new Error('No Zulrah');
        expect(zulrah.hidden).toBe(true);
        expect(isNpcTargetable(zulrah, run.world.tick)).toBe(false);
      }
    }
    expect(empty).toBe(ZULRAH_UNDERWATER_TICKS);
  });

  it('carries damage across a form change: one actor, transformed', () => {
    const run = startRun();
    run.tick();
    const first = run.zulrah();
    if (!first) throw new Error('No Zulrah');
    first.vitals.hp = 321;
    runToPhase(run, 1);
    const second = run.zulrah();
    expect(second).toBe(first);
    expect(second?.npcTypeId).toBe(ZULRAH_NPC_ID_BY_FORM.magma);
    expect(second?.vitals.hp).toBe(321);
  });

  it('surfaces on the captured bearing after a form change, then tracks the player from its first attack', () => {
    const run = startRun();
    runToPhase(run, 3); // Rotation 1 phase 4 opens on its attacks.
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    expect(zulrah.actionFacing).toBe(bearing(zulrah, ZULRAH_CAPTURE_EMERGE_FACING_TILE));
    while (zulrah.combat.lastAttackTick === null) run.tick();
    expect(zulrah.actionFacing).toBeUndefined();
    expect(zulrah.combat.targetId).toBe('player');
  });

  it('rises on the first tick without waiting for the player to act', () => {
    const encounter = new ZulrahEncounter(1);
    const engine = new SimulationEngine({ encounter, startPos: [...ZULRAH_PLAYER_START] as Coordinate });
    engine.setMechanicsConfig({ infiniteHealth: true, zulrahRotation: '1' });
    const world = engine['worldState'] as WorldState;
    const zulrah = () => world.getNpcs().find((npc) => zulrahDefinition.isActor(npc));
    engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate);
    expect(zulrah()?.hidden).toBe(false);
    expect(zulrah()?.spawnTick).toBe(world.tick);
    expect(zulrah()?.combat.targetId).toBeNull();
  });

  it('waits ZULRAH_OPENING_PAUSE_TICKS after its rise before the first barrage', () => {
    const run = startRun(1);
    run.tick();
    const risen = run.zulrah()?.spawnTick ?? 0;
    const clouds = () => {
      const snapshot = run.engine.getEncounterSnapshot();
      return snapshot.kind === 'zulrah' ? snapshot.visuals.clouds : [];
    };
    while (stateOf(run).phaseIndex === 0 && clouds().length === 0) run.tick();
    const firstLand = Math.min(...clouds().map((cloud) => cloud.landTick));
    // The spit comes at rise + pause; its first cloud lands as the first orb does.
    expect(firstLand - zulrahCloudOrbLandTicks(0) - risen).toBe(ZULRAH_OPENING_RISE_TICKS + ZULRAH_OPENING_PAUSE_TICKS);
  });

  it('makes every listed attack in a ranged phase, all ranged', () => {
    const run = startRun();
    runToPhase(run, 3); // South serpentine: 5 ranged.
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const styles: string[] = [];
    while (phaseIndexOf(run) === 3) {
      run.tick();
      if (zulrah.combat.lastAttackTick === run.world.tick) styles.push(zulrah.combat.attackStyle);
    }
    expect(styles).toEqual(['range', 'range', 'range', 'range', 'range']);
  });

  it('alternates ranged and magic through the jad phase, opening on ranged', () => {
    const run = startRun();
    runToPhase(run, 8);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    expect(getZulrahState(zulrah)?.mode).toBe('jad');
    const styles: string[] = [];
    while (phaseIndexOf(run) === 8) {
      run.tick();
      if (zulrah.combat.lastAttackTick === run.world.tick) styles.push(zulrah.combat.attackStyle);
    }
    expect(styles).toEqual(Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? 'range' : 'magic')));
  });

  it('never attacks with attacks turned off, yet still rotates', () => {
    const run = startRun(1, { zulrahAttacks: false });
    runToPhase(run, 4);
    const zulrah = run.zulrah();
    expect(zulrah?.combat.lastAttackTick ?? null).toBeNull();
  });

  it('replays tanzanite style choices from the same seed', () => {
    const styles = (seed: number) => {
      const run = startRun(seed);
      runToPhase(run, 2); // Middle tanzanite: 4 mixed.
      const zulrah = run.zulrah();
      if (!zulrah) throw new Error('No Zulrah');
      const picked: string[] = [];
      while (phaseIndexOf(run) === 2) {
        run.tick();
        if (zulrah.combat.lastAttackTick === run.world.tick) picked.push(zulrah.combat.attackStyle);
      }
      return picked;
    };
    const a = styles(42);
    expect(a).toHaveLength(4);
    expect(styles(42)).toEqual(a);
  });

  describe('seeds', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('reports its seed and rebuilds from it', () => {
      const encounter = new ZulrahEncounter(7);
      expect(encounter.getSeeds()).toEqual({ encounterSeed: 7 });
      encounter.reset({ encounterSeed: 9 });
      expect(encounter.getSeeds()).toEqual({ encounterSeed: 9 });
    });

    it.each([
      {},
      { encounterSeed: 'x' },
      { encounterSeed: null },
      { encounterSeed: -1 },
      { encounterSeed: 0x100000000 },
      { encounterSeed: 1.5 },
      { encounterSeed: Number.NaN },
      { encounterSeed: 7, extra: 1 },
    ])('refuses the malformed seed record %j rather than drawing a new fight', (seeds) => {
      const encounter = new ZulrahEncounter(7);
      expect(() => encounter.reset(seeds)).toThrow();
    });

    it('accepts seed 0 and rebuilds the same fight from it', () => {
      const styles = (constructed: number) => {
        const encounter = new ZulrahEncounter(constructed);
        encounter.reset({ encounterSeed: 0 });
        expect(encounter.getSeeds()).toEqual({ encounterSeed: 0 });
        const engine = new SimulationEngine({ encounter, startPos: [...ZULRAH_PLAYER_START] as Coordinate });
        engine.setMechanicsConfig({ infiniteHealth: true, zulrahRotation: 'random' });
        const world = engine['worldState'] as WorldState;
        const picked: string[] = [];
        for (let i = 0; i < 300; i++) {
          engine.advanceTick([...ZULRAH_PLAYER_START] as Coordinate);
          const zulrah = world.getNpcs().find((npc) => zulrahDefinition.isActor(npc));
          if (zulrah?.combat.lastAttackTick === world.tick) picked.push(`${world.tick}:${zulrah.combat.attackStyle}`);
        }
        return picked;
      };
      const first = styles(5);
      expect(first.length).toBeGreaterThan(5);
      expect(styles(99)).toEqual(first);
    });

    it('draws a fresh seed when reset without one', () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.25);
      const encounter = new ZulrahEncounter(7);
      encounter.reset();
      expect(encounter.getSeeds()).toEqual({ encounterSeed: 0x40000000 });
    });
  });
});

describe('Zulrah stats from the Wiki rows', () => {
  it('can be burned in every form, as can both snakelings: the Wiki lists no burn immunity', () => {
    const run = startRun(1);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    for (const form of ['serpentine', 'magma', 'tanzanite'] as const) {
      transformZulrah(zulrah, {
        form,
        mode: 'idle',
        actions: [],
        position: [...ZULRAH_SPOTS.middle],
        spawnTick: 1,
        emergeTicks: 4,
      });
      expect(zulrah.formulaStats?.burnImmunity, form).toBeNull();
      expect(isImmuneToBurn(zulrah, 'weak'), form).toBe(false);
    }
    for (const style of ['melee', 'magic'] as const) {
      const snakeling = createSnakeling({ id: style, style, position: [23, 68], spawnTick: 1 });
      expect(isImmuneToBurn(snakeling, 'normal'), style).toBe(false);
    }
  });

  it('is weak to fire by 50% in every form, which fire spells read; the snakelings list no weakness', () => {
    const run = startRun(1);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    for (const form of ['serpentine', 'magma', 'tanzanite'] as const) {
      transformZulrah(zulrah, {
        form,
        mode: 'idle',
        actions: [],
        position: [...ZULRAH_SPOTS.middle],
        spawnTick: 1,
        emergeTicks: 4,
      });
      expect(zulrah.formulaStats?.elementalWeakness, form).toEqual({ element: 'fire', percent: 50 });
    }
    for (const style of ['melee', 'magic'] as const) {
      const snakeling = createSnakeling({ id: style, style, position: [23, 68], spawnTick: 1 });
      expect(snakeling.formulaStats?.elementalWeakness ?? null, style).toBeNull();
    }
  });
});

describe('Zulrah damage cap', () => {
  /** Lands one player hit of `damage` on the current Zulrah and returns the HP it took. */
  function landHit(run: Run, damage: number, hp = 500): number {
    runToPhase(run, 3); // A targetable serpentine phase with time to spare.
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    while (!canInitiateAttackOnNpc(zulrah, run.world.tick)) run.tick();
    zulrah.vitals.hp = hp;
    enqueueEnginePendingHit(run.engine, {
      sourceId: 'player',
      targetId: zulrah.id,
      style: 'melee',
      attackKind: 'melee_stab',
      launchTick: run.world.tick,
      impactTick: run.world.tick + 1,
      rolledDamage: damage,
      accuracySucceeded: true,
    });
    run.tick();
    run.tick();
    return hp - zulrah.vitals.hp;
  }

  it('leaves hits of 50 or less alone', () => {
    expect(landHit(startRun(3), 50)).toBe(50);
    expect(landHit(startRun(3), 12)).toBe(12);
  });

  it('replaces every hit over 50 with 45-50', () => {
    const taken = Array.from({ length: 20 }, (_, seed) => landHit(startRun(seed + 10), 77));
    for (const damage of taken) {
      expect(damage).toBeGreaterThanOrEqual(45);
      expect(damage).toBeLessThanOrEqual(50);
    }
    // A real draw, not a constant.
    expect(new Set(taken).size).toBeGreaterThan(1);
  });

  it('still never deals more than the HP left', () => {
    expect(landHit(startRun(4), 90, 20)).toBe(20);
  });

  describe("in the player's expected damage", () => {
    /** A Soulreaper axe swing at 300 melee strength: max hit 75 (floor((132 x 364 + 320) / 640)). */
    function swingAt(target: FirstPartyPlayerAttackInput['target']): FirstPartyPlayerAttackInput {
      const level = { current: 99, max: 99 };
      return {
        player: {
          stats: {
            attack: level,
            strength: level,
            defence: level,
            ranged: level,
            magic: level,
            prayer: level,
            hitpoints: level,
            agility: level,
          },
          equipment: { weapon: 28338 },
          equipmentStats: { ...createEmptyStats(), attackSlash: 100, meleeStrength: 300 },
          activePrayer: null,
          boostPrayers: [PrayerType.Piety],
          selectedAttackStyleIndex: 1,
          combatTimers: createDefaultTimers(),
        },
        target,
        formulaStyle: 'melee_slash',
        resources: { kind: 'none', source: 'none' },
        attackSpeedTicks: 5,
        delivery: { style: 'melee', attackKind: 'melee_slash', impactDelayTicks: 1 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        manualCast: false,
        isSpecialAttack: false,
        standardAccuracyMode: 'single_roll',
      };
    }
    const zulrahActor = () => {
      const zulrah = startRun(3).zulrah();
      if (!zulrah?.incomingHitCap) throw new Error('No capped Zulrah');
      return zulrah;
    };

    it("counts a hit over 50 at the cap draw's mean and caps the max hit at 50", () => {
      const zulrah = zulrahActor();
      const capped = projectFirstPartyPlayerAttack(swingAt(zulrah));
      const uncapped = projectFirstPartyPlayerAttack(swingAt({ ...zulrah, incomingHitCap: undefined }));
      if (!capped || !uncapped) throw new Error('Expected projections');

      expect(uncapped.maximumRolledDamagePerAttack).toBe(75);
      expect(uncapped.maximumAppliedDamagePerAttack).toBe(75);
      expect(capped.maximumRolledDamagePerAttack).toBe(75);
      expect(capped.maximumAppliedDamagePerAttack).toBe(50);
      expect(capped.maxHit).toBe(50);
      // Rolls 0-75 (76 values) at accuracy p: each of 51-75 counts 47.5 instead of itself,
      // sum(51..75) - 25 x 47.5 = 1575 - 1187.5 = 387.5 less per 76 accurate rolls.
      expect(capped.accuracy).toBe(uncapped.accuracy);
      expect(capped.expectedAppliedDamagePerAttack).toBeCloseTo(
        uncapped.expectedAppliedDamagePerAttack - (capped.accuracy * 387.5) / 76,
        10,
      );
      expect(capped.dps).toBeCloseTo(capped.expectedAppliedDamagePerAttack / 3, 10);
    });

    it('records that expectation on the swing without drawing any extra combat RNG', () => {
      const zulrah = zulrahActor();
      const counted = (seed: number) => {
        const random = mulberry32(seed);
        let draws = 0;
        return {
          random: () => {
            draws += 1;
            return random();
          },
          draws: () => draws,
        };
      };
      for (const target of [zulrah, { ...zulrah, incomingHitCap: undefined }]) {
        const plan = planFirstPartyPlayerAttack(swingAt(target));
        if (plan?.kind !== 'ready') throw new Error('Expected a ready plan');
        const swing = counted(11);
        const rollOnly = counted(11);
        const result = resolveFirstPartyPlayerAttack(plan, swing.random);
        const rolled = resolvePlayerAttack(plan, rollOnly.random);

        expect(swing.draws()).toBe(rollOnly.draws());
        expect(result.hits.map((h) => h.damage)).toEqual(rolled.hits.map((h) => h.rolledDamage));
        expect(result.expectedHit).toBe(projectFirstPartyPlayerAttack(swingAt(target))?.expectedAppliedDamagePerAttack);
      }
    });
  });
});

describe('Zulrah death with its attacks in flight', () => {
  /** Runs until Zulrah has a damaging attack in the air at the player with at least 2 ticks to go. */
  function attackInFlight(seed: number) {
    const run = startRun(seed, { zulrahClouds: false, zulrahSnakelings: false });
    const player = run.world.getPlayer();
    if (!player) throw new Error('No player');
    for (let i = 0; i < 600; i++) {
      run.tick();
      const hit = run.world.pendingHits.find(
        (h) =>
          h.sourceId === ZULRAH_ACTOR_ID &&
          h.targetId === player.id &&
          h.accuracySucceeded &&
          h.rolledDamage > 0 &&
          h.impactTick >= run.world.tick + 2,
      );
      const zulrah = run.zulrah();
      if (hit && zulrah) return { run, player, zulrah, hit };
    }
    return null;
  }

  it('lands an attack released before the kill, as damage is decided at launch', () => {
    const found = Array.from({ length: 10 }, (_, seed) => seed + 1)
      .map(attackInFlight)
      .find((result) => result !== null);
    if (!found) throw new Error('No damaging Zulrah attack in flight');
    const { run, player, zulrah, hit } = found;

    // Kill it next tick, before the attack lands.
    zulrah.vitals.hp = 1;
    enqueueEnginePendingHit(run.engine, {
      sourceId: 'player',
      targetId: zulrah.id,
      style: 'melee',
      attackKind: 'melee_stab',
      launchTick: run.world.tick,
      impactTick: run.world.tick + 1,
      rolledDamage: 1,
      accuracySucceeded: true,
    });
    run.tick();
    expect(zulrah.alive).toBe(false);
    expect(run.world.pendingHits).toContain(hit);

    const landed: unknown[] = [];
    while (run.world.tick < hit.impactTick) {
      run.tick();
      landed.push(...run.engine.getLastTickEvents().filter((event) => event.type === 'hit_applied'));
    }
    expect(run.world.pendingHits).not.toContain(hit);
    expect(landed).toContainEqual(
      expect.objectContaining({ targetId: player.id, damage: hit.rolledDamage, attackKind: hit.attackKind }),
    );
  });

  it('lands an attack released before a kill and revival, but reflects no recoil onto the revived Zulrah', () => {
    const found = Array.from({ length: 10 }, (_, seed) => seed + 1)
      .map(attackInFlight)
      .find((result) => result !== null);
    if (!found) throw new Error('No damaging Zulrah attack in flight');
    const { run, player, zulrah, hit } = found;
    run.engine.setEquipment({ ring: 2550 }); // Ring of recoil.

    // The practice HP control: to 0 and back up, before the attack lands. A new life of the same actor.
    expect(run.engine.setBossHp(0)).toBe(0);
    expect(zulrah.alive).toBe(false);
    expect(run.engine.setBossHp(250)).toBe(250);
    expect(zulrah.alive).toBe(true);
    expect(run.world.pendingHits).toContain(hit);

    const events: { tick: number; targetId: string; damage: number }[] = [];
    while (run.world.tick < hit.impactTick + 1) {
      run.tick();
      for (const event of run.engine.getLastTickEvents())
        if (isCoreEvent(event, 'hit_applied')) events.push({ ...event, tick: run.world.tick });
    }
    expect(events).toContainEqual(
      expect.objectContaining({ tick: hit.impactTick, targetId: player.id, damage: hit.rolledDamage }),
    );
    expect(events.filter((event) => event.targetId === zulrah.id)).toEqual([]);
    expect(run.world.pendingHits.filter((pending) => pending.recoil === true)).toEqual([]);
    expect(zulrah.vitals.hp).toBe(250);
  });
});

describe('Zulrah magma tail', () => {
  const MAGMA_PHASE = 1; // Rotation 1 phase 2: middle, magma, 2 tails.
  const playerHp = (run: Run) => run.world.getPlayer()?.vitals.hp ?? 0;

  /** Ticks (standing still) until the magma Zulrah starts a stare; returns its pending tail. */
  function runToStare(run: Run) {
    runToPhase(run, MAGMA_PHASE);
    for (let i = 0; i < 100; i++) {
      const zulrah = run.zulrah();
      const pending = zulrah ? getZulrahState(zulrah)?.pendingTail : null;
      if (pending) return pending;
      run.tick();
    }
    throw new Error('Magma never stared');
  }

  /** As `runToStare`, for the phase's second and last tail, whose stun no later slam extends. */
  function runToLastStare(run: Run) {
    const first = runToStare(run);
    for (let i = 0; i < 100; i++) {
      run.tick();
      const zulrah = run.zulrah();
      const pending = zulrah ? getZulrahState(zulrah)?.pendingTail : null;
      if (pending && pending !== first) return pending;
    }
    throw new Error('Magma never stared twice');
  }

  it('locks the tile the player stood on and lands ZULRAH_TAIL.stareTicks later', () => {
    const run = startRun(5, { infiniteHealth: false, zulrahClouds: false });
    const pending = runToStare(run);
    expect(pending.target).toEqual(ZULRAH_PLAYER_START);
    // The start tile is in Zulrah's center column: TAIL_LEFT (simulator policy).
    expect(pending.landTick - run.world.tick).toBe(ZULRAH_TAIL.stareTicks.tailLeft);
  });

  it('hits a player who stays for 20-30 and stuns them', () => {
    const run = startRun(5, { infiniteHealth: false, zulrahClouds: false });
    const pending = runToStare(run);
    const before = playerHp(run);
    while (run.world.tick < pending.landTick) run.tick();
    run.tick(); // The hit lands through the damage queue.
    const taken = before - playerHp(run);
    expect(taken).toBeGreaterThanOrEqual(20);
    expect(taken).toBeLessThanOrEqual(30);

    // Stunned: a click elsewhere is dropped, so the player stays put.
    const stuckAt = [...(run.world.getPlayer()?.position ?? [0, 0])];
    run.engine.advanceTick([stuckAt[0] + 4, stuckAt[1]] as Coordinate);
    expect(run.engine.wasLastTickStunned()).toBe(true);
    expect(run.world.getPlayer()?.position).toEqual(stuckAt);
  });

  it('lands the recoil of a tail slam the tick after it', () => {
    const run = startRun(5, { zulrahClouds: false, zulrahSnakelings: false });
    run.engine.setEquipment({ ring: 2550 }); // Ring of recoil.
    const pending = runToStare(run);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    while (run.world.tick < pending.landTick - 1) run.engine.advanceTick([...pending.target] as Coordinate);
    const ticks: [number, string, number][] = [];
    for (let i = 0; i < 2; i++) {
      run.engine.advanceTick([...pending.target] as Coordinate);
      for (const e of run.engine.getLastTickEvents())
        if (isCoreEvent(e, 'hit_applied') && e.damage > 0)
          ticks.push([run.world.tick - pending.landTick, e.targetId, e.damage]);
    }
    const slam = ticks.find(([, target]) => target === 'player');
    expect(slam?.[0]).toBe(0);
    expect(ticks.filter(([, target]) => target === zulrah.id)).toEqual([
      [RECOIL_DELAY_TICKS, zulrah.id, recoilDamage(slam?.[2] ?? 0)],
    ]);
  });

  it('lets a stunned player pray but not move or attack, and shows the stun graphic', () => {
    const run = startRun(5, { infiniteHealth: false, zulrahClouds: false });
    const pending = runToStare(run);
    let sawGraphic = false;
    while (run.world.tick <= pending.landTick) {
      run.tick();
      sawGraphic ||= run.engine
        .getLastTickEvents()
        .some((event) => event.type === 'player_graphic_applied' && event.spotAnimId === PLAYER_STUNNED_SPOTANIM_ID);
    }
    expect(sawGraphic).toBe(true);
    const stuckAt = [...(run.world.getPlayer()?.position ?? [0, 0])];
    run.engine.queueProtectionPrayer(PrayerType.ProtectMagic);
    const zulrah = run.zulrah();
    if (zulrah) run.engine.setAttackTarget(zulrah.id);
    run.engine.advanceTick([stuckAt[0] + 4, stuckAt[1]] as Coordinate);
    expect(run.engine.wasLastTickStunned()).toBe(true);
    expect(run.world.getPlayer()?.activePrayer).toBe(PrayerType.ProtectMagic);
    expect(run.world.getPlayer()?.attackTarget ?? null).toBeNull();
    expect(run.world.getPlayer()?.position).toEqual(stuckAt);
  });

  // Capture 2 t3015: stunned through t3021, moving again on t3022.
  const { hit: STUN_HIT, firstMove: STUN_FIRST_MOVE } = ZULRAH_CAPTURE_TAIL_STUN;
  const stunnedTicks = STUN_FIRST_MOVE - STUN_HIT;

  it('stuns for the captured window: from the landing tick to the tick before the first move', () => {
    expect(ZULRAH_TAIL.stunTicks).toBe(stunnedTicks);
    expect(PLAYER_STUNNED_SPOTANIM_ID).toBe(ZULRAH_CAPTURE_TAIL_STUN.spotAnimId);
  });

  it('stuns from the tick the tail lands: no step until the captured first-move tick', () => {
    const run = startRun(5, { zulrahClouds: false });
    const pending = runToLastStare(run);
    while (run.world.tick < pending.landTick - 1) run.tick();
    const away: Coordinate = [pending.target[0] + 4, pending.target[1]];
    const moved: boolean[] = [];
    // The player clicks away every tick from the landing tick on; the tail still catches it, since
    // Zulrah's turn comes before the player's.
    for (let i = 0; i <= stunnedTicks; i++) {
      const before = [...(run.world.getPlayer()?.position ?? [0, 0])];
      run.engine.advanceTick(away);
      expect(run.world.tick).toBe(pending.landTick + i);
      expect(run.engine.wasLastTickStunned(), `tick +${i}`).toBe(i < stunnedTicks);
      const after = run.world.getPlayer()?.position ?? [0, 0];
      moved.push(after[0] !== before[0] || after[1] !== before[1]);
    }
    expect(moved).toEqual([...Array.from({ length: stunnedTicks }, () => false), true]);
  });

  it('stuns from the tick the tail lands: no attack until the captured first-move tick', () => {
    const run = startRun(5, { zulrahClouds: false });
    // The first tail: Zulrah stays up after it, so it can be attacked once the stun ends.
    const pending = runToStare(run);
    while (run.world.tick < pending.landTick) run.tick();
    // The second slam would stun again on the first free tick (as in the capture, t3008 then t3015), so
    // it lands harmlessly: attacks off from here on.
    run.engine.setMechanicsConfig({
      infiniteHealth: true,
      zulrahRotation: '1',
      zulrahClouds: false,
      zulrahAttacks: false,
    });
    expect(run.engine.wasLastTickStunned()).toBe(true);
    const player = run.world.getPlayer();
    if (!player) throw new Error('No player');
    // A blowpipe's reach covers Zulrah's middle spot from the start tile; set by hand, as there is no item loader.
    run.engine.setEquipment({ weapon: 12926 });
    player.equipmentStats = { ...createEmptyStats(), attackSpeed: 2, attackRange: 6 };
    const attacked: boolean[] = [];
    for (let i = 1; i <= stunnedTicks; i++) {
      const zulrah = run.zulrah();
      if (zulrah) run.engine.setAttackTarget(zulrah.id);
      run.tick();
      attacked.push(
        run.engine.getLastTickEvents().some((event) => event.type === 'attack_started' && event.sourceId === player.id),
      );
    }
    // Ticks +1 to +7 after the landing tick (itself stunned, above).
    expect(attacked).toEqual([...Array.from({ length: stunnedTicks - 1 }, () => false), true]);
  });

  it('faces the locked tile through the stare, then tracks the player again', () => {
    const run = startRun(5, { zulrahClouds: false });
    runToStare(run);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const locked = zulrah.actionFacing;
    expect(locked).toBeDefined();
    // The player walks off; the bearing holds.
    for (let i = 0; i < 3; i++)
      run.engine.advanceTick([ZULRAH_PLAYER_START[0] + 4, ZULRAH_PLAYER_START[1]] as Coordinate);
    expect(zulrah.actionFacing).toBe(locked);
    while (getZulrahState(zulrah)?.pendingTail) run.tick();
    expect(zulrah.actionFacing).toBeUndefined();
  });

  it('misses a player who moves two tiles away during the stare', () => {
    const run = startRun(5, { infiniteHealth: false, zulrahClouds: false });
    const pending = runToStare(run);
    const before = playerHp(run);
    const away: Coordinate = [pending.target[0] + 3, pending.target[1]];
    while (run.world.tick <= pending.landTick + 1) run.engine.advanceTick(away);
    expect(isInTailArea(run.world.getPlayer()?.position ?? [0, 0], pending.target)).toBe(false);
    expect(playerHp(run)).toBe(before);
    expect(run.engine.wasLastTickStunned()).toBe(false);
  });

  it.each([
    ['on the wiki safespot by the west', [23, 64]],
    ['north-west of the west', [24, 64]],
    ['west of the west', [24, 63]],
    ['south-west of the west', [24, 62]],
    ['south of the west', [25, 62]],
    ['on the wiki safespot by the east', [33, 64]],
    ['north-east of the east', [32, 64]],
    ['east of the east', [32, 63]],
    ['south-east of the east', [32, 62]],
    ['south of the east', [31, 62]],
  ] as const)('neither damages nor stuns a player %s pillar', (_side, tile) => {
    const safe: Coordinate = [tile[0], tile[1]];
    const run = startRun(5, { infiniteHealth: false, zulrahClouds: false });
    runToPhase(run, MAGMA_PHASE);
    for (let i = 0; i < 10; i++) run.engine.advanceTick(safe);
    expect(run.world.getPlayer()?.position).toEqual(safe);
    let pending = run.zulrah() ? getZulrahState(run.zulrah()!)?.pendingTail : null;
    for (let i = 0; i < 100 && !pending; i++) {
      run.engine.advanceTick(safe);
      pending = getZulrahState(run.zulrah()!)?.pendingTail;
    }
    if (!pending) throw new Error('Magma never stared');
    // It still stares at the player's tile and slams; the pillar takes it.
    expect(pending.target).toEqual(safe);
    const before = playerHp(run);
    while (run.world.tick <= pending.landTick + 1) run.engine.advanceTick(safe);
    expect(playerHp(run)).toBe(before);
    expect(run.engine.wasLastTickStunned()).toBe(false);
  });

  it('only treats the pillar tiles as safe while Zulrah is at the middle spot', () => {
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [24, 62])).toBe(true);
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [32, 62])).toBe(true);
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [25, 62])).toBe(true);
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [26, 62])).toBe(false);
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [30, 62])).toBe(false);
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [24, 65])).toBe(false);
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [32, 65])).toBe(false);
    expect(isTailSafeTile(ZULRAH_SPOTS.middle, [24, 61])).toBe(false);
    expect(isTailSafeTile([16, 65], [24, 62])).toBe(false);
  });

  it('slams twice, then dives to the next phase', () => {
    const run = startRun(5);
    runToPhase(run, MAGMA_PHASE);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const stares: number[] = [];
    while (phaseIndexOf(run) === MAGMA_PHASE) {
      run.tick();
      if (zulrah.combat.lastAttackTick === run.world.tick) stares.push(run.world.tick);
    }
    expect(stares).toHaveLength(2);
    expect(stares[1] - stares[0]).toBe(ZULRAH_TAIL.stareTicks.tailLeft + ZULRAH_TAIL.recoveryTicks);
  });

  it.each(
    ZULRAH_CAPTURE_TAIL_SIDES.filter((t) => !t.exception).map(
      (t) => [t.capture, t.stare, t.side, `${t.player}`, t] as const,
    ),
  )('whips from the captured side: capture %i t%i, %s, the player at (%s)', (_capture, _stare, _side, _player, {
    side,
    player,
  }) => {
    expect(zulrahTailSide({ position: ZULRAH_SPOTS.middle, size: 5 }, player)).toBe(side);
  });

  it('whips the other side at the captured exceptions (capture 1 t244, capture 3 t885, capture 4 t2058 and t2250) only in the capture', () => {
    const exceptions = ZULRAH_CAPTURE_TAIL_SIDES.filter((t) => t.exception);
    expect(exceptions.map((t) => [t.capture, t.stare])).toEqual([
      [1, 244],
      [3, 885],
      [4, 2058],
      [4, 2250],
    ]);
    for (const { side, player } of exceptions)
      expect(zulrahTailSide({ position: ZULRAH_SPOTS.middle, size: 5 }, player)).not.toBe(side);
  });

  it('fixture: every captured slam hit the player exactly when within one tile of the whip (OBSERVATION, not modeled)', () => {
    expect(ZULRAH_CAPTURE_TAIL_SLAMS).toHaveLength(18);
    for (const { whip, player, hit } of ZULRAH_CAPTURE_TAIL_SLAMS)
      expect(Math.max(Math.abs(whip[0] - player[0]), Math.abs(whip[1] - player[1])) <= 1).toBe(hit);
  });

  it('fixture: no captured whip tile reaches a pillar safe tile', () => {
    for (const tile of ZULRAH_TAIL_SAFE_TILES.tiles)
      for (const { whip } of ZULRAH_CAPTURE_TAIL_SLAMS)
        expect(
          Math.max(Math.abs(whip[0] - tile[0]), Math.abs(whip[1] - tile[1])),
          `${whip} to ${tile}`,
        ).toBeGreaterThan(1);
  });

  it.each([
    ['west', [22, 62], 'tailLeft'],
    ['east', [33, 62], 'tailRight'],
    ['in the center column (policy)', [28, 61], 'tailLeft'],
  ] as const)('stares %s of Zulrah with %s and its stare length', (_where, tile, side) => {
    const run = startRun(5, { zulrahClouds: false });
    runToPhase(run, MAGMA_PHASE);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    let pending = getZulrahState(zulrah)?.pendingTail ?? null;
    let clip: string | undefined;
    for (let i = 0; i < 40 && !pending; i++) {
      run.engine.advanceTick([tile[0], tile[1]]);
      pending = getZulrahState(zulrah)?.pendingTail ?? null;
      clip = run.engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .flatMap((v) => v.animations.filter((a) => a.actorId === zulrah.id).map((a) => a.clipId))
        .find((id) => id === 'tailLeft' || id === 'tailRight');
    }
    if (!pending) throw new Error('Magma never stared');
    expect(run.world.getPlayer()?.position).toEqual(tile);
    expect(clip).toBe(side);
    expect(pending.landTick - run.world.tick).toBe(ZULRAH_TAIL.stareTicks[side]);
  });

  it('counts the 3x3 around the target as the tail area', () => {
    expect(isInTailArea([10, 10], [10, 10])).toBe(true);
    expect(isInTailArea([11, 9], [10, 10])).toBe(true);
    expect(isInTailArea([12, 10], [10, 10])).toBe(false);
  });
});

describe('Zulrah venom clouds', () => {
  const playerHp = (run: Run) => run.world.getPlayer()?.vitals.hp ?? 0;
  const visualClouds = (run: Run) => {
    const snapshot = run.engine.getEncounterSnapshot();
    return snapshot.kind === 'zulrah' ? snapshot.visuals.clouds : [];
  };

  it.each(ZULRAH_ROTATION_NUMBERS)('opens rotation %i on the captured fill', (rotation) => {
    const opening = ZULRAH_CAPTURE_CLOUD_SEQUENCES.find((s) => s.index === 0);
    if (!opening) throw new Error('No captured opening');
    const run = startRun(6, { zulrahRotation: String(rotation) as '1' | '2' | '3' | '4' });
    runToPhase(run, 1);
    const centers = visualClouds(run)
      .slice()
      .sort((a, b) => a.landTick - b.landTick)
      .map((cloud) => [cloud.center[0], cloud.center[1]]);
    expect(centers).toEqual(opening.barrages.flat().map(cloudCenter));
  });

  it('deals 1-5 a tick to a player standing in one, and nothing with clouds off', () => {
    const damageOver = (mechanics: Partial<MechanicsConfig>) => {
      const run = startRun(6, { infiniteHealth: false, zulrahAttacks: false, ...mechanics });
      const ticks: number[] = [];
      // Through the opening rise and pause until the first clouds have landed and ticked.
      for (let i = 0; i < 40; i++) {
        const before = playerHp(run);
        run.tick();
        ticks.push(before - playerHp(run));
      }
      return ticks;
    };
    const hits = damageOver({}).filter((damage) => damage > 0);
    expect(hits.length).toBeGreaterThan(0);
    for (const damage of hits) {
      expect(damage).toBeGreaterThanOrEqual(1);
      expect(damage).toBeLessThanOrEqual(5);
    }
    expect(damageOver({ zulrahClouds: false }).every((damage) => damage === 0)).toBe(true);
  });

  it('turns to each venom barrage as it spits, and back to attacking the player after', () => {
    const run = startRun(6);
    run.tick();
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const bearings = new Set<number>();
    while (phaseIndexOf(run) === 0) {
      run.tick();
      if (zulrah.actionFacing !== undefined) bearings.add(zulrah.actionFacing);
    }
    // Four fill barrages at different sites: more than one bearing, none of them simply "the player".
    expect(bearings.size).toBeGreaterThan(1);
    // Rotation 1 phase 4 (index 3) spits after its attacks; its first attack drops the bearing.
    runToPhase(run, 3);
    while (zulrah.combat.lastAttackTick === null || zulrah.combat.lastAttackTick < run.world.tick) run.tick();
    expect(zulrah.actionFacing).toBeUndefined();
  });

  it('expires each cloud ZULRAH_CLOUD.durationTicks after it lands', () => {
    const run = startRun(6);
    runToPhase(run, 1);
    const first = visualClouds(run)[0];
    if (!first) throw new Error('No cloud');
    expect(first.expireTick - first.landTick).toBe(ZULRAH_CLOUD.durationTicks);
    while (run.world.tick < first.expireTick) run.tick();
    expect(
      visualClouds(run).some((cloud) => cloud.landTick === first.landTick && cloud.center[0] === first.center[0]),
    ).toBe(false);
  });
});

describe('Zulrah cloud sites', () => {
  const siteIndex = (site: readonly number[]) =>
    ZULRAH_CLOUD_SITES.findIndex((s) => s[0] === site[0] && s[1] === site[1]);
  const covers = (site: Coordinate, tile: Coordinate) =>
    isInCloud(tile, { center: cloudCenter(site), landTick: 0, expireTick: 1 }, 0);

  it('are the captured sites, around the U from the west arm tip, each barrage at most two steps apart', () => {
    expect(ZULRAH_CLOUD_SITES).toEqual(ZULRAH_CAPTURE_CLOUD_SITES);
    const steps = [
      ...ZULRAH_CAPTURE_CLOUD_SEQUENCES.flatMap((s) => s.barrages),
      ...ZULRAH_CAPTURE_EXTRA_PHASE.barrages,
    ].map(([a, b]) => Math.abs(siteIndex(a) - siteIndex(b)));
    expect(steps.filter((step) => step === 1).length).toBeGreaterThan(0);
    expect(steps.filter((step) => step === 2).length).toBeGreaterThan(0);
    expect(steps.every((step) => step === 1 || step === 2)).toBe(true);
  });

  it("repeat rotation 2's captured sequences in capture 4, and its last phase is the captured fill", () => {
    const capture4 = ZULRAH_CAPTURE_CLOUD_SEQUENCES.filter((s) => s.capture === 4);
    expect(capture4.map((s) => s.index)).toEqual([3, 4, 7, 8, 10]);
    for (const { index, barrages } of capture4) {
      const capture2 = ZULRAH_CAPTURE_CLOUD_SEQUENCES.find((s) => s.capture === 2 && s.index === index);
      expect(barrages, `phase ${index}`).toEqual(index === 10 ? ZULRAH_CLOUD_FILL : capture2?.barrages);
    }
    const orbs4 = ZULRAH_CAPTURE_SNAKELING_SEQUENCES.filter((s) => s.capture === 4 && !s.partial);
    expect(orbs4.map((s) => s.index)).toEqual([4, 7]);
    for (const { index, sites } of orbs4)
      expect(sites).toEqual(
        ZULRAH_CAPTURE_SNAKELING_SEQUENCES.find((s) => s.capture === 2 && s.index === index)?.sites,
      );
    expect(ZULRAH_CLOUD_SEQUENCES[2]?.[10]).toBe(ZULRAH_CLOUD_FILL);
  });

  it('fill without covering the arm tips', () => {
    const tips: Coordinate[] = [
      [24, 70],
      [32, 70],
    ];
    for (const site of ZULRAH_CLOUD_FILL.flat())
      for (const tip of tips) expect(covers(site, tip), `${site}`).toBe(false);
    // The fill never uses the east arm's tip site, the one that would cover (32, 70).
    expect(covers([32, 69], [32, 70])).toBe(true);
  });

  it('use the captured sequence, then the fill for the opening and each last phase, else none', () => {
    for (const { rotation, index, barrages, partial } of ZULRAH_CAPTURE_CLOUD_SEQUENCES) {
      const sequence = zulrahCloudSequence(index === 0 ? ZULRAH_OPENING_POSITION : { rotation, index });
      expect(partial ? sequence?.slice(0, barrages.length) : sequence).toEqual(barrages);
    }
    for (const rotation of ZULRAH_ROTATION_NUMBERS) {
      const phases = ZULRAH_ROTATIONS[rotation];
      expect(zulrahCloudSequence({ rotation, index: phases.length - 1 })).toEqual(ZULRAH_CLOUD_FILL);
      phases.forEach((phase, index) => {
        const sequence = zulrahCloudSequence(index === 0 ? ZULRAH_OPENING_POSITION : { rotation, index });
        const barrages = [...(phase.before ?? []), ...(phase.after ?? [])].filter((s) => s === 'cloud').length;
        // Each sequence covers its phase's barrages exactly.
        if (sequence) expect(sequence, `rotation ${rotation} phase ${index}`).toHaveLength(barrages);
      });
    }
    // Rotation 1's blue south and jad west, like rotation 2's, stay on the fallback until captured.
    expect(zulrahCloudSequence({ rotation: 1, index: 7 })).toBeNull();
    expect(zulrahCloudSequence({ rotation: 1, index: 8 })).toBeNull();
  });

  it('fall back to a random pair at most two steps apart on the U, either orb first, the same for the same seed', () => {
    const draw = (seed: number) => {
      const random = mulberry32(seed);
      return Array.from({ length: 400 }, () => randomCloudBarrage(random));
    };
    const barrages = draw(7);
    expect(draw(7)).toEqual(barrages);
    expect(draw(8)).not.toEqual(barrages);
    const pairs = new Set<string>();
    let westFirst = 0;
    for (const [a, b] of barrages) {
      expect(siteIndex(a)).toBeGreaterThanOrEqual(0);
      expect(siteIndex(b)).toBeGreaterThanOrEqual(0);
      expect([1, 2]).toContain(Math.abs(siteIndex(a) - siteIndex(b)));
      pairs.add(`${Math.min(siteIndex(a), siteIndex(b))}-${Math.max(siteIndex(a), siteIndex(b))}`);
      if (siteIndex(a) < siteIndex(b)) westFirst += 1;
    }
    // The 8 neighboring pairs and the 7 one site apart.
    expect(pairs.size).toBe(15);
    expect(westFirst).toBeGreaterThan(0);
    expect(westFirst).toBeLessThan(barrages.length);
  });

  it('fall back the same way in the same seeded run (rotation 1, phase 3)', () => {
    const barrages = (seed: number) => {
      const run = startRun(seed);
      runToPhase(run, 4);
      const snapshot = run.engine.getEncounterSnapshot();
      return snapshot.kind === 'zulrah' ? snapshot.visuals.clouds.map((c) => c.center) : [];
    };
    const first = barrages(21);
    expect(first.length).toBeGreaterThan(0);
    expect(barrages(21)).toEqual(first);
  });
});

describe('ZulrahSceneObjectController', () => {
  it('draws one 3x3 cloud LOC per landed cloud, placed by its south-west tile', () => {
    const controller = new ZulrahSceneObjectController();
    const specs = controller.update({
      state: {
        currentTick: 10,
        encounter: {
          kind: 'zulrah',
          state: {} as never,
          visuals: {
            clouds: [
              { center: [26, 62], landTick: 8, expireTick: 38 },
              { center: [29, 61], landTick: 12, expireTick: 42 },
            ],
          },
        },
      },
    } as never);
    expect(specs.map((spec) => spec.id)).toEqual(['zulrah-cloud-26-62-8']);
    expect(specs[0]?.data).toMatchObject({ locId: ZULRAH_CLOUD_LOC_ID, localX: 25, localY: 61 });
    // A volume clear of the island's floor, so no depth bias (floorDepthBias.cache.test.ts).
    expect(specs[0]?.classification).toBe('sceneMesh');
    expect(specs[0]?.style).toBeUndefined();
  });
});

describe('Zulrah island across two map squares', () => {
  const originalArena = getArenaConfig();
  const originalFallback = getArenaAllowUnboundedFallback();
  afterEach(() => {
    clearResolvedArenaConfigs();
    setArenaConfig(originalArena, originalFallback);
  });

  /** As the app does once the cache resolves the arena: store it for the kind, then reapply. */
  function installIsland(run?: Run): void {
    const walkableTiles = zulrahIslandTiles();
    const config = { bounds: getBoundsFromRegion(walkableTiles), walkableTiles, collisionMap: null };
    setResolvedArenaConfig('zulrah', config);
    if (run) run.engine.reapplyArenaConfig();
    else setArenaConfig(config);
  }

  it("uses the island, not the global default (Yama's arena once the cache loads), before its own bake", () => {
    const previousDefault = getDefaultArenaConfig();
    const yamaLike = new Set(['32,30', '32,31']);
    setDefaultArenaConfig({ bounds: getBoundsFromRegion(yamaLike), walkableTiles: yamaLike, collisionMap: null });
    try {
      const run = startRun(6);
      expect(run.encounter.getArenaConfig().walkableTiles).toEqual(zulrahIslandTiles());
      expect(getArenaConfig().walkableTiles).toEqual(zulrahIslandTiles());
      expect(isWalkableTile(...ZULRAH_PLAYER_START)).toBe(true);
      expect(isWalkableTile(32, 30)).toBe(false);
      // The start tile is on it, and the pillars and the water are not.
      expect(isWalkableTile(25, 63)).toBe(false);
      expect(isWalkableTile(28, 64)).toBe(false);
    } finally {
      setDefaultArenaConfig(previousDefault);
    }
  });

  it('walks a halberd from the base round a pillar and up an arm to hit the middle form', () => {
    const run = startRun(6, { zulrahAttacks: false, zulrahClouds: false });
    installIsland(run);
    const front: Coordinate = [28, 62];
    run.engine.setEquipment({ weapon: 29796 }); // Noxious halberd
    // Weapon reach comes from the cache's item params, which unit tests do not load: set the halberd's 2.
    const player = run.world.getPlayer();
    if (!player) throw new Error('No player');
    player.equipmentStats = { ...player.equipmentStats, attackRange: 2 };
    for (let i = 0; i < 20; i++) run.engine.advanceTick(front);
    expect(player.position).toEqual(front);
    run.engine.setAttackTarget(ZULRAH_ACTOR_ID);
    let attackedFrom: Coordinate | null = null;
    for (let i = 0; i < 10 && !attackedFrom; i++) {
      run.engine.advanceTick([player.position[0], player.position[1]]);
      const attacked = run.engine
        .getLastTickEvents()
        .some((event) => event.type === 'attack_started' && event.sourceId === player.id);
      if (attacked) attackedFrom = [player.position[0], player.position[1]];
    }
    // The base's front row (y 62) is 3 tiles from the footprint (y 65-69), and y 63 between the pillars
    // is not walkable, so only the arms' inner columns (x 24 and 32, from y 63) are in a halberd's reach.
    expect(attackedFrom).not.toBeNull();
    expect([24, 32]).toContain(attackedFrom?.[0]);
    expect(attackedFrom?.[1]).toBeGreaterThanOrEqual(63);
  });

  it('lets the player walk up an arm to its tip', () => {
    const run = startRun(6, { zulrahAttacks: false, zulrahClouds: false });
    installIsland(run);
    const tip: Coordinate = [23, 69];
    for (let i = 0; i < 20; i++) run.engine.advanceTick(tip);
    expect(run.world.getPlayer()?.position).toEqual(tip);
  });

  it('gives a player time to run from the start tile to the east tip before the fill reaches it', () => {
    const run = startRun(6, { infiniteHealth: false, zulrahAttacks: false });
    installIsland(run);
    const tip: Coordinate = [33, 69];
    const before = run.world.getPlayer()?.vitals.hp;
    for (let i = 0; i < 30; i++) run.engine.advanceTick(tip);
    expect(run.world.getPlayer()?.position).toEqual(tip);
    expect(run.world.getPlayer()?.vitals.hp).toBe(before);
  });

  it('spares a player on an arm tip from the clouds', () => {
    const run = startRun(6, { infiniteHealth: false, zulrahAttacks: false });
    installIsland(run);
    const tip: Coordinate = [33, 69];
    for (let i = 0; i < 12; i++) run.engine.advanceTick(tip);
    expect(run.world.getPlayer()?.position).toEqual(tip);
    const before = run.world.getPlayer()?.vitals.hp;
    for (let i = 0; i < 20; i++) run.engine.advanceTick(tip);
    expect(run.world.getPlayer()?.vitals.hp).toBe(before);
  });
});

describe('Zulrah snakelings', () => {
  const snakelings = (run: Run) => run.world.getNpcs().filter((npc) => snakelingDefinition.isActor(npc) && npc.alive);

  /** Rotation 4 phase 2 opens on 4 snakeling orbs. */
  function runToFirstSnakelings(seed: number, mechanics: Partial<MechanicsConfig> = {}): Run {
    const run = startRun(seed, { zulrahRotation: '4', zulrahClouds: false, ...mechanics });
    runToPhase(run, 1);
    for (let i = 0; i < 40 && snakelings(run).length < 4; i++) run.tick();
    return run;
  }

  it('spits 4 orbs that land as snakelings on 4 different sites (an uncaptured phase)', () => {
    expect(zulrahSnakelingSequence({ rotation: 4, index: 1 })).toBeNull();
    for (let seed = 8; seed < 14; seed++) {
      const run = startRun(seed, { zulrahRotation: '4', zulrahClouds: false });
      runToPhase(run, 1);
      // Each one's tile as it lands, before it moves.
      const landed = new Map<string, Coordinate>();
      for (let i = 0; i < 40 && landed.size < 4; i++) {
        run.tick();
        for (const s of snakelings(run)) if (!landed.has(s.id)) landed.set(s.id, [s.position[0], s.position[1]]);
      }
      const spawned = snakelings(run);
      expect(spawned).toHaveLength(4);
      for (const snakeling of spawned) {
        expect(ZULRAH_SNAKELING_SITES).toContainEqual(landed.get(snakeling.id));
        expect([SNAKELING_MELEE_NPC_ID, SNAKELING_MAGIC_NPC_ID]).toContain(snakeling.npcTypeId);
        expect(snakeling.vitals).toEqual({ hp: 1, maxHp: 1 });
      }
      expect(new Set([...landed.values()].map(String)).size, `seed ${seed}`).toBe(4);
    }
  });

  it("lands only on the nine cloud sites' centers, as every captured orb did", () => {
    expect(ZULRAH_SNAKELING_SITES).toEqual(ZULRAH_CLOUD_SITES.map(cloudCenter));
    for (const { sites } of ZULRAH_CAPTURE_SNAKELING_SEQUENCES)
      for (const site of sites) expect(ZULRAH_SNAKELING_SITES).toContainEqual(site);
  });

  it('use the captured sequence of each fully captured phase, and no site twice in one', () => {
    for (const { rotation, index, sites, partial } of ZULRAH_CAPTURE_SNAKELING_SEQUENCES) {
      const sequence = zulrahSnakelingSequence({ rotation, index });
      if (partial) {
        // Rotation 3 phase 2's earlier round agrees with its full capture; rotation 4 phase 3 stays on the fallback.
        if (sequence) expect(sequence.slice(-sites.length)).toEqual(sites);
        continue;
      }
      expect(sequence, `rotation ${rotation} phase ${index}`).toEqual(sites);
      expect(new Set(sites.map(String)).size).toBe(sites.length);
    }
    expect(zulrahSnakelingSequence({ rotation: 4, index: 3 })).toBeNull();
    for (const rotation of ZULRAH_ROTATION_NUMBERS) {
      ZULRAH_ROTATIONS[rotation].forEach((phase, index) => {
        const orbs = [...(phase.before ?? []), ...(phase.after ?? [])].filter((s) => s === 'snakeling').length;
        const sequence = zulrahSnakelingSequence({ rotation, index });
        if (sequence) expect(sequence, `rotation ${rotation} phase ${index}`).toHaveLength(orbs);
      });
    }
  });

  it('falls back to a seeded random site the phase has not used yet', () => {
    const draw = (seed: number) => {
      const random = mulberry32(seed);
      const used: Coordinate[] = [];
      for (let i = 0; i < ZULRAH_SNAKELING_SITES.length; i++) used.push(randomSnakelingSite(random, used));
      return used;
    };
    const sites = draw(3);
    expect(draw(3)).toEqual(sites);
    expect(draw(4)).not.toEqual(sites);
    expect(new Set(sites.map(String)).size).toBe(ZULRAH_SNAKELING_SITES.length);
  });

  it('walks a snakeling off (33, 70), a site the island leaves out, as in the capture', () => {
    expect(zulrahIslandTiles().has('33,70')).toBe(false);
    const run = startRun(8, { zulrahRotation: '4', zulrahClouds: false, zulrahAttacks: false });
    runToPhase(run, 6); // Green south: its last orb lands on (33, 70).
    let snakeling: NpcActor | undefined;
    for (let i = 0; i < 60 && !snakeling; i++) {
      run.tick();
      snakeling = snakelings(run).find((s) => s.position[0] === 33 && s.position[1] === 70);
    }
    if (!snakeling) throw new Error('No snakeling on (33, 70)');
    for (let i = 0; i < 10; i++) run.tick();
    expect(snakeling.position).not.toEqual([33, 70]);
  });

  it('draws both styles across runs', () => {
    const types = new Set<number>();
    for (let seed = 20; seed < 26; seed++)
      for (const s of snakelings(runToFirstSnakelings(seed))) types.add(s.npcTypeId);
    expect(types).toEqual(new Set([SNAKELING_MELEE_NPC_ID, SNAKELING_MAGIC_NPC_ID]));
  });

  it('attacks the player', () => {
    const run = runToFirstSnakelings(8);
    for (let i = 0; i < 15; i++) run.tick();
    expect(snakelings(run).some((s) => s.combat.lastAttackTick !== null)).toBe(true);
  });

  const diedThisTick = (run: Run, id: string) =>
    run.engine.getLastTickEvents().some((event) => event.type === 'actor_died' && event.actorId === id);

  /** Ticks until `npc` leaves the world, returning the tick it went. */
  function tickUntilRemoved(run: Run, id: string, limit = 40): number {
    for (let i = 0; i < limit && run.world.getNpc(id); i++) run.tick();
    if (run.world.getNpc(id)) throw new Error(`${id} was never removed`);
    return run.world.tick;
  }

  it('dies off the most common captured lifetime after it appears, as a death, not a vanish', () => {
    const lifetimes = ZULRAH_CAPTURE_SNAKELING_DEATHS.map((d) => d.death - d.appears);
    expect(Math.min(...lifetimes)).toBe(50);
    expect(Math.max(...lifetimes)).toBe(53);
    expect(lifetimes.filter((l) => l === SNAKELING.lifetimeTicks)).toHaveLength(lifetimes.length / 2);
    for (const d of ZULRAH_CAPTURE_SNAKELING_DEATHS) expect(d.removed - d.death).toBe(2);
    const run = runToFirstSnakelings(8);
    const first = snakelings(run)[0];
    if (!first?.spawnTick) throw new Error('No snakeling');
    const deathTick = first.spawnTick + SNAKELING.lifetimeTicks;
    while (run.world.tick < deathTick - 1) run.tick();
    expect(first.alive).toBe(true);
    run.tick();
    expect(run.world.getNpc(first.id)).toBe(first);
    expect(first.alive).toBe(false);
    expect(first.death?.status).toBe('started');
    expect(diedThisTick(run, first.id)).toBe(true);
    expect(first.combat.animations.death).toBe(SNAKELING_SEQS.death);
  });

  it('is removed after dying off just as a killed snakeling is', () => {
    const lifetime = SNAKELING.lifetimeTicks;
    const expiry = runToFirstSnakelings(8);
    const expiring = snakelings(expiry)[0];
    if (!expiring?.spawnTick) throw new Error('No snakeling');
    const expiryDeath = expiring.spawnTick + lifetime;
    while (expiry.world.tick < expiryDeath) expiry.tick();
    expect(diedThisTick(expiry, expiring.id)).toBe(true);
    const expiryRemoval = tickUntilRemoved(expiry, expiring.id) - expiryDeath;

    const kill = runToFirstSnakelings(8);
    const killed = snakelings(kill)[0];
    if (!killed) throw new Error('No snakeling');
    enqueueEnginePendingHit(kill.engine, {
      sourceId: 'player',
      targetId: killed.id,
      style: 'range',
      attackKind: 'range_arrow',
      launchTick: kill.world.tick,
      impactTick: kill.world.tick + 1,
      rolledDamage: 1,
      accuracySucceeded: true,
    });
    kill.tick();
    expect(diedThisTick(kill, killed.id)).toBe(true);
    const killTick = kill.world.tick;
    const killRemoval = tickUntilRemoved(kill, killed.id) - killTick;
    expect(expiryRemoval).toBe(killRemoval);
  });

  it('neither attacks nor can be attacked while it dies off', () => {
    const run = runToFirstSnakelings(8);
    const first = snakelings(run)[0];
    if (!first?.spawnTick) throw new Error('No snakeling');
    while (run.world.tick < first.spawnTick + SNAKELING.lifetimeTicks) run.tick();
    expect(first.alive).toBe(false);
    const lastAttack = first.combat.lastAttackTick;
    expect(canReceiveNewAttack(first)).toBe(false);
    for (let i = 0; i < 5 && run.world.getNpc(first.id); i++) {
      run.engine.setAttackTarget(first.id);
      run.tick();
      expect(first.combat.lastAttackTick).toBe(lastAttack);
      expect(
        run.engine.getLastTickEvents().some((event) => event.type === 'attack_started' && event.targetId === first.id),
      ).toBe(false);
    }
  });

  describe('recoil', () => {
    const recoils = (run: Run) =>
      (
        run.engine['damageHistory'] as { tick: number; source: string; targetId: string; effectiveDamage: number }[]
      ).filter((entry) => entry.source === 'PlayerAttack' && entry.targetId.startsWith('zulrah-snakeling-'));

    it.each([
      ['Ring of recoil', 2550],
      ['Ring of suffering (ri)', 20657],
    ])('kills a snakeling that hits a player wearing a %s, the tick after its hit lands', (_name, ring) => {
      const run = runToFirstSnakelings(8);
      run.world.getPlayer()!.equipment.ring = ring;
      for (let i = 0; i < 20 && recoils(run).length === 0; i++) run.tick();
      const [recoil] = recoils(run);
      expect(recoil).toMatchObject({ effectiveDamage: 1 });
      const snakeling = run.world.getNpc(recoil!.targetId);
      if (!snakeling || !snakelingDefinition.isActor(snakeling)) throw new Error('No snakeling');
      expect(snakeling.alive).toBe(false);
      // Melee lands on its attack tick, the magic bolt a tick later; the recoil a tick after either.
      const landed = (snakeling.combat.lastAttackTick ?? -1) + (snakeling.state.style === 'magic' ? 1 : 0);
      expect(recoil!.tick).toBe(landed + RECOIL_DELAY_TICKS);
    });

    it('reflects nothing off an uncharged ring of suffering', () => {
      const run = runToFirstSnakelings(8);
      run.world.getPlayer()!.equipment.ring = 19710; // Ring of suffering (i)
      for (let i = 0; i < 20; i++) run.tick();
      expect(recoils(run)).toHaveLength(0);
    });
  });

  it('faces each orb as it spits it, not the player', () => {
    const run = startRun(8, { zulrahRotation: '4', zulrahClouds: false });
    runToPhase(run, 1);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const center = (tile: readonly number[]) => [tile[0] + 0.5, tile[1] + 0.5];
    let checked = 0;
    for (let i = 0; i < 40 && checked < 4; i++) {
      run.tick();
      for (const event of run.engine.getLastTickEvents()) {
        if (event.type !== 'encounter_visual') continue;
        const orb = (
          event as { projectiles?: { spotAnimId: number; target: { position: number[] } }[] }
        ).projectiles?.find((p) => p.spotAnimId === ZULRAH_SNAKELING_ORB_SPOTANIM_ID);
        if (!orb) continue;
        const [tx, ty] = center(orb.target.position);
        const dx = tx - (zulrah.position[0] + zulrah.size / 2);
        const dy = ty - (zulrah.position[1] + zulrah.size / 2);
        const expected = (Math.round((Math.atan2(-dx, -dy) * 1024) / Math.PI) + 2048) % 2048;
        const diff = Math.abs((zulrah.actionFacing ?? -9999) - expected) % 2048;
        expect(Math.min(diff, 2048 - diff)).toBeLessThanOrEqual(2);
        checked += 1;
      }
    }
    expect(checked).toBe(4);
  });

  it('spawns none with snakelings off', () => {
    const run = runToFirstSnakelings(8, { zulrahSnakelings: false });
    expect(snakelings(run)).toHaveLength(0);
  });

  it('kills every snakeling when Zulrah dies', () => {
    const run = runToFirstSnakelings(8);
    expect(snakelings(run).length).toBeGreaterThan(0);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    while (!canInitiateAttackOnNpc(zulrah, run.world.tick)) run.tick();
    zulrah.vitals.hp = 1;
    enqueueEnginePendingHit(run.engine, {
      sourceId: 'player',
      targetId: zulrah.id,
      style: 'melee',
      attackKind: 'melee_stab',
      launchTick: run.world.tick,
      impactTick: run.world.tick + 1,
      rolledDamage: 5,
      accuracySucceeded: true,
    });
    for (let i = 0; i < 4; i++) run.tick();
    expect(snakelings(run)).toHaveLength(0);
  });
});

describe('Zulrah venom', () => {
  const poisonVarp = (run: Run) => run.world.getPlayer()?.poisonState.poisonVarp ?? 0;
  const envenomed = (run: Run) => poisonVarp(run) >= VENOM_THRESHOLD;

  /** Rotation 1 with clouds off, run until the player is envenomed or `limit` ticks pass. */
  function runUntilEnvenomed(run: Run, limit = 400): boolean {
    for (let i = 0; i < limit; i++) {
      if (envenomed(run)) return true;
      run.tick();
    }
    return envenomed(run);
  }

  it("envenoms the player through Zulrah's attacks", () => {
    const run = startRun(9, { zulrahClouds: false, zulrahSnakelings: false });
    expect(runUntilEnvenomed(run)).toBe(true);
  });

  it('envenoms on every Zulrah attack that does not miss, and never on a miss', () => {
    // Wiki, Zulrah/Strategies: "will envenom the player unless they miss, even if blocked by a
    // protection prayer". Read off the queued hits, before any lands.
    const run = startRun(9, { zulrahClouds: false, zulrahSnakelings: false });
    const seen = { accurate: 0, missed: 0 };
    for (let i = 0; i < 400 && (seen.accurate === 0 || seen.missed === 0); i++) {
      run.tick();
      for (const hit of run.world.pendingHits) {
        if (hit.sourceId !== ZULRAH_ACTOR_ID) continue;
        expect(hit.applyPoison === VENOM_THRESHOLD, `hit at ${hit.impactTick}`).toBe(hit.accuracySucceeded);
        seen[hit.accuracySucceeded ? 'accurate' : 'missed'] += 1;
      }
    }
    expect(seen.accurate).toBeGreaterThan(0);
    expect(seen.missed).toBeGreaterThan(0);
  });

  it('never envenoms with venom off', () => {
    const run = startRun(9, { zulrahClouds: false, zulrahVenom: false });
    expect(runUntilEnvenomed(run)).toBe(false);
  });

  it('never envenoms a player wearing a serpentine helm or a recolor', () => {
    for (const head of [12931, 13197, 13199]) {
      const run = startRun(9, { zulrahClouds: false });
      run.engine.setEquipment({ head });
      expect(runUntilEnvenomed(run), `head ${head}`).toBe(false);
    }
  });

  it('is cured by an anti-venom+ dose, which then holds venom off', () => {
    const run = startRun(9, { zulrahClouds: false, zulrahSnakelings: false });
    expect(runUntilEnvenomed(run)).toBe(true);
    run.engine.setInventory(parseInventoryFromSetup([{ id: 12913 }]));
    run.engine.queueItemAction(0);
    for (let i = 0; i < 3; i++) run.tick();
    expect(poisonVarp(run)).toBeLessThan(0);
    expect(run.world.getPlayer()?.inventory[0]?.id).toBe(12915); // Anti-venom+(3)
  });
});

describe.each([
  { rotation: 3, capture: 'zulrah-packet-data-1.txt', jad: ZULRAH_CAPTURE_JAD_PROJECTILES },
  { rotation: 2, capture: 'zulrah-packet-data-2.txt', jad: ZULRAH_CAPTURE_2_JAD_PROJECTILES },
  { rotation: 4, capture: 'zulrah-packet-data-3.txt', jad: ZULRAH_CAPTURE_3_JAD_PROJECTILES },
] as const)('Zulrah rotation $rotation against private gameplay capture $capture', ({ rotation, jad }) => {
  type Action = 'attack' | 'cloud' | 'snakeling';
  type TickRecord = {
    readonly tick: number;
    readonly phaseInRotation: number;
    readonly clips: readonly string[];
    readonly projectiles: readonly NpcProjectileCue[];
    readonly action: Action | null;
    readonly attackStyle: string;
    readonly emerged: boolean;
    readonly tailStart: 'tailLeft' | 'tailRight' | null;
    readonly tailHit: boolean;
    readonly position: Coordinate;
    readonly actionFacing: number | undefined;
    readonly targetId: string | null;
    readonly newClouds: readonly { center: readonly [number, number]; landTick: number; expireTick: number }[];
    readonly newSnakelings: readonly { tile: Coordinate; spawnTick: number }[];
  };

  const ZULRAH_PROJECTILE_IDS = new Set<number>(Object.values(ZULRAH_CAPTURE_PROJECTILES));

  function actionOf(projectiles: readonly NpcProjectileCue[]): Action | null {
    if (projectiles.length === 0) return null;
    if (projectiles.some((p) => p.target.kind === 'actor')) return 'attack';
    return projectiles.length === ZULRAH_CLOUD.perBarrage ? 'cloud' : 'snakeling';
  }

  /** A run pinned to the capture's rotation, recorded tick by tick. */
  function recordRotation(ticks = 760): TickRecord[] {
    const run = startRun(11, { zulrahRotation: String(rotation) as '2' | '3' | '4' });
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const seenClouds = new Set<string>();
    const seenSnakelings = new Set<string>();
    const records: TickRecord[] = [];
    for (let i = 0; i < ticks; i++) {
      const hadTail = getZulrahState(zulrah)?.pendingTail ?? null;
      run.tick();
      const tick = run.world.tick;
      const visuals = run.engine.getLastTickEvents().filter(isEncounterVisualEvent);
      const projectiles = visuals.flatMap((v) => v.projectiles.filter((p) => ZULRAH_PROJECTILE_IDS.has(p.spotAnimId)));
      const snapshot = run.engine.getEncounterSnapshot();
      const clouds = snapshot.kind === 'zulrah' ? snapshot.visuals.clouds : [];
      const newClouds = clouds.filter((cloud) => {
        const key = `${cloud.center}:${cloud.landTick}`;
        if (seenClouds.has(key)) return false;
        seenClouds.add(key);
        return true;
      });
      const newSnakelings = run.world
        .getNpcs()
        .filter((npc) => snakelingDefinition.isActor(npc) && !seenSnakelings.has(npc.id))
        .map((npc) => {
          seenSnakelings.add(npc.id);
          return { tile: [npc.position[0], npc.position[1]] as Coordinate, spawnTick: npc.spawnTick ?? -1 };
        });
      const clips = visuals.flatMap((v) =>
        v.animations.filter((a) => a.actorId === ZULRAH_ACTOR_ID).map((a) => a.clipId),
      );
      records.push({
        tick,
        phaseInRotation: stateOf(run).phaseInRotation,
        clips,
        projectiles,
        action: actionOf(projectiles),
        attackStyle: zulrah.combat.attackStyle,
        emerged: zulrah.spawnTick === tick && tick > 1,
        tailStart: clips.includes('tailLeft') ? 'tailLeft' : clips.includes('tailRight') ? 'tailRight' : null,
        tailHit: hadTail !== null && getZulrahState(zulrah)?.pendingTail === null,
        position: [zulrah.position[0], zulrah.position[1]],
        actionFacing: zulrah.actionFacing,
        targetId: zulrah.combat.targetId,
        newClouds,
        newSnakelings,
      });
    }
    return records;
  }

  let records: TickRecord[] = [];
  let sinks: number[] = [];
  let emerges: number[] = [];
  beforeAll(() => {
    records = recordRotation();
    sinks = records.filter((r) => r.clips.includes('dive')).map((r) => r.tick);
    emerges = records.filter((r) => r.emerged).map((r) => r.tick);
  });
  const at = (tick: number) => records.find((r) => r.tick === tick);
  const nextSinkAfter = (tick: number) => sinks.find((sink) => sink > tick);
  /** The one value every capture case agrees on. */
  const single = (values: readonly number[]) => {
    const unique = [...new Set(values)];
    if (unique.length !== 1) throw new Error(`Capture cases disagree: ${values}`);
    return unique[0] as number;
  };
  /** The most common capture offset, for facts with an outlier. */
  const usual = (values: readonly number[]) => {
    const counts = new Map<number, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] as number;
  };
  const SINK_TO_EMERGE = single(ZULRAH_CAPTURE_FORM_CHANGES.map((c) => c.emerge - c.sink));
  const EMERGE_TO_FIRST = usual(
    ZULRAH_CAPTURE_FORM_CHANGES.flatMap((c) => (c.firstAction === null ? [] : [c.firstAction - c.emerge])),
  );
  const DEFERRED_SNAKELING = single(
    ZULRAH_CAPTURE_DEFERRED.filter((d) => d.kind === 'snakeling').map((d) => d.appears - d.launch),
  );
  const DEFERRED_CLOUD = single(
    ZULRAH_CAPTURE_DEFERRED.filter((d) => d.kind === 'cloud').map((d) => d.appears - d.launch),
  );
  const SNAKELING_LANDS = single(ZULRAH_CAPTURE_SNAKELING_ORBS.map((orb) => orb.lands - orb.launch));

  it('runs through every phase of the rotation and into the next', () => {
    expect(emerges.length).toBeGreaterThanOrEqual(ZULRAH_ROTATIONS[rotation].length);
  });

  it('slams on the captured tick for each side, and stares again the captured ticks after a slam', () => {
    const stareTicks = (side: 'tailLeft' | 'tailRight') =>
      single(ZULRAH_CAPTURE_TAILS.filter((t) => t.side === side).map((t) => t.lands - t.stare));
    const restartTicks = single(
      ZULRAH_CAPTURE_TAILS.flatMap((tail, i) => {
        const next = ZULRAH_CAPTURE_TAILS[i + 1];
        return i % 2 === 0 && next ? [next.stare - tail.lands] : [];
      }),
    );
    const starts = records.filter((r) => r.tailStart !== null);
    expect(starts.length).toBeGreaterThanOrEqual(2);
    let restarts = 0;
    for (const start of starts) {
      const slam = records.find((r) => r.tick > start.tick && r.tailHit);
      if (!start.tailStart || !slam) throw new Error(`No slam after the stare at t${start.tick}`);
      expect(slam.tick - start.tick, `${start.tailStart} t${start.tick}`).toBe(stareTicks(start.tailStart));
      const next = starts.find((r) => r.tick > start.tick);
      if (next && next.tick < (nextSinkAfter(start.tick) ?? Number.POSITIVE_INFINITY)) {
        restarts += 1;
        expect(next.tick - slam.tick, `stare after t${slam.tick}`).toBe(restartTicks);
      }
    }
    expect(restarts).toBeGreaterThan(0);
  });

  it('launches the captured projectile for each kind of turn, on the captured flight', () => {
    expect([ZULRAH_RANGED_SPOTANIM_ID, ZULRAH_MAGIC_SPOTANIM_ID]).toEqual([
      ZULRAH_CAPTURE_PROJECTILES.ranged,
      ZULRAH_CAPTURE_PROJECTILES.magic,
    ]);
    expect([ZULRAH_CLOUD_ORB_SPOTANIM_ID, ZULRAH_SNAKELING_ORB_SPOTANIM_ID]).toEqual([
      ZULRAH_CAPTURE_PROJECTILES.cloudOrb,
      ZULRAH_CAPTURE_PROJECTILES.snakelingOrb,
    ]);
    const flight = (p: NpcProjectileCue) => ({ startCycle: p.startDelayCycles, endCycle: p.endDelayCycles });
    const seen = new Set<Action>();
    for (const record of records) {
      if (record.action === null) continue;
      seen.add(record.action);
      switch (record.action) {
        case 'attack':
          for (const p of record.projectiles) {
            expect(p.spotAnimId, `t${record.tick}`).toBe(
              record.attackStyle === 'magic' ? ZULRAH_CAPTURE_PROJECTILES.magic : ZULRAH_CAPTURE_PROJECTILES.ranged,
            );
            expect(flight(p)).toEqual(ZULRAH_CAPTURE_FLIGHTS.attack);
          }
          break;
        case 'cloud':
          expect(record.projectiles.map((p) => p.spotAnimId)).toEqual(
            [1, 2].map(() => ZULRAH_CAPTURE_PROJECTILES.cloudOrb),
          );
          expect(record.projectiles.map(flight)).toEqual(ZULRAH_CAPTURE_FLIGHTS.cloudOrbs);
          break;
        case 'snakeling':
          expect(record.projectiles.map((p) => p.spotAnimId)).toEqual([ZULRAH_CAPTURE_PROJECTILES.snakelingOrb]);
          expect(record.projectiles.map(flight)).toEqual([ZULRAH_CAPTURE_FLIGHTS.snakelingOrb]);
          break;
      }
    }
    expect(seen).toEqual(new Set(['attack', 'cloud', 'snakeling']));
  });

  it('lands an attack on the player 3 ticks after it, as in the capture', () => {
    const { launch, hit } = ZULRAH_CAPTURE_ATTACK_HIT;
    expect(npcHitDelayFromEndTime(ZULRAH_CAPTURE_FLIGHTS.attack.endCycle)).toBe(hit - launch);
  });

  it('emerges the captured ticks after it sinks, and first acts the captured ticks after that', () => {
    expect(sinks.length).toBeGreaterThanOrEqual(11);
    // An emerge too near the recording's end to see its first turn is left out.
    for (const emerge of emerges.filter((e) => e < (records.at(-1)?.tick ?? 0) - 10)) {
      const sink = [...sinks].reverse().find((s) => s < emerge);
      expect(emerge - (sink ?? -1), `emerge t${emerge}`).toBe(SINK_TO_EMERGE);
      const first = records.find((r) => r.tick > emerge && r.clips.some((clip) => clip !== 'dive'));
      expect((first?.tick ?? -1) - emerge, `emerge t${emerge}`).toBe(EMERGE_TO_FIRST);
    }
  });

  it('dives on the captured tick after each kind of last turn', () => {
    const expected = new Map(
      (['attack', 'cloud', 'snakeling', 'tailHit'] as const).map((kind) => [
        kind,
        single(ZULRAH_CAPTURE_DIVES.filter((d) => d.after === kind).map((d) => d.dive - d.tick)),
      ]),
    );
    const kinds = new Set<string>();
    for (const sink of sinks) {
      const last = [...records].reverse().find((r) => r.tick < sink && (r.action !== null || r.tailHit));
      if (!last) throw new Error(`Nothing before the dive at t${sink}`);
      const kind = last.tailHit ? 'tailHit' : (last.action as Action);
      kinds.add(kind);
      expect(sink - last.tick, `${kind} t${last.tick}, dive t${sink}`).toBe(expected.get(kind));
    }
    // A tail phase ends on its last slam unless specials follow it (rotation 4's has 2 barrages after).
    const tailEnds = ZULRAH_ROTATIONS[rotation].some((p) => p.mode === 'tail' && !p.after?.length);
    expect(kinds).toEqual(new Set([...expected.keys()].filter((kind) => tailEnds || kind !== 'tailHit')));
  });

  it('puts Zulrah on the captured spot tiles', () => {
    expect(ZULRAH_SPOTS).toEqual(ZULRAH_CAPTURE_SPOTS);
    for (const change of ZULRAH_CAPTURE_FORM_CHANGES) expect(Object.values(ZULRAH_SPOTS)).toContainEqual(change.to);
    for (const emerge of emerges) expect(Object.values(ZULRAH_SPOTS)).toContainEqual(at(emerge)?.position);
  });

  it('surfaces facing the captured tile, then faces the player, the first cloud or the orb tile as it acts', () => {
    expect(ZULRAH_CAPTURE_CLOUD_BARRAGE.facing).toEqual([
      ZULRAH_CAPTURE_CLOUD_BARRAGE.orbs[0].target[0] + ZULRAH_CLOUD.radius,
      ZULRAH_CAPTURE_CLOUD_BARRAGE.orbs[0].target[1] + ZULRAH_CLOUD.radius,
    ]);
    expect(ZULRAH_CAPTURE_SNAKELING_FACING.facing).toEqual(ZULRAH_CAPTURE_SNAKELING_FACING.target);
    const footprint = (record: TickRecord) => ({ position: record.position, size: 5 });
    for (const emerge of emerges) {
      const record = at(emerge);
      if (!record) throw new Error(`No record at t${emerge}`);
      expect(record.actionFacing, `emerge t${emerge}`).toBe(
        bearing(footprint(record), ZULRAH_CAPTURE_EMERGE_FACING_TILE),
      );
    }
    for (const record of records) {
      if (record.action === 'attack') {
        expect(record.actionFacing).toBeUndefined();
        expect(record.targetId).toBe('player');
      } else if (record.action === 'cloud') {
        const [orb] = record.projectiles;
        const tile = orb?.target.position ?? [0, 0];
        expect(record.actionFacing).toBe(
          bearing(footprint(record), [tile[0] + ZULRAH_CLOUD.radius, tile[1] + ZULRAH_CLOUD.radius]),
        );
      } else if (record.action === 'snakeling') {
        expect(record.actionFacing).toBe(bearing(footprint(record), record.projectiles[0]?.target.position ?? []));
      }
    }
  });

  it('never plays the attack animation without a projectile, so no bob after a form change', () => {
    const attackClips = records.filter((r) => r.clips.includes('attack'));
    expect(attackClips.length).toBeGreaterThan(0);
    for (const record of attackClips) expect(record.projectiles.length, `t${record.tick}`).toBeGreaterThan(0);
  });

  it('lands each cloud on its orb tick, at the orb target, for 30 ticks; one landing on the dive waits', () => {
    const barrage = ZULRAH_CAPTURE_CLOUD_BARRAGE;
    const landOffsets = barrage.orbs.map((orb) => orb.lands - barrage.launch);
    const lifetime = single(barrage.orbs.map((orb) => orb.removed - orb.lands));
    let deferred = 0;
    for (const record of records.filter((r) => r.action === 'cloud')) {
      const clouds = record.newClouds;
      expect(clouds).toHaveLength(ZULRAH_CLOUD.perBarrage);
      clouds.forEach((cloud, index) => {
        const orbTarget = record.projectiles[index]?.target.position;
        expect(orbTarget).toEqual([cloud.center[0] - ZULRAH_CLOUD.radius, cloud.center[1] - ZULRAH_CLOUD.radius]);
        const onTime = record.tick + (landOffsets[index] ?? -1);
        if (onTime === nextSinkAfter(record.tick)) {
          deferred += 1;
          expect(cloud.landTick, `deferred t${record.tick}`).toBe(record.tick + DEFERRED_CLOUD);
        } else {
          expect(cloud.landTick, `t${record.tick} orb ${index}`).toBe(onTime);
        }
        expect(cloud.expireTick - cloud.landTick).toBe(lifetime);
      });
    }
    expect(deferred).toBeGreaterThan(0);
  });

  it('lands each snakeling on its orb tile the captured ticks later; one landing on the dive waits', () => {
    let onTime = 0;
    let deferred = 0;
    const spawned = records.flatMap((r) => r.newSnakelings);
    for (const record of records.filter((r) => r.action === 'snakeling')) {
      const tile = record.projectiles[0]?.target.position;
      const lands = record.tick + SNAKELING_LANDS;
      const expectedTick = lands === nextSinkAfter(record.tick) ? record.tick + DEFERRED_SNAKELING : lands;
      if (expectedTick === lands) onTime += 1;
      else deferred += 1;
      const snakeling = spawned.find(
        (s) => s.spawnTick === expectedTick && s.tile[0] === tile?.[0] && s.tile[1] === tile?.[1],
      );
      expect(snakeling, `orb t${record.tick} to ${tile}`).toBeDefined();
    }
    expect(onTime).toBeGreaterThan(0);
    expect(deferred).toBeGreaterThan(0);
    // The deferred effect comes on the next form's first turn.
    for (const d of ZULRAH_CAPTURE_DEFERRED) {
      const change = ZULRAH_CAPTURE_FORM_CHANGES.find((c) => c.sink === d.dive);
      expect(d.appears - (change?.emerge ?? 0)).toBe(EMERGE_TO_FIRST);
    }
  });

  it('spits the captured cloud sequence in each captured phase, every time the phase comes round', () => {
    const captured = ZULRAH_CAPTURE_CLOUD_SEQUENCES.filter((s) => s.rotation === rotation && s.index > 0);
    expect(captured.length).toBeGreaterThan(0);
    for (const { index, barrages, partial } of captured) {
      const spat = records
        .filter((r) => r.phaseInRotation === index + 1 && r.action === 'cloud')
        .map((r) => r.projectiles.map((p) => p.target.position));
      expect(spat.length, `phase ${index}`).toBeGreaterThanOrEqual(barrages.length);
      if (partial) {
        expect(spat.slice(0, barrages.length), `phase ${index}`).toEqual(barrages);
        continue;
      }
      // Phases that come round again in the next rotation repeat it.
      for (let i = 0; i < spat.length; i++)
        expect(spat[i], `phase ${index} barrage ${i}`).toEqual(barrages[i % barrages.length]);
    }
  });

  it('spits the captured snakeling orbs in each captured phase, every time the phase comes round', () => {
    const captured = ZULRAH_CAPTURE_SNAKELING_SEQUENCES.filter((s) => s.rotation === rotation && !s.partial);
    expect(captured.length).toBeGreaterThan(0);
    for (const { index, sites } of captured) {
      const spat = records
        .filter((r) => r.phaseInRotation === index + 1 && r.action === 'snakeling')
        .map((r) => r.projectiles[0]?.target.position);
      expect(spat.length, `phase ${index}`).toBeGreaterThanOrEqual(sites.length);
      for (let i = 0; i < spat.length; i++) expect(spat[i], `phase ${index} orb ${i}`).toEqual(sites[i % sites.length]);
    }
  });

  it("makes each captured phase's attack count, the outlier aside", () => {
    const captured = ZULRAH_CAPTURE_PHASE_ATTACKS.filter((p) => p.rotation === rotation && !p.outlier);
    for (const { index, launches } of captured) {
      expect(ZULRAH_ROTATIONS[rotation][index]?.attacks).toBe(launches.length);
      const made = records.filter((r) => r.phaseInRotation === index + 1 && r.action === 'attack');
      expect(made.length, `phase ${index}`).toBeGreaterThanOrEqual(launches.length);
      // Every round of the phase makes the full count (the recording may end mid-round).
      expect(made.length % launches.length, `phase ${index}`).toBe(0);
    }
  });

  it('opens the jad phase on the captured style and alternates, as in the capture', () => {
    const jadPhase = ZULRAH_ROTATIONS[rotation].findIndex((phase) => phase.mode === 'jad') + 1;
    const ids = records
      .filter((r) => r.phaseInRotation === jadPhase && r.action === 'attack')
      .map((r) => r.projectiles[0]?.spotAnimId);
    expect(ids.slice(0, jad.length)).toEqual(jad);
  });
});

describe('Zulrah recoil, against private gameplay captures zulrah-packet-data-1.txt and zulrah-packet-data-2.txt', () => {
  const RING_OF_RECOIL = 2550;

  /** Zulrah's splats from the tick after `from` through `to`, as [tick, amount]. */
  function splatsOnZulrah(run: Run, zulrahId: string, to: number): [number, number][] {
    const splats: [number, number][] = [];
    while (run.world.tick < to) {
      run.tick();
      for (const e of run.engine.getLastTickEvents())
        if (isCoreEvent(e, 'hitsplat_spawned') && e.targetId === zulrahId) splats.push([run.world.tick, e.amount]);
    }
    return splats;
  }

  /** A run pinned to rotation 1, the ring on, standing still until phase 2 dives; null if no hit landed on S. */
  function runToSinkWithHit(seed: number) {
    const run = startRun(seed, { zulrahClouds: false, zulrahSnakelings: false });
    runToPhase(run, 2);
    run.engine.setEquipment({ ring: RING_OF_RECOIL });
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    for (let i = 0; i < 60 && stateOf(run).stage !== 'diving'; i++) run.tick();
    expect(stateOf(run).stage).toBe('diving');
    const sink = run.world.tick;
    const hit = run.engine
      .getLastTickEvents()
      .find((e) => isCoreEvent(e, 'hit_applied') && e.targetId === 'player' && e.damage > 0);
    return { run, zulrah, sink, hit: hit && isCoreEvent(hit, 'hit_applied') ? hit : null };
  }

  it('matches the captured recoil: floor(d/10)+1, the tick after the hit, or on E+3 when due from the sink', () => {
    for (const { damage, recoil } of [...ZULRAH_CAPTURE_RECOIL.nextTick, ...ZULRAH_CAPTURE_RECOIL.heldAtSink]) {
      expect(recoilDamage(damage)).toBe(recoil);
    }
    expect(RECOIL_DELAY_TICKS).toBe(1);
    for (const { sink, splat } of ZULRAH_CAPTURE_RECOIL.heldAtSink) {
      expect(splat - sink).toBe(ZULRAH_FORM_CHANGE_TICKS + ZULRAH_SURFACE_PAUSE_TICKS);
    }
  });

  it("holds the recoil of Zulrah's last hit, on S, to E+3, with its damage", () => {
    const found = [5, 6, 7, 8, 9].map(runToSinkWithHit).find((result) => result.hit !== null);
    if (!found?.hit) throw new Error('No damaging hit on the sink tick');
    const { run, zulrah, sink, hit } = found;
    const firstTurn = sink + ZULRAH_FORM_CHANGE_TICKS + ZULRAH_SURFACE_PAUSE_TICKS;
    expect(splatsOnZulrah(run, zulrah.id, firstTurn + 2)).toEqual([[firstTurn, recoilDamage(hit.damage)]]);
  });

  it('holds a recoil due on S itself, from a hit on S-1, to E+3 as well', () => {
    const { sink } = runToSinkWithHit(5);
    // The same seed again, to S-2, then a recoil due on S.
    const run = startRun(5, { zulrahClouds: false, zulrahSnakelings: false });
    runToPhase(run, 2);
    run.engine.setEquipment({ ring: RING_OF_RECOIL });
    while (run.world.tick < sink - 2) run.tick();
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    enqueueEnginePendingHit(run.engine, {
      sourceId: 'player',
      targetId: zulrah.id,
      style: 'typeless',
      attackKind: 'typeless',
      launchTick: sink - 1,
      impactTick: sink,
      rolledDamage: 4,
      accuracySucceeded: true,
      recoil: true,
    });
    const firstTurn = sink + ZULRAH_FORM_CHANGE_TICKS + ZULRAH_SURFACE_PAUSE_TICKS;
    const splats = splatsOnZulrah(run, zulrah.id, firstTurn + 2);
    expect(splats.filter(([tick]) => tick < firstTurn)).toEqual(
      // Only the recoil of a hit on S-2, if any, lands before the sink.
      splats.filter(([tick]) => tick < sink),
    );
    expect(splats.filter(([tick]) => tick >= sink)).toContainEqual([firstTurn, 4]);
  });
});

describe('Zulrah opening and first attackable tick, against private gameplay capture zulrah-packet-data-2.txt', () => {
  const { spawn, spawnFacing, firstCast, hit, firstAction } = ZULRAH_CAPTURE_OPENING;

  it('can be attacked the captured ticks after its spawn, and first acts the captured ticks after it', () => {
    const run = startRun(1);
    run.tick();
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const risen = zulrah.spawnTick ?? 0;
    expect(risen).toBe(run.world.tick);
    const firstAttackable = risen + (firstCast - spawn);
    expect([firstAttackable - 1, firstAttackable].map((tick) => canInitiateAttackOnNpc(zulrah, tick))).toEqual([
      false,
      true,
    ]);
    let firstSpit: number | null = null;
    while (firstSpit === null) {
      run.tick();
      const spat = run.engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .some((v) => v.animations.some((a) => a.actorId === ZULRAH_ACTOR_ID && a.clipId === 'attack'));
      if (spat) firstSpit = run.world.tick;
    }
    expect(firstSpit - risen).toBe(firstAction - spawn);
  });

  it('faces south through the opening, even once hit, until its first barrage', () => {
    const run = startRun(1);
    run.tick();
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const risen = zulrah.spawnTick ?? 0;
    expect(zulrah.actionFacing).toBe(spawnFacing);
    expect(zulrah.combat.targetId).toBeNull();
    while (run.world.tick < risen + (hit - spawn) - 1) run.tick();
    enqueueEnginePendingHit(run.engine, {
      sourceId: 'player',
      targetId: zulrah.id,
      style: 'magic',
      attackKind: 'magic_water',
      launchTick: run.world.tick,
      impactTick: run.world.tick + 1,
      rolledDamage: 47,
      accuracySucceeded: true,
    });
    while (run.world.tick < risen + (firstAction - spawn) - 1) {
      run.tick();
      expect(zulrah.actionFacing, `t+${run.world.tick - risen}`).toBe(spawnFacing);
    }
    expect(zulrah.vitals.hp).toBeLessThan(zulrah.vitals.maxHp);
    run.tick();
    expect(zulrah.actionFacing).not.toBe(spawnFacing);
  });

  it('can first be attacked after a form change on the captured tick', () => {
    const { emerge, refused, attack } = ZULRAH_CAPTURE_FIRST_ATTACKABLE;
    const run = startRun(5, { zulrahClouds: false });
    runToPhase(run, 1); // Rotation 1 phase 2 surfaces at the middle spot, in reach of the start tile.
    const zulrah = run.zulrah();
    const player = run.world.getPlayer();
    if (!zulrah || !player) throw new Error('No Zulrah or player');
    const emerged = zulrah.spawnTick ?? 0;
    expect(emerged).toBe(run.world.tick);
    // A blowpipe's reach covers the middle spot from the start tile; set by hand, as there is no item loader.
    run.engine.setEquipment({ weapon: 12926 });
    player.equipmentStats = { ...createEmptyStats(), attackSpeed: 2, attackRange: 6 };
    let firstAttack: number | null = null;
    while (firstAttack === null && run.world.tick < emerged + 10) {
      // The queued click, handled in the next tick's input band, as a click sent during this tick is.
      run.engine.applyAction({ type: 'attackTarget', targetId: zulrah.id });
      run.tick();
      const attacked = run.engine
        .getLastTickEvents()
        .some((event) => event.type === 'attack_started' && event.sourceId === player.id);
      if (attacked) firstAttack = run.world.tick;
    }
    // The refused clicks: Zulrah could be clicked (simulator policy), but no attack could start.
    for (const tick of refused) {
      expect(isNpcTargetable(zulrah, emerged + (tick - emerge)), `t${tick}`).toBe(true);
      expect(canInitiateAttackOnNpc(zulrah, emerged + (tick - emerge)), `t${tick}`).toBe(false);
    }
    expect(firstAttack).toBe(emerged + (attack - emerge));
  });
});

describe('Zulrah clickable while it surfaces and sinks, without an attack (simulator policy)', () => {
  /**
   * A punching bag on rotation 1, whose phases 2 and 3 surface at the middle spot in a blowpipe's reach
   * of the start tile (the weapon set by hand, as there is no item loader).
   */
  function armedRun(): { run: Run; zulrah: NpcActor; player: PlayerActor } {
    const run = startRun(5, { zulrahAttacks: false, zulrahClouds: false, zulrahSnakelings: false });
    const zulrah = run.zulrah();
    const player = run.world.getPlayer();
    if (!zulrah || !player) throw new Error('No Zulrah or player');
    run.engine.setEquipment({ weapon: 12926 });
    player.equipmentStats = { ...createEmptyStats(), attackSpeed: 2, attackRange: 6 };
    return { run, zulrah, player };
  }

  function playerAttacked(run: Run, player: PlayerActor): boolean {
    return run.engine
      .getLastTickEvents()
      .some((event) => event.type === 'attack_started' && event.sourceId === player.id);
  }

  /** A click sent now, handled in the next tick's input band. */
  function clickAttack(run: Run, zulrah: NpcActor): void {
    run.engine.applyAction({ type: 'attackTarget', targetId: zulrah.id });
    run.tick();
  }

  it('is hidden underwater, else clickable, and attackable only from E+4 until it sinks', () => {
    const run = startRun(1);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const view = (tick: number) => ({
      hidden: zulrah.hidden === true,
      clickable: isNpcTargetable(zulrah, tick),
      attackable: canInitiateAttackOnNpc(zulrah, tick),
    });
    // Before the opening rise: underwater.
    expect(view(run.world.tick)).toEqual({ hidden: true, clickable: false, attackable: false });
    const stages = new Set<string>();
    let previous = 'submerged';
    let sink: number | null = null;
    while (phaseIndexOf(run) < 3) {
      run.tick();
      const tick = run.world.tick;
      const { stage } = stateOf(run);
      stages.add(stage);
      if (stage === 'submerged') {
        expect(view(tick), `t${tick} ${stage}`).toEqual({ hidden: true, clickable: false, attackable: false });
      } else if (stage === 'emerging' || stage === 'diving') {
        expect(view(tick), `t${tick} ${stage}`).toEqual({ hidden: false, clickable: true, attackable: false });
        // As with the Zuk healers' lock: the health bar may show while it is locked.
        expect(canShowNpcHealthBar(zulrah, tick), `t${tick} ${stage}`).toBe(true);
      } else {
        expect(view(tick), `t${tick} ${stage}`).toEqual({ hidden: false, clickable: true, attackable: true });
      }
      // Attackable on the emerge's 4th tick, whether the opening rise or a later form's.
      if (previous === 'emerging' && stage === 'active')
        expect(tick - (zulrah.spawnTick ?? 0)).toBe(ZULRAH_EMERGE_TICKS);
      // Locked from the sink through the dive's last drawn tick, then underwater.
      if (previous !== 'diving' && stage === 'diving') sink = tick;
      if (previous === 'diving' && stage === 'submerged') expect(tick - (sink ?? 0)).toBe(ZULRAH_DIVE_TICKS);
      previous = stage;
    }
    expect([...stages].sort()).toEqual(['active', 'diving', 'emerging', 'submerged']);
  });

  it('drops one early click, never acting on it, and takes a fresh click once the lock has expired', () => {
    const { run, zulrah, player } = armedRun();
    runToPhase(run, 1);
    const emerged = zulrah.spawnTick ?? 0;
    expect(emerged).toBe(run.world.tick);
    const start = [...player.position];

    clickAttack(run, zulrah); // Handled on E+1.
    expect(player).toMatchObject({ attackTarget: null, attackInteractionActive: false, manualCastSpell: null });
    // No input through the lock's expiry and past it: nothing was saved for later.
    while (run.world.tick < emerged + ZULRAH_EMERGE_TICKS + 2) {
      run.tick();
      expect(playerAttacked(run, player), `t${run.world.tick}`).toBe(false);
      expect(player.attackTarget, `t${run.world.tick}`).toBeNull();
    }
    expect(player.position).toEqual(start);

    clickAttack(run, zulrah);
    expect(run.world.tick - emerged).toBe(7);
    expect(playerAttacked(run, player)).toBe(true);
    expect(player.attackTarget).toBe(zulrah.id);
  });

  it('stops an attack under way at the sink, drops a click while it sinks, and does not resume on the next form', () => {
    const { run, zulrah, player } = armedRun();
    runToPhase(run, 1);
    while (stateOf(run).stage !== 'active') run.tick();
    clickAttack(run, zulrah);
    expect(player.attackTarget).toBe(zulrah.id);
    while (stateOf(run).stage !== 'diving') run.tick();
    const sink = run.world.tick;
    // Still attacking on S itself: the lock starts with the tick after it.
    expect(player.attackTarget).toBe(zulrah.id);

    // S+1 with no input: the lock alone cancels the attack under way.
    run.tick();
    expect(player).toMatchObject({ attackTarget: null, attackInteractionActive: false, manualCastSpell: null });
    expect(playerAttacked(run, player)).toBe(false);
    expect(stateOf(run).stage).toBe('diving');

    clickAttack(run, zulrah); // Handled on S+2, while it is still drawn sinking.
    expect(player.attackTarget).toBeNull();
    expect(playerAttacked(run, player)).toBe(false);
    runToPhase(run, 2);
    const emerged = zulrah.spawnTick ?? 0;
    expect(emerged - sink).toBe(ZULRAH_FORM_CHANGE_TICKS);
    while (run.world.tick < emerged + ZULRAH_EMERGE_TICKS + 2) {
      run.tick();
      expect(playerAttacked(run, player), `t${run.world.tick}`).toBe(false);
    }
    clickAttack(run, zulrah);
    expect(playerAttacked(run, player)).toBe(true);
  });
});

describe('Zulrah line of sight, against private gameplay captures', () => {
  const originalArena = getArenaConfig();
  const originalFallback = getArenaAllowUnboundedFallback();
  afterEach(() => {
    clearResolvedArenaConfigs();
    setArenaConfig(originalArena, originalFallback);
  });

  function installPillars(run: Run): void {
    setResolvedArenaConfig('zulrah', zulrahPillarArena());
    run.engine.reapplyArenaConfig();
  }

  /** Phases that open on their ranged or magic attacks at each spot, by pinned rotation and index. */
  const ATTACK_PHASE = {
    middle: { rotation: '1', index: 2 }, // Blue middle, 4 attacks.
    south: { rotation: '1', index: 3 }, // Green south, 5 attacks, then S S C C S S.
    east: { rotation: '2', index: 6 }, // Green east, 5 attacks, nothing after.
  } as const;

  /** A run at the emerge of `spot`'s attack phase, the pillars in place and the player on `tile`. */
  function emergeAt(spot: keyof typeof ATTACK_PHASE, tile: Coordinate) {
    const { rotation, index } = ATTACK_PHASE[spot];
    const run = startRun(3, { zulrahRotation: rotation, zulrahClouds: false, zulrahSnakelings: false });
    installPillars(run);
    runToPhase(run, index);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    expect(zulrah.position).toEqual(ZULRAH_SPOTS[spot]);
    standOn(run, tile);
    return { run, zulrah, emerged: zulrah.spawnTick ?? 0 };
  }

  function standOn(run: Run, tile: Coordinate): void {
    const player = run.world.getPlayer();
    if (!player) throw new Error('No player');
    player.position = [tile[0], tile[1]];
    player.previousPosition = [tile[0], tile[1]];
  }

  /** Ticks on `tile` (it stays there) until `tick`, returning the ticks Zulrah attacked on. */
  function holdUntil(run: Run, zulrah: NpcActor, tile: Coordinate, tick: number): number[] {
    const attacks: number[] = [];
    while (run.world.tick < tick) {
      run.engine.advanceTick([tile[0], tile[1]]);
      expect(run.world.getPlayer()?.position).toEqual(tile);
      if (zulrah.combat.lastAttackTick === run.world.tick) attacks.push(run.world.tick);
    }
    return attacks;
  }

  const firstTurn = (emerged: number) => emerged + ZULRAH_SURFACE_PAUSE_TICKS;

  it.each(
    ZULRAH_CAPTURE_SIGHT.map((c) => [c.spot, `${c.tile}`, c.visible ? 'sees' : 'cannot see', c] as const),
  )('at the %s spot, from (%s), %s the player', (_spot, _tile, _sees, { spot, tile, visible }) => {
    const { run, zulrah, emerged } = emergeAt(spot, tile);
    const attacks = holdUntil(run, zulrah, tile, firstTurn(emerged));
    expect(attacks).toEqual(visible ? [firstTurn(emerged)] : []);
    if (!visible) {
      // It turns to the player while it waits.
      expect(zulrah.actionFacing).toBeUndefined();
      expect(zulrah.combat.targetId).toBe('player');
    }
  });

  it('attacks on the first tick it sees the player, off its 3-tick grid, then keeps 3 ticks from there', () => {
    const { attack, hidden, hiddenThrough, seenFrom, resumed, next } = ZULRAH_CAPTURE_SIGHT_RESUME;
    const { run, zulrah, emerged } = emergeAt('south', [24, 64]);
    const start = firstTurn(emerged);
    const at = (tick: number) => start + (tick - attack);
    expect(holdUntil(run, zulrah, [24, 64], start)).toEqual([start]);
    standOn(run, [...hidden]);
    expect(holdUntil(run, zulrah, [...hidden], at(hiddenThrough))).toEqual([]);
    standOn(run, [...seenFrom]);
    const attacks = holdUntil(run, zulrah, [...seenFrom], at(next) + 3 * 2);
    expect(attacks).toEqual([at(resumed), at(next), at(next) + 3, at(next) + 6]);
    // All 5 attacks made.
    expect(getZulrahState(zulrah)?.attacksMade).toBe(5);
  });

  it('gives up its attacks after the policy count of blocked ticks and dives on the captured tick', () => {
    const { lastAttack, blockedFrom, dive } = ZULRAH_CAPTURE_SIGHT_GIVE_UP;
    expect(dive - blockedFrom).toBe(ZULRAH_LOS_GIVE_UP_TICKS);
    const { run, zulrah, emerged } = emergeAt('east', [24, 64]);
    const third = firstTurn(emerged) + 2 * ZULRAH_ATTACK_SPEED_TICKS;
    expect(holdUntil(run, zulrah, [24, 64], third)).toHaveLength(3);
    standOn(run, [24, 63]);
    const at = (tick: number) => third + (tick - lastAttack);
    let dived: number | null = null;
    while (dived === null && run.world.tick < at(dive) + 5) {
      run.engine.advanceTick([24, 63]);
      expect(zulrah.combat.lastAttackTick).toBe(third);
      if (stateOf(run).stage === 'diving') dived = run.world.tick;
    }
    expect(dived).toBe(at(dive));
  });

  /**
   * Rotation 2 from the start, the pillars in place, the player put on `tileFor`'s tile before every
   * tick: each sink, emerge and attack turn (with its style), and each phase's attack count at its dive.
   */
  function recordTimeline(attacks: boolean, tileFor: (zulrah: NpcActor) => Coordinate, ticks = 700) {
    const run = startRun(7, { zulrahRotation: '2', zulrahAttacks: attacks, zulrahClouds: false });
    installPillars(run);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const sinks: number[] = [];
    const emerges: number[] = [];
    const turns: string[] = [];
    const attacksAtDive: number[] = [];
    let gaveUp = 0;
    let blocked = 0;
    let wasDiving = false;
    for (let i = 0; i < ticks; i++) {
      const tile = tileFor(zulrah);
      standOn(run, tile);
      const blockedBefore = getZulrahState(zulrah)?.blockedTicks ?? 0;
      run.engine.advanceTick([tile[0], tile[1]]);
      const tick = run.world.tick;
      const state = getZulrahState(zulrah);
      const attacked = zulrah.combat.lastAttackTick === tick;
      if (blockedBefore === ZULRAH_LOS_GIVE_UP_TICKS - 1 && state?.blockedTicks === 0 && !attacked) gaveUp += 1;
      if ((state?.blockedTicks ?? 0) > 0) blocked += 1;
      if (attacked) turns.push(`${tick}:${zulrah.combat.attackStyle}`);
      if (zulrah.spawnTick === tick && tick > 1) emerges.push(tick);
      const diving = stateOf(run).stage === 'diving';
      if (diving && !wasDiving) {
        sinks.push(tick);
        attacksAtDive.push(state?.attacksMade ?? -1);
      }
      wasDiving = diving;
    }
    return { sinks, emerges, turns, attacksAtDive, gaveUp, blocked };
  }

  it('keeps every sink, emerge and attack turn with attacks off, the player in sight throughout', () => {
    const seen: Coordinate = [28, 61];
    const on = recordTimeline(true, () => seen);
    const off = recordTimeline(false, () => seen);
    expect(on.blocked).toBe(0);
    expect(on.sinks.length).toBeGreaterThanOrEqual(ZULRAH_ROTATIONS[2].length);
    expect(off).toEqual(on);
  });

  it('draws the same rolls with attacks off, so turning them back on continues an all-on run', () => {
    const styles = (offUntil: number) => {
      const run = startRun(7, { zulrahRotation: '2', zulrahAttacks: offUntil === 0 });
      const zulrah = run.zulrah();
      if (!zulrah) throw new Error('No Zulrah');
      const made: string[] = [];
      for (let i = 0; i < 520; i++) {
        if (run.world.tick === offUntil)
          run.engine.setMechanicsConfig({ infiniteHealth: true, zulrahRotation: '2', zulrahAttacks: true });
        run.tick();
        const projectile = run.engine
          .getLastTickEvents()
          .filter(isEncounterVisualEvent)
          .flatMap((v) => v.projectiles)
          .find((p) => p.spotAnimId === ZULRAH_RANGED_SPOTANIM_ID || p.spotAnimId === ZULRAH_MAGIC_SPOTANIM_ID);
        if (projectile && run.world.tick > offUntil) made.push(`${run.world.tick}:${projectile.spotAnimId}`);
      }
      return made;
    };
    // Off through rotation 2's first blue phases (indexes 2 and 4), on from its second blue south.
    const resumed = styles(300);
    expect(resumed.length).toBeGreaterThan(10);
    expect(styles(0).filter((made) => Number(made.split(':')[0]) > 300)).toEqual(resumed);
  });

  it('waits for sight and gives up on the same ticks with attacks off, the player behind a pillar for part of a phase', () => {
    // Green east: seen from (24, 64) for its first two attacks, then hidden on (24, 63) until it gives up.
    const tileFor = (zulrah: NpcActor): Coordinate => {
      const atEast = zulrah.position[0] === ZULRAH_SPOTS.east[0] && zulrah.position[1] === ZULRAH_SPOTS.east[1];
      return atEast && (getZulrahState(zulrah)?.attacksMade ?? 0) >= 2 ? [24, 63] : [24, 64];
    };
    const on = recordTimeline(true, tileFor);
    const off = recordTimeline(false, tileFor);
    expect(on.gaveUp).toBeGreaterThan(0);
    expect(on.attacksAtDive).toContain(2);
    expect(off).toEqual(on);
  });

  it('spits its clouds and snakeling orbs without sight, once it gives up its attacks', () => {
    const run = startRun(3, { zulrahRotation: '1' });
    installPillars(run);
    runToPhase(run, ATTACK_PHASE.south.index);
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    const hidden: Coordinate = [24, 66];
    standOn(run, hidden);
    const blockedFrom = firstTurn(zulrah.spawnTick ?? 0);
    const specials: number[] = [];
    for (let i = 0; i < 100 && phaseIndexOf(run) === ATTACK_PHASE.south.index; i++) {
      run.engine.advanceTick([hidden[0], hidden[1]]);
      const spat = run.engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .some((v) => v.animations.some((a) => a.actorId === ZULRAH_ACTOR_ID && a.clipId === 'attack'));
      if (spat) specials.push(run.world.tick);
    }
    expect(zulrah.combat.lastAttackTick).toBeNull();
    // S S C C S S, the first on the tick after the last blocked one, then every 3 ticks.
    const first = blockedFrom + ZULRAH_LOS_GIVE_UP_TICKS;
    expect(specials).toEqual([0, 1, 2, 3, 4, 5].map((i) => first + i * ZULRAH_ATTACK_SPEED_TICKS));
  });
});

describe('Zulrah practice entries (simulator policy)', () => {
  const originalArena = getArenaConfig();
  const originalFallback = getArenaAllowUnboundedFallback();
  afterEach(() => {
    clearResolvedArenaConfigs();
    setArenaConfig(originalArena, originalFallback);
  });

  /** Where each entry comes up, by rotation (`ZULRAH_ROTATIONS`). */
  const ENTRY_INDEX = {
    melee: { 1: 1, 2: 1, 3: 2, 4: 4 },
    jad: { 1: 8, 2: 8, 3: 9, 4: 10 },
  } as const;
  const CASES = (['melee', 'jad'] as const).flatMap((entry) =>
    ZULRAH_ROTATION_NUMBERS.flatMap((n) => (['start', 'chip'] as const).map((via) => [entry, n, via] as const)),
  );

  function chipAction(phase: ZulrahStartPhase): EngineAction {
    const preset = buildZulrahControls().bossHpPresets?.find((entry) => entry.phase === phase);
    if (!preset) throw new Error(`No ${phase} chip`);
    return { type: 'applyBossHpPreset', hp: preset.hp, phase: preset.phase };
  }
  const pick = (run: Run, phase: ZulrahStartPhase) => run.engine.applyAction(chipAction(phase));

  function zulrahOf(run: Run): NpcActor {
    const zulrah = run.zulrah();
    if (!zulrah) throw new Error('No Zulrah');
    return zulrah;
  }

  function cloudsOf(run: Run) {
    const snapshot = run.engine.getEncounterSnapshot();
    if (snapshot.kind !== 'zulrah') throw new Error('Not a Zulrah run');
    return snapshot.visuals.clouds;
  }

  const snakelingsIn = (run: Run) => run.world.getNpcs().filter((npc) => snakelingDefinition.isActor(npc));

  /** What Zulrah is and does next, leaving out absolute ticks: two entries taken up alike match. */
  function mechanicalState(run: Run) {
    const zulrah = zulrahOf(run);
    const since = (tick: number | undefined) =>
      tick === undefined || tick === Number.MAX_SAFE_INTEGER ? tick : tick - run.world.tick;
    return structuredClone({
      snapshot: { ...stateOf(run), cueCutBeforeTick: undefined },
      clouds: cloudsOf(run),
      npcs: run.world.getNpcs().map((npc) => npc.id),
      hits: run.world.pendingHits.length,
      state: getZulrahState(zulrah),
      npcTypeId: zulrah.npcTypeId,
      position: zulrah.position,
      vitals: zulrah.vitals,
      hidden: zulrah.hidden,
      actionFacing: zulrah.actionFacing,
      targetId: zulrah.combat.targetId,
      burn: [zulrah.burnStacks ?? [], zulrah.burnNextPulseTick],
      poison: zulrah.poison,
      debuffs: zulrah.debuffs,
      spawned: since(zulrah.spawnTick),
      locked: since(zulrah.attackBlockedUntilTick),
      nextTurn: since(zulrah.combat.nextActionTick),
    });
  }

  it('offers Opening, Melee and Jad at full HP, as Start at above Rotation and as named chips', () => {
    const controls = buildZulrahControls();
    const keys = controls.mechanicsToggles.map((toggle) => toggle.key);
    expect(ZULRAH_START_PHASE_KEY).toBe('zulrahStartPhase');
    expect(keys.indexOf(ZULRAH_START_PHASE_KEY)).toBe(keys.indexOf(ZULRAH_ROTATION_KEY) - 1);
    const startAt = controls.mechanicsToggles.find((toggle) => toggle.key === ZULRAH_START_PHASE_KEY);
    expect(startAt).toMatchObject({ label: 'Start at', setup: true });
    expect(startAt?.choices).toEqual([
      { value: 'opening', label: 'Opening' },
      { value: 'melee', label: 'Melee' },
      { value: 'jad', label: 'Jad' },
    ]);
    expect(startAt?.visibleInPractice?.({ config: {} })).toBe(false);
    expect(controls.defaultMechanicsConfig[ZULRAH_START_PHASE_KEY]).toBe('opening');
    expect(new ZulrahEncounter(1).runStartMechanicsKeys).toContain(ZULRAH_START_PHASE_KEY);
    expect(controls.bossHpPresets).toEqual([
      { label: 'Opening', phase: 'opening', hp: 500 },
      { label: 'Melee', phase: 'melee', hp: 500, hint: expect.any(String) },
      { label: 'Jad', phase: 'jad', hp: 500, hint: expect.any(String) },
    ]);
  });

  it.each(CASES)('comes straight up in the %s phase of rotation %i by a %s, then carries on', (entry, n, via) => {
    const run = startRun(1, { zulrahRotation: String(n), ...(via === 'start' ? { zulrahStartPhase: entry } : {}) });
    if (via === 'chip') {
      while (run.world.tick < 30) run.tick();
      zulrahOf(run).vitals.hp = 123;
      pick(run, entry);
    }
    const zulrah = zulrahOf(run);
    expect(zulrah.hidden).toBe(true);
    expect(stateOf(run)).toMatchObject({ stage: 'submerged', phaseIndex: 0, rotation: null, hp: 500 });

    run.tick();
    const emerged = run.world.tick;
    const index = ENTRY_INDEX[entry][n];
    const phase = ZULRAH_ROTATIONS[n][index];
    expect(phase.mode).toBe(entry === 'melee' ? 'tail' : 'jad');
    expect(zulrahOf(run)).toBe(zulrah);
    expect(stateOf(run)).toMatchObject({
      phaseIndex: index,
      rotation: n,
      phaseInRotation: index + 1,
      rotationLength: ZULRAH_ROTATIONS[n].length,
      form: phase.form,
      spot: phase.spot,
      stage: 'emerging',
      hp: 500,
    });
    expect(zulrah).toMatchObject({
      npcTypeId: ZULRAH_NPC_ID_BY_FORM[phase.form],
      position: ZULRAH_SPOTS[phase.spot],
      spawnTick: emerged,
      hidden: false,
      vitals: { hp: 500, maxHp: 500 },
    });
    // The ordinary emerge: clickable at once, attackable on E+4, its first turn on E+3.
    expect(isNpcTargetable(zulrah, emerged)).toBe(true);
    expect(canInitiateAttackOnNpc(zulrah, emerged + ZULRAH_EMERGE_TICKS - 1)).toBe(false);
    expect(canInitiateAttackOnNpc(zulrah, emerged + ZULRAH_EMERGE_TICKS)).toBe(true);
    // Straight to its attacks, the phase's trailing specials after them.
    expect(getZulrahState(zulrah)?.actions).toEqual(zulrahPhaseActions({ ...phase, before: [] }));
    while (zulrah.combat.lastAttackTick === null) {
      expect(cloudsOf(run)).toEqual([]);
      expect(snakelingsIn(run)).toEqual([]);
      run.tick();
    }
    expect(zulrah.combat.lastAttackTick).toBe(emerged + ZULRAH_SURFACE_PAUSE_TICKS);
    if (entry === 'jad') expect(zulrah.combat.attackStyle).toBe(phase.jadOpening);

    // The fight's own progression from there, the next phase's leading specials included.
    runToPhase(run, index + 1);
    const next = ZULRAH_ROTATIONS[n][index + 1];
    expect(stateOf(run)).toMatchObject({ rotation: n, form: next.form, spot: next.spot });
    expect(getZulrahState(zulrah)?.actions).toEqual(zulrahPhaseActions(next));
  });

  it('starts again from the opening rise by the Opening chip, on its own timing', () => {
    const fresh = startRun(4);
    fresh.tick();
    const run = startRun(4);
    runToPhase(run, 2);
    pick(run, 'opening');
    run.tick();
    expect(mechanicalState(run)).toEqual(mechanicalState(fresh));
    const risen = run.world.tick;
    const zulrah = zulrahOf(run);
    expect(zulrah.spawnTick).toBe(risen);
    expect(zulrah.attackBlockedUntilTick).toBe(risen + ZULRAH_OPENING_RISE_TICKS);
    const clips = run.engine.getLastTickEvents().filter(isEncounterVisualEvent);
    expect(clips.flatMap((v) => v.animations)).toEqual([{ actorId: ZULRAH_ACTOR_ID, clipId: 'spawn', delayCycles: 0 }]);
    while (cloudsOf(run).length === 0) run.tick();
    expect(run.world.tick - risen).toBe(ZULRAH_OPENING_RISE_TICKS + ZULRAH_OPENING_PAUSE_TICKS);
  });

  it('works from every live stage, before the first tick too', () => {
    for (const stage of ['submerged', 'emerging', 'active', 'diving'] as const) {
      const run = startRun(2);
      runToPhase(run, 1);
      while (stateOf(run).stage !== stage) run.tick();
      pick(run, 'jad');
      expect(stateOf(run).stage, stage).toBe('submerged');
      run.tick();
      expect(stateOf(run), stage).toMatchObject({ stage: 'emerging', phaseIndex: ENTRY_INDEX.jad[1] });
    }
    const unstarted = startRun(2);
    pick(unstarted, 'jad');
    unstarted.tick();
    expect(stateOf(unstarted)).toMatchObject({ stage: 'emerging', phaseIndex: ENTRY_INDEX.jad[1] });
  });

  /** A run in rotation 4's phase 2 with snakelings up, one dying, orbs or clouds about and hits both ways. */
  function busyRun(): Run {
    const run = startRun(8, { zulrahRotation: '4' });
    runToPhase(run, 1);
    while (snakelingsIn(run).length < 3) run.tick();
    const [dying] = snakelingsIn(run);
    dying.vitals.hp = 1;
    const hit = {
      style: 'melee',
      attackKind: 'melee_stab',
      launchTick: run.world.tick,
      rolledDamage: 1,
      accuracySucceeded: true,
    } as const;
    enqueueEnginePendingHit(run.engine, {
      ...hit,
      sourceId: 'player',
      targetId: dying.id,
      impactTick: run.world.tick + 1,
    });
    run.tick();
    expect(snakelingsIn(run).some((npc) => !npc.alive)).toBe(true);
    const lasting = { ...hit, launchTick: run.world.tick, impactTick: run.world.tick + 3 };
    const living = snakelingsIn(run).find((npc) => npc.alive);
    if (!living) throw new Error('No living snakeling');
    // A recoil held for the next form, a spell in the air at it, and hits that outlive their source.
    enqueueEnginePendingHit(run.engine, { ...lasting, sourceId: 'player', targetId: ZULRAH_ACTOR_ID, recoil: true });
    enqueueEnginePendingHit(run.engine, { ...lasting, sourceId: 'player', targetId: living.id });
    for (const sourceId of [ZULRAH_ACTOR_ID, living.id])
      enqueueEnginePendingHit(run.engine, { ...lasting, sourceId, targetId: 'player', sourceDeathPolicy: 'persist' });
    return run;
  }

  it('leaves nothing of the old fight to act, hit or show once a chip is picked', () => {
    const run = busyRun();
    const zulrah = zulrahOf(run);
    const player = run.world.getPlayer();
    if (!player) throw new Error('No player');
    expect(cloudsOf(run).length).toBeGreaterThan(0);
    zulrah.debuffs = { defenceDrain: 40 };
    zulrah.burnStacks = [{ origin: 'eclipse', sourceId: 'player', pulsesRemaining: 9 }];
    zulrah.burnNextPulseTick = run.world.tick + 1;
    player.poisonState = { ...player.poisonState, poisonVarp: VENOM_THRESHOLD };
    run.engine.applyAction({ type: 'attackTarget', targetId: ZULRAH_ACTOR_ID });
    const kept = structuredClone({ position: player.position, vitals: player.vitals, venom: player.poisonState });

    pick(run, 'melee');
    expect(cloudsOf(run)).toEqual([]);
    expect(run.world.getNpcs()).toEqual([zulrah]);
    expect(run.world.pendingHits).toEqual([]);
    // Underwater: no model, no health bar, no attack.
    expect(zulrah.hidden).toBe(true);
    expect(canShowNpcHealthBar(zulrah, run.world.tick)).toBe(false);
    expect(player).toMatchObject({ attackTarget: null, attackInteractionActive: false });
    expect({ position: player.position, vitals: player.vitals, venom: player.poisonState }).toEqual(kept);

    for (let i = 0; i < 1 + ZULRAH_SURFACE_PAUSE_TICKS; i++) {
      run.tick();
      expect(cloudsOf(run)).toEqual([]);
      expect(run.world.getNpcs()).toEqual([zulrah]);
      expect(zulrah.vitals.hp).toBe(500);
      expect(run.engine.getLastTickEvents().filter((e) => isCoreEvent(e, 'hit_applied'))).toEqual([]);
      expect(player.attackTarget).toBeNull();
    }
  });

  it('drops a tail in mid-stare and the stun of one that landed', () => {
    const stare = startRun(1);
    runToPhase(stare, 1);
    while (!getZulrahState(zulrahOf(stare))?.pendingTail) stare.tick();
    const lands = getZulrahState(zulrahOf(stare))?.pendingTail?.landTick ?? 0;
    pick(stare, 'jad');
    while (stare.world.tick < lands + 1) {
      stare.tick();
      expect(stare.engine.getLastTickEvents().some((e) => e.type === 'player_graphic_applied')).toBe(false);
    }

    const stunned = startRun(1);
    runToPhase(stunned, 1);
    const stunLanded = () => stunned.engine.getLastTickEvents().some((e) => e.type === 'player_graphic_applied');
    while (!stunLanded()) stunned.tick();
    pick(stunned, 'jad');
    stunned.engine.advanceTick([26, 61]);
    expect(stunned.world.getPlayer()?.position).toEqual([26, 61]);
  });

  it('lands on the same state from the same chip twice, whatever came before', () => {
    for (const phase of ['opening', 'melee', 'jad'] as const) {
      const run = busyRun();
      const seen: unknown[] = [];
      for (let i = 0; i < 2; i++) {
        pick(run, phase);
        const waiting = mechanicalState(run);
        run.tick();
        seen.push([waiting, mechanicalState(run)]);
        for (let t = 0; t < 25; t++) run.tick();
      }
      expect(seen[1], phase).toEqual(seen[0]);
      // Again before the first is taken up.
      pick(run, phase);
      pick(run, phase);
      run.tick();
      expect(mechanicalState(run), phase).toEqual((seen[0] as unknown[])[1]);
    }
  });

  it('keeps counting snakeling ids across a chip', () => {
    const run = busyRun();
    const before = new Set(snakelingsIn(run).map((npc) => npc.id));
    pick(run, 'jad'); // Rotation 4's next phase is four snakeling orbs.
    while (snakelingsIn(run).length === 0) run.tick();
    for (const npc of snakelingsIn(run)) expect(before.has(npc.id)).toBe(false);
  });

  it('draws one rotation for Melee or Jad when random, none when pinned or for the Opening', () => {
    /** The rotations an encounter at `seed` draws, in order, from successive openings' ends. */
    const draws = (seed: number, count: number) => {
      const encounter = new ZulrahEncounter(seed);
      return Array.from({ length: count }, () => encounter['chooseRotation']());
    };
    const seen = new Set<number | null>();
    for (let seed = 1; seed <= 12; seed++) {
      const [first, second, third] = draws(seed, 3);
      const run = startRun(seed, { zulrahRotation: 'random', zulrahStartPhase: 'jad' });
      expect(stateOf(run).rotation).toBeNull();
      run.tick();
      expect(stateOf(run).rotation).toBe(first);
      seen.add(stateOf(run).rotation);
      pick(run, 'melee');
      run.tick();
      expect(stateOf(run).rotation).toBe(second);
      pick(run, 'opening');
      run.tick();
      expect(stateOf(run).rotation).toBeNull();
      runToPhase(run, 1);
      expect(stateOf(run).rotation).toBe(third);
    }
    expect(seen).toEqual(new Set([1, 2, 3, 4]));

    const pinned = startRun(1, { zulrahRotation: '3', zulrahStartPhase: 'jad' });
    const draw = vi.spyOn(pinned.encounter as unknown as { rotationRandom: () => number }, 'rotationRandom');
    pinned.tick();
    pick(pinned, 'melee');
    pinned.tick();
    expect(stateOf(pinned).rotation).toBe(3);
    expect(draw).not.toHaveBeenCalled();
  });

  it('takes tick-zero edits without a draw, a waiting chip standing over them', () => {
    const edit = (run: Run, mechanics: Partial<MechanicsConfig>) =>
      run.engine.setMechanicsConfig({ infiniteHealth: true, zulrahRotation: 'random', ...mechanics });
    const direct = startRun(5, { zulrahRotation: 'random', zulrahStartPhase: 'melee' });
    const edited = startRun(5, { zulrahRotation: 'random' });
    for (const zulrahStartPhase of ['jad', 'opening', 'melee']) edit(edited, { zulrahStartPhase });
    direct.tick();
    edited.tick();
    expect(stateOf(edited).form).toBe('magma');
    expect(mechanicalState(edited)).toEqual(mechanicalState(direct));

    // The chip keeps its phase and takes the edited pin.
    const chipped = startRun(5);
    pick(chipped, 'jad');
    edit(chipped, { zulrahRotation: '2', zulrahStartPhase: 'melee' });
    chipped.tick();
    expect(stateOf(chipped)).toMatchObject({ rotation: 2, phaseIndex: ENTRY_INDEX.jad[2] });
    // Once the run is on, an edit waits for the next one. A restart opens on the setup, not the chip.
    edit(chipped, { zulrahRotation: '3', zulrahStartPhase: 'melee' });
    chipped.tick();
    expect(stateOf(chipped)).toMatchObject({ rotation: 2, phaseIndex: ENTRY_INDEX.jad[2] });
    chipped.engine.reset();
    chipped.tick();
    expect(stateOf(chipped)).toMatchObject({ rotation: 3, phaseIndex: ENTRY_INDEX.melee[3] });
    // Restarted before the chip came up, too.
    pick(chipped, 'jad');
    chipped.engine.reset();
    chipped.tick();
    expect(stateOf(chipped)).toMatchObject({ rotation: 3, phaseIndex: ENTRY_INDEX.melee[3] });
  });

  it('opens the ordinary fight on a stored start phase it has no entry for', () => {
    const play = (mechanics: Partial<MechanicsConfig>) => {
      const engine = new SimulationEngine({
        encounter: new ZulrahEncounter(11),
        combatSeed: 5,
        startPos: [...ZULRAH_PLAYER_START],
        mechanics: { infiniteHealth: true, ...mechanics },
      });
      return Array.from({ length: 160 }, () => {
        engine.advanceTick([...ZULRAH_PLAYER_START]);
        const { currentTick, npcs, encounter, playerPosition, damageHistory } = engine.getState();
        return structuredClone({
          state: { currentTick, npcs, encounter, playerPosition, damageHistory },
          events: engine.getLastTickEvents(),
        });
      });
    };
    const ordinary = play({});
    for (const { state } of ordinary)
      if (state.encounter.kind === 'zulrah') expect(state.encounter.state).not.toHaveProperty('cueCutBeforeTick');
    for (const stored of [undefined, 'opening', 'tail', 3])
      expect(play({ zulrahStartPhase: stored } as Partial<MechanicsConfig>), String(stored)).toEqual(ordinary);
  });

  it('does nothing once Zulrah is defeated', () => {
    const run = startRun(1);
    while (run.world.tick < 20) run.tick();
    run.engine.setBossHp(0);
    run.tick();
    expect(stateOf(run).stage).toBe('defeated');
    const before = stateOf(run);
    pick(run, 'jad');
    expect(stateOf(run)).toEqual(before);
    for (let i = 0; i < 6; i++) run.tick();
    expect(run.zulrah()).toBeUndefined();
    expect(run.encounter.getOutcome().phase).toBe('victory');
  });

  it('keeps the entry timing with Zulrah Attacks off', () => {
    const turns = (zulrahAttacks: boolean) => {
      const run = startRun(3, { zulrahRotation: '4', zulrahStartPhase: 'melee', zulrahAttacks });
      const seen: string[] = [];
      for (let i = 0; i < 90; i++) {
        if (i === 45) pick(run, 'jad');
        run.tick();
        const { stage, phaseIndex } = stateOf(run);
        seen.push(`${stage}:${phaseIndex}:${zulrahOf(run).combat.lastAttackTick}`);
      }
      return seen;
    };
    expect(turns(false)).toEqual(turns(true));
  });

  it.each(ZULRAH_ROTATION_NUMBERS)('sees the player on the start tile from the Jad spot of rotation %i', (n) => {
    const run = startRun(1, { zulrahRotation: String(n), zulrahStartPhase: 'jad' });
    setResolvedArenaConfig('zulrah', zulrahPillarArena());
    run.engine.reapplyArenaConfig();
    run.tick();
    const emerged = run.world.tick;
    while (run.world.tick < emerged + ZULRAH_SURFACE_PAUSE_TICKS) run.tick();
    expect(zulrahOf(run).combat.lastAttackTick).toBe(run.world.tick);
  });

  it("cuts the old fight's cues at the chip's tick, and nothing before a chip or after a reset", () => {
    const run = startRun(1);
    const cut = () => stateOf(run).cueCutBeforeTick;
    while (run.world.tick < 14) run.tick();
    expect(stateOf(run)).not.toHaveProperty('cueCutBeforeTick');
    const picked = run.world.tick;
    pick(run, 'jad');
    const keeps = cueCutFilter(new Set(ZULRAH_FIGHT_SPOT_ANIM_IDS), cut());
    for (const id of ZULRAH_FIGHT_SPOT_ANIM_IDS) {
      expect(keeps?.(id, picked), `${id} on the chip's tick`).toBe(false);
      expect(keeps?.(id, picked + 1), `${id} on the next tick`).toBe(true);
    }
    // The player's own graphics stay.
    expect(keeps?.(1, picked)).toBe(true);
    run.tick();
    expect(cut()).toBe(picked + 1);
    run.engine.reset();
    expect(stateOf(run)).not.toHaveProperty('cueCutBeforeTick');
  });

  /** A run built as the app builds one, with its recording begun. */
  function recordedRun(mechanics: Partial<MechanicsConfig>) {
    const start: Coordinate = [...ZULRAH_PLAYER_START];
    const engine = createSimulationEngineForNewRun({
      encounterConfig: { kind: 'zulrah', mechanics: { infiniteHealth: true, ...mechanics } },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: {},
      combatSupplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      combatSeed: 21,
    });
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, start, engine.getState(), []);
    return { start, engine, recorder };
  }

  // A rebuild applies the first tick's settings, then its picks, whichever came first live.
  it.each(
    (['chip, then edit', 'edit, then chip'] as const).flatMap(
      (order) =>
        [
          { order, changed: 'Start at', edit: { zulrahStartPhase: 'melee' }, chip: 'jad', opensOn: [1, 8] },
          {
            order,
            changed: 'Start at, the chip the Opening',
            edit: { zulrahStartPhase: 'jad' },
            chip: 'opening',
            opensOn: [null, 0],
          },
          { order, changed: 'the rotation pin', edit: { zulrahRotation: '3' }, chip: 'jad', opensOn: [3, 9] },
        ] as const,
    ),
  )('opens on the chip, live and rebuilt, both before the first tick: $order ($changed)', ({
    order,
    edit,
    chip,
    opensOn: [rotation, phaseIndex],
  }) => {
    const { start, engine, recorder } = recordedRun({ zulrahRotation: '1' });
    const pickChip = () => {
      recorder.recordAction(chipAction(chip));
      engine.applyAction(chipAction(chip));
    };
    if (order === 'chip, then edit') pickChip();
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), ...edit });
    if (order === 'edit, then chip') pickChip();
    for (let tick = 1; tick <= 30; tick++) {
      engine.advanceTick([...start]);
      recorder.recordFrame(tick, start, engine.getState(), engine.getLastTickEvents());
      const live = engine.getEncounterSnapshot();
      if (tick === 1 && live.kind === 'zulrah')
        expect(live.state).toMatchObject({ stage: 'emerging', rotation, phaseIndex });
      const config = recorder.getRunConfig();
      if (!config) throw new Error('No run config');
      const rebuilt = reconstructReplayPrefix(config, recorder.exportData().frames, tick, null);
      if (!rebuilt) throw new Error('The run could not be rebuilt');
      expect(diffResumableState(engine.getState(), rebuilt.getState()), `tick ${tick}`).toEqual([]);
      expect(rebuilt.getEncounterSnapshot(), `tick ${tick}`).toEqual(live);
    }
  });

  it.each([
    ['the Opening chip', 'opening', 20],
    ['the Melee chip', 'melee', 20],
    ['the Jad chip', 'jad', 20],
    ['a run yet to start', null, 0],
  ] as const)('reports HP set by the slider before %s comes up, live and rebuilt', (_name, chip, at) => {
    const { start, engine, recorder } = recordedRun({ zulrahRotation: '1' });
    const act = (action: EngineAction) => {
      recorder.recordAction(action);
      engine.applyAction(action);
    };
    const advance = () => {
      engine.advanceTick([...start]);
      recorder.recordFrame(engine.currentTick, start, engine.getState(), engine.getLastTickEvents());
    };
    const hps = () => {
      const { npcs, encounter } = engine.getState();
      if (encounter.kind !== 'zulrah') throw new Error('Not a Zulrah run');
      return { npc: npcs.find((npc) => npc.id === ZULRAH_ACTOR_ID)?.hp, encounter: encounter.state.hp };
    };
    while (engine.currentTick < at) advance();
    if (chip) act(chipAction(chip));
    act({ type: 'setBossHp', hp: 245 });
    expect(hps(), 'held').toEqual({ npc: 245, encounter: 245 });
    for (let i = 1; i <= 3; i++) {
      advance();
      expect(hps(), `tick ${i}`).toEqual({ npc: 245, encounter: 245 });
      const config = recorder.getRunConfig();
      if (!config) throw new Error('No run config');
      const rebuilt = reconstructReplayPrefix(config, recorder.exportData().frames, engine.currentTick, null);
      if (!rebuilt) throw new Error('The run could not be rebuilt');
      expect(diffResumableState(engine.getState(), rebuilt.getState()), `tick ${i}`).toEqual([]);
      expect(rebuilt.getEncounterSnapshot(), `tick ${i}`).toEqual(engine.getEncounterSnapshot());
    }
  });

  it.each([
    'opening',
    'melee',
    'jad',
  ] as const)('wins the fight when the slider goes to 0 before %s comes up', (chip) => {
    const run = startRun(1);
    while (run.world.tick < 20) run.tick();
    pick(run, chip);
    const picked = run.world.tick;
    expect(run.engine.setBossHp(0)).toBe(0);
    expect(stateOf(run).hp).toBe(0);
    run.tick();
    expect(stateOf(run)).toMatchObject({ stage: 'defeated', hp: 0 });
    expect(run.zulrah()).toBeUndefined();
    for (let i = 0; i < 12; i++) {
      run.tick();
      expect(stateOf(run)).toMatchObject({ stage: 'defeated', hp: 0 });
      expect(run.world.pendingHits).toEqual([]);
      expect(cloudsOf(run)).toEqual([]);
    }
    expect(run.encounter.getOutcome()).toMatchObject({ phase: 'victory', decisiveTick: picked });

    // Back up before the next tick, it lives and comes up on that health.
    const revived = startRun(1);
    while (revived.world.tick < 20) revived.tick();
    pick(revived, chip);
    revived.engine.setBossHp(0);
    revived.engine.setBossHp(245);
    revived.tick();
    expect(stateOf(revived)).toMatchObject({ stage: 'emerging', hp: 245 });
    expect(zulrahOf(revived)).toMatchObject({ alive: true, hidden: false, vitals: { hp: 245 } });
  });

  it('rebuilds a recorded run with a set start and chips tick for tick', () => {
    const { start, engine, recorder } = recordedRun({ zulrahRotation: 'random', zulrahStartPhase: 'jad' });
    const picks = new Map<number, ZulrahStartPhase>([
      [40, 'melee'],
      [41, 'melee'],
      [75, 'opening'],
      [120, 'jad'],
    ]);
    const live: unknown[] = [];
    for (let tick = 1; tick <= 200; tick++) {
      const phase = picks.get(tick);
      if (phase) {
        const action = chipAction(phase);
        recorder.recordAction(action);
        engine.applyAction(action);
      }
      engine.advanceTick([...start]);
      recorder.recordFrame(tick, start, engine.getState(), engine.getLastTickEvents());
      live.push(structuredClone(engine.getEncounterSnapshot()));
    }
    const config = recorder.getRunConfig();
    if (!config) throw new Error('No run config');
    const frames = recorder.getReconstructionFrames();
    const rebuilt = reconstructReplayPrefix(config, frames, 0, null);
    if (!rebuilt) throw new Error('The run could not be rebuilt');
    for (let tick = 1; tick <= 200; tick++) {
      const frame = frames[tick];
      const recorded = recorder.getFrame(tick);
      if (!frame || !recorded) throw new Error(`No frame ${tick}`);
      for (const action of frame.actions) rebuilt.applyAction(action);
      rebuilt.advanceTick(frame.input);
      expect(diffResumableState(recorded.state, rebuilt.getState()), `tick ${tick}`).toEqual([]);
      expect(rebuilt.getEncounterSnapshot(), `tick ${tick}`).toEqual(live[tick - 1]);
    }
  });
});
