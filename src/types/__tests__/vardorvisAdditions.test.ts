import { describe, expect, it } from 'vitest';
import { PILLARS } from '../../encounters/vardorvis/arena';
import { HEAD_SPOTANIMS } from '../../npcs/vardorvis/head';
import { PROJECTILE_STYLES } from '../projectileStyles';
import { NO_SCENE_DISPLAY_EDITS } from '../sceneDisplayEdits';
import {
  DEFAULT_VARDORVIS_ADDITIONS_OPTIONS,
  parseVardorvisAdditionsOptions,
  VARDORVIS_GROUND_CLUTTER_LOC_IDS,
  VARDORVIS_PILLAR_LOC_IDS,
  vardorvisDisplayEdits,
} from '../vardorvisAdditions';

const defaults = DEFAULT_VARDORVIS_ADDITIONS_OPTIONS;

describe('Vardorvis Additions display edits', () => {
  it('has one pillar LOC per pillar tile, and no clutter that is a pillar', () => {
    expect(VARDORVIS_PILLAR_LOC_IDS.size).toBe(PILLARS.length);
    for (const id of VARDORVIS_PILLAR_LOC_IDS) expect(VARDORVIS_GROUND_CLUTTER_LOC_IDS.has(id)).toBe(false);
  });

  it('never hides the floor tendrils', () => {
    for (const tendril of [48495, 48499]) expect(VARDORVIS_GROUND_CLUTTER_LOC_IDS.has(tendril)).toBe(false);
  });

  it('edits nothing while off', () => {
    expect(vardorvisDisplayEdits(null)).toBe(NO_SCENE_DISPLAY_EDITS);
    expect(
      vardorvisDisplayEdits({
        ...defaults,
        hidePillars: false,
        hideGroundClutter: false,
        replaceHeadProjectiles: false,
      }),
    ).toBe(NO_SCENE_DISPLAY_EDITS);
  });

  it('hides the chosen LOCs, the same set object while the choice holds', () => {
    const pillars = vardorvisDisplayEdits({ ...defaults, hidePillars: true }).hiddenLocIds;
    expect(pillars).toBe(VARDORVIS_PILLAR_LOC_IDS);
    const clutter = vardorvisDisplayEdits({ ...defaults, hideGroundClutter: true }).hiddenLocIds;
    expect(clutter).toBe(VARDORVIS_GROUND_CLUTTER_LOC_IDS);
    const both = vardorvisDisplayEdits({ ...defaults, hidePillars: true, hideGroundClutter: true }).hiddenLocIds;
    expect(both.size).toBe(VARDORVIS_PILLAR_LOC_IDS.size + VARDORVIS_GROUND_CLUTTER_LOC_IDS.size);
    expect(vardorvisDisplayEdits({ ...defaults, hidePillars: true, hideGroundClutter: true }).hiddenLocIds).toBe(both);
  });

  it('outlines the pillar tiles only while the pillars are hidden and Draw pillars is on', () => {
    expect(vardorvisDisplayEdits({ ...defaults, hidePillars: true }).outlinedLocIds).toBe(VARDORVIS_PILLAR_LOC_IDS);
    expect(vardorvisDisplayEdits({ ...defaults, hidePillars: true, drawPillars: false }).outlinedLocIds.size).toBe(0);
    expect(vardorvisDisplayEdits({ ...defaults, hidePillars: false }).outlinedLocIds.size).toBe(0);
    expect(vardorvisDisplayEdits({ ...defaults, hideGroundClutter: true }).outlinedLocIds.size).toBe(0);
  });

  it("draws the head's magic and ranged projectiles as the chosen style's, keeping each style", () => {
    // Vardorvis Projectiles' `Style` (BSD-2, InfernoStats/vardorvis-projectiles c5571a5): range then magic.
    const expected = { inferno: [1378, 1380], cox: [1343, 1341], tob: [1607, 1606], toa: [2241, 2224] } as const;
    for (const { value } of PROJECTILE_STYLES) {
      const swaps = vardorvisDisplayEdits({ ...defaults, headProjectileStyle: value }).projectileSpotAnims;
      expect([swaps.get(HEAD_SPOTANIMS.ranged.projectile), swaps.get(HEAD_SPOTANIMS.magic.projectile)]).toEqual(
        expected[value],
      );
      expect(swaps.size).toBe(2);
      expect(vardorvisDisplayEdits({ ...defaults, headProjectileStyle: value }).projectileSpotAnims).toBe(swaps);
    }
    expect(vardorvisDisplayEdits({ ...defaults, replaceHeadProjectiles: false }).projectileSpotAnims.size).toBe(0);
  });
});

describe('parseVardorvisAdditionsOptions', () => {
  it('keeps each valid stored option and defaults each invalid one', () => {
    expect(
      parseVardorvisAdditionsOptions({
        hidePillars: true,
        drawPillars: false,
        replaceHeadProjectiles: 'no',
        headProjectileStyle: 'tob',
        hideGroundClutter: 1,
      }),
    ).toEqual({ ...defaults, hidePillars: true, drawPillars: false, headProjectileStyle: 'tob' });
    expect(parseVardorvisAdditionsOptions({ drawPillars: 'off' }).drawPillars).toBe(true);
    expect(parseVardorvisAdditionsOptions({ headProjectileStyle: 'cave' })).toEqual(defaults);
    expect(parseVardorvisAdditionsOptions(null)).toEqual(defaults);
  });
});
