import type { BoltEffectKind } from '../../../data/enchantedBolts';
import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import type { CombatStyle } from '../../../types/attackStyles';
import type { Raid } from '../../../types/raid';
import { isDragonArrow } from '../ammoCompatibility';
import type { ResolvedAttackResources } from '../attackResources';
import type { WeaponMotion } from '../attackTypes';
import { CALC_GAPS } from '../combatGaps';
import type { CombatFormulaStyle } from '../formulas';
import type {
  AccuracyBranchProfile,
  AllMissOutcomeProfile,
  FormulaAccuracyProfile,
  FormulaRatio,
  FractionBound,
  HitRollProfile,
  MaxHitProfile,
  PlayerAttackProfile,
} from '../playerAttackProfiles';
import type { NonEmptyReadonlyArray } from '../playerAttackTypes';
import { chinchompaFuseAccuracy } from './chinchompa';
import { type BoltSpecial, enchantedBoltEffect } from './enchantedBolts';
import { isObligator, obligatorDamageRolls, obligatorLargeTargetBonus } from './obligator';
import { SANGUINESTI_PROC_CHANCE, SANGUINESTI_PROC_DAMAGE, SANGUINESTI_STAFF } from './onHitPassives';
import {
  CRYSTAL_ARMOUR_BOW_IDS,
  DRAGON_HUNTER_CROSSBOW_ID,
  isDemonbaneSpell,
  type OrdinaryModifierInput,
  type OrdinaryModifierStages,
  ordinaryModifierStages,
} from './ordinaryAttackModifiers';
import { isolatedScytheMaximumFractions, isScythe, type ScytheMaximumFractions } from './scythe';
import { SOULREAPER_MAX_STACKS } from './soulreaper';
import { getSpecialAttackDef } from './specialAttacks/registry';
import { isTwinflameDoubleCast, TWINFLAME_SECOND_HIT } from './twinflame';
import {
  ZORYAS_FLOW_ACCURACY,
  ZORYAS_FLOW_DAMAGE,
  ZORYAS_FLOW_STACKED_ACCURACY,
  ZORYAS_FLOW_STACKED_DAMAGE,
} from './zoryasFlow';

const DUAL_MACUAHUITL_IDS: ReadonlySet<number> = new Set([28997, 29850]);
const SCORCHING_BOW_IDS: ReadonlySet<number> = new Set([29591]);
const ECLIPSE_ATLATL_IDS: ReadonlySet<number> = new Set([29000, 29851]);
/**
 * Tonalztics of Ralos, charged (/w/Tonalztics_of_Ralos, rev 15368852): "it hits a target for 0-75% of
 * the player's maximum ranged hit. When charged, the weapon will hit twice, with two independent
 * damage rolls". Charges are not tracked, so it is always charged; the uncharged glaive is not offered.
 * The article gives the 75% no rounding; that it rounds up is the wiki's DPS calculator's alone.
 */
const TONALZTICS_ID = 28922;
const TONALZTICS_FRACTION: FormulaRatio = { numerator: 3, denominator: 4 };
const TONALZTICS_MAXIMUM = {
  maximumFractions: [TONALZTICS_FRACTION, TONALZTICS_FRACTION],
  maximumRounding: 'ceiling',
} as const;
/**
 * Dharok the Wretched's full set, undegraded (RuneLite gameval ItemID BARROWS_DHAROK_HEAD, _WEAPON,
 * _BODY, _LEGS; commit 31bc6440). Degradation is not modeled, so the numbered copies are left out.
 */
const DHAROK_HELM_ID = 4716;
const DHAROKS_GREATAXE_ID = 4718;
const DHAROK_PLATEBODY_ID = 4720;
const DHAROK_PLATELEGS_ID = 4722;
/**
 * Sulphur blades (/w/Sulphur_blades, rev 15192275; /w/Multi-hit_weapons, rev 15311031): "two
 * independently rolled hits per attack, hitting twice on the same game tick", each up to half the
 * max hit; "if the combined max hit is odd, one max hit is rounded up while the other is rounded
 * down (e.g., 45 → 22 + 23)". That the other three hit the same way is the wiki's DPS calculator's alone (compared as a
 * black box, 1 January 2027). As with Dharok's greataxe, the degraded copies of Torag's hammers are left out.
 */
const TWIN_WEAPON_IDS: ReadonlySet<number> = new Set([
  29084, // Sulphur blades
  4747, // Torag's hammers
  29889, // Glacial temotli
  30957, // Earthbound tecpatl
]);

/** The dark bow and, with its two arrows assumed for them, its Bounty Hunter, Last Man Standing and corrupted copies. */
const DARK_BOW_IDS: ReadonlySet<number> = new Set([11235, 20408, 27853, 29599]);

const WHOLE: FormulaRatio = { numerator: 1, denominator: 1 };
const SLAYER_MELEE_BONUS: FormulaRatio = { numerator: 7, denominator: 6 };
const SLAYER_IMBUED_BONUS: FormulaRatio = { numerator: 23, denominator: 20 };
const HALF: FormulaRatio = { numerator: 1, denominator: 2 };
const QUARTER: FormulaRatio = { numerator: 1, denominator: 4 };
const NONE: FormulaRatio = { numerator: 0, denominator: 1 };
const DRAGON_DAGGER_MODIFIER: FormulaRatio = { numerator: 23, denominator: 20 };
const ACCURACY_PLUS_25_PERCENT: FormulaRatio = { numerator: 5, denominator: 4 };
const ABYSSAL_DAGGER_MAX_HIT: FormulaRatio = { numerator: 17, denominator: 20 };
const THREE_HALVES: FormulaRatio = { numerator: 3, denominator: 2 };
const DOUBLE: FormulaRatio = { numerator: 2, denominator: 1 };
/** Each Swarm hit deals "up to 40%, rounded up, of the player's max hit" (/w/Webweaver_bow § Special attack, rev 15309891). */
const SWARM_MAXIMUM_FRACTION: FormulaRatio = { numerator: 2, denominator: 5 };
/** Snapshot's accuracy: "a 43% buff, not a nerf" (Mod Ash, cited on /w/Magic_shortbow, rev 15183117), read there as 10/7. */
const SNAPSHOT_ACCURACY: FormulaRatio = { numerator: 10, denominator: 7 };
const EYE_OF_AYAK_MAX_HIT: FormulaRatio = { numerator: 13, denominator: 10 };
/** "the hidden 1.1x multiplier every godsword special possesses (rounded down to an integer)" (/w/Bandos_godsword, rev 15445036). */
const GODSWORD_MAX_HIT: FormulaRatio = { numerator: 11, denominator: 10 };

/**
 * The Slayer helmets and the black masks they are made from: the mask "provides a 16.67% boost to melee damage and
 * accuracy against the player's current Slayer task", and the imbued one "an additional 15% boost to Ranged and Magic"
 * (/w/Slayer_helmet, rev 15389555). A helmet keeps the bonus though the mask "will lose all of its charges", so the
 * charges left on a mask do not matter. Recolored helmets are looked up by the one they copy
 * (`getEquipmentCombatBaseId`).
 */
const UNIMBUED_SLAYER_HEADGEAR_IDS: ReadonlySet<number> = new Set([
  8901, 8903, 8905, 8907, 8909, 8911, 8913, 8915, 8917, 8919, 8921, 11864,
]);
const IMBUED_SLAYER_HEADGEAR_IDS: ReadonlySet<number> = new Set([
  11865, 25177, 26674,
  // Black mask (i): Nightmare Zone, Soul Wars, Emir's Arena.
  11774, 11775, 11776, 11777, 11778, 11779, 11780, 11781, 11782, 11783, 11784, 25266, 25267, 25268, 25269, 25270, 25271,
  25272, 25273, 25274, 25275, 25276, 26771, 26772, 26773, 26774, 26775, 26776, 26777, 26778, 26779, 26780, 26781,
]);

type SingleHitProfile = Extract<PlayerAttackProfile, { readonly kind: 'singleHit' }>;

const ORDINARY_ATTACK_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'standard' },
    damage: { kind: 'uniformToMaxHit' },
  },
};

const DUAL_MACUAHUITL_PROFILE: PlayerAttackProfile = {
  kind: 'secondHitIfFirstAccurate',
  maxHit: { kind: 'base' },
  first: {
    accuracy: { kind: 'standard' },
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'floor' },
      maximum: { ratio: HALF, rounding: 'floor' },
    },
  },
  second: {
    impactDelayOffsetTicks: 1,
    accuracy: { kind: 'standard' },
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'ceiling' },
      maximum: { ratio: HALF, rounding: 'ceiling' },
    },
  },
};

const DRAGON_DAGGER_PROFILE = independentSpecialProfile(DRAGON_DAGGER_MODIFIER, DRAGON_DAGGER_MODIFIER);
// Abyssal Puncture: "A single attack roll is performed, meaning that either both hits are successful, or both
// hits miss" (/w/Abyssal_dagger, rev 15432455).
const ABYSSAL_DAGGER_PROFILE: PlayerAttackProfile = {
  kind: 'secondHitIfFirstAccurate',
  maxHit: { kind: 'staged', stages: [ABYSSAL_DAGGER_MAX_HIT] },
  first: {
    accuracy: { kind: 'standard', attackRollStages: [ACCURACY_PLUS_25_PERCENT] },
    damage: { kind: 'uniformToMaxHit' },
  },
  second: { accuracy: { kind: 'guaranteed' }, damage: { kind: 'uniformToMaxHit' } },
};
// /w/Dragon_warhammer (3 Oct 2026): Smash "deals 50% more damage"; no accuracy bonus.
const DRAGON_WARHAMMER_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'staged', stages: [THREE_HALVES] },
  hit: { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
};
// "In addition to doubled accuracy, its max hit is boosted twice": the godswords' own 1.1x, floored, "then by a further 1.1x"
// (/w/Bandos_godsword, rev 15445036) or "a further 1.25x" (/w/Armadyl_godsword, rev 15329390).
const BANDOS_GODSWORD_PROFILE = singleHitSpecialProfile(DOUBLE, GODSWORD_MAX_HIT, { numerator: 11, denominator: 10 });
const ARMADYL_GODSWORD_PROFILE = singleHitSpecialProfile(DOUBLE, GODSWORD_MAX_HIT, { numerator: 5, denominator: 4 });
const TOXIC_BLOWPIPE_PROFILE = singleHitSpecialProfile(DOUBLE, THREE_HALVES);
/**
 * Soul Rend's +30% goes on the built-in spell's base, floored, before the worn and prayer magic damage. That order is the
 * wiki's DPS calculator's alone (compared as a black box, 1 January 2027).
 */
const EYE_OF_AYAK_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'scaledMagicBase', baseRatio: EYE_OF_AYAK_MAX_HIT, stages: [] },
  hit: { accuracy: { kind: 'standard', attackRollStages: [DOUBLE] }, damage: { kind: 'uniformToMaxHit' } },
};
const SARADOMIN_GODSWORD_PROFILE = singleHitSpecialProfile(DOUBLE, GODSWORD_MAX_HIT);
/**
 * Sweep (`halberdSweep.ts`): "Damage in all cases is increased by 10% of your max hit"; the second
 * hit on a large target has "-25% accuracy" and lands with the first (/w/Special_attacks, rev 15410960;
 * observed in game, community encounter recordings: 10 of 10 pairs on the same tick).
 */
const SWEEP_MAX_HIT: FormulaRatio = { numerator: 11, denominator: 10 };
const SWEEP_SECOND_HIT_ACCURACY: FormulaRatio = { numerator: 3, denominator: 4 };
const SWEEP_SMALL_TARGET_PROFILE = singleHitSpecialProfile(WHOLE, SWEEP_MAX_HIT);
const SWEEP_LARGE_TARGET_PROFILE: PlayerAttackProfile = {
  kind: 'independentHits',
  maxHit: { kind: 'staged', stages: [SWEEP_MAX_HIT] },
  hits: [
    { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
    {
      accuracy: { kind: 'standard', attackRollStages: [SWEEP_SECOND_HIT_ACCURACY] },
      damage: { kind: 'uniformToMaxHit' },
    },
  ],
};

// Shield Bash (/w/Dinh's_bulwark, rev 15445034): "20% increased accuracy" and no damage modifier; in
// multicombat "The targeted monster gets hit twice", but not always (`selectShieldBashTargets`). Each hit
// is assumed to roll on its own.
const SHIELD_BASH_ACCURACY: FormulaRatio = { numerator: 6, denominator: 5 };
const SHIELD_BASH_PROFILE = singleHitSpecialProfile(SHIELD_BASH_ACCURACY);
const SHIELD_BASH_DOUBLED_PROFILE = independentSpecialProfile(SHIELD_BASH_ACCURACY, WHOLE);

function sweepProfile(targetSize: number): PlayerAttackProfile {
  return targetSize > 1 ? SWEEP_LARGE_TARGET_PROFILE : SWEEP_SMALL_TARGET_PROFILE;
}
const OSMUMTENS_FANG_ID = 26219;
/**
 * The fang's 15%, floored. /w/Osmumten's_fang states no rounding for either end of its 15-85% roll.
 * The ordinary roll's top is the max hit less this same amount, not a floored 85%: Eviscerate's
 * 100% splat shows a true max of 28 while ordinary swings cap at 24
 * (capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt,
 * ticks 497-522), and the article's "true max hit was 60, it would roll between 9 and 51" agrees.
 * /w/Maximum_melee_hit lists the fang as a x0.85 multiplier, which floors 28 to 23; the capture
 * overrides it. The floored minimum fits both cases but is otherwise unverified.
 */
const FANG_TRIM: FormulaRatio = { numerator: 15, denominator: 100 };
const FANG_MINIMUM: FractionBound = { ratio: FANG_TRIM, rounding: 'floor' };
/**
 * Eviscerate (/w/Osmumten's_fang, rev of 5 Oct 2026): +50% accuracy, and damage rolls between 15%
 * and 100% of the true max hit, the passive's 85% cap lifted. On a Stab style the passive's second
 * accuracy roll applies, in its raid's form too; off it the special rolls once, as the wiki's DPS
 * calculator does (compared as a black box, 1 January 2027).
 */
function eviscerateProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  return {
    kind: 'singleHit',
    maxHit: { kind: 'base' },
    hit: {
      accuracy: { kind: fangAccuracy(input), attackRollStages: [THREE_HALVES] },
      damage: {
        kind: 'uniformMaxHitFractionBounds',
        minimum: FANG_MINIMUM,
        maximum: { ratio: WHOLE, rounding: 'floor' },
      },
    },
  };
}

/**
 * How the fang rolls accuracy: once on Slash and Crush styles, and twice on a stab. Outside the Tombs of Amascut "if either is higher than the
 * opponent's original defence roll, the attack succeeds"; inside, the check "is performed using the standard
 * mechanics, but is repeated", so "the opponent's defence is also re-rolled" (/w/Osmumten's_fang, rev 15443579).
 */
function fangAccuracy({
  formulaStyle,
  raid,
}: PlayerAttackProfileSelectionInput): 'standard' | 'doubleRoll' | 'repeatedRoll' {
  if (formulaStyle !== 'melee_stab') return 'standard';
  return raid === 'tombs_of_amascut' ? 'repeatedRoll' : 'doubleRoll';
}
// /w/Accursed_sceptre#Special_attack: +50% accuracy and max hit.
const CONDEMN_PROFILE = singleHitSpecialProfile(THREE_HALVES, THREE_HALVES);
// Flames of Ralos (/w/Arkan_blade § Special attack, rev 15255954): "1 hit with 50% increased
// accuracy and damage"; /w/Special_attacks (rev 15410960) gives +50% attack and damage roll modifiers.
const FLAMES_OF_RALOS_PROFILE = singleHitSpecialProfile(THREE_HALVES, THREE_HALVES);
/**
 * Brutal Swing (/w/Crimson_kisten § Special attack, rev 15396945; /w/Special_attacks, rev 15410960):
 * one hit that "rolls accuracy 4 times" with no accuracy modifier, against crush. If any roll lands it
 * deals 70-110% of the max hit, and each further roll that lands adds 20% to both ends: 90-130%,
 * 110-150%, 130-170%. All four missing is a miss. The wiki states no rounding; both ends floor.
 */
const BRUTAL_SWING_PROFILE: PlayerAttackProfile = {
  kind: 'accuracyBranchedSplit',
  maxHit: { kind: 'base' },
  accuracy: { kind: 'standard' },
  selection: 'accurateCount',
  branches: [brutalSwingBand(70, 110), brutalSwingBand(90, 130), brutalSwingBand(110, 150), brutalSwingBand(130, 170)],
  allMiss: [{ weight: 1, damages: [0] }],
};

function brutalSwingBand(minimumPercent: number, maximumPercent: number): AccuracyBranchProfile {
  return {
    totalMinimum: { ratio: { numerator: minimumPercent, denominator: 100 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: maximumPercent, denominator: 100 }, rounding: 'floor' },
    shares: [{ fraction: WHOLE, offset: 0 }],
  };
}
// /w/Abyssal_whip#Special_attack and /w/Dragon_scimitar#Special_attack: +25% accuracy.
const QUARTER_ACCURACY_PROFILE = singleHitSpecialProfile(ACCURACY_PLUS_25_PERCENT);
// /w/Voidwaker#Special_attack: guaranteed magic damage from the ordinary MELEE max hit.
const VOIDWAKER_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'guaranteed' },
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: HALF, rounding: 'floor' },
      maximum: { ratio: THREE_HALVES, rounding: 'floor' },
    },
  },
};

/**
 * /w/Burning_claws § Special attack: totals and shares floor independently, while offsets
 * transfer damage between splats and must not be folded into the fractions.
 */
const BURNING_BARRAGE_BRANCHES: NonEmptyReadonlyArray<AccuracyBranchProfile> = [
  {
    totalMinimum: { ratio: { numerator: 3, denominator: 4 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 7, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: { numerator: 1, denominator: 4 }, offset: 0 },
      { fraction: { numerator: 1, denominator: 4 }, offset: 0 },
      { fraction: { numerator: 1, denominator: 2 }, offset: 0 },
    ],
  },
  {
    totalMinimum: { ratio: { numerator: 1, denominator: 2 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 3, denominator: 2 }, rounding: 'floor' },
    shares: [
      { fraction: { numerator: 1, denominator: 2 }, offset: -1 },
      { fraction: { numerator: 1, denominator: 2 }, offset: -1 },
      { fraction: { numerator: 0, denominator: 1 }, offset: 2 },
    ],
  },
  {
    totalMinimum: { ratio: { numerator: 1, denominator: 4 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 5, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: { numerator: 0, denominator: 1 }, offset: 1 },
      { fraction: { numerator: 0, denominator: 1 }, offset: 1 },
      { fraction: { numerator: 1, denominator: 1 }, offset: -2 },
    ],
  },
];

/**
 * The wiki gives the all-miss case as a 20/40/40 split over 0, 1 and 2 total damage but never
 * says which hitsplat carries it, so the placement on the last splat is a guess and the weights
 * are not.
 */
const BURNING_BARRAGE_ALL_MISS: NonEmptyReadonlyArray<AllMissOutcomeProfile> = [
  { weight: 20, damages: [0, 0, 0] },
  { weight: 40, damages: [0, 0, 1] },
  { weight: 40, damages: [0, 0, 2] },
];

/**
 * Observed in game (community encounter recordings): the first two splats land a tick after the swing and the third a
 * tick after that on every one of the 850 or so specials whose target lived to take it.
 */
const BURNING_BARRAGE_IMPACT_DELAY_OFFSETS: NonEmptyReadonlyArray<number> = [0, 0, 1];

/**
 * /w/Dragon_claws § Special attack (rev 15186802), all fractions rounded down. The first attempt
 * to land rolls X, and the splats are X, X/2, X/4, X/4+1 ("4-2-1-1"), then 0, X, X/2, X/2+1,
 * 0, 0, X, X+1 and 0, 0, 0, X. Each branch's total is X, so every later splat is a floored share
 * of it; floor(X/4) equals the wiki's "half of the second" because nested floors agree.
 *
 * The splats are in the order they land, which puts a branch's missed splats last rather than
 * first as the wiki lists them. The first two land a tick after the swing and the last two a tick
 * later ({@link SLICE_AND_DICE_IMPACT_DELAY_OFFSETS}). In the captures, a special whose first
 * attempt missed shows X and X/2 on the first tick and X/2+1 and the 0 on the second (7 of 7), and
 * the one whose first three missed shows X and a 0, then two 0s. No capture shows the third
 * branch; its order follows the same rule and is unverified. docs/research/melee-special-hit-delays.md.
 */
const SLICE_AND_DICE_BRANCHES: NonEmptyReadonlyArray<AccuracyBranchProfile> = [
  {
    // "its max hit will be 1 point less than the max hit of an ordinary attack"
    totalMinimum: { ratio: HALF, rounding: 'floor' },
    totalMaximum: { ratio: WHOLE, rounding: 'floor', offset: -1 },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: HALF, offset: 0 },
      { fraction: QUARTER, offset: 0 },
      { fraction: QUARTER, offset: 1 },
    ],
  },
  {
    totalMinimum: { ratio: { numerator: 3, denominator: 8 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 7, denominator: 8 }, rounding: 'floor' },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: HALF, offset: 0 },
      { fraction: HALF, offset: 1 },
      { fraction: NONE, offset: 0 },
    ],
  },
  {
    totalMinimum: { ratio: QUARTER, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 3, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: WHOLE, offset: 1 },
      { fraction: NONE, offset: 0 },
      { fraction: NONE, offset: 0 },
    ],
  },
  {
    totalMinimum: { ratio: QUARTER, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 5, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: NONE, offset: 0 },
      { fraction: NONE, offset: 0 },
      { fraction: NONE, offset: 0 },
    ],
  },
];

/**
 * "Most attacks deal damage exactly when the hit delay ends, with few exceptions such as the dragon
 * claws special attack" (/w/Hit_delay, oldid 15406093). In the captures the first two splats land a
 * tick after the swing and the last two a tick after that in 34 of 35 specials; the other killed
 * its target with the first two.
 */
const SLICE_AND_DICE_IMPACT_DELAY_OFFSETS: NonEmptyReadonlyArray<number> = [0, 0, 1, 1];

/**
 * "a ~2/3 chance of dealing 2 damage (1-1-0-0, 0-0-1-1, 1-0-1-0, or 0-1-0-1) and a ~1/3 chance of
 * 0-0-0-0". Kept in the wiki's order, which no capture shows as landed.
 */
const SLICE_AND_DICE_ALL_MISS: NonEmptyReadonlyArray<AllMissOutcomeProfile> = [
  { weight: 2, damages: [0, 0, 0, 0] },
  { weight: 1, damages: [1, 1, 0, 0] },
  { weight: 1, damages: [0, 0, 1, 1] },
  { weight: 1, damages: [1, 0, 1, 0] },
  { weight: 1, damages: [0, 1, 0, 1] },
];

export type PlayerAttackProfileSelectionInput = {
  readonly weaponId: number | undefined;
  readonly headId?: number | undefined;
  readonly bodyId?: number | undefined;
  readonly legsId?: number | undefined;
  readonly amuletId?: number | undefined;
  readonly formulaStyle?: CombatFormulaStyle | undefined;
  readonly targetSize: number;
  readonly isSpecialAttack: boolean;
  readonly resources?: ResolvedAttackResources | undefined;
  readonly targetAttributes?: readonly string[] | undefined;
  /** The target's current Magic level, drains included; drives the Twisted bow. */
  readonly targetMagicLevel?: number | undefined;
  readonly targetMagicAttackBonus?: number | undefined;
  /** The target's current Ranged level, drains included; drives sapphire bolts. */
  readonly targetRangedLevel?: number | undefined;
  /** Whether the target cannot be poisoned (`isImmuneToPoison`), which stops emerald bolts; unknown is not immune. */
  readonly targetImmuneToPoison?: boolean | undefined;
  readonly targetCurrentHp?: number | undefined;
  readonly targetMaxHp?: number | undefined;
  /** The raid the encounter is in (`EncounterEngineRules.raid`); drives raid-only passives. */
  readonly raid?: Raid | undefined;
  /** Bolt effects the encounter turns off (`EncounterEngineRules.disabledBoltEffects`). */
  readonly disabledBoltEffects?: readonly BoltEffectKind[] | undefined;
  readonly playerCurrentHp?: number | undefined;
  /** The player's current Ranged level, boosts and drains included; drives opal, pearl and dragonstone bolts. */
  readonly playerRangedLevel?: number | undefined;
  /** The player's maximum hitpoints; with `playerCurrentHp`, drives Dharok's set effect. */
  readonly playerMaxHp?: number | undefined;
  /** Prayer points below the player's Prayer level; drives the bludgeon's Penance. */
  readonly playerMissingPrayerPoints?: number | undefined;
  readonly markOfDarknessActive?: boolean | undefined;
  readonly demonbaneVulnerability?: number | undefined;
  /** Whether a Slayer task can cover the target (`NpcFormulaStats`), and so the player is on it; unknown is false. */
  readonly targetSlayerTaskEligible?: boolean | undefined;
  /** Soulreaper axe soul stacks Behead would consume. */
  readonly soulreaperStacks?: number | undefined;
  /** The selected stance; a chinchompa's fuse. */
  readonly combatStyle?: CombatStyle | undefined;
  /** Chebyshev tiles to the target's nearest footprint tile; unknown leaves out distance modifiers. */
  readonly targetDistance?: number | undefined;
  /** Whether the latest hit to damage the target was this player's; drives Backstab. Unknown is false. */
  readonly targetLastDamagedByPlayer?: boolean | undefined;
  /** The target's stab, slash and crush defence bonuses; drive the charged Obligator's damage rolls. */
  readonly targetMeleeDefence?: { readonly stab: number; readonly slash: number; readonly crush: number } | undefined;
  /** Which of the weapon's swings this is (`WeaponMotion`): the Obligator's Thrust or Smash. */
  readonly weaponMotion?: WeaponMotion | undefined;
  /** The target's tiles in the Obligator Thrust's 3x1 range (`obligatorRangeTiles`); unknown is none. */
  readonly obligatorRangeTiles?: number | undefined;
  /** Whether Zorya's flow empowers this attack (`zoryasFlow.ts`); unknown is false. */
  readonly zoryasFlowActive?: boolean | undefined;
  /** This target's shares of a Scythe swing after secondary targets have been selected. */
  readonly scytheMaximumFractions?: ScytheMaximumFractions | undefined;
  /** Whether Shield Bash hits this target twice (`selectShieldBashTargets`). Unknown is false. */
  readonly shieldBashDoubled?: boolean | undefined;
  /**
   * Whether the encounter imposes its own damage roll on this attack (`EncounterEngineRules.playerDamageRoll`), which
   * replaces Swarm's 40% cap. Unknown is false.
   */
  readonly encounterDamageRoll?: boolean | undefined;
  /**
   * Ticks of bind left on the target as the attack launches (`remainingNpcBindingTicks`): `Infinity`
   * for an encounter's indefinite bind. Drives Break Shackles; unknown is unbound.
   */
  readonly targetBindingTicks?: number | undefined;
};

export function selectPlayerAttackProfile(selection: PlayerAttackProfileSelectionInput): PlayerAttackProfile | null {
  const input = {
    ...selection,
    weaponId: selection.weaponId === undefined ? undefined : getEquipmentCombatBaseId(selection.weaponId),
  };
  if (isRefusedByTarget(input)) return { kind: 'unsupported', gaps: [CALC_GAPS.REFUSED_BY_TARGET] };
  const profile = selectBasePlayerAttackProfile(input);
  if (profile === null || profile.kind === 'unsupported') return profile;
  return withChinchompaFuse(withWretchedStrength(withGearBonuses(profile, input), input), input);
}

/**
 * The bonuses of worn gear on top of the profile's own stages: the Slayer helmet's, then Inquisitor's armour's. On an
 * ordinary attack that follows the profile's stages. On a special it comes before its own multiplier, which is the
 * wiki's DPS calculator's alone (compared as a black box, 1 January 2027). Its accuracy reads the same either way, so
 * that the attack roll follows the max hit's order is assumed.
 */
function withGearBonuses(profile: PlayerAttackProfile, input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const inquisitor = inquisitorCrushBonus(input);
  if (inquisitor === null) return withSlayerTaskBonus(profile, input);
  return input.isSpecialAttack
    ? withSlayerTaskBonus(prependGearBonus(profile, inquisitor), input)
    : appendGearBonus(withSlayerTaskBonus(profile, input), inquisitor);
}

/**
 * Wretched Strength (/w/Dharok_the_Wretched's_equipment, rev 15236529): with the full set, the modifier
 * `1 + (maxHp - hp) / 100 × maxHp / 100` "is applied to a player's hit after the damage roll", so it
 * scales the damage rolled, floored, not the max hit. No accuracy bonus. HP above the maximum counts as
 * nothing missing, a simulator policy (docs/research/dharoks-greataxe.md).
 */
function withWretchedStrength(
  profile: PlayerAttackProfile,
  input: PlayerAttackProfileSelectionInput,
): PlayerAttackProfile {
  const wearsSet =
    input.weaponId === DHAROKS_GREATAXE_ID &&
    input.headId === DHAROK_HELM_ID &&
    input.bodyId === DHAROK_PLATEBODY_ID &&
    input.legsId === DHAROK_PLATELEGS_ID;
  if (!wearsSet || !input.formulaStyle?.startsWith('melee_')) return profile;
  if (input.playerCurrentHp === undefined || input.playerMaxHp === undefined) return profile;
  const maxHp = Math.max(1, Math.trunc(input.playerMaxHp));
  const missing = Math.min(maxHp, Math.max(0, maxHp - Math.trunc(input.playerCurrentHp)));
  if (missing === 0) return profile;
  if (profile.kind !== 'singleHit' || profile.hit.damage.kind !== 'uniformToMaxHit') {
    throw new TypeError(`Dharok's greataxe deals a single ordinary hit, not ${profile.kind}`);
  }
  const bonus: FormulaRatio = { numerator: missing * maxHp, denominator: 10_000 };
  return { ...profile, hit: { ...profile.hit, damage: { ...profile.hit.damage, postRollBonus: [bonus] } } };
}

/** A chinchompa's fuse scales only the attack roll, after every gear bonus. */
function withChinchompaFuse(
  profile: PlayerAttackProfile,
  input: PlayerAttackProfileSelectionInput,
): PlayerAttackProfile {
  if (input.formulaStyle !== 'ranged' || input.targetDistance === undefined) return profile;
  const stage = chinchompaFuseAccuracy(input.weaponId, input.combatStyle, input.targetDistance);
  if (stage === null) return profile;
  if (profile.kind !== 'singleHit') throw new TypeError(`A chinchompa throw is a single hit, not ${profile.kind}`);
  return { ...profile, hit: { ...profile.hit, accuracy: appendAccuracyStage(profile.hit.accuracy, stage) } };
}

/**
 * Inquisitor's armour on a crush attack, per piece: great helm +0.5%, hauberk +1%, plateskirt +1%
 * accuracy and damage, so +2.5% for the full set (/w/Inquisitor's_armour; /w/Maximum_melee_hit lists
 * it as a 1.025 passive after Slayer and Salve). There is no set effect and no mace-specific boost
 * any more: both were folded into the pieces' and the mace's own stats.
 */
const INQUISITOR_CRUSH_PER_MILLE: ReadonlyMap<number, number> = new Map([
  [24419, 5],
  [24420, 10],
  [24421, 10],
]);

function inquisitorCrushBonus(input: PlayerAttackProfileSelectionInput): FormulaRatio | null {
  if (input.formulaStyle !== 'melee_crush') return null;
  const perMille = [input.headId, input.bodyId, input.legsId].reduce<number>(
    (sum, id) => sum + (id === undefined ? 0 : (INQUISITOR_CRUSH_PER_MILLE.get(id) ?? 0)),
    0,
  );
  return perMille === 0 ? null : { numerator: 1000 + perMille, denominator: 1000 };
}

function withSlayerTaskBonus(
  profile: PlayerAttackProfile,
  input: PlayerAttackProfileSelectionInput,
): PlayerAttackProfile {
  if (input.targetSlayerTaskEligible !== true) return profile;
  const bonus = slayerTaskBonus(input.headId, input.formulaStyle, input.weaponId);
  if (bonus === null) return profile;
  if (
    input.weaponId !== undefined &&
    SCORCHING_BOW_IDS.has(input.weaponId) &&
    input.targetAttributes?.includes('demon') === true
  ) {
    return addSlayerBonusToWeaponStage(profile, bonus, { additiveAccuracy: false });
  }
  // "the DHCB looks like it's adding the percentages (e.g. 15 + 30)" (Mod Ash, 17 April 2023, cited
  // on /w/Dragon_hunter_crossbow), so with the imbued helmet it is one x1.45 accuracy and one x1.40
  // damage stage. The lance multiplies instead (/w/Dragon_hunter_lance) and is prepended below.
  if (input.weaponId === DRAGON_HUNTER_CROSSBOW_ID && input.targetAttributes?.includes('dragon') === true) {
    return addSlayerBonusToWeaponStage(profile, bonus, { additiveAccuracy: true });
  }
  // The crystal armour bonus is already in the profile, and the helmet multiplies it.
  return input.weaponId !== undefined && CRYSTAL_ARMOUR_BOW_IDS.has(getEquipmentCombatBaseId(input.weaponId))
    ? appendGearBonus(profile, bonus)
    : prependGearBonus(profile, bonus);
}

function selectBasePlayerAttackProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile | null {
  if (input.isSpecialAttack) return selectSpecialAttackProfile(input);
  if (input.resources?.kind === 'spell') {
    return isTwinflameDoubleCast(input.weaponId, input.resources.spellId)
      ? twinflameDoubleCastProfile(input)
      : input.weaponId === DAWNBRINGER_ID
        ? halvedByDawnbringer(input)
        : ordinaryProfileWithModifiers(input);
  }
  if (input.weaponId === DAWNBRINGER_ID) return dawnbringerOrdinaryProfile(input);
  if (isObligator(input.weaponId) && input.weaponMotion === 'thrust' && input.formulaStyle === 'melee_crush') {
    return obligatorThrustProfile(input);
  }
  if (input.zoryasFlowActive === true) return zoryasTomeProfile(input, ZORYAS_FLOW_ACCURACY, ZORYAS_FLOW_DAMAGE);
  if (input.weaponId === OSMUMTENS_FANG_ID) return fangOrdinaryProfile(input);
  if (input.weaponId === undefined) return ORDINARY_ATTACK_PROFILE;
  if (input.weaponId === TONALZTICS_ID) return tonalzticsProfile(input);
  if (TWIN_WEAPON_IDS.has(input.weaponId)) return twinWeaponProfile(input);
  if (DARK_BOW_IDS.has(input.weaponId)) return darkBowProfile(input);
  if (isScythe(input.weaponId)) {
    return {
      kind: 'independentMultiHit',
      maxHit: { kind: 'base' },
      accuracy: { kind: 'standard' },
      maximumFractions: input.scytheMaximumFractions ?? isolatedScytheMaximumFractions(input.targetSize),
      maximumRounding: 'floor',
    };
  }
  if (DUAL_MACUAHUITL_IDS.has(input.weaponId)) return DUAL_MACUAHUITL_PROFILE;
  return ordinaryProfileWithModifiers(input);
}

type WeaponTargetLimit = {
  /** The attribute a target needs for the weapon to attack it. */
  readonly attribute: string;
  /** The limit covers the spells cast by hand with the weapon wielded too. */
  readonly includesSpells?: true;
  readonly refusalMessage?: string;
};

const RATS_ONLY: WeaponTargetLimit = {
  attribute: 'rat',
  includesSpells: true,
  refusalMessage: 'You can only use this weapon against rats.',
};

/**
 * The Bone staff "cannot be used against any other type of monster (including manual cast spells); doing so will
 * yield the game message You can only use this weapon against rats." (/w/Bone_staff, rev 15192241). That the Bone mace
 * and shortbow are the same, and that Holy water does nothing except to demons, is the wiki's DPS calculator's alone
 * (compared as a black box, 1 January 2027). That the mace and shortbow give the staff's message is assumed.
 */
export const WEAPON_TARGET_LIMITS: ReadonlyMap<number, WeaponTargetLimit> = new Map([
  [28792, RATS_ONLY], // Bone mace
  [28794, RATS_ONLY], // Bone shortbow
  [28796, RATS_ONLY], // Bone staff
  [732, { attribute: 'demon' }], // Holy water
]);

/** An attack the game does not make on this target, whatever its formula would give. */
function isRefusedByTarget(input: PlayerAttackProfileSelectionInput): boolean {
  const attributes = input.targetAttributes ?? [];
  const limit = input.weaponId === undefined ? undefined : WEAPON_TARGET_LIMITS.get(input.weaponId);
  if (
    limit !== undefined &&
    (limit.includesSpells === true || input.resources?.kind !== 'spell') &&
    !attributes.includes(limit.attribute)
  ) {
    return true;
  }
  // The Arceuus Demonbane spells "can only be cast on demonic creatures" (/w/Demonbane_spells, rev 15148993).
  return isDemonbaneSpell(input.resources) && !attributes.includes('demon');
}

/** The special's registry `profile`; a special without one is unsupported, and none at all is null. */
function selectSpecialAttackProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile | null {
  if (input.weaponId === undefined) return null;
  if (ECLIPSE_ATLATL_IDS.has(input.weaponId)) return { kind: 'unsupported', gaps: [CALC_GAPS.ECLIPSE_SPECIAL_FORMULA] };
  const def = getSpecialAttackDef(input.weaponId);
  if (def === undefined || def.instantEffect !== undefined) return null;
  switch (def.profile) {
    case undefined:
      return { kind: 'unsupported', gaps: [CALC_GAPS.ANIMATION_ONLY_SPECIAL] };
    case 'ordinaryWithModifiers':
      return ordinaryProfileWithModifiers(input);
    case 'condemn':
      return CONDEMN_PROFILE;
    case 'voidwaker':
      return VOIDWAKER_PROFILE;
    case 'quarterAccuracy':
      return QUARTER_ACCURACY_PROFILE;
    case 'dragonDagger':
      return DRAGON_DAGGER_PROFILE;
    case 'abyssalDagger':
      return ABYSSAL_DAGGER_PROFILE;
    case 'dragonWarhammer':
      return DRAGON_WARHAMMER_PROFILE;
    case 'bandosGodsword':
      return BANDOS_GODSWORD_PROFILE;
    case 'armadylGodsword':
      return ARMADYL_GODSWORD_PROFILE;
    case 'saradominGodsword':
    // /w/Zamorak_godsword#Special_attack: double accuracy, +10% max hit, as the Saradomin godsword's.
    case 'zamorakGodsword':
      return SARADOMIN_GODSWORD_PROFILE;
    case 'toxicBlowpipe':
      return TOXIC_BLOWPIPE_PROFILE;
    case 'zoryasFlow':
      return input.zoryasFlowActive === true
        ? zoryasTomeProfile(input, ZORYAS_FLOW_STACKED_ACCURACY, ZORYAS_FLOW_STACKED_DAMAGE)
        : zoryasTomeProfile(input, ZORYAS_FLOW_ACCURACY, ZORYAS_FLOW_DAMAGE);
    case 'eyeOfAyak':
      return EYE_OF_AYAK_PROFILE;
    case 'eviscerate':
      return eviscerateProfile(input);
    case 'flamesOfRalos':
      return FLAMES_OF_RALOS_PROFILE;
    case 'brutalSwing':
      return BRUTAL_SWING_PROFILE;
    case 'burningBarrage':
      return clawSpecialProfile(
        input,
        BURNING_BARRAGE_BRANCHES,
        BURNING_BARRAGE_ALL_MISS,
        BURNING_BARRAGE_IMPACT_DELAY_OFFSETS,
      );
    // Slice and Dice: "Each of the four attacks has the same accuracy as an ordinary attack".
    case 'sliceAndDice':
      return clawSpecialProfile(
        input,
        SLICE_AND_DICE_BRANCHES,
        SLICE_AND_DICE_ALL_MISS,
        SLICE_AND_DICE_IMPACT_DELAY_OFFSETS,
      );
    case 'penance':
      return penanceProfile(input.playerMissingPrayerPoints ?? 0);
    case 'behead':
      return beheadProfile(input.soulreaperStacks ?? 0);
    case 'armadylEye':
    case 'evoke':
      return boltSpecialProfile(input, def.profile);
    case 'division':
      return tonalzticsProfile(input);
    case 'backstab':
      return backstabProfile(input.targetLastDamagedByPlayer === true);
    case 'swarm':
      return swarmProfile(input);
    case 'snapshot':
      return snapshotProfile(input);
    case 'descent':
      return descentProfile(input);
    case 'sweep':
      return sweepProfile(input.targetSize);
    case 'shieldBash':
      return input.shieldBashDoubled === true ? SHIELD_BASH_DOUBLED_PROFILE : SHIELD_BASH_PROFILE;
    case 'pulsate':
      return PULSATE_PROFILE;
    case 'breakShackles':
      return breakShacklesProfile(input.targetBindingTicks ?? 0);
  }
}

function slayerTaskBonus(
  headId: number | undefined,
  formulaStyle: CombatFormulaStyle | undefined,
  weaponId: number | undefined,
): FormulaRatio | null {
  if (headId === undefined || formulaStyle === undefined) return null;
  const canonicalId = getEquipmentCombatBaseId(headId);
  // The Eclipse atlatl takes the melee bonus on its own ranged attacks. A spell cast while holding it is a magic attack.
  const atlatl = formulaStyle === 'ranged' && weaponId !== undefined && ECLIPSE_ATLATL_IDS.has(weaponId);
  if (formulaStyle.startsWith('melee_') || atlatl) {
    return UNIMBUED_SLAYER_HEADGEAR_IDS.has(canonicalId) || IMBUED_SLAYER_HEADGEAR_IDS.has(canonicalId)
      ? SLAYER_MELEE_BONUS
      : null;
  }
  return IMBUED_SLAYER_HEADGEAR_IDS.has(canonicalId) ? SLAYER_IMBUED_BONUS : null;
}

function prependGearBonus(profile: PlayerAttackProfile, bonus: FormulaRatio): PlayerAttackProfile {
  switch (profile.kind) {
    case 'singleHit':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        hit: { ...profile.hit, accuracy: prependAccuracyStage(profile.hit.accuracy, bonus) },
      };
    case 'independentMultiHit':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        accuracy: prependAccuracyStage(profile.accuracy, bonus),
      };
    case 'secondHitIfFirstAccurate':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: prependAccuracyStage(profile.first.accuracy, bonus) },
        second: { ...profile.second, accuracy: prependAccuracyStage(profile.second.accuracy, bonus) },
      };
    case 'independentHits':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        hits: mapHitRolls(profile.hits, (hit) => ({ ...hit, accuracy: prependAccuracyStage(hit.accuracy, bonus) })),
      };
    case 'priorDamageHits':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: prependAccuracyStage(profile.first.accuracy, bonus) },
      };
    case 'accuracyBranchedSplit':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        accuracy: prependAccuracyStage(profile.accuracy, bonus),
      };
    case 'unsupported':
      return profile;
    default:
      return assertNever(profile);
  }
}

function appendGearBonus(profile: PlayerAttackProfile, bonus: FormulaRatio): PlayerAttackProfile {
  switch (profile.kind) {
    case 'singleHit':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        hit: { ...profile.hit, accuracy: appendAccuracyStage(profile.hit.accuracy, bonus) },
      };
    case 'independentMultiHit':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        accuracy: appendAccuracyStage(profile.accuracy, bonus),
      };
    case 'secondHitIfFirstAccurate':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: appendAccuracyStage(profile.first.accuracy, bonus) },
        second: { ...profile.second, accuracy: appendAccuracyStage(profile.second.accuracy, bonus) },
      };
    case 'independentHits':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        hits: mapHitRolls(profile.hits, (hit) => ({ ...hit, accuracy: appendAccuracyStage(hit.accuracy, bonus) })),
      };
    case 'priorDamageHits':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: appendAccuracyStage(profile.first.accuracy, bonus) },
      };
    case 'accuracyBranchedSplit':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        accuracy: appendAccuracyStage(profile.accuracy, bonus),
      };
    case 'unsupported':
      return profile;
    default:
      return assertNever(profile);
  }
}

function prependMaxHitStage(profile: MaxHitProfile, bonus: FormulaRatio): MaxHitProfile {
  switch (profile.kind) {
    case 'rangedLevelAndAmmo':
      return profile;
    case 'base':
      return { ...profile, kind: 'staged', stages: [bonus] };
    case 'staged':
    case 'scaledMagicBase':
      return { ...profile, stages: [bonus, ...profile.stages] };
    default:
      return assertNever(profile);
  }
}

function appendMaxHitStage(profile: MaxHitProfile, bonus: FormulaRatio): MaxHitProfile {
  switch (profile.kind) {
    case 'rangedLevelAndAmmo':
      return profile;
    case 'base':
      return { ...profile, kind: 'staged', stages: [bonus] };
    case 'staged': {
      const [first, ...rest] = profile.stages;
      return { ...profile, stages: [first, ...rest, bonus] };
    }
    case 'scaledMagicBase':
      return { ...profile, stages: [...profile.stages, bonus] };
    default:
      return assertNever(profile);
  }
}

function prependAccuracyStage(profile: FormulaAccuracyProfile, bonus: FormulaRatio): FormulaAccuracyProfile {
  switch (profile.kind) {
    case 'standard':
    case 'doubleRoll':
    case 'repeatedRoll':
      return { ...profile, attackRollStages: [bonus, ...(profile.attackRollStages ?? [])] };
    case 'guaranteed':
      return profile;
    default:
      return assertNever(profile);
  }
}

function appendAccuracyStage(profile: FormulaAccuracyProfile, bonus: FormulaRatio): FormulaAccuracyProfile {
  switch (profile.kind) {
    case 'standard':
    case 'doubleRoll':
    case 'repeatedRoll':
      return { ...profile, attackRollStages: [...(profile.attackRollStages ?? []), bonus] };
    case 'guaranteed':
      return profile;
    default:
      return assertNever(profile);
  }
}

/**
 * Adds the Slayer bonus into the weapon's single percentage stage rather than multiplying it: always
 * the max hit, and the attack roll too when `additiveAccuracy`.
 */
function addSlayerBonusToWeaponStage(
  profile: PlayerAttackProfile,
  bonus: FormulaRatio,
  { additiveAccuracy }: { readonly additiveAccuracy: boolean },
): PlayerAttackProfile {
  if (
    profile.kind !== 'singleHit' ||
    profile.maxHit.kind !== 'staged' ||
    profile.maxHit.stages.length !== 1 ||
    profile.hit.accuracy.kind !== 'standard' ||
    profile.hit.accuracy.attackRollStages?.length !== 1
  ) {
    return prependGearBonus(profile, bonus);
  }
  const accuracyStages = profile.hit.accuracy.attackRollStages;
  return {
    ...profile,
    maxHit: { kind: 'staged', stages: [addPercentageBonuses(profile.maxHit.stages[0], bonus)] },
    hit: {
      ...profile.hit,
      accuracy: additiveAccuracy
        ? { ...profile.hit.accuracy, attackRollStages: [addPercentageBonuses(accuracyStages[0], bonus)] }
        : prependAccuracyStage(profile.hit.accuracy, bonus),
    },
  };
}

function addPercentageBonuses(first: FormulaRatio, second: FormulaRatio): FormulaRatio {
  const denominator = first.denominator * second.denominator;
  const numerator = first.numerator * second.denominator + second.numerator * first.denominator - denominator;
  const divisor = greatestCommonDivisor(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}

function greatestCommonDivisor(first: number, second: number): number {
  let left = Math.abs(first);
  let right = Math.abs(second);
  while (right !== 0) {
    [left, right] = [right, left % right];
  }
  return left;
}

function toOrdinaryModifierInput(input: PlayerAttackProfileSelectionInput): OrdinaryModifierInput {
  return {
    weaponId: input.weaponId,
    headId: input.headId,
    bodyId: input.bodyId,
    legsId: input.legsId,
    amuletId: input.amuletId,
    resources: input.resources,
    targetAttributes: input.targetAttributes ?? [],
    targetSize: input.targetSize,
    targetMagicLevel: input.targetMagicLevel ?? 0,
    targetMagicAttackBonus: input.targetMagicAttackBonus ?? 0,
    markOfDarknessActive: input.markOfDarknessActive ?? false,
    demonbaneVulnerability: input.demonbaneVulnerability ?? 1,
    raid: input.raid,
    targetCurrentHp: input.targetCurrentHp,
    targetMaxHp: input.targetMaxHp,
  };
}

function ordinaryProfileWithModifiers(input: PlayerAttackProfileSelectionInput): SingleHitProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));

  const maxHit = toMaxHitProfile(stages.maxHitStages);

  return {
    kind: 'singleHit',
    maxHit: stages.maxHitBonus === undefined ? maxHit : { ...maxHit, flatBonus: stages.maxHitBonus },
    hit: {
      accuracy: toAccuracyProfile(stages.attackRollStages),
      damage: {
        kind: 'uniformToMaxHit',
        ...(stages.postRollBonus === undefined ? {} : { postRollBonus: stages.postRollBonus }),
      },
      ...enchantedBoltEffect(input),
      ...sanguinestiLeech(input),
    },
  };
}

/** The Sanguinesti staff's leech (`onHitPassives.ts`), on its built-in spell only. */
function sanguinestiLeech(input: PlayerAttackProfileSelectionInput): Pick<HitRollProfile, 'hitBonus'> {
  return input.weaponId !== undefined &&
    getEquipmentCombatBaseId(input.weaponId) === SANGUINESTI_STAFF &&
    input.formulaStyle === 'magic' &&
    input.resources?.kind !== 'spell'
    ? { hitBonus: { chance: SANGUINESTI_PROC_CHANCE, damage: SANGUINESTI_PROC_DAMAGE } }
    : {};
}

/**
 * Swarm: "hits an enemy four times in succession with doubled accuracy" (/w/Webweaver_bow § Special
 * attack, rev 15309891), each roll separate ("It doubles the value used for the accuracy roll on all
 * four. Yes, they're rolled separately", Mod Ash, 8 April 2023, cited there), "each dealing up to
 * 40%, rounded up, of the player's max hit" (the same page; no recorded Swarm tests it). An
 * encounter's own damage roll (`EncounterEngineRules.playerDamageRoll`) replaces that cap: each hit
 * then rolls to the ordinary max hit by the encounter's roll. Observed in game, every recorded Swarm
 * was cast inside the Awakened Leviathan's pathfinder area, whose roll it is, and 23 of their first
 * 28 hits were above the 40% (`LEVIATHAN_AREA_RANGED_HITS`). The first hit lands at the special's own
 * hit delay (`hitDelayTicks`, registry.ts) and the other three a tick later. docs/research/webweaver-bow.md.
 */
function swarmProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const hit = (impactDelayOffsetTicks: number): HitRollProfile => ({
    ...(impactDelayOffsetTicks === 0 ? {} : { impactDelayOffsetTicks }),
    accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, DOUBLE] },
    damage: input.encounterDamageRoll
      ? { kind: 'uniformToMaxHit' }
      : {
          kind: 'uniformMaxHitFractionBounds',
          minimum: { ratio: NONE, rounding: 'floor' },
          maximum: { ratio: SWARM_MAXIMUM_FRACTION, rounding: 'ceiling' },
        },
  });
  return {
    kind: 'independentHits',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hits: [hit(0), hit(1), hit(1), hit(1)],
  };
}

/**
 * Snapshot: two arrows landing together (docs/research/magic-shortbow.md). Whether their accuracy rolls
 * are independent is unconfirmed; rolling accuracy and damage for each arrow is a simulator policy.
 * The max hit is its own formula, which gear bonuses added later leave alone; void, prayer and a
 * Slayer helmet still count for accuracy.
 */
function snapshotProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const hit: HitRollProfile = {
    accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, SNAPSHOT_ACCURACY] },
    damage: { kind: 'uniformToMaxHit' },
  };
  return { kind: 'independentHits', maxHit: { kind: 'rangedLevelAndAmmo' }, hits: [hit, hit] };
}

/**
 * A Bolt, Blast or Wave cast with the Twinflame staff (`twinflame.ts`): the ordinary cast, then the second
 * spell a tick later for 40% of the first hit's damage, floored.
 */
function twinflameDoubleCastProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  return {
    kind: 'priorDamageHits',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    first: { accuracy: toAccuracyProfile(stages.attackRollStages), damage: { kind: 'uniformToMaxHit' } },
    followUps: [
      {
        referenceHitIndex: 0,
        fraction: TWINFLAME_SECOND_HIT.fraction,
        impactDelayOffsetTicks: TWINFLAME_SECOND_HIT.impactDelayOffsetTicks,
        accuracy: 'whenDamagePositive',
        grantsExperience: false,
      },
    ],
  };
}

/** A Zorya's tome cast with Zorya's flow's increases last on the attack roll and the max hit, after every gear bonus. */
function zoryasTomeProfile(
  input: PlayerAttackProfileSelectionInput,
  accuracy: FormulaRatio,
  damage: FormulaRatio,
): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile([...stages.maxHitStages, damage]),
    hit: {
      accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, accuracy] },
      damage: { kind: 'uniformToMaxHit' },
    },
  };
}

/**
 * The charged Obligator's Thrust (`obligator.ts`): the ordinary hit, keeping the highest of its damage
 * rolls, with the large-target bonus for the target's own tiles in the 3x1 range last on the max hit.
 * Unknown defences give the two rolls every target gets.
 */
function obligatorThrustProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const bonus = obligatorLargeTargetBonus(input.obligatorRangeTiles ?? 0);
  const maxHitStages = bonus === null ? stages.maxHitStages : [...stages.maxHitStages, bonus];
  const defence = input.targetMeleeDefence;
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(maxHitStages),
    hit: {
      accuracy: toAccuracyProfile(stages.attackRollStages),
      damage: {
        kind: 'highestOfUniformToMaxHit',
        rolls: obligatorDamageRolls(defence ?? { stab: 0, slash: 0, crush: 0 }),
      },
    },
  };
}

/** Armadyl Eye or Evoke: the ordinary shot with its attack roll doubled, after every gear bonus. */
function boltSpecialProfile(input: PlayerAttackProfileSelectionInput, special: BoltSpecial): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hit: {
      accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, DOUBLE] },
      damage: { kind: 'uniformToMaxHit' },
      ...enchantedBoltEffect(input, special),
    },
  };
}

/**
 * Two hits of 0 to 75% of the max hit. Division (/w/Tonalztics_of_Ralos § Special attack, rev 15368852) "increases
 * accuracy by 50%", and against an NPC "the defence reduction from a successful first hit will apply
 * for the calculation of the second hit". The reduction is the registry's Division drain.
 */
function tonalzticsProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const maxHit = toMaxHitProfile(stages.maxHitStages);
  if (!input.isSpecialAttack) {
    return {
      kind: 'independentMultiHit',
      maxHit,
      accuracy: toAccuracyProfile(stages.attackRollStages),
      ...TONALZTICS_MAXIMUM,
    };
  }
  const drain = getSpecialAttackDef(TONALZTICS_ID)?.postHitEffects?.find(
    (effect) => effect.effect === 'drain_defence_by_magic',
  );
  return {
    kind: 'independentMultiHit',
    maxHit,
    accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, THREE_HALVES] },
    ...TONALZTICS_MAXIMUM,
    ...(drain === undefined ? {} : { defenceDrainBetweenHits: { targetMagicLevelRatio: drain.targetMagicLevelRatio } }),
  };
}

function toMaxHitProfile(stages: OrdinaryModifierStages['maxHitStages']): MaxHitProfile {
  const [first, ...rest] = stages;
  return first === undefined ? { kind: 'base' } : { kind: 'staged', stages: [first, ...rest] };
}

function toAccuracyProfile(stages: OrdinaryModifierStages['attackRollStages']): FormulaAccuracyProfile {
  return stages.length === 0 ? { kind: 'standard' } : { kind: 'standard', attackRollStages: stages };
}

/** A claw special: the weapon's ordinary max hit and accuracy, split by which attempt lands first. */
function clawSpecialProfile(
  input: PlayerAttackProfileSelectionInput,
  branches: NonEmptyReadonlyArray<AccuracyBranchProfile>,
  allMiss: NonEmptyReadonlyArray<AllMissOutcomeProfile>,
  impactDelayOffsetTicksBySplat?: NonEmptyReadonlyArray<number>,
): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  return {
    kind: 'accuracyBranchedSplit',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    accuracy: toAccuracyProfile(stages.attackRollStages),
    branches,
    allMiss,
    ...(impactDelayOffsetTicksBySplat === undefined ? {} : { impactDelayOffsetTicksBySplat }),
  };
}

/**
 * The fang's passive (/w/Osmumten's_fang, rev of 19 Jun 2026): a stab makes two accuracy checks
 * ({@link fangAccuracy}), and a hit "with any attack type" rolls 15-85% of the max hit. Slash and
 * crush styles keep the single roll.
 */
function fangOrdinaryProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const attackRollStages = stages.attackRollStages;
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hit: {
      accuracy: { kind: fangAccuracy(input), ...(attackRollStages.length === 0 ? {} : { attackRollStages }) },
      damage: { kind: 'uniformTrimmedMaxHit', trim: FANG_TRIM },
    },
  };
}

/**
 * Behead (/w/Soulreaper_axe, rev of 2 Oct 2026): per stack consumed, +12% accuracy, +6% max hit
 * and a minimum hit of 6% of the max hit before that bonus. That it is the unboosted max is the wiki's DPS
 * calculator's reading (compared as a black box, 1 January 2027); the one captured Behead is a max hit and says
 * nothing of the minimum. The stacks' Strength boost is spent before the max hit is worked out, so the caller plans
 * it from the un-stacked Strength level. The wiki is silent on Behead at zero stacks; it is taken as an ordinary hit
 * with no bonus. The minimum floors, which the wiki does not state.
 */
function beheadProfile(soulStacks: number): PlayerAttackProfile {
  const stacks = Math.min(SOULREAPER_MAX_STACKS, Math.max(0, Math.floor(soulStacks)));
  if (stacks === 0) return ORDINARY_ATTACK_PROFILE;
  const bonusPercent = 6 * stacks;
  return {
    kind: 'singleHit',
    maxHit: { kind: 'staged', stages: [{ numerator: 100 + bonusPercent, denominator: 100 }] },
    hit: {
      accuracy: { kind: 'standard', attackRollStages: [{ numerator: 100 + 12 * stacks, denominator: 100 }] },
      damage: {
        kind: 'uniformMaxHitFractionBounds',
        // Bounds scale the boosted max hit, so this divides the bonus back out. The floors agree: a max hit and
        // its bonus lose the same fraction, which is too small to take the minimum below a whole number.
        minimum: { ratio: { numerator: bonusPercent, denominator: 100 + bonusPercent }, rounding: 'floor' },
        maximum: { ratio: WHOLE, rounding: 'floor' },
      },
    },
  };
}

/**
 * Backstab (/w/Bone_dagger § Special attack, rev 15320268): it "will never miss as long as the target
 * has not been damaged previously or you weren't the last one to damage the target"; otherwise it is
 * an ordinary attack, with no damage modifier (/w/Special_attacks, rev 15410960). Its Defence drain is
 * the registry's post-hit effect.
 */
function backstabProfile(targetLastDamagedByPlayer: boolean): PlayerAttackProfile {
  if (targetLastDamagedByPlayer) return ORDINARY_ATTACK_PROFILE;
  return {
    kind: 'singleHit',
    maxHit: { kind: 'base' },
    hit: { accuracy: { kind: 'guaranteed' }, damage: { kind: 'uniformToMaxHit' } },
  };
}

/** A twin weapon's two halves ({@link TWIN_WEAPON_IDS}), each its own accuracy roll, with the ordinary attack's modifiers. */
function twinWeaponProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const accuracy = toAccuracyProfile(stages.attackRollStages);
  const half = (rounding: FractionBound['rounding']): HitRollProfile => ({
    accuracy,
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: NONE, rounding: 'floor' },
      maximum: { ratio: HALF, rounding },
    },
  });
  return {
    kind: 'independentHits',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hits: [half('floor'), half('ceiling')],
  };
}

/**
 * "It fires two arrows per attack which roll independent accuracy checks" (/w/Dark_bow, rev 15430277).
 * UNSOURCED: no value for the second arrow's hit delay was found, so both land on the first's tick.
 */
function darkBowProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const arrow: HitRollProfile = {
    accuracy: toAccuracyProfile(stages.attackRollStages),
    damage: { kind: 'uniformToMaxHit' },
  };
  return { kind: 'independentHits', maxHit: toMaxHitProfile(stages.maxHitStages), hits: [arrow, arrow] };
}

const DESCENT_OF_DRAGONS = { maxHit: THREE_HALVES, minimum: 8 } as const;
const DESCENT_OF_DARKNESS = { maxHit: { numerator: 13, denominator: 10 }, minimum: 5 } as const;
const DESCENT_ARROW_CAP = 48;

/**
 * The dark bow's special: the ordinary two arrows at the ordinary accuracy, with a higher max hit (x1.5 with dragon arrows,
 * x1.3 with any other) and a least damage that a miss deals too. Each arrow rolls from that least damage to the max hit,
 * and deals 48 at most. CALCULATOR ONLY (docs/research/dps-calculator-comparison.md). Dragon fire and seeking dragon arrows
 * count as any other. The cap was read with dragon arrows; it is assumed for the rest, whose max hit is lower.
 */
function descentProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const dragonArrow = input.resources?.kind === 'ammo' && isDragonArrow(input.resources.ammoId);
  const { maxHit, minimum } = dragonArrow ? DESCENT_OF_DRAGONS : DESCENT_OF_DARKNESS;
  const arrow: HitRollProfile = {
    accuracy: toAccuracyProfile(stages.attackRollStages),
    damage: { kind: 'uniformToMaxHitWithin', minimum, cap: DESCENT_ARROW_CAP },
    missDamage: minimum,
  };
  return { kind: 'independentHits', maxHit: toMaxHitProfile([...stages.maxHitStages, maxHit]), hits: [arrow, arrow] };
}

function mapHitRolls(
  hits: NonEmptyReadonlyArray<HitRollProfile>,
  transform: (hit: HitRollProfile) => HitRollProfile,
): NonEmptyReadonlyArray<HitRollProfile> {
  const [first, ...rest] = hits;
  return [transform(first), ...rest.map(transform)];
}

function independentSpecialProfile(attackRollStage: FormulaRatio, maxHitStage: FormulaRatio): PlayerAttackProfile {
  return {
    kind: 'independentMultiHit',
    maxHit: { kind: 'staged', stages: [maxHitStage] },
    accuracy: { kind: 'standard', attackRollStages: [attackRollStage] },
    maximumFractions: [WHOLE, WHOLE],
    maximumRounding: 'floor',
  };
}

/**
 * Penance: "increases damage dealt by 0.5% for every prayer point that the wielder is missing"
 * (/w/Abyssal_bludgeon § Special attack, rev 15186994), a max-hit multiplier of
 * 1.0 + 0.005 x missing points with no accuracy change (/w/Maximum_melee_hit, rev 15292108;
 * /w/Special_attacks rev 15350782 lists no attack roll modifier).
 */
function penanceProfile(missingPrayerPoints: number): PlayerAttackProfile {
  const missing = Math.max(0, Math.floor(missingPrayerPoints));
  return {
    kind: 'singleHit',
    maxHit: { kind: 'staged', stages: [{ numerator: 200 + missing, denominator: 200 }] },
    hit: { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
  };
}

const DAWNBRINGER_ID = 22516;

/**
 * The Dawnbringer "ignores accuracy rolls, meaning the player will always deal successful hits"
 * (/w/Dawnbringer, rev 15235020). Its max hit is a trident's (`poweredStaffData.ts`), halved and floored, then "at
 * least 2, even when reduced to 0 magic": that the magic damage bonus comes before both is the wiki's DPS calculator's
 * alone (compared as a black box, 1 January 2027).
 */
function dawnbringerOrdinaryProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const profile = halvedByDawnbringer(input);
  return {
    ...profile,
    maxHit: { ...profile.maxHit, minimum: 2 },
    hit: { ...profile.hit, accuracy: { kind: 'guaranteed' } },
  };
}

/**
 * The Dawnbringer's halving, last but for the elemental weakness and the tome. That it halves a spell cast by hand with it
 * too, which rolls accuracy as usual and has no least damage, is the wiki's DPS calculator's alone (1 January 2027).
 */
function halvedByDawnbringer(input: PlayerAttackProfileSelectionInput): SingleHitProfile {
  const profile = ordinaryProfileWithModifiers(input);
  return { ...profile, maxHit: appendMaxHitStage(profile.maxHit, HALF) };
}

/**
 * Break Shackles (/w/Blue_Moon_spear § Special attack, fetched 13 December 2026): +1.5% accuracy and
 * damage per tick of bind on the target, the damage bonus capped at +112.5% (75 ticks) and the
 * accuracy uncapped. Expressed as floored per-200 stages on the attack roll and the max hit, the
 * simulator's staged convention. An indefinitely bound target ("Yama is considered indefinitely bound
 * in his final phase, guaranteeing a hit and granting the maximum damage increase") is hit for sure
 * with the capped bonus; the damage is still rolled up to that max hit, not maxed.
 */
function breakShacklesProfile(bindingTicks: number): PlayerAttackProfile {
  const ticks = Math.max(0, bindingTicks);
  return {
    kind: 'singleHit',
    maxHit: { kind: 'staged', stages: [{ numerator: 200 + Math.min(225, 3 * ticks), denominator: 200 }] },
    hit: {
      accuracy: Number.isFinite(ticks)
        ? { kind: 'standard', attackRollStages: [{ numerator: 200 + 3 * ticks, denominator: 200 }] }
        : { kind: 'guaranteed' },
      damage: { kind: 'uniformToMaxHit' },
    },
  };
}

/** Pulsate: a guaranteed 75-150 "independent of user's stats" (/w/Special_attacks, rev 15410960). */
const PULSATE_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'guaranteed' },
    damage: { kind: 'uniformFixed', minimumInclusive: 75, maximumInclusive: 150 },
  },
};

/** One hit with an accuracy bonus, and each of `maxHitStages` floored in turn on the max hit. */
function singleHitSpecialProfile(
  attackRollStage: FormulaRatio,
  ...maxHitStages: readonly FormulaRatio[]
): PlayerAttackProfile {
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(maxHitStages),
    hit: {
      accuracy: { kind: 'standard', attackRollStages: [attackRollStage] },
      damage: { kind: 'uniformToMaxHit' },
    },
  };
}

function assertNever(value: never): never {
  throw new TypeError(`Unhandled player attack profile: ${JSON.stringify(value)}`);
}
