import type { HitsplatOverlay } from '../core/commands';

/**
 * Hitsplat sprite per overlay type, shared by the 2D and 3D viewports and by `AssetPreloader`.
 *
 * Single source of truth on purpose: a sprite the preloader does not know about is fetched on
 * the first hit that uses it and visibly pops in mid-fight. Deriving the preload list from this
 * map means adding a hitsplat type cannot reintroduce that.
 */
export const HITSPLAT_SPRITE_BY_TYPE: Record<HitsplatOverlay['type'], string> = {
  damage: '/assets/ui/hitsplat-damage.png',
  'damage-other': '/assets/ui/hitsplat-damage-other.png',
  max: '/assets/ui/hitsplat-max.png',
  block: '/assets/ui/hitsplat-block.png',
  'block-other': '/assets/ui/hitsplat-block-other.png',
  poison: '/assets/ui/hitsplat-poison.png',
  venom: '/assets/ui/hitsplat-venom.png',
  heal: '/assets/ui/hitsplat-heal.png',
  doom: '/assets/ui/hitsplat-doom-skull.png',
  burn: '/assets/ui/hitsplat-burn.png',
  bleed: '/assets/ui/hitsplat-bleed.png',
  sanity_drain: '/assets/ui/hitsplat-sanity-drain.png',
  sanity_restore: '/assets/ui/hitsplat-sanity-restore.png',
};

/**
 * How far below the splat's center its number sits, in px: the drawn hitsplat definition's text
 * offset (opcode 13; cache 2772, decoded with RuneLite's HitSplatLoader, BSD-2-Clause). 28 (damage),
 * 29 (another's damage), 26 (block), 27 (another's block), 48 (max hit), 68 (poison), 5 (venom), 67
 * (bleed), 71 and 72 (sanity drained and restored) and 73 (doom) set 1; 6 (heal) and 74 (burn) set none. The definitions' other layout fields
 * need nothing: none names a font (so the default), a text color (so white), a left or right sprite,
 * a scroll or a fade, and every format is "%1", the amount alone.
 */
export const HITSPLAT_TEXT_OFFSET_Y_BY_TYPE: Record<HitsplatOverlay['type'], number> = {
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
};
