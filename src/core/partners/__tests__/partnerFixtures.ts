import { createEmptyInventory, type Inventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { PartnerNpc, PartnerSelf, PartnerView } from '../view';

export const SHARK = 385;
export const SUPER_RESTORE_4 = 3024;

export function carrying(...ids: number[]): Inventory {
  const inventory = createEmptyInventory();
  for (const [index, id] of ids.entries()) inventory[index] = { id };
  return inventory;
}

/** A healthy partner on [10, 10] at tick 100, its attack ready on 103. */
export function selfWith(changes: Partial<PartnerSelf> = {}): PartnerSelf {
  return {
    id: 'player',
    tile: [10, 10],
    alive: true,
    hp: 99,
    maxHp: 99,
    prayerPoints: 99,
    stats: createDefaultStats(),
    protection: null,
    boosts: [],
    inventory: createEmptyInventory(),
    equipment: {},
    itemCooldowns: { food: 0, potion: 0, combo_food: 0 },
    timers: {
      markOfDarknessActiveTicks: 0,
      markOfDarknessCooldownTicks: 0,
      saturatedHeartCooldownTicks: 0,
      overloadTicks: 0,
      prayerEnhanceTicks: 0,
      staminaTicks: 0,
    },
    running: true,
    runEnergy: 100,
    next: { move: true, attack: true, inputs: true },
    walkTarget: null,
    attackTarget: null,
    attacking: false,
    nextAttackTick: 103,
    attackSpeed: 5,
    attackSpeedup: 0,
    attackRange: 10,
    meleeReach: 'cardinal',
    inFlight: [],
    ...changes,
  };
}

export const BOSS: PartnerNpc = {
  id: 'boss',
  archetype: 'boss',
  tile: [10, 15],
  size: 3,
  clickable: true,
};

export function viewWith(self: Partial<PartnerSelf> = {}, npcs: readonly PartnerNpc[] = [BOSS]): PartnerView {
  return { tick: 100, self: selfWith(self), party: [], npcs, objects: [] };
}
