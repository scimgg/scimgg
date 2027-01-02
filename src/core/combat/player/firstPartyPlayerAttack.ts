import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import type { SpellElement } from '../../../data/spellCatalog';
import { type CombatStyle, getWeaponCategory } from '../../../types/attackStyles';
import type { EquipmentStats } from '../../../types/equipmentStats';
import { type NpcActor, npcStatLevel, remainingNpcBindingTicks } from '../../actors/NpcActor';
import type { PlayerActor } from '../../actors/PlayerActor';
import type { EncounterEngineContext, EncounterEngineRules } from '../../encounters/types';
import type { ResolvedAttackResources } from '../attackResources';
import type { CombatFormulaStyle } from '../formulas';
import { isImmuneToPoison } from '../npcPoison';
import type { PlayerAttackDelivery } from '../playerAttackPlanning';
import { scalePlayerAttackMaximum, transformPlayerAttackPlan, withoutHitEffects } from '../playerAttackPlanTransforms';
import type { StandardAccuracyMode } from '../playerAttackProfiles';
import { projectPlayerAttack, projectPlayerAttackRolls } from '../playerAttackProjection';
import { resolvePlayerAttack } from '../playerAttackResolution';
import { planPlayerAttackFromRuntime } from '../playerAttackRuntime';
import type {
  BoltEffect,
  FloorRatio,
  PlayerAttackPlan,
  PlayerDamageApplication,
  ReadyPlayerAttackPlan,
} from '../playerAttackTypes';
import { getPoweredStaffBaseMaxHit } from '../poweredStaffData';
import { bloodMoonSpeedupChance, hasBloodMoonSet } from './bloodMoonSet';
import { obligatorMotion } from './obligator';
import { selectPlayerAttackProfile } from './playerAttackProfileSelection';
import type { ScytheMaximumFractions } from './scythe';
import { soulreaperStackCount, soulreaperStrengthBonusPercent } from './soulreaper';
import { getSpecialAttackDef } from './specialAttacks/registry';
import { isZoryasFlowAttack } from './zoryasFlow';

export type FirstPartyPlayerAttackInput = {
  readonly player: Readonly<
    Pick<
      PlayerActor,
      | 'stats'
      | 'equipment'
      | 'equipmentStats'
      | 'activePrayer'
      | 'boostPrayers'
      | 'selectedAttackStyleIndex'
      | 'combatTimers'
    >
  > &
    Readonly<Partial<Pick<PlayerActor, 'id' | 'vitals' | 'soulreaper' | 'zoryasFlow'>>>;
  readonly target: Readonly<Pick<NpcActor, 'size' | 'npcTypeId' | 'formulaStats' | 'debuffs'>> &
    Readonly<
      Partial<
        Pick<NpcActor, 'id' | 'vitals' | 'defenceDrainFloor' | 'lastDamagedBy' | 'incomingHitCap' | 'indefinitelyBound'>
      >
    >;
  readonly formulaStyle: CombatFormulaStyle;
  readonly resources: ResolvedAttackResources;
  readonly attackSpeedTicks: number;
  readonly delivery: PlayerAttackDelivery;
  readonly application: PlayerDamageApplication;
  readonly manualCast: boolean;
  readonly isSpecialAttack: boolean;
  readonly standardAccuracyMode: StandardAccuracyMode;
  readonly encounterRules?: EncounterEngineRules;
  readonly encounterContext?: EncounterEngineContext;
  readonly lookupItemStats?: (itemId: number) => EquipmentStats | null;
  /** Chebyshev tiles from the player to the target's nearest tile, for distance-scaled accuracy. */
  readonly targetDistance?: number;
  /** The target's tiles in the Obligator Thrust's 3x1 range (`obligatorRangeTiles`); absent is none. */
  readonly obligatorRangeTiles?: number;
};

export type FirstPartyPlayerAttackResult = {
  readonly hits: readonly {
    readonly damage: number;
    /**
     * The highest `damage` this hit's own roll could give, for the max-hit splat
     * (`AttackResolution.maxDamage`). Absent when a bolt effect or hit bonus changed the damage: no
     * evidence says what such a hit's maximum is.
     */
    readonly maxDamage?: number;
    readonly accurate: boolean;
    readonly style: PlayerAttackDelivery['style'];
    readonly attackKind: PlayerAttackDelivery['attackKind'];
    readonly impactDelayTicks: number;
    readonly procActivated?: true;
    /** The enchanted bolt effect that activated, for its cue and what it does at launch. */
    readonly boltEffect?: BoltEffect;
    readonly procSelfDamageRatio?: {
      readonly numerator: number;
      readonly denominator: number;
    };
    /** `false` for a hit that grants no combat experience (the Twinflame staff's second spell). */
    readonly grantsExperience?: false;
    /** `damage` is already damage dealt: the swing's multipliers do not scale it again. */
    readonly appliedDamage?: true;
  }[];
  readonly expectedHit: number;
  /** The plan's {@link ReadyPlayerAttackPlan.forcedMiss}: `hits` hold what was rolled, and none of it lands. */
  readonly forcedMiss: boolean;
  readonly selectedBranchIndex: number | null;
};

export interface FirstPartyPlayerAttackOptions {
  readonly consumeGuaranteedMaximum?: boolean;
  /** Whether the whole cast is guaranteed its maximum, asked only once the attack on this target is known to go ahead. */
  readonly guaranteedMaximum?: () => boolean;
  /** Lowers the max hit before any guaranteed-maximum or minimum-hit rule applies to it. */
  readonly maximumHitScale?: FloorRatio;
  readonly scytheMaximumFractions?: ScytheMaximumFractions;
  readonly shieldBashDoubled?: boolean;
}

export type FirstPartyPlayerAttackProjectionSummary = {
  readonly dps: number;
  readonly maxHit: number;
  readonly accuracy: number;
  readonly style: CombatFormulaStyle;
  /** Ticks between attacks on average: a fraction where a proc can shorten the next one (Blood Moon). */
  readonly attackSpeedTicks: number;
  readonly attackIntervalSeconds: number;
  readonly expectedRolledDamagePerAttack: number;
  readonly expectedAppliedDamagePerAttack: number;
  readonly maximumRolledDamagePerAttack: number;
  readonly maximumAppliedDamagePerAttack: number;
  readonly outgoingDamageMultiplier: number;
  readonly specialAttackDamageMultiplier: number;
  readonly baseAttackRoll: number | null;
  readonly baseDefenceRoll: number | null;
  readonly baseMaxHit: number | null;
  readonly profileMaxHit: number | null;
  /**
   * The target's elemental weakness, and whether this attack applies it. Absent when the target has
   * none, and in projections recorded before it existed.
   */
  readonly elementalWeakness?: {
    readonly element: SpellElement;
    readonly percent: number;
    readonly applied: boolean;
  };
  readonly hits: readonly {
    readonly planIndex: number;
    readonly accuracyProbability: number;
    readonly gateProbability: number;
    readonly expectedRolledDamage: number;
    readonly expectedAppliedDamage: number;
    readonly maximumRolledDamage: number;
    readonly maximumAppliedDamage: number;
    /**
     * The chance per attack that the hit's effect activates, accuracy included: a bolt effect's
     * roll (more with Evoke's), or the Sanguinesti staff's leech on one accurate cast in five. An
     * opal or pearl bolt's counts its misses too.
     */
    readonly procChance: number;
  }[];
};

export function projectFirstPartyPlayerAttack(
  input: FirstPartyPlayerAttackInput,
): FirstPartyPlayerAttackProjectionSummary | null {
  const plan = planFirstPartyPlayerAttack(input, { consumeGuaranteedMaximum: false });
  if (plan === null || plan.kind === 'unsupported') return null;
  const projection = projectPlayerAttack(plan);
  const speedup =
    !input.manualCast && hasBloodMoonSet(input.player.equipment) ? bloodMoonSpeedupChance(projection.hits) : 0;
  const attackSpeedTicks = plan.attackSpeedTicks - speedup;
  const weakness = input.target.formulaStats?.elementalWeakness;
  return {
    dps: projection.appliedDamagePerSecond * (plan.attackSpeedTicks / attackSpeedTicks),
    maxHit: projection.maximumAppliedDamagePerAttack,
    accuracy: projection.hits[0].accuracyProbability,
    style: input.formulaStyle,
    attackSpeedTicks,
    attackIntervalSeconds: attackSpeedTicks * 0.6,
    expectedRolledDamagePerAttack: projection.expectedRolledDamagePerAttack,
    expectedAppliedDamagePerAttack: projection.expectedAppliedDamagePerAttack,
    maximumRolledDamagePerAttack: projection.maximumRolledDamagePerAttack,
    maximumAppliedDamagePerAttack: projection.maximumAppliedDamagePerAttack,
    outgoingDamageMultiplier: plan.application.outgoingDamageMultiplier,
    specialAttackDamageMultiplier: plan.application.specialAttackDamageMultiplier,
    baseAttackRoll: plan.diagnostics?.baseAttackRoll ?? null,
    baseDefenceRoll: plan.diagnostics?.baseDefenceRoll ?? null,
    baseMaxHit: plan.diagnostics?.baseMaxHit ?? null,
    profileMaxHit: plan.diagnostics?.profileMaxHit ?? null,
    ...(weakness === undefined
      ? {}
      : {
          elementalWeakness: {
            element: weakness.element,
            percent: weakness.percent,
            applied: plan.diagnostics?.elementalWeaknessPercent !== undefined,
          },
        }),
    hits: projection.hits.map((hit) => ({
      planIndex: hit.planIndex,
      accuracyProbability: hit.accuracyProbability,
      gateProbability: hit.gateProbability,
      expectedRolledDamage: hit.expectedRolledDamage,
      expectedAppliedDamage: hit.expectedAppliedDamage,
      maximumRolledDamage: hit.maximumRolledDamage,
      maximumAppliedDamage: hit.maximumAppliedDamage,
      procChance: hit.procProbability,
    })),
  };
}

export function planFirstPartyPlayerAttack(
  input: FirstPartyPlayerAttackInput,
  {
    consumeGuaranteedMaximum = true,
    guaranteedMaximum: guaranteedMaximumForCast,
    maximumHitScale,
    scytheMaximumFractions,
    shieldBashDoubled,
  }: FirstPartyPlayerAttackOptions = {},
): PlayerAttackPlan | null {
  const encounterContext = input.encounterContext;
  // The encounter's per-attack rules name the swing by its style, target and spell; a target with no id has none.
  const attack =
    input.target.id === undefined
      ? undefined
      : {
          style: input.delivery.style,
          targetId: input.target.id,
          ...(input.resources.kind === 'spell' ? { spellId: input.resources.spellId } : {}),
        };
  const damageRoll =
    attack === undefined || encounterContext === undefined
      ? null
      : (input.encounterRules?.playerDamageRoll?.(attack, encounterContext) ?? null);
  const profile = selectPlayerAttackProfile({
    encounterDamageRoll: damageRoll !== null,
    weaponId: input.player.equipment.weapon,
    headId: input.player.equipment.head,
    bodyId: input.player.equipment.body,
    legsId: input.player.equipment.legs,
    amuletId: input.player.equipment.amulet,
    formulaStyle: input.formulaStyle,
    targetSize: input.target.size,
    isSpecialAttack: input.isSpecialAttack,
    resources: input.resources,
    targetAttributes: input.target.formulaStats?.attributes,
    // The level a drain leaves, for the Twisted bow. The wiki says only "the target's Magic level" (/w/Twisted_bow, rev
    // 15385385) and no capture has a shot after a drain; the wiki's DPS calculator reads the drained level
    // (compared as a black box, 1 January 2027).
    targetMagicLevel: npcStatLevel(input.target, 'magic'),
    targetMagicAttackBonus: input.target.formulaStats?.offensive.magic,
    // Policy: the level a drain leaves for sapphire bolts too, as we have no source on a drained target.
    targetRangedLevel: npcStatLevel(input.target, 'ranged'),
    targetImmuneToPoison: isImmuneToPoison(input.target),
    targetCurrentHp: input.target.vitals?.hp,
    targetMaxHp: input.target.vitals?.maxHp,
    raid: input.encounterRules?.raid,
    disabledBoltEffects: input.encounterRules?.disabledBoltEffects,
    playerCurrentHp: input.player.vitals?.hp ?? input.player.stats.hitpoints.current,
    playerRangedLevel: input.player.stats.ranged.current,
    playerMaxHp: input.player.vitals?.maxHp ?? input.player.stats.hitpoints.max,
    playerMissingPrayerPoints: input.player.stats.prayer.max - input.player.stats.prayer.current,
    markOfDarknessActive: input.player.combatTimers.markOfDarknessActiveTicks > 0,
    demonbaneVulnerability: input.target.formulaStats?.demonbaneVulnerability,
    targetSlayerTaskEligible: input.target.formulaStats?.slayerTaskEligible,
    soulreaperStacks: soulreaperStackCount(input.player.soulreaper),
    combatStyle: selectedCombatStyle(input.player),
    targetDistance: input.targetDistance,
    targetLastDamagedByPlayer: input.player.id !== undefined && input.target.lastDamagedBy === input.player.id,
    targetMeleeDefence: input.target.formulaStats?.defensive,
    weaponMotion: obligatorMotion(input.player.equipment.weapon, input.player.selectedAttackStyleIndex),
    obligatorRangeTiles: input.obligatorRangeTiles,
    zoryasFlowActive: isZoryasFlowAttack(input.player.equipment.weapon, input.player.zoryasFlow),
    scytheMaximumFractions,
    shieldBashDoubled,
    // The bind left on the launch tick; without an encounter context the tick is unknown.
    ...(encounterContext === undefined
      ? {}
      : { targetBindingTicks: remainingNpcBindingTicks(input.target, encounterContext.tick) }),
  });
  if (profile === null) return null;

  const meleeStrengthBonusPercent = soulreaperStrengthBonusPercent(
    input.player.equipment.weapon,
    input.player.soulreaper,
    input.isSpecialAttack,
  );
  const special =
    input.isSpecialAttack && input.player.equipment.weapon !== undefined
      ? getSpecialAttackDef(input.player.equipment.weapon)
      : undefined;
  const runtimePlan = planPlayerAttackFromRuntime({
    player: input.player,
    ...(meleeStrengthBonusPercent === 0 ? {} : { meleeStrengthBonusPercent }),
    target: input.target,
    formulaStyle: input.formulaStyle,
    resources: input.resources,
    attackSpeedTicks: input.attackSpeedTicks,
    delivery: input.delivery,
    application: applicationOnTarget(input),
    profile,
    manualCast: input.manualCast,
    raid: input.encounterRules?.raid,
    standardAccuracyMode: input.standardAccuracyMode,
    ...(special?.defenceStyle === undefined ? {} : { defenceStyle: special.defenceStyle }),
    ...(special?.poweredSpellWeaponId === undefined
      ? {}
      : {
          magicBaseMaxHitOverride: getPoweredStaffBaseMaxHit(
            special.poweredSpellWeaponId,
            input.player.stats.magic.current,
          ),
        }),
    ...(input.lookupItemStats === undefined ? {} : { lookupItemStats: input.lookupItemStats }),
  });
  if (runtimePlan === null || runtimePlan.kind === 'unsupported') return runtimePlan;
  const plan = maximumHitScale === undefined ? runtimePlan : scalePlayerAttackMaximum(runtimePlan, maximumHitScale);

  const minimumDamageRule = input.encounterRules?.playerMinimumHit;
  const targetStats = input.target.formulaStats;
  const deliveryStyle = input.delivery.style;
  // A melee special's magic damage (the Voidwaker's) still meets a weakness to melee, and none to magic: the wiki's DPS
  // calculator's alone (compared as a black box, 1 January 2027).
  const attackStyle = input.formulaStyle.startsWith('melee_') ? 'melee' : deliveryStyle;
  const weaponId = input.player.equipment.weapon;
  const targetForcesMaximum =
    (targetStats?.alwaysMaximumPlayerHit === true &&
      (deliveryStyle === 'magic' || input.delivery.attackKind === 'range_arrow')) ||
    (attackStyle !== 'typeless' && targetStats?.alwaysMaximumPlayerHitStyles?.includes(attackStyle) === true) ||
    (input.isSpecialAttack &&
      weaponId !== undefined &&
      targetStats?.alwaysMaximumPlayerSpecialAttackWeapons?.includes(getEquipmentCombatBaseId(weaponId)) === true);
  const castGuaranteesMaximum = guaranteedMaximumForCast?.() ?? false;
  const guaranteedMaximum =
    targetForcesMaximum ||
    castGuaranteesMaximum ||
    (consumeGuaranteedMaximum &&
      encounterContext !== undefined &&
      (input.encounterRules?.consumePlayerGuaranteedMaxHit?.(encounterContext) ?? false));
  const encounterGuaranteesAccuracy =
    attack !== undefined &&
    encounterContext !== undefined &&
    (input.encounterRules?.playerAttackAlwaysAccurate?.(attack, encounterContext) ?? false);
  const transformed = transformPlayerAttackPlan(plan, {
    guaranteedAccuracy: targetStats?.alwaysAccuratePlayerHit === true || encounterGuaranteesAccuracy,
    guaranteedMaximum,
    ...(minimumDamageRule === undefined || encounterContext === undefined
      ? {}
      : { minimumDamage: (maximumRolledDamage: number) => minimumDamageRule(maximumRolledDamage, encounterContext) }),
    ...(damageRoll === null ? {} : { damageRoll }),
  });
  const forcedMiss =
    attack !== undefined &&
    encounterContext !== undefined &&
    input.encounterRules?.validateAttack?.(input.delivery.attackKind, attack.targetId, encounterContext) === false;
  return forcedMiss ? { ...transformed, forcedMiss } : transformed;
}

/**
 * The swing's multipliers with what this target does to its hits: its hit cap, and the encounter's rule for a
 * player hit on it, read as it stands now. The projection's expected and maximum applied damage follow both.
 */
function applicationOnTarget(input: FirstPartyPlayerAttackInput): PlayerDamageApplication {
  const { target, encounterContext, encounterRules } = input;
  const application: PlayerDamageApplication = {
    ...input.application,
    ...(target.incomingHitCap === undefined ? {} : { targetHitCap: target.incomingHitCap }),
  };
  const rule = encounterRules?.resolveTargetHitDamage;
  if (rule === undefined || encounterContext === undefined || target.id === undefined) return application;
  const npc = encounterContext.world.getNpc(target.id);
  return npc === null
    ? application
    : { ...application, resolveTargetHit: targetHitRule(npc, rule, encounterContext, input) };
}

function targetHitRule(
  target: NpcActor,
  resolve: NonNullable<EncounterEngineRules['resolveTargetHitDamage']>,
  ctx: EncounterEngineContext,
  { resources }: FirstPartyPlayerAttackInput,
): NonNullable<PlayerDamageApplication['resolveTargetHit']> {
  const projectedLaunch = resources.kind === 'spell' ? { spellId: resources.spellId } : {};
  return ({ impactDelayTicks, ...hit }) =>
    resolve(
      { ...hit, target, launchTick: ctx.tick, projectedLaunch },
      // The tick it would land on, as the encounter is asked at impact.
      { ...ctx, tick: ctx.tick + impactDelayTicks },
    );
}

/**
 * One accuracy roll that decides an attack for every target it hits: the primary target's, for a
 * chinchompa. `chance` is that roll's probability, which a secondary's expected damage carries.
 */
export type SharedAccuracy = { readonly accurate: boolean; readonly chance: number };

/**
 * The primary target's roll, to share with the secondaries: as rolled, though the encounter makes the primary's own hit
 * miss. A primary with no plan never lands.
 */
export function sharedAccuracyOf(
  primaryPlan: ReadyPlayerAttackPlan | null,
  primaryResult: FirstPartyPlayerAttackResult,
): SharedAccuracy {
  const [firstHit] = primaryResult.hits;
  return {
    accurate: firstHit?.accurate ?? false,
    chance: primaryPlan === null ? 0 : (projectPlayerAttackRolls(primaryPlan).hits[0]?.accuracyProbability ?? 0),
  };
}

/**
 * Without `sharedAccuracy`, each hit rolls its own accuracy against this plan's target. With it, the
 * shared roll decides every hit and only damage is rolled here: an accurate attack rolls this plan's
 * damage as if guaranteed to land, and an inaccurate one misses without drawing from `random`.
 */
export function resolveFirstPartyPlayerAttack(
  plan: ReadyPlayerAttackPlan,
  random: () => number,
  sharedAccuracy?: SharedAccuracy,
): FirstPartyPlayerAttackResult {
  if (sharedAccuracy !== undefined) return resolveWithSharedAccuracy(plan, random, sharedAccuracy);
  const forcedMiss = plan.forcedMiss === true;
  const resolved = resolvePlayerAttack(plan, random);
  const projection = projectPlayerAttack(plan);
  const ownRolls = withoutHitEffects(plan);
  const maxima = (ownRolls === plan && !forcedMiss ? projection : projectPlayerAttackRolls(ownRolls)).hits;
  return {
    hits: resolved.hits.map((hit, index) => ({
      damage: hit.rolledDamage,
      // A bonus of 0 (an emerald or sapphire bolt's effect) leaves the damage the hit's own roll.
      ...(hit.procActivated === true && plan.hits[index]?.hitBonus?.damage !== 0
        ? {}
        : { maxDamage: maxima[index]?.maximumRolledDamage ?? 0 }),
      accurate: hit.gatePassed && hit.accuracySucceeded,
      style: hit.style,
      attackKind: hit.attackKind,
      impactDelayTicks: hit.impactDelayTicks,
      ...(hit.procActivated === true ? { procActivated: true } : {}),
      ...(hit.boltEffect === undefined ? {} : { boltEffect: hit.boltEffect }),
      ...(hit.procSelfDamageRatio === undefined ? {} : { procSelfDamageRatio: hit.procSelfDamageRatio }),
      ...(hit.grantsExperience === false ? { grantsExperience: false as const } : {}),
      ...(hit.appliedDamage === true ? { appliedDamage: true as const } : {}),
    })),
    expectedHit: projection.expectedAppliedDamagePerAttack,
    forcedMiss,
    selectedBranchIndex: resolved.selectedBranch?.kind === 'landed' ? resolved.selectedBranch.index : null,
  };
}

function resolveWithSharedAccuracy(
  plan: ReadyPlayerAttackPlan,
  random: () => number,
  sharedAccuracy: SharedAccuracy,
): FirstPartyPlayerAttackResult {
  const landing = transformPlayerAttackPlan(plan, { guaranteedAccuracy: true, guaranteedMaximum: false });
  const projection = projectPlayerAttack(landing);
  const landed = sharedAccuracy.accurate ? resolveFirstPartyPlayerAttack(landing, random) : null;
  return {
    hits:
      landed?.hits ??
      landing.hits.map((hit) => ({
        damage: 0,
        accurate: false,
        style: hit.style,
        attackKind: hit.attackKind,
        impactDelayTicks: hit.impactDelayTicks,
      })),
    expectedHit: sharedAccuracy.chance * projection.expectedAppliedDamagePerAttack,
    forcedMiss: plan.forcedMiss === true,
    selectedBranchIndex: landed?.selectedBranchIndex ?? null,
  };
}

/** The stance the player's selected style button sets, as `getFormulaStyle` reads the button. */
function selectedCombatStyle(player: FirstPartyPlayerAttackInput['player']): CombatStyle | undefined {
  const styles = getWeaponCategory(player.equipment.weapon).styles;
  return (styles[player.selectedAttackStyleIndex] ?? styles[0])?.combatStyle;
}
