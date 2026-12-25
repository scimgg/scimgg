import { BANDOS_AUDIO_EVENT, type BandosAudioCue } from '../npcs/bandos/audioCues';
import { coordinateFrom, play, type SoundRules, silent } from './EventAudioPlayer';

/** Every area sound of the room has this range. The rest are bare `synth_sound`s. */
const AREA_RANGE = 10;

/**
 * General Graardor's and his sergeants' server-played sounds, read off capture K12
 * (docs/architecture/audio-sound-ids.md, General Graardor). The sounds on Graardor's clips are frame
 * sounds that `FrameSoundTracker` plays from the cache: listing one here would play it twice.
 */
const CUE_SOUNDS: Readonly<Record<BandosAudioCue, { readonly id: number; readonly area?: true }>> = {
  graardorPunch: { id: 3871 },
  graardorHit: { id: 3867 },
  graardorDeath: { id: 3838 },
  strongstackSwing: { id: 469 },
  steelwillCast: { id: 3868, area: true },
  spellHit: { id: 3873, area: true },
  attackFail: { id: 227, area: true },
  grimspikeThrow: { id: 3841, area: true },
  sergeantHit: { id: 472 },
  sergeantDeath: { id: 471 },
};

function isCue(value: unknown): value is BandosAudioCue {
  return typeof value === 'string' && Object.hasOwn(CUE_SOUNDS, value);
}

export const bandosAudioRules: SoundRules = {
  [BANDOS_AUDIO_EVENT]: {
    preloadIds: Object.values(CUE_SOUNDS).map(({ id }) => id),
    resolve: (event) => {
      if (event.type !== BANDOS_AUDIO_EVENT || !isCue(event.cue)) return silent;
      const { id, area } = CUE_SOUNDS[event.cue];
      const delayCycles = typeof event.delayCycles === 'number' ? event.delayCycles : 0;
      const sound = { id, delayCycles };
      return area ? play(sound, { position: coordinateFrom(event.position), range: AREA_RANGE }) : play(sound);
    },
  },
};
