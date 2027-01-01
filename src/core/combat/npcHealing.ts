import type { NpcActor } from '../actors/NpcActor';
import type { TickEvents } from '../events/TickEvents';
import { canReceiveHealing } from '../npcDeath';
import { isHealthHeld } from './npcHealthHold';

/**
 * Heals an NPC, up to its maximum, and shows the heal splat. Returns what it healed. A boss whose health is held
 * (`isHealthHeld`) takes no `combat` heal; a `phase` heal, the script's own step into the boss's next phase, always lands.
 */
export function applyNpcHealing(
  target: NpcActor | null | undefined,
  amount: number,
  events: TickEvents,
  kind: 'combat' | 'phase' = 'combat',
): number {
  if (!target || !canReceiveHealing(target) || amount <= 0) return 0;
  if (kind === 'combat' && isHealthHeld(target)) return 0;
  const applied = Math.min(amount, target.vitals.maxHp - target.vitals.hp);
  if (applied <= 0) return 0;
  target.vitals = { ...target.vitals, hp: target.vitals.hp + applied };
  events.emit({ type: 'hitsplat_spawned', targetId: target.id, amount: applied, hitsplatType: 'heal' });
  return applied;
}
