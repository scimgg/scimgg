import { describe, expect, it } from 'vitest';
import { DOOM_KIND } from '../../../encounters/doom/constants';
import { encounterScene } from '../../../test/helpers/encounterScene';
import { DOOM_SHIELD_GLOW, DoomSceneCompositor, doomShieldGlow } from '../doomSceneBuilder';

describe("the earthen shield's glow on the player", () => {
  const state = (encounter: object) => ({ encounter }) as unknown as Parameters<typeof doomShieldGlow>[0];
  const doom = (visuals: object) => state({ kind: DOOM_KIND, state: {}, visuals });

  it('is the recorded white tint on the ticks the snapshot says the shield covered the player', () => {
    expect(doomShieldGlow(doom({ shieldGlow: true }))).toBe(DOOM_SHIELD_GLOW);
    expect(DOOM_SHIELD_GLOW).toEqual([0, 0, 106, 112]);
  });

  it('is off on every other tick, and in any other encounter', () => {
    expect(doomShieldGlow(doom({ shieldGlow: false }))).toBeNull();
    expect(doomShieldGlow(doom({}))).toBeNull();
    expect(doomShieldGlow(state({ kind: 'lobby', state: {}, visuals: { shieldGlow: true } }))).toBeNull();
  });

  it("is drawn by the Doom's own scene", () => {
    const scene = encounterScene(DOOM_KIND, DoomSceneCompositor);
    expect(scene['playerColorOverride'](doom({ shieldGlow: true }) as never)).toBe(DOOM_SHIELD_GLOW);
    expect(scene['playerColorOverride'](doom({ shieldGlow: false }) as never)).toBeNull();
    scene.dispose();
  });
});
