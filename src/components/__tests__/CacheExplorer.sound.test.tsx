// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_SOUND_IDS } from '../../audio/soundNames';
import { patchOf, tone } from '../../audio/synth/__tests__/fixtures';
import { encodeSoundPatch } from '../../audio/synth/__tests__/patchBytes';
import type { CacheIndex } from '../../rs/cache/CacheIndex';
import type { SpotAnimType } from '../../rs/config/spotanimtype/SpotAnimType';
import type { SpotAnimTypeLoader } from '../../rs/config/spotanimtype/SpotAnimTypeLoader';
import { CacheExplorer } from '../CacheExplorer';

const SOUND = encodeSoundPatch(patchOf(tone({ durationMs: 100 })));
const index = {
  archiveExists: () => true,
  getFile: () => ({ data: new Int8Array(SOUND.buffer, SOUND.byteOffset, SOUND.byteLength) }),
} as unknown as CacheIndex;

/** happy-dom has no Web Audio; the renderer builds its buffer with the global constructor. */
class FakeAudioBuffer {
  readonly length: number;
  constructor(options: { length: number }) {
    this.length = options.length;
  }
  copyToChannel(): void {}
}

describe('CacheExplorer sound audition', () => {
  let voices: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[];
  let closes: ReturnType<typeof vi.fn>;
  let gain: { gain: { value: number }; connect: () => void };

  beforeEach(() => {
    voices = [];
    closes = vi.fn().mockResolvedValue(undefined);
    gain = { gain: { value: 1 }, connect: () => {} };
    vi.stubGlobal('AudioBuffer', FakeAudioBuffer);
    vi.stubGlobal('AudioContext', function FakeAudioContext() {
      return {
        state: 'running',
        destination: {},
        createGain: () => gain,
        createBufferSource: () => {
          const voice = { start: vi.fn(), stop: vi.fn(), connect: () => {}, disconnect: () => {}, onended: null };
          voices.push(voice);
          return voice;
        },
        close: closes,
      };
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function explorer({ isOpen = true, masterVolume = 0.5 } = {}) {
    return (
      <CacheExplorer
        isOpen={isOpen}
        onClose={() => {}}
        spotAnimLoader={null}
        spotAnimModelLoader={null}
        npcTypeLoader={null}
        modelLoader={null}
        animationSystem={null}
        textureLoader={null}
        soundEffectCache={{ getSoundEffectIndex: () => index }}
        masterVolume={masterVolume}
      />
    );
  }

  function openFirstSound() {
    fireEvent.click(screen.getByRole('button', { name: 'Sounds' }));
    fireEvent.change(screen.getByPlaceholderText('ID...'), { target: { value: String(ALL_SOUND_IDS[0]) } });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
  }

  it('plays and stops a sound rendered from the cache, at the preview level times the master volume', () => {
    const view = render(explorer());
    openFirstSound();

    fireEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    expect(voices).toHaveLength(1);
    expect(voices[0].start).toHaveBeenCalledOnce();
    expect(gain.gain.value).toBe(0.25);

    fireEvent.change(screen.getByRole('slider', { name: 'Preview volume' }), { target: { value: '0.2' } });
    expect(gain.gain.value).toBeCloseTo(0.1);
    view.rerender(explorer({ masterVolume: 1 }));
    expect(gain.gain.value).toBeCloseTo(0.2);

    fireEvent.click(screen.getByRole('button', { name: 'Stop sound' }));
    expect(voices[0].stop).toHaveBeenCalledOnce();
  });

  it('stops and releases its audio context when the explorer closes, and opens a new one on the next play', () => {
    const view = render(explorer());
    openFirstSound();
    fireEvent.click(screen.getByRole('button', { name: 'Play sound' }));

    view.rerender(explorer({ isOpen: false }));
    expect(voices[0].stop).toHaveBeenCalledOnce();
    expect(closes).toHaveBeenCalledOnce();

    view.rerender(explorer());
    openFirstSound();
    fireEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    expect(voices).toHaveLength(2);
    view.unmount();
    expect(closes).toHaveBeenCalledTimes(2);
  });

  it('stops an audition when the tab changes', () => {
    render(explorer());
    openFirstSound();
    fireEvent.click(screen.getByRole('button', { name: 'Play sound' }));

    fireEvent.click(screen.getByRole('button', { name: 'NPCs' }));
    expect(voices[0].stop).toHaveBeenCalledOnce();
  });
});

describe('CacheExplorer preview resize handle', () => {
  it('drags on the primary press only', () => {
    const spotAnim = { modelId: -1, sequenceId: -1 } as unknown as SpotAnimType;
    render(
      <CacheExplorer
        isOpen
        onClose={() => {}}
        spotAnimLoader={{ load: () => spotAnim, getCount: () => 1 } as unknown as SpotAnimTypeLoader}
        spotAnimModelLoader={null}
        npcTypeLoader={null}
        modelLoader={null}
        animationSystem={null}
        textureLoader={null}
        masterVolume={0.5}
      />,
    );
    fireEvent.change(screen.getByPlaceholderText('ID...'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    const handle = screen.getByRole('button', { name: 'Resize preview panel' });
    const dragging = () => document.head.querySelector('style[data-use-raf-drag-cursor]') !== null;

    for (const [button, buttons] of [
      [1, 4],
      [2, 2],
    ]) {
      fireEvent.mouseDown(handle, { button, buttons });
      expect(dragging()).toBe(false);
    }
    fireEvent.mouseDown(handle, { button: 0, buttons: 1 });
    expect(dragging()).toBe(true);
    fireEvent.mouseUp(window, { button: 0, buttons: 0 });
    expect(dragging()).toBe(false);
  });
});
