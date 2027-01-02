import { describe, expect, it } from 'vitest';
import { getEquipmentCatalog } from '../../../../data/equipmentCatalog';
import { EQUIPMENT_COMBAT_FAMILIES } from '../../../../data/equipmentCombatFamilies';
import monsters from '../../../../data/osrs/monsters.json';
import { createWarden } from '../../../../npcs/duke/duke';
import { createLeviathan } from '../../../../npcs/leviathan/leviathan';
import { createVardorvis } from '../../../../npcs/vardorvis/vardorvis';
import { createWhisperer } from '../../../../npcs/whisperer/whisperer';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyStats } from '../../../../types/equipmentStats';
import { createEmptyInventory } from '../../../../types/inventory';
import { createDefaultStats, createDefaultTimers } from '../../../../types/playerState';
import { PrayerType } from '../../../../types/simulation';
import type { NpcFormulaStats } from '../../../actors/types';
import type { EncounterEngineContext } from '../../../encounters/types';
import { type ResolvedAttackResources, resolveAttackResources } from '../../attackResources';
import { CALC_GAPS } from '../../combatGaps';
import {
  type CombatFormulaStyle,
  doubleRollHitChance,
  hitChance,
  type NpcFormulaActor,
  type PlayerFormulaActor,
} from '../../formulas';
import { type PlayerAttackProfile, planPlayerAttack } from '../../playerAttackPlanning';
import { transformPlayerAttackPlan } from '../../playerAttackPlanTransforms';
import type { FormulaRatio } from '../../playerAttackProfiles';
import { projectPlayerAttack } from '../../playerAttackProjection';
import { resolvePlayerAttack } from '../../playerAttackResolution';
import type { ReadyPlayerAttackPlan } from '../../playerAttackTypes';
import {
  formulaStyleToAttackKind,
  formulaStyleToDamageType,
  getEffectiveCombatParams,
  getFormulaStyle,
  getRangedDefenceType,
} from '../../weaponCombatData';
import { planFirstPartyPlayerAttack, projectFirstPartyPlayerAttack } from '../firstPartyPlayerAttack';
import { selectPlayerAttackProfile } from '../playerAttackProfileSelection';
import { getSpecialAttackDef } from '../specialAttacks/registry';

describe.each(EQUIPMENT_COMBAT_FAMILIES)('profile family $baseId', ({ baseId, variantIds }) => {
  it.each(variantIds)('preserves ordinary and special capability when item %i is cosmetic', (variantId) => {
    for (const isSpecialAttack of [false, true]) {
      const input = { weaponId: baseId, targetSize: 3, isSpecialAttack, formulaStyle: getFormulaStyle(baseId) };
      expect(selectPlayerAttackProfile({ ...input, weaponId: variantId })).toEqual(selectPlayerAttackProfile(input));
    }
  });
});

describe('state-specific equipment bonuses', () => {
  it.each(
    EQUIPMENT_COMBAT_FAMILIES.filter(({ baseId }) => [11864, 11865, 25177, 26674].includes(baseId)),
  )('retains Slayer source $baseId bonuses for every cosmetic', ({ baseId, variantIds }) => {
    const input = {
      weaponId: 9185,
      targetSize: 1,
      isSpecialAttack: false,
      formulaStyle: 'ranged' as const,
      targetSlayerTaskEligible: true,
    };
    for (const headId of [baseId, ...variantIds]) {
      const profile = selectPlayerAttackProfile({ ...input, headId });
      expect(profile).toEqual(selectPlayerAttackProfile({ ...input, headId: baseId }));
      expect(profile).toMatchObject({
        maxHit: baseId === 11864 ? { kind: 'base' } : { kind: 'staged', stages: [{ numerator: 23, denominator: 20 }] },
      });
    }
  });

  it("counts V's helm as an imbued Slayer helmet, on a task only", () => {
    const attack = (formulaStyle: CombatFormulaStyle, headId: number | undefined, targetSlayerTaskEligible: boolean) =>
      selectPlayerAttackProfile({
        weaponId: formulaStyle === 'magic' ? 11907 : formulaStyle === 'ranged' ? 9185 : 4587,
        targetSize: 1,
        isSpecialAttack: false,
        formulaStyle,
        headId,
        targetSlayerTaskEligible,
      });
    for (const style of ['melee_slash', 'ranged', 'magic'] as const) {
      const ratio = style === 'melee_slash' ? { numerator: 7, denominator: 6 } : { numerator: 23, denominator: 20 };
      expect(attack(style, 33247, true), style).toMatchObject({
        maxHit: { kind: 'staged', stages: [ratio] },
        hit: { accuracy: { attackRollStages: [ratio] } },
      });
      expect(attack(style, 33247, false), style).toEqual(attack(style, undefined, false));
    }
  });

  it.each([
    { headId: 27705, bodyId: 27697, legsId: 27701, accuracy: 130, damage: 230 },
    { headId: 33031, bodyId: 33023, legsId: 33027, accuracy: 130, damage: 230 },
    { headId: 27707, bodyId: 27699, legsId: 27703, accuracy: 100, damage: 200 },
  ])('keeps active and inactive crystal bonuses separate for head $headId', ({
    headId,
    bodyId,
    legsId,
    accuracy,
    damage,
  }) => {
    const profile = selectPlayerAttackProfile({
      weaponId: 25888,
      targetSize: 3,
      isSpecialAttack: false,
      headId,
      bodyId,
      legsId,
    });
    expect(profile).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: damage, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: accuracy, denominator: 100 }] } },
    });
  });
});

describe('a target no Slayer task counts against', () => {
  // /w/The_Whisperer/Strategies § Awakened mode (rev 15441663): "The black mask and Slayer helmet do not
  // apply their usual on-task damage and accuracy bonuses while on a Whisperer boss slayer task."
  const whisperer = createWhisperer([0, 0], 5, null);
  const herStats = whisperer.formulaStats;
  if (herStats === undefined) throw new TypeError('Expected Whisperer formula stats');
  /** A target a Slayer task covers: hers in every other way. */
  const ordinaryStats: NpcFormulaStats = { ...herStats, slayerTaskEligible: true };

  const NO_RESOURCES = { kind: 'none', source: 'none' } as const;
  const bolts = { kind: 'ammo', source: 'equipped', ammoId: 21905 } as const;
  const arrows = { kind: 'ammo', source: 'equipped', ammoId: 11212 } as const;
  const EQUIPMENT_STATS = {
    ...createEmptyStats(),
    attackStab: 100,
    attackSlash: 100,
    attackMagic: 100,
    attackRanged: 100,
    meleeStrength: 100,
  };
  type Attack = {
    readonly weapon: number;
    readonly resources?: ResolvedAttackResources;
    readonly isSpecialAttack?: boolean;
    readonly attributes?: readonly string[];
  };
  const project = (
    { weapon, resources = NO_RESOURCES, isSpecialAttack = false, attributes = [] }: Attack,
    targetStats: NpcFormulaStats,
    head: number | undefined,
    equipmentStats = EQUIPMENT_STATS,
  ) => {
    const formulaStyle = getFormulaStyle(weapon, 0);
    const projection = projectFirstPartyPlayerAttack({
      player: {
        stats: createDefaultStats(),
        equipment: { weapon, head },
        equipmentStats,
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 0,
        combatTimers: createDefaultTimers(),
      },
      target: { ...whisperer, formulaStats: { ...targetStats, attributes } },
      formulaStyle,
      resources,
      attackSpeedTicks: 5,
      delivery: {
        style: formulaStyleToDamageType(formulaStyle),
        attackKind: formulaStyleToAttackKind(formulaStyle),
        impactDelayTicks: 1,
      },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack,
      standardAccuracyMode: 'single_roll',
      lookupItemStats: () => ({ ...createEmptyStats(), rangedStrength: 100 }),
    });
    if (projection === null) throw new TypeError('Expected a projection');
    return projection;
  };

  it.each<[string, Attack]>([
    ['melee', { weapon: 4151 }],
    ['a melee special', { weapon: 1215, isSpecialAttack: true }],
    ['ranged', { weapon: 9185, resources: bolts }],
    ['magic', { weapon: 27275 }],
    // The two weapons whose own percentage the helmet's adds to, against the targets they are for.
    ['the Scorching bow on a demon', { weapon: 29591, resources: arrows, attributes: ['demon'] }],
    ['the Dragon hunter crossbow on a dragon', { weapon: 21012, resources: bolts, attributes: ['dragon'] }],
    // The helmet follows the crystal armour bonus rather than leading.
    ['the Bow of Faerdhinen', { weapon: 25865 }],
  ])('takes neither damage nor accuracy from a Slayer helmet (i) with %s', (_what, attack) => {
    const bare = project(attack, ordinaryStats, undefined);
    const helmed = project(attack, ordinaryStats, 11865);
    expect(helmed.maxHit).toBeGreaterThan(bare.maxHit);
    expect(helmed.accuracy).toBeGreaterThan(bare.accuracy);

    expect(project(attack, herStats, undefined)).toEqual(bare);
    expect(project(attack, herStats, 11865)).toEqual(bare);
  });

  // /w/Slayer_helmet (rev 15389555): the Awakened variants are "a lone exception to the boost application".
  it.each([
    ['Duke Sucellus', () => createWarden([0, 0], 1, 5)],
    ['The Leviathan', () => createLeviathan([0, 0], 1)],
    ['The Whisperer', () => whisperer],
    ['Vardorvis', () => createVardorvis([0, 0], null)],
  ])('leaves out Awakened %s, whom a boss task otherwise covers', (name, create) => {
    expect(monsters.filter((monster) => monster.name === name).every((monster) => monster.slayerTask)).toBe(true);
    const stats = create().formulaStats;
    if (stats === undefined) throw new TypeError(`Expected ${name}'s formula stats`);
    const melee = { weapon: 4151 };
    expect(project(melee, stats, 11865)).toEqual(project(melee, stats, undefined));
  });

  it("still counts the helmet's own equipment stats", () => {
    const shadow = { weapon: 27275 };
    const worn = { ...EQUIPMENT_STATS, attackMagic: EQUIPMENT_STATS.attackMagic + 3 };
    expect(project(shadow, herStats, 11865, worn).accuracy).toBeGreaterThan(project(shadow, herStats, 11865).accuracy);
  });
});

const SCYTHE_IDS = [22325, 22486, 25736, 25738, 25739, 25741, 28543, 28545] as const;
const DUAL_MACUAHUITL_IDS = [28997, 29850] as const;
const ORDINARY_ATTACK_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'standard' },
    damage: { kind: 'uniformToMaxHit' },
  },
};

const SPECIAL_PROFILE_CASES = [
  {
    weaponIds: [1215, 1231, 5680, 5698],
    profile: {
      kind: 'independentMultiHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 23, denominator: 20 }] },
      accuracy: { kind: 'standard', attackRollStages: [{ numerator: 23, denominator: 20 }] },
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 1 },
      ],
      maximumRounding: 'floor',
    },
  },
  {
    weaponIds: [13265, 13267, 13269, 13271],
    profile: {
      // "A single attack roll is performed" for both hits (/w/Abyssal_dagger, rev 15432455).
      kind: 'secondHitIfFirstAccurate',
      maxHit: { kind: 'staged', stages: [{ numerator: 17, denominator: 20 }] },
      first: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 5, denominator: 4 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
      second: { accuracy: { kind: 'guaranteed' }, damage: { kind: 'uniformToMaxHit' } },
    },
  },
  {
    // /w/Dragon_warhammer: +50% damage, no accuracy bonus.
    weaponIds: [13576],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 3, denominator: 2 }] },
      hit: {
        accuracy: { kind: 'standard' },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [11804, 20370],
    profile: {
      kind: 'singleHit',
      // /w/Bandos_godsword (rev 15445036): x1.1 "rounded down to an integer", then x1.1 again.
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 11, denominator: 10 },
          { numerator: 11, denominator: 10 },
        ],
      },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [11802, 20368],
    profile: {
      kind: 'singleHit',
      // /w/Armadyl_godsword (rev 15329390): "doubled accuracy", x1.1 "rounded down to an integer", then x1.25.
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 11, denominator: 10 },
          { numerator: 5, denominator: 4 },
        ],
      },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [12926],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 3, denominator: 2 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [21003, 27100],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 5, denominator: 4 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    weaponIds: [31113],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'scaledMagicBase', baseRatio: { numerator: 13, denominator: 10 }, stages: [] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
  {
    // /w/Arkan_blade § Special attack: one hit with 50% increased accuracy and damage.
    weaponIds: [30955],
    profile: {
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 3, denominator: 2 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 3, denominator: 2 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    },
  },
] as const satisfies readonly {
  readonly weaponIds: readonly number[];
  readonly profile: PlayerAttackProfile;
}[];

const SPECIAL_PROFILE_ID_CASES = SPECIAL_PROFILE_CASES.flatMap(({ weaponIds, profile }) =>
  weaponIds.map((weaponId) => ({ weaponId, profile })),
);

const ATTACKER: PlayerFormulaActor = {
  kind: 'player',
  levels: { attack: 99, strength: 99, defence: 99, ranged: 99, magic: 99 },
  stance: 'Controlled',
};

const TARGET: NpcFormulaActor = {
  kind: 'npc',
  levels: { attack: 1, strength: 1, defence: 80, ranged: 1, magic: 80 },
  offensive: { atk: 0, str: 0, ranged: 0, rangedStr: 0, magic: 0, magicStr: 0 },
  defensive: { stab: 36, slash: 20, crush: 36, rangedLight: 36, rangedStandard: 36, rangedHeavy: 36, magic: 36 },
};

function selectedProfile(weaponId: number | undefined, targetSize: number): PlayerAttackProfile {
  const profile = selectPlayerAttackProfile({ weaponId, targetSize, isSpecialAttack: false });
  if (profile === null) throw new TypeError('Expected a selected player attack profile');
  return profile;
}

function selectedSpecialProfile(weaponId: number): PlayerAttackProfile {
  const profile = selectPlayerAttackProfile({ weaponId, targetSize: 5, isSpecialAttack: true });
  if (profile === null) throw new TypeError('Expected a selected special attack profile');
  return profile;
}

function compile(profile: PlayerAttackProfile, meleeStrength = 176): ReadyPlayerAttackPlan {
  const plan = planPlayerAttack({
    attacker: ATTACKER,
    target: TARGET,
    formulaStyle: 'melee_slash',
    equipmentStats: { ...createEmptyStats(), attackSlash: 100, meleeStrength },
    prayerMultipliers: {
      attack: 1,
      strength: 1,
      defence: 1,
      ranged: 1,
      rangedStrength: 1,
      magic: 1,
      magicDamage: 1,
    },
    attackSpeedTicks: 5,
    delivery: { style: 'melee', attackKind: 'melee_slash', impactDelayTicks: 3 },
    application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
    profile,
    rangedDefenceType: 'standard',
  });
  if (plan.kind !== 'ready') throw new TypeError('Expected a ready player attack plan');
  return plan;
}

describe('selectPlayerAttackProfile', () => {
  it('compiles Voidwaker from the ordinary melee maximum with guaranteed accuracy', () => {
    const plan = compile(selectedSpecialProfile(27690));
    expect(plan.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 20, maximumInclusive: 61 });
    expect(plan.hits[0].accuracy).toMatchObject({ kind: 'guaranteed' });
  });
  it('returns null when a special attack has no registered weapon', () => {
    expect(selectPlayerAttackProfile({ weaponId: undefined, targetSize: 3, isSpecialAttack: true })).toBeNull();
  });

  it.each([
    { weaponId: 4153, gap: CALC_GAPS.ANIMATION_ONLY_SPECIAL },
    { weaponId: 29000, gap: CALC_GAPS.ECLIPSE_SPECIAL_FORMULA },
  ])('returns an explicit unsupported plan profile for registered special $weaponId', ({ weaponId, gap }) => {
    expect(selectPlayerAttackProfile({ weaponId, targetSize: 3, isSpecialAttack: true })).toEqual({
      kind: 'unsupported',
      gaps: [gap],
    });
  });

  describe("Osmumten's fang — Eviscerate", () => {
    it.each([26219, 27246])('plans item %i as a double-rolled +50% accuracy stab', (weaponId) => {
      const special = selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: true,
        formulaStyle: 'melee_stab',
      });
      if (special === null) throw new TypeError('Expected a fang special');
      const plan = compile(special);
      const ordinary = compile(ORDINARY_ATTACK_PROFILE);
      expect(plan.hits).toHaveLength(1);
      // The 41 ordinary max hit stays the top; the floor is 15% of it, floored.
      expect(plan.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 6, maximumInclusive: 41 });
      const chance = (p: ReadyPlayerAttackPlan) => (p.hits[0].accuracy.kind === 'roll' ? p.hits[0].accuracy.chance : 0);
      expect(chance(plan)).toBeGreaterThan(chance(ordinary));
      expect(special).toMatchObject({
        hit: { accuracy: { kind: 'doubleRoll', attackRollStages: [{ numerator: 3, denominator: 2 }] } },
      });
    });

    it.each([undefined, 'tombs_of_amascut'] as const)('rolls accuracy once off Stab, raid %s', (raid) => {
      const slash = { weaponId: 26219, targetSize: 5, formulaStyle: 'melee_slash', raid } as const;
      expect(selectPlayerAttackProfile({ ...slash, isSpecialAttack: true })).toMatchObject({
        hit: {
          accuracy: { kind: 'standard', attackRollStages: [{ numerator: 3, denominator: 2 }] },
          damage: { kind: 'uniformMaxHitFractionBounds' },
        },
      });
    });
  });

  describe("Osmumten's fang — passive", () => {
    const fang = (weaponId: number, formulaStyle: 'melee_stab' | 'melee_slash' | 'melee_crush') => {
      const profile = selectPlayerAttackProfile({ weaponId, targetSize: 1, isSpecialAttack: false, formulaStyle });
      if (profile === null) throw new TypeError('Expected a fang profile');
      return profile;
    };

    it.each([26219, 27246])('rolls item %i from floor(15%) of the max hit to the max less that', (weaponId) => {
      // 41 max: floor(6.15) = 6 to 41 - 6 = 35.
      expect(compile(fang(weaponId, 'melee_stab')).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 6,
        maximumInclusive: 35,
      });
      expect(compile(fang(weaponId, 'melee_slash')).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 6,
        maximumInclusive: 35,
      });
    });

    // capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt,
    // ticks 497-522: Eviscerate's 100% splat shows a true max of 28 and the ordinary swings top out
    // at 28 - floor(4.2) = 24, not /w/Maximum_melee_hit's floor(0.85 x 28) = 23.
    it('caps a true max of 28 at 24, as captured, while Eviscerate reaches 28', () => {
      const planAt28 = (profile: PlayerAttackProfile) => {
        const plan = planPlayerAttack({
          attacker: ATTACKER,
          target: TARGET,
          formulaStyle: 'melee_stab',
          equipmentStats: { ...createEmptyStats(), attackStab: 100, meleeStrength: 100 },
          prayerMultipliers: {
            attack: 1,
            strength: 1,
            defence: 1,
            ranged: 1,
            rangedStrength: 1,
            magic: 1,
            magicDamage: 1,
          },
          attackSpeedTicks: 4,
          delivery: { style: 'melee', attackKind: 'melee_stab', impactDelayTicks: 1 },
          application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
          profile,
          rangedDefenceType: 'standard',
        });
        if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
        expect(plan.diagnostics?.baseMaxHit).toBe(28);
        return plan.hits[0].damage;
      };
      expect(planAt28(fang(26219, 'melee_stab'))).toEqual({
        kind: 'uniform',
        minimumInclusive: 4,
        maximumInclusive: 24,
      });
      expect(planAt28(selectedSpecialProfile(26219))).toEqual({
        kind: 'uniform',
        minimumInclusive: 4,
        maximumInclusive: 28,
      });
    });

    it("matches the article's 60 max hit rolling 9 to 51", () => {
      const plan = planPlayerAttack({
        attacker: { ...ATTACKER, levels: { ...ATTACKER.levels, strength: 118 }, stance: 'Aggressive' },
        target: TARGET,
        formulaStyle: 'melee_stab',
        equipmentStats: { ...createEmptyStats(), attackStab: 100, meleeStrength: 181 },
        prayerMultipliers: {
          attack: 1,
          strength: 1.23,
          defence: 1,
          ranged: 1,
          rangedStrength: 1,
          magic: 1,
          magicDamage: 1,
        },
        attackSpeedTicks: 5,
        delivery: { style: 'melee', attackKind: 'melee_stab', impactDelayTicks: 1 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        profile: fang(26219, 'melee_stab'),
        rangedDefenceType: 'standard',
      });
      if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
      expect(plan.diagnostics?.baseMaxHit).toBe(60);
      expect(plan.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 9, maximumInclusive: 51 });
    });

    it('rolls accuracy twice on a stab only', () => {
      const plan = compile(fang(26219, 'melee_stab'));
      const a = plan.diagnostics?.baseAttackRoll ?? 0;
      const d = plan.diagnostics?.baseDefenceRoll ?? 0;
      // The article's closed form for either of two rolls beating one defence roll.
      const wiki =
        a >= d ? 1 - ((d + 2) * (2 * d + 3)) / (6 * (a + 1) ** 2) : (a * (4 * a + 5)) / (6 * (a + 1) * (d + 1));
      expect(plan.hits[0].accuracy).toEqual({ kind: 'roll', chance: wiki });
      expect(fang(26219, 'melee_stab')).toMatchObject({ hit: { accuracy: { kind: 'doubleRoll' } } });
      expect(fang(26219, 'melee_slash')).toMatchObject({ hit: { accuracy: { kind: 'standard' } } });
      expect(fang(26219, 'melee_crush')).toMatchObject({ hit: { accuracy: { kind: 'standard' } } });
    });
  });

  describe("Osmumten's fang in the Tombs of Amascut", () => {
    // /w/Osmumten's_fang (rev 15443579): inside the raid the check "is performed using the standard mechanics, but is
    // repeated; if either check succeeds, a successful hit has been made".
    const chance = (
      isSpecialAttack: boolean,
      raid?: 'tombs_of_amascut',
      formulaStyle: CombatFormulaStyle = 'melee_stab',
    ) => {
      const profile = selectPlayerAttackProfile({
        weaponId: 26219,
        targetSize: 5,
        isSpecialAttack,
        formulaStyle,
        raid,
      });
      if (profile === null) throw new TypeError('Expected a fang profile');
      const plan = compile(profile);
      const accuracy = plan.hits[0].accuracy;
      if (accuracy.kind !== 'roll') throw new TypeError('Expected an accuracy roll');
      return { chance: accuracy.chance, rolls: plan.diagnostics! };
    };

    it.each([
      { attack: 'an ordinary stab', isSpecialAttack: false, accuracy: 1 },
      { attack: 'Eviscerate', isSpecialAttack: true, accuracy: 1.5 },
    ])('repeats the whole check for $attack, and nowhere else', ({ isSpecialAttack, accuracy }) => {
      const inside = chance(isSpecialAttack, 'tombs_of_amascut');
      const attackRoll = Math.floor(inside.rolls.baseAttackRoll * accuracy);
      const once = hitChance(attackRoll, inside.rolls.baseDefenceRoll);
      expect(inside.chance).toBeCloseTo(1 - (1 - once) ** 2, 12);
      const outside = chance(isSpecialAttack).chance;
      expect(outside).toBeLessThan(inside.chance);
      expect(outside).toBeCloseTo(doubleRollHitChance(attackRoll, inside.rolls.baseDefenceRoll), 12);
    });

    it('rolls a slash once there too', () => {
      expect(chance(false, 'tombs_of_amascut', 'melee_slash')).toEqual(chance(false, undefined, 'melee_slash'));
    });
  });

  describe('Soulreaper axe — Behead', () => {
    const behead = (soulreaperStacks: number) =>
      selectPlayerAttackProfile({ weaponId: 28338, targetSize: 1, isSpecialAttack: true, soulreaperStacks });

    it('adds 12% accuracy, 6% max hit and a minimum of 6% of the unboosted max per stack consumed', () => {
      expect(behead(5)).toEqual({
        kind: 'singleHit',
        maxHit: { kind: 'staged', stages: [{ numerator: 130, denominator: 100 }] },
        hit: {
          accuracy: { kind: 'standard', attackRollStages: [{ numerator: 160, denominator: 100 }] },
          damage: {
            kind: 'uniformMaxHitFractionBounds',
            minimum: { ratio: { numerator: 30, denominator: 130 }, rounding: 'floor' },
            maximum: { ratio: { numerator: 1, denominator: 1 }, rounding: 'floor' },
          },
        },
      });
      // 41 -> floor(41 x 1.30) = 53, minimum floor(41 x 0.30) = 12.
      expect(compile(behead(5)!).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 12,
        maximumInclusive: 53,
      });
      expect(compile(behead(2)!).hits[0].damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 4,
        maximumInclusive: 45,
      });
    });

    it('takes its minimum from the unboosted max at every max hit and stack count', () => {
      const bounds = (maxHit: number, stacks: number) => {
        const profile = behead(stacks);
        if (profile?.kind !== 'singleHit' || profile.maxHit.kind !== 'staged') throw new TypeError('Expected one hit');
        const [boost] = profile.maxHit.stages;
        const { damage } = profile.hit;
        if (damage.kind !== 'uniformMaxHitFractionBounds') throw new TypeError('Expected a bounded roll');
        const maximum = Math.floor((maxHit * boost.numerator) / boost.denominator);
        const { numerator, denominator } = damage.minimum.ratio;
        return [Math.floor((maximum * numerator) / denominator), maximum];
      };
      // The wiki's DPS calculator at a 63 max hit: 18 to 81 at five stacks, 11 to 74 at three.
      expect(bounds(63, 5)).toEqual([18, 81]);
      expect(bounds(63, 3)).toEqual([11, 74]);
      for (let maxHit = 1; maxHit <= 200; maxHit++) {
        for (const stacks of [1, 2, 3, 4, 5]) {
          expect(bounds(maxHit, stacks)[0], `${maxHit}, ${stacks} stacks`).toBe(
            Math.floor((maxHit * 6 * stacks) / 100),
          );
        }
      }
    });

    it('is an ordinary hit with no bonus at zero stacks', () => {
      expect(behead(0)).toEqual(ORDINARY_ATTACK_PROFILE);
    });

    it('shares Behead with the (o) variant', () => {
      expect(
        selectPlayerAttackProfile({ weaponId: 33335, targetSize: 1, isSpecialAttack: true, soulreaperStacks: 3 }),
      ).toEqual(behead(3));
    });
  });

  it.each(SPECIAL_PROFILE_ID_CASES)('selects the exact special profile for item $weaponId', ({ weaponId, profile }) => {
    expect(selectPlayerAttackProfile({ weaponId, targetSize: 5, isSpecialAttack: true })).toEqual(profile);
  });

  describe('burning claws — Burning barrage', () => {
    const burningBarrage = (
      overrides: Partial<Parameters<typeof selectPlayerAttackProfile>[0]> = {},
    ): PlayerAttackProfile | null =>
      selectPlayerAttackProfile({
        weaponId: 29577,
        targetSize: 5,
        isSpecialAttack: true,
        resources: { kind: 'none', source: 'none' },
        ...overrides,
      });

    it('splits the swing across three hitsplats instead of failing closed as unsupported', () => {
      expect(burningBarrage()).toMatchObject({
        kind: 'accuracyBranchedSplit',
        maxHit: { kind: 'base' },
        accuracy: { kind: 'standard' },
      });
    });

    it('carries the 5% demonbane bonus into the special on both accuracy and max hit', () => {
      expect(burningBarrage({ targetAttributes: ['demon'] })).toMatchObject({
        maxHit: { kind: 'staged', stages: [{ numerator: 105, denominator: 100 }] },
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 105, denominator: 100 }] },
      });
    });

    it('doubles that bonus against a 200% demonbane vulnerability void flare', () => {
      expect(burningBarrage({ targetAttributes: ['demon'], demonbaneVulnerability: 2 })).toMatchObject({
        maxHit: { kind: 'staged', stages: [{ numerator: 110, denominator: 100 }] },
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 110, denominator: 100 }] },
      });
    });

    it('compiles three splats whose branch totals bracket the 41 max hit at 75/50/25% to 175/150/125%', () => {
      const profile = burningBarrage();
      if (profile === null) throw new TypeError('Expected a Burning barrage profile');
      const plan = compile(profile);

      expect(plan.hits).toHaveLength(3);
      expect(plan.hits.map((hit) => hit.accuracy.kind)).toEqual([
        'whenDamagePositive',
        'whenDamagePositive',
        'whenDamagePositive',
      ]);
      expect(plan.branchSelection?.attempts.map((attempt) => attempt.total)).toEqual([
        { minimumInclusive: 30, maximumInclusive: 71 },
        { minimumInclusive: 20, maximumInclusive: 61 },
        { minimumInclusive: 10, maximumInclusive: 51 },
      ]);
    });

    // The wiki's DPS calculator's DPS on a nibbler, at 2.4 seconds an attack.
    it.each([
      { maxHit: 1, chance: 0.6267, dps: 0.044 },
      { maxHit: 3, chance: 0.7866, dps: 0.987 },
      { maxHit: 4, chance: 0.8554, dps: 1.564 },
      { maxHit: 9, chance: 0.9265, dps: 3.87 },
    ])('moves damage between splats without adding any at a max hit of $maxHit', ({ maxHit, chance, dps }) => {
      const profile = burningBarrage();
      if (profile?.kind !== 'accuracyBranchedSplit') throw new TypeError('Expected a Burning barrage profile');
      // The fixture's own max hit is 41.
      const plan = compile({
        ...profile,
        maxHit: { kind: 'staged', stages: [{ numerator: maxHit, denominator: 41 }] },
      });
      if (plan.branchSelection === undefined) throw new TypeError('Expected a branch selection');
      const [first, ...rest] = plan.branchSelection.attempts;
      const projection = projectPlayerAttack({
        ...plan,
        branchSelection: {
          ...plan.branchSelection,
          attempts: [{ ...first, chance }, ...rest.map((attempt) => ({ ...attempt, chance }))],
        },
      });
      expect(Math.abs(projection.expectedRolledDamagePerAttack / 2.4 - dps)).toBeLessThan(0.0006);
    });

    it('rolls the same accuracy chance for all three attempts', () => {
      const profile = burningBarrage();
      if (profile === null) throw new TypeError('Expected a Burning barrage profile');
      const chances = compile(profile).branchSelection?.attempts.map((attempt) => attempt.chance) ?? [];

      expect(chances).toHaveLength(3);
      expect(new Set(chances).size).toBe(1);
      expect(chances[0]).toBeGreaterThan(0);
    });
  });

  it.each([
    { weaponId: 1215, maximumInclusive: [47, 47] },
    { weaponId: 13265, maximumInclusive: [34, 34] },
    { weaponId: 13576, maximumInclusive: [61] },
    { weaponId: 11804, maximumInclusive: [49] },
    { weaponId: 11802, maximumInclusive: [56] },
    { weaponId: 12926, maximumInclusive: [61] },
    { weaponId: 21003, maximumInclusive: [41] },
    { weaponId: 27665, maximumInclusive: [61] },
    { weaponId: 27679, maximumInclusive: [61] },
    { weaponId: 11808, maximumInclusive: [45] },
    { weaponId: 4151, maximumInclusive: [41] },
    { weaponId: 4587, maximumInclusive: [41] },
    { weaponId: 12006, maximumInclusive: [41] },
  ])('compiles item $weaponId with one sequentially floored maximum per hit', ({ weaponId, maximumInclusive }) => {
    const plan = compile(selectedSpecialProfile(weaponId));

    expect(plan.hits.map((hit) => hit.damage)).toEqual(
      maximumInclusive.map((maximum) => ({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: maximum })),
    );
  });

  it('selects the ordinary profile for documented special weapons outside their special attack', () => {
    for (const { weaponId } of SPECIAL_PROFILE_ID_CASES) {
      expect(selectPlayerAttackProfile({ weaponId, targetSize: 3, isSpecialAttack: false })).toEqual(
        ORDINARY_ATTACK_PROFILE,
      );
    }
  });

  it('selects the ordinary single-hit profile when no weapon is equipped', () => {
    expect(selectedProfile(undefined, 1)).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard' },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { targetSize: 1, maximumFractions: [{ numerator: 1, denominator: 1 }] },
    {
      targetSize: 2,
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
      ],
    },
    {
      targetSize: 3,
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
        { numerator: 1, denominator: 4 },
      ],
    },
    {
      targetSize: 5,
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
        { numerator: 1, denominator: 4 },
      ],
    },
  ])('selects Scythe maxima for a $targetSize x $targetSize target', ({ targetSize, maximumFractions }) => {
    expect(selectedProfile(SCYTHE_IDS[0], targetSize)).toEqual({
      kind: 'independentMultiHit',
      maxHit: { kind: 'base' },
      accuracy: { kind: 'standard' },
      maximumFractions,
      maximumRounding: 'floor',
    });
  });

  it.each(SCYTHE_IDS)('selects the Scythe profile for item %i', (weaponId) => {
    expect(selectedProfile(weaponId, 3)).toEqual({
      kind: 'independentMultiHit',
      maxHit: { kind: 'base' },
      accuracy: { kind: 'standard' },
      maximumFractions: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
        { numerator: 1, denominator: 4 },
      ],
      maximumRounding: 'floor',
    });
  });

  it.each([
    ...SCYTHE_IDS,
    ...DUAL_MACUAHUITL_IDS,
  ])('keeps a spell cast single-hit while holding item %i', (weaponId) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('does not apply held Twisted bow modifiers to a spell cast', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
        targetMagicLevel: 250,
        targetMagicAttackBonus: 100,
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it.each(DUAL_MACUAHUITL_IDS)('selects the gated Dual macuahuitl profile for item %i', (weaponId) => {
    expect(selectedProfile(weaponId, 5)).toEqual({
      kind: 'secondHitIfFirstAccurate',
      maxHit: { kind: 'base' },
      first: {
        accuracy: { kind: 'standard' },
        damage: {
          kind: 'uniformMaxHitFractionBounds',
          minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'floor' },
          maximum: { ratio: { numerator: 1, denominator: 2 }, rounding: 'floor' },
        },
      },
      second: {
        impactDelayOffsetTicks: 1,
        accuracy: { kind: 'standard' },
        damage: {
          kind: 'uniformMaxHitFractionBounds',
          minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'ceiling' },
          maximum: { ratio: { numerator: 1, denominator: 2 }, rounding: 'ceiling' },
        },
      },
    });
  });

  it('compiles an odd Dual macuahuitl maximum into floor and ceiling halves one tick apart', () => {
    const plan = compile(selectedProfile(DUAL_MACUAHUITL_IDS[0], 1));

    expect(plan.hits.map(({ impactDelayTicks, gate, damage }) => ({ impactDelayTicks, gate, damage }))).toEqual([
      {
        impactDelayTicks: 3,
        gate: { kind: 'always' },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 20 },
      },
      {
        impactDelayTicks: 4,
        gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 21 },
      },
    ]);
  });

  it('selects the ordinary profile for every other equipped weapon', () => {
    expect(selectPlayerAttackProfile({ weaponId: 4587, targetSize: 3, isSpecialAttack: false })).toEqual(
      ORDINARY_ATTACK_PROFILE,
    );
  });

  describe('dragonbane weapons against a dragon', () => {
    const vsDragon = {
      targetSize: 5,
      isSpecialAttack: false,
      targetAttributes: ['dragon'],
      targetSlayerTaskEligible: true,
    } as const;
    const DRAGON_BOLTS = { kind: 'ammo', source: 'equipped', ammoId: 21905 } as const;
    const staged = (accuracyStages: readonly FormulaRatio[], maxHitStages: readonly FormulaRatio[]) => ({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: maxHitStages },
      hit: { accuracy: { kind: 'standard', attackRollStages: accuracyStages }, damage: { kind: 'uniformToMaxHit' } },
    });

    it('multiplies the Dragon hunter lance bonus after a Slayer helmet', () => {
      const lance = { ...vsDragon, weaponId: 22978, formulaStyle: 'melee_stab' } as const;
      const dragonbane = { numerator: 120, denominator: 100 };
      const slayer = { numerator: 7, denominator: 6 };

      expect(selectPlayerAttackProfile(lance)).toEqual(staged([dragonbane], [dragonbane]));
      expect(selectPlayerAttackProfile({ ...lance, headId: 11864 })).toEqual(
        staged([slayer, dragonbane], [slayer, dragonbane]),
      );
    });

    it("adds the Dragon hunter crossbow bonus to an imbued Slayer helmet's", () => {
      const crossbow = { ...vsDragon, weaponId: 21012, formulaStyle: 'ranged', resources: DRAGON_BOLTS } as const;

      expect(selectPlayerAttackProfile(crossbow)).toEqual(
        staged([{ numerator: 130, denominator: 100 }], [{ numerator: 125, denominator: 100 }]),
      );
      // 15% + 30% accuracy and 15% + 25% damage.
      expect(selectPlayerAttackProfile({ ...crossbow, headId: 11865 })).toEqual(
        staged([{ numerator: 29, denominator: 20 }], [{ numerator: 7, denominator: 5 }]),
      );
    });

    it.each([21012, 25916, 25918])('fires Dragon hunter crossbow %i only with its bolts', (weaponId) => {
      const formulaStyle = getFormulaStyle(weaponId);
      const resolve = (equippedAmmo: { id: number } | null) =>
        resolveAttackResources({
          weaponId,
          equipment: { weapon: weaponId },
          inventory: createEmptyInventory(),
          formulaStyle,
          supplies: { ...createEmptyCombatSupplies(), equippedAmmo },
        });

      expect(formulaStyle).toBe('ranged');
      expect(resolve(null)).toEqual({ kind: 'unavailable', source: 'none' });
      const resources = resolve({ id: 21905 });
      expect(resources).toEqual(DRAGON_BOLTS);
      expect(selectPlayerAttackProfile({ ...vsDragon, weaponId, formulaStyle, resources })).toEqual(
        staged([{ numerator: 130, denominator: 100 }], [{ numerator: 125, denominator: 100 }]),
      );
    });

    it.each([
      { name: 'lance', weaponId: 22978, accuracy: 120, damage: 120 },
      { name: 'crossbow', weaponId: 21012, accuracy: 130, damage: 125 },
    ])('gives a spell cast by hand with the Dragon hunter $name its bonus', ({ weaponId, accuracy, damage }) => {
      const cast = { ...vsDragon, weaponId, formulaStyle: 'magic' } as const;
      for (const spellId of ['Earth Surge', 'Ice Barrage']) {
        const resources = { kind: 'spell', source: 'none', spellId } as const;
        expect(selectPlayerAttackProfile({ ...cast, resources })).toEqual(
          staged([{ numerator: accuracy, denominator: 100 }], [{ numerator: damage, denominator: 100 }]),
        );
        expect(selectPlayerAttackProfile({ ...cast, resources, targetAttributes: [] })).toEqual(
          ORDINARY_ATTACK_PROFILE,
        );
      }
    });

    // /w/Dragon_hunter_wand (rev 15288834), which names no style. That a bash counts is the wiki's DPS calculator's.
    it('gives the Dragon hunter wand 75% accuracy and 40% damage on a spell and on a bash', () => {
      const cast = {
        ...vsDragon,
        weaponId: 30070,
        formulaStyle: 'magic',
        resources: { kind: 'spell', source: 'none', spellId: 'Fire Surge' },
      } as const;

      const dragonbane = staged([{ numerator: 175, denominator: 100 }], [{ numerator: 140, denominator: 100 }]);
      expect(selectPlayerAttackProfile(cast)).toEqual(dragonbane);
      expect(selectPlayerAttackProfile({ ...cast, resources: { ...cast.resources, spellId: 'Ice Barrage' } })).toEqual(
        dragonbane,
      );
      expect(selectPlayerAttackProfile({ ...vsDragon, weaponId: 30070 })).toEqual(dragonbane);
      expect(selectPlayerAttackProfile({ ...cast, targetAttributes: [] })).toEqual(ORDINARY_ATTACK_PROFILE);
    });
  });

  it('scales the Twisted bow with the Magic level a drain leaves', () => {
    const projectAt = (magic: number, debuffs: { magicDrain?: number }, offensiveMagic = 0) =>
      projectFirstPartyPlayerAttack({
        player: {
          stats: createDefaultStats(),
          equipment: { weapon: 20997 },
          equipmentStats: { ...createEmptyStats(), attackRanged: 100, rangedStrength: 100 },
          activePrayer: null,
          boostPrayers: [],
          selectedAttackStyleIndex: 1,
          combatTimers: createDefaultTimers(),
        },
        target: {
          size: 5,
          npcTypeId: 1,
          debuffs,
          formulaStats: {
            levels: { ...TARGET.levels, magic },
            offensive: { ...TARGET.offensive, magic: offensiveMagic },
            defensive: TARGET.defensive,
          },
        },
        formulaStyle: 'ranged',
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        attackSpeedTicks: 5,
        delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 3 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        manualCast: false,
        isSpecialAttack: false,
        standardAccuracyMode: 'single_roll',
        lookupItemStats: () => createEmptyStats(),
      });
    // Condemn's 15% off 200 leaves 170: the damage curve falls from 184% to 166%.
    const undrained = projectAt(200, {});
    const drained = projectAt(200, { magicDrain: 30 });
    expect(drained).toEqual(projectAt(170, {}));
    expect(drained?.maxHit).toBeLessThan(undrained?.maxHit ?? 0);
    // The target's Magic attack bonus is not drained, and the higher of the two still counts.
    expect(projectAt(200, { magicDrain: 30 }, 200)).toEqual(projectAt(200, {}, 200));
  });

  it('raises the Twisted bow Magic cap from 250 to 350 only against a xerician target', () => {
    const shot = {
      weaponId: 20997,
      targetSize: 5,
      isSpecialAttack: false,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
      targetMagicLevel: 450,
    } as const;

    // Capped at 350: floor(3*350/10) = 105 -> accuracy 140% (capped), damage 250 + 10 - 12 = 248%.
    expect(selectPlayerAttackProfile({ ...shot, targetAttributes: ['xerician'] })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 248, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 140, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
    // Capped at 250: floor(3*250/10) = 75 -> damage 250 + 7 - 42 = 215%.
    expect(selectPlayerAttackProfile(shot)).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 215, denominator: 100 }] },
    });
  });

  it('scales the Twisted bow from the higher of the target Magic level and Magic attack bonus', () => {
    const fromLevel = selectPlayerAttackProfile({
      weaponId: 20997,
      targetSize: 5,
      isSpecialAttack: false,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
      targetMagicLevel: 250,
      targetMagicAttackBonus: 100,
    });

    // 250 Magic -> floor(3*250/10) = 75 -> accuracy 140% (capped), damage 215%.
    expect(fromLevel).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 215, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 140, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetMagicLevel: 150,
        targetMagicAttackBonus: 550,
      }),
    ).toEqual(fromLevel);
  });

  it.each(
    getEquipmentCatalog()
      .filter((item) => /slayer helmet/i.test(item.name))
      .map((item) => ({ headId: item.id, imbued: item.name.includes('(i)'), name: item.name })),
  )('applies the on-task bonuses for $name to a target a task covers', ({ headId, imbued }) => {
    const melee = selectPlayerAttackProfile({
      weaponId: 4587,
      headId,
      targetSlayerTaskEligible: true,
      formulaStyle: 'melee_slash',
      targetSize: 1,
      isSpecialAttack: false,
    });
    const ranged = selectPlayerAttackProfile({
      weaponId: 9185,
      headId,
      targetSlayerTaskEligible: true,
      formulaStyle: 'ranged',
      targetSize: 1,
      isSpecialAttack: false,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 9242 },
    });

    expect(melee).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 7, denominator: 6 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 7, denominator: 6 }] },
      },
    });
    expect(ranged).toEqual(
      imbued
        ? {
            kind: 'singleHit',
            maxHit: { kind: 'staged', stages: [{ numerator: 23, denominator: 20 }] },
            hit: {
              accuracy: { kind: 'standard', attackRollStages: [{ numerator: 23, denominator: 20 }] },
              damage: { kind: 'uniformToMaxHit' },
            },
          }
        : ORDINARY_ATTACK_PROFILE,
    );
  });

  it('applies the slayer helmet gear bonus before the Twisted bow target modifier', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        headId: 25912,
        targetSlayerTaskEligible: true,
        formulaStyle: 'ranged',
        targetSize: 7,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'quiver', ammoId: 11212 },
        targetMagicLevel: 150,
        targetMagicAttackBonus: 550,
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 23, denominator: 20 },
          { numerator: 215, denominator: 100 },
        ],
      },
      hit: {
        accuracy: {
          kind: 'standard',
          attackRollStages: [
            { numerator: 23, denominator: 20 },
            { numerator: 140, denominator: 100 },
          ],
        },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { magic: 34, accuracy: 59, damage: 81 },
    { magic: 47, accuracy: 68, damage: 93 },
    { magic: 90, accuracy: 89, damage: 125 },
    { magic: 100, accuracy: 93, damage: 131 },
    { magic: 140, accuracy: 111, damage: 158 },
    { magic: 240, accuracy: 140, damage: 211 },
  ])('truncates each Twisted bow curve term at $magic Magic', ({ magic, accuracy, damage }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 20997,
        targetSize: 3,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetMagicLevel: magic,
        targetMagicAttackBonus: 0,
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: damage, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: accuracy, denominator: 100 }] },
      },
    });
  });

  it.each([
    [25865, 'Bow of Faerdhinen'],
    [23983, 'Crystal bow'],
    [24123, 'Crystal bow (new)'],
  ])('applies every equipped crystal armour bonus to %i (%s)', (weaponId) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        headId: 23971,
        bodyId: 23975,
        legsId: 23979,
        formulaStyle: 'ranged',
        targetSize: 7,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 230, denominator: 200 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 130, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    [25865, 'Bow of Faerdhinen'],
    [25888, 'Bow of Faerdhinen (c), Trahaearn'],
    [23983, 'Crystal bow'],
  ])('applies the Slayer helmet bonus after the crystal-armour bonus for %i (%s)', (weaponId) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        headId: 25912,
        targetSlayerTaskEligible: true,
        bodyId: 23975,
        legsId: 23979,
        formulaStyle: 'ranged',
        targetSize: 7,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
      }),
    ).toMatchObject({
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 225, denominator: 200 },
          { numerator: 23, denominator: 20 },
        ],
      },
      hit: {
        accuracy: {
          kind: 'standard',
          attackRollStages: [
            { numerator: 125, denominator: 100 },
            { numerator: 23, denominator: 20 },
          ],
        },
      },
    });
  });

  it('applies each crystal armour piece to the crystal bow on its own', () => {
    const select = (piece: { headId?: number; bodyId?: number; legsId?: number }) =>
      selectPlayerAttackProfile({
        weaponId: 23983,
        ...piece,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
      });
    expect(select({ headId: 23971 })).toMatchObject({
      maxHit: { stages: [{ numerator: 205, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: 105, denominator: 100 }] } },
    });
    expect(select({ bodyId: 23975 })).toMatchObject({
      maxHit: { stages: [{ numerator: 215, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: 115, denominator: 100 }] } },
    });
    expect(select({ legsId: 23979 })).toMatchObject({
      maxHit: { stages: [{ numerator: 210, denominator: 200 }] },
      hit: { accuracy: { attackRollStages: [{ numerator: 110, denominator: 100 }] } },
    });
  });

  it('uses the melee on-task bonus for the Eclipse atlatl', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29000,
        headId: 11864,
        targetSlayerTaskEligible: true,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 28991 },
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 7, denominator: 6 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 7, denominator: 6 }] },
      },
    });
  });

  it.each([
    ['unimbued', 11864, undefined],
    ['imbued', 11865, { numerator: 23, denominator: 20 }],
  ])("gives a spell cast with the Eclipse atlatl in hand the %s helmet's magic bonus", (_what, headId, bonus) => {
    const cast = (head: number | undefined, weaponId: number) =>
      selectPlayerAttackProfile({
        weaponId,
        headId: head,
        targetSlayerTaskEligible: true,
        formulaStyle: 'magic',
        targetSize: 1,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
      });
    expect(cast(headId, 29000)).toEqual(bonus === undefined ? cast(undefined, 29000) : cast(headId, 4151));
    if (bonus !== undefined) expect(cast(headId, 29000)).toMatchObject({ maxHit: { kind: 'staged', stages: [bonus] } });
  });

  it.each([
    { ammoId: 9242, kind: 'rubyBolt', chance: 6, targetCurrentHp: 1_200 },
    { ammoId: 21944, kind: 'rubyBolt', chance: 6, targetCurrentHp: 1_200 },
    { ammoId: 9243, kind: 'diamondBolt', chance: 10, targetCurrentHp: undefined },
    { ammoId: 21946, kind: 'diamondBolt', chance: 10, targetCurrentHp: undefined },
  ])('models the enchanted bolt proc for ammo $ammoId', ({ ammoId, kind, chance, targetCurrentHp }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId: ammoId >= 20_000 ? 11785 : 9185,
        formulaStyle: 'ranged',
        targetSize: 7,
        targetCurrentHp: 1_200,
        playerCurrentHp: 99,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId },
      }),
    ).toMatchObject({
      hit: {
        proc: kind === 'rubyBolt' ? { kind, chancePercent: chance, targetCurrentHp } : { kind, chancePercent: chance },
      },
    });
  });

  it.each([1, 2, 9])('does not activate Ruby bolts at %i HP', (playerCurrentHp) => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 9185,
        formulaStyle: 'ranged',
        targetSize: 7,
        targetCurrentHp: 1_200,
        playerCurrentHp,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 9242 },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('keeps the Scorching bow demonbane bonus on Scorching shackles', () => {
    const shot = {
      weaponId: 29591,
      formulaStyle: 'ranged',
      targetSize: 5,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 33595 },
      targetAttributes: ['demon'],
      demonbaneVulnerability: 1.2,
    } as const;
    const special = selectPlayerAttackProfile({ ...shot, isSpecialAttack: true });
    expect(special).toEqual(selectPlayerAttackProfile({ ...shot, isSpecialAttack: false }));
    if (special === null) throw new TypeError('Expected the special to have a profile');

    // The sensory-clouding cast at t8929 hit Yama for 30: 99 Ranged, no Ranged prayer, Rapid, +100 from the bow and
    // its dragon arrows and at most +6 from magic gear, so 28 without the bonus
    // (docs/encounters/sensory-clouding-open-questions.md, entry 6c).
    const plan = planPlayerAttack({
      attacker: ATTACKER,
      target: TARGET,
      formulaStyle: 'ranged',
      rangedDefenceType: 'standard',
      equipmentStats: { ...createEmptyStats(), rangedStrength: 106 },
      prayerMultipliers: { attack: 1, strength: 1, defence: 1, ranged: 1, rangedStrength: 1, magic: 1, magicDamage: 1 },
      profile: special,
      attackSpeedTicks: 4,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 3 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
    expect(plan.diagnostics).toMatchObject({ baseMaxHit: 28, profileMaxHit: 38 });
  });

  it('adds the Slayer helmet bonus to the Scorching bow demonbane bonus', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29591,
        headId: 25912,
        targetSlayerTaskEligible: true,
        formulaStyle: 'ranged',
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetAttributes: ['demon'],
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 29, denominator: 20 }] },
      hit: {
        accuracy: {
          kind: 'standard',
          attackRollStages: [
            { numerator: 23, denominator: 20 },
            { numerator: 130, denominator: 100 },
          ],
        },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { markOfDarknessActive: false, weaponId: 4675, accuracy: 120, damage: undefined },
    // /w/Purging_staff (rev 15394072): "doubles the base accuracy bonus of demonbane spells from 20% to 40%".
    { markOfDarknessActive: false, weaponId: 29594, accuracy: 140, damage: undefined },
    { markOfDarknessActive: true, weaponId: 4675, accuracy: 140, damage: 25 },
    { markOfDarknessActive: true, weaponId: 29594, accuracy: 180, damage: 50 },
  ])('boosts a demonbane cast to $accuracy% accuracy and by $damage% of its roll against a demon', ({
    markOfDarknessActive,
    weaponId,
    accuracy,
    damage,
  }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
        targetAttributes: ['demon'],
        markOfDarknessActive,
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: accuracy, denominator: 100 }] },
        damage: {
          kind: 'uniformToMaxHit',
          ...(damage === undefined
            ? {}
            : {
                postRollBonus: [
                  { numerator: damage, denominator: 100 },
                  { numerator: 100, denominator: 100 },
                ],
              }),
        },
      },
    });
  });

  it('casts the demonbane spell for the purging staff special rather than refusing it', () => {
    const spec = selectPlayerAttackProfile({
      weaponId: 29594,
      targetSize: 2,
      isSpecialAttack: true,
      resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
      targetAttributes: ['demon'],
      markOfDarknessActive: true,
      demonbaneVulnerability: 2,
    });

    expect(spec).toEqual(
      selectPlayerAttackProfile({
        weaponId: 29594,
        targetSize: 2,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
        targetAttributes: ['demon'],
        markOfDarknessActive: true,
        demonbaneVulnerability: 2,
      }),
    );
  });

  it('compiles the Saradomin godsword special with doubled accuracy and a 10% higher max', () => {
    expect(selectPlayerAttackProfile({ weaponId: 11806, targetSize: 5, isSpecialAttack: true })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 11, denominator: 10 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it('doubles the demonbane bonus, not the hit, against a 200%-vulnerable void flare', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29594,
        targetSize: 2,
        isSpecialAttack: false,
        resources: { kind: 'spell', source: 'none', spellId: 'Dark Demonbane' },
        targetAttributes: ['demon'],
        markOfDarknessActive: true,
        demonbaneVulnerability: 2,
      }),
    ).toEqual({
      kind: 'singleHit',
      // +80% accuracy doubles to +160%; the 50% of the roll floors before it doubles.
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 260, denominator: 100 }] },
        damage: {
          kind: 'uniformToMaxHit',
          postRollBonus: [
            { numerator: 50, denominator: 100 },
            { numerator: 200, denominator: 100 },
          ],
        },
      },
    });
  });

  it('doubles a demonbane sword bonus against a 200%-vulnerable void flare', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29589,
        targetSize: 2,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
        demonbaneVulnerability: 2,
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 240, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 240, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it('boosts a demonbane sword by 70% accuracy and damage against a demon', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29589,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
      }),
    ).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: 170, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 170, denominator: 100 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it.each([
    { weaponId: 2402, bonus: 160 },
    { weaponId: 6745, bonus: 160 },
    { weaponId: 6746, bonus: 160 },
    { weaponId: 29577, bonus: 105 },
    { weaponId: 29591, bonus: 130 },
  ])('applies the complete demonbane bonus for weapon $weaponId', ({ weaponId, bonus }) => {
    expect(
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: false,
        resources:
          weaponId === 29591 ? { kind: 'ammo', source: 'equipped', ammoId: 11212 } : { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: bonus, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: bonus, denominator: 100 }] },
      },
    });
  });

  it.each([
    { weaponId: 29577, vulnerability: 0.7, scaled: 103 }, // Burning claws on Duke: 3.5% is 3%.
    { weaponId: 29577, vulnerability: 1.2, scaled: 106 },
    { weaponId: 29577, vulnerability: 2, scaled: 110 },
    { weaponId: 29589, vulnerability: 0.7, scaled: 149 },
    { weaponId: 2402, vulnerability: 0.7, scaled: 142 },
  ])("truncates weapon $weaponId's bonus at $vulnerability vulnerability to $scaled%", ({
    weaponId,
    vulnerability,
    scaled,
  }) => {
    const stage = { numerator: scaled, denominator: 100 };
    expect(
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
        demonbaneVulnerability: vulnerability,
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [stage] },
      hit: { accuracy: { kind: 'standard', attackRollStages: [stage] } },
    });
  });

  it('scales Emberlight to Yama 120% demonbane vulnerability', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 29589,
        targetSize: 5,
        isSpecialAttack: false,
        resources: { kind: 'none', source: 'none' },
        targetAttributes: ['demon'],
        demonbaneVulnerability: 1.2,
      }),
    ).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 184, denominator: 100 }] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 184, denominator: 100 }] },
      },
    });
  });

  it('keeps enchanted bolts supported when target HP is unavailable', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 9185,
        targetSize: 3,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 9242 },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('retains the base profile when a dragonbane weapon is used on something else', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 21012,
        targetSize: 3,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
        targetAttributes: ['demon'],
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});

describe('Dark bow', () => {
  // /w/Dark_bow (rev 15430277): "It fires two arrows per attack which roll independent accuracy checks."
  it.each([11235, 12765, 29611])('fires two arrows that roll on their own from %i', (weaponId) => {
    const shot = {
      weaponId,
      targetSize: 1,
      isSpecialAttack: false,
      formulaStyle: 'ranged' as const,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 } as const,
    };
    const arrow = { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } };
    expect(selectPlayerAttackProfile(shot)).toEqual({
      kind: 'independentHits',
      maxHit: { kind: 'base' },
      hits: [arrow, arrow],
    });
  });

  // The wiki's DPS calculator, 1 January 2027, on Rapid: the worn and fired bonuses it showed, and the special's readings.
  it.each([
    {
      arrows: 'dragon',
      ammo: { id: 11212, rangedStrength: 60 },
      player: { ranged: 112, prayer: PrayerType.Rigour, attackRanged: 268, rangedStrength: 27 },
      target: { defence: 250, ranged: 90 },
      reading: { accuracy: '57.70', max: 96, expected: '40.7' },
    },
    {
      arrows: 'steel fire',
      ammo: { id: 2534, rangedStrength: 16 },
      player: { ranged: 98, prayer: PrayerType.Deadeye, attackRanged: 99, rangedStrength: 0 },
      target: { defence: 300, ranged: 300 },
      reading: { accuracy: '8.91', max: 38, expected: '11.2' },
    },
    {
      arrows: 'amethyst fire',
      ammo: { id: 21328, rangedStrength: 55 },
      player: { ranged: 60, prayer: null, attackRanged: 74, rangedStrength: 0 },
      target: { defence: 225, ranged: 297 },
      reading: { accuracy: '5.55', max: 32, expected: '10.6' },
    },
    {
      arrows: 'seeking steel',
      ammo: { id: 33565, rangedStrength: 16 },
      player: { ranged: 82, prayer: PrayerType.SharpEye, attackRanged: 100, rangedStrength: 0 },
      target: { defence: 480, ranged: 0 },
      reading: { accuracy: '24.63', max: 30, expected: '12.5' },
    },
  ])("deals its special's least damage on a miss, and 48 at most, with $arrows arrows", (shot) => {
    const plan = planFirstPartyPlayerAttack({
      player: {
        stats: { ...createDefaultStats(), ranged: { current: shot.player.ranged, max: 99 } },
        equipment: { weapon: 11235 },
        equipmentStats: {
          ...createEmptyStats(),
          attackRanged: shot.player.attackRanged,
          rangedStrength: shot.player.rangedStrength,
        },
        activePrayer: null,
        boostPrayers: shot.player.prayer === null ? [] : [shot.player.prayer],
        selectedAttackStyleIndex: 1,
        combatTimers: createDefaultTimers(),
      },
      target: {
        size: 1,
        npcTypeId: 1,
        formulaStats: {
          levels: { ...TARGET.levels, defence: shot.target.defence },
          offensive: TARGET.offensive,
          defensive: { ...TARGET.defensive, rangedStandard: shot.target.ranged },
        },
      },
      formulaStyle: 'ranged',
      resources: { kind: 'ammo', source: 'equipped', ammoId: shot.ammo.id },
      lookupItemStats: () => ({ ...createEmptyStats(), rangedStrength: shot.ammo.rangedStrength }),
      attackSpeedTicks: 8,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: true,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    const projection = projectPlayerAttack(plan);
    const [{ accuracyProbability: chance }] = projection.hits;
    expect({
      accuracy: (100 * chance).toFixed(2),
      max: projection.maximumAppliedDamagePerAttack,
      expected: projection.expectedAppliedDamagePerAttack.toFixed(1),
    }).toEqual(shot.reading);
    expect(plan.diagnostics?.profileMaxHit).toBe(shot.reading.max / 2);

    const least = shot.arrows === 'dragon' ? 8 : 5;
    const missed = resolvePlayerAttack(plan, () => 0.9999).hits;
    expect(missed.map(({ accuracySucceeded, rolledDamage }) => [accuracySucceeded, rolledDamage])).toEqual([
      [false, least],
      [false, least],
    ]);
    // Over an even spread of rolls the resolver deals what the projection expects.
    const samples = 20_000;
    let total = 0;
    for (let sample = 0; sample < samples; sample++) {
      const landing = (sample + 0.5) / samples;
      const draws = landing < chance ? [landing, landing / chance] : [landing];
      total += resolvePlayerAttack(plan, () => draws.shift() ?? 0.9999).hits[0].rolledDamage;
    }
    expect((2 * total) / samples).toBeCloseTo(projection.expectedRolledDamagePerAttack, 1);
  });

  // The Leviathan's roll: two from 65% of the max hit, keeping the higher. That the 48 then caps it is assumed.
  it.each([
    { ammoRangedStrength: 68, maxHit: 48 },
    { ammoRangedStrength: 73, maxHit: 49 },
  ])("caps its special after an encounter's own roll, at a max hit of $maxHit", ({ ammoRangedStrength, maxHit }) => {
    const plan = planFirstPartyPlayerAttack({
      player: {
        stats: { ...createDefaultStats(), ranged: { current: 99, max: 99 } },
        equipment: { weapon: 11235 },
        equipmentStats: { ...createEmptyStats(), attackRanged: 100, rangedStrength: 60 },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 1,
        combatTimers: createDefaultTimers(),
      },
      target: { id: 'target', size: 1, npcTypeId: 1, formulaStats: TARGET },
      formulaStyle: 'ranged',
      resources: { kind: 'ammo', source: 'equipped', ammoId: 11212 },
      lookupItemStats: () => ({ ...createEmptyStats(), rangedStrength: ammoRangedStrength }),
      attackSpeedTicks: 8,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: true,
      standardAccuracyMode: 'single_roll',
      encounterContext: { tick: 1 } as EncounterEngineContext,
      encounterRules: {
        playerAttackAlwaysAccurate: () => true,
        playerDamageRoll: () => ({ minimumPercent: 65, rolls: 2 }),
      },
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    // floor(65% of either) = 31. The i-th of n values is the higher of two rolls with chance (2i + 1) / n².
    const count = maxHit - 31 + 1;
    const mean = Array.from({ length: count }, (_, i) => (Math.min(48, 31 + i) * (2 * i + 1)) / count ** 2).reduce(
      (sum, share) => sum + share,
    );
    const [arrow] = projectPlayerAttack(plan).hits;
    expect(arrow.maximumRolledDamage).toBe(48);
    expect(arrow.expectedRolledDamage).toBeCloseTo(mean, 10);
    const samples = 2_000;
    let total = 0;
    for (let sample = 0; sample < samples; sample++) {
      total += resolvePlayerAttack(plan, () => (sample + 0.5) / samples).hits[0].rolledDamage;
    }
    expect(total / samples).toBeCloseTo(mean, 1);
  });

  // The wiki's DPS calculator: an ordinary 42 is 62 with dragon arrows, and 54 with dragon fire or seeking dragon ones.
  it.each([
    [11212, { numerator: 3, denominator: 2 }, 8],
    [11217, { numerator: 13, denominator: 10 }, 5],
    [33595, { numerator: 13, denominator: 10 }, 5],
  ])("gives the dragon arrows' special to the plain ones alone: %i", (ammoId, stage, minimum) => {
    const special = selectPlayerAttackProfile({
      weaponId: 11235,
      targetSize: 1,
      isSpecialAttack: true,
      formulaStyle: 'ranged',
      resources: { kind: 'ammo', source: 'equipped', ammoId },
    });
    expect(special).toMatchObject({
      maxHit: { stages: [stage] },
      hits: [{ damage: { minimum }, missDamage: minimum }, {}],
    });
  });

  it('casts a spell once', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: 11235,
        targetSize: 1,
        isSpecialAttack: false,
        formulaStyle: 'magic',
        resources: { kind: 'spell', source: 'none', spellId: 'Fire Surge' },
      }),
    ).toMatchObject({ kind: 'singleHit' });
  });
});

describe('attacks their target refuses', () => {
  const spell = (spellId: string) => ({
    weaponId: 29594,
    targetSize: 1,
    isSpecialAttack: false,
    formulaStyle: 'magic' as const,
    resources: { kind: 'spell', source: 'none', spellId } as const,
  });

  // /w/Demonbane_spells (rev 15148993): they "can only be cast on demonic creatures".
  it.each(['Inferior Demonbane', 'Superior Demonbane', 'Dark Demonbane'])('casts %s on a demon only', (spellId) => {
    expect(selectPlayerAttackProfile({ ...spell(spellId), targetAttributes: ['dragon'] })).toMatchObject({
      kind: 'unsupported',
    });
    expect(selectPlayerAttackProfile(spell(spellId))).toMatchObject({ kind: 'unsupported' });
    expect(selectPlayerAttackProfile({ ...spell(spellId), targetAttributes: ['demon'] })).toMatchObject({
      kind: 'singleHit',
    });
    expect(selectPlayerAttackProfile(spell('Fire Surge'))).toMatchObject({ kind: 'singleHit' });
  });

  // /w/Bone_staff (rev 15192241): it "cannot be used against any other type of monster (including manual cast spells)".
  it('uses the Bone staff on rats only, its manual casts included', () => {
    const boneStaff = { ...spell('Fire Surge'), weaponId: 28796 };
    for (const attack of [boneStaff, { ...boneStaff, resources: { kind: 'none', source: 'none' } as const }]) {
      expect(selectPlayerAttackProfile({ ...attack, targetAttributes: ['demon'] })).toMatchObject({
        kind: 'unsupported',
      });
      expect(selectPlayerAttackProfile({ ...attack, targetAttributes: ['rat'] })).toMatchObject({ kind: 'singleHit' });
    }
  });

  it.each([
    ['mace', 28792, 'melee_crush'],
    ['shortbow', 28794, 'ranged'],
  ] as const)('uses the Bone %s on rats only too', (_name, weaponId, formulaStyle) => {
    const attack = { weaponId, formulaStyle, targetSize: 1, isSpecialAttack: false } as const;
    expect(selectPlayerAttackProfile(attack)).toEqual({ kind: 'unsupported', gaps: [CALC_GAPS.REFUSED_BY_TARGET] });
    expect(selectPlayerAttackProfile({ ...attack, targetAttributes: ['rat'] })).toMatchObject({ kind: 'singleHit' });
  });

  it.each([
    ["Duke Sucellus's", 0.7, 142],
    ["a void flare's", 2, 220],
  ])('throws Holy water at demons only, for more damage at %s vulnerability and no accuracy', (_name, demonbaneVulnerability, percent) => {
    const thrown = { weaponId: 732, formulaStyle: 'ranged', targetSize: 1, isSpecialAttack: false } as const;
    expect(selectPlayerAttackProfile({ ...thrown, targetAttributes: ['dragon'] })).toEqual({
      kind: 'unsupported',
      gaps: [CALC_GAPS.REFUSED_BY_TARGET],
    });
    expect(selectPlayerAttackProfile({ ...thrown, targetAttributes: ['demon'], demonbaneVulnerability })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [{ numerator: percent, denominator: 100 }] },
      hit: { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
    });
    // Only the throw is the vial's: a spell cast by hand is any other.
    expect(selectPlayerAttackProfile({ ...spell('Fire Surge'), weaponId: 732 })).toMatchObject({ kind: 'singleHit' });
  });
});

describe('Black masks', () => {
  const onTask = (headId: number | undefined, targetSlayerTaskEligible: boolean) =>
    (['melee_slash', 'ranged', 'magic'] as const).map((formulaStyle) =>
      selectPlayerAttackProfile({
        weaponId: formulaStyle === 'melee_slash' ? 4587 : formulaStyle === 'ranged' ? 9185 : 27275,
        headId,
        formulaStyle,
        targetSize: 1,
        isSpecialAttack: false,
        targetSlayerTaskEligible,
      }),
    );
  const masks = getEquipmentCatalog().filter((item) => /^black mask/i.test(item.name));

  // /w/Slayer_helmet (rev 15389555): the helmet's bonus is the mask's, whatever its charges.
  it('gives every mask the bonus of the Slayer helmet made from it, on task only', () => {
    expect(masks).toHaveLength(44);
    for (const { id, name } of masks) {
      const helmet = name.includes('(i)') ? 11865 : 11864;
      expect(onTask(id, true), name).toEqual(onTask(helmet, true));
      expect(onTask(id, false), name).toEqual(onTask(undefined, false));
    }
    expect(onTask(8921, true)).not.toEqual(onTask(undefined, true));
  });
});

describe("Inquisitor's armour", () => {
  // /w/Inquisitor's_armour: helm +0.5%, hauberk +1%, plateskirt +1% crush accuracy and damage.
  const crush = { weaponId: 24417, targetSize: 1, isSpecialAttack: false, formulaStyle: 'melee_crush' as const };

  it.each([
    ['the full set', { headId: 24419, bodyId: 24420, legsId: 24421 }, 1025],
    ['the hauberk and plateskirt', { bodyId: 24420, legsId: 24421 }, 1020],
    ['the helm alone', { headId: 24419 }, 1005],
  ])('adds its crush bonus for %s', (_what, pieces, numerator) => {
    const bonus = { numerator, denominator: 1000 };
    expect(selectPlayerAttackProfile({ ...crush, ...pieces })).toMatchObject({
      maxHit: { kind: 'staged', stages: [bonus] },
      hit: { accuracy: { attackRollStages: [bonus] } },
    });
  });

  it('adds nothing to a stab attack', () => {
    const pieces = { headId: 24419, bodyId: 24420, legsId: 24421 };
    expect(selectPlayerAttackProfile({ ...crush, ...pieces, formulaStyle: 'melee_stab' })).toEqual(
      selectPlayerAttackProfile({ ...crush, formulaStyle: 'melee_stab' }),
    );
  });

  it('applies after a Slayer helm, as the Maximum melee hit passives are ordered', () => {
    const profile = selectPlayerAttackProfile({
      ...crush,
      headId: 11865,
      bodyId: 24420,
      legsId: 24421,
      targetSlayerTaskEligible: true,
    });
    expect(profile).toMatchObject({
      maxHit: {
        kind: 'staged',
        stages: [
          { numerator: 7, denominator: 6 },
          { numerator: 1020, denominator: 1000 },
        ],
      },
    });
  });

  describe("against a profile's own multiplier", () => {
    const SET = { headId: 24419, bodyId: 24420, legsId: 24421 };
    /** The damage of `profile`'s hit when the max hit before every bonus is `base`. */
    const damageFrom = (profile: PlayerAttackProfile | null, base: number) => {
      if (profile === null) throw new TypeError('Expected a profile');
      // ATTACKER's effective Strength level is 108.
      const plan = compile(profile, Math.ceil((640 * (base - 0.5)) / 108) - 64);
      expect(plan.diagnostics?.baseMaxHit).toBe(base);
      const [damage] = plan.hits.map((hit) => hit.damage);
      if (damage?.kind !== 'uniform') throw new TypeError('Expected a uniform roll');
      return [damage.minimumInclusive, damage.maximumInclusive];
    };

    // Read from the wiki's DPS calculator. The bonus last gave 46, 54, 51 and 49.
    it.each([
      { name: 'dragon warhammer', weaponId: 13576, base: 30, damage: [0, 45] },
      { name: 'Bandos godsword', weaponId: 11804, base: 45, damage: [0, 55] },
      { name: 'Armadyl godsword', weaponId: 11802, base: 37, damage: [0, 50] },
      { name: 'soulreaper axe at 5 stacks', weaponId: 28338, base: 37, damage: [11, 48] },
    ])("comes before a special's: $name", ({ weaponId, base, damage }) => {
      const special = { ...crush, ...SET, weaponId, isSpecialAttack: true, soulreaperStacks: 5 };
      expect(damageFrom(selectPlayerAttackProfile(special), base)).toEqual(damage);
    });

    it("comes between the Slayer helmet's and a special's, on accuracy and damage", () => {
      const special = selectPlayerAttackProfile({
        ...crush,
        ...SET,
        weaponId: 28338,
        isSpecialAttack: true,
        soulreaperStacks: 5,
        headId: 11865,
        targetSlayerTaskEligible: true,
      });
      const gear = [
        { numerator: 7, denominator: 6 },
        { numerator: 1020, denominator: 1000 },
      ];
      expect(special).toMatchObject({
        maxHit: { stages: [...gear, { numerator: 130, denominator: 100 }] },
        hit: { accuracy: { attackRollStages: [...gear, { numerator: 160, denominator: 100 }] } },
      });
    });

    it("stays after an ordinary attack's: the Dragon hunter lance on a dragon", () => {
      const profile = selectPlayerAttackProfile({ ...crush, ...SET, weaponId: 22978, targetAttributes: ['dragon'] });
      // floor(39 x 1.2) = 46, then floor(46 x 1.025) = 47. The set first would give 46.
      expect(damageFrom(profile, 39)).toEqual([0, 47]);
    });
  });
});

describe('chinchompa fuse accuracy', () => {
  const BLACK_CHINCHOMPA = 11959;
  const throwAt = (combatStyle: 'Accurate' | 'Rapid' | 'Longrange', targetDistance: number | undefined) =>
    selectPlayerAttackProfile({
      weaponId: BLACK_CHINCHOMPA,
      targetSize: 1,
      isSpecialAttack: false,
      formulaStyle: 'ranged',
      combatStyle,
      targetDistance,
    });
  const accuracyPercent = (profile: PlayerAttackProfile | null): number => {
    if (profile?.kind !== 'singleHit' || profile.hit.accuracy.kind !== 'standard')
      throw new TypeError('Expected a throw');
    const [stage, ...rest] = profile.hit.accuracy.attackRollStages ?? [];
    expect(rest).toEqual([]);
    return stage === undefined ? 100 : (100 * stage.numerator) / stage.denominator;
  };

  it.each([
    { fuse: 'Short', combatStyle: 'Accurate', bands: [100, 75, 50] },
    { fuse: 'Medium', combatStyle: 'Rapid', bands: [75, 100, 75] },
    { fuse: 'Long', combatStyle: 'Longrange', bands: [50, 75, 100] },
  ] as const)('$fuse fuse scales the attack roll by $bands % at 0-3, 4-6 and 7+ tiles', ({ combatStyle, bands }) => {
    const [near, middle, far] = bands;
    expect([0, 1, 3, 4, 6, 7, 9, 10].map((distance) => accuracyPercent(throwAt(combatStyle, distance)))).toEqual([
      near,
      near,
      near,
      middle,
      middle,
      far,
      far,
      far,
    ]);
  });

  it('scales only the attack roll, never the max hit', () => {
    expect(throwAt('Longrange', 1)).toMatchObject({ maxHit: { kind: 'base' } });
  });

  it('rolls accuracy from the floored, scaled attack roll', () => {
    const profile = throwAt('Accurate', 4);
    if (profile === null) throw new TypeError('Expected a throw');
    const plan = planPlayerAttack({
      attacker: ATTACKER,
      target: TARGET,
      formulaStyle: 'ranged',
      equipmentStats: { ...createEmptyStats(), attackRanged: 81, rangedStrength: 30 },
      prayerMultipliers: {
        attack: 1,
        strength: 1,
        defence: 1,
        ranged: 1,
        rangedStrength: 1,
        magic: 1,
        magicDamage: 1,
      },
      attackSpeedTicks: 4,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'heavy',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready player attack plan');
    const attackRoll = plan.diagnostics?.baseAttackRoll ?? Number.NaN;
    const defenceRoll = plan.diagnostics?.baseDefenceRoll ?? Number.NaN;
    expect(attackRoll % 4).not.toBe(0); // so the floor matters
    expect(plan.hits[0].accuracy).toEqual({
      kind: 'roll',
      chance: hitChance(Math.floor((attackRoll * 75) / 100), defenceRoll),
    });
  });

  it('applies after the imbued Slayer helmet', () => {
    const profile = selectPlayerAttackProfile({
      weaponId: BLACK_CHINCHOMPA,
      headId: 11865,
      targetSlayerTaskEligible: true,
      targetSize: 1,
      isSpecialAttack: false,
      formulaStyle: 'ranged',
      combatStyle: 'Accurate',
      targetDistance: 8,
    });
    expect(profile).toMatchObject({
      hit: {
        accuracy: {
          attackRollStages: [
            { numerator: 23, denominator: 20 },
            { numerator: 50, denominator: 100 },
          ],
        },
      },
    });
  });

  it('leaves the roll alone without a known distance, off a ranged throw, and on other weapons', () => {
    expect(accuracyPercent(throwAt('Accurate', undefined))).toBe(100);
    expect(
      selectPlayerAttackProfile({
        weaponId: BLACK_CHINCHOMPA,
        targetSize: 1,
        isSpecialAttack: false,
        formulaStyle: 'magic',
        combatStyle: 'Accurate',
        targetDistance: 9,
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
    expect(
      selectPlayerAttackProfile({
        weaponId: 12926,
        targetSize: 1,
        isSpecialAttack: false,
        formulaStyle: 'ranged',
        combatStyle: 'Accurate',
        targetDistance: 9,
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});

describe('obsidian armour and the berserker necklace', () => {
  const ARMOUR = { head: 21298, body: 21301, legs: 21304 };
  const SET = { headId: ARMOUR.head, bodyId: ARMOUR.body, legsId: ARMOUR.legs };
  const NECKLACE = { amuletId: 11128 };
  const swing = (weaponId: number, worn: object = {}) =>
    selectPlayerAttackProfile({
      weaponId,
      targetSize: 1,
      isSpecialAttack: false,
      formulaStyle: 'melee_stab',
      ...worn,
    });
  const setStage = { numerator: 11, denominator: 10 };
  const necklace = { kind: 'uniformToMaxHit', postRollBonus: [{ numerator: 1, denominator: 5 }] };

  it.each([6523, 6525, 6526, 6527, 6528, 23235])('strengthen obsidian melee weapon %i', (weaponId) => {
    expect(swing(weaponId)).toEqual(ORDINARY_ATTACK_PROFILE);
    expect(swing(weaponId, SET)).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [setStage] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [setStage] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
    for (const amuletId of [11128, 23240]) {
      expect(swing(weaponId, { amuletId })).toEqual({
        ...ORDINARY_ATTACK_PROFILE,
        hit: { accuracy: { kind: 'standard' }, damage: necklace },
      });
    }
  });

  // The wiki's DPS calculator, Toktz-xil-ak on Accurate at 99 Strength, by the worn Strength bonus.
  it.each([
    { worn: {}, meleeStrength: 49, maxHit: 19 },
    { worn: { amulet: 11128 }, meleeStrength: 56, maxHit: 24 },
    { worn: ARMOUR, meleeStrength: 56, maxHit: 22 },
    { worn: { ...ARMOUR, amulet: 11128 }, meleeStrength: 63, maxHit: 27 },
  ])('hit a maximum of $maxHit wearing $worn', ({ worn, meleeStrength, maxHit }) => {
    const level = { current: 99, max: 99 };
    const plan = planFirstPartyPlayerAttack({
      player: {
        stats: {
          attack: level,
          strength: level,
          defence: level,
          ranged: level,
          magic: level,
          prayer: level,
          hitpoints: level,
          agility: level,
        },
        equipment: { weapon: 6523, ...worn },
        equipmentStats: { ...createEmptyStats(), meleeStrength },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 0,
        combatTimers: createDefaultTimers(),
      },
      target: {
        size: 1,
        npcTypeId: 1,
        formulaStats: { levels: TARGET.levels, offensive: TARGET.offensive, defensive: TARGET.defensive },
      },
      formulaStyle: 'melee_stab',
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 4,
      delivery: { style: 'melee', attackKind: 'melee_stab', impactDelayTicks: 1 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: false,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    expect(plan.diagnostics?.profileMaxHit).toBe(maxHit);
  });

  it.each([
    ['a whip', 4151, { ...SET, ...NECKLACE }],
    ['thrown obsidian rings', 6522, { ...SET, ...NECKLACE }],
    ['an incomplete set', 6523, { ...SET, headId: undefined }],
  ])('do nothing for %s', (_what, weaponId, worn) => {
    expect(swing(weaponId, worn)).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});

describe("Dharok's set effect, Wretched Strength", () => {
  // /w/Dharok_the_Wretched's_equipment: 1 + (maxHp - hp) / 100 × maxHp / 100, full set only.
  const DHAROK_SET = { weaponId: 4718, headId: 4716, bodyId: 4720, legsId: 4722 };
  const swing = {
    ...DHAROK_SET,
    targetSize: 1,
    isSpecialAttack: false,
    formulaStyle: 'melee_slash' as const,
    playerMaxHp: 99,
  };
  const wretched = (numerator: number) => ({
    kind: 'uniformToMaxHit',
    postRollBonus: [{ numerator, denominator: 10_000 }],
  });

  it.each([
    // "when a player has 99 Hitpoints and is reduced to 1, ... (97.02% higher)"
    { hp: 1, numerator: 9_702 },
    { hp: 50, numerator: 4_851 },
    { hp: 98, numerator: 99 },
  ])('scales the damage rolled, not the max hit or the accuracy, at $hp of 99 HP', ({ hp, numerator }) => {
    expect(selectPlayerAttackProfile({ ...swing, playerCurrentHp: hp })).toEqual({
      ...ORDINARY_ATTACK_PROFILE,
      hit: { accuracy: { kind: 'standard' }, damage: wretched(numerator) },
    });
  });

  it('scales with the maximum too, as the formula squares it', () => {
    // 70 max HP at 1 HP: 0.69 × 0.70 = 0.483 more.
    expect(selectPlayerAttackProfile({ ...swing, playerMaxHp: 70, playerCurrentHp: 1 })).toMatchObject({
      hit: { damage: wretched(4_830) },
    });
  });

  it('adds nothing at full or boosted HP', () => {
    for (const playerCurrentHp of [99, 115]) {
      expect(selectPlayerAttackProfile({ ...swing, playerCurrentHp })).toEqual(ORDINARY_ATTACK_PROFILE);
    }
  });

  it.each([
    ['without the helm', { headId: undefined }],
    ['with a degraded helm', { headId: 4880 }],
    ['with the Last Man Standing platebody', { bodyId: 25515 }],
    ['without the platelegs', { legsId: undefined }],
    ['with another weapon', { weaponId: 28338 }],
  ])('needs the full undegraded set: nothing %s', (_what, change) => {
    expect(selectPlayerAttackProfile({ ...swing, ...change, playerCurrentHp: 1 })).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('applies to the crush style as well', () => {
    expect(selectPlayerAttackProfile({ ...swing, formulaStyle: 'melee_crush', playerCurrentHp: 1 })).toMatchObject({
      hit: { damage: wretched(9_702) },
    });
  });

  it('multiplies each roll through the planner, leaving gaps between the totals', () => {
    // Hack (aggressive), 99 Strength, +105: floor((110 × 169 + 320) / 640) = 29; floor(29 × 1.9702) = 57.
    const level = { current: 99, max: 99 };
    const planAt = (hitpoints: { current: number; max: number }) => {
      const plan = planFirstPartyPlayerAttack({
        player: {
          stats: {
            attack: level,
            strength: level,
            defence: level,
            ranged: level,
            magic: level,
            prayer: level,
            hitpoints,
            agility: level,
          },
          equipment: { weapon: 4718, head: 4716, body: 4720, legs: 4722 },
          equipmentStats: { ...createEmptyStats(), attackSlash: 103, meleeStrength: 105 },
          activePrayer: null,
          boostPrayers: [],
          selectedAttackStyleIndex: 1,
          combatTimers: createDefaultTimers(),
        },
        target: {
          size: 1,
          npcTypeId: 1,
          formulaStats: { levels: TARGET.levels, offensive: TARGET.offensive, defensive: TARGET.defensive },
        },
        formulaStyle: 'melee_slash',
        resources: { kind: 'none', source: 'none' },
        attackSpeedTicks: 7,
        delivery: { style: 'melee', attackKind: 'melee_slash', impactDelayTicks: 1 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        manualCast: false,
        isSpecialAttack: false,
        standardAccuracyMode: 'single_roll',
      });
      if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
      return plan;
    };
    const maxHitAt = (hitpoints: { current: number; max: number }) => planAt(hitpoints).diagnostics?.profileMaxHit;
    expect(maxHitAt({ current: 99, max: 99 })).toBe(29);
    expect(maxHitAt({ current: 1, max: 99 })).toBe(57);
    expect(maxHitAt({ current: 50, max: 99 })).toBe(43);

    const atOneHp = transformPlayerAttackPlan(planAt({ current: 1, max: 99 }), {
      guaranteedAccuracy: true,
      guaranteedMaximum: false,
    });
    const damageOf = (roll: number) => {
      // The accuracy is guaranteed, so the only draw is the damage's.
      const [hit] = resolvePlayerAttack(atOneHp, () => (roll + 0.5) / 30).hits;
      return hit.rolledDamage;
    };
    expect([0, 1, 2, 3, 4, 28, 29].map(damageOf)).toEqual([0, 1, 3, 5, 7, 55, 57]);
    // The mean of floor(roll × 1.9702) over 0 to 29; a uniform 0 to 57 would average 28.5.
    expect(projectPlayerAttack(atOneHp).expectedRolledDamagePerAttack).toBeCloseTo(841 / 30, 10);
  });
});

describe('crossbow bolt specials and the Zaryte crossbow passive', () => {
  const RUBY = { kind: 'ammo', source: 'equipped', ammoId: 9242 } as const;
  const DIAMOND_DRAGON = { kind: 'ammo', source: 'equipped', ammoId: 21946 } as const;
  const select = (
    weaponId: number,
    isSpecialAttack: boolean,
    resources: typeof RUBY | typeof DIAMOND_DRAGON,
    targetCurrentHp = 1_200,
  ) =>
    selectPlayerAttackProfile({
      weaponId,
      formulaStyle: 'ranged',
      targetSize: 1,
      targetCurrentHp,
      playerCurrentHp: 99,
      isSpecialAttack,
      resources,
    });
  const compileRanged = (profile: PlayerAttackProfile | null, target: NpcFormulaActor = TARGET) => {
    if (profile === null) throw new TypeError('Expected a profile');
    const plan = planPlayerAttack({
      attacker: { ...ATTACKER, stance: 'Accurate' },
      target,
      formulaStyle: 'ranged',
      equipmentStats: { ...createEmptyStats(), attackRanged: 120, rangedStrength: 120 },
      prayerMultipliers: { attack: 1, strength: 1, defence: 1, ranged: 1, rangedStrength: 1, magic: 1, magicDamage: 1 },
      attackSpeedTicks: 6,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'light',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
    return plan;
  };
  const chanceOf = (accuracy: ReadyPlayerAttackPlan['hits'][number]['accuracy']) =>
    accuracy.kind === 'roll' ? accuracy.chance : Number.NaN;

  // /w/Ruby_bolts_(e), /w/Diamond_bolts_(e); /w/Armadyl_crossbow and /w/Zaryte_crossbow, the
  // passive's table included.
  it.each([
    { weaponId: 11785, special: false, ruby: [6, 20, 100], diamond: [10, 115], guaranteed: false },
    { weaponId: 11785, special: true, ruby: [12, 20, 100], diamond: [20, 115], guaranteed: false },
    { weaponId: 26374, special: false, ruby: [6, 22, 110], diamond: [10, 126], guaranteed: false },
    { weaponId: 26374, special: true, ruby: [6, 22, 110], diamond: [10, 126], guaranteed: true },
  ])('gives $weaponId (special $special) its bolt effects', ({ weaponId, special, ruby, diamond, guaranteed }) => {
    const extra = guaranteed ? { guaranteedOnAccurateHit: true } : {};
    expect(select(weaponId, special, RUBY)).toMatchObject({
      hit: {
        proc: { kind: 'rubyBolt', chancePercent: ruby[0], targetHpPercent: ruby[1], damageCap: ruby[2], ...extra },
      },
    });
    expect(select(weaponId, special, DIAMOND_DRAGON)).toMatchObject({
      hit: { proc: { kind: 'diamondBolt', chancePercent: diamond[0], maxHitPercent: diamond[1], ...extra } },
    });
    const proc = select(weaponId, special, RUBY);
    expect(proc?.kind === 'singleHit' && proc.hit.proc?.guaranteedOnAccurateHit).toBe(guaranteed ? true : undefined);
  });

  it.each([11785, 26374])('doubles the attack roll of %i on its special, and only the attack roll', (weaponId) => {
    const ordinary = compileRanged(select(weaponId, false, RUBY));
    const special = compileRanged(select(weaponId, true, RUBY));
    const attackRoll = ordinary.diagnostics?.baseAttackRoll ?? 0;
    const defenceRoll = ordinary.diagnostics?.baseDefenceRoll ?? 0;

    expect(select(weaponId, true, RUBY)).toMatchObject({
      maxHit: { kind: 'base' },
      hit: { accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] } },
    });
    expect(chanceOf(special.hits[0].accuracy)).toBe(hitChance(attackRoll * 2, defenceRoll));
    expect(chanceOf(ordinary.hits[0].accuracy)).toBe(hitChance(attackRoll, defenceRoll));
    expect(special.hits[0].damage).toEqual(ordinary.hits[0].damage);
  });

  it.each([
    // 22% of current HP, capped at 110, against 20% capped at 100.
    { weaponId: 26374, targetCurrentHp: 300, damage: 66 },
    { weaponId: 26374, targetCurrentHp: 1_200, damage: 110 },
    { weaponId: 11785, targetCurrentHp: 300, damage: 60 },
    { weaponId: 11785, targetCurrentHp: 1_200, damage: 100 },
  ])('makes a $weaponId ruby proc deal $damage at $targetCurrentHp HP', ({ weaponId, targetCurrentHp, damage }) => {
    expect(compileRanged(select(weaponId, false, RUBY, targetCurrentHp)).hits[0].proc).toEqual({
      kind: 'fixedDamage',
      chance: 0.06,
      damage,
      selfDamageRatio: { numerator: 1, denominator: 10 },
    });
  });

  it('raises a diamond proc to 126% of the max hit, floored, for the Zaryte crossbow only', () => {
    const zaryte = compileRanged(select(26374, true, DIAMOND_DRAGON));
    const armadyl = compileRanged(select(11785, true, DIAMOND_DRAGON));
    const maxHit = zaryte.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit).toBeGreaterThan(0);
    expect(zaryte.hits[0].proc).toEqual({
      kind: 'uniformDamage',
      chance: 0.1,
      minimumInclusive: 0,
      maximumInclusive: Math.floor((maxHit * 126) / 100),
      guaranteedOnAccurateHit: true,
    });
    expect(armadyl.hits[0].proc).toMatchObject({ chance: 0.2, maximumInclusive: Math.floor((maxHit * 115) / 100) });
  });

  it('gives a special with unenchanted bolts no proc', () => {
    const plain = selectPlayerAttackProfile({
      weaponId: 26374,
      formulaStyle: 'ranged',
      targetSize: 1,
      isSpecialAttack: true,
      resources: { kind: 'ammo', source: 'equipped', ammoId: 9144 },
    });
    expect(plain).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  describe('Tonalztics of Ralos', () => {
    const THREE_QUARTERS = { numerator: 3, denominator: 4 };
    const throwProfile = (weaponId: number, isSpecialAttack: boolean) =>
      selectPlayerAttackProfile({
        weaponId,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack,
        resources: { kind: 'none', source: 'none' },
      });

    it('throws the charged glaive for two independent 0-75% rolls', () => {
      const [weaponId, hits] = [28922, 2];
      expect(throwProfile(weaponId, false)).toEqual({
        kind: 'independentMultiHit',
        maxHit: { kind: 'base' },
        accuracy: { kind: 'standard' },
        maximumFractions: Array(hits).fill(THREE_QUARTERS),
        maximumRounding: 'ceiling',
      });
      const plan = compileRanged(throwProfile(weaponId, false));
      const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
      expect(maxHit).toBeGreaterThan(3);
      expect(plan.hits.map((hit) => hit.damage)).toEqual(
        Array(hits).fill({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: Math.ceil((maxHit * 3) / 4) }),
      );
      expect(plan.hits.map((hit) => hit.accuracy)).toEqual(Array(hits).fill(plan.hits[0].accuracy));
    });

    it('gives Division +50% accuracy and the drain between hits', () => {
      expect(throwProfile(28922, true)).toMatchObject({
        kind: 'independentMultiHit',
        maxHit: { kind: 'base' },
        maximumRounding: 'ceiling',
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 3, denominator: 2 }] },
        defenceDrainBetweenHits: { targetMagicLevelRatio: { numerator: 1, denominator: 8 } },
      });
    });

    it("rolls the charged Division's second hit against the Defence an accurate first hit drained", () => {
      const plan = compileRanged(throwProfile(28922, true));
      // TARGET: Defence 80, Magic 80, so one drain takes floor(80 / 8) = 10 Defence.
      const drained = compileRanged(throwProfile(28922, true), {
        ...TARGET,
        levels: { ...TARGET.levels, defence: 70 },
      });
      const first = chanceOf(plan.hits[0].accuracy);

      expect(plan.hits[1].accuracy).toEqual({
        kind: 'rollByDrainingPriorCount',
        priorHitIndices: [0],
        chances: [first, chanceOf(drained.hits[0].accuracy)],
      });
      expect(chanceOf(drained.hits[0].accuracy)).toBeGreaterThan(first);
      // +50% on the attack roll: the plain throw's roll is lower.
      const ordinary = compileRanged(throwProfile(28922, false));
      expect(first).toBe(
        hitChance(
          Math.floor(((ordinary.diagnostics?.baseAttackRoll ?? 0) * 3) / 2),
          plan.diagnostics?.baseDefenceRoll ?? 0,
        ),
      );
    });

    it('never drains Defence below a target floor in the second roll', () => {
      const floored = { ...TARGET, defenceDrainFloor: 80 };
      const plan = compileRanged(throwProfile(28922, true), floored);
      const first = chanceOf(plan.hits[0].accuracy);
      expect(plan.hits[1].accuracy).toEqual({
        kind: 'rollByDrainingPriorCount',
        priorHitIndices: [0],
        chances: [first, first],
      });
    });

    it('rolls every hit against light ranged defence', () => {
      expect(getRangedDefenceType(28922)).toBe('light');
    });

    it.each([
      // /w/Tonalztics_of_Ralos: speed 7, range 7 (charged); Rapid -1, Longrange +2.
      { weaponId: 28922, baseRange: 7, speeds: [7, 6, 7], ranges: [7, 7, 9] },
    ])('times $weaponId at $speeds ticks and reaches $ranges tiles', ({ weaponId, baseRange, speeds, ranges }) => {
      const params = [0, 1, 2].map((style) => getEffectiveCombatParams(7, baseRange, weaponId, style));
      expect(params.map((param) => param.attackSpeed)).toEqual(speeds);
      expect(params.map((param) => param.attackRange)).toEqual(ranges);
    });
  });
});

describe('bone daggers, the crimson kisten and the twin weapons', () => {
  const level = { current: 99, max: 99 };
  const planFor = (
    weaponId: number,
    formulaStyle: 'melee_stab' | 'melee_slash' | 'melee_crush',
    isSpecialAttack: boolean,
    meleeStrength: number,
    target: { readonly lastDamagedBy?: string } = {},
  ): ReadyPlayerAttackPlan => {
    const plan = planFirstPartyPlayerAttack({
      player: {
        id: 'player',
        stats: {
          attack: level,
          strength: level,
          defence: level,
          ranged: level,
          magic: level,
          prayer: level,
          hitpoints: level,
          agility: level,
        },
        equipment: { weapon: weaponId },
        equipmentStats: { ...createEmptyStats(), attackStab: 5, attackSlash: 72, attackCrush: 80, meleeStrength },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 1,
        combatTimers: createDefaultTimers(),
      },
      target: {
        size: 1,
        npcTypeId: 1,
        formulaStats: { levels: TARGET.levels, offensive: TARGET.offensive, defensive: TARGET.defensive },
        ...target,
      },
      formulaStyle,
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 4,
      delivery: { style: 'melee', attackKind: formulaStyle, impactDelayTicks: 1 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    return plan;
  };

  // /w/Bone_dagger: Backstab "will never miss as long as the target has not been damaged previously
  // or you weren't the last one to damage the target".
  it.each([
    8872, 8874, 8876, 8878,
  ])('guarantees bone dagger %i Backstab unless the player damaged the target last', (id) => {
    expect(planFor(id, 'melee_stab', true, 4).hits[0].accuracy).toEqual({ kind: 'guaranteed' });
    expect(planFor(id, 'melee_stab', true, 4, { lastDamagedBy: 'npc-1' }).hits[0].accuracy).toEqual({
      kind: 'guaranteed',
    });
    expect(planFor(id, 'melee_stab', true, 4, { lastDamagedBy: 'player' }).hits[0].accuracy.kind).toBe('roll');
    expect(
      selectPlayerAttackProfile({
        weaponId: id,
        targetSize: 1,
        isSpecialAttack: true,
        targetLastDamagedByPlayer: true,
      }),
    ).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  // /w/Crimson_kisten: four accuracy rolls, 70-110% of the max hit on one, +20% per further roll.
  it('bands Brutal Swing by how many of its four crush rolls land', () => {
    const plan = planFor(33631, 'melee_crush', true, 56);
    const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit).toBe(plan.diagnostics?.baseMaxHit);
    const band = (low: number, high: number) => ({
      minimumInclusive: Math.floor((maxHit * low) / 100),
      maximumInclusive: Math.floor((maxHit * high) / 100),
    });
    expect(plan.branchSelection?.selection).toBe('accurateCount');
    expect(plan.branchSelection?.attempts.map((attempt) => attempt.total)).toEqual([
      band(70, 110),
      band(90, 130),
      band(110, 150),
      band(130, 170),
    ]);
    const chance = plan.branchSelection?.attempts[0].chance ?? 0;
    expect(chance).toBeGreaterThan(0);
    expect(plan.branchSelection?.attempts.every((attempt) => attempt.chance === chance)).toBe(true);
    expect(plan.hits).toHaveLength(1);
  });

  // /w/Sulphur_blades: two independently rolled hits, the max hit split with an odd point rounded up
  // on one half and down on the other. The other three are the wiki's DPS calculator's.
  it.each([
    ['sulphur blades', 29084, 'melee_slash'],
    ["Torag's hammers", 4747, 'melee_crush'],
    ['glacial temotli', 29889, 'melee_crush'],
    ['earthbound tecpatl', 30957, 'melee_slash'],
  ] as const)('splits the max hit of the %s into a floored and a ceiled half, each rolling its own accuracy', (_name, weaponId, formulaStyle) => {
    // An odd max hit, 23: 99 Strength on an aggressive style and +70 strength.
    const plan = planFor(weaponId, formulaStyle, false, 70);
    const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit % 2).toBe(1);
    expect(plan.hits.map((hit) => [hit.gate, hit.accuracy.kind, hit.damage, hit.impactDelayTicks])).toEqual([
      [{ kind: 'always' }, 'roll', { kind: 'uniform', minimumInclusive: 0, maximumInclusive: (maxHit - 1) / 2 }, 1],
      [{ kind: 'always' }, 'roll', { kind: 'uniform', minimumInclusive: 0, maximumInclusive: (maxHit + 1) / 2 }, 1],
    ]);
  });
});

describe('Colossal blade', () => {
  const swing = { weaponId: 27021, formulaStyle: 'melee_slash', isSpecialAttack: false } as const;
  const maxHit = (
    selection: Partial<Parameters<typeof selectPlayerAttackProfile>[0]> & { readonly targetSize: number },
  ) => {
    const profile = selectPlayerAttackProfile({ ...swing, ...selection });
    if (profile === null) throw new TypeError('Expected the swing to have a profile');
    return compile(profile).diagnostics?.profileMaxHit ?? 0;
  };
  const ordinary = compile(ORDINARY_ATTACK_PROFILE).diagnostics?.profileMaxHit ?? 0;

  it.each([
    [1, 2],
    [2, 4],
    [3, 6],
    [4, 8],
    [5, 10],
    [7, 10],
  ])('adds 2 per tile of a size %i target to the max hit, which is %i', (targetSize, bonus) => {
    expect(maxHit({ targetSize })).toBe(ordinary + bonus);
  });

  it('adds it after the Slayer helmet, and to no spell cast with the blade in hand', () => {
    const onTask = { targetSize: 5, headId: 11864, targetSlayerTaskEligible: true };
    expect(maxHit(onTask)).toBe(Math.floor((ordinary * 7) / 6) + 10);
    const cast = {
      formulaStyle: 'magic',
      resources: { kind: 'spell', source: 'none', spellId: 'Fire Surge' },
    } as const;
    expect(selectPlayerAttackProfile({ ...swing, ...cast, targetSize: 5 })).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});

describe('Dawnbringer', () => {
  const level = { current: 99, max: 99 };
  const planAt = (input: {
    readonly isSpecialAttack: boolean;
    readonly magic: number;
    readonly magicDamage?: number;
  }): ReadyPlayerAttackPlan => {
    const plan = planFirstPartyPlayerAttack({
      player: {
        stats: {
          attack: level,
          strength: level,
          defence: level,
          ranged: level,
          magic: { current: input.magic, max: 99 },
          prayer: level,
          hitpoints: level,
          agility: level,
        },
        equipment: { weapon: 22516 },
        equipmentStats: { ...createEmptyStats(), attackMagic: 25, magicDamage: input.magicDamage ?? 0 },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 0,
        combatTimers: createDefaultTimers(),
      },
      target: {
        size: 1,
        npcTypeId: 1,
        formulaStats: { levels: TARGET.levels, offensive: TARGET.offensive, defensive: TARGET.defensive },
      },
      formulaStyle: 'magic',
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 4,
      delivery: { style: 'magic', attackKind: 'magic_fire', impactDelayTicks: 1 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: input.isSpecialAttack,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    return plan;
  };

  it.each([
    // /w/Dawnbringer § Maximum hit: floor((floor(Magic / 3) - 2) / 2), at least 2.
    { magic: 99, maxHit: 15 },
    { magic: 75, maxHit: 11 },
    { magic: 12, maxHit: 2 },
    { magic: 0, maxHit: 2 },
  ])('casts its built-in spell for $maxHit at $magic Magic, never missing', ({ magic, maxHit }) => {
    const plan = planAt({ isSpecialAttack: false, magic });
    expect(plan.diagnostics?.profileMaxHit).toBe(maxHit);
    expect(plan.hits[0]?.accuracy).toEqual({ kind: 'guaranteed' });
  });

  // The wiki's DPS calculator: 31 at 99 Magic takes the bonus whole, and the result is halved.
  it.each([
    { magic: 99, magicDamage: 4, maxHit: 16 },
    { magic: 99, magicDamage: 13, maxHit: 17 },
    { magic: 104, magicDamage: 1, maxHit: 16 },
    { magic: 84, magicDamage: 9, maxHit: 14 },
  ])('adds $magicDamage% magic damage at $magic Magic before halving, for $maxHit', ({ maxHit, ...input }) => {
    expect(planAt({ isSpecialAttack: false, ...input }).diagnostics?.profileMaxHit).toBe(maxHit);
  });

  // The Cursed amulet of magic's -80%, read from the same calculator.
  it.each([1, 44, 75])('keeps its least 2 under a magic damage penalty at %i Magic', (magic) => {
    expect(planAt({ isSpecialAttack: false, magic, magicDamage: -80 }).diagnostics?.profileMaxHit).toBe(2);
  });

  // The wiki's DPS calculator: 54 of 54 spells cast by hand with it deal half, rolling accuracy as usual.
  it('halves a spell cast by hand with it, with no least damage and the usual accuracy roll', () => {
    const cast = (weaponId: number) =>
      selectPlayerAttackProfile({
        weaponId,
        targetSize: 1,
        isSpecialAttack: false,
        formulaStyle: 'magic',
        resources: { kind: 'spell', source: 'none', spellId: 'Ice Barrage' },
      });
    expect(cast(22516)).toMatchObject({
      maxHit: { kind: 'staged', stages: [{ numerator: 1, denominator: 2 }] },
      hit: { accuracy: { kind: 'standard' } },
    });
    expect(cast(22516)).not.toHaveProperty('maxHit.minimum');
    expect(cast(12899)).toMatchObject({ maxHit: { kind: 'base' } });
  });

  it('Pulsate always lands 75-150, whatever the Magic level', () => {
    for (const magic of [1, 99]) {
      const plan = planAt({ isSpecialAttack: true, magic });
      expect(plan.hits).toHaveLength(1);
      expect(plan.hits[0]).toMatchObject({
        accuracy: { kind: 'guaranteed' },
        damage: { kind: 'uniform', minimumInclusive: 75, maximumInclusive: 150 },
      });
    }
  });
});

describe('the Voidwaker special against a weakness to one style', () => {
  // The Fremennik warband. The wiki's DPS calculator matches the weakness by the melee style, not the magic damage.
  it.each([
    { weakness: 'melee', fixed: true },
    { weakness: 'magic', fixed: false },
  ] as const)('is always its maximum: $fixed into a $weakness weakness', ({ weakness, fixed }) => {
    const plan = planFirstPartyPlayerAttack({
      player: {
        stats: createDefaultStats(),
        equipment: { weapon: 27690 },
        equipmentStats: { ...createEmptyStats(), attackSlash: 80, meleeStrength: 80 },
        activePrayer: null,
        boostPrayers: [],
        selectedAttackStyleIndex: 0,
        combatTimers: createDefaultTimers(),
      },
      target: { size: 1, npcTypeId: 1, formulaStats: { ...TARGET, alwaysMaximumPlayerHitStyles: [weakness] } },
      formulaStyle: 'melee_slash',
      resources: { kind: 'none', source: 'none' },
      attackSpeedTicks: 4,
      delivery: { style: 'magic', attackKind: 'magic_fire', impactDelayTicks: 1 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: true,
      standardAccuracyMode: 'single_roll',
    });
    if (plan?.kind !== 'ready') throw new TypeError('Expected a ready plan');
    expect(plan.hits[0].damage.kind).toBe(fixed ? 'fixed' : 'uniform');
  });
});

describe("the Fractured Archive's weapons", () => {
  const OBLIGATOR = 34715;
  const ASCENSION_CROSSBOWS = 34681;
  const thrust = (weaponId: number, overrides: Record<string, unknown> = {}) =>
    selectPlayerAttackProfile({
      weaponId,
      formulaStyle: 'melee_crush',
      targetSize: 1,
      isSpecialAttack: false,
      weaponMotion: 'thrust',
      ...overrides,
    });

  // /w/Obligator (rev 15416856): two rolls at least, one more for each of stab and slash defence above
  // crush, and +20%/+40% when two or three tiles of a large target lie in the 3x1 range.
  it.each([
    { defence: { stab: 0, slash: 0, crush: 0 }, rolls: 2 },
    { defence: { stab: 50, slash: 0, crush: 10 }, rolls: 3 },
    { defence: { stab: 50, slash: 20, crush: 10 }, rolls: 4 },
  ])('rolls the charged Thrust $rolls times against $defence', ({ defence, rolls }) => {
    expect(thrust(OBLIGATOR, { targetMeleeDefence: defence })).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: { accuracy: { kind: 'standard' }, damage: { kind: 'highestOfUniformToMaxHit', rolls } },
    });
  });

  // The count is the target's tiles in the 3x1 range, not its size: a 5x5 with one tile there gets none.
  it.each([
    { targetSize: 1, obligatorRangeTiles: 1, stages: undefined },
    { targetSize: 5, obligatorRangeTiles: 1, stages: undefined },
    { targetSize: 5, obligatorRangeTiles: undefined, stages: undefined },
    { targetSize: 2, obligatorRangeTiles: 2, stages: [{ numerator: 6, denominator: 5 }] },
    { targetSize: 3, obligatorRangeTiles: 3, stages: [{ numerator: 7, denominator: 5 }] },
  ])('raises the charged Thrust against a size-$targetSize target with $obligatorRangeTiles tiles in range', ({
    targetSize,
    obligatorRangeTiles,
    stages,
  }) => {
    expect(thrust(OBLIGATOR, { targetSize, obligatorRangeTiles })).toMatchObject({
      maxHit: stages === undefined ? { kind: 'base' } : { kind: 'staged', stages },
    });
  });

  it('keeps Smash an ordinary single roll', () => {
    const ordinary = { kind: 'singleHit', maxHit: { kind: 'base' }, hit: { damage: { kind: 'uniformToMaxHit' } } };
    expect(thrust(OBLIGATOR, { weaponMotion: 'smash', targetSize: 3 })).toMatchObject(ordinary);
  });

  // /w/Diamond_ascension_bolts_(e) (rev 15417605): "a 5% chance", the crossbows' halved 10%.
  it('halves the diamond ascension bolts (e) effect chance on the ascension crossbows', () => {
    expect(
      selectPlayerAttackProfile({
        weaponId: ASCENSION_CROSSBOWS,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: false,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 34696 },
      }),
    ).toMatchObject({ hit: { proc: { kind: 'diamondBolt', chancePercent: 5, maxHitPercent: 115 } } });
  });
});

const NO_PRAYER = { attack: 1, strength: 1, defence: 1, ranged: 1, rangedStrength: 1, magic: 1, magicDamage: 1 };

describe('Webweaver bow profiles', () => {
  it('plans Swarm as four doubled-accuracy hits up to 40% of the max hit, rounded up, three of them a tick later', () => {
    const swarm = (encounterDamageRoll?: boolean) =>
      selectPlayerAttackProfile({
        weaponId: 27655,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: true,
        resources: { kind: 'none', source: 'none' },
        ...(encounterDamageRoll === undefined ? {} : { encounterDamageRoll }),
      });
    const doubled = { kind: 'standard', attackRollStages: [{ numerator: 2, denominator: 1 }] };
    // "each dealing up to 40%, rounded up, of the player's max hit" (/w/Webweaver_bow § Special attack).
    const capped = {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'floor' },
      maximum: { ratio: { numerator: 2, denominator: 5 }, rounding: 'ceiling' },
    };
    const hits = (damage: object) => [
      { accuracy: doubled, damage },
      { impactDelayOffsetTicks: 1, accuracy: doubled, damage },
      { impactDelayOffsetTicks: 1, accuracy: doubled, damage },
      { impactDelayOffsetTicks: 1, accuracy: doubled, damage },
    ];
    const profile = swarm();
    expect(profile).toEqual({ kind: 'independentHits', maxHit: { kind: 'base' }, hits: hits(capped) });
    expect(swarm(false)).toEqual(profile);
    // An encounter's own damage roll replaces the cap: each hit rolls to the full max hit.
    expect(swarm(true)).toEqual({
      kind: 'independentHits',
      maxHit: { kind: 'base' },
      hits: hits({ kind: 'uniformToMaxHit' }),
    });
    if (profile === null) throw new TypeError('Expected a profile');
    const plan = planPlayerAttack({
      attacker: { ...ATTACKER, stance: 'Accurate' },
      target: TARGET,
      formulaStyle: 'ranged',
      equipmentStats: { ...createEmptyStats(), attackRanged: 85, rangedStrength: 65 },
      prayerMultipliers: NO_PRAYER,
      attackSpeedTicks: 4,
      delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 2 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'standard',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
    expect(plan.hits.map((hit) => hit.impactDelayTicks)).toEqual([2, 3, 3, 3]);
    const maxHit = plan.diagnostics?.profileMaxHit ?? 0;
    expect(maxHit).toBeGreaterThan(0);
    for (const hit of plan.hits) {
      expect(hit.damage).toEqual({
        kind: 'uniform',
        minimumInclusive: 0,
        maximumInclusive: Math.ceil((maxHit * 2) / 5),
      });
    }
  });
});

describe('Snapshot profile', () => {
  // /w/Magic_shortbow § Special attack (rev 15183117): floor(0.5 + (level + 10) × (ammo strength + 64) / 640).
  it.each([
    { ranged: 112, ammoRangedStrength: 55, maxHit: 23 },
    { ranged: 112, ammoRangedStrength: 49, maxHit: 22 },
    { ranged: 50, ammoRangedStrength: 49, maxHit: 11 },
  ])('hits twice up to $maxHit at $ranged Ranged with +$ammoRangedStrength arrows, whatever else is worn', ({
    ranged,
    ammoRangedStrength,
    maxHit,
  }) => {
    const planWith = (headId: number | undefined, rangedStrength: number, prayer: number) => {
      const profile = selectPlayerAttackProfile({
        weaponId: 12788,
        headId,
        targetSlayerTaskEligible: true,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack: true,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 21326 },
      });
      if (profile === null) throw new TypeError('Expected a profile');
      const plan = planPlayerAttack({
        attacker: { ...ATTACKER, levels: { ...ATTACKER.levels, ranged }, stance: 'Accurate' },
        target: TARGET,
        formulaStyle: 'ranged',
        equipmentStats: { ...createEmptyStats(), attackRanged: 75, rangedStrength },
        ammoRangedStrength,
        prayerMultipliers: { ...NO_PRAYER, rangedStrength: prayer },
        attackSpeedTicks: 3,
        delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 3 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        profile,
        rangedDefenceType: 'standard',
      });
      if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
      return { profile, plan };
    };
    // 11865 is the Slayer helmet (i): accuracy, not damage.
    for (const [headId, strength, prayer] of [
      [undefined, ammoRangedStrength, 1],
      [11865, ammoRangedStrength + 40, 1.23],
    ] as const) {
      const { plan } = planWith(headId, strength, prayer);
      expect(plan.hits.map((hit) => hit.damage)).toEqual(
        Array(2).fill({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: maxHit }),
      );
      expect(plan.hits.map((hit) => hit.impactDelayTicks)).toEqual([3, 3]);
    }
    const stages = (headId: number | undefined) => {
      const { profile } = planWith(headId, 0, 1);
      return profile.kind === 'independentHits' ? profile.hits.map((hit) => hit.accuracy) : [];
    };
    const snapshot = { numerator: 10, denominator: 7 };
    expect(stages(undefined)).toEqual(Array(2).fill({ kind: 'standard', attackRollStages: [snapshot] }));
    expect(stages(11865)).toEqual(
      Array(2).fill({ kind: 'standard', attackRollStages: [{ numerator: 23, denominator: 20 }, snapshot] }),
    );
  });

  // Void counts for Snapshot's accuracy and not its max hit (/w/Magic_shortbow § Special attack, rev 15183117).
  it('takes accuracy but no damage from elite ranged void, which raises both on the ordinary shot', () => {
    const shot = (isSpecialAttack: boolean, voidSet: 'none' | 'elite_ranged') => {
      const profile = selectPlayerAttackProfile({
        weaponId: 12788,
        formulaStyle: 'ranged',
        targetSize: 1,
        isSpecialAttack,
        resources: { kind: 'ammo', source: 'equipped', ammoId: 21326 },
      });
      if (profile === null) throw new TypeError('Expected a profile');
      const plan = planPlayerAttack({
        attacker: { ...ATTACKER, levels: { ...ATTACKER.levels, ranged: 112 }, stance: 'Accurate', voidSet },
        target: TARGET,
        formulaStyle: 'ranged',
        equipmentStats: { ...createEmptyStats(), attackRanged: 75, rangedStrength: 55 },
        ammoRangedStrength: 55,
        prayerMultipliers: NO_PRAYER,
        attackSpeedTicks: 3,
        delivery: { style: 'range', attackKind: 'range_arrow', impactDelayTicks: 3 },
        application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
        profile,
        rangedDefenceType: 'standard',
      });
      if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
      return plan.hits.map(({ accuracy, damage }) => {
        if (accuracy.kind !== 'roll' || damage.kind !== 'uniform') throw new TypeError('Expected a rolled hit');
        return { chance: accuracy.chance, maxHit: damage.maximumInclusive };
      });
    };
    const [plain, plainSecond] = shot(true, 'none');
    const [elite, eliteSecond] = shot(true, 'elite_ranged');
    if (!plain || !plainSecond || !elite || !eliteSecond) throw new TypeError('Expected two arrows');
    expect(elite.chance).toBeGreaterThan(plain.chance);
    expect(eliteSecond.chance).toBeGreaterThan(plainSecond.chance);
    expect([plain, plainSecond, elite, eliteSecond].map(({ maxHit }) => maxHit)).toEqual([23, 23, 23, 23]);

    const [ordinary] = shot(false, 'none');
    const [eliteOrdinary] = shot(false, 'elite_ranged');
    if (!ordinary || !eliteOrdinary) throw new TypeError('Expected an ordinary shot');
    expect(eliteOrdinary.chance).toBeGreaterThan(ordinary.chance);
    expect(eliteOrdinary.maxHit).toBeGreaterThan(ordinary.maxHit);
  });

  it('costs 55% energy, or 50% imbued', () => {
    expect(getSpecialAttackDef(861)?.energyCost).toBe(55);
    expect(getSpecialAttackDef(12788)?.energyCost).toBe(50);
  });
});

describe('Twinflame staff profiles', () => {
  const cast = (weaponId: number, spellId: string) =>
    selectPlayerAttackProfile({
      weaponId,
      formulaStyle: 'magic',
      targetSize: 1,
      isSpecialAttack: false,
      resources: { kind: 'spell', source: 'none', spellId },
    });

  it.each([
    'Fire Bolt',
    'Earth Blast',
    'Water Wave',
  ])('adds the Twinflame staff second spell to %s, for 40% of the first, with no XP', (spellId) => {
    expect(cast(30634, spellId)).toEqual({
      kind: 'priorDamageHits',
      maxHit: { kind: 'base' },
      first: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 11, denominator: 10 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
      followUps: [
        {
          referenceHitIndex: 0,
          fraction: { numerator: 2, denominator: 5 },
          impactDelayOffsetTicks: 1,
          accuracy: 'whenDamagePositive',
          grantsExperience: false,
        },
      ],
    });
  });

  it('gives a Twinflame Strike or Surge only the accuracy, and an Ancient spell nothing', () => {
    const accurate = {
      kind: 'singleHit',
      maxHit: { kind: 'base' },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [{ numerator: 11, denominator: 10 }] },
        damage: { kind: 'uniformToMaxHit' },
      },
    };
    expect(cast(30634, 'Fire Strike')).toEqual(accurate);
    expect(cast(30634, 'Fire Surge')).toEqual(accurate);
    expect(cast(30634, 'Ice Barrage')).toEqual(cast(24422, 'Ice Barrage'));
    expect(cast(24422, 'Fire Wave')).toEqual(ORDINARY_ATTACK_PROFILE);
  });

  it('plans the second spell a tick later, blocked when the first deals nothing', () => {
    const profile = cast(30634, 'Fire Wave');
    if (profile === null) throw new TypeError('Expected a profile');
    const plan = planPlayerAttack({
      attacker: ATTACKER,
      target: TARGET,
      formulaStyle: 'magic',
      equipmentStats: { ...createEmptyStats(), attackMagic: 12 },
      prayerMultipliers: NO_PRAYER,
      attackSpeedTicks: 6,
      delivery: { style: 'magic', attackKind: 'magic_fire', impactDelayTicks: 3 },
      application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
      profile,
      rangedDefenceType: 'standard',
    });
    if (plan.kind !== 'ready') throw new TypeError('Expected a ready plan');
    expect(plan.hits.map((hit) => hit.impactDelayTicks)).toEqual([3, 4]);
    expect(plan.hits[1]).toMatchObject({
      gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
      accuracy: { kind: 'whenDamagePositive' },
      grantsExperience: false,
      appliedDamage: true,
    });
  });

  it("puts the Sanguinesti staff's leech in its built-in spell's plan, not a spellbook cast's", () => {
    const builtIn = (weaponId: number) =>
      selectPlayerAttackProfile({ weaponId, formulaStyle: 'magic', targetSize: 1, isSpecialAttack: false });
    const leech = { chance: 0.2, damage: 8 };
    // 22323 and the holy staff (25731), its combat family.
    expect(builtIn(22323)).toMatchObject({ kind: 'singleHit', hit: { hitBonus: leech } });
    expect(builtIn(25731)).toMatchObject({ kind: 'singleHit', hit: { hitBonus: leech } });
    expect(cast(22323, 'Fire Wave')).toEqual(ORDINARY_ATTACK_PROFILE);
    expect(builtIn(11905)).toEqual(ORDINARY_ATTACK_PROFILE);
  });
});

describe("Zorya's tome", () => {
  const select = (isSpecialAttack: boolean, zoryasFlowActive: boolean) =>
    selectPlayerAttackProfile({
      weaponId: 34725,
      formulaStyle: 'magic',
      targetSize: 1,
      isSpecialAttack,
      resources: { kind: 'none', source: 'none' },
      zoryasFlowActive,
    });

  // /w/Zorya's_tome § Special attack: +150% accuracy and +60% damage, doubled for a special cast while empowered.
  it.each([
    { isSpecialAttack: false, empowered: true, accuracy: [5, 2], damage: [8, 5] },
    { isSpecialAttack: true, empowered: false, accuracy: [5, 2], damage: [8, 5] },
    { isSpecialAttack: true, empowered: true, accuracy: [4, 1], damage: [11, 5] },
  ] as const)('raises accuracy and damage (special $isSpecialAttack, empowered $empowered)', (row) => {
    const ratio = ([numerator, denominator]: readonly [number, number]) => ({ numerator, denominator });
    expect(select(row.isSpecialAttack, row.empowered)).toEqual({
      kind: 'singleHit',
      maxHit: { kind: 'staged', stages: [ratio(row.damage)] },
      hit: {
        accuracy: { kind: 'standard', attackRollStages: [ratio(row.accuracy)] },
        damage: { kind: 'uniformToMaxHit' },
      },
    });
  });

  it('casts as an ordinary powered staff otherwise', () => {
    expect(select(false, false)).toMatchObject({ kind: 'singleHit', maxHit: { kind: 'base' } });
  });
});
