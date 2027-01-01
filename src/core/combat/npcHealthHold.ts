import type { NpcActor } from '../actors/NpcActor';

/**
 * Infinite Boss Health: while it is on, hits, heals and regeneration leave the boss's hitpoints where they are.
 * Everything that changes an NPC's hitpoints in a fight asks here. What sets them outright still does: the Practice
 * slider and phase chips, and a fight that opens a phase on a health of its own.
 */
export function isHealthHeld(npc: Readonly<Pick<NpcActor, 'bossHealthHeld' | 'bossHealth' | 'role'>>): boolean {
  return npc.bossHealthHeld === true && (npc.bossHealth ?? npc.role === 'boss');
}

/** The most that hits can still take off this NPC: its hitpoints, or no limit while they are held. */
export function damageableHitpoints(npc: Readonly<NpcActor>): number {
  return isHealthHeld(npc) ? Number.POSITIVE_INFINITY : npc.vitals.hp;
}
