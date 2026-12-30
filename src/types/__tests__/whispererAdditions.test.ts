import { describe, expect, it } from 'vitest';
import { WHISPERER_SPOTANIMS } from '../../encounters/whisperer/constants';
import { WHISPERER_RENDER_CONFIG } from '../../encounters/whisperer/renderConfig';
import { COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID } from '../../npcs/whisperer/adds';
import { PROJECTILE_STYLES } from '../projectileStyles';
import { NO_SCENE_DISPLAY_EDITS } from '../sceneDisplayEdits';
import {
  DEFAULT_WHISPERER_ADDITIONS_OPTIONS,
  parseWhispererAdditionsOptions,
  type WhispererAdditionsOptions,
  whispererDisplayEdits,
} from '../whispererAdditions';

describe('Whisperer Additions', () => {
  it('edits nothing while off', () => {
    expect(whispererDisplayEdits(null)).toBe(NO_SCENE_DISPLAY_EDITS);
  });

  it("draws her ranged and magic shots as the chosen style's, all loaded, and hides nothing", () => {
    // DT2 Boss Utilities' `WhispererStyle` (BSD-2, DominickCobb-rs/DT2-Boss-Failure e679234): range then magic.
    const expected = { inferno: [1378, 1380], cox: [1343, 1341], tob: [1607, 1606], toa: [2241, 2224] } as const;
    for (const { value } of PROJECTILE_STYLES) {
      const edits = whispererDisplayEdits({ ...DEFAULT_WHISPERER_ADDITIONS_OPTIONS, projectileStyle: value });
      expect([...edits.projectileSpotAnims]).toEqual([
        [WHISPERER_SPOTANIMS.ranged, expected[value][0]],
        [WHISPERER_SPOTANIMS.magic, expected[value][1]],
      ]);
      for (const id of expected[value]) expect(WHISPERER_RENDER_CONFIG.spotAnimIds).toContain(id);
      expect(edits.hiddenLocIds.size + edits.outlinedLocIds.size).toBe(0);
    }
  });

  it("writes the hitpoints of her Screech's pillars in both realms while the option is on, and leaves her shots alone on Default", () => {
    const edits = (options: Partial<WhispererAdditionsOptions>) => {
      const { hpTextNpcTypeIds, projectileSpotAnims } = whispererDisplayEdits({
        ...DEFAULT_WHISPERER_ADDITIONS_OPTIONS,
        ...options,
      });
      return [[...hpTextNpcTypeIds], projectileSpotAnims.size];
    };
    const pillars = [COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID];
    expect(edits({})).toEqual([pillars, 2]);
    expect(edits({ projectileStyle: 'default' })).toEqual([pillars, 0]);
    expect(edits({ pillarHitpoints: false })).toEqual([[], 2]);
  });

  it('keeps valid stored options and defaults missing or invalid ones', () => {
    const stored = { pillarHitpoints: false, projectileStyle: 'default' };
    expect(parseWhispererAdditionsOptions(stored)).toEqual(stored);
    // Saved before the plugin had more than a style.
    expect(parseWhispererAdditionsOptions({ projectileStyle: 'toa' })).toEqual({
      pillarHitpoints: true,
      projectileStyle: 'toa',
    });
    for (const invalid of [{ projectileStyle: 'zuk', pillarHitpoints: 'no' }, null, 'cox']) {
      expect(parseWhispererAdditionsOptions(invalid)).toEqual(DEFAULT_WHISPERER_ADDITIONS_OPTIONS);
    }
  });
});
