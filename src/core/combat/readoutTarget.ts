import type { ActorId } from '../actors/types';

/**
 * Whether a boss readout shows `npc` yet: from its spawn tick. An encounter may add a boss before
 * it (TzKal-Zuk rises at C-8 of wave 69's intro, but his spawn tick is control C, as the game opens
 * his HP bar then).
 */
export function isBossPresented(npc: { readonly spawnTick?: number }, currentTick: number): boolean {
  return npc.spawnTick === undefined || npc.spawnTick <= currentTick;
}

/**
 * The NPC the damage readouts are about, for the engine's projection and every surface that names or measures it: the
 * one the player attacks, or last attacked, as a manual cast ends the interaction; else the boss.
 */
export function readoutTarget<T extends { readonly id: ActorId; readonly role?: string; readonly spawnTick?: number }>(
  npcs: readonly T[],
  player: { readonly attackTarget: ActorId | null; readonly lastAttackTarget?: ActorId | null },
  currentTick: number,
): T | undefined {
  const targetId = player.attackTarget ?? player.lastAttackTarget;
  return (
    (targetId ? npcs.find(({ id }) => id === targetId) : undefined) ??
    npcs.find((npc) => npc.role === 'boss' && isBossPresented(npc, currentTick))
  );
}
