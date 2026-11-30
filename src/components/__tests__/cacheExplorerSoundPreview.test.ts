import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { patchOf, tone } from '../../audio/synth/__tests__/fixtures';
import { encodeSoundPatch } from '../../audio/synth/__tests__/patchBytes';
import type { CacheIndex } from '../../rs/cache/CacheIndex';
import { log } from '../../util/Logger';
import { SoundPreview } from '../cacheExplorerSoundPreview';

const SOUND = encodeSoundPatch(patchOf(tone({ durationMs: 100 })));

/** Node has no Web Audio; the renderer builds its buffer with the global constructor. */
class FakeAudioBuffer {
  readonly length: number;
  constructor(options: { length: number }) {
    this.length = options.length;
  }
  copyToChannel(): void {}
}

function index(groups: Record<number, Uint8Array>): CacheIndex {
  return {
    archiveExists: (id: number) => id in groups,
    getFile: (id: number, file: number) =>
      file === 0 ? { data: new Int8Array(groups[id].buffer, groups[id].byteOffset, groups[id].byteLength) } : undefined,
  } as unknown as CacheIndex;
}

interface FakeVoice {
  buffer: { length: number } | null;
  onended: (() => void) | null;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function fakeContext(state = 'running') {
  const voices: FakeVoice[] = [];
  const gain = { gain: { value: 1 }, connect: vi.fn() };
  const context = {
    state,
    destination: {},
    createGain: () => gain,
    createBufferSource: () => {
      const voice: FakeVoice = {
        buffer: null,
        onended: null,
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      voices.push(voice);
      return voice;
    },
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const create = vi.fn(() => context as unknown as AudioContext);
  return { context, voices, gain, create };
}

beforeEach(() => {
  vi.stubGlobal('AudioBuffer', FakeAudioBuffer);
  vi.spyOn(log, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SoundPreview', () => {
  it("renders the cache's synth patch and plays it at its level times the master volume", () => {
    const fake = fakeContext('suspended');
    const preview = new SoundPreview(fake.create);
    preview.setLevel(0.5);
    preview.setMasterVolume(0.5);

    expect(preview.play(index({ 156: SOUND }), 156, vi.fn())).toBe(true);
    expect(fake.voices).toHaveLength(1);
    expect(fake.voices[0].buffer).toBeInstanceOf(FakeAudioBuffer);
    expect(fake.voices[0].buffer?.length).toBeGreaterThan(0);
    expect(fake.voices[0].start).toHaveBeenCalledOnce();
    expect(fake.gain.gain.value).toBe(0.25);
    expect(fake.context.resume).toHaveBeenCalledOnce();

    preview.setLevel(1);
    expect(fake.gain.gain.value).toBe(0.5);
    preview.setMasterVolume(0);
    expect(fake.gain.gain.value).toBe(0);
  });

  it('replaces a playing sound, reporting the end only of the one that finishes on its own', () => {
    const fake = fakeContext();
    const preview = new SoundPreview(fake.create);
    const firstEnded = vi.fn();
    const secondEnded = vi.fn();
    preview.play(index({ 1: SOUND, 2: SOUND }), 1, firstEnded);
    preview.play(index({ 1: SOUND, 2: SOUND }), 2, secondEnded);

    expect(fake.voices[0].stop).toHaveBeenCalledOnce();
    expect(fake.voices[0].onended).toBeNull();
    fake.voices[1].onended?.();
    expect(firstEnded).not.toHaveBeenCalled();
    expect(secondEnded).toHaveBeenCalledOnce();
  });

  it('stops on demand, closes its own context when disposed, and opens a new one to play again', () => {
    const fake = fakeContext();
    const preview = new SoundPreview(fake.create);
    preview.play(index({ 1: SOUND }), 1, vi.fn());
    preview.stop();
    expect(fake.voices[0].stop).toHaveBeenCalledOnce();

    preview.play(index({ 1: SOUND }), 1, vi.fn());
    preview.dispose();
    expect(fake.voices[1].stop).toHaveBeenCalledOnce();
    expect(fake.context.close).toHaveBeenCalledOnce();

    preview.play(index({ 1: SOUND }), 1, vi.fn());
    expect(fake.create).toHaveBeenCalledTimes(2);
  });

  it('plays nothing for a sound the cache lacks or cannot render, or with no index', () => {
    const fake = fakeContext();
    const preview = new SoundPreview(fake.create);
    expect(preview.play(index({}), 1, vi.fn())).toBe(false);
    expect(preview.play(index({ 1: SOUND.subarray(0, 10) }), 1, vi.fn())).toBe(false);
    expect(preview.play(null, 1, vi.fn())).toBe(false);
    expect(fake.voices).toHaveLength(0);
    expect(fake.create).not.toHaveBeenCalled();
  });
});
