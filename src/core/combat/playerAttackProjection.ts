import type { IncomingHitCap } from '../actors/NpcActor';
import { visitDamageSpecOutcomes } from './damageSpecMass';
import { collectFutureDependencies, dependencyKey } from './playerAttackProjectionDependencies';
import type {
  AttackProjection,
  BranchSelectionSpec,
  HitGate,
  HitProcSpec,
  PlannedHit,
  PlayerDamageApplication,
  ProjectedHit,
  ReadyPlayerAttackPlan,
  SelectedBranch,
} from './playerAttackTypes';
import { appliedPlayerHitDamage, hitBonusDamage, landedPlayerHit } from './playerHitApplication';

type Branch = {
  readonly probability: number;
  readonly priorAccuracy: readonly boolean[];
  readonly priorDamage: readonly number[];
  readonly maximumRolledTotal: number;
  readonly maximumAppliedTotal: number;
  readonly selectedBranch: SelectedBranch | null;
};

type ProjectionStep = {
  readonly planIndex: number;
  readonly hit: PlannedHit;
  readonly priorHits: readonly PlannedHit[];
  readonly branches: readonly Branch[];
  readonly application: PlayerDamageApplication;
  readonly forcedMiss: boolean;
  readonly futureDependencies: ReturnType<typeof collectFutureDependencies>;
};

type ProjectionStepResult = {
  readonly hit: ProjectedHit;
  readonly branches: readonly Branch[];
};

type HitOutcome = {
  readonly accuracySucceeded: boolean;
  readonly rolledDamage: number;
  readonly probability: number;
  readonly procActivated?: true;
};

/** What the attack deals: with {@link ReadyPlayerAttackPlan.forcedMiss} every hit misses, and a bonus on a miss is lost. */
export function projectPlayerAttack(plan: ReadyPlayerAttackPlan): AttackProjection {
  return projectHits(plan, plan.forcedMiss === true);
}

/** What the attack rolls, whether or not the encounter lets it land: for a roll's maximum, or one that another target shares. */
export function projectPlayerAttackRolls(plan: ReadyPlayerAttackPlan): AttackProjection {
  return projectHits(plan, false);
}

function projectHits(plan: ReadyPlayerAttackPlan, forcedMiss: boolean): AttackProjection {
  const [firstHit, ...remainingHits] = plan.hits;
  let branches: readonly Branch[] = seedBranches(plan.branchSelection);

  const firstResult = projectHit({
    planIndex: 0,
    hit: firstHit,
    priorHits: [],
    branches,
    application: plan.application,
    forcedMiss,
    futureDependencies: collectFutureDependencies(plan.hits, 1),
  });
  const projectedHits: [ProjectedHit, ...ProjectedHit[]] = [firstResult.hit];
  branches = firstResult.branches;

  let planIndex = 1;
  for (const hit of remainingHits) {
    const result = projectHit({
      planIndex,
      hit,
      priorHits: plan.hits.slice(0, planIndex),
      branches,
      application: plan.application,
      forcedMiss,
      futureDependencies: collectFutureDependencies(plan.hits, planIndex + 1),
    });
    projectedHits.push(result.hit);
    branches = result.branches;
    planIndex += 1;
  }

  const expectedRolledDamagePerAttack = projectedHits.reduce((total, hit) => total + hit.expectedRolledDamage, 0);
  const expectedAppliedDamagePerAttack = projectedHits.reduce((total, hit) => total + hit.expectedAppliedDamage, 0);
  const maximumRolledDamagePerAttack = branches.reduce(
    (maximum, branch) => Math.max(maximum, branch.maximumRolledTotal),
    0,
  );
  const maximumAppliedDamagePerAttack = branches.reduce(
    (maximum, branch) => Math.max(maximum, branch.maximumAppliedTotal),
    0,
  );

  return {
    hits: projectedHits,
    expectedRolledDamagePerAttack,
    expectedAppliedDamagePerAttack,
    maximumRolledDamagePerAttack,
    maximumAppliedDamagePerAttack,
    appliedDamagePerSecond: expectedAppliedDamagePerAttack / (plan.attackSpeedTicks * 0.6),
  };
}

function seedBranches(selection: BranchSelectionSpec | undefined): readonly Branch[] {
  const empty = {
    priorAccuracy: [],
    priorDamage: [],
    maximumRolledTotal: 0,
    maximumAppliedTotal: 0,
  } as const;
  if (selection === undefined) return [{ ...empty, probability: 1, selectedBranch: null }];

  // Unreachable branches are DROPPED, not seeded at probability zero. A guaranteed swing forces
  // the first attempt to chance 1, and a zero-probability later branch left in the list still
  // contributes its damage to the per-hit maxima — which `guaranteedMaximum` then pins as fixed
  // damage, combining splats from branches that cannot both happen.
  const seeded: Branch[] = [];
  const { landed, allMiss } = branchProbabilities(selection);
  for (const [index, attempt] of selection.attempts.entries()) {
    const { minimumInclusive, maximumInclusive } = attempt.total;
    const totalCount = maximumInclusive - minimumInclusive + 1;
    const perTotal = (landed[index] ?? 0) / totalCount;
    if (perTotal > 0) {
      for (let total = minimumInclusive; total <= maximumInclusive; total += 1) {
        seeded.push({ ...empty, probability: perTotal, selectedBranch: { kind: 'landed', index, total } });
      }
    }
  }
  if (allMiss > 0 || seeded.length === 0) {
    const totalWeight = selection.allMissWeights.reduce((total, weight) => total + weight, 0);
    for (const [outcome, weight] of selection.allMissWeights.entries()) {
      if (weight > 0 || seeded.length === 0) {
        seeded.push({
          ...empty,
          probability: (allMiss * weight) / totalWeight,
          selectedBranch: { kind: 'allMiss', outcome },
        });
      }
    }
  }
  return seeded;
}

/** The chance each branch is picked, and that none is, under the selection's mode. */
function branchProbabilities(selection: BranchSelectionSpec): {
  readonly landed: readonly number[];
  readonly allMiss: number;
} {
  if (selection.selection === 'accurateCount') {
    // byCount[k]: the chance exactly k of the attempts rolled so far landed.
    let byCount = [1];
    for (const { chance } of selection.attempts) {
      byCount = [...byCount, 0].map(
        (probability, count) => probability * (1 - chance) + (count > 0 ? (byCount[count - 1] ?? 0) * chance : 0),
      );
    }
    return { landed: byCount.slice(1), allMiss: byCount[0] ?? 0 };
  }
  const landed: number[] = [];
  let reachedProbability = 1;
  for (const { chance } of selection.attempts) {
    landed.push(reachedProbability * chance);
    reachedProbability *= 1 - chance;
  }
  return { landed, allMiss: reachedProbability };
}

function projectHit(step: ProjectionStep): ProjectionStepResult {
  const nextBranches = new Map<string, Branch>();
  let gateProbability = 0;
  let accuracyProbability = 0;
  let expectedRolledDamage = 0;
  let expectedAppliedDamage = 0;
  let maximumRolledDamage = 0;
  let maximumAppliedDamage = 0;
  let procProbability = 0;

  const recordOutcome = (branch: Branch, outcome: HitOutcome): void => {
    const applied = capTargetHit(
      landedPlayerHit(step.hit, outcome.accuracySucceeded, outcome.rolledDamage, step.application).damage,
      step.application.targetHitCap,
    );
    if (outcome.accuracySucceeded) {
      accuracyProbability += outcome.probability;
    }
    if (outcome.procActivated === true) procProbability += outcome.probability;
    expectedRolledDamage += outcome.probability * outcome.rolledDamage;
    expectedAppliedDamage += outcome.probability * applied.expected;
    maximumRolledDamage = Math.max(maximumRolledDamage, outcome.rolledDamage);
    maximumAppliedDamage = Math.max(maximumAppliedDamage, applied.maximum);

    const nextBranch: Branch = {
      probability: outcome.probability,
      priorAccuracy: [...branch.priorAccuracy, outcome.accuracySucceeded],
      priorDamage: [...branch.priorDamage, outcome.rolledDamage],
      maximumRolledTotal: branch.maximumRolledTotal + outcome.rolledDamage,
      maximumAppliedTotal: branch.maximumAppliedTotal + applied.maximum,
      selectedBranch: branch.selectedBranch,
    };
    const key = dependencyKey(
      nextBranch.priorAccuracy,
      nextBranch.priorDamage,
      nextBranch.selectedBranch,
      step.futureDependencies,
    );
    const existing = nextBranches.get(key);
    nextBranches.set(
      key,
      existing === undefined
        ? nextBranch
        : {
            ...existing,
            probability: existing.probability + nextBranch.probability,
            maximumRolledTotal: Math.max(existing.maximumRolledTotal, nextBranch.maximumRolledTotal),
            maximumAppliedTotal: Math.max(existing.maximumAppliedTotal, nextBranch.maximumAppliedTotal),
          },
    );
  };

  for (const branch of step.branches) {
    const priorDamage = step.hit.appliedDamage === true ? priorAppliedDamage(step, branch) : branch.priorDamage;
    if (!gatePasses(step.hit.gate, branch.priorAccuracy)) {
      recordOutcome(branch, { accuracySucceeded: false, rolledDamage: 0, probability: branch.probability });
      continue;
    }

    gateProbability += branch.probability;
    if (step.forcedMiss) {
      recordOutcome(branch, { accuracySucceeded: false, rolledDamage: 0, probability: branch.probability });
      continue;
    }
    if (step.hit.accuracy.kind === 'whenDamagePositive') {
      visitOwnDamageOutcomes(step.hit, priorDamage, branch.selectedBranch, (rolledDamage, chance) => {
        recordOutcome(branch, {
          accuracySucceeded: rolledDamage > 0,
          rolledDamage,
          probability: branch.probability * chance,
        });
      });
      continue;
    }

    const { proc, hitBonus: bonus } = step.hit;
    const procChance = proc?.rolledAfterAccuracy === true ? 0 : (proc?.chance ?? 0);
    if (proc !== undefined && procChance > 0) {
      visitProcDamageOutcomes(proc, (rolledDamage, damageProbability) => {
        recordOutcome(branch, {
          accuracySucceeded: true,
          rolledDamage,
          probability: branch.probability * procChance * damageProbability,
          procActivated: true,
        });
      });
    }

    const successChance = accuracySuccessChance(step, branch);
    if (successChance < 1) {
      const missProbability = branch.probability * (1 - procChance) * (1 - successChance);
      const missBonusChance = bonus?.rolledBeforeAccuracy === true ? bonus.chance : 0;
      if (bonus !== undefined && missBonusChance > 0) {
        recordOutcome(branch, {
          accuracySucceeded: false,
          rolledDamage: bonus.damage,
          probability: missProbability * missBonusChance,
          procActivated: true,
        });
      }
      recordOutcome(branch, {
        accuracySucceeded: false,
        rolledDamage: step.hit.missDamage ?? 0,
        probability: missProbability * (1 - missBonusChance),
      });
    }
    // The chance that an accurate hit activates each effect: certain when guaranteed.
    const accurateProcChance =
      proc?.guaranteedOnAccurateHit === true ? 1 : proc?.rolledAfterAccuracy === true ? proc.chance : 0;
    const bonusChance = bonus?.guaranteedOnAccurateHit === true ? 1 : (bonus?.chance ?? 0);
    if (successChance > 0 && proc !== undefined && accurateProcChance > 0) {
      visitProcDamageOutcomes(proc, (rolledDamage, damageProbability) => {
        recordOutcome(branch, {
          accuracySucceeded: true,
          rolledDamage,
          probability: branch.probability * (1 - procChance) * successChance * accurateProcChance * damageProbability,
          procActivated: true,
        });
      });
    }
    if (successChance > 0 && accurateProcChance < 1) {
      visitOwnDamageOutcomes(step.hit, priorDamage, branch.selectedBranch, (rolledDamage, damageProbability) => {
        const probability =
          branch.probability * (1 - procChance) * successChance * (1 - accurateProcChance) * damageProbability;
        if (bonus !== undefined && bonusChance > 0) {
          recordOutcome(branch, {
            accuracySucceeded: true,
            rolledDamage: hitBonusDamage(bonus, rolledDamage, true),
            probability: probability * bonusChance,
            procActivated: true,
          });
        }
        // An outcome that cannot happen must not reach the maxima.
        if (bonusChance >= 1) return;
        recordOutcome(branch, {
          accuracySucceeded: true,
          rolledDamage: bonus === undefined ? rolledDamage : hitBonusDamage(bonus, rolledDamage, false),
          probability: probability * (1 - bonusChance),
        });
      });
    }
  }

  return {
    hit: {
      planIndex: step.planIndex,
      gateProbability,
      accuracyProbability,
      expectedRolledDamage,
      expectedAppliedDamage,
      maximumRolledDamage,
      maximumAppliedDamage,
      procProbability,
    },
    branches: [...nextBranches.values()],
  };
}

/**
 * The target's hit cap, in `CombatSystem.applyDamage`'s order for a player's hit on an NPC: after the
 * application multipliers and the encounter's own rule, and before the remaining-HP clamp, which the projection does not model
 * (nor an NPC's protection prayer between them; Elysian mitigation is for player targets only). A
 * capped hit is a uniform draw in `[min, max]` there, so here it contributes that draw's mean, and
 * `max` at most, without reading any RNG.
 */
function capTargetHit(damage: number, cap: IncomingHitCap | undefined): { expected: number; maximum: number } {
  if (cap === undefined || damage <= cap.above) return { expected: damage, maximum: damage };
  return { expected: (cap.min + cap.max) / 2, maximum: cap.max };
}

/** The outcomes of the hit's own damage roll, held to its cap. */
function visitOwnDamageOutcomes(
  { damage, damageCap }: PlannedHit,
  priorDamage: readonly number[],
  selectedBranch: SelectedBranch | null,
  visit: (damage: number, probability: number) => void,
): void {
  visitDamageSpecOutcomes(damage, priorDamage, selectedBranch, (rolled, probability) =>
    visit(damageCap === undefined ? rolled : Math.min(damageCap, rolled), probability),
  );
}

function visitProcDamageOutcomes(proc: HitProcSpec, visit: (damage: number, probability: number) => void): void {
  switch (proc.kind) {
    case 'fixedDamage':
      visit(Math.max(proc.minimumDamage ?? 0, proc.damage), 1);
      return;
    case 'uniformDamage': {
      const probability = 1 / (proc.maximumInclusive - proc.minimumInclusive + 1);
      for (let damage = proc.minimumInclusive; damage <= proc.maximumInclusive; damage += 1) {
        visit(Math.max(proc.minimumDamage ?? 0, damage), probability);
      }
      return;
    }
    default:
      assertNever(proc);
  }
}

function gatePasses(gate: HitGate, priorAccuracy: readonly boolean[]): boolean {
  switch (gate.kind) {
    case 'always':
      return true;
    case 'ifPriorAccurate':
      return getPriorAccuracy(priorAccuracy, gate.priorHitIndex);
    case 'ifPriorInaccurate':
      return !getPriorAccuracy(priorAccuracy, gate.priorHitIndex);
    default:
      return assertNever(gate);
  }
}

/** The damage each earlier hit deals on `branch`, for a hit whose damage is damage dealt. */
function priorAppliedDamage(step: ProjectionStep, { priorAccuracy, priorDamage }: Branch): readonly number[] {
  return priorDamage.map((damage, index) =>
    appliedPlayerHitDamage(
      getPriorHit(step.priorHits, index),
      getPriorAccuracy(priorAccuracy, index),
      damage,
      step.application,
    ),
  );
}

function accuracySuccessChance(step: ProjectionStep, { priorAccuracy, priorDamage }: Branch): number {
  const spec = step.hit.accuracy;
  switch (spec.kind) {
    case 'roll':
      return spec.chance;
    case 'guaranteed':
      return 1;
    case 'rollUnlessAnyPriorAccurate':
      return spec.priorHitIndices.some((index) => getPriorAccuracy(priorAccuracy, index)) ? 1 : spec.chance;
    case 'rollByDrainingPriorCount': {
      const drained = spec.priorHitIndices.filter((index) => {
        const damage = priorDamage[index];
        if (damage === undefined) throw new RangeError(`Missing resolved damage for prior hit ${index}`);
        return landedPlayerHit(
          getPriorHit(step.priorHits, index),
          getPriorAccuracy(priorAccuracy, index),
          damage,
          step.application,
        ).drains;
      }).length;
      const chance = spec.chances[drained];
      if (chance === undefined) throw new RangeError(`Missing hit chance after ${drained} draining hits`);
      return chance;
    }
    case 'whenDamagePositive':
      throw new TypeError('whenDamagePositive accuracy is projected from the damage mass, not from a chance');
    default:
      return assertNever(spec);
  }
}

function getPriorHit(priorHits: readonly PlannedHit[], index: number): PlannedHit {
  const hit = priorHits[index];
  if (hit === undefined) throw new RangeError(`Missing planned prior hit ${index}`);
  return hit;
}

function getPriorAccuracy(priorAccuracy: readonly boolean[], index: number): boolean {
  const accuracy = priorAccuracy[index];
  if (accuracy === undefined) {
    throw new RangeError(`Missing accuracy result for prior hit ${index}`);
  }
  return accuracy;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled player attack projection value: ${JSON.stringify(value)}`);
}
