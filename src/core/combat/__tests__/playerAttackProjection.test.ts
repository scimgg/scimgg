import { describe, expect, it } from 'vitest';
import { projectPlayerAttack, projectPlayerAttackRolls } from '../playerAttackProjection';
import { resolvePlayerAttack } from '../playerAttackResolution';
import type {
  DamageSpec,
  NonEmptyReadonlyArray,
  PlannedHit,
  PlayerDamageApplication,
  ReadyPlayerAttackPlan,
} from '../playerAttackTypes';
import { appliedPlayerHitDamage } from '../playerHitApplication';

const IDENTITY_APPLICATION: PlayerDamageApplication = {
  outgoingDamageMultiplier: 1,
  specialAttackDamageMultiplier: 1,
};

function hit(damage: DamageSpec, overrides: Partial<Omit<PlannedHit, 'damage'>> = {}): PlannedHit {
  return {
    style: 'melee',
    attackKind: 'melee_slash',
    impactDelayTicks: 0,
    gate: { kind: 'always' },
    accuracy: { kind: 'guaranteed' },
    damage,
    ...overrides,
  };
}

function plan(
  hits: NonEmptyReadonlyArray<PlannedHit>,
  application: PlayerDamageApplication = IDENTITY_APPLICATION,
  attackSpeedTicks = 4,
): ReadyPlayerAttackPlan {
  return { kind: 'ready', attackSpeedTicks, application, hits };
}

describe('projectPlayerAttack with a branch selection', () => {
  const SPLIT_IN_HALF = { fraction: { numerator: 1, denominator: 2 }, offset: 0 };

  /**
   * Two attempts at 50%, so the branches land 0.5 / 0.25 / 0.25 (miss). Fixed totals keep the
   * arithmetic hand-checkable: branch 0 splits 8 into 4-4, branch 1 splits 4 into 2-2, and the
   * all-miss case puts 2 on the second splat only.
   */
  const BRANCHED_PLAN: ReadyPlayerAttackPlan = {
    ...plan([
      hit(
        {
          kind: 'bySelectedBranch',
          branches: [SPLIT_IN_HALF, SPLIT_IN_HALF],
          allMiss: [0],
        },
        { accuracy: { kind: 'whenDamagePositive' } },
      ),
      hit(
        {
          kind: 'bySelectedBranch',
          branches: [SPLIT_IN_HALF, SPLIT_IN_HALF],
          allMiss: [2],
        },
        { accuracy: { kind: 'whenDamagePositive' } },
      ),
    ]),
    branchSelection: {
      attempts: [
        { chance: 0.5, total: { minimumInclusive: 8, maximumInclusive: 8 } },
        { chance: 0.5, total: { minimumInclusive: 4, maximumInclusive: 4 } },
      ],
      allMissWeights: [1],
    },
  };

  it('weights each splat by the branch that produced it', () => {
    const projection = projectPlayerAttack(BRANCHED_PLAN);

    expect(projection.hits[0]).toMatchObject({
      accuracyProbability: 0.75,
      expectedRolledDamage: 2.5,
      maximumRolledDamage: 4,
    });
    expect(projection.hits[1]).toMatchObject({
      accuracyProbability: 1,
      expectedRolledDamage: 3,
      maximumRolledDamage: 4,
    });
  });

  it('keeps the two splats of one swing on the same branch rather than combining them', () => {
    const projection = projectPlayerAttack(BRANCHED_PLAN);

    // 0.5x8 + 0.25x4 + 0.25x2. Merging the branches before the second splat would pair branch
    // 0's first splat with branch 1's second and inflate the maximum past any reachable swing.
    expect(projection.expectedRolledDamagePerAttack).toBeCloseTo(5.5, 10);
    expect(projection.maximumRolledDamagePerAttack).toBe(8);
  });

  it('weights a counted selection by how many attempts land, all of them rolled', () => {
    // Brutal Swing's shape: one splat whose total is picked by the number of landed attempts. With
    // two attempts at 50%, one lands with chance 0.5 and both with 0.25.
    const WHOLE_SHARE = { fraction: { numerator: 1, denominator: 1 }, offset: 0 };
    const counted: ReadyPlayerAttackPlan = {
      ...plan([
        hit(
          { kind: 'bySelectedBranch', branches: [WHOLE_SHARE, WHOLE_SHARE], allMiss: [0] },
          { accuracy: { kind: 'whenDamagePositive' } },
        ),
      ]),
      branchSelection: {
        selection: 'accurateCount',
        attempts: [
          { chance: 0.5, total: { minimumInclusive: 4, maximumInclusive: 4 } },
          { chance: 0.5, total: { minimumInclusive: 10, maximumInclusive: 10 } },
        ],
        allMissWeights: [1],
      },
    };

    const projection = projectPlayerAttack(counted);

    expect(projection.hits[0].accuracyProbability).toBeCloseTo(0.75, 10);
    // 0.5 x 4 + 0.25 x 10.
    expect(projection.expectedRolledDamagePerAttack).toBeCloseTo(4.5, 10);
    expect(projection.maximumRolledDamagePerAttack).toBe(10);
  });
});

describe('projectPlayerAttack', () => {
  it('projects inclusive uniform damage with unconditional accuracy', () => {
    const attack = plan([
      hit({ kind: 'uniform', minimumInclusive: 4, maximumInclusive: 8 }, { accuracy: { kind: 'roll', chance: 0.25 } }),
    ]);

    const projection = projectPlayerAttack(attack);

    expect(projection.hits[0]).toEqual({
      planIndex: 0,
      gateProbability: 1,
      accuracyProbability: 0.25,
      expectedRolledDamage: 1.5,
      expectedAppliedDamage: 1.5,
      maximumRolledDamage: 8,
      maximumAppliedDamage: 8,
      procProbability: 0,
    });
  });

  it('preserves the doubled probability mass at one for magic damage', () => {
    const magic: DamageSpec = {
      kind: 'minimum',
      minimumDamage: 1,
      base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 4 },
    };

    const projection = projectPlayerAttack(plan([hit(magic)]));

    expect(projection.hits[0].expectedRolledDamage).toBe(2.2);
    expect(projection.hits[0].maximumRolledDamage).toBe(4);
  });

  it('includes an accuracy gate in a second hit probability', () => {
    const projection = projectPlayerAttack(
      plan([
        hit({ kind: 'fixed', damage: 1 }, { accuracy: { kind: 'roll', chance: 0.5 } }),
        hit(
          { kind: 'fixed', damage: 8 },
          {
            gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
            accuracy: { kind: 'roll', chance: 0.5 },
          },
        ),
      ]),
    );

    expect(projection.hits[1].gateProbability).toBe(0.5);
    expect(projection.hits[1].accuracyProbability).toBe(0.25);
    expect(projection.hits[1].expectedRolledDamage).toBe(2);
  });

  it('gates on prior accuracy even when the prior hit deals zero', () => {
    const projection = projectPlayerAttack(
      plan([
        hit({ kind: 'fixed', damage: 0 }),
        hit({ kind: 'fixed', damage: 7 }, { gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 } }),
        hit({ kind: 'fixed', damage: 9 }, { gate: { kind: 'ifPriorInaccurate', priorHitIndex: 0 } }),
      ]),
    );

    expect(projection.hits[1].gateProbability).toBe(1);
    expect(projection.hits[1].expectedRolledDamage).toBe(7);
    expect(projection.hits[2].gateProbability).toBe(0);
    expect(projection.hits[2].maximumRolledDamage).toBe(0);
  });

  it('projects a floored fraction of correlated prior damage', () => {
    const projection = projectPlayerAttack(
      plan([
        hit({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: 3 }),
        hit({ kind: 'floorFractionOfPriorHit', priorHitIndex: 0, numerator: 1, denominator: 2 }),
      ]),
    );

    expect(projection.hits[1].expectedRolledDamage).toBe(0.5);
    expect(projection.hits[1].maximumRolledDamage).toBe(1);
    expect(projection.expectedRolledDamagePerAttack).toBe(2);
    expect(projection.maximumRolledDamagePerAttack).toBe(4);
  });

  it('applies proc probability to the same sampled base damage', () => {
    const proc: DamageSpec = {
      kind: 'floorScaleOnProc',
      chance: 0.25,
      ratio: { numerator: 3, denominator: 2 },
      base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 3 },
    };

    const projection = projectPlayerAttack(plan([hit(proc)]));

    expect(projection.hits[0].expectedRolledDamage).toBe(1.625);
    expect(projection.hits[0].maximumRolledDamage).toBe(4);
  });

  it('projects a ruby bolt proc as guaranteed fixed damage replacing the ordinary roll', () => {
    const projection = projectPlayerAttack(
      plan([
        hit(
          { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 8 },
          {
            accuracy: { kind: 'roll', chance: 0.25 },
            proc: {
              kind: 'fixedDamage',
              chance: 0.06,
              damage: 100,
              selfDamageRatio: { numerator: 1, denominator: 10 },
            },
          },
        ),
      ]),
    );

    expect(projection.hits[0].accuracyProbability).toBeCloseTo(0.295);
    expect(projection.hits[0].expectedRolledDamage).toBeCloseTo(6.94);
    expect(projection.hits[0].maximumRolledDamage).toBe(100);
  });

  it('projects a diamond bolt proc as guaranteed damage with a higher maximum', () => {
    const projection = projectPlayerAttack(
      plan([
        hit(
          { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 30 },
          {
            accuracy: { kind: 'roll', chance: 0.25 },
            proc: { kind: 'uniformDamage', chance: 0.1, minimumInclusive: 0, maximumInclusive: 34 },
          },
        ),
      ]),
    );

    expect(projection.hits[0].accuracyProbability).toBeCloseTo(0.325);
    expect(projection.hits[0].expectedRolledDamage).toBeCloseTo(5.075);
    expect(projection.hits[0].maximumRolledDamage).toBe(34);
  });

  it('floors every nested scale stage', () => {
    const nested: DamageSpec = {
      kind: 'floorScale',
      ratio: { numerator: 3, denominator: 2 },
      base: {
        kind: 'floorScale',
        ratio: { numerator: 7, denominator: 6 },
        base: { kind: 'fixed', damage: 41 },
      },
    };

    const projection = projectPlayerAttack(plan([hit(nested)]));

    expect(projection.hits[0].expectedRolledDamage).toBe(70);
    expect(projection.hits[0].maximumRolledDamage).toBe(70);
  });

  it('keeps an added floor-scaled copy correlated with its base sample', () => {
    const correlated: DamageSpec = {
      kind: 'floorScale',
      ratio: { numerator: 1, denominator: 2 },
      base: {
        kind: 'addFloorScaledCopy',
        stages: [{ numerator: 1, denominator: 2 }],
        base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 3 },
      },
    };

    const projection = projectPlayerAttack(plan([hit(correlated)]));

    expect(projection.hits[0].expectedRolledDamage).toBe(0.75);
    expect(projection.hits[0].maximumRolledDamage).toBe(2);
  });

  it('floors each player damage application stage', () => {
    const application: PlayerDamageApplication = {
      outgoingDamageMultiplier: 1.5,
      specialAttackDamageMultiplier: 0.8,
    };

    const projection = projectPlayerAttack(plan([hit({ kind: 'fixed', damage: 11 })], application));

    expect(projection.hits[0].expectedRolledDamage).toBe(11);
    expect(projection.hits[0].expectedAppliedDamage).toBe(12);
    expect(projection.hits[0].maximumAppliedDamage).toBe(12);
    expect(projection.appliedDamagePerSecond).toBe(5);
  });

  describe("with the target's hit cap (Zulrah's: over 50 becomes 45-50)", () => {
    const capped: PlayerDamageApplication = { ...IDENTITY_APPLICATION, targetHitCap: { above: 50, min: 45, max: 50 } };
    const roll48To53 = hit({ kind: 'uniform', minimumInclusive: 48, maximumInclusive: 53 });

    it('counts each capped hit at the replacement mean, 47.5, and its maximum at 50', () => {
      const uncappedProjection = projectPlayerAttack(plan([roll48To53]));
      const cappedProjection = projectPlayerAttack(plan([roll48To53], capped));

      // 48..53 uncapped: mean 50.5, max 53. Capped: (48 + 49 + 50 + 3 x 47.5) / 6 = 48.25, max 50.
      expect(uncappedProjection.expectedAppliedDamagePerAttack).toBe(50.5);
      expect(uncappedProjection.maximumAppliedDamagePerAttack).toBe(53);
      expect(cappedProjection.hits[0]).toMatchObject({
        expectedRolledDamage: 50.5,
        maximumRolledDamage: 53,
        maximumAppliedDamage: 50,
      });
      expect(cappedProjection.hits[0].expectedAppliedDamage).toBeCloseTo(48.25, 10);
      expect(cappedProjection.expectedAppliedDamagePerAttack).toBeCloseTo(48.25, 10);
      expect(cappedProjection.maximumAppliedDamagePerAttack).toBe(50);
      expect(cappedProjection.appliedDamagePerSecond).toBeCloseTo(48.25 / 2.4, 10);
    });

    it('caps the damage after the application multipliers, as the impact does', () => {
      const doubled: PlayerDamageApplication = { ...capped, outgoingDamageMultiplier: 2 };
      const at = (damage: number) => projectPlayerAttack(plan([hit({ kind: 'fixed', damage })], doubled)).hits[0];

      expect(at(25)).toMatchObject({ expectedAppliedDamage: 50, maximumAppliedDamage: 50 });
      expect(at(26)).toMatchObject({ expectedAppliedDamage: 47.5, maximumAppliedDamage: 50 });
    });

    it('caps each hit of a multi-hit attack on its own', () => {
      const projection = projectPlayerAttack(
        plan([hit({ kind: 'fixed', damage: 60 }), hit({ kind: 'fixed', damage: 30 })], capped),
      );

      expect(projection.expectedAppliedDamagePerAttack).toBe(77.5);
      expect(projection.maximumAppliedDamagePerAttack).toBe(80);
    });
  });

  it('applies the player minimum only to accurate zero-damage outcomes', () => {
    const projection = projectPlayerAttack(
      plan([
        hit({ kind: 'fixed', damage: 0 }),
        hit({ kind: 'fixed', damage: 9 }, { accuracy: { kind: 'roll', chance: 0 } }),
      ]),
    );

    expect(projection.hits[0].expectedRolledDamage).toBe(0);
    expect(projection.hits[0].expectedAppliedDamage).toBe(1);
    expect(projection.hits[0].maximumRolledDamage).toBe(0);
    expect(projection.hits[0].maximumAppliedDamage).toBe(1);
    expect(projection.hits[1].expectedAppliedDamage).toBe(0);
    expect(projection.hits[1].maximumAppliedDamage).toBe(0);
  });

  it('rolls accuracy only when every referenced prior hit was inaccurate', () => {
    const projection = projectPlayerAttack(
      plan([
        hit({ kind: 'fixed', damage: 0 }, { accuracy: { kind: 'roll', chance: 0.5 } }),
        hit({ kind: 'fixed', damage: 0 }, { accuracy: { kind: 'roll', chance: 0.5 } }),
        hit(
          { kind: 'fixed', damage: 10 },
          {
            accuracy: {
              kind: 'rollUnlessAnyPriorAccurate',
              chance: 0.2,
              priorHitIndices: [0, 1],
            },
          },
        ),
      ]),
    );

    expect(projection.hits[2].accuracyProbability).toBeCloseTo(0.8);
    expect(projection.hits[2].expectedRolledDamage).toBeCloseTo(8);
  });

  it('finds reachable attack maxima across mutually exclusive gates', () => {
    const projection = projectPlayerAttack(
      plan([
        hit({ kind: 'fixed', damage: 1 }, { accuracy: { kind: 'roll', chance: 0.5 } }),
        hit({ kind: 'fixed', damage: 10 }, { gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 } }),
        hit({ kind: 'fixed', damage: 20 }, { gate: { kind: 'ifPriorInaccurate', priorHitIndex: 0 } }),
      ]),
    );

    expect(projection.expectedRolledDamagePerAttack).toBe(15.5);
    expect(projection.maximumRolledDamagePerAttack).toBe(20);
    expect(projection.maximumAppliedDamagePerAttack).toBe(20);
  });

  it('counts nothing for an attack the encounter makes miss, a hit that waits for an earlier miss included', () => {
    const attack = plan([
      hit({ kind: 'fixed', damage: 1 }, { accuracy: { kind: 'roll', chance: 0.5 } }),
      hit({ kind: 'fixed', damage: 10 }, { gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 } }),
      hit({ kind: 'fixed', damage: 20 }, { gate: { kind: 'ifPriorInaccurate', priorHitIndex: 0 } }),
      // An opal bolt's bonus lands on a miss it rolled, but not on a forced one.
      hit({ kind: 'fixed', damage: 5 }, { hitBonus: { damage: 7, chance: 0.5, rolledBeforeAccuracy: true } }),
    ]);
    const forced = projectPlayerAttack({ ...attack, forcedMiss: true });

    expect(forced).toMatchObject({
      expectedRolledDamagePerAttack: 0,
      expectedAppliedDamagePerAttack: 0,
      maximumRolledDamagePerAttack: 0,
      maximumAppliedDamagePerAttack: 0,
      appliedDamagePerSecond: 0,
    });
    expect(forced.hits.map(({ accuracyProbability }) => accuracyProbability)).toEqual([0, 0, 0, 0]);
    // What it rolls is unchanged.
    expect(projectPlayerAttackRolls({ ...attack, forcedMiss: true })).toEqual(projectPlayerAttack(attack));
  });

  it('merges independent hit states while projecting totals and DPS', () => {
    const wideUniform: DamageSpec = { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 1_000 };

    const projection = projectPlayerAttack(
      plan([hit(wideUniform), hit(wideUniform), hit(wideUniform)], IDENTITY_APPLICATION, 5),
    );

    expect(projection.expectedRolledDamagePerAttack).toBeCloseTo(1_500);
    expect(projection.expectedAppliedDamagePerAttack).toBeCloseTo(1_500);
    expect(projection.maximumRolledDamagePerAttack).toBe(3_000);
    expect(projection.maximumAppliedDamagePerAttack).toBe(3_000);
    expect(projection.appliedDamagePerSecond).toBeCloseTo(500);
  });
});

describe('projectPlayerAttack with accuracy-dependent procs and rolls', () => {
  it("adds an accurate-hit bonus to the accurate rolls at its chance (the Sanguinesti staff's leech)", () => {
    const projection = projectPlayerAttack(
      plan([
        hit(
          { kind: 'uniform', minimumInclusive: 1, maximumInclusive: 4 },
          { accuracy: { kind: 'roll', chance: 0.5 }, hitBonus: { chance: 0.2, damage: 8 } },
        ),
      ]),
    );

    // Accurate half the time for 1-4, then 8 more one time in five: 0.5 x (2.5 + 0.2 x 8).
    expect(projection.expectedAppliedDamagePerAttack).toBeCloseTo(0.5 * (2.5 + 1.6));
    expect(projection.maximumAppliedDamagePerAttack).toBe(12);
    // Per attack: one accurate hit in five.
    expect(projection.hits[0].procProbability).toBeCloseTo(0.1);

    // A bolt effect's roll is made whatever the accuracy: its chance is the chance per attack.
    const bolt = projectPlayerAttack(
      plan([
        hit(
          { kind: 'fixed', damage: 10 },
          { accuracy: { kind: 'roll', chance: 0.5 }, proc: { kind: 'fixedDamage', chance: 0.06, damage: 50 } },
        ),
      ]),
    );
    expect(bolt.hits[0].procProbability).toBeCloseTo(0.06);
  });

  // Every chance is a quarter or a half and every roll spans four values, so a grid of four draws per
  // roll is each shape's exact distribution: the projection must be the mean of what resolves.
  const EFFECT_SHAPES: Readonly<Record<string, Partial<PlannedHit>>> = {
    'opal and pearl': { hitBonus: { chance: 0.25, damage: 9, rolledBeforeAccuracy: true } },
    'opal and pearl on Evoke': {
      hitBonus: { chance: 0.25, damage: 9, rolledBeforeAccuracy: true, guaranteedOnAccurateHit: true },
    },
    dragonstone: { hitBonus: { chance: 0.25, damage: 19 } },
    'dragonstone on Evoke': { hitBonus: { chance: 1, damage: 19 } },
    'emerald and sapphire': { hitBonus: { chance: 0.25, damage: 0 } },
    onyx: {
      proc: {
        kind: 'uniformDamage',
        chance: 0.25,
        minimumInclusive: 4,
        maximumInclusive: 7,
        rolledAfterAccuracy: true,
      },
    },
    'onyx on Evoke': {
      proc: {
        kind: 'uniformDamage',
        chance: 0.25,
        minimumInclusive: 4,
        maximumInclusive: 7,
        rolledAfterAccuracy: true,
        guaranteedOnAccurateHit: true,
      },
    },
    diamond: { proc: { kind: 'uniformDamage', chance: 0.25, minimumInclusive: 4, maximumInclusive: 7 } },
    'ruby on Evoke': { proc: { kind: 'fixedDamage', chance: 0.25, damage: 20, guaranteedOnAccurateHit: true } },
  };
  it.each(Object.entries(EFFECT_SHAPES))('projects %s bolts as they resolve', (_bolt, effect) => {
    const attack = plan(
      [
        hit(
          { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 3 },
          { accuracy: { kind: 'roll', chance: 0.5 }, ...effect },
        ),
      ],
      { outgoingDamageMultiplier: 1.5, specialAttackDamageMultiplier: 1 },
    );
    const quarters = [0.125, 0.375, 0.625, 0.875];
    const resolved = quarters.flatMap((a) =>
      quarters.flatMap((b) =>
        quarters.map((c) => {
          const draws = [a, b, c];
          return resolvePlayerAttack(attack, () => draws.shift() ?? expect.fail('drew more than three times')).hits[0];
        }),
      ),
    );
    const mean = (read: (outcome: (typeof resolved)[number]) => number) =>
      resolved.reduce((total, outcome) => total + read(outcome), 0) / resolved.length;

    const projected = projectPlayerAttack(attack).hits[0];
    expect(projected.accuracyProbability).toBeCloseTo(
      mean((outcome) => (outcome.accuracySucceeded ? 1 : 0)),
      10,
    );
    expect(projected.procProbability).toBeCloseTo(
      mean((outcome) => (outcome.procActivated === true ? 1 : 0)),
      10,
    );
    expect(projected.expectedRolledDamage).toBeCloseTo(
      mean((outcome) => outcome.rolledDamage),
      10,
    );
    expect(projected.expectedAppliedDamage).toBeCloseTo(
      mean((outcome) =>
        appliedPlayerHitDamage({}, outcome.accuracySucceeded, outcome.rolledDamage, attack.application),
      ),
      10,
    );
    expect(projected.maximumRolledDamage).toBe(Math.max(...resolved.map((outcome) => outcome.rolledDamage)));
  });

  it('deals the whole of a product that floating point lands just under', () => {
    // 100 x 1.13 is 112.99999999999999.
    const application = { outgoingDamageMultiplier: 1.13, specialAttackDamageMultiplier: 1 };
    expect(appliedPlayerHitDamage({}, true, 100, application)).toBe(113);
    expect(appliedPlayerHitDamage({}, true, 99, application)).toBe(111);
  });

  it('reads a dealt-damage follow-up from the earlier hit as dealt, and does not scale it again', () => {
    const projection = projectPlayerAttack(
      plan(
        [
          hit({ kind: 'fixed', damage: 2 }),
          hit(
            { kind: 'floorFractionOfPriorHit', priorHitIndex: 0, numerator: 2, denominator: 5 },
            {
              gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
              accuracy: { kind: 'whenDamagePositive' },
              appliedDamage: true,
            },
          ),
        ],
        { outgoingDamageMultiplier: 1.5, specialAttackDamageMultiplier: 1 },
      ),
    );

    // The 2 deals 3, so the follow-up deals floor(3 x 2/5) = 1.
    expect(projection.hits.map((projected) => projected.expectedAppliedDamage)).toEqual([3, 1]);
  });

  it('projects a guaranteed-on-accurate proc as the ordinary chance, then the accurate rest', () => {
    const projection = projectPlayerAttack(
      plan([
        hit(
          { kind: 'fixed', damage: 10 },
          {
            accuracy: { kind: 'roll', chance: 0.5 },
            proc: { kind: 'fixedDamage', chance: 0.2, damage: 100, guaranteedOnAccurateHit: true },
          },
        ),
      ]),
    );

    // 0.2 proc, then 0.8 x 0.5 accurate and forced: 0.6 x 100; the plain 10 never lands.
    expect(projection.hits[0].accuracyProbability).toBeCloseTo(0.6);
    expect(projection.hits[0].procProbability).toBeCloseTo(0.6);
    expect(projection.expectedRolledDamagePerAttack).toBeCloseTo(60);
    expect(projection.maximumRolledDamagePerAttack).toBe(100);
  });

  it('rolls a later hit at the chance its accurate prior hits leave', () => {
    const projection = projectPlayerAttack(
      plan([
        hit({ kind: 'fixed', damage: 10 }, { accuracy: { kind: 'roll', chance: 0.5 } }),
        hit(
          { kind: 'fixed', damage: 10 },
          { accuracy: { kind: 'rollByDrainingPriorCount', priorHitIndices: [0], chances: [0.2, 0.6] } },
        ),
      ]),
    );

    expect(projection.hits[1].accuracyProbability).toBeCloseTo(0.5 * 0.2 + 0.5 * 0.6);
    expect(projection.expectedRolledDamagePerAttack).toBeCloseTo(5 + 4);
  });

  it('rolls a later hit at the undrained chance after an accurate prior hit damped to 0', () => {
    // Uniform 0-3 halved: an accurate 0 or 1 deals floor(1 / 2) = 0 and drains nothing; 2 and 3 do.
    const projection = projectPlayerAttack(
      plan(
        [
          hit({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: 3 }),
          hit(
            { kind: 'fixed', damage: 10 },
            { accuracy: { kind: 'rollByDrainingPriorCount', priorHitIndices: [0], chances: [0.2, 0.6] } },
          ),
        ],
        { outgoingDamageMultiplier: 0.5, specialAttackDamageMultiplier: 1 },
      ),
    );

    expect(projection.hits[1].accuracyProbability).toBeCloseTo(0.5 * 0.2 + 0.5 * 0.6);
  });

  it("applies the target's rule to each hit after the multipliers and before its hit cap", () => {
    const projection = projectPlayerAttack(
      plan([hit({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: 5 })], {
        outgoingDamageMultiplier: 2,
        specialAttackDamageMultiplier: 1,
        resolveTargetHit: ({ damage }) => ({ kind: 'damage', damage: damage / 3 }),
        targetHitCap: { above: 2, min: 0, max: 1 },
      }),
    );

    // 0-5 rolled, at least 1 when accurate, doubled: 2 2 4 6 8 10. A third, floored: 0 0 1 2 2 3, and the 3 is capped.
    expect(projection.hits[0].expectedAppliedDamage).toBeCloseTo((0 + 0 + 1 + 2 + 2 + 0.5) / 6);
    expect(projection.maximumAppliedDamagePerAttack).toBe(2);
    expect(projection.maximumRolledDamagePerAttack).toBe(5);
  });

  it('counts a hit its target absorbs as healing as no damage', () => {
    const projection = projectPlayerAttack(
      plan([hit({ kind: 'fixed', damage: 20 })], {
        ...IDENTITY_APPLICATION,
        resolveTargetHit: ({ damage }) => ({ kind: 'heal', amount: damage }),
      }),
    );
    expect(projection).toMatchObject({ expectedAppliedDamagePerAttack: 0, maximumAppliedDamagePerAttack: 0 });
  });

  it("rolls a later hit by what the target's rule leaves of the first, as the attack itself does", () => {
    const division = (resolveTargetHit: PlayerDamageApplication['resolveTargetHit']) =>
      projectPlayerAttack(
        plan(
          [
            hit({ kind: 'uniform', minimumInclusive: 1, maximumInclusive: 4 }),
            hit(
              { kind: 'fixed', damage: 10 },
              { accuracy: { kind: 'rollByDrainingPriorCount', priorHitIndices: [0], chances: [0.2, 0.6] } },
            ),
          ],
          { ...IDENTITY_APPLICATION, resolveTargetHit },
        ),
      ).hits[1].accuracyProbability;

    expect(division(undefined)).toBeCloseTo(0.6);
    // A third of 1-4: only the 3 and the 4 still deal damage.
    expect(division(({ damage }) => ({ kind: 'damage', damage: Math.floor(damage / 3) }))).toBeCloseTo(0.4);
    expect(division(({ damage }) => ({ kind: 'damage', damage, blockStatDrains: true }))).toBeCloseTo(0.2);
  });
});
