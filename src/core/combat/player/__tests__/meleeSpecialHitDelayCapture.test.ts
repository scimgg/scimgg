import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import { createDefaultSpecialAttack } from '../../../../types/playerState';
import type { NpcActor } from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { setArenaConfig } from '../../../constants';
import { TickEvents } from '../../../events/TickEvents';
import { isCoreEvent } from '../../../events/types';
import { WorldState } from '../../../WorldState';
import { CombatSystem } from '../../CombatSystem';
import { planPlayerAttack } from '../../playerAttackPlanning';
import { resolvePlayerAttack } from '../../playerAttackResolution';
import type { ReadyPlayerAttackPlan } from '../../playerAttackTypes';
import type { PlayerAutoAttackDeps } from '../PlayerAutoAttackSystem';
import { processPlayerAutoAttack } from '../PlayerAutoAttackSystem';
import { selectPlayerAttackProfile } from '../playerAttackProfileSelection';
import {
  type CapturedMeleeSwing,
  ELDER_MAUL_CAPTURED_SWINGS,
  SLICE_AND_DICE_CAPTURED_SPECIALS,
} from './fixtures/meleeSpecialHitDelayCapture';

/**
 * The two melee attacks whose hitsplats land later than a tick after the swing, against every clean
 * captured swing (`fixtures/meleeSpecialHitDelayCapture.ts`): the elder maul's Pulverize, and the
 * last two splats of the dragon claws' Slice and Dice.
 */
const ELDER_MAUL_IDS = [21003, 27100];
const DRAGON_CLAWS = 13652;
const PULVERIZE_SEQUENCE = 11124;
const PLAYER_TILE: [number, number] = [10, 9];
const TARGET_TILE: [number, number] = [10, 10];

function attacker(weaponId: number, special: boolean): PlayerActor {
  return {
    id: 'player',
    kind: 'player',
    alive: true,
    position: PLAYER_TILE,
    previousPosition: PLAYER_TILE,
    facing: 0,
    size: 1,
    vitals: { hp: 99, maxHp: 99 },
    movementPath: [],
    isMoving: false,
    isRunning: false,
    history: new Map(),
    activePrayer: null,
    boostPrayers: [],
    independentPrayers: [],
    prayerState: { points: 99, maxPoints: 99, drainCounter: 0, activePrayers: [], prayerActivationTicks: {} },
    stats: Object.fromEntries(
      ['attack', 'strength', 'defence', 'ranged', 'magic', 'prayer', 'hitpoints', 'agility'].map((skill) => [
        skill,
        { current: 99, max: 99 },
      ]),
    ),
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: { markOfDarknessActiveTicks: 0, statBoostDecayTick: 100 },
    inventory: Array(28).fill(null),
    combatSupplies: createEmptyCombatSupplies(),
    isRunEnabled: true,
    isSpecialAttackActive: special,
    runEnergy: { energy: 10000 },
    ctrlClickOverride: false,
    equipment: { weapon: weaponId },
    equipmentStats: { ...createEmptyStats(), attackSlash: 100, attackCrush: 100, meleeStrength: 120 },
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    pendingInputOps: [],
    quickPrayersActive: false,
    activeEffects: [],
    attackTarget: 'target',
    autoAttackPause: null,
    selectedAttackStyleIndex: 0,
    pendingConflictionAttack: null,
    manualCastSpell: null,
    attackInteractionActive: true,
    xpCounters: {},
  } as unknown as PlayerActor;
}

function target(): NpcActor {
  return {
    id: 'target',
    kind: 'npc',
    alive: true,
    position: TARGET_TILE,
    previousPosition: TARGET_TILE,
    facing: 0,
    size: 1,
    vitals: { hp: 10_000, maxHp: 10_000 },
    combat: { attackSpeed: 4, attackStyle: 'melee', attackRange: 1, nextActionTick: 0, targetId: null, animations: {} },
    npcTypeId: 2668,
    debuffs: {},
    formulaStats: {
      levels: { attack: 1, strength: 1, defence: 100, ranged: 1, magic: 1 },
      offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
      defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
    },
  } as unknown as NpcActor;
}

type LandedTick = { readonly afterSwing: number; readonly splats: number; readonly defenceDrain: number | undefined };

/**
 * Swings once through the real attack system, then lands the queued hits tick by tick. `random`
 * drives every roll; the default lands each accuracy roll with a mid-range damage roll.
 */
function swing(weaponId: number, special: boolean, random: () => number = () => 0.5): LandedTick[] {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
  const SWING_TICK = 100;
  const player = attacker(weaponId, special);
  const npc = target();
  const world = new WorldState();
  world.tick = SWING_TICK;
  world.actors.set(player.id, player);
  world.actors.set(npc.id, npc);
  const combatSystem = new CombatSystem({ random });
  const deps: PlayerAutoAttackDeps = {
    world,
    tickEvents: new TickEvents(),
    combatSystem,
    infiniteHealth: true,
    onDamageApplied: () => {},
    combatSupplies: createEmptyCombatSupplies(),
    lookupItemStats: () => createEmptyStats(),
    random,
  };
  deps.tickEvents.setTick(SWING_TICK);
  processPlayerAutoAttack(player, deps);
  const started = deps.tickEvents.flush().find((event) => isCoreEvent(event, 'attack_started'));
  if (!started || !isCoreEvent(started, 'attack_started')) throw new Error('No attack launched');
  expect(started.usingSpecialAttack === true).toBe(special);

  const landed: LandedTick[] = [];
  for (let afterSwing = 0; afterSwing <= 4; afterSwing++) {
    world.tick = SWING_TICK + afterSwing;
    deps.tickEvents.setTick(world.tick);
    combatSystem.processPendingHits(world, {
      events: deps.tickEvents,
      infiniteHealth: true,
      onDamageApplied: () => {},
    });
    const splats = deps.tickEvents
      .flush()
      .filter((event) => isCoreEvent(event, 'hitsplat_spawned') && event.targetId === npc.id).length;
    landed.push({ afterSwing, splats, defenceDrain: npc.debuffs?.defenceDrain });
  }
  expect(world.pendingHits).toHaveLength(0);
  return landed;
}

/** The ticks after the swing on which splats land, once per splat. */
function splatTicks(landed: readonly LandedTick[]): number[] {
  return landed.flatMap(({ afterSwing, splats }) => Array<number>(splats).fill(afterSwing));
}

afterEach(() => {
  setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true);
});

describe('elder maul', () => {
  const specials = ELDER_MAUL_CAPTURED_SWINGS.filter((swing) => swing.sequence === PULVERIZE_SEQUENCE);
  const ordinary = ELDER_MAUL_CAPTURED_SWINGS.filter((swing) => swing.sequence !== PULVERIZE_SEQUENCE);
  const capturedTicks = (swings: readonly CapturedMeleeSwing[]) =>
    new Set(swings.flatMap((swing) => swing.splats.map(([afterSwing]) => afterSwing)));

  it('reads 16 specials landing two ticks after the swing and 4 ordinary swings landing one tick after', () => {
    expect(specials).toHaveLength(16);
    expect(ordinary).toHaveLength(4);
    expect(capturedTicks(specials)).toEqual(new Set([2]));
    expect(capturedTicks(ordinary)).toEqual(new Set([1]));
  });

  it.each(ELDER_MAUL_IDS)('lands %i Pulverize where the captures do, and its ordinary swing a tick earlier', (id) => {
    expect(new Set(splatTicks(swing(id, true)))).toEqual(capturedTicks(specials));
    expect(new Set(splatTicks(swing(id, false)))).toEqual(capturedTicks(ordinary));
  });

  it('drains Defence with the delayed hitsplat, not on the swing', () => {
    // A 35% drain of the target's 100 Defence (/w/Elder_maul).
    expect(swing(21003, true).map(({ defenceDrain }) => defenceDrain ?? 0)).toEqual([0, 0, 35, 35, 35]);
  });
});

describe('dragon claws Slice and Dice', () => {
  it('lands its first two splats a tick after the swing and its last two a tick later', () => {
    expect(splatTicks(swing(DRAGON_CLAWS, true))).toEqual([1, 1, 2, 2]);
    // Every roll missing lands the all-miss outcome on the same ticks.
    expect(splatTicks(swing(DRAGON_CLAWS, true, () => 0.999))).toEqual([1, 1, 2, 2]);
  });

  // The first-landing attempt and its total are pinned, so any captured damage can be reproduced
  // whatever the max hit. The plan's delivery is the ordinary melee tick.
  const profile = selectPlayerAttackProfile({ weaponId: DRAGON_CLAWS, targetSize: 1, isSpecialAttack: true });
  if (profile === null) throw new TypeError('Expected a Slice and Dice profile');
  const planned = planPlayerAttack({
    attacker: { kind: 'player', levels: { attack: 99, strength: 99, defence: 99, ranged: 99, magic: 99 } },
    target: {
      kind: 'npc',
      levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
      offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
      defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
    },
    formulaStyle: 'melee_slash',
    equipmentStats: createEmptyStats(),
    prayerMultipliers: {
      attack: 1,
      strength: 1,
      defence: 1,
      ranged: 1,
      rangedStrength: 1,
      magic: 1,
      magicDamage: 1,
    },
    attackSpeedTicks: 4,
    delivery: { style: 'melee', attackKind: 'melee_slash', impactDelayTicks: 1 },
    application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
    profile,
    rangedDefenceType: 'standard',
  });
  if (planned.kind !== 'ready') throw new TypeError('Expected a ready Slice and Dice plan');
  const plan: ReadyPlayerAttackPlan = planned;

  /** The splats as `[ticks after the swing, damage]` when attempt `branch` is the first to land, rolling `total`. */
  function landedSplats(branch: number, total: number): [number, number][] {
    const selection = plan.branchSelection;
    if (selection === undefined) throw new TypeError('Expected a branch selection');
    const pinnedAttempt = { chance: 0.5, total: { minimumInclusive: total, maximumInclusive: total } };
    const attempts = [pinnedAttempt, ...selection.attempts.slice(1).map(() => pinnedAttempt)] as const;
    const pinned = { ...plan, branchSelection: { ...selection, attempts } };
    const rolls = [...Array<number>(branch).fill(0.999), 0, 0];
    return resolvePlayerAttack(pinned, () => rolls.shift() ?? 0).hits.map((hit, index) => [
      plan.hits[index]?.impactDelayTicks ?? Number.NaN,
      hit.rolledDamage,
    ]);
  }

  /** Every first-landing attempt whose split reproduces the capture's splats, ticks included. */
  function matchingBranches(captured: CapturedMeleeSwing): number[] {
    const branches = plan.branchSelection?.attempts.map((_, branch) => branch) ?? [];
    return branches.filter((branch) =>
      Array.from({ length: 101 }, (_, total) => total).some(
        (total) => JSON.stringify(landedSplats(branch, total)) === JSON.stringify(captured.splats),
      ),
    );
  }

  it.each(SLICE_AND_DICE_CAPTURED_SPECIALS)('lands $capture $tick as captured', (captured) => {
    expect(matchingBranches(captured)).toHaveLength(1);
  });

  it('covers the first, second and fourth attempts landing first; the third is unobserved', () => {
    const counts = [0, 0, 0, 0];
    for (const captured of SLICE_AND_DICE_CAPTURED_SPECIALS) {
      for (const branch of matchingBranches(captured)) counts[branch] = (counts[branch] ?? 0) + 1;
    }
    expect(counts).toEqual([20, 6, 0, 1]);
  });
});
