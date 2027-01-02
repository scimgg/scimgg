import type { ActorBase } from '../actors/ActorBase';
import type { TickEvents } from '../events/TickEvents';
import type { OverheadTextSegment } from '../events/types';
import { isPartner } from './playerIds';

/** A chat line only `reader` sees, so a partner's is not sent: the chat is the user's. */
export function sendGameMessage(
  tickEvents: TickEvents,
  reader: Pick<ActorBase, 'id' | 'kind'>,
  segments: readonly OverheadTextSegment[],
): void {
  if (!isPartner(reader)) tickEvents.emit({ type: 'game_message', kind: 'game', segments });
}
