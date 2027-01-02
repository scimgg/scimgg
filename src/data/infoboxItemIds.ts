/**
 * Item ids the infobox row paints directly, rather than reading off a loadout.
 *
 * These are the one class of item sprite no picker or preset can reach, so they are
 * invisible to the catalogs {@link collectItemIconIds} unions. They live here, in data,
 * so both `selectInfoboxes` and the icon-mirror derivation read the same constant;
 * declaring one inline in the component leaves its icon unmirrored.
 */
export const INFOBOX_ITEM_IDS = {
  /** Matches RuneLite's GameTimer.SATURATED_HEART icon. */
  saturatedHeart: 27641,
  /** Antipoison(4) — matches RuneLite's GameTimer.ANTIPOISON icon. */
  antipoison: 2446,
  /** Anti-venom(4) — matches RuneLite's GameTimer.ANTIVENOM icon. */
  antivenom: 12905,
  /** Surge potion(4), the full dose, for the surge potion cooldown. */
  surgePotion: 30875,
  /** Overload (+)(4) — matches RuneLite's GameTimer.OVERLOAD icon in CoX. */
  overloadPlus: 20996,
  /**
   * Prayer enhance (+)(4), the potion this sim offers. RuneLite's GameTimer.PRAYER_ENHANCE paints
   * the weak (-)(4) for every tier.
   */
  prayerEnhancePlus: 20972,
  /**
   * The Tombs of Amascut supplies, each at full uses: RuneLite's GameTimer LIQUID_ADRENALINE,
   * SMELLING_SALTS, SILK_DRESSING and BLESSED_CRYSTAL_SCARAB icons.
   */
  liquidAdrenaline: 27339,
  smellingSalts: 27343,
  silkDressing: 27323,
  blessedCrystalScarab: 27335,
  /** Zorya's tome, as the Plugin Hub's Zorya's Tome Stacks paints its counter. */
  zoryasTome: 34725,
} as const;
