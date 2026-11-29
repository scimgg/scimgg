import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import { createEmptyInventory } from '../../../../types/inventory';
import {
  createDefaultPoisonState,
  createDefaultRunEnergy,
  createDefaultSpecialAttack,
  createDefaultStats,
  createDefaultTimers,
} from '../../../../types/playerState';
import { type Coordinate, createDefaultPrayerState } from '../../../../types/simulation';
import type { NpcActor } from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';

/**
 * A complete player at [10, 5] with 99s, no gear, no prayers, nothing armed and no manual cast, engaged
 * and free to attack: the baseline the attack-flow suites start from. Each suite sets its own gear,
 * target and style through `overrides`.
 */
export function baselinePlayer(overrides: Partial<PlayerActor> = {}): PlayerActor {
  return {
    id: 'player',
    kind: 'player',
    alive: true,
    position: [10, 5],
    previousPosition: [10, 5],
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
    prayerState: createDefaultPrayerState(),
    stats: createDefaultStats(),
    poisonState: createDefaultPoisonState(),
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: createDefaultTimers(),
    inventory: createEmptyInventory(),
    combatSupplies: createEmptyCombatSupplies(),
    isRunEnabled: true,
    isSpecialAttackActive: false,
    runEnergy: createDefaultRunEnergy(),
    ctrlClickOverride: false,
    equipment: {},
    equipmentStats: createEmptyStats(),
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
    pendingInputOps: [],
    pendingItemPickup: null,
    activeEffects: [],
    quickPrayersActive: false,
    attackTarget: null,
    autoAttackPause: null,
    attackInteractionActive: true,
    manualCastSpell: null,
    selectedAttackStyleIndex: 0,
    pendingConflictionAttack: null,
    xpCounters: {},
    ...overrides,
  };
}

/** Level 1 in everything with no bonuses: every accuracy roll a low draw makes lands. */
const BASELINE_NPC_STATS = {
  levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
  offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
  defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
} satisfies NonNullable<NpcActor['formulaStats']>;

/** A complete idle 1x1 NPC with 1000 hitpoints and {@link BASELINE_NPC_STATS}. */
export function baselineNpc(id: string, position: Coordinate, overrides: Partial<NpcActor> = {}): NpcActor {
  return {
    id,
    kind: 'npc',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp: 1000, maxHp: 1000 },
    npcTypeId: 1,
    archetypeId: 'baseline',
    history: new Map(),
    combat: {
      attackSpeed: 4,
      attackStyle: 'melee',
      attackRange: 1,
      nextActionTick: 0,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
      lastAttackTick: null,
    },
    formulaStats: BASELINE_NPC_STATS,
    ...overrides,
  };
}
