import type { ActorId } from '../../core/actors/types';
import type { EmittableGameEvent, TickEvents } from '../../core/events/TickEvents';

// The overhead lines are the ToB Mistake Tracker plugin's, verbatim: QuestingPet/TobMistakeTracker
// (BSD-2-Clause, Copyright (c) 2021, Questing Pet), TobMistake.java lines 25–32 at 8db1f59e.
// https://github.com/QuestingPet/TobMistakeTracker/blob/8db1f59e1855bc96137e216521cf2ce7b5e29e28/src/main/java/com/tobmistaketracker/TobMistake.java#L25-L32
const MISTAKE_MESSAGES = {
  bounce: 'Bye!',
  bomb: "I'm eating cabbages!",
  meleeTanked: "I'm PKing my team!",
  meleeChanced: 'Was I lucky?',
  web: 'I was stuck in a web!',
  tornado: "I'm healing Verzik!",
} as const;

/** Over the head of `playerId`, who made it: the plugin shows every raider's. */
export function emitVerzikMistake(events: TickEvents, playerId: ActorId, mistake: keyof typeof MISTAKE_MESSAGES): void {
  events.emit({
    type: 'overhead_text',
    anchor: { kind: 'actor', actorId: playerId },
    overheadText: MISTAKE_MESSAGES[mistake],
    overheadTextPlugin: 'tobMistakes',
    durationCycles: 90,
  });
}

/**
 * Clears `playerId`'s overhead: a practice jump replaces the fight a line was about. An empty text
 * with no duration is the overlay's clear.
 */
export function clearVerzikMistake(playerId: ActorId): EmittableGameEvent {
  return {
    type: 'overhead_text',
    anchor: { kind: 'actor', actorId: playerId },
    overheadText: '',
    durationCycles: 0,
  };
}
