import type { BoltEffectKind } from '../../data/enchantedBolts';
import type { IncomingHitCap } from '../actors/NpcActor';
import type { DamageType } from '../actors/types';
import type { AttackKind } from '../events/types';
import type { TargetHitParams, TargetHitResolution } from './CombatSystem';
import type { CalcGap } from './combatGaps';

export type NonEmptyReadonlyArray<T> = readonly [T, ...T[]];

export type FloorRatio = {
  readonly numerator: number;
  readonly denominator: number;
};

export type AccuracySpec =
  | {
      readonly kind: 'roll';
      readonly chance: number;
    }
  | {
      readonly kind: 'guaranteed';
    }
  | {
      readonly kind: 'rollUnlessAnyPriorAccurate';
      readonly chance: number;
      readonly priorHitIndices: NonEmptyReadonlyArray<number>;
    }
  | {
      /**
       * One roll whose chance depends on how many of `priorHitIndices` drained the target first:
       * `chances[k]` applies when `k` of them did, so `chances` has one more entry than
       * `priorHitIndices`. A hit drains when it still deals damage once the swing's multipliers and the
       * target's own rule apply, and that rule lets it drain (`landedPlayerHit`), which is when
       * `CombatSystem` lands a damaging post-hit drain. The roll happens at launch, so the target's rule
       * is read as it stands then. For a swing whose earlier hits lower the target's Defence before this
       * one rolls, which the Tonalztics of Ralos' Division does against an NPC.
       */
      readonly kind: 'rollByDrainingPriorCount';
      readonly priorHitIndices: NonEmptyReadonlyArray<number>;
      readonly chances: NonEmptyReadonlyArray<number>;
    }
  | {
      /**
       * The hitsplat counts as a hit exactly when it deals damage, because the swing's accuracy
       * was already rolled once by {@link BranchSelectionSpec}. Giving these splats a roll of
       * their own instead re-rolls accuracy the game rolled once, and feeds a share that floors
       * to 0 into the player min-1 rule in `CombatSystem.applyResolvedHit` — which is what turns
       * Burning barrage's 0-0-0 miss into 1-1-1.
       */
      readonly kind: 'whenDamagePositive';
    };

export type DamageSpec =
  | {
      readonly kind: 'uniform';
      readonly minimumInclusive: number;
      readonly maximumInclusive: number;
    }
  | {
      readonly kind: 'fixed';
      readonly damage: number;
    }
  | {
      readonly kind: 'floorFractionOfPriorHit';
      readonly priorHitIndex: number;
      readonly numerator: number;
      readonly denominator: number;
    }
  | {
      readonly kind: 'minimum';
      readonly base: DamageSpec;
      readonly minimumDamage: number;
    }
  | {
      readonly kind: 'floorScale';
      readonly base: DamageSpec;
      readonly ratio: FloorRatio;
    }
  | {
      readonly kind: 'floorScaleOnProc';
      readonly base: DamageSpec;
      readonly chance: number;
      readonly ratio: FloorRatio;
    }
  | {
      readonly kind: 'addFloorScaledCopy';
      readonly base: DamageSpec;
      readonly stages: NonEmptyReadonlyArray<FloorRatio>;
    }
  | {
      readonly kind: 'weighted';
      readonly outcomes: NonEmptyReadonlyArray<WeightedDamageOutcome>;
    }
  | {
      readonly kind: 'bySelectedBranch';
      readonly branches: NonEmptyReadonlyArray<BranchSplitSpec>;
      /** This splat's damage in each of the swing's all-miss outcomes. */
      readonly allMiss: NonEmptyReadonlyArray<number>;
      /**
       * Floor applied ONLY when an accuracy attempt succeeded. An encounter minimum-hit rule
       * (Bloodied Blows' Wretched Strength) raises a hit that LANDED; wrapping the whole spec in
       * `minimum` instead raises the all-miss fallback too, and since these splats are accurate
       * exactly when they deal damage, that turns a swing which missed all three rolls into three
       * full-size accurate hits.
       */
      readonly minimumWhenSelected?: number;
    };

export type WeightedDamageOutcome = {
  readonly damage: number;
  readonly weight: number;
};

/** This hitsplat's share of the swing's total roll: `floor(total * n / d) + offset`. */
export type BranchSplitSpec = {
  readonly fraction: FloorRatio;
  readonly offset: number;
  /**
   * The least total the offset applies from; absent, every total. Where an offset moves damage between splats, every
   * splat of the branch has the same one, so a total too small to move from moves nothing.
   */
  readonly offsetFromTotal?: number;
};

export type AttackBranchSpec = {
  readonly chance: number;
  readonly total: {
    readonly minimumInclusive: number;
    readonly maximumInclusive: number;
  };
};

/**
 * How a swing's accuracy attempts pick its branch. `firstAccurate`: the attempts roll in order and
 * stop at the first success, whose index is the branch (the claws). `accurateCount`: every attempt
 * rolls, and the number that succeed, less one, is the branch (Brutal Swing's four rolls).
 */
export type BranchSelectionMode = 'firstAccurate' | 'accurateCount';

/**
 * One accuracy roll per attempt, picked by {@link BranchSelectionMode}; the picked branch decides
 * every `bySelectedBranch` splat's share, and its `total` range is rolled once for the whole
 * swing. Burning barrage is why the total is rolled here rather than on the first hitsplat: its
 * shares are 25%/25%/50% of one roll, and no later splat can recover that roll from an earlier
 * splat's floored share. When every attempt misses, one all-miss outcome is picked by weight for
 * the whole swing, for the same reason: Slice and Dice's misses land as 1-1-0-0 or 0-1-0-1, never
 * as independent per-splat rolls.
 */
export type BranchSelectionSpec = {
  readonly attempts: NonEmptyReadonlyArray<AttackBranchSpec>;
  readonly allMissWeights: NonEmptyReadonlyArray<number>;
  /** Absent means `firstAccurate`. */
  readonly selection?: BranchSelectionMode;
};

export type SelectedBranch =
  | {
      readonly kind: 'landed';
      /** The accuracy attempt that succeeded. */
      readonly index: number;
      readonly total: number;
    }
  | {
      readonly kind: 'allMiss';
      /** Index into the swing's all-miss outcomes. */
      readonly outcome: number;
    };

export type HitGate =
  | {
      readonly kind: 'always';
    }
  | {
      readonly kind: 'ifPriorAccurate';
      readonly priorHitIndex: number;
    }
  | {
      readonly kind: 'ifPriorInaccurate';
      readonly priorHitIndex: number;
    };

/**
 * An effect whose damage replaces the hit's own roll. Rolled before accuracy: an activated proc lands
 * whatever the accuracy roll would have said. With `rolledAfterAccuracy` (onyx bolts) only an accurate
 * hit rolls it. With `guaranteedOnAccurateHit`, a proc that did not activate is still forced by an
 * accurate roll, which is the Zaryte crossbow's Evoke.
 */
export type HitProcSpec = (
  | {
      readonly kind: 'fixedDamage';
      readonly chance: number;
      readonly damage: number;
      readonly selfDamageRatio?: FloorRatio;
    }
  | {
      readonly kind: 'uniformDamage';
      readonly chance: number;
      readonly minimumInclusive: number;
      readonly maximumInclusive: number;
    }
) & {
  readonly rolledAfterAccuracy?: true;
  readonly guaranteedOnAccurateHit?: true;
  /** An encounter's minimum hit, from the effect's own maximum (`transformPlayerAttackPlan`). */
  readonly minimumDamage?: number;
};

export type PlannedHit = {
  readonly style: DamageType;
  readonly attackKind: AttackKind;
  /** Absolute from swing launch, not relative to the previous hit. */
  readonly impactDelayTicks: number;
  readonly gate: HitGate;
  readonly accuracy: AccuracySpec;
  readonly damage: DamageSpec;
  /**
   * The most `damage` can deal, whatever it rolls (the dark bow's special). Applied after an encounter's own roll, minimum
   * or guaranteed maximum, which read the uncapped one; that order is assumed.
   */
  readonly damageCap?: number;
  /** See `HitRollProfile.missDamage`. */
  readonly missDamage?: number;
  readonly proc?: HitProcSpec;
  readonly hitBonus?: HitBonusSpec;
  /** The enchanted bolt behind `proc` or `hitBonus`, for what its activation does beyond the damage. */
  readonly boltEffect?: BoltEffect;
  /** `false` for a hit that grants no combat experience; see `PriorDamageFollowUpProfile`. */
  readonly grantsExperience?: false;
  /**
   * The hit's damage is damage dealt: its spec reads the earlier hits' damage as dealt
   * (`appliedPlayerHitDamage`), and the swing's multipliers do not apply to it again. Every
   * prior-damage follow-up is one: the Twinflame staff's second spell is 40% "of the damage dealt".
   */
  readonly appliedDamage?: true;
};

/**
 * A `chance` to add `damage` to the hit's own roll. Rolled only once the hit is accurate, after its
 * damage: the Sanguinesti staff's leech, whose activation the launch heals from, and dragonstone
 * bolts. Emerald and sapphire bolts add 0: only the activation matters.
 */
export type HitBonusSpec = {
  readonly chance: number;
  readonly damage: number;
  /**
   * Rolled before accuracy instead, without making the hit accurate: a miss still deals `damage` alone,
   * which no minimum raises (opal and pearl bolts).
   */
  readonly rolledBeforeAccuracy?: true;
  /** An accurate roll activates the bonus even when its chance did not (Evoke). */
  readonly guaranteedOnAccurateHit?: true;
  /**
   * An encounter's minimum hit for each outcome, from that outcome's own maximum
   * (`transformPlayerAttackPlan`), applied once the bonus is decided (`hitBonusDamage`).
   */
  readonly minimumDamage?: { readonly plain: number; readonly boosted: number };
};

/**
 * What an enchanted bolt's effect does at launch besides its damage (`player/enchantedBolts.ts`), with
 * every amount already worked out from the shot's gear and target.
 */
export type BoltEffect =
  | { readonly kind: Exclude<BoltEffectKind, 'sapphire' | 'emerald' | 'onyx'> }
  | { readonly kind: 'sapphire'; readonly prayerRestore: number }
  | { readonly kind: 'emerald'; readonly poisonSeverity: number }
  | { readonly kind: 'onyx'; readonly healPercent: number };

export type PlayerDamageApplication = {
  readonly outgoingDamageMultiplier: number;
  readonly specialAttackDamageMultiplier: number;
  /**
   * The target's `NpcActor.incomingHitCap`, read by the projection only: `CombatSystem` applies the
   * cap itself at impact, from the target.
   */
  readonly targetHitCap?: IncomingHitCap;
  /**
   * What the target's encounter makes of a hit of this attack once the multipliers above apply
   * (`EncounterEngineRules.resolveTargetHitDamage`, as it stands at launch). The projection reads it, and
   * so does a roll that turns on an earlier hit's drain; `CombatSystem` asks the encounter itself at impact.
   */
  readonly resolveTargetHit?: (hit: PlannedTargetHit) => TargetHitResolution;
};

/** A hit as {@link PlayerDamageApplication.resolveTargetHit} sees it. */
export type PlannedTargetHit = Pick<TargetHitParams, 'style' | 'attackKind' | 'damage' | 'accurate'> & {
  readonly impactDelayTicks: number;
};

export type PlayerAttackCalculationDiagnostics = {
  readonly baseAttackRoll: number;
  readonly baseDefenceRoll: number;
  readonly baseMaxHit: number;
  readonly profileMaxHit: number;
  /** The target's elemental weakness percent this attack applies; absent when it applies none. */
  readonly elementalWeaknessPercent?: number;
};

export type PlayerAttackPlan =
  | {
      readonly kind: 'ready';
      readonly attackSpeedTicks: number;
      readonly application: PlayerDamageApplication;
      readonly hits: NonEmptyReadonlyArray<PlannedHit>;
      readonly branchSelection?: BranchSelectionSpec;
      /**
       * The encounter makes every hit miss (`EncounterEngineRules.validateAttack`). The attack still rolls as planned,
       * and its rolls are discarded: a projection counts nothing (`projectPlayerAttack`).
       */
      readonly forcedMiss?: true;
      readonly diagnostics?: PlayerAttackCalculationDiagnostics;
    }
  | {
      readonly kind: 'unsupported';
      readonly gaps: NonEmptyReadonlyArray<CalcGap>;
    };

export type ReadyPlayerAttackPlan = Extract<PlayerAttackPlan, { readonly kind: 'ready' }>;

export type ResolvedHit = {
  readonly planIndex: number;
  readonly style: DamageType;
  readonly attackKind: AttackKind;
  readonly impactDelayTicks: number;
  readonly gatePassed: boolean;
  readonly accuracySucceeded: boolean;
  /** Damage before application multiplier stages. On a miss, only what a `hitBonus` deals alone; otherwise 0. */
  readonly rolledDamage: number;
  /** The hit's `proc` or `hitBonus` activated. */
  readonly procActivated?: true;
  /** The planned `boltEffect`, on a hit where it activated. */
  readonly boltEffect?: BoltEffect;
  readonly procSelfDamageRatio?: FloorRatio;
  readonly grantsExperience?: false;
  readonly appliedDamage?: true;
};

export type ResolvedAttack = {
  readonly attackSpeedTicks: number;
  readonly application: PlayerDamageApplication;
  /** One stable entry per planned hit, including gate-suppressed hits. */
  readonly hits: NonEmptyReadonlyArray<ResolvedHit>;
  readonly selectedBranch: SelectedBranch | null;
};

export type ProjectedHit = {
  readonly planIndex: number;
  readonly gateProbability: number;
  readonly accuracyProbability: number;
  readonly expectedRolledDamage: number;
  readonly expectedAppliedDamage: number;
  readonly maximumRolledDamage: number;
  readonly maximumAppliedDamage: number;
  /** The chance per attack that the hit's `proc` or `hitBonus` activates. */
  readonly procProbability: number;
};

export type AttackProjection = {
  readonly hits: NonEmptyReadonlyArray<ProjectedHit>;
  readonly expectedRolledDamagePerAttack: number;
  readonly expectedAppliedDamagePerAttack: number;
  readonly maximumRolledDamagePerAttack: number;
  readonly maximumAppliedDamagePerAttack: number;
  readonly appliedDamagePerSecond: number;
};
