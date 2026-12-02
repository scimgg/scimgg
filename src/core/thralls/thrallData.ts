import type { ProjAnimTiming } from '../combat/hitDelay';

/**
 * Arceuus thrall data: the nine Resurrect spells, their NPC types and the per-kind cues.
 *
 * Spell levels, prayer costs and max hits: https://oldschool.runescape.wiki/w/Thrall. Cue ids, projectile timings and sounds were recorded in game.
 */

export type ThrallKind = 'ghost' | 'skeleton' | 'zombie';
export type ThrallTier = 'lesser' | 'superior' | 'greater';

export interface ThrallVariant {
  readonly spellName: string;
  readonly kind: ThrallKind;
  readonly tier: ThrallTier;
  readonly npcTypeId: number;
  readonly magicLevel: number;
  readonly prayerCost: number;
  readonly maxHit: number;
  readonly style: 'magic' | 'ranged' | 'melee';
}

const TIER_STATS: Readonly<Record<ThrallTier, { magicLevel: number; prayerCost: number; maxHit: number }>> = {
  lesser: { magicLevel: 38, prayerCost: 2, maxHit: 1 },
  superior: { magicLevel: 57, prayerCost: 4, maxHit: 2 },
  greater: { magicLevel: 76, prayerCost: 6, maxHit: 3 },
};

const KIND_STYLE: Readonly<Record<ThrallKind, ThrallVariant['style']>> = {
  ghost: 'magic',
  skeleton: 'ranged',
  zombie: 'melee',
};

/**
 * NPC type ids are consecutive per kind (lesser, superior, greater). The pinned cache (openrs2 2772) holds ids 10878-10886 unnamed; ids within a kind share one stand/walk seq (ghost 894/10792, skeleton 13670/13671, zombie 13675/13676), so the tiers need no seq overrides. The greater ids (10880, 10883, 10886) are recorded as `arceuus_thrall_<kind>_greater`; the lesser and superior ids follow the expected sequence and the cache cannot name them to confirm which is which.
 */
const FIRST_NPC_TYPE_ID: Readonly<Record<ThrallKind, number>> = { ghost: 10878, skeleton: 10881, zombie: 10884 };

const KINDS: readonly ThrallKind[] = ['ghost', 'skeleton', 'zombie'];
const TIERS: readonly ThrallTier[] = ['lesser', 'superior', 'greater'];

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export const THRALL_VARIANTS: readonly ThrallVariant[] = KINDS.flatMap((kind) =>
  TIERS.map((tier, tierIndex) => ({
    spellName: `Resurrect ${capitalise(tier)} ${capitalise(kind)}`,
    kind,
    tier,
    npcTypeId: FIRST_NPC_TYPE_ID[kind] + tierIndex,
    ...TIER_STATS[tier],
    style: KIND_STYLE[kind],
  })),
);

export function getThrallVariant(spellName: string): ThrallVariant | null {
  return THRALL_VARIANTS.find((variant) => variant.spellName === spellName) ?? null;
}

export interface ThrallKindVisuals {
  readonly playerCastSpotAnimId: number;
  readonly spawnSpotAnimId: number;
  readonly spawnSeqId: number;
  readonly attackSeqId: number;
  readonly castSoundId: number;
  readonly projectileId: number | null;
  readonly projectileTiming: ProjAnimTiming | null;
  /** The projectile's packet `angle` (slope), `startheight` and `endheight`; its `progress` is `projectileTiming.progress`. */
  readonly projectileArc: { readonly slope: number; readonly startHeight: number; readonly endHeight: number } | null;
  readonly impactSpotAnimId: number | null;
  /** The impact graphic's height above the target. */
  readonly impactHeight: number | null;
  readonly impactDelayTicks: number | null;
}

export const THRALL_KIND_VISUALS: Readonly<Record<ThrallKind, ThrallKindVisuals>> = {
  ghost: {
    playerCastSpotAnimId: 1873,
    spawnSpotAnimId: 1903,
    spawnSeqId: 13683,
    attackSeqId: 11101,
    castSoundId: 5063,
    projectileId: 1907,
    // End time 25 + 5·d, d to the target's south-west tile (`projectileDistance`); see docs/research/thrall-open-questions.md §3.
    projectileTiming: { delay: 15, lengthAdjustment: 10, stepMultiplier: 5, progress: 32 },
    projectileArc: { slope: 15, startHeight: 110, endHeight: 124 },
    // The newer recordings show no impact graphic, but their recorder logs no delayed spotanims, so the older Vardorvis one wins.
    impactSpotAnimId: 1908,
    impactHeight: 96,
    impactDelayTicks: null,
  },
  skeleton: {
    playerCastSpotAnimId: 1874,
    spawnSpotAnimId: 1904,
    spawnSeqId: 13684,
    attackSeqId: 13672,
    castSoundId: 5048,
    projectileId: 1906,
    // End time 67 + 5·d, d as for the ghost; see docs/research/thrall-open-questions.md §3.
    projectileTiming: { delay: 57, lengthAdjustment: 10, stepMultiplier: 5, progress: 32 },
    projectileArc: { slope: 15, startHeight: 100, endHeight: 124 },
    impactSpotAnimId: null,
    impactHeight: null,
    impactDelayTicks: null,
  },
  zombie: {
    playerCastSpotAnimId: 1875,
    spawnSpotAnimId: 1905,
    spawnSeqId: 13685,
    attackSeqId: 13681,
    castSoundId: 5058,
    projectileId: null,
    projectileTiming: null,
    projectileArc: null,
    impactSpotAnimId: null,
    impactHeight: null,
    impactDelayTicks: 1,
  },
};

/** The clip key the renderer declares each kind's `attackSeqId` under, and a thrall's `encounter_visual` names. */
export const THRALL_ATTACK_CLIP = 'attack';

export const THRALL_CAST_SEQ_ID = 8973;
/** The per-kind `castSoundId` plays alongside this one. */
export const THRALL_SHARED_CAST_SOUND_ID = 5054;
export const THRALL_SPAWN_SEQ_TICKS = 4;
export const THRALL_ATTACK_SPEED = 4;
/**
 * Shared by all nine Resurrect spells: https://oldschool.runescape.wiki/w/Resurrect_Greater_Ghost?oldid=15300140 (16 or 17: docs/research/thrall-open-questions.md §2).
 */
export const THRALL_RESURRECT_COOLDOWN_TICKS = 16;
/**
 * A thrall keeps attacking while `tick - lastPlayerAttackTick <= 16`: `duke-awakened-packet-data-2.txt` t5452-5477 (docs/research/thrall-open-questions.md, What is settled).
 */
export const THRALL_COMBAT_WINDOW_TICKS = 16;
/** How far from where it rose an idle thrall wanders, and how near it must stand to start a wander: `yama_forfeit_breath.txt` t289-370 (docs/research/thrall-open-questions.md §6). */
export const THRALL_WANDER_RADIUS = 2;
/**
 * The chance a standing idle thrall within `THRALL_WANDER_RADIUS` of its spawn tile sets off on a wander each tick; further away it stays put. Fitted from the captures, e.g. `yama_forfeit_breath.txt` t289-370; see docs/research/thrall-open-questions.md §6.
 */
export const THRALL_WANDER_CHANCE = 1 / 27;
/** Book of the Dead, the item that enables the Resurrect spells. */
export const BOOK_OF_THE_DEAD_ITEM_ID = 25818;
