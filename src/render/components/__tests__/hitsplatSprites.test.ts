import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SpriteManifest } from '../../../../scripts/assets/spriteRecipes';
import { CACHE_HEAD_BAR_SPRITE_URLS, headBarSprites } from '../../overlay/headBar';
import { HITSPLAT_SPRITE_BY_TYPE, HITSPLAT_TEXT_OFFSET_Y_BY_TYPE } from '../hitsplatSprites';

const manifest = JSON.parse(
  readFileSync(join(process.cwd(), 'scripts/assets/sprite-manifest.json'), 'utf8'),
) as SpriteManifest;
const recipeFor = (url: string) => manifest.sprites.find((recipe) => recipe.path === `public${url}`);

describe('HITSPLAT_SPRITE_BY_TYPE', () => {
  it('draws every hitsplat from a sprite npm run setup builds', () => {
    for (const [type, url] of Object.entries(HITSPLAT_SPRITE_BY_TYPE)) {
      expect(recipeFor(url), `${type}: ${url}`).toBeDefined();
    }
  });

  it("draws bleed from hitsplat definition 67's background sprite, uncolored", () => {
    // Cache 2772 (build 242), config index 2 group 32 file 67, decoded with RuneLite's HitSplatLoader (BSD-2-Clause, cache/src/main/java/net/runelite/cache/definitions/loaders/HitSplatLoader.java at ba34df51158d41e86365be1250ae018e62b96d14): background sprite 4564, no left or right sprite, format "%1", 50 display cycles. RuneLite's HitsplatID (same commit) names 67 BLEED.
    const recipe = recipeFor(HITSPLAT_SPRITE_BY_TYPE.bleed);
    expect(recipe).toEqual({
      path: 'public/assets/ui/hitsplat-bleed.png',
      size: [23, 23],
      layers: [{ sprite: 4564, frame: 0, at: [0, 0] }],
    });
  });

  // Cache 2772, config index 2 group 32, decoded as above. A definition with multihitsplats shows the
  // one its varbit's value picks, the last for any value past the list (RuneLite HitSplatLoader opcodes
  // 17/18). RuneLite's HitsplatID names 43 DAMAGE_MAX_ME, 5 VENOM, 65 POISON and 73 DOOM.
  it.each([
    // 43: varbit 14196 picks [48, 28, 48]; at 0 and past the list, 48 (background sprite 3571, 24x24).
    ['max', 'public/assets/ui/hitsplat-max.png', 3571, [24, 24]],
    // 5: background sprite 1632.
    ['venom', 'public/assets/ui/hitsplat-venom.png', 1632, [24, 23]],
    // 12 (BLOCK_ME, every block on or by the player in the captures): varbit 10236 picks [26, 26, 26], so
    // 26 at every value, background sprite 1358. Not 1630, the dimmed block other players' hits show.
    ['block', 'public/assets/ui/hitsplat-block.png', 1358, [24, 23]],
    // 17 (DAMAGE_OTHER) and 13 (BLOCK_OTHER): varbit 10236, osrs-docs' "Hitsplat tinting" (Hit mask,
    // Hit Types, MIT), picks [29, 28, 29] and [27, 26, 27]. At 0, which is the client's tinted look,
    // 29 (background sprite 1631) and 27 (1630); at 1 they would draw as our own 28 and 26.
    ['damage-other', 'public/assets/ui/hitsplat-damage-other.png', 1631, [24, 23]],
    ['block-other', 'public/assets/ui/hitsplat-block-other.png', 1630, [24, 23]],
  ] as const)("draws %s from its hitsplat definition's background sprite, uncolored", (type, path, sprite, size) => {
    expect(recipeFor(HITSPLAT_SPRITE_BY_TYPE[type])).toEqual({
      path,
      size,
      layers: [{ sprite, frame: 0, at: [0, 0] }],
    });
  });

  it.each([
    // 65 shows as 68 at every value of varbit 10236: background sprite 1360. Duke's bile pools and the
    // Colosseum's bees both send 65.
    ['poison', 1360],
    // 73: background sprite 4766.
    ['doom', 4766],
  ] as const)('draws %s from background sprite %i', (type, sprite) => {
    expect(recipeFor(HITSPLAT_SPRITE_BY_TYPE[type])?.layers?.map((layer) => layer.sprite)).toEqual([sprite]);
  });

  // The drawn definition's opcode 13 (cache 2772, decoded as above): 28, 29, 26, 27, 48, 68, 5, 67 and
  // 73 carry 1; 6 and 74 carry none.
  it('sets each number as far down as its drawn definition does', () => {
    expect(HITSPLAT_TEXT_OFFSET_Y_BY_TYPE).toEqual({
      damage: 1,
      'damage-other': 1,
      max: 1,
      block: 1,
      'block-other': 1,
      poison: 1,
      venom: 1,
      heal: 0,
      doom: 1,
      burn: 0,
      bleed: 1,
      sanity_drain: 1,
      sanity_restore: 1,
    });
  });
});

describe('head bar sprites', () => {
  // Head bar definition 8 (cache 2772, config index 2 group 33, decoded with RuneLite's HealthBarLoader,
  // BSD-2-Clause, at 23997a814f0f7c35f62ad36d9b249f56f3ed7595): front sprite 1417, back 1418, both
  // 100x5 (RuneLite's gameval SpriteID HeadbarOlmtimer100), scale 120.
  it("draws the Olm's claw timer, type 8, from its definition's own 100px sprites", () => {
    const timer = headBarSprites(8);
    expect(timer).toMatchObject({ width: 100, height: 5, gradual: true });
    expect([timer.front, timer.back].map(recipeFor)).toEqual([
      {
        path: 'public/assets/ui/headbar-olm-timer-front.png',
        size: [100, 5],
        layers: [{ sprite: 1417, frame: 0, at: [0, 0] }],
      },
      {
        path: 'public/assets/ui/headbar-olm-timer-back.png',
        size: [100, 5],
        layers: [{ sprite: 1418, frame: 0, at: [0, 0] }],
      },
    ]);
    expect(CACHE_HEAD_BAR_SPRITE_URLS).toEqual([timer.front, timer.back]);
  });

  it("draws the health types with RuneLite's sprites at their width, and type 0 at 40px", () => {
    expect(headBarSprites(0)).toEqual({
      width: 40,
      height: 7,
      front: '/assets/ui/healthbar/default_front_40px.png',
      back: '/assets/ui/healthbar/default_back_40px.png',
      gradual: false,
    });
    expect(headBarSprites(20)).toMatchObject({ width: 120, front: '/assets/ui/healthbar/default_front_120px.png' });
  });
});
