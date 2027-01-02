import { highestOfUniformRolls } from './damageSpec';
import {
  type CombatFormulaStyle,
  calculateMaxHit,
  calculatePlayerNpcRollDetails,
  doubleRollHitChance,
  hitChance,
  magicBonusHitChance,
  steadyStateHitChance,
} from './formulas';
import type {
  AccuracyBranchProfile,
  AllMissOutcomeProfile,
  DamageRollProfile,
  DefenceRollRule,
  ElementalTomeBonus,
  FormulaAccuracyProfile,
  FormulaRatio,
  FractionBound,
  HitProcProfile,
  HitRollProfile,
  MaxHitProfile,
  PlayerAttackDelivery,
  PlayerAttackRequest,
  PriorDamageFollowUpProfile,
  StandardAccuracyMode,
  SupportedPlayerAttackProfile,
} from './playerAttackProfiles';
import type {
  AccuracySpec,
  BranchSelectionMode,
  BranchSelectionSpec,
  DamageSpec,
  HitGate,
  HitProcSpec,
  NonEmptyReadonlyArray,
  PlannedHit,
  PlayerAttackPlan,
} from './playerAttackTypes';

export type {
  DamageRollProfile,
  FormulaAccuracyProfile,
  FormulaRatio,
  FractionBound,
  HitRollProfile,
  MaxHitProfile,
  PlayerAttackDelivery,
  PlayerAttackProfile,
  PlayerAttackRequest,
  PriorDamageFollowUpProfile,
} from './playerAttackProfiles';

type AccuracyRolls = {
  readonly attackRoll: number;
  readonly defenceRoll: number;
};

type PlanningContext = {
  readonly formulaStyle: CombatFormulaStyle;
  readonly delivery: PlayerAttackDelivery;
  readonly maxHit: number;
  readonly accuracyRolls: AccuracyRolls;
  readonly standardAccuracyMode: StandardAccuracyMode;
  readonly defenceRollRule?: DefenceRollRule;
  readonly elementalWeaknessPercent: number;
  readonly elementalTome?: ElementalTomeBonus;
  /** Entry `k` is the defence roll once `k` earlier hits have drained it; see `defenceDrainBetweenHits`. */
  readonly defenceRollsAfterDrains?: NonEmptyReadonlyArray<number>;
};

export function planPlayerAttack(request: PlayerAttackRequest): PlayerAttackPlan {
  switch (request.profile.kind) {
    case 'unsupported':
      return { kind: 'unsupported', gaps: request.profile.gaps };
    case 'singleHit':
    case 'independentMultiHit':
    case 'secondHitIfFirstAccurate':
    case 'independentHits':
    case 'priorDamageHits':
    case 'accuracyBranchedSplit':
      return compileReadyPlan(request, request.profile);
    default:
      return request.profile;
  }
}

function compileReadyPlan(request: PlayerAttackRequest, profile: SupportedPlayerAttackProfile): PlayerAttackPlan {
  const accuracyRolls = calculatePlayerNpcRollDetails(
    request.attacker,
    request.target,
    request.formulaStyle,
    request.equipmentStats,
    request.prayerMultipliers,
    request.defenceStyle,
    request.rangedDefenceType,
  );
  const baseMaxHit = calculateMaxHit(
    request.attacker,
    request.formulaStyle,
    request.equipmentStats,
    request.prayerMultipliers,
  );
  // A share of the base max hit, on top of every other bonus but the tome's (/w/Maximum_magic_hit, rev 15414371).
  const elementalWeaknessPercent = request.elementalWeaknessPercent ?? 0;
  const elementalWeaknessDamage = Math.floor(
    (Math.floor(request.attacker.magicBaseMaxHit ?? 0) * elementalWeaknessPercent) / 100,
  );
  const maxHitBeforeTome = applyMaxHitProfile(baseMaxHit, profile.maxHit, request) + elementalWeaknessDamage;
  const tome = request.elementalTome;
  const context: PlanningContext = {
    formulaStyle: request.formulaStyle,
    delivery: request.delivery,
    // The tome comes last, over the weakness too: "PreRollMaxHit = ⌊PreRollMaxHitBeforeTome × TomeBonus⌋"
    // (/w/Maximum_magic_hit, rev 15414371).
    maxHit: tome === undefined ? maxHitBeforeTome : applyRatio(maxHitBeforeTome, tome.maxHit),
    accuracyRolls,
    standardAccuracyMode: request.standardAccuracyMode ?? 'single_roll',
    ...(request.defenceRollRule === undefined ? {} : { defenceRollRule: request.defenceRollRule }),
    elementalWeaknessPercent,
    ...(tome === undefined ? {} : { elementalTome: tome }),
    ...(profile.kind === 'independentMultiHit' && profile.defenceDrainBetweenHits !== undefined
      ? {
          defenceRollsAfterDrains: defenceRollsAfterDrains(
            request,
            profile.maximumFractions.length,
            profile.defenceDrainBetweenHits.targetMagicLevelRatio,
          ),
        }
      : {}),
  };

  return {
    kind: 'ready',
    attackSpeedTicks: request.attackSpeedTicks,
    application: request.application,
    diagnostics: {
      baseAttackRoll: accuracyRolls.attackRoll,
      baseDefenceRoll: accuracyRolls.defenceRoll,
      baseMaxHit,
      profileMaxHit: highestRoll(profile, context.maxHit),
      ...(elementalWeaknessPercent === 0 ? {} : { elementalWeaknessPercent }),
    },
    hits: compileHits(profile, context),
    ...(profile.kind === 'accuracyBranchedSplit'
      ? {
          branchSelection: compileBranchSelection(
            profile.branches,
            profile.allMiss,
            profile.accuracy,
            context,
            profile.selection,
          ),
        }
      : {}),
  };
}

/** The max hit, with the single hit's post-roll bonus on it when it has one, or held to its hits' cap. */
function highestRoll(profile: SupportedPlayerAttackProfile, maxHit: number): number {
  if (profile.kind === 'independentHits' && profile.hits[0].damage.kind === 'uniformToMaxHitWithin') {
    const { minimum, cap } = profile.hits[0].damage;
    return Math.min(cap, Math.max(minimum, maxHit));
  }
  if (profile.kind !== 'singleHit' || profile.hit.damage.kind !== 'uniformToMaxHit') return maxHit;
  const { postRollBonus } = profile.hit.damage;
  return postRollBonus === undefined ? maxHit : maxHit + applyStages(maxHit, postRollBonus);
}

/**
 * The defence roll after each number of drains, `0` to `hitCount - 1`. Every drain is the same
 * size because it reads the target's Magic level, which the drain does not lower. A target's drain
 * floor holds, as `drainNpcStat` holds it when the drain lands.
 */
function defenceRollsAfterDrains(
  request: PlayerAttackRequest,
  hitCount: number,
  targetMagicLevelRatio: FormulaRatio,
): NonEmptyReadonlyArray<number> {
  const { target } = request;
  const drain = applyRatio(target.levels.magic, targetMagicLevelRatio);
  const floor = Math.min(target.levels.defence, target.defenceDrainFloor ?? 0);
  const rollAfter = (drains: number) =>
    calculatePlayerNpcRollDetails(
      request.attacker,
      { ...target, levels: { ...target.levels, defence: Math.max(floor, target.levels.defence - drains * drain) } },
      request.formulaStyle,
      request.equipmentStats,
      request.prayerMultipliers,
      request.defenceStyle,
      request.rangedDefenceType,
    ).defenceRoll;
  return [rollAfter(0), ...Array.from({ length: hitCount - 1 }, (_, index) => rollAfter(index + 1))];
}

function compileBranchSelection(
  branches: readonly AccuracyBranchProfile[],
  allMiss: NonEmptyReadonlyArray<AllMissOutcomeProfile>,
  accuracy: FormulaAccuracyProfile,
  context: PlanningContext,
  selection: BranchSelectionMode | undefined,
): BranchSelectionSpec {
  const chance = accuracySpecChance(compileAccuracy(accuracy, context));
  const [firstBranch, ...remainingBranches] = branches;
  if (firstBranch === undefined) throw new RangeError('Expected at least one accuracy branch');
  const toAttempt = (branch: AccuracyBranchProfile) => ({
    chance,
    total: {
      minimumInclusive: roundFraction(context.maxHit, branch.totalMinimum),
      maximumInclusive: roundFraction(context.maxHit, branch.totalMaximum),
    },
  });
  const [firstMiss, ...remainingMisses] = allMiss;
  return {
    attempts: [toAttempt(firstBranch), ...remainingBranches.map(toAttempt)],
    allMissWeights: [firstMiss.weight, ...remainingMisses.map((outcome) => outcome.weight)],
    ...(selection === undefined ? {} : { selection }),
  };
}

function accuracySpecChance(spec: AccuracySpec): number {
  switch (spec.kind) {
    case 'roll':
      return spec.chance;
    case 'guaranteed':
      return 1;
    default:
      throw new TypeError(`Accuracy ${spec.kind} cannot select a damage branch`);
  }
}

function compileHits(
  profile: SupportedPlayerAttackProfile,
  context: PlanningContext,
): readonly [PlannedHit, ...PlannedHit[]] {
  switch (profile.kind) {
    case 'singleHit':
      return [compileHit(profile.hit, { kind: 'always' }, context)];
    case 'independentMultiHit': {
      const [firstFraction, ...remainingFractions] = profile.maximumFractions;
      return [
        compileIndependentHit(firstFraction, profile, context, 0),
        ...remainingFractions.map((fraction, index) => compileIndependentHit(fraction, profile, context, index + 1)),
      ];
    }
    case 'secondHitIfFirstAccurate':
      return [
        compileHit(profile.first, { kind: 'always' }, context),
        compileHit(profile.second, { kind: 'ifPriorAccurate', priorHitIndex: 0 }, context),
      ];
    case 'independentHits': {
      const [firstHit, ...remainingHits] = profile.hits;
      return [
        compileHit(firstHit, { kind: 'always' }, context),
        ...remainingHits.map((hit) => compileHit(hit, { kind: 'always' }, context)),
      ];
    }
    case 'priorDamageHits': {
      const [firstFollowUp, ...remainingFollowUps] = profile.followUps;
      return [
        compileHit(profile.first, { kind: 'always' }, context),
        compilePriorDamageHit(firstFollowUp, context),
        ...remainingFollowUps.map((followUp) => compilePriorDamageHit(followUp, context)),
      ];
    }
    case 'accuracyBranchedSplit': {
      const [firstBranch, ...remainingBranches] = profile.branches;
      const splatCount = firstBranch.shares.length;
      for (const branch of remainingBranches) {
        if (branch.shares.length !== splatCount) {
          throw new RangeError('Every accuracy branch must split the total across the same number of hitsplats');
        }
      }
      if (profile.allMiss.some((outcome) => outcome.damages.length !== splatCount)) {
        throw new RangeError('Every all-miss outcome must cover the same number of hitsplats as each accuracy branch');
      }
      if (
        profile.impactDelayOffsetTicksBySplat !== undefined &&
        profile.impactDelayOffsetTicksBySplat.length !== splatCount
      ) {
        throw new RangeError('Impact-delay offsets must cover the same number of hitsplats as each accuracy branch');
      }
      return [
        compileSplitHit(profile, 0, context),
        ...firstBranch.shares.slice(1).map((_, index) => compileSplitHit(profile, index + 1, context)),
      ];
    }
    default:
      return profile;
  }
}

function compileSplitHit(
  profile: Extract<SupportedPlayerAttackProfile, { readonly kind: 'accuracyBranchedSplit' }>,
  splatIndex: number,
  context: PlanningContext,
): PlannedHit {
  const [firstBranch, ...remainingBranches] = profile.branches;
  const shareAt = (branch: AccuracyBranchProfile) => {
    const share = branch.shares[splatIndex];
    if (share === undefined) throw new RangeError(`Missing branch share for hitsplat ${splatIndex}`);
    const offsetFromTotal = leastTransferTotal(branch);
    return {
      fraction: share.fraction,
      offset: share.offset,
      ...(offsetFromTotal === 0 ? {} : { offsetFromTotal }),
    };
  };
  const missAt = (outcome: AllMissOutcomeProfile) => {
    const damage = outcome.damages[splatIndex];
    if (damage === undefined) throw new RangeError(`Missing all-miss damage for hitsplat ${splatIndex}`);
    return damage;
  };
  const [firstMiss, ...remainingMisses] = profile.allMiss;
  return {
    ...compileDelivery(context.delivery, profile.impactDelayOffsetTicksBySplat?.[splatIndex]),
    gate: { kind: 'always' },
    accuracy: { kind: 'whenDamagePositive' },
    damage: {
      kind: 'bySelectedBranch',
      branches: [shareAt(firstBranch), ...remainingBranches.map(shareAt)],
      allMiss: [missAt(firstMiss), ...remainingMisses.map(missAt)],
    },
  };
}

/** The least total whose splats can all give up the damage the branch moves off them; 0 when it moves none. */
function leastTransferTotal({ shares }: AccuracyBranchProfile): number {
  return Math.max(
    0,
    ...shares.map(({ fraction, offset }) =>
      offset < 0 ? Math.ceil((-offset * fraction.denominator) / fraction.numerator) : 0,
    ),
  );
}

function compileHit(profile: HitRollProfile, gate: HitGate, context: PlanningContext): PlannedHit {
  return {
    ...compileDelivery(context.delivery, profile.impactDelayOffsetTicks),
    gate,
    accuracy: compileAccuracy(profile.accuracy, context),
    damage: compileDamage(profile.damage, context),
    ...(profile.damage.kind === 'uniformToMaxHitWithin' ? { damageCap: profile.damage.cap } : {}),
    ...(profile.missDamage === undefined ? {} : { missDamage: profile.missDamage }),
    ...(profile.proc === undefined ? {} : { proc: compileProc(profile.proc, context.maxHit) }),
    ...(profile.hitBonus === undefined ? {} : { hitBonus: profile.hitBonus }),
    ...(profile.boltEffect === undefined ? {} : { boltEffect: profile.boltEffect }),
  };
}

function compileProc(profile: HitProcProfile, maxHit: number): HitProcSpec {
  const guaranteed = profile.guaranteedOnAccurateHit === true ? { guaranteedOnAccurateHit: true as const } : {};
  switch (profile.kind) {
    case 'rubyBolt':
      return {
        kind: 'fixedDamage',
        chance: profile.chancePercent / 100,
        damage: Math.min(profile.damageCap, Math.floor((profile.targetCurrentHp * profile.targetHpPercent) / 100)),
        selfDamageRatio: { numerator: 1, denominator: 10 },
        ...guaranteed,
      };
    case 'diamondBolt':
    case 'onyxBolt':
      return {
        kind: 'uniformDamage',
        chance: profile.chancePercent / 100,
        minimumInclusive: 0,
        maximumInclusive: Math.floor((maxHit * profile.maxHitPercent) / 100),
        ...(profile.kind === 'onyxBolt' ? { rolledAfterAccuracy: true as const } : {}),
        ...guaranteed,
      };
    default:
      return profile;
  }
}

function compileIndependentHit(
  fraction: FormulaRatio,
  { accuracy, maximumRounding }: Extract<SupportedPlayerAttackProfile, { kind: 'independentMultiHit' }>,
  context: PlanningContext,
  hitIndex: number,
): PlannedHit {
  const drained = context.defenceRollsAfterDrains;
  return {
    ...context.delivery,
    gate: { kind: 'always' },
    accuracy:
      drained === undefined || hitIndex === 0
        ? compileAccuracy(accuracy, context)
        : compileAccuracyAfterDrains(accuracy, context, drained, hitIndex),
    damage: {
      kind: 'uniform',
      minimumInclusive: 0,
      maximumInclusive: roundFraction(context.maxHit, { ratio: fraction, rounding: maximumRounding }),
    },
  };
}

function compilePriorDamageHit(followUp: PriorDamageFollowUpProfile, context: PlanningContext): PlannedHit {
  return {
    ...compileDelivery(context.delivery, followUp.impactDelayOffsetTicks),
    gate: { kind: 'ifPriorAccurate', priorHitIndex: followUp.referenceHitIndex },
    accuracy: followUp.accuracy === 'whenDamagePositive' ? { kind: 'whenDamagePositive' } : { kind: 'guaranteed' },
    damage: {
      kind: 'floorFractionOfPriorHit',
      priorHitIndex: followUp.referenceHitIndex,
      numerator: followUp.fraction.numerator,
      denominator: followUp.fraction.denominator,
    },
    ...(followUp.grantsExperience === false ? { grantsExperience: false as const } : {}),
    appliedDamage: true,
  };
}

function compileDelivery(delivery: PlayerAttackDelivery, impactDelayOffsetTicks = 0): PlayerAttackDelivery {
  if (!Number.isInteger(impactDelayOffsetTicks) || impactDelayOffsetTicks < 0) {
    throw new RangeError('impactDelayOffsetTicks must be a non-negative integer');
  }
  return {
    ...delivery,
    impactDelayTicks: delivery.impactDelayTicks + impactDelayOffsetTicks,
  };
}

function compileAccuracy(profile: FormulaAccuracyProfile, context: PlanningContext): AccuracySpec {
  const { accuracyRolls: rolls, standardAccuracyMode, elementalWeaknessPercent, elementalTome } = context;
  // The weakness adds its share of the roll before every other bonus, as it does to the max hit:
  // docs/research/dps-calculator-comparison.md.
  const weaknessRoll = applyRatio(rolls.attackRoll, { numerator: elementalWeaknessPercent, denominator: 100 });
  const attackRoll = (stages: readonly FormulaRatio[] | undefined) =>
    applyStages(rolls.attackRoll, [
      ...(stages ?? []),
      ...(elementalTome === undefined ? [] : [elementalTome.attackRoll]),
    ]) + weaknessRoll;
  switch (profile.kind) {
    case 'standard':
      return {
        kind: 'roll',
        chance: standardAccuracyChance(
          rollChances(attackRoll(profile.attackRollStages), rolls.defenceRoll, context.defenceRollRule),
          standardAccuracyMode,
        ),
      };
    case 'doubleRoll':
      return {
        kind: 'roll',
        chance: doubleRollHitChance(attackRoll(profile.attackRollStages), rolls.defenceRoll),
      };
    case 'repeatedRoll':
      return {
        kind: 'roll',
        chance: 1 - (1 - hitChance(attackRoll(profile.attackRollStages), rolls.defenceRoll)) ** 2,
      };
    case 'guaranteed':
      return { kind: 'guaranteed' };
    default:
      return profile;
  }
}

/** Hit `hitIndex` rolls against the Defence the hits before it have already drained. */
function compileAccuracyAfterDrains(
  profile: FormulaAccuracyProfile,
  context: PlanningContext,
  defenceRollsAfterDrains: NonEmptyReadonlyArray<number>,
  hitIndex: number,
): AccuracySpec {
  const chanceAfter = (drains: number): number => {
    const defenceRoll = defenceRollsAfterDrains[drains];
    if (defenceRoll === undefined) throw new RangeError(`Missing defence roll after ${drains} drains`);
    return accuracySpecChance(
      compileAccuracy(profile, { ...context, accuracyRolls: { ...context.accuracyRolls, defenceRoll } }),
    );
  };
  if (profile.kind === 'guaranteed') return { kind: 'guaranteed' };
  const priorHitIndices = Array.from({ length: hitIndex }, (_, index) => index);
  const [firstPrior, ...remainingPriors] = priorHitIndices;
  if (firstPrior === undefined) throw new RangeError('A drained roll needs an earlier hit');
  return {
    kind: 'rollByDrainingPriorCount',
    priorHitIndices: [firstPrior, ...remainingPriors],
    chances: [chanceAfter(0), ...priorHitIndices.map((index) => chanceAfter(index + 1))],
  };
}

/** The chance that one attack roll lands, and that the better of two does. */
type RollChances = { readonly single: number; readonly double: number };

/** A `sometimesReduced` rule is blended in, so that resolving the attack still takes its one random number. */
function rollChances(attackRoll: number, defenceRoll: number, rule: DefenceRollRule | undefined): RollChances {
  switch (rule?.kind) {
    case undefined:
      return { single: hitChance(attackRoll, defenceRoll), double: doubleRollHitChance(attackRoll, defenceRoll) };
    case 'sometimesReduced': {
      const whole = rollChances(attackRoll, defenceRoll, undefined);
      const reduced = rollChances(attackRoll, applyRatio(defenceRoll, rule.ratio), undefined);
      const blend = (usual: number, other: number) => (1 - rule.chance) * usual + rule.chance * other;
      return { single: blend(whole.single, reduced.single), double: blend(whole.double, reduced.double) };
    }
    case 'ignored': {
      const single = magicBonusHitChance(attackRoll, rule.baseMagicLevel);
      // The Confliction gauntlets' second roll does not help either.
      return { single, double: single };
    }
  }
}

function standardAccuracyChance({ single, double }: RollChances, mode: StandardAccuracyMode): number {
  switch (mode) {
    case 'single_roll':
      return single;
    case 'double_roll':
      return double;
    case 'steady_state':
      return steadyStateHitChance(single, double);
    default:
      return mode;
  }
}

function compileDamage(profile: DamageRollProfile, context: PlanningContext): DamageSpec {
  switch (profile.kind) {
    case 'uniformToMaxHit': {
      const uniform: DamageSpec = {
        kind: 'uniform',
        minimumInclusive: 0,
        maximumInclusive: context.maxHit,
      };
      const rolled: DamageSpec =
        profile.postRollBonus === undefined
          ? uniform
          : { kind: 'addFloorScaledCopy', base: uniform, stages: profile.postRollBonus };
      return context.formulaStyle === 'magic' ? { kind: 'minimum', base: rolled, minimumDamage: 1 } : rolled;
    }
    case 'uniformMaxHitFractionBounds':
      return {
        kind: 'uniform',
        minimumInclusive: roundFraction(context.maxHit, profile.minimum),
        maximumInclusive: roundFraction(context.maxHit, profile.maximum),
      };
    case 'uniformTrimmedMaxHit': {
      const trimmed = applyRatio(context.maxHit, profile.trim);
      return { kind: 'uniform', minimumInclusive: trimmed, maximumInclusive: context.maxHit - trimmed };
    }
    case 'uniformFixed':
      return {
        kind: 'uniform',
        minimumInclusive: profile.minimumInclusive,
        maximumInclusive: profile.maximumInclusive,
      };
    case 'highestOfUniformToMaxHit':
      return highestOfUniformRolls(0, context.maxHit, profile.rolls);
    case 'uniformToMaxHitWithin':
      return {
        kind: 'uniform',
        minimumInclusive: profile.minimum,
        maximumInclusive: Math.max(profile.minimum, context.maxHit),
      };
    default:
      return profile;
  }
}

function applyMaxHitProfile(baseMaxHit: number, profile: MaxHitProfile, request: PlayerAttackRequest): number {
  const maxHit = stagedMaxHit(baseMaxHit, profile, request) + (profile.flatBonus ?? 0);
  return profile.minimum === undefined ? maxHit : Math.max(profile.minimum, maxHit);
}

function stagedMaxHit(baseMaxHit: number, profile: MaxHitProfile, request: PlayerAttackRequest): number {
  switch (profile.kind) {
    case 'base':
      return baseMaxHit;
    case 'staged':
      return applyStages(baseMaxHit, profile.stages);
    case 'rangedLevelAndAmmo':
      if (request.ammoRangedStrength === undefined) throw new TypeError('This max hit needs the ammunition fired');
      return Math.floor(0.5 + ((request.attacker.levels.ranged + 10) * (request.ammoRangedStrength + 64)) / 640);
    case 'scaledMagicBase': {
      const { attacker } = request;
      const magicBaseMaxHit = applyRatio(Math.floor(attacker.magicBaseMaxHit ?? 0), profile.baseRatio);
      const maxHit = calculateMaxHit(
        { ...attacker, magicBaseMaxHit },
        request.formulaStyle,
        request.equipmentStats,
        request.prayerMultipliers,
      );
      return applyStages(maxHit, profile.stages);
    }
    default:
      return profile;
  }
}

function applyStages(value: number, stages: readonly FormulaRatio[]): number {
  return stages.reduce((current, stage) => applyRatio(current, stage), value);
}

function applyRatio(value: number, ratio: FormulaRatio): number {
  return Math.floor((value * ratio.numerator) / ratio.denominator);
}

function roundFraction(maxHit: number, bound: FractionBound): number {
  const value = (maxHit * bound.ratio.numerator) / bound.ratio.denominator;
  return Math.max(0, roundBound(value, bound.rounding) + (bound.offset ?? 0));
}

function roundBound(value: number, rounding: FractionBound['rounding']): number {
  switch (rounding) {
    case 'floor':
      return Math.floor(value);
    case 'ceiling':
      return Math.ceil(value);
    default:
      return rounding;
  }
}
