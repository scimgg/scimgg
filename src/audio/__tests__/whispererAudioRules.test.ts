import { describe, expect, it, vi } from 'vitest';
import { encounterAudioRules } from '../../encounters/presentationModules';
import type { WhispererAudioCue } from '../../encounters/whisperer/audioCues';
import { WHISPERER_AUDIO_EVENT } from '../../types/whisperer';
import type { AudioEngine } from '../AudioEngine';
import { EventAudioPlayer } from '../EventAudioPlayer';
import { FRAME_SOUND_IDS } from '../frameSoundManifest';
import { whispererAudioRules } from '../whispererAudioRules';

const PLAYER: [number, number] = [32, 38];

function played(cue: WhispererAudioCue, position?: [number, number]) {
  const play = vi.fn();
  const player = new EventAudioPlayer({ play } as unknown as AudioEngine, whispererAudioRules);
  player.onEvents(
    [{ type: WHISPERER_AUDIO_EVENT, eventId: 1, tick: 10, cue, ...(position ? { position } : {}) }],
    PLAYER,
  );
  return play.mock.calls.map(([id, options]) => [id, (options.delayMs ?? 0) / 20, options.channel]);
}

describe('Whisperer audio', () => {
  it('plays the recorded ids and delays, area sounds from their place', () => {
    expect(played('tentacleLash')).toEqual([
      [7369, 2, 'sfx'],
      [7367, 7, 'sfx'],
      [7319, 18, 'sfx'],
      [7364, 21, 'sfx'],
    ]);
    expect(played('melee')).toEqual([
      [7359, 0, 'sfx'],
      [7444, 30, 'sfx'],
    ]);
    expect([...played('seedsEndShadow'), ...played('soulsReturn')].map(([id]) => id)).toEqual([7311, 7297]);
    expect(played('tentacleSplash', PLAYER)).toEqual([[7321, 21, 'area']]);
    expect(played('tentacleSplash', [PLAYER[0] + 6, PLAYER[1]])).toEqual([]);
    expect(played('nope' as WhispererAudioCue)).toEqual([]);
  });

  it('is preloaded, and repeats none of the sounds her clips play', () => {
    expect(encounterAudioRules()).toContain(whispererAudioRules);
    const ids = new EventAudioPlayer(null as never, whispererAudioRules).getAllSoundIds();
    expect(ids.filter((id) => FRAME_SOUND_IDS.includes(id))).toEqual([]);
  });
});
