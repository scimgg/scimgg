import type { EquipmentStats } from '../../types/equipmentStats';
import type { DamageType } from '../actors/types';
import type { AttackKind } from '../events/types';
import type { CalcGap } from './combatGaps';
import type {
  CombatFormulaStyle,
  NpcFormulaActor,
  PlayerFormulaActor,
  PrayerMultipliers,
  RangedDefenceType,
} from './formulas';
import type {
  BoltEffect,
  BranchSelectionMode,
  HitBonusSpec,
  NonEmptyReadonlyArray,
  PlayerDamageApplication,
} from './playerAttackTypes';

export type FormulaRatio = {
  readonly numerator: number;
  readonly denominator: number;
};

export type StandardAccuracyMode = 'single_roll' | 'double_roll' | 'steady_state';

export type FormulaAccuracyProfile =
  | {
      readonly kind: 'standard';
      readonly attackRollStages?: readonly FormulaRatio[];
    }
  | {
      readonly kind: 'doubleRoll';
      readonly attackRollStages?: readonly FormulaRatio[];
    }
  | {
      readonly kind: 'guaranteed';
    };

export type MaxHitProfile =
  | {
      readonly kind: 'base';
    }
  | {
      readonly kind: 'staged';
      readonly stages: readonly [FormulaRatio, ...FormulaRatio[]];
    }
  | {
      /**
       * `floor(0.5 + (ranged level + 10) × (ammo ranged strength + 64) / 640)`, from the boosted level and
       * the fired ammunition alone: prayers, void, other gear and Slayer bonuses never move it (Snapshot).
       */
      readonly kind: 'rangedLevelAndAmmo';
    };

export type FractionBound = {
  readonly ratio: FormulaRatio;
  readonly rounding: 'floor' | 'ceiling';
  /** Added after rounding, e.g. Slice and Dice's "1 point less than the max hit". */
  readonly offset?: number;
};

/** One way a swing whose every accuracy roll missed can land, with a damage per hitsplat. */
export type AllMissOutcomeProfile = {
  readonly weight: number;
  readonly damages: NonEmptyReadonlyArray<number>;
};

export type DamageRollProfile =
  | {
      readonly kind: 'uniformToMaxHit';
    }
  | {
      readonly kind: 'uniformMaxHitFractionBounds';
      readonly minimum: FractionBound;
      readonly maximum: FractionBound;
    }
  | {
      /** From `floor(max * trim)` to `max - floor(max * trim)`: the same amount trimmed off each end. */
      readonly kind: 'uniformTrimmedMaxHit';
      readonly trim: FormulaRatio;
    }
  | {
      /** A fixed range that no max hit, gear or prayer moves (the Dawnbringer's Pulsate). */
      readonly kind: 'uniformFixed';
      readonly minimumInclusive: number;
      readonly maximumInclusive: number;
    }
  | {
      /** The highest of `rolls` independent rolls from 0 to the max hit (the charged Obligator's Thrust). */
      readonly kind: 'highestOfUniformToMaxHit';
      readonly rolls: number;
    };

export type HitProcProfile = (
  | {
      readonly kind: 'rubyBolt';
      readonly chancePercent: number;
      readonly targetCurrentHp: number;
      /** Damage is this percent of the target's current hitpoints, floored, up to `damageCap`. */
      readonly targetHpPercent: number;
      readonly damageCap: number;
    }
  | {
      /** Diamond's effect lands whatever the accuracy roll; onyx's needs an accurate one. */
      readonly kind: 'diamondBolt' | 'onyxBolt';
      readonly chancePercent: number;
      /** Damage rolls from 0 to this percent of the max hit, floored. */
      readonly maxHitPercent: number;
    }
) & {
  /** An accurate roll activates the proc even when its chance did not (the Zaryte crossbow's Evoke). */
  readonly guaranteedOnAccurateHit?: true;
};

export type HitRollProfile = {
  readonly impactDelayOffsetTicks?: number;
  readonly accuracy: FormulaAccuracyProfile;
  readonly damage: DamageRollProfile;
  readonly proc?: HitProcProfile;
  readonly hitBonus?: HitBonusSpec;
  readonly boltEffect?: BoltEffect;
};

/** A hit of `fraction` of the reference hit's damage as dealt, floored, dealt as is. */
export type PriorDamageFollowUpProfile = {
  readonly referenceHitIndex: number;
  readonly fraction: FormulaRatio;
  readonly impactDelayOffsetTicks?: number;
  /**
   * `guaranteed` (the default) lands the share as a hit even when it floors to 0, which the player
   * minimum then raises to 1. `whenDamagePositive` lands it only when it deals damage, and blocks
   * otherwise: the Twinflame staff's second spell after a first hit of 1 or a splash.
   */
  readonly accuracy?: 'guaranteed' | 'whenDamagePositive';
  /** `false` for a hit that grants no combat experience (the Twinflame staff's second spell). */
  readonly grantsExperience?: false;
};

export type SplitShareProfile = {
  readonly fraction: FormulaRatio;
  readonly offset: number;
};

export type AccuracyBranchProfile = {
  readonly totalMinimum: FractionBound;
  readonly totalMaximum: FractionBound;
  readonly shares: NonEmptyReadonlyArray<SplitShareProfile>;
};

export type PlayerAttackProfile =
  | {
      readonly kind: 'singleHit';
      readonly maxHit: MaxHitProfile;
      readonly hit: HitRollProfile;
    }
  | {
      readonly kind: 'independentMultiHit';
      readonly maxHit: MaxHitProfile;
      readonly accuracy: FormulaAccuracyProfile;
      readonly maximumFractions: readonly [FormulaRatio, ...FormulaRatio[]];
      /**
       * Each accurate hit lowers the target's Defence by this fraction of its current Magic level,
       * floored, before the next hit rolls: Division against an NPC. The post-hit drain itself is
       * the special's registry effect; this only lets the later rolls see it.
       */
      readonly defenceDrainBetweenHits?: { readonly targetMagicLevelRatio: FormulaRatio };
    }
  | {
      readonly kind: 'secondHitIfFirstAccurate';
      readonly maxHit: MaxHitProfile;
      readonly first: HitRollProfile;
      readonly second: HitRollProfile;
    }
  | {
      /**
       * Hits that each roll their own accuracy and damage, none gated on another: the twin weapons'
       * two halves. Unlike `independentMultiHit`, whose fractions all floor, each hit has its own
       * roll profile, so the halves of an odd max hit can round apart (45 is 22 + 23).
       */
      readonly kind: 'independentHits';
      readonly maxHit: MaxHitProfile;
      readonly hits: NonEmptyReadonlyArray<HitRollProfile>;
    }
  | {
      readonly kind: 'priorDamageHits';
      readonly maxHit: MaxHitProfile;
      readonly first: HitRollProfile;
      readonly followUps: readonly [PriorDamageFollowUpProfile, ...PriorDamageFollowUpProfile[]];
    }
  | {
      readonly kind: 'accuracyBranchedSplit';
      readonly maxHit: MaxHitProfile;
      readonly accuracy: FormulaAccuracyProfile;
      /** One accuracy attempt per branch; absent means `firstAccurate`. */
      readonly selection?: BranchSelectionMode;
      readonly branches: NonEmptyReadonlyArray<AccuracyBranchProfile>;
      /** Whole-swing outcomes, so a miss can spread damage across splats (Slice and Dice's 1-1-0-0). */
      readonly allMiss: NonEmptyReadonlyArray<AllMissOutcomeProfile>;
      /**
       * Each hitsplat's {@link HitRollProfile.impactDelayOffsetTicks}, by position, whatever the
       * branch: Slice and Dice's last two splats land a tick after its first two. Absent means
       * every splat lands with the delivery.
       */
      readonly impactDelayOffsetTicksBySplat?: NonEmptyReadonlyArray<number>;
    }
  | {
      readonly kind: 'unsupported';
      readonly gaps: readonly [CalcGap, ...CalcGap[]];
    };

export type PlayerAttackDelivery = {
  readonly style: DamageType;
  readonly attackKind: AttackKind;
  readonly impactDelayTicks: number;
};

export type PlayerAttackRequest = {
  readonly attacker: PlayerFormulaActor;
  readonly target: NpcFormulaActor;
  readonly formulaStyle: CombatFormulaStyle;
  readonly equipmentStats: Readonly<EquipmentStats>;
  /** The fired ammunition's own ranged strength; required by a `rangedLevelAndAmmo` max hit. */
  readonly ammoRangedStrength?: number;
  readonly prayerMultipliers: PrayerMultipliers;
  readonly attackSpeedTicks: number;
  readonly delivery: PlayerAttackDelivery;
  readonly application: PlayerDamageApplication;
  readonly profile: PlayerAttackProfile;
  readonly standardAccuracyMode?: StandardAccuracyMode;
  /** Target defence to roll against when it differs from `formulaStyle` (a fixed special). */
  readonly defenceStyle?: CombatFormulaStyle;
  /** The attacking weapon's ranged type; only consulted when the defence roll is ranged. */
  readonly rangedDefenceType: RangedDefenceType;
  /** The target's elemental weakness percent when the cast spell matches its element; absent otherwise. */
  readonly elementalWeaknessPercent?: number;
};

export type SupportedPlayerAttackProfile = Exclude<PlayerAttackProfile, { readonly kind: 'unsupported' }>;
