import type { EncounterContext, EncounterPartyMember } from '../../core/encounters/types';
import type { WorldState } from '../../core/WorldState';
import type { Coordinate } from '../../types/simulation';

type PlayerControlOps = Pick<
  EncounterContext,
  | 'teleportPlayer'
  | 'forceMovePlayer'
  | 'walkPlayerTo'
  | 'drainPlayerPrayer'
  | 'lockPlayerActionsUntil'
  | 'bindPlayerMovementUntil'
  | 'releasePlayerMovementBind'
  | 'replacePlayerInventoryItem'
  | 'party'
>;

function unexpected(name: keyof PlayerControlOps): never {
  throw new Error(`${name} was called on a hand-built context; drive a real SimulationEngine to test player control`);
}

/**
 * The engine-owned player-control operations, as stubs that throw, for tests that build an
 * `EncounterContext` (or a hook context) by hand and do not exercise player control. Never give
 * them behavior: a teleport, a forced move, an action lock or a bind is tested against a real
 * `SimulationEngine`.
 */
export function createUnusedPlayerControlOps(): PlayerControlOps {
  return {
    teleportPlayer: () => unexpected('teleportPlayer'),
    forceMovePlayer: () => unexpected('forceMovePlayer'),
    walkPlayerTo: () => unexpected('walkPlayerTo'),
    drainPlayerPrayer: () => unexpected('drainPlayerPrayer'),
    lockPlayerActionsUntil: () => unexpected('lockPlayerActionsUntil'),
    bindPlayerMovementUntil: () => unexpected('bindPlayerMovementUntil'),
    releasePlayerMovementBind: () => unexpected('releasePlayerMovementBind'),
    replacePlayerInventoryItem: () => unexpected('replacePlayerInventoryItem'),
    party: [],
  };
}

/** The party of a hand-built context: `world`'s user alone, standing on `position`, with the same throwing stubs. */
export function createSoloParty(world: WorldState, position: Coordinate): readonly EncounterPartyMember[] {
  const actor = world.getPlayer();
  if (actor === null) return [];
  return [
    {
      id: actor.id,
      name: 'Player',
      actor,
      position,
      inputs: { equipmentSlotClicks: [], interfaceClicks: [], usedItemIds: [] },
      rollCombat: () => {
        throw new Error('rollCombat was called on a hand-built party member; drive a real SimulationEngine instead');
      },
      setProtectionPrayer: () => {},
      disableProtectionPrayersUntil: () => {},
      teleport: () => unexpected('teleportPlayer'),
      forceMove: () => unexpected('forceMovePlayer'),
      walkTo: () => unexpected('walkPlayerTo'),
      drainPrayer: () => unexpected('drainPlayerPrayer'),
      lockActionsUntil: () => unexpected('lockPlayerActionsUntil'),
      bindMovementUntil: () => unexpected('bindPlayerMovementUntil'),
      releaseMovementBind: () => unexpected('releasePlayerMovementBind'),
      replaceInventoryItem: () => unexpected('replacePlayerInventoryItem'),
    },
  ];
}
