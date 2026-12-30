import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyStats } from '../../types/equipmentStats';
import type { Inventory } from '../../types/inventory';
import {
  cloneBaseStats,
  createDefaultPoisonState,
  createDefaultRunEnergy,
  createDefaultSpecialAttack,
  createDefaultTimers,
  type PlayerStats,
} from '../../types/playerState';
import { type Coordinate, createDefaultPrayerState, type TickNumber } from '../../types/simulation';
import type { PlayerActor } from '../actors/PlayerActor';
import type { ActorId } from '../actors/types';

/** A player character at the start of a run, wearing nothing yet. */
export function createPlayerActor(
  id: ActorId,
  startPos: Coordinate,
  baseStats: PlayerStats,
  inventory: Inventory,
): PlayerActor {
  const stats = cloneBaseStats(baseStats);
  const prayerState = createDefaultPrayerState();
  prayerState.points = stats.prayer.current;
  prayerState.maxPoints = stats.prayer.max;
  return {
    id,
    kind: 'player',
    alive: true,
    position: startPos,
    previousPosition: startPos,
    facing: 1024, // North
    size: 1,
    vitals: {
      hp: stats.hitpoints.current,
      maxHp: stats.hitpoints.max,
    },
    movementPath: [],
    isMoving: false,
    isRunning: false,
    history: new Map<TickNumber, Coordinate>(),
    activePrayer: null,
    boostPrayers: [],
    independentPrayers: [],
    prayerState,
    stats,
    poisonState: createDefaultPoisonState(),
    specialAttack: createDefaultSpecialAttack(),
    combatTimers: createDefaultTimers(),
    inventory,
    combatSupplies: createEmptyCombatSupplies(),
    isRunEnabled: true,
    isSpecialAttackActive: false,
    runEnergy: createDefaultRunEnergy(),
    ctrlClickOverride: false,
    equipment: {},
    equipmentStats: createEmptyStats(),
    pendingInputOps: [],
    cooldownTracks: { food: 0, potion: 0, combo_food: 0 },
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
  };
}
