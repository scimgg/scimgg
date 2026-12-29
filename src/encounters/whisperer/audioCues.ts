import type { TickEvents } from '../../core/events/TickEvents';
import type { Coordinate } from '../../types/simulation';
import { WHISPERER_AUDIO_EVENT } from '../../types/whisperer';

/** The sounds the server plays in the fight, each on the tick of its cause (`src/audio/whispererAudioRules.ts`). */
export type WhispererAudioCue =
  | 'knockBack'
  | 'rangedImpact'
  | 'magicImpact'
  | 'tentacleRise'
  | 'tentacleLash'
  | 'tentacleSplash'
  | 'tentacleHit'
  | 'bossHit'
  | 'melee'
  | 'pulse'
  | 'crossing'
  | 'seedStomp'
  | 'seedsEnd'
  | 'seedsEndShadow'
  | 'screechRise'
  | 'screechBlast'
  | 'soulsCast'
  | 'soulsLand'
  | 'soulDeath'
  | 'soulsReturn'
  | 'soulsEnd'
  | 'soulsReward'
  | 'bindCast'
  | 'bindLand'
  | 'enrageHeal';

/** `position` places the cue's area sounds; the bare sounds ignore it. */
export function emitWhispererAudio(
  tickEvents: Pick<TickEvents, 'emit'>,
  cue: WhispererAudioCue,
  position?: Readonly<Coordinate>,
): void {
  tickEvents.emit({ type: WHISPERER_AUDIO_EVENT, cue, ...(position ? { position: [position[0], position[1]] } : {}) });
}
