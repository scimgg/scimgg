import { describe, expect, it } from 'vitest';
import { resolveFrameTween } from '../animationSmoothing';

function sequence(id: number) {
  return { id, frameIds: [100, 101, 102], frameLengths: [4, 4, 4] };
}

/** An ordinary walk, and Viggora's chainmace's stance, which RuneLite leaves alone. */
const WALK = sequence(819);
const CHAINMACE_READY = sequence(244);

describe('resolveFrameTween', () => {
  it('goes toward the next frame by the whole client cycles into this one', () => {
    expect(resolveFrameTween(WALK, 0, 0)).toBeNull();
    expect(resolveFrameTween(WALK, 0, 0.9)).toBeNull();
    expect(resolveFrameTween(WALK, 0, 3.9)).toEqual({ nextFrameId: 101, interval: 3, intervalCount: 4 });
    expect(resolveFrameTween(WALK, 1, 4)).toEqual({ nextFrameId: 102, interval: 4, intervalCount: 4 });
    // Two cycles after tick 10, as game ticks give them: 1.9999999999999929.
    expect(resolveFrameTween(WALK, 0, (302 / 30 - 10) * 30)?.interval).toBe(2);
  });

  it('holds the last frame rather than tweening back to the first', () => {
    expect(resolveFrameTween(WALK, 2, 3)).toBeNull();
  });

  it('leaves the sequences RuneLite excludes as they are', () => {
    expect(resolveFrameTween(CHAINMACE_READY, 0, 3)).toBeNull();
  });
});
