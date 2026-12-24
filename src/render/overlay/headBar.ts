import { CLIENT_CYCLES_PER_TICK } from '../core/animation';

/**
 * Overhead head bars. The server gives each actor a head bar type, and the type fixes the bar's
 * lifetime and width (osrs-docs, "Hit mask", Head Bar Types, MIT:
 * https://osrs-docs.com/docs/packets/outgoing/updating/masks/hit/). The captures give every player
 * bar type 0, and most NPCs too, whatever their size; bosses get wider types. An NPC type's
 * encounter render config names its type (`headBarType`) when it is not 0.
 *
 * Cache 2772's head bar definitions (config index 2 group 33, decoded with RuneLite's HealthBarLoader,
 * BSD-2-Clause, cache/src/main/java/net/runelite/cache/definitions/loaders/HealthBarLoader.java at
 * 23997a814f0f7c35f62ad36d9b249f56f3ed7595) agree with the table: type 0 lasts 300 cycles with no
 * disposal, types 2 and 19-22 300 with disposal at 280, type 8 60 with disposal at 40. Disposal is
 * only the cycle the bar starts to vanish (opcode 11); no field says how, so the vanishing is not
 * drawn.
 */

/**
 * How long a health head bar shows after an update: 300 client cycles for every health type, 10
 * game ticks.
 */
export const HEAD_BAR_DURATION_TICKS = 300 / CLIENT_CYCLES_PER_TICK;

/**
 * Health bar width, in px, of each health head bar type a simulated NPC is given: the definition's
 * scale (opcode 14), which is also its sprites' width. The captures' largest fill for each type
 * matches it (type 0 reaches 30, type 22 reaches 160).
 */
const HEALTH_BAR_WIDTH_BY_TYPE = {
  0: 30,
  2: 40,
  19: 100,
  20: 120,
  21: 140,
  22: 160,
} as const;

/** The Great Olm's claw restoration timer, filling while a claw is down. */
const OLM_CLAW_TIMER_HEAD_BAR_TYPE = 8;

/**
 * The Doom of Mokhaiotl's shield (RSP: head bar 11 on his shielded form, 620 of 620 updates): drawn at the
 * width of its definition (cache 2772: scale 120, sprites 2445/2446, both 120x5), in teal over dark teal as
 * recordings show it. Like the health types, it is drawn 7px tall, recolored from RuneLite's 2010 sprites.
 */
const DOOM_SHIELD_HEAD_BAR_TYPE = 11;
const DOOM_SHIELD_SPRITES: HeadBarSprites = {
  width: 120,
  height: 7,
  front: '/assets/ui/healthbar/teal_front_120px.png',
  back: '/assets/ui/healthbar/teal_back_120px.png',
  gradual: false,
};

/** The shield bar's sprites, which setup recolors from RuneLite's; only this bar uses them. */
export const SHIELD_HEAD_BAR_SPRITE_URLS: readonly string[] = [DOOM_SHIELD_SPRITES.front, DOOM_SHIELD_SPRITES.back];

/**
 * Width, in px, of an NPC's charge bar (`NpcSnapshot.chargeBar`), whatever its health bar's: head bar 81's
 * definition (cache 2772) has scale 100 and sprites 2479/2480, both 100x5.
 */
export const CHARGE_HEAD_BAR_WIDTH = 100;

export type HeadBarType =
  | keyof typeof HEALTH_BAR_WIDTH_BY_TYPE
  | typeof OLM_CLAW_TIMER_HEAD_BAR_TYPE
  | typeof DOOM_SHIELD_HEAD_BAR_TYPE;

/** Players' and most NPCs' head bar type. */
export const DEFAULT_HEAD_BAR_TYPE: HeadBarType = 0;

/** How a head bar type is drawn. */
export interface HeadBarSprites {
  /** The drawn size, in px; both sprites are this size. */
  readonly width: number;
  readonly height: number;
  readonly front: string;
  readonly back: string;
  /**
   * The server sends the bar's whole fill at once, as a gradual head bar (startfill 0, endfill 120,
   * endtime 900: 5/5 in RSProx sub-820, sub-843, sub-3282, sub-3285, sub-3389), and the client fills
   * it cycle by cycle. The
   * simulation steps it a tick at a time, so it is drawn advancing through each tick.
   */
  readonly gradual: boolean;
}

/**
 * Type 8 (front sprite 1417, back 1418, scale 120, 60 cycles, disposal at 40). Its sprites are
 * RuneLite's `HeadbarOlmtimer100` (runelite-api gameval SpriteID), 100x5: the 120 is the fill's
 * range, not the drawn width. RuneLite's interface styles do not replace them.
 */
const OLM_CLAW_TIMER_SPRITES: HeadBarSprites = {
  width: 100,
  height: 5,
  front: '/assets/ui/headbar-olm-timer-front.png',
  back: '/assets/ui/headbar-olm-timer-back.png',
  gradual: true,
};

/**
 * The health types are drawn with RuneLite's 2010 interface-style sprites, which have no 30px bar:
 * RuneLite draws the cache's 30px bars with its 40px sprite (`HealthbarOverride`,
 * runelite-client/src/main/java/net/runelite/client/plugins/interfacestyles/HealthbarOverride.java at
 * ae11244136b396dcbf976b38974a3877bbe62cd6, BSD-2-Clause), and so do we.
 */
function healthBarSpriteWidth(type: keyof typeof HEALTH_BAR_WIDTH_BY_TYPE): number {
  const width = HEALTH_BAR_WIDTH_BY_TYPE[type];
  return width === 30 ? 40 : width;
}

export function headBarSprites(type: HeadBarType): HeadBarSprites {
  if (type === OLM_CLAW_TIMER_HEAD_BAR_TYPE) return OLM_CLAW_TIMER_SPRITES;
  if (type === DOOM_SHIELD_HEAD_BAR_TYPE) return DOOM_SHIELD_SPRITES;
  const width = healthBarSpriteWidth(type);
  return {
    width,
    // RuneLite's 2010 sprites are 7px tall at every width.
    height: 7,
    front: `/assets/ui/healthbar/default_front_${width}px.png`,
    back: `/assets/ui/healthbar/default_back_${width}px.png`,
    gradual: false,
  };
}

/** Every width a health bar is drawn at; setup downloads, and the preloader warms, a sprite set for each. */
export const HEAD_BAR_SPRITE_WIDTHS: readonly number[] = [
  ...new Set(
    (Object.keys(HEALTH_BAR_WIDTH_BY_TYPE).map(Number) as (keyof typeof HEALTH_BAR_WIDTH_BY_TYPE)[]).map(
      healthBarSpriteWidth,
    ),
  ),
].sort((a, b) => a - b);

/** The head bar sprites built from the cache rather than downloaded: the Olm claw timer's. */
export const CACHE_HEAD_BAR_SPRITE_URLS: readonly string[] = [
  OLM_CLAW_TIMER_SPRITES.front,
  OLM_CLAW_TIMER_SPRITES.back,
];
