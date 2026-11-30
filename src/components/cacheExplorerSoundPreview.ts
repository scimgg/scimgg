import { renderCacheSound } from '../audio/cacheSoundBuffers';
import type { CacheIndex } from '../rs/cache/CacheIndex';

/**
 * The Cache Explorer's audition voice: renders a sound from the cache's synth patch and plays it on
 * a context of its own, so a preview never shares, ducks or stops the game's audio. One sound at a
 * time: playing another replaces it. It plays at the preview level times the game's master volume,
 * so it is never louder than the game is set. `dispose` stops it and closes the context; the next
 * `play` opens a new one.
 */
export class SoundPreview {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private voice: AudioBufferSourceNode | null = null;
  private level = 0.5;
  private masterVolume = 1;

  constructor(private readonly createContext: () => AudioContext = () => new AudioContext()) {}

  /**
   * Plays `soundId` from the cache's sound-effect index, replacing any preview still playing.
   * `onEnded` runs when this sound finishes on its own, never when it is replaced or stopped.
   * Returns false, playing nothing, when there is no index or the sound does not render.
   */
  play(index: CacheIndex | null, soundId: number, onEnded: () => void): boolean {
    this.stop();
    const buffer = index ? renderCacheSound(index, soundId) : null;
    if (!buffer) return false;

    const context = this.ensureContext();
    const voice = context.createBufferSource();
    voice.buffer = buffer;
    voice.connect(this.gain as GainNode);
    voice.onended = () => {
      if (this.voice !== voice) return;
      this.voice = null;
      voice.disconnect();
      onEnded();
    };
    this.voice = voice;
    // The audition button is a user gesture, so the context may resume here.
    if (context.state === 'suspended') void context.resume();
    voice.start();
    return true;
  }

  stop(): void {
    const voice = this.voice;
    if (!voice) return;
    this.voice = null;
    voice.onended = null;
    voice.stop();
    voice.disconnect();
  }

  /** The preview's own level, 0 to 1, relative to the game's master volume. */
  setLevel(level: number): void {
    this.level = clamp01(level);
    this.applyGain();
  }

  /** The game's master volume, 0 to 1. */
  setMasterVolume(volume: number): void {
    this.masterVolume = clamp01(volume);
    this.applyGain();
  }

  dispose(): void {
    this.stop();
    const context = this.context;
    this.context = null;
    this.gain = null;
    if (context && context.state !== 'closed') void context.close();
  }

  private applyGain(): void {
    if (this.gain) this.gain.gain.value = this.level * this.masterVolume;
  }

  private ensureContext(): AudioContext {
    if (!this.context) {
      const context = this.createContext();
      const gain = context.createGain();
      gain.connect(context.destination);
      this.context = context;
      this.gain = gain;
      this.applyGain();
    }
    return this.context;
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
