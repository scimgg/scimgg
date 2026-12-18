import type { NpcActor } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import type { EncounterContext } from '../../core/encounters/types';
import { type EncounterVisualBatch, emitEncounterVisual } from '../../core/events/encounterVisual';
import type { TickEvents } from '../../core/events/TickEvents';
import { NPC_OVERHEAD_TEXT_CYCLES } from '../../core/events/types';
import { npcProjectileSource } from '../../npcs/projectileCue';
import type { Coordinate } from '../../types/simulation';

export function emitVerzikDialogue(events: TickEvents, actorId: ActorId, text: string): void {
  events.emit({
    type: 'overhead_text',
    anchor: { kind: 'actor', actorId },
    overheadText: text,
    durationCycles: NPC_OVERHEAD_TEXT_CYCLES,
  });
}

export function emitVerzikCue(
  ctx: EncounterContext,
  npc: NpcActor,
  clipId: string,
  {
    delayCycles = 0,
    projectiles = [],
    graphics = [],
  }: Partial<Pick<EncounterVisualBatch, 'projectiles' | 'graphics'>> & { delayCycles?: number } = {},
): void {
  emitEncounterVisual(ctx.tickEvents, {
    animations: [{ actorId: npc.id, clipId, delayCycles }],
    projectiles,
    graphics,
  });
}

/**
 * Turns `npc` toward `tile` from its projectile source, truncating the bearing as the captured turns
 * do (A:t92). Not the core facing rounding: see the call sites' captures.
 */
export function faceTile(npc: NpcActor, [x, y]: Coordinate): void {
  const [sourceX, sourceY] = npcProjectileSource(npc);
  const dx = x + 0.5 - sourceX;
  const dy = y + 0.5 - sourceY;
  if (dx !== 0 || dy !== 0) npc.facing = Math.trunc(Math.atan2(-dx, -dy) * (2048 / (2 * Math.PI))) & 2047;
}
