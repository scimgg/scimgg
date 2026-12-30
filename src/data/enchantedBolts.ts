/**
 * Enchanted bolts by gem, and what each effect shows and plays. The effects' rules are in
 * `core/combat/player/enchantedBolts.ts`; the evidence for both is in docs/research/enchanted-bolts.md.
 */
export type EnchantedBoltGem =
  | 'opal'
  | 'jade'
  | 'pearl'
  | 'topaz'
  | 'sapphire'
  | 'emerald'
  | 'ruby'
  | 'diamond'
  | 'dragonstone'
  | 'onyx';

/** The gems whose effect does something to an NPC here: jade and topaz do nothing. */
export type BoltEffectKind = Exclude<EnchantedBoltGem, 'jade' | 'topaz'>;

/** Every (e) bolt by canonical item id: regular, dragon, and the two ascension bolts that have one. */
const GEM_BY_BOLT_ID: ReadonlyMap<number, EnchantedBoltGem> = new Map([
  [9236, 'opal'],
  [9237, 'jade'],
  [9238, 'pearl'],
  [9239, 'topaz'],
  [9240, 'sapphire'],
  [9241, 'emerald'],
  [9242, 'ruby'],
  [9243, 'diamond'],
  [9244, 'dragonstone'],
  [9245, 'onyx'],
  [21932, 'opal'],
  [21934, 'jade'],
  [21936, 'pearl'],
  [21938, 'topaz'],
  [21940, 'sapphire'],
  [21942, 'emerald'],
  [21944, 'ruby'],
  [21946, 'diamond'],
  [21948, 'dragonstone'],
  [21950, 'onyx'],
  [34696, 'diamond'],
  [34708, 'onyx'],
]);

export function enchantedBoltGem(canonicalItemId: number): EnchantedBoltGem | undefined {
  return GEM_BY_BOLT_ID.get(canonicalItemId);
}

export interface BoltEffectCue {
  readonly soundId: number;
  readonly soundDelayCycles: number;
  /** Drawn on the target at height 0. */
  readonly spotAnimId: number;
  readonly graphicDelayCycles: number;
}

/**
 * The sound and graphic of an effect that activates, in client cycles from the shot. The shot's own
 * sound still plays. Spotanim names are RuneLite gameval's (commit e7631d05), sound names the wiki's
 * (/w/List_of_sound_IDs/2001–3000, rev 15429535).
 *
 * Captured: ruby, 6 of 6 effects (capture inferno-waves-69-zuk-packet-data.txt, e.g. tick 256, and
 * capture tob-normal-mage-packet-data-1.txt). Observed in game (community encounter recordings):
 * ruby, diamond and sapphire whole; opal's, dragonstone's and onyx's graphics, whose sounds are
 * assumed. Pearl and emerald were never seen: both cues are assumed from their names.
 */
export const BOLT_EFFECT_CUES: Readonly<Record<BoltEffectKind, BoltEffectCue>> = {
  // `lucky_lightning`, XBOWS_LUCKY_LIGHTENING_STRIKE_SPOT_ANIM.
  opal: { soundId: 2918, soundDelayCycles: 2, spotAnimId: 749, graphicDelayCycles: 2 },
  // `sea_curse`, XBOWS_SEA_CURSE_WATERFALL_SPOT_ANIM.
  pearl: { soundId: 2920, soundDelayCycles: 2, spotAnimId: 750, graphicDelayCycles: 2 },
  // `clear_mind`, XBOWS_CLEAR_MIND_GLOWING_SPOT_ANIM.
  sapphire: { soundId: 2912, soundDelayCycles: 0, spotAnimId: 751, graphicDelayCycles: 2 },
  // `magical_poison`, XBOWS_MAGICAL_POISON_SPOT_ANIM.
  emerald: { soundId: 2919, soundDelayCycles: 2, spotAnimId: 752, graphicDelayCycles: 2 },
  // `blood_sacrifice`, XBOWS_BLOOD_SACRIFICE_SPOT_ANIM.
  ruby: { soundId: 2911, soundDelayCycles: 2, spotAnimId: 754, graphicDelayCycles: 2 },
  // `crossbow_diamond`, XBOWS_DIAMOND_TIPS_SPOTANIM. The list labels 2910 the diamond effect, but it never plays.
  diamond: { soundId: 2913, soundDelayCycles: 1, spotAnimId: 758, graphicDelayCycles: 1 },
  // `dragons_breath`, XBOWS_DRAGONS_BREATH_SPOT_ANIM.
  dragonstone: { soundId: 2915, soundDelayCycles: 2, spotAnimId: 756, graphicDelayCycles: 2 },
  // `life_leech`, XBOWS_LIFE_LEACH_SPOT_ANIM.
  onyx: { soundId: 2917, soundDelayCycles: 2, spotAnimId: 753, graphicDelayCycles: 2 },
};
