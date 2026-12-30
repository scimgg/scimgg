import type { TickEvents } from '../../core/events/TickEvents';
import type { Coordinate } from '../../types/simulation';

/** The event that carries one of the room's server-played sounds. */
export const BANDOS_AUDIO_EVENT = 'bandos_audio';

/**
 * The sounds the server sends for Graardor and his sergeants, each on the tick of its cause
 * (docs/architecture/audio-sound-ids.md, General Graardor). The sounds on Graardor's own clips are
 * frame sounds the cache plays, so none of them is here.
 */
export type BandosAudioCue =
  | 'graardorPunch'
  | 'graardorHit'
  | 'graardorDeath'
  | 'strongstackSwing'
  | 'steelwillCast'
  | 'spellHit'
  /** A spell or a slam that fails, as it arrives. */
  | 'attackFail'
  | 'grimspikeThrow'
  | 'sergeantHit'
  | 'sergeantDeath';

export interface BandosAudioEvent {
  readonly type: typeof BANDOS_AUDIO_EVENT;
  readonly cue: BandosAudioCue;
  /** The tile an area sound plays at. The bare sounds carry none. */
  readonly position?: Coordinate;
  /** Client cycles from this tick to the sound: a projectile's flight, for the sound of its result. */
  readonly delayCycles?: number;
}

export function emitBandosAudio(
  tickEvents: TickEvents,
  cue: BandosAudioCue,
  position?: Coordinate,
  delayCycles?: number,
): void {
  tickEvents.emit({
    type: BANDOS_AUDIO_EVENT,
    cue,
    ...(position ? { position: [position[0], position[1]] as Coordinate } : {}),
    ...(delayCycles === undefined ? {} : { delayCycles }),
  } satisfies BandosAudioEvent);
}
