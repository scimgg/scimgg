import {
  XARPUS_HIT_SOUND,
  XARPUS_HIT_SOUND_EVENT,
  XARPUS_SOUND_EVENT,
  XARPUS_SOUNDS,
  type XarpusSound,
} from '../encounters/xarpus/constants';
import { coordinateFrom, play, type SoundRules, silent } from './EventAudioPlayer';

const isXarpusSound = (sound: unknown): sound is XarpusSound =>
  typeof sound === 'string' && Object.hasOwn(XARPUS_SOUNDS, sound);

export const xarpusAudioRules: SoundRules = {
  [XARPUS_SOUND_EVENT]: {
    preloadIds: Object.values(XARPUS_SOUNDS).map(({ id }) => id),
    resolve: (event) => {
      const position = 'position' in event ? coordinateFrom(event.position) : undefined;
      if (!position || !('sound' in event) || !isXarpusSound(event.sound)) return silent;
      return play(XARPUS_SOUNDS[event.sound], { position });
    },
  },
  [XARPUS_HIT_SOUND_EVENT]: { preloadIds: [XARPUS_HIT_SOUND], resolve: () => play(XARPUS_HIT_SOUND) },
};
